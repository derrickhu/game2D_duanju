/**
 * 热搜飙升 · 2~10 倍霓虹大转盘商业弹窗（`SpinWheelModal`）：
 * - 8 格璀璨宝石金转盘（2/3/4/5/6/7/8/10 倍），动态叠加粗描边倍率数字；
 * - 累计观看激励视频可自动提升转盘等级（Lv.1 → Lv.5），高倍概率与持续时间同步飙升；
 * - 真实物理加减速旋转（5 圈加速 → 悬念减速定格在精准扇区中心）+ 金光庆祝结算。
 */
import * as PIXI from 'pixi.js';
import { P0_ASSETS } from '@/data/art';
import { IAA_BALANCE } from '@/data/balance';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { formatClock } from '@/sim/format';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export class SpinWheelModal extends PopupModal {
  private _wheelGroup: PIXI.Container | null = null;
  private _spinning = false;
  private readonly _onWon: (mult: number) => void;

  constructor(onWon: (mult: number) => void) {
    super(64);
    this._onWon = onWon;
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 644,
      height: 856,
      title: '热搜飙升 · 收益大转盘',
      headerColor: JEWEL.amethystMid,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x1A1336,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: !this._spinning,
    };
  }

  protected override onClosed(): void {
    this._spinning = false;
    this._wheelGroup = null;
  }

  protected buildContent(w: number, h: number): void {
    const cx = w / 2;
    const save = GameState.save;
    const wheelLv = Math.max(1, save.wheelLevel || 1);
    const activeMult = GameState.wheelMult;
    const leftSec = GameState.wheelLeftSec;

    // 顶部状态标语
    const statusText = activeMult > 1
      ? `当前全场收益 ×${activeMult} 生效中 · 剩余 ${formatClock(leftSec)}`
      : '转一下，全场点赚 + 秒赚最高翻 10 倍，超爽！';
    const sub = makeDisplayText(statusText, 21, activeMult > 1 ? 0x52F28B : 0xFFE999, 0x260F47, 3.6);
    sub.anchor.set(0.5);
    sub.position.set(cx, 66);
    this.body.addChild(sub);

    // 转盘底座
    const stand = new PIXI.Graphics()
      .lineStyle(3, JEWEL.goldTop, 0.9)
      .beginFill(0x2D4EA6, 1)
      .drawRoundedRect(cx - 165, 512, 330, 82, 22)
      .endFill();
    stand.lineStyle(0).beginFill(0x52B6FF, 0.35).drawRoundedRect(cx - 155, 518, 310, 26, 12).endFill();
    this.body.addChild(stand);

    const lvInfo = wheelLv >= IAA_BALANCE.wheelMaxLevel
      ? `转盘等级 Lv.${wheelLv}（已满级 · 10倍概率大幅UP）`
      : `转盘等级 Lv.${wheelLv} · 再抽 ${IAA_BALANCE.wheelSpinsPerLevel - (save.wheelSpins % IAA_BALANCE.wheelSpinsPerLevel)} 次升档加时`;
    const standTxt = makeText(lvInfo, 19, 0xFFFFFF, true);
    standTxt.anchor.set(0.5);
    standTxt.position.set(cx, 566);
    this.body.addChild(standTxt);

    // 8 格转盘容器（中心 cx, 324，半径 224）
    const wheelWrap = new PIXI.Container();
    wheelWrap.position.set(cx, 324);
    this._wheelGroup = wheelWrap;

    const disc = makeStickerSprite(P0_ASSETS.wheelDisc, 448, 448, true);
    wheelWrap.addChild(disc);

    // 动态叠加 8 个扇区清晰描边数字（切片 0 位于正上方 12 点钟，每片顺时针 +45°）
    const slices = IAA_BALANCE.wheelSlices;
    slices.forEach((mult, idx) => {
      const deg = idx * 45;
      const rad = ((deg - 90) * Math.PI) / 180;
      const dist = 136;
      const label = makeDisplayText(`${mult}倍`, mult >= 8 ? 30 : 26, mult === 10 ? 0xFFF275 : 0xFFFFFF, 0x3D1200, 4.8);
      label.anchor.set(0.5);
      label.position.set(Math.cos(rad) * dist, Math.sin(rad) * dist);
      label.rotation = (deg * Math.PI) / 180;
      wheelWrap.addChild(label);
    });
    this.body.addChild(wheelWrap);

    // 中心静态等级徽章（不随盘面旋转）
    const hub = new PIXI.Graphics()
      .lineStyle(4, 0xFFF5C0, 1)
      .beginFill(0xE91E63, 1)
      .drawCircle(cx, 324, 44)
      .endFill();
    const hubTxt = makeDisplayText(`Lv.${wheelLv}`, 23, 0xFFFFFF, 0x5A0622, 3.8);
    hubTxt.anchor.set(0.5);
    hubTxt.position.set(cx, 324);
    this.body.addChild(hub, hubTxt);

    // 顶部正 12 点钟红金宝石指针
    const pointer = new PIXI.Graphics()
      .lineStyle(3.5, 0xFFF7C2, 1)
      .beginFill(0xFF2E63, 1)
      .moveTo(cx, 134)
      .lineTo(cx - 24, 86)
      .lineTo(cx + 24, 86)
      .closePath()
      .endFill();
    pointer.beginFill(0xFFE066, 1).drawCircle(cx, 98, 9).endFill();
    this.body.addChild(pointer);

    // 底部超大流光金抽取按钮
    const durMin = Math.round((IAA_BALANCE.wheelBaseDurationSec + (wheelLv - 1) * IAA_BALANCE.wheelDurationPerLevelSec) / 60);
    const spinBtn = makeJewelButton({
      width: w - 92,
      height: 94,
      label: this._spinning ? '幸运狂转中...' : '▶ 立即免费抽取',
      sub: `看激励视频 · 持续 ${durMin} 分钟（可叠加时长）`,
      palette: this._spinning ? 'muted' : 'gold',
      fontSize: 29,
      shimmer: !this._spinning,
      onTap: () => {
        if (this._spinning) return;
        this._startAdSpin();
      },
    });
    spinBtn.position.set(cx, h - 134);
    this.body.addChild(spinBtn);

    const tip = makeText('提示：抽到更高倍率将自动取最高倍率并顺延倒计时', 17, 0xBFAEE6, true);
    tip.anchor.set(0.5);
    tip.position.set(cx, h - 52);
    this.body.addChild(tip);
  }

  private _startAdSpin(): void {
    Platform.showRewardedVideo('spinWheel', () => {
      if (!this.isOpen || !this._wheelGroup) return;
      this._spinning = true;
      this.closeOnBackdrop = false;

      const res = GameState.spinIncomeWheel();
      // 扇区 idx 原始在 +idx*45° 位置，要让它停在正上方 0°，盘面旋转角 = -(idx*45°) + 5 整圈顺时针
      const targetDeg = 360 * 5 - res.sliceIndex * 45;
      const targetRad = (targetDeg * Math.PI) / 180;
      const wg = this._wheelGroup;
      wg.rotation = wg.rotation % (Math.PI * 2);

      // 旋转期间轻微滴答音效
      let lastSector = -1;
      const tickSound = (): void => {
        if (!this._spinning || wg.destroyed) {
          Game.ticker.remove(tickSound);
          return;
        }
        const curSec = Math.floor(((wg.rotation % (Math.PI * 2)) / (Math.PI / 4)));
        if (curSec !== lastSector) {
          lastSector = curSec;
          AudioManager.play('ui_click');
        }
      };
      Game.ticker.add(tickSound);

      TweenManager.to({
        target: wg,
        props: { rotation: targetRad },
        duration: 3.1,
        ease: (t: number) => 1 - (1 - t) ** 4,
        onComplete: () => {
          Game.ticker.remove(tickSound);
          this._spinning = false;
          this.closeOnBackdrop = true;
          AudioManager.play('chapter_unlock');
          Platform.vibrateShort('medium');
          const lvMsg = res.leveledUp ? ` · 转盘升至 Lv.${res.wheelLevel}!` : '';
          ToastManager.show(`✦ 恭喜抽中【全场 ${res.mult} 倍收益】${lvMsg}`, 'success');
          this._onWon(res.mult);
          if (this.isOpen) this.rebuild();
        },
      });
    });
  }
}
