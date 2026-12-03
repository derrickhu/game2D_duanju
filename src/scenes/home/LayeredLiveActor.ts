/**
 * 基于 See-Through / Qwen-Image-Layered 自动拆层资产的「轻量 2.5D 活体立绘引擎」：
 * - 零 Live2D / Spine 第三方 SDK 体积负担，纯 PixiJS 原生渲染，60fps 丝滑运行于微信/抖音小游戏；
 * - 将拆出的语义图层归并为 4~6 个逻辑骨骼节点（back_hair / body / head / eyes_blink / front_hair / accessory），
 *   以解剖枢轴（颈部、发际线、肩部）驱动独立胸廓呼吸、相位延迟发丝微飘、轻柔偏头、自然眨眼及点击弹性视差；
 * - 未配置拆层清单的角色自动无缝回退到单图高清立绘。
 */
import * as PIXI from 'pixi.js';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

export type LayerRole = 'back_hair' | 'body' | 'head' | 'front_hair' | 'accessory';

export interface LayeredPartSpec {
  role: LayerRole;
  /** 逻辑资源路径（如 `subpkg_images/live_jxb/00_back_hair.png`） */
  path: string;
  /** 相对原立绘左上角的像素坐标 */
  left: number;
  top: number;
  width: number;
  height: number;
  /** 相对原立绘左上角的旋转/缩放枢轴点（例如颈部/发根/脚底） */
  pivotX: number;
  pivotY: number;
  /** 动效权重（0~1，默认 1） */
  motionWeight?: number;
}

export interface LayeredActorManifest {
  id: string;
  canvasWidth: number;
  canvasHeight: number;
  parts: readonly LayeredPartSpec[];
  /** 可选：与 head 同枢轴的像素级闭眼贴片 */
  blinkPatch?: {
    path: string;
    left: number;
    top: number;
  };
}

interface BoundPart {
  spec: LayeredPartSpec;
  pivotNode: PIXI.Container;
  sprite: PIXI.Sprite;
  baseX: number;
  baseY: number;
}

export class LayeredLiveActor extends PIXI.Container {
  private readonly _rig = new PIXI.Container();
  private readonly _fallbackSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _layersRoot = new PIXI.Container();
  private _parts: BoundPart[] = [];
  private _blinkSprite: PIXI.Sprite | null = null;

  private _manifest: LayeredActorManifest | null = null;
  private _targetH = 820;
  private _maxW = 540;
  private _baseScale = 1;

  private _time = 0;
  private _tapSpring = 0;
  private _lookX = 0;
  private _targetLookX = 0;
  private _blinkWait = 2.0;
  private _blinkPhase = -1;

  constructor() {
    super();
    this._fallbackSprite.anchor.set(0.5, 1);
    this._rig.addChild(this._fallbackSprite, this._layersRoot);
    this.addChild(this._rig);
  }

  setLayoutConstraints(targetH: number, maxW: number): void {
    this._targetH = targetH;
    this._maxW = maxW;
    this._applyScale();
  }

  /** 触发点击互动回弹（头部微抬、发丝轻扬） */
  triggerInteract(offsetRatioX = 0): void {
    this._tapSpring = 1;
    this._targetLookX = Math.max(-1, Math.min(1, offsetRatioX));
  }

  /** 加载分层立绘清单（未加载完成前先展示 fallbackPath 单图兜底） */
  loadLayered(manifest: LayeredActorManifest, fallbackPath: string, onReady?: () => void): void {
    this._clearParts();
    this._manifest = manifest;
    this._layersRoot.visible = false;
    this._fallbackSprite.visible = true;

    const bindFallback = (): void => {
      if (this.destroyed || this._manifest !== manifest) return;
      const tex = gameTexture(fallbackPath);
      if (!isTextureReady(tex)) return;
      this._fallbackSprite.texture = tex;
      this._applyScale();
    };
    const fbTex = gameTexture(fallbackPath);
    if (isTextureReady(fbTex)) bindFallback();
    else whenTextureReady(fallbackPath, bindFallback);

    const cw = manifest.canvasWidth;
    const ch = manifest.canvasHeight;
    let readyCount = 0;
    const total = manifest.parts.length;

    for (const spec of manifest.parts) {
      const pivotNode = new PIXI.Container();
      // 坐标系以立绘底部中心 (cw/2, ch) 为原点，与单图 anchor(0.5, 1) 100% 像素对齐
      const baseX = spec.pivotX - cw * 0.5;
      const baseY = spec.pivotY - ch;
      pivotNode.position.set(baseX, baseY);

      const sprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
      sprite.position.set(spec.left - spec.pivotX, spec.top - spec.pivotY);
      pivotNode.addChild(sprite);
      this._layersRoot.addChild(pivotNode);

      const bound: BoundPart = { spec, pivotNode, sprite, baseX, baseY };
      this._parts.push(bound);

      const markPartReady = (): void => {
        if (this.destroyed || this._manifest !== manifest) return;
        const tex = gameTexture(spec.path);
        if (!isTextureReady(tex)) return;
        sprite.texture = tex;
        readyCount += 1;
        if (readyCount >= total) {
          this._layersRoot.visible = true;
          this._fallbackSprite.visible = false;
          this._applyScale();
          onReady?.();
        }
      };
      const tex = gameTexture(spec.path);
      if (isTextureReady(tex)) markPartReady();
      else whenTextureReady(spec.path, markPartReady);
    }

    if (manifest.blinkPatch) {
      const headPart = this._parts.find((p) => p.spec.role === 'head');
      if (headPart) {
        const bp = manifest.blinkPatch;
        const bSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
        bSp.position.set(bp.left - headPart.spec.pivotX, bp.top - headPart.spec.pivotY);
        bSp.alpha = 0;
        bSp.visible = false;
        headPart.pivotNode.addChild(bSp);
        this._blinkSprite = bSp;
        const loadBlink = (): void => {
          if (this.destroyed || this._manifest !== manifest) return;
          const t = gameTexture(bp.path);
          if (isTextureReady(t)) bSp.texture = t;
        };
        if (isTextureReady(gameTexture(bp.path))) loadBlink();
        else whenTextureReady(bp.path, loadBlink);
      }
    }
  }

  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this._time += clamped;
    this._lookX += (this._targetLookX - this._lookX) * Math.min(1, clamped * 5);
    this._targetLookX *= Math.pow(0.25, clamped);

    if (this._tapSpring > 0.001) {
      this._tapSpring = Math.max(0, this._tapSpring - clamped * 3.8);
    }
    const bounce = Math.sin(this._tapSpring * Math.PI);

    // 核心生物节律：呼吸（~3.6s/周期）、微风发丝（相位延迟 0.55 rad）、自然轻偏头（~7.2s/周期）
    const breath = Math.sin(this._time * 1.75);
    const hairWave = Math.sin(this._time * 1.75 - 0.55) + 0.35 * Math.sin(this._time * 3.1);
    const headDrift = Math.sin(this._time * 0.88 + 0.4);

    if (!this._layersRoot.visible) {
      // 尚未切入分层前，平滑维持单图轻微呼吸
      this._rig.scale.set(this._baseScale, this._baseScale * (1 + breath * 0.004));
      return;
    }

    this._rig.scale.set(this._baseScale, this._baseScale);

    for (const p of this._parts) {
      const w = p.spec.motionWeight ?? 1;
      const role = p.spec.role;
      if (role === 'body') {
        p.pivotNode.scale.set(1 + breath * 0.0025 * w, 1 + (breath * 0.0065 + bounce * 0.008) * w);
        p.pivotNode.position.set(p.baseX, p.baseY - bounce * 4.0 * w);
        p.pivotNode.rotation = 0;
      } else if (role === 'head') {
        const lift = (breath * 2.2 + bounce * 5.5) * w;
        p.pivotNode.position.set(p.baseX + this._lookX * 3.5 * w, p.baseY - lift);
        p.pivotNode.rotation = (headDrift * 0.011 + this._lookX * 0.018 + bounce * 0.008) * w;
      } else if (role === 'front_hair') {
        const lift = (breath * 2.2 + bounce * 6.0) * w;
        p.pivotNode.position.set(p.baseX + this._lookX * 5.0 * w, p.baseY - lift);
        p.pivotNode.rotation = (headDrift * 0.011 + hairWave * 0.016 + this._lookX * 0.022) * w;
        p.pivotNode.scale.set(1, 1 + hairWave * 0.005 * w);
      } else if (role === 'back_hair') {
        const lift = (breath * 1.8 + bounce * 4.5) * w;
        p.pivotNode.position.set(p.baseX - this._lookX * 2.5 * w, p.baseY - lift);
        p.pivotNode.rotation = (headDrift * 0.008 - hairWave * 0.014) * w;
        p.pivotNode.scale.set(1 + hairWave * 0.006 * w, 1);
      } else {
        // accessory（耳机、披风、衣摆等）
        p.pivotNode.position.set(p.baseX + this._lookX * 2.0 * w, p.baseY - (breath * 2.6 + bounce * 5.0) * w);
        p.pivotNode.rotation = (hairWave * 0.012 + bounce * 0.018) * w;
      }
    }

    this._updateBlink(clamped);
  }

  private _updateBlink(dt: number): void {
    const sp = this._blinkSprite;
    if (!sp || !isTextureReady(sp.texture)) return;
    if (this._blinkPhase >= 0) {
      this._blinkPhase += dt;
      if (this._blinkPhase >= 0.17) {
        this._blinkPhase = -1;
        sp.alpha = 0;
        sp.visible = false;
        this._blinkWait = 2.6 + Math.random() * 2.8;
      } else {
        sp.visible = true;
        sp.alpha = this._blinkPhase < 0.04 ? this._blinkPhase / 0.04
          : this._blinkPhase < 0.125 ? 1
            : Math.max(0, 1 - (this._blinkPhase - 0.125) / 0.045);
      }
    } else {
      this._blinkWait -= dt;
      if (this._blinkWait <= 0) this._blinkPhase = 0;
    }
  }

  private _applyScale(): void {
    const w = this._manifest ? this._manifest.canvasWidth : this._fallbackSprite.texture.width;
    const h = this._manifest ? this._manifest.canvasHeight : this._fallbackSprite.texture.height;
    if (w <= 0 || h <= 0) return;
    this._baseScale = Math.min(this._targetH / h, this._maxW / w);
    this._rig.scale.set(this._baseScale, this._baseScale);
  }

  private _clearParts(): void {
    this._layersRoot.removeChildren();
    this._parts = [];
    this._blinkSprite = null;
  }
}
