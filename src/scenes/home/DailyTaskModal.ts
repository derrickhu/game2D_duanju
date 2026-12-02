/**
 * 每日活跃任务与 4 档鎏金宝箱弹窗（`DailyTaskModal`）：
 * - 顶部 4 档活跃度进度宝箱（20 / 40 / 60 / 100），达成自动高亮可一键开箱；
 * - 下方 6 条高频自然完成每日任务，彻底解决主线卡门槛时“不知道干嘛”的空窗期。
 */
import * as PIXI from 'pixi.js';
import { ICONS } from '@/data/art';
import { DAILY_CHESTS, DAILY_TASKS } from '@/data/p0Content';
import { AudioManager } from '@/core/AudioManager';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { formatMoney } from '@/sim/format';
import { dailyActivityPoints, ensureDailyReset } from '@/sim/retentionSim';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export class DailyTaskModal extends PopupModal {
  private readonly _onClaimed: () => void;

  constructor(onClaimed: () => void) {
    super(64);
    this._onClaimed = onClaimed;
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 640,
      height: 874,
      title: '每日活跃任务',
      headerColor: JEWEL.emeraldDeep,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x162E29,
      cardBorder: 0x52F28B,
      showSunburst: false,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, _h: number): void {
    const now = Date.now();
    const save = GameState.save;
    ensureDailyReset(save, now);
    const pts = dailyActivityPoints(save, now);

    // 1. 顶部活跃度进度与 4 档鎏金宝箱
    const chestBox = new PIXI.Graphics()
      .lineStyle(2.2, JEWEL.goldTop, 0.85)
      .beginFill(0x1E4239, 0.95)
      .drawRoundedRect(26, 60, w - 52, 168, 20)
      .endFill();
    this.body.addChild(chestBox);

    const ptsLbl = makeDisplayText(`今日活跃度：${pts} / 100`, 22, 0xFFE57F, 0x0A261E, 3.6);
    ptsLbl.position.set(44, 74);
    this.body.addChild(ptsLbl);

    const barX = 48;
    const barW = w - 96;
    const barY = 186;
    const bar = new PIXI.Graphics()
      .beginFill(0x0D211C, 0.95)
      .drawRoundedRect(barX, barY, barW, 18, 9)
      .endFill();
    bar.beginFill(0x36E878, 1)
      .drawRoundedRect(barX, barY, barW * Math.min(1, pts / 100), 18, 9)
      .endFill();
    this.body.addChild(bar);

    DAILY_CHESTS.forEach((c, idx) => {
      const cx = barX + (barW * (idx + 1)) / DAILY_CHESTS.length - 36;
      const cy = 138;
      const opened = save.dailyTask.claimedChests.includes(c.threshold);
      const ready = !opened && pts >= c.threshold;

      const node = new PIXI.Container();
      node.position.set(cx, cy);
      const ring = new PIXI.Graphics()
        .lineStyle(ready ? 3.2 : 1.8, ready ? JEWEL.goldTop : opened ? 0x568A74 : 0x3D6E60, 1)
        .beginFill(ready ? 0x6B4300 : opened ? 0x16332A : 0x122E27, 0.96)
        .drawRoundedRect(-44, -34, 88, 72, 16)
        .endFill();
      const ico = makeStickerSprite(ICONS.p0Daily, 46, 46, true);
      ico.position.set(0, -10);
      if (opened) ico.alpha = 0.45;
      const cap = makeDisplayText(opened ? '已开' : `${c.threshold}分`, 15, ready ? 0xFFF275 : 0xD4F5E5, 0x0A241B, 2.6);
      cap.anchor.set(0.5);
      cap.position.set(0, 22);
      node.addChild(ring, ico, cap);

      node.eventMode = 'static';
      node.cursor = 'pointer';
      node.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        if (opened) {
          ToastManager.show(`${c.label}已开启`);
          return;
        }
        if (!ready) {
          ToastManager.show(`活跃度达 ${c.threshold} 开启「${c.label}」（玫瑰+${c.roses} · 灵感+${c.inspiration}）`);
          return;
        }
        const res = GameState.claimDailyChest(c.threshold);
        if (!res) return;
        AudioManager.play('chapter_unlock');
        ToastManager.show(`✦ 开启${c.label} +¥${formatMoney(res.cash)} · 玫瑰+${res.roses} · 灵感+${res.inspiration}`, 'success');
        this._onClaimed();
        this.rebuild();
      });
      this.body.addChild(node);
    });

    // 2. 下方 6 条高频任务列表
    const rowX = 26;
    const rowW = w - 52;
    const rowH = 92;
    const gap = 10;
    const startY = 244;

    DAILY_TASKS.forEach((t, idx) => {
      const y = startY + idx * (rowH + gap);
      const cur = Math.min(t.target, save.dailyTask.progress[t.key] ?? 0);
      const claimed = save.dailyTask.claimedTasks.includes(t.id);
      const done = cur >= t.target;

      const card = new PIXI.Graphics()
        .lineStyle(done && !claimed ? 2.6 : 1.6, done && !claimed ? JEWEL.goldTop : 0x3A7362, 1)
        .beginFill(done && !claimed ? 0x265446 : 0x1B3B33, 0.96)
        .drawRoundedRect(rowX, y, rowW, rowH, 16)
        .endFill();
      this.body.addChild(card);

      const title = makeDisplayText(t.title, 20, 0xFFFFFF, 0x0A241B, 3.0);
      title.position.set(rowX + 20, y + 14);
      const rew = makeText(`活跃+${t.activity} · 玫瑰+${t.roses} · 现金礼盒`, 16, 0xA8F0CE, true);
      rew.position.set(rowX + 20, y + 52);

      // 小进度条
      const pBar = new PIXI.Graphics()
        .beginFill(0x0E241E, 0.9)
        .drawRoundedRect(rowX + 290, y + 54, 124, 14, 7)
        .endFill();
      pBar.beginFill(0xFFD046, 1)
        .drawRoundedRect(rowX + 290, y + 54, 124 * Math.min(1, cur / t.target), 14, 7)
        .endFill();
      const pTxt = makeText(`${cur}/${t.target}`, 15, 0xFFE57F, true);
      pTxt.anchor.set(0.5);
      pTxt.position.set(rowX + 352, y + 36);
      this.body.addChild(title, rew, pBar, pTxt);

      if (claimed) {
        const doneTxt = makeDisplayText('已领取', 19, 0x69F0AE, 0x0A241B, 3.0);
        doneTxt.anchor.set(1, 0.5);
        doneTxt.position.set(rowX + rowW - 22, y + rowH / 2);
        this.body.addChild(doneTxt);
      } else if (done) {
        const btn = makeJewelButton({
          width: 126,
          height: 54,
          label: '领取',
          palette: 'gold',
          fontSize: 21,
          shimmer: true,
          onTap: () => {
            const res = GameState.claimDailyTask(t.id);
            if (!res) return;
            AudioManager.play('coin_gain');
            ToastManager.show(`✦ 任务达成 +¥${formatMoney(res.cash)} · 玫瑰+${res.roses} · 活跃+${res.activity}`, 'success');
            this._onClaimed();
            this.rebuild();
          },
        });
        btn.position.set(rowX + rowW - 78, y + rowH / 2);
        this.body.addChild(btn);
      } else {
        const progBtn = makeJewelButton({
          width: 120,
          height: 48,
          label: '进行中',
          palette: 'muted',
          fontSize: 18,
          onTap: () => this.close(),
        });
        progBtn.position.set(rowX + rowW - 76, y + rowH / 2);
        this.body.addChild(progBtn);
      }
    });
  }
}
