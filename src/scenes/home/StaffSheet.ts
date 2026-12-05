/**
 * 精英店员页（`StaffSheet` · 孔雀青黛丝绒人才廊 × 彩绘 2D 城区标签 × 大幅高定肖像卡重构版）：
 * - 全幅「香槟天窗 × 深孔雀青黛丝绒」专属色系（#122E38），与可可/祖母绿/午夜蓝/酒红/梅紫/曜石红彻底区分；
 * - 顶部 6 大城区切换升级为轻盈高对比 2D 彩绘珐琅标签（选中孔雀碧青 / 可选亮珍珠香槟 / 未开暗青玻璃）；
 * - 2×2 店员卡改为「暖象牙摄影棚立绘窗 + 深青黛丝绒底座 + v16 立体鎏金录用/升级钮」，未开业店员保持实心冷灰真剪影。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  LUXURY_TAB_ASSETS,
  PAGE_LUXURY_ASSETS,
  SHOP_ICONS,
  UI_SLICES,
  staffFigurePath,
} from '@/data/art';
import { MAX_STAR, STAFF_BALANCE } from '@/data/balance';
import { SPECIALTY_META, STAFF, staffById, type StaffDef, type StaffId } from '@/data/staff';
import { AREAS, SHOPS, shopById, type AreaId } from '@/data/world';
import { assignedShopOfStaff, isStaffOnDispatch } from '@/sim/dispatchSim';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import {
  areaStaffMultiplier,
  resolveStaffBuyCount,
  staffIncomeIn,
  staffInArea,
  staffStar,
  staffUpgradeCost,
  staffUpgradeCostN,
} from '@/sim/economy';
import { isFeatureUnlocked } from '@/sim/featureUnlocks';
import { formatMoney } from '@/sim/format';
import { isStaffAvailable } from '@/sim/unlocks';
import { BuyModeBar } from '@/ui/BuyModeBar';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { buildLightCurrencyPill, PAGE_PAD } from '@/ui/Page';
import {
  COLORS,
  createNineSlice2x,
  drawStars,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import {
  applyFit,
  applySilhouette,
  fitCover,
  gameTexture,
  isTextureReady,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';
import { HirePopup } from './HirePopup';
import { StaffPickerModal } from './StaffPickerModal';
import { StaffPolaroidModal } from './StaffPolaroidModal';

const TOP_H = 58;
const TAB_H = 44;
const TEAM_H = 74;
const GAP = 16;
const PAD = PAGE_PAD;
const PLINTH_H = 164;
const CARD_STARS = [3, 5] as const;

interface StaffActionRef {
  wrap: PIXI.Container;
  setEnabled: (on: boolean) => void;
}

function shopsOf(area: AreaId): Set<string> {
  return new Set(SHOPS.filter((s) => s.area === area).map((s) => s.id));
}

function staffOf(area: AreaId): StaffDef[] {
  const shops = shopsOf(area);
  return STAFF.filter((s) => shops.has(s.shop));
}

/** 有人能新录用时，底栏入口亮红点 */
export function staffHasAffordable(): boolean {
  const save = GameState.save;
  return STAFF.some(
    (s) => isStaffAvailable(save, s.id) && (save.staff[s.id] ?? 0) === 0 && save.money >= staffUpgradeCost(s.id, 0),
  );
}

export class StaffSheet extends PIXI.Container {
  private readonly _bgLayer = new PIXI.Container();
  private readonly _top = new PIXI.Container();
  private readonly _tabs = new PIXI.Container();
  private readonly _team = new PIXI.Container();
  private readonly _grid = new PIXI.Container();
  private readonly _moneyWrap = new PIXI.Container();
  private readonly _roseTxt = makeNumText('0', 20, COLORS.ink);
  private readonly _moneyTxt = makeNumText('0', 20, COLORS.ink);
  private readonly _popup = new HirePopup();
  private readonly _buttons = new Map<StaffId, StaffActionRef>();
  private readonly _onOpenDispatch?: () => void;
  private _area: AreaId = 'oldstreet';
  private _isOpen = false;

  constructor(onOpenDispatch?: () => void) {
    super();
    this._onOpenDispatch = onOpenDispatch;
    this.visible = false;
    this._bgLayer.eventMode = 'static';
    this.addChild(this._bgLayer, this._top, this._tabs, this._team, this._grid);
    OverlayManager.container.addChild(this);
    EventBus.on(EV.dispatchChanged, () => {
      if (this._isOpen) this.rebuild();
    });
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  get isPopupOpen(): boolean {
    return this._popup.isOpen || StaffPolaroidModal.isOpen;
  }

  open(): void {
    this._isOpen = true;
    this.visible = true;
    Game.boostFps(800);
    OverlayManager.bringToFront();
    this._area = this._defaultArea();
    AudioManager.play('ui_open');
    AudioManager.playBgm('romance');
    watchTextures(
      [
        PAGE_LUXURY_ASSETS.staffBg,
        LUXURY_TAB_ASSETS.tealActive,
        LUXURY_TAB_ASSETS.ivoryIdle,
        UI_SLICES.v16BtnCtaAmber,
        UI_SLICES.v16BtnCtaGold,
        ...STAFF.map((s) => staffFigurePath(s.id)),
      ],
      () => { if (this._isOpen) this.rebuild(); },
    );
    this.relayout();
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
    this._popup.close(true);
    AudioManager.playBgm('home');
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

  rebuild(): void {
    if (!this._isOpen) return;
    this._buildTabs();
    this._buildTeam();
    this._buildGrid();
    this._refreshMoney();
  }

  refreshAffordable(): void {
    if (!this._isOpen) return;
    this._refreshMoney();
    const save = GameState.save;
    for (const [id, btn] of this._buttons) {
      const lv = save.staff[id] ?? 0;
      const count = resolveStaffBuyCount(save, id, save.buyMode);
      btn.setEnabled(save.money >= staffUpgradeCostN(id, lv, count));
    }
  }

  relayout(): void {
    this._layoutBackdrop();
    this._buildTop();
    this.rebuild();
    if (this._popup.isOpen) this._popup.relayout();
  }

  private _layoutBackdrop(): void {
    for (const c of this._bgLayer.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._bgLayer.addChild(new PIXI.Graphics().beginFill(0x0E252F, 1).drawRect(0, 0, W, H).endFill());
    const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const apply = (): void => {
      if (sp.destroyed) return;
      const tex = gameTexture(PAGE_LUXURY_ASSETS.staffBg);
      if (!isTextureReady(tex)) return;
      sp.texture = tex;
      applyFit(sp, fitCover(tex.width, tex.height, W, H));
    };
    if (isTextureReady(gameTexture(PAGE_LUXURY_ASSETS.staffBg))) apply();
    else whenTextureReady(PAGE_LUXURY_ASSETS.staffBg, apply);
    this._bgLayer.addChild(sp);
  }

  private _defaultArea(): AreaId {
    const save = GameState.save;
    const open = AREAS.filter((a) => staffOf(a.id).some((s) => isStaffAvailable(save, s.id)));
    const pending = open.find((a) => staffOf(a.id).some((s) => isStaffAvailable(save, s.id) && !(save.staff[s.id] ?? 0)));
    return (pending ?? open[open.length - 1] ?? AREAS[0]).id;
  }

  private get _headerTopY(): number {
    return Game.safeTop > 24 ? Game.safeTop + 42 : Math.max(16, Game.safeTop + 10);
  }

  private _buildTop(): void {
    this._roseTxt.parent?.removeChild(this._roseTxt);
    this._moneyTxt.parent?.removeChild(this._moneyTxt);
    for (const c of this._moneyWrap.removeChildren()) c.destroy({ children: true });
    this._moneyWrap.parent?.removeChild(this._moneyWrap);
    for (const c of this._top.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const y = this._headerTopY;

    // 深孔雀青金边返回胶囊（高对比暗夜风）
    const back = new PIXI.Container();
    const bw = 114;
    const bh = 46;
    back.position.set(PAD, y + 6);
    back.addChild(
      new PIXI.Graphics()
        .lineStyle(1.6, 0xDFB870, 0.9)
        .beginFill(0x163846, 0.92)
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
    TutorialManager.registerTarget('staff_sheet.back_btn', back);

    const title = makeText('精英店员', 31, 0xFFF2D4, true);
    title.style.letterSpacing = 2.5;
    title.style.dropShadow = true;
    title.style.dropShadowColor = 0x071820;
    title.style.dropShadowAlpha = 0.85;
    title.style.dropShadowBlur = 4;
    title.style.dropShadowDistance = 1.5;
    title.anchor.set(0.5);
    title.position.set(264, y + TOP_H / 2);

    const rosePill = buildLightCurrencyPill(ICONS.currencyRose, this._roseTxt, 128);
    const cashPill = buildLightCurrencyPill(ICONS.coins, this._moneyTxt, 156);
    rosePill.position.set(0, 0);
    cashPill.position.set(136, 0);
    this._moneyWrap.addChild(rosePill, cashPill);
    this._moneyWrap.position.set(W - PAD - 292, y + (TOP_H - 44) / 2);

    // 纤细香槟金分割线 + 居中星芒
    const sep = new PIXI.Graphics()
      .lineStyle(1.2, 0xDFB870, 0.45)
      .moveTo(PAD, y + TOP_H + 8)
      .lineTo(W - PAD, y + TOP_H + 8);
    drawDiamondStar(sep, W / 2, y + TOP_H + 8, 4.5, 0xF5D488, 0.88);

    this._top.addChild(back, title, this._moneyWrap, sep);
    this._refreshMoney();
  }

  private _refreshMoney(): void {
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
      if (this._moneyTxt.width > 74) this._moneyTxt.scale.set(74 / this._moneyTxt.width);
    }
  }

  /** 6 大城区 2D 彩绘珐琅切页标签 */
  private _buildTabs(): void {
    for (const c of this._tabs.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const y = this._headerTopY + TOP_H + 18;
    const gap = 8;
    const w = (W - PAD * 2 - gap * (AREAS.length - 1)) / AREAS.length;

    AREAS.forEach((area, i) => {
      const staff = staffOf(area.id);
      const open = staff.some((s) => isStaffAvailable(save, s.id));
      const selected = area.id === this._area;
      const tab = new PIXI.Container();
      tab.position.set(PAD + i * (w + gap) + w / 2, y + TAB_H / 2);

      if (selected) {
        tab.addChild(
          new PIXI.Graphics()
            .beginFill(0x5AE0D6, 0.24)
            .drawRoundedRect(-w / 2 - 2, -TAB_H / 2 - 2, w + 4, TAB_H + 4, (TAB_H + 4) / 2)
            .endFill(),
        );
        tab.addChild(
          createNineSlice2x(
            { path: LUXURY_TAB_ASSETS.tealActive, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
            w,
            TAB_H,
            true,
          ),
        );
      } else if (open) {
        tab.addChild(
          createNineSlice2x(
            { path: LUXURY_TAB_ASSETS.ivoryIdle, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
            w,
            TAB_H,
            true,
          ),
        );
      } else {
        tab.addChild(
          new PIXI.Graphics()
            .lineStyle(1.2, 0x7BA2AE, 0.52)
            .beginFill(0x14313E, 0.84)
            .drawRoundedRect(-w / 2, -TAB_H / 2, w, TAB_H, TAB_H / 2)
            .endFill(),
        );
      }

      const label = selected
        ? makeDisplayText(area.name, 17, 0xFFFDF8, 0x0A3D44, 2.8)
        : makeText(area.name, 17, open ? 0x113A44 : 0x8DB1BC, true);
      label.anchor.set(0.5);
      label.position.set(0, -0.5);
      if (label.width > w - 16) label.scale.set((w - 16) / label.width);
      tab.addChild(label);

      const pending = staff.some(
        (s) => isStaffAvailable(save, s.id) && !(save.staff[s.id] ?? 0) && save.money >= staffUpgradeCost(s.id, 0),
      );
      if (pending && !selected) {
        tab.addChild(
          new PIXI.Graphics()
            .lineStyle(1.8, 0xFFFFFF)
            .beginFill(0xFF424E)
            .drawCircle(w / 2 - 10, -TAB_H / 2 + 7, 5.5)
            .endFill(),
        );
      }

      tab.hitArea = new PIXI.Rectangle(-w / 2, -TAB_H / 2 - 2, w, TAB_H + 4);
      tab.eventMode = 'static';
      tab.cursor = 'pointer';
      tab.on('pointerdown', () => tab.scale.set(0.95));
      const up = (): void => { tab.scale.set(1); };
      tab.on('pointerup', up);
      tab.on('pointerupoutside', up);
      tab.on('pointertap', () => {
        if (this._area === area.id) return;
        AudioManager.play('ui_click');
        this._area = area.id;
        this.rebuild();
      });
      this._tabs.addChild(tab);
    });
  }

  /** 深孔雀青玻璃团建增益条 + 批量升级切换 */
  private _buildTeam(): void {
    for (const c of this._team.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const y = this._headerTopY + TOP_H + 18 + TAB_H + 12;
    const w = W - PAD * 2;
    const ids = staffInArea(this._area);
    const hired = ids.filter((id) => (save.staff[id] ?? 0) > 0).length;
    const maxed = ids.filter((id) => staffStar(save.staff[id] ?? 0) >= MAX_STAR).length;
    const mult = areaStaffMultiplier(save, this._area);
    const areaName = AREAS.find((a) => a.id === this._area)?.name ?? '';

    const box = new PIXI.Container();
    box.position.set(PAD, y);
    box.addChild(
      new PIXI.Graphics()
        .lineStyle(1.6, mult > 1 ? 0xFFE29A : 0xDFB870, mult > 1 ? 0.92 : 0.65)
        .beginFill(0x163A48, 0.90)
        .drawRoundedRect(0, 0, w, TEAM_H, 20)
        .endFill(),
    );

    const ico = makeStickerSprite(ICONS.staff, 48, 48, true);
    ico.position.set(36, TEAM_H / 2);
    box.addChild(ico);

    const head = makeText(`${areaName}团建  ×${mult.toFixed(mult % 1 ? 1 : 0)}`, 21, 0xFFE9BA, true);
    head.position.set(70, 12);
    box.addChild(head);

    const next = hired < ids.length
      ? `录满 ${hired}/${ids.length} → 本区收益 ×${STAFF_BALANCE.areaHiredMult}`
      : maxed < ids.length
        ? `全员 ★${MAX_STAR} (${maxed}/${ids.length}) → 再 ×${STAFF_BALANCE.areaMaxStarMult}`
        : '✦ 本区团建已登顶满级！';
    const tip = makeText(next, 16, 0xB8DCE3, true);
    tip.position.set(70, 42);
    const maxTipW = w - (isFeatureUnlocked(save, 'buy_mode') ? 298 : 88);
    if (tip.width > maxTipW) tip.scale.set(maxTipW / tip.width);
    box.addChild(tip);

    if (isFeatureUnlocked(save, 'buy_mode')) {
      const buyBar = new BuyModeBar(204, 40, () => this.rebuild());
      buyBar.position.set(w - 218, (TEAM_H - 40) / 2);
      box.addChild(buyBar);
    }

    this._team.addChild(box);
  }

  private _buildGrid(): void {
    for (const c of this._grid.removeChildren()) c.destroy({ children: true });
    this._buttons.clear();
    const W = Game.logicWidth;
    const top = this._headerTopY + TOP_H + 18 + TAB_H + 12 + TEAM_H + 14;
    const bottom = Game.logicHeight - Game.safeBottom - 16;
    const list = staffOf(this._area);
    const rows = Math.ceil(list.length / 2);
    const cw = (W - PAD * 2 - GAP) / 2;
    const ch = Math.min(580, (bottom - top - GAP * (rows - 1)) / Math.max(rows, 2));
    list.forEach((s, i) => {
      const card = this._card(s, cw, ch);
      card.position.set(PAD + (i % 2) * (cw + GAP), top + Math.floor(i / 2) * (ch + GAP));
      this._grid.addChild(card);
    });
  }

  private _card(s: StaffDef, w: number, h: number): PIXI.Container {
    const save = GameState.save;
    const level = save.staff[s.id] ?? 0;
    const hired = level > 0;
    const available = isStaffAvailable(save, s.id);
    const star = staffStar(level);
    const canHireNow = available && !hired && save.money >= staffUpgradeCost(s.id, 0);
    const card = new PIXI.Container();

    // 深孔雀青丝绒高定卡片外框（2D 纤细香槟双金线 + 柔投影）
    card.addChild(
      new PIXI.Graphics()
        .beginFill(0x06131A, 0.40)
        .drawRoundedRect(2, 6, w - 4, h, 22)
        .endFill()
        .lineStyle(canHireNow ? 2.2 : 1.5, canHireNow ? 0xFFE294 : available ? 0xDFB870 : 0x628A96, canHireNow ? 1 : 0.72)
        .beginFill(0x13323F, 0.96)
        .drawRoundedRect(0, 0, w, h, 22)
        .endFill()
        .lineStyle(0.9, 0xF7DFAA, 0.20)
        .drawRoundedRect(6, 6, w - 12, h - 12, 16),
    );

    // 上半暖象牙摄影棚立绘窗（人像大幅突出，未开业为实心冷灰真剪影！）
    const figH = h - PLINTH_H;
    const stageX = 10;
    const stageY = 10;
    const stageW = w - 20;
    const stageH = figH - 12;

    const stageBg = new PIXI.Graphics()
      .lineStyle(1.2, 0xDFB870, available ? 0.82 : 0.38)
      .beginFill(available ? 0xFBF3E7 : 0x203E4A, 0.96)
      .drawRoundedRect(stageX, stageY, stageW, stageH, 16)
      .endFill();
    card.addChild(stageBg);

    const path = staffFigurePath(s.id);
    const tex = gameTexture(path);
    if (isTextureReady(tex)) {
      const fig = new PIXI.Sprite(tex);
      fig.anchor.set(0.5, 1);
      // 保持发顶留出 ~12px 呼吸感，下沿略收进暗青底座显立体景深
      const sc = Math.min((stageH * 1.01) / tex.height, (stageW * 0.90) / tex.width);
      fig.scale.set(sc);
      fig.position.set(w / 2, stageY + stageH + Math.round(stageH * 0.06));
      if (!available) {
        applySilhouette(fig, 'cool');
        fig.alpha = 1;
      } else if (!hired) {
        fig.alpha = 0.95;
      }
      const mask = new PIXI.Graphics()
        .beginFill(0xFFFFFF)
        .drawRoundedRect(stageX + 1, stageY + 1, stageW - 2, stageH - 2, 15)
        .endFill();
      fig.mask = mask;
      card.addChild(mask, fig);
    } else {
      whenTextureReady(path, () => { if (this._isOpen) this._buildGrid(); });
    }

    // 左上星级排（放进轻透深青微囊保证在象牙/剪影底上同样清晰）
    const starPill = new PIXI.Graphics()
      .beginFill(0x102A35, 0.72)
      .drawRoundedRect(stageX + 8, stageY + 8, 122, 24, 12)
      .endFill();
    const stars = drawStars(new PIXI.Graphics(), star, MAX_STAR, 8.5, 4);
    stars.position.set(stageX + 20, stageY + 20);
    card.addChild(starPill, stars);

    // 专长徽章 + 驻店/外勤浮标（移至摄影窗左下角，绝不遮挡人物脸部！）
    if (available) {
      const spMeta = SPECIALTY_META[s.specialty];
      const spPill = new PIXI.Graphics()
        .beginFill(spMeta.bg, 0.96)
        .lineStyle(1.3, spMeta.color, 0.92)
        .drawRoundedRect(stageX + 8, stageY + 38, 82, 24, 12)
        .endFill();
      const spTxt = makeText(spMeta.label, 14, spMeta.color, true);
      spTxt.anchor.set(0.5);
      spTxt.position.set(stageX + 49, stageY + 50);
      card.addChild(spPill, spTxt);

      if (hired) {
        const mgrShop = assignedShopOfStaff(save, s.id);
        const onDisp = isStaffOnDispatch(save, s.id);
        if (onDisp || mgrShop) {
          const stWrap = new PIXI.Container();
          const stateStr = onDisp ? '外勤执行中' : `驻守:${shopById(mgrShop!).name}`;
          const stTxt = makeText(stateStr, 13, 0xFFFDF8, true);
          const pw = Math.min(stageW - 16, Math.round(stTxt.width + 38));
          stWrap.position.set(stageX + 8, stageY + stageH - 32);
          stWrap.addChild(
            new PIXI.Graphics()
              .lineStyle(1.2, onDisp ? 0x7AEAC0 : 0xFFE0A2, 0.9)
              .beginFill(onDisp ? 0x115C4A : 0x8F2B3F, 0.92)
              .drawRoundedRect(0, 0, pw, 25, 12.5)
              .endFill(),
          );
          const stIco = makeStickerSprite(
            onDisp ? ICONS.sideDispatch : SHOP_ICONS[mgrShop!],
            20,
            20,
            true,
          );
          stIco.position.set(14, 12.5);
          stTxt.anchor.set(0, 0.5);
          stTxt.position.set(27, 12.5);
          if (stTxt.width > pw - 34) stTxt.scale.set((pw - 34) / stTxt.width);
          stWrap.addChild(stIco, stTxt);
          stWrap.eventMode = 'static';
          stWrap.cursor = 'pointer';
          stWrap.on('pointertap', () => {
            AudioManager.play('ui_click');
            if (onDisp) {
              this.close(true);
              this._onOpenDispatch?.();
            } else if (mgrShop) {
              StaffPickerModal.pickManagerForShop(mgrShop);
            }
          });
          card.addChild(stWrap);
        }
      }
    }

    if (hired) this._polaroidChips(card, s, star, stageX + stageW, stageY);

    // 下半深孔雀青丝绒底座信息区
    const shop = shopById(s.shop);
    const y0 = figH + 8;
    const name = makeText(available ? s.name : '？？？', 25, 0xFFF7E8, true);
    name.position.set(18, y0);
    card.addChild(name);

    const title = makeText(available ? s.title : '神秘精英', 16, 0xA8CDD6, true);
    title.position.set(name.x + name.width + 8, y0 + 7);
    const maxTitleW = Math.max(40, w - (hired ? 88 : 22) - title.x);
    if (title.width > maxTitleW) title.scale.set(maxTitleW / title.width);
    card.addChild(title);

    if (hired) {
      const lv = makeNumText(`Lv.${level}`, 22, 0xFFE296);
      lv.anchor.set(1, 0);
      lv.position.set(w - 18, y0 + 3);
      card.addChild(lv);
    }

    if (!available) {
      const lockPlaque = new PIXI.Graphics()
        .lineStyle(1.2, 0x628A96, 0.56)
        .beginFill(0x0D242E, 0.88)
        .drawRoundedRect(16, y0 + 48, w - 32, 54, 16)
        .endFill();
      const lockIco = makeStickerSprite(ICONS.lock, 28, 28, true);
      const lockTxt = makeText(`${shop.name}开业后招聘`, 18, 0xC6DEE4, true);
      lockTxt.anchor.set(0, 0.5);
      const maxLw = w - 82;
      if (lockTxt.width > maxLw) lockTxt.scale.set(maxLw / lockTxt.width);
      const tot = 28 + 8 + lockTxt.width;
      lockIco.position.set(w / 2 - tot / 2 + 14, y0 + 75);
      lockTxt.position.set(w / 2 - tot / 2 + 36, y0 + 75);
      card.addChild(lockPlaque, lockIco, lockTxt);
      return card;
    }

    const count = resolveStaffBuyCount(save, s.id, save.buyMode);
    const nowInc = staffIncomeIn(save, s.id, level);
    const afterInc = staffIncomeIn(save, s.id, level + count);
    const detail = hired ? `+¥${formatMoney(nowInc)} → +¥${formatMoney(afterInc)}/s` : `录用每秒 +¥${formatMoney(afterInc)}`;
    const detailText = makeText(detail, 17, 0xF7D790, true);
    if (detailText.width > w - 36) detailText.scale.set((w - 36) / detailText.width);
    detailText.position.set(18, y0 + 42);
    card.addChild(detailText);

    const cost = staffUpgradeCostN(s.id, level, count);
    const btnLabel = !hired ? '录用 玫瑰+1' : count > 1 ? `升+${count}级` : '升级';
    const fullLabel = `${btnLabel}  ¥${formatMoney(cost)}`;
    const btnW = w - 30;
    const btnH = 54;
    const btn = this._buildV16UpgradeBtn(
      btnW,
      btnH,
      !hired ? UI_SLICES.v16BtnCtaAmber : UI_SLICES.v16BtnCtaGold,
      fullLabel,
      !hired ? 0x6E1B16 : 0x7A4808,
      () => this._upgrade(s.id),
    );
    btn.wrap.position.set(w / 2, h - 40);
    btn.setEnabled(save.money >= cost);
    card.addChild(btn.wrap);
    this._buttons.set(s.id, btn);
    if (s.id === 'abei') {
      TutorialManager.registerTarget('staff_sheet.hire_abei_btn', btn.wrap);
    }
    return card;
  }

  private _buildV16UpgradeBtn(
    w: number,
    h: number,
    slicePath: string,
    label: string,
    strokeCol: number,
    onTap: () => void,
  ): StaffActionRef {
    const wrap = new PIXI.Container();
    wrap.addChild(
      createNineSlice2x(
        { path: slicePath, pad2x: 8, left2x: 80, top2x: 42, right2x: 80, bottom2x: 42 },
        w,
        h,
        true,
      ),
    );
    const txt = makeDisplayText(label, 19, 0xFFFDF8, strokeCol, 3.2);
    txt.anchor.set(0.5);
    txt.position.set(0, -1);
    if (txt.width > w - 26) txt.scale.set((w - 26) / txt.width);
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

  /** ★3 解锁日常拍立得，★5 解锁专属私藏卡面（右对齐清爽浮章） */
  private _polaroidChips(card: PIXI.Container, s: StaffDef, star: number, stageRight: number, stageTop: number): void {
    CARD_STARS.forEach((need, i) => {
      const slot = (i + 1) as 1 | 2;
      const open = star >= need;
      const seen = GameState.save.watched.includes(`staff_${s.id}_${slot}`);
      const chip = new PIXI.Container();
      const textStr = open ? (slot === 1 ? '✦ 日常' : '♥ 私藏') : `★${need}卡面`;
      const label = makeText(textStr, 13, open ? 0xFFFDF8 : 0xD2E3E8, true);
      label.anchor.set(0.5);
      const cw = Math.max(66, Math.round(label.width + 18));

      chip.addChild(
        new PIXI.Graphics()
          .lineStyle(1.2, open ? 0xFFE3A2 : 0x8DB1BC, open ? 0.95 : 0.6)
          .beginFill(open ? (slot === 1 ? 0xC47B1B : 0xCC4454) : 0x13323F, open ? 0.96 : 0.82)
          .drawRoundedRect(-cw / 2, -13, cw, 26, 13)
          .endFill(),
      );
      chip.addChild(label);
      if (open && !seen) {
        chip.addChild(
          new PIXI.Graphics()
            .lineStyle(1.5, 0xFFFFFF)
            .beginFill(0xFF3E4D)
            .drawCircle(cw / 2 - 4, -10, 5)
            .endFill(),
        );
      }
      chip.position.set(stageRight - 8 - cw / 2, stageTop + 20 + i * 32);
      chip.eventMode = 'static';
      chip.cursor = 'pointer';
      chip.on('pointertap', () => {
        if (!open) {
          ToastManager.show(`${s.name}升至 ★${need}（Lv.${need === 3 ? 25 : 100}）解锁拍立得卡面`);
          return;
        }
        StaffPolaroidModal.show(s.id, slot);
        this.rebuild();
      });
      card.addChild(chip);
    });
  }

  private _upgrade(id: StaffId): void {
    const r = GameState.upgradeStaff(id, GameState.save.buyMode);
    if (!r) {
      ToastManager.show('现金还不够');
      return;
    }
    const staff = staffById(id);
    if (r.hired) {
      this.rebuild();
      this._popup.show(id, 0);
      return;
    }

    const prevStar = staffStar(r.level - r.levelsAdded);
    const curStar = staffStar(r.level);
    // 仅在真正解锁新拍立得卡面（★3 日常 / ★5 私藏）时直接弹出对应新卡面；平常升级与 ★2/★4 升星不弹窗打断连点！
    const unlockedSlot: 1 | 2 | null = prevStar < 5 && curStar >= 5
      ? 2
      : prevStar < 3 && curStar >= 3
        ? 1
        : null;

    if (unlockedSlot !== null) {
      const roseTip = r.rosesGained > 0 ? ` · 玫瑰+${r.rosesGained}` : '';
      const cardName = unlockedSlot === 1 ? '日常拍立得' : '专属私藏';
      ToastManager.show(`✦ ${staff.name}升至 ★${curStar}！解锁「${cardName}」新卡面${roseTip}`, 'success');
      StaffPolaroidModal.show(id, unlockedSlot);
      this.rebuild();
    } else if (r.newStar > 0) {
      this.rebuild();
      AudioManager.play('level_up');
      const roseTip = r.rosesGained > 0 ? ` · 玫瑰+${r.rosesGained}` : '';
      ToastManager.show(`✦ ${staff.name}晋升 ★${curStar}！产出大幅提升${roseTip}`, 'success');
    } else {
      this.rebuild();
      AudioManager.play('upgrade');
    }
  }
}
