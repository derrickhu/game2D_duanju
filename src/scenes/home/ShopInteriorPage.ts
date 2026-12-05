/**
 * 沉浸式门店实景经营厅（`ShopInteriorPage`）：
 * 从「名下产业」点开任意已开业门店，直接步入该门店纯净通透的 2D 韩漫阳光实景内景！
 * - 室内舞台保持画面纯净高级：仅展示驻店金牌店长【全身立绘】贴地迎宾 + 台词气泡（无重复文字铭牌、无悬浮糕点圆圈）；
 * - 左上角：关联男主【专属合伙人徽章】与羁绊特权；
 * - 底部一体式经营控制台：总秒伤拆解 + 五档招牌项目里程碑轨迹 + 双槽位大卡（餐饮本业为「镇店招牌」，律所/击剑馆/车行等跨界产业自然包装为「VIP贵宾茶歇 / 联名伴手礼」）+ 一键升级！
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_ICONS,
  heroPortraitPath,
  recipeIconPath,
  shopInteriorPath,
  staffFigurePath,
} from '@/data/art';
import { SPECIALTY_META, staffById } from '@/data/staff';
import { heroForShop } from '@/data/story';
import {
  AREAS,
  SHOPS,
  shopById,
  shopProductAt,
  shopRecipeSlotMeta,
  type ShopDef,
  type ShopId,
} from '@/data/world';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import { shopManagerMultiplier } from '@/sim/dispatchSim';
import {
  resolveShopBuyCount,
  shopIncomeIn,
  shopUpgradeCostIn,
  staffStar,
} from '@/sim/economy';
import { FEATURE_UNLOCK_META, isFeatureUnlocked } from '@/sim/featureUnlocks';
import { formatMoney } from '@/sim/format';
import { formatRecipeBuff, resolveRecipe } from '@/sim/recipeSim';
import { effectiveBond } from '@/sim/unlocks';
import { Button } from '@/ui/Button';
import { BuyModeBar } from '@/ui/BuyModeBar';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { buildLightCurrencyPill, makeBackButton, PAGE_PAD } from '@/ui/Page';
import {
  COLORS,
  drawCreamCard,
  drawStars,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import {
  applyFit,
  fitCover,
  gameTexture,
  isTextureReady,
  showFigure,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';
import { ShopEquipPickerModal } from './ShopEquipPickerModal';
import { StaffPickerModal, buildStaffBustAvatar } from './StaffPickerModal';

const CONSOLE_H = 420;
const MILESTONE_LVS = [1, 10, 25, 50, 100] as const;

function synergySummary(shop: ShopDef, level: number): string {
  const s = shop.synergy;
  const val25 = s.unit === 'pct' ? `+${Math.round(s.lv25 * 100)}%` : `+${(s.lv25 * 100).toFixed(1)}%`;
  const val50 = s.unit === 'pct' ? `+${Math.round(s.lv50 * 100)}%` : `+${(s.lv50 * 100).toFixed(1)}%`;
  if (level >= 50) return `✦ 帝国满阶光环已激活：${s.label} ${val50}`;
  if (level >= 25) return `✦ 初阶光环生效中（${s.label} ${val25}）· Lv.50 升至 ${val50}`;
  return `Lv.25 激活帝国光环：${s.label} ${val25}（Lv.50 达 ${val50}）`;
}

export class ShopInteriorPage extends PIXI.Container {
  private readonly _bgFallback = new PIXI.Graphics();
  private readonly _roomSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _roomMask = new PIXI.Graphics();
  private readonly _roomVignette = new PIXI.Graphics();
  private readonly _stageLayer = new PIXI.Container();
  private readonly _vfxLayer = new PIXI.Container();
  private readonly _topHud = new PIXI.Container();
  private readonly _console = new PIXI.Container();

  private readonly _roseTxt = makeNumText('0', 20, COLORS.ink);
  private readonly _moneyTxt = makeNumText('0', 20, COLORS.ink);
  private _upgradeBtn: Button | null = null;
  private _mgrFloatNode: PIXI.Container | null = null;
  private _mgrBaseY = 0;
  private _animT = 0;

  private _shopId: ShopId = 'stall';
  private _isOpen = false;
  private _onGoCraft?: () => void;
  private _onGoHire?: () => void;

  private readonly _tickFn = (dt: number): void => {
    if (!this._isOpen) return;
    this._animT += Math.min(0.05, dt / 60);
    if (this._mgrFloatNode && !this._mgrFloatNode.destroyed) {
      this._mgrFloatNode.y = this._mgrBaseY + Math.sin(this._animT * 1.9) * 2.5;
    }
  };

  constructor(opts?: { onGoCraft?: () => void; onGoHire?: () => void }) {
    super();
    this._onGoCraft = opts?.onGoCraft;
    this._onGoHire = opts?.onGoHire;
    this.visible = false;
    this.zIndex = 70;
    this.eventMode = 'static';

    this._roomSprite.mask = this._roomMask;
    this.addChild(
      this._bgFallback,
      this._roomSprite,
      this._roomMask,
      this._roomVignette,
      this._stageLayer,
      this._vfxLayer,
      this._console,
      this._topHud,
    );
    OverlayManager.container.addChild(this);

    const refreshIfOpen = (): void => {
      if (this._isOpen) this.rebuild();
    };
    EventBus.on(EV.recipeChanged, refreshIfOpen);
    EventBus.on(EV.dispatchChanged, refreshIfOpen);
    EventBus.on(EV.staffChanged, refreshIfOpen);
    EventBus.on(EV.shopChanged, refreshIfOpen);
    EventBus.on(EV.moneyChanged, () => {
      if (this._isOpen) this._refreshAffordable();
    });
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  openShop(shopId: ShopId): void {
    this._shopId = shopId;
    const wasOpen = this._isOpen;
    this._isOpen = true;
    this.visible = true;
    OverlayManager.bringToFront();
    if (!wasOpen) AudioManager.play('ui_open');

    this._preloadCurrentShopAssets();
    this.rebuild();

    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
    Game.boostFps(800);

    TweenManager.cancelTarget(this);
    this.alpha = 0;
    TweenManager.to({
      target: this,
      props: { alpha: 1 },
      duration: 0.2,
      ease: Ease.easeOutQuad,
      onComplete: () => {
        if (this._isOpen && this.visible) OverlayManager.setFullscreenOpaque(this, true);
      },
    });
  }

  close(silent = false): void {
    if (!this._isOpen) return;
    this._isOpen = false;
    OverlayManager.setFullscreenOpaque(this, false);
    this._mgrFloatNode = null;
    Game.ticker.remove(this._tickFn);
    if (silent) {
      this.visible = false;
      return;
    }
    Game.boostFps(600);
    AudioManager.play('ui_close');
    TweenManager.to({
      target: this,
      props: { alpha: 0 },
      duration: 0.16,
      ease: Ease.easeInQuad,
      onComplete: () => {
        this.visible = false;
        this.alpha = 1;
      },
    });
  }

  private _preloadCurrentShopAssets(): void {
    const paths: string[] = [shopInteriorPath(this._shopId), SHOP_ICONS[this._shopId]];
    const save = GameState.save;
    const eqKey = save.equippedRecipes[this._shopId];
    if (eqKey) paths.push(recipeIconPath(eqKey));
    const mgrId = save.shopManagers[this._shopId];
    if (mgrId) paths.push(staffFigurePath(mgrId));
    const hero = heroForShop(this._shopId);
    if (hero) paths.push(heroPortraitPath(hero.id));

    watchTextures(paths, () => {
      if (this._isOpen) this.rebuild();
    });
  }

  private get _headerTopY(): number {
    return Game.safeTop > 24 ? Game.safeTop + 42 : Math.max(16, Game.safeTop + 10);
  }

  rebuild(): void {
    if (!this._isOpen) return;
    this._mgrFloatNode = null;
    this._upgradeBtn = null;

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const consoleTop = H - Game.safeBottom - CONSOLE_H;

    // 1. 铺满上半屏的门店 2D 实景内景底图
    this._bgFallback.clear().beginFill(0xFBF2E1, 1).drawRect(0, 0, W, H).endFill();
    const stageH = consoleTop + 36;
    this._roomMask.clear().beginFill(0xFFFFFF, 1).drawRect(0, 0, W, stageH).endFill();

    const intPath = shopInteriorPath(this._shopId);
    const fitRoom = (): void => {
      if (this._roomSprite.destroyed || !this._isOpen) return;
      const tex = gameTexture(intPath);
      if (!isTextureReady(tex)) return;
      this._roomSprite.texture = tex;
      applyFit(this._roomSprite, fitCover(tex.width, tex.height, W, stageH));
    };
    if (isTextureReady(gameTexture(intPath))) fitRoom();
    else whenTextureReady(intPath, fitRoom);

    // 顶部轻柔暖光底托，地板完全保持通透干净无暗色硬横条
    this._roomVignette.clear()
      .beginFill(0xFFFDF8, 0.24)
      .drawRect(0, 0, W, this._headerTopY + 64)
      .endFill();

    this._buildTopHud();
    this._buildInteractiveStage(this._headerTopY + 72, consoleTop);
    this._buildBottomConsole(consoleTop);
    this._refreshCurrencies();
  }

  private _buildTopHud(): void {
    this._roseTxt.parent?.removeChild(this._roseTxt);
    this._moneyTxt.parent?.removeChild(this._moneyTxt);
    for (const c of this._topHud.removeChildren()) c.destroy({ children: true });

    const W = Game.logicWidth;
    const y = this._headerTopY;
    const shop = shopById(this._shopId);
    const save = GameState.save;
    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);

    const back = makeBackButton(() => this.close(), '产业');
    back.position.set(PAGE_PAD, y);
    this._topHud.addChild(back);

    // 中部带左右切店箭头的门店铭牌胶囊
    const pillW = 278;
    const pillH = 50;
    const pillX = 142;
    const titlePill = new PIXI.Container();
    titlePill.position.set(pillX, y + 4);
    titlePill.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, pillW, pillH, 25, {
      fill: 0xFFFDF8, alpha: 0.96, borderColor: 0xDFB870, borderWidth: 2,
    }));

    const titleTxt = makeText(`${shop.name}`, 23, COLORS.ink, true);
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(pillW / 2, pillH / 2 - 0.5);
    titlePill.addChild(titleTxt);

    if (openShops.length > 1) {
      const makeStepArrow = (dir: -1 | 1, ax: number): void => {
        const a = makeText(dir < 0 ? '‹' : '›', 28, COLORS.roseDeep, true);
        a.anchor.set(0.5);
        a.position.set(ax, pillH / 2 - 2);
        const hit = new PIXI.Graphics().beginFill(0xFFFFFF, 0.001).drawCircle(ax, pillH / 2, 24).endFill();
        hit.eventMode = 'static';
        hit.cursor = 'pointer';
        hit.on('pointertap', () => {
          AudioManager.play('ui_click');
          const curIdx = openShops.findIndex((s) => s.id === this._shopId);
          const next = openShops[(curIdx + dir + openShops.length) % openShops.length];
          this.openShop(next.id);
        });
        titlePill.addChild(a, hit);
      };
      makeStepArrow(-1, 26);
      makeStepArrow(1, pillW - 26);
    }
    this._topHud.addChild(titlePill);

    // 右侧货币条
    const rosePill = buildLightCurrencyPill(ICONS.currencyRose, this._roseTxt, 124);
    const cashPill = buildLightCurrencyPill(ICONS.coins, this._moneyTxt, 152);
    rosePill.position.set(W - PAGE_PAD - 284, y + 7);
    cashPill.position.set(W - PAGE_PAD - 152, y + 7);
    this._topHud.addChild(rosePill, cashPill);
  }

  private _buildInteractiveStage(stageTop: number, consoleTop: number): void {
    for (const c of this._stageLayer.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const shop = shopById(this._shopId);
    const areaName = AREAS.find((a) => a.id === shop.area)?.name ?? '';

    // 1. 左上角：商圈归属 & 关联男主合伙人光环章
    const hero = heroForShop(shop.id);
    const partnerChip = new PIXI.Container();
    partnerChip.position.set(PAGE_PAD, stageTop + 8);
    if (hero) {
      const bondLv = effectiveBond(save, hero.id);
      const met = bondLv > 0;
      const cw = 264;
      const ch = 64;
      partnerChip.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cw, ch, 32, {
        fill: 0xFFFDF8, alpha: 0.94, borderColor: met ? COLORS.rose : 0xDFB870, borderWidth: 2,
      }));
      const ring = new PIXI.Graphics()
        .lineStyle(2, met ? COLORS.rose : 0xCBB79C)
        .beginFill(0xFFF6EA)
        .drawCircle(34, ch / 2, 24)
        .endFill();
      const mask = new PIXI.Graphics().beginFill(0xFFFFFF).drawCircle(34, ch / 2, 22).endFill();
      const face = new PIXI.Sprite();
      face.anchor.set(0.5);
      face.position.set(34, ch / 2);
      face.mask = mask;
      showFigure(face, heroPortraitPath(hero.id), 46, 46);

      const hLine1 = makeText(`合伙人 · ${hero.name}`, 17, COLORS.ink, true);
      hLine1.position.set(68, 10);
      const hLine2 = makeText(
        met ? `♥ 羁绊 Lv.${bondLv} · 专项特权已生效` : '开店奇遇结识后激活特权',
        13,
        met ? COLORS.roseDeep : COLORS.inkSoft,
        true,
      );
      hLine2.position.set(68, 36);
      partnerChip.addChild(ring, mask, face, hLine1, hLine2);
    } else {
      partnerChip.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, 196, 44, 22, {
        fill: 0xFFFDF8, alpha: 0.92, borderColor: 0xDFB870,
      }));
      const aTxt = makeText(`所属商圈 · ${areaName}`, 16, COLORS.ink, true);
      aTxt.anchor.set(0.5);
      aTxt.position.set(98, 22);
      partnerChip.addChild(aTxt);
    }
    this._stageLayer.addChild(partnerChip);

    // 2. 纯净室内前景：仅展示驻店金牌店长真人全身立绘自然站立在透视地板上（不叠多余文字牌、不放突兀悬浮圆圈！）
    const mgrId = save.shopManagers[shop.id] ?? null;
    const mgrDef = mgrId && (save.staff[mgrId] ?? 0) > 0 ? staffById(mgrId) : null;
    const mgrCenterX = Math.round(W * 0.62);
    const stageH = Math.max(320, consoleTop - stageTop);

    const mgrStage = new PIXI.Container();
    mgrStage.position.set(mgrCenterX, consoleTop + 10);

    if (mgrDef) {
      // 柔和贴地人物阴影，融入地板透视不突兀
      const footShadow = new PIXI.Graphics()
        .beginFill(0x2B190C, 0.18)
        .drawEllipse(0, -14, 78, 16)
        .endFill();
      mgrStage.addChild(footShadow);

      const figWrap = new PIXI.Container();
      const figSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      figSp.anchor.set(0.5, 1);
      const targetFigH = Math.min(548, Math.round(stageH * 0.89));
      showFigure(figSp, staffFigurePath(mgrDef.id), 320, targetFigH, undefined, 'height');
      figWrap.addChild(figSp);
      mgrStage.addChild(figWrap);
      this._mgrFloatNode = figWrap;
      this._mgrBaseY = 0;

      // 店长左侧迎宾对话框（带指向嘴边的小气泡尖角，不遮挡脸部）
      const bubbleW = 248;
      const bubbleH = 68;
      const bubble = new PIXI.Container();
      const bubbleY = -Math.max(360, Math.min(targetFigH - 54, Math.round(stageH * 0.72)));
      bubble.position.set(-bubbleW - 64, bubbleY);
      const bubbleCard = drawCreamCard(new PIXI.Graphics(), 0, 0, bubbleW, bubbleH, 20, {
        fill: 0xFFFDF9, alpha: 0.96, borderColor: 0xDFB870, borderWidth: 1.8,
      });
      bubbleCard
        .lineStyle(1.8, 0xDFB870, 0.96)
        .beginFill(0xFFFDF9, 0.96)
        .moveTo(bubbleW - 2, 30)
        .lineTo(bubbleW + 13, 38)
        .lineTo(bubbleW - 2, 46)
        .endFill();
      bubble.addChild(bubbleCard);
      const quote = makeText(`“${mgrDef.lines[0]}”`, 14, COLORS.ink, true);
      quote.style.wordWrap = true;
      quote.style.wordWrapWidth = bubbleW - 24;
      quote.style.breakWords = true;
      quote.style.lineHeight = 19;
      quote.anchor.set(0, 0.5);
      quote.position.set(12, bubbleH / 2);
      bubble.addChild(quote);
      mgrStage.addChild(bubble);

      mgrStage.hitArea = new PIXI.Rectangle(-136, -targetFigH, 272, targetFigH + 10);
      mgrStage.eventMode = 'static';
      mgrStage.cursor = 'pointer';
      mgrStage.on('pointertap', () => {
        StaffPickerModal.pickManagerForShop(shop.id, () => {
          this.close(true);
          this._onGoHire?.();
        });
      });
      this._stageLayer.addChild(mgrStage);
    }
  }

  private _buildBottomConsole(consoleTop: number): void {
    for (const c of this._console.removeChildren()) c.destroy({ children: true });
    this._console.position.set(0, consoleTop);

    const W = Game.logicWidth;
    const save = GameState.save;
    const shop = shopById(this._shopId);
    const level = Math.max(1, save.shops[shop.id] ?? 1);

    // 圆角香槟珠光经营底舱 + 安全区底垫
    const bg = new PIXI.Graphics()
      .beginFill(0xFBF2E1, 1)
      .drawRoundedRect(0, 0, W, CONSOLE_H + Game.safeBottom + 20, 34)
      .endFill()
      .lineStyle(3, 0xDFB870, 0.96)
      .drawRoundedRect(2, 2, W - 4, CONSOLE_H + Game.safeBottom + 20, 32)
      .lineStyle(1.4, 0xFFFFFF, 0.9)
      .drawRoundedRect(7, 7, W - 14, CONSOLE_H + Game.safeBottom + 10, 28);
    this._console.addChild(bg);

    const padX = 22;
    const fullW = W - padX * 2;

    // 1. 第一行：门店等级、当前主打单品、总秒伤大数字 + 档位切换器
    const sIco = makeStickerSprite(SHOP_ICONS[shop.id], 62, 62, true);
    sIco.position.set(padX + 34, 48);
    this._console.addChild(sIco);

    const count = resolveShopBuyCount(save, shop.id, save.buyMode);
    const curInc = shopIncomeIn(save, shop.id, level);
    const nextInc = shopIncomeIn(save, shop.id, level + count);

    const titleLine = makeText(`${shop.name} Lv.${level} · 招牌「${shopProductAt(shop, level)}」`, 19, COLORS.ink, true);
    titleLine.position.set(padX + 74, 18);
    if (titleLine.width > fullW - 280) titleLine.scale.set((fullW - 280) / titleLine.width);
    this._console.addChild(titleLine);

    const incLine = makeNumText(
      `+¥${formatMoney(curInc)}/秒  →  升级后 +¥${formatMoney(nextInc)}/秒`,
      22,
      0xB8731E,
    );
    incLine.position.set(padX + 74, 48);
    if (incLine.width > fullW - 280) incLine.scale.set((fullW - 280) / incLine.width);
    this._console.addChild(incLine);

    if (isFeatureUnlocked(save, 'buy_mode')) {
      const buyBar = new BuyModeBar(196, 40, () => this.rebuild());
      buyBar.position.set(W - padX - 196, 26);
      this._console.addChild(buyBar);
    }

    // 2. 第二行：可视化五档里程碑菜品轨迹 + 老店帝国协同光环条
    const trackBoxY = 92;
    const trackBoxH = 104;
    const trackBg = drawCreamCard(new PIXI.Graphics(), padX, trackBoxY, fullW, trackBoxH, 20, {
      fill: 0xFFF9EE, borderColor: 0xEAD2A5, borderWidth: 1.6,
    });
    this._console.addChild(trackBg);

    const synTxt = makeText(synergySummary(shop, level), 14, level >= 25 ? COLORS.mint : COLORS.roseDeep, true);
    synTxt.anchor.set(0.5);
    synTxt.position.set(W / 2, trackBoxY + 18);
    this._console.addChild(synTxt);

    // 5 节点连线
    const nodeStartX = padX + 58;
    const nodeSpanW = fullW - 116;
    const nodeY = trackBoxY + 56;
    const lineG = new PIXI.Graphics();
    lineG.lineStyle(4, 0xEAD9C0, 1).moveTo(nodeStartX, nodeY).lineTo(nodeStartX + nodeSpanW, nodeY);

    let activeSegIdx = 0;
    MILESTONE_LVS.forEach((mlv, i) => {
      if (level >= mlv) activeSegIdx = i;
    });
    if (activeSegIdx > 0) {
      const reachedX = nodeStartX + (activeSegIdx / (MILESTONE_LVS.length - 1)) * nodeSpanW;
      lineG.lineStyle(4.5, COLORS.mint, 1).moveTo(nodeStartX, nodeY).lineTo(reachedX, nodeY);
    }
    this._console.addChild(lineG);

    MILESTONE_LVS.forEach((mlv, idx) => {
      const nx = nodeStartX + (idx / (MILESTONE_LVS.length - 1)) * nodeSpanW;
      const reached = level >= mlv;
      const isSynergy = mlv === 25 || mlv === 50;

      const dot = new PIXI.Graphics()
        .lineStyle(2.2, reached ? COLORS.mint : isSynergy ? COLORS.rose : 0xCFB896, 1)
        .beginFill(reached ? COLORS.mint : 0xFFFDF9, 1)
        .drawCircle(nx, nodeY, isSynergy ? 13 : 10.5)
        .endFill();
      const lvLbl = makeText(
        reached ? '✓' : `${mlv}`,
        reached ? 13 : 11,
        reached ? 0xFFFFFF : isSynergy ? COLORS.roseDeep : COLORS.inkSoft,
        true,
      );
      lvLbl.anchor.set(0.5);
      lvLbl.position.set(nx, nodeY);

      const prodName = makeText(shop.products[idx], 13, reached ? COLORS.ink : COLORS.inkMuted, reached);
      prodName.anchor.set(0.5);
      prodName.position.set(nx, nodeY + 26);
      if (prodName.width > 122) prodName.scale.set(122 / prodName.width);

      this._console.addChild(dot, lvLbl, prodName);
    });

    // 3. 第三行：左右大号图文双配置槽（镇店招牌/贵宾茶歇卡 + 驻店店长卡）
    const slotY = 208;
    const slotGap = 14;
    const slotW = Math.floor((fullW - slotGap) / 2);
    const slotH = 104;

    const eqKey = save.equippedRecipes[shop.id] ?? null;
    const eqLv = eqKey ? (save.discoveredRecipes[eqKey] ?? 0) : 0;
    const eqRec = eqKey && eqLv > 0 ? resolveRecipe(eqKey, eqLv) : null;
    const roleMeta = shopRecipeSlotMeta(shop.id);

    const dishCard = new PIXI.Container();
    dishCard.position.set(padX, slotY);
    dishCard.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, slotW, slotH, 20, {
      fill: eqRec ? 0xFFF5EA : 0xFFFDF9,
      borderColor: eqRec ? COLORS.rose : 0xDFB870,
      borderWidth: eqRec ? 2.4 : 1.8,
    }));
    const dFrame = drawCreamCard(new PIXI.Graphics(), 12, 14, 76, 76, 16, {
      fill: 0xFFFDF9, borderColor: 0xE6C98E, borderWidth: 1.5,
    });
    const dIco = makeStickerSprite(
      eqRec ? recipeIconPath(eqRec.comboKey) : RECIPE_LAB_ASSETS.mysteryCloche,
      66,
      66,
      true,
    );
    dIco.position.set(50, 52);

    const labUnlocked = isFeatureUnlocked(save, 'side_lab');
    if (eqRec) {
      const rolePill = new PIXI.Graphics()
        .beginFill(roleMeta.isCulinary ? 0xFDE6DE : 0xFBF0DA, 1)
        .lineStyle(1.2, roleMeta.isCulinary ? COLORS.rose : 0xDFB870, 0.9)
        .drawRoundedRect(98, 12, 76, 22, 11)
        .endFill();
      const roleLbl = makeText(roleMeta.roleTag, 12, roleMeta.isCulinary ? COLORS.roseDeep : COLORS.goldDeep, true);
      roleLbl.anchor.set(0.5);
      roleLbl.position.set(136, 23);
      dishCard.addChild(rolePill, roleLbl);

      const dTitle = makeText(eqRec.name, 17, COLORS.ink, true);
      dTitle.position.set(98, 38);
      if (dTitle.width > slotW - 110) dTitle.scale.set((slotW - 110) / dTitle.width);
      const dDesc = makeText(
        `${formatRecipeBuff(eqRec)} · 客单+15%`,
        13,
        COLORS.goldDeep,
        true,
      );
      dDesc.position.set(98, 66);
      if (dDesc.width > slotW - 110) dDesc.scale.set((slotW - 110) / dDesc.width);
      dishCard.addChild(dFrame, dIco, dTitle, dDesc);
    } else if (labUnlocked) {
      const dTitle = makeText(roleMeta.emptyTitle, 18, COLORS.roseDeep, true);
      dTitle.position.set(98, 18);
      if (dTitle.width > slotW - 110) dTitle.scale.set((slotW - 110) / dTitle.width);
      const dDesc = makeText(roleMeta.emptySub, 14, COLORS.inkSoft, true);
      dDesc.position.set(98, 48);
      if (dDesc.width > slotW - 110) dDesc.scale.set((slotW - 110) / dDesc.width);
      const dAct = makeText(roleMeta.isCulinary ? '立即上架 ›' : '配置茶歇 ›', 13, COLORS.roseDeep, true);
      dAct.position.set(98, 74);
      dishCard.addChild(dFrame, dIco, dTitle, dDesc, dAct);
    } else {
      dIco.alpha = 0.55;
      const dTitle = makeText('镇店招牌待解锁', 17, COLORS.inkMuted, true);
      dTitle.position.set(98, 22);
      const dDesc = makeText('甜品摊 Lv.5 开启研发工坊', 14, COLORS.inkSoft, true);
      dDesc.position.set(98, 54);
      if (dDesc.width > slotW - 110) dDesc.scale.set((slotW - 110) / dDesc.width);
      dishCard.addChild(dFrame, dIco, dTitle, dDesc);
    }
    dishCard.eventMode = 'static';
    dishCard.cursor = 'pointer';
    dishCard.on('pointertap', () => {
      if (!isFeatureUnlocked(GameState.save, 'side_lab')) {
        AudioManager.play('ui_click');
        ToastManager.show(FEATURE_UNLOCK_META.side_lab.lockToast);
        return;
      }
      ShopEquipPickerModal.pickRecipeForShop(shop.id, () => {
        this.close(true);
        this._onGoCraft?.();
      });
    });
    this._console.addChild(dishCard);

    // 右槽：驻店金牌店长卡
    const mgrId = save.shopManagers[shop.id] ?? null;
    const mgrDef = mgrId && (save.staff[mgrId] ?? 0) > 0 ? staffById(mgrId) : null;
    const prefMeta = SPECIALTY_META[shop.preferredSpecialty];

    const mgrCard = new PIXI.Container();
    mgrCard.position.set(padX + slotW + slotGap, slotY);
    mgrCard.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, slotW, slotH, 20, {
      fill: mgrDef ? 0xFFF5EA : 0xFFFDF9,
      borderColor: mgrDef ? COLORS.rose : 0xDFB870,
      borderWidth: mgrDef ? 2.4 : 1.8,
    }));
    if (mgrDef) {
      const av = buildStaffBustAvatar(mgrDef.id, 76, COLORS.rose, false);
      av.position.set(50, 52);
      const mStar = staffStar(save.staff[mgrDef.id] ?? 1);
      const isRes = mgrDef.specialty === shop.preferredSpecialty;
      const mult = shopManagerMultiplier(save, shop.id);
      const mTitle = makeText(`${mgrDef.name}`, 18, COLORS.ink, true);
      mTitle.position.set(98, 16);
      const stNode = drawStars(new PIXI.Graphics(), mStar, 5, 7.5, 3);
      stNode.position.set(98 + mTitle.width + 8, 26);
      const mDesc = makeText(
        isRes ? `✦ 专长共振 ×1.35 (+${Math.round((mult - 1) * 100)}%)` : `本店产出 +${Math.round((mult - 1) * 100)}%`,
        14,
        isRes ? COLORS.goldDeep : COLORS.mint,
        true,
      );
      mDesc.position.set(98, 48);
      if (mDesc.width > slotW - 110) mDesc.scale.set((slotW - 110) / mDesc.width);
      const mAct = makeText('点击调任 ›', 13, COLORS.roseDeep, true);
      mAct.position.set(98, 74);
      mgrCard.addChild(av, mTitle, stNode, mDesc, mAct);
    } else {
      const mFrame = drawCreamCard(new PIXI.Graphics(), 12, 14, 76, 76, 16, {
        fill: 0xFFFDF9, borderColor: 0xE6C98E, borderWidth: 1.5,
      });
      const mIco = makeStickerSprite(ICONS.staff, 60, 60, true);
      mIco.position.set(50, 52);
      const mTitle = makeText('+ 委任驻店店长', 18, COLORS.roseDeep, true);
      mTitle.position.set(98, 18);
      const mDesc = makeText(`契合【${prefMeta.label}】×1.35`, 14, COLORS.inkSoft, true);
      mDesc.position.set(98, 48);
      const mAct = makeText('点将上任 ›', 13, COLORS.roseDeep, true);
      mAct.position.set(98, 74);
      mgrCard.addChild(mFrame, mIco, mTitle, mDesc, mAct);
    }
    mgrCard.eventMode = 'static';
    mgrCard.cursor = 'pointer';
    mgrCard.on('pointertap', () => {
      StaffPickerModal.pickManagerForShop(shop.id, () => {
        this.close(true);
        this._onGoHire?.();
      });
    });
    this._console.addChild(mgrCard);
    TutorialManager.registerTarget('shop_interior.mgr_slot', mgrCard);

    // 4. 第四行：宽幅一键升级大按钮
    const cost = shopUpgradeCostIn(save, shop.id, level, count);
    const btnLabel = count > 1
      ? `✦ 门店连升 +${count} 级 · ¥${formatMoney(cost)}`
      : `✦ 门店升级 · ¥${formatMoney(cost)}`;
    const upBtn = new Button({
      width: fullW,
      height: 70,
      variant: 'mint',
      fontSize: 24,
      label: btnLabel,
      onTap: () => this._doUpgrade(),
    });
    upBtn.setEnabled(save.money >= cost);
    upBtn.position.set(W / 2, 360);
    this._console.addChild(upBtn);
    this._upgradeBtn = upBtn;
  }

  private _doUpgrade(): void {
    const res = GameState.buyShop(this._shopId, GameState.save.buyMode);
    if (!res) {
      ToastManager.show('流动现金不足');
      return;
    }
    Platform.vibrateShort('light');
    AudioManager.play(res.milestoneReached > 0 ? 'level_up' : 'upgrade');
    this._spawnUpgradeSparkles();
    if (res.milestoneReached > 0 && res.rosesGained > 0) {
      ToastManager.show(`✦ 突破 Lv.${res.milestoneReached} 质变！门店产出翻倍 · 玫瑰 +${res.rosesGained}`, 'success');
    }
    this.rebuild();
  }

  private _spawnUpgradeSparkles(): void {
    const W = Game.logicWidth;
    const cy = Game.logicHeight - Game.safeBottom - CONSOLE_H - 120;
    for (let i = 0; i < 10; i++) {
      const star = new PIXI.Graphics();
      drawDiamondStar(star, 0, 0, 7 + (i % 3) * 3, i % 2 === 0 ? 0xFFE07D : 0xFF8A75, 1);
      star.position.set(W * (0.25 + Math.random() * 0.5), cy + (Math.random() - 0.5) * 80);
      this._vfxLayer.addChild(star);
      TweenManager.to({
        target: star,
        props: { y: star.y - 90 - Math.random() * 60, alpha: 0 },
        duration: 0.55,
        ease: Ease.easeOutQuad,
        onComplete: () => star.destroy(),
      });
    }
  }

  private _refreshCurrencies(): void {
    const save = GameState.save;
    const roseStr = String(save.roses);
    if (this._roseTxt.text !== roseStr) {
      this._roseTxt.text = roseStr;
      this._roseTxt.scale.set(1);
    }
    const moneyStr = formatMoney(save.money);
    if (this._moneyTxt.text !== moneyStr) {
      this._moneyTxt.text = moneyStr;
      this._moneyTxt.scale.set(1);
      if (this._moneyTxt.width > 72) this._moneyTxt.scale.set(72 / this._moneyTxt.width);
    }
  }

  private _refreshAffordable(): void {
    this._refreshCurrencies();
    if (!this._upgradeBtn) return;
    const save = GameState.save;
    const lv = Math.max(1, save.shops[this._shopId] ?? 1);
    const count = resolveShopBuyCount(save, this._shopId, save.buyMode);
    const cost = shopUpgradeCostIn(save, this._shopId, lv, count);
    this._upgradeBtn.setEnabled(save.money >= cost);
  }
}
