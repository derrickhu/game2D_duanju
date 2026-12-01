/**
 * 「✦ 新玩法开启」仪式感贺卡与图标飞入槽位动效（`FeatureUnlockModal`）：
 * 当爆品研发、千金衣橱、商业外勤、晚星风投操盘首次解锁时弹出；
 * 确认后玩法大图标缩小沿抛物线飞入侧边栏/底栏落座，并支持一键进入该玩法的首秀微引导。
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { Ease, TweenManager } from '@/core/TweenManager';
import { FEATURE_UNLOCK_META, type FeatureId } from '@/sim/featureUnlocks';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import {
  COLORS,
  drawCreamCard,
  makeOrnatePanel,
  makeRibbonHeader,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';

export class FeatureUnlockModal extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private readonly _rays = new PIXI.Graphics();
  private readonly _flyLayer = new PIXI.Container();

  private _activeFeature: FeatureId | null = null;
  private _onDismiss: ((featureId: FeatureId, goNow: boolean) => void) | null = null;
  private _resolveAnchor: (anchorId: string) => PIXI.DisplayObject | null;

  private readonly _tickFn = (): void => {
    this._rays.rotation += 0.008;
  };

  constructor(resolveAnchor: (anchorId: string) => PIXI.DisplayObject | null) {
    super();
    this._resolveAnchor = resolveAnchor;
    this.visible = false;
    this.zIndex = 212;
    this._dim.eventMode = 'static';
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card, this._flyLayer);
    OverlayManager.container.addChild(this);
  }

  get isShowing(): boolean {
    return this._activeFeature !== null;
  }

  show(featureId: FeatureId, onDismiss: (featureId: FeatureId, goNow: boolean) => void): void {
    this._activeFeature = featureId;
    this._onDismiss = onDismiss;
    this.visible = true;
    OverlayManager.bringToFront();

    Platform.vibrateShort('medium');
    AudioManager.play('level_up');
    this._renderCard(featureId);

    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);

    this._dim.alpha = 0;
    this._card.alpha = 1;
    this._card.scale.set(0.86);
    TweenManager.to({ target: this._dim, props: { alpha: 1 }, duration: 0.18, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.28, ease: Ease.easeOutBack });
  }

  private _renderCard(featureId: FeatureId): void {
    const meta = FEATURE_UNLOCK_META[featureId];
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    this._dim.clear().beginFill(0x24160C, 0.58).drawRect(0, 0, W, H).endFill();
    for (const c of this._card.removeChildren()) {
      if (c !== this._rays) c.destroy({ children: true });
    }

    const cw = 628;
    const ch = 636;
    this._card.position.set(W / 2, H / 2);

    const panel = makeOrnatePanel(cw, ch);
    panel.position.set(-cw / 2, -ch / 2);
    this._card.addChild(panel);

    const ribbon = makeRibbonHeader('✦ 新玩法开启 ✦', 460);
    ribbon.position.set(0, -ch / 2 + 12);
    this._card.addChild(ribbon);

    // 中心旋转金芒 + 白瓷描金底座 + 玩法彩色贴纸大图标
    const iconCenterY = -ch / 2 + 196;
    this._drawSunburst(this._rays, 138);
    this._rays.position.set(0, iconCenterY);
    this._card.addChild(this._rays);

    const medal = new PIXI.Graphics()
      .beginFill(0xFFF6DF, 0.98)
      .lineStyle(3.2, 0xDFB468, 1)
      .drawCircle(0, iconCenterY, 88)
      .endFill()
      .lineStyle(1.6, 0xFFFFFF, 0.92)
      .drawCircle(0, iconCenterY, 78);
    drawDiamondStar(medal, -86, iconCenterY - 56, 8, 0xFFE07D, 0.96);
    drawDiamondStar(medal, 88, iconCenterY - 44, 7, 0xE46C5E, 0.92);
    this._card.addChild(medal);

    const bigIcon = makeStickerSprite(meta.iconPath, 128, 128, true);
    bigIcon.position.set(0, iconCenterY);
    this._card.addChild(bigIcon);

    const title = makeText(meta.title, 30, COLORS.ink, true);
    title.anchor.set(0.5);
    title.position.set(0, -ch / 2 + 324);
    this._card.addChild(title);

    const sub = makeText(meta.subtitle, 18, COLORS.inkSoft, true);
    sub.anchor.set(0.5);
    sub.position.set(0, -ch / 2 + 368);
    if (sub.width > cw - 72) sub.scale.set((cw - 72) / sub.width);
    this._card.addChild(sub);

    const benefitCard = drawCreamCard(new PIXI.Graphics(), -(cw - 84) / 2, -ch / 2 + 410, cw - 84, 74, 22, {
      fill: 0xFFF5E6,
      borderColor: COLORS.rose,
      borderWidth: 2.0,
    });
    const benefitTxt = makeText(`✦ ${meta.benefitLine}`, 18, COLORS.roseDeep, true);
    benefitTxt.anchor.set(0.5);
    benefitTxt.position.set(0, -ch / 2 + 447);
    if (benefitTxt.width > cw - 116) benefitTxt.scale.set((cw - 116) / benefitTxt.width);
    this._card.addChild(benefitCard, benefitTxt);

    const btnY = ch / 2 - 64;
    const laterBtn = new Button({
      width: 224,
      height: 64,
      variant: 'cream',
      fontSize: 21,
      label: '稍后探索',
      onTap: () => this._closeWithFlyIn(false),
    });
    laterBtn.position.set(-132, btnY);

    const goBtn = new Button({
      width: 256,
      height: 64,
      variant: 'rose',
      fontSize: 22,
      label: '✦ 立即体验',
      onTap: () => this._closeWithFlyIn(true),
    });
    goBtn.position.set(124, btnY);

    this._card.addChild(laterBtn, goBtn);
  }

  private _closeWithFlyIn(goNow: boolean): void {
    const featureId = this._activeFeature;
    const cb = this._onDismiss;
    if (!featureId) return;
    this._activeFeature = null;
    this._onDismiss = null;
    Game.ticker.remove(this._tickFn);
    AudioManager.play('ui_click');

    const meta = FEATURE_UNLOCK_META[featureId];
    const targetNode = meta.flyTargetAnchor ? this._resolveAnchor(meta.flyTargetAnchor) : null;

    if (goNow || !targetNode || targetNode.destroyed || !targetNode.worldVisible) {
      this.visible = false;
      cb?.(featureId, goNow);
      return;
    }

    // 稍后探索时：贺卡淡出，大图标化作流光飞入主界面对应槽位！
    const sc = Math.max(0.001, Game.scale);
    const bounds = targetNode.getBounds();
    const destX = (bounds.x + bounds.width / 2) / sc;
    const destY = (bounds.y + bounds.height / 2) / sc;

    const startX = Game.logicWidth / 2;
    const startY = Game.logicHeight / 2 - 122;

    const flyer = new PIXI.Container();
    flyer.position.set(startX, startY);
    const glow = new PIXI.Graphics()
      .beginFill(0xFFE38E, 0.72)
      .drawCircle(0, 0, 52)
      .endFill();
    const sp = makeStickerSprite(meta.iconPath, 108, 108, true);
    flyer.addChild(glow, sp);
    this._flyLayer.addChild(flyer);

    TweenManager.to({ target: this._dim, props: { alpha: 0 }, duration: 0.22 });
    TweenManager.to({ target: this._card, props: { alpha: 0 }, duration: 0.16 });
    TweenManager.to({
      target: flyer,
      props: { x: destX, y: destY },
      duration: 0.42,
      ease: Ease.easeOutQuad,
    });
    TweenManager.to({
      target: flyer.scale,
      props: { x: 0.58, y: 0.58 },
      duration: 0.42,
      ease: Ease.easeOutQuad,
      onComplete: () => {
        AudioManager.play('coin_gain');
        this._spawnArrivalBurst(destX, destY, () => {
          flyer.destroy({ children: true });
          this.visible = false;
          cb?.(featureId, false);
        });
      },
    });
    flyer.visible = true;
  }

  private _spawnArrivalBurst(cx: number, cy: number, onDone: () => void): void {
    let finished = 0;
    const total = 6;
    for (let i = 0; i < total; i++) {
      const st = new PIXI.Graphics();
      drawDiamondStar(st, 0, 0, 8, i % 2 === 0 ? 0xFFE07D : 0xFF836E, 1);
      st.position.set(cx, cy);
      this._flyLayer.addChild(st);
      const ang = (Math.PI * 2 * i) / total;
      TweenManager.to({
        target: st,
        props: {
          x: cx + Math.cos(ang) * 52,
          y: cy + Math.sin(ang) * 52,
          alpha: 0,
        },
        duration: 0.28,
        ease: Ease.easeOutQuad,
        onComplete: () => {
          st.destroy();
          finished += 1;
          if (finished >= total) onDone();
        },
      });
    }
  }

  private _drawSunburst(g: PIXI.Graphics, radius: number): void {
    g.clear();
    const rays = 12;
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = a0 + (Math.PI / rays) * 0.48;
      g.beginFill(0xFFDA7B, 0.25)
        .moveTo(0, 0)
        .lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius)
        .lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius)
        .closePath()
        .endFill();
    }
  }
}
