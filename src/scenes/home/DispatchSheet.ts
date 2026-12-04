/**
 * 商业外勤指挥厅（`DispatchSheet` · v15 晨光玻璃花房 × 复古祖母绿绒强分层版）：
 * - 与「爆品研发」保持同一高定 2D 杂志画风（全幅实景上半 + 2D 纤细双金线 `✦` 分隔 + 深色天鹅绒下柜 + `v16` 立体金属胶囊与大钮），
 *   采用全新「晨雾薄荷花房 × 复古祖母绿松石天鹅绒」主题色，带来清雅高级的新鲜感；
 * - 彻底消灭旧版 4 卡同屏挤满 55 个小框与 11px 蚂蚁字的疲惫感：
 *   上半屏聚焦当前选中商单的高清场景画报与大号收益 + 4 槽实景缩略快切栏；
 *   下半屏祖母绿绒指挥台直出 106px 帅哥半身大头像编队、22px 大成功暴击率与唯一全宽 v16 立体出击大钮。
 */
import * as PIXI from 'pixi.js';
import {
  DISPATCH_SCENE_IMAGES,
  DISPATCH_UI_ASSETS,
  ICONS,
  UI_SLICES,
  dispatchScenePath,
  staffFigurePath,
} from '@/data/art';
import { type DispatchMissionDef } from '@/data/dispatch';
import { SPECIALTY_META, STAFF, staffById, type StaffId } from '@/data/staff';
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
import {
  activeDispatchInSlot,
  calcDispatchGreatChance,
  getMissionOrFallback,
  isStaffOnDispatch,
  recommendDispatchTeam,
} from '@/sim/dispatchSim';
import { baseIncomePerSec, computeSynergies, staffStar } from '@/sim/economy';
import { formatDuration, formatMoney } from '@/sim/format';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  COLORS,
  createNineSlice2x,
  drawCreamCard,
  drawStars,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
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
import { StaffPickerModal } from './StaffPickerModal';

interface LootSummary {
  title: string;
  missionId: string;
  leadStaffId: StaffId | null;
  greatSuccess: boolean;
  cash: number;
  roses: number;
  inspiration: number;
  insiderTokens: number;
}

const V16_PILL_SPEC = {
  path: UI_SLICES.v16PillIvoryGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

let _emeraldScrimTex: PIXI.Texture | null = null;
function getEmeraldPhotoScrim(): PIXI.Texture {
  if (_emeraldScrimTex) return _emeraldScrimTex;
  const w = 4;
  const h = 96;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const a = Math.round(Math.pow(t, 1.55) * 224);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 12;
      pixels[idx + 1] = 32;
      pixels[idx + 2] = 27;
      pixels[idx + 3] = a;
    }
  }
  _emeraldScrimTex = new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, w, h));
  return _emeraldScrimTex;
}

export class DispatchSheet extends Page {
  private readonly _backdrop = new PIXI.Container();
  private readonly _content = new PIXI.Container();
  private readonly _customTeams = new Map<number, StaffId[]>();
  private readonly _customMissionIds = new Map<number, string>();
  private _selectedSlot = 0;
  private _lootModal: PIXI.Container | null = null;
  private _timerAcc = 0;

  // 局部动态更新句柄（倒计时跳动时绝不整页重建闪烁！）
  private _liveProgressBar: ProgressBar | null = null;
  private _liveProgressLbl: PIXI.Text | null = null;
  private readonly _slotTimeLabels = new Map<number, PIXI.Text>();
  private _trackedDoneCount = 0;

  private readonly _tickFn = (): void => {
    if (!this.isOpen) return;
    this._timerAcc += Game.ticker.deltaMS / 1000;
    if (this._timerAcc < 0.4) return;
    this._timerAcc = 0;

    const save = GameState.save;
    const now = Date.now();
    let doneCount = 0;
    for (let i = 0; i < 4; i++) {
      const act = activeDispatchInSlot(save, i);
      if (!act) continue;
      if (now >= act.endAt) {
        doneCount += 1;
      } else {
        const leftSec = Math.max(0, (act.endAt - now) / 1000);
        const slotTxt = this._slotTimeLabels.get(i);
        if (slotTxt && !slotTxt.destroyed) {
          slotTxt.text = `余 ${formatDuration(leftSec)}`;
        }
        if (i === this._selectedSlot && this._liveProgressBar && !this._liveProgressBar.destroyed) {
          const totalDur = Math.max(1, (act.endAt - act.startAt) / 1000);
          this._liveProgressBar.progress = 1 - leftSec / totalDur;
          if (this._liveProgressLbl && !this._liveProgressLbl.destroyed) {
            this._liveProgressLbl.text = `外勤执行中 · 剩余 ${formatDuration(leftSec)}`;
          }
        }
      }
    }
    if (doneCount !== this._trackedDoneCount) {
      this.rebuild();
    }
  };

  constructor() {
    super('商业外勤');
    this.hideDefaultBg = true;
    this.body.addChild(this._backdrop, this._content);
    EventBus.on(EV.dispatchChanged, () => { if (this.isOpen) this.rebuild(); });
    EventBus.on(EV.staffChanged, () => { if (this.isOpen) this.rebuild(); });
  }

  protected override onOpen(): void {
    const save = GameState.save;
    // 若新手引导未完成，固定聚焦第 1 槽保证引导箭头精确指向派遣按钮；否则优先聚焦待领奖槽
    if (!GameState.isGuideCompleted('guide_dispatch')) {
      this._selectedSlot = 0;
    } else {
      const now = Date.now();
      const firstDone = [0, 1, 2, 3].find((i) => {
        const act = activeDispatchInSlot(save, i);
        return Boolean(act && now >= act.endAt);
      });
      if (firstDone !== undefined) this._selectedSlot = firstDone;
    }

    const hiredSprites = STAFF
      .filter((s) => (save.staff[s.id] ?? 0) > 0)
      .map((s) => staffFigurePath(s.id));
    watchTextures(
      [
        DISPATCH_UI_ASSETS.salonBg,
        DISPATCH_UI_ASSETS.cabinetBg,
        DISPATCH_UI_ASSETS.cardMatched,
        DISPATCH_UI_ASSETS.cardIdle,
        DISPATCH_UI_ASSETS.cardEmpty,
        UI_SLICES.v16PillIvoryGold,
        UI_SLICES.v16BtnCtaGold,
        UI_SLICES.v16BtnCtaAmber,
        ...Object.values(DISPATCH_SCENE_IMAGES),
        ...hiredSprites,
      ],
      () => {
        if (this.isOpen) this.rebuild();
      },
    );
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClose(): void {
    this._liveProgressBar = null;
    this._liveProgressLbl = null;
    this._slotTimeLabels.clear();
    Game.ticker.remove(this._tickFn);
  }

  protected layoutBody(top: number, bottom: number): void {
    this._liveProgressBar = null;
    this._liveProgressLbl = null;
    this._slotTimeLabels.clear();

    const bodyH = bottom - top;
    const cabinetH = Math.max(468, Math.min(542, Math.round(bodyH * 0.435)));
    const cabinetTop = bottom - cabinetH;

    this._buildLayeredBackdrop(top, cabinetTop);
    this._buildDispatchView(top, cabinetTop, bottom);
  }

  /** 上明下深强分层背景：上=晨光薄荷玻璃花房；下=深祖母绿松石天鹅绒 + 2D 纤细香槟双金线与 ✦ 星芒 */
  private _buildLayeredBackdrop(top: number, cabinetTop: number): void {
    for (const c of this._backdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    const darkBase = new PIXI.Graphics()
      .beginFill(0x0B1E1A, 1)
      .drawRect(0, 0, W, H)
      .endFill();
    this._backdrop.addChild(darkBase);

    // 上半屏晨光玻璃花房实景
    const artSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applySalon = (): void => {
      if (artSprite.destroyed) return;
      const tex = gameTexture(DISPATCH_UI_ASSETS.salonBg);
      if (!isTextureReady(tex)) return;
      artSprite.texture = tex;
      const targetBottom = cabinetTop + 20;
      const s = Math.max(W / tex.width, targetBottom / tex.height);
      artSprite.scale.set(s);
      artSprite.x = (W - tex.width * s) / 2;
      artSprite.y = Math.min(0, targetBottom - tex.height * s);
    };
    applySalon();
    whenTextureReady(DISPATCH_UI_ASSETS.salonBg, applySalon);
    this._backdrop.addChild(artSprite);

    // 顶部轻盈晨露白雾，确保顶栏返回与货币清晰可读
    const topMist = new PIXI.Sprite(verticalGradientTexture(0xFAFEFC, 0xF5FBF8, 0xF5FBF8, 64));
    topMist.width = W;
    topMist.height = top + 28;
    topMist.alpha = 0.48;
    this._backdrop.addChild(topMist);

    // 下半屏深祖母绿松石天鹅绒指挥柜
    const cabH = H - cabinetTop + 36;
    const cabShadow = new PIXI.Graphics()
      .beginFill(0x071713, 0.28)
      .drawRoundedRect(0, cabinetTop - 6, W, cabH, 30)
      .endFill();
    const cabMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();
    const cabFallback = new PIXI.Sprite(verticalGradientTexture(0x1D483D, 0x13322B, 0x0B1F1A, 96));
    cabFallback.position.set(0, cabinetTop);
    cabFallback.width = W;
    cabFallback.height = cabH;
    cabFallback.mask = cabMask;

    const cabSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    cabSprite.mask = cabMask;
    const applyCabinet = (): void => {
      if (cabSprite.destroyed) return;
      const tex = gameTexture(DISPATCH_UI_ASSETS.cabinetBg);
      if (!isTextureReady(tex)) return;
      cabSprite.texture = tex;
      cabSprite.position.set(0, cabinetTop);
      cabSprite.width = W;
      cabSprite.height = cabH;
    };
    applyCabinet();
    whenTextureReady(DISPATCH_UI_ASSETS.cabinetBg, applyCabinet);

    // 全游统一纤细香槟双金线 + 居中 ✦ 精致星芒
    const trim = new PIXI.Graphics();
    trim.lineStyle(2.2, 0xDFB870, 0.96)
      .drawRoundedRect(1, cabinetTop + 1, W - 2, cabH, 28);
    trim.lineStyle(1.0, 0xF7DFAA, 0.38)
      .drawRoundedRect(9, cabinetTop + 9, W - 18, cabH - 12, 22);
    const starY = cabinetTop + 9;
    drawDiamondStar(trim, W / 2, starY, 6.5, 0xF5D488, 0.96);
    drawDiamondStar(trim, W / 2 - 20, starY, 3.6, 0xDFB870, 0.82);
    drawDiamondStar(trim, W / 2 + 20, starY, 3.6, 0xDFB870, 0.82);

    this._backdrop.addChild(cabShadow, cabMask, cabFallback, cabSprite, trim);
  }

  private _buildDispatchView(top: number, cabinetTop: number, bottom: number): void {
    for (const c of this._content.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const fullW = W - PAGE_PAD * 2;
    const save = GameState.save;
    const now = Date.now();

    const doneSlots: number[] = [];
    for (let i = 0; i < 4; i++) {
      const act = activeDispatchInSlot(save, i);
      if (act && now >= act.endAt) doneSlots.push(i);
    }
    this._trackedDoneCount = doneSlots.length;

    // 1. 顶部 v16 浮角胶囊（左：空闲精英人数；右：一键全领 + 刷新商单）
    this._buildTopPills(top, doneSlots);

    // 2. 底部 4 槽实景缩略快切栏（坐落于花房淡石露台上方）
    const stripH = 114;
    const stripY = cabinetTop - stripH - 18;
    this._buildMissionSlotStrip(PAGE_PAD, stripY, fullW, stripH, now);

    // 3. 上半区中央视觉 C 位：当前聚焦商单的高定画报卡（左高清方图 + 右清透商单详情与大号战利品）
    const active = activeDispatchInSlot(save, this._selectedSlot);
    const missionId = active
      ? active.missionId
      : (save.dispatchBoard[this._selectedSlot] ?? 'dp_osmanthus_pick');
    const mission = getMissionOrFallback(missionId);
    const done = Boolean(active && now >= active.endAt);

    const heroTop = top + 58;
    const heroAvailH = Math.max(250, stripY - 16 - heroTop);
    const heroH = Math.min(340, heroAvailH);
    const heroY = heroTop + Math.round((heroAvailH - heroH) / 2);
    this._buildHeroMissionCard(PAGE_PAD, heroY, fullW, heroH, mission, active, done);

    // 4. 下半深祖母绿绒指挥台：106px 帅哥半身大头像编队 + 22px 暴击率 + v16 立体出击大钮
    this._buildEmeraldCommandCabinet(cabinetTop, bottom, mission, active, done);
  }

  private _buildTopPills(top: number, doneSlots: number[]): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const hiredList = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    const idleCount = hiredList.filter((s) => !isStaffOnDispatch(save, s.id)).length;
    const pillH = 44;

    // 左侧：空闲精英胶囊
    const leftW = 194;
    const leftPill = this._makeV16Pill(leftW, pillH);
    leftPill.position.set(PAGE_PAD, top + 2);
    const stIco = makeStickerSprite(ICONS.staff, 32, 32, true);
    stIco.position.set(28, pillH / 2);
    const stTxt = makeText(`空闲精英 ${idleCount}/${hiredList.length}`, 17, COLORS.ink, true);
    stTxt.anchor.set(0, 0.5);
    stTxt.position.set(50, pillH / 2);
    leftPill.addChild(stIco, stTxt);
    this._content.addChild(leftPill);

    // 右侧：刷新商单
    const refW = 152;
    const refPill = this._makeV16Pill(refW, pillH);
    refPill.position.set(W - PAGE_PAD - refW, top + 2);
    const refTxt = makeText('↻ 刷新商单', 17, COLORS.ink, true);
    refTxt.anchor.set(0.5);
    refTxt.position.set(refW / 2, pillH / 2);
    refPill.addChild(refTxt);
    refPill.on('pointertap', () => {
      this._customTeams.clear();
      this._customMissionIds.clear();
      GameState.refreshDispatchBoard();
      AudioManager.play('ui_click');
      ToastManager.show('已刷新最新商业悬赏情报');
    });
    this._content.addChild(refPill);

    // 若有已凯旋商单：紧贴左侧浮现亮珊瑚一键全领徽章
    if (doneSlots.length > 0) {
      const claimW = 154;
      const claimPill = new PIXI.Container();
      claimPill.position.set(W - PAGE_PAD - refW - 10 - claimW, top + 2);
      claimPill.addChild(
        new PIXI.Graphics()
          .lineStyle(1.8, 0xFFF2D6, 0.95)
          .beginFill(COLORS.rose, 1)
          .drawRoundedRect(0, 0, claimW, pillH, pillH / 2)
          .endFill(),
      );
      const cTxt = makeText(`✦ 全领 (${doneSlots.length})`, 17, 0xFFFFFF, true);
      cTxt.anchor.set(0.5);
      cTxt.position.set(claimW / 2, pillH / 2);
      claimPill.addChild(cTxt);
      claimPill.hitArea = new PIXI.Rectangle(-4, -4, claimW + 8, pillH + 8);
      claimPill.eventMode = 'static';
      claimPill.cursor = 'pointer';
      claimPill.on('pointertap', () => this._claimAllDone(doneSlots));
      this._content.addChild(claimPill);
    }
  }

  /** 当前选中商单的视觉大片展示卡（左 1:1 高清手绘场景图 + 右侧大号清晰标题与战利品） */
  private _buildHeroMissionCard(
    x: number,
    y: number,
    w: number,
    h: number,
    mission: DispatchMissionDef,
    active: ReturnType<typeof activeDispatchInSlot>,
    done: boolean,
  ): void {
    const save = GameState.save;
    const syn = computeSynergies(save);
    const baseSec = baseIncomePerSec(save);

    const card = new PIXI.Container();
    card.position.set(x, y);

    // 柔光投影 + 温润玻璃感卡片底（极轻雅不厚重）
    const shell = new PIXI.Graphics()
      .beginFill(0x163830, 0.14)
      .drawRoundedRect(0, 6, w, h, 26)
      .endFill()
      .lineStyle(2.0, done ? COLORS.rose : 0xDFB870, 0.95)
      .beginFill(0xFFFDF8, 0.94)
      .drawRoundedRect(0, 0, w, h, 26)
      .endFill();
    card.addChild(shell);

    // 左侧 1:1 高清外勤实景图（零拉伸发糊！）
    const pad = 14;
    const imgH = h - pad * 2;
    const imgW = Math.min(284, Math.max(220, imgH));
    const imgWrap = new PIXI.Container();
    imgWrap.position.set(pad, pad);

    const iBg = new PIXI.Graphics()
      .beginFill(0x1D4037, 1)
      .drawRoundedRect(0, 0, imgW, imgH, 20)
      .endFill();
    const iMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, 0, imgW, imgH, 20)
      .endFill();
    const iSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    iSp.mask = iMask;
    const sPath = dispatchScenePath(mission.id);
    const fitImg = (): void => {
      if (iSp.destroyed) return;
      const tex = gameTexture(sPath);
      if (!isTextureReady(tex)) return;
      iSp.texture = tex;
      applyFit(iSp, fitCover(tex.width, tex.height, imgW, imgH));
    };
    if (isTextureReady(gameTexture(sPath))) fitImg();
    else whenTextureReady(sPath, fitImg);

    const scrim = new PIXI.Sprite(getEmeraldPhotoScrim());
    scrim.width = imgW;
    scrim.height = Math.round(imgH * 0.52);
    scrim.y = imgH - scrim.height;
    scrim.mask = iMask;

    const iRim = new PIXI.Graphics()
      .lineStyle(1.6, 0xDFB870, 0.9)
      .drawRoundedRect(0, 0, imgW, imgH, 20);
    imgWrap.addChild(iBg, iMask, iSp, scrim, iRim);

    // 左上星级章
    const starsStr = '★'.repeat(mission.stars);
    const starW = Math.max(60, mission.stars * 17 + 22);
    const starBg = new PIXI.Graphics()
      .beginFill(0x132E27, 0.82)
      .lineStyle(1.2, 0xF2CA78, 0.9)
      .drawRoundedRect(10, 10, starW, 28, 14)
      .endFill();
    const starTxt = makeText(starsStr, 15, 0xFFE182, true);
    starTxt.anchor.set(0.5);
    starTxt.position.set(10 + starW / 2, 24);
    imgWrap.addChild(starBg, starTxt);

    // 底部状态/耗时大字压于平滑祖母绿暗角上
    const statusStr = done
      ? '✦ 凯旋待开箱'
      : active
        ? '✦ 外勤执行中'
        : `耗时 ${formatDuration(mission.durationSec)}`;
    const statusTxt = makeText(statusStr, 18, done ? 0xFFB8A8 : 0xFFF7E2, true);
    statusTxt.anchor.set(0.5, 1);
    statusTxt.position.set(imgW / 2, imgH - 12);
    imgWrap.addChild(statusTxt);
    card.addChild(imgWrap);

    // 右侧：高对比精简排版（需求专长 + 26px 大标题 + 简述 + 大图标战利品）
    const rx = pad + imgW + 20;
    const rw = w - rx - 18;

    // 1. 需求专长彩色清雅角标
    let sx = rx;
    const reqLbl = makeText('契合专长', 15, COLORS.inkMuted, true);
    reqLbl.anchor.set(0, 0.5);
    reqLbl.position.set(sx, 30);
    card.addChild(reqLbl);
    sx += reqLbl.width + 10;

    mission.requiredSpecialties.forEach((sp) => {
      const meta = SPECIALTY_META[sp];
      const pw = 66;
      const pBg = new PIXI.Graphics()
        .beginFill(meta.bg, 1)
        .lineStyle(1.4, meta.color, 0.85)
        .drawRoundedRect(sx, 16, pw, 28, 14)
        .endFill();
      const pTxt = makeText(meta.short, 15, meta.color, true);
      pTxt.anchor.set(0.5);
      pTxt.position.set(sx + pw / 2, 30);
      card.addChild(pBg, pTxt);
      sx += pw + 8;
    });

    // 2. 商单大标题（26px 深墨绿粗体）
    const titleTxt = makeText(mission.title, 26, 0x16332D, true);
    titleTxt.position.set(rx, 58);
    if (titleTxt.width > rw) titleTxt.scale.set(rw / titleTxt.width);
    card.addChild(titleTxt);

    // 3. 精炼 2 行剧情说明（16px 舒展易读）
    const descTxt = makeText(mission.desc, 16, 0x5C6E67);
    descTxt.style.wordWrap = true;
    descTxt.style.wordWrapWidth = rw;
    descTxt.style.breakWords = true;
    descTxt.style.lineHeight = 24;
    descTxt.position.set(rx, 98);
    card.addChild(descTxt);

    // 4. 底部清晰无框战利品 2×2 陈列（大图标 + 20px 粗体数字！）
    const estCash = Math.max(mission.minCash, baseSec * mission.cashSec) * syn.rushMult;
    const rewards: { icon: string; val: string; col: number }[] = [
      { icon: ICONS.coins, val: `+¥${formatMoney(estCash)}`, col: 0x9E601B },
      { icon: ICONS.currencyRose, val: `+${mission.roses} 玫瑰`, col: COLORS.roseDeep },
      { icon: ICONS.sideLab, val: `+${mission.inspiration} 灵感`, col: 0x266957 },
    ];
    if (mission.insiderTokens > 0) {
      rewards.push({ icon: ICONS.sideStock, val: `+${mission.insiderTokens} 研报`, col: 0x264B8A });
    }

    const rewBaseY = h - 98;
    const sepLine = new PIXI.Graphics()
      .beginFill(0xDFD0B5, 0.85)
      .drawRect(rx, rewBaseY - 12, rw, 1.5)
      .endFill();
    card.addChild(sepLine);

    const colW = Math.floor(rw / 2);
    rewards.forEach((rwItem, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const itemX = rx + col * colW;
      const itemY = rewBaseY + 14 + row * 42;
      const ic = makeStickerSprite(rwItem.icon, 32, 32, true);
      ic.position.set(itemX + 16, itemY);
      const vt = makeNumText(rwItem.val, 20, rwItem.col);
      vt.anchor.set(0, 0.5);
      vt.position.set(itemX + 38, itemY);
      if (vt.width > colW - 44) vt.scale.set((colW - 44) / vt.width);
      card.addChild(ic, vt);
    });

    this._content.addChild(card);
  }

  /** 4 槽外勤实景缩略快切栏（坐落于花房浅石露台正上方，一眼看全 4 笔商单状态） */
  private _buildMissionSlotStrip(x: number, y: number, fullW: number, h: number, now: number): void {
    const save = GameState.save;
    const gap = 10;
    const slotW = Math.floor((fullW - gap * 3) / 4);

    for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
      const act = activeDispatchInSlot(save, slotIdx);
      const missionId = act ? act.missionId : (save.dispatchBoard[slotIdx] ?? 'dp_osmanthus_pick');
      const mission = getMissionOrFallback(missionId);
      const done = Boolean(act && now >= act.endAt);
      const on = slotIdx === this._selectedSlot;

      const tile = new PIXI.Container();
      tile.position.set(x + slotIdx * (slotW + gap), y + (on ? -6 : 0));

      const sh = new PIXI.Graphics()
        .beginFill(0x132E27, on ? 0.28 : 0.12)
        .drawRoundedRect(0, 4, slotW, h, 18)
        .endFill();
      const mask = new PIXI.Graphics()
        .beginFill(0xFFFFFF, 1)
        .drawRoundedRect(0, 0, slotW, h, 18)
        .endFill();
      const bg = new PIXI.Graphics()
        .beginFill(0x1E4239, 1)
        .drawRoundedRect(0, 0, slotW, h, 18)
        .endFill();
      const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      sp.mask = mask;
      if (!on) sp.alpha = 0.85;
      const p = dispatchScenePath(mission.id);
      const fit = (): void => {
        if (sp.destroyed) return;
        const tex = gameTexture(p);
        if (!isTextureReady(tex)) return;
        sp.texture = tex;
        applyFit(sp, fitCover(tex.width, tex.height, slotW, h));
      };
      if (isTextureReady(gameTexture(p))) fit();
      else whenTextureReady(p, fit);

      const scrim = new PIXI.Sprite(getEmeraldPhotoScrim());
      scrim.width = slotW;
      scrim.height = Math.round(h * 0.72);
      scrim.y = h - scrim.height;
      scrim.mask = mask;

      const rim = new PIXI.Graphics()
        .lineStyle(on ? 3.2 : 1.5, on ? 0xF5D27A : done ? COLORS.rose : 0xD2C3A5, 1)
        .drawRoundedRect(0, 0, slotW, h, 18);

      tile.addChild(sh, mask, bg, sp, scrim, rim);

      // 左上星级
      const starTxt = makeText('★'.repeat(mission.stars), 13, 0xFFE182, true);
      starTxt.style.dropShadow = true;
      starTxt.style.dropShadowColor = 0x0B1E1A;
      starTxt.style.dropShadowBlur = 3;
      starTxt.style.dropShadowDistance = 1;
      starTxt.position.set(10, 8);
      tile.addChild(starTxt);

      // 右上状态角标
      if (done) {
        const b = new PIXI.Graphics().beginFill(COLORS.rose, 1).drawRoundedRect(slotW - 56, 7, 48, 22, 11).endFill();
        const bt = makeText('领奖', 13, 0xFFFFFF, true);
        bt.anchor.set(0.5);
        bt.position.set(slotW - 32, 18);
        tile.addChild(b, bt);
      } else if (act) {
        const b = new PIXI.Graphics().beginFill(0x288C68, 0.95).drawRoundedRect(slotW - 56, 7, 48, 22, 11).endFill();
        const bt = makeText('执行', 13, 0xFFFFFF, true);
        bt.anchor.set(0.5);
        bt.position.set(slotW - 32, 18);
        tile.addChild(b, bt);
      }

      // 底部清晰商单短名或倒计时
      const bottomStr = done
        ? '✦ 凯旋开箱'
        : act
          ? `余 ${formatDuration(Math.max(0, (act.endAt - now) / 1000))}`
          : mission.title;
      const bTxt = makeText(bottomStr, 15, done ? 0xFFB8A8 : 0xFFFDF8, true);
      bTxt.anchor.set(0.5, 1);
      bTxt.position.set(slotW / 2, h - 10);
      if (bTxt.width > slotW - 20) bTxt.scale.set((slotW - 20) / bTxt.width);
      tile.addChild(bTxt);
      if (act && !done) {
        this._slotTimeLabels.set(slotIdx, bTxt);
      }

      tile.hitArea = new PIXI.Rectangle(0, 0, slotW, h);
      tile.eventMode = 'static';
      tile.cursor = 'pointer';
      tile.on('pointertap', () => {
        if (this._selectedSlot === slotIdx) return;
        AudioManager.play('ui_click');
        this._selectedSlot = slotIdx;
        this.rebuild();
      });
      this._content.addChild(tile);
    }
  }

  /** 下半屏深祖母绿绒指挥柜：精绘 2D 高定竖版半身大立绘卡 + 大号星级姓名 + 22px 暴击率 + v16 立体出击大钮 */
  private _buildEmeraldCommandCabinet(
    cabinetTop: number,
    bottom: number,
    mission: DispatchMissionDef,
    active: ReturnType<typeof activeDispatchInSlot>,
    done: boolean,
  ): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const now = Date.now();
    const teamIds = active ? [...active.staffIds] : this._resolveDraftTeam(this._selectedSlot, mission);
    const greatPct = teamIds.length > 0 ? Math.round(calcDispatchGreatChance(save, mission, teamIds) * 100) : 0;

    // 1. 指挥柜顶栏（左标题 + 右 22px 暴击大数字）
    const headY = cabinetTop + 34;
    const hTitle = makeText(active ? '外勤小队' : '精英编队', 25, 0xFFF6DF, true);
    hTitle.anchor.set(0, 0.5);
    hTitle.position.set(28, headY);
    this._content.addChild(hTitle);

    if (!active) {
      const hHint = makeText('点卡牌换人', 16, 0x9BC7BA, true);
      hHint.anchor.set(0, 0.5);
      hHint.position.set(28 + hTitle.width + 12, headY + 1);
      this._content.addChild(hHint);
    }

    const critCol = greatPct >= 95 ? 0xFFE07D : greatPct >= 60 ? 0x7FF0AC : 0xD5E6DF;
    const critTxt = makeText(
      teamIds.length > 0 ? `✦ 大成功暴击 ${greatPct}%` : '请点下方空位选人',
      22,
      critCol,
      true,
    );
    critTxt.anchor.set(1, 0.5);
    critTxt.position.set(W - 28, headY);
    this._content.addChild(critTxt);

    // 2. 饱满舒展的 1~3 张高定竖版帅哥半身立绘卡（完整撑满翡翠绒展台，彻底消灭小圆框与大面积留白！）
    const stageTop = cabinetTop + 60;
    const stageBottom = bottom - 96;
    const stageH = Math.max(264, stageBottom - stageTop);
    const cardH = Math.min(340, Math.max(266, stageH - 12));
    const slotCount = mission.slots;
    const gap = slotCount === 3 ? 14 : 22;
    const cardW = slotCount === 3
      ? Math.min(226, Math.floor((W - 24 * 2 - gap * 2) / 3))
      : slotCount === 2
        ? Math.min(246, Math.round(cardH * 0.73))
        : Math.min(262, Math.round(cardH * 0.75));
    const totalRowW = slotCount * cardW + (slotCount - 1) * gap;
    const startX = Math.round((W - totalRowW) / 2);
    const cardTopY = stageTop + Math.round((stageH - cardH) / 2);

    for (let sPos = 0; sPos < slotCount; sPos++) {
      const staffId = teamIds[sPos] ?? null;
      const cardX = startX + sPos * (cardW + gap);
      const slotCard = this._buildStaffPortraitCard(cardW, cardH, staffId, mission);
      slotCard.position.set(cardX + cardW / 2, cardTopY + cardH / 2);

      if (!active) {
        slotCard.hitArea = new PIXI.Rectangle(-cardW / 2, -cardH / 2, cardW, cardH);
        slotCard.eventMode = 'static';
        slotCard.cursor = 'pointer';
        slotCard.on('pointerdown', () => {
          TweenManager.cancelTarget(slotCard.scale);
          slotCard.scale.set(0.96);
        });
        const up = (): void => {
          TweenManager.to({ target: slotCard.scale, props: { x: 1, y: 1 }, duration: 0.14, ease: Ease.easeOutBack });
        };
        slotCard.on('pointerup', up);
        slotCard.on('pointerupoutside', up);
        slotCard.on('pointertap', () => {
          const anyHired = STAFF.some((s) => (save.staff[s.id] ?? 0) > 0);
          if (!anyHired) {
            ToastManager.show('先去底部「店员」录用帅哥精英即可编队派遣！');
            return;
          }
          AudioManager.play('ui_click');
          StaffPickerModal.pickTeamForMission(mission, teamIds, sPos, (picked) => {
            this._customMissionIds.set(this._selectedSlot, mission.id);
            this._customTeams.set(this._selectedSlot, picked);
            this.rebuild();
          });
        });
      }
      this._content.addChild(slotCard);
    }

    // 3. 底部唯一核心主操作（v16 3D 琉璃大钮 或 宽幅翡翠进度条）
    const ctaY = bottom - 48;
    if (active) {
      if (done) {
        const claimBtn = this._makeV16CtaButton(584, 78, 'amber', '✦ 凯旋开箱领奖', true, () => {
          this._claimSingleSlot(this._selectedSlot, mission, active.staffIds[0] ?? null);
        });
        claimBtn.position.set(W / 2, ctaY);
        this._content.addChild(claimBtn);
      } else {
        const totalDur = Math.max(1, (active.endAt - active.startAt) / 1000);
        const leftSec = Math.max(0, (active.endAt - now) / 1000);
        const barW = 584;
        const barH = 48;
        const bar = new ProgressBar(barW, barH, 0x39B982, 0x0E2822, 0.96);
        bar.progress = 1 - leftSec / totalDur;
        bar.position.set((W - barW) / 2, ctaY - 34);
        const barLbl = makeDisplayText(
          `外勤执行中 · 剩余 ${formatDuration(leftSec)}`,
          21,
          0xFFFFFF,
          0x123C2C,
          3.2,
        );
        barLbl.anchor.set(0.5);
        barLbl.position.set(W / 2, ctaY - 10);
        const subHint = makeText('门店挂机产出照常生效 · 可切回主舞台继续经营', 16, 0x9BC7BA, true);
        subHint.anchor.set(0.5);
        subHint.position.set(W / 2, ctaY + 30);

        this._liveProgressBar = bar;
        this._liveProgressLbl = barLbl;
        this._content.addChild(bar, barLbl, subHint);
      }
    } else {
      const canSend = teamIds.length > 0;
      const sendBtn = this._makeV16CtaButton(
        584,
        78,
        canSend ? 'gold' : 'disabled',
        canSend ? `✦ 派遣出击 · 耗时 ${formatDuration(mission.durationSec)}` : '暂无空闲精英店员',
        canSend,
        () => {
          if (!canSend) {
            ToastManager.show('请先录用更多店员或等待外勤队伍归来！');
            return;
          }
          if (GameState.startDispatch(this._selectedSlot, mission.id, teamIds)) {
            this._customTeams.delete(this._selectedSlot);
            this._customMissionIds.delete(this._selectedSlot);
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 小队已出发执行「${mission.title}」！`, 'success');
          }
        },
      );
      sendBtn.position.set(W / 2, ctaY);
      this._content.addChild(sendBtn);
      TutorialManager.registerTarget('dispatch.first_send_btn', sendBtn);
    }
  }

  /** 构建高定 2D 竖版帅哥立绘编队卡（中心锚点，支持按压回弹；匹配/常规/空位三态专属精绘卡框） */
  private _buildStaffPortraitCard(
    cardW: number,
    cardH: number,
    staffId: StaffId | null,
    mission: DispatchMissionDef,
  ): PIXI.Container {
    const save = GameState.save;
    const card = new PIXI.Container();
    const ox = -cardW / 2;
    const oy = -cardH / 2;

    // 底部柔和落地阴影
    const shadow = new PIXI.Graphics()
      .beginFill(0x051410, 0.36)
      .drawRoundedRect(ox + 2, oy + 7, cardW - 4, cardH, 20)
      .endFill();
    card.addChild(shadow);

    const matched = Boolean(staffId && mission.requiredSpecialties.includes(staffById(staffId).specialty));
    const framePath = !staffId
      ? DISPATCH_UI_ASSETS.cardEmpty
      : matched
        ? DISPATCH_UI_ASSETS.cardMatched
        : DISPATCH_UI_ASSETS.cardIdle;

    // 纹理加载前兜底底板（避免首帧闪烁）
    const fallbackBg = new PIXI.Graphics()
      .lineStyle(2.0, matched ? 0xF0C97A : 0xCBB489, 0.95)
      .beginFill(staffId ? 0xFBF6EB : 0x163D33, 1)
      .drawRoundedRect(ox, oy, cardW, cardH, 18)
      .endFill();
    card.addChild(fallbackBg);

    const frameSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyFrame = (): void => {
      if (frameSp.destroyed) return;
      const tex = gameTexture(framePath);
      if (!isTextureReady(tex)) return;
      frameSp.texture = tex;
      frameSp.position.set(ox, oy);
      frameSp.width = cardW;
      frameSp.height = cardH;
      fallbackBg.visible = false;
    };
    applyFrame();
    whenTextureReady(framePath, applyFrame);
    card.addChild(frameSp);

    if (staffId) {
      const stDef = staffById(staffId);
      const stLv = save.staff[staffId] ?? 1;
      const stars = Math.max(1, staffStar(stLv));
      const spMeta = SPECIALTY_META[stDef.specialty];

      // 上半 67.2% 精绘水彩窗：严丝合缝裁入帅哥胸像大立绘（头肩完整、面容零遮挡！）
      const padX = Math.round(cardW * 0.068);
      const padTop = Math.round(cardH * 0.046);
      const dividerY = oy + Math.round(cardH * 0.672);
      const portW = cardW - padX * 2;
      const portH = dividerY - (oy + padTop) - 2;

      const portMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF, 1)
        .drawRoundedRect(ox + padX, oy + padTop, portW, portH, 10)
        .endFill();
      const figSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      figSp.mask = portMask;
      const fPath = staffFigurePath(staffId);
      const fitFig = (): void => {
        if (figSp.destroyed) return;
        const tex = gameTexture(fPath);
        if (!isTextureReady(tex)) return;
        figSp.texture = tex;
        // 统一按全身高度比例裁取头肩胸像，确保相邻帅哥脸部比例协调饱满
        const sc = (portH * 2.32) / tex.height;
        figSp.scale.set(sc);
        figSp.anchor.set(0.5, 0);
        figSp.position.set(0, oy + padTop + 5);
      };
      if (isTextureReady(gameTexture(fPath))) fitFig();
      else whenTextureReady(fPath, fitFig);
      card.addChild(portMask, figSp);

      // 骑跨于肖像窗与铭牌金线之间的精致专长丝缎徽章（绝不遮挡帅哥脸部，字号饱满清晰！）
      const badgeStr = matched ? `✦ ${spMeta.short}契合` : `${spMeta.short}专长`;
      const bw = Math.min(cardW - 34, matched ? 132 : 98);
      const bh = 28;
      const bY = dividerY - bh / 2 - 2;
      const bBg = new PIXI.Graphics()
        .beginFill(0x0B241D, 0.28)
        .drawRoundedRect(-bw / 2, bY + 2, bw, bh, bh / 2)
        .endFill()
        .lineStyle(1.6, matched ? 0xFFF3CE : 0xDFC082, 0.96)
        .beginFill(matched ? 0xC97D19 : 0x1D5446, 0.98)
        .drawRoundedRect(-bw / 2, bY, bw, bh, bh / 2)
        .endFill();
      const bTxt = makeText(badgeStr, 15, matched ? 0xFFFFFF : 0xF7EDCF, true);
      bTxt.anchor.set(0.5);
      bTxt.position.set(0, bY + bh / 2);
      card.addChild(bBg, bTxt);

      // 下半 32.8% 暖瓷铭牌带：25px 深墨绿粗体姓名 + 22px 立体鎏金五角星！
      const bandTop = dividerY + 14;
      const bandH = oy + cardH - 10 - bandTop;
      const nmTxt = makeText(stDef.name, 25, 0x16332D, true);
      nmTxt.anchor.set(0.5);
      nmTxt.position.set(0, bandTop + Math.round(bandH * 0.28));
      if (nmTxt.width > cardW - 36) nmTxt.scale.set((cardW - 36) / nmTxt.width);
      card.addChild(nmTxt);

      const starR = stars >= 5 ? 9.5 : 11;
      const starGap = stars >= 5 ? 4 : 6;
      const starsG = drawStars(new PIXI.Graphics(), stars, stars, starR, starGap);
      const spanW = (stars - 1) * (starR * 2 + starGap);
      starsG.position.set(-spanW / 2, bandTop + Math.round(bandH * 0.72));
      card.addChild(starsG);
    } else {
      // 空缺贵宾席位：居中鎏金「+」徽章 + 22px 香槟金「选派精英」
      const medY = oy + Math.round(cardH * 0.42);
      const med = new PIXI.Graphics()
        .beginFill(0x225A4C, 0.65)
        .drawCircle(0, medY, 44)
        .endFill()
        .lineStyle(2.2, 0xE7C67E, 0.94)
        .drawCircle(0, medY, 38)
        .lineStyle(1.0, 0xFFF2C8, 0.48)
        .drawCircle(0, medY, 32);
      const plus = makeText('+', 46, 0xFFE6A3, true);
      plus.anchor.set(0.5);
      plus.position.set(0, medY - 2);

      const pickTitle = makeText('选派精英', 22, 0xFFF5DC, true);
      pickTitle.anchor.set(0.5);
      pickTitle.position.set(0, oy + Math.round(cardH * 0.72));

      const pickSub = makeText('点击空位编队', 16, 0x9BC7BA, true);
      pickSub.anchor.set(0.5);
      pickSub.position.set(0, oy + Math.round(cardH * 0.84));
      card.addChild(med, plus, pickTitle, pickSub);
    }

    return card;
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
      ? makeText(label, 23, 0x7E746B, true)
      : makeDisplayText(label, 25, 0xFFFFFF, skin === 'amber' ? 0x7E2D1D : 0x7A480B, 3.6);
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

  private _resolveDraftTeam(slotIdx: number, mission: DispatchMissionDef): StaffId[] {
    const save = GameState.save;
    if (this._customMissionIds.get(slotIdx) === mission.id && this._customTeams.has(slotIdx)) {
      const custom = (this._customTeams.get(slotIdx) ?? []).filter(
        (id) => (save.staff[id] ?? 0) > 0 && !isStaffOnDispatch(save, id),
      );
      if (custom.length > 0) return custom.slice(0, mission.slots);
    }
    return recommendDispatchTeam(save, mission);
  }

  private _claimSingleSlot(slotIdx: number, mission: DispatchMissionDef, leadStaffId: StaffId | null): void {
    const got = GameState.claimDispatch(slotIdx);
    if (!got) return;
    Platform.vibrateShort('medium');
    AudioManager.play(got.greatSuccess ? 'level_up' : 'item_reveal');
    this._showLootModal({
      title: mission.title,
      missionId: mission.id,
      leadStaffId,
      greatSuccess: got.greatSuccess,
      cash: got.cash,
      roses: got.roses,
      inspiration: got.inspiration,
      insiderTokens: got.insiderTokens,
    });
  }

  private _claimAllDone(slotIndices: number[]): void {
    const save = GameState.save;
    let totalCash = 0;
    let totalRoses = 0;
    let totalInsp = 0;
    let totalInsider = 0;
    let anyGreat = false;
    let firstMissionId = 'dp_osmanthus_pick';
    let firstLead: StaffId | null = null;
    let claimedCount = 0;

    for (const idx of slotIndices) {
      const act = activeDispatchInSlot(save, idx);
      if (!act) continue;
      if (claimedCount === 0) {
        firstMissionId = act.missionId;
        firstLead = act.staffIds[0] ?? null;
      }
      const got = GameState.claimDispatch(idx);
      if (!got) continue;
      claimedCount += 1;
      if (got.greatSuccess) anyGreat = true;
      totalCash += got.cash;
      totalRoses += got.roses;
      totalInsp += got.inspiration;
      totalInsider += got.insiderTokens;
    }

    if (claimedCount <= 0) return;
    Platform.vibrateShort('medium');
    AudioManager.play(anyGreat ? 'level_up' : 'item_reveal');
    this._showLootModal({
      title: claimedCount > 1 ? `全队凯旋 · 连收 ${claimedCount} 单战果` : getMissionOrFallback(firstMissionId).title,
      missionId: firstMissionId,
      leadStaffId: firstLead,
      greatSuccess: anyGreat,
      cash: totalCash,
      roses: totalRoses,
      inspiration: totalInsp,
      insiderTokens: totalInsider,
    });
  }

  /** 外勤凯旋开箱战报弹窗 */
  private _showLootModal(loot: LootSummary): void {
    if (this._lootModal) {
      this._lootModal.destroy({ children: true });
      this._lootModal = null;
    }

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const modal = new PIXI.Container();
    modal.zIndex = 98;

    const dim = new PIXI.Graphics()
      .beginFill(0x0A1C17, 0.68)
      .drawRect(0, 0, W, H)
      .endFill();
    dim.eventMode = 'static';
    modal.addChild(dim);

    const cw = 640;
    const ch = 646;
    const card = new PIXI.Container();
    card.position.set(W / 2, H / 2);
    card.pivot.set(cw / 2, ch / 2);
    card.eventMode = 'static';
    modal.addChild(card);

    card.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cw, ch, 30, {
      fill: 0xFFFDF8,
      borderColor: loot.greatSuccess ? COLORS.rose : 0xDFB870,
      borderWidth: 2.8,
    }));

    const bannerX = 22;
    const bannerY = 22;
    const bannerW = cw - 44;
    const bannerH = 240;
    const bFallback = new PIXI.Graphics()
      .beginFill(0x1B3E35, 1)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
      .endFill();
    const bMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
      .endFill();
    const bSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    bSp.mask = bMask;
    const sPath = dispatchScenePath(loot.missionId);
    const fitB = (): void => {
      if (bSp.destroyed) return;
      const tex = gameTexture(sPath);
      if (!isTextureReady(tex)) return;
      bSp.texture = tex;
      const fit = fitCover(tex.width, tex.height, bannerW, bannerH);
      applyFit(bSp, { ...fit, x: bannerX + fit.x, y: bannerY + fit.y });
    };
    if (isTextureReady(gameTexture(sPath))) fitB();
    else whenTextureReady(sPath, fitB);

    const bScrim = new PIXI.Sprite(getEmeraldPhotoScrim());
    bScrim.position.set(bannerX, bannerY + bannerH - 130);
    bScrim.width = bannerW;
    bScrim.height = 130;
    bScrim.mask = bMask;
    card.addChild(bFallback, bMask, bSp, bScrim);

    if (loot.leadStaffId) {
      const figMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF, 1)
        .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
        .endFill();
      const fig = new PIXI.Sprite(PIXI.Texture.EMPTY);
      fig.anchor.set(0.5, 0);
      fig.position.set(cw / 2, bannerY + 8);
      fig.mask = figMask;
      showFigure(fig, staffFigurePath(loot.leadStaffId), 260, 420);
      card.addChild(figMask, fig);
    }

    const bRim = new PIXI.Graphics()
      .lineStyle(2.0, loot.greatSuccess ? COLORS.rose : 0xDFB870, 0.95)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22);
    drawDiamondStar(bRim, bannerX + 34, bannerY + 34, 8, 0xFFE382, 0.96);
    drawDiamondStar(bRim, bannerX + bannerW - 34, bannerY + 40, 7, 0xFFE382, 0.92);
    card.addChild(bRim);

    const ribbonW = 376;
    const ribbon = new PIXI.Graphics()
      .lineStyle(1.8, 0xFFF7E2, 1)
      .beginFill(loot.greatSuccess ? COLORS.rose : 0x206853, 1)
      .drawRoundedRect((cw - ribbonW) / 2, bannerY + bannerH - 22, ribbonW, 44, 22)
      .endFill();
    const ribStr = loot.greatSuccess ? '✦ 2.3倍大成功暴击 · 满载而归 ✦' : '✦ 外勤圆满凯旋 · 战利品到账 ✦';
    const ribTxt = makeDisplayText(ribStr, 19, 0xFFFFFF, loot.greatSuccess ? 0x8C2E24 : 0x0E3A2D, 2.8);
    ribTxt.anchor.set(0.5);
    ribTxt.position.set(cw / 2, bannerY + bannerH);
    card.addChild(ribbon, ribTxt);

    const titleTxt = makeText(loot.title, 26, 0x16332D, true);
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(cw / 2, 308);
    if (titleTxt.width > cw - 60) titleTxt.scale.set((cw - 60) / titleTxt.width);
    card.addChild(titleTxt);

    const items: { icon: string; name: string; val: string }[] = [
      { icon: ICONS.coins, name: '营业现金', val: `+¥${formatMoney(loot.cash)}` },
      { icon: ICONS.currencyRose, name: '心动玫瑰', val: `+${loot.roses}` },
      { icon: ICONS.sideLab, name: '研发灵感', val: `+${loot.inspiration}` },
    ];
    if (loot.insiderTokens > 0) {
      items.push({ icon: ICONS.sideStock, name: '内幕研报', val: `+${loot.insiderTokens}` });
    }

    const boxGap = 14;
    const boxW = Math.min(168, Math.floor((cw - 56 - boxGap * (items.length - 1)) / items.length));
    const boxH = 166;
    const totalBoxesW = items.length * boxW + (items.length - 1) * boxGap;
    const startX = Math.round((cw - totalBoxesW) / 2);
    const boxY = 346;

    items.forEach((it, idx) => {
      const bx = startX + idx * (boxW + boxGap);
      const cell = new PIXI.Container();
      cell.position.set(bx, boxY);
      cell.addChild(
        new PIXI.Graphics()
          .beginFill(0xF2F7F4, 0.96)
          .lineStyle(1.4, 0xCBDCD4, 1)
          .drawRoundedRect(0, 0, boxW, boxH, 22)
          .endFill(),
      );
      const ic = makeStickerSprite(it.icon, 64, 64, true);
      ic.position.set(boxW / 2, 56);
      const vNode = makeNumText(it.val, 22, COLORS.roseDeep);
      vNode.anchor.set(0.5);
      vNode.position.set(boxW / 2, 114);
      if (vNode.width > boxW - 16) vNode.scale.set((boxW - 16) / vNode.width);
      const nNode = makeText(it.name, 16, 0x3D5750, true);
      nNode.anchor.set(0.5);
      nNode.position.set(boxW / 2, 144);
      cell.addChild(ic, vNode, nNode);
      card.addChild(cell);
    });

    const closeLoot = (): void => {
      if (!this._lootModal) return;
      const target = this._lootModal;
      this._lootModal = null;
      AudioManager.play('ui_close');
      TweenManager.to({
        target,
        props: { alpha: 0 },
        duration: 0.14,
        ease: Ease.easeInQuad,
        onComplete: () => target.destroy({ children: true }),
      });
    };

    dim.on('pointertap', closeLoot);
    const okBtn = this._makeV16CtaButton(340, 68, 'amber', '✦ 收入囊中', true, closeLoot);
    okBtn.position.set(cw / 2, ch - 52);
    card.addChild(okBtn);

    OverlayManager.container.addChild(modal);
    OverlayManager.bringToFront();
    this._lootModal = modal;

    card.scale.set(0.88);
    modal.alpha = 0;
    TweenManager.to({ target: modal, props: { alpha: 1 }, duration: 0.16, ease: Ease.easeOutQuad });
    TweenManager.to({ target: card.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });
  }
}
