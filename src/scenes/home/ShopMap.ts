/**
 * 名下产业页（v9 全景高质感商业大地图主视图 + 10 座独立绘制 2.5D 地标建筑 + 可切换店铺列表次视图）：
 * - 主模式「商业版图」（默认展示）：900×1600 半厚涂海岸江湾等距大地图 (`v9_grand_map.jpg`)，支持丝滑纵向拖拽漫游与自动聚焦；
 * - 地图上 10 座产业全部采用独立绘制的 2.5D 等距微缩建筑 (`v9_bldg_<id>.png`) 精准落座各自广场，底座三态珠光/珊瑚铭牌（零屋顶遮挡、零文字重叠）+ 选中金环 + 升级星芒回弹动效；
 * - 次要模式「店铺列表」：保留宽幅插画门头卡片列表，随时一键切换批量管理。
 */
import * as PIXI from 'pixi.js';
import {
  GRAND_CITY_MAP,
  ICONS,
  LUXURY_TAB_ASSETS,
  PAGE_LUXURY_ASSETS,
  SHOP_MAP_SPOTS,
  UI_SLICES,
  heroPortraitPath,
  recipeIconPath,
  shopBannerPath,
  shopBuildingPath,
} from '@/data/art';
import { heroForShop } from '@/data/story';
import { staffById } from '@/data/staff';
import { AREAS, SHOPS, shopProductAt, shopRecipeSlotMeta, type ShopDef, type ShopId } from '@/data/world';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import { shopManagerMultiplier } from '@/sim/dispatchSim';
import { areaCrownMultiplier, resolveShopBuyCount, shopIncomeIn, shopUpgradeCostIn } from '@/sim/economy';
import { FEATURE_UNLOCK_META, isFeatureUnlocked } from '@/sim/featureUnlocks';
import { formatMoney } from '@/sim/format';
import { resolveRecipe } from '@/sim/recipeSim';
import { effectiveBond, isShopUnlocked } from '@/sim/unlocks';
import { BusinessBattleModal } from './BusinessBattleModal';
import { ShopEquipPickerModal } from './ShopEquipPickerModal';
import { ShopInteriorPage } from './ShopInteriorPage';
import { StaffPickerModal, buildStaffBustAvatar } from './StaffPickerModal';
import { BuyModeBar } from '@/ui/BuyModeBar';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { buildLightCurrencyPill, makeBackButton, PAGE_PAD } from '@/ui/Page';
import { ProgressBar } from '@/ui/ProgressBar';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  createNineSlice2x,
  drawCreamCard,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
} from '@/ui/theme';
import { applyFit, applyGray, fitCover, gameTexture, isTextureReady, showFigure, watchTextures, whenTextureReady } from '@/utils/assets';

interface ShopBtnRef {
  wrap: PIXI.Container;
  setEnabled: (on: boolean) => void;
}

type ViewMode = 'map' | 'list';

const MAP_ASPECT = 2000 / 900;
const CARD_W = 704;
const CARD_H = 204;
const CARD_GAP = 16;
const DOCK_H = 212;

interface LandmarkEntry {
  id: ShopId;
  root: PIXI.Container;
  bldgWrap: PIXI.Container;
  bldgSprite: PIXI.Sprite;
  plate: PIXI.Container;
  selected: boolean;
  readyNew: boolean;
  phase: number;
}

function synergyShort(shop: ShopDef, level: number): string {
  const s = shop.synergy;
  const pct25 = `+${Math.round(s.lv25 * 100)}%`;
  const pct50 = `+${Math.round(s.lv50 * 100)}%`;
  if (level >= 50) return `✦ 满阶光环：${s.label} ${pct50}`;
  if (level >= 25) return `✦ 光环激活：${s.label} ${pct25}`;
  return `Lv.25 光环：${s.label} ${pct25}`;
}

export class ShopMap extends PIXI.Container {
  private readonly _bgLayer = new PIXI.Container();

  // 主视图：可漫游 2.5D 商业版图大地图
  private readonly _mapWrap = new PIXI.Container();
  private readonly _mapWorld = new PIXI.Container();
  private readonly _mapSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _waterGlints = new PIXI.Container();
  private readonly _landmarksLayer = new PIXI.Container();
  private readonly _fxLayer = new PIXI.Container();
  private readonly _mapBottomDock = new PIXI.Container();
  private _mapActionBtn: ShopBtnRef | null = null;

  // 次要视图：店铺列表
  private readonly _listWrap = new PIXI.Container();
  private readonly _listScroll = new ScrollView();
  private readonly _cardButtons = new Map<ShopId, ShopBtnRef>();

  // 顶部柔光导航舱
  private readonly _topFrost = new PIXI.Sprite();
  private readonly _topFrostBorder = new PIXI.Graphics();
  private readonly _headerLayer = new PIXI.Container();
  private readonly _toolbarLayer = new PIXI.Container();

  private readonly _roseTxt = makeNumText('0', 20, COLORS.ink);
  private readonly _cashTxt = makeNumText('0', 20, COLORS.ink);

  private readonly _landmarks: LandmarkEntry[] = [];
  private readonly _glintNodes: { g: PIXI.Graphics; phase: number }[] = [];

  // 默认主视图为大地图 ('map')
  private _mode: ViewMode = 'map';
  private _selected: ShopId = 'stall';
  private _isOpen = false;
  private _time = 0;

  // 大地图纵向丝滑漫游状态
  private _worldH = 1334;
  private _scrollY = 0;
  private _minScrollY = 0;
  private _maxScrollY = 0;
  private _draggingMap = false;
  private _mapMoved = false;
  private _dragStartY = 0;
  private _dragOriginScroll = 0;
  private _velY = 0;

  private readonly _tickFn = (): void => this._tick();
  private readonly _onOpenRecipe?: (shopId?: ShopId) => void;
  private readonly _onOpenStaff?: () => void;
  private readonly _interiorPage: ShopInteriorPage;

  constructor(onOpenRecipe?: (shopId?: ShopId) => void, onOpenStaff?: () => void) {
    super();
    this._onOpenRecipe = onOpenRecipe;
    this._onOpenStaff = onOpenStaff;
    this._interiorPage = new ShopInteriorPage({
      onGoCraft: () => {
        this._interiorPage.close(true);
        this.close(true);
        this._onOpenRecipe?.(this._selected);
      },
      onGoHire: () => {
        this._interiorPage.close(true);
        this.close(true);
        this._onOpenStaff?.();
      },
    });
    this.visible = false;
    this._bgLayer.eventMode = 'static';

    this._topFrost.texture = verticalGradientTexture(0xFFFDF8, 0xFCF2E1, 0xF9EBD4, 64);
    this._topFrost.alpha = 0.95;
    this._topFrost.eventMode = 'static';

    this._mapWorld.addChild(this._mapSprite, this._waterGlints, this._landmarksLayer, this._fxLayer);
    this._mapWrap.addChild(this._mapWorld, this._mapBottomDock);
    this._listWrap.addChild(this._listScroll);

    this._bindMapPan();

    this.addChild(
      this._bgLayer,
      this._mapWrap,
      this._listWrap,
      this._topFrost,
      this._topFrostBorder,
      this._toolbarLayer,
      this._headerLayer,
    );
    OverlayManager.container.addChild(this);

    const refreshIfOpen = (): void => {
      if (this._isOpen) this.rebuild();
    };
    EventBus.on(EV.recipeChanged, refreshIfOpen);
    EventBus.on(EV.dispatchChanged, refreshIfOpen);
  }

  openShopInterior(shopId: ShopId): void {
    this._selected = shopId;
    this._interiorPage.openShop(shopId);
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  get isInteriorOpen(): boolean {
    return this._interiorPage.isOpen;
  }

  open(): void {
    this._isOpen = true;
    this.visible = true;
    this._mode = 'map';
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');

    const save = GameState.save;
    const readyNew = SHOPS.find((s) => isShopUnlocked(save, s.id) && (save.shops[s.id] ?? 0) === 0);
    const highestOpen = [...SHOPS].reverse().find((s) => (save.shops[s.id] ?? 0) > 0);
    this._selected = (readyNew ?? highestOpen ?? SHOPS[0]).id;

    gameTexture(GRAND_CITY_MAP);
    for (const s of SHOPS) {
      gameTexture(shopBuildingPath(s.id));
      gameTexture(shopBannerPath(s.id));
    }
    watchTextures(
      [
        GRAND_CITY_MAP,
        PAGE_LUXURY_ASSETS.shopListBg,
        LUXURY_TAB_ASSETS.roseActive,
        LUXURY_TAB_ASSETS.ivoryIdle,
        UI_SLICES.v16PillIvoryGold,
        UI_SLICES.v16BtnCtaAmber,
        UI_SLICES.v16BtnCtaGold,
      ],
      () => {
        if (!this._isOpen) return;
        this._layoutMapWorld();
        this.rebuild();
      },
    );

    this.relayout();
    this._focusOnShop(this._selected, false);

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
      onComplete: () => { this.visible = false; this.alpha = 1; },
    });
  }

  private get _headerTopY(): number {
    return Game.safeTop > 24 ? Game.safeTop + 42 : Math.max(16, Game.safeTop + 10);
  }

  private get _topOverlayBottom(): number {
    return this._headerTopY + 126;
  }

  relayout(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._layoutBackdrop(W, H);
    this._layoutMapWorld();
    this.rebuild();
  }

  private _layoutBackdrop(W: number, H: number): void {
    for (const c of this._bgLayer.removeChildren()) c.destroy({ children: true });
    this._bgLayer.addChild(new PIXI.Graphics().beginFill(0x1D120D, 1).drawRect(0, 0, W, H).endFill());
    const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const apply = (): void => {
      if (sp.destroyed) return;
      const tex = gameTexture(PAGE_LUXURY_ASSETS.shopListBg);
      if (!isTextureReady(tex)) return;
      sp.texture = tex;
      applyFit(sp, fitCover(tex.width, tex.height, W, H));
    };
    if (isTextureReady(gameTexture(PAGE_LUXURY_ASSETS.shopListBg))) apply();
    else whenTextureReady(PAGE_LUXURY_ASSETS.shopListBg, apply);
    this._bgLayer.addChild(sp);
  }

  private _syncTopChrome(): void {
    const W = Game.logicWidth;
    const topBarH = this._topOverlayBottom;
    const isList = this._mode === 'list';
    this._topFrost.texture = isList
      ? verticalGradientTexture(0x22150F, 0x22150F, 0x1A0F0B, 32)
      : verticalGradientTexture(0xFFFDF8, 0xFCF3E4, 0xF8EAD4, 48);
    this._topFrost.width = W;
    this._topFrost.height = topBarH;
    this._topFrost.alpha = isList ? 0.94 : 0.90;
    this._topFrostBorder.clear()
      .lineStyle(1.8, 0xDFB870, isList ? 0.72 : 0.92)
      .moveTo(0, topBarH)
      .lineTo(W, topBarH);
    drawDiamondStar(this._topFrostBorder, W / 2, topBarH, 4.5, 0xF5D488, 0.92);
  }

  rebuild(): void {
    if (!this._isOpen) return;
    this._cardButtons.clear();
    this._mapActionBtn = null;

    this._mapWrap.visible = this._mode === 'map';
    this._listWrap.visible = this._mode === 'list';

    this._syncTopChrome();
    this._buildHeader();
    this._refreshCurrencies();
    this._buildToolbar();

    if (this._mode === 'map') {
      this._buildLandmarks();
      this._buildMapBottomDock();
    } else {
      this._buildBannerList();
    }
  }

  refreshAffordable(): void {
    if (!this._isOpen) return;
    this._refreshCurrencies();
    const save = GameState.save;
    for (const [shopId, btn] of this._cardButtons) {
      const lv = save.shops[shopId] ?? 0;
      const count = resolveShopBuyCount(save, shopId, save.buyMode);
      const cost = shopUpgradeCostIn(save, shopId, lv, count);
      btn.setEnabled(save.money >= cost);
    }
    if (this._mapActionBtn && isShopUnlocked(save, this._selected)) {
      const lv = save.shops[this._selected] ?? 0;
      const count = resolveShopBuyCount(save, this._selected, save.buyMode);
      const cost = shopUpgradeCostIn(save, this._selected, lv, count);
      this._mapActionBtn.setEnabled(save.money >= cost);
    }
  }

  private _bindMapPan(): void {
    this._mapWorld.eventMode = 'static';
    this._mapWorld.cursor = 'grab';
    this._mapWorld.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      this._draggingMap = true;
      this._mapMoved = false;
      this._velY = 0;
      TweenManager.cancelTarget(this._mapWorld);
      this._dragStartY = e.global.y / Game.scale;
      this._dragOriginScroll = this._scrollY;
    });
    this._mapWorld.on('globalpointermove', (e: PIXI.FederatedPointerEvent) => {
      if (!this._draggingMap) return;
      const curY = e.global.y / Game.scale;
      const dy = curY - this._dragStartY;
      if (Math.abs(dy) > 7) this._mapMoved = true;
      const next = Math.max(this._minScrollY, Math.min(this._maxScrollY, this._dragOriginScroll + dy));
      this._velY = (next - this._scrollY) * 14;
      this._scrollY = next;
      this._mapWorld.y = this._scrollY;
    });
    const endDrag = (): void => {
      this._draggingMap = false;
    };
    this._mapWorld.on('pointerup', endDrag);
    this._mapWorld.on('pointerupoutside', endDrag);
  }

  private _layoutMapWorld(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._worldH = Math.round(W * MAP_ASPECT);

    const tex = gameTexture(GRAND_CITY_MAP);
    this._mapSprite.texture = tex;
    this._mapSprite.width = W;
    this._mapSprite.height = this._worldH;
    this._mapWorld.hitArea = new PIXI.Rectangle(0, -280, W, this._worldH + 560);

    // 底舱顶部坐标：滚动下限需预留底舱 + 安全区高度，确保最南端的甜品摊/甜品店及其铭牌也能完全滑出底舱上方不被遮挡
    const dockTopY = H - Game.safeBottom - DOCK_H - 12;
    this._maxScrollY = 0;
    this._minScrollY = Math.min(0, dockTopY + 18 - this._worldH);

    this._scrollY = Math.max(this._minScrollY, Math.min(this._maxScrollY, this._scrollY));
    this._mapWorld.y = this._scrollY;

    this._rebuildWaterGlints(W, this._worldH);
  }

  private _rebuildWaterGlints(w: number, h: number): void {
    for (const c of this._waterGlints.removeChildren()) c.destroy();
    this._glintNodes.length = 0;
    const riverPts: readonly [number, number][] = [
      [0.78, 0.22], [0.83, 0.33], [0.90, 0.44],
      [0.64, 0.50], [0.28, 0.57], [0.09, 0.67],
    ];
    riverPts.forEach(([nx, ny], i) => {
      const g = new PIXI.Graphics();
      drawDiamondStar(g, 0, 0, 5 + (i % 2) * 2.5, 0xFFF5CC, 0.85);
      g.position.set(nx * w, ny * h);
      this._waterGlints.addChild(g);
      this._glintNodes.push({ g, phase: i * 1.1 });
    });
  }

  private _focusOnShop(id: ShopId, animate = true): void {
    const spot = SHOP_MAP_SPOTS[id];
    const H = Game.logicHeight;
    const visTop = this._topOverlayBottom + 20;
    const visBot = H - Game.safeBottom - DOCK_H - 24;
    const visCenterY = (visTop + visBot) * 0.53;
    const bldgCenterInWorld = spot.ny * this._worldH - spot.size * 0.35;
    const targetY = Math.max(this._minScrollY, Math.min(this._maxScrollY, Math.round(visCenterY - bldgCenterInWorld)));

    this._velY = 0;
    this._scrollY = targetY;
    TweenManager.cancelTarget(this._mapWorld);
    if (animate) {
      TweenManager.to({
        target: this._mapWorld,
        props: { y: targetY },
        duration: 0.32,
        ease: Ease.easeOutQuad,
      });
    } else {
      this._mapWorld.y = targetY;
    }
  }

  private _tick(): void {
    if (!this._isOpen || this._mode !== 'map') return;
    const dt = Math.min(0.05, Game.ticker.deltaMS / 1000);
    this._time += dt;

    if (!this._draggingMap && Math.abs(this._velY) > 1) {
      this._scrollY = Math.max(this._minScrollY, Math.min(this._maxScrollY, this._scrollY + this._velY * dt));
      this._mapWorld.y = this._scrollY;
      this._velY *= Math.exp(-7.5 * dt);
      if (this._scrollY <= this._minScrollY || this._scrollY >= this._maxScrollY) this._velY = 0;
    }

    for (const lm of this._landmarks) {
      if (lm.selected || lm.readyNew) {
        const pulse = 1 + Math.sin(this._time * 3.2 + lm.phase) * 0.018;
        lm.bldgWrap.scale.set(pulse);
      } else {
        lm.bldgWrap.scale.set(1);
      }
      if (lm.readyNew) {
        lm.plate.scale.set(1 + Math.sin(this._time * 3.8 + lm.phase) * 0.028);
      } else {
        lm.plate.scale.set(1);
      }
    }

    for (const gl of this._glintNodes) {
      gl.g.alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this._time * 2.4 + gl.phase));
    }
  }

  private _buildHeader(): void {
    this._roseTxt.parent?.removeChild(this._roseTxt);
    this._cashTxt.parent?.removeChild(this._cashTxt);
    for (const c of this._headerLayer.removeChildren()) c.destroy({ children: true });

    const W = Game.logicWidth;
    const topY = this._headerTopY;
    const isList = this._mode === 'list';

    let back: PIXI.Container;
    if (isList) {
      back = new PIXI.Container();
      const bw = 114;
      const bh = 46;
      back.position.set(PAGE_PAD, topY + 6);
      back.addChild(
        new PIXI.Graphics()
          .lineStyle(1.6, 0xDFB870, 0.9)
          .beginFill(0x2D1B14, 0.92)
          .drawRoundedRect(0, 0, bw, bh, bh / 2)
          .endFill(),
      );
      const bTxt = makeText('< 返回', 21, 0xFFEBC0, true);
      bTxt.anchor.set(0.5);
      bTxt.position.set(bw / 2, bh / 2);
      back.addChild(bTxt);
      back.hitArea = new PIXI.Rectangle(-4, -4, bw + 8, bh + 8);
      back.eventMode = 'static';
      back.cursor = 'pointer';
      back.on('pointerdown', () => back.scale.set(0.95));
      const bUp = (): void => { back.scale.set(1); };
      back.on('pointerup', bUp);
      back.on('pointerupoutside', bUp);
      back.on('pointertap', () => this.close());
    } else {
      back = makeBackButton(() => this.close(), '返回');
      back.position.set(PAGE_PAD, topY);
    }
    TutorialManager.registerTarget('shop_map.back_btn', back);

    const title = makeText('名下产业', 31, isList ? 0xFFF2D4 : COLORS.ink, true);
    title.style.letterSpacing = 2;
    title.style.dropShadow = true;
    title.style.dropShadowColor = isList ? 0x100805 : 0xFFFFFF;
    title.style.dropShadowAlpha = isList ? 0.85 : 0.95;
    title.style.dropShadowBlur = isList ? 4 : 0;
    title.style.dropShadowDistance = 1.5;
    title.style.dropShadowAngle = Math.PI / 2;
    title.anchor.set(0.5);
    title.position.set(264, topY + 30);

    const rosePill = buildLightCurrencyPill(ICONS.currencyRose, this._roseTxt, 128);
    const cashPill = buildLightCurrencyPill(ICONS.coins, this._cashTxt, 156);
    rosePill.position.set(W - PAGE_PAD - 292, topY + 9);
    cashPill.position.set(W - PAGE_PAD - 156, topY + 9);

    this._headerLayer.addChild(back, title, rosePill, cashPill);
    this._refreshCurrencies();
  }

  private _refreshCurrencies(): void {
    const save = GameState.save;
    const roseStr = String(save.roses);
    if (this._roseTxt.text !== roseStr) {
      this._roseTxt.text = roseStr;
      this._roseTxt.scale.set(1);
    }
    const cashStr = formatMoney(save.money);
    if (this._cashTxt.text !== cashStr) {
      this._cashTxt.text = cashStr;
      this._cashTxt.scale.set(1);
      if (this._cashTxt.width > 74) this._cashTxt.scale.set(74 / this._cashTxt.width);
    }
  }

  /** 顶部副操控条：轻奢彩绘 2D 切页标签（商业版图 / 店铺列表）+ v16 商圈竞标胶囊 + 批量切换 */
  private _buildToolbar(): void {
    for (const c of this._toolbarLayer.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const barY = this._headerTopY + 70;

    const modes: [ViewMode, string][] = [
      ['map', '商业版图'],
      ['list', '店铺列表'],
    ];
    modes.forEach(([m, label], idx) => {
      const active = this._mode === m;
      const tab = new PIXI.Container();
      const tw = 132;
      const th = 42;
      tab.position.set(PAGE_PAD + idx * (tw + 8) + tw / 2, barY + th / 2);

      if (active) {
        tab.addChild(
          new PIXI.Graphics()
            .beginFill(0xFF8878, 0.22)
            .drawRoundedRect(-tw / 2 - 2, -th / 2 - 2, tw + 4, th + 4, (th + 4) / 2)
            .endFill(),
        );
      }
      const tabPath = active ? LUXURY_TAB_ASSETS.roseActive : LUXURY_TAB_ASSETS.ivoryIdle;
      tab.addChild(
        createNineSlice2x(
          { path: tabPath, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
          tw,
          th,
          true,
        ),
      );

      const txt = active
        ? makeDisplayText(label, 18, 0xFFFDF8, 0x7A1D2A, 2.8)
        : makeText(label, 18, 0x4E281A, true);
      txt.anchor.set(0.5);
      txt.position.set(0, -0.5);
      tab.addChild(txt);

      tab.hitArea = new PIXI.Rectangle(-tw / 2, -th / 2 - 2, tw, th + 4);
      tab.eventMode = 'static';
      tab.cursor = 'pointer';
      tab.on('pointerdown', () => tab.scale.set(0.95));
      const up = (): void => { tab.scale.set(1); };
      tab.on('pointerup', up);
      tab.on('pointerupoutside', up);
      tab.on('pointertap', () => {
        if (this._mode === m) return;
        AudioManager.play('ui_click');
        this._mode = m;
        this.rebuild();
        if (m === 'map') this._focusOnShop(this._selected, false);
      });
      this._toolbarLayer.addChild(tab);
    });

    // 中部：商圈冠名竞标战（v16 珠光金边胶囊）
    const save = GameState.save;
    if (isFeatureUnlocked(save, 'side_stock')) {
      const curShop = SHOPS.find((s) => s.id === this._selected) ?? SHOPS[0];
      const areaDef = AREAS.find((a) => a.id === curShop.area) ?? AREAS[0];
      const areaOpen = save.netWorth >= areaDef.unlockNetWorth;
      const crownTier = save.areaCrownLevels?.[areaDef.id] ?? 0;
      const crownW = 204;
      const crownPill = new PIXI.Container();
      crownPill.position.set(PAGE_PAD + 280, barY);
      crownPill.addChild(
        createNineSlice2x(
          { path: UI_SLICES.v16PillIvoryGold, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
          crownW,
          42,
          false,
        ),
      );
      const crownStr = !areaOpen
        ? `${areaDef.name}·待开放`
        : crownTier >= 3
          ? `✦ ${areaDef.name}满冠+60%`
          : `✦ ${areaDef.name}竞标 ${crownTier}/3`;
      const crownTxt = makeText(crownStr, 15, crownTier < 3 && areaOpen ? COLORS.roseDeep : COLORS.goldDeep, true);
      crownTxt.anchor.set(0.5);
      crownTxt.position.set(crownW / 2, 21);
      if (crownTxt.width > crownW - 26) crownTxt.scale.set((crownW - 26) / crownTxt.width);
      crownPill.addChild(crownTxt);
      crownPill.eventMode = 'static';
      crownPill.cursor = 'pointer';
      crownPill.on('pointertap', () => {
        if (!areaOpen) {
          ToastManager.show(`身价达到 ¥${formatMoney(areaDef.unlockNetWorth)} 开放「${areaDef.name}」竞标`);
          return;
        }
        void BusinessBattleModal.showAreaCrown(areaDef.id).then((won) => {
          if (won) this.rebuild();
        });
      });
      this._toolbarLayer.addChild(crownPill);
    }

    if (isFeatureUnlocked(save, 'buy_mode')) {
      const buyBar = new BuyModeBar(198, 42, () => this.rebuild());
      buyBar.position.set(W - PAGE_PAD - 198, barY);
      this._toolbarLayer.addChild(buyBar);
    }
  }

  /** 在 2.5D 大地图上按远近遮挡顺序排布 10 座独立绘制的地标建筑 */
  private _buildLandmarks(): void {
    for (const c of this._landmarksLayer.removeChildren()) c.destroy({ children: true });
    this._landmarks.length = 0;

    const W = Game.logicWidth;
    const save = GameState.save;
    const sorted = [...SHOPS].sort((a, b) => SHOP_MAP_SPOTS[a.id].ny - SHOP_MAP_SPOTS[b.id].ny);

    sorted.forEach((shop, idx) => {
      const spot = SHOP_MAP_SPOTS[shop.id];
      const unlocked = isShopUnlocked(save, shop.id);
      const level = save.shops[shop.id] ?? 0;
      const readyNew = unlocked && level === 0;
      const selected = shop.id === this._selected;

      const root = new PIXI.Container();
      const px = Math.round(spot.nx * W);
      const py = Math.round(spot.ny * this._worldH);
      root.position.set(px, py);

      // 1. 仅对当前选中的唯一地标绘制温润香槟金选中光托，杜绝满屏杂乱光圈！
      if (selected) {
        const ring = new PIXI.Graphics();
        ring.beginFill(0xFFE08C, 0.36).drawEllipse(0, -18, spot.size * 0.56, spot.size * 0.27).endFill();
        ring.lineStyle(3.2, 0xEC9B4E, 0.95).drawEllipse(0, -18, spot.size * 0.54, spot.size * 0.25);
        root.addChild(ring);
      }

      // 2. 独立绘制的扁平 2D 赛璐璐白金贴纸建筑精灵
      const bldgWrap = new PIXI.Container();
      const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      sp.anchor.set(0.5, 1);
      sp.y = 14;
      if (!unlocked) {
        sp.alpha = 0.62;
      }
      bldgWrap.addChild(sp);

      // 已挂载镇店爆品的开业建筑：屋檐右上悬浮白瓷描金镇店招牌小图章
      const eqMapKey = level > 0 ? save.equippedRecipes?.[shop.id] : undefined;
      if (eqMapKey && (save.discoveredRecipes?.[eqMapKey] ?? 0) > 0) {
        const badge = new PIXI.Container();
        badge.position.set(Math.round(spot.size * 0.34), -Math.round(spot.size * 0.56));
        const bRing = new PIXI.Graphics()
          .lineStyle(2.2, COLORS.rose, 1)
          .beginFill(0xFFFDF8, 0.97)
          .drawCircle(0, 0, 22)
          .endFill();
        const bIco = makeStickerSprite(recipeIconPath(eqMapKey), 36, 36, true);
        badge.addChild(bRing, bIco);
        bldgWrap.addChild(badge);
      }

      // 已委任驻店店长的开业建筑：屋檐左上悬浮圆形店长半身徽章
      const mgrMapId = level > 0 ? save.shopManagers?.[shop.id] : undefined;
      if (mgrMapId && (save.staff[mgrMapId] ?? 0) > 0) {
        const mgrDef = staffById(mgrMapId);
        const match = mgrDef.specialty === shop.preferredSpecialty;
        const mBadge = buildStaffBustAvatar(mgrMapId, 38, match ? COLORS.rose : 0xDFB870, true);
        mBadge.position.set(-Math.round(spot.size * 0.34), -Math.round(spot.size * 0.52));
        bldgWrap.addChild(mBadge);
      }

      root.addChild(bldgWrap);

      // 3. 干净克制的底座铭牌（白瓷底统一视觉，减少大面积红底色块喧宾夺主）
      const plate = this._buildBuildingNameplate(shop, unlocked, level, selected, readyNew);
      plate.position.set(0, 14);
      const halfW = (plate.width || 160) * 0.5;
      if (px - halfW < 10) plate.x = 10 - (px - halfW);
      if (px + halfW > W - 10) plate.x = (W - 10) - (px + halfW);
      root.addChild(plate);

      const lmEntry: LandmarkEntry = {
        id: shop.id,
        root,
        bldgWrap,
        bldgSprite: sp,
        plate,
        selected,
        readyNew,
        phase: idx * 0.85,
      };
      this._landmarks.push(lmEntry);

      const estDefaultH = spot.size * 0.94;
      root.hitArea = new PIXI.Rectangle(-spot.size * 0.56, -estDefaultH, spot.size * 1.12, estDefaultH + 42);

      const bPath = shopBuildingPath(shop.id);
      const fitBldg = (): void => {
        if (sp.destroyed) return;
        const tex = gameTexture(bPath);
        if (!isTextureReady(tex)) return;
        sp.texture = tex;
        if (!unlocked) applyGray(sp);
        const sc = spot.size / Math.max(1, tex.width);
        sp.scale.set(sc);
        const realH = tex.height * sc;
        root.hitArea = new PIXI.Rectangle(-spot.size * 0.56, -realH, spot.size * 1.12, realH + 42);
      };
      if (isTextureReady(gameTexture(bPath))) fitBldg();
      else whenTextureReady(bPath, fitBldg);

      root.eventMode = 'static';
      root.cursor = 'pointer';
      root.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        if (this._mapMoved) return;
        e.stopPropagation();
        AudioManager.play('ui_click');
        const wasSelected = this._selected === shop.id;
        this._selected = shop.id;
        if (readyNew && wasSelected) {
          this._buy(shop.id);
        } else if (level > 0 && wasSelected) {
          this._interiorPage.openShop(shop.id);
        } else {
          this.rebuild();
          this._focusOnShop(shop.id, true);
        }
      });

      this._landmarksLayer.addChild(root);
    });
  }

  private _buildBuildingNameplate(
    shop: ShopDef,
    unlocked: boolean,
    level: number,
    selected: boolean,
    readyNew: boolean,
  ): PIXI.Container {
    const save = GameState.save;
    const wrap = new PIXI.Container();

    const hero = heroForShop(shop.id);
    const showHero = Boolean(hero && unlocked);
    const avatarPad = showHero ? 26 : 0;

    const mainStr = !unlocked
      ? `${shop.name} · ¥${formatMoney(shop.unlockNetWorth)}`
      : readyNew
        ? `${shop.name} · 可开业`
        : `${shop.name} Lv.${level}`;

    const txtCol = !unlocked
      ? COLORS.inkMuted
      : selected || readyNew
        ? COLORS.roseDeep
        : COLORS.ink;
    const txt = makeText(mainStr, 15, txtCol, true);
    txt.anchor.set(0.5);

    const pw = Math.max(116, txt.width + 26 + avatarPad);
    const ph = 30;

    const bg = drawCreamCard(new PIXI.Graphics(), -pw / 2, -ph / 2, pw, ph, ph / 2, {
      fill: selected ? 0xFFF4E4 : 0xFFFDF9,
      alpha: unlocked ? 0.98 : 0.86,
      borderColor: selected ? COLORS.rose : (readyNew ? 0xEC9664 : 0xDFB870),
      borderWidth: selected ? 2.6 : 1.8,
    });
    wrap.addChild(bg);

    txt.position.set(avatarPad * 0.45, -0.5);
    wrap.addChild(txt);

    // 可开业建筑仅在铭牌右上角缀一枚精致小红点，画面清爽不杂乱
    if (readyNew) {
      const dot = new PIXI.Graphics()
        .lineStyle(1.8, 0xFFFFFF, 1)
        .beginFill(0xF0554D, 1)
        .drawCircle(pw / 2 - 6, -ph / 2 + 4, 5.5)
        .endFill();
      wrap.addChild(dot);
    }

    if (hero && showHero) {
      const met = effectiveBond(save, hero.id) > 0;
      const hx = -pw / 2 + 15;
      const ring = new PIXI.Graphics()
        .lineStyle(1.8, met ? COLORS.rose : 0xB8BECA, 1)
        .beginFill(met ? 0xFFF7EA : 0xD9DFE9, 1)
        .drawCircle(hx, 0, 13.5)
        .endFill();
      if (met) {
        const face = new PIXI.Sprite();
        face.anchor.set(0.5);
        face.position.set(hx, 0);
        const mask = new PIXI.Graphics().beginFill(0xFFFFFF).drawCircle(hx, 0, 12).endFill();
        face.mask = mask;
        showFigure(face, heroPortraitPath(hero.id), 25, 25);
        wrap.addChild(ring, mask, face);
      } else {
        const q = makeText('?', 15, 0x5A6475, true);
        q.anchor.set(0.5);
        q.position.set(hx, 0.5);
        wrap.addChild(ring, q);
      }
    }

    return wrap;
  }

  /** 大地图底部悬浮选中建筑操控卡（采用九宫格无损拉伸，绝不溢出右边界） */
  private _buildMapBottomDock(): void {
    for (const c of this._mapBottomDock.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const save = GameState.save;
    const shop = SHOPS.find((s) => s.id === this._selected) ?? SHOPS[0];
    const unlocked = isShopUnlocked(save, shop.id);
    const level = save.shops[shop.id] ?? 0;
    const readyNew = unlocked && level === 0;

    const dockW = W - 28;
    const dockX = 14;
    const dockY = H - Game.safeBottom - DOCK_H - 12;

    const card = new PIXI.Container();
    card.position.set(dockX, dockY);
    card.hitArea = new PIXI.Rectangle(0, 0, dockW, DOCK_H);
    card.eventMode = 'static';
    card.on('pointerdown', (e: PIXI.FederatedPointerEvent) => e.stopPropagation());

    // 胡桃古铜丝绒底舱牌 + 2D 香槟双金线 + 居中 ✦ 星芒（与明快海岸沙盘拉开强层级！）
    const bg = new PIXI.Graphics()
      .beginFill(0x0D0603, 0.45)
      .drawRoundedRect(2, 6, dockW - 4, DOCK_H, 24)
      .endFill()
      .lineStyle(readyNew ? 2.4 : 1.8, readyNew ? 0xFFE39C : 0xDFB870, 0.96)
      .beginFill(0x261812, 0.96)
      .drawRoundedRect(0, 0, dockW, DOCK_H, 24)
      .endFill()
      .lineStyle(0.9, 0xF7DFAA, 0.28)
      .drawRoundedRect(7, 7, dockW - 14, DOCK_H - 14, 18);
    drawDiamondStar(bg, dockW / 2, 7, 5.5, 0xF5D488, 0.95);
    card.addChild(bg);

    // 左侧：暖象牙建筑沙盘展示窗（已开业门店点击可直接进店实景！）
    const bx = 14;
    const by = 14;
    const bw = 164;
    const bh = DOCK_H - 28;
    const pedestalWrap = new PIXI.Container();
    pedestalWrap.position.set(bx, by);
    const pedestalBg = new PIXI.Graphics()
      .lineStyle(level > 0 ? 1.8 : 1.4, level > 0 ? 0xFFE09A : 0xDFB870, 0.92)
      .beginFill(0xFBF2E4, 0.96)
      .drawRoundedRect(0, 0, bw, bh, 18)
      .endFill();
    pedestalWrap.addChild(pedestalBg);

    const miniBldg = makeStickerSprite(shopBuildingPath(shop.id), bw - 14, bh - (level > 0 ? 28 : 10), true);
    miniBldg.position.set(bw / 2, (bh - (level > 0 ? 18 : 0)) / 2);
    if (!unlocked) {
      applyGray(miniBldg);
      miniBldg.alpha = 0.65;
    }
    pedestalWrap.addChild(miniBldg);

    const hero = heroForShop(shop.id);
    if (hero) {
      const met = effectiveBond(save, hero.id) > 0;
      const hx = 25;
      const hy = 25;
      const ring = new PIXI.Graphics()
        .lineStyle(2.2, met ? COLORS.rose : 0xB8BECA, 1)
        .beginFill(met ? 0xFFFDF8 : 0xD9DFE9, 1)
        .drawCircle(hx, hy, 19)
        .endFill();
      if (met) {
        const face = new PIXI.Sprite();
        face.anchor.set(0.5);
        face.position.set(hx, hy);
        const hMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawCircle(hx, hy, 17).endFill();
        face.mask = hMask;
        showFigure(face, heroPortraitPath(hero.id), 35, 35);
        pedestalWrap.addChild(ring, hMask, face);
      } else {
        const q = makeText('?', 20, 0x5A6475, true);
        q.anchor.set(0.5);
        q.position.set(hx, hy + 0.5);
        pedestalWrap.addChild(ring, q);
      }
    }

    if (level > 0) {
      const enterRibbon = new PIXI.Graphics()
        .beginFill(0xC85A48, 0.95)
        .drawRoundedRect(10, bh - 30, bw - 20, 24, 12)
        .endFill();
      const enterTxt = makeText('✦ 点击巡店实景', 14, 0xFFFDF8, true);
      enterTxt.anchor.set(0.5);
      enterTxt.position.set(bw / 2, bh - 18);
      pedestalWrap.addChild(enterRibbon, enterTxt);

      pedestalWrap.eventMode = 'static';
      pedestalWrap.cursor = 'pointer';
      pedestalWrap.on('pointertap', () => {
        AudioManager.play('ui_click');
        this._interiorPage.openShop(shop.id);
      });
    }
    card.addChild(pedestalWrap);

    // 右侧：店名、招牌、秒伤、可视化双装备槽位与进店/升级双按钮
    const rx = 192;
    const rw = dockW - 18 - rx;

    const areaName = AREAS.find((a) => a.id === shop.area)?.name ?? '';
    const titleStr = level > 0 ? `${shop.name} · ${shopProductAt(shop, level)}` : `${shop.name} · ${areaName}`;
    const nameTxt = makeText(titleStr, 23, 0xFFF7E8, true);
    nameTxt.position.set(rx, 14);
    if (nameTxt.width > rw - 98) nameTxt.scale.set((rw - 98) / nameTxt.width);
    card.addChild(nameTxt);

    if (unlocked) {
      const lvTxt = makeText(level > 0 ? `Lv.${level}` : '待开业', 20, level > 0 ? 0x7AEAC0 : 0xFF9EA6, true);
      lvTxt.anchor.set(1, 0);
      lvTxt.position.set(rx + rw, 16);
      card.addChild(lvTxt);

      const count = resolveShopBuyCount(save, shop.id, save.buyMode);
      const curInc = shopIncomeIn(save, shop.id, level);
      const nextInc = shopIncomeIn(save, shop.id, level + count);
      const incStr = level > 0
        ? `+¥${formatMoney(curInc)}/秒  →  +¥${formatMoney(nextInc)}`
        : `开业秒伤  +¥${formatMoney(nextInc)}/秒`;
      const incNode = makeNumText(incStr, 20, 0xFFE296);
      incNode.position.set(rx, 45);
      if (incNode.width > rw) incNode.scale.set(rw / incNode.width);
      card.addChild(incNode);

      if (level > 0) {
        // 已开业门店：高对比古铜玻璃「镇店爆品」+「驻店店长」双卡槽
        const eqKey = save.equippedRecipes?.[shop.id];
        const eqLv = eqKey ? (save.discoveredRecipes?.[eqKey] ?? 0) : 0;
        const eqRec = eqKey && eqLv > 0 ? resolveRecipe(eqKey, eqLv) : null;
        const mgrId = save.shopManagers?.[shop.id];
        const mgrDef = mgrId && (save.staff[mgrId] ?? 0) > 0 ? staffById(mgrId) : null;
        const mgrMult = shopManagerMultiplier(save, shop.id);

        const chipGap = 10;
        const chipW = Math.floor((rw - chipGap) / 2);
        const chipH = 54;
        const chipY = 76;

        // 左卡槽：镇店招牌 / 贵宾茶歇
        const roleMeta = shopRecipeSlotMeta(shop.id);
        const dishSlot = new PIXI.Container();
        dishSlot.position.set(rx, chipY);
        dishSlot.addChild(
          new PIXI.Graphics()
            .lineStyle(1.4, eqRec ? 0xFFE09A : 0x9E7B58, eqRec ? 0.92 : 0.62)
            .beginFill(eqRec ? 0x3A241A : 0x1D110C, 0.92)
            .drawRoundedRect(0, 0, chipW, chipH, 16)
            .endFill(),
        );
        const dIconBg = new PIXI.Graphics()
          .lineStyle(1.2, eqRec ? 0xFFE09A : 0xB8946E, 0.9)
          .beginFill(0xFFF9EE, 0.96)
          .drawRoundedRect(7, 6, 42, 42, 12)
          .endFill();
        dishSlot.addChild(dIconBg);
        const dIcon = makeStickerSprite(eqRec ? recipeIconPath(eqRec.comboKey) : ICONS.sideLab, 36, 36, true);
        dIcon.position.set(28, 27);
        if (!eqRec) dIcon.alpha = 0.78;
        dishSlot.addChild(dIcon);

        const labUnlocked = isFeatureUnlocked(save, 'side_lab');
        const dTitle = makeText(
          eqRec ? eqRec.name : labUnlocked ? roleMeta.emptyTitle : '甜品摊 Lv.5 解锁',
          15,
          eqRec ? 0xFFF7E8 : labUnlocked ? 0xFFE29C : 0xA89282,
          true,
        );
        dTitle.position.set(56, 8);
        if (dTitle.width > chipW - 64) dTitle.scale.set((chipW - 64) / dTitle.width);
        const dSub = makeText(
          eqRec
            ? `${eqRec.grade}级 · ${roleMeta.roleTag}`
            : !labUnlocked
              ? '开启爆品研发工坊'
              : roleMeta.isCulinary
                ? '挑选招牌甜点上架'
                : '高定下午茶招待名流',
          13,
          eqRec ? 0xFFAC9C : 0xCCB39E,
          Boolean(eqRec),
        );
        dSub.position.set(56, 29);
        if (dSub.width > chipW - 64) dSub.scale.set((chipW - 64) / dSub.width);
        dishSlot.addChild(dTitle, dSub);
        dishSlot.eventMode = 'static';
        dishSlot.cursor = 'pointer';
        dishSlot.on('pointertap', () => {
          AudioManager.play('ui_click');
          if (!isFeatureUnlocked(GameState.save, 'side_lab')) {
            ToastManager.show(FEATURE_UNLOCK_META.side_lab.lockToast);
            return;
          }
          ShopEquipPickerModal.pickRecipeForShop(shop.id, () => {
            this.close(true);
            this._onOpenRecipe?.(shop.id);
          });
        });
        card.addChild(dishSlot);

        // 右卡槽：驻店店长
        const mgrSlot = new PIXI.Container();
        mgrSlot.position.set(rx + chipW + chipGap, chipY);
        mgrSlot.addChild(
          new PIXI.Graphics()
            .lineStyle(1.4, mgrDef ? 0xFFE09A : 0x9E7B58, mgrDef ? 0.92 : 0.62)
            .beginFill(mgrDef ? 0x3A241A : 0x1D110C, 0.92)
            .drawRoundedRect(0, 0, chipW, chipH, 16)
            .endFill(),
        );
        if (mgrDef && mgrId) {
          const bust = buildStaffBustAvatar(
            mgrId,
            42,
            mgrDef.specialty === shop.preferredSpecialty ? COLORS.rose : 0xDFB870,
            true,
          );
          bust.position.set(28, 27);
          mgrSlot.addChild(bust);
        } else {
          const mBg = new PIXI.Graphics()
            .lineStyle(1.2, 0xB8946E, 0.9)
            .beginFill(0xFFF9EE, 0.96)
            .drawCircle(28, 27, 21)
            .endFill();
          const mIcon = makeStickerSprite(ICONS.staff, 32, 32, true);
          mIcon.position.set(28, 27);
          mIcon.alpha = 0.78;
          mgrSlot.addChild(mBg, mIcon);
        }
        const mTitle = makeText(mgrDef ? mgrDef.name : '+ 委任店长', 15, mgrDef ? 0xFFF7E8 : 0xFFE29C, true);
        mTitle.position.set(56, 8);
        if (mTitle.width > chipW - 64) mTitle.scale.set((chipW - 64) / mTitle.width);
        const mSubStr = mgrDef
          ? `${mgrDef.specialty === shop.preferredSpecialty ? '✦共振' : '驻店'} +${Math.round((mgrMult - 1) * 100)}%`
          : '选派精英进店';
        const mSub = makeText(mSubStr, 13, mgrDef ? 0x7AEAC0 : 0xCCB39E, Boolean(mgrDef));
        mSub.position.set(56, 29);
        if (mSub.width > chipW - 64) mSub.scale.set((chipW - 64) / mSub.width);
        mgrSlot.addChild(mTitle, mSub);
        mgrSlot.eventMode = 'static';
        mgrSlot.cursor = 'pointer';
        mgrSlot.on('pointertap', () => {
          AudioManager.play('ui_click');
          StaffPickerModal.pickManagerForShop(shop.id, () => {
            this.close(true);
            this._onOpenStaff?.();
          });
        });
        card.addChild(mgrSlot);
      } else {
        const synNode = makeText(synergyShort(shop, level), 15, level >= 25 ? 0x7AEAC0 : 0xD9C2AC, true);
        synNode.position.set(rx, 92);
        if (synNode.width > rw) synNode.scale.set(rw / synNode.width);
        card.addChild(synNode);
      }

      const cost = shopUpgradeCostIn(save, shop.id, level, count);
      TutorialManager.registerTarget('shop_map.stall_buy_btn', null);
      TutorialManager.registerTarget('shop_map.enter_interior_btn', null);
      if (level > 0) {
        const enterW = 144;
        const upgW = rw - enterW - 10;
        const enterBtn = this._buildV16ShopBtn(
          enterW,
          50,
          UI_SLICES.v16BtnCtaAmber,
          '进店经营',
          18,
          0x6E1B16,
          () => this._interiorPage.openShop(shop.id),
        );
        enterBtn.wrap.position.set(rx + enterW / 2, DOCK_H - 36);
        card.addChild(enterBtn.wrap);
        if (shop.id === 'stall') {
          TutorialManager.registerTarget('shop_map.enter_interior_btn', enterBtn.wrap);
        }

        const btnLabel = count > 1
          ? `连升+${count} · ¥${formatMoney(cost)}`
          : `升级 · ¥${formatMoney(cost)}`;
        const btn = this._buildV16ShopBtn(
          upgW,
          50,
          UI_SLICES.v16BtnCtaGold,
          btnLabel,
          18,
          0x7A4808,
          () => this._buy(shop.id),
        );
        btn.setEnabled(save.money >= cost);
        btn.wrap.position.set(rx + enterW + 10 + upgW / 2, DOCK_H - 36);
        card.addChild(btn.wrap);
        this._mapActionBtn = btn;
      } else {
        const btn = this._buildV16ShopBtn(
          rw,
          50,
          UI_SLICES.v16BtnCtaAmber,
          `✦ 新店开业 · ¥${formatMoney(cost)}`,
          19,
          0x6E1B16,
          () => this._buy(shop.id),
        );
        btn.setEnabled(save.money >= cost);
        btn.wrap.position.set(rx + rw / 2, DOCK_H - 36);
        card.addChild(btn.wrap);
        this._mapActionBtn = btn;
        if (shop.id === 'stall') {
          TutorialManager.registerTarget('shop_map.stall_buy_btn', btn.wrap);
        }
      }
    } else {
      const needTxt = makeText(`解锁门槛：身价达到 ¥${formatMoney(shop.unlockNetWorth)}`, 18, 0xE2CBB6, true);
      needTxt.position.set(rx, 54);
      if (needTxt.width > rw) needTxt.scale.set(rw / needTxt.width);
      card.addChild(needTxt);

      const bar = new ProgressBar(rw, 18, 0xE59B4E, 0x3F2A1F, 0.95);
      bar.progress = save.netWorth / Math.max(1, shop.unlockNetWorth);
      bar.position.set(rx, 92);
      card.addChild(bar);

      const progTxt = makeText(`当前 ¥${formatMoney(save.netWorth)} / ¥${formatMoney(shop.unlockNetWorth)}`, 15, 0xF2D59B, true);
      progTxt.position.set(rx, 120);
      card.addChild(progTxt);
    }

    this._mapBottomDock.addChild(card);
  }

  /** 次要模式：宽幅插画门头卡片列表 */
  private _buildBannerList(): void {
    for (const c of this._listScroll.content.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const listTop = this._topOverlayBottom + 12;
    const listH = H - Game.safeBottom - 16 - listTop;

    this._listScroll.position.set(0, listTop);
    this._listScroll.setViewport(W, listH);

    const cardX = Math.round((W - CARD_W) / 2);
    SHOPS.forEach((shop, idx) => {
      const card = this._buildStorefrontCard(shop);
      card.position.set(cardX, 4 + idx * (CARD_H + CARD_GAP));
      this._listScroll.content.addChild(card);
    });
    this._listScroll.setContentHeight(SHOPS.length * (CARD_H + CARD_GAP) + 24);
  }

  private _buildStorefrontCard(shop: ShopDef): PIXI.Container {
    const save = GameState.save;
    const unlocked = isShopUnlocked(save, shop.id);
    const level = save.shops[shop.id] ?? 0;
    const readyNew = unlocked && level === 0;

    const card = new PIXI.Container();
    card.addChild(
      new PIXI.Graphics()
        .beginFill(0x0D0603, 0.42)
        .drawRoundedRect(2, 6, CARD_W - 4, CARD_H, 22)
        .endFill()
        .lineStyle(readyNew ? 2.2 : 1.5, readyNew ? 0xFFE39C : unlocked ? 0xDFB870 : 0x7A5C48, readyNew ? 1 : 0.72)
        .beginFill(unlocked ? 0x2B1B14 : 0x20140F, 0.96)
        .drawRoundedRect(0, 0, CARD_W, CARD_H, 22)
        .endFill()
        .lineStyle(0.9, 0xF7DFAA, 0.22)
        .drawRoundedRect(6, 6, CARD_W - 12, CARD_H - 12, 16),
    );

    const px = 12;
    const py = 12;
    const pw = 296;
    const ph = CARD_H - 24;

    const photoBg = new PIXI.Graphics().beginFill(0xEFE3CE, 1).drawRoundedRect(px, py, pw, ph, 18).endFill();
    const photoMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(px, py, pw, ph, 18).endFill();
    const photo = new PIXI.Sprite();
    photo.mask = photoMask;
    if (!unlocked) {
      photo.alpha = 0.56;
    }

    const bannerPath = shopBannerPath(shop.id);
    const fitBanner = (): void => {
      if (photo.destroyed) return;
      const tex = gameTexture(bannerPath);
      if (!isTextureReady(tex)) return;
      photo.texture = tex;
      if (!unlocked) applyGray(photo);
      const fit = fitCover(tex.width, tex.height, pw, ph);
      applyFit(photo, { ...fit, x: px + fit.x, y: py + fit.y });
    };
    if (isTextureReady(gameTexture(bannerPath))) fitBanner();
    else whenTextureReady(bannerPath, fitBanner);

    const photoRim = new PIXI.Graphics()
      .lineStyle(1.8, readyNew ? 0xEA935E : 0xDFC08E, 0.92)
      .drawRoundedRect(px, py, pw, ph, 18);

    card.addChild(photoBg, photoMask, photo, photoRim);

    const hero = heroForShop(shop.id);
    if (hero) {
      const met = effectiveBond(save, hero.id) > 0;
      const hx = px + 30;
      const hy = py + 30;
      const ring = new PIXI.Graphics()
        .lineStyle(2.6, met ? 0xFFFDF8 : 0xB8BECA, 1)
        .beginFill(met ? 0xFFF6E6 : 0xD9DFE9, 1)
        .drawCircle(hx, hy, 24)
        .endFill();
      if (met) {
        const face = new PIXI.Sprite();
        face.anchor.set(0.5);
        face.position.set(hx, hy);
        const hMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawCircle(hx, hy, 21.5).endFill();
        face.mask = hMask;
        showFigure(face, heroPortraitPath(hero.id), 45, 45);
        card.addChild(ring, hMask, face);
      } else {
        const q = makeText('?', 24, 0x5A6475, true);
        q.anchor.set(0.5);
        q.position.set(hx, hy + 0.5);
        card.addChild(ring, q);
      }
    }

    const eqListKey = level > 0 ? save.equippedRecipes?.[shop.id] : undefined;
    const eqListLv = eqListKey ? (save.discoveredRecipes?.[eqListKey] ?? 0) : 0;
    const eqListRec = eqListKey && eqListLv > 0 ? resolveRecipe(eqListKey, eqListLv) : null;

    const areaName = AREAS.find((a) => a.id === shop.area)?.name ?? '';
    const listRoleMeta = shopRecipeSlotMeta(shop.id);
    const tagStr = eqListRec
      ? `${listRoleMeta.roleTag} · ${eqListRec.name}`
      : level > 0
        ? `招牌 · ${shopProductAt(shop, level)}`
        : `${areaName}`;
    const tagTxt = makeText(tagStr, 14, 0xFFFDF8, true);
    const tagW = Math.min(pw - (eqListRec ? 66 : 20), tagTxt.width + 20);
    const tagBg = new PIXI.Graphics()
      .beginFill(eqListRec ? 0x8F2E24 : 0x362415, 0.80)
      .drawRoundedRect(px + 10, py + ph - 32, tagW, 24, 12)
      .endFill();
    tagTxt.anchor.set(0.5);
    tagTxt.position.set(px + 10 + tagW / 2, py + ph - 20);
    if (tagTxt.width > tagW - 14) tagTxt.scale.set((tagW - 14) / tagTxt.width);
    card.addChild(tagBg, tagTxt);

    if (eqListRec) {
      const rxBadge = px + pw - 28;
      const ryBadge = py + ph - 28;
      const rRing = new PIXI.Graphics()
        .lineStyle(2.2, COLORS.rose, 1)
        .beginFill(0xFFFDF8, 0.98)
        .drawCircle(rxBadge, ryBadge, 22)
        .endFill();
      const rIco = makeStickerSprite(recipeIconPath(eqListRec.comboKey), 36, 36, true);
      rIco.position.set(rxBadge, ryBadge);
      card.addChild(rRing, rIco);
    }

    if (level > 0) {
      const enterBadge = new PIXI.Graphics()
        .beginFill(0xC85A48, 0.92)
        .drawRoundedRect(px + pw - 96, py + 10, 86, 26, 13)
        .endFill();
      const enterBadgeTxt = makeText('✦ 进店实景', 14, 0xFFFDF8, true);
      enterBadgeTxt.anchor.set(0.5);
      enterBadgeTxt.position.set(px + pw - 53, py + 23);
      card.addChild(enterBadge, enterBadgeTxt);

      photoBg.eventMode = 'static';
      photoBg.cursor = 'pointer';
      photoBg.on('pointertap', () => {
        if (this._listScroll.dragging) return;
        AudioManager.play('ui_click');
        this._selected = shop.id;
        this._interiorPage.openShop(shop.id);
      });
    }

    if (!unlocked) {
      const lockIco = makeStickerSprite(ICONS.lock, 48, 48, true);
      lockIco.position.set(px + pw / 2, py + ph / 2 - 4);
      card.addChild(lockIco);
    }

    const rx = 324;
    const rw = CARD_W - 20 - rx;

    const nameTxt = makeText(shop.name, 25, unlocked ? 0xFFF7E8 : 0xB89F8F, true);
    nameTxt.position.set(rx, 15);
    card.addChild(nameTxt);

    if (unlocked) {
      const lvTxt = makeText(level > 0 ? `Lv.${level}` : '新店待开业', 20, level > 0 ? 0x7AEAC0 : 0xFF9EA6, true);
      lvTxt.anchor.set(1, 0);
      lvTxt.position.set(rx + rw, 19);
      card.addChild(lvTxt);

      const count = resolveShopBuyCount(save, shop.id, save.buyMode);
      const curInc = shopIncomeIn(save, shop.id, level);
      const nextInc = shopIncomeIn(save, shop.id, level + count);
      const displayInc = level > 0 ? curInc : nextInc;

      const incNum = makeNumText(`+¥${formatMoney(displayInc)}/秒`, 25, 0xFFE296);
      incNum.position.set(rx, 48);
      if (incNum.width > rw) incNum.scale.set(rw / incNum.width);
      card.addChild(incNum);

      if (level > 0) {
        const mgrId = save.shopManagers?.[shop.id];
        const mgrDef = mgrId && (save.staff[mgrId] ?? 0) > 0 ? staffById(mgrId) : null;
        const pGap = 8;
        const pW = Math.floor((rw - pGap) / 2);
        const pH = 40;
        const pY = 86;

        // 列表卡快捷槽1：镇店招牌 / 贵宾茶歇
        const dPill = new PIXI.Container();
        dPill.position.set(rx, pY);
        dPill.addChild(
          new PIXI.Graphics()
            .lineStyle(1.3, eqListRec ? 0xFFE09A : 0x9E7B58, eqListRec ? 0.9 : 0.62)
            .beginFill(eqListRec ? 0x3D261C : 0x1E120D, 0.92)
            .drawRoundedRect(0, 0, pW, pH, 14)
            .endFill(),
        );
        const dIc = makeStickerSprite(eqListRec ? recipeIconPath(eqListRec.comboKey) : ICONS.sideLab, 28, 28, true);
        dIc.position.set(22, pH / 2);
        if (!eqListRec) dIc.alpha = 0.80;
        const dLb = makeText(
          eqListRec ? eqListRec.name : `+ ${listRoleMeta.roleTag}`,
          14,
          eqListRec ? 0xFFE4A6 : 0xDBC2AC,
          true,
        );
        dLb.position.set(42, 10);
        if (dLb.width > pW - 48) dLb.scale.set((pW - 48) / dLb.width);
        dPill.addChild(dIc, dLb);
        dPill.eventMode = 'static';
        dPill.cursor = 'pointer';
        dPill.on('pointertap', () => {
          if (this._listScroll.dragging) return;
          AudioManager.play('ui_click');
          ShopEquipPickerModal.pickRecipeForShop(shop.id, () => {
            this.close(true);
            this._onOpenRecipe?.(shop.id);
          });
        });
        card.addChild(dPill);

        // 列表卡快捷槽2：驻店店长
        const mPill = new PIXI.Container();
        mPill.position.set(rx + pW + pGap, pY);
        mPill.addChild(
          new PIXI.Graphics()
            .lineStyle(1.3, mgrDef ? 0xFFE09A : 0x9E7B58, mgrDef ? 0.9 : 0.62)
            .beginFill(mgrDef ? 0x3D261C : 0x1E120D, 0.92)
            .drawRoundedRect(0, 0, pW, pH, 14)
            .endFill(),
        );
        if (mgrDef && mgrId) {
          const av = buildStaffBustAvatar(mgrId, 30, COLORS.rose, true);
          av.position.set(22, pH / 2);
          mPill.addChild(av);
        } else {
          const avIc = makeStickerSprite(ICONS.staff, 26, 26, true);
          avIc.position.set(22, pH / 2);
          avIc.alpha = 0.80;
          mPill.addChild(avIc);
        }
        const mLb = makeText(mgrDef ? `店长:${mgrDef.name}` : '+ 派店长', 14, mgrDef ? 0x7AEAC0 : 0xDBC2AC, true);
        mLb.position.set(42, 10);
        if (mLb.width > pW - 48) mLb.scale.set((pW - 48) / mLb.width);
        mPill.addChild(mLb);
        mPill.eventMode = 'static';
        mPill.cursor = 'pointer';
        mPill.on('pointertap', () => {
          if (this._listScroll.dragging) return;
          AudioManager.play('ui_click');
          StaffPickerModal.pickManagerForShop(shop.id, () => {
            this.close(true);
            this._onOpenStaff?.();
          });
        });
        card.addChild(mPill);
      } else {
        const synTxt = makeText(synergyShort(shop, level), 15, level >= 25 ? 0x7AEAC0 : 0xD9C2AC, true);
        synTxt.position.set(rx, 92);
        if (synTxt.width > rw) synTxt.scale.set(rw / synTxt.width);
        card.addChild(synTxt);
      }

      const cost = shopUpgradeCostIn(save, shop.id, level, count);
      if (level > 0) {
        const enterW = 114;
        const upgW = rw - enterW - 8;
        const enterBtn = this._buildV16ShopBtn(
          enterW,
          48,
          UI_SLICES.v16BtnCtaAmber,
          '进店经营',
          17,
          0x6E1B16,
          () => {
            if (this._listScroll.dragging) return;
            this._selected = shop.id;
            this._interiorPage.openShop(shop.id);
          },
        );
        enterBtn.wrap.position.set(rx + enterW / 2, CARD_H - 36);
        card.addChild(enterBtn.wrap);

        const btnLabel = count > 1
          ? `连升+${count} · ¥${formatMoney(cost)}`
          : `升级 · ¥${formatMoney(cost)}`;
        const btn = this._buildV16ShopBtn(
          upgW,
          48,
          UI_SLICES.v16BtnCtaGold,
          btnLabel,
          18,
          0x7A4808,
          () => {
            if (this._listScroll.dragging) return;
            this._selected = shop.id;
            this._buy(shop.id);
          },
        );
        btn.setEnabled(save.money >= cost);
        btn.wrap.position.set(rx + enterW + 8 + upgW / 2, CARD_H - 36);
        card.addChild(btn.wrap);
        this._cardButtons.set(shop.id, btn);
      } else {
        const btn = this._buildV16ShopBtn(
          rw,
          48,
          UI_SLICES.v16BtnCtaAmber,
          `✦ 新店开业 · ¥${formatMoney(cost)}`,
          19,
          0x6E1B16,
          () => {
            if (this._listScroll.dragging) return;
            this._selected = shop.id;
            this._buy(shop.id);
          },
        );
        btn.setEnabled(save.money >= cost);
        btn.wrap.position.set(rx + rw / 2, CARD_H - 36);
        card.addChild(btn.wrap);
        this._cardButtons.set(shop.id, btn);
      }
    } else {
      const needTxt = makeText(`解锁条件：身价达 ¥${formatMoney(shop.unlockNetWorth)}`, 18, 0xDFC8B4, true);
      needTxt.position.set(rx, 60);
      if (needTxt.width > rw) needTxt.scale.set(rw / needTxt.width);
      card.addChild(needTxt);

      const bar = new ProgressBar(rw, 18, 0xE59B4E, 0x3F2A1F, 0.95);
      bar.progress = save.netWorth / Math.max(1, shop.unlockNetWorth);
      bar.position.set(rx, 98);
      card.addChild(bar);

      const progTxt = makeText(`¥${formatMoney(save.netWorth)} / ¥${formatMoney(shop.unlockNetWorth)}`, 15, 0xF2D59B, true);
      progTxt.position.set(rx, 126);
      card.addChild(progTxt);
    }

    return card;
  }

  private _buildV16ShopBtn(
    w: number,
    h: number,
    slicePath: string,
    label: string,
    fontSize: number,
    strokeCol: number,
    onTap: () => void,
  ): ShopBtnRef {
    const wrap = new PIXI.Container();
    wrap.addChild(
      createNineSlice2x(
        { path: slicePath, pad2x: 8, left2x: 80, top2x: 42, right2x: 80, bottom2x: 42 },
        w,
        h,
        true,
      ),
    );
    const txt = makeDisplayText(label, fontSize, 0xFFFDF8, strokeCol, 3.2);
    txt.anchor.set(0.5);
    txt.position.set(0, -1);
    if (txt.width > w - 22) txt.scale.set((w - 22) / txt.width);
    wrap.addChild(txt);
    wrap.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    let enabled = true;
    wrap.on('pointerdown', () => { if (enabled) wrap.scale.set(0.95); });
    const up = (): void => { wrap.scale.set(1); };
    wrap.on('pointerup', up);
    wrap.on('pointerupoutside', up);
    wrap.on('pointertap', () => onTap());
    return {
      wrap,
      setEnabled: (on: boolean) => {
        enabled = on;
        wrap.alpha = on ? 1 : 0.48;
      },
    };
  }

  private _spawnUpgradeSparkles(id: ShopId): void {
    const spot = SHOP_MAP_SPOTS[id];
    const cx = spot.nx * Game.logicWidth;
    const cy = spot.ny * this._worldH - spot.size * 0.45;
    for (let i = 0; i < 7; i++) {
      const g = new PIXI.Graphics();
      drawDiamondStar(g, 0, 0, 7 + (i % 2) * 3, i % 2 === 0 ? 0xFFE680 : 0xFFFFFF, 0.98);
      g.position.set(cx, cy);
      this._fxLayer.addChild(g);
      const ang = (Math.PI * 2 * i) / 7 - Math.PI / 2;
      const tx = cx + Math.cos(ang) * (46 + Math.random() * 24);
      const ty = cy + Math.sin(ang) * (36 + Math.random() * 20) - 24;
      TweenManager.to({
        target: g,
        props: { x: tx, y: ty, alpha: 0 },
        duration: 0.44,
        ease: Ease.easeOutQuad,
        onComplete: () => g.destroy(),
      });
    }
  }

  private _buy(id: ShopId): void {
    const r = GameState.buyShop(id, GameState.save.buyMode);
    if (!r) {
      ToastManager.show('现金还差一点点，回首页点单或稍候即可升级');
      return;
    }
    AudioManager.play(r.milestoneReached > 0 ? 'level_up' : 'coin_spend');
    if (r.milestoneReached > 0) {
      ToastManager.show(`✦ 突破 Lv.${r.milestoneReached} 质变！收益翻倍 · 玫瑰+${r.rosesGained}`, 'success');
    }
    this.rebuild();
    if (this._mode === 'map') {
      this._spawnUpgradeSparkles(id);
      const lm = this._landmarks.find((x) => x.id === id);
      if (lm) {
        const sx = lm.bldgSprite.scale.x;
        const sy = lm.bldgSprite.scale.y;
        lm.bldgSprite.scale.set(sx * 1.09, sy * 1.09);
        TweenManager.to({
          target: lm.bldgSprite.scale,
          props: { x: sx, y: sy },
          duration: 0.24,
          ease: Ease.easeOutBack,
        });
      }
    }
  }
}
