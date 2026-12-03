/**
 * 全 9 套女主高定「LivePortrait 16 帧多表情活体头 + PixiJS SimplePlane 柔体网格动作系统」（v20）：
 * - 躯干与裙摆 100% 保留 1335px 锐利原画 PNG，通过轻量 5×14 SimplePlane 批处理网格（70 顶点零额外 DrawCall，
 *   100% 兼容微信小游戏 WebGL1）实现双脚牢牢钉地、自然胸廓起伏、优雅换重心 S 型微摆与裙摆/斗篷/长发微风波动；
 * - 头部与上颈部由 Colab LivePortrait 16 帧透明发丝图集（suwan_live_<id>.png，4×4，走 CDN 零包体负担）接管，
 *   融合 d1（丝滑弧形睫毛眨眼 + 俏皮单眼 wink + 女王扬颌）与 d0（含情浅笑 + 明媚弯眼大笑 + 灵动侧顾甜笑），
 *   通过颈部枢轴与柔体网格顶缘实时数学锁步，0.00px 漂移与接缝；
 * - 支持 4 套优雅动作编排：自主待机小动作（换重心回眸 / 微风浅笑 / 俏皮 wink）、点击欢喜互动（连击升级灿笑）、
 *   升级/大奖高光致意（轻屈膝点头 -> 女王扬首裙摆飞扬）、爆单高光走秀态（节奏摆胯 + 披风裙摆柔风律动）；
 * - CDN 图集未加载完成前，自动以柔体网格全图 + v17 局部眨眼贴片平滑兜底，无任何白屏或跳帧。
 */
import * as PIXI from 'pixi.js';
import { SUWAN_BLINK_PATCHES } from '@/data/suwanBlinkMeta';
import { SUWAN_LIVE_ATLASES, type SuwanLiveAtlasMeta } from '@/data/suwanLiveMeta';
import type { OutfitId } from '@/data/world';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

const MESH_VX = 5;
const MESH_VY = 14;

const BLINK_CLOSE_SEC = 0.04;
const BLINK_HOLD_SEC = 0.085;
const BLINK_OPEN_SEC = 0.045;
const BLINK_TOTAL_SEC = BLINK_CLOSE_SEC + BLINK_HOLD_SEC + BLINK_OPEN_SEC;

// 16 帧（4×4）多表情轨迹表（索引对应 tools/pack_suwan_live_atlases.py KEYFRAMES）
const LP_BLINK_SEQ = [0, 1, 2, 3, 0] as const;
const LP_GAZE_SEQ = [0, 6, 7, 14, 0] as const;
const LP_SOFT_SMILE_SEQ = [0, 8, 9, 8, 0] as const;
const LP_WINK_SEQ = [0, 4, 5, 4, 15, 0] as const;
const LP_TAP_SMILE_SEQ = [0, 8, 9, 10, 9, 8, 0] as const;
const LP_CRIT_JOY_SEQ = [0, 8, 10, 11, 12, 10, 8, 0] as const;
const LP_UPGRADE_JOY_SEQ = [0, 7, 8, 10, 11, 13, 12, 10, 8, 0] as const;
const LP_FEVER_LOOP_SEQ = [8, 9, 10, 12, 10, 13, 11, 9] as const;

type FaceMode =
  | 'idle'
  | 'blink'
  | 'gaze'
  | 'soft_smile'
  | 'wink'
  | 'tap_smile'
  | 'crit_joy'
  | 'upgrade_joy';

type BodyAction = 'none' | 'poise_shift' | 'breeze_smile' | 'wink_tilt' | 'tap' | 'upgrade';

const FACE_CFG: Record<Exclude<FaceMode, 'idle'>, { seq: readonly number[]; stepSec: number; linear?: boolean }> = {
  blink: { seq: LP_BLINK_SEQ, stepSec: 0.044, linear: true },
  gaze: { seq: LP_GAZE_SEQ, stepSec: 0.38 },
  soft_smile: { seq: LP_SOFT_SMILE_SEQ, stepSec: 0.28 },
  wink: { seq: LP_WINK_SEQ, stepSec: 0.21 },
  tap_smile: { seq: LP_TAP_SMILE_SEQ, stepSec: 0.11 },
  crit_joy: { seq: LP_CRIT_JOY_SEQ, stepSec: 0.12 },
  upgrade_joy: { seq: LP_UPGRADE_JOY_SEQ, stepSec: 0.155 },
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class AnimatedFrameActor extends PIXI.Container {
  private readonly _rig = new PIXI.Container();
  private readonly _fullPlane = new PIXI.SimplePlane(PIXI.Texture.WHITE, MESH_VX, MESH_VY);
  private readonly _bodyPlane = new PIXI.SimplePlane(PIXI.Texture.WHITE, MESH_VX, MESH_VY);
  private readonly _blinkSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _headPivot = new PIXI.Container();
  private readonly _headA = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _headB = new PIXI.Sprite(PIXI.Texture.EMPTY);

  private _outfitId: OutfitId = 'tee';
  private _fallbackPath = '';
  private _liveMeta: SuwanLiveAtlasMeta | null = null;
  private _bodySubTex: PIXI.Texture | null = null;
  private _frameTextures: PIXI.Texture[] = [];
  private _liveReady = false;

  private _srcW = 350;
  private _srcH = 1335;
  private _bodyTop = 0;
  private _bodyH = 1335;
  private _restPivotX = 0;
  private _restPivotY = -1100;
  private _neckV = 0.16;
  private _neckU = 0;
  private _breezeWeight = 0.85;

  private _targetH = 820;
  private _maxW = 540;
  private _baseScale = 1;
  private _motionEnabled = true;
  private _feverActive = false;

  private _time = 0;
  private _feverCursor = 0;

  // 表情状态机
  private _faceMode: FaceMode = 'idle';
  private _faceCursor = 0;
  private _blinkWait = 1.4;
  private _pendingDoubleBlink = false;
  private _fallbackBlinkPhase = -1;

  // 身体动作状态机（自主待机小动作 + 点击/升级互动）
  private _bodyAction: BodyAction = 'none';
  private _bodyActionT = 0;
  private _bodyActionDur = 1;
  private _actionDir = 1;
  private _idleActionWait = 5.2;
  private _idleActionIdx = 0;
  private _tapStreak = 0;
  private _tapStreakDecay = 0;

  // 每帧缓存运动学状态（供 _deformPlane 与 _headPivot 共享）
  private _kBreath = 0;
  private _kSway = 0;
  private _kVertical = 0;
  private _kGust = 0;
  private _kHeadTilt = 0;

  constructor() {
    super();
    this._fullPlane.visible = false;
    this._bodyPlane.visible = false;
    this._blinkSprite.anchor.set(0, 0);
    this._blinkSprite.alpha = 0;
    this._blinkSprite.visible = false;

    this._headA.anchor.set(0, 0);
    this._headB.anchor.set(0, 0);
    this._headPivot.visible = false;
    this._headPivot.addChild(this._headA, this._headB);

    this._rig.addChild(this._fullPlane, this._bodyPlane, this._blinkSprite, this._headPivot);
    this.addChild(this._rig);
  }

  get isDynamicActive(): boolean {
    return this._liveReady || isTextureReady(this._blinkSprite.texture);
  }

  get fallbackTexture(): PIXI.Texture {
    return this._fallbackPath ? gameTexture(this._fallbackPath) : this._fullPlane.texture;
  }

  setLayoutConstraints(targetH: number, maxW: number): void {
    this._targetH = targetH;
    this._maxW = maxW;
    this._applyScale();
  }

  setDanceEnabled(enabled: boolean): void {
    this._motionEnabled = enabled;
  }

  setFeverDance(active: boolean): void {
    if (this._feverActive === active) return;
    this._feverActive = active;
    if (active) {
      this._feverCursor = 0;
      this._kGust = Math.max(this._kGust, 1.0);
    }
  }

  loadOutfit(id: OutfitId, figurePath: string, onFigureReady?: (tex: PIXI.Texture) => void): void {
    const sameLoaded =
      this._outfitId === id &&
      this._fallbackPath === figurePath &&
      (this._liveReady || this._fullPlane.visible);
    if (sameLoaded) {
      this._applyScale();
      const tex = gameTexture(figurePath);
      if (isTextureReady(tex)) onFigureReady?.(tex);
      return;
    }

    this._outfitId = id;
    this._fallbackPath = figurePath;
    this._releaseLiveTextures();
    this._liveReady = false;
    this._liveMeta = SUWAN_LIVE_ATLASES[id] ?? null;
    this._breezeWeight = this._liveMeta?.breezeWeight ?? 0.85;

    this._faceMode = 'idle';
    this._faceCursor = 0;
    this._blinkWait = 1.2 + Math.random() * 1.4;
    this._pendingDoubleBlink = false;
    this._fallbackBlinkPhase = -1;
    this._bodyAction = 'none';
    this._idleActionWait = 4.5 + Math.random() * 2.5;

    this._blinkSprite.visible = false;
    this._blinkSprite.alpha = 0;
    this._bodyPlane.visible = false;
    this._headPivot.visible = false;

    const liveMeta = this._liveMeta;

    const tryEnableLive = (): void => {
      if (this.destroyed || this._outfitId !== id || !liveMeta) return;
      const figTex = gameTexture(figurePath);
      const atlasTex = gameTexture(liveMeta.path);
      if (!isTextureReady(figTex) || !isTextureReady(atlasTex)) return;
      this._buildLiveRig(figTex, atlasTex, liveMeta);
    };

    const applyBase = (): void => {
      if (this.destroyed || this._outfitId !== id) return;
      const tex = gameTexture(figurePath);
      if (!isTextureReady(tex)) return;
      this._srcW = tex.width;
      this._srcH = tex.height;
      this._fullPlane.texture = tex;
      this._fullPlane.textureUpdated();
      this._fullPlane.position.set(-this._srcW * 0.5, -this._srcH);
      this._fullPlane.visible = !this._liveReady;
      this._applyScale();
      this._alignFallbackBlink(0, 0);
      this._deformPlane(this._fullPlane, this._srcW, this._srcH, 0);
      tryEnableLive();
      onFigureReady?.(tex);
    };

    const baseTex = gameTexture(figurePath);
    if (isTextureReady(baseTex)) applyBase();
    else whenTextureReady(figurePath, applyBase);

    if (liveMeta) {
      const atlasTex = gameTexture(liveMeta.path);
      if (isTextureReady(atlasTex)) tryEnableLive();
      else whenTextureReady(liveMeta.path, tryEnableLive);
    }

    // 兜底静态眨眼贴片（在 CDN 16 帧活体图集下载完成前无缝生效）
    const blinkMeta = SUWAN_BLINK_PATCHES[id];
    if (blinkMeta) {
      const applyBlink = (): void => {
        if (this.destroyed || this._outfitId !== id) return;
        const bTex = gameTexture(blinkMeta.path);
        if (!isTextureReady(bTex)) return;
        this._blinkSprite.texture = bTex;
        this._alignFallbackBlink(0, 0);
      };
      const bTex = gameTexture(blinkMeta.path);
      if (isTextureReady(bTex)) applyBlink();
      else whenTextureReady(blinkMeta.path, applyBlink);
    }
  }

  /** 点击主舞台 / 衣橱预览：触发轻盈优雅提气微摆 + 明媚甜笑（连击/暴击升级为灿烂歪头笑） */
  triggerTapCheer(isCrit = false): void {
    this._tapStreak = Math.min(8, this._tapStreak + 1);
    this._tapStreakDecay = 1.4;
    this._actionDir = -this._actionDir;
    this._idleActionWait = 5.8 + Math.random() * 3.0;

    if (this._bodyAction !== 'upgrade') {
      this._bodyAction = 'tap';
      this._bodyActionT = 0;
      this._bodyActionDur = isCrit ? 0.56 : 0.44;
    }

    if (this._liveReady && this._faceMode !== 'upgrade_joy') {
      const wantCritJoy = isCrit || this._tapStreak >= 4;
      if (wantCritJoy && this._faceMode !== 'crit_joy') {
        this._startFace('crit_joy');
      } else if (this._faceMode === 'idle' || this._faceMode === 'gaze' || this._faceMode === 'soft_smile') {
        this._startFace('tap_smile');
      }
    }
  }

  /** 手艺升级 / 大奖中奖：触发高光优雅致意动作（轻屈膝颔首 -> 女王舒展扬首 + 裙摆飞扬 + 灿烂欢喜笑） */
  triggerUpgradeJoy(): void {
    this._actionDir = -this._actionDir;
    this._bodyAction = 'upgrade';
    this._bodyActionT = 0;
    this._bodyActionDur = 1.55;
    this._idleActionWait = 6.8 + Math.random() * 3.2;

    if (this._liveReady) {
      this._startFace('upgrade_joy');
    }
  }

  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this._time += clamped;

    if (this._tapStreakDecay > 0) {
      this._tapStreakDecay = Math.max(0, this._tapStreakDecay - clamped);
      if (this._tapStreakDecay <= 0) this._tapStreak = 0;
    }

    // 1. 身体动作编排与运动学参数计算
    this._updateBodyKinematics(clamped);

    // 2. 刷新柔体网格顶点（双脚 100% 钉地，胸廓/腰胯/裙摆分区分层律动）
    if (this._liveReady) {
      this._deformPlane(this._bodyPlane, this._srcW, this._bodyH, this._bodyTop);
      this._syncLiveHeadTransform();
      this._updateLiveFace(clamped);
    } else if (this._fullPlane.visible) {
      this._deformPlane(this._fullPlane, this._srcW, this._srcH, 0);
      this._updateFallbackBlink(clamped);
    }
  }

  private _updateBodyKinematics(dt: number): void {
    if (!this._motionEnabled) {
      this._kBreath = 0;
      this._kSway = 0;
      this._kVertical = 0;
      this._kGust = 0;
      this._kHeadTilt = 0;
      return;
    }

    // 柔和自然胸廓呼吸
    const breath = Math.sin(this._time * 1.68);
    // 极轻柔待机微摆（让静态人物时刻有空气呼吸感）
    let sway = Math.sin(this._time * 0.72) * 0.24;
    let vertical = 0;
    let gust = 0;
    let headTilt = Math.sin(this._time * 0.56) * 0.008;

    // 爆单高光走秀律动
    if (this._feverActive) {
      sway += Math.sin(this._time * 2.15) * 0.78;
      vertical += -Math.abs(Math.sin(this._time * 2.15)) * 4.2;
      gust += 0.95 + 0.35 * Math.sin(this._time * 3.1);
      headTilt += Math.sin(this._time * 2.15 - 0.5) * 0.018;
    }

    // 自主待机小动作调度（每 6~10 秒优雅演绎一个动作，不再像静止纸片人）
    if (this._bodyAction === 'none') {
      if (!this._feverActive) {
        this._idleActionWait -= dt;
        if (this._idleActionWait <= 0) {
          const cycle: BodyAction[] = ['poise_shift', 'breeze_smile', 'wink_tilt'];
          const pick = cycle[this._idleActionIdx % cycle.length];
          this._idleActionIdx++;
          this._actionDir = -this._actionDir;
          this._bodyAction = pick;
          this._bodyActionT = 0;
          this._bodyActionDur = pick === 'poise_shift' ? 2.5 : pick === 'breeze_smile' ? 2.2 : 1.7;
          this._idleActionWait = 6.2 + Math.random() * 3.6;

          if (this._liveReady && this._faceMode === 'idle') {
            if (pick === 'poise_shift') this._startFace('gaze');
            else if (pick === 'breeze_smile') this._startFace('soft_smile');
            else this._startFace('wink');
          }
        }
      }
    } else {
      this._bodyActionT += dt;
      const p = Math.min(1, this._bodyActionT / this._bodyActionDur);
      if (this._bodyAction === 'poise_shift') {
        // 优雅换重心 S 型微摆 + 柔美微偏头
        const env = Math.sin(p * Math.PI);
        const smooth = env * env;
        sway += this._actionDir * 0.78 * smooth;
        vertical += 2.6 * smooth;
        headTilt += this._actionDir * 0.022 * env;
        gust += 0.25 * env;
      } else if (this._bodyAction === 'breeze_smile') {
        // 微风轻拂裙摆/长发 + 轻盈提气浅笑
        const env = Math.sin(p * Math.PI);
        gust += 1.05 * env;
        vertical += -3.5 * env;
        sway += this._actionDir * 0.32 * env;
        headTilt += -this._actionDir * 0.012 * env;
      } else if (this._bodyAction === 'wink_tilt') {
        // 俏皮单眼 wink + 灵动歪头微提肩
        const env = Math.sin(p * Math.PI);
        sway += this._actionDir * 0.48 * env;
        vertical += -4.2 * env;
        headTilt += this._actionDir * 0.028 * env;
        gust += 0.35 * env;
      } else if (this._bodyAction === 'tap') {
        // 点击脆爽回弹：先轻蓄力微沉 -> 骄傲轻盈提气 + 优雅摆胯
        const dip = p < 0.26 ? Math.sin((p / 0.26) * Math.PI) * 5.2 : 0;
        const lift = p >= 0.18 ? -Math.sin(((p - 0.18) / 0.82) * Math.PI) * 10.5 : 0;
        const pop = Math.sin(p * Math.PI);
        vertical += dip + lift;
        sway += this._actionDir * 0.62 * pop;
        gust += 0.78 * pop;
        headTilt += this._actionDir * 0.018 * pop;
      } else if (this._bodyAction === 'upgrade') {
        // 升级高光致意：0..0.28 轻屈膝颔首 -> 0.28..1.0 女王舒展扬首 + 披风裙摆柔风盛放
        if (p < 0.28) {
          const t1 = Math.sin((p / 0.28) * Math.PI * 0.5);
          vertical += 11.5 * t1;
          sway += -this._actionDir * 0.42 * t1;
          headTilt += -this._actionDir * 0.016 * t1;
        } else {
          const q = (p - 0.28) / 0.72;
          const wave = Math.sin(q * Math.PI);
          const settleDip = (1 - smoothstep(0, 0.22, q)) * 11.5;
          vertical += settleDip - 13.5 * wave;
          sway += this._actionDir * 1.05 * Math.sin(q * Math.PI * 1.25) * (1 - q * 0.25);
          gust += 1.65 * wave;
          headTilt += this._actionDir * 0.026 * wave;
        }
      }

      if (p >= 1) {
        this._bodyAction = 'none';
      }
    }

    this._kBreath = breath;
    this._kSway = sway;
    this._kVertical = vertical;
    this._kGust = gust;
    this._kHeadTilt = headTilt;
  }

  /**
   * 统一柔体运动学评估（源图 1335px 像素空间偏移量）：
   * - vFull: 0（头顶）.. 1（鞋底），鞋底锚定零漂移
   * - u: -0.5（左边缘）.. +0.5（右边缘）
   */
  private _evalBodyOffset(vFull: number, u: number, out: { dx: number; dy: number }): void {
    const absU = Math.abs(u);
    const upperWeight = smoothstep(0.92, 0.20, vFull);

    // 1. 胸廓与肩颈自然呼吸起伏
    const chestLift = -this._kBreath * 3.8 * smoothstep(0.56, 0.22, vFull);
    const ribBell = Math.exp(-Math.pow((vFull - 0.31) / 0.088, 2));
    const ribDx = u * this._kBreath * 5.0 * ribBell;

    // 2. 优雅换重心 S 型微摆（胯部主导 + 上身柔美承接，绝非僵硬纸板旋转）
    const hipBell = Math.exp(-Math.pow((vFull - 0.52) / 0.21, 2));
    const swayDx = this._kSway * (8.2 * hipBell + 5.0 * smoothstep(0.84, 0.18, vFull));
    const actionDy = this._kVertical * upperWeight;

    // 3. 裙摆 / 披风 / 风衣 / 长发尾微风波浪（锁住中央鞋底，释放外侧衣摆与礼服拖尾）
    const hemZone = smoothstep(0.32, 0.78, vFull);
    const edgeFactor = Math.min(1, Math.pow(absU * 2.0, 1.3));
    const centerFootMask = smoothstep(0.84, 0.96, vFull) * (1 - smoothstep(0.14, 0.32, absU));
    const footLock = 1 - centerFootMask;
    const gustAmp = 1 + this._kGust;
    const breezePhase = this._time * (this._feverActive ? 3.2 : 2.45) - vFull * 5.1 + u * 2.1;
    const breezeDx =
      Math.sin(breezePhase) *
      (4.6 + 4.4 * gustAmp) *
      this._breezeWeight *
      hemZone *
      (0.18 + 0.92 * edgeFactor) *
      footLock;
    // 升级 / 爆单风潮时裙摆与斗篷边缘轻盈向外舒展
    const flareDx = u * this._kGust * 8.5 * this._breezeWeight * hemZone * edgeFactor * footLock;
    const breezeDy = Math.cos(breezePhase) * 1.8 * this._breezeWeight * hemZone * edgeFactor * footLock;

    out.dx = (ribDx + swayDx + breezeDx + flareDx) * footLock;
    out.dy = (chestLift + actionDy + breezeDy) * footLock;
  }

  private _deformPlane(plane: PIXI.SimplePlane, w: number, h: number, topSrcY: number): void {
    const buf = plane.verticesBuffer;
    const data = buf.data as unknown as Float32Array;
    if (data.length < MESH_VX * MESH_VY * 2) return;

    const invX = 1 / (MESH_VX - 1);
    const invY = 1 / (MESH_VY - 1);
    const invH = 1 / Math.max(1, this._srcH);
    const tmp = { dx: 0, dy: 0 };

    let ptr = 0;
    for (let iy = 0; iy < MESH_VY; iy++) {
      const by = iy * invY * h;
      const vFull = (topSrcY + by) * invH;
      for (let ix = 0; ix < MESH_VX; ix++) {
        const fracX = ix * invX;
        const bx = fracX * w;
        this._evalBodyOffset(vFull, fracX - 0.5, tmp);
        data[ptr++] = bx + tmp.dx;
        data[ptr++] = by + tmp.dy;
      }
    }
    buf.update();
  }

  private _syncLiveHeadTransform(): void {
    const neck = { dx: 0, dy: 0 };
    const upper = { dx: 0, dy: 0 };
    this._evalBodyOffset(this._neckV, this._neckU, neck);
    this._evalBodyOffset(Math.max(0.04, this._neckV - 0.05), this._neckU, upper);

    this._headPivot.position.set(this._restPivotX + neck.dx, this._restPivotY + neck.dy);
    const spineTilt = ((upper.dx - neck.dx) / (0.05 * Math.max(1, this._srcH))) * 0.72;
    this._headPivot.rotation = clamp(spineTilt + this._kHeadTilt, -0.052, 0.052);
  }

  private _startFace(mode: Exclude<FaceMode, 'idle'>): void {
    this._faceMode = mode;
    this._faceCursor = 0;
  }

  private _updateLiveFace(dt: number): void {
    if (this._frameTextures.length === 0) return;

    if (this._faceMode === 'idle') {
      this._blinkWait -= dt;
      if (this._blinkWait <= 0) {
        this._startFace('blink');
        this._pendingDoubleBlink = Math.random() < 0.24;
        return;
      }

      if (this._feverActive) {
        // 爆单态持续优雅明媚微笑循环
        this._feverCursor = (this._feverCursor + dt / 0.24) % LP_FEVER_LOOP_SEQ.length;
        const i0 = Math.floor(this._feverCursor);
        const i1 = (i0 + 1) % LP_FEVER_LOOP_SEQ.length;
        const f = this._feverCursor - i0;
        const blend = f * f * (3 - 2 * f);
        this._setCrossfade(LP_FEVER_LOOP_SEQ[i0], LP_FEVER_LOOP_SEQ[i1], blend);
      } else {
        this._setCrossfade(0, 0, 0);
      }
      return;
    }

    const cfg = FACE_CFG[this._faceMode];
    this._faceCursor += dt / cfg.stepSec;
    const maxStep = cfg.seq.length - 1;

    if (this._faceCursor >= maxStep) {
      const finished = this._faceMode;
      this._faceMode = 'idle';
      this._faceCursor = 0;
      if (!this._feverActive) this._setCrossfade(0, 0, 0);

      if (finished === 'blink') {
        if (this._pendingDoubleBlink) {
          this._pendingDoubleBlink = false;
          this._blinkWait = 0.15;
        } else {
          this._blinkWait = this._feverActive ? 2.2 + Math.random() * 2.0 : 2.6 + Math.random() * 2.8;
        }
      } else {
        this._blinkWait = Math.max(this._blinkWait, 1.0);
      }
      return;
    }

    const idxA = Math.floor(this._faceCursor);
    const idxB = Math.min(maxStep, idxA + 1);
    const frac = this._faceCursor - idxA;
    const blend = cfg.linear ? frac : frac * frac * (3 - 2 * frac);
    this._setCrossfade(cfg.seq[idxA], cfg.seq[idxB], blend);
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

  private _buildLiveRig(figTex: PIXI.Texture, atlasTex: PIXI.Texture, meta: SuwanLiveAtlasMeta): void {
    this._releaseLiveTextures();

    const refW = figTex.width;
    const refH = figTex.height;
    this._srcW = refW;
    this._srcH = refH;

    const bodyTop = Math.max(0, Math.min(refH - 1, meta.y + meta.fh - meta.neckOverlap));
    const bodyH = Math.max(1, refH - bodyTop);
    this._bodyTop = bodyTop;
    this._bodyH = bodyH;

    this._bodySubTex = new PIXI.Texture(
      figTex.baseTexture,
      new PIXI.Rectangle(figTex.frame.x, figTex.frame.y + bodyTop, refW, bodyH),
    );
    this._bodyPlane.texture = this._bodySubTex;
    this._bodyPlane.textureUpdated();
    this._bodyPlane.position.set(-refW * 0.5, -bodyH);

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

    // 颈部枢轴落于底部 28px 余弦羽化过渡区中心，与柔体网格顶缘 0.00px 锁步
    const neckSrcX = meta.x + meta.fw * 0.5;
    const neckSrcY = bodyTop + meta.neckOverlap * 0.45;
    this._neckV = neckSrcY / Math.max(1, refH);
    this._neckU = neckSrcX / Math.max(1, refW) - 0.5;
    this._restPivotX = neckSrcX - refW * 0.5;
    this._restPivotY = neckSrcY - refH;

    const localHeadX = meta.x - neckSrcX;
    const localHeadY = meta.y - neckSrcY;
    this._headA.position.set(localHeadX, localHeadY);
    this._headB.position.set(localHeadX, localHeadY);

    this._liveReady = true;
    this._fullPlane.visible = false;
    this._blinkSprite.visible = false;
    this._bodyPlane.visible = true;
    this._headPivot.visible = true;

    this._deformPlane(this._bodyPlane, refW, bodyH, bodyTop);
    this._syncLiveHeadTransform();
    this._setCrossfade(0, 0, 0);
  }

  private _updateFallbackBlink(dt: number): void {
    if (!isTextureReady(this._blinkSprite.texture)) return;
    const meta = SUWAN_BLINK_PATCHES[this._outfitId];
    if (meta) {
      const face = { dx: 0, dy: 0 };
      const vFace = (meta.y + meta.h * 0.5) / Math.max(1, this._srcH);
      const uFace = (meta.x + meta.w * 0.5) / Math.max(1, this._srcW) - 0.5;
      this._evalBodyOffset(vFace, uFace, face);
      this._alignFallbackBlink(face.dx, face.dy);
    }

    if (this._fallbackBlinkPhase >= 0) {
      this._fallbackBlinkPhase += dt;
      if (this._fallbackBlinkPhase >= BLINK_TOTAL_SEC) {
        this._fallbackBlinkPhase = -1;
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
        if (this._fallbackBlinkPhase < BLINK_CLOSE_SEC) {
          this._blinkSprite.alpha = this._fallbackBlinkPhase / BLINK_CLOSE_SEC;
        } else if (this._fallbackBlinkPhase < BLINK_CLOSE_SEC + BLINK_HOLD_SEC) {
          this._blinkSprite.alpha = 1;
        } else {
          const t = (this._fallbackBlinkPhase - BLINK_CLOSE_SEC - BLINK_HOLD_SEC) / BLINK_OPEN_SEC;
          this._blinkSprite.alpha = Math.max(0, 1 - t);
        }
      }
    } else {
      this._blinkWait -= dt;
      if (this._blinkWait <= 0) {
        this._fallbackBlinkPhase = 0;
        this._pendingDoubleBlink = Math.random() < 0.22;
      }
    }
  }

  private _alignFallbackBlink(dx: number, dy: number): void {
    const meta = SUWAN_BLINK_PATCHES[this._outfitId];
    if (!meta) return;
    const refW = this._srcW > 1 ? this._srcW : meta.imgW;
    const refH = this._srcH > 1 ? this._srcH : meta.imgH;
    this._blinkSprite.position.set(meta.x - refW * 0.5 + dx, meta.y - refH + dy);
  }

  private _applyScale(): void {
    if (this._srcW <= 0 || this._srcH <= 0) return;
    this._baseScale = Math.min(this._targetH / this._srcH, this._maxW / this._srcW);
    this._rig.scale.set(this._baseScale, this._baseScale);
  }

  private _releaseLiveTextures(): void {
    if (this._bodySubTex) {
      this._bodySubTex.destroy(false);
      this._bodySubTex = null;
    }
    for (const t of this._frameTextures) t.destroy(false);
    this._frameTextures = [];
  }

  override destroy(options?: boolean | PIXI.IDestroyOptions): void {
    this._releaseLiveTextures();
    super.destroy(options);
  }
}
