/**
 * 右侧两大「解放双手爽感外挂」弹窗（`BoosterModal`）：
 * 1. `multitap`（闺蜜连点器）：点一下 = 2倍（免费直接开 120s）→ 看激励视频免费升 4 倍（240s）！
 * 2. `autotap`（全自动营业管家）：看激励视频开启 5 分钟每秒 5 连自动爆金 + 自动律动，摸鱼看满屏撒钱！
 */
import * as PIXI from 'pixi.js';
import { ICONS, outfitFigurePath } from '@/data/art';
import { IAA_BALANCE } from '@/data/balance';
import { AudioManager } from '@/core/AudioManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { formatClock } from '@/sim/format';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';

export type BoosterMode = 'multitap' | 'autotap';

export class BoosterModal extends PopupModal {
  private _mode: BoosterMode = 'multitap';
  private readonly _onActivated: (mode: BoosterMode) => void;

  constructor(onActivated: (mode: BoosterMode) => void) {
    super(64);
    this._onActivated = onActivated;
  }

  openMode(mode: BoosterMode): void {
    this._mode = mode;
    this.open();
  }

  protected getFrameSpec(): PopupFrameOptions {
    const isMulti = this._mode === 'multitap';
    return {
      width: 612,
      height: isMulti ? 688 : 636,
      title: isMulti ? '闺蜜连点器 · 点击暴增' : '全自动营业管家',
      headerColor: isMulti ? JEWEL.amethystMid : JEWEL.emeraldDeep,
      headerBorder: JEWEL.goldTop,
      cardFill: isMulti ? 0x20153C : 0x12322A,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, h: number): void {
    const cx = w / 2;
    const isMulti = this._mode === 'multitap';

    // 主视觉卡片（左苏晚立绘 + 右高饱和特权图标与标语）
    const box = new PIXI.Graphics()
      .lineStyle(2.5, 0xFFD966, 0.85)
      .beginFill(isMulti ? 0x31205C : 0x19473B, 0.92)
      .drawRoundedRect(32, 74, w - 64, 304, 22)
      .endFill();
    this.body.addChild(box);

    const figMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(36, 78, 214, 296, 18).endFill();
    const fig = makeStickerSprite(outfitFigurePath(GameState.save.outfit), 232, 500, false);
    fig.anchor.set(0.5, 0);
    fig.position.set(140, 88);
    fig.mask = figMask;
    this.body.addChild(figMask, fig);

    const heroIco = makeStickerSprite(isMulti ? ICONS.p0MultiTap : ICONS.p0AutoTap, 126, 126, true);
    heroIco.position.set(w - 178, 168);
    this.body.addChild(heroIco);

    if (isMulti) {
      const curMult = GameState.multiTapMult;
      const left = GameState.multiTapLeftSec;
      const head = makeDisplayText('点一下，顶 4 倍！爽！', 28, 0xFFE57F, 0x3D0F6B, 4.4);
      head.anchor.set(0.5);
      head.position.set(w - 178, 266);
      this.body.addChild(head);

      const st = makeText(
        curMult > 1 ? `当前生效 ×${curMult} · 剩余 ${formatClock(left)}` : '点击手艺产金瞬间暴涨，还可叠暴击！',
        17,
        curMult > 1 ? 0x69F0AE : 0xE6D8FF,
        true,
      );
      st.anchor.set(0.5);
      st.position.set(w - 178, 316);
      if (st.width > 268) st.scale.set(268 / st.width);
      this.body.addChild(st);

      // 主按钮：看广告免费升 4 倍
      const adBtn = makeJewelButton({
        width: w - 88,
        height: 92,
        label: `▶ 免费升级 ${IAA_BALANCE.multiTapAdMult} 倍连点`,
        sub: `看激励视频 · 持续 ${Math.round(IAA_BALANCE.multiTapAdDurationSec / 60)} 分钟（与转盘连乘！）`,
        palette: 'gold',
        fontSize: 27,
        shimmer: true,
        onTap: () => {
          Platform.showRewardedVideo('multiTapper', () => {
            const res = GameState.activateMultiTap('ad');
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 连点器升至 ×${res.mult}，疯狂爆金！`, 'success');
            this.close();
            this._onActivated('multitap');
          });
        },
      });
      adBtn.position.set(cx, 466);
      this.body.addChild(adBtn);

      // 次按钮：无广告先免费试玩 2 倍体验（拉高点击粘性）
      const freeBtn = makeJewelButton({
        width: 340,
        height: 64,
        label: `免费试用 ×${IAA_BALANCE.multiTapFreeMult}（2 分钟）`,
        palette: 'amethyst',
        fontSize: 22,
        onTap: () => {
          const res = GameState.activateMultiTap('free');
          AudioManager.play('upgrade');
          ToastManager.show(`✦ 已免费开启 ×${res.mult} 连点体验！`, 'success');
          this.close();
          this._onActivated('multitap');
        },
      });
      freeBtn.position.set(cx, h - 78);
      this.body.addChild(freeBtn);
    } else {
      const active = GameState.autoTapActive;
      const left = GameState.autoTapLeftSec;
      const head = makeDisplayText('每秒 5 连自动狂点！', 28, 0xFFE57F, 0x093B28, 4.4);
      head.anchor.set(0.5);
      head.position.set(w - 178, 266);
      this.body.addChild(head);

      const st = makeText(
        active ? `自动营业运行中 · 剩余 ${formatClock(left)}` : '解放双手 · 自动爆钞票 + 苏晚活力热舞',
        17,
        active ? 0x7CFFCB : 0xD2F5E8,
        true,
      );
      st.anchor.set(0.5);
      st.position.set(w - 178, 316);
      if (st.width > 268) st.scale.set(268 / st.width);
      this.body.addChild(st);

      const adBtn = makeJewelButton({
        width: w - 88,
        height: 96,
        label: active ? '▶ 再续 5 分钟自动营业' : '▶ 免费开启自动营业（5分钟）',
        sub: '看激励视频 · 叠加连点器/收益转盘爽翻天',
        palette: 'emerald',
        fontSize: 26,
        shimmer: true,
        onTap: () => {
          Platform.showRewardedVideo('autoTapper', () => {
            GameState.activateAutoTap();
            AudioManager.play('chapter_unlock');
            ToastManager.show('✦ 全自动营业已启动，尽享满屏撒钱！', 'success');
            this.close();
            this._onActivated('autotap');
          });
        },
      });
      adBtn.position.set(cx, 480);
      this.body.addChild(adBtn);

      const tip = makeText('提示：可与「收益转盘」和「连点器」同时叠加生效！', 18, 0xA8DFCE, true);
      tip.anchor.set(0.5);
      tip.position.set(cx, h - 54);
      this.body.addChild(tip);
    }
  }
}
