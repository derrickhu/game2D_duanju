/**
 * 主舞台（v20 纯净女主 C 位活体动作舞台）：
 * 1. 核心女主采用 `AnimatedFrameActor`：1335px 原画 SimplePlane 柔体网格（自然胸廓呼吸、换重心 S 型微摆、裙摆/披风/长发微风波动）
 *    + Colab LivePortrait 16 帧多表情活体头（弧形眨眼、俏皮 wink、明媚甜笑、灵动回眸）+ 自主待机/点击/升级/爆单走秀动作编排；
 * 2. 首页纯粹展示苏晚单人 C 位，不堆叠陪站男主，画面高级通透；
 * 3. 对象池物理撒钱喷泉 + 金色冲击波 + 3D 翻滚钞票/星钻/花瓣 + 暴击屏幕微震。
 */
import * as PIXI from 'pixi.js';
import {
  P0_ASSETS,
  outfitFigurePath,
  outfitScenePath,
} from '@/data/art';
import { Game } from '@/core/Game';
import type { OutfitId } from '@/data/world';
import { AnimatedFrameActor } from './AnimatedFrameActor';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { verticalGradientTexture } from '@/ui/theme';
import { applyFit, fitCover, gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

interface Mote {
  g: PIXI.Graphics;
  x: number;
  y: number;
  vy: number;
  amp: number;
  phase: number;
  maxAlpha: number;
}

interface BurstParticle {
  sp: PIXI.Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotSpeed: number;
  flipPhase: number;
  flipSpeed: number;
  baseScale: number;
  life: number;
  maxLife: number;
  /** 若设置目标钱包坐标，则到达抛物线顶点后向顶部现金槽加速吸纳 */
  targetX?: number;
  targetY?: number;
  homing: boolean;
}

interface ShockRing {
  g: PIXI.Graphics;
  t: number;
  dur: number;
  maxR: number;
  color: number;
}

const GRAVITY = 1580;
const MAX_PARTICLES = 56;

export class LivingStage extends PIXI.Container {
  private readonly _shakeRoot = new PIXI.Container();
  private readonly _bgSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _backGlow = new PIXI.Graphics();
  private readonly _sunRay = new PIXI.Sprite();
  private readonly _figureShadow = new PIXI.Graphics();
  private readonly _figureActor = new AnimatedFrameActor();
  private readonly _vfxLayer = new PIXI.Container();
  private readonly _ringLayer = new PIXI.Container();
  private readonly _particleLayer = new PIXI.Container();

  private _outfit: OutfitId = 'tee';
  private _time = 0;
  private _figureBaseY = 1120;
  private _stageTop = 196;
  private _stageBottom = 1110;
  private _shakeTimer = 0;
  private _shakeMag = 0;
  private _feverActive = false;
  private _celebrateGlow = 0;

  private readonly _motes: Mote[] = [];
  private readonly _particles: BurstParticle[] = [];
  private readonly _rings: ShockRing[] = [];
  private _onCoinArriveWallet: (() => void) | null = null;

  constructor(onStageTap: (e: PIXI.FederatedPointerEvent) => void) {
    super();

    this._sunRay.texture = verticalGradientTexture(0xFFF6D2, 0xFFE8A3, 0xFFE8A3, 64);
    this._sunRay.anchor.set(0.5, 0);
    this._sunRay.rotation = -0.32;
    this._sunRay.alpha = 0.13;
    this._sunRay.blendMode = PIXI.BLEND_MODES.ADD;

    this._shakeRoot.addChild(
      this._bgSprite,
      this._sunRay,
      this._backGlow,
      this._figureShadow,
      this._figureActor,
      this._vfxLayer,
      this._ringLayer,
      this._particleLayer,
    );
    this.addChild(this._shakeRoot);

    this._initMotes();
    // 预热 P0 喷泉粒子贴图
    gameTexture(P0_ASSETS.fxCashBundle);
    gameTexture(P0_ASSETS.fxGoldGem);
    gameTexture(P0_ASSETS.fxRosePetal);
    gameTexture(P0_ASSETS.fxStarSpark);

    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointerdown', onStageTap);
  }

  get figureTexture(): PIXI.Texture {
    return this._figureActor.fallbackTexture;
  }

  get isDynamicActive(): boolean {
    return this._figureActor.isDynamicActive;
  }

  setCoinArriveCallback(cb: (() => void) | null): void {
    this._onCoinArriveWallet = cb;
  }

  setStageBounds(top: number, bottom: number): void {
    this._stageTop = top;
    this._stageBottom = bottom;
    this._layoutFigures();
  }

  setDanceEnabled(enabled: boolean): void {
    this._figureActor.setDanceEnabled(enabled);
  }

  setFeverActive(active: boolean): void {
    this._feverActive = active;
    this._figureActor.setFeverDance(active);
  }

  setOutfit(id: OutfitId, onFigureReady?: (tex: PIXI.Texture) => void): void {
    this._outfit = id;
    const bgPath = outfitScenePath(id);
    const figPath = outfitFigurePath(id);

    const applyBg = (): void => {
      if (this.destroyed || this._outfit !== id) return;
      const tex = gameTexture(bgPath);
      if (!isTextureReady(tex)) return;
      this._bgSprite.texture = tex;
      this.relayout();
    };
    if (isTextureReady(gameTexture(bgPath))) applyBg();
    else whenTextureReady(bgPath, applyBg);

    this._figureActor.loadOutfit(id, figPath, (tex) => {
      this._layoutFigures();
      onFigureReady?.(tex);
    });
    this._layoutFigures();
  }

  relayout(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this.hitArea = new PIXI.Rectangle(0, 0, W, H);

    if (isTextureReady(this._bgSprite.texture)) {
      applyFit(this._bgSprite, fitCover(this._bgSprite.texture.width, this._bgSprite.texture.height, W, H));
    }

    this._sunRay.position.set(W * 0.24, -40);
    this._sunRay.width = W * 0.54;
    this._sunRay.height = H * 0.58;

    this._backGlow.clear()
      .beginFill(0xFFF3D1, 0.14)
      .drawEllipse(W / 2, (this._stageTop + this._stageBottom) * 0.46, 230, 350)
      .endFill();

    this._layoutFigures();
  }

  private _layoutFigures(): void {
    const W = Game.logicWidth;
    const stageH = Math.max(360, this._stageBottom - this._stageTop);
    const targetH = Math.min(stageH * 1.12, 1080);
    const headTopY = this._stageTop + Math.max(18, stageH * 0.04);

    this._figureActor.setLayoutConstraints(targetH, W - 210);
    this._figureBaseY = headTopY + targetH;
    this._figureActor.position.set(W / 2, this._figureBaseY);

    this._figureShadow.clear()
      .beginFill(0x2B1910, 0.26)
      .drawEllipse(W / 2, this._figureBaseY - 12, 108, 22)
      .endFill();
  }

  /** 点击主舞台/接待顾客/自动营业脉冲：触发柔和微响应 + 物理钞票喷泉 + 冲击波 */
  triggerJoyReaction(
    globalPos?: PIXI.Point,
    walletTarget?: PIXI.Point,
    burstCount = 8,
    isCrit = false,
  ): void {
    this._figureActor.triggerTapCheer(isCrit);

    if (isCrit) {
      this._shakeTimer = 0.13;
      this._shakeMag = 4.2;
    } else {
      this._shakeTimer = Math.max(this._shakeTimer, 0.06);
      this._shakeMag = Math.max(this._shakeMag, 1.4);
    }

    const W = Game.logicWidth;
    const origin = globalPos
      ? this.toLocal(globalPos)
      : new PIXI.Point(W * (0.42 + Math.random() * 0.16), (this._stageTop + this._stageBottom) * 0.48);
    const dst = walletTarget ? this.toLocal(walletTarget) : undefined;

    this._spawnShockRing(origin.x, origin.y, isCrit ? 0xFFD95A : 0xFFE8A3, isCrit ? 128 : 84);
    if (burstCount > 0) {
      this._spawnFountain(origin.x, origin.y, dst, Math.max(4, burstCount), isCrit);
    }
  }

  /** 手艺升级 / 大奖中奖触发双倍喷泉礼花 */
  triggerUpgradeCelebration(globalPos?: PIXI.Point, walletTarget?: PIXI.Point): void {
    this._figureActor.triggerUpgradeJoy();
    this._celebrateGlow = 1;
    this._shakeTimer = 0.16;
    this._shakeMag = 4.8;

    const W = Game.logicWidth;
    const origin = globalPos
      ? this.toLocal(globalPos)
      : new PIXI.Point(W / 2, (this._stageTop + this._stageBottom) * 0.45);
    const dst = walletTarget ? this.toLocal(walletTarget) : undefined;
    this._spawnShockRing(origin.x, origin.y, 0xFFB800, 160);
    this._spawnFountain(origin.x, origin.y, dst, 16, true);
  }

  update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this._time += clampedDt;

    this._figureActor.update(clampedDt);
    this._sunRay.alpha = (this._feverActive ? 0.15 : 0.10) + Math.sin(this._time * 1.2) * 0.04;
    if (this._celebrateGlow > 0) {
      this._celebrateGlow = Math.max(0, this._celebrateGlow - clampedDt * 0.72);
    }
    this._backGlow.alpha =
      (this._feverActive ? 1.28 : 0.92) +
      Math.sin(this._time * 1.68) * 0.14 +
      this._celebrateGlow * 0.55;

    // 暴击/升级屏幕短促微震
    if (this._shakeTimer > 0) {
      this._shakeTimer = Math.max(0, this._shakeTimer - clampedDt);
      const decay = this._shakeTimer / 0.16;
      this._shakeRoot.position.set(
        (Math.random() - 0.5) * 2 * this._shakeMag * decay,
        (Math.random() - 0.5) * 2 * this._shakeMag * decay,
      );
    } else if (this._shakeRoot.x !== 0 || this._shakeRoot.y !== 0) {
      this._shakeRoot.position.set(0, 0);
    }

    // 漂浮星尘微粒
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    for (const m of this._motes) {
      m.y -= m.vy * clampedDt;
      if (m.y < H * 0.14) {
        m.y = H * 0.78;
        m.x = W * (0.12 + Math.random() * 0.76);
      }
      m.g.position.set(m.x + Math.sin(this._time * 1.7 + m.phase) * m.amp, m.y);
      m.g.alpha = m.maxAlpha * (0.55 + 0.45 * Math.sin(this._time * 2.6 + m.phase));
    }

    // 金色冲击波环扩散
    for (let i = this._rings.length - 1; i >= 0; i--) {
      const r = this._rings[i];
      r.t += clampedDt / r.dur;
      if (r.t >= 1) {
        r.g.destroy();
        this._rings.splice(i, 1);
        continue;
      }
      const ease = 1 - (1 - r.t) * (1 - r.t);
      const rad = 16 + r.maxR * ease;
      const alpha = (1 - r.t) * 0.85;
      r.g.clear()
        .lineStyle(5 * (1 - r.t * 0.6), r.color, alpha)
        .drawCircle(0, 0, rad)
        .lineStyle(2, 0xFFFFFF, alpha * 0.9)
        .drawCircle(0, 0, rad * 0.76);
    }

    // 物理抛物线钞票/金钻/花瓣喷泉更新
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const pt = this._particles[i];
      pt.life += clampedDt;
      if (pt.life >= pt.maxLife) {
        pt.sp.destroy();
        this._particles.splice(i, 1);
        continue;
      }

      if (pt.homing && pt.targetX !== undefined && pt.targetY !== undefined && pt.life > 0.24) {
        const dx = pt.targetX - pt.x;
        const dy = pt.targetY - pt.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 26) {
          pt.sp.destroy();
          this._particles.splice(i, 1);
          this._onCoinArriveWallet?.();
          continue;
        }
        const pull = Math.min(1, clampedDt * 12);
        pt.x += dx * pull;
        pt.y += dy * pull;
        pt.sp.scale.set(pt.baseScale * (0.55 + 0.45 * Math.min(1, dist / 240)));
      } else {
        pt.vy += GRAVITY * clampedDt;
        pt.x += pt.vx * clampedDt;
        pt.y += pt.vy * clampedDt;
        pt.flipPhase += pt.flipSpeed * clampedDt;
        const flipX = Math.cos(pt.flipPhase);
        pt.sp.scale.set(pt.baseScale * (Math.abs(flipX) < 0.2 ? 0.2 : flipX), pt.baseScale);
      }

      pt.sp.position.set(pt.x, pt.y);
      pt.sp.rotation += pt.rotSpeed * clampedDt;
      const rem = 1 - pt.life / pt.maxLife;
      pt.sp.alpha = rem < 0.25 ? rem / 0.25 : 1;
    }
  }

  private _initMotes(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    for (let i = 0; i < 16; i++) {
      const g = new PIXI.Graphics();
      if (i % 3 === 0) {
        drawDiamondStar(g, 0, 0, 5 + (i % 3) * 1.6, 0xFFF4C4, 0.92);
      } else {
        g.beginFill(0xFFF3C8, 0.85).drawCircle(0, 0, 2.4 + (i % 3) * 1.2).endFill();
      }
      const m: Mote = {
        g,
        x: W * (0.12 + Math.random() * 0.76),
        y: H * (0.20 + Math.random() * 0.56),
        vy: 16 + Math.random() * 18,
        amp: 8 + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
        maxAlpha: 0.42 + Math.random() * 0.34,
      };
      this._vfxLayer.addChild(g);
      this._motes.push(m);
    }
  }

  private _spawnShockRing(x: number, y: number, color: number, maxR: number): void {
    const g = new PIXI.Graphics();
    g.position.set(x, y);
    g.blendMode = PIXI.BLEND_MODES.ADD;
    this._ringLayer.addChild(g);
    this._rings.push({ g, t: 0, dur: 0.28, maxR, color });
  }

  private _spawnFountain(x: number, y: number, walletDst: PIXI.Point | undefined, count: number, isCrit: boolean): void {
    const texPool = [
      { path: P0_ASSETS.fxCashBundle, size: isCrit ? 62 : 52 },
      { path: P0_ASSETS.fxCashBundle, size: isCrit ? 58 : 48 },
      { path: P0_ASSETS.fxGoldGem, size: isCrit ? 48 : 40 },
      { path: P0_ASSETS.fxRosePetal, size: isCrit ? 42 : 34 },
      { path: P0_ASSETS.fxStarSpark, size: isCrit ? 44 : 34 },
    ];

    for (let i = 0; i < count; i++) {
      if (this._particles.length >= MAX_PARTICLES) {
        const oldest = this._particles.shift();
        oldest?.sp.destroy();
      }
      const pick = texPool[i % texPool.length];
      const tex = gameTexture(pick.path);
      const sp = new PIXI.Sprite(tex);
      sp.anchor.set(0.5);
      const baseScale = isTextureReady(tex) ? pick.size / Math.max(tex.width, tex.height) : 0.42;
      sp.scale.set(baseScale);
      sp.position.set(x, y);
      this._particleLayer.addChild(sp);

      // 扇形向上喷射初速度（真实物理抛物线撒钱！）
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.45;
      const speed = (isCrit ? 520 : 410) + Math.random() * 340;
      const homing = Boolean(walletDst && i < Math.min(3, count));

      this._particles.push({
        sp,
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        rotSpeed: (Math.random() - 0.5) * 12,
        flipPhase: Math.random() * Math.PI * 2,
        flipSpeed: 7 + Math.random() * 8,
        baseScale,
        life: 0,
        maxLife: homing ? 0.92 : 0.72 + Math.random() * 0.28,
        targetX: walletDst?.x,
        targetY: walletDst?.y,
        homing,
      });
    }
  }
}
