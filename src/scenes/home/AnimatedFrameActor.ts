/**
 * 全 9 套服装通用「原画高清立绘 + 像素级自然眨眼 + 轻盈微呼吸」角色控制器（v17）：
 * - 主立绘 100% 使用 1335px 锐利原画 PNG（零压缩发糊、零切图接缝、零怪异动作）；
 * - 每套服装均在原画双眸原位叠加约 10~20 KB 的平滑羽化闭眼局部贴片（SUWAN_BLINK_PATCHES），
 *   与主立绘同处 `_rig` 容器内共享统一缩放，0.00px 漂移，自然完成单次/偶发双眨眼；
 * - 极克制端庄呼吸微动（0.45% 柔和胸廓呼吸，零摇晃旋转、零头身比例畸变）。
 */
import * as PIXI from 'pixi.js';
import { SUWAN_BLINK_PATCHES } from '@/data/suwanBlinkMeta';
import type { OutfitId } from '@/data/world';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

const BLINK_CLOSE_SEC = 0.04;
const BLINK_HOLD_SEC = 0.085;
const BLINK_OPEN_SEC = 0.045;
const BLINK_TOTAL_SEC = BLINK_CLOSE_SEC + BLINK_HOLD_SEC + BLINK_OPEN_SEC;

export class AnimatedFrameActor extends PIXI.Container {
  private readonly _rig = new PIXI.Container();
  private readonly _baseSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _blinkSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);

  private _outfitId: OutfitId = 'tee';
  private _fallbackPath = '';
  private _targetH = 820;
  private _maxW = 540;
  private _baseScale = 1;
  private _breathEnabled = true;

  private _time = 0;
  private _tapPulse = 0;
  private _blinkWait = 1.4;
  private _blinkPhase = -1;
  private _pendingDoubleBlink = false;

  constructor() {
    super();
    this._baseSprite.anchor.set(0.5, 1);
    this._blinkSprite.anchor.set(0, 0);
    this._blinkSprite.alpha = 0;
    this._blinkSprite.visible = false;
    this._rig.addChild(this._baseSprite, this._blinkSprite);
    this.addChild(this._rig);
  }

  get isDynamicActive(): boolean {
    return isTextureReady(this._blinkSprite.texture);
  }

  get fallbackTexture(): PIXI.Texture {
    return this._fallbackPath ? gameTexture(this._fallbackPath) : this._baseSprite.texture;
  }

  setLayoutConstraints(targetH: number, maxW: number): void {
    this._targetH = targetH;
    this._maxW = maxW;
    this._applyScale();
  }

  setDanceEnabled(enabled: boolean): void {
    this._breathEnabled = enabled;
  }

  setFeverDance(_active: boolean): void {
    // 保持端庄优雅，爆单态仅由舞台光效与喷泉拉满氛围，不叠加奇怪人物动作
  }

  loadOutfit(id: OutfitId, figurePath: string, onFigureReady?: (tex: PIXI.Texture) => void): void {
    this._outfitId = id;
    this._fallbackPath = figurePath;
    this._blinkSprite.visible = false;
    this._blinkSprite.alpha = 0;
    this._blinkPhase = -1;
    this._blinkWait = 1.2 + Math.random() * 1.4;
    this._pendingDoubleBlink = false;

    const applyBase = (): void => {
      if (this.destroyed || this._outfitId !== id) return;
      const tex = gameTexture(figurePath);
      if (!isTextureReady(tex)) return;
      this._baseSprite.texture = tex;
      this._applyScale();
      this._alignBlinkOverlay();
      onFigureReady?.(tex);
    };
    const baseTex = gameTexture(figurePath);
    if (isTextureReady(baseTex)) applyBase();
    else whenTextureReady(figurePath, applyBase);

    const meta = SUWAN_BLINK_PATCHES[id];
    if (meta) {
      const applyBlink = (): void => {
        if (this.destroyed || this._outfitId !== id) return;
        const bTex = gameTexture(meta.path);
        if (!isTextureReady(bTex)) return;
        this._blinkSprite.texture = bTex;
        this._alignBlinkOverlay();
      };
      const bTex = gameTexture(meta.path);
      if (isTextureReady(bTex)) applyBlink();
      else whenTextureReady(meta.path, applyBlink);
    }
  }

  /** 点击主舞台：柔和端庄微响应（不触发夸张挥手或怪异表情） */
  triggerTapCheer(): void {
    this._tapPulse = 1;
  }

  /** 手艺升级 / 大奖欢呼：轻盈提气微响应 */
  triggerUpgradeJoy(): void {
    this._tapPulse = 1;
  }

  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this._time += clamped;

    // 1. 极克制端庄呼吸 + 轻盈点击微起伏（零左右摇晃旋转、零头身比例畸变）
    const breath = this._breathEnabled ? Math.sin(this._time * 1.65) * 0.0045 : 0;
    let liftY = 0;
    let pulse = 0;
    if (this._tapPulse > 0.001) {
      this._tapPulse = Math.max(0, this._tapPulse - clamped * 5.2);
      const b = Math.sin(this._tapPulse * Math.PI);
      liftY = -3.0 * b;
      pulse = 0.004 * b;
    }
    this._rig.position.set(0, liftY);
    this._rig.scale.set(this._baseScale * (1 + pulse), this._baseScale * (1 + breath + pulse));
    this._rig.rotation = 0;

    // 2. 全服装像素级自然眨眼（平滑 Alpha 闭眼包络 + 偶发自然双眨眼）
    if (!isTextureReady(this._blinkSprite.texture)) return;

    if (this._blinkPhase >= 0) {
      this._blinkPhase += clamped;
      if (this._blinkPhase >= BLINK_TOTAL_SEC) {
        this._blinkPhase = -1;
        this._blinkSprite.alpha = 0;
        this._blinkSprite.visible = false;
        if (this._pendingDoubleBlink) {
          this._pendingDoubleBlink = false;
          this._blinkWait = 0.14;
        } else {
          this._blinkWait = 2.8 + Math.random() * 2.6;
        }
      } else {
        this._blinkSprite.visible = true;
        if (this._blinkPhase < BLINK_CLOSE_SEC) {
          this._blinkSprite.alpha = this._blinkPhase / BLINK_CLOSE_SEC;
        } else if (this._blinkPhase < BLINK_CLOSE_SEC + BLINK_HOLD_SEC) {
          this._blinkSprite.alpha = 1;
        } else {
          const t = (this._blinkPhase - BLINK_CLOSE_SEC - BLINK_HOLD_SEC) / BLINK_OPEN_SEC;
          this._blinkSprite.alpha = Math.max(0, 1 - t);
        }
      }
    } else {
      this._blinkWait -= clamped;
      if (this._blinkWait <= 0) {
        this._blinkPhase = 0;
        this._pendingDoubleBlink = Math.random() < 0.22;
      }
    }
  }

  private _alignBlinkOverlay(): void {
    const meta = SUWAN_BLINK_PATCHES[this._outfitId];
    if (!meta) return;
    const baseTex = this._baseSprite.texture;
    const refW = isTextureReady(baseTex) ? baseTex.width : meta.imgW;
    const refH = isTextureReady(baseTex) ? baseTex.height : meta.imgH;
    this._blinkSprite.position.set(meta.x - refW * 0.5, meta.y - refH);
  }

  private _applyScale(): void {
    const tex = this._baseSprite.texture;
    if (!isTextureReady(tex)) return;
    this._baseScale = Math.min(this._targetH / tex.height, this._maxW / tex.width);
    this._rig.scale.set(this._baseScale, this._baseScale);
  }
}
