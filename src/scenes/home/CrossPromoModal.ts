/**
 * 工作室同厂新作远端热更推荐弹窗（翻盘女王 · 皇室丝绒香槟高定风）：
 * - 纯 PIXI.Graphics + PIXI.Text 矢量绘制，零外部贴图依赖，秒开无闪烁；
 * - 角标、标题、副标题、口令与目标 AppID 全量来自 GameOS 远端热下发规则；
 * - 主 CTA「立即免费试玩」严格在 pointertap 同步调用栈内触发 wx.navigateToMiniProgram。
 */
import * as PIXI from 'pixi.js';
import { analytics } from '@/analytics';
import { AudioManager } from '@/core/AudioManager';
import {
  MatrixCrossPromoService,
  type MatrixCrossPromoRule,
} from '@/services/MatrixCrossPromoService';
import { drawDiamondStar, drawEditorialIcon } from '@/ui/EditorialIcons';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeText } from '@/ui/theme';

const CARD_W = 620;
const CARD_H_WITH_CODE = 628;
const CARD_H_NO_CODE = 588;

export class CrossPromoModal extends PopupModal {
  private _rule: MatrixCrossPromoRule | null = null;

  constructor() {
    super(68);
  }

  /** 以指定远端互推规则弹出推荐弹板并上报 open_modal 点击。 */
  openWithRule(rule: MatrixCrossPromoRule): void {
    const wasOpen = this.isOpen;
    this._rule = rule;
    super.open();
    if (!wasOpen) {
      analytics.trackCrossPromoClick({
        targetGame: rule.target_game_key,
        slotId: rule.slot,
        creativeId: rule.creative_id,
        action: 'open_modal',
      });
    }
  }

  override close(silent = false): void {
    const wasOpen = this.isOpen;
    super.close();
    if (wasOpen && !silent) {
      AudioManager.play('ui_close');
    }
  }

  /** 兼容 OverlayManager 视口变化时的自动重排钩子。 */
  relayout(): void {
    if (this.isOpen) this.rebuild();
  }

  protected getFrameSpec(): PopupFrameOptions {
    const rule = this._rule;
    const badge = (rule?.badge_text || '同厂新作').trim().slice(0, 10) || '同厂新作';
    return {
      width: CARD_W,
      height: rule?.gift_code ? CARD_H_WITH_CODE : CARD_H_NO_CODE,
      title: badge,
      headerColor: JEWEL.rubyDeep,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x24101B,
      cardBorder: JEWEL.goldTop,
      showSunburst: true,
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, h: number): void {
    const rule = this._rule;
    if (!rule) return;

    const cx = w / 2;
    const innerW = w - 84;

    // 1. 顶部皇室酒红丝绒星冕徽章（纯矢量香槟金线 + 四角星芒）
    const crestBg = new PIXI.Graphics();
    crestBg
      .beginFill(0xFFE469, 0.14)
      .drawCircle(cx, 92, 52)
      .endFill()
      .lineStyle(2.4, JEWEL.goldTop, 0.96)
      .beginFill(0x4A1228, 0.98)
      .drawCircle(cx, 92, 42)
      .endFill()
      .lineStyle(1.1, 0xFFF4CC, 0.45)
      .drawCircle(cx, 92, 35);

    // 两侧细香槟金线翼饰与星芒
    crestBg
      .lineStyle(1.4, JEWEL.goldTop, 0.55)
      .moveTo(cx - 152, 92)
      .lineTo(cx - 60, 92)
      .moveTo(cx + 60, 92)
      .lineTo(cx + 152, 92);
    drawDiamondStar(crestBg, cx - 160, 92, 6, JEWEL.goldTop, 0.9);
    drawDiamondStar(crestBg, cx + 160, 92, 6, JEWEL.goldTop, 0.9);
    drawDiamondStar(crestBg, cx - 72, 64, 4.5, 0xFF9EBB, 0.85);
    drawDiamondStar(crestBg, cx + 74, 66, 4.5, 0xFFE469, 0.85);
    this.body.addChild(crestBg);

    const crestIcon = new PIXI.Graphics();
    drawEditorialIcon(crestIcon, rule.gift_code ? 'gift' : 'crown', 46, 0xFFF5D1, 0xFF7FA3);
    crestIcon.position.set(cx, 92);
    this.body.addChild(crestIcon);

    // 2. 目标新作标题
    const titleTxt = makeDisplayText(rule.title || '同厂精选新作', 32, 0xFFF9E6, 0x4A1022, 4.2);
    titleTxt.anchor.set(0.5, 0);
    titleTxt.position.set(cx, 152);
    if (titleTxt.width > innerW) {
      titleTxt.scale.set(innerW / titleTxt.width);
    }
    this.body.addChild(titleTxt);

    // 3. 卖点副标题（自动换行，防超长文案溢出）
    const subTxt = makeText(rule.subtitle || '免下载即点即玩 · 幸运呱同厂精品', 22, 0xF5D9C4, false);
    subTxt.style.wordWrap = true;
    subTxt.style.wordWrapWidth = innerW - 12;
    subTxt.style.align = 'center';
    subTxt.style.lineHeight = 32;
    subTxt.anchor.set(0.5, 0);
    subTxt.position.set(cx, 204);
    if (subTxt.height > 96) {
      subTxt.scale.set(96 / subTxt.height);
    }
    this.body.addChild(subTxt);

    // 4. 纤细香槟金星芒分隔线
    const divider = new PIXI.Graphics();
    divider
      .lineStyle(1.4, JEWEL.goldTop, 0.42)
      .moveTo(52, 316)
      .lineTo(cx - 18, 316)
      .moveTo(cx + 18, 316)
      .lineTo(w - 52, 316);
    drawDiamondStar(divider, cx, 316, 6.5, JEWEL.goldTop, 0.95);
    this.body.addChild(divider);

    // 5. 可选专属口令礼遇卡 / 无口令时展示同厂即玩礼遇卡
    const boxX = 44;
    const boxW = w - 88;
    const boxY = 338;
    const boxG = new PIXI.Graphics();

    if (rule.gift_code) {
      const boxH = 128;
      boxG
        .beginFill(0x0F050B, 0.35)
        .drawRoundedRect(boxX, boxY + 5, boxW, boxH, 20)
        .endFill()
        .lineStyle(2.4, JEWEL.goldTop, 0.92)
        .beginFill(0x381728, 0.96)
        .drawRoundedRect(boxX, boxY, boxW, boxH, 20)
        .endFill()
        .lineStyle(1, 0xFFF3CC, 0.32)
        .drawRoundedRect(boxX + 6, boxY + 6, boxW - 12, boxH - 12, 15);
      drawDiamondStar(boxG, boxX + 20, boxY + 20, 4.5, JEWEL.goldTop, 0.85);
      drawDiamondStar(boxG, boxX + boxW - 20, boxY + 20, 4.5, JEWEL.goldTop, 0.85);
      this.body.addChild(boxG);

      const codeTitle = makeText('✦ 剧迷专属礼遇口令 ✦', 17, 0xF5C97B, true);
      codeTitle.anchor.set(0.5);
      codeTitle.position.set(cx, boxY + 26);

      const codeVal = makeDisplayText(rule.gift_code, 30, 0xFFF4B8, 0x4A1022, 3.8);
      codeVal.anchor.set(0.5);
      codeVal.position.set(cx, boxY + 68);
      if (codeVal.width > boxW - 44) {
        codeVal.scale.set((boxW - 44) / codeVal.width);
      }

      const codeHint = makeText('点击下方按钮自动复制口令并跳转，进游即领', 17, 0xEBD0BE, false);
      codeHint.anchor.set(0.5);
      codeHint.position.set(cx, boxY + 104);
      if (codeHint.width > boxW - 36) {
        codeHint.scale.set((boxW - 36) / codeHint.width);
      }

      this.body.addChild(codeTitle, codeVal, codeHint);
    } else {
      const boxH = 90;
      boxG
        .lineStyle(1.8, JEWEL.goldTop, 0.72)
        .beginFill(0x351626, 0.92)
        .drawRoundedRect(boxX, boxY, boxW, boxH, 18)
        .endFill();
      this.body.addChild(boxG);

      const perkLine = makeText('✦ 幸运呱同厂精品 · 免下载即点即玩 ✦', 20, 0xFFE48A, true);
      perkLine.anchor.set(0.5);
      perkLine.position.set(cx, boxY + 30);
      if (perkLine.width > boxW - 36) {
        perkLine.scale.set((boxW - 36) / perkLine.width);
      }

      const perkSub = makeText('微信官方内秒开试玩，不占手机存储空间', 17, 0xEBD0BE, false);
      perkSub.anchor.set(0.5);
      perkSub.position.set(cx, boxY + 63);
      if (perkSub.width > boxW - 36) {
        perkSub.scale.set((boxW - 36) / perkSub.width);
      }

      this.body.addChild(perkLine, perkSub);
    }

    // 6. 醒目鎏金扫光主 CTA 按钮（严格在 pointertap 同步调用栈内触发微信跳转）
    const ctaBtn = makeJewelButton({
      width: w - 108,
      height: 82,
      label: '立即免费试玩',
      sub: rule.gift_code ? '自动复制口令 · 秒开直达' : '微信内免下载即点即玩',
      palette: 'gold',
      fontSize: 28,
      shimmer: true,
      onTap: () => {
        MatrixCrossPromoService.triggerJump(rule, () => this.close(true));
      },
    });
    ctaBtn.position.set(cx, h - 82);
    this.body.addChild(ctaBtn);
  }
}
