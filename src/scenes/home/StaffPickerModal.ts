/**
 * 可视化「精英店员点将画廊弹窗」（`StaffPickerModal` · v16 分层丝绒 × 精绘竖版立绘卡版）：
 * 统一服务【商业外勤小队点将编成】与【门店委任驻店店长】：
 * - 与「商业外勤（深祖母绿绒）」及「爆品研发（深胡桃可可绒）」保持完全一致的上明下深强分层高定画风，
 *   采用 2D 纤细双金线 + `✦` 星芒分隔、全幅精绘竖版帅哥立绘卡与 `v16` 立体鎏金确认大钮；
 * - 动态贴合已录用人数自适应弹窗高度，彻底消灭旧版大片惨白空框、小号红粉线框与错位圆头像标签！
 */
import * as PIXI from 'pixi.js';
import {
  DISPATCH_UI_ASSETS,
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_BANNERS,
  UI_SLICES,
  dispatchScenePath,
  staffFigurePath,
} from '@/data/art';
import type { DispatchMissionDef } from '@/data/dispatch';
import { SPECIALTY_META, STAFF, staffById, type StaffDef, type StaffId } from '@/data/staff';
import { shopById, type ShopId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import {
  assignedShopOfStaff,
  calcDispatchGreatChance,
  isStaffOnDispatch,
} from '@/sim/dispatchSim';
import { staffStar } from '@/sim/economy';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { ProgressBar } from '@/ui/ProgressBar';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  createNineSlice2x,
  drawStars,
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
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';

type StaffPickerMode =
  | { kind: 'shopManager'; shopId: ShopId; onGoHire?: () => void }
  | {
      kind: 'dispatchTeam';
      mission: DispatchMissionDef;
      draftTeam: StaffId[];
      focusSlot: number;
      onConfirm: (team: StaffId[]) => void;
    };

let _modalScrimTex: PIXI.Texture | null = null;
function getModalPhotoScrim(): PIXI.Texture {
  if (_modalScrimTex) return _modalScrimTex;
  const w = 4;
  const h = 64;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const a = Math.round(Math.pow(t, 1.5) * 214);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 11;
      pixels[idx + 1] = 30;
      pixels[idx + 2] = 25;
      pixels[idx + 3] = a;
    }
  }
  _modalScrimTex = new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, w, h));
  return _modalScrimTex;
}

/** 将店员全身立绘上半身（头部与胸像）精准裁入给定框内作为高清头像（供大地图与门店内景复用） */
export function buildStaffBustAvatar(
  staffId: StaffId,
  size: number,
  borderColor: number = COLORS.borderGold,
  circle = true,
): PIXI.Container {
  const wrap = new PIXI.Container();
  const bg = new PIXI.Graphics()
    .lineStyle(2.4, borderColor, 1)
    .beginFill(0xFFF6EA, 1);
  if (circle) bg.drawCircle(0, 0, size / 2);
  else bg.drawRoundedRect(-size / 2, -size / 2, size, size, 18);
  bg.endFill();

  const mask = new PIXI.Graphics().beginFill(0xFFFFFF, 1);
  if (circle) mask.drawCircle(0, 0, size / 2 - 2);
  else mask.drawRoundedRect(-size / 2 + 2, -size / 2 + 2, size - 4, size - 4, 16);
  mask.endFill();

  const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
  sp.mask = mask;

  const path = staffFigurePath(staffId);
  const fit = (): void => {
    if (sp.destroyed) return;
    const tex = gameTexture(path);
    if (!isTextureReady(tex)) return;
    sp.texture = tex;
    const targetW = size * 1.48;
    const sc = Math.max(targetW / tex.width, (size * 2.55) / tex.height);
    sp.scale.set(sc);
    sp.anchor.set(0.5, 0);
    sp.position.set(0, -size / 2 + 2);
  };
  if (isTextureReady(gameTexture(path))) fit();
  else whenTextureReady(path, fit);
  wrap.addChild(bg, mask, sp);
  return wrap;
}

interface PortraitCardSpec {
  width: number;
  height: number;
  staff: StaffDef;
  star: number;
  selected: boolean;
  matched: boolean;
  busy: boolean;
  ribbonText: string;
  ribbonStyle: 'selected' | 'matched' | 'normal' | 'busy';
  footerText: string;
  footerColor: number;
}

class StaffPickerModalView extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private readonly _scroll = new ScrollView();
  private _mode: StaffPickerMode | null = null;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 98;
    this._dim.eventMode = 'static';
    this._dim.on('pointertap', () => this.close());
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card);
    OverlayManager.container.addChild(this);
  }

  pickManagerForShop(shopId: ShopId, onGoHire?: () => void): void {
    this._mode = { kind: 'shopManager', shopId, onGoHire };
    this._open();
  }

  pickTeamForMission(
    mission: DispatchMissionDef,
    initialTeam: readonly StaffId[],
    focusSlot: number,
    onConfirm: (team: StaffId[]) => void,
  ): void {
    this._mode = {
      kind: 'dispatchTeam',
      mission,
      draftTeam: [...initialTeam].slice(0, mission.slots),
      focusSlot: Math.max(0, Math.min(mission.slots - 1, focusSlot)),
      onConfirm,
    };
    this._open();
  }

  close(): void {
    if (!this.visible) return;
    AudioManager.play('ui_close');
    TweenManager.to({
      target: this,
      props: { alpha: 0 },
      duration: 0.14,
      ease: Ease.easeInQuad,
      onComplete: () => {
        this.visible = false;
        this.alpha = 1;
        this._mode = null;
      },
    });
  }

  private _open(): void {
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');

    const mode = this._mode;
    const hiredPaths = STAFF
      .filter((s) => (GameState.save.staff[s.id] ?? 0) > 0)
      .map((s) => staffFigurePath(s.id));
    const extras: string[] = [
      DISPATCH_UI_ASSETS.cabinetBg,
      DISPATCH_UI_ASSETS.cardMatched,
      DISPATCH_UI_ASSETS.cardIdle,
      RECIPE_LAB_ASSETS.cabinetBg,
      UI_SLICES.v16BtnCtaGold,
      UI_SLICES.v16BtnCtaAmber,
    ];
    if (mode?.kind === 'dispatchTeam') {
      extras.push(dispatchScenePath(mode.mission.id));
    } else if (mode?.kind === 'shopManager') {
      extras.push(SHOP_BANNERS[mode.shopId]);
    }
    watchTextures([...extras, ...hiredPaths], () => {
      if (this.visible) this.relayout();
    });

    this.relayout();
    TweenManager.cancelTarget(this);
    TweenManager.cancelTarget(this._card.scale);
    this.alpha = 0;
    this._card.scale.set(0.92);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.25, ease: Ease.easeOutBack });
  }

  relayout(): void {
    const mode = this._mode;
    if (!mode) return;

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const save = GameState.save;
    const hiredCount = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0).length;

    this._dim.clear().beginFill(0x07120F, 0.68).drawRect(0, 0, W, H).endFill();

    this._scroll.parent?.removeChild(this._scroll);
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    for (const c of this._card.removeChildren()) c.destroy({ children: true });

    const cw = 696;
    const maxCh = Math.min(1060, H - Game.safeTop - Game.safeBottom - 56);
    const isDispatch = mode.kind === 'dispatchTeam';
    const velvetTopRel = isDispatch ? 248 : 210;
    const galleryHeadH = 44;
    const footerH = isDispatch ? 104 : 24;

    // 贴合已录用人数自适应总高度（1~3人紧凑精致如珠宝盒，彻底告别大片惨白空框！）
    const grid = this._computeCardGrid(hiredCount, cw - 48);
    const rows = hiredCount === 0 ? 1 : Math.ceil(hiredCount / grid.cols);
    const naturalListH = hiredCount === 0
      ? 300
      : rows * grid.cardH + Math.max(0, rows - 1) * grid.gap + 22;
    const ch = Math.min(maxCh, Math.max(664, velvetTopRel + galleryHeadH + naturalListH + footerH));

    this._card.position.set(W / 2, H / 2 + 8);

    // 1. 强分层高定双色弹窗外壳（上：清雅珠光象牙区；下：深祖母绿绒 / 深胡桃可可绒展台）
    this._buildLayeredModalShell(cw, ch, velvetTopRel, isDispatch);

    // 2. 顶部杂志风标题 + 精致鎏金关闭钮
    const titleStr = isDispatch ? '小队点将编成' : '委任驻店店长';
    const titleY = -ch / 2 + 38;
    const titleTxt = makeText(titleStr, 27, isDispatch ? 0x16332D : COLORS.ink, true);
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(0, titleY);

    const titleDeco = new PIXI.Graphics();
    const starSpan = titleTxt.width / 2 + 20;
    drawDiamondStar(titleDeco, -starSpan, titleY, 6, 0xDFB870, 0.95);
    drawDiamondStar(titleDeco, starSpan, titleY, 6, 0xDFB870, 0.95);
    this._card.addChild(titleDeco, titleTxt);

    const closeBtn = new PIXI.Container();
    closeBtn.position.set(cw / 2 - 38, titleY);
    closeBtn.addChild(
      new PIXI.Graphics()
        .beginFill(0x16332D, 0.1)
        .drawCircle(0, 2, 22)
        .endFill()
        .lineStyle(1.8, 0xDFB870, 0.96)
        .beginFill(0xFFFDF8, 0.98)
        .drawCircle(0, 0, 21)
        .endFill(),
    );
    const xTxt = makeText('×', 27, isDispatch ? 0x16332D : COLORS.inkSoft, true);
    xTxt.anchor.set(0.5);
    xTxt.position.set(0, -1.5);
    closeBtn.addChild(xTxt);
    closeBtn.hitArea = new PIXI.Circle(0, 0, 28);
    closeBtn.eventMode = 'static';
    closeBtn.cursor = 'pointer';
    closeBtn.on('pointertap', () => this.close());
    this._card.addChild(closeBtn);

    if (mode.kind === 'shopManager') {
      this._buildManagerGallery(mode.shopId, cw, ch, velvetTopRel, mode.onGoHire);
    } else {
      this._buildDispatchSquadBuilder(mode, cw, ch, velvetTopRel);
    }
  }

  /** 构建上明下深高定双层弹窗壳（外圈纤细香槟金线 + 丝绒分隔线居中 ✦ 星芒） */
  private _buildLayeredModalShell(cw: number, ch: number, velvetTopRel: number, isDispatch: boolean): void {
    const ox = -cw / 2;
    const oy = -ch / 2;
    const velvetY = oy + velvetTopRel;
    const velvetH = ch - velvetTopRel;

    const dropShadow = new PIXI.Graphics()
      .beginFill(0x030B09, 0.45)
      .drawRoundedRect(ox + 2, oy + 12, cw - 4, ch, 30)
      .endFill();

    const shellMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(ox, oy, cw, ch, 28)
      .endFill();

    const clipGroup = new PIXI.Container();
    clipGroup.mask = shellMask;

    // 上半区：清雅晨光薄荷珠光（外勤） / 暖调法式奶油珠光（门店）
    const topGrad = new PIXI.Sprite(
      isDispatch
        ? verticalGradientTexture(0xFFFEFA, 0xF5FBF8, 0xEAF4EE, 96)
        : verticalGradientTexture(0xFFFDF9, 0xFDF6EA, 0xF5E7D2, 96),
    );
    topGrad.position.set(ox, oy);
    topGrad.width = cw;
    topGrad.height = velvetTopRel + 16;
    clipGroup.addChild(topGrad);

    // 下半区：深祖母绿绒（外勤） / 深胡桃可可绒（门店）
    const velFallback = new PIXI.Sprite(
      isDispatch
        ? verticalGradientTexture(0x1D483D, 0x13322B, 0x0B1F1A, 96)
        : verticalGradientTexture(0x3D231A, 0x2B1710, 0x1C0E0A, 96),
    );
    velFallback.position.set(ox, velvetY);
    velFallback.width = cw;
    velFallback.height = velvetH + 4;
    clipGroup.addChild(velFallback);

    const velPath = isDispatch ? DISPATCH_UI_ASSETS.cabinetBg : RECIPE_LAB_ASSETS.cabinetBg;
    const velSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyVel = (): void => {
      if (velSp.destroyed) return;
      const tex = gameTexture(velPath);
      if (!isTextureReady(tex)) return;
      velSp.texture = tex;
      velSp.position.set(ox, velvetY);
      velSp.width = cw;
      velSp.height = velvetH + 4;
    };
    applyVel();
    whenTextureReady(velPath, applyVel);
    clipGroup.addChild(velSp);

    // 上下分层交界纤细香槟双金线 + 居中 ✦ 精致星芒（全游统一语言）
    const seamG = new PIXI.Graphics();
    seamG.lineStyle(2.2, 0xDFB870, 0.96).moveTo(ox, velvetY).lineTo(ox + cw, velvetY);
    seamG.lineStyle(1.0, 0xF7DFAA, 0.42).moveTo(ox + 12, velvetY + 8).lineTo(ox + cw - 12, velvetY + 8);
    drawDiamondStar(seamG, 0, velvetY + 8, 6.2, 0xF5D488, 0.96);
    drawDiamondStar(seamG, -19, velvetY + 8, 3.4, 0xDFB870, 0.84);
    drawDiamondStar(seamG, 19, velvetY + 8, 3.4, 0xDFB870, 0.84);
    clipGroup.addChild(seamG);

    // 外围纤细香槟金主边框
    const outerRim = new PIXI.Graphics()
      .lineStyle(2.6, 0xDFB870, 0.98)
      .drawRoundedRect(ox + 1, oy + 1, cw - 2, ch - 2, 28)
      .lineStyle(1.0, 0xFFF2D0, 0.36)
      .drawRoundedRect(ox + 7, oy + 7, cw - 14, ch - 14, 23);

    this._card.addChild(dropShadow, shellMask, clipGroup, outerRim);
  }

  /** 根据已录用人数计算最饱满的竖版立绘卡网格（1~2人居中放大展示，3人及以上标准 3 列） */
  private _computeCardGrid(count: number, innerW: number): {
    cols: number;
    cardW: number;
    cardH: number;
    gap: number;
    rowOffsetX: number;
  } {
    if (count === 1) {
      const cardW = 228;
      return { cols: 1, cardW, cardH: 316, gap: 0, rowOffsetX: Math.round((innerW - cardW) / 2) };
    }
    if (count === 2) {
      const cardW = 232;
      const gap = 28;
      const rowW = cardW * 2 + gap;
      return { cols: 2, cardW, cardH: 320, gap, rowOffsetX: Math.round((innerW - rowW) / 2) };
    }
    const gap = 14;
    const cardW = Math.floor((innerW - 12 - gap * 2) / 3);
    const rowW = cardW * 3 + gap * 2;
    return { cols: 3, cardW, cardH: 294, gap, rowOffsetX: Math.round((innerW - rowW) / 2) };
  }

  /** 绘制统一的高定 2D 竖版帅哥立绘候选卡（与 DispatchSheet 下柜立绘卡同宗同源！） */
  private _buildCandidatePortraitCard(spec: PortraitCardSpec): PIXI.Container {
    const { width: cardW, height: cardH, staff, star, selected, matched, busy } = spec;
    const card = new PIXI.Container();

    // 落地阴影
    const shadow = new PIXI.Graphics()
      .beginFill(0x040F0C, selected ? 0.44 : 0.3)
      .drawRoundedRect(2, 6, cardW - 4, cardH, 18)
      .endFill();
    card.addChild(shadow);

    // 选中态外围柔光玫金高亮晕环（0.1 秒识别已编入成员！）
    if (selected) {
      const glow = new PIXI.Graphics()
        .lineStyle(3.2, 0xFFAF7A, 0.96)
        .beginFill(0xFFD59A, 0.16)
        .drawRoundedRect(-3, -3, cardW + 6, cardH + 6, 20)
        .endFill();
      card.addChild(glow);
    }

    const framePath = selected || matched ? DISPATCH_UI_ASSETS.cardMatched : DISPATCH_UI_ASSETS.cardIdle;
    const fallback = new PIXI.Graphics()
      .lineStyle(2, selected ? 0xF5B67A : 0xD2BE93, 0.96)
      .beginFill(0xFBF6EB, 1)
      .drawRoundedRect(0, 0, cardW, cardH, 16)
      .endFill();
    card.addChild(fallback);

    const frameSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyFrame = (): void => {
      if (frameSp.destroyed) return;
      const tex = gameTexture(framePath);
      if (!isTextureReady(tex)) return;
      frameSp.texture = tex;
      frameSp.width = cardW;
      frameSp.height = cardH;
      fallback.visible = false;
    };
    applyFrame();
    whenTextureReady(framePath, applyFrame);
    card.addChild(frameSp);

    // 上半 67.2% 精绘水彩窗：严丝合缝裁入帅哥胸像大立绘
    const padX = Math.round(cardW * 0.068);
    const padTop = Math.round(cardH * 0.046);
    const dividerY = Math.round(cardH * 0.672);
    const portW = cardW - padX * 2;
    const portH = dividerY - padTop - 2;

    const portMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(padX, padTop, portW, portH, 10)
      .endFill();
    const figSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    figSp.mask = portMask;
    const fPath = staffFigurePath(staff.id);
    const fitFig = (): void => {
      if (figSp.destroyed) return;
      const tex = gameTexture(fPath);
      if (!isTextureReady(tex)) return;
      figSp.texture = tex;
      const sc = (portH * 2.3) / tex.height;
      figSp.scale.set(sc);
      figSp.anchor.set(0.5, 0);
      figSp.position.set(cardW / 2, padTop + 5);
    };
    if (isTextureReady(gameTexture(fPath))) fitFig();
    else whenTextureReady(fPath, fitFig);
    if (busy) {
      applyGray(figSp);
      figSp.alpha = 0.52;
    }
    card.addChild(portMask, figSp);

    // 右上角选中态金色珊瑚「✓」徽章
    if (selected) {
      const chk = new PIXI.Container();
      chk.position.set(cardW - 22, 22);
      chk.addChild(
        new PIXI.Graphics()
          .beginFill(0x4E1610, 0.3)
          .drawCircle(0, 2, 16)
          .endFill()
          .lineStyle(2.0, 0xFFF4D4, 0.98)
          .beginFill(0xDF5246, 1)
          .drawCircle(0, 0, 15)
          .endFill(),
      );
      const tick = makeText('✓', 18, 0xFFFFFF, true);
      tick.anchor.set(0.5);
      tick.position.set(0, 0);
      chk.addChild(tick);
      card.addChild(chk);
    }

    // 骑跨于肖像窗与铭牌金线之间的清晰丝缎徽章（绝不遮脸！）
    const ribbonPalette = {
      selected: { fill: 0xD94E43, border: 0xFFF1CC, text: 0xFFFFFF },
      matched: { fill: 0xC97D19, border: 0xFFF3CE, text: 0xFFFFFF },
      normal: { fill: 0x1D5446, border: 0xDFC082, text: 0xF7EDCF },
      busy: { fill: 0x525F5B, border: 0xBAC4C0, text: 0xE7EEEC },
    }[spec.ribbonStyle];

    const rTxt = makeText(spec.ribbonText, 14, ribbonPalette.text, true);
    const rw = Math.min(cardW - 26, Math.max(96, Math.round(rTxt.width + 26)));
    const rh = 26;
    const ry = dividerY - rh / 2 - 2;
    const rBg = new PIXI.Graphics()
      .beginFill(0x0A1F19, 0.28)
      .drawRoundedRect((cardW - rw) / 2, ry + 2, rw, rh, rh / 2)
      .endFill()
      .lineStyle(1.5, ribbonPalette.border, 0.96)
      .beginFill(ribbonPalette.fill, 0.98)
      .drawRoundedRect((cardW - rw) / 2, ry, rw, rh, rh / 2)
      .endFill();
    rTxt.anchor.set(0.5);
    rTxt.position.set(cardW / 2, ry + rh / 2);
    if (rTxt.width > rw - 12) rTxt.scale.set((rw - 12) / rTxt.width);
    card.addChild(rBg, rTxt);

    // 下半 32.8% 暖瓷铭牌带：23px 大号姓名 + 立体鎏金星级 + 清晰底部动作提示
    const bandTop = dividerY + 13;
    const bandH = cardH - 10 - bandTop;

    const nmTxt = makeText(staff.name, 23, busy ? 0x6F7874 : 0x16332D, true);
    nmTxt.anchor.set(0.5);
    nmTxt.position.set(cardW / 2, bandTop + Math.round(bandH * 0.22));
    if (nmTxt.width > cardW - 28) nmTxt.scale.set((cardW - 28) / nmTxt.width);
    card.addChild(nmTxt);

    const starCount = Math.max(1, star);
    const starR = starCount >= 5 ? 8.5 : 9.5;
    const starGap = starCount >= 5 ? 3.5 : 5;
    const starsG = drawStars(new PIXI.Graphics(), starCount, starCount, starR, starGap);
    const spanW = (starCount - 1) * (starR * 2 + starGap);
    starsG.position.set(cardW / 2 - spanW / 2, bandTop + Math.round(bandH * 0.56));
    card.addChild(starsG);

    const fTxt = makeText(spec.footerText, 13, spec.footerColor, true);
    fTxt.anchor.set(0.5);
    fTxt.position.set(cardW / 2, bandTop + Math.round(bandH * 0.86));
    if (fTxt.width > cardW - 24) fTxt.scale.set((cardW - 24) / fTxt.width);
    card.addChild(fTxt);

    if (busy) card.alpha = 0.72;
    return card;
  }

  /** 模式一：门店委任驻店店长（上：门店实景画报共振条；下：深胡桃可可绒立绘选人展台） */
  private _buildManagerGallery(
    shopId: ShopId,
    cw: number,
    ch: number,
    velvetTopRel: number,
    onGoHire?: () => void,
  ): void {
    const save = GameState.save;
    const shop = shopById(shopId);
    const prefMeta = SPECIALTY_META[shop.preferredSpecialty];
    const curMgrId = save.shopManagers[shopId] ?? null;

    // 顶部门店实景画报共振说明区
    const ox = -cw / 2;
    const oy = -ch / 2;
    const heroY = oy + 76;
    const padX = 24;
    const imgW = 156;
    const imgH = 112;

    const imgWrap = new PIXI.Container();
    imgWrap.position.set(ox + padX, heroY);
    const iMask = new PIXI.Graphics().beginFill(0xFFFFFF, 1).drawRoundedRect(0, 0, imgW, imgH, 16).endFill();
    const iBg = new PIXI.Graphics().beginFill(0x2B1710, 1).drawRoundedRect(0, 0, imgW, imgH, 16).endFill();
    const iSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    iSp.mask = iMask;
    const bPath = SHOP_BANNERS[shopId];
    const fitBanner = (): void => {
      if (iSp.destroyed) return;
      const tex = gameTexture(bPath);
      if (!isTextureReady(tex)) return;
      iSp.texture = tex;
      applyFit(iSp, fitCover(tex.width, tex.height, imgW, imgH));
    };
    if (isTextureReady(gameTexture(bPath))) fitBanner();
    else whenTextureReady(bPath, fitBanner);
    const iScrim = new PIXI.Sprite(getModalPhotoScrim());
    iScrim.width = imgW;
    iScrim.height = 54;
    iScrim.y = imgH - 54;
    iScrim.mask = iMask;
    const iRim = new PIXI.Graphics().lineStyle(1.8, 0xDFB870, 0.95).drawRoundedRect(0, 0, imgW, imgH, 16);
    const sLbl = makeText(shop.name, 17, 0xFFF7E4, true);
    sLbl.anchor.set(0.5, 1);
    sLbl.position.set(imgW / 2, imgH - 8);
    imgWrap.addChild(iBg, iMask, iSp, iScrim, iRim, sLbl);
    this._card.addChild(imgWrap);

    const rx = ox + padX + imgW + 18;
    const rw = cw - padX * 2 - imgW - 18;

    const head = makeText(`${shop.name} · 驻店共振`, 22, COLORS.ink, true);
    head.position.set(rx, heroY + 4);
    if (head.width > rw) head.scale.set(rw / head.width);
    this._card.addChild(head);

    const reqLbl = makeText('契合专长', 15, COLORS.inkMuted, true);
    reqLbl.anchor.set(0, 0.5);
    reqLbl.position.set(rx, heroY + 54);
    const spPill = new PIXI.Graphics()
      .beginFill(prefMeta.bg, 1)
      .lineStyle(1.5, prefMeta.color, 0.95)
      .drawRoundedRect(rx + reqLbl.width + 10, heroY + 40, 108, 28, 14)
      .endFill();
    const spTxt = makeText(prefMeta.label, 15, prefMeta.color, true);
    spTxt.anchor.set(0.5);
    spTxt.position.set(rx + reqLbl.width + 10 + 54, heroY + 54);
    this._card.addChild(reqLbl, spPill, spTxt);

    const sub = makeText('✦ 委任契合专长店员触发 ×1.35 共振增幅（不冲突外勤）', 15, COLORS.roseDeep, true);
    sub.position.set(rx, heroY + 82);
    if (sub.width > rw) sub.scale.set(rw / sub.width);
    this._card.addChild(sub);

    // 下半胡桃绒展台顶栏
    const velvetY = oy + velvetTopRel;
    const hiredList: StaffDef[] = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    hiredList.sort((a, b) => {
      if (a.id === curMgrId) return -1;
      if (b.id === curMgrId) return 1;
      const mA = a.specialty === shop.preferredSpecialty ? 1 : 0;
      const mB = b.specialty === shop.preferredSpecialty ? 1 : 0;
      if (mA !== mB) return mB - mA;
      return (save.staff[b.id] ?? 0) - (save.staff[a.id] ?? 0);
    });

    const gTitle = makeText(`可选精英店员（${hiredList.length}人）`, 19, 0xFFF6DF, true);
    gTitle.anchor.set(0, 0.5);
    gTitle.position.set(ox + 26, velvetY + 28);
    const gHint = makeText('点击卡牌立即委任或卸任', 15, 0xD3B9A3, true);
    gHint.anchor.set(1, 0.5);
    gHint.position.set(ox + cw - 26, velvetY + 28);
    this._card.addChild(gTitle, gHint);

    const listTop = velvetY + 48;
    const listH = Math.max(180, ch / 2 - 20 - listTop);
    const innerW = cw - 48;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, listH);
    this._card.addChild(this._scroll);

    if (hiredList.length === 0) {
      const ico = makeStickerSprite(ICONS.staff, 92, 92, true);
      ico.position.set(innerW / 2, 76);
      const t = makeText('尚未录用任何精英店员，先去录用一位帅哥即可委任驻店店长！', 18, 0xF5E6D3, true);
      t.style.wordWrap = true;
      t.style.wordWrapWidth = innerW - 80;
      t.style.align = 'center';
      t.anchor.set(0.5, 0);
      t.position.set(innerW / 2, 138);
      this._scroll.content.addChild(ico, t);

      if (onGoHire) {
        const btn = new Button({
          width: 300,
          height: 62,
          variant: 'gold',
          fontSize: 21,
          label: '✦ 前往录用精英店员',
          onTap: () => {
            this.close();
            onGoHire();
          },
        });
        btn.position.set(innerW / 2, 240);
        this._scroll.content.addChild(btn);
      }
      this._scroll.setContentHeight(296);
      return;
    }

    const grid = this._computeCardGrid(hiredList.length, innerW);
    hiredList.forEach((st, idx) => {
      const col = idx % grid.cols;
      const row = Math.floor(idx / grid.cols);
      const lv = save.staff[st.id] ?? 1;
      const star = staffStar(lv);
      const isCur = curMgrId === st.id;
      const isResonance = st.specialty === shop.preferredSpecialty;
      const otherShop = assignedShopOfStaff(save, st.id);

      const baseBoost = 0.22 + star * 0.08;
      const finalMult = 1 + baseBoost * (isResonance ? 1.35 : 1.0);
      const boostPct = Math.round((finalMult - 1) * 100);

      const cell = this._buildCandidatePortraitCard({
        width: grid.cardW,
        height: grid.cardH,
        staff: st,
        star,
        selected: isCur,
        matched: isResonance,
        busy: false,
        ribbonText: isCur ? '✓ 当前店长' : isResonance ? `✦ 共振 +${boostPct}%` : `产出 +${boostPct}%`,
        ribbonStyle: isCur ? 'selected' : isResonance ? 'matched' : 'normal',
        footerText: isCur
          ? '点击卸任本店'
          : otherShop
            ? `调任自·${shopById(otherShop).name}`
            : `${SPECIALTY_META[st.specialty].short} · 点击上任`,
        footerColor: isCur ? 0xC4473A : isResonance ? 0xA86314 : 0x266353,
      });
      cell.position.set(grid.rowOffsetX + col * (grid.cardW + grid.gap), 6 + row * (grid.cardH + grid.gap));
      if (idx === 0) {
        TutorialManager.registerTarget('staff_picker.first_card', cell);
      }

      cell.hitArea = new PIXI.Rectangle(0, 0, grid.cardW, grid.cardH);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.on('pointertap', () => {
        if (this._scroll.dragging) return;
        if (isCur) {
          GameState.assignShopManager(shopId, null);
          AudioManager.play('ui_click');
          ToastManager.show(`已卸任「${st.name}」的驻店职务`);
        } else {
          GameState.assignShopManager(shopId, st.id);
          AudioManager.play('upgrade');
          const tag = isResonance ? '（触发专长共振 ×1.35！）' : '';
          ToastManager.show(`✦ 已委任「${st.name}」任${shop.name}店长${tag}`, 'success');
        }
        this.close();
      });
      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(hiredList.length / grid.cols);
    this._scroll.setContentHeight(totalRows * (grid.cardH + grid.gap) + 16);
  }

  /** 模式二：商业外勤小队点将编成（上：实景商单 + 暴击条 + 快捷编队胶囊；下：深祖母绿绒竖版立绘展台 + v16 鎏金大钮） */
  private _buildDispatchSquadBuilder(
    mode: Extract<StaffPickerMode, { kind: 'dispatchTeam' }>,
    cw: number,
    ch: number,
    velvetTopRel: number,
  ): void {
    const save = GameState.save;
    const { mission, draftTeam } = mode;
    const greatChance = calcDispatchGreatChance(save, mission, draftTeam);
    const greatPct = Math.round(greatChance * 100);
    const ox = -cw / 2;
    const oy = -ch / 2;
    const padX = 24;

    // 1. 上半清雅珠光指挥区：左侧 1:1 实景商单缩略图 + 右侧大标题/需求专长/暴击进度/已编胶囊
    const heroY = oy + 76;
    const imgSz = 148;
    const imgWrap = new PIXI.Container();
    imgWrap.position.set(ox + padX, heroY);
    const iBg = new PIXI.Graphics().beginFill(0x183E35, 1).drawRoundedRect(0, 0, imgSz, imgSz, 18).endFill();
    const iMask = new PIXI.Graphics().beginFill(0xFFFFFF, 1).drawRoundedRect(0, 0, imgSz, imgSz, 18).endFill();
    const iSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    iSp.mask = iMask;
    const sPath = dispatchScenePath(mission.id);
    const fitScene = (): void => {
      if (iSp.destroyed) return;
      const tex = gameTexture(sPath);
      if (!isTextureReady(tex)) return;
      iSp.texture = tex;
      applyFit(iSp, fitCover(tex.width, tex.height, imgSz, imgSz));
    };
    if (isTextureReady(gameTexture(sPath))) fitScene();
    else whenTextureReady(sPath, fitScene);
    const iScrim = new PIXI.Sprite(getModalPhotoScrim());
    iScrim.width = imgSz;
    iScrim.height = 56;
    iScrim.y = imgSz - 56;
    iScrim.mask = iMask;
    const iRim = new PIXI.Graphics().lineStyle(2.0, 0xDFB870, 0.96).drawRoundedRect(0, 0, imgSz, imgSz, 18);
    const slotTag = makeText(`需 ${mission.slots} 人小队`, 15, 0xFFF6DF, true);
    slotTag.anchor.set(0.5, 1);
    slotTag.position.set(imgSz / 2, imgSz - 9);
    imgWrap.addChild(iBg, iMask, iSp, iScrim, iRim, slotTag);
    this._card.addChild(imgWrap);

    const rx = ox + padX + imgSz + 18;
    const rw = cw - padX * 2 - imgSz - 18;

    // 商单大标题
    const mTitle = makeText(mission.title, 22, 0x16332D, true);
    mTitle.position.set(rx, heroY + 2);
    if (mTitle.width > rw) mTitle.scale.set(rw / mTitle.width);
    this._card.addChild(mTitle);

    // 需求专长彩色清雅标签（左） + 实时暴击大数字（右）
    let spX = rx;
    const spRowY = heroY + 48;
    mission.requiredSpecialties.forEach((sp) => {
      const meta = SPECIALTY_META[sp];
      const pw = 56;
      const pBg = new PIXI.Graphics()
        .beginFill(meta.bg, 1)
        .lineStyle(1.3, meta.color, 0.9)
        .drawRoundedRect(spX, spRowY - 13, pw, 26, 13)
        .endFill();
      const pT = makeText(meta.short, 14, meta.color, true);
      pT.anchor.set(0.5);
      pT.position.set(spX + pw / 2, spRowY);
      this._card.addChild(pBg, pT);
      spX += pw + 6;
    });

    const critCol = greatPct >= 100 ? 0xC44334 : greatPct >= 75 ? 0xB86A14 : 0x1F6C56;
    const critTxt = makeText(
      greatPct >= 100 ? '✦ 暴击 100% 必双倍' : `✦ 大成功暴击 ${greatPct}%`,
      19,
      critCol,
      true,
    );
    critTxt.anchor.set(1, 0.5);
    critTxt.position.set(rx + rw, spRowY);
    const maxCritW = Math.max(150, rx + rw - spX - 8);
    if (critTxt.width > maxCritW) critTxt.scale.set(maxCritW / critTxt.width);
    this._card.addChild(critTxt);

    // 精致翡翠金暴击进度条
    const critBar = new ProgressBar(
      rw,
      18,
      greatPct >= 95 ? 0xDF8E22 : 0x2FA174,
      0xD7E6DF,
      0.98,
    );
    critBar.progress = Math.min(1, greatChance);
    critBar.position.set(rx, heroY + 74);
    this._card.addChild(critBar);

    // 底部简洁交互式已编席位胶囊（[林栖 ×] [阿北 ×] [+ 待选空位]，点即可快速移出，零丑陋小圆头像重叠！）
    const pillY = heroY + 108;
    const pillH = 38;
    const pillGap = 10;
    const pillW = Math.floor((rw - pillGap * (mission.slots - 1)) / mission.slots);
    for (let i = 0; i < mission.slots; i++) {
      const memberId = draftTeam[i] ?? null;
      const px = rx + i * (pillW + pillGap);
      const pill = new PIXI.Container();
      pill.position.set(px, pillY);

      if (memberId) {
        const stDef = staffById(memberId);
        const spMeta = SPECIALTY_META[stDef.specialty];
        const matched = mission.requiredSpecialties.includes(stDef.specialty);
        pill.addChild(
          new PIXI.Graphics()
            .lineStyle(1.6, matched ? 0xE7BC66 : 0x6AA896, 0.96)
            .beginFill(0x164438, 0.98)
            .drawRoundedRect(0, 0, pillW, pillH, 19)
            .endFill(),
        );
        // 左侧专长色点
        const dot = new PIXI.Graphics()
          .beginFill(matched ? 0xFFE07D : spMeta.color, 1)
          .drawCircle(16, pillH / 2, 5)
          .endFill();
        const nm = makeText(stDef.name, 16, 0xFFF7E4, true);
        nm.anchor.set(0, 0.5);
        nm.position.set(28, pillH / 2);
        if (nm.width > pillW - 56) nm.scale.set((pillW - 56) / nm.width);

        const rm = makeText('×', 19, 0xF2CA78, true);
        rm.anchor.set(0.5);
        rm.position.set(pillW - 18, pillH / 2 - 1);
        pill.addChild(dot, nm, rm);
      } else {
        const isFocus = mode.focusSlot === i;
        pill.addChild(
          new PIXI.Graphics()
            .lineStyle(1.6, isFocus ? 0xDF8E22 : 0x99BCB0, 0.92)
            .beginFill(isFocus ? 0xFFF7E8 : 0xEBF4F0, 0.96)
            .drawRoundedRect(0, 0, pillW, pillH, 19)
            .endFill(),
        );
        const emptyLbl = makeText('+ 待选空位', 15, isFocus ? 0xB86A14 : 0x3A6E5E, true);
        emptyLbl.anchor.set(0.5);
        emptyLbl.position.set(pillW / 2, pillH / 2);
        pill.addChild(emptyLbl);
      }

      pill.hitArea = new PIXI.Rectangle(0, 0, pillW, pillH);
      pill.eventMode = 'static';
      pill.cursor = 'pointer';
      pill.on('pointertap', () => {
        AudioManager.play('ui_click');
        if (memberId) {
          draftTeam.splice(i, 1);
        }
        mode.focusSlot = i;
        this.relayout();
      });
      this._card.addChild(pill);
    }

    // 2. 下半深祖母绿绒竖版立绘候选画廊
    const velvetY = oy + velvetTopRel;
    const reqSet = new Set(mission.requiredSpecialties);
    const hired = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    hired.sort((a, b) => {
      const busyA = isStaffOnDispatch(save, a.id) ? 1 : 0;
      const busyB = isStaffOnDispatch(save, b.id) ? 1 : 0;
      if (busyA !== busyB) return busyA - busyB;
      const mA = reqSet.has(a.specialty) ? 1 : 0;
      const mB = reqSet.has(b.specialty) ? 1 : 0;
      if (mA !== mB) return mB - mA;
      return (save.staff[b.id] ?? 0) - (save.staff[a.id] ?? 0);
    });

    const gTitle = makeText(`精英候补名单（${hired.length}人）`, 19, 0xFFF6DF, true);
    gTitle.anchor.set(0, 0.5);
    gTitle.position.set(ox + 26, velvetY + 28);
    const gHint = makeText('点卡牌编入或移出', 15, 0x9BC7BA, true);
    gHint.anchor.set(1, 0.5);
    gHint.position.set(ox + cw - 26, velvetY + 28);
    this._card.addChild(gTitle, gHint);

    const listTop = velvetY + 46;
    const footerH = 104;
    const listH = Math.max(180, ch / 2 - footerH - listTop);
    const innerW = cw - 48;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, listH);
    this._card.addChild(this._scroll);

    const grid = this._computeCardGrid(hired.length, innerW);
    hired.forEach((st, idx) => {
      const col = idx % grid.cols;
      const row = Math.floor(idx / grid.cols);
      const lv = save.staff[st.id] ?? 1;
      const star = staffStar(lv);
      const busy = isStaffOnDispatch(save, st.id);
      const inDraft = draftTeam.includes(st.id);
      const matchesReq = reqSet.has(st.specialty);
      const spMeta = SPECIALTY_META[st.specialty];

      const cell = this._buildCandidatePortraitCard({
        width: grid.cardW,
        height: grid.cardH,
        staff: st,
        star,
        selected: inDraft,
        matched: matchesReq,
        busy,
        ribbonText: busy
          ? '外勤执行中'
          : inDraft
            ? '✓ 已编入本队'
            : matchesReq
              ? `✦ ${spMeta.short}契合`
              : `${spMeta.short}专长`,
        ribbonStyle: busy ? 'busy' : inDraft ? 'selected' : matchesReq ? 'matched' : 'normal',
        footerText: busy
          ? '暂不可调派'
          : inDraft
            ? `${spMeta.short} · 点击移出`
            : `${spMeta.short} · 点击编入`,
        footerColor: busy ? 0x6F7874 : inDraft ? 0xC4473A : matchesReq ? 0xA86314 : 0x266353,
      });
      cell.position.set(grid.rowOffsetX + col * (grid.cardW + grid.gap), 6 + row * (grid.cardH + grid.gap));
      if (idx === 0) {
        TutorialManager.registerTarget('staff_picker.first_card', cell);
      }

      if (!busy) {
        cell.hitArea = new PIXI.Rectangle(0, 0, grid.cardW, grid.cardH);
        cell.eventMode = 'static';
        cell.cursor = 'pointer';
        cell.on('pointertap', () => {
          if (this._scroll.dragging) return;
          AudioManager.play('ui_click');
          const existIdx = draftTeam.indexOf(st.id);
          if (existIdx >= 0) {
            draftTeam.splice(existIdx, 1);
          } else if (draftTeam.length < mission.slots) {
            draftTeam.push(st.id);
          } else {
            draftTeam[Math.min(draftTeam.length - 1, mode.focusSlot)] = st.id;
            mode.focusSlot = (mode.focusSlot + 1) % mission.slots;
          }
          this.relayout();
        });
      }
      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(hired.length / grid.cols);
    this._scroll.setContentHeight(totalRows * (grid.cardH + grid.gap) + 16);

    // 3. 底部 v16 立体鎏金确认上阵大按钮（与外勤主屏按钮质感完全统一！）
    const canConfirm = draftTeam.length > 0;
    const btnW = 556;
    const btnH = 70;
    const confirmBtn = new PIXI.Container();
    confirmBtn.position.set(0, ch / 2 - 52);

    const btnSpec = canConfirm
      ? { path: UI_SLICES.v16BtnCtaGold, pad2x: 8, left2x: 92, top2x: 42, right2x: 92, bottom2x: 42 }
      : { path: UI_SLICES.btnMdDisabled, pad2x: 16, left2x: 102, top2x: 70, right2x: 102, bottom2x: 70 };
    confirmBtn.addChild(createNineSlice2x(btnSpec, btnW, btnH, true));

    const labelStr = canConfirm
      ? `✦ 确认上阵小队（${draftTeam.length}/${mission.slots}人 · 暴击${greatPct}%）`
      : '请至少点选 1 名精英店员';
    const lbl = canConfirm
      ? makeDisplayText(labelStr, 23, 0xFFFFFF, 0x7A480B, 3.4)
      : makeText(labelStr, 21, 0x7E746B, true);
    lbl.anchor.set(0.5);
    lbl.position.set(0, -1);
    confirmBtn.addChild(lbl);

    confirmBtn.hitArea = new PIXI.Rectangle(-btnW / 2, -btnH / 2, btnW, btnH);
    confirmBtn.eventMode = 'static';
    confirmBtn.cursor = canConfirm ? 'pointer' : 'default';
    confirmBtn.on('pointerdown', () => {
      if (!canConfirm) return;
      TweenManager.cancelTarget(confirmBtn.scale);
      confirmBtn.scale.set(0.96);
    });
    const up = (): void => {
      TweenManager.to({ target: confirmBtn.scale, props: { x: 1, y: 1 }, duration: 0.14, ease: Ease.easeOutBack });
    };
    confirmBtn.on('pointerup', up);
    confirmBtn.on('pointerupoutside', up);
    confirmBtn.on('pointertap', () => {
      if (!canConfirm) return;
      AudioManager.play('upgrade');
      mode.onConfirm([...draftTeam]);
      this.close();
    });
    this._card.addChild(confirmBtn);
  }
}

export const StaffPickerModal = new StaffPickerModalView();
