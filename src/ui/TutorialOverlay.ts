/**
 * 韩漫珠光聚光灯新手指引弹层（`TutorialOverlay`）：
 * - 四象限挖孔遮罩（Click-Through Hole）：遮罩仅拦截挖孔外的误触，挖孔内的点击 100% 原生穿透给底层真实按钮；
 * - 每帧实时追踪目标 `DisplayObject.getBounds()` 逻辑坐标，自适应一切屏幕比例与安全区；
 * - 含呼吸金珊瑚高亮框、矢量星芒指引光标、苏晚头像讲解气泡卡与右上角「跳过指引 ▸」防卡死开关。
 */
import * as PIXI from 'pixi.js';
import { outfitFigurePath } from '@/data/art';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { GameState } from '@/managers/GameState';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { COLORS, drawCreamCard, makeText } from '@/ui/theme';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

export interface TutorialVisualSpec {
  stepKey: string;
  anchorId: string;
  speakerTitle: string;
  message: string;
  pad?: number;
  radius?: number;
  /** 是否开启四象限半透明聚光灯遮罩；false 时仅显示高亮框+光标+气泡（允许点击屏幕任意处） */
  spotlight?: boolean;
  onSkip: () => void;
  onMissingTimeout?: () => void;
}

export class TutorialOverlay extends PIXI.Container {
  private readonly _blockerTop = new PIXI.Graphics();
  private readonly _blockerBottom = new PIXI.Graphics();
  private readonly _blockerLeft = new PIXI.Graphics();
  private readonly _blockerRight = new PIXI.Graphics();
  private readonly _focusFrame = new PIXI.Graphics();
  private readonly _pointerWrap = new PIXI.Container();
  private readonly _pointerRipple = new PIXI.Graphics();
  private readonly _pointerCursor = new PIXI.Graphics();
  private readonly _bubbleWrap = new PIXI.Container();
  private readonly _skipBtn = new PIXI.Container();

  private _spec: TutorialVisualSpec | null = null;
  private _resolveAnchor: (id: string) => PIXI.DisplayObject | null;
  private _canRender: () => boolean;
  private _animT = 0;
  private _missingSec = 0;
  private _lastStepKey = '';

  private readonly _tickFn = (): void => {
    this._updateFrame(Game.ticker.deltaMS / 1000);
  };

  constructor(
    resolveAnchor: (id: string) => PIXI.DisplayObject | null,
    canRender: () => boolean,
  ) {
    super();
    this._resolveAnchor = resolveAnchor;
    this._canRender = canRender;
    this.visible = false;
    this.zIndex = 220;

    for (const blk of [this._blockerTop, this._blockerBottom, this._blockerLeft, this._blockerRight]) {
      blk.eventMode = 'static';
      blk.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
      });
    }

    this._focusFrame.eventMode = 'none';
    this._pointerWrap.eventMode = 'none';
    this._bubbleWrap.eventMode = 'none';

    this._drawPointerCursor();
    this._pointerWrap.addChild(this._pointerRipple, this._pointerCursor);
    this._buildSkipButton();

    this.addChild(
      this._blockerTop,
      this._blockerBottom,
      this._blockerLeft,
      this._blockerRight,
      this._focusFrame,
      this._bubbleWrap,
      this._pointerWrap,
      this._skipBtn,
    );
    OverlayManager.container.addChild(this);
  }

  showStep(spec: TutorialVisualSpec): void {
    const changed = this._lastStepKey !== spec.stepKey;
    this._spec = spec;
    if (changed) {
      this._lastStepKey = spec.stepKey;
      this._missingSec = 0;
      this._rebuildBubble(spec);
    }
    if (!this.visible) {
      this.visible = true;
      OverlayManager.bringToFront();
      Game.ticker.remove(this._tickFn);
      Game.ticker.add(this._tickFn);
    }
    this._updateFrame(0);
  }

  hide(): void {
    this._spec = null;
    this._lastStepKey = '';
    this._missingSec = 0;
    if (this.visible) {
      this.visible = false;
      Game.ticker.remove(this._tickFn);
    }
  }

  private _buildSkipButton(): void {
    const w = 148;
    const h = 42;
    const bg = drawCreamCard(new PIXI.Graphics(), 0, 0, w, h, 21, {
      fill: 0xFFFDF8,
      alpha: 0.94,
      borderColor: 0xDFB870,
      borderWidth: 1.8,
    });
    const txt = makeText('跳过指引 ▸', 16, COLORS.inkSoft, true);
    txt.anchor.set(0.5);
    txt.position.set(w / 2, h / 2);
    this._skipBtn.addChild(bg, txt);
    this._skipBtn.eventMode = 'static';
    this._skipBtn.cursor = 'pointer';
    this._skipBtn.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      this._spec?.onSkip();
    });
  }

  /** 绘制高定香槟金矢量点击箭头光标（零 Emoji） */
  private _drawPointerCursor(): void {
    this._pointerCursor.clear();
    // 柔和阴影
    this._pointerCursor
      .beginFill(0x3B2312, 0.28)
      .drawPolygon([4, 6, 18, 44, 27, 33, 40, 46, 47, 39, 34, 26, 45, 17])
      .endFill();
    // 象牙白描金指针主体
    this._pointerCursor
      .lineStyle(3.0, COLORS.roseDeep, 1)
      .beginFill(0xFFFDF8, 1)
      .drawPolygon([0, 0, 14, 38, 23, 27, 36, 40, 43, 33, 30, 20, 41, 11])
      .endFill();
    drawDiamondStar(this._pointerCursor, -6, -6, 6.5, 0xFFE07D, 1);
  }

  private _bubbleHeight = 124;

  private _rebuildBubble(spec: TutorialVisualSpec): void {
    for (const c of this._bubbleWrap.removeChildren()) c.destroy({ children: true });

    const bw = 620;
    // 移除中文句子中多余的西文空格，防止 Pixi 在数字/¥金额后提前断行
    const cleanText = spec.message.replace(/\s+/g, '');
    const msg = makeText(cleanText, 19, COLORS.ink, true);
    msg.style.wordWrap = true;
    msg.style.wordWrapWidth = bw - 134;
    msg.style.breakWords = true;
    msg.style.lineHeight = 27;
    msg.position.set(114, 48);

    const bh = Math.max(124, Math.round(48 + msg.height + 20));
    this._bubbleHeight = bh;

    const card = drawCreamCard(new PIXI.Graphics(), 0, 0, bw, bh, 26, {
      fill: 0xFFFDF9,
      alpha: 0.98,
      borderColor: COLORS.rose,
      borderWidth: 2.6,
    });
    drawDiamondStar(card, bw - 26, 24, 6.5, 0xEBB958, 0.95);
    this._bubbleWrap.addChild(card);

    // 左侧苏晚圆形微笑头像框
    const avCx = 58;
    const avCy = bh / 2;
    const avRing = new PIXI.Graphics()
      .lineStyle(2.4, COLORS.rose, 1)
      .beginFill(0xFFF5E8, 1)
      .drawCircle(avCx, avCy, 40)
      .endFill();
    const avMask = new PIXI.Graphics().beginFill(0xFFFFFF, 1).drawCircle(avCx, avCy, 37.5).endFill();
    const avSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    avSp.mask = avMask;
    const figPath = outfitFigurePath(GameState.save.outfit);
    const fitAv = (): void => {
      if (avSp.destroyed) return;
      const tex = gameTexture(figPath);
      if (!isTextureReady(tex)) return;
      avSp.texture = tex;
      const sc = Math.max(118 / tex.width, 205 / tex.height);
      avSp.scale.set(sc);
      avSp.anchor.set(0.5, 0);
      avSp.position.set(avCx, avCy - 38);
    };
    if (isTextureReady(gameTexture(figPath))) fitAv();
    else whenTextureReady(figPath, fitAv);
    this._bubbleWrap.addChild(avRing, avMask, avSp);

    // 说话人小金章 + 指引正文
    const tagTxt = makeText(spec.speakerTitle, 14, COLORS.roseDeep, true);
    const tagW = Math.max(156, Math.round(tagTxt.width + 32));
    const tagBg = new PIXI.Graphics()
      .beginFill(0xFDE6DE, 1)
      .lineStyle(1.2, COLORS.rose, 0.85)
      .drawRoundedRect(112, 14, tagW, 26, 13)
      .endFill();
    tagTxt.anchor.set(0.5);
    tagTxt.position.set(112 + tagW / 2, 27);
    this._bubbleWrap.addChild(tagBg, tagTxt, msg);
  }

  private _updateFrame(dt: number): void {
    const spec = this._spec;
    if (!spec) return;

    if (!this._canRender()) {
      this._setVisualsVisible(false);
      return;
    }

    const target = this._resolveAnchor(spec.anchorId);
    if (!target || target.destroyed || !target.visible || !target.worldVisible) {
      this._setVisualsVisible(false);
      this._missingSec += Math.max(0, dt);
      if (this._missingSec >= 2.2) {
        this._missingSec = 0;
        spec.onMissingTimeout?.();
      }
      return;
    }

    const rawBounds = target.getBounds();
    const sc = Math.max(0.001, Game.scale);
    const tx = rawBounds.x / sc;
    const ty = rawBounds.y / sc;
    const tw = rawBounds.width / sc;
    const th = rawBounds.height / sc;

    if (tw < 8 || th < 8) {
      this._setVisualsVisible(false);
      return;
    }

    this._missingSec = 0;
    this._setVisualsVisible(true);
    this._animT += Math.max(0, Math.min(0.05, dt));

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const pad = spec.pad ?? 10;
    const rad = spec.radius ?? 22;

    const hx = Math.max(4, Math.round(tx - pad));
    const hy = Math.max(4, Math.round(ty - pad));
    const hw = Math.min(W - hx - 4, Math.round(tw + pad * 2));
    const hh = Math.min(H - hy - 4, Math.round(th + pad * 2));

    // 1. 四象限半透明遮罩（挖出中间 [hx, hy, hw, hh] 真实点击孔）
    const useSpotlight = spec.spotlight !== false;
    const dimAlpha = 0.50;
    this._blockerTop.visible = useSpotlight;
    this._blockerBottom.visible = useSpotlight;
    this._blockerLeft.visible = useSpotlight;
    this._blockerRight.visible = useSpotlight;

    if (useSpotlight) {
      this._blockerTop.clear().beginFill(0x23160D, dimAlpha).drawRect(0, 0, W, hy).endFill();
      this._blockerBottom.clear().beginFill(0x23160D, dimAlpha).drawRect(0, hy + hh, W, Math.max(0, H - (hy + hh))).endFill();
      this._blockerLeft.clear().beginFill(0x23160D, dimAlpha).drawRect(0, hy, hx, hh).endFill();
      this._blockerRight.clear().beginFill(0x23160D, dimAlpha).drawRect(hx + hw, hy, Math.max(0, W - (hx + hw)), hh).endFill();
    }

    // 2. 呼吸描金高亮框
    const pulse = 0.5 + 0.5 * Math.sin(this._animT * 5.2);
    this._focusFrame.clear()
      .lineStyle(5, 0xFFE38E, 0.35 + pulse * 0.35)
      .drawRoundedRect(hx - 3, hy - 3, hw + 6, hh + 6, rad + 3)
      .lineStyle(3.2, COLORS.rose, 0.98)
      .drawRoundedRect(hx, hy, hw, hh, rad)
      .lineStyle(1.5, 0xFFFDF8, 0.92)
      .drawRoundedRect(hx + 2, hy + 2, hw - 4, hh - 4, Math.max(8, rad - 2));

    // 3. 涟漪与动态点击光标
    const ptrBaseX = Math.min(W - 48, hx + hw * 0.58);
    const ptrBaseY = Math.min(H - 48, hy + hh * 0.62);
    const bob = Math.sin(this._animT * 6.0) * 6;
    this._pointerWrap.position.set(ptrBaseX + bob * 0.5, ptrBaseY + bob);

    const ripProg = (this._animT * 1.35) % 1;
    this._pointerRipple.clear()
      .lineStyle(2.6, 0xFFE38E, (1 - ripProg) * 0.9)
      .drawCircle(0, 0, 10 + ripProg * 32);

    // 4. 气泡卡片自动避让目标挖孔（目标靠下则气泡居上，目标靠上则气泡居下）
    const bw = 620;
    const bh = this._bubbleHeight;
    const bx = Math.round((W - bw) / 2);
    const topSafe = Game.safeTop > 24 ? Game.safeTop + 56 : Math.max(24, Game.safeTop + 18);
    let by: number;
    if (hy > H * 0.46) {
      by = Math.max(topSafe + 48, hy - bh - 26);
    } else {
      by = Math.min(H - Game.safeBottom - bh - 24, hy + hh + 34);
    }
    this._bubbleWrap.position.set(bx, by);

    // 5. 右上角防卡死跳过按钮（避开微信右上胶囊区）
    const skipTop = Game.safeTop > 24 ? Game.safeTop + 50 : Math.max(20, Game.safeTop + 12);
    this._skipBtn.position.set(W - 148 - 18, skipTop);
  }

  private _setVisualsVisible(vis: boolean): void {
    this._blockerTop.visible = vis && this._spec?.spotlight !== false;
    this._blockerBottom.visible = vis && this._spec?.spotlight !== false;
    this._blockerLeft.visible = vis && this._spec?.spotlight !== false;
    this._blockerRight.visible = vis && this._spec?.spotlight !== false;
    this._focusFrame.visible = vis;
    this._pointerWrap.visible = vis;
    this._bubbleWrap.visible = vis;
    this._skipBtn.visible = vis;
  }
}
