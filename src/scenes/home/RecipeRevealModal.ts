/**
 * 爆品研发出炉 / 精进视觉揭晓弹窗（`RecipeRevealModal` · v14 极简高定画报版）：
 * 彻底告别层层套娃边框与机械拼接小字，聚焦「超大成品插画 + 品阶大名 + 一眼看清的核心大数字 + 一行收获提示 + 1主1次按钮」。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  SHOP_ICONS,
  ingredientIconPath,
  recipeIconPath,
} from '@/data/art';
import type { RecipeGrade } from '@/data/recipes';
import { shopById, type ShopId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { findIngredients, formatRecipeBuff, type ResolvedRecipe } from '@/sim/recipeSim';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import {
  COLORS,
  makeDisplayText,
  makeNumText,
  makeOrnatePanel,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import { ShopEquipPickerModal } from './ShopEquipPickerModal';

export interface RecipeRevealOptions {
  recipe: ResolvedRecipe;
  isNew: boolean;
  rosesGained: number;
  autoShopId: ShopId | null;
}

const GRADE_STYLE: Readonly<Record<RecipeGrade, { label: string; bg: number; stroke: number }>> = {
  SS: { label: 'SS 传世', bg: 0xC64435, stroke: 0x6A1E15 },
  S: { label: 'S 招牌', bg: 0xD88F24, stroke: 0x7A490D },
  A: { label: 'A 匠心', bg: 0xDC6E4D, stroke: 0x7B321D },
  B: { label: 'B 试制', bg: 0x3A9660, stroke: 0x1D5836 },
};

const CARD_W = 620;

class RecipeRevealModalView extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private readonly _rays = new PIXI.Graphics();
  private readonly _dishWrap = new PIXI.Container();
  private _resolve: ((goCodex: boolean) => void) | null = null;
  private _opts: RecipeRevealOptions | null = null;
  private readonly _tickFn = (dt: number): void => {
    this._rays.rotation += 0.22 * (dt / 60);
  };

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 88;
    this._dim.eventMode = 'static';
    this._dim.on('pointertap', () => this._finish(false));
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card);
    OverlayManager.container.addChild(this);
  }

  show(opts: RecipeRevealOptions): Promise<boolean> {
    this._finish(false, true);
    this._opts = opts;
    this.visible = true;
    OverlayManager.bringToFront();
    this.relayout();

    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);

    TweenManager.cancelTarget(this);
    TweenManager.cancelTarget(this._card.scale);
    TweenManager.cancelTarget(this._dishWrap.scale);
    this.alpha = 0;
    this._card.scale.set(0.92);
    this._dishWrap.scale.set(0.58);

    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.26, ease: Ease.easeOutBack });
    TweenManager.to({ target: this._dishWrap.scale, props: { x: 1, y: 1 }, duration: 0.40, ease: Ease.easeOutBack });

    return new Promise((resolve) => {
      this._resolve = resolve;
    });
  }

  relayout(): void {
    const opts = this._opts;
    if (!opts) return;
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const r = opts.recipe;
    const hasQuote = r.isSignature && Boolean(r.desc);
    const cardH = hasQuote ? 768 : 720;

    this._dim.clear()
      .beginFill(COLORS.mask, 0.58)
      .drawRect(0, 0, W, H)
      .endFill();

    for (const c of this._card.removeChildren()) {
      if (c !== this._rays && c !== this._dishWrap) c.destroy({ children: true });
    }
    for (const c of this._dishWrap.removeChildren()) c.destroy({ children: true });

    this._card.position.set(W / 2, H / 2);

    // 1. 单一温润雕金白瓷主卡（内部彻底零套娃！）
    const panel = makeOrnatePanel(CARD_W, cardH);
    panel.position.set(-CARD_W / 2, -cardH / 2);
    this._card.addChild(panel);

    // 2. 顶部极简星芒标题（无厚重横幅挤压）
    const topY = -cardH / 2 + 52;
    const headerTitle = opts.isNew
      ? (r.isSignature ? '破译传世秘方' : '新品研发出炉')
      : `配方精进 · Lv.${r.level}`;
    const titleTxt = makeText(headerTitle, 25, COLORS.goldDeep, true);
    titleTxt.style.letterSpacing = 3;
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(0, topY);
    const deco = new PIXI.Graphics();
    drawDiamondStar(deco, -titleTxt.width / 2 - 22, topY, 6, COLORS.gold, 0.95);
    drawDiamondStar(deco, titleTxt.width / 2 + 22, topY, 6, COLORS.gold, 0.95);
    this._card.addChild(deco, titleTxt);

    // 3. 居中超大成品聚光舞台（旋转金芒 + 216px 成品插画）
    const dishCenterY = -cardH / 2 + 206;
    this._drawSunburst(this._rays, 162, r.grade === 'SS' ? 0xFFCC66 : 0xFFE29B);
    this._rays.position.set(0, dishCenterY);
    this._card.addChild(this._rays);

    this._dishWrap.position.set(0, dishCenterY);
    const halo = new PIXI.Graphics()
      .beginFill(0xFFF6E0, 0.72)
      .drawCircle(0, 0, 114)
      .endFill()
      .beginFill(0xFFFDF8, 0.96)
      .drawCircle(0, 0, 96)
      .endFill();
    drawDiamondStar(halo, -104, -64, 7.5, 0xEBB958, 0.95);
    drawDiamondStar(halo, 108, -50, 6, 0xE46C5E, 0.9);
    drawDiamondStar(halo, 96, 72, 6.5, 0xEBB958, 0.9);

    const dishSp = makeStickerSprite(recipeIconPath(r.comboKey), 208, 208, true);
    this._dishWrap.addChild(halo, dishSp);

    // 品阶圆章（左上）+ 等级标（右下）
    const gs = GRADE_STYLE[r.grade];
    const gBadge = new PIXI.Graphics()
      .beginFill(gs.bg, 1)
      .drawRoundedRect(-124, -106, 108, 36, 18)
      .endFill();
    const gTxt = makeDisplayText(gs.label, 18, 0xFFFFFF, gs.stroke, 2.4);
    gTxt.anchor.set(0.5);
    gTxt.position.set(-70, -88);

    const lvPill = new PIXI.Graphics()
      .beginFill(0x4A3423, 0.9)
      .drawRoundedRect(50, 74, 72, 32, 16)
      .endFill();
    const lvTxt = makeNumText(`Lv.${r.level}`, 17, 0xFFF7E2);
    lvTxt.anchor.set(0.5);
    lvTxt.position.set(86, 90);

    this._dishWrap.addChild(gBadge, gTxt, lvPill, lvTxt);
    this._card.addChild(this._dishWrap);

    // 4. 爆品大名（34px 醒目视觉锚点）
    const nameY = dishCenterY + 140;
    const nameTxt = makeText(r.name, 34, COLORS.ink, true);
    nameTxt.anchor.set(0.5);
    nameTxt.position.set(0, nameY);
    if (nameTxt.width > CARD_W - 80) nameTxt.scale.set((CARD_W - 80) / nameTxt.width);
    this._card.addChild(nameTxt);

    // 5. 极简三食材图标链（零外框、零小字，纯图形语言）
    const triple = findIngredients(r.comboKey);
    const chainY = nameY + 52;
    if (triple) {
      const step = 76;
      const startX = -step;
      triple.forEach((ing, idx) => {
        const cx = startX + idx * step;
        const disc = new PIXI.Graphics()
          .beginFill(0xFBF2E2, 0.95)
          .drawCircle(cx, chainY, 24)
          .endFill();
        const ic = makeStickerSprite(ingredientIconPath(ing.id), 40, 40, true);
        ic.position.set(cx, chainY);
        this._card.addChild(disc, ic);

        if (idx < 2) {
          const plus = makeText('+', 18, COLORS.goldDeep, true);
          plus.anchor.set(0.5);
          plus.position.set(cx + step / 2, chainY - 1);
          this._card.addChild(plus);
        }
      });
    }

    // 6. 唯一核心收益聚焦区（无任何子边框套娃，超大字号突出重点！）
    const buffY = chainY + 42;
    const buffH = hasQuote ? 140 : 104;
    const buffW = CARD_W - 84;
    const buffWash = new PIXI.Graphics()
      .beginFill(0xFCEFE0, 0.85)
      .drawRoundedRect(-buffW / 2, buffY, buffW, buffH, 24)
      .endFill();
    this._card.addChild(buffWash);

    const mainBuff = makeText(formatRecipeBuff(r), 27, COLORS.roseDeep, true);
    mainBuff.anchor.set(0.5);
    mainBuff.position.set(0, buffY + 36);
    if (mainBuff.width > buffW - 36) mainBuff.scale.set((buffW - 36) / mainBuff.width);
    this._card.addChild(mainBuff);

    const subBuff = makeText('挂载门店额外享 客单价 +15%', 18, COLORS.goldDeep, true);
    subBuff.anchor.set(0.5);
    subBuff.position.set(0, buffY + 74);
    this._card.addChild(subBuff);

    if (hasQuote) {
      const quote = makeText(`「${r.desc}」`, 15, COLORS.inkSoft);
      quote.style.wordWrap = true;
      quote.style.wordWrapWidth = buffW - 44;
      quote.style.align = 'center';
      quote.anchor.set(0.5, 0);
      quote.position.set(0, buffY + 98);
      this._card.addChild(quote);
    }

    // 7. 轻量单行收获与门店上架状态（彻底去掉并排小框）
    const infoY = buffY + buffH + 34;
    const infoRow = new PIXI.Container();
    let curX = 0;

    if (opts.rosesGained > 0) {
      const rIco = makeStickerSprite(ICONS.currencyRose, 32, 32, true);
      rIco.position.set(curX + 16, 0);
      const rTxt = makeText(`首创 +${opts.rosesGained} 玫瑰`, 19, COLORS.roseDeep, true);
      rTxt.anchor.set(0, 0.5);
      rTxt.position.set(curX + 36, 0);
      infoRow.addChild(rIco, rTxt);
      curX += 36 + rTxt.width;
    }

    if (opts.rosesGained > 0 && opts.autoShopId) {
      const dot = makeText('·', 22, COLORS.inkMuted, true);
      dot.anchor.set(0.5);
      dot.position.set(curX + 18, -1);
      infoRow.addChild(dot);
      curX += 36;
    }

    if (opts.autoShopId) {
      const sName = shopById(opts.autoShopId).name;
      const sIco = makeStickerSprite(SHOP_ICONS[opts.autoShopId], 34, 34, true);
      sIco.position.set(curX + 17, 0);
      const sTxt = makeText(`已上架「${sName}」`, 19, COLORS.mint, true);
      sTxt.anchor.set(0, 0.5);
      sTxt.position.set(curX + 38, 0);
      infoRow.addChild(sIco, sTxt);
      curX += 38 + sTxt.width;
    } else if (opts.rosesGained <= 0) {
      const sTxt = makeText('尚未上架门店，可点右下角选店挂载', 18, COLORS.inkSoft, true);
      sTxt.anchor.set(0, 0.5);
      sTxt.position.set(0, 0);
      infoRow.addChild(sTxt);
      curX = sTxt.width;
    }

    infoRow.position.set(-curX / 2, infoY);
    if (curX > CARD_W - 72) {
      const s = (CARD_W - 72) / curX;
      infoRow.scale.set(s);
      infoRow.position.set(-(curX * s) / 2, infoY);
    }
    this._card.addChild(infoRow);

    // 8. 底部 1 次 1 主清爽双按钮
    const btnY = cardH / 2 - 60;
    const keepBtn = new Button({
      width: 244,
      height: 68,
      variant: 'cream',
      fontSize: 22,
      label: '继续研发',
      onTap: () => {
        AudioManager.play('ui_click');
        this._finish(false);
      },
    });
    keepBtn.position.set(-134, btnY);

    const equipBtn = new Button({
      width: 256,
      height: 68,
      variant: opts.autoShopId ? 'gold' : 'rose',
      fontSize: 22,
      label: opts.autoShopId ? '更换门店' : '上架门店',
      onTap: () => {
        AudioManager.play('ui_click');
        const comboKey = r.comboKey;
        this._finish(false);
        ShopEquipPickerModal.pickShopForRecipe(comboKey);
      },
    });
    equipBtn.position.set(134, btnY);

    this._card.addChild(keepBtn, equipBtn);
  }

  private _drawSunburst(g: PIXI.Graphics, radius: number, color: number): void {
    g.clear();
    const rays = 14;
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = a0 + (Math.PI / rays) * 0.48;
      g.beginFill(color, 0.22)
        .moveTo(0, 0)
        .lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius)
        .lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius)
        .closePath()
        .endFill();
    }
  }

  private _finish(goCodex: boolean, silent = false): void {
    const r = this._resolve;
    if (!r) return;
    this._resolve = null;
    this._opts = null;
    Game.ticker.remove(this._tickFn);

    if (silent) {
      this.visible = false;
      this.alpha = 1;
      r(goCodex);
      return;
    }

    TweenManager.to({
      target: this,
      props: { alpha: 0 },
      duration: 0.14,
      ease: Ease.easeInQuad,
      onComplete: () => {
        this.visible = false;
        this.alpha = 1;
      },
    });
    r(goCodex);
  }
}

let _modal: RecipeRevealModalView | null = null;

export function showRecipeRevealModal(opts: RecipeRevealOptions): Promise<boolean> {
  if (!_modal) _modal = new RecipeRevealModalView();
  return _modal.show(opts);
}
