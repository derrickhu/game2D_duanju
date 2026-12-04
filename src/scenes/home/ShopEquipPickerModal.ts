/**
 * 可视化「镇店爆品 ↔ 开业门店」实景画报选配弹窗（`ShopEquipPickerModal` · v14 实景大图重构版）：
 * - 门店实景大图（`SHOP_BANNERS`）占据卡片 65% 主视觉面积，大号高对比店名直接压于柔光暗角上；
 * - 彻底消灭旧版小图标 + 密密麻麻 13px 小字与 6 块重复灰框，秒伤跃升与「上架/撤下」操作一眼看清；
 * - 涵盖三套入口：`openShopOverview`（门店总览）、`pickShopForRecipe`（为爆品选店）、`pickRecipeForShop`（为门店选菜）。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  RECIPE_LAB_ASSETS,
  SHOP_BANNERS,
  recipeIconPath,
} from '@/data/art';
import type { RecipeGrade } from '@/data/recipes';
import { SHOPS, shopById, type ShopId } from '@/data/world';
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
  makeDisplayText,
  makeNumText,
  makeOrnatePanel,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import {
  applyFit,
  applyGray,
  fitCover,
  gameTexture,
  isTextureReady,
  whenTextureReady,
} from '@/utils/assets';

const GRADE_STYLE: Readonly<Record<RecipeGrade, { label: string; bg: number; stroke: number }>> = {
  SS: { label: 'SS', bg: 0xC64435, stroke: 0x6A1E15 },
  S: { label: 'S', bg: 0xD88F24, stroke: 0x7A490D },
  A: { label: 'A', bg: 0xDC6E4D, stroke: 0x7B321D },
  B: { label: 'B', bg: 0x3A9660, stroke: 0x1D5836 },
};

let _smoothScrimTex: PIXI.Texture | null = null;
function getSmoothPhotoScrimTexture(): PIXI.Texture {
  if (_smoothScrimTex) return _smoothScrimTex;
  const w = 4;
  const h = 96;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const a = Math.round(Math.pow(t, 1.55) * 218);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 28;
      pixels[idx + 1] = 15;
      pixels[idx + 2] = 10;
      pixels[idx + 3] = a;
    }
  }
  _smoothScrimTex = new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, w, h));
  return _smoothScrimTex;
}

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
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });
  }

  relayout(): void {
    const mode = this._mode;
    if (!mode) return;

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._dim.clear().beginFill(COLORS.mask, 0.62).drawRect(0, 0, W, H).endFill();

    this._scroll.parent?.removeChild(this._scroll);
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    for (const c of this._card.removeChildren()) c.destroy({ children: true });

    const cw = 696;
    const maxCh = Math.min(1060, H - Game.safeTop - Game.safeBottom - 68);
    let ch = maxCh;
    if (mode.kind === 'shopOverview') {
      const openCount = SHOPS.filter((s) => (GameState.save.shops[s.id] ?? 0) > 0).length;
      const rows = Math.max(1, Math.ceil(openCount / 2));
      ch = Math.min(maxCh, Math.max(410, 128 + rows * 264 + 24));
    }

    this._card.position.set(W / 2, H / 2 + 8);

    // 温润雕金底板 + 深可可丝绒顶栏（上下明暗分层鲜明！）
    const panel = makeOrnatePanel(cw, ch);
    panel.position.set(-cw / 2, -ch / 2);
    this._card.addChild(panel);

    const headerTitle = mode.kind === 'shopOverview'
      ? '门店招牌总览'
      : mode.kind === 'shopForRecipe'
        ? '选择上架门店'
        : `${shopById(mode.shopId).name} · 更换招牌`;
    const titleTxt = makeText(headerTitle, 28, COLORS.ink, true);
    titleTxt.style.letterSpacing = 2;
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(0, -ch / 2 + 44);
    this._card.addChild(titleTxt);

    // 右上大触控关闭圆钮
    const closeBtn = new PIXI.Container();
    closeBtn.position.set(cw / 2 - 44, -ch / 2 + 44);
    const closeBg = new PIXI.Graphics()
      .beginFill(0xEFE1CA, 0.95)
      .drawCircle(0, 0, 22)
      .endFill();
    const xTxt = makeText('×', 28, COLORS.ink, true);
    xTxt.anchor.set(0.5);
    xTxt.position.set(0, -1);
    closeBtn.addChild(closeBg, xTxt);
    closeBtn.hitArea = new PIXI.Rectangle(-30, -30, 60, 60);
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
    return shopIncomeIn({ ...save, equippedRecipes: cloneEquipped }, shopId, lv);
  }

  /** 创建全幅门店实景照片裁剪层（圆角顶部 + 柔和压暗文字底角） */
  private _makeShopPhotoBackdrop(
    shopId: ShopId,
    w: number,
    h: number,
    radius: number,
    dimmed: boolean,
  ): PIXI.Container {
    const wrap = new PIXI.Container();
    const bgFall = new PIXI.Graphics()
      .beginFill(dimmed ? 0x3D342E : 0x5A3F2D, 1)
      .drawRoundedRect(0, 0, w, h, radius)
      .endFill();
    const mask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, 0, w, h, radius)
      .endFill();
    const photo = new PIXI.Sprite(PIXI.Texture.EMPTY);
    photo.mask = mask;
    if (dimmed) {
      applyGray(photo);
      photo.alpha = 0.48;
    }

    const path = SHOP_BANNERS[shopId];
    const apply = (): void => {
      if (photo.destroyed) return;
      const tex = gameTexture(path);
      if (!isTextureReady(tex)) return;
      photo.texture = tex;
      applyFit(photo, fitCover(tex.width, tex.height, w, h));
    };
    if (isTextureReady(gameTexture(path))) apply();
    else whenTextureReady(path, apply);

    // 底部柔和透明→深可可平滑暗角，照片无任何生硬分界横线，同时让白字大店名 100% 锐利突出！
    const scrim = new PIXI.Sprite(getSmoothPhotoScrimTexture());
    scrim.width = w;
    scrim.height = Math.round(h * 0.72);
    scrim.y = h - scrim.height;
    scrim.alpha = dimmed ? 0.92 : 0.95;
    scrim.mask = mask;

    wrap.addChild(bgFall, mask, photo, scrim);
    return wrap;
  }

  /** 模式 A：门店招牌总览（点击研发页顶部「门店」浮角弹出） */
  private _buildShopOverview(cw: number, ch: number, onGoCraft?: () => void): void {
    const save = GameState.save;
    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    const innerW = cw - 52;
    const listTop = -ch / 2 + 90;
    const listH = ch / 2 - 24 - listTop;

    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(200, listH));
    this._card.addChild(this._scroll);

    if (openShops.length === 0) {
      const tip = makeText('先在「产业」开启第一家门店，再来这里安排镇店招牌！', 22, COLORS.inkSoft, true);
      tip.style.wordWrap = true;
      tip.style.wordWrapWidth = innerW - 60;
      tip.style.align = 'center';
      tip.anchor.set(0.5, 0);
      tip.position.set(innerW / 2, 96);
      this._scroll.content.addChild(tip);
      this._scroll.setContentHeight(220);
      return;
    }

    const gap = 16;
    const cardW = Math.floor((innerW - gap) / 2);
    const cardH = 248;

    openShops.forEach((shop, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const sLv = save.shops[shop.id] ?? 0;
      const eqKey = save.equippedRecipes?.[shop.id] ?? null;
      const eqLv = eqKey ? (save.discoveredRecipes?.[eqKey] ?? 0) : 0;
      const eqRec = eqKey && eqLv > 0 ? resolveRecipe(eqKey, eqLv) : null;
      const inc = shopIncomeIn(save, shop.id, sLv);

      const cell = this._buildOpenShopPhotoCard({
        shopId: shop.id,
        shopName: shop.name,
        shopLv: sLv,
        cardW,
        cardH,
        equippedRec: eqRec,
        isHighlighted: !eqRec,
        topBadgeText: eqRec ? undefined : '空缺招牌',
        topBadgeColor: COLORS.rose,
        footerLine1: eqRec ? `招牌：${eqRec.name}` : '待上架招牌 (+15% 客单)',
        footerLine1Color: eqRec ? COLORS.ink : COLORS.roseDeep,
        footerLine2: `¥${formatMoney(inc)}/秒  ·  点击选菜 ›`,
        footerLine2Color: COLORS.mint,
        onTap: () => {
          if (this._scroll.dragging) return;
          AudioManager.play('ui_click');
          this._mode = { kind: 'recipeForShop', shopId: shop.id, onGoCraft };
          this.relayout();
        },
      });
      cell.position.set(col * (cardW + gap), row * (cardH + gap));
      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(openShops.length / 2);
    this._scroll.setContentHeight(totalRows * (cardH + gap) + 12);
  }

  /** 模式 B：为指定爆品选择上架门店（门店实景大图做主角，大字号秒懂收益跃升！） */
  private _buildShopGridForRecipe(comboKey: string, cw: number, ch: number): void {
    const save = GameState.save;
    const lv = Math.max(1, save.discoveredRecipes[comboKey] ?? 1);
    const rec = resolveRecipe(comboKey, lv);

    // 顶部深可可鎏金「当前待上架爆品」展示条（与下方亮图卡片形成强质感层次！）
    const innerW = cw - 52;
    const topY = -ch / 2 + 86;
    const bannerH = 104;
    const bannerBg = new PIXI.Graphics()
      .lineStyle(2, 0xDFB870, 0.95)
      .beginFill(0x3B241C, 0.96)
      .drawRoundedRect(-innerW / 2, topY, innerW, bannerH, 24)
      .endFill();
    const dishHalo = new PIXI.Graphics()
      .beginFill(0xFFF6E0, 0.96)
      .drawCircle(-innerW / 2 + 58, topY + bannerH / 2, 42)
      .endFill();
    const dishIco = makeStickerSprite(recipeIconPath(comboKey), 78, 78, true);
    dishIco.position.set(-innerW / 2 + 58, topY + bannerH / 2);

    const gs = GRADE_STYLE[rec.grade];
    const gW = rec.grade === 'SS' ? 50 : 38;
    const gBg = new PIXI.Graphics()
      .beginFill(gs.bg, 1)
      .drawRoundedRect(-innerW / 2 + 114, topY + 20, gW, 28, 14)
      .endFill();
    const gTxt = makeDisplayText(gs.label, 16, 0xFFFFFF, gs.stroke, 2.0);
    gTxt.anchor.set(0.5);
    gTxt.position.set(-innerW / 2 + 114 + gW / 2, topY + 34);

    const rName = makeText(`${rec.name}  Lv.${rec.level}`, 25, 0xFFF8E8, true);
    rName.anchor.set(0, 0.5);
    rName.position.set(-innerW / 2 + 124 + gW, topY + 34);
    if (rName.width > innerW - 144 - gW) rName.scale.set((innerW - 144 - gW) / rName.width);

    const rBuff = makeText(`${formatRecipeBuff(rec)}  ·  门店客单 +15%`, 19, 0xF7D58A, true);
    rBuff.anchor.set(0, 0.5);
    rBuff.position.set(-innerW / 2 + 114, topY + 72);
    if (rBuff.width > innerW - 134) rBuff.scale.set((innerW - 134) / rBuff.width);

    this._card.addChild(bannerBg, dishHalo, dishIco, gBg, gTxt, rName, rBuff);

    // 滚动门店实景大海报区
    const listTop = topY + bannerH + 16;
    const listH = ch / 2 - 22 - listTop;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(200, listH));
    this._card.addChild(this._scroll);

    const openShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) > 0);
    const closedShops = SHOPS.filter((s) => (save.shops[s.id] ?? 0) <= 0);

    if (openShops.length === 0) {
      const tip = makeText('当前还没有已开业门店，先去「产业」开启甜品摊即可上架！', 22, COLORS.inkSoft, true);
      tip.style.wordWrap = true;
      tip.style.wordWrapWidth = innerW - 60;
      tip.style.align = 'center';
      tip.anchor.set(0.5, 0);
      tip.position.set(innerW / 2, 100);
      this._scroll.content.addChild(tip);
      this._scroll.setContentHeight(240);
      return;
    }

    const gap = 16;
    const cardW = Math.floor((innerW - gap) / 2);
    const openCardH = 252;

    // 1. 已开业门店：超大彩色实景门头海报 + 清晰大字收益对比！
    let curY = 2;
    openShops.forEach((shop, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const sLv = save.shops[shop.id] ?? 0;
      const curKey = save.equippedRecipes[shop.id] ?? null;
      const isThis = curKey === comboKey;
      const curEqRec = curKey && (save.discoveredRecipes[curKey] ?? 0) > 0
        ? resolveRecipe(curKey, save.discoveredRecipes[curKey])
        : null;
      const curInc = shopIncomeIn(save, shop.id, sLv);
      const afterInc = this._simulateShopIncomeWithRecipe(shop.id, comboKey);

      const cell = this._buildOpenShopPhotoCard({
        shopId: shop.id,
        shopName: shop.name,
        shopLv: sLv,
        cardW,
        cardH: openCardH,
        equippedRec: curEqRec,
        isHighlighted: isThis || !curEqRec,
        topBadgeText: isThis ? '当前招牌' : !curEqRec ? '空缺 · 推荐' : undefined,
        topBadgeColor: isThis ? COLORS.mint : COLORS.rose,
        footerLine1: isThis
          ? `当前 ¥${formatMoney(curInc)}/秒`
          : `¥${formatMoney(curInc)} → ¥${formatMoney(afterInc)}/秒 ▲`,
        footerLine1Color: isThis ? COLORS.ink : afterInc >= curInc ? COLORS.mint : COLORS.coral,
        footerLine2: isThis ? '点击撤下招牌' : curEqRec ? '点击替换招牌' : '点击立即上架',
        footerLine2Color: isThis ? COLORS.roseDeep : COLORS.white,
        footerLine2PillBg: isThis ? 0xFCE8E2 : COLORS.rose,
        onTap: () => {
          if (this._scroll.dragging) return;
          if (isThis) {
            GameState.equipShopRecipe(shop.id, null);
            AudioManager.play('ui_click');
            ToastManager.show(`已从「${shop.name}」撤下「${rec.name}」`);
          } else {
            GameState.equipShopRecipe(shop.id, comboKey);
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 「${rec.name}」已上架「${shop.name}」！`, 'success');
          }
          this.close();
        },
      });
      cell.position.set(col * (cardW + gap), curY + row * (openCardH + gap));
      this._scroll.content.addChild(cell);
    });

    curY += Math.ceil(openShops.length / 2) * (openCardH + gap);

    // 2. 未开业门店：精简紧凑的实景预览暗卡（彻底告别 6 块大灰盒重复小字！）
    if (closedShops.length > 0) {
      curY += 6;
      const divLine = new PIXI.Graphics()
        .beginFill(0xE2CCA8, 0.9)
        .drawRect(0, curY + 14, innerW, 1.5)
        .endFill();
      const divBg = new PIXI.Graphics()
        .beginFill(0xFFFDF8, 1)
        .drawRect(innerW / 2 - 74, curY, 148, 28)
        .endFill();
      const divTxt = makeText(`待开业门店 (${closedShops.length})`, 17, COLORS.inkMuted, true);
      divTxt.anchor.set(0.5);
      divTxt.position.set(innerW / 2, curY + 14);
      this._scroll.content.addChild(divLine, divBg, divTxt);
      curY += 40;

      const lockH = 120;
      closedShops.forEach((shop, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cell = new PIXI.Container();
        cell.position.set(col * (cardW + gap), curY + row * (lockH + 12));

        const photo = this._makeShopPhotoBackdrop(shop.id, cardW, lockH, 20, true);
        const rim = new PIXI.Graphics()
          .lineStyle(1.6, 0xD6C4AA, 0.9)
          .drawRoundedRect(0, 0, cardW, lockH, 20);
        const lock = makeStickerSprite(ICONS.lock, 34, 34, true);
        lock.position.set(cardW - 28, 26);

        const sName = makeText(shop.name, 24, 0xFFFDF8, true);
        sName.style.dropShadow = true;
        sName.style.dropShadowColor = 0x1A0F0A;
        sName.style.dropShadowBlur = 4;
        sName.style.dropShadowDistance = 2;
        sName.anchor.set(0, 1);
        sName.position.set(16, lockH - 14);

        const tag = makeText('未开业', 16, 0xEADCC6, true);
        tag.anchor.set(1, 1);
        tag.position.set(cardW - 16, lockH - 16);

        cell.addChild(photo, rim, lock, sName, tag);
        this._scroll.content.addChild(cell);
      });

      curY += Math.ceil(closedShops.length / 2) * (lockH + 12);
    }

    this._scroll.setContentHeight(curY + 14);
  }

  /** 高质感实景门店海报卡片（实景占 64% + 大号白字店名 + 右上菜品圆章 + 底部大字操作条） */
  private _buildOpenShopPhotoCard(cfg: {
    shopId: ShopId;
    shopName: string;
    shopLv: number;
    cardW: number;
    cardH: number;
    equippedRec: ResolvedRecipe | null;
    isHighlighted: boolean;
    topBadgeText?: string;
    topBadgeColor: number;
    footerLine1: string;
    footerLine1Color: number;
    footerLine2: string;
    footerLine2Color: number;
    footerLine2PillBg?: number;
    onTap: () => void;
  }): PIXI.Container {
    const { cardW, cardH } = cfg;
    const photoH = Math.round(cardH * 0.63);
    const cell = new PIXI.Container();

    // 卡片主体（带柔和阴影 + 清晰雕金/玫瑰金外框）
    const shell = new PIXI.Graphics()
      .beginFill(0x5A3D22, 0.14)
      .drawRoundedRect(0, 4, cardW, cardH, 22)
      .endFill()
      .beginFill(0xFFFDF8, 1)
      .drawRoundedRect(0, 0, cardW, cardH, 22)
      .endFill();
    cell.addChild(shell);

    // 上部 63%：全幅实景门头插画！
    const photo = this._makeShopPhotoBackdrop(cfg.shopId, cardW, photoH, 22, false);
    // 抹平底圆角与下方操作区无缝衔接
    const flatJoin = new PIXI.Graphics()
      .beginFill(0xFFFDF8, 1)
      .drawRect(0, photoH - 16, cardW, 18)
      .endFill();
    cell.addChild(photo, flatJoin);

    // 实景照片上压：超大醒目白字店名 + 等级标
    const nameTxt = makeText(cfg.shopName, 27, 0xFFFFFF, true);
    nameTxt.style.dropShadow = true;
    nameTxt.style.dropShadowColor = 0x1E1008;
    nameTxt.style.dropShadowBlur = 5;
    nameTxt.style.dropShadowDistance = 2;
    nameTxt.anchor.set(0, 1);
    nameTxt.position.set(16, photoH - 22);

    const lvPill = new PIXI.Graphics()
      .beginFill(0x2B1912, 0.78)
      .drawRoundedRect(16 + nameTxt.width + 10, photoH - 48, 58, 24, 12)
      .endFill();
    const lvTxt = makeNumText(`Lv.${cfg.shopLv}`, 15, 0xFBE1A0);
    lvTxt.anchor.set(0.5);
    lvTxt.position.set(16 + nameTxt.width + 39, photoH - 36);
    cell.addChild(nameTxt, lvPill, lvTxt);

    // 左上角状态丝带（当前招牌 / 空缺推荐）
    if (cfg.topBadgeText) {
      const bw = Math.max(94, cfg.topBadgeText.length * 16 + 24);
      const bBg = new PIXI.Graphics()
        .beginFill(cfg.topBadgeColor, 0.96)
        .drawRoundedRect(12, 12, bw, 28, 14)
        .endFill();
      const bTxt = makeText(cfg.topBadgeText, 15, 0xFFFFFF, true);
      bTxt.anchor.set(0.5);
      bTxt.position.set(12 + bw / 2, 26);
      cell.addChild(bBg, bTxt);
    }

    // 右上角：若本店已挂菜，叠一枚精美圆形菜品徽章
    if (cfg.equippedRec) {
      const ring = new PIXI.Graphics()
        .beginFill(0x2B1912, 0.35)
        .drawCircle(cardW - 36, 38, 30)
        .endFill()
        .lineStyle(2.4, 0xF2CA78, 1)
        .beginFill(0xFFFDF8, 1)
        .drawCircle(cardW - 36, 36, 28)
        .endFill();
      const dIco = makeStickerSprite(recipeIconPath(cfg.equippedRec.comboKey), 48, 48, true);
      dIco.position.set(cardW - 36, 36);
      cell.addChild(ring, dIco);
    }

    // 下部 37%：高对比大字数据与清晰主操作条
    const footTop = photoH - 12;
    const line1 = makeNumText(cfg.footerLine1, 20, cfg.footerLine1Color);
    line1.anchor.set(0.5);
    line1.position.set(cardW / 2, footTop + 26);
    if (line1.width > cardW - 24) line1.scale.set((cardW - 24) / line1.width);
    cell.addChild(line1);

    if (cfg.footerLine2PillBg !== undefined) {
      const pw = cardW - 36;
      const ph = 38;
      const py = cardH - ph - 12;
      const pBg = new PIXI.Graphics()
        .beginFill(cfg.footerLine2PillBg, 1)
        .drawRoundedRect(18, py, pw, ph, ph / 2)
        .endFill();
      const pTxt = makeText(cfg.footerLine2, 18, cfg.footerLine2Color, true);
      pTxt.anchor.set(0.5);
      pTxt.position.set(cardW / 2, py + ph / 2);
      cell.addChild(pBg, pTxt);
    } else {
      const line2 = makeText(cfg.footerLine2, 18, cfg.footerLine2Color, true);
      line2.anchor.set(0.5);
      line2.position.set(cardW / 2, cardH - 24);
      if (line2.width > cardW - 24) line2.scale.set((cardW - 24) / line2.width);
      cell.addChild(line2);
    }

    // 精致描金外框
    const border = new PIXI.Graphics()
      .lineStyle(cfg.isHighlighted ? 2.6 : 1.8, cfg.isHighlighted ? COLORS.rose : 0xDFB870, 1)
      .drawRoundedRect(0, 0, cardW, cardH, 22);
    cell.addChild(border);

    cell.hitArea = new PIXI.Rectangle(0, 0, cardW, cardH);
    cell.eventMode = 'static';
    cell.cursor = 'pointer';
    cell.on('pointerdown', () => cell.scale.set(0.97));
    const up = (): void => { cell.scale.set(1); };
    cell.on('pointerup', up);
    cell.on('pointerupoutside', up);
    cell.on('pointertap', cfg.onTap);
    return cell;
  }

  /** 模式 C：为指定门店挑选镇店招牌（顶部全景门店实景横幅 + 下方大菜品卡） */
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

    // 顶部全景门店实景大图头图！
    const innerW = cw - 52;
    const topY = -ch / 2 + 86;
    const bannerH = 132;
    const hero = new PIXI.Container();
    hero.position.set(-innerW / 2, topY);
    hero.addChild(this._makeShopPhotoBackdrop(shopId, innerW, bannerH, 22, false));
    hero.addChild(new PIXI.Graphics().lineStyle(2, 0xDFB870, 1).drawRoundedRect(0, 0, innerW, bannerH, 22));

    const sTitle = makeText(`${shop.name}  Lv.${sLv}`, 30, 0xFFFFFF, true);
    sTitle.style.dropShadow = true;
    sTitle.style.dropShadowColor = 0x1A0F0A;
    sTitle.style.dropShadowBlur = 5;
    sTitle.style.dropShadowDistance = 2;
    sTitle.anchor.set(0, 1);
    sTitle.position.set(22, bannerH - 42);

    const sSub = makeNumText(`当前秒伤 ¥${formatMoney(curInc)}/秒  ·  上架招牌享客单 +15%`, 18, 0xFFE29D);
    sSub.style.dropShadow = true;
    sSub.style.dropShadowColor = 0x1A0F0A;
    sSub.style.dropShadowBlur = 4;
    sSub.style.dropShadowDistance = 1;
    sSub.anchor.set(0, 1);
    sSub.position.set(22, bannerH - 14);
    hero.addChild(sTitle, sSub);
    this._card.addChild(hero);

    const listTop = topY + bannerH + 16;
    const listH = ch / 2 - 22 - listTop;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(200, listH));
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
      const cloche = makeStickerSprite(RECIPE_LAB_ASSETS.mysteryCloche, 144, 144, true);
      cloche.position.set(innerW / 2, 92);
      const emptyTxt = makeText('尚未研发出爆品，快去研发第一款吧！', 22, COLORS.inkSoft, true);
      emptyTxt.anchor.set(0.5);
      emptyTxt.position.set(innerW / 2, 188);
      this._scroll.content.addChild(cloche, emptyTxt);

      if (onGoCraft) {
        const goBtn = new Button({
          width: 340,
          height: 66,
          variant: 'rose',
          fontSize: 22,
          label: '前往研发台首创',
          onTap: () => {
            this.close();
            onGoCraft();
          },
        });
        goBtn.position.set(innerW / 2, 268);
        this._scroll.content.addChild(goBtn);
      }
      this._scroll.setContentHeight(330);
      return;
    }

    let y = 2;
    const rowH = 142;
    entries.forEach((rec) => {
      const isCur = curKey === rec.comboKey;
      const otherShopId = (Object.entries(save.equippedRecipes ?? {}) as [ShopId, string | undefined][])
        .find(([sid, k]) => sid !== shopId && k === rec.comboKey)?.[0] ?? null;
      const afterInc = this._simulateShopIncomeWithRecipe(shopId, rec.comboKey);

      const row = new PIXI.Container();
      row.position.set(0, y);

      const bg = new PIXI.Graphics()
        .lineStyle(isCur ? 2.4 : 1.5, isCur ? COLORS.rose : 0xE5CFA8, 1)
        .beginFill(isCur ? 0xFFF3EC : 0xFFFDF9, 1)
        .drawRoundedRect(0, 0, innerW, rowH, 24)
        .endFill();
      row.addChild(bg);

      const disc = new PIXI.Graphics()
        .beginFill(0xFAF0DC, 0.96)
        .drawCircle(72, rowH / 2, 50)
        .endFill();
      const ico = makeStickerSprite(recipeIconPath(rec.comboKey), 102, 102, true);
      ico.position.set(72, rowH / 2);

      const gs = GRADE_STYLE[rec.grade];
      const gW = rec.grade === 'SS' ? 46 : 36;
      const gBg = new PIXI.Graphics()
        .beginFill(gs.bg, 1)
        .drawRoundedRect(14, 14, gW, 24, 12)
        .endFill();
      const gTxt = makeDisplayText(gs.label, 14, 0xFFFFFF, gs.stroke, 1.8);
      gTxt.anchor.set(0.5);
      gTxt.position.set(14 + gW / 2, 26);
      row.addChild(disc, ico, gBg, gTxt);

      const midX = 140;
      const maxW = innerW - midX - 178;
      const nameTxt = makeText(`${rec.name}  Lv.${rec.level}`, 23, COLORS.ink, true);
      nameTxt.position.set(midX, 20);
      if (nameTxt.width > maxW) nameTxt.scale.set(maxW / nameTxt.width);

      const buffTxt = makeText(formatRecipeBuff(rec), 18, COLORS.roseDeep, true);
      buffTxt.position.set(midX, 58);
      if (buffTxt.width > maxW) buffTxt.scale.set(maxW / buffTxt.width);

      const subLine = isCur
        ? '当前本店招牌供应中'
        : otherShopId
          ? `原「${shopById(otherShopId).name}」→ ¥${formatMoney(afterInc)}/秒`
          : `¥${formatMoney(curInc)} → ¥${formatMoney(afterInc)}/秒 ▲`;
      const subTxt = makeNumText(subLine, 18, isCur ? COLORS.roseDeep : COLORS.mint);
      subTxt.position.set(midX, 94);
      if (subTxt.width > maxW) subTxt.scale.set(maxW / subTxt.width);
      row.addChild(nameTxt, buffTxt, subTxt);

      const btn = new Button({
        width: 148,
        height: 56,
        variant: isCur ? 'cream' : 'rose',
        fontSize: 19,
        label: isCur ? '撤下' : '上架',
        onTap: () => {
          if (this._scroll.dragging) return;
          if (isCur) {
            GameState.equipShopRecipe(shopId, null);
            AudioManager.play('ui_click');
            ToastManager.show(`已从「${shop.name}」撤下「${rec.name}」`);
          } else {
            GameState.equipShopRecipe(shopId, rec.comboKey);
            AudioManager.play('upgrade');
            ToastManager.show(`✦ 「${rec.name}」已上架「${shop.name}」！`, 'success');
          }
          this.close();
        },
      });
      btn.position.set(innerW - 88, rowH / 2);
      row.addChild(btn);

      this._scroll.content.addChild(row);
      y += rowH + 14;
    });

    this._scroll.setContentHeight(y + 16);
  }
}

export const ShopEquipPickerModal = new ShopEquipPickerModalView();
