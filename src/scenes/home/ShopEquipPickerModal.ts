/**
 * 可视化「镇店爆品 ↔ 开业门店」双向选配弹窗（`ShopEquipPickerModal`）：
 * 彻底消灭盲目轮换！
 * - 模式 A (`pickShopForRecipe`)：从图鉴点某款爆品 → 弹出 2 列已开业门店大图标网格，实时预览换上后本店秒伤跃升（如 ¥571/s → ¥885/s ▲），点哪家挂哪家；
 * - 模式 B (`pickRecipeForShop`)：从门店实景厅或顶部橱窗条点某家门店 → 弹出可视化爆品货架，一键上架或更换镇店之宝。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_ICONS,
  recipeIconPath,
} from '@/data/art';
import type { RecipeGrade } from '@/data/recipes';
import { SHOPS, shopById, shopRecipeSlotMeta, type ShopId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { shopIncomeIn } from '@/sim/economy';
import { formatMoney } from '@/sim/format';
import {
  formatRecipeBuff,
  resolveRecipe,
  type ResolvedRecipe,
} from '@/sim/recipeSim';
import { Button } from '@/ui/Button';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  drawCreamCard,
  makeCouturePlaque,
  makeNumText,
  makeOrnatePanel,
  makeRibbonHeader,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';

const GRADE_BG: Readonly<Record<RecipeGrade, number>> = {
  SS: 0xC64435,
  S: 0xD88F24,
  A: 0xDC6E4D,
  B: 0x3A9660,
};

type PickerMode =
  | { kind: 'shopOverview'; onGoCraft?: () => void }
  | { kind: 'shopForRecipe'; comboKey: string }
  | { kind: 'recipeForShop'; shopId: ShopId; onGoCraft?: () => void };

class ShopEquipPickerModalView extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private readonly _scroll = new ScrollView();
  private _mode: PickerMode | null = null;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 96;
    this._dim.eventMode = 'static';
    this._dim.on('pointertap', () => this.close());
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card);
    OverlayManager.container.addChild(this);
  }

  openShopOverview(onGoCraft?: () => void): void {
    const openShops = SHOPS.filter((s) => (GameState.save.shops[s.id] ?? 0) > 0);
    if (openShops.length === 1) {
      this.pickRecipeForShop(openShops[0].id, onGoCraft);
      return;
    }
    this._mode = { kind: 'shopOverview', onGoCraft };
    this._open();
  }

  pickShopForRecipe(comboKey: string): void {
    this._mode = { kind: 'shopForRecipe', comboKey };
    this._open();
  }

  pickRecipeForShop(shopId: ShopId, onGoCraft?: () => void): void {
    this._mode = { kind: 'recipeForShop', shopId, onGoCraft };
    this._open();
  }

  close(): void {
    if (!this.visible) return;
    AudioManager.play('ui_close');
    TweenManager.to({
      target: this,
      props: { alpha: 0 },
      duration: 0.14,
      ease: Ease.easeInQuad,
      onComplete: () => {
        this.visible = false;
        this.alpha = 1;
        this._mode = null;
      },
    });
  }

  private _open(): void {
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');
    this.relayout();

    TweenManager.cancelTarget(this);
    TweenManager.cancelTarget(this._card.scale);
    this.alpha = 0;
    this._card.scale.set(0.92);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.25, ease: Ease.easeOutBack });
  }

  relayout(): void {
    const mode = this._mode;
    if (!mode) return;

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._dim.clear().beginFill(COLORS.mask, 0.56).drawRect(0, 0, W, H).endFill();

    this._scroll.parent?.removeChild(this._scroll);
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    for (const c of this._card.removeChildren()) c.destroy({ children: true });

    const cw = 684;
    const maxCh = Math.min(1020, H - Game.safeTop - Game.safeBottom - 80);
    let ch = maxCh;
    if (mode.kind === 'shopOverview') {
      const openCount = SHOPS.filter((s) => (GameState.save.shops[s.id] ?? 0) > 0).length;
      const rows = Math.max(1, Math.ceil(openCount / 2));
      ch = Math.min(maxCh, Math.max(368, 134 + rows * 212 + 16));
    }
    this._card.position.set(W / 2, H / 2 + 8);

    const panel = makeOrnatePanel(cw, ch);
    panel.position.set(-cw / 2, -ch / 2);
    this._card.addChild(panel);

    const headerTitle = mode.kind === 'shopOverview'
      ? '门店招牌 · 一键选菜上架'
      : mode.kind === 'shopForRecipe'
        ? '选择门店 · 上架镇店爆品'
        : shopRecipeSlotMeta(mode.shopId).pickerHeader;
    const ribbon = makeRibbonHeader(headerTitle, cw - 80);
    ribbon.position.set(0, -ch / 2 + 12);
    this._card.addChild(ribbon);

    // 右上关闭圆钮
    const closeBtn = new PIXI.Container();
    closeBtn.position.set(cw / 2 - 42, -ch / 2 + 40);
    closeBtn.addChild(drawCreamCard(new PIXI.Graphics(), -22, -22, 44, 44, 22, { fill: 0xFFFDF8, borderColor: 0xDFB870 }));
    const xTxt = makeText('×', 28, COLORS.inkSoft, true);
    xTxt.anchor.set(0.5);
    xTxt.position.set(0, -2);
    closeBtn.addChild(xTxt);
    closeBtn.eventMode = 'static';
    closeBtn.cursor = 'pointer';
    closeBtn.on('pointertap', () => this.close());
    this._card.addChild(closeBtn);

    if (mode.kind === 'shopOverview') {
      this._buildShopOverview(cw, ch, mode.onGoCraft);
    } else if (mode.kind === 'shopForRecipe') {
      this._buildShopGridForRecipe(mode.comboKey, cw, ch);
    } else {
      this._buildRecipeShelfForShop(mode.shopId, cw, ch, mode.onGoCraft);
    }
  }

  /** 极简门店供应总览：替代原先常驻占屏的顶部「产业供应」杂乱条，点哪家店直接选菜 */
  private _buildShopOverview(cw: number, ch: number, onGoCraft?: () => void): void {
    const save = GameState.save;
    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    const innerW = cw - 56;
    const listTop = -ch / 2 + 96;
    const listH = ch / 2 - 28 - listTop;

    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(200, listH));
    this._card.addChild(this._scroll);

    if (openShops.length === 0) {
      const tip = makeText('先在「产业」开启第一家门店，再来这里安排镇店招牌！', 21, COLORS.inkSoft, true);
      tip.style.wordWrap = true;
      tip.style.wordWrapWidth = innerW - 60;
      tip.style.align = 'center';
      tip.anchor.set(0.5, 0);
      tip.position.set(innerW / 2, 110);
      this._scroll.content.addChild(tip);
      this._scroll.setContentHeight(240);
      return;
    }

    const gap = 16;
    const cardW = Math.floor((innerW - gap) / 2);
    const cardH = 196;

    openShops.forEach((shop, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const sLv = save.shops[shop.id] ?? 0;
      const eqKey = save.equippedRecipes?.[shop.id] ?? null;
      const eqLv = eqKey ? (save.discoveredRecipes?.[eqKey] ?? 0) : 0;
      const eqRec = eqKey && eqLv > 0 ? resolveRecipe(eqKey, eqLv) : null;

      const cell = new PIXI.Container();
      cell.position.set(col * (cardW + gap), row * (cardH + gap));
      cell.addChild(
        new PIXI.Graphics()
          .lineStyle(eqRec ? 1.5 : 2.2, eqRec ? 0xE7CFA4 : COLORS.rose, 1)
          .beginFill(eqRec ? 0xFFFDF9 : 0xFFF4EF, 1)
          .drawRoundedRect(0, 0, cardW, cardH, 24)
          .endFill(),
      );

      const sIco = makeStickerSprite(SHOP_ICONS[shop.id], 68, 68, true);
      sIco.position.set(48, 48);
      const sName = makeText(shop.name, 22, COLORS.ink, true);
      sName.position.set(90, 20);
      const inc = shopIncomeIn(save, shop.id, sLv);
      const incTxt = makeNumText(`¥${formatMoney(inc)}/秒`, 17, COLORS.mint);
      incTxt.position.set(90, 52);
      cell.addChild(sIco, sName, incTxt);

      if (eqRec) {
        const dBg = new PIXI.Graphics()
          .beginFill(0xFAF0E0, 0.92)
          .drawRoundedRect(14, 102, cardW - 28, 76, 18)
          .endFill();
        const dIco = makeStickerSprite(recipeIconPath(eqRec.comboKey), 56, 56, true);
        dIco.position.set(48, 140);
        const dName = makeText(eqRec.name, 18, COLORS.ink, true);
        dName.position.set(84, 114);
        if (dName.width > cardW - 110) dName.scale.set((cardW - 110) / dName.width);
        const dHint = makeText(`Lv.${eqRec.level} · 点击更换`, 15, COLORS.goldDeep, true);
        dHint.position.set(84, 144);
        cell.addChild(dBg, dIco, dName, dHint);
      } else {
        const cta = new PIXI.Graphics()
          .beginFill(COLORS.rose, 1)
          .drawRoundedRect(18, 114, cardW - 36, 54, 27)
          .endFill();
        const ctaTxt = makeText('+ 选菜上架 (+15%客单)', 17, 0xFFFFFF, true);
        ctaTxt.anchor.set(0.5);
        ctaTxt.position.set(cardW / 2, 141);
        if (ctaTxt.width > cardW - 56) ctaTxt.scale.set((cardW - 56) / ctaTxt.width);
        cell.addChild(cta, ctaTxt);
      }

      cell.hitArea = new PIXI.Rectangle(0, 0, cardW, cardH);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.on('pointertap', () => {
        if (this._scroll.dragging) return;
        AudioManager.play('ui_click');
        this._mode = { kind: 'recipeForShop', shopId: shop.id, onGoCraft };
        this.relayout();
      });
      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(openShops.length / 2);
    this._scroll.setContentHeight(totalRows * (cardH + gap) + 12);
  }

  private _simulateShopIncomeWithRecipe(shopId: ShopId, comboKey: string | null): number {
    const save = GameState.save;
    const lv = save.shops[shopId] ?? 0;
    if (lv <= 0) return 0;
    const cloneEquipped: Partial<Record<ShopId, string>> = { ...save.equippedRecipes };
    for (const [k, v] of Object.entries(cloneEquipped) as [ShopId, string | undefined][]) {
      if (v === comboKey) delete cloneEquipped[k];
    }
    if (comboKey) cloneEquipped[shopId] = comboKey;
    else delete cloneEquipped[shopId];
    const mockSave = { ...save, equippedRecipes: cloneEquipped };
    return shopIncomeIn(mockSave, shopId, lv);
  }

  private _buildShopGridForRecipe(comboKey: string, cw: number, ch: number): void {
    const save = GameState.save;
    const lv = Math.max(1, save.discoveredRecipes[comboKey] ?? 1);
    const rec = resolveRecipe(comboKey, lv);

    // 顶部展示当前待挂载的爆品大图卡
    const topY = -ch / 2 + 88;
    const bannerW = cw - 56;
    const bannerH = 112;
    const banner = drawCreamCard(new PIXI.Graphics(), -bannerW / 2, topY, bannerW, bannerH, 22, {
      fill: 0xFFF7EA, borderColor: 0xDFB870, borderWidth: 2,
    });
    const dishFrame = drawCreamCard(new PIXI.Graphics(), -bannerW / 2 + 14, topY + 12, 88, 88, 18, {
      fill: 0xFFFDF9, borderColor: COLORS.rose, borderWidth: 1.8,
    });
    const dishIco = makeStickerSprite(recipeIconPath(comboKey), 76, 76, true);
    dishIco.position.set(-bannerW / 2 + 58, topY + 56);

    const gBadge = new PIXI.Graphics()
      .beginFill(GRADE_BG[rec.grade], 1)
      .drawRoundedRect(-bannerW / 2 + 116, topY + 18, 56, 26, 13)
      .endFill();
    const gTxt = makeText(`${rec.grade}级`, 14, 0xFFFFFF, true);
    gTxt.anchor.set(0.5);
    gTxt.position.set(-bannerW / 2 + 144, topY + 31);

    const rName = makeText(`${rec.name}  Lv.${rec.level}`, 23, COLORS.ink, true);
    rName.position.set(-bannerW / 2 + 182, topY + 16);

    const rBuff = makeText(`✦ ${formatRecipeBuff(rec)} · 另享挂载门店客单 +15%`, 17, COLORS.roseDeep, true);
    rBuff.position.set(-bannerW / 2 + 116, topY + 60);
    if (rBuff.width > bannerW - 134) rBuff.scale.set((bannerW - 134) / rBuff.width);

    this._card.addChild(banner, dishFrame, dishIco, gBadge, gTxt, rName, rBuff);

    // 滚动门店 2 列网格（已开业优先排前面）
    const listTop = topY + bannerH + 14;
    const listH = ch / 2 - 26 - listTop;
    const innerW = cw - 56;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(180, listH));
    this._card.addChild(this._scroll);

    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    const closedShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) <= 0);
    const ordered = [...openShops, ...closedShops];

    if (openShops.length === 0) {
      const tip = makeText('当前还没有已开业的门店，先去「名下产业」开启甜品摊即可挂载镇店爆品！', 20, COLORS.inkSoft, true);
      tip.style.wordWrap = true;
      tip.style.wordWrapWidth = innerW - 80;
      tip.style.align = 'center';
      tip.anchor.set(0.5, 0);
      tip.position.set(innerW / 2, 90);
      this._scroll.content.addChild(tip);
      this._scroll.setContentHeight(240);
      return;
    }

    const gap = 14;
    const cardW = Math.floor((innerW - gap) / 2);
    const cardH = 186;

    ordered.forEach((shop, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const sLv = save.shops[shop.id] ?? 0;
      const isOpen = sLv > 0;
      const curKey = save.equippedRecipes[shop.id] ?? null;
      const isThisEquipped = curKey === comboKey;
      const curEqRec = curKey && (save.discoveredRecipes[curKey] ?? 0) > 0
        ? resolveRecipe(curKey, save.discoveredRecipes[curKey])
        : null;

      const cell = new PIXI.Container();
      cell.position.set(col * (cardW + gap), row * (cardH + gap));
      cell.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cardW, cardH, 20, {
        fill: !isOpen ? 0xEFE6D8 : isThisEquipped ? 0xFFF1E8 : 0xFFFDF9,
        borderColor: isThisEquipped ? COLORS.rose : isOpen ? 0xDFB870 : 0xD2C4B0,
        borderWidth: isThisEquipped ? 2.8 : 1.8,
      }));

      // 门店大贴纸图标 + 名称等级
      const sIco = makeStickerSprite(SHOP_ICONS[shop.id], 62, 62, true);
      sIco.position.set(44, 44);
      if (!isOpen) sIco.alpha = 0.45;
      cell.addChild(sIco);

      const sName = makeText(shop.name, 20, isOpen ? COLORS.ink : COLORS.inkMuted, true);
      sName.position.set(82, 16);
      cell.addChild(sName);

      const roleMeta = shopRecipeSlotMeta(shop.id);
      const lvTxt = makeText(
        isOpen ? `Lv.${sLv} · ${roleMeta.roleTag}` : `未开业 · ${roleMeta.roleTag}`,
        14,
        isOpen ? COLORS.mint : COLORS.inkMuted,
        true,
      );
      lvTxt.position.set(82, 46);
      cell.addChild(lvTxt);

      if (isOpen) {
        // 当前镇店/茶歇槽可视化对比
        const slotBar = new PIXI.Graphics()
          .beginFill(curEqRec ? 0xFBF0DE : 0xFDECE6, 0.95)
          .drawRoundedRect(12, 82, cardW - 24, 38, 14)
          .endFill();
        cell.addChild(slotBar);

        if (curEqRec) {
          const oldIco = makeStickerSprite(recipeIconPath(curEqRec.comboKey), 30, 30, true);
          oldIco.position.set(32, 101);
          const oldTxt = makeText(
            isThisEquipped ? `当前本店${roleMeta.roleTag}` : `原${roleMeta.roleTag}：${curEqRec.name}`,
            14,
            isThisEquipped ? COLORS.roseDeep : COLORS.inkSoft,
            true,
          );
          oldTxt.anchor.set(0, 0.5);
          oldTxt.position.set(52, 101);
          if (oldTxt.width > cardW - 68) oldTxt.scale.set((cardW - 68) / oldTxt.width);
          cell.addChild(oldIco, oldTxt);
        } else {
          const emptyStr = roleMeta.isCulinary
            ? '✦ 空缺橱窗 · 待上架招牌！'
            : `✦ 待配置${roleMeta.roleTag}（招待名流+15%）`;
          const emptyTag = makeText(emptyStr, 13, COLORS.roseDeep, true);
          emptyTag.anchor.set(0.5);
          emptyTag.position.set(cardW / 2, 101);
          if (emptyTag.width > cardW - 32) emptyTag.scale.set((cardW - 32) / emptyTag.width);
          cell.addChild(emptyTag);
        }

        // 秒伤实时跃升对比
        const curInc = shopIncomeIn(save, shop.id, sLv);
        const afterInc = this._simulateShopIncomeWithRecipe(shop.id, comboKey);
        const incStr = isThisEquipped
          ? `本店秒伤 ¥${formatMoney(curInc)}/s（点击可撤下）`
          : `¥${formatMoney(curInc)}/s → ¥${formatMoney(afterInc)}/s ▲`;
        const incTxt = makeNumText(
          incStr,
          15,
          isThisEquipped ? COLORS.goldDeep : afterInc >= curInc ? COLORS.mint : COLORS.coral,
        );
        incTxt.anchor.set(0.5);
        incTxt.position.set(cardW / 2, 150);
        if (incTxt.width > cardW - 24) incTxt.scale.set((cardW - 24) / incTxt.width);
        cell.addChild(incTxt);

        cell.eventMode = 'static';
        cell.cursor = 'pointer';
        cell.on('pointertap', () => {
          if (this._scroll.dragging) return;
          if (isThisEquipped) {
            GameState.equipShopRecipe(shop.id, null);
            AudioManager.play('ui_click');
            ToastManager.show(`已从「${shop.name}」撤下「${rec.name}」`);
          } else {
            GameState.equipShopRecipe(shop.id, comboKey);
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 「${rec.name}」已设为「${shop.name}」${roleMeta.roleTag}！`, 'success');
          }
          this.close();
        });
      } else {
        const lockIco = makeStickerSprite(ICONS.lock, 30, 30, true);
        lockIco.position.set(cardW / 2 - 64, 128);
        const lockTxt = makeText('门店开业后可供应', 15, COLORS.inkMuted, true);
        lockTxt.anchor.set(0, 0.5);
        lockTxt.position.set(cardW / 2 - 42, 128);
        cell.addChild(lockIco, lockTxt);
      }

      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(ordered.length / 2);
    this._scroll.setContentHeight(totalRows * (cardH + gap) + 12);
  }

  private _buildRecipeShelfForShop(
    shopId: ShopId,
    cw: number,
    ch: number,
    onGoCraft?: () => void,
  ): void {
    const save = GameState.save;
    const shop = shopById(shopId);
    const sLv = save.shops[shopId] ?? 0;
    const curInc = sLv > 0 ? shopIncomeIn(save, shopId, sLv) : 0;
    const curKey = save.equippedRecipes[shopId] ?? null;

    // 顶部目标门店头卡
    const topY = -ch / 2 + 88;
    const bannerW = cw - 56;
    const bannerH = 98;
    const banner = drawCreamCard(new PIXI.Graphics(), -bannerW / 2, topY, bannerW, bannerH, 22, {
      fill: 0xFFF7EA, borderColor: 0xDFB870, borderWidth: 2,
    });
    const sIco = makeStickerSprite(SHOP_ICONS[shopId], 72, 72, true);
    sIco.position.set(-bannerW / 2 + 54, topY + bannerH / 2);

    const roleMeta = shopRecipeSlotMeta(shopId);
    const sTitle = makeText(`${shop.name} · ${roleMeta.roleTag}`, 23, COLORS.ink, true);
    sTitle.position.set(-bannerW / 2 + 104, topY + 18);

    const sSub = makeNumText(`当前秒伤 +¥${formatMoney(curInc)}/秒  ·  ${roleMeta.emptySub}`, 16, COLORS.goldDeep);
    sSub.position.set(-bannerW / 2 + 104, topY + 54);
    if (sSub.width > bannerW - 120) sSub.scale.set((bannerW - 120) / sSub.width);
    this._card.addChild(banner, sIco, sTitle, sSub);

    const listTop = topY + bannerH + 14;
    const listH = ch / 2 - 26 - listTop;
    const innerW = cw - 56;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(180, listH));
    this._card.addChild(this._scroll);

    const entries: ResolvedRecipe[] = Object.entries(save.discoveredRecipes ?? {})
      .filter(([, lv]) => lv > 0)
      .map(([k, lv]) => resolveRecipe(k, lv));
    const gradeRank: Record<RecipeGrade, number> = { SS: 4, S: 3, A: 2, B: 1 };
    entries.sort((a, b) => {
      if (a.comboKey === curKey) return -1;
      if (b.comboKey === curKey) return 1;
      return gradeRank[b.grade] - gradeRank[a.grade] || b.level - a.level;
    });

    if (entries.length === 0) {
      const cloche = makeStickerSprite(RECIPE_LAB_ASSETS.mysteryCloche, 136, 136, true);
      cloche.position.set(innerW / 2, 92);
      const emptyTxt = makeText('橱窗空空如也 · 尚未研发出任何招牌爆品', 20, COLORS.inkSoft, true);
      emptyTxt.anchor.set(0.5);
      emptyTxt.position.set(innerW / 2, 184);
      this._scroll.content.addChild(cloche, emptyTxt);

      if (onGoCraft) {
        const goBtn = new Button({
          width: 340,
          height: 64,
          variant: 'rose',
          fontSize: 22,
          label: '✦ 前往研发台开炉首创',
          onTap: () => {
            this.close();
            onGoCraft();
          },
        });
        goBtn.position.set(innerW / 2, 262);
        this._scroll.content.addChild(goBtn);
      }
      this._scroll.setContentHeight(330);
      return;
    }

    let y = 2;
    const rowH = 138;
    entries.forEach((rec) => {
      const isCur = curKey === rec.comboKey;
      const otherShopId = (Object.entries(save.equippedRecipes ?? {}) as [ShopId, string | undefined][])
        .find(([sid, k]) => sid !== shopId && k === rec.comboKey)?.[0] ?? null;

      const row = new PIXI.Container();
      row.position.set(0, y);
      row.addChild(makeCouturePlaque(innerW, rowH, isCur, false));

      const frame = drawCreamCard(new PIXI.Graphics(), 14, 15, 108, 108, 20, {
        fill: 0xFFF8EB, borderColor: isCur ? COLORS.rose : 0xDFB870, borderWidth: 1.8,
      });
      const ico = makeStickerSprite(recipeIconPath(rec.comboKey), 94, 94, true);
      ico.position.set(68, 69);

      const gBadge = new PIXI.Graphics()
        .beginFill(GRADE_BG[rec.grade], 1)
        .drawRoundedRect(10, 10, 52, 24, 12)
        .endFill();
      const gTxt = makeText(`${rec.grade}级`, 13, 0xFFFFFF, true);
      gTxt.anchor.set(0.5);
      gTxt.position.set(36, 22);
      row.addChild(frame, ico, gBadge, gTxt);

      const midX = 136;
      const maxW = innerW - midX - 180;
      const nameTxt = makeText(`${rec.name}  Lv.${rec.level}`, 21, COLORS.ink, true);
      nameTxt.position.set(midX, 16);
      if (nameTxt.width > maxW) nameTxt.scale.set(maxW / nameTxt.width);
      row.addChild(nameTxt);

      const buffTxt = makeText(`✦ ${formatRecipeBuff(rec)} · 客单+15%`, 16, COLORS.goldDeep, true);
      buffTxt.position.set(midX, 52);
      if (buffTxt.width > maxW) buffTxt.scale.set(maxW / buffTxt.width);
      row.addChild(buffTxt);

      const afterInc = this._simulateShopIncomeWithRecipe(shopId, rec.comboKey);
      const otherMeta = otherShopId ? shopRecipeSlotMeta(otherShopId) : null;
      const subLine = isCur
        ? `✦ 当前作为本店${roleMeta.roleTag}供应中`
        : otherShopId && otherMeta
          ? `原「${shopById(otherShopId).name}」${otherMeta.roleTag} → 调拨后 ¥${formatMoney(afterInc)}/s`
          : `选定后本店秒伤：¥${formatMoney(curInc)}/s → ¥${formatMoney(afterInc)}/s ▲`;
      const subTxt = makeNumText(subLine, 15, isCur ? COLORS.roseDeep : COLORS.mint);
      subTxt.position.set(midX, 88);
      if (subTxt.width > maxW) subTxt.scale.set(maxW / subTxt.width);
      row.addChild(subTxt);

      const btn = new Button({
        width: 154,
        height: 54,
        variant: isCur ? 'cream' : 'rose',
        fontSize: 18,
        label: isCur ? '撤下供应' : roleMeta.isCulinary ? '上架镇店' : `设为${roleMeta.roleTag}`,
        onTap: () => {
          if (this._scroll.dragging) return;
          if (isCur) {
            GameState.equipShopRecipe(shopId, null);
            AudioManager.play('ui_click');
            ToastManager.show(`已从「${shop.name}」撤下「${rec.name}」`);
          } else {
            GameState.equipShopRecipe(shopId, rec.comboKey);
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 「${rec.name}」已设为「${shop.name}」${roleMeta.roleTag}！`, 'success');
          }
          this.close();
        },
      });
      btn.position.set(innerW - 92, rowH / 2);
      row.addChild(btn);

      this._scroll.content.addChild(row);
      y += rowH + 12;
    });

    this._scroll.setContentHeight(y + 16);
  }
}

export const ShopEquipPickerModal = new ShopEquipPickerModalView();
