/**
 * 千金衣橱（`OutfitSheet` · 全幅高定秀场 × 深皇家梅紫丝绒陈列柜重构版）：
 * - 告别旧版惨白大顶块与小方框压景：上半全幅延展当套高定专属 2D 实景，苏晚大幅居中立绘下沿自然压入下半梅紫丝绒柜；
 * - 下半深皇家梅紫丝绒柜（#261334）与全游统一的 2D 纤细双金线 `✦` 星芒呼应，内置可横滑竖幅高定图鉴卡带与 `v16` 立体鎏金主钮。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  LUXURY_TAB_ASSETS,
  PAGE_LUXURY_ASSETS,
  UI_SLICES,
  outfitFigurePath,
  outfitScenePath,
} from '@/data/art';
import { BALANCE } from '@/data/balance';
import { OUTFITS, type OutfitDef, type OutfitId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { formatMoney } from '@/sim/format';
import { isOutfitUnlocked, unlockedOutfits } from '@/sim/unlocks';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import {
  COLORS,
  createNineSlice2x,
  makeDisplayText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
} from '@/ui/theme';
import {
  applyFit,
  applyGray,
  fitCover,
  gameTexture,
  isTextureReady,
  showFigure,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';

const THUMB_W = 118;
const THUMB_H = 158;
const THUMB_GAP = 12;
const SWIPE = 48;

const V16_PILL_SPEC = {
  path: UI_SLICES.v16PillIvoryGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

export class OutfitSheet extends Page {
  private readonly _stageBackdrop = new PIXI.Container();
  private readonly _scene = new PIXI.Sprite();
  private readonly _sceneMask = new PIXI.Graphics();
  private readonly _sceneShade = new PIXI.Graphics();
  private readonly _topMist = new PIXI.Sprite();
  private readonly _figureLayer = new PIXI.Container();
  private readonly _figure = new PIXI.Sprite();
  private readonly _swipeZone = new PIXI.Graphics();
  private readonly _upperOverlay = new PIXI.Container();

  private readonly _cabinetBackdrop = new PIXI.Container();
  private readonly _cabinetHeader = new PIXI.Container();
  private readonly _thumbs = new PIXI.Container();
  private readonly _thumbTrack = new PIXI.Container();
  private readonly _thumbMask = new PIXI.Graphics();
  private readonly _action = new PIXI.Container();

  private _selected: OutfitId = 'tee';
  private _pressX: number | null = null;
  private _pressY = 0;

  private _thumbScrollX = 0;
  private _thumbMinX = 0;
  private _thumbPressX: number | null = null;
  private _thumbOriginX = 0;
  private _thumbMoved = false;

  constructor() {
    super('千金衣橱');
    this.hideDefaultBg = true;

    this._scene.mask = this._sceneMask;
    this._topMist.texture = verticalGradientTexture(0xFFFBF3, 0xFFFBF3, 0xFFFBF3, 32);
    this._stageBackdrop.addChild(this._sceneMask, this._scene, this._sceneShade, this._topMist);

    this._figure.anchor.set(0.5, 1);
    this._figureLayer.addChild(this._figure);

    this._swipeZone.eventMode = 'static';
    this._swipeZone.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      this._pressX = e.global.x / Game.scale;
      this._pressY = e.global.y / Game.scale;
    });
    const end = (e: PIXI.FederatedPointerEvent): void => {
      if (this._pressX === null) return;
      const dx = e.global.x / Game.scale - this._pressX;
      const dy = e.global.y / Game.scale - this._pressY;
      this._pressX = null;
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) this._step(dx < 0 ? 1 : -1);
    };
    this._swipeZone.on('pointerup', end);
    this._swipeZone.on('pointerupoutside', end);

    this._thumbTrack.mask = this._thumbMask;
    this._thumbs.addChild(this._thumbTrack, this._thumbMask);
    this._bindThumbDrag();

    this.body.addChild(
      this._stageBackdrop,
      this._figureLayer,
      this._swipeZone,
      this._upperOverlay,
      this._cabinetBackdrop,
      this._cabinetHeader,
      this._thumbs,
      this._action,
    );
  }

  private _bindThumbDrag(): void {
    this._thumbs.eventMode = 'static';
    this._thumbs.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      this._thumbPressX = e.global.x / Game.scale;
      this._thumbOriginX = this._thumbScrollX;
      this._thumbMoved = false;
      TweenManager.cancelTarget(this._thumbTrack);
    });
    this._thumbs.on('globalpointermove', (e: PIXI.FederatedPointerEvent) => {
      if (this._thumbPressX === null) return;
      const dx = e.global.x / Game.scale - this._thumbPressX;
      if (Math.abs(dx) > 8) this._thumbMoved = true;
      this._thumbScrollX = Math.max(this._thumbMinX, Math.min(0, this._thumbOriginX + dx));
      this._thumbTrack.x = this._thumbScrollX;
    });
    const endThumbDrag = (): void => {
      this._thumbPressX = null;
    };
    this._thumbs.on('pointerup', endThumbDrag);
    this._thumbs.on('pointerupoutside', endThumbDrag);
  }

  protected override onOpen(): void {
    this._selected = GameState.save.outfit;
    const allPaths = [
      PAGE_LUXURY_ASSETS.outfitCabinetBg,
      LUXURY_TAB_ASSETS.roseActive,
      LUXURY_TAB_ASSETS.ivoryIdle,
      UI_SLICES.v16PillIvoryGold,
      UI_SLICES.v16BtnCtaAmber,
      UI_SLICES.v16BtnCtaGold,
      ...OUTFITS.flatMap((o) => [outfitFigurePath(o.id), outfitScenePath(o.id)]),
    ];
    watchTextures(allPaths, () => {
      if (this.isOpen) this.rebuild();
    });
  }

  protected layoutBody(top: number, bottom: number): void {
    const H = Game.logicHeight;
    const o = OUTFITS.find((x) => x.id === this._selected) ?? OUTFITS[0];
    const open = isOutfitUnlocked(GameState.save, o);

    // 底部皇家梅紫丝绒柜紧凑贴合卡带与主钮，上半留足通透全幅秀场空间
    const cabinetH = Math.min(328, Math.max(304, Math.round(H * 0.24) + 12));
    const cabinetTop = Math.max(top + 430, bottom - cabinetH);

    this._layoutStageBackdrop(o, open, top, cabinetTop);
    this._layoutFigure(o, open, top, cabinetTop);
    this._buildUpperOverlay(o, open, top, cabinetTop);
    this._buildCabinetBackdrop(cabinetTop);
    this._buildCabinetHeader(o, cabinetTop);

    const thumbTop = cabinetTop + 56;
    this._layoutThumbs(thumbTop);

    const ctaY = bottom - 34;
    this._layoutAction(o, open, ctaY);
  }

  private _layoutStageBackdrop(o: OutfitDef, open: boolean, top: number, cabinetTop: number): void {
    const W = Game.logicWidth;
    const stageH = cabinetTop + 34;

    this._sceneMask.clear().beginFill(0xFFFFFF).drawRect(0, 0, W, stageH).endFill();

    const scenePath = outfitScenePath(o.id);
    const fitScene = (): void => {
      if (this._scene.destroyed || this._selected !== o.id) return;
      const tex = gameTexture(scenePath);
      if (!isTextureReady(tex)) return;
      this._scene.texture = tex;
      const fit = fitCover(tex.width, tex.height, W, stageH);
      applyFit(this._scene, fit);
      this._scene.visible = true;
    };
    this._scene.visible = false;
    if (isTextureReady(gameTexture(scenePath))) fitScene();
    else whenTextureReady(scenePath, fitScene);

    this._sceneShade.clear();
    if (!open) {
      this._sceneShade.beginFill(0x1E1028, 0.34).drawRect(0, 0, W, stageH).endFill();
    }

    // 顶部极轻柔暖白柔雾，保证返回/标题/货币栏在任意实景图上都锐利可读
    this._topMist.position.set(0, 0);
    this._topMist.width = W;
    this._topMist.height = top + 16;
    this._topMist.alpha = 0.48;
  }

  private _layoutFigure(o: OutfitDef, open: boolean, top: number, cabinetTop: number): void {
    const W = Game.logicWidth;
    const stageTop = top + 54;
    const upperH = cabinetTop - stageTop;
    const figH = Math.round(upperH * 1.14);
    const figBottom = Math.round(cabinetTop + Math.round(upperH * 0.16));

    TweenManager.cancelTarget(this._figure);
    this._figure.position.set(W / 2, figBottom);
    this._figure.filters = null;
    this._figure.alpha = open ? 1 : 0.78;
    showFigure(
      this._figure,
      outfitFigurePath(o.id),
      W * 0.78,
      figH,
      open ? undefined : () => applyGray(this._figure),
      'height',
    );

    this._swipeZone.clear()
      .beginFill(0x000000, 0.001)
      .drawRect(0, top, W, cabinetTop - top)
      .endFill();
  }

  private _buildUpperOverlay(o: OutfitDef, open: boolean, top: number, cabinetTop: number): void {
    for (const c of this._upperOverlay.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const unlockedCount = unlockedOutfits(save).length;
    const pct = Math.round(Math.max(0, unlockedCount - 1) * BALANCE.outfitEmpireBonus * 100);
    const wearing = save.outfit === o.id;

    // 1. 顶部 v16 双胶囊栏：左侧图鉴加成 / 右侧当套穿搭状态
    const pillH = 44;
    const leftStr = `高定图鉴 ${unlockedCount}/${OUTFITS.length} · 帝国 +${pct}%`;
    const leftTxt = makeText(leftStr, 16, 0x521F4B, true);
    const leftW = Math.min(340, Math.max(246, Math.round(leftTxt.width + 60)));
    const leftPill = new PIXI.Container();
    leftPill.position.set(PAGE_PAD, top + 2);
    leftPill.addChild(createNineSlice2x(V16_PILL_SPEC, leftW, pillH, false));
    const wIco = makeStickerSprite(ICONS.wardrobe, 30, 30, true);
    wIco.position.set(28, pillH / 2);
    leftTxt.anchor.set(0, 0.5);
    leftTxt.position.set(48, pillH / 2);
    if (leftTxt.width > leftW - 60) leftTxt.scale.set((leftW - 60) / leftTxt.width);
    leftPill.addChild(wIco, leftTxt);
    this._upperOverlay.addChild(leftPill);

    const statusStr = wearing
      ? '✦ 当前穿搭'
      : !open && o.unlockByAd
        ? '▶ 广告限定'
        : open
          ? '✦ 已拥有'
          : '待解锁';
    const rightW = 144;
    const rightPill = new PIXI.Container();
    rightPill.position.set(W - PAGE_PAD - rightW, top + 2);
    const pillSkinPath = wearing
      ? LUXURY_TAB_ASSETS.roseActive
      : !open && o.unlockByAd
        ? LUXURY_TAB_ASSETS.plumActive
        : LUXURY_TAB_ASSETS.ivoryIdle;
    rightPill.addChild(
      createNineSlice2x(
        { path: pillSkinPath, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        rightW,
        pillH,
        false,
      ),
    );
    const rightTxt = wearing || (!open && o.unlockByAd)
      ? makeDisplayText(statusStr, 17, 0xFFFDF8, wearing ? 0x7A1D2A : 0x4A0F36, 2.8)
      : makeText(statusStr, 17, 0x521F4B, true);
    rightTxt.anchor.set(0.5);
    rightTxt.position.set(rightW / 2, pillH / 2 - 0.5);
    rightPill.addChild(rightTxt);
    this._upperOverlay.addChild(rightPill);

    // 2. 舞台下沿浮雅磨砂香槟造型铭牌（轻盈悬浮于梅紫丝绒柜正上方）
    const plateW = W - 92;
    const plateH = 74;
    const px = Math.round((W - plateW) / 2);
    const py = cabinetTop - plateH - 12;
    const plate = new PIXI.Container();
    plate.position.set(px, py);
    plate.addChild(
      new PIXI.Graphics()
        .beginFill(0x160722, 0.24)
        .drawRoundedRect(0, 5, plateW, plateH, 22)
        .endFill()
        .lineStyle(1.6, 0xE6C282, 0.94)
        .beginFill(0xFFFDF9, 0.90)
        .drawRoundedRect(0, 0, plateW, plateH, 22)
        .endFill(),
    );
    const starG = new PIXI.Graphics();
    drawDiamondStar(starG, 24, plateH / 2, 5.5, 0xCFA054, 0.92);
    drawDiamondStar(starG, plateW - 24, plateH / 2, 5.5, 0xCFA054, 0.92);
    plate.addChild(starG);

    const name = makeText(o.name, 25, 0x3A163E, true);
    name.anchor.set(0.5, 0);
    name.position.set(plateW / 2, 10);

    const lockSub = o.unlockByAd
      ? `${o.scene}  ·  激励视频免费解锁（收益 +8%）`
      : `身价达 ¥${formatMoney(o.unlockNetWorth)} 解锁 · 帝国总收益 +8%`;
    const sub = makeText(
      open ? `${o.scene}  ·  ${o.counterName}` : lockSub,
      16,
      open ? 0xA63256 : 0x6E566E,
      true,
    );
    sub.anchor.set(0.5, 0);
    sub.position.set(plateW / 2, 43);
    if (sub.width > plateW - 68) sub.scale.set((plateW - 68) / sub.width);

    plate.addChild(name, sub);
    this._upperOverlay.addChild(plate);
  }

  private _buildCabinetBackdrop(cabinetTop: number): void {
    for (const c of this._cabinetBackdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const cabH = H - cabinetTop + 28;

    const shadow = new PIXI.Graphics()
      .beginFill(0x12061C, 0.36)
      .drawRoundedRect(0, cabinetTop - 8, W, 38, 28)
      .endFill();

    const mask = new PIXI.Graphics()
      .beginFill(0xFFFFFF)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();

    const fallback = new PIXI.Graphics()
      .beginFill(0x261334, 1)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();

    const velSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    velSp.mask = mask;
    const applyVel = (): void => {
      if (velSp.destroyed) return;
      const tex = gameTexture(PAGE_LUXURY_ASSETS.outfitCabinetBg);
      if (!isTextureReady(tex)) return;
      velSp.texture = tex;
      const fit = fitCover(tex.width, tex.height, W, cabH);
      applyFit(velSp, { ...fit, y: cabinetTop + fit.y });
    };
    if (isTextureReady(gameTexture(PAGE_LUXURY_ASSETS.outfitCabinetBg))) applyVel();
    else whenTextureReady(PAGE_LUXURY_ASSETS.outfitCabinetBg, applyVel);

    // 统一 2D 纤细香槟双金线 + 居中 ✦ 三菱星芒
    const trim = new PIXI.Graphics();
    trim.lineStyle(2.2, 0xDFB870, 0.96).drawRoundedRect(1, cabinetTop + 1, W - 2, cabH, 28);
    trim.lineStyle(1.0, 0xF7DFAA, 0.38).drawRoundedRect(9, cabinetTop + 9, W - 18, cabH - 12, 22);
    const starY = cabinetTop + 9;
    drawDiamondStar(trim, W / 2, starY, 6.5, 0xF5D488, 0.96);
    drawDiamondStar(trim, W / 2 - 20, starY, 3.6, 0xDFB870, 0.82);
    drawDiamondStar(trim, W / 2 + 20, starY, 3.6, 0xDFB870, 0.82);

    this._cabinetBackdrop.addChild(shadow, mask, fallback, velSp, trim);
  }

  private _buildCabinetHeader(o: OutfitDef, cabinetTop: number): void {
    for (const c of this._cabinetHeader.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const y = cabinetTop + 26;

    const idx = OUTFITS.findIndex((x) => x.id === o.id) + 1;
    const leftTitle = makeText('高定造型陈列', 20, 0xFFE9BA, true);
    leftTitle.position.set(PAGE_PAD + 2, y);

    const rightHint = makeText(`左右滑选 · 第 ${idx}/${OUTFITS.length} 套`, 16, 0xD7BBE4, true);
    rightHint.anchor.set(1, 0);
    rightHint.position.set(W - PAGE_PAD - 2, y + 3);

    this._cabinetHeader.addChild(leftTitle, rightHint);
  }

  private _step(dir: 1 | -1): void {
    const i = OUTFITS.findIndex((o) => o.id === this._selected);
    const next = OUTFITS[(i + dir + OUTFITS.length) % OUTFITS.length];
    this._select(next.id, dir);
  }

  private _select(id: OutfitId, dir = 0): void {
    if (id === this._selected) return;
    AudioManager.play('ui_click');
    this._selected = id;
    this.rebuild();
    const fx = this._figure.x;
    const alpha = this._figure.alpha;
    TweenManager.cancelTarget(this._figure);
    TweenManager.cancelTarget(this._scene);
    this._figure.x = fx + dir * 70;
    this._figure.alpha = 0;
    TweenManager.to({ target: this._figure, props: { x: fx, alpha }, duration: 0.26, ease: Ease.easeOutQuad });
    this._scene.alpha = 0.45;
    TweenManager.to({ target: this._scene, props: { alpha: 1 }, duration: 0.28, ease: Ease.easeOutQuad });
  }

  private _layoutThumbs(top: number): void {
    for (const c of this._thumbTrack.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const viewW = W - PAGE_PAD * 2;
    const n = OUTFITS.length;
    const contentW = n * THUMB_W + (n - 1) * THUMB_GAP;

    this._thumbs.position.set(PAGE_PAD, top);
    this._thumbs.hitArea = new PIXI.Rectangle(0, 0, viewW, THUMB_H);
    this._thumbMask.clear().beginFill(0xFFFFFF).drawRect(-4, -6, viewW + 8, THUMB_H + 12).endFill();

    this._thumbMinX = Math.min(0, viewW - contentW);

    const selIdx = Math.max(0, OUTFITS.findIndex((x) => x.id === this._selected));
    const selCenter = selIdx * (THUMB_W + THUMB_GAP) + THUMB_W / 2;
    const idealX = Math.max(this._thumbMinX, Math.min(0, viewW / 2 - selCenter));
    this._thumbScrollX = idealX;
    this._thumbTrack.x = idealX;

    OUTFITS.forEach((o, i) => {
      const open = isOutfitUnlocked(GameState.save, o);
      const selected = o.id === this._selected;
      const wearing = GameState.save.outfit === o.id;
      const t = new PIXI.Container();

      // 深梅紫高定立牌卡：选中态亮金流光框 + 暖象牙内舞台；未解锁态深紫磨砂槽
      if (selected) {
        t.addChild(
          new PIXI.Graphics()
            .beginFill(0xFFE08C, 0.22)
            .drawRoundedRect(-3, -3, THUMB_W + 6, THUMB_H + 6, 19)
            .endFill(),
        );
      }

      const cardBg = new PIXI.Graphics()
        .lineStyle(selected ? 2.6 : 1.4, selected ? 0xFFE39C : open ? 0xDFB870 : 0x7A558F, selected ? 1 : 0.65)
        .beginFill(open ? 0xFBF2E6 : 0x351B47, open ? 0.96 : 0.92)
        .drawRoundedRect(0, 0, THUMB_W, THUMB_H, 16)
        .endFill();
      t.addChild(cardBg);

      const fig = new PIXI.Sprite();
      fig.anchor.set(0.5, 1);
      fig.position.set(THUMB_W / 2, THUMB_H - 22);
      if (!open) {
        fig.alpha = 0.62;
      }
      const mask = new PIXI.Graphics()
        .beginFill(0xFFFFFF)
        .drawRoundedRect(3, 3, THUMB_W - 6, THUMB_H - 6, 13)
        .endFill();
      fig.mask = mask;
      t.addChild(mask, fig);
      showFigure(
        fig,
        outfitFigurePath(o.id),
        THUMB_W - 14,
        THUMB_H - 30,
        open ? undefined : () => applyGray(fig),
      );

      // 底部深梅紫微条显示短名
      const footBg = new PIXI.Graphics()
        .beginFill(selected ? 0x8F285C : 0x1E0D2B, 0.90)
        .drawRoundedRect(3, THUMB_H - 26, THUMB_W - 6, 23, 10)
        .endFill();
      const shortName = o.name.length > 5 ? o.name.slice(0, 5) : o.name;
      const footTxt = makeText(shortName, 13, selected ? 0xFFFDF8 : 0xECD6F4, true);
      footTxt.anchor.set(0.5);
      footTxt.position.set(THUMB_W / 2, THUMB_H - 14.5);
      t.addChild(footBg, footTxt);

      if (!open && o.unlockByAd) {
        const adTag = new PIXI.Graphics()
          .lineStyle(1.2, 0xFFE6A8, 0.95)
          .beginFill(0xD94B5A, 0.96)
          .drawRoundedRect(THUMB_W / 2 - 34, 8, 68, 22, 11)
          .endFill();
        const adTxt = makeText('▶ 广告', 12, 0xFFFFFF, true);
        adTxt.anchor.set(0.5);
        adTxt.position.set(THUMB_W / 2, 19);
        t.addChild(adTag, adTxt);
      } else if (!open) {
        const lock = makeStickerSprite(ICONS.lock, 34, 34, true);
        lock.position.set(THUMB_W / 2, THUMB_H / 2 - 8);
        t.addChild(lock);
      }

      if (wearing) {
        t.addChild(
          new PIXI.Graphics()
            .lineStyle(2, 0xFFFFFF)
            .beginFill(0xE2505D)
            .drawCircle(THUMB_W - 16, 16, 11)
            .endFill(),
        );
        t.addChild(
          new PIXI.Graphics()
            .lineStyle(2.4, COLORS.white)
            .moveTo(THUMB_W - 21, 16)
            .lineTo(THUMB_W - 17, 20)
            .lineTo(THUMB_W - 10, 12),
        );
      }

      t.pivot.set(THUMB_W / 2, THUMB_H / 2);
      t.position.set(i * (THUMB_W + THUMB_GAP) + THUMB_W / 2, THUMB_H / 2);
      t.eventMode = 'static';
      t.cursor = 'pointer';
      t.on('pointertap', () => {
        if (this._thumbMoved) return;
        const cur = OUTFITS.findIndex((x) => x.id === this._selected);
        this._select(o.id, Math.sign(i - cur));
      });
      this._thumbTrack.addChild(t);
    });
  }

  private _layoutAction(o: OutfitDef, open: boolean, y: number): void {
    for (const c of this._action.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const w = W - PAGE_PAD * 2;
    const h = 62;

    if (!open && o.unlockByAd) {
      const btn = this._buildV16ActionBtn(w, h, UI_SLICES.v16BtnCtaAmber, '▶ 观看激励视频免费解锁 · 帝国收益 +8%', 0x6E1B16, () => {
        Platform.showRewardedVideo('wardrobeOutfit', () => {
          GameState.unlockOutfitByAd(o.id);
          AudioManager.play('level_up');
          ToastManager.show(`✦ 解锁并换上「${o.name}」（帝国总收益 +8%）`, 'success');
          this.rebuild();
        });
      });
      btn.position.set(W / 2, y);
      this._action.addChild(btn);
      return;
    }

    if (!open) {
      const plaque = new PIXI.Container();
      plaque.position.set(W / 2, y);
      plaque.addChild(
        new PIXI.Graphics()
          .lineStyle(1.4, 0xDFB870, 0.56)
          .beginFill(0x1C0C2A, 0.88)
          .drawRoundedRect(-w / 2, -h / 2 + 4, w, h - 8, (h - 8) / 2)
          .endFill(),
      );
      const lockIco = makeStickerSprite(ICONS.lock, 30, 30, true);
      const t = makeText(`身价达到 ¥${formatMoney(o.unlockNetWorth)} 自动解锁`, 20, 0xF5D99C, true);
      t.anchor.set(0.5);
      const tot = 30 + 10 + t.width;
      lockIco.position.set(-tot / 2 + 15, 0);
      t.position.set(-tot / 2 + 40 + t.width / 2, 0);
      plaque.addChild(lockIco, t);
      this._action.addChild(plaque);
      return;
    }

    const wearing = GameState.save.outfit === o.id;
    if (wearing) {
      const plaque = new PIXI.Container();
      plaque.position.set(W / 2, y);
      plaque.addChild(
        new PIXI.Graphics()
          .lineStyle(1.5, 0xF0CA7A, 0.78)
          .beginFill(0x3B1852, 0.90)
          .drawRoundedRect(-w / 2, -h / 2 + 4, w, h - 8, (h - 8) / 2)
          .endFill(),
      );
      const t = makeText('✦ 当前高定穿搭中 · 全帝国收益加成生效', 20, 0xFFE5A6, true);
      t.anchor.set(0.5);
      plaque.addChild(t);
      this._action.addChild(plaque);
      return;
    }

    const btn = this._buildV16ActionBtn(w, h, UI_SLICES.v16BtnCtaGold, '✦ 换上这套高定造型', 0x7A4808, () => {
      GameState.setOutfit(o.id);
      AudioManager.play('item_reveal');
      ToastManager.show(`✦ 已换上「${o.name}」`, 'success');
      this.rebuild();
    });
    btn.position.set(W / 2, y);
    this._action.addChild(btn);
  }

  private _buildV16ActionBtn(
    w: number,
    h: number,
    slicePath: string,
    label: string,
    strokeCol: number,
    onTap: () => void,
  ): PIXI.Container {
    const wrap = new PIXI.Container();
    wrap.addChild(
      createNineSlice2x(
        { path: slicePath, pad2x: 8, left2x: 80, top2x: 42, right2x: 80, bottom2x: 42 },
        w,
        h,
        true,
      ),
    );
    const txt = makeDisplayText(label, 23, 0xFFFDF8, strokeCol, 3.6);
    txt.anchor.set(0.5);
    txt.position.set(0, -1);
    if (txt.width > w - 48) txt.scale.set((w - 48) / txt.width);
    wrap.addChild(txt);
    wrap.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerdown', () => wrap.scale.set(0.96));
    const up = (): void => { wrap.scale.set(1); };
    wrap.on('pointerup', up);
    wrap.on('pointerupoutside', up);
    wrap.on('pointertap', () => {
      AudioManager.play('ui_click');
      onTap();
    });
    return wrap;
  }
}
