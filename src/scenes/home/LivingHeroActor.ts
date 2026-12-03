/**
 * 全 9 位男主「Colab LivePortrait 高清活体立绘引擎」（v19）：
 * - 躯干以下（y >= meta.y + meta.fh - 22）100% 复用 1220px 原画立绘，零清晰度损失、零衣褶变形；
 * - 头部与上颈部由 LivePortrait 12 帧透明发丝图集（hero_live_<id>.png）无缝接管，
 *   切掉底层静态头部彻底消除转头双层发丝重影，底部 24px 余弦羽化 0.00px 融入静态衣领；
 * - 双精灵丝滑插值交叉淡入（_headA / _headB）在 60fps 下呈现 Live2D 级柔滑弧形眨眼、微偏头与眼神流转，
 *   并叠加 0.45% 极克制胸廓呼吸与点击/送花互动微响应。
 */
import * as PIXI from 'pixi.js';
import { HERO_LIVE_ATLASES, type HeroLiveAtlasMeta } from '@/data/heroLiveMeta';
import type { HeroId } from '@/data/story';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

const NECK_OVERLAP = 22;

/** 自然单次眨眼关键帧轨迹：睁眼 -> 半闭 -> 全闭 -> 半闭回睁 -> 睁眼 */
const BLINK_SEQ = [0, 1, 2, 1, 0] as const;
const BLINK_STEP_SEC = 0.048;

/** 轻柔眼神流转 + 微偏头轨迹（全程睁眼，双精灵平滑插值） */
const GAZE_SEQ = [0, 9, 10, 11, 0] as const;
const GAZE_STEP_SEC = 0.34;

/** 点击 / 送玫瑰互动触发：自然轻眨一次后温柔回眸 */
const INTERACT_SEQ = [0, 1, 2, 1, 0, 9, 11, 0] as const;
const INTERACT_STEP_SEC = 0.14;

type AnimMode = 'idle' | 'blink' | 'gaze' | 'interact';

export class LivingHeroActor extends PIXI.Container {
  private readonly _rig = new PIXI.Container();
  private readonly _fullSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _bodySprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _headA = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _headB = new PIXI.Sprite(PIXI.Texture.EMPTY);

  private _heroId: HeroId | null = null;
  private _bodySubTex: PIXI.Texture | null = null;
  private _frameTextures: PIXI.Texture[] = [];
  private _liveReady = false;

  private _targetH = 820;
  private _maxW = 540;
  private _baseScale = 1;
  private _srcW = 340;
  private _srcH = 1220;

  private _time = 0;
  private _tapPulse = 0;
  private _mode: AnimMode = 'idle';
  private _seqCursor = 0;
  private _blinkWait = 1.6;
  private _gazeWait = 4.4;
  private _pendingDoubleBlink = false;

  constructor() {
    super();
    this._fullSprite.anchor.set(0.5, 1);
    this._bodySprite.anchor.set(0.5, 1);
    this._headA.anchor.set(0, 0);
    this._headB.anchor.set(0, 0);
    this._bodySprite.visible = false;
    this._headA.visible = false;
    this._headB.visible = false;
    this._rig.addChild(this._fullSprite, this._bodySprite, this._headA, this._headB);
    this.addChild(this._rig);
  }

  get displayWidth(): number {
    return this._srcW * this._baseScale;
  }

  get displayHeight(): number {
    return this._srcH * this._baseScale;
  }

  setLayoutConstraints(targetH: number, maxW: number): void {
    this._targetH = targetH;
    this._maxW = maxW;
    this._applyScale();
  }

  loadHero(id: HeroId, figurePath: string, onReady?: () => void): void {
    this._heroId = id;
    this._releaseSubTextures();
    this._liveReady = false;
    this._mode = 'idle';
    this._seqCursor = 0;
    this._blinkWait = 1.3 + Math.random() * 1.4;
    this._gazeWait = 3.8 + Math.random() * 2.2;
    this._pendingDoubleBlink = false;

    this._fullSprite.visible = true;
    this._bodySprite.visible = false;
    this._headA.visible = false;
    this._headB.visible = false;

    const meta = HERO_LIVE_ATLASES[id];

    const tryEnableLive = (): void => {
      if (this.destroyed || this._heroId !== id || !meta) return;
      const figTex = gameTexture(figurePath);
      const atlasTex = gameTexture(meta.path);
      if (!isTextureReady(figTex) || !isTextureReady(atlasTex)) return;
      this._buildLiveSprites(figTex, atlasTex, meta);
    };

    const applyBase = (): void => {
      if (this.destroyed || this._heroId !== id) return;
      const tex = gameTexture(figurePath);
      if (!isTextureReady(tex)) return;
      this._fullSprite.texture = tex;
      this._srcW = tex.width;
      this._srcH = tex.height;
      this._applyScale();
      tryEnableLive();
      onReady?.();
    };

    const figTex = gameTexture(figurePath);
    if (isTextureReady(figTex)) applyBase();
    else whenTextureReady(figurePath, applyBase);

    if (meta) {
      const atlasTex = gameTexture(meta.path);
      if (isTextureReady(atlasTex)) tryEnableLive();
      else whenTextureReady(meta.path, tryEnableLive);
    }
  }

  /** 点击立绘或赠礼升羁绊时，触发轻盈呼吸提气 + 温柔眨眼回眸 */
  triggerInteract(): void {
    this._tapPulse = 1;
    if (this._liveReady && this._mode !== 'interact') {
      this._mode = 'interact';
      this._seqCursor = 0;
      this._gazeWait = 4.6 + Math.random() * 2.5;
    }
  }

  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this._time += clamped;

    // 1. 极克制优雅呼吸（0.42% 纵深呼吸 + 点击微提气，零左右摇晃）
    const breath = Math.sin(this._time * 1.55) * 0.0042;
    let liftY = 0;
    let pulse = 0;
    if (this._tapPulse > 0.001) {
      this._tapPulse = Math.max(0, this._tapPulse - clamped * 4.5);
      const b = Math.sin(this._tapPulse * Math.PI);
      liftY = -3.2 * b;
      pulse = 0.004 * b;
    }
    this._rig.position.set(0, liftY);
    this._rig.scale.set(this._baseScale * (1 + pulse), this._baseScale * (1 + breath + pulse));

    if (!this._liveReady || this._frameTextures.length === 0) return;

    // 2. LivePortrait 活体头部状态机（弧形眨眼 / 柔和眼神偏头 / 互动回应）
    if (this._mode === 'idle') {
      this._setCrossfade(0, 0, 0);
      this._blinkWait -= clamped;
      this._gazeWait -= clamped;
      if (this._blinkWait <= 0) {
        this._mode = 'blink';
        this._seqCursor = 0;
        this._pendingDoubleBlink = Math.random() < 0.24;
      } else if (this._gazeWait <= 0) {
        this._mode = 'gaze';
        this._seqCursor = 0;
      }
      return;
    }

    const seq = this._mode === 'blink' ? BLINK_SEQ : this._mode === 'gaze' ? GAZE_SEQ : INTERACT_SEQ;
    const stepSec = this._mode === 'blink' ? BLINK_STEP_SEC : this._mode === 'gaze' ? GAZE_STEP_SEC : INTERACT_STEP_SEC;
    this._seqCursor += clamped / stepSec;
    const maxStep = seq.length - 1;

    if (this._seqCursor >= maxStep) {
      const finished = this._mode;
      this._mode = 'idle';
      this._seqCursor = 0;
      this._setCrossfade(0, 0, 0);
      if (finished === 'blink') {
        if (this._pendingDoubleBlink) {
          this._pendingDoubleBlink = false;
          this._blinkWait = 0.16;
        } else {
          this._blinkWait = 2.6 + Math.random() * 2.8;
        }
      } else {
        this._gazeWait = 4.2 + Math.random() * 3.4;
        this._blinkWait = Math.max(this._blinkWait, 1.1);
      }
      return;
    }

    const idxA = Math.floor(this._seqCursor);
    const idxB = Math.min(maxStep, idxA + 1);
    const frac = this._seqCursor - idxA;
    // 柔和 S 曲线插值（眨眼保持干脆、偏头眼神如丝顺滑）
    const blend = this._mode === 'blink' ? frac : frac * frac * (3 - 2 * frac);
    this._setCrossfade(seq[idxA], seq[idxB], blend);
  }

  private _setCrossfade(frameA: number, frameB: number, blend: number): void {
    const texA = this._frameTextures[frameA] ?? this._frameTextures[0];
    const texB = this._frameTextures[frameB] ?? texA;
    if (!texA) return;
    if (frameA === frameB || blend <= 0.01) {
      this._headA.texture = texA;
      this._headA.alpha = 1;
      this._headA.visible = true;
      this._headB.visible = false;
    } else if (blend >= 0.99) {
      this._headA.texture = texB;
      this._headA.alpha = 1;
      this._headA.visible = true;
      this._headB.visible = false;
    } else {
      this._headA.texture = texA;
      this._headB.texture = texB;
      this._headA.alpha = 1;
      this._headB.alpha = blend;
      this._headA.visible = true;
      this._headB.visible = true;
    }
  }

  private _buildLiveSprites(figTex: PIXI.Texture, atlasTex: PIXI.Texture, meta: HeroLiveAtlasMeta): void {
    this._releaseSubTextures();

    const refW = figTex.width;
    const refH = figTex.height;
    const bodyTop = Math.max(0, Math.min(refH - 1, meta.y + meta.fh - NECK_OVERLAP));
    const bodyH = Math.max(1, refH - bodyTop);

    // 仅截取颈部羽化交界以下作为静止躯干，彻底杜绝动态转头时底层头发露出双层重影
    this._bodySubTex = new PIXI.Texture(
      figTex.baseTexture,
      new PIXI.Rectangle(figTex.frame.x, figTex.frame.y + bodyTop, refW, bodyH),
    );
    this._bodySprite.texture = this._bodySubTex;
    this._bodySprite.position.set(0, 0);

    const aBase = atlasTex.baseTexture;
    const ax0 = atlasTex.frame.x;
    const ay0 = atlasTex.frame.y;
    for (let i = 0; i < meta.count; i++) {
      const col = i % meta.cols;
      const row = Math.floor(i / meta.cols);
      const rx = ax0 + col * meta.fw;
      const ry = ay0 + row * meta.fh;
      if (rx + meta.fw > aBase.width || ry + meta.fh > aBase.height) break;
      this._frameTextures.push(new PIXI.Texture(aBase, new PIXI.Rectangle(rx, ry, meta.fw, meta.fh)));
    }

    if (this._frameTextures.length === 0) return;

    const headX = meta.x - refW * 0.5;
    const headY = meta.y - refH;
    this._headA.position.set(headX, headY);
    this._headB.position.set(headX, headY);

    this._liveReady = true;
    this._fullSprite.visible = false;
    this._bodySprite.visible = true;
    this._setCrossfade(0, 0, 0);
  }

  private _applyScale(): void {
    if (this._srcW <= 0 || this._srcH <= 0) return;
    this._baseScale = Math.min(this._targetH / this._srcH, this._maxW / this._srcW);
    this._rig.scale.set(this._baseScale, this._baseScale);
  }

  private _releaseSubTextures(): void {
    if (this._bodySubTex) {
      this._bodySubTex.destroy(false);
      this._bodySubTex = null;
    }
    for (const t of this._frameTextures) t.destroy(false);
    this._frameTextures = [];
  }

  override destroy(options?: boolean | PIXI.IDestroyOptions): void {
    this._releaseSubTextures();
    super.destroy(options);
  }
}
