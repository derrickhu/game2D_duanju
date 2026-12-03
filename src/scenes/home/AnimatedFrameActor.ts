/**
 * 全 9 套服装角色控制器（v17 原画高清立绘 + 方案 A：See-Through 混合高清层级骨骼 Demo）：
 * - 对已在 `SUWAN_RIGS` 中配置拆件骨骼的服装（当前仅 `tee` 做单套真机验证），在全部 8 张 CDN 拆件加载就绪后
 *   自动无缝切换为纯 PixiJS 原生层级骨架（后发 / 锁定鞋底的下身 / 独立左右肩臂 / 躯干 / 圆柱颈 / 1330px 原画高清头 + v17 眨眼 / 次级弹簧物理前刘海），
 *   100% 保持原画精致颜，同时实现真实歪头、发丝二阶弹簧摆动与双臂自然呼吸/点击抬臂互动；
 * - 其余未配置骨骼的 8 套服装及 CDN 加载过渡期，100% 保持原版 v17 1335px 锐利静态原画 + 局部闭眼贴片 + 克制微呼吸。
 */
import * as PIXI from 'pixi.js';
import { SUWAN_BLINK_PATCHES } from '@/data/suwanBlinkMeta';
import { SUWAN_RIGS, type RigPartMeta, type SuwanRigMeta, type SuwanRigPartKey } from '@/data/suwanRigMeta';
import type { OutfitId } from '@/data/world';
import { gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

const BLINK_CLOSE_SEC = 0.04;
const BLINK_HOLD_SEC = 0.085;
const BLINK_OPEN_SEC = 0.045;
const BLINK_TOTAL_SEC = BLINK_CLOSE_SEC + BLINK_HOLD_SEC + BLINK_OPEN_SEC;

const DEG = Math.PI / 180;

const RIG_KEYS: readonly SuwanRigPartKey[] = [
  'back_hair',
  'lower_body',
  'left_arm',
  'right_arm',
  'torso',
  'neck',
  'head',
  'front_hair',
];

interface BoneNodes {
  root: PIXI.Container;
  backHairBone: PIXI.Container;
  upperBodyBone: PIXI.Container;
  leftArmBone: PIXI.Container;
  rightArmBone: PIXI.Container;
  neckBone: PIXI.Container;
  headBone: PIXI.Container;
  frontHairBone: PIXI.Container;
  blinkSprite: PIXI.Sprite;
  /** 静息坐标（用于 back_hair 与 headBone/upperBody 精确零漂移同步） */
  upperRestX: number;
  upperRestY: number;
  headRelX: number;
  headRelY: number;
  backHairFromHeadX: number;
  backHairFromHeadY: number;
}

type RigAction = 'none' | 'idle_tilt' | 'tap' | 'upgrade';

export class AnimatedFrameActor extends PIXI.Container {
  private readonly _rig = new PIXI.Container();
  private readonly _baseSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _blinkSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);

  private _bones: BoneNodes | null = null;
  private _rigActive = false;
  private _loadToken = 0;

  private _outfitId: OutfitId = 'tee';
  private _fallbackPath = '';
  private _targetH = 820;
  private _maxW = 540;
  private _baseScale = 1;
  private _breathEnabled = true;
  private _feverActive = false;

  private _time = 0;
  private _tapPulse = 0;
  private _blinkWait = 1.4;
  private _blinkPhase = -1;
  private _pendingDoubleBlink = false;

  // 骨骼动作与二阶弹簧发丝物理状态
  private _action: RigAction = 'none';
  private _actionT = 0;
  private _actionDur = 1;
  private _actionDir = 1;
  private _idleTiltWait = 4.6;
  private _frontHairAng = 0;
  private _frontHairVel = 0;
  private _backHairAng = 0;
  private _backHairVel = 0;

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
    return this._rigActive || isTextureReady(this._blinkSprite.texture);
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

  setFeverDance(active: boolean): void {
    this._feverActive = active;
  }

  loadOutfit(id: OutfitId, figurePath: string, onFigureReady?: (tex: PIXI.Texture) => void): void {
    this._loadToken++;
    const token = this._loadToken;
    this._outfitId = id;
    this._fallbackPath = figurePath;

    this._destroyBones();
    this._baseSprite.visible = true;
    this._blinkSprite.visible = false;
    this._blinkSprite.alpha = 0;
    this._blinkPhase = -1;
    this._blinkWait = 1.2 + Math.random() * 1.4;
    this._pendingDoubleBlink = false;
    this._action = 'none';
    this._idleTiltWait = 4.2 + Math.random() * 2.4;
    this._frontHairAng = 0;
    this._frontHairVel = 0;
    this._backHairAng = 0;
    this._backHairVel = 0;

    const applyBase = (): void => {
      if (this.destroyed || this._loadToken !== token) return;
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

    const blinkMeta = SUWAN_BLINK_PATCHES[id];
    if (blinkMeta) {
      const applyBlink = (): void => {
        if (this.destroyed || this._loadToken !== token) return;
        const bTex = gameTexture(blinkMeta.path);
        if (!isTextureReady(bTex)) return;
        this._blinkSprite.texture = bTex;
        this._alignBlinkOverlay();
        if (this._bones) this._bones.blinkSprite.texture = bTex;
      };
      const bTex = gameTexture(blinkMeta.path);
      if (isTextureReady(bTex)) applyBlink();
      else whenTextureReady(blinkMeta.path, applyBlink);
    }

    // 若当前服装已配置 See-Through 混合高清层级骨骼，后台预拉全部 8 张拆件，齐备后零闪切接入
    const rigMeta = SUWAN_RIGS[id];
    if (rigMeta) {
      this._loadRigParts(token, id, rigMeta);
    }
  }

  /** 点击主舞台：骨骼版触发优雅轻盈抬臂与柔美偏头，静态版保持柔和微起伏 */
  triggerTapCheer(): void {
    this._tapPulse = 1;
    if (this._rigActive && this._action !== 'upgrade') {
      this._actionDir = -this._actionDir;
      this._action = 'tap';
      this._actionT = 0;
      this._actionDur = 0.52;
      this._idleTiltWait = 5.4 + Math.random() * 2.8;
    }
  }

  /** 手艺升级 / 大奖欢呼：骨骼版触发舒展欢迎双臂与女王提气致意 */
  triggerUpgradeJoy(): void {
    this._tapPulse = 1;
    if (this._rigActive) {
      this._actionDir = -this._actionDir;
      this._action = 'upgrade';
      this._actionT = 0;
      this._actionDur = 1.38;
      this._idleTiltWait = 6.2 + Math.random() * 2.8;
    }
  }

  update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this._time += clamped;

    const blinkAlpha = this._stepBlinkEnvelope(clamped);

    if (this._rigActive && this._bones) {
      this._updateBoneRig(clamped, blinkAlpha);
      return;
    }

    // ── 未启用拆件骨骼的服装：100% 保持原版 v17 极克制端庄呼吸 + 局部眨眼 ──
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

    if (isTextureReady(this._blinkSprite.texture)) {
      this._blinkSprite.visible = blinkAlpha > 0.005;
      this._blinkSprite.alpha = blinkAlpha;
    }
  }

  private _updateBoneRig(dt: number, blinkAlpha: number): void {
    const b = this._bones!;
    this._rig.position.set(0, 0);
    this._rig.scale.set(this._baseScale, this._baseScale);
    this._rig.rotation = 0;

    let torsoDy = 0;
    let torsoRot = 0;
    let torsoScaleY = 1;
    let headRot = 0;
    let leftArmOut = 0; // 正值 = 向画面左侧（外侧）轻抬
    let rightArmOut = 0; // 负值 = 向画面右侧（外侧）轻抬
    let breeze = 0;

    if (this._breathEnabled) {
      const br = Math.sin(this._time * 1.62);
      const brLag = Math.sin(this._time * 1.62 - 0.38);
      // 柔和胸廓呼吸 + 极自然双肩微张合 + 轻缓头部律动
      torsoDy = -2.6 * br;
      torsoScaleY = 1 + 0.0032 * br;
      torsoRot = Math.sin(this._time * 0.68) * 0.45 * DEG;
      headRot = Math.sin(this._time * 0.62) * 1.35 * DEG;
      const idleArm = (0.8 + 0.65 * brLag) * DEG;
      leftArmOut = idleArm;
      rightArmOut = -idleArm;
      breeze = (Math.sin(this._time * 1.28) * 0.95 + Math.sin(this._time * 2.35) * 0.42) * DEG;

      // 爆单态：端庄明快的肩臂律动与发丝轻扬
      if (this._feverActive) {
        const fv = Math.sin(this._time * 2.6);
        torsoDy += -Math.abs(fv) * 3.8;
        torsoRot += fv * 0.85 * DEG;
        headRot += Math.sin(this._time * 2.6 - 0.4) * 2.4 * DEG;
        const fvArm = (2.8 + 2.2 * Math.abs(fv)) * DEG;
        leftArmOut += fvArm;
        rightArmOut -= fvArm;
        breeze += Math.sin(this._time * 3.1) * 1.4 * DEG;
      }

      // 自主待机小动作（每 6~10 秒优雅轻歪头 + 微提臂，自然生动）
      if (this._action === 'none' && !this._feverActive) {
        this._idleTiltWait -= dt;
        if (this._idleTiltWait <= 0) {
          this._actionDir = -this._actionDir;
          this._action = 'idle_tilt';
          this._actionT = 0;
          this._actionDur = 2.4;
          this._idleTiltWait = 6.2 + Math.random() * 3.8;
          if (this._blinkPhase < 0) {
            this._blinkPhase = 0;
            this._pendingDoubleBlink = Math.random() < 0.35;
          }
        }
      }

      // 动作状态机叠加
      if (this._action !== 'none') {
        this._actionT += dt;
        const p = Math.min(1, this._actionT / this._actionDur);
        if (this._action === 'idle_tilt') {
          const env = Math.sin(p * Math.PI);
          const smooth = env * env;
          headRot += this._actionDir * 3.8 * DEG * smooth;
          torsoRot += this._actionDir * 0.65 * DEG * smooth;
          torsoDy += -2.0 * smooth;
          leftArmOut += 2.6 * DEG * smooth;
          rightArmOut -= 2.6 * DEG * smooth;
          breeze += this._actionDir * 1.2 * DEG * env;
        } else if (this._action === 'tap') {
          const dip = p < 0.24 ? Math.sin((p / 0.24) * Math.PI) * 3.2 : 0;
          const lift = p >= 0.16 ? -Math.sin(((p - 0.16) / 0.84) * Math.PI) * 6.5 : 0;
          const env = Math.sin(p * Math.PI);
          torsoDy += dip + lift;
          torsoRot += this._actionDir * 0.9 * DEG * env;
          headRot += this._actionDir * 3.2 * DEG * env;
          leftArmOut += (6.2 + (this._actionDir > 0 ? 1.8 : 0)) * DEG * env;
          rightArmOut -= (6.2 + (this._actionDir < 0 ? 1.8 : 0)) * DEG * env;
          breeze += this._actionDir * 1.8 * DEG * env;
        } else if (this._action === 'upgrade') {
          if (p < 0.24) {
            const t1 = Math.sin((p / 0.24) * Math.PI * 0.5);
            torsoDy += 5.5 * t1;
            headRot += -this._actionDir * 2.2 * DEG * t1;
          } else {
            const q = (p - 0.24) / 0.76;
            const env = Math.sin(q * Math.PI);
            const settle = (1 - Math.min(1, q / 0.22)) * 5.5;
            torsoDy += settle - 9.0 * env;
            torsoRot += this._actionDir * 1.25 * DEG * env;
            headRot += this._actionDir * 4.2 * DEG * env;
            leftArmOut += 13.5 * DEG * env;
            rightArmOut -= 12.0 * DEG * env;
            breeze += this._actionDir * 2.6 * DEG * env;
          }
        }
        if (p >= 1) this._action = 'none';
      }
    }

    // 1. 躯干与双臂层级骨骼变换（双脚 lower_body 100% 锁死地面不动）
    b.upperBodyBone.position.set(b.upperRestX, b.upperRestY + torsoDy);
    b.upperBodyBone.rotation = torsoRot;
    b.upperBodyBone.scale.set(1, torsoScaleY);

    b.leftArmBone.rotation = leftArmOut;
    b.rightArmBone.rotation = rightArmOut;

    // 2. 颈部与头部（35% 颈部承托 + 100% 头部转动，原画高清五官与 v17 眨眼零漂移随动）
    b.neckBone.rotation = headRot * 0.35;
    b.headBone.rotation = headRot;

    if (isTextureReady(b.blinkSprite.texture)) {
      b.blinkSprite.visible = blinkAlpha > 0.005;
      b.blinkSprite.alpha = blinkAlpha;
    }

    // 3. 前刘海 & 后发二阶阻尼弹簧物理（受重力垂坠倾向 + 歪头惯性滞后 + 柔风微摆）
    const totalHeadWorldRot = torsoRot + headRot;
    const targetFront = -totalHeadWorldRot * 0.32 + breeze * 0.9;
    const fAcc = (targetFront - this._frontHairAng) * 44 - this._frontHairVel * 8.4;
    this._frontHairVel += fAcc * dt;
    this._frontHairAng += this._frontHairVel * dt;
    b.frontHairBone.rotation = Math.max(-3.8 * DEG, Math.min(3.8 * DEG, this._frontHairAng));

    const targetBackLag = -totalHeadWorldRot * 0.25 + breeze * 0.85;
    const bAcc = (targetBackLag - this._backHairAng) * 38 - this._backHairVel * 8.6;
    this._backHairVel += bAcc * dt;
    this._backHairAng += this._backHairVel * dt;
    const clampedBackLag = Math.max(-2.6 * DEG, Math.min(2.6 * DEG, this._backHairAng));

    // 后发（Z=0 位于躯干后方）先跟随 headBone 绕颈枢轴旋转，再随 upperBodyBone 缩放/旋转/位移，实现发冠与耳际 0.00px 贴合
    const cosH = Math.cos(headRot);
    const sinH = Math.sin(headRot);
    const ux = b.headRelX + (b.backHairFromHeadX * cosH - b.backHairFromHeadY * sinH);
    const uy = (b.headRelY + (b.backHairFromHeadX * sinH + b.backHairFromHeadY * cosH)) * torsoScaleY;
    const cosR = Math.cos(torsoRot);
    const sinR = Math.sin(torsoRot);
    b.backHairBone.position.set(
      b.upperRestX + (ux * cosR - uy * sinR),
      b.upperRestY + torsoDy + (ux * sinR + uy * cosR),
    );
    b.backHairBone.rotation = totalHeadWorldRot + clampedBackLag;
  }

  private _stepBlinkEnvelope(dt: number): number {
    const hasBlink = isTextureReady(this._blinkSprite.texture) || Boolean(this._bones && isTextureReady(this._bones.blinkSprite.texture));
    if (!hasBlink) return 0;

    if (this._blinkPhase >= 0) {
      this._blinkPhase += dt;
      if (this._blinkPhase >= BLINK_TOTAL_SEC) {
        this._blinkPhase = -1;
        if (this._pendingDoubleBlink) {
          this._pendingDoubleBlink = false;
          this._blinkWait = 0.14;
        } else {
          this._blinkWait = 2.8 + Math.random() * 2.6;
        }
        return 0;
      }
      if (this._blinkPhase < BLINK_CLOSE_SEC) return this._blinkPhase / BLINK_CLOSE_SEC;
      if (this._blinkPhase < BLINK_CLOSE_SEC + BLINK_HOLD_SEC) return 1;
      const t = (this._blinkPhase - BLINK_CLOSE_SEC - BLINK_HOLD_SEC) / BLINK_OPEN_SEC;
      return Math.max(0, 1 - t);
    }

    this._blinkWait -= dt;
    if (this._blinkWait <= 0) {
      this._blinkPhase = 0;
      this._pendingDoubleBlink = Math.random() < 0.22;
    }
    return 0;
  }

  private _loadRigParts(token: number, id: OutfitId, meta: SuwanRigMeta): void {
    const tryAssemble = (): void => {
      if (this.destroyed || this._loadToken !== token || this._rigActive) return;
      for (const k of RIG_KEYS) {
        if (!isTextureReady(gameTexture(meta.parts[k].path))) return;
      }
      this._assembleBones(id, meta);
    };

    for (const k of RIG_KEYS) {
      const p = meta.parts[k].path;
      if (!isTextureReady(gameTexture(p))) {
        whenTextureReady(p, tryAssemble);
      }
    }
    tryAssemble();
  }

  private _assembleBones(id: OutfitId, meta: SuwanRigMeta): void {
    this._destroyBones();

    const W = meta.canvasW;
    const H = meta.canvasH;
    const P = meta.parts;
    const toRigX = (x: number): number => x - W * 0.5;
    const toRigY = (y: number): number => y - H;

    const makePartSprite = (m: RigPartMeta, parentPivotX: number, parentPivotY: number): PIXI.Sprite => {
      const sp = new PIXI.Sprite(gameTexture(m.path));
      sp.position.set(m.x - parentPivotX, m.y - parentPivotY);
      return sp;
    };

    const root = new PIXI.Container();

    // Z=0: back_hair（独立同步于躯干后方）
    const backHairBone = new PIXI.Container();
    backHairBone.position.set(toRigX(P.back_hair.pivotX), toRigY(P.back_hair.pivotY));
    backHairBone.addChild(makePartSprite(P.back_hair, P.back_hair.pivotX, P.back_hair.pivotY));

    // Z=1: lower_body（双脚 100% 锁死地面）
    const lowerSprite = new PIXI.Sprite(gameTexture(P.lower_body.path));
    lowerSprite.position.set(toRigX(P.lower_body.x), toRigY(P.lower_body.y));

    // Z=2: upperBodyBone（以腰部为枢轴，挂载双臂、躯干、颈部、头部）
    const upperRestX = toRigX(P.torso.pivotX);
    const upperRestY = toRigY(P.torso.pivotY);
    const upperBodyBone = new PIXI.Container();
    upperBodyBone.position.set(upperRestX, upperRestY);

    const leftArmBone = new PIXI.Container();
    leftArmBone.position.set(P.left_arm.pivotX - P.torso.pivotX, P.left_arm.pivotY - P.torso.pivotY);
    leftArmBone.addChild(makePartSprite(P.left_arm, P.left_arm.pivotX, P.left_arm.pivotY));

    const rightArmBone = new PIXI.Container();
    rightArmBone.position.set(P.right_arm.pivotX - P.torso.pivotX, P.right_arm.pivotY - P.torso.pivotY);
    rightArmBone.addChild(makePartSprite(P.right_arm, P.right_arm.pivotX, P.right_arm.pivotY));

    const torsoSprite = makePartSprite(P.torso, P.torso.pivotX, P.torso.pivotY);

    const neckBone = new PIXI.Container();
    neckBone.position.set(P.neck.pivotX - P.torso.pivotX, P.neck.pivotY - P.torso.pivotY);
    neckBone.addChild(makePartSprite(P.neck, P.neck.pivotX, P.neck.pivotY));

    const headBone = new PIXI.Container();
    headBone.position.set(P.head.pivotX - P.torso.pivotX, P.head.pivotY - P.torso.pivotY);
    const headSprite = makePartSprite(P.head, P.head.pivotX, P.head.pivotY);

    // 复用 v17 高清眨眼贴片挂进 headBone，歪头时 0.00px 漂移
    const blinkMeta = SUWAN_BLINK_PATCHES[id];
    const blinkSprite = new PIXI.Sprite(blinkMeta ? gameTexture(blinkMeta.path) : PIXI.Texture.EMPTY);
    blinkSprite.anchor.set(0, 0);
    blinkSprite.alpha = 0;
    blinkSprite.visible = false;
    if (blinkMeta) {
      blinkSprite.position.set(blinkMeta.x - P.head.pivotX, blinkMeta.y - P.head.pivotY);
    }

    const frontHairBone = new PIXI.Container();
    frontHairBone.position.set(P.front_hair.pivotX - P.head.pivotX, P.front_hair.pivotY - P.head.pivotY);
    frontHairBone.addChild(makePartSprite(P.front_hair, P.front_hair.pivotX, P.front_hair.pivotY));

    headBone.addChild(headSprite, blinkSprite, frontHairBone);
    upperBodyBone.addChild(leftArmBone, rightArmBone, torsoSprite, neckBone, headBone);
    root.addChild(backHairBone, lowerSprite, upperBodyBone);
    this._rig.addChild(root);

    this._bones = {
      root,
      backHairBone,
      upperBodyBone,
      leftArmBone,
      rightArmBone,
      neckBone,
      headBone,
      frontHairBone,
      blinkSprite,
      upperRestX,
      upperRestY,
      headRelX: P.head.pivotX - P.torso.pivotX,
      headRelY: P.head.pivotY - P.torso.pivotY,
      backHairFromHeadX: P.back_hair.pivotX - P.head.pivotX,
      backHairFromHeadY: P.back_hair.pivotY - P.head.pivotY,
    };
    this._rigActive = true;
    this._baseSprite.visible = false;
    this._blinkSprite.visible = false;
    this._applyScale();
  }

  private _destroyBones(): void {
    if (this._bones) {
      this._bones.root.destroy({ children: true });
      this._bones = null;
    }
    this._rigActive = false;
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
    const rigMeta = this._rigActive ? SUWAN_RIGS[this._outfitId] : undefined;
    const tex = this._baseSprite.texture;
    const refW = rigMeta ? rigMeta.canvasW : isTextureReady(tex) ? tex.width : 0;
    const refH = rigMeta ? rigMeta.canvasH : isTextureReady(tex) ? tex.height : 0;
    if (refW <= 0 || refH <= 0) return;
    this._baseScale = Math.min(this._targetH / refH, this._maxW / refW);
    this._rig.scale.set(this._baseScale, this._baseScale);
  }

  override destroy(options?: boolean | PIXI.IDestroyOptions): void {
    this._destroyBones();
    super.destroy(options);
  }
}
