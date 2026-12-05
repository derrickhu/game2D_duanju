/**
 * 招牌爆品研发工坊（`RecipeLabSheet` · v15 明暗材质强分层 + 全 3D 精绘 UI 资产版）：
 * 1. 上明下深强层次：上半屏「阳光法式大理石展台」+ 下半屏「深烘焙可可丝绒雕金珠宝柜」，
 *    中间以 3D 浮雕拉丝香槟金卷草横梁精准切割，彻底告别「整屏一片白」；
 * 2. 全套手绘 3D 美术组件取代代码硬绘框：
 *    - 顶部 3 枚浮角采用 v16 立体香槟金镶钻胶囊（`v16PillIvoryGold`）；
 *    - 台面 3 枚选材槽采用 3D 精绘瓷金/玫瑰金镶宝石圆托盘（`slotIdle` / `slotActive`）；
 *    - 下方 3×2 原料格采用 3D 精绘瓷金/玫瑰金浮雕展示框（`tileIdle` / `tileActive`）；
 *    - 底部主按钮采用 v16 3D 琉璃宝石金/玫瑰琥珀立体大钮（`v16BtnCtaGold` / `v16BtnCtaAmber`）；
 * 3. 大字号高对比排版，核心信息与操作焦点 1 秒直达。
 */
import * as PIXI from 'pixi.js';
import {
  ALL_RECIPE_LAB_TEXTURES,
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_BANNERS,
  SHOP_ICONS,
  UI_SLICES,
  ingredientIconPath,
  recipeIconPath,
} from '@/data/art';
import {
  RECIPE_BASES,
  RECIPE_HYPES,
  RECIPE_SOULS,
  SIGNATURE_RECIPES,
  type IngredientDef,
  type RecipeBuffKind,
  type RecipeGrade,
  type SignatureRecipeDef,
} from '@/data/recipes';
import { SHOPS, shopById, type ShopId } from '@/data/world';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import { baseIncomePerSec } from '@/sim/economy';
import { formatMoney } from '@/sim/format';
import {
  computeRecipeBuffs,
  findIngredients,
  formatRecipeBuff,
  inspirationBuyCost,
  makeComboKey,
  resolveRecipe,
  type ResolvedRecipe,
} from '@/sim/recipeSim';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  createNineSlice2x,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
} from '@/ui/theme';
import {
  applyGray,
  gameTexture,
  isTextureReady,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';
import { showRecipeRevealModal } from './RecipeRevealModal';
import { ShopEquipPickerModal } from './ShopEquipPickerModal';

type LabTab = 'craft' | 'codex';
type SlotKind = 'base' | 'soul' | 'hype';
type CodexTab = 'owned' | 'signatures';

const GRADE_STYLE: Readonly<Record<RecipeGrade, { label: string; bg: number; stroke: number }>> = {
  SS: { label: 'SS', bg: 0xC64435, stroke: 0x6A1E15 },
  S: { label: 'S', bg: 0xD88F24, stroke: 0x7A490D },
  A: { label: 'A', bg: 0xDC6E4D, stroke: 0x7B321D },
  B: { label: 'B', bg: 0x3A9660, stroke: 0x1D5836 },
};

const SHORT_BUFF: Readonly<Record<RecipeBuffKind, string>> = {
  shopIncome: '秒伤增益',
  tapCrit: '暴击专精',
  battleRep: '口碑牌力',
  battleCap: '资本牌力',
  battleLeg: '法务牌力',
  costCut: '升级减免',
};

const SLOT_META: readonly { kind: SlotKind; num: string; short: string; title: string }[] = [
  { kind: 'base', num: '①', short: '基底', title: '选择核心基底' },
  { kind: 'soul', num: '②', short: '风味', title: '选择灵魂风味' },
  { kind: 'hype', num: '③', short: '造势', title: '选择破圈造势' },
];

const V16_PILL_SPEC = {
  path: UI_SLICES.v16PillIvoryGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

export class RecipeLabSheet extends Page {
  private readonly _sceneBackdrop = new PIXI.Container();
  private readonly _craftWrap = new PIXI.Container();
  private readonly _codexWrap = new PIXI.Container();
  private readonly _codexHeader = new PIXI.Container();
  private readonly _codexScroll = new ScrollView();

  private _tab: LabTab = 'craft';
  private _activeSlot: SlotKind = 'base';
  private _codexTab: CodexTab = 'owned';
  private _selBase = RECIPE_BASES[0].id;
  private _selSoul = RECIPE_SOULS[0].id;
  private _selHype = RECIPE_HYPES[0].id;
  private _targetShopForEquip: ShopId | null = null;

  private _heroDishNode: PIXI.Container | null = null;
  private _heroDishBaseY = 0;
  private _animTime = 0;
  private _bounceSlot: SlotKind | null = null;

  private readonly _tickFn = (dt: number): void => {
    this._animTime += Math.min(0.05, dt / 60);
    if (this._heroDishNode && !this._heroDishNode.destroyed) {
      this._heroDishNode.y = this._heroDishBaseY + Math.sin(this._animTime * 2.4) * 5;
    }
  };

  constructor() {
    super('爆品研发');
    this.hideDefaultBg = true;
    this._codexWrap.addChild(this._codexHeader, this._codexScroll);
    this.body.addChild(this._sceneBackdrop, this._craftWrap, this._codexWrap);

    EventBus.on(EV.recipeChanged, () => { if (this.isOpen) this.rebuild(); });
    EventBus.on(EV.inspirationChanged, () => { if (this.isOpen) this.rebuild(); });
    EventBus.on(EV.shopChanged, () => { if (this.isOpen) this.rebuild(); });
  }

  /** 从产业页点击某家门店的镇店槽直达图鉴挂载 */
  openForShop(shopId: ShopId): void {
    this._targetShopForEquip = shopId;
    const discoveredCount = Object.values(GameState.save.discoveredRecipes ?? {}).filter((v) => v > 0).length;
    this._tab = discoveredCount > 0 ? 'codex' : 'craft';
    this._codexTab = 'owned';
    this.open();
  }

  protected override onOpen(): void {
    watchTextures(
      [
        ...ALL_RECIPE_LAB_TEXTURES,
        ...Object.values(SHOP_ICONS),
        ...Object.values(SHOP_BANNERS),
        UI_SLICES.v16PillIvoryGold,
        UI_SLICES.v16BtnCtaGold,
        UI_SLICES.v16BtnCtaAmber,
      ],
      () => {
        if (this.isOpen) this.rebuild();
      },
    );
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClose(): void {
    this._targetShopForEquip = null;
    this._heroDishNode = null;
    Game.ticker.remove(this._tickFn);
  }

  private _lastInspBuyCost = -1;

  protected override onMoneyChanged(): void {
    // 仅在灵感采购单价真的变化时才重建，杜绝被动秒赚每秒触发整页销毁重建
    if (this._tab === 'craft' && (GameState.save.inspiration ?? 0) <= 0) {
      const buyCost = inspirationBuyCost(baseIncomePerSec(GameState.save));
      if (buyCost !== this._lastInspBuyCost) {
        this.rebuild();
      }
    }
  }

  protected layoutBody(top: number, bottom: number): void {
    this._heroDishNode = null;
    this._craftWrap.visible = this._tab === 'craft';
    this._codexWrap.visible = this._tab === 'codex';

    const bodyH = bottom - top;
    const heroH = Math.max(492, Math.min(610, Math.round(bodyH * 0.435)));
    const cabinetTop = top + heroH;

    const marble = this._buildLayeredBackdrop(top, cabinetTop);

    if (this._tab === 'craft') {
      this._buildCraftExperience(top, cabinetTop, bottom, marble);
    } else {
      this._buildCodexGallery(top, bottom);
    }
  }

  /** 上明下深强分层背景：上=阳光法式大理石实景；下=纯净深可可丝绒柜 + 全游统一 2D 纤细双金线星芒边 */
  private _buildLayeredBackdrop(
    top: number,
    cabinetTop: number,
  ): { marbleBackY: number; marbleFrontY: number } {
    for (const c of this._sceneBackdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    if (this._tab !== 'craft') {
      const bg = new PIXI.Sprite(verticalGradientTexture(0xF6E8D0, 0xEFE0C6, 0xE6D3B3, 128));
      bg.width = W;
      bg.height = H;
      const topBand = new PIXI.Sprite(verticalGradientTexture(0x432920, 0x331E17, 0x261510, 64));
      topBand.width = W;
      topBand.height = top + 124;
      const goldTrim = new PIXI.Graphics()
        .beginFill(0xDFB668, 1)
        .drawRect(0, top + 122, W, 2.5)
        .endFill();
      this._sceneBackdrop.addChild(bg, topBand, goldTrim);
      return { marbleBackY: cabinetTop - 160, marbleFrontY: cabinetTop - 20 };
    }

    // 1. 下半屏深烘焙可可兜底
    const darkBase = new PIXI.Graphics()
      .beginFill(0x1E110D, 1)
      .drawRect(0, 0, W, H)
      .endFill();
    this._sceneBackdrop.addChild(darkBase);

    // 2. 上半屏阳光大理石工坊实景（scene_lab_atelier.jpg 为 750×760：大理石台面后沿 y=562、前沿 y=722、台唇底 y=756）
    const SRC_W = 750;
    const SRC_H = 760;
    const targetBottom = cabinetTop + 14;
    const artScale = Math.max(W / SRC_W, targetBottom / SRC_H);
    const artY = Math.min(0, targetBottom - SRC_H * artScale);
    const marbleBackY = Math.round(artY + 562 * artScale);
    const marbleFrontY = Math.min(cabinetTop - 8, Math.round(artY + 722 * artScale));

    const artSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyAtelier = (): void => {
      if (artSprite.destroyed) return;
      const primary = gameTexture(RECIPE_LAB_ASSETS.atelierBg);
      const fallback = gameTexture(RECIPE_LAB_ASSETS.stageBg);
      const tex = isTextureReady(primary) ? primary : isTextureReady(fallback) ? fallback : null;
      if (!tex) return;
      artSprite.texture = tex;
      const s = Math.max(W / tex.width, targetBottom / tex.height);
      artSprite.scale.set(s);
      artSprite.x = (W - tex.width * s) / 2;
      artSprite.y = Math.min(0, targetBottom - tex.height * s);
    };
    applyAtelier();
    whenTextureReady(RECIPE_LAB_ASSETS.atelierBg, applyAtelier);
    whenTextureReady(RECIPE_LAB_ASSETS.stageBg, applyAtelier);
    this._sceneBackdrop.addChild(artSprite);

    // 3. 顶部轻柔暖金薄雾，保证顶栏标题清晰通透
    const topMist = new PIXI.Sprite(verticalGradientTexture(0xFFFDF8, 0xFFF9EE, 0xFFF9EE, 64));
    topMist.width = W;
    topMist.height = top + 26;
    topMist.alpha = 0.46;
    this._sceneBackdrop.addChild(topMist);

    // 4. 下半屏纯净深可可丝绒展示柜（圆角轻浮 + 全游统一 2D 纤细双金线与 ✦ 四角星芒装饰，彻底去掉厚重巴洛克浮雕！）
    const cabH = H - cabinetTop + 36;
    const cabShadow = new PIXI.Graphics()
      .beginFill(0x1A0D08, 0.24)
      .drawRoundedRect(0, cabinetTop - 6, W, cabH, 30)
      .endFill();
    const cabMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();
    const cabFallback = new PIXI.Sprite(verticalGradientTexture(0x3D251C, 0x291712, 0x1B0F0C, 96));
    cabFallback.position.set(0, cabinetTop);
    cabFallback.width = W;
    cabFallback.height = cabH;
    cabFallback.mask = cabMask;

    const cabSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    cabSprite.mask = cabMask;
    const applyCabinet = (): void => {
      if (cabSprite.destroyed) return;
      const tex = gameTexture(RECIPE_LAB_ASSETS.cabinetBg);
      if (!isTextureReady(tex)) return;
      cabSprite.texture = tex;
      cabSprite.position.set(0, cabinetTop);
      cabSprite.width = W;
      cabSprite.height = cabH;
    };
    applyCabinet();
    whenTextureReady(RECIPE_LAB_ASSETS.cabinetBg, applyCabinet);

    // 全游统一纤细香槟双金线 + 居中 ✦ 精致星芒（2D 平面杂志风，绝不拉伸变形！）
    const trim = new PIXI.Graphics();
    trim.lineStyle(2.2, 0xDFB870, 0.96)
      .drawRoundedRect(1, cabinetTop + 1, W - 2, cabH, 28);
    trim.lineStyle(1.0, 0xF7DFAA, 0.38)
      .drawRoundedRect(9, cabinetTop + 9, W - 18, cabH - 12, 22);
    // 顶部正中央纤细金星徽（稳稳嵌于双金线夹层，绝不突兀凸出！）
    const starY = cabinetTop + 9;
    drawDiamondStar(trim, W / 2, starY, 6.5, 0xF5D488, 0.95);
    drawDiamondStar(trim, W / 2 - 20, starY, 3.6, 0xDFB870, 0.8);
    drawDiamondStar(trim, W / 2 + 20, starY, 3.6, 0xDFB870, 0.8);

    this._sceneBackdrop.addChild(cabShadow, cabMask, cabFallback, cabSprite, trim);
    return { marbleBackY, marbleFrontY };
  }

  /** ==================== 研发调配台（上明下深 + 精确对齐大理石台面） ==================== */
  private _buildCraftExperience(
    top: number,
    cabinetTop: number,
    bottom: number,
    marble: { marbleBackY: number; marbleFrontY: number },
  ): void {
    for (const c of this._craftWrap.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;

    // 1. 顶部 3 枚 v16 3D 金属镶钻浮角胶囊
    this._buildLuxuryCornerPills(top);

    // 2. 阳光窗景视觉 C 位：稳稳悬于大理石台面后沿上方（绝不与台面三槽互相碰撞！）
    const heroZoneTop = top + 50;
    const heroZoneBottom = marble.marbleBackY - 8;
    const heroCenterY = heroZoneTop + Math.round((heroZoneBottom - 70 - heroZoneTop) * 0.46);
    this._buildHeroCenterpiece(W / 2, heroCenterY, heroZoneBottom);

    // 3. 大理石台面三枚 3D 瓷金托盘槽：数学精准垂直居中于 [marbleBackY .. marbleFrontY] 大理石台面内！
    const pedRowY = Math.round((marble.marbleBackY + marble.marbleFrontY) * 0.5);
    const pedXs = [154, W / 2, W - 154];
    this._buildSculptedPedestals(pedXs, pedRowY);

    // 4. 珠宝柜顶部：亮香槟大标题 + 清晰秘方线索 + 一键填秘方（纤细双金线下 24px 舒展起排，任何机型绝不裁字！）
    const nextSig = this._pickGuidedSignature();
    const headerTop = cabinetTop + 22;
    const headerH = this._buildCabinetHeader(headerTop, nextSig);

    // 5. 珠宝柜主体：3×2 全 3D 精绘瓷金/玫瑰金浮雕展示框（放在深可可丝绒上，立体感炸裂！）
    const ctaAreaH = 104;
    const gridTop = headerTop + headerH + 6;
    const gridAvailH = Math.max(260, bottom - ctaAreaH - gridTop);
    this._buildSculptedIngredientGrid(gridTop, gridAvailH, nextSig);

    // 6. 底部唯一 3D 琉璃宝石大按钮（v16 立体金属按钮！）
    const comboKey = makeComboKey(this._selBase, this._selSoul, this._selHype);
    const knownLv = save.discoveredRecipes[comboKey] ?? 0;
    const insp = save.inspiration ?? 0;
    const buyCost = inspirationBuyCost(baseIncomePerSec(save));
    this._lastInspBuyCost = buyCost;

    let skin: 'amber' | 'gold' | 'disabled' = 'amber';
    let label = '✦ 开炉研发新品 · 1 灵感';
    let enabled = true;
    let onTap = (): void => this._doCraft();

    if (knownLv >= 5) {
      skin = 'disabled';
      label = '该配方已臻满阶 Lv.5';
      enabled = false;
    } else if (insp <= 0) {
      skin = 'gold';
      label = `采购 1 点灵感 · ¥${formatMoney(buyCost)}`;
      onTap = () => this._doBuyInspiration();
    } else if (knownLv > 0) {
      skin = 'gold';
      label = `✦ 精进至 Lv.${knownLv + 1} · 1 灵感`;
    }

    const ctaBtn = this._makeV16CtaButton(584, 78, skin, label, enabled, onTap);
    ctaBtn.position.set(W / 2, bottom - 46);
    this._craftWrap.addChild(ctaBtn);
    TutorialManager.registerTarget('recipe_lab.craft_btn', ctaBtn);
  }

  /** 顶部 3 枚 v16 立体香槟金镶钻胶囊（零代码画框！） */
  private _buildLuxuryCornerPills(top: number): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    const equippedCount = openShops.filter((s) => {
      const k = save.equippedRecipes?.[s.id];
      return Boolean(k && (save.discoveredRecipes?.[k] ?? 0) > 0);
    }).length;
    const missingCount = Math.max(0, openShops.length - equippedCount);
    const ownedCount = Object.values(save.discoveredRecipes ?? {}).filter((v) => v > 0).length;

    const pillH = 44;

    // 左 1：门店招牌入口（空缺时亮红点提示）
    const shopW = missingCount > 0 ? 186 : 158;
    const shopPill = this._makeV16Pill(shopW, pillH);
    shopPill.position.set(PAGE_PAD, top + 2);
    const sIco = makeStickerSprite(openShops[0] ? SHOP_ICONS[openShops[0].id] : ICONS.shop, 32, 32, true);
    sIco.position.set(28, pillH / 2);
    const sLbl = makeText(
      openShops.length > 0
        ? (missingCount > 0 ? `门店 ${equippedCount}/${openShops.length} 空缺` : `门店 ${equippedCount}/${openShops.length}`)
        : '门店招牌',
      17,
      missingCount > 0 ? COLORS.roseDeep : COLORS.ink,
      true,
    );
    sLbl.anchor.set(0, 0.5);
    sLbl.position.set(48, pillH / 2);
    shopPill.addChild(sIco, sLbl);
    if (missingCount > 0) {
      const dot = new PIXI.Graphics()
        .lineStyle(2, 0xFFFDF9, 1)
        .beginFill(COLORS.rose, 1)
        .drawCircle(shopW - 6, 6, 7.5)
        .endFill();
      shopPill.addChild(dot);
    }
    shopPill.on('pointertap', () => {
      AudioManager.play('ui_click');
      ShopEquipPickerModal.openShopOverview(() => {
        this._tab = 'craft';
        this.rebuild();
      });
    });

    // 左 2：图鉴入口
    const codexW = 142;
    const codexPill = this._makeV16Pill(codexW, pillH);
    codexPill.position.set(PAGE_PAD + shopW + 10, top + 2);
    const cIco = makeStickerSprite(RECIPE_LAB_ASSETS.notebook, 30, 30, true);
    cIco.position.set(26, pillH / 2);
    const cLbl = makeText(`图鉴 ${ownedCount}`, 17, COLORS.ink, true);
    cLbl.anchor.set(0, 0.5);
    cLbl.position.set(46, pillH / 2);
    codexPill.addChild(cIco, cLbl);
    codexPill.on('pointertap', () => {
      AudioManager.play('ui_click');
      this._tab = 'codex';
      this.rebuild();
    });

    // 右侧：灵感余量 + 快捷加号
    const inspW = 178;
    const inspPill = this._makeV16Pill(inspW, pillH);
    inspPill.position.set(W - PAGE_PAD - inspW, top + 2);
    const starIco = makeStickerSprite(ICONS.questStar, 30, 30, true);
    starIco.position.set(26, pillH / 2);
    const inspNum = makeNumText(`灵感 ${save.inspiration ?? 0}`, 18, COLORS.roseDeep);
    inspNum.anchor.set(0, 0.5);
    inspNum.position.set(46, pillH / 2);

    const plusBtn = new PIXI.Graphics()
      .beginFill(0xEBB958, 1)
      .drawCircle(inspW - 24, pillH / 2, 14)
      .endFill();
    const plusTxt = makeText('+', 20, 0x5C3A16, true);
    plusTxt.anchor.set(0.5);
    plusTxt.position.set(inspW - 24, pillH / 2 - 1);
    inspPill.addChild(starIco, inspNum, plusBtn, plusTxt);
    inspPill.on('pointertap', () => this._doBuyInspiration());

    this._craftWrap.addChild(shopPill, codexPill, inspPill);
  }

  private _makeV16Pill(w: number, h: number): PIXI.Container {
    const c = new PIXI.Container();
    c.addChild(createNineSlice2x(V16_PILL_SPEC, w, h, false));
    c.hitArea = new PIXI.Rectangle(-4, -4, w + 8, h + 8);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.on('pointerdown', () => c.scale.set(0.95));
    const up = (): void => { c.scale.set(1); };
    c.on('pointerup', up);
    c.on('pointerupoutside', up);
    return c;
  }

  /** v16 3D 琉璃宝石大按钮（立体倒角 + 高光 + 按压回弹） */
  private _makeV16CtaButton(
    w: number,
    h: number,
    skin: 'amber' | 'gold' | 'disabled',
    label: string,
    enabled: boolean,
    onTap: () => void,
  ): PIXI.Container {
    const btn = new PIXI.Container();
    const path = skin === 'amber'
      ? UI_SLICES.v16BtnCtaAmber
      : skin === 'gold'
        ? UI_SLICES.v16BtnCtaGold
        : UI_SLICES.btnMdDisabled;
    const spec = skin === 'disabled'
      ? { path, pad2x: 16, left2x: 102, top2x: 70, right2x: 102, bottom2x: 70 }
      : { path, pad2x: 8, left2x: 92, top2x: 42, right2x: 92, bottom2x: 42 };
    btn.addChild(createNineSlice2x(spec, w, h, true));

    const txt = skin === 'disabled'
      ? makeText(label, 24, 0x7E746B, true)
      : makeDisplayText(
          label,
          26,
          0xFFFFFF,
          skin === 'amber' ? 0x7E2D1D : 0x7A480B,
          3.8,
        );
    txt.anchor.set(0.5);
    txt.position.set(0, -1);
    btn.addChild(txt);

    btn.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    btn.eventMode = 'static';
    btn.cursor = enabled ? 'pointer' : 'default';
    btn.on('pointerdown', () => {
      if (!enabled) return;
      TweenManager.cancelTarget(btn.scale);
      btn.scale.set(0.95);
    });
    const up = (): void => {
      TweenManager.to({ target: btn.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    btn.on('pointerup', up);
    btn.on('pointerupoutside', up);
    btn.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play(enabled ? 'ui_click' : 'ui_deny');
      if (enabled) onTap();
    });
    return btn;
  }

  /** 阳光展台正中央视觉 C 位：超大悬浮成品 / 神秘餐盖 + 极清大字菜名与收益 */
  private _buildHeroCenterpiece(cx: number, dishY: number, maxBottomY: number): void {
    const save = GameState.save;
    const comboKey = makeComboKey(this._selBase, this._selSoul, this._selHype);
    const knownLv = save.discoveredRecipes[comboKey] ?? 0;
    const knownRecipe = knownLv > 0 ? resolveRecipe(comboKey, knownLv) : null;

    const dishSz = Math.min(188, Math.max(150, Math.round((maxBottomY - dishY + 56) * 0.88)));

    const aura = new PIXI.Graphics()
      .beginFill(knownRecipe ? 0xFFF2C8 : 0xFFE6D9, 0.45)
      .drawCircle(cx, dishY, dishSz * 0.62)
      .endFill()
      .beginFill(0xFFFDF8, 0.62)
      .drawCircle(cx, dishY, dishSz * 0.46)
      .endFill();
    drawDiamondStar(aura, cx - dishSz * 0.56, dishY - dishSz * 0.32, 7, 0xEBB958, 0.92);
    drawDiamondStar(aura, cx + dishSz * 0.54, dishY - dishSz * 0.24, 5.5, 0xE46C5E, 0.85);
    this._craftWrap.addChild(aura);

    const floatNode = new PIXI.Container();
    floatNode.position.set(cx, dishY);
    const artPath = knownRecipe ? recipeIconPath(comboKey) : RECIPE_LAB_ASSETS.mysteryCloche;
    floatNode.addChild(makeStickerSprite(artPath, dishSz, dishSz, true));

    const shadow = new PIXI.Graphics()
      .beginFill(0x7C5934, 0.16)
      .drawEllipse(cx, dishY + dishSz * 0.44, dishSz * 0.34, 9)
      .endFill();
    this._craftWrap.addChild(shadow, floatNode);
    this._heroDishNode = floatNode;
    this._heroDishBaseY = dishY;

    floatNode.hitArea = new PIXI.Rectangle(-dishSz * 0.55, -dishSz * 0.55, dishSz * 1.1, dishSz * 1.1);
    floatNode.eventMode = 'static';
    floatNode.cursor = 'pointer';
    floatNode.on('pointertap', () => {
      AudioManager.play('ui_click');
      if (knownRecipe) {
        void showRecipeRevealModal({
          recipe: knownRecipe,
          isNew: false,
          rosesGained: 0,
          autoShopId: this._findEquippedShop(comboKey),
        });
      } else {
        ToastManager.show('点底部「开炉研发新品」即可揭晓神秘餐盖下的镇店佳作！');
      }
    });

    const titleY = Math.min(maxBottomY - 36, dishY + dishSz * 0.5 + 12);

    if (knownRecipe) {
      const titleRow = new PIXI.Container();
      const gs = GRADE_STYLE[knownRecipe.grade];
      const gPillW = knownRecipe.grade === 'SS' ? 52 : 40;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(0, -15, gPillW, 30, 15)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 17, 0xFFFFFF, gs.stroke, 2.2);
      gTxt.anchor.set(0.5);
      gTxt.position.set(gPillW / 2, 0);

      const nameTxt = makeText(knownRecipe.name, 29, COLORS.ink, true);
      this._addLightHalo(nameTxt);
      nameTxt.anchor.set(0, 0.5);
      nameTxt.position.set(gPillW + 10, 0);

      const lvTxt = makeNumText(`Lv.${knownLv}`, 20, COLORS.goldDeep);
      this._addLightHalo(lvTxt);
      lvTxt.anchor.set(0, 0.5);
      lvTxt.position.set(gPillW + 10 + nameTxt.width + 10, 1);

      const totalW = gPillW + 10 + nameTxt.width + 10 + lvTxt.width;
      titleRow.addChild(gBg, gTxt, nameTxt, lvTxt);
      titleRow.position.set(cx - totalW / 2, titleY);
      this._craftWrap.addChild(titleRow);

      const effTxt = makeText(`${formatRecipeBuff(knownRecipe)}  ·  客单 +15%`, 20, COLORS.roseDeep, true);
      this._addLightHalo(effTxt);
      effTxt.anchor.set(0.5);
      effTxt.position.set(cx, titleY + 34);
      this._craftWrap.addChild(effTxt);
    } else {
      const nameTxt = makeText('神秘待揭晓配方', 28, COLORS.ink, true);
      this._addLightHalo(nameTxt);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cx, titleY);

      const subTxt = makeText('选好台面三料 · 点击底部开炉研发新品', 18, COLORS.roseDeep, true);
      this._addLightHalo(subTxt);
      subTxt.anchor.set(0.5);
      subTxt.position.set(cx, titleY + 33);
      this._craftWrap.addChild(nameTxt, subTxt);
    }
  }

  private _addLightHalo(t: PIXI.Text): void {
    t.style.stroke = 0xFFFDF8;
    t.style.strokeThickness = 4.2;
    t.style.lineJoin = 'round';
  }

  /** 大理石台面三枚 3D 精绘瓷金/玫瑰金雕花托盘槽（零代码硬绘圆圈与丑红方块！） */
  private _buildSculptedPedestals(xs: number[], centerY: number): void {
    const baseDef = RECIPE_BASES.find((b) => b.id === this._selBase) ?? RECIPE_BASES[0];
    const soulDef = RECIPE_SOULS.find((s) => s.id === this._selSoul) ?? RECIPE_SOULS[0];
    const hypeDef = RECIPE_HYPES.find((p) => p.id === this._selHype) ?? RECIPE_HYPES[0];
    const defs: IngredientDef[] = [baseDef, soulDef, hypeDef];

    SLOT_META.forEach((slot, idx) => {
      const def = defs[idx];
      const on = this._activeSlot === slot.kind;
      const cx = xs[idx];

      const ped = new PIXI.Container();
      ped.position.set(cx, centerY + (on ? -3 : 0));

      const dishSz = on ? 106 : 94;
      // 轻柔大理石桌面接触投影
      const sh = new PIXI.Graphics()
        .beginFill(0x5E4125, on ? 0.22 : 0.14)
        .drawEllipse(0, dishSz * 0.42, dishSz * 0.36, 8)
        .endFill();

      // 3D 精绘瓷金/玫瑰金镶钻圆托盘！
      const dishArt = makeStickerSprite(
        on ? RECIPE_LAB_ASSETS.slotActive : RECIPE_LAB_ASSETS.slotIdle,
        dishSz,
        dishSz,
        true,
      );
      dishArt.position.set(0, -2);

      const icoSz = on ? 66 : 58;
      const ico = makeStickerSprite(ingredientIconPath(def.id), icoSz, icoSz, true);
      ico.position.set(0, -2);

      // 清晰精炼的步骤文字（无丑方块！）+ 清晰食材大名（全部稳稳居中在大理石台面带内！）
      const stepTxt = makeText(
        `${slot.num}${slot.short}`,
        15,
        on ? COLORS.roseDeep : COLORS.goldDeep,
        true,
      );
      this._addLightHalo(stepTxt);
      stepTxt.anchor.set(0.5);
      stepTxt.position.set(0, -dishSz * 0.5 - 6);

      const nameTxt = makeText(def.name, 17, on ? COLORS.roseDeep : COLORS.ink, true);
      this._addLightHalo(nameTxt);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(0, dishSz * 0.5 + 8);
      if (nameTxt.width > 164) nameTxt.scale.set(164 / nameTxt.width);

      ped.addChild(sh, dishArt, ico, stepTxt, nameTxt);
      ped.hitArea = new PIXI.Rectangle(-78, -dishSz * 0.5 - 18, 156, dishSz + 42);
      ped.eventMode = 'static';
      ped.cursor = 'pointer';
      ped.on('pointertap', () => {
        AudioManager.play('ui_click');
        if (this._activeSlot === slot.kind) return;
        this._activeSlot = slot.kind;
        this.rebuild();
      });

      if (this._bounceSlot === slot.kind) {
        ped.scale.set(0.84);
        TweenManager.to({ target: ped.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });
      }
      this._craftWrap.addChild(ped);

      if (idx < 2) {
        const plusX = (xs[idx] + xs[idx + 1]) / 2;
        const plus = makeText('+', 26, COLORS.goldDeep, true);
        this._addLightHalo(plus);
        plus.anchor.set(0.5);
        plus.position.set(plusX, centerY - 6);
        this._craftWrap.addChild(plus);
      }
    });
    this._bounceSlot = null;
  }

  private _pickGuidedSignature(): SignatureRecipeDef | null {
    const save = GameState.save;
    const undiscovered = SIGNATURE_RECIPES.filter((r) => !(save.discoveredRecipes[r.comboKey] > 0));
    if (undiscovered.length === 0) return null;
    const ready = undiscovered.find((sig) => {
      const triple = findIngredients(sig.comboKey);
      return Boolean(triple && triple.every((ing) => save.netWorth >= ing.unlockNetWorth));
    });
    return ready ?? undiscovered[0];
  }

  /** 深可可丝绒柜顶栏：亮象牙香槟金大字标题 + 清晰线索行 + 一键填秘方（高对比零框！） */
  private _buildCabinetHeader(y: number, guidedSig: SignatureRecipeDef | null): number {
    const W = Game.logicWidth;
    const save = GameState.save;
    const activeMeta = SLOT_META.find((s) => s.kind === this._activeSlot) ?? SLOT_META[0];
    const stepIdx = this._activeSlot === 'base' ? 1 : this._activeSlot === 'soul' ? 2 : 3;

    const titleTxt = makeText(activeMeta.title, 25, 0xFFF5DF, true);
    titleTxt.anchor.set(0, 0.5);
    titleTxt.position.set(28, y + 18);

    const stepTxt = makeNumText(`${stepIdx}/3`, 20, 0xFFB094);
    stepTxt.anchor.set(0, 0.5);
    stepTxt.position.set(28 + titleTxt.width + 10, y + 19);
    this._craftWrap.addChild(titleTxt, stepTxt);

    const guidedTriple = guidedSig ? findIngredients(guidedSig.comboKey) : null;
    const canQuickFill = Boolean(
      guidedSig
      && guidedTriple
      && guidedTriple.every((ing) => save.netWorth >= ing.unlockNetWorth),
    );
    const alreadyFilled = Boolean(
      guidedTriple
      && guidedTriple[0].id === this._selBase
      && guidedTriple[1].id === this._selSoul
      && guidedTriple[2].id === this._selHype,
    );

    const linkLabel = canQuickFill && !alreadyFilled ? '✦ 一键填秘方 ›' : '全部秘方 ›';
    const linkNode = new PIXI.Container();
    const linkTxt = makeText(linkLabel, 19, 0xFFE08C, true);
    linkTxt.anchor.set(1, 0.5);
    linkTxt.position.set(W - 28, y + 18);
    linkNode.addChild(linkTxt);
    linkNode.hitArea = new PIXI.Rectangle(W - 28 - linkTxt.width - 16, y - 2, linkTxt.width + 32, 42);
    linkNode.eventMode = 'static';
    linkNode.cursor = 'pointer';
    linkNode.on('pointertap', () => {
      AudioManager.play('ui_click');
      if (canQuickFill && !alreadyFilled && guidedTriple) {
        this._selBase = guidedTriple[0].id;
        this._selSoul = guidedTriple[1].id;
        this._selHype = guidedTriple[2].id;
        this._bounceSlot = this._activeSlot;
        ToastManager.show('已按外婆手札备齐三料，点击底部「开炉研发新品」！', 'success');
        this.rebuild();
      } else {
        this._tab = 'codex';
        this._codexTab = 'signatures';
        this.rebuild();
      }
    });
    this._craftWrap.addChild(linkNode);

    // 清晰高对比线索行（落在深可可绒面上，暖象牙+亮翡翠绿，一眼看清！）
    const clueY = y + 50;
    if (guidedSig && guidedTriple) {
      const row = new PIXI.Container();
      row.position.set(28, clueY);
      const book = makeStickerSprite(RECIPE_LAB_ASSETS.notebook, 26, 26, true);
      book.position.set(13, 0);
      row.addChild(book);

      let cx = 32;
      const prefix = makeText('秘方线索：', 17, 0xDEC8A8, true);
      prefix.anchor.set(0, 0.5);
      prefix.position.set(cx, 0);
      row.addChild(prefix);
      cx += prefix.width;

      const selectedIds = [this._selBase, this._selSoul, this._selHype];
      guidedTriple.forEach((ing, i) => {
        const matched = selectedIds[i] === ing.id;
        const locked = save.netWorth < ing.unlockNetWorth;
        const t = makeText(
          matched ? `✓${ing.name}` : ing.name,
          17,
          matched ? 0x7FF0AA : locked ? 0x9F8B78 : 0xFFF4DC,
          true,
        );
        t.anchor.set(0, 0.5);
        t.position.set(cx, 0);
        row.addChild(t);
        cx += t.width;
        if (i < 2) {
          const sep = makeText(' + ', 16, 0xB89B78);
          sep.anchor.set(0, 0.5);
          sep.position.set(cx, 0);
          row.addChild(sep);
          cx += sep.width;
        }
      });

      const maxRowW = W - 56;
      if (cx > maxRowW) row.scale.set(maxRowW / cx);
      this._craftWrap.addChild(row);
    } else {
      const doneTxt = makeText('✦ 14 款传世秘方已全数收录 · 重复调配可精进至满阶 Lv.5', 17, 0xF7DA96, true);
      doneTxt.anchor.set(0, 0.5);
      doneTxt.position.set(28, clueY);
      this._craftWrap.addChild(doneTxt);
    }

    return 68;
  }

  /** 深可可丝绒柜内 3×2 全 3D 精绘瓷金/玫瑰金浮雕展示框（零代码画框！） */
  private _buildSculptedIngredientGrid(y: number, availH: number, guidedSig: SignatureRecipeDef | null): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const pool = this._activeSlot === 'base'
      ? RECIPE_BASES
      : this._activeSlot === 'soul'
        ? RECIPE_SOULS
        : RECIPE_HYPES;
    const selectedId = this._activeSlot === 'base'
      ? this._selBase
      : this._activeSlot === 'soul'
        ? this._selSoul
        : this._selHype;

    const guidedTriple = guidedSig ? findIngredients(guidedSig.comboKey) : null;
    const guidedTargetId = guidedTriple
      ? (this._activeSlot === 'base' ? guidedTriple[0].id : this._activeSlot === 'soul' ? guidedTriple[1].id : guidedTriple[2].id)
      : null;

    const padX = 24;
    const gapX = 14;
    const gapY = 12;
    const maxW = Math.floor((W - padX * 2 - gapX * 2) / 3);
    // 严格贴合精绘卡框黄金比例 320:350，杜绝拉伸变形！
    const maxH = Math.floor((availH - gapY) / 2);
    const tileRatio = 350 / 320;
    const cellW = Math.min(maxW, Math.floor(maxH / tileRatio));
    const cellH = Math.round(cellW * tileRatio);
    const totalW = cellW * 3 + gapX * 2;
    const startX = Math.floor((W - totalW) / 2);
    const startY = y + Math.max(0, Math.floor((availH - (cellH * 2 + gapY)) / 2));

    pool.forEach((item, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const unlocked = save.netWorth >= item.unlockNetWorth;
      const active = item.id === selectedId;
      const isClueMatch = unlocked && !active && item.id === guidedTargetId;

      const cell = new PIXI.Container();
      cell.position.set(startX + col * (cellW + gapX), startY + row * (cellH + gapY));

      // 1. 3D 精绘瓷金 / 玫瑰金浮雕展示框（满铺卡槽！）
      const framePath = active ? RECIPE_LAB_ASSETS.tileActive : RECIPE_LAB_ASSETS.tileIdle;
      const frame = new PIXI.Sprite(PIXI.Texture.EMPTY);
      const fitFrame = (): void => {
        if (frame.destroyed) return;
        const tex = gameTexture(framePath);
        if (!isTextureReady(tex)) return;
        frame.texture = tex;
        frame.width = cellW;
        frame.height = cellH;
      };
      fitFrame();
      whenTextureReady(framePath, fitFrame);
      if (!unlocked) {
        applyGray(frame);
        frame.alpha = 0.62;
      }
      cell.addChild(frame);

      // 2. 食材插画精准坐落于卡框上半部的立体凹槽圆盘中央（y ≈ 40.5%）
      const artCenterY = Math.round(cellH * 0.405);
      const iconSz = Math.round(cellW * 0.54);
      const ico = makeStickerSprite(ingredientIconPath(item.id), iconSz, iconSz, true);
      ico.position.set(cellW / 2, artCenterY);
      if (!unlocked) {
        applyGray(ico);
        ico.alpha = 0.52;
      }
      cell.addChild(ico);

      // 3. 高阶原料星级（左上内框）
      if (item.affinity >= 3) {
        const stars = makeText('★'.repeat(item.affinity - 1), 16, unlocked ? 0xC9841E : COLORS.inkMuted, true);
        stars.position.set(Math.round(cellW * 0.11), Math.round(cellH * 0.08));
        cell.addChild(stars);
      }

      // 4. 右上角精炼角标（选中红金勾 / 秘方金标 / 锁）
      if (active) {
        const ck = new PIXI.Graphics()
          .lineStyle(2, 0xFFF7E2, 1)
          .beginFill(COLORS.rose, 1)
          .drawCircle(cellW - 24, 24, 14)
          .endFill();
        const ckTxt = makeText('✓', 17, 0xFFFFFF, true);
        ckTxt.anchor.set(0.5);
        ckTxt.position.set(cellW - 24, 24);
        cell.addChild(ck, ckTxt);
      } else if (isClueMatch) {
        const clueTag = new PIXI.Graphics()
          .lineStyle(1.4, 0xFFF5D4, 1)
          .beginFill(0xD88F24, 1)
          .drawRoundedRect(cellW - 60, 12, 48, 24, 12)
          .endFill();
        const clueTxt = makeText('秘方', 14, 0xFFFFFF, true);
        clueTxt.anchor.set(0.5);
        clueTxt.position.set(cellW - 36, 24);
        cell.addChild(clueTag, clueTxt);
      } else if (!unlocked) {
        const lock = makeStickerSprite(ICONS.lock, 32, 32, true);
        lock.position.set(cellW - 26, 26);
        cell.addChild(lock);
      }

      // 5. 底部雕塑铭牌带内：大号清晰食材名 + 极简 4 字增益（落位精准在 74%~88% 铭牌区内！）
      const nameTxt = makeText(
        item.name,
        20,
        unlocked ? (active ? COLORS.roseDeep : COLORS.ink) : COLORS.inkMuted,
        true,
      );
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cellW / 2, Math.round(cellH * 0.765));
      if (nameTxt.width > cellW * 0.80) nameTxt.scale.set((cellW * 0.80) / nameTxt.width);
      cell.addChild(nameTxt);

      const subStr = unlocked ? SHORT_BUFF[item.buffBias] : `¥${formatMoney(item.unlockNetWorth)}解锁`;
      const subTxt = makeText(
        subStr,
        15,
        active ? COLORS.rose : unlocked ? COLORS.goldDeep : COLORS.inkMuted,
        true,
      );
      subTxt.anchor.set(0.5);
      subTxt.position.set(cellW / 2, Math.round(cellH * 0.875));
      if (subTxt.width > cellW * 0.80) subTxt.scale.set((cellW * 0.80) / subTxt.width);
      cell.addChild(subTxt);

      cell.hitArea = new PIXI.Rectangle(0, 0, cellW, cellH);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.on('pointerdown', () => { if (unlocked) cell.scale.set(0.96); });
      const up = (): void => { cell.scale.set(1); };
      cell.on('pointerup', up);
      cell.on('pointerupoutside', up);
      cell.on('pointertap', () => {
        if (!unlocked) {
          ToastManager.show(`身价达到 ¥${formatMoney(item.unlockNetWorth)} 解锁「${item.name}」`);
          return;
        }
        AudioManager.play('ui_click');
        this._bounceSlot = this._activeSlot;
        if (this._activeSlot === 'base') this._selBase = item.id;
        else if (this._activeSlot === 'soul') this._selSoul = item.id;
        else this._selHype = item.id;
        this.rebuild();
      });

      this._craftWrap.addChild(cell);
    });
  }

  /** ==================== 镇店图鉴（深胡桃顶栏 + 3D 藏品画廊） ==================== */
  private _buildCodexGallery(top: number, bottom: number): void {
    for (const c of this._codexHeader.removeChildren()) c.destroy({ children: true });
    for (const c of this._codexScroll.content.removeChildren()) c.destroy({ children: true });

    const W = Game.logicWidth;
    const fullW = W - PAGE_PAD * 2;
    const save = GameState.save;
    const buffs = computeRecipeBuffs(save);

    const discoveredList: ResolvedRecipe[] = Object.entries(save.discoveredRecipes ?? {})
      .filter(([, lv]) => lv > 0)
      .map(([k, lv]) => resolveRecipe(k, lv));
    const gradeRank: Record<RecipeGrade, number> = { SS: 4, S: 3, A: 2, B: 1 };
    discoveredList.sort((a, b) => gradeRank[b.grade] - gradeRank[a.grade] || b.level - a.level);

    const sigSolved = SIGNATURE_RECIPES.filter((r) => (save.discoveredRecipes[r.comboKey] ?? 0) > 0).length;

    // 1. 深可可顶栏：左侧 v16 返回研发台金属胶囊 + 右侧亮金帝国收益汇总
    const backPill = this._makeV16Pill(174, 44);
    backPill.position.set(PAGE_PAD, top + 6);
    const backTxt = makeText('‹ 返回研发台', 18, COLORS.roseDeep, true);
    backTxt.anchor.set(0.5);
    backTxt.position.set(87, 22);
    backPill.addChild(backTxt);
    backPill.on('pointertap', () => {
      AudioManager.play('ui_click');
      this._tab = 'craft';
      this.rebuild();
    });

    const bonusTxt = makeText(
      `全图鉴帝国收益 +${Math.round(buffs.collectionEmpireBonus * 100)}%`,
      19,
      0xF9DC92,
      true,
    );
    bonusTxt.anchor.set(1, 0.5);
    bonusTxt.position.set(W - PAGE_PAD, top + 28);
    this._codexHeader.addChild(backPill, bonusTxt);

    // 2. 深色顶栏下的双段导航（高对比亮金下划线）
    const tabY = top + 66;
    const tabH = 52;
    const tabDefs: [CodexTab, string][] = [
      ['owned', `已研发 (${discoveredList.length})`],
      ['signatures', `传世秘方 (${sigSolved}/${SIGNATURE_RECIPES.length})`],
    ];
    const halfW = fullW / 2;
    tabDefs.forEach(([key, label], i) => {
      const on = this._codexTab === key;
      const tWrap = new PIXI.Container();
      tWrap.position.set(PAGE_PAD + i * halfW, tabY);
      const t = makeText(label, 22, on ? 0xFFF6DF : 0xB89E84, true);
      t.anchor.set(0.5);
      t.position.set(halfW / 2, tabH / 2 - 2);
      tWrap.addChild(t);
      if (on) {
        const bar = new PIXI.Graphics()
          .beginFill(0xF2C263, 1)
          .drawRoundedRect(halfW / 2 - 64, tabH - 6, 128, 5, 2.5)
          .endFill();
        tWrap.addChild(bar);
      }
      tWrap.hitArea = new PIXI.Rectangle(0, 0, halfW, tabH);
      tWrap.eventMode = 'static';
      tWrap.cursor = 'pointer';
      tWrap.on('pointertap', () => {
        if (this._codexTab === key) return;
        AudioManager.play('ui_click');
        this._codexTab = key;
        this.rebuild();
      });
      this._codexHeader.addChild(tWrap);
    });

    // 3. 画廊滚动区
    const listTop = top + 140;
    this._codexScroll.position.set(PAGE_PAD, listTop);
    this._codexScroll.setViewport(fullW, Math.max(240, bottom - listTop));

    if (this._codexTab === 'owned') {
      this._renderOwnedGallery(discoveredList, fullW);
    } else {
      this._renderSignatureList(fullW);
    }
  }

  /** 2 列 3D 精绘雕金藏品画廊（已研发爆品） */
  private _renderOwnedGallery(list: ResolvedRecipe[], fullW: number): void {
    if (list.length === 0) {
      const cloche = makeStickerSprite(RECIPE_LAB_ASSETS.mysteryCloche, 152, 152, true);
      cloche.position.set(fullW / 2, 120);
      const tip = makeText('尚未研发出招牌爆品', 23, COLORS.ink, true);
      tip.anchor.set(0.5);
      tip.position.set(fullW / 2, 224);
      const btn = this._makeV16CtaButton(320, 68, 'amber', '去研发第一款', true, () => {
        this._tab = 'craft';
        this.rebuild();
      });
      btn.position.set(fullW / 2, 304);
      this._codexScroll.content.addChild(cloche, tip, btn);
      this._codexScroll.setContentHeight(380);
      return;
    }

    const gap = 16;
    const cardW = Math.floor((fullW - gap) / 2);
    const cardH = 342;

    list.forEach((rec, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const equippedShopId = this._findEquippedShop(rec.comboKey);

      const card = new PIXI.Container();
      card.position.set(col * (cardW + gap), 8 + row * (cardH + gap));

      // 3D 精绘瓷金/玫瑰金展示框做底
      const framePath = equippedShopId ? RECIPE_LAB_ASSETS.tileActive : RECIPE_LAB_ASSETS.tileIdle;
      const frame = new PIXI.Sprite(PIXI.Texture.EMPTY);
      const fitFrame = (): void => {
        if (frame.destroyed) return;
        const tex = gameTexture(framePath);
        if (!isTextureReady(tex)) return;
        frame.texture = tex;
        frame.width = cardW;
        frame.height = cardH;
      };
      fitFrame();
      whenTextureReady(framePath, fitFrame);
      card.addChild(frame);

      const gs = GRADE_STYLE[rec.grade];
      const gPillW = rec.grade === 'SS' ? 54 : 42;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(26, 24, gPillW, 28, 14)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 16, 0xFFFFFF, gs.stroke, 2.0);
      gTxt.anchor.set(0.5);
      gTxt.position.set(26 + gPillW / 2, 38);

      const lvPill = new PIXI.Graphics()
        .beginFill(0x3E251B, 0.92)
        .drawRoundedRect(cardW - 88, 24, 62, 28, 14)
        .endFill();
      const lvTxt = makeNumText(`Lv.${rec.level}`, 16, 0xFFE6A6);
      lvTxt.anchor.set(0.5);
      lvTxt.position.set(cardW - 57, 38);
      card.addChild(gBg, gTxt, lvPill, lvTxt);

      // 成品大插画坐落于上半圆盘
      const dish = makeStickerSprite(recipeIconPath(rec.comboKey), 146, 146, true);
      dish.position.set(cardW / 2, 126);
      card.addChild(dish);

      // 菜名 + 核心收益大字
      const nameTxt = makeText(rec.name, 22, COLORS.ink, true);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cardW / 2, 220);
      if (nameTxt.width > cardW - 40) nameTxt.scale.set((cardW - 40) / nameTxt.width);

      const buffTxt = makeText(formatRecipeBuff(rec), 17, COLORS.roseDeep, true);
      buffTxt.anchor.set(0.5);
      buffTxt.position.set(cardW / 2, 250);
      if (buffTxt.width > cardW - 40) buffTxt.scale.set((cardW - 40) / buffTxt.width);
      card.addChild(nameTxt, buffTxt);

      const hitTop = new PIXI.Container();
      hitTop.hitArea = new PIXI.Rectangle(0, 0, cardW, 266);
      hitTop.eventMode = 'static';
      hitTop.cursor = 'pointer';
      hitTop.on('pointertap', () => {
        if (this._codexScroll.dragging) return;
        AudioManager.play('ui_click');
        void showRecipeRevealModal({
          recipe: rec,
          isNew: false,
          rosesGained: 0,
          autoShopId: equippedShopId,
        });
      });
      card.addChild(hitTop);

      // 底部清晰上架 / 门店按钮
      const actH = 48;
      const actW = cardW - 44;
      const actWrap = new PIXI.Container();
      actWrap.position.set(22, cardH - actH - 22);
      if (equippedShopId) {
        const shopName = shopById(equippedShopId).name;
        const abg = new PIXI.Graphics()
          .beginFill(0xE8F7EE, 1)
          .lineStyle(1.5, COLORS.mint, 0.85)
          .drawRoundedRect(0, 0, actW, actH, 24)
          .endFill();
        const sIco = makeStickerSprite(SHOP_ICONS[equippedShopId], 32, 32, true);
        sIco.position.set(28, actH / 2);
        const aTxt = makeText(`${shopName} · 更换`, 17, COLORS.mint, true);
        aTxt.anchor.set(0, 0.5);
        aTxt.position.set(50, actH / 2);
        if (aTxt.width > actW - 64) aTxt.scale.set((actW - 64) / aTxt.width);
        actWrap.addChild(abg, sIco, aTxt);
      } else {
        const abg = new PIXI.Graphics()
          .beginFill(COLORS.rose, 1)
          .drawRoundedRect(0, 0, actW, actH, 24)
          .endFill();
        const aTxt = makeText(
          this._targetShopForEquip ? `挂至${shopById(this._targetShopForEquip).name}` : '上架门店',
          18,
          0xFFFFFF,
          true,
        );
        aTxt.anchor.set(0.5);
        aTxt.position.set(actW / 2, actH / 2);
        actWrap.addChild(abg, aTxt);
      }
      actWrap.hitArea = new PIXI.Rectangle(0, 0, actW, actH);
      actWrap.eventMode = 'static';
      actWrap.cursor = 'pointer';
      actWrap.on('pointertap', () => {
        if (this._codexScroll.dragging) return;
        AudioManager.play('ui_click');
        this._pickShopToEquip(rec);
      });
      card.addChild(actWrap);

      this._codexScroll.content.addChild(card);
    });

    const totalRows = Math.ceil(list.length / 2);
    this._codexScroll.setContentHeight(totalRows * (cardH + gap) + 16);
  }

  /** 传世秘方手札清单：完整原料图文 + 一键备料 */
  private _renderSignatureList(fullW: number): void {
    const save = GameState.save;
    const ordered = [...SIGNATURE_RECIPES].sort((a, b) => {
      const aDone = (save.discoveredRecipes[a.comboKey] ?? 0) > 0 ? 1 : 0;
      const bDone = (save.discoveredRecipes[b.comboKey] ?? 0) > 0 ? 1 : 0;
      return aDone - bDone;
    });

    const cardH = 148;
    const gap = 14;

    ordered.forEach((sig, idx) => {
      const lv = save.discoveredRecipes[sig.comboKey] ?? 0;
      const unlocked = lv > 0;
      const triple = findIngredients(sig.comboKey);
      const maxNeedWorth = triple ? Math.max(...triple.map((i) => i.unlockNetWorth)) : 0;
      const canPrep = !unlocked && Boolean(triple && save.netWorth >= maxNeedWorth);

      const row = new PIXI.Container();
      row.position.set(0, idx * (cardH + gap));

      const bg = new PIXI.Graphics()
        .beginFill(0x5E4125, 0.09)
        .drawRoundedRect(0, 4, fullW, cardH, 24)
        .endFill()
        .lineStyle(1.6, unlocked ? 0xDFB870 : 0xE2CCA8, 1)
        .beginFill(unlocked ? 0xFFFDF8 : 0xFAF3E6, 1)
        .drawRoundedRect(0, 0, fullW, cardH, 24)
        .endFill();
      row.addChild(bg);

      const dishPlate = makeStickerSprite(
        unlocked ? RECIPE_LAB_ASSETS.slotActive : RECIPE_LAB_ASSETS.slotIdle,
        104,
        104,
        true,
      );
      dishPlate.position.set(72, cardH / 2);
      const art = makeStickerSprite(
        unlocked ? recipeIconPath(sig.comboKey) : RECIPE_LAB_ASSETS.mysteryCloche,
        82,
        82,
        true,
      );
      art.position.set(72, cardH / 2);

      const gs = GRADE_STYLE[sig.grade];
      const gW = sig.grade === 'SS' ? 48 : 36;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(14, 14, gW, 26, 13)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 15, 0xFFFFFF, gs.stroke, 1.8);
      gTxt.anchor.set(0.5);
      gTxt.position.set(14 + gW / 2, 27);
      row.addChild(dishPlate, art, gBg, gTxt);

      const midX = 140;
      if (unlocked) {
        const rec = resolveRecipe(sig.comboKey, lv);
        const title = makeText(`${rec.name}  Lv.${lv}`, 23, COLORS.ink, true);
        title.position.set(midX, 20);
        const buff = makeText(formatRecipeBuff(rec), 18, COLORS.roseDeep, true);
        buff.position.set(midX, 56);
        row.addChild(title, buff);
      } else {
        const title = makeText('传世秘方 · 待破译', 21, COLORS.ink, true);
        title.position.set(midX, 20);
        const rose = makeText(`首创赠 +${sig.roseReward} 玫瑰`, 17, COLORS.roseDeep, true);
        rose.position.set(midX + title.width + 12, 23);
        row.addChild(title, rose);
      }

      if (triple) {
        const chainY = unlocked ? 108 : 96;
        const slotStride = 132;
        const maxLblW = slotStride - 40;
        triple.forEach((ing, i) => {
          const icX = midX + 18 + i * slotStride;
          const ic = makeStickerSprite(ingredientIconPath(ing.id), 36, 36, true);
          ic.position.set(icX, chainY);
          const ingOk = save.netWorth >= ing.unlockNetWorth;
          if (!ingOk) {
            applyGray(ic);
            ic.alpha = 0.5;
          }
          const lbl = makeText(ing.name, 16, ingOk ? COLORS.ink : COLORS.inkMuted, ingOk);
          lbl.anchor.set(0, 0.5);
          lbl.position.set(icX + 20, chainY);
          if (lbl.width > maxLblW) lbl.scale.set(maxLblW / lbl.width);
          row.addChild(ic, lbl);
        });
      }

      const btnX = fullW - 86;
      if (unlocked) {
        const rec = resolveRecipe(sig.comboKey, lv);
        const eqShop = this._findEquippedShop(sig.comboKey);
        const btn = new Button({
          width: 140,
          height: 50,
          variant: eqShop ? 'cream' : 'rose',
          fontSize: 18,
          label: eqShop ? shopById(eqShop).name : '上架门店',
          onTap: () => {
            if (this._codexScroll.dragging) return;
            this._pickShopToEquip(rec);
          },
        });
        btn.position.set(btnX, cardH / 2);
        row.addChild(btn);
      } else if (canPrep && triple) {
        const btn = new Button({
          width: 140,
          height: 52,
          variant: 'rose',
          fontSize: 18,
          label: '一键备料',
          onTap: () => {
            if (this._codexScroll.dragging) return;
            this._selBase = triple[0].id;
            this._selSoul = triple[1].id;
            this._selHype = triple[2].id;
            this._tab = 'craft';
            this._activeSlot = 'base';
            ToastManager.show('已备好秘方原料，点击底部「开炉研发新品」！', 'success');
            this.rebuild();
          },
        });
        btn.position.set(btnX, cardH / 2);
        row.addChild(btn);
      } else {
        const lockTxt = makeText(`身价\n¥${formatMoney(maxNeedWorth)}\n解锁`, 16, COLORS.inkMuted, true);
        lockTxt.style.align = 'center';
        lockTxt.style.lineHeight = 22;
        lockTxt.anchor.set(0.5);
        lockTxt.position.set(btnX, cardH / 2);
        row.addChild(lockTxt);
      }

      this._codexScroll.content.addChild(row);
    });

    this._codexScroll.setContentHeight(ordered.length * (cardH + gap) + 16);
  }

  private _doBuyInspiration(): void {
    const cost = inspirationBuyCost(baseIncomePerSec(GameState.save));
    if (GameState.buyInspiration()) {
      AudioManager.play('coin_spend');
      ToastManager.show(`采购成功 · 灵感 +1（-¥${formatMoney(cost)}）`, 'success');
    } else {
      ToastManager.show(`需 ¥${formatMoney(cost)} 采购灵感，也可回主舞台出单免费得！`);
    }
  }

  private _findEquippedShop(comboKey: string): ShopId | null {
    const save = GameState.save;
    return (Object.entries(save.equippedRecipes ?? {}) as [ShopId, string | undefined][])
      .find(([, key]) => key === comboKey)?.[0] ?? null;
  }

  private _doCraft(): void {
    const res = GameState.craftRecipe(this._selBase, this._selSoul, this._selHype);
    if (!res) {
      ToastManager.show('研发灵感不足');
      return;
    }
    Platform.vibrateShort('medium');
    AudioManager.play(res.recipe.isSignature ? 'level_up' : 'item_reveal');

    const save = GameState.save;
    let autoShopId: ShopId | null = this._findEquippedShop(res.recipe.comboKey);
    if (!autoShopId) {
      const emptyOpenShop = SHOPS.find((s) => (save.shops[s.id] ?? 0) > 0 && !save.equippedRecipes[s.id]);
      if (emptyOpenShop) {
        GameState.equipShopRecipe(emptyOpenShop.id, res.recipe.comboKey);
        autoShopId = emptyOpenShop.id;
      }
    }

    void showRecipeRevealModal({
      recipe: res.recipe,
      isNew: res.isNew,
      rosesGained: res.rosesGained,
      autoShopId,
    }).then((goCodex) => {
      if (goCodex) {
        this._tab = 'codex';
        this._codexTab = 'owned';
        this.rebuild();
      }
    });
  }

  private _pickShopToEquip(rec: ResolvedRecipe): void {
    const save = GameState.save;
    if (this._targetShopForEquip && (save.shops[this._targetShopForEquip] ?? 0) > 0) {
      GameState.equipShopRecipe(this._targetShopForEquip, rec.comboKey);
      AudioManager.play('upgrade');
      ToastManager.show(`✦ 「${rec.name}」已上架${shopById(this._targetShopForEquip).name}！`, 'success');
      this._targetShopForEquip = null;
      this.rebuild();
      return;
    }

    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    if (!openShops.length) {
      ToastManager.show('请先在「产业」开启首家门店后再上架镇店爆品！');
      return;
    }

    ShopEquipPickerModal.pickShopForRecipe(rec.comboKey);
  }
}
