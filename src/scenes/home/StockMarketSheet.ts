/**
 * 晚星风投 · 云端交易大厅（`StockMarketSheet` · v15 暮蓝天际线 × 深午夜蓝宝石绒强分层版）：
 * - 与「爆品研发（可可棕）」「商业外勤（祖母绿）」保持统一高定 2D 杂志画风（全幅实景上半 + 2D 纤细双金线 `✦` 分隔 + 深色天鹅绒下柜 + `v16` 立体金属胶囊与大钮），
 *   以「暮蓝云端金融落地窗 × 皇室午夜蓝宝石丝绒」营造摩登高奢投行氛围；
 * - 顶部男主密报台直出对应男主高清圆像与多空风向徽章，点击密报一键跳转风声标的；
 * - 下半屏午夜蓝宝石交易终端直绘发光渐变行情曲线、高对比 30px 现价、持仓盈亏大字与做多/借券做空双主钮，彻底告别旧版全屏米白画框堆叠。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  STOCK_UI_ASSETS,
  UI_SLICES,
  heroPortraitPath,
} from '@/data/art';
import { STOCKS, STOCK_BY_ID, type StockDef, type StockId } from '@/data/stocks';
import { heroById } from '@/data/story';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import { formatMoney } from '@/sim/format';
import type { StockPosition } from '@/sim/save';
import {
  calcPositionValuation,
  currentRumor,
  currentStockPrice,
  isInsiderUnlocked,
  stockLastChangePct,
} from '@/sim/stockSim';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import {
  COLORS,
  createNineSlice2x,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
} from '@/ui/theme';
import {
  applyFit,
  applyGray,
  fitCover,
  gameTexture,
  isTextureReady,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';

const BUDGET_RATIOS: readonly [number, string][] = [
  [0.25, '25% 轻仓'],
  [0.50, '50% 半仓'],
  [1.00, '100% 满仓'],
];

const V16_PILL_IVORY = {
  path: UI_SLICES.v16PillIvoryGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

const V16_PILL_SAPPHIRE = {
  path: UI_SLICES.v16PillSapphireGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

/** 中国股市配色习惯：深色终端上亮珊瑚红为涨、亮翡翠绿为跌 */
const COLOR_UP = 0xFF7264;
const COLOR_DOWN = 0x5CEAA0;
const COLOR_UP_LIGHTBG = 0xD44A3C;
const COLOR_DOWN_LIGHTBG = 0x258D56;

const _areaGradCache = new Map<number, PIXI.Texture>();
function getChartAreaGrad(hex: number): PIXI.Texture {
  const hit = _areaGradCache.get(hex);
  if (hit) return hit;
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const w = 4;
  const h = 96;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const a = Math.round(Math.pow(1 - t, 1.45) * 115);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = a;
    }
  }
  const tex = new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, w, h));
  _areaGradCache.set(hex, tex);
  return tex;
}

export class StockMarketSheet extends Page {
  private readonly _backdrop = new PIXI.Container();
  private readonly _content = new PIXI.Container();
  private readonly _countdownTxt = makeNumText('', 17, COLORS.ink);

  private _selected: StockId = 'sushi';
  private _ratio = 0.50;
  private _acc = 0;

  private readonly _tickFn = (): void => {
    if (!this.isOpen) return;
    this._acc += Game.ticker.deltaMS / 1000;
    if (this._acc >= 0.4) {
      this._acc = 0;
      const left = Math.max(0, Math.ceil((GameState.save.stockNextTickAt - Date.now()) / 1000));
      this._countdownTxt.text = `下轮跳动 ${left}s`;
    }
  };

  constructor() {
    super('晚星风投');
    this.hideDefaultBg = true;
    this.body.addChild(this._backdrop, this._content);
    EventBus.on(EV.stockChanged, () => { if (this.isOpen) this.rebuild(); });
  }

  protected override onOpen(): void {
    const rumor = currentRumor(GameState.save);
    watchTextures(
      [
        STOCK_UI_ASSETS.penthouseBg,
        STOCK_UI_ASSETS.cabinetBg,
        heroPortraitPath(rumor.insiderHero),
        UI_SLICES.v16PillIvoryGold,
        UI_SLICES.v16PillSapphireGold,
        UI_SLICES.v16BtnCtaGold,
        UI_SLICES.v16BtnCtaAmber,
      ],
      () => {
        if (this.isOpen) this.rebuild();
      },
    );
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClose(): void {
    Game.ticker.remove(this._tickFn);
  }

  protected layoutBody(top: number, bottom: number): void {
    const W = Game.logicWidth;
    const fullW = W - PAGE_PAD * 2;

    // 上半暮蓝金融天际线区：顶角胶囊 + 男主密报台 + 5 支标的快切卡（固定紧凑优雅高度 316px）
    const cabinetTop = top + 318;

    this._buildLayeredBackdrop(top, cabinetTop);

    this._countdownTxt.parent?.removeChild(this._countdownTxt);
    for (const c of this._content.removeChildren()) c.destroy({ children: true });

    // 1. 顶部 v16 浮角胶囊（左：跳动倒计时；右：蓝宝石金研报推进）
    this._buildTopPills(top);

    // 2. 男主内幕密报卡（带高清男主圆像 + 方向角标，点击直达风声标的！）
    this._buildIntelCard(PAGE_PAD, top + 56, fullW, 124);

    // 3. 5 支股票快切牌（紧贴蓝宝石终端顶缘上方）
    this._buildStockTickers(PAGE_PAD, top + 194, fullW, 108);

    // 4. 下半深皇室午夜蓝宝石交易终端（发光 K 线图 + 持仓盈亏条 + 仓位与做多/做空双大钮）
    this._buildSapphireTerminal(cabinetTop, bottom, fullW);
  }

  /** 上明下深强分层背景：上=暮蓝云端金融落地窗；下=皇室午夜蓝宝石丝绒 + 2D 纤细双金线 ✦ */
  private _buildLayeredBackdrop(top: number, cabinetTop: number): void {
    for (const c of this._backdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;

    const darkBase = new PIXI.Graphics()
      .beginFill(0x0A1224, 1)
      .drawRect(0, 0, W, H)
      .endFill();
    this._backdrop.addChild(darkBase);

    // 上半屏暮蓝云端金融天际线实景
    const skySprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applySky = (): void => {
      if (skySprite.destroyed) return;
      const tex = gameTexture(STOCK_UI_ASSETS.penthouseBg);
      if (!isTextureReady(tex)) return;
      skySprite.texture = tex;
      const targetBottom = cabinetTop + 34;
      const s = Math.max(W / tex.width, targetBottom / tex.height);
      skySprite.scale.set(s);
      skySprite.x = (W - tex.width * s) / 2;
      skySprite.y = Math.min(0, targetBottom - tex.height * s);
    };
    applySky();
    whenTextureReady(STOCK_UI_ASSETS.penthouseBg, applySky);
    this._backdrop.addChild(skySprite);

    // 顶部轻盈珠光蓝雾，保证顶栏返回键、标题与货币 100% 锐利可读
    const topMist = new PIXI.Sprite(verticalGradientTexture(0xF6F8FF, 0xEDF2FC, 0xEDF2FC, 64));
    topMist.width = W;
    topMist.height = top + 30;
    topMist.alpha = 0.56;
    this._backdrop.addChild(topMist);

    // 下半屏深皇室午夜蓝宝石丝绒交易柜
    const cabH = H - cabinetTop + 36;
    const cabShadow = new PIXI.Graphics()
      .beginFill(0x060C1A, 0.34)
      .drawRoundedRect(0, cabinetTop - 6, W, cabH, 30)
      .endFill();
    const cabMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();
    const cabFallback = new PIXI.Sprite(verticalGradientTexture(0x1B315C, 0x122242, 0x0A1326, 96));
    cabFallback.position.set(0, cabinetTop);
    cabFallback.width = W;
    cabFallback.height = cabH;
    cabFallback.mask = cabMask;

    const cabSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    cabSprite.mask = cabMask;
    const applyCabinet = (): void => {
      if (cabSprite.destroyed) return;
      const tex = gameTexture(STOCK_UI_ASSETS.cabinetBg);
      if (!isTextureReady(tex)) return;
      cabSprite.texture = tex;
      cabSprite.position.set(0, cabinetTop);
      cabSprite.width = W;
      cabSprite.height = cabH;
    };
    applyCabinet();
    whenTextureReady(STOCK_UI_ASSETS.cabinetBg, applyCabinet);

    // 全游统一纤细香槟双金线 + 居中 ✦ 精致星芒
    const trim = new PIXI.Graphics();
    trim.lineStyle(2.2, 0xDFB870, 0.96)
      .drawRoundedRect(1, cabinetTop + 1, W - 2, cabH, 28);
    trim.lineStyle(1.0, 0xF7DFAA, 0.38)
      .drawRoundedRect(9, cabinetTop + 9, W - 18, cabH - 12, 22);
    const starY = cabinetTop + 9;
    drawDiamondStar(trim, W / 2, starY, 6.5, 0xF5D488, 0.96);
    drawDiamondStar(trim, W / 2 - 20, starY, 3.6, 0xDFB870, 0.82);
    drawDiamondStar(trim, W / 2 + 20, starY, 3.6, 0xDFB870, 0.82);

    this._backdrop.addChild(cabShadow, cabMask, cabFallback, cabSprite, trim);
  }

  private _buildTopPills(top: number): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const pillH = 44;

    // 左侧：行情跳动倒计时（v16 象牙金胶囊）
    const leftW = 198;
    const timerPill = new PIXI.Container();
    timerPill.position.set(PAGE_PAD, top + 2);
    timerPill.addChild(createNineSlice2x(V16_PILL_IVORY, leftW, pillH, false));
    const dot = new PIXI.Graphics()
      .beginFill(0x2862B8, 1)
      .drawCircle(28, pillH / 2, 6)
      .endFill();
    const leftSec = Math.max(0, Math.ceil((save.stockNextTickAt - Date.now()) / 1000));
    this._countdownTxt.text = `下轮跳动 ${leftSec}s`;
    this._countdownTxt.anchor.set(0, 0.5);
    this._countdownTxt.position.set(44, pillH / 2);
    timerPill.addChild(dot, this._countdownTxt);
    this._content.addChild(timerPill);

    // 右侧：v16 蓝宝石金镶钻「研报推进」胶囊！
    const tokenCount = save.insiderTokens ?? 0;
    const rightW = 210;
    const stepPill = new PIXI.Container();
    stepPill.position.set(W - PAGE_PAD - rightW, top + 2);
    stepPill.addChild(
      createNineSlice2x(tokenCount > 0 ? V16_PILL_SAPPHIRE : V16_PILL_IVORY, rightW, pillH, false),
    );
    const sIco = makeStickerSprite(ICONS.sideStock, 28, 28, true);
    sIco.position.set(30, pillH / 2);
    const sTxt = makeText(
      `研报推进 (${tokenCount})`,
      17,
      tokenCount > 0 ? 0xFFF7E0 : COLORS.inkMuted,
      true,
    );
    sTxt.anchor.set(0, 0.5);
    sTxt.position.set(50, pillH / 2);
    stepPill.addChild(sIco, sTxt);
    if (tokenCount <= 0) stepPill.alpha = 0.78;
    stepPill.hitArea = new PIXI.Rectangle(-4, -4, rightW + 8, pillH + 8);
    stepPill.eventMode = 'static';
    stepPill.cursor = 'pointer';
    stepPill.on('pointerdown', () => stepPill.scale.set(0.95));
    const up = (): void => { stepPill.scale.set(1); };
    stepPill.on('pointerup', up);
    stepPill.on('pointerupoutside', up);
    stepPill.on('pointertap', () => {
      if (GameState.spendInsiderToken()) {
        AudioManager.play('coin_tap');
        ToastManager.show('已消耗 1 张内幕研报，全市场行情立即结算一轮！', 'success');
      } else {
        ToastManager.show('内幕研报券不足，可通过「商业外勤」或「商战大捷」获取！');
      }
    });
    this._content.addChild(stepPill);
  }

  /** 男主内幕密报台：圆形男主立绘头像 + 醒目风向标，点击直接切换至该密报标的 */
  private _buildIntelCard(x: number, y: number, w: number, h: number): void {
    const save = GameState.save;
    const rumor = currentRumor(save);
    const unlocked = isInsiderUnlocked(save, rumor);
    const rumorStock = STOCK_BY_ID.get(rumor.stockId) ?? STOCKS[0];
    const hero = heroById(rumor.insiderHero);

    const card = new PIXI.Container();
    card.position.set(x, y);

    const bg = new PIXI.Graphics()
      .beginFill(0x102040, 0.14)
      .drawRoundedRect(0, 5, w, h, 24)
      .endFill()
      .lineStyle(1.8, unlocked ? 0xDFB870 : 0xB8C7E2, 0.96)
      .beginFill(0xFAFBFD, 0.94)
      .drawRoundedRect(0, 0, w, h, 24)
      .endFill();
    card.addChild(bg);

    // 左侧：男主高清圆像（未解锁微灰带锁）
    const avR = 44;
    const avX = 60;
    const avY = h / 2;
    const avRing = new PIXI.Graphics()
      .lineStyle(2.4, unlocked ? 0xDFB870 : 0xA8B5CC, 1)
      .beginFill(0x1A2C50, 1)
      .drawCircle(avX, avY, avR)
      .endFill();
    const avMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawCircle(avX, avY, avR - 2)
      .endFill();
    const avSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    avSp.mask = avMask;
    const hPath = heroPortraitPath(rumor.insiderHero);
    const fitHero = (): void => {
      if (avSp.destroyed) return;
      const tex = gameTexture(hPath);
      if (!isTextureReady(tex)) return;
      avSp.texture = tex;
      const fit = fitCover(tex.width, tex.height, avR * 2, avR * 2);
      // 人物立绘人脸偏上方，略向上对齐脸部
      applyFit(avSp, { ...fit, x: avX - avR + fit.x, y: avY - avR + Math.min(0, fit.y * 0.45) });
    };
    if (isTextureReady(gameTexture(hPath))) fitHero();
    else whenTextureReady(hPath, fitHero);
    if (!unlocked) {
      applyGray(avSp);
      avSp.alpha = 0.58;
    }
    card.addChild(avRing, avMask, avSp);

    if (!unlocked) {
      const lock = makeStickerSprite(ICONS.lock, 30, 30, true);
      lock.position.set(avX + 28, avY + 28);
      card.addChild(lock);
    }

    // 右侧：标的标签 + 方向章 + 清晰两行密报
    const tx = 120;
    const tw = w - tx - 18;

    const stockTagW = 148;
    const stockTag = new PIXI.Graphics()
      .beginFill(0x1D3564, 1)
      .drawRoundedRect(tx, 12, stockTagW, 26, 13)
      .endFill();
    const stockTagTxt = makeText(`风声 · ${rumorStock.name}`, 14, 0xF7DE9D, true);
    stockTagTxt.anchor.set(0.5);
    stockTagTxt.position.set(tx + stockTagW / 2, 25);
    card.addChild(stockTag, stockTagTxt);

    if (unlocked) {
      const isShort = rumor.drift < 0;
      const dirW = 94;
      const dirBg = new PIXI.Graphics()
        .beginFill(isShort ? COLORS.rose : 0x248F59, 1)
        .drawRoundedRect(tx + stockTagW + 8, 12, dirW, 26, 13)
        .endFill();
      const dirTxt = makeText(isShort ? '▼ 宜做空' : '▲ 宜做多', 14, 0xFFFFFF, true);
      dirTxt.anchor.set(0.5);
      dirTxt.position.set(tx + stockTagW + 8 + dirW / 2, 25);
      card.addChild(dirBg, dirTxt);
    }

    const headTxt = makeText(rumor.headline, 18, 0x1A2945, true);
    headTxt.position.set(tx, 46);
    if (headTxt.width > tw) headTxt.scale.set(tw / headTxt.width);
    card.addChild(headTxt);

    const noteStr = unlocked
      ? `✦ ${rumor.insiderNote}`
      : `结识「${hero.name}」或培养 3★ 风控店员破译精准多空方向`;
    const noteTxt = makeText(noteStr, 16, unlocked ? COLORS.roseDeep : 0x67758F, true);
    noteTxt.position.set(tx, 80);
    if (noteTxt.width > tw) noteTxt.scale.set(tw / noteTxt.width);
    card.addChild(noteTxt);

    // 点击密报卡直接切换到该风声标的！
    card.hitArea = new PIXI.Rectangle(0, 0, w, h);
    card.eventMode = 'static';
    card.cursor = 'pointer';
    card.on('pointertap', () => {
      AudioManager.play('ui_click');
      if (this._selected !== rumor.stockId) {
        this._selected = rumor.stockId;
        this.rebuild();
        ToastManager.show(`已切换至风声标的「${rumorStock.name}」`);
      }
    });
    this._content.addChild(card);
  }

  /** 5 支股票快切牌（紧贴蓝宝石终端顶缘上方，一眼标出「风声」与「持仓」） */
  private _buildStockTickers(x: number, y: number, fullW: number, h: number): void {
    const save = GameState.save;
    const rumor = currentRumor(save);
    const gap = 8;
    const itemW = Math.floor((fullW - gap * (STOCKS.length - 1)) / STOCKS.length);

    STOCKS.forEach((st, idx) => {
      const selected = st.id === this._selected;
      const cur = currentStockPrice(save, st.id);
      const chg = stockLastChangePct(save, st.id);
      const holding = Boolean(save.stockPositions[st.id]);
      const isRumor = st.id === rumor.stockId;

      const cell = new PIXI.Container();
      cell.position.set(x + idx * (itemW + gap), y + (selected ? -6 : 0));

      const bg = new PIXI.Graphics()
        .beginFill(0x0E1B36, selected ? 0.28 : 0.12)
        .drawRoundedRect(0, 4, itemW, h, 18)
        .endFill()
        .lineStyle(selected ? 2.8 : 1.4, selected ? 0xF2CA78 : isRumor ? COLORS.rose : 0xBCCBE5, 1)
        .beginFill(selected ? 0xFFFDF8 : 0xF3F6FC, selected ? 1 : 0.9)
        .drawRoundedRect(0, 0, itemW, h, 18)
        .endFill();
      cell.addChild(bg);

      const name = makeText(st.name, 17, selected ? 0x15284E : 0x3A4A68, true);
      name.anchor.set(0.5);
      name.position.set(itemW / 2, 24);
      if (name.width > itemW - 12) name.scale.set((itemW - 12) / name.width);

      const price = makeNumText(`¥${cur.toFixed(1)}`, 20, 0x15284E);
      price.anchor.set(0.5);
      price.position.set(itemW / 2, 54);

      const up = chg >= 0;
      const pct = makeNumText(
        `${up ? '▲+' : '▼'}${(chg * 100).toFixed(1)}%`,
        15,
        up ? COLOR_UP_LIGHTBG : COLOR_DOWN_LIGHTBG,
      );
      pct.anchor.set(0.5);
      pct.position.set(itemW / 2, 84);
      cell.addChild(name, price, pct);

      if (isRumor) {
        const tag = new PIXI.Graphics()
          .beginFill(COLORS.rose, 1)
          .drawRoundedRect(6, -9, 44, 18, 9)
          .endFill();
        const tt = makeText('风声', 12, 0xFFFFFF, true);
        tt.anchor.set(0.5);
        tt.position.set(28, 0);
        cell.addChild(tag, tt);
      }

      if (holding) {
        const dot = new PIXI.Graphics()
          .lineStyle(1.8, 0xFFFFFF, 1)
          .beginFill(0xEBB958, 1)
          .drawCircle(itemW - 12, 12, 6.5)
          .endFill();
        cell.addChild(dot);
      }

      cell.hitArea = new PIXI.Rectangle(0, -10, itemW, h + 14);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.on('pointertap', () => {
        if (this._selected === st.id) return;
        AudioManager.play('ui_click');
        this._selected = st.id;
        this.rebuild();
      });
      this._content.addChild(cell);
    });
  }

  /** 下半屏皇室午夜蓝宝石交易终端（发光渐变 K 线 + 持仓盈亏条 + 仓位与做多/做空双主钮） */
  private _buildSapphireTerminal(cabinetTop: number, bottom: number, fullW: number): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const def: StockDef = STOCKS.find((s) => s.id === this._selected) ?? STOCKS[0];
    const prices = save.stockPrices[def.id] ?? [def.basePrice, def.basePrice];
    const cur = prices[prices.length - 1];
    const chg = stockLastChangePct(save, def.id);
    const pos = save.stockPositions[def.id];
    const up = chg >= 0;

    // 1. 标的顶栏：左侧 28px 股票大名 + 右侧 30px 现价与涨跌幅
    const headY = cabinetTop + 34;
    const nameTxt = makeText(def.name, 28, 0xFFF6DF, true);
    nameTxt.anchor.set(0, 0.5);
    nameTxt.position.set(PAGE_PAD + 4, headY);

    const codeTxt = makeText(`${def.code} · ${def.sector}`, 16, 0x9CB5DD, true);
    codeTxt.anchor.set(0, 0.5);
    codeTxt.position.set(PAGE_PAD + 4, headY + 30);

    const priceTxt = makeNumText(`¥${cur.toFixed(2)}`, 30, 0xFFF7E4);
    priceTxt.anchor.set(1, 0.5);
    priceTxt.position.set(W - PAGE_PAD - 4, headY);

    const chgTxt = makeNumText(
      `${up ? '▲ +' : '▼ '}${(chg * 100).toFixed(1)}%`,
      19,
      up ? COLOR_UP : COLOR_DOWN,
    );
    chgTxt.anchor.set(1, 0.5);
    chgTxt.position.set(W - PAGE_PAD - 4, headY + 30);

    this._content.addChild(nameTxt, codeTxt, priceTxt, chgTxt);

    // 2. 底部交易操控区预算高度，剩余空间全部交给发光行情主图！
    const footerH = 264;
    const footerTop = bottom - footerH;
    const plotX = PAGE_PAD + 6;
    const plotY = headY + 68;
    const plotW = fullW - 12;
    const plotH = Math.max(176, footerTop - 22 - plotY);

    this._drawLuminousChart(plotX, plotY, plotW, plotH, prices, cur, chg, pos);

    // 3. 持仓盈亏条（柔和半透明蓝金玻璃条，零套娃边框！）
    const posH = 92;
    const posY = footerTop;
    const posBg = new PIXI.Graphics()
      .lineStyle(1.4, pos ? 0xDFB870 : 0x355387, 0.85)
      .beginFill(pos ? 0x1E3563 : 0x152749, 0.92)
      .drawRoundedRect(PAGE_PAD, posY, fullW, posH, 22)
      .endFill();
    this._content.addChild(posBg);

    if (pos) {
      const val = calcPositionValuation(pos, cur);
      const dirTag = pos.direction === 'short' ? '借券做空' : '买入做多';
      const pnlSign = val.pnl >= 0 ? '+' : '-';
      const pnlCol = val.pnl >= 0 ? 0xFFE082 : COLOR_DOWN;

      const l1 = makeText(
        `${dirTag}  ·  本金 ¥${formatMoney(pos.invested)}  ·  均价 ¥${pos.avgPrice.toFixed(1)}`,
        17,
        0xC0D3F2,
        true,
      );
      l1.position.set(PAGE_PAD + 20, posY + 16);
      if (l1.width > fullW - 224) l1.scale.set((fullW - 224) / l1.width);

      const l2 = makeNumText(
        `浮盈 ${pnlSign}¥${formatMoney(Math.abs(val.pnl))}  (${pnlSign}${(Math.abs(val.pnlPct) * 100).toFixed(1)}%)`,
        24,
        pnlCol,
      );
      l2.position.set(PAGE_PAD + 20, posY + 48);
      if (l2.width > fullW - 224) l2.scale.set((fullW - 224) / l2.width);

      const closeBtn = this._makeV16CtaButton(
        180,
        60,
        val.pnl >= 0 ? 'amber' : 'gold',
        val.pnl >= 0 ? '✦ 止盈平仓' : '平仓交割',
        true,
        () => this._doSettle(def),
        21,
      );
      closeBtn.position.set(PAGE_PAD + fullW - 104, posY + posH / 2);
      this._content.addChild(l1, l2, closeBtn);
    } else {
      const ico = makeStickerSprite(ICONS.coins, 40, 40, true);
      ico.position.set(PAGE_PAD + 38, posY + posH / 2);
      const tipStr = def.id === 'sushi'
        ? '当前空仓 · 盯紧苏氏负面密报「借券做空」，暴跌越狠赚越多！'
        : `当前未持有「${def.name}」 · 看涨买入做多，看跌借券做空`;
      const tip = makeText(tipStr, 18, 0xE8DFCA, true);
      tip.anchor.set(0, 0.5);
      tip.position.set(PAGE_PAD + 68, posY + posH / 2);
      if (tip.width > fullW - 88) tip.scale.set((fullW - 88) / tip.width);
      this._content.addChild(ico, tip);
    }

    // 4. 仓位比例选择行（高对比蓝宝石/香槟金胶囊）
    const ratioY = posY + posH + 18;
    const ratioLbl = makeText('单笔投入', 18, 0xB4CAE9, true);
    ratioLbl.anchor.set(0, 0.5);
    ratioLbl.position.set(PAGE_PAD + 6, ratioY + 21);
    this._content.addChild(ratioLbl);

    const pillGap = 12;
    const pillStartX = PAGE_PAD + 106;
    const pillW = Math.floor((fullW - 106 - pillGap * 2) / 3);
    const pillH = 42;
    BUDGET_RATIOS.forEach(([r, label], idx) => {
      const on = Math.abs(this._ratio - r) < 0.01;
      const p = new PIXI.Container();
      p.position.set(pillStartX + idx * (pillW + pillGap), ratioY);
      p.addChild(
        new PIXI.Graphics()
          .lineStyle(on ? 2.0 : 1.2, on ? 0xFFF0C4 : 0x3D5D94, 0.95)
          .beginFill(on ? 0xEBB958 : 0x192D54, 0.96)
          .drawRoundedRect(0, 0, pillW, pillH, pillH / 2)
          .endFill(),
      );
      const t = makeText(label, 17, on ? 0x261808 : 0xDCE7FA, true);
      t.anchor.set(0.5);
      t.position.set(pillW / 2, pillH / 2);
      p.addChild(t);
      p.hitArea = new PIXI.Rectangle(0, 0, pillW, pillH);
      p.eventMode = 'static';
      p.cursor = 'pointer';
      p.on('pointertap', () => {
        AudioManager.play('ui_click');
        this._ratio = r;
        this.rebuild();
      });
      this._content.addChild(p);
    });

    // 5. 底部双主操作大按钮（做多翡翠绿 + 借券做空 v16 3D 玫瑰琥珀大钮！）
    const estSpend = Math.floor(save.money * this._ratio);
    const btnGap = 16;
    const btnW = Math.floor((fullW - btnGap) / 2);
    const btnY = bottom - 46;

    const canLong = estSpend >= 100 && (!pos || pos.direction === 'long');
    const longBtn = new Button({
      width: btnW,
      height: 76,
      variant: 'mint',
      fontSize: 22,
      label: '▲ 买入做多',
      sub: estSpend >= 100 ? `投入 ¥${formatMoney(estSpend)}` : '需 ¥100 起投',
      onTap: () => this._doTrade(def, 'long'),
    });
    longBtn.setEnabled(canLong);
    longBtn.position.set(PAGE_PAD + btnW / 2, btnY);

    const canShort = estSpend >= 100 && (!pos || pos.direction === 'short');
    const shortBtn = this._makeV16CtaButton(
      btnW,
      76,
      canShort ? 'amber' : 'disabled',
      '▼ 借券做空',
      canShort,
      () => this._doTrade(def, 'short'),
      22,
      estSpend >= 100 ? `押注下跌 ¥${formatMoney(estSpend)}` : '需 ¥100 起投',
    );
    shortBtn.position.set(PAGE_PAD + fullW - btnW / 2, btnY);

    this._content.addChild(longBtn, shortBtn);
    TutorialManager.registerTarget('stock.short_btn', shortBtn);
  }

  /** 深午夜蓝宝石终端上的发光渐变行情主图 */
  private _drawLuminousChart(
    plotX: number,
    plotY: number,
    plotW: number,
    plotH: number,
    prices: readonly number[],
    cur: number,
    chg: number,
    pos: StockPosition | undefined,
  ): void {
    const allVals = pos ? [...prices, pos.avgPrice] : [...prices];
    const minP = Math.min(...allVals) * 0.94;
    const maxP = Math.max(...allVals) * 1.06;
    const span = Math.max(1, maxP - minP);

    const toY = (v: number): number => plotY + plotH - ((v - minP) / span) * plotH;
    const toX = (i: number): number => plotX + (i / Math.max(1, prices.length - 1)) * (plotW - 58);

    // 极细腻蓝金参考横线 + 右侧纵轴标价
    const g = new PIXI.Graphics();
    g.lineStyle(1, 0x5E80B8, 0.22);
    for (let r = 0; r <= 3; r++) {
      const gy = plotY + (plotH * r) / 3;
      g.moveTo(plotX, gy).lineTo(plotX + plotW - 56, gy);
      const val = maxP - (span * r) / 3;
      const tick = makeNumText(`¥${val.toFixed(0)}`, 14, 0x7E9AC7);
      tick.anchor.set(1, 0.5);
      tick.position.set(plotX + plotW, gy);
      this._content.addChild(tick);
    }

    // 发光垂直渐变面积填充（用多边形遮罩垂直渐层贴图，柔和丝滑！）
    const lineCol = chg >= 0 ? COLOR_UP : COLOR_DOWN;
    const polyPts: number[] = [toX(0), plotY + plotH];
    prices.forEach((p, idx) => polyPts.push(toX(idx), toY(p)));
    polyPts.push(toX(prices.length - 1), plotY + plotH);

    const areaMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawPolygon(polyPts)
      .endFill();
    const areaFill = new PIXI.Sprite(getChartAreaGrad(lineCol));
    areaFill.position.set(plotX, plotY);
    areaFill.width = plotW;
    areaFill.height = plotH;
    areaFill.mask = areaMask;
    this._content.addChild(areaMask, areaFill);

    // 双层微发光行情折线
    g.lineStyle(8, lineCol, 0.20);
    prices.forEach((p, idx) => {
      if (idx === 0) g.moveTo(toX(idx), toY(p));
      else g.lineTo(toX(idx), toY(p));
    });
    g.lineStyle(3.8, lineCol, 0.98);
    prices.forEach((p, idx) => {
      if (idx === 0) g.moveTo(toX(idx), toY(p));
      else g.lineTo(toX(idx), toY(p));
    });

    // 若持仓：醒目金色虚线建仓均价
    if (pos) {
      const ay = toY(pos.avgPrice);
      g.lineStyle(2.2, 0xF5D27A, 0.92);
      for (let sx = plotX; sx < plotX + plotW - 58; sx += 16) {
        g.moveTo(sx, ay).lineTo(Math.min(plotX + plotW - 58, sx + 9), ay);
      }
      const avgPill = new PIXI.Graphics()
        .beginFill(0x2D2315, 0.9)
        .lineStyle(1.2, 0xF5D27A, 0.95)
        .drawRoundedRect(plotX + 6, Math.max(plotY + 2, ay - 28), 146, 24, 12)
        .endFill();
      const avgLbl = makeText(
        `${pos.direction === 'short' ? '做空均价' : '做多均价'} ¥${pos.avgPrice.toFixed(1)}`,
        14,
        0xFFE49E,
        true,
      );
      avgLbl.anchor.set(0.5);
      avgLbl.position.set(plotX + 79, Math.max(plotY + 14, ay - 16));
      this._content.addChild(g, avgPill, avgLbl);
    } else {
      this._content.addChild(g);
    }

    // 现价端脉冲光点
    const lx = toX(prices.length - 1);
    const ly = toY(cur);
    const dot = new PIXI.Graphics()
      .beginFill(lineCol, 0.28)
      .drawCircle(lx, ly, 13)
      .endFill()
      .lineStyle(2.6, 0xFFFFFF, 1)
      .beginFill(lineCol, 1)
      .drawCircle(lx, ly, 6.5)
      .endFill();
    this._content.addChild(dot);
  }

  private _makeV16CtaButton(
    w: number,
    h: number,
    skin: 'amber' | 'gold' | 'disabled',
    label: string,
    enabled: boolean,
    onTap: () => void,
    fontSize = 24,
    sub?: string,
  ): PIXI.Container {
    const btn = new PIXI.Container();
    const path = skin === 'amber'
      ? UI_SLICES.v16BtnCtaAmber
      : skin === 'gold'
        ? UI_SLICES.v16BtnCtaGold
        : UI_SLICES.btnMdDisabled;
    const spec = skin === 'disabled'
      ? { path, pad2x: 16, left2x: 102, top2x: 70, right2x: 102, bottom2x: 70 }
      : { path, pad2x: 8, left2x: 92, top2x: 42, right2x: 92, bottom2x: 42 };
    btn.addChild(createNineSlice2x(spec, w, h, true));

    const strokeCol = skin === 'amber' ? 0x7E2D1D : 0x7A480B;
    const txt = skin === 'disabled'
      ? makeText(label, fontSize, 0x7E746B, true)
      : makeDisplayText(label, fontSize, 0xFFFFFF, strokeCol, 3.4);
    txt.anchor.set(0.5);
    txt.position.set(0, sub ? -h * 0.17 : -1);
    btn.addChild(txt);

    if (sub) {
      const sTxt = skin === 'disabled'
        ? makeText(sub, 15, 0x8F847A, true)
        : makeDisplayText(sub, 15, 0xFFFDF6, strokeCol, 2.4);
      sTxt.anchor.set(0.5);
      sTxt.position.set(0, h * 0.22);
      btn.addChild(sTxt);
    }

    btn.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    btn.eventMode = 'static';
    btn.cursor = enabled ? 'pointer' : 'default';
    btn.on('pointerdown', () => {
      if (!enabled) return;
      TweenManager.cancelTarget(btn.scale);
      btn.scale.set(0.95);
    });
    const up = (): void => {
      TweenManager.to({ target: btn.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    btn.on('pointerup', up);
    btn.on('pointerupoutside', up);
    btn.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play(enabled ? 'ui_click' : 'ui_deny');
      if (enabled) onTap();
    });
    return btn;
  }

  private _doTrade(def: StockDef, dir: 'long' | 'short'): void {
    const res = GameState.tradeStock(def.id, dir, this._ratio);
    if (!res.ok) {
      ToastManager.show(res.reason ?? '建仓失败');
      return;
    }
    Platform.vibrateShort('light');
    AudioManager.play('coin_spend');
    const actionName = dir === 'short' ? '借券做空' : '买入做多';
    ToastManager.show(`已${actionName}「${def.name}」¥${formatMoney(res.invested)}！`, 'success');
  }

  private _doSettle(def: StockDef): void {
    const res = GameState.settleStock(def.id);
    if (!res.ok) return;
    Platform.vibrateShort(res.pnl >= 0 ? 'medium' : 'light');
    AudioManager.play(res.pnl >= 0 ? 'level_up' : 'coin_tap');

    if (res.pnl > 0 && res.wasShortSushi) {
      ToastManager.show(
        `✦ 痛宰苏氏！精准做空净赚 +¥${formatMoney(res.pnl)}（苏卫国在办公室气摔茶杯！）`,
        'success',
      );
    } else if (res.pnl >= 0) {
      ToastManager.show(
        `✦ 操盘止盈落袋！收回 ¥${formatMoney(res.payout)}（净赚 +¥${formatMoney(res.pnl)}）`,
        'success',
      );
    } else {
      ToastManager.show(
        `已平仓收回 ¥${formatMoney(res.payout)}（历史最高身价不受任何影响）`,
      );
    }
  }
}
