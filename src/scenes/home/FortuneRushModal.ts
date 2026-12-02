/**
 * 豪门急单 · 财神撒金 ×10 商业弹窗（`FortuneRushModal`）：
 * - 打开瞬间播放 0.45s 财神金光弹跳降临动效；
 * - 顶部配备 5 档今日累计阶梯进度条（领取越多次，单次基础现金最高 +120%）；
 * - 居中高饱和红金圆盘 + 超大「十倍领取」流光金按钮 + 底部低调 1 倍直接领。
 */
import * as PIXI from 'pixi.js';
import { P0_ASSETS } from '@/data/art';
import { IAA_BALANCE } from '@/data/balance';
import { AudioManager } from '@/core/AudioManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { formatExactMoney, formatMoney } from '@/sim/format';
import { currentRushTierIndex } from '@/sim/iaaBoostSim';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export class FortuneRushModal extends PopupModal {
  private readonly _onClaimed: (amount: number, isTen: boolean) => void;

  constructor(onClaimed: (amount: number, isTen: boolean) => void) {
    super(64);
    this._onClaimed = onClaimed;
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 620,
      height: 740,
      title: '豪门急单 · 财神撒金',
      headerColor: 0xD91E36,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x4A0F1B,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, h: number): void {
    const cx = w / 2;
    const now = Date.now();
    const tierIdx = currentRushTierIndex(GameState.save, now);
    const baseAmt = GameState.fortuneRushBaseAmount();
    const tenAmt = baseAmt * IAA_BALANCE.rushOrderAdMultiplier;

    // 1. 顶部 5 档阶梯进度条（领得越多、暴富越多）
    const barY = 74;
    const trackX = 64;
    const trackW = w - 128;
    const track = new PIXI.Graphics()
      .beginFill(0x28070E, 0.9)
      .drawRoundedRect(trackX, barY, trackW, 14, 7)
      .endFill();
    const fillRatio = (tierIdx + 1) / IAA_BALANCE.rushTierBonus.length;
    track.beginFill(0xFFBF00, 1).drawRoundedRect(trackX, barY, trackW * fillRatio, 14, 7).endFill();
    this.body.addChild(track);

    IAA_BALANCE.rushTierBonus.forEach((bonus, i) => {
      const nx = trackX + (trackW * i) / (IAA_BALANCE.rushTierBonus.length - 1);
      const reached = i <= tierIdx;
      const dot = new PIXI.Graphics()
        .lineStyle(2.5, reached ? 0xFFF3B0 : 0x7A3240, 1)
        .beginFill(reached ? 0xFF9F1C : 0x3D121B, 1)
        .drawCircle(nx, barY + 7, 13)
        .endFill();
      const lbl = makeText(bonus === 0 ? '初阶' : `+${Math.round(bonus * 100)}%`, 15, reached ? 0xFFE57F : 0xB88B93, true);
      lbl.anchor.set(0.5);
      lbl.position.set(nx, barY + 32);
      this.body.addChild(dot, lbl);
    });

    const tierHint = makeText('今日领取次数越多，急单基础奖金越高（最高 +120%）', 18, 0xFFD9C0, true);
    tierHint.anchor.set(0.5);
    tierHint.position.set(cx, 134);
    this.body.addChild(tierHint);

    // 2. 中央红金大圆盘 + Q 版小财神弹跳入场
    const disc = new PIXI.Graphics()
      .lineStyle(5, JEWEL.goldTop, 1)
      .beginFill(0xB81D38, 0.95)
      .drawCircle(cx, 316, 152)
      .endFill();
    disc.lineStyle(2, 0xFFE8A3, 0.55).drawCircle(cx, 316, 138);
    this.body.addChild(disc);

    const godWrap = new PIXI.Container();
    godWrap.position.set(cx, 286);
    const god = makeStickerSprite(P0_ASSETS.popFortuneGod, 248, 248, true);
    godWrap.addChild(god);
    godWrap.scale.set(0.28);
    godWrap.alpha = 0;
    this.body.addChild(godWrap);
    TweenManager.to({ target: godWrap.scale, props: { x: 1, y: 1 }, duration: 0.42, ease: Ease.easeOutBack });
    TweenManager.to({ target: godWrap, props: { alpha: 1 }, duration: 0.22, ease: Ease.easeOutQuad });

    // 基础现金牌
    const amtPill = new PIXI.Graphics()
      .lineStyle(2.5, JEWEL.goldTop, 1)
      .beginFill(0x300810, 0.95)
      .drawRoundedRect(cx - 176, 404, 352, 54, 27)
      .endFill();
    const amtTxt = makeDisplayText(`基础奖金 +${formatExactMoney(baseAmt)}`, 24, 0xFFE57F, 0x4A1200, 3.8);
    amtTxt.anchor.set(0.5);
    amtTxt.position.set(cx, 431);
    if (amtTxt.width > 324) amtTxt.scale.set(324 / amtTxt.width);
    this.body.addChild(amtPill, amtTxt);

    // 十倍提示大字
    const tenSub = makeDisplayText(`十倍领取立得 ¥${formatMoney(tenAmt)}!`, 28, 0xFFFFFF, 0x8F1800, 4.6);
    tenSub.anchor.set(0.5);
    tenSub.position.set(cx, 492);
    this.body.addChild(tenSub);

    // 3. 超大流光金「十倍领取」按钮
    const tenBtn = makeJewelButton({
      width: w - 88,
      height: 92,
      label: `▶ 十倍暴富领取`,
      sub: `观看激励视频 · 立刻入账 ¥${formatMoney(tenAmt)}`,
      palette: 'gold',
      fontSize: 29,
      shimmer: true,
      onTap: () => {
        Platform.showRewardedVideo('rushOrder', () => {
          const got = GameState.claimFortuneRush(10);
          AudioManager.play('coin_gain');
          ToastManager.show(`✦ 财神降临！十倍入账 ¥${formatMoney(got)}`, 'success');
          this.close();
          this._onClaimed(got, true);
        });
      },
    });
    tenBtn.position.set(cx, 574);
    this.body.addChild(tenBtn);

    // 4. 底部 1 倍直接领取（无门槛爽感保底）
    const oneBtn = makeJewelButton({
      width: 260,
      height: 58,
      label: `直接领 ¥${formatMoney(baseAmt)}`,
      palette: 'ruby',
      fontSize: 20,
      onTap: () => {
        const got = GameState.claimFortuneRush(1);
        AudioManager.play('coin_gain');
        ToastManager.show(`✦ 豪门急单入账 ¥${formatMoney(got)}`, 'success');
        this.close();
        this._onClaimed(got, false);
      },
    });
    oneBtn.position.set(cx, h - 54);
    this.body.addChild(oneBtn);
  }
}
