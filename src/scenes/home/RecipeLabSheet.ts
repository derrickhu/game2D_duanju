/**
 * 招牌爆品研发工坊（`RecipeLabSheet` · v14 无框高定画报重构版）：
 * 彻底告别旧版 40+ 层层套娃细线框与密密麻麻 13px 小字，聚焦三大核心体验：
 * 1. 全幅阳光法式大理石工坊实景（零外框），中央 204px 超大悬浮成品/鎏金餐盖作为唯一视觉主角，收益大数字一眼看清；
 * 2. 合并旧版重复的「3瓷盘 + 3步骤Tab」为大理石台面唯一交互三槽，槽位直接衔接下方一体式奶白丝缎选材抽屉，
 *    未选中食材彻底去框放大展示，并内置「传世秘方高亮提示 + 一键备料」；
 * 3. 顶部杂乱的「产业供应长条框」收敛为轻盈浮角胶囊（带空缺红点，一键总览选菜），底部去外框直置唯一全宽主按钮，
 *    灵感不足时主按钮直接支持一键现金采购，零迷茫操作闭环。
 */
import * as PIXI from 'pixi.js';
import {
  ALL_RECIPE_LAB_TEXTURES,
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_ICONS,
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
    const shopIconPaths = Object.values(SHOP_ICONS);
    watchTextures([...ALL_RECIPE_LAB_TEXTURES, ...shopIconPaths], () => {
      if (this.isOpen) this.rebuild();
    });
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClose(): void {
    this._targetShopForEquip = null;
    this._heroDishNode = null;
    Game.ticker.remove(this._tickFn);
  }

  protected override onMoneyChanged(): void {
    // 现金波动可能影响主按钮“采购 1 灵感”是否可用，仅在灵感为 0 时轻刷
    if (this._tab === 'craft' && (GameState.save.inspiration ?? 0) <= 0) {
      this.rebuild();
    }
  }

  protected layoutBody(top: number, bottom: number): void {
    this._heroDishNode = null;
    this._craftWrap.visible = this._tab === 'craft';
    this._codexWrap.visible = this._tab === 'codex';

    const bodyH = bottom - top;
    const heroH = Math.max(478, Math.min(596, Math.round(bodyH * 0.425)));
    const drawerTop = top + heroH;

    this._buildFullBleedBackdrop(top, drawerTop);

    if (this._tab === 'craft') {
      this._buildCraftExperience(top, drawerTop, bottom);
    } else {
      this._buildCodexGallery(top, bottom);
    }
  }

  /** 全幅阳光法式大理石工坊实景（Craft 态满铺上半屏；Codex 态柔和柔焦暖奶油画廊底） */
  private _buildFullBleedBackdrop(top: number, drawerTop: number): void {
    for (const c of this._sceneBackdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    // 底层暖象牙丝缎渐层
    const baseGrad = new PIXI.Sprite(verticalGradientTexture(0xFFFDF7, 0xFAF0DF, 0xF5E7CE, 128));
    baseGrad.width = W;
    baseGrad.height = H;
    this._sceneBackdrop.addChild(baseGrad);

    if (this._tab !== 'craft') return;

    // 实景大理石工坊插画（优先加载 750x760 高清全幅，未就绪时用旧图无缝兜底）
    const artSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyBg = (): void => {
      if (artSprite.destroyed) return;
      const primary = gameTexture(RECIPE_LAB_ASSETS.atelierBg);
      const fallback = gameTexture(RECIPE_LAB_ASSETS.stageBg);
      const tex = isTextureReady(primary) ? primary : isTextureReady(fallback) ? fallback : null;
      if (!tex) return;
      artSprite.texture = tex;
      const targetBottom = drawerTop + 26;
      const scale = Math.max(W / tex.width, targetBottom / tex.height);
      artSprite.scale.set(scale);
      artSprite.x = (W - tex.width * scale) / 2;
      // 精准对齐大理石台面前沿到抽屉顶缘，确保三食材稳稳坐落在大理石台面上
      artSprite.y = Math.min(0, targetBottom - tex.height * scale);
    };
    applyBg();
    whenTextureReady(RECIPE_LAB_ASSETS.atelierBg, applyBg);
    whenTextureReady(RECIPE_LAB_ASSETS.stageBg, applyBg);
    this._sceneBackdrop.addChild(artSprite);

    // 顶部极轻柔象牙薄雾，保证返回键、标题与双货币 100% 锐利可读（无生硬横条！）
    const topMist = new PIXI.Sprite(verticalGradientTexture(0xFFFDF8, 0xFFFBF2, 0xFFFBF2, 64));
    topMist.width = W;
    topMist.height = top + 34;
    topMist.alpha = 0.56;
    this._sceneBackdrop.addChild(topMist);
  }

  /** ==================== 研发调配台（全新无框高定画报版） ==================== */
  private _buildCraftExperience(top: number, drawerTop: number, bottom: number): void {
    for (const c of this._craftWrap.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const save = GameState.save;

    // 1. 顶部极轻盈浮角三胶囊（取代旧版副栏 + 92px 产业供应大框，直接省出 140px 呼吸视野）
    this._buildFloatingCornerPills(top);

    // 2. 视觉绝对 C 位：阳光聚光下的超大悬浮成品 / 鎏金神秘餐盖 + 极简大标题
    const heroZoneTop = top + 56;
    const pedRowY = drawerTop - 84;
    const heroCenterY = heroZoneTop + Math.round((pedRowY - 62 - heroZoneTop) * 0.44);
    this._buildHeroCenterpiece(W / 2, heroCenterY, pedRowY - 64);

    // 3. 大理石台面三枚唯一交互食材槽（合并旧版重复的 3 瓷盘 + 3 步骤 Tab）
    const pedXs = [156, W / 2, W - 156];
    this._buildMarblePedestals(pedXs, pedRowY);

    // 4. 下半屏一体式暖奶白丝缎抽屉（零套娃外框，顶部自然带指向当前槽的柔和弧尖）
    const activeIdx = this._activeSlot === 'base' ? 0 : this._activeSlot === 'soul' ? 1 : 2;
    const drawerBg = new PIXI.Graphics();
    // 抽屉顶部柔和投影
    drawerBg.beginFill(0x7C5934, 0.09)
      .drawRoundedRect(0, drawerTop - 5, W, H - drawerTop + 40, 34)
      .endFill();
    // 丝缎奶白主面
    drawerBg.beginFill(0xFFFDF9, 0.99)
      .drawRoundedRect(0, drawerTop, W, H - drawerTop + 40, 34)
      .endFill();
    // 顶部极细香槟丝线
    drawerBg.lineStyle(1.4, 0xEAD6B4, 0.9)
      .moveTo(34, drawerTop + 1)
      .lineTo(W - 34, drawerTop + 1);
    // 指向当前激活食材槽的柔滑小弧尖（一眼看懂上下联动！）
    const notchX = pedXs[activeIdx];
    drawerBg.lineStyle(0)
      .beginFill(0xFFFDF9, 1)
      .moveTo(notchX - 20, drawerTop + 2)
      .lineTo(notchX, drawerTop - 13)
      .lineTo(notchX + 20, drawerTop + 2)
      .closePath()
      .endFill()
      .lineStyle(1.4, 0xEAD6B4, 0.9)
      .moveTo(notchX - 20, drawerTop + 1)
      .lineTo(notchX, drawerTop - 13)
      .lineTo(notchX + 20, drawerTop + 1);
    this._craftWrap.addChild(drawerBg);

    // 5. 抽屉顶部：清晰步骤大标题 + 极简一行秘方线索（无任何外框！）
    const nextSig = this._pickGuidedSignature();
    const headerTop = drawerTop + 16;
    const headerH = this._buildDrawerHeader(headerTop, nextSig);

    // 6. 中部 3×2 去框大尺寸食材陈列格
    const ctaAreaH = 108;
    const gridTop = headerTop + headerH + 6;
    const gridAvailH = Math.max(250, bottom - ctaAreaH - gridTop);
    this._buildFramelessIngredientGrid(gridTop, gridAvailH, nextSig);

    // 7. 底部唯一全宽主按钮（零外框包裹！灵感不足时直接一键采购）
    const comboKey = makeComboKey(this._selBase, this._selSoul, this._selHype);
    const knownLv = save.discoveredRecipes[comboKey] ?? 0;
    const insp = save.inspiration ?? 0;
    const buyCost = inspirationBuyCost(baseIncomePerSec(save));

    let btnVariant: 'rose' | 'gold' | 'mint' | 'cream' = 'rose';
    let btnLabel = '✦ 开炉研发新品 · 1 灵感';
    let btnEnabled = true;
    let onPrimaryTap = (): void => this._doCraft();

    if (knownLv >= 5) {
      btnVariant = 'cream';
      btnLabel = '该配方已臻满阶 Lv.5';
      btnEnabled = false;
    } else if (insp <= 0) {
      btnVariant = save.money >= buyCost ? 'mint' : 'gold';
      btnLabel = `采购 1 点灵感 · ¥${formatMoney(buyCost)}`;
      btnEnabled = true;
      onPrimaryTap = () => this._doBuyInspiration();
    } else if (knownLv > 0) {
      btnVariant = 'gold';
      btnLabel = `✦ 精进至 Lv.${knownLv + 1} · 1 灵感`;
    } else {
      btnVariant = 'rose';
      btnLabel = '✦ 开炉研发新品 · 1 灵感';
    }

    const craftBtn = new Button({
      width: 568,
      height: 76,
      variant: btnVariant,
      fontSize: 24,
      label: btnLabel,
      onTap: onPrimaryTap,
    });
    craftBtn.setEnabled(btnEnabled);
    craftBtn.position.set(W / 2, bottom - 48);
    this._craftWrap.addChild(craftBtn);
    TutorialManager.registerTarget('recipe_lab.craft_btn', craftBtn);
  }

  /** 顶部极轻浮角入口：左「门店招牌 + 秘方图鉴」、右「灵感 +」 */
  private _buildFloatingCornerPills(top: number): void {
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

    // 左 1：门店招牌浮角（空缺时自带醒目珊瑚提示点，一键弹门店总览）
    const shopW = missingCount > 0 ? 174 : 148;
    const shopPill = this._makeFrostedPill(shopW, pillH, missingCount > 0 ? 0xFFF3EE : 0xFFFDF8);
    shopPill.position.set(PAGE_PAD, top + 4);
    const sIco = makeStickerSprite(openShops[0] ? SHOP_ICONS[openShops[0].id] : ICONS.shop, 32, 32, true);
    sIco.position.set(24, pillH / 2);
    const sLbl = makeText(
      openShops.length > 0
        ? (missingCount > 0 ? `门店 ${equippedCount}/${openShops.length} · 空缺` : `门店 ${equippedCount}/${openShops.length}`)
        : '门店招牌',
      16,
      missingCount > 0 ? COLORS.roseDeep : COLORS.ink,
      true,
    );
    sLbl.anchor.set(0, 0.5);
    sLbl.position.set(44, pillH / 2);
    shopPill.addChild(sIco, sLbl);
    if (missingCount > 0) {
      const dot = new PIXI.Graphics()
        .lineStyle(2, 0xFFFDF9, 1)
        .beginFill(COLORS.rose, 1)
        .drawCircle(shopW - 4, 5, 7)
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

    // 左 2：图鉴浮角
    const codexW = 136;
    const codexPill = this._makeFrostedPill(codexW, pillH, 0xFFFDF8);
    codexPill.position.set(PAGE_PAD + shopW + 10, top + 4);
    const cIco = makeStickerSprite(RECIPE_LAB_ASSETS.notebook, 30, 30, true);
    cIco.position.set(22, pillH / 2);
    const cLbl = makeText(`图鉴 ${ownedCount}`, 16, COLORS.ink, true);
    cLbl.anchor.set(0, 0.5);
    cLbl.position.set(42, pillH / 2);
    codexPill.addChild(cIco, cLbl);
    codexPill.on('pointertap', () => {
      AudioManager.play('ui_click');
      this._tab = 'codex';
      this.rebuild();
    });

    // 右侧：灵感余量 + 快捷加号（清爽不挤字！）
    const inspW = 166;
    const inspPill = this._makeFrostedPill(inspW, pillH, 0xFFFDF8);
    inspPill.position.set(W - PAGE_PAD - inspW, top + 4);
    const starIco = makeStickerSprite(ICONS.questStar, 30, 30, true);
    starIco.position.set(22, pillH / 2);
    const inspNum = makeNumText(`灵感 ${save.inspiration ?? 0}`, 18, COLORS.roseDeep);
    inspNum.anchor.set(0, 0.5);
    inspNum.position.set(42, pillH / 2);

    const plusBtn = new PIXI.Graphics()
      .beginFill(0xEBB958, 1)
      .drawCircle(inspW - 22, pillH / 2, 15)
      .endFill();
    const plusTxt = makeText('+', 20, 0x5C3A16, true);
    plusTxt.anchor.set(0.5);
    plusTxt.position.set(inspW - 22, pillH / 2 - 1);
    inspPill.addChild(starIco, inspNum, plusBtn, plusTxt);
    inspPill.on('pointertap', () => this._doBuyInspiration());

    this._craftWrap.addChild(shopPill, codexPill, inspPill);
  }

  private _makeFrostedPill(w: number, h: number, fill: number): PIXI.Container {
    const c = new PIXI.Container();
    const g = new PIXI.Graphics()
      .beginFill(0x6E4F28, 0.08)
      .drawRoundedRect(0, 3, w, h, h / 2)
      .endFill()
      .beginFill(fill, 0.92)
      .drawRoundedRect(0, 0, w, h, h / 2)
      .endFill();
    c.addChild(g);
    c.hitArea = new PIXI.Rectangle(-4, -4, w + 8, h + 8);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.on('pointerdown', () => c.scale.set(0.95));
    const up = (): void => { c.scale.set(1); };
    c.on('pointerup', up);
    c.on('pointerupoutside', up);
    return c;
  }

  /** 阳光工坊正中央视觉 C 位：超大成品/鎏金餐盖 + 一目了然的名称与核心增益 */
  private _buildHeroCenterpiece(cx: number, dishY: number, maxBottomY: number): void {
    const save = GameState.save;
    const comboKey = makeComboKey(this._selBase, this._selSoul, this._selHype);
    const knownLv = save.discoveredRecipes[comboKey] ?? 0;
    const knownRecipe = knownLv > 0 ? resolveRecipe(comboKey, knownLv) : null;

    const dishSz = Math.min(204, Math.max(166, Math.round((maxBottomY - dishY + 72) * 0.92)));

    // 柔和阳光底座光晕（零描边框！）
    const aura = new PIXI.Graphics()
      .beginFill(knownRecipe ? 0xFFF4D4 : 0xFFE9DF, 0.44)
      .drawCircle(cx, dishY, dishSz * 0.62)
      .endFill()
      .beginFill(0xFFFDF8, 0.68)
      .drawCircle(cx, dishY, dishSz * 0.48)
      .endFill();
    drawDiamondStar(aura, cx - dishSz * 0.56, dishY - dishSz * 0.34, 7, 0xEBB958, 0.92);
    drawDiamondStar(aura, cx + dishSz * 0.54, dishY - dishSz * 0.26, 5.5, 0xE46C5E, 0.85);
    this._craftWrap.addChild(aura);

    // 悬浮成品 / 神秘餐盖
    const floatNode = new PIXI.Container();
    floatNode.position.set(cx, dishY);
    const artPath = knownRecipe ? recipeIconPath(comboKey) : RECIPE_LAB_ASSETS.mysteryCloche;
    const dishSp = makeStickerSprite(artPath, dishSz, dishSz, true);
    floatNode.addChild(dishSp);

    // 柔和椭圆倒影贴于大理石下方
    const shadow = new PIXI.Graphics()
      .beginFill(0x8C6B47, 0.14)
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

    // 成品正下方：无框高对比大排版（菜名 + 唯一核心大增益）
    const titleY = Math.min(maxBottomY - 40, dishY + dishSz * 0.5 + 18);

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

      const nameTxt = makeText(knownRecipe.name, 28, COLORS.ink, true);
      this._addSoftHalo(nameTxt);
      nameTxt.anchor.set(0, 0.5);
      nameTxt.position.set(gPillW + 10, 0);

      const lvTxt = makeNumText(`Lv.${knownLv}`, 19, COLORS.goldDeep);
      this._addSoftHalo(lvTxt);
      lvTxt.anchor.set(0, 0.5);
      lvTxt.position.set(gPillW + 10 + nameTxt.width + 10, 1);

      const totalW = gPillW + 10 + nameTxt.width + 10 + lvTxt.width;
      titleRow.addChild(gBg, gTxt, nameTxt, lvTxt);
      titleRow.position.set(cx - totalW / 2, titleY);
      this._craftWrap.addChild(titleRow);

      const effTxt = makeText(`${formatRecipeBuff(knownRecipe)}  ·  客单 +15%`, 19, COLORS.roseDeep, true);
      this._addSoftHalo(effTxt);
      effTxt.anchor.set(0.5);
      effTxt.position.set(cx, titleY + 34);
      this._craftWrap.addChild(effTxt);
    } else {
      const nameTxt = makeText('神秘待揭晓配方', 27, COLORS.ink, true);
      this._addSoftHalo(nameTxt);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cx, titleY);

      const subTxt = makeText('首次开炉必赠心动玫瑰 · 选好三料即刻研发', 17, COLORS.roseDeep, true);
      this._addSoftHalo(subTxt);
      subTxt.anchor.set(0.5);
      subTxt.position.set(cx, titleY + 33);
      this._craftWrap.addChild(nameTxt, subTxt);
    }
  }

  private _addSoftHalo(t: PIXI.Text): void {
    t.style.stroke = 0xFFFDF8;
    t.style.strokeThickness = 4;
    t.style.lineJoin = 'round';
  }

  /** 大理石台面三枚唯一交互食材槽（选中态微微浮起 + 珊瑚柔环，零冗余双排 Tab） */
  private _buildMarblePedestals(xs: number[], centerY: number): void {
    const baseDef = RECIPE_BASES.find((b) => b.id === this._selBase) ?? RECIPE_BASES[0];
    const soulDef = RECIPE_SOULS.find((s) => s.id === this._selSoul) ?? RECIPE_SOULS[0];
    const hypeDef = RECIPE_HYPES.find((p) => p.id === this._selHype) ?? RECIPE_HYPES[0];
    const defs: IngredientDef[] = [baseDef, soulDef, hypeDef];

    SLOT_META.forEach((slot, idx) => {
      const def = defs[idx];
      const on = this._activeSlot === slot.kind;
      const cx = xs[idx];

      const ped = new PIXI.Container();
      ped.position.set(cx, centerY + (on ? -6 : 0));

      const r = on ? 46 : 40;
      const disc = new PIXI.Graphics();
      // 轻柔桌面投影
      disc.beginFill(0x7C5934, on ? 0.14 : 0.08)
        .drawEllipse(0, r - 2, r * 0.78, 8)
        .endFill();
      if (on) {
        disc.beginFill(0xFFDCD0, 0.58)
          .drawCircle(0, -4, r + 8)
          .endFill()
          .lineStyle(3, COLORS.rose, 1)
          .beginFill(0xFFFDF9, 0.98)
          .drawCircle(0, -4, r)
          .endFill();
      } else {
        disc.beginFill(0xFFFDF8, 0.9)
          .drawCircle(0, -4, r)
          .endFill();
      }

      const ico = makeStickerSprite(ingredientIconPath(def.id), on ? 78 : 68, on ? 78 : 68, true);
      ico.position.set(0, -4);

      // 槽位步骤轻签（左上角极小圆标，清晰不挡图）
      const tagBg = new PIXI.Graphics()
        .beginFill(on ? COLORS.rose : 0xEFE1CB, 0.96)
        .drawRoundedRect(-30, -r - 12, 60, 22, 11)
        .endFill();
      const tagTxt = makeText(`${slot.num}${slot.short}`, 13, on ? 0xFFFFFF : COLORS.inkSoft, true);
      tagTxt.anchor.set(0.5);
      tagTxt.position.set(0, -r - 1);

      // 食材名直接浮于圆托下方（无描边框！）
      const nameTxt = makeText(def.name, 16, on ? COLORS.roseDeep : COLORS.ink, true);
      this._addSoftHalo(nameTxt);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(0, r + 13);
      if (nameTxt.width > 158) nameTxt.scale.set(158 / nameTxt.width);

      ped.addChild(disc, ico, tagBg, tagTxt, nameTxt);
      ped.hitArea = new PIXI.Rectangle(-74, -r - 18, 148, r * 2 + 44);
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
        const plus = makeText('+', 24, COLORS.goldDeep, true);
        this._addSoftHalo(plus);
        plus.anchor.set(0.5);
        plus.position.set(plusX, centerY - 6);
        this._craftWrap.addChild(plus);
      }
    });
    this._bounceSlot = null;
  }

  /** 挑选一条当前最适合引导玩家的未破译传世秘方（优先挑 3 原料全已解锁的！） */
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

  /** 抽屉头部：清晰当前步骤名 + 极简一行秘方线索与「一键备料」链接（无框！） */
  private _buildDrawerHeader(y: number, guidedSig: SignatureRecipeDef | null): number {
    const W = Game.logicWidth;
    const save = GameState.save;
    const activeMeta = SLOT_META.find((s) => s.kind === this._activeSlot) ?? SLOT_META[0];
    const stepIdx = this._activeSlot === 'base' ? 1 : this._activeSlot === 'soul' ? 2 : 3;

    const titleTxt = makeText(`${activeMeta.title}`, 23, COLORS.ink, true);
    titleTxt.anchor.set(0, 0.5);
    titleTxt.position.set(28, y + 18);

    const stepBadge = makeText(`${stepIdx}/3`, 18, COLORS.rose, true);
    stepBadge.anchor.set(0, 0.5);
    stepBadge.position.set(28 + titleTxt.width + 10, y + 19);
    this._craftWrap.addChild(titleTxt, stepBadge);

    // 右侧动作链接：若当前推荐秘方三料均已解锁，允许一键备料省心试制；否则一键进图鉴看秘方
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

    const linkLabel = canQuickFill && !alreadyFilled
      ? '一键填秘方 ›'
      : '全部秘方 ›';
    const linkNode = new PIXI.Container();
    const linkTxt = makeText(linkLabel, 17, canQuickFill && !alreadyFilled ? COLORS.roseDeep : COLORS.goldDeep, true);
    linkTxt.anchor.set(1, 0.5);
    linkTxt.position.set(W - 28, y + 18);
    linkNode.addChild(linkTxt);
    linkNode.hitArea = new PIXI.Rectangle(W - 28 - linkTxt.width - 14, y, linkTxt.width + 28, 38);
    linkNode.eventMode = 'static';
    linkNode.cursor = 'pointer';
    linkNode.on('pointertap', () => {
      AudioManager.play('ui_click');
      if (canQuickFill && !alreadyFilled && guidedTriple) {
        this._selBase = guidedTriple[0].id;
        this._selSoul = guidedTriple[1].id;
        this._selHype = guidedTriple[2].id;
        this._bounceSlot = this._activeSlot;
        ToastManager.show('已按外婆手札备齐三料，点击下方「开炉研发新品」！', 'success');
        this.rebuild();
      } else {
        this._tab = 'codex';
        this._codexTab = 'signatures';
        this.rebuild();
      }
    });
    this._craftWrap.addChild(linkNode);

    // 第二行：极简秘方线索单行提示（已命中的原料直接绿勾高亮！）
    const clueY = y + 48;
    if (guidedSig && guidedTriple) {
      const row = new PIXI.Container();
      row.position.set(28, clueY);
      const book = makeStickerSprite(RECIPE_LAB_ASSETS.notebook, 24, 24, true);
      book.position.set(12, 0);
      row.addChild(book);

      let cx = 30;
      const prefix = makeText('手札线索：', 16, COLORS.inkSoft, true);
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
          16,
          matched ? COLORS.mint : locked ? COLORS.inkMuted : COLORS.ink,
          matched || i === stepIdx - 1,
        );
        t.anchor.set(0, 0.5);
        t.position.set(cx, 0);
        row.addChild(t);
        cx += t.width;
        if (i < 2) {
          const sep = makeText(' + ', 15, COLORS.inkMuted);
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
      const doneTxt = makeText('✦ 14 款传世秘方已全数破译，自由组合可精进至满阶 Lv.5', 16, COLORS.goldDeep, true);
      doneTxt.anchor.set(0, 0.5);
      doneTxt.position.set(28, clueY);
      this._craftWrap.addChild(doneTxt);
    }

    return 66;
  }

  /** 去框 3×2 大图食材陈列格：只给当前选中项轻柔蜜桃底与细珊瑚圈，其余零边框极清爽 */
  private _buildFramelessIngredientGrid(y: number, availH: number, guidedSig: SignatureRecipeDef | null): void {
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
    const gapX = 12;
    const gapY = 10;
    const cellW = Math.floor((W - padX * 2 - gapX * 2) / 3);
    const cellH = Math.max(154, Math.min(238, Math.floor((availH - gapY) / 2)));
    const startY = y + Math.max(0, Math.floor((availH - (cellH * 2 + gapY)) / 2));

    pool.forEach((item, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const unlocked = save.netWorth >= item.unlockNetWorth;
      const active = item.id === selectedId;
      const isClueMatch = unlocked && !active && item.id === guidedTargetId;

      const cell = new PIXI.Container();
      cell.position.set(padX + col * (cellW + gapX), startY + row * (cellH + gapY));

      // 仅当前选中项带柔和底色与细圈；未选中彻底去框，视线零干扰！
      if (active) {
        const bg = new PIXI.Graphics()
          .lineStyle(2.4, COLORS.rose, 1)
          .beginFill(0xFFF1E9, 0.96)
          .drawRoundedRect(0, 0, cellW, cellH, 24)
          .endFill();
        cell.addChild(bg);
      }

      const artCenterY = Math.round(cellH * 0.40);
      const discR = Math.min(58, Math.round(cellH * 0.255));
      const disc = new PIXI.Graphics()
        .beginFill(active ? 0xFFE5D8 : unlocked ? 0xFAF1E2 : 0xEFE8DC, unlocked ? 0.95 : 0.7)
        .drawCircle(cellW / 2, artCenterY, discR)
        .endFill();
      cell.addChild(disc);

      const iconSz = Math.min(118, Math.round(cellH * 0.50));
      const ico = makeStickerSprite(ingredientIconPath(item.id), iconSz, iconSz, true);
      ico.position.set(cellW / 2, artCenterY);
      if (!unlocked) {
        applyGray(ico);
        ico.alpha = 0.45;
      }
      cell.addChild(ico);

      // 仅高阶稀缺原料（affinity >= 3）左上轻点金星，普通原料留白减噪
      if (item.affinity >= 3) {
        const stars = makeText('★'.repeat(item.affinity - 1), 15, unlocked ? 0xD8962E : COLORS.inkMuted, true);
        stars.position.set(14, 10);
        cell.addChild(stars);
      }

      // 右上极简状态点（选中对勾 / 秘方推荐点 / 锁定图标）
      if (active) {
        const ck = new PIXI.Graphics()
          .beginFill(COLORS.rose, 1)
          .drawCircle(cellW - 22, 22, 13)
          .endFill();
        const ckTxt = makeText('✓', 16, 0xFFFFFF, true);
        ckTxt.anchor.set(0.5);
        ckTxt.position.set(cellW - 22, 22);
        cell.addChild(ck, ckTxt);
      } else if (isClueMatch) {
        const clueTag = new PIXI.Graphics()
          .beginFill(0xEBB958, 1)
          .drawRoundedRect(cellW - 58, 10, 48, 22, 11)
          .endFill();
        const clueTxt = makeText('秘方', 13, 0x5A3912, true);
        clueTxt.anchor.set(0.5);
        clueTxt.position.set(cellW - 34, 21);
        cell.addChild(clueTag, clueTxt);
      } else if (!unlocked) {
        const lock = makeStickerSprite(ICONS.lock, 30, 30, true);
        lock.position.set(cellW - 24, 24);
        cell.addChild(lock);
      }

      // 仅两行清爽大字（彻底删除多余前缀词与底部胶囊边框！）
      const nameY = cellH - 46;
      const nameTxt = makeText(
        item.name,
        20,
        unlocked ? (active ? COLORS.roseDeep : COLORS.ink) : COLORS.inkMuted,
        true,
      );
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cellW / 2, nameY);
      if (nameTxt.width > cellW - 14) nameTxt.scale.set((cellW - 14) / nameTxt.width);
      cell.addChild(nameTxt);

      const subStr = unlocked ? SHORT_BUFF[item.buffBias] : `¥${formatMoney(item.unlockNetWorth)}解锁`;
      const subTxt = makeText(subStr, 15, active ? COLORS.rose : unlocked ? COLORS.inkSoft : COLORS.inkMuted, active);
      subTxt.anchor.set(0.5);
      subTxt.position.set(cellW / 2, cellH - 20);
      cell.addChild(subTxt);

      cell.hitArea = new PIXI.Rectangle(0, 0, cellW, cellH);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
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

  /** ==================== 镇店图鉴（极简高定画廊版） ==================== */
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

    // 1. 顶部极简返工坊胶囊 + 全图鉴帝国总加成（无框！）
    const backPill = this._makeFrostedPill(162, 44, 0xFFFDF8);
    backPill.position.set(PAGE_PAD, top + 4);
    const backTxt = makeText('‹ 返回研发台', 18, COLORS.roseDeep, true);
    backTxt.anchor.set(0.5);
    backTxt.position.set(81, 22);
    backPill.addChild(backTxt);
    backPill.on('pointertap', () => {
      AudioManager.play('ui_click');
      this._tab = 'craft';
      this.rebuild();
    });

    const bonusTxt = makeText(
      `全图鉴帝国收益 +${Math.round(buffs.collectionEmpireBonus * 100)}%`,
      18,
      COLORS.goldDeep,
      true,
    );
    bonusTxt.anchor.set(1, 0.5);
    bonusTxt.position.set(W - PAGE_PAD, top + 26);
    this._codexHeader.addChild(backPill, bonusTxt);

    // 2. 清爽 2 段式下划线导航（彻底告别厚重描边胶囊标签）
    const tabY = top + 64;
    const tabH = 46;
    const line = new PIXI.Graphics()
      .beginFill(0xE6D3B3, 0.9)
      .drawRect(PAGE_PAD, tabY + tabH - 1, fullW, 1.5)
      .endFill();
    this._codexHeader.addChild(line);

    const tabDefs: [CodexTab, string][] = [
      ['owned', `已研发 (${discoveredList.length})`],
      ['signatures', `传世秘方 (${sigSolved}/${SIGNATURE_RECIPES.length})`],
    ];
    const halfW = fullW / 2;
    tabDefs.forEach(([key, label], i) => {
      const on = this._codexTab === key;
      const tWrap = new PIXI.Container();
      tWrap.position.set(PAGE_PAD + i * halfW, tabY);
      const t = makeText(label, 21, on ? COLORS.ink : COLORS.inkMuted, true);
      t.anchor.set(0.5);
      t.position.set(halfW / 2, tabH / 2 - 2);
      tWrap.addChild(t);
      if (on) {
        const bar = new PIXI.Graphics()
          .beginFill(COLORS.rose, 1)
          .drawRoundedRect(halfW / 2 - 54, tabH - 5, 108, 4.5, 2.5)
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

    // 3. 画廊滚动内容区
    const listTop = tabY + tabH + 16;
    this._codexScroll.position.set(PAGE_PAD, listTop);
    this._codexScroll.setViewport(fullW, Math.max(240, bottom - listTop));

    if (this._codexTab === 'owned') {
      this._renderOwnedGallery(discoveredList, fullW);
    } else {
      this._renderSignatureList(fullW);
    }
  }

  /** 2 列高定藏品画廊（已研发爆品） */
  private _renderOwnedGallery(list: ResolvedRecipe[], fullW: number): void {
    if (list.length === 0) {
      const cloche = makeStickerSprite(RECIPE_LAB_ASSETS.mysteryCloche, 148, 148, true);
      cloche.position.set(fullW / 2, 120);
      const tip = makeText('尚未研发出招牌爆品', 22, COLORS.inkSoft, true);
      tip.anchor.set(0.5);
      tip.position.set(fullW / 2, 222);
      const btn = new Button({
        width: 300,
        height: 64,
        variant: 'rose',
        fontSize: 22,
        label: '去研发第一款',
        onTap: () => {
          this._tab = 'craft';
          this.rebuild();
        },
      });
      btn.position.set(fullW / 2, 298);
      this._codexScroll.content.addChild(cloche, tip, btn);
      this._codexScroll.setContentHeight(380);
      return;
    }

    const gap = 16;
    const cardW = Math.floor((fullW - gap) / 2);
    const cardH = 312;

    list.forEach((rec, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const equippedShopId = this._findEquippedShop(rec.comboKey);

      const card = new PIXI.Container();
      card.position.set(col * (cardW + gap), row * (cardH + gap));

      const bg = new PIXI.Graphics()
        .beginFill(0x7C5934, 0.06)
        .drawRoundedRect(0, 4, cardW, cardH, 26)
        .endFill()
        .lineStyle(equippedShopId ? 2.2 : 1.2, equippedShopId ? COLORS.rose : 0xE8D6B9, 1)
        .beginFill(0xFFFDF9, 1)
        .drawRoundedRect(0, 0, cardW, cardH, 26)
        .endFill();
      card.addChild(bg);

      // 品阶角标 + 等级
      const gs = GRADE_STYLE[rec.grade];
      const gPillW = rec.grade === 'SS' ? 50 : 38;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(16, 14, gPillW, 28, 14)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 15, 0xFFFFFF, gs.stroke, 2.0);
      gTxt.anchor.set(0.5);
      gTxt.position.set(16 + gPillW / 2, 28);

      const lvTxt = makeNumText(`Lv.${rec.level}`, 16, COLORS.goldDeep);
      lvTxt.anchor.set(1, 0.5);
      lvTxt.position.set(cardW - 16, 28);
      card.addChild(gBg, gTxt, lvTxt);

      // 柔和圆晕 + 大尺寸成品图
      const disc = new PIXI.Graphics()
        .beginFill(0xFBF2E2, 0.9)
        .drawCircle(cardW / 2, 102, 60)
        .endFill();
      const dish = makeStickerSprite(recipeIconPath(rec.comboKey), 124, 124, true);
      dish.position.set(cardW / 2, 102);
      card.addChild(disc, dish);

      // 菜名 + 一行核心收益大字
      const nameTxt = makeText(rec.name, 22, COLORS.ink, true);
      nameTxt.anchor.set(0.5);
      nameTxt.position.set(cardW / 2, 188);
      if (nameTxt.width > cardW - 28) nameTxt.scale.set((cardW - 28) / nameTxt.width);

      const buffTxt = makeText(formatRecipeBuff(rec), 17, COLORS.roseDeep, true);
      buffTxt.anchor.set(0.5);
      buffTxt.position.set(cardW / 2, 220);
      if (buffTxt.width > cardW - 28) buffTxt.scale.set((cardW - 28) / buffTxt.width);
      card.addChild(nameTxt, buffTxt);

      // 点击上半区域打开精美揭晓详情卡
      const hitTop = new PIXI.Container();
      hitTop.hitArea = new PIXI.Rectangle(0, 0, cardW, 240);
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

      // 底部单一清爽门店挂载按钮
      const actH = 48;
      const actW = cardW - 32;
      const actWrap = new PIXI.Container();
      actWrap.position.set(16, cardH - actH - 16);
      if (equippedShopId) {
        const shopName = shopById(equippedShopId).name;
        const abg = new PIXI.Graphics()
          .beginFill(0xEDF9F1, 1)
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

  /** 传世秘方手札清单：直接可视化展示三原料图标 + 一键备料回研发台 */
  private _renderSignatureList(fullW: number): void {
    const save = GameState.save;
    const ordered = [...SIGNATURE_RECIPES].sort((a, b) => {
      const aDone = (save.discoveredRecipes[a.comboKey] ?? 0) > 0 ? 1 : 0;
      const bDone = (save.discoveredRecipes[b.comboKey] ?? 0) > 0 ? 1 : 0;
      return aDone - bDone; // 未破译排前面方便一键备料
    });

    const cardH = 142;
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
        .lineStyle(1.4, unlocked ? 0xE6CF9F : 0xEFE1CA, 1)
        .beginFill(unlocked ? 0xFFFDF9 : 0xFBF6ED, 1)
        .drawRoundedRect(0, 0, fullW, cardH, 24)
        .endFill();
      row.addChild(bg);

      // 左侧成品或餐盖
      const disc = new PIXI.Graphics()
        .beginFill(unlocked ? 0xFAF0DC : 0xF1E6D4, 0.95)
        .drawCircle(72, cardH / 2, 48)
        .endFill();
      const art = makeStickerSprite(
        unlocked ? recipeIconPath(sig.comboKey) : RECIPE_LAB_ASSETS.mysteryCloche,
        92,
        92,
        true,
      );
      art.position.set(72, cardH / 2);
      const gs = GRADE_STYLE[sig.grade];
      const gW = sig.grade === 'SS' ? 46 : 36;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(14, 14, gW, 24, 12)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 14, 0xFFFFFF, gs.stroke, 1.8);
      gTxt.anchor.set(0.5);
      gTxt.position.set(14 + gW / 2, 26);
      row.addChild(disc, art, gBg, gTxt);

      // 中部：名称/奖励 + 三原料图形配方链
      const midX = 138;
      if (unlocked) {
        const rec = resolveRecipe(sig.comboKey, lv);
        const title = makeText(`${rec.name}  Lv.${lv}`, 22, COLORS.ink, true);
        title.position.set(midX, 22);
        const buff = makeText(formatRecipeBuff(rec), 17, COLORS.roseDeep, true);
        buff.position.set(midX, 56);
        row.addChild(title, buff);
      } else {
        const title = makeText('传世秘方 · 待破译', 20, COLORS.ink, true);
        title.position.set(midX, 18);
        const rose = makeText(`首创赠 +${sig.roseReward} 玫瑰`, 16, COLORS.roseDeep, true);
        rose.position.set(midX + title.width + 12, 21);
        row.addChild(title, rose);
      }

      if (triple) {
        const chainY = unlocked ? 106 : 94;
        const slotStride = 132;
        const maxLblW = slotStride - 40;
        triple.forEach((ing, i) => {
          const icX = midX + 18 + i * slotStride;
          const ic = makeStickerSprite(ingredientIconPath(ing.id), 34, 34, true);
          ic.position.set(icX, chainY);
          const ingOk = save.netWorth >= ing.unlockNetWorth;
          if (!ingOk) {
            applyGray(ic);
            ic.alpha = 0.5;
          }
          const lbl = makeText(ing.name, 15, ingOk ? COLORS.inkSoft : COLORS.inkMuted, ingOk);
          lbl.anchor.set(0, 0.5);
          lbl.position.set(icX + 19, chainY);
          if (lbl.width > maxLblW) lbl.scale.set(maxLblW / lbl.width);
          row.addChild(ic, lbl);
        });
      }

      // 右侧唯一清晰按钮
      const btnX = fullW - 86;
      if (unlocked) {
        const rec = resolveRecipe(sig.comboKey, lv);
        const eqShop = this._findEquippedShop(sig.comboKey);
        const btn = new Button({
          width: 138,
          height: 48,
          variant: eqShop ? 'cream' : 'rose',
          fontSize: 17,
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
          width: 138,
          height: 50,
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
            ToastManager.show('已备好秘方原料，点击下方「开炉研发新品」！', 'success');
            this.rebuild();
          },
        });
        btn.position.set(btnX, cardH / 2);
        row.addChild(btn);
      } else {
        const lockTxt = makeText(`身价\n¥${formatMoney(maxNeedWorth)}\n解锁`, 15, COLORS.inkMuted, true);
        lockTxt.style.align = 'center';
        lockTxt.style.lineHeight = 20;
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
