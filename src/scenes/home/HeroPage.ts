/**
 * 心动伙伴页（`HeroPage` · v16 金色玫瑰沙龙 × 深皇室酒红丝绒 × 全幅韩漫 CG 典藏重构版）：
 * - 与「爆品研发（可可棕）」「商业外勤（祖母绿）」「晚星风投（午夜蓝）」组成四色强分层高定视觉体系，
 *   以「金色巴黎玫瑰回廊（暗面切入星空酒红舞厅） × 深皇室酒红丝绒典藏柜」营造沉浸式高奢女性向氛围；
 * - 彻底告别旧版左右挤迫、全屏惨白与 6 个空荡文字灰格：
 *   上半全幅沙龙舞台将男主以 1.35× 大气立绘居中偏左展示，右侧悬浮轻雅无重框杂志档案与专属特权卡；
 *   下半深酒红丝绒柜以 2D 纤细双金线 `✦` 分隔，直出 3×2 全幅韩漫 CG 海报卡（暗面切为 9:16 电影竖幅海报）、
 *   `v16` 立体鎏金送花主钮与无缝融合的 9 男主肖像轮播坞；未结识男主全程采用高级灰真剪影保神秘感。
 */
import * as PIXI from 'pixi.js';
import {
  HERO_THUMB_POOL,
  HERO_UI_ASSETS,
  ICONS,
  LUXURY_TAB_ASSETS,
  UI_SLICES,
  heroFigurePath,
  heroPortraitPath,
  heroVideoThumbPath,
} from '@/data/art';
import { BOND_LEVELS, MAX_BOND } from '@/data/balance';
import { HEROES, bondTitle, heroById, type HeroDef, type HeroId } from '@/data/story';
import { shopById } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { playStory } from '@/services/StoryService';
import { bondRoseCost, bondUpgradeCost, canAffordBond } from '@/sim/economy';
import { formatMoney } from '@/sim/format';
import { bondBlockReason, effectiveBond, isVideoAdPending, isVideoUnlocked } from '@/sim/unlocks';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import {
  COLORS,
  createNineSlice2x,
  drawHearts,
  makeDisplayText,
  makeStickerSprite,
  makeText,
  verticalGradientTexture,
} from '@/ui/theme';
import {
  applyFit,
  applySilhouette,
  fitCover,
  gameTexture,
  isTextureReady,
  showFigure,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';
import {
  bondVideoCondition,
  endingCondition,
  extraCondition,
  heroHasNews,
  hiddenVideoCondition,
  metCondition,
} from './heroInfo';

const SWIPE = 56;
const AVATAR = 58;

const V16_PILL_SPEC = {
  path: UI_SLICES.v16PillIvoryGold,
  pad2x: 4,
  left2x: 68,
  top2x: 24,
  right2x: 68,
  bottom2x: 24,
} as const;

type HeroTab = 'seen' | 'hidden';

let _wineScrimTex: PIXI.Texture | null = null;
function getWinePhotoScrim(): PIXI.Texture {
  if (_wineScrimTex) return _wineScrimTex;
  const w = 4;
  const h = 96;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const a = Math.round(Math.pow(t, 1.45) * 235);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      pixels[idx] = 24;
      pixels[idx + 1] = 6;
      pixels[idx + 2] = 14;
      pixels[idx + 3] = a;
    }
  }
  _wineScrimTex = new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, w, h));
  return _wineScrimTex;
}

function shortUnlockTag(fullHint: string): string {
  const chMatch = fullHint.match(/第\s*(\d+)\s*章/);
  if (fullHint.includes('羁绊满级') && chMatch) return `满好感·第${chMatch[1]}章`;
  if (chMatch) return `第 ${chMatch[1]} 章解锁`;
  if (fullHint.includes('序章')) return '序章解锁';
  const stageMatch = fullHint.match(/「([^」]+)」/);
  if (stageMatch) return `升至${stageMatch[1]}`;
  return fullHint.replace(/^开/, '').replace(/后相遇$/, '解锁');
}

/** 根据男主专属特权类型与当前羁绊等级，计算可视化核心属性数值 */
function formatHeroSkillValue(skill: HeroDef['skill'], level: number): string {
  const lv = Math.max(0, level);
  switch (skill.kind) {
    case 'autoTap':
      return `+${lv * skill.perBond}次/秒`;
    case 'shopDiscount':
      return `-${Math.round(lv * skill.perBond * 100)}%`;
    case 'offlineBoost':
      return `+${Math.round(lv * skill.perBond * 100)}% · +${lv * 30}分`;
    default:
      return `+${Math.round(lv * skill.perBond * 100)}%`;
  }
}

export class HeroPage extends Page {
  // 分层容器严格按景深排列：上半实景 -> 居中大气立绘 -> 下半深酒红丝绒柜（压住立绘下沿营造 2.5D 景深！）-> 上下交互层
  private readonly _upperBackdrop = new PIXI.Container();
  private readonly _figureLayer = new PIXI.Container();
  private readonly _figure = new PIXI.Sprite();
  private readonly _swipeZone = new PIXI.Graphics();
  private readonly _cabinetBackdrop = new PIXI.Container();
  private readonly _upperOverlay = new PIXI.Container();
  private readonly _cabinetContent = new PIXI.Container();
  private readonly _avatars = new PIXI.Container();

  private readonly _dots = new Map<HeroId, PIXI.Graphics>();
  private _stamps: PIXI.Container[] = [];
  private _investWrap: PIXI.Container | null = null;
  private _investEnabled = false;
  private _id: HeroId = HEROES[0].id;
  private _tab: HeroTab = 'seen';
  private _explicitShow = false;
  private _pressX: number | null = null;
  private _pressY = 0;
  private _onOpenChat?: (heroId: HeroId) => void;

  constructor(onOpenChat?: (heroId: HeroId) => void) {
    super('心动伙伴');
    this.hideDefaultBg = true;
    this._onOpenChat = onOpenChat;
    this._figure.anchor.set(0.5, 1);
    this._figureLayer.addChild(this._figure);

    this._swipeZone.eventMode = 'static';
    this._swipeZone.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      this._pressX = e.global.x / Game.scale;
      this._pressY = e.global.y / Game.scale;
    });
    const end = (e: PIXI.FederatedPointerEvent): void => {
      if (this._pressX === null) return;
      const dx = e.global.x / Game.scale - this._pressX;
      const dy = e.global.y / Game.scale - this._pressY;
      this._pressX = null;
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) this._step(dx < 0 ? 1 : -1);
    };
    this._swipeZone.on('pointerup', end);
    this._swipeZone.on('pointerupoutside', end);

    this.body.addChild(
      this._upperBackdrop,
      this._figureLayer,
      this._swipeZone,
      this._upperOverlay,
      this._cabinetBackdrop,
      this._cabinetContent,
      this._avatars,
    );
  }

  show(id: HeroId): void {
    this._explicitShow = true;
    if (this.isOpen && this._id !== id) {
      this._switchTo(id, 0);
      return;
    }
    this._id = id;
    this.open();
  }

  protected override onOpen(): void {
    AudioManager.playBgm('romance');
    const save = GameState.save;
    // 若未指定特定男主且当前聚焦位尚未邂逅，自动聚焦首位已邂逅男主，进门即见高光真容！
    if (!this._explicitShow && effectiveBond(save, this._id) <= 0) {
      const firstMet = HEROES.find((h) => effectiveBond(save, h.id) > 0);
      if (firstMet) this._id = firstMet.id;
    }
    this.setDarkTheme(this._tab === 'hidden');

    const cgPaths = HERO_THUMB_POOL[this._id] ?? [];
    watchTextures(
      [
        HERO_UI_ASSETS.salonBg,
        HERO_UI_ASSETS.noirBg,
        HERO_UI_ASSETS.cabinetBg,
        LUXURY_TAB_ASSETS.roseActive,
        LUXURY_TAB_ASSETS.plumActive,
        LUXURY_TAB_ASSETS.ivoryIdle,
        UI_SLICES.v16PillIvoryGold,
        UI_SLICES.v16BtnCtaAmber,
        UI_SLICES.v16BtnCtaGold,
        ...HEROES.flatMap((h) => [heroFigurePath(h.id), heroPortraitPath(h.id)]),
        ...cgPaths,
      ],
      () => {
        if (this.isOpen) this.rebuild();
      },
    );
  }

  protected override onClose(): void {
    this._explicitShow = false;
    AudioManager.playBgm('home');
  }

  protected override onMoneyChanged(): void {
    for (const hero of HEROES) {
      const dot = this._dots.get(hero.id);
      if (dot) dot.visible = effectiveBond(GameState.save, hero.id) > 0 && heroHasNews(hero);
    }
    const hero = heroById(this._id);
    if (!this._investWrap || !hero.shop) return;
    const canNow = canAffordBond(GameState.save, hero.id);
    if (canNow !== this._investEnabled) {
      this.rebuild();
    }
  }

  protected layoutBody(top: number, bottom: number): void {
    const hero = heroById(this._id);
    const met = effectiveBond(GameState.save, hero.id) > 0;
    if (!met && this._tab === 'hidden') {
      this._tab = 'seen';
      this.setDarkTheme(false);
    }

    const bodyH = bottom - top;
    const cabinetH = Math.max(572, Math.min(626, Math.round(bodyH * 0.495)));
    const cabinetTop = bottom - cabinetH;

    this._buildUpperBackdrop(top, cabinetTop);
    this._layoutFigure(hero, met, top, cabinetTop);
    this._buildUpperOverlay(hero, met, top, cabinetTop);
    this._buildCabinetBackdrop(cabinetTop);
    this._buildCabinetContent(hero, met, cabinetTop, bottom);
    this._layoutAvatars(bottom);
  }

  private _step(dir: 1 | -1): void {
    const i = HEROES.findIndex((h) => h.id === this._id);
    const next = HEROES[(i + dir + HEROES.length) % HEROES.length];
    AudioManager.play('ui_click');
    this._switchTo(next.id, dir);
  }

  private _switchTo(id: HeroId, dir: number): void {
    this._id = id;
    const cgPaths = HERO_THUMB_POOL[id] ?? [];
    watchTextures([heroFigurePath(id), heroPortraitPath(id), ...cgPaths], () => {
      if (this.isOpen && this._id === id) this.rebuild();
    });
    this.rebuild();
    const fx = this._figure.x;
    const figAlpha = this._figure.alpha;
    TweenManager.cancelTarget(this._figure);
    TweenManager.cancelTarget(this._upperOverlay);
    this._figure.x = fx + dir * 64;
    this._figure.alpha = 0;
    TweenManager.to({ target: this._figure, props: { x: fx, alpha: figAlpha }, duration: 0.26, ease: Ease.easeOutQuad });
    this._upperOverlay.alpha = 0;
    this._upperOverlay.x = dir * 16;
    TweenManager.to({ target: this._upperOverlay, props: { alpha: 1, x: 0 }, duration: 0.24, ease: Ease.easeOutQuad });
  }

  /** 上半全幅实景：日间=金色巴黎玫瑰回廊；暗面=星空酒红舞厅 */
  private _buildUpperBackdrop(top: number, cabinetTop: number): void {
    for (const c of this._upperBackdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const dark = this.isDarkTheme;

    const baseFill = new PIXI.Graphics()
      .beginFill(dark ? 0x1A060E : 0xFBF2EA, 1)
      .drawRect(0, 0, W, H)
      .endFill();
    this._upperBackdrop.addChild(baseFill);

    const bgPath = dark ? HERO_UI_ASSETS.noirBg : HERO_UI_ASSETS.salonBg;
    const bgSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const applyBg = (): void => {
      if (bgSp.destroyed) return;
      const tex = gameTexture(bgPath);
      if (!isTextureReady(tex)) return;
      bgSp.texture = tex;
      const targetBottom = cabinetTop + 34;
      const s = Math.max(W / tex.width, targetBottom / tex.height);
      bgSp.scale.set(s);
      bgSp.x = (W - tex.width * s) / 2;
      bgSp.y = Math.min(0, targetBottom - tex.height * s);
    };
    applyBg();
    whenTextureReady(bgPath, applyBg);
    this._upperBackdrop.addChild(bgSp);

    // 顶部柔和光雾，确保顶栏返回键、标题与玫瑰/现金胶囊 100% 锐利可读
    const topMist = new PIXI.Sprite(
      dark
        ? verticalGradientTexture(0x16050D, 0x260A16, 0x260A16, 64)
        : verticalGradientTexture(0xFFFBF7, 0xFDF2EC, 0xFDF2EC, 64),
    );
    topMist.width = W;
    topMist.height = top + 34;
    topMist.alpha = dark ? 0.56 : 0.44;
    this._upperBackdrop.addChild(topMist);
  }

  /** 大气 1.35× 男主舞台立绘（下摆自然收进酒红丝绒柜背后，呈现杂志封面级 2.5D 层次！） */
  private _layoutFigure(hero: HeroDef, met: boolean, top: number, cabinetTop: number): void {
    const W = Game.logicWidth;
    const dark = this.isDarkTheme;
    const stageTop = top + 46;
    const upperH = cabinetTop - stageTop;
    // 立绘整体高出上半舞台 ~42%，头顶稳居顶部胶囊下方留出 12px 呼吸感，下摆优雅藏入丝绒柜台后
    const figH = Math.round(upperH * 1.42);
    const figBottom = Math.round(stageTop + 12 + figH);
    const targetCx = 208;

    TweenManager.cancelTarget(this._figure);
    this._figure.position.set(targetCx, figBottom);
    this._figure.tint = 0xffffff;
    this._figure.filters = null;
    this._figure.alpha = 1;

    showFigure(this._figure, heroFigurePath(hero.id), 430, figH, () => {
      if (!met) {
        applySilhouette(this._figure, dark ? 'dark' : 'cool');
      }
      const half = this._figure.width / 2;
      let x = targetCx;
      if (x - half < 8) x = 8 + half;
      if (x + half > 410) x = 410 - half;
      this._figure.position.set(x, figBottom);
    }, 'height');

    this._swipeZone.clear()
      .beginFill(0x000000, 0.001)
      .drawRect(0, top, W, cabinetTop - top)
      .endFill();
  }

  /** 上半舞台浮层：顶部 v16 胶囊（左状态 / 右微聊） + 右侧轻雅杂志排版姓名与特权玻璃卡（零套娃方框！） */
  private _buildUpperOverlay(hero: HeroDef, met: boolean, top: number, cabinetTop: number): void {
    for (const c of this._upperOverlay.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const dark = this.isDarkTheme;
    const bond = effectiveBond(save, hero.id);

    // 1. 顶部浮角胶囊栏（与研发 / 外勤 / 风投统一 v16 质感）
    const pillH = 44;
    const stageStr = bond > 0
      ? `♥ ${BOND_LEVELS[bond - 1].stage}${hero.shop ? ` · 门店 ×${BOND_LEVELS[bond - 1].incomeMult}` : ' · 主线宿命'}`
      : '✦ 尚未邂逅 · 神秘伙伴';
    const leftTxt = makeText(stageStr, 16, dark ? 0xFFE8B8 : 0x5E2031, true);
    const leftW = Math.min(276, Math.max(182, Math.round(leftTxt.width + 38)));
    const leftPill = new PIXI.Container();
    leftPill.position.set(PAGE_PAD, top + 2);
    if (dark) {
      leftPill.addChild(
        new PIXI.Graphics()
          .lineStyle(1.4, 0xDFB870, 0.85)
          .beginFill(0x2F0D1B, 0.88)
          .drawRoundedRect(0, 0, leftW, pillH, pillH / 2)
          .endFill(),
      );
    } else {
      leftPill.addChild(createNineSlice2x(V16_PILL_SPEC, leftW, pillH, false));
    }
    leftTxt.anchor.set(0.5);
    leftTxt.position.set(leftW / 2, pillH / 2);
    if (leftTxt.width > leftW - 24) leftTxt.scale.set((leftW - 24) / leftTxt.width);
    leftPill.addChild(leftTxt);
    this._upperOverlay.addChild(leftPill);

    if (met && hero.shop && this._onOpenChat) {
      const chatW = 126;
      const chatPill = new PIXI.Container();
      chatPill.position.set(W - PAGE_PAD - chatW, top + 2);
      if (dark) {
        chatPill.addChild(
          new PIXI.Graphics()
            .lineStyle(1.4, 0xDFB870, 0.85)
            .beginFill(0x2F0D1B, 0.88)
            .drawRoundedRect(0, 0, chatW, pillH, pillH / 2)
            .endFill(),
        );
      } else {
        chatPill.addChild(createNineSlice2x(V16_PILL_SPEC, chatW, pillH, false));
      }
      const pIco = makeStickerSprite(ICONS.phone, 28, 28, true);
      pIco.position.set(30, pillH / 2);
      const pTxt = makeText('微聊', 18, dark ? 0xFFE8B8 : COLORS.ink, true);
      pTxt.anchor.set(0, 0.5);
      pTxt.position.set(50, pillH / 2);
      chatPill.addChild(pIco, pTxt);
      chatPill.hitArea = new PIXI.Rectangle(-4, -4, chatW + 8, pillH + 8);
      chatPill.eventMode = 'static';
      chatPill.cursor = 'pointer';
      chatPill.on('pointerdown', () => chatPill.scale.set(0.95));
      const up = (): void => { chatPill.scale.set(1); };
      chatPill.on('pointerup', up);
      chatPill.on('pointerupoutside', up);
      chatPill.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        this.close(true);
        this._onOpenChat?.(hero.id);
      });
      this._upperOverlay.addChild(chatPill);
    }

    // 2. 右侧杂志风人物档案悬浮块（垂直居中于上半舞台）
    const rx = 382;
    const rw = W - PAGE_PAD - rx;
    const blockH = 290;
    const stageMidY = top + 52 + Math.round((cabinetTop - 16 - (top + 52)) * 0.50);
    let y = Math.max(top + 60, stageMidY - Math.round(blockH / 2));

    // 2a. 大号杂志衬线感姓名（带轻雅珠光/暗夜描边，直接浮于花廊日光上！）
    const nameTxt = makeText(met ? hero.name : '？？？', 46, dark ? 0xFFF2D6 : 0x2E111C, true);
    nameTxt.style.letterSpacing = 5;
    nameTxt.style.stroke = dark ? 0x1D0710 : 0xFFFBF7;
    nameTxt.style.strokeThickness = dark ? 4 : 5;
    nameTxt.style.lineJoin = 'round';
    nameTxt.position.set(rx, y);
    if (nameTxt.width > rw) nameTxt.scale.set(rw / nameTxt.width);
    this._upperOverlay.addChild(nameTxt);
    y += 58;

    // 2b. 身份与所属产业副标题
    const where = hero.shop ? shopById(hero.shop).name : '主线宿命';
    const subStr = met ? `${hero.title}  ·  ${where}` : `神秘合伙人  ·  ${metCondition(hero)}`;
    const subTxt = makeText(subStr, 18, dark ? 0xF0D2D9 : 0x5B2231, true);
    subTxt.style.stroke = dark ? 0x1D0710 : 0xFFFDF8;
    subTxt.style.strokeThickness = 4;
    subTxt.style.lineJoin = 'round';
    subTxt.position.set(rx, y);
    if (subTxt.width > rw) subTxt.scale.set(rw / subTxt.width);
    this._upperOverlay.addChild(subTxt);
    y += 32;

    // 2c. 饱满心动红心排 + 关系阶段（配轻盈珠光铭牌底，日光下空心桃心也一清二楚）
    const hearts = drawHearts(new PIXI.Graphics(), bond, MAX_BOND, 11.5, 6.5, dark);
    const heartLbl = makeText(
      bond > 0 ? BOND_LEVELS[bond - 1].stage : '尚未邂逅',
      16,
      dark ? 0xF7D794 : 0x8F233C,
      true,
    );
    const heartPadL = 14;
    const heartGap = 10;
    const heartPadR = 16;
    const heartPillW = Math.min(rw, Math.round(heartPadL + hearts.width + heartGap + heartLbl.width + heartPadR));
    const heartPillH = 34;
    const heartPill = new PIXI.Container();
    heartPill.position.set(rx, y + 2);
    heartPill.addChild(
      new PIXI.Graphics()
        .lineStyle(1.1, dark ? 0xDFB870 : 0xDFB690, dark ? 0.52 : 0.68)
        .beginFill(dark ? 0x260A15 : 0xFFFBF6, dark ? 0.78 : 0.86)
        .drawRoundedRect(0, 0, heartPillW, heartPillH, heartPillH / 2)
        .endFill(),
    );
    hearts.position.set(heartPadL + 13, heartPillH / 2);
    heartLbl.anchor.set(0, 0.5);
    heartLbl.position.set(heartPadL + hearts.width + heartGap, heartPillH / 2);
    const maxLblW = heartPillW - (heartPadL + hearts.width + heartGap) - heartPadR + 4;
    if (heartLbl.width > maxLblW) heartLbl.scale.set(Math.max(0.6, maxLblW / heartLbl.width));
    heartPill.addChild(hearts, heartLbl);
    this._upperOverlay.addChild(heartPill);
    y += 46;

    // 2d. 轻盈磨砂香槟丝绒「专属特权卡」（单一通透玻璃卡，绝不套娃！）
    const perkH = 142;
    const perk = new PIXI.Container();
    perk.position.set(rx, y);
    perk.addChild(
      new PIXI.Graphics()
        .beginFill(dark ? 0x0A0206 : 0x5E2836, dark ? 0.35 : 0.12)
        .drawRoundedRect(0, 5, rw, perkH, 20)
        .endFill()
        .lineStyle(1.6, dark ? 0xDFB870 : 0xE2BA78, dark ? 0.82 : 0.94)
        .beginFill(dark ? 0x2B0C18 : 0xFFFDF9, dark ? 0.88 : 0.90)
        .drawRoundedRect(0, 0, rw, perkH, 20)
        .endFill(),
    );

    const starG = new PIXI.Graphics();
    drawDiamondStar(starG, 18, 24, 5.5, dark ? 0xF5D488 : 0xC87A19, 0.98);
    const skTitle = makeText(
      met ? `专属特权 · ${hero.skill.name}` : '专属特权 · 邂逅揭晓',
      17,
      dark ? 0xFFE4AA : 0x6E2735,
      true,
    );
    skTitle.anchor.set(0, 0.5);
    skTitle.position.set(32, 24);

    const stLabel = bond >= MAX_BOND ? `Lv.${bond} 满级` : bond > 0 ? `Lv.${bond}` : '待解锁';
    const stTxt = makeText(stLabel, 13, bond > 0 ? 0xFFFFFF : (dark ? 0xD2AEB8 : 0x7A686E), true);
    stTxt.anchor.set(0.5);
    const bw = Math.max(58, Math.round(stTxt.width + 18));
    const stBg = new PIXI.Graphics()
      .beginFill(bond >= MAX_BOND ? 0xD4881C : bond > 0 ? 0x2A9468 : (dark ? 0x4A1D2E : 0xEADAD4), 0.96)
      .drawRoundedRect(rw - bw - 12, 12, bw, 24, 12)
      .endFill();
    stTxt.position.set(rw - bw / 2 - 12, 24);
    if (skTitle.width > rw - bw - 48) skTitle.scale.set((rw - bw - 48) / skTitle.width);

    const curVal = formatHeroSkillValue(hero.skill, Math.max(1, bond));
    const maxVal = formatHeroSkillValue(hero.skill, MAX_BOND);
    const valStr = bond > 0
      ? (bond < MAX_BOND
        ? `当前 ${curVal}  →  下级 ${formatHeroSkillValue(hero.skill, bond + 1)}`
        : `当前 ${curVal}（满级巅峰）`)
      : `初始 ${curVal}  ·  满级 ${maxVal}`;
    const valTxt = makeText(valStr, 18, dark ? 0xFFD97D : COLORS.roseDeep, true);
    valTxt.anchor.set(0, 0.5);
    valTxt.position.set(14, 58);
    if (valTxt.width > rw - 28) valTxt.scale.set((rw - 28) / valTxt.width);

    const descTxt = makeText(hero.skill.desc, 15, dark ? 0xF0DDE2 : 0x5B4048, false);
    descTxt.style.wordWrap = true;
    descTxt.style.wordWrapWidth = rw - 28;
    descTxt.style.breakWords = true;
    descTxt.style.lineHeight = 22;
    descTxt.position.set(14, 80);

    perk.addChild(starG, skTitle, stBg, stTxt, valTxt, descTxt);
    this._upperOverlay.addChild(perk);
  }

  /** 下半屏深皇室酒红丝绒典藏柜 + 全游统一 2D 纤细香槟双金线 & 居中 ✦ 星芒 */
  private _buildCabinetBackdrop(cabinetTop: number): void {
    for (const c of this._cabinetBackdrop.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const cabH = H - cabinetTop + 36;

    const shadow = new PIXI.Graphics()
      .beginFill(0x0D0206, 0.34)
      .drawRoundedRect(0, cabinetTop - 6, W, cabH, 30)
      .endFill();
    const mask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(0, cabinetTop, W, cabH, 28)
      .endFill();
    const fallback = new PIXI.Sprite(verticalGradientTexture(0x4D1629, 0x2B0B17, 0x17050C, 96));
    fallback.position.set(0, cabinetTop);
    fallback.width = W;
    fallback.height = cabH;
    fallback.mask = mask;

    const velSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    velSp.mask = mask;
    const applyVel = (): void => {
      if (velSp.destroyed) return;
      const tex = gameTexture(HERO_UI_ASSETS.cabinetBg);
      if (!isTextureReady(tex)) return;
      velSp.texture = tex;
      velSp.position.set(0, cabinetTop);
      velSp.width = W;
      velSp.height = cabH;
    };
    applyVel();
    whenTextureReady(HERO_UI_ASSETS.cabinetBg, applyVel);

    // 全游统一纤细香槟双金线 + 居中 ✦ 星芒
    const trim = new PIXI.Graphics();
    trim.lineStyle(2.2, 0xDFB870, 0.96).drawRoundedRect(1, cabinetTop + 1, W - 2, cabH, 28);
    trim.lineStyle(1.0, 0xF7DFAA, 0.38).drawRoundedRect(9, cabinetTop + 9, W - 18, cabH - 12, 22);
    const starY = cabinetTop + 9;
    drawDiamondStar(trim, W / 2, starY, 6.5, 0xF5D488, 0.96);
    drawDiamondStar(trim, W / 2 - 20, starY, 3.6, 0xDFB870, 0.82);
    drawDiamondStar(trim, W / 2 + 20, starY, 3.6, 0xDFB870, 0.82);

    this._cabinetBackdrop.addChild(shadow, mask, fallback, velSp, trim);
  }

  /** 下半酒红丝绒柜内容：双切页胶囊 + 全幅韩漫 CG 剧情海报矩阵 + v16 立体送花大钮 */
  private _buildCabinetContent(hero: HeroDef, met: boolean, cabinetTop: number, bottom: number): void {
    for (const c of this._cabinetContent.removeChildren()) c.destroy({ children: true });
    this._stamps = [];
    this._investWrap = null;
    this._investEnabled = false;

    const W = Game.logicWidth;
    const save = GameState.save;
    const padX = 24;
    const fullW = W - padX * 2;

    // 1. 柜顶轻奢 2D 彩绘珐琅双切页标签（她看见的 / 她看不见的）+ 右侧典藏进度 / 暗面箴言
    const tabY = cabinetTop + 20;
    const tabH = 44;
    const tabW = 166;
    const hiddenNews = met && (
      hero.hiddenVideos.some((v) => isVideoUnlocked(save, v) && !save.watched.includes(v))
      || (!!hero.endingVideo && isVideoAdPending(save, hero.extraVideo))
    );
    const tabs: [HeroTab, string, boolean][] = [
      ['seen', '她看见的', false],
      ['hidden', '她看不见的', hiddenNews],
    ];
    tabs.forEach(([id, label, news], i) => {
      const on = this._tab === id;
      const t = new PIXI.Container();
      const tx = padX + i * (tabW + 12);
      t.position.set(tx + tabW / 2, tabY + tabH / 2);

      // 选中态轻柔外光晕 + @2x 彩绘珐琅金边标签（未选态用亮珍珠香槟色，深酒红底上也一眼清晰！）
      if (on) {
        t.addChild(
          new PIXI.Graphics()
            .beginFill(id === 'hidden' ? 0xD85CA8 : 0xFF8878, 0.24)
            .drawRoundedRect(-tabW / 2 - 3, -tabH / 2 - 3, tabW + 6, tabH + 6, (tabH + 6) / 2)
            .endFill(),
        );
      }
      const tabPath = on
        ? (id === 'hidden' ? LUXURY_TAB_ASSETS.plumActive : LUXURY_TAB_ASSETS.roseActive)
        : LUXURY_TAB_ASSETS.ivoryIdle;
      t.addChild(
        createNineSlice2x(
          { path: tabPath, pad2x: 4, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
          tabW,
          tabH,
          true,
        ),
      );

      const lbl = on
        ? makeDisplayText(label, 19, 0xFFFDF8, id === 'hidden' ? 0x4A0F36 : 0x7A1D2A, 3.0)
        : makeText(label, 19, 0x4E1F2D, true);
      lbl.anchor.set(0.5);
      lbl.position.set(0, -0.5);
      t.addChild(lbl);

      if (news && !on) {
        t.addChild(
          new PIXI.Graphics()
            .lineStyle(2, 0xFFFFFF, 1)
            .beginFill(0xFF3E4D, 1)
            .drawCircle(tabW / 2 - 12, -tabH / 2 + 8, 6.5)
            .endFill(),
        );
      }
      t.hitArea = new PIXI.Rectangle(-tabW / 2 - 2, -tabH / 2 - 4, tabW + 4, tabH + 8);
      t.eventMode = 'static';
      t.cursor = 'pointer';
      t.on('pointerdown', () => t.scale.set(0.95));
      const up = (): void => { t.scale.set(1); };
      t.on('pointerup', up);
      t.on('pointerupoutside', up);
      t.on('pointertap', () => {
        if (this._tab === id) return;
        if (id === 'hidden' && effectiveBond(save, hero.id) <= 0) {
          AudioManager.play('ui_deny');
          ToastManager.show(`${metCondition(hero)}，即可解锁「她看不见的」暗面档案`);
          return;
        }
        AudioManager.play('ui_click');
        this._tab = id;
        this.setDarkTheme(id === 'hidden');
        this.rebuild();
      });
      this._cabinetContent.addChild(t);
    });

    // 2. 构建剧情列表数据 & 右上角进度/暗面副标
    const seenItems: { vid: string; epTag: string; title: string; hint: string; gold?: boolean; isExtra?: boolean }[] =
      hero.bondVideos.map((vid, idx) => ({
        vid,
        epTag: `EP.0${idx + 1}`,
        title: bondTitle(hero, idx),
        hint: bondVideoCondition(hero, idx),
      }));
    if (hero.endingVideo) {
      seenItems.push({
        vid: hero.endingVideo,
        epTag: 'FINALE',
        title: '专属结局',
        hint: endingCondition(),
        gold: true,
      });
    } else {
      seenItems.push({
        vid: hero.extraVideo,
        epTag: 'SPECIAL',
        title: hero.extraTitle,
        hint: extraCondition(hero),
        gold: true,
        isExtra: true,
      });
    }

    const rightCapStr = this._tab === 'seen'
      ? `✦ 心动典藏 ${seenItems.filter((it) => isVideoUnlocked(save, it.vid)).length}/${seenItems.length}`
      : `— ${hero.darkSide} —`;
    const rightCap = makeText(rightCapStr, 17, 0xF6D996, true);
    rightCap.anchor.set(1, 0.5);
    rightCap.position.set(W - padX, tabY + tabH / 2);
    const maxCapW = W - padX * 2 - (tabW * 2 + 28);
    if (rightCap.width > maxCapW) rightCap.scale.set(maxCapW / rightCap.width);
    this._cabinetContent.addChild(rightCap);

    // 3. CG 典藏海报网格区域（预留底部送花按钮 + 9 男主轮播坞空间）
    const dockH = 74;
    const ctaH = 62;
    const gridTop = tabY + tabH + 12;
    const gridBottom = bottom - dockH - ctaH - 22;
    const gridH = Math.max(296, gridBottom - gridTop);

    if (this._tab === 'seen') {
      const gapX = 12;
      const gapY = 12;
      const cw = Math.floor((fullW - gapX * 2) / 3);
      const ch = Math.min(182, Math.floor((gridH - gapY) / 2));
      const rowW = cw * 3 + gapX * 2;
      const startX = Math.round((W - rowW) / 2);
      const startY = gridTop + Math.round((gridH - (ch * 2 + gapY)) / 2);

      seenItems.forEach((it, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const card = this._buildCgPosterCard({
          heroId: hero.id,
          vid: it.vid,
          fallbackIdx: idx,
          epTag: it.epTag,
          title: it.title,
          lockedHint: it.hint,
          width: cw,
          height: ch,
          gold: !!it.gold,
          isExtra: !!it.isExtra,
          vertical: false,
        });
        card.position.set(startX + col * (cw + gapX) + cw / 2, startY + row * (ch + gapY) + ch / 2);
        this._stamps.push(card);
        this._cabinetContent.addChild(card);
      });
    } else {
      // 「她看不见的」暗面档案：2~3 张 9:16 竖幅电影级韩漫 CG 海报并列陈列！
      const darkItems: { vid: string; tag: string; title: string; hint: string; isExtra: boolean }[] =
        hero.hiddenVideos.map((vid, idx) => ({
          vid,
          tag: idx === 0 ? '暗面 · I' : '暗面 · II',
          title: hero.hiddenTitles[idx],
          hint: hiddenVideoCondition(hero, idx),
          isExtra: false,
        }));
      if (hero.endingVideo) {
        darkItems.push({
          vid: hero.extraVideo,
          tag: '私藏番外',
          title: hero.extraTitle,
          hint: extraCondition(hero),
          isExtra: true,
        });
      }
      const count = darkItems.length;
      const gap = count === 3 ? 14 : 24;
      const cw = count === 3 ? Math.floor((fullW - gap * 2) / 3) : 264;
      const ch = Math.min(360, gridH - 8);
      const totalW = cw * count + gap * (count - 1);
      const startX = Math.round((W - totalW) / 2);
      const startY = gridTop + Math.round((gridH - ch) / 2);

      darkItems.forEach((it, idx) => {
        const card = this._buildCgPosterCard({
          heroId: hero.id,
          vid: it.vid,
          fallbackIdx: idx,
          epTag: it.tag,
          title: it.title,
          lockedHint: it.hint,
          width: cw,
          height: ch,
          gold: it.isExtra,
          isExtra: it.isExtra,
          vertical: true,
        });
        card.position.set(startX + idx * (cw + gap) + cw / 2, startY + ch / 2);
        this._cabinetContent.addChild(card);
      });
    }

    // 4. 送花升羁绊主操作条（紧位于 9 男主轮播坞正上方）
    const ctaCenterY = bottom - dockH - ctaH / 2 - 12;
    this._layoutInvest(hero, met, ctaCenterY, fullW, ctaH);
  }

  /** 构建全幅韩漫 CG 剧情海报卡（已解锁直出实景 CG + 柔酒红暗角 + 20px 剧名；未解锁高雅酒红绒锁态零剧透） */
  private _buildCgPosterCard(opts: {
    heroId: HeroId;
    vid: string;
    fallbackIdx: number;
    epTag: string;
    title: string;
    lockedHint: string;
    width: number;
    height: number;
    gold: boolean;
    isExtra: boolean;
    vertical: boolean;
  }): PIXI.Container {
    const save = GameState.save;
    const { width: cw, height: ch, vid, epTag, title, lockedHint, gold, isExtra, vertical } = opts;
    const open = isVideoUnlocked(save, vid);
    const pendingAd = isExtra && isVideoAdPending(save, vid);
    const seen = save.watched.includes(vid);
    const playable = open || pendingAd;
    const fresh = (open && !seen) || pendingAd;

    const card = new PIXI.Container();
    const ox = -cw / 2;
    const oy = -ch / 2;

    // 轻柔投影
    card.addChild(
      new PIXI.Graphics()
        .beginFill(0x0B0205, playable ? 0.42 : 0.28)
        .drawRoundedRect(ox + 1, oy + 5, cw - 2, ch, 16)
        .endFill(),
    );

    if (playable) {
      // 全幅韩漫 CG 封面图 + 顶部对齐聚焦人物脸部 + 底部平滑酒红暗角
      const mask = new PIXI.Graphics().beginFill(0xFFFFFF, 1).drawRoundedRect(ox, oy, cw, ch, 16).endFill();
      const base = new PIXI.Graphics().beginFill(0x361120, 1).drawRoundedRect(ox, oy, cw, ch, 16).endFill();
      const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      sp.mask = mask;
      const thumbPath = heroVideoThumbPath(opts.heroId, vid, opts.fallbackIdx);
      const fitThumb = (): void => {
        if (sp.destroyed) return;
        const tex = gameTexture(thumbPath);
        if (!isTextureReady(tex)) return;
        sp.texture = tex;
        const fit = fitCover(tex.width, tex.height, cw, ch);
        // 人物 CG 双人眉眼多位于画面 20%~55%，取 0.52 居中微偏上保证双主角人脸均稳居标题上方
        applyFit(sp, { ...fit, x: ox + fit.x, y: oy + Math.min(0, fit.y * (vertical ? 0.24 : 0.52)) });
      };
      if (isTextureReady(gameTexture(thumbPath))) fitThumb();
      else whenTextureReady(thumbPath, fitThumb);

      const scrim = new PIXI.Sprite(getWinePhotoScrim());
      scrim.width = cw;
      scrim.height = Math.round(ch * (vertical ? 0.48 : 0.64));
      scrim.position.set(ox, oy + ch - scrim.height);
      scrim.mask = mask;

      const rimCol = fresh ? 0xFFB090 : gold ? 0xF5D27A : 0xDFB870;
      const rim = new PIXI.Graphics()
        .lineStyle(fresh ? 2.4 : 1.6, rimCol, 0.96)
        .drawRoundedRect(ox, oy, cw, ch, 16);
      card.addChild(base, mask, sp, scrim, rim);

      // 左上集数微章
      const epTxt = makeText(epTag, 12, 0xFFE8B0, true);
      const epW = Math.max(54, Math.round(epTxt.width + 16));
      const epBg = new PIXI.Graphics()
        .lineStyle(1, 0xDFB870, 0.72)
        .beginFill(0x1E0812, 0.80)
        .drawRoundedRect(ox + 8, oy + 8, epW, 22, 11)
        .endFill();
      epTxt.anchor.set(0.5);
      epTxt.position.set(ox + 8 + epW / 2, oy + 19);
      card.addChild(epBg, epTxt);

      // 右上红点（未看）或金勾（已看）
      if (fresh) {
        card.addChild(
          new PIXI.Graphics()
            .lineStyle(1.6, 0xFFFFFF, 1)
            .beginFill(0xFF3E4D, 1)
            .drawCircle(ox + cw - 15, oy + 16, 6)
            .endFill(),
        );
      } else {
        const chkBg = new PIXI.Graphics()
          .lineStyle(1.2, 0xF5D488, 0.85)
          .beginFill(0x2B0C18, 0.82)
          .drawCircle(ox + cw - 17, oy + 18, 11)
          .endFill();
        const chk = makeText('✓', 13, 0xF5D488, true);
        chk.anchor.set(0.5);
        chk.position.set(ox + cw - 17, oy + 18);
        card.addChild(chkBg, chk);
      }

      // 底部高对比象牙剧名 + 轻盈播放引导
      const tNode = makeText(title, vertical ? 22 : 20, 0xFFFDF8, true);
      tNode.style.dropShadow = true;
      tNode.style.dropShadowColor = 0x16040B;
      tNode.style.dropShadowBlur = 4;
      tNode.style.dropShadowDistance = 1.5;
      tNode.anchor.set(0.5, 1);
      tNode.position.set(0, oy + ch - (vertical ? 36 : 30));
      if (tNode.width > cw - 20) tNode.scale.set((cw - 20) / tNode.width);

      const actStr = pendingAd ? '▶ 免单解锁' : fresh ? '▶ 点击欣赏' : '✦ 点击重温';
      const actNode = makeText(actStr, 13, fresh ? 0xFFB8A6 : 0xF4D590, true);
      actNode.anchor.set(0.5, 1);
      actNode.position.set(0, oy + ch - 10);
      card.addChild(tNode, actNode);
    } else {
      // 未解锁：深酒红丝绒磨砂卡面 + 细金内框 + 鎏金锁章（零未来剧情 CG 剧透！）
      const lockBg = new PIXI.Graphics()
        .lineStyle(1.4, 0xDFB870, 0.42)
        .beginFill(0x2A0D19, 0.90)
        .drawRoundedRect(ox, oy, cw, ch, 16)
        .endFill()
        .lineStyle(0.9, 0xF5D488, 0.18)
        .drawRoundedRect(ox + 6, oy + 6, cw - 12, ch - 12, 12);
      drawDiamondStar(lockBg, ox + cw - 16, oy + 16, 4, 0xDFB870, 0.52);
      card.addChild(lockBg);

      const epTxt = makeText(epTag, 12, 0xB98D9B, true);
      epTxt.position.set(ox + 12, oy + 10);
      card.addChild(epTxt);

      const lockIco = makeStickerSprite(ICONS.lock, vertical ? 44 : 34, vertical ? 44 : 34, true);
      lockIco.position.set(0, oy + Math.round(ch * (vertical ? 0.38 : 0.36)));

      const tNode = makeText(title, vertical ? 21 : 19, 0xF0DCE2, true);
      tNode.anchor.set(0.5);
      tNode.position.set(0, oy + Math.round(ch * (vertical ? 0.58 : 0.62)));
      if (tNode.width > cw - 22) tNode.scale.set((cw - 22) / tNode.width);

      const hintNode = makeText(shortUnlockTag(lockedHint), vertical ? 15 : 14, 0xDFB870, true);
      hintNode.anchor.set(0.5);
      hintNode.position.set(0, oy + Math.round(ch * (vertical ? 0.72 : 0.83)));
      if (hintNode.width > cw - 20) hintNode.scale.set((cw - 20) / hintNode.width);

      card.addChild(lockIco, tNode, hintNode);
    }

    card.hitArea = new PIXI.Rectangle(ox, oy, cw, ch);
    card.eventMode = 'static';
    card.cursor = 'pointer';
    card.on('pointerdown', () => {
      TweenManager.cancelTarget(card.scale);
      card.scale.set(0.96);
    });
    const up = (): void => {
      TweenManager.to({ target: card.scale, props: { x: 1, y: 1 }, duration: 0.14, ease: Ease.easeOutBack });
    };
    card.on('pointerup', up);
    card.on('pointerupoutside', up);
    card.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      if (!playable) {
        AudioManager.play('ui_deny');
        ToastManager.show(lockedHint);
        return;
      }
      AudioManager.play('ui_click');
      void playStory(vid).then(() => this.rebuild());
    });
    return card;
  }

  /** 送花升羁绊主操作栏（v16 立体珊瑚金大钮 或 深酒红香槟金状态铭牌） */
  private _layoutInvest(hero: HeroDef, met: boolean, centerY: number, fullW: number, btnH: number): void {
    const W = Game.logicWidth;
    const save = GameState.save;
    const bond = effectiveBond(save, hero.id);
    const block = met ? bondBlockReason(save, hero.id) : metCondition(hero);
    const bw = Math.min(584, fullW);

    if (hero.shop && !block) {
      const rosesNeed = bondRoseCost(hero.id, bond);
      const cashFallback = bondUpgradeCost(hero.id, bond);
      const next = BOND_LEVELS[bond];
      const hasRoses = save.roses >= rosesNeed;
      const enabled = canAffordBond(save, hero.id);
      this._investEnabled = enabled;

      const wrap = new PIXI.Container();
      wrap.position.set(W / 2, centerY);

      const skinPath = !enabled
        ? UI_SLICES.btnMdDisabled
        : hasRoses
          ? UI_SLICES.v16BtnCtaAmber
          : UI_SLICES.v16BtnCtaGold;
      const spec = !enabled
        ? { path: skinPath, pad2x: 16, left2x: 102, top2x: 70, right2x: 102, bottom2x: 70 }
        : { path: skinPath, pad2x: 8, left2x: 92, top2x: 42, right2x: 92, bottom2x: 42 };
      wrap.addChild(createNineSlice2x(spec, bw, btnH, true));

      const roseIco = makeStickerSprite(ICONS.currencyRose, 34, 34, true);
      const mainStr = hasRoses
        ? `送出 ${rosesNeed} 朵心动玫瑰 · 升至「${next.stage}」`
        : `玫瑰 ${save.roses}/${rosesNeed}（或 ¥${formatMoney(cashFallback)} 升至${next.stage}）`;
      const lbl = enabled
        ? makeDisplayText(mainStr, 21, 0xFFFFFF, hasRoses ? 0x7E2228 : 0x7A480B, 3.2)
        : makeText(mainStr, 19, 0x7A6F68, true);
      lbl.anchor.set(0, 0.5);
      const maxLblW = bw - 82;
      if (lbl.width > maxLblW) lbl.scale.set(maxLblW / lbl.width);
      const totalSpan = 36 + 8 + lbl.width;
      roseIco.position.set(-totalSpan / 2 + 18, -1);
      lbl.position.set(-totalSpan / 2 + 44, -1);
      wrap.addChild(roseIco, lbl);

      wrap.hitArea = new PIXI.Rectangle(-bw / 2, -btnH / 2, bw, btnH);
      wrap.eventMode = 'static';
      wrap.cursor = enabled ? 'pointer' : 'default';
      wrap.on('pointerdown', () => {
        if (!enabled) return;
        TweenManager.cancelTarget(wrap.scale);
        wrap.scale.set(0.96);
      });
      const up = (): void => {
        TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.14, ease: Ease.easeOutBack });
      };
      wrap.on('pointerup', up);
      wrap.on('pointerupoutside', up);
      wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        if (!enabled) {
          AudioManager.play('ui_deny');
          ToastManager.show('玫瑰与现金还不够，完成任务、微聊或外勤可获取玫瑰！');
          return;
        }
        this._invest(hero);
      });

      this._investWrap = wrap;
      this._cabinetContent.addChild(wrap);
      return;
    }

    const isMaxed = bond >= MAX_BOND;
    const statusH = 52;
    const pill = new PIXI.Graphics()
      .lineStyle(1.4, isMaxed ? 0xF5D488 : 0xDFB870, isMaxed ? 0.92 : 0.55)
      .beginFill(isMaxed ? 0x4E1B2B : 0x290C17, 0.88)
      .drawRoundedRect((W - bw) / 2, centerY - statusH / 2, bw, statusH, statusH / 2)
      .endFill();
    drawDiamondStar(pill, (W - bw) / 2 + 24, centerY, 5, 0xF5D488, 0.92);
    drawDiamondStar(pill, (W + bw) / 2 - 24, centerY, 5, 0xF5D488, 0.92);

    const statusStr = isMaxed ? '✦ 心动羁绊已满级 · 专属特权全开' : `✦ ${block ?? '随主线剧情推进'}`;
    const txt = makeText(statusStr, 19, isMaxed ? 0xFFE5A3 : 0xEED7DD, true);
    txt.anchor.set(0.5);
    txt.position.set(W / 2, centerY);
    if (txt.width > bw - 72) txt.scale.set((bw - 72) / txt.width);
    this._cabinetContent.addChild(pill, txt);
  }

  /** 底部无缝融入酒红丝绒柜的 9 男主肖像轮播坞（未结识全程高级灰剪影 + 问号、零红点） */
  private _layoutAvatars(bottom: number): void {
    for (const c of this._avatars.removeChildren()) c.destroy({ children: true });
    this._dots.clear();
    const W = Game.logicWidth;
    const save = GameState.save;
    const n = HEROES.length;
    const dockH = 74;
    const dockY = bottom - dockH;

    // 底部深酒红玻璃底带 + 细香槟金顶缘线
    const dockBg = new PIXI.Graphics()
      .beginFill(0x13040A, 0.68)
      .drawRect(0, dockY, W, dockH + 40)
      .endFill()
      .lineStyle(1.2, 0xDFB870, 0.45)
      .moveTo(20, dockY)
      .lineTo(W - 20, dockY);
    this._avatars.addChild(dockBg);

    const gap = Math.floor((W - 36 - n * AVATAR) / Math.max(1, n - 1));
    const total = n * AVATAR + (n - 1) * gap;
    let x = (W - total) / 2 + AVATAR / 2;
    const y = dockY + dockH / 2 + 2;
    const current = HEROES.findIndex((h) => h.id === this._id);

    HEROES.forEach((hero, i) => {
      const selected = hero.id === this._id;
      const hMet = effectiveBond(save, hero.id) > 0;
      const slot = new PIXI.Container();
      slot.position.set(x, y);

      if (selected) {
        const halo = makeStickerSprite(UI_SLICES.navActiveHalo, AVATAR + 22, AVATAR + 22, true);
        slot.addChild(halo);
      }

      const r = AVATAR / 2;
      const ring = new PIXI.Graphics();
      ring.lineStyle(
        selected ? 3.2 : 1.8,
        selected ? 0xFFE09E : hMet ? 0xDFB870 : 0x7A5764,
        selected ? 1 : 0.85,
      );
      ring.beginFill(hMet ? 0x2C0E1B : 0x321824).drawCircle(0, 0, r).endFill();

      const face = new PIXI.Sprite();
      const mask = new PIXI.Graphics().beginFill(0xffffff).drawCircle(0, 0, r - 2.2).endFill();
      face.mask = mask;

      if (hMet) {
        face.anchor.set(0.5);
        showFigure(face, heroPortraitPath(hero.id), AVATAR - 4, AVATAR - 4);
        slot.addChild(ring, face, mask);
      } else {
        // 未结识男主：透明立绘上半身裁剪 + 真剪影 + 优雅香槟问号
        const figPath = heroFigurePath(hero.id);
        const fitSil = (): void => {
          if (face.destroyed) return;
          const tex = gameTexture(figPath);
          if (!isTextureReady(tex)) return;
          face.texture = tex;
          applySilhouette(face, 'cool');
          const sc = ((AVATAR - 4) * 2.55) / tex.height;
          face.scale.set(sc);
          face.anchor.set(0.5, 0);
          face.position.set(0, -r + 4);
        };
        if (isTextureReady(gameTexture(figPath))) fitSil();
        else whenTextureReady(figPath, fitSil);

        const q = makeText('?', 22, 0xF4DCAC, true);
        q.style.dropShadow = true;
        q.style.dropShadowColor = 0x1A060E;
        q.style.dropShadowAlpha = 0.72;
        q.style.dropShadowBlur = 2;
        q.style.dropShadowDistance = 1;
        q.anchor.set(0.5);
        q.position.set(0, 1);
        slot.addChild(ring, face, mask, q);
      }

      if (selected) slot.scale.set(1.08);

      const dot = new PIXI.Graphics()
        .lineStyle(1.8, 0xFFFFFF, 1)
        .beginFill(0xFF3E4D, 1)
        .drawCircle(0, 0, 6)
        .endFill();
      dot.position.set(r - 4, -r + 5);
      dot.visible = hMet && heroHasNews(hero);
      slot.addChild(dot);
      this._dots.set(hero.id, dot);

      slot.eventMode = 'static';
      slot.cursor = 'pointer';
      slot.hitArea = new PIXI.Circle(0, 0, r + 5);
      slot.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        if (hero.id === this._id) return;
        AudioManager.play('ui_click');
        this._switchTo(hero.id, i > current ? 1 : -1);
      });
      this._avatars.addChild(slot);
      x += AVATAR + gap;
    });
  }

  private _invest(hero: HeroDef): void {
    if (!GameState.investBond(hero.id)) {
      ToastManager.show(bondBlockReason(GameState.save, hero.id) ?? '玫瑰与现金暂不足，做主线任务或回复微聊可领玫瑰！');
      return;
    }
    const bond = effectiveBond(GameState.save, hero.id);
    AudioManager.play('bond_up');
    const stage = BOND_LEVELS[bond - 1]?.stage ?? `Lv.${bond}`;
    ToastManager.show(`✦ 与${hero.name}升至「${stage}」！新剧情已解锁`, 'success');
    this._tab = 'seen';
    this.setDarkTheme(false);
    this.rebuild();
    const stamp = this._stamps[bond - 1];
    if (!stamp) return;
    stamp.scale.set(1.08);
    TweenManager.to({ target: stamp.scale, props: { x: 1, y: 1 }, duration: 0.32, ease: Ease.easeOutBack });
  }
}
