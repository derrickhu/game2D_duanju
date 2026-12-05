/**
 * 每日在线领好礼商业弹窗（`OnlineRewardModal`）：
 * - 5 档阶梯奖励（5 / 10 / 20 / 30 / 60 分钟），实时刷新剩余倒计时；
 * - 达标立刻亮起翡翠绿「领取」与流光金「▶ 双倍」按钮，持续黏住玩家在线时长。
 */
import * as PIXI from 'pixi.js';
import { ICONS, P0_ASSETS } from '@/data/art';
import { ONLINE_MILESTONES } from '@/data/p0Content';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { formatClock, formatMoney } from '@/sim/format';
import { ensureDailyReset } from '@/sim/retentionSim';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export class OnlineRewardModal extends PopupModal {
  private readonly _onClaimed: () => void;
  private _tickAcc = 0;
  private _lastSec = -1;
  private _subTxt: PIXI.Text | null = null;
  private readonly _clockNodes = new Map<number, { txt: PIXI.Text; targetSec: number }>();
  private readonly _tickFn = (): void => {
    if (!this.isOpen) return;
    this._tickAcc += Game.ticker.deltaMS / 1000;
    if (this._tickAcc < 0.5) return;
    this._tickAcc = 0;
    const elapsed = GameState.save.onlineReward.elapsedSec;
    const curSec = Math.floor(elapsed);
    if (curSec === this._lastSec) return;
    this._lastSec = curSec;
    // 仅在某一档倒计时归零刚可领取时重建整页，平时原位更新倒计时文本避免每秒整页销毁重建
    for (const entry of this._clockNodes.values()) {
      if (elapsed >= entry.targetSec) {
        this.rebuild();
        return;
      }
      const nextStr = formatClock(Math.max(0, entry.targetSec - elapsed));
      if (!entry.txt.destroyed && entry.txt.text !== nextStr) {
        entry.txt.text = nextStr;
      }
    }
    if (this._subTxt && !this._subTxt.destroyed) {
      const mins = Math.floor(elapsed / 60);
      const secs = Math.floor(elapsed % 60);
      const nextSub = `今日已累计在线 ${mins} 分 ${String(secs).padStart(2, '0')} 秒 · 挂机即可白嫖大礼`;
      if (this._subTxt.text !== nextSub) this._subTxt.text = nextSub;
    }
  };

  constructor(onClaimed: () => void) {
    super(64);
    this._onClaimed = onClaimed;
  }

  override open(): void {
    this._tickAcc = 0;
    this._lastSec = -1;
    super.open();
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClosed(): void {
    Game.ticker.remove(this._tickFn);
    this._subTxt = null;
    this._clockNodes.clear();
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 632,
      height: 778,
      title: '在线领好礼',
      headerColor: JEWEL.sapphireMid,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x16254A,
      cardBorder: 0x62C3FF,
      showSunburst: false,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, _h: number): void {
    this._subTxt = null;
    this._clockNodes.clear();
    const cx = w / 2;
    const now = Date.now();
    const save = GameState.save;
    ensureDailyReset(save, now);
    const elapsed = save.onlineReward.elapsedSec;
    this._lastSec = Math.floor(elapsed);
    const claimedSet = new Set(save.onlineReward.claimed);

    const mins = Math.floor(elapsed / 60);
    const secs = Math.floor(elapsed % 60);
    const sub = makeText(`今日已累计在线 ${mins} 分 ${String(secs).padStart(2, '0')} 秒 · 挂机即可白嫖大礼`, 19, 0xCDE5FF, true);
    sub.anchor.set(0.5);
    sub.position.set(cx, 66);
    this._subTxt = sub;
    this.body.addChild(sub);

    const rowX = 28;
    const rowW = w - 56;
    const rowH = 114;
    const gap = 14;
    const startY = 98;

    ONLINE_MILESTONES.forEach((m, i) => {
      const y = startY + i * (rowH + gap);
      const isDone = claimedSet.has(m.idx);
      const ready = !isDone && elapsed >= m.seconds;
      const left = Math.max(0, m.seconds - elapsed);

      const bg = new PIXI.Graphics()
        .lineStyle(ready ? 3 : 1.8, ready ? JEWEL.goldTop : isDone ? 0x4A7866 : 0x4976BA, 1)
        .beginFill(ready ? 0x26447D : isDone ? 0x182C33 : 0x1F3363, 0.96)
        .drawRoundedRect(rowX, y, rowW, rowH, 20)
        .endFill();
      this.body.addChild(bg);

      const icoPath = i === 2 ? ICONS.p0Wheel : i % 2 === 0 ? P0_ASSETS.fxCashBundle : ICONS.currencyRose;
      const ico = makeStickerSprite(icoPath, 68, 68, true);
      ico.position.set(rowX + 52, y + rowH / 2);
      this.body.addChild(ico);

      const title = makeDisplayText(`${m.desc} · ${m.title}`, 20, ready ? 0xFFE57F : 0xFFFFFF, 0x0E1B3A, 3.2);
      title.position.set(rowX + 96, y + 22);
      const maxTitleW = ready ? rowW - 344 : rowW - 246;
      if (title.width > maxTitleW) title.scale.set(maxTitleW / title.width);
      const extra: string[] = [`玫瑰+${m.roses}`];
      if (m.inspiration) extra.push(`灵感+${m.inspiration}`);
      if (m.insiderTokens) extra.push(`研报券+${m.insiderTokens}`);
      if (m.boostMult) extra.push(`${m.boostMult}倍加速`);
      const desc = makeText(`现金礼盒 · ${extra.join(' · ')}`, 16, 0xB8D4FF, true);
      desc.position.set(rowX + 96, y + 64);
      if (desc.width > maxTitleW) desc.scale.set(maxTitleW / desc.width);
      this.body.addChild(title, desc);

      if (isDone) {
        const doneTxt = makeDisplayText('已领取', 21, 0x69F0AE, 0x0A2E1A, 3.2);
        doneTxt.anchor.set(1, 0.5);
        doneTxt.position.set(rowX + rowW - 24, y + rowH / 2);
        this.body.addChild(doneTxt);
      } else if (ready) {
        const claimBtn = makeJewelButton({
          width: 102,
          height: 54,
          label: '领取',
          palette: 'emerald',
          fontSize: 20,
          onTap: () => {
            const res = GameState.claimOnlineReward(m.idx, 1);
            if (!res) return;
            AudioManager.play('coin_gain');
            ToastManager.show(`✦ 在线领奖 +¥${formatMoney(res.cash)} · 玫瑰+${res.roses}`, 'success');
            this._onClaimed();
            this.rebuild();
          },
        });
        claimBtn.position.set(rowX + rowW - 180, y + rowH / 2);

        const dblBtn = makeJewelButton({
          width: 112,
          height: 54,
          label: '▶ 双倍',
          palette: 'gold',
          fontSize: 19,
          shimmer: true,
          onTap: () => {
            Platform.showRewardedVideo('onlineDouble', () => {
              const res = GameState.claimOnlineReward(m.idx, 2);
              if (!res) return;
              AudioManager.play('chapter_unlock');
              ToastManager.show(`✦ 双倍在线豪礼 +¥${formatMoney(res.cash)} · 玫瑰+${res.roses}`, 'success');
              this._onClaimed();
              this.rebuild();
            });
          },
        });
        dblBtn.position.set(rowX + rowW - 66, y + rowH / 2);
        this.body.addChild(claimBtn, dblBtn);
      } else {
        const clockBg = new PIXI.Graphics()
          .lineStyle(1.8, 0x5B88D1, 0.9)
          .beginFill(0x111E3F, 0.92)
          .drawRoundedRect(rowX + rowW - 134, y + rowH / 2 - 24, 114, 48, 24)
          .endFill();
        const clockTxt = makeDisplayText(formatClock(left), 21, 0xFFE57F, 0x09132E, 3.0);
        clockTxt.anchor.set(0.5);
        clockTxt.position.set(rowX + rowW - 77, y + rowH / 2);
        this._clockNodes.set(m.idx, { txt: clockTxt, targetSec: m.seconds });
        this.body.addChild(clockBg, clockTxt);
      }
    });
  }
}
