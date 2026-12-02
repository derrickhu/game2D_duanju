/**
 * 7 天豪门签到商业弹窗（`CheckinModal`）：
 * - 前 6 天 3×2 高饱和宝石金格卡，第 7 天通栏超大紫金压轴横卡（送 SSR 限定礼服 / 88 心动玫瑰）；
 * - 底部提供「直接签到」与「▶ 双倍豪礼签到（激励视频）」双按钮强对比转化。
 */
import * as PIXI from 'pixi.js';
import { ICONS, P0_ASSETS } from '@/data/art';
import { CHECKIN_REWARDS } from '@/data/p0Content';
import { AudioManager } from '@/core/AudioManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { formatMoney } from '@/sim/format';
import { canClaimCheckinToday } from '@/sim/retentionSim';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export class CheckinModal extends PopupModal {
  private readonly _onClaimed: () => void;

  constructor(onClaimed: () => void) {
    super(64);
    this._onClaimed = onClaimed;
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 640,
      height: 836,
      title: '7 天豪门签到',
      headerColor: JEWEL.rubyMid,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x26122B,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, h: number): void {
    const cx = w / 2;
    const now = Date.now();
    const save = GameState.save;
    const claimed = save.checkin?.daysClaimed ?? 0;
    const canClaim = canClaimCheckinToday(save, now);

    const sub = makeText(
      claimed >= 7
        ? '7 天豪门大礼已全部收入囊中！'
        : canClaim
          ? `今日可领第 ${claimed + 1} 天豪礼 · 第 7 天免费送限定高定礼服！`
          : `今日已签到（${claimed}/7），明日继续来领大礼！`,
      19,
      0xFFE6B8,
      true,
    );
    sub.anchor.set(0.5);
    sub.position.set(cx, 66);
    this.body.addChild(sub);

    // Day 1 ~ Day 6 (3列 × 2行)
    const padX = 28;
    const gap = 14;
    const cellW = Math.floor((w - padX * 2 - gap * 2) / 3);
    const cellH = 192;
    const startY = 98;

    for (let i = 0; i < 6; i++) {
      const def = CHECKIN_REWARDS[i];
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = padX + col * (cellW + gap);
      const y = startY + row * (cellH + gap);

      const isDone = i < claimed;
      const isToday = canClaim && i === claimed;
      const card = new PIXI.Graphics()
        .lineStyle(isToday ? 3.5 : 2, isToday ? JEWEL.goldTop : isDone ? 0x52C47C : 0x7A4B88, 1)
        .beginFill(isToday ? 0x4E1B56 : isDone ? 0x1D332B : 0x341B40, 0.96)
        .drawRoundedRect(x, y, cellW, cellH, 18)
        .endFill();
      this.body.addChild(card);

      // 顶部天数标签带
      const tagBg = new PIXI.Graphics()
        .beginFill(isToday ? JEWEL.goldMid : isDone ? JEWEL.emeraldDeep : 0x522B63, 1)
        .drawRoundedRect(x + 8, y + 8, cellW - 16, 30, 10)
        .endFill();
      const dayTxt = makeDisplayText(`第 ${def.day} 天`, 17, 0xFFFFFF, 0x2B0C38, 2.8);
      dayTxt.anchor.set(0.5);
      dayTxt.position.set(x + cellW / 2, y + 23);
      this.body.addChild(tagBg, dayTxt);

      const icoPath = i % 2 === 0 ? P0_ASSETS.fxCashBundle : ICONS.currencyRose;
      const ico = makeStickerSprite(icoPath, 66, 66, true);
      ico.position.set(x + cellW / 2, y + 84);
      if (isDone) ico.alpha = 0.55;
      this.body.addChild(ico);

      const t1 = makeText(def.title, 17, isToday ? 0xFFF2A6 : 0xFFFFFF, true);
      t1.anchor.set(0.5);
      t1.position.set(x + cellW / 2, y + 138);
      if (t1.width > cellW - 16) t1.scale.set((cellW - 16) / t1.width);
      const t2 = makeText(`玫瑰+${def.roses}`, 16, 0xFFB3D9, true);
      t2.anchor.set(0.5);
      t2.position.set(x + cellW / 2, y + 164);
      this.body.addChild(t1, t2);

      if (isDone) {
        const stamp = makeDisplayText('已领取', 20, 0x69F0AE, 0x0A2E1A, 3.4);
        stamp.anchor.set(0.5);
        stamp.position.set(x + cellW / 2, y + 92);
        this.body.addChild(stamp);
      }
    }

    // Day 7 通栏压轴大奖横卡
    const d7 = CHECKIN_REWARDS[6];
    const d7Y = startY + (cellH + gap) * 2;
    const d7H = 148;
    const d7Done = claimed >= 7;
    const d7Today = canClaim && claimed === 6;

    const d7Card = new PIXI.Graphics()
      .lineStyle(3.8, JEWEL.goldTop, 1)
      .beginFill(d7Today ? 0x691D48 : 0x431845, 0.98)
      .drawRoundedRect(padX, d7Y, w - padX * 2, d7H, 20)
      .endFill();
    this.body.addChild(d7Card);

    const crown = makeStickerSprite(ICONS.p0Palace, 96, 96, true);
    crown.position.set(padX + 74, d7Y + d7H / 2);
    this.body.addChild(crown);

    const d7Badge = makeDisplayText('第 7 天 · 终极压轴大奖', 21, 0xFFE57F, 0x4A0E24, 3.6);
    d7Badge.position.set(padX + 140, d7Y + 22);
    const d7Title = makeDisplayText(d7.title, 28, 0xFFFFFF, 0x5E1236, 4.2);
    d7Title.position.set(padX + 140, d7Y + 58);
    const d7Sub = makeText(`${d7.subtitle} + 巨额现金 + 玫瑰+${d7.roses}`, 17, 0xFFD9EB, true);
    d7Sub.position.set(padX + 140, d7Y + 104);
    this.body.addChild(d7Badge, d7Title, d7Sub);

    if (d7Done) {
      const doneTag = makeDisplayText('已领取', 24, 0x69F0AE, 0x0A2E1A, 3.6);
      doneTag.anchor.set(1, 0.5);
      doneTag.position.set(w - padX - 24, d7Y + d7H / 2);
      this.body.addChild(doneTag);
    }

    // 底部操作按钮区
    const btnY = h - 84;
    if (canClaim) {
      const dblBtn = makeJewelButton({
        width: 332,
        height: 82,
        label: '▶ 双倍豪礼签到',
        sub: '看激励视频 · 现金玫瑰翻倍',
        palette: 'gold',
        fontSize: 24,
        shimmer: true,
        onTap: () => {
          Platform.showRewardedVideo('checkinDouble', () => {
            const res = GameState.claimCheckin(2);
            if (!res) return;
            AudioManager.play('chapter_unlock');
            const outMsg = res.unlockedOutfit ? ' · 解锁限定高定礼服!' : '';
            ToastManager.show(`✦ 第${res.dayIndex}天双倍签到 +¥${formatMoney(res.cash)} · 玫瑰+${res.roses}${outMsg}`, 'success');
            this._onClaimed();
            this.rebuild();
          });
        },
      });
      dblBtn.position.set(w - padX - 166, btnY);

      const normBtn = makeJewelButton({
        width: 232,
        height: 76,
        label: '直接签到',
        palette: 'emerald',
        fontSize: 23,
        onTap: () => {
          const res = GameState.claimCheckin(1);
          if (!res) return;
          AudioManager.play('coin_gain');
          const outMsg = res.unlockedOutfit ? ' · 解锁限定高定礼服!' : '';
          ToastManager.show(`✦ 第${res.dayIndex}天签到 +¥${formatMoney(res.cash)} · 玫瑰+${res.roses}${outMsg}`, 'success');
          this._onClaimed();
          this.rebuild();
        },
      });
      normBtn.position.set(padX + 116, btnY);
      this.body.addChild(normBtn, dblBtn);
    } else {
      const okBtn = makeJewelButton({
        width: 320,
        height: 74,
        label: claimed >= 7 ? '已全部领完' : '明日再来签到',
        palette: 'muted',
        fontSize: 24,
        onTap: () => this.close(),
      });
      okBtn.position.set(cx, btnY);
      this.body.addChild(okBtn);
    }
  }
}
