/**
 * P0 商业级高对比度弹窗基类（`PopupModal`）：
 * - 深邃 68% 压黑背景遮罩 + 居中弹出弹跳动效 + 点击空白处即刻关闭 + 底部呼吸提示「点击空白区域关闭」；
 * - 支持挂载圣光旋转背景、顶标宝石金缎带与高光扫光按钮，彻底告别呆板纯文字 `showDialog`。
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { makeDisplayText, makeText } from './theme';

export interface PopupFrameOptions {
  width: number;
  height: number;
  title?: string;
  headerColor?: number;
  headerBorder?: number;
  cardFill?: number;
  cardBorder?: number;
  showSunburst?: boolean;
  darkBody?: boolean;
  /** 允许点击空白区域关闭（默认 true） */
  closeOnBackdrop?: boolean;
}

/** 宝石色板：高饱和商业游戏强对比度配色 */
export const JEWEL = {
  goldTop: 0xFFE469,
  goldMid: 0xFFB800,
  goldDeep: 0xE67E00,
  goldStroke: 0x6B2E00,

  rubyTop: 0xFF5C8A,
  rubyMid: 0xE91E63,
  rubyDeep: 0xA80F44,
  rubyStroke: 0x5A0622,

  emeraldTop: 0x52F28B,
  emeraldMid: 0x18C95B,
  emeraldDeep: 0x0B8A3B,
  emeraldStroke: 0x05471D,

  sapphireTop: 0x52B6FF,
  sapphireMid: 0x1E78FF,
  sapphireDeep: 0x1047B8,
  sapphireStroke: 0x071F5A,

  amethystTop: 0xC67DFF,
  amethystMid: 0x8A3FFC,
  amethystDeep: 0x5418B8,
  amethystStroke: 0x2A0966,

  panelDarkBg: 0x1E1532,
  panelDarkCard: 0x2B1E47,
  panelDarkBorder: 0xFFD060,
  panelLightBg: 0xFFFDF6,
  panelLightCard: 0xFFF3DC,
  panelLightBorder: 0xF5B942,
} as const;

/** 高饱和宝石立体胶囊按钮（自带内高光、底厚立体边、粗描边文字 + 可选斜向高光扫光） */
export function makeJewelButton(opts: {
  width: number;
  height: number;
  label: string;
  sub?: string;
  palette: 'gold' | 'ruby' | 'emerald' | 'sapphire' | 'amethyst' | 'muted';
  fontSize?: number;
  shimmer?: boolean;
  onTap: () => void;
}): PIXI.Container & { setLabel: (txt: string, sub?: string) => void } {
  const { width: w, height: h, palette, fontSize = 26, shimmer = false, onTap } = opts;
  const wrap = new PIXI.Container() as PIXI.Container & { setLabel: (txt: string, sub?: string) => void };

  const palMap = {
    gold:     { top: JEWEL.goldTop,     mid: JEWEL.goldMid,     deep: JEWEL.goldDeep,     stroke: JEWEL.goldStroke,     txt: 0xFFFFFF },
    ruby:     { top: JEWEL.rubyTop,     mid: JEWEL.rubyMid,     deep: JEWEL.rubyDeep,     stroke: JEWEL.rubyStroke,     txt: 0xFFFFFF },
    emerald:  { top: JEWEL.emeraldTop,  mid: JEWEL.emeraldMid,  deep: JEWEL.emeraldDeep,  stroke: JEWEL.emeraldStroke,  txt: 0xFFFFFF },
    sapphire: { top: JEWEL.sapphireTop, mid: JEWEL.sapphireMid, deep: JEWEL.sapphireDeep, stroke: JEWEL.sapphireStroke, txt: 0xFFFFFF },
    amethyst: { top: JEWEL.amethystTop, mid: JEWEL.amethystMid, deep: JEWEL.amethystDeep, stroke: JEWEL.amethystStroke, txt: 0xFFFFFF },
    muted:    { top: 0xD9D2C8,          mid: 0xBFB6AA,          deep: 0x998F82,           stroke: 0x574E45,             txt: 0xFFFFFF },
  }[palette];

  const r = Math.min(h / 2, 26);
  const bg = new PIXI.Graphics();
  // 外阴影 + 3D 立体底边
  bg.beginFill(0x000000, 0.28).drawRoundedRect(-w / 2, -h / 2 + 7, w, h, r).endFill();
  bg.beginFill(palMap.deep, 1).drawRoundedRect(-w / 2, -h / 2 + 4, w, h, r).endFill();
  // 主体宝石面 + 顶部高光弧面
  bg.lineStyle(2.6, 0xFFF7D6, 0.92)
    .beginFill(palMap.mid, 1)
    .drawRoundedRect(-w / 2, -h / 2, w, h - 3, r)
    .endFill();
  bg.lineStyle(0)
    .beginFill(palMap.top, 0.52)
    .drawRoundedRect(-w / 2 + 5, -h / 2 + 4, w - 10, (h - 8) * 0.48, Math.max(8, r - 4))
    .endFill();
  wrap.addChild(bg);

  // 可选斜向流动高光扫光（Shimmer）
  if (shimmer && palette !== 'muted') {
    const mask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(-w / 2, -h / 2, w, h - 3, r).endFill();
    const beam = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 0.42)
      .drawPolygon([-18, -h, 14, -h, -26, h, -58, h])
      .endFill();
    beam.mask = mask;
    beam.x = -w / 2 - 40;
    wrap.addChild(mask, beam);

    let phase = Math.random() * 2.4;
    const tick = (): void => {
      if (wrap.destroyed || beam.destroyed) {
        Game.ticker.remove(tick);
        return;
      }
      if (!wrap.worldVisible) return;
      phase = (phase + Game.ticker.deltaMS / 1000) % 2.6;
      if (phase < 0.72) {
        const u = phase / 0.72;
        beam.x = -w / 2 - 50 + (w + 120) * u;
        beam.visible = true;
      } else {
        beam.visible = false;
      }
    };
    Game.ticker.add(tick);
    wrap.on('destroyed', () => Game.ticker.remove(tick));
  }

  const label = makeDisplayText(opts.label, fontSize, palMap.txt, palMap.stroke, 4.4);
  label.anchor.set(0.5);
  wrap.addChild(label);

  let subNode: PIXI.Text | null = null;
  if (opts.sub) {
    label.y = -11;
    subNode = makeDisplayText(opts.sub, Math.max(15, Math.round(fontSize * 0.62)), 0xFFF7D1, palMap.stroke, 3.0);
    subNode.anchor.set(0.5);
    subNode.y = 16;
    wrap.addChild(subNode);
  }

  wrap.setLabel = (txt: string, sub?: string): void => {
    label.text = txt;
    if (subNode && sub !== undefined) subNode.text = sub;
  };

  wrap.eventMode = 'static';
  wrap.cursor = 'pointer';
  wrap.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
  wrap.on('pointerdown', () => {
    TweenManager.cancelTarget(wrap.scale);
    wrap.scale.set(0.93);
  });
  const release = (): void => {
    TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
  };
  wrap.on('pointerup', release);
  wrap.on('pointerupoutside', release);
  wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
    e.stopPropagation();
    AudioManager.play('ui_click');
    onTap();
  });
  return wrap;
}

/** 绘制旋转圣光射线底纹（用于十倍财神/离线/转盘中奖的高潮氛围） */
export function makeSunburstRays(radius = 320, color = 0xFFE169, alpha = 0.28): PIXI.Container {
  const wrap = new PIXI.Container();
  const g = new PIXI.Graphics();
  const rays = 14;
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * Math.PI * 2;
    const a1 = a0 + (Math.PI / rays) * 0.72;
    g.beginFill(color, alpha)
      .moveTo(0, 0)
      .lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius)
      .lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius)
      .closePath()
      .endFill();
  }
  g.blendMode = PIXI.BLEND_MODES.ADD;
  wrap.addChild(g);
  const spin = (): void => {
    if (wrap.destroyed) {
      Game.ticker.remove(spin);
      return;
    }
    if (!wrap.worldVisible) return;
    wrap.rotation += (Game.ticker.deltaMS / 1000) * 0.45;
  };
  Game.ticker.add(spin);
  wrap.on('destroyed', () => Game.ticker.remove(spin));
  return wrap;
}

export abstract class PopupModal extends PIXI.Container {
  protected readonly dim = new PIXI.Graphics();
  protected readonly card = new PIXI.Container();
  private readonly _chrome = new PIXI.Container();
  protected readonly body = new PIXI.Container();
  private readonly _hintWrap = new PIXI.Container();
  private readonly _hintBg = new PIXI.Graphics();
  private readonly _hintTxt = makeText('点击空白区域关闭', 18, 0xFFF2CC, true);
  private _isOpen = false;
  protected closeOnBackdrop = true;

  constructor(zIndex = 62) {
    super();
    this.visible = false;
    this.zIndex = zIndex;
    this.dim.eventMode = 'static';
    this.dim.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      if (this.closeOnBackdrop) this.close();
    });
    this.card.eventMode = 'static';
    this.card.on('pointertap', (e: PIXI.FederatedPointerEvent) => e.stopPropagation());
    this.card.addChild(this._chrome, this.body);
    this._hintTxt.anchor.set(0.5);
    this._hintBg.beginFill(0x0D0818, 0.72).drawRoundedRect(-102, -16, 204, 32, 16).endFill();
    this._hintWrap.addChild(this._hintBg, this._hintTxt);
    this.addChild(this.dim, this.card, this._hintWrap);
    OverlayManager.container.addChild(this);
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  protected abstract getFrameSpec(): PopupFrameOptions;
  protected abstract buildContent(w: number, h: number): void;

  open(): void {
    this._isOpen = true;
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');
    this.rebuild();
    TweenManager.cancelTarget(this);
    TweenManager.cancelTarget(this.card.scale);
    this.alpha = 0;
    this.card.scale.set(0.86);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.16, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this.card.scale, props: { x: 1, y: 1 }, duration: 0.26, ease: Ease.easeOutBack });
  }

  close(): void {
    if (!this._isOpen) return;
    this._isOpen = false;
    this.visible = false;
    this.onClosed();
  }

  protected onClosed(): void {
    // 子类可覆盖
  }

  rebuild(): void {
    if (!this._isOpen) return;
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const spec = this.getFrameSpec();
    this.closeOnBackdrop = spec.closeOnBackdrop ?? true;

    this.dim.clear()
      .beginFill(0x0D0818, 0.72)
      .drawRect(0, 0, W, H)
      .endFill();

    for (const c of this._chrome.removeChildren()) c.destroy({ children: true });
    for (const c of this.body.removeChildren()) c.destroy({ children: true });

    const { width: cw, height: ch } = spec;
    const cx = W / 2;
    const cy = H / 2 - 16;
    this.card.position.set(cx, cy);

    if (spec.showSunburst) {
      const rays = makeSunburstRays(Math.max(cw, ch) * 0.72, 0xFFD95A, 0.24);
      this._chrome.addChild(rays);
    }

    // 卡片底框（高对比度宝石金描边 + 内框层次）
    const fill = spec.cardFill ?? (spec.darkBody ? JEWEL.panelDarkBg : JEWEL.panelLightBg);
    const border = spec.cardBorder ?? (spec.darkBody ? JEWEL.panelDarkBorder : JEWEL.panelLightBorder);
    const shell = new PIXI.Graphics();
    shell.beginFill(0x000000, 0.38).drawRoundedRect(-cw / 2, -ch / 2 + 10, cw, ch, 30).endFill();
    shell.lineStyle(4, border, 1)
      .beginFill(fill, 0.98)
      .drawRoundedRect(-cw / 2, -ch / 2, cw, ch, 28)
      .endFill();
    shell.lineStyle(1.6, 0xFFF9E2, spec.darkBody ? 0.28 : 0.75)
      .drawRoundedRect(-cw / 2 + 8, -ch / 2 + 8, cw - 16, ch - 16, 22);
    this._chrome.addChild(shell);

    // 顶部悬浮宝石金缎带标题牌
    if (spec.title) {
      const tw = Math.min(cw - 76, 440);
      const th = 62;
      const headCol = spec.headerColor ?? JEWEL.rubyMid;
      const headBdr = spec.headerBorder ?? JEWEL.goldTop;
      const ribbon = new PIXI.Graphics();
      ribbon.beginFill(0x000000, 0.3).drawRoundedRect(-tw / 2, -ch / 2 - 22, tw, th, 31).endFill();
      ribbon.lineStyle(3.2, headBdr, 1)
        .beginFill(headCol, 1)
        .drawRoundedRect(-tw / 2, -ch / 2 - 28, tw, th, 31)
        .endFill();
      ribbon.lineStyle(0)
        .beginFill(0xFFFFFF, 0.24)
        .drawRoundedRect(-tw / 2 + 12, -ch / 2 - 23, tw - 24, th * 0.42, 18)
        .endFill();
      const titleTxt = makeDisplayText(spec.title, 30, 0xFFFFFF, 0x4A160B, 4.8);
      titleTxt.anchor.set(0.5);
      titleTxt.position.set(0, -ch / 2 + 2);
      this._chrome.addChild(ribbon, titleTxt);
    }

    // 右上角清晰关闭叉按钮（置于 body 之上确保永远可点）
    const closeBtn = new PIXI.Container();
    const closeBg = new PIXI.Graphics()
      .lineStyle(2.6, 0xFFF3C4, 1)
      .beginFill(0xD92B4B, 1)
      .drawCircle(0, 0, 24)
      .endFill();
    const closeX = makeDisplayText('×', 30, 0xFFFFFF, 0x5C0B1C, 3.2);
    closeX.anchor.set(0.5);
    closeX.y = -2;
    closeBtn.addChild(closeBg, closeX);
    closeBtn.position.set(cw - 14, 10);
    closeBtn.eventMode = 'static';
    closeBtn.cursor = 'pointer';
    closeBtn.hitArea = new PIXI.Circle(0, 0, 32);
    closeBtn.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      this.close();
    });

    this.body.position.set(-cw / 2, -ch / 2);
    this.buildContent(cw, ch);
    this.body.addChild(closeBtn);

    this._hintWrap.visible = this.closeOnBackdrop;
    this._hintWrap.position.set(W / 2, Math.min(H - Game.safeBottom - 26, cy + ch / 2 + 36));
  }
}
