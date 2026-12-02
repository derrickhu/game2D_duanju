/**
 * 商业级「离线十倍收益」大弹窗（替换原有纯文字 `showDialog`）：
 * - 圣光旋转背景 + 苏晚微笑高定立绘 + 大堆钞票金额展示；
 * - 弱化直接收下按钮，超大高光扫光皇家金按钮「十倍领取」直击回流变现！
 */
import * as PIXI from 'pixi.js';
import { P0_ASSETS, outfitFigurePath } from '@/data/art';
import { IAA_BALANCE } from '@/data/balance';
import { AudioManager } from '@/core/AudioManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { formatDuration, formatExactMoney, formatMoney } from '@/sim/format';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

class OfflineModalView extends PopupModal {
  private _seconds = 0;
  private _baseAmount = 0;
  private _resolver: ((claimed: number) => void) | null = null;
  private _onCelebrate: (() => void) | null = null;

  constructor() {
    super(70);
  }

  show(seconds: number, baseAmount: number, onCelebrate?: () => void): Promise<number> {
    this._seconds = seconds;
    this._baseAmount = baseAmount;
    this._onCelebrate = onCelebrate ?? null;
    this.open();
    return new Promise((resolve) => {
      this._resolver = resolve;
    });
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 616,
      height: 676,
      title: '离线营收大丰收',
      headerColor: JEWEL.sapphireMid,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x1D284C,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: false,
    };
  }

  protected buildContent(w: number, h: number): void {
    const cx = w / 2;

    // 顶部离开时长引导语
    const sub = makeText(`离开 ${formatDuration(this._seconds)} 期间，旗下商业帝国持续自动印钞！`, 20, 0xDCEBFF, true);
    sub.anchor.set(0.5);
    sub.position.set(cx, 72);
    this.body.addChild(sub);

    // 左侧苏晚微笑半身立绘（框内裁切）+ 右侧巨额钞票堆
    const stageCard = new PIXI.Graphics()
      .lineStyle(2.5, 0xFFD966, 0.85)
      .beginFill(0x283A6E, 0.92)
      .drawRoundedRect(32, 104, w - 64, 302, 22)
      .endFill();
    this.body.addChild(stageCard);

    const figMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(36, 108, 220, 294, 18).endFill();
    const fig = makeStickerSprite(outfitFigurePath(GameState.save.outfit), 240, 520, false);
    fig.anchor.set(0.5, 0);
    fig.position.set(144, 118);
    fig.mask = figMask;
    this.body.addChild(figMask, fig);

    // 右侧钞票与金额展示区
    const cashIcon = makeStickerSprite(P0_ASSETS.fxCashBundle, 148, 148, true);
    cashIcon.position.set(w - 178, 204);
    this.body.addChild(cashIcon);

    const baseLbl = makeDisplayText(`+${formatExactMoney(this._baseAmount)}`, 30, 0xFFE57F, 0x5A2400, 4.6);
    baseLbl.anchor.set(0.5);
    baseLbl.position.set(w - 178, 304);
    if (baseLbl.width > 280) baseLbl.scale.set(280 / baseLbl.width);
    this.body.addChild(baseLbl);

    const mult = IAA_BALANCE.offlineAdMultiplier;
    const tenAmt = this._baseAmount * mult;
    const tipBg = new PIXI.Graphics()
      .lineStyle(2, 0xFF9F1C, 0.9)
      .beginFill(0x451D13, 0.9)
      .drawRoundedRect(w - 322, 336, 288, 52, 16)
      .endFill();
    const tipTxt = makeDisplayText(`十倍爆赚 ¥${formatMoney(tenAmt)}!`, 22, 0xFFF3B0, 0x6E1F00, 3.6);
    tipTxt.anchor.set(0.5);
    tipTxt.position.set(w - 178, 362);
    if (tipTxt.width > 268) tipTxt.scale.set(268 / tipTxt.width);
    this.body.addChild(tipBg, tipTxt);

    // 超大十倍领取流光金按钮
    const tenBtn = makeJewelButton({
      width: w - 88,
      height: 92,
      label: `▶ 十倍领取（+¥${formatMoney(tenAmt)}）`,
      sub: '看激励视频 · 资产瞬间起飞',
      palette: 'gold',
      fontSize: 27,
      shimmer: true,
      onTap: () => this._claim(mult),
    });
    tenBtn.position.set(cx, 488);
    this.body.addChild(tenBtn);

    // 底部低调直接领取按钮
    const singleBtn = makeJewelButton({
      width: 280,
      height: 60,
      label: '直接领取 1 倍',
      palette: 'sapphire',
      fontSize: 21,
      onTap: () => this._claim(1),
    });
    singleBtn.position.set(cx, h - 66);
    this.body.addChild(singleBtn);
  }

  private _claim(mult: number): void {
    if (mult <= 1) {
      const got = GameState.claimOffline(1);
      AudioManager.play('coin_gain');
      ToastManager.show(`✦ 离线入账 ¥${formatMoney(got)}`, 'success');
      this._finish(got);
      return;
    }
    Platform.showRewardedVideo('offlineDouble', () => {
      const got = GameState.claimOffline(mult);
      AudioManager.play('coin_gain');
      ToastManager.show(`✦ 十倍暴富！离线入账 ¥${formatMoney(got)}`, 'success');
      this._onCelebrate?.();
      this._finish(got);
    });
  }

  private _finish(amount: number): void {
    const r = this._resolver;
    this._resolver = null;
    this.close();
    r?.(amount);
  }
}

export const OfflineModal = new OfflineModalView();
