import * as PIXI from 'pixi.js';
import type { Scene } from '@/core/SceneManager';
import { Game } from '@/core/Game';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { COLORS, makeText } from '@/ui/theme';
import { applyFit, fitCover, gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

const LOADING_BG = 'boot/loading.jpg';
const BAR_W = 500;
const BAR_H = 12;
const NOTICE_H = 74;

/** 国家新闻出版署《健康游戏忠告》，双行紧凑排版保留完整原文，避免大黑块遮挡主视觉人物。 */
const NOTICE_PAIR_LINES = [
  '抵制不良游戏，拒绝盗版游戏。　注意自我保护，谨防受骗上当。',
  '适度游戏益脑，沉迷游戏伤身。　合理安排时间，享受健康生活。',
] as const;

/**
 * 首屏奢华大女主启动页：
 * - `boot/loading.jpg` 全屏铺满（含高定鎏金星钻标题《翻盘女王》与大女主+众男主环绕主视觉）；
 * - 底部采用柔滑午夜丝绒多层渐变暗角（零生硬黑框切割），配流光香槟金胶囊进度条与呼吸四角星芒游标。
 */
export class LoadingScene implements Scene {
  readonly name = 'loading';
  readonly container = new PIXI.Container();

  private readonly _bg = new PIXI.Graphics();
  private readonly _photo = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _vignette = new PIXI.Graphics();

  private readonly _fallbackWrap = new PIXI.Container();
  private readonly _fallbackOrnament = new PIXI.Graphics();
  private readonly _fallbackTitle = makeText('翻盘女王', 68, COLORS.champagne, true);
  private readonly _fallbackSub = makeText('逆 袭 登 顶  ·  万 千 星 光 皆 归 你', 20, 0xE6CFA0, false);

  private readonly _barWrap = new PIXI.Container();
  private readonly _barTrack = new PIXI.Graphics();
  private readonly _barFill = new PIXI.Graphics();
  private readonly _starTip = new PIXI.Graphics();
  private readonly _tip = makeText('正在点亮晚星帝国… 0%', 21, 0xF9E6BC, true);

  private readonly _notice = new PIXI.Container();
  private readonly _noticeRule = new PIXI.Graphics();
  private readonly _noticeLines = NOTICE_PAIR_LINES.map((line) => makeText(line, 16, 0xC9C0B0));

  private _progress = 0;
  private _pulseTime = 0;

  constructor() {
    this._fallbackTitle.anchor.set(0.5);
    this._fallbackTitle.style.letterSpacing = 8;
    this._fallbackTitle.style.dropShadow = true;
    this._fallbackTitle.style.dropShadowColor = 0x050712;
    this._fallbackTitle.style.dropShadowBlur = 14;
    this._fallbackTitle.style.dropShadowDistance = 3;
    this._fallbackTitle.style.dropShadowAlpha = 0.9;

    this._fallbackSub.anchor.set(0.5);
    this._fallbackSub.style.letterSpacing = 3;
    this._fallbackSub.style.dropShadow = true;
    this._fallbackSub.style.dropShadowColor = 0x050712;
    this._fallbackSub.style.dropShadowBlur = 8;
    this._fallbackSub.style.dropShadowDistance = 1;
    this._fallbackSub.style.dropShadowAlpha = 0.85;
    this._fallbackWrap.addChild(this._fallbackOrnament, this._fallbackTitle, this._fallbackSub);

    this._tip.anchor.set(0.5);
    this._tip.style.letterSpacing = 1.5;
    this._tip.style.dropShadow = true;
    this._tip.style.dropShadowColor = 0x050712;
    this._tip.style.dropShadowBlur = 8;
    this._tip.style.dropShadowDistance = 1.5;
    this._tip.style.dropShadowAlpha = 0.95;

    this._drawTrackAndTip();
    this._barWrap.addChild(this._barTrack, this._barFill, this._starTip);

    for (const line of this._noticeLines) {
      line.anchor.set(0.5, 0);
      line.alpha = 0.78;
      line.style.dropShadow = true;
      line.style.dropShadowColor = 0x04060E;
      line.style.dropShadowBlur = 4;
      line.style.dropShadowDistance = 1;
      line.style.dropShadowAlpha = 0.9;
    }
    this._notice.addChild(this._noticeRule, ...this._noticeLines);

    this._photo.texture = gameTexture(LOADING_BG);
    whenTextureReady(LOADING_BG, () => {
      this._fallbackWrap.visible = false;
      this.relayout();
    });

    this.container.addChild(
      this._bg,
      this._photo,
      this._vignette,
      this._fallbackWrap,
      this._tip,
      this._barWrap,
      this._notice,
    );
    this._redrawProgressFill();
  }

  private _drawTrackAndTip(): void {
    this._barTrack.clear();
    // 外层柔金微光底座
    this._barTrack.beginFill(0x070A16, 0.72)
      .lineStyle(1.4, 0xE5C17B, 0.68)
      .drawRoundedRect(0, 0, BAR_W, BAR_H, BAR_H / 2)
      .endFill();
    // 左右两端精致星芒锚点
    drawDiamondStar(this._barTrack, -16, BAR_H / 2, 6.5, 0xF3D48B, 0.85);
    drawDiamondStar(this._barTrack, BAR_W + 16, BAR_H / 2, 6.5, 0xF3D48B, 0.85);

    this._starTip.clear();
    this._starTip.beginFill(0xFFE9AD, 0.28).drawCircle(0, 0, 14).endFill();
    drawDiamondStar(this._starTip, 0, 0, 10.5, 0xFFF8E3, 1);
    drawDiamondStar(this._starTip, 0, 0, 6, 0xF5C869, 0.95);
  }

  private _redrawProgressFill(): void {
    const v = Math.max(0, Math.min(1, this._progress));
    this._barFill.clear();
    if (v <= 0.005) {
      this._starTip.position.set(BAR_H / 2, BAR_H / 2);
      this._starTip.alpha = 0.65;
      return;
    }
    const w = Math.max(BAR_H, BAR_W * v);
    // 外晕柔金光晕
    this._barFill.beginFill(0xE8B454, 0.26)
      .drawRoundedRect(-2, -2, w + 4, BAR_H + 4, (BAR_H + 4) / 2)
      .endFill();
    // 香槟鎏金主进度条
    this._barFill.lineStyle(1, 0xFFF3CE, 0.85)
      .beginFill(0xEEC674, 0.98)
      .drawRoundedRect(0, 0, w, BAR_H, BAR_H / 2)
      .endFill();
    // 顶部丝缎高光条
    if (w > BAR_H * 1.3) {
      this._barFill.lineStyle(0)
        .beginFill(0xFFFDF5, 0.68)
        .drawRoundedRect(4, 1.8, w - 8, 3.6, 1.8)
        .endFill();
    }
    this._starTip.position.set(w, BAR_H / 2);
  }

  onEnter(): void {
    this.relayout();
  }

  update(dt: number): void {
    this._pulseTime += dt * 0.06;
    const s = 1 + Math.sin(this._pulseTime) * 0.14;
    this._starTip.scale.set(s);
    this._starTip.alpha = 0.82 + Math.sin(this._pulseTime) * 0.18;
  }

  relayout(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    // 兜底午夜星蓝底色（彻底修复旧版 COLORS.glass 白底闪屏）
    this._bg.clear().beginFill(0x090D1D).drawRect(0, 0, W, H).endFill();

    const ready = isTextureReady(this._photo.texture);
    this._photo.visible = ready;
    this._fallbackWrap.visible = !ready;
    if (ready) {
      applyFit(this._photo, fitCover(this._photo.texture.width, this._photo.texture.height, W, H));
    }

    // 兜底标题组（首帧图片解码前展示）
    const titleY = Math.max(Game.safeTop + 110, H * 0.16);
    this._fallbackTitle.position.set(W / 2, titleY);
    this._fallbackSub.position.set(W / 2, titleY + 54);
    this._fallbackOrnament.clear();
    this._fallbackOrnament.lineStyle(1.2, 0xE5C17B, 0.65)
      .moveTo(W / 2 - 210, titleY)
      .lineTo(W / 2 - 168, titleY)
      .moveTo(W / 2 + 168, titleY)
      .lineTo(W / 2 + 210, titleY);
    drawDiamondStar(this._fallbackOrnament, W / 2, titleY - 52, 12, 0xF5D284, 0.95);

    // 底部多层平滑丝绒渐变暗角（仅轻覆底部大理石倒影区，完整露出左下星星酥推车与右下旗舰店橱窗）
    const fadeH = 205 + Game.safeBottom;
    const fadeTop = H - fadeH;
    const steps = 36;
    this._vignette.clear();
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const smooth = t * t * (3 - 2 * t);
      const bandAlpha = 0.86 * (smooth * smooth);
      const y0 = Math.round(fadeTop + (fadeH * i) / steps);
      const y1 = Math.round(fadeTop + (fadeH * (i + 1)) / steps);
      if (y1 > y0) {
        this._vignette.beginFill(0x060813, bandAlpha)
          .drawRect(0, y0, W, y1 - y0)
          .endFill();
      }
    }

    const noticeTop = H - Game.safeBottom - NOTICE_H;
    this._noticeRule.clear()
      .lineStyle(1, 0xE5C17B, 0.28)
      .moveTo(88, noticeTop)
      .lineTo(W - 88, noticeTop);
    drawDiamondStar(this._noticeRule, W / 2, noticeTop, 4.5, 0xE5C17B, 0.55);

    this._noticeLines[0].position.set(W / 2, noticeTop + 12);
    this._noticeLines[1].position.set(W / 2, noticeTop + 38);

    const barY = noticeTop - 36;
    this._barWrap.position.set((W - BAR_W) / 2, barY);
    this._tip.position.set(W / 2, barY - 24);
  }

  setProgress(p: number): void {
    this._progress = Math.max(0, Math.min(1, p));
    this._redrawProgressFill();
    this._tip.text = `正在点亮晚星帝国… ${Math.round(this._progress * 100)}%`;
  }
}
