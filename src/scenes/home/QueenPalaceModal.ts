/**
 * 女王殿堂 · 10 阶进化画大饼 + 帝国增益双页签中心（`QueenPalaceModal`）：
 * - Tab 1「十阶女皇」：Lv.1 即可点看全部 1~10 阶形态（压轴第 10 阶「云顶星空女皇」独立奢华全幅主视觉 + ×5.0 宏大预期），拉满长线目标感；
 * - Tab 2「帝国增益」：可视化宝石卡片总览当前商业帝国 8 大核心乘区。
 */
import * as PIXI from 'pixi.js';
import { PALACE_TIERS } from '@/data/p0Content';
import { AudioManager } from '@/core/AudioManager';
import { GameState } from '@/managers/GameState';
import { formatMoney } from '@/sim/format';
import { JEWEL, PopupModal, makeJewelButton, type PopupFrameOptions } from '@/ui/PopupModal';
import { makeDisplayText, makeStickerSprite, makeText } from '@/ui/theme';
import { applyFit, fitCover, gameTexture, isTextureReady, whenTextureReady } from '@/utils/assets';

export type PalaceTab = 'tiers' | 'buffs';

export class QueenPalaceModal extends PopupModal {
  private _tab: PalaceTab = 'tiers';
  private _selectedTier = 9; // 默认展示压轴第 10 阶（索引 9）或当前最高阶，直接给玩家震撼视觉预期！

  constructor(_onStageUpdated?: () => void) {
    super(64);
  }

  openTab(tab: PalaceTab): void {
    this._tab = tab;
    if (tab === 'tiers') {
      // 默认聚焦压轴第 10 阶「云顶星空女皇」画大饼，也可点下面任意 1~10 阶缩略格切换！
      this._selectedTier = PALACE_TIERS.length - 1;
    }
    this.open();
  }

  protected getFrameSpec(): PopupFrameOptions {
    return {
      width: 668,
      height: 928,
      title: this._tab === 'buffs' ? '商业帝国增益总览' : '女王殿堂 · 十阶蜕变',
      headerColor: JEWEL.amethystMid,
      headerBorder: JEWEL.goldTop,
      cardFill: 0x1A1133,
      cardBorder: JEWEL.goldTop,
      showSunburst: this._tab === 'tiers',
      darkBody: true,
      closeOnBackdrop: true,
    };
  }

  protected buildContent(w: number, h: number): void {
    // 顶部 2 页签切换栏（十阶女皇 / 帝国增益）
    const tabs: Array<[PalaceTab, string]> = [
      ['tiers', '十阶女皇'],
      ['buffs', '帝国增益'],
    ];
    const tabW = 264;
    const gap = 22;
    const totalW = tabW * 2 + gap;
    const sx = (w - totalW) / 2;
    tabs.forEach(([key, label], i) => {
      const on = this._tab === key;
      const btn = makeJewelButton({
        width: tabW,
        height: 52,
        label,
        palette: on ? 'gold' : 'amethyst',
        fontSize: 22,
        shimmer: on,
        onTap: () => {
          if (this._tab === key) return;
          this._tab = key;
          this.rebuild();
        },
      });
      btn.position.set(sx + i * (tabW + gap) + tabW / 2, 74);
      this.body.addChild(btn);
    });

    if (this._tab === 'tiers') {
      this._buildTiersTab(w, h);
    } else {
      this._buildBuffsTab(w, h);
    }
  }

  private _buildTiersTab(w: number, h: number): void {
    const cx = w / 2;
    const tier = PALACE_TIERS[this._selectedTier] ?? PALACE_TIERS[0];
    const netWorth = GameState.save.netWorth;
    const unlocked = netWorth >= tier.unlockNetWorth;

    // 1. 中央超大 9:16 视觉画大饼预览窗
    const boxX = 36;
    const boxY = 114;
    const boxW = w - 72;
    const boxH = 516;

    const mask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(boxX, boxY, boxW, boxH, 24).endFill();
    const stageWrap = new PIXI.Container();
    stageWrap.mask = mask;

    const bgSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyBg = (): void => {
      if (bgSp.destroyed) return;
      const tex = gameTexture(tier.sceneImg);
      if (!isTextureReady(tex)) return;
      bgSp.texture = tex;
      if (tier.fullIllustration) {
        // 竖版人物终极海报：顶部对齐完整展现皇冠、五官与星空礼服（绝不裁头！）
        const sc = Math.max(boxW / tex.width, boxH / tex.height);
        bgSp.scale.set(sc);
        bgSp.position.set(boxX + (boxW - tex.width * sc) / 2, boxY - 8);
      } else {
        const fit = fitCover(tex.width, tex.height, boxW, boxH);
        applyFit(bgSp, fit);
        bgSp.x += boxX;
        bgSp.y += boxY;
      }
    };
    if (isTextureReady(gameTexture(tier.sceneImg))) applyBg();
    else whenTextureReady(tier.sceneImg, applyBg);
    stageWrap.addChild(bgSp);

    // 若非完整构图全幅插画，则叠加苏晚对应高定立绘
    if (!tier.fullIllustration && tier.figureImg) {
      const fig = makeStickerSprite(tier.figureImg, boxW * 0.72, boxH * 0.96, false);
      fig.anchor.set(0.5, 1);
      fig.position.set(cx, boxY + boxH + 18);
      stageWrap.addChild(fig);
    }

    // 底部深紫黑渐隐托底，确保文字 100% 锐利可读
    const shade = new PIXI.Graphics()
      .beginFill(0x120A24, 0.80)
      .drawRect(boxX, boxY + boxH - 146, boxW, 146)
      .endFill();
    stageWrap.addChild(shade);

    const frame = new PIXI.Graphics()
      .lineStyle(3.5, JEWEL.goldTop, 1)
      .drawRoundedRect(boxX, boxY, boxW, boxH, 24);
    this.body.addChild(mask, stageWrap, frame);

    // 左上角轻巧阶位徽章 + 右上角状态签（完全避开中央女皇皇冠与头部！）
    const nameBadge = new PIXI.Graphics()
      .lineStyle(2.2, JEWEL.goldTop, 1)
      .beginFill(0x2D1357, 0.88)
      .drawRoundedRect(boxX + 14, boxY + 14, 244, 38, 19)
      .endFill();
    const nameTxt = makeDisplayText(tier.name, 19, 0xFFE57F, 0x26084A, 3.2);
    nameTxt.anchor.set(0.5);
    nameTxt.position.set(boxX + 136, boxY + 33);
    if (nameTxt.width > 224) nameTxt.scale.set(224 / nameTxt.width);
    this.body.addChild(nameBadge, nameTxt);

    const lockPill = new PIXI.Graphics()
      .beginFill(unlocked ? JEWEL.emeraldDeep : 0xD91E5B, 0.94)
      .drawRoundedRect(boxX + boxW - 126, boxY + 14, 112, 36, 18)
      .endFill();
    const lockTxt = makeDisplayText(unlocked ? '已加冕' : '终极预告', 16, 0xFFFFFF, 0x240814, 2.8);
    lockTxt.anchor.set(0.5);
    lockTxt.position.set(boxX + boxW - 70, boxY + 32);
    this.body.addChild(lockPill, lockTxt);

    // 底部文案区
    const bonusTxt = makeDisplayText(`${tier.rankTitle} · ${tier.bonusLabel}`, 23, 0xFFE885, 0x24093D, 4.0);
    bonusTxt.anchor.set(0.5);
    bonusTxt.position.set(cx, boxY + boxH - 96);
    if (bonusTxt.width > boxW - 36) bonusTxt.scale.set((boxW - 36) / bonusTxt.width);

    const tagTxt = makeText(tier.tagline, 18, 0xF0E6FF, true);
    tagTxt.anchor.set(0.5);
    tagTxt.position.set(cx, boxY + boxH - 58);
    if (tagTxt.width > boxW - 36) tagTxt.scale.set((boxW - 36) / tagTxt.width);

    const reqStr = unlocked
      ? '✦ 你已达成该阶位身价门槛！'
      : `达成门槛：累计身价 ¥${formatMoney(tier.unlockNetWorth)}（当前 ¥${formatMoney(netWorth)}）`;
    const reqTxt = makeText(reqStr, 17, unlocked ? 0x69F0AE : 0xFFB8C9, true);
    reqTxt.anchor.set(0.5);
    reqTxt.position.set(cx, boxY + boxH - 26);
    this.body.addChild(bonusTxt, tagTxt, reqTxt);

    // 2. 底部 10 阶网格快捷切换栏（2行 × 5列，1~10 阶随时点看！）
    const gridY = boxY + boxH + 18;
    const cols = 5;
    const gGap = 10;
    const cellW = Math.floor((w - 72 - gGap * (cols - 1)) / cols);
    const cellH = 82;

    PALACE_TIERS.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 36 + col * (cellW + gGap);
      const y = gridY + row * (cellH + 10);
      const sel = idx === this._selectedTier;
      const ok = netWorth >= item.unlockNetWorth;

      const cell = new PIXI.Container();
      const bg = new PIXI.Graphics()
        .lineStyle(sel ? 3.2 : 1.8, sel ? JEWEL.goldTop : ok ? 0x52F28B : 0x5B3F8A, 1)
        .beginFill(sel ? 0x5A238E : ok ? 0x1D4037 : 0x261845, 0.96)
        .drawRoundedRect(x, y, cellW, cellH, 14)
        .endFill();
      const tNum = makeDisplayText(`${item.tier}阶`, 21, sel ? 0xFFF275 : 0xFFFFFF, 0x1E0838, 3.2);
      tNum.anchor.set(0.5);
      tNum.position.set(x + cellW / 2, y + 28);
      const tMul = makeText(item.empireMultHint, 16, ok ? 0x69F0AE : 0xD2C2F5, true);
      tMul.anchor.set(0.5);
      tMul.position.set(x + cellW / 2, y + 58);

      cell.addChild(bg, tNum, tMul);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.hitArea = new PIXI.Rectangle(x, y, cellW, cellH);
      cell.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        this._selectedTier = idx;
        this.rebuild();
      });
      this.body.addChild(cell);
    });

    const foot = makeText('点击上方 1~10 阶徽章，提前预览终极云顶女皇盛典形态', 17, 0xBCA8E8, true);
    foot.anchor.set(0.5);
    foot.position.set(cx, h - 38);
    this.body.addChild(foot);
  }

  private _buildBuffsTab(w: number, _h: number): void {
    const syn = GameState.synergies;
    const save = GameState.save;
    const rows: Array<[string, string, number]> = [
      ['商业帝国总乘区', `×${syn.empireMult.toFixed(2)}`, JEWEL.goldMid],
      ['当前赛季永久名望', `第 ${save.season} 季 · ×${syn.seasonMult.toFixed(2)}`, JEWEL.amethystMid],
      ['全门店基础收益光环', `+${Math.round((syn.allShopMult - 1) * 100)}%`, JEWEL.emeraldMid],
      ['全员店员产出加成', `+${Math.round((syn.staffMult - 1) * 100)}%`, JEWEL.sapphireMid],
      ['手艺暴击率（触发×3）', `${Math.round(syn.critChance * 100)}%`, JEWEL.rubyMid],
      ['门店升级法务减免', `-${Math.round(syn.costDiscount * 100)}%`, 0x16A394],
      ['高定衣橱 + 知名度加成', `+${Math.round((syn.outfitBonus + syn.fameBonus) * 100)}%`, 0xD9468F],
      ['收益转盘 / 连点器实时倍率', `转盘 ×${GameState.wheelMult} · 连点 ×${GameState.multiTapMult}`, JEWEL.goldDeep],
    ];

    const startY = 126;
    const rowH = 84;
    const gap = 12;
    rows.forEach(([label, val, col], i) => {
      const y = startY + i * (rowH + gap);
      const card = new PIXI.Graphics()
        .lineStyle(2, col, 0.9)
        .beginFill(0x251947, 0.95)
        .drawRoundedRect(32, y, w - 64, rowH, 16)
        .endFill();
      const dot = new PIXI.Graphics().beginFill(col, 1).drawCircle(60, y + rowH / 2, 10).endFill();
      const lTxt = makeText(label, 21, 0xE8DFFF, true);
      lTxt.anchor.set(0, 0.5);
      lTxt.position.set(84, y + rowH / 2);
      const vTxt = makeDisplayText(val, 22, 0xFFE57F, 0x1A0C33, 3.4);
      vTxt.anchor.set(1, 0.5);
      vTxt.position.set(w - 54, y + rowH / 2);
      this.body.addChild(card, dot, lTxt, vTxt);
    });
  }
}
