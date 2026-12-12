/**
 * 主界面（v8 A+B 融合全量重构版 —— 三段式一体化珠光舱 + 阳光动态经营舞台）：
 * 1. 顶部一体化珠光象牙金状态舱 (`v8_top_header_dock`)：左侧苏晚阳光微笑圆章头像 + 26px 粗体女王头衔 + 珊瑚金身价进度舱 + 右侧双层玫瑰/现金槽 + 底部垂挂鎏金章节牌 (`v8_top_chapter_tab`)；
 * 2. 中央 62% 纯净阳光精品经营舞台 (`LivingStage`)：100% 还原原设苏晚动态 3/4 营业姿态 + SimplePlane 呼吸/发丝微风 + 自然眨眼与点触笑眼 + 漫画点单气泡签 (`v8_bubble_speech`) + 飞向钱包的抛物线金币；
 * 3. 底部双层一体化经营操控台 (`v8_bottom_console_tray`)：上层左侧 426×92 宽幅主线目标卡 + 右侧 266×92 饱满果冻珊瑚金『手艺升级』大按钮（右上角内嵌 ×1/×10/质变 档位签，缺钱时保持暖杏珠光且点击直接手工制作产金，绝不死灰）；下层 5 枚大号糖果珐琅导航栏（产业 / 伙伴 / 店员 / 剧场 / 衣橱）。
 */
import * as PIXI from 'pixi.js';
import {
  ICONS,
  ORDER_BUBBLE_ICONS,
  UI_SLICES,
  outfitFigurePath,
  recipeIconPath,
} from '@/data/art';
import { BALANCE } from '@/data/balance';
import { CHAPTERS, HEROES, heroById, type ChapterDef, type HeroId } from '@/data/story';
import { STREET_EVENTS, type StreetEventDef } from '@/data/streetEvents';
import { OUTFITS, queenTitleFor, type AreaDef, type OutfitDef } from '@/data/world';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import type { Scene } from '@/core/SceneManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TUTORIAL_DONE } from '@/managers/SaveManager';
import { TutorialManager } from '@/managers/TutorialManager';
import {
  MatrixCrossPromoService,
  type MatrixCrossPromoRule,
} from '@/services/MatrixCrossPromoService';
import { playChapterFlow, playStory, playStorySequence } from '@/services/StoryService';
import { computeOffline } from '@/sim/actions';
import { resolveSkillBuyCount, skillUpgradeCostN } from '@/sim/economy';
import { getMissionOrFallback, hasCompletedDispatch, recommendDispatchTeam } from '@/sim/dispatchSim';
import { FEATURE_UNLOCK_META, getSideRailUnlockPhase, isFeatureUnlocked, type FeatureId } from '@/sim/featureUnlocks';
import { formatClock, formatExactMoney, formatMoney } from '@/sim/format';
import { matrixProgressStage } from '@/sim/matrixRules';
import { resolveRecipe } from '@/sim/recipeSim';
import { canClaimCheckinToday, dailyClaimableCount, nextOnlineMilestoneStatus } from '@/sim/retentionSim';
import type { BuyMode } from '@/sim/save';
import { hasProfitablePosition } from '@/sim/stockSim';
import { currentChapter, nextGoal, pendingBattleChapter, unlikedMomentCount, unreadChatCount } from '@/sim/unlocks';
import { Button } from '@/ui/Button';
import { isDialogOpen, showDialog } from '@/ui/Dialog';
import { drawDiamondStar, drawEditorialIcon } from '@/ui/EditorialIcons';
import { JEWEL } from '@/ui/PopupModal';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  COLORS,
  createNineSlice2x,
  drawCreamCard,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import { gameTexture, isTextureReady } from '@/utils/assets';
import { BoosterModal } from './home/BoosterModal';
import { BusinessBattleModal } from './home/BusinessBattleModal';
import { CheckinModal } from './home/CheckinModal';
import { CrossPromoModal } from './home/CrossPromoModal';
import { DailyTaskModal } from './home/DailyTaskModal';
import { DecisionModal } from './home/DecisionModal';
import { DispatchSheet } from './home/DispatchSheet';
import { FortuneRushModal } from './home/FortuneRushModal';
import { HeroPage } from './home/HeroPage';
import { heroHasNews } from './home/heroInfo';
import { LivingStage } from './home/LivingStage';
import { OfflineModal } from './home/OfflineModal';
import { OnlineRewardModal } from './home/OnlineRewardModal';
import { OutfitSheet } from './home/OutfitSheet';
import { PhoneSheet } from './home/PhoneSheet';
import { QueenPalaceModal } from './home/QueenPalaceModal';
import { RecipeLabSheet } from './home/RecipeLabSheet';
import { ShopMap } from './home/ShopMap';
import { SpinWheelModal } from './home/SpinWheelModal';
import { StaffPickerModal } from './home/StaffPickerModal';
import { StaffSheet, staffHasAffordable } from './home/StaffSheet';
import { StockMarketSheet } from './home/StockMarketSheet';
import { StorySheet } from './home/StorySheet';

const OFFLINE_MIN_SEC = 60;
const CONSOLE_H = 246;
const MAX_VISIBLE_ORDERS = 2;
const BUY_MODE_CYCLE: readonly [BuyMode, string][] = [
  ['1', '×1'],
  ['10', '×10'],
  ['next', '质变'],
];

interface OrderBubble {
  node: PIXI.Container;
  slot: number;
  baseY: number;
  phase: number;
}

interface NavTabEntry {
  wrap: PIXI.Container;
  activeBg: PIXI.Sprite;
  iconWrap: PIXI.Container;
  icon: PIXI.Sprite;
  label: PIXI.Text;
  dot: PIXI.Graphics;
  lockBadge: PIXI.Container;
  featureId: FeatureId | null;
  key: string;
}

export class HomeScene implements Scene {
  readonly name = 'home';
  readonly container = new PIXI.Container();

  private readonly _bgFill = new PIXI.Graphics();
  private readonly _stageMask = new PIXI.Graphics();
  private readonly _livingStage: LivingStage;
  private readonly _feverAura = new PIXI.Graphics();
  private readonly _ordersLayer = new PIXI.Container();
  private readonly _eventPinLayer = new PIXI.Container();
  private readonly _floatLayer = new PIXI.Container();

  // 1. 顶部一体化珠光象牙金状态舱
  private readonly _topDock = new PIXI.Container();
  private readonly _topDockSkin: PIXI.Sprite;
  private readonly _avatarMask = new PIXI.Graphics();
  private readonly _avatarSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
  private readonly _avatarHit = new PIXI.Graphics();
  private readonly _titleTxt = makeText('', 25, COLORS.ink, true);

  private readonly _wealthBarBg = new PIXI.Graphics();
  private readonly _wealthBarFill = new PIXI.Graphics();
  private readonly _wealthBarMask = new PIXI.Graphics();
  private readonly _wealthTxt = makeDisplayText('', 19, 0xFFFFFF, 0x8F3A22, 3.6);

  private readonly _roseSlot = new PIXI.Container();
  private readonly _cashSlot = new PIXI.Container();
  private readonly _rosesTxt = makeNumText('0', 21, 0xFFFDF4);
  private readonly _moneyTxt = makeNumText('0', 20, 0xFFFDF4);

  // 左右侧栏浅灰半透明柔光底托（让悬浮 3D 图标与文字在明亮背景上极度醒目）
  private readonly _leftRailDock = new PIXI.Graphics();
  private readonly _rightRailDock = new PIXI.Graphics();

  // 顶栏下方：双产速彩绘镶钻铭牌（点赚 / 秒赚）+ 垂挂鎏金章节牌
  private readonly _rateStrip = new PIXI.Container();
  private readonly _tapRateTxt = makeText('点赚 +¥5/次', 17, 0x5B2D0C, true);
  private readonly _secRateTxt = makeDisplayText('秒赚 +¥0/秒', 17, 0xFFF7D6, 0x0D1F4D, 2.8);
  private readonly _chapterTab = new PIXI.Container();
  private readonly _chapterSkin: PIXI.Sprite;
  private readonly _chapterTxt = makeText('', 19, 0x5B3B1D, true);
  private _battleBtn: Button | null = null;

  // 左侧留存与成长列（7天签到 / 在线领奖 / 每日活跃 / 女王殿堂 / 微聊）
  private readonly _leftRail = new PIXI.Container();
  private _checkinBtn: PIXI.Container | null = null;
  private _onlineBtn: PIXI.Container | null = null;
  private _dailyBtn: PIXI.Container | null = null;
  private _palaceBtn: PIXI.Container | null = null;
  private readonly _checkinDot = new PIXI.Graphics();
  private readonly _onlineDot = new PIXI.Graphics();
  private readonly _onlineSubTxt = makeDisplayText('05:00', 14, 0xFFE57F, 0x0E1B3A, 2.8);
  private readonly _dailyBadge = new PIXI.Container();

  // 右侧黄金 IAA 变现 4 连柱（财神×10 / 收益转盘 / 连点器 / 自动营业）+ 远端互推矩阵入口（按规则动态显隐）
  private readonly _rightIaaRail = new PIXI.Container();
  private _rush10Btn: PIXI.Container | null = null;
  private _wheelBtn: PIXI.Container | null = null;
  private _multiTapBtn: PIXI.Container | null = null;
  private _autoTapBtn: PIXI.Container | null = null;
  private _crossPromoBtn: PIXI.Container | null = null;
  private readonly _crossPromoTitleTxt = makeDisplayText('同厂新作', 18, 0xFFFFFF, 0x3D1F0D, 4.2);
  private readonly _crossPromoSubTxt = makeDisplayText('免下载', 14, 0xFFE57F, 0x4A1022, 2.8);
  private readonly _crossPromoBadgeTxt = makeText('荐', 13, 0x4A1022, true);
  private _activeMatrixRule: MatrixCrossPromoRule | null = null;
  private _entered = false;
  private readonly _rush10SubTxt = makeDisplayText('十倍领', 14, 0xFFF275, 0x5A0A0A, 2.8);
  private readonly _wheelSubTxt = makeDisplayText('2~10倍', 14, 0xFFE57F, 0x2A0954, 2.8);
  private readonly _multiTapSubTxt = makeDisplayText('×4暴增', 14, 0xE6C2FF, 0x2A0954, 2.8);
  private readonly _autoTapSubTxt = makeDisplayText('免费开', 14, 0x7CFFCB, 0x083625, 2.8);

  // 开发态极简 GM 胶囊（仅开发模式可见）
  private readonly _devGmPill = new PIXI.Container();
  private readonly _quickDrawer = new PIXI.Container();
  private readonly _stageCenterAnchor = new PIXI.Graphics();
  private readonly _quickPhonePill = new PIXI.Container();
  private readonly _phoneBadge = new PIXI.Container();

  // 底部操控台正上方：水平宝石经营扩展带（研发 / 外勤 / 操盘）
  private readonly _sideHubLayer = new PIXI.Container();
  private _labBtn: PIXI.Container | null = null;
  private _stockBtn: PIXI.Container | null = null;
  private _dispatchBtn: PIXI.Container | null = null;
  private readonly _labBadge = new PIXI.Container();
  private readonly _stockDot = new PIXI.Graphics();
  private readonly _dispatchDot = new PIXI.Graphics();
  private _eventBaseY = 300;
  private _drawerOpen = false;

  // 3. 底部双层一体化操控台
  private readonly _bottomConsole = new PIXI.Container();
  private readonly _safeBottomFill = new PIXI.Graphics();
  private readonly _consoleTraySprite: PIXI.Sprite;
  private readonly _feverBadge = new PIXI.Container();
  private readonly _feverBadgeBg = new PIXI.Graphics();
  private readonly _feverLabel = makeText('', 17, COLORS.roseDeep, true);

  // 上层左：宽幅主线目标卡 (426×92)
  private readonly _questCard = new PIXI.Container();
  private readonly _questSkin: PIXI.Sprite;
  private readonly _questIconWrap = new PIXI.Container();
  private readonly _questTitle = makeText('', 21, COLORS.ink, true);
  private readonly _questBar = new ProgressBar(312, 24, 0xF07B62, 0xEADBC5, 0.98);
  private readonly _questProgTxt = makeDisplayText('', 15, 0xFFFFFF, 0x7A3A24, 3.2);
  private _questDoneState: boolean | null = null;

  // 上层右：彩绘高光立体皇家金主升级大按钮 (268×92) + 斜向扫光 + 长按连续升级
  private readonly _ctaWrap = new PIXI.Container();
  private readonly _ctaGoldSkin: PIXI.Container;
  private readonly _ctaAmberSkin: PIXI.Container;
  private readonly _ctaShimmerMask = new PIXI.Graphics();
  private readonly _ctaShimmerBeam = new PIXI.Graphics();
  private readonly _ctaMainTxt = makeDisplayText('手艺升级', 26, 0xFFFFFF, 0x6B2E00, 4.4);
  private readonly _ctaSubTxt = makeDisplayText('Lv.1 · ¥50', 17, 0xFFF8CF, 0x6B2E00, 3.2);
  private readonly _ctaHoldHint = makeDisplayText('长按连续升级', 12, 0xFFF0C4, 0x5A2A0A, 2.2);
  private readonly _buyModePill = new PIXI.Container();
  private readonly _buyModePillBg = new PIXI.Container();
  private readonly _buyModeTxt = makeText('×1', 15, 0x5B3414, true);
  private _ctaAffordable: boolean | null = null;
  private _ctaHolding = false;
  private _ctaHoldElapsed = 0;
  private _ctaHoldTick = 0;
  private _ctaDidRepeat = false;
  private _ctaLastGlobal = new PIXI.Point(580, 1140);
  private _ctaShimmerPhase = 0;

  // 下层：5 栏大图标精品导航
  private readonly _navLayer = new PIXI.Container();
  private readonly _navTabs: NavTabEntry[] = [];

  // 二级页面面板
  private readonly _recipeLabSheet = new RecipeLabSheet();
  private readonly _dispatchSheet = new DispatchSheet();
  private readonly _stockSheet = new StockMarketSheet();
  private readonly _shopSheet = new ShopMap(
    (shopId) => {
      if (shopId) this._recipeLabSheet.openForShop(shopId);
      else this._recipeLabSheet.open();
    },
    () => this._staffSheet.open(),
  );
  private readonly _phoneSheet = new PhoneSheet();
  private readonly _heroPage = new HeroPage((heroId) => this._phoneSheet.openForHero(heroId));
  private readonly _storySheet = new StorySheet();
  private readonly _outfitSheet = new OutfitSheet();
  private readonly _staffSheet = new StaffSheet(() => this._dispatchSheet.open());

  // P0 商业 IAA 与留存弹窗
  private readonly _fortuneRushModal = new FortuneRushModal((_amt, isTen) => {
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    if (isTen) this._pulseWalletSlot();
    this._refreshHud();
  });
  private readonly _spinWheelModal = new SpinWheelModal(() => {
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    this._refreshHud();
  });
  private readonly _boosterModal = new BoosterModal(() => {
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    this._refreshHud();
  });
  private readonly _checkinModal = new CheckinModal(() => {
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    this._refreshHud();
  });
  private readonly _onlineModal = new OnlineRewardModal(() => {
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    this._refreshHud();
  });
  private readonly _dailyModal = new DailyTaskModal(() => {
    this._livingStage.triggerJoyReaction(undefined, this._walletGlobalPos(), 10, true);
    this._refreshHud();
  });
  private readonly _palaceModal = new QueenPalaceModal(() => {
    this._refreshHud();
  });
  private readonly _crossPromoModal = new CrossPromoModal();

  private _orders: OrderBubble[] = [];
  private _orderTimer = 1.1;
  private _eventTimer = 26;
  private _pendingEvent: StreetEventDef | null = null;
  private _animTime = 0;
  private _consoleTopY = 1088;
  private _topDockY = 24;
  private _tickerBound = false;
  private _hudTimer = 0;
  private _moneyTextTimer = 0;
  private _busy = false;
  /** 顶栏丝滑滚动余额（平滑追赶真实余额，10Hz 更新文本避免真机每帧 getImageData+texImage2D） */
  private _displayMoney = 0;
  private _lastWealthFillW = -1;
  private _lastFeverText = '';
  private readonly _badgeCounts = new WeakMap<PIXI.Container, number>();

  constructor() {
    this._livingStage = new LivingStage((e) => this._onTap(e));
    this._livingStage.setCoinArriveCallback(() => this._pulseWalletSlot());

    this._topDockSkin = makeStickerSprite(UI_SLICES.v8TopHeaderDock, 746, 138, false);
    this._chapterSkin = makeStickerSprite(UI_SLICES.v8TopChapterTab, 380, 60, true);
    this._consoleTraySprite = makeStickerSprite(UI_SLICES.v8BottomConsoleTray, 750, 258, false);
    this._questSkin = makeStickerSprite(UI_SLICES.v8QuestWellCard, 442, 108, false);
    this._ctaGoldSkin = createNineSlice2x(
      { path: UI_SLICES.v16BtnCtaGold, pad2x: 0, left2x: 56, top2x: 36, right2x: 56, bottom2x: 36 },
      268, 92, true,
    );
    this._ctaAmberSkin = createNineSlice2x(
      { path: UI_SLICES.v16BtnCtaAmber, pad2x: 0, left2x: 56, top2x: 36, right2x: 56, bottom2x: 36 },
      268, 92, true,
    );

    this._buildTopHeader();
    this._buildQuickPills();
    this._buildSideHub();
    this._buildBottomConsole();

    this._stageCenterAnchor.beginFill(0xFFFFFF, 0.001).drawRoundedRect(-130, -130, 260, 260, 32).endFill();
    this._stageCenterAnchor.eventMode = 'none';

    this._livingStage.mask = this._stageMask;

    this.container.addChild(
      this._bgFill,
      this._livingStage,
      this._stageMask,
      this._stageCenterAnchor,
      this._feverAura,
      this._ordersLayer,
      this._floatLayer,
      this._topDock,
      this._chapterTab,
      this._rateStrip,
      this._leftRailDock,
      this._rightRailDock,
      this._leftRail,
      this._rightIaaRail,
      this._devGmPill,
      this._quickPhonePill,
      this._eventPinLayer,
      this._sideHubLayer,
      this._quickDrawer,
      this._bottomConsole,
    );

    TutorialManager.registerTarget('home.stage_center', this._stageCenterAnchor);
    TutorialManager.registerTarget('home.quest_card', this._questCard);
    TutorialManager.registerTarget('home.skill_cta', this._ctaWrap);
  }

  private _isAnyP0ModalOpen(): boolean {
    return this._fortuneRushModal.isOpen
      || this._spinWheelModal.isOpen
      || this._boosterModal.isOpen
      || this._checkinModal.isOpen
      || this._onlineModal.isOpen
      || this._dailyModal.isOpen
      || this._palaceModal.isOpen
      || this._crossPromoModal.isOpen
      || OfflineModal.isOpen;
  }

  onEnter(): void {
    this._entered = true;
    this._displayMoney = GameState.save.money;
    this._applyOutfit();
    this._refreshHud();
    MatrixCrossPromoService.refresh(() => {
      if (this._entered && this.container.parent) {
        this._syncFeatureVisibility();
      }
    });
    if (!this._tickerBound) {
      this._tickerBound = true;
      TutorialManager.init({
        isHomeIdle: () =>
          !this._busy
          && !this._shopSheet.isOpen
          && !this._shopSheet.isInteriorOpen
          && !this._heroPage.isOpen
          && !this._staffSheet.isOpen
          && !this._storySheet.isOpen
          && !this._outfitSheet.isOpen
          && !this._phoneSheet.isOpen
          && !this._recipeLabSheet.isOpen
          && !this._dispatchSheet.isOpen
          && !this._stockSheet.isOpen
          && !this._isAnyP0ModalOpen()
          && !BusinessBattleModal.visible
          && !DecisionModal.visible
          && !isDialogOpen(),
        isBlockingPopupOpen: () =>
          isDialogOpen()
          || DecisionModal.visible
          || this._isAnyP0ModalOpen()
          || this._staffSheet.isPopupOpen,
        isShopMapOpen: () => this._shopSheet.isOpen,
        isShopInteriorOpen: () => this._shopSheet.isInteriorOpen,
        isStaffSheetOpen: () => this._staffSheet.isOpen,
        isRecipeLabOpen: () => this._recipeLabSheet.isOpen,
        isDispatchOpen: () => this._dispatchSheet.isOpen,
        isStockOpen: () => this._stockSheet.isOpen,
        isBattleOpen: () => BusinessBattleModal.visible,
        isStaffPickerOpen: () => StaffPickerModal.visible,
        openFeatureEntry: (featureId: FeatureId) => {
          switch (featureId) {
            case 'side_lab': this._recipeLabSheet.open(); break;
            case 'nav_wardrobe': this._outfitSheet.open(); break;
            case 'side_dispatch': this._dispatchSheet.open(); break;
            case 'side_stock': this._stockSheet.open(); break;
            case 'nav_shop': this._shopSheet.open(); break;
            case 'nav_hero': this._heroPage.open(); break;
            case 'nav_staff': this._staffSheet.open(); break;
            case 'side_phone': this._phoneSheet.open(); break;
            default: break;
          }
        },
      });
      Game.ticker.add(() => this._update(Game.ticker.deltaMS / 1000));
      const refreshPanels = (): void => {
        this._shopSheet.refreshAffordable();
        this._staffSheet.refreshAffordable();
        this._heroPage.refreshAffordable();
        this._recipeLabSheet.refreshAffordable();
        this._dispatchSheet.refreshAffordable();
        this._stockSheet.refreshAffordable();
      };
      EventBus.on(EV.moneyChanged, refreshPanels);
      EventBus.on(EV.rosesChanged, () => {
        refreshPanels();
        if (this._phoneSheet.isOpen) this._phoneSheet.rebuild();
      });
      EventBus.on(EV.saveChanged, () => {
        this._applyOutfit();
        this._refreshBuyModeBadge();
        this._syncFeatureVisibility();
        this._refreshHud();
      });
      EventBus.on(EV.stageConfigChanged, () => {
        this._refreshHud();
      });
      EventBus.on(EV.iaaChanged, () => this._refreshHud());
      EventBus.on(EV.retentionChanged, () => this._refreshHud());
      EventBus.on(EV.autoTapPulse, (r: { amount: number; crit: boolean }) => {
        if (!this.container.visible || this._isAnyP0ModalOpen()) return;
        const W = Game.logicWidth;
        const pt = new PIXI.Point(W * (0.38 + Math.random() * 0.24), this._consoleTopY - 310 + (Math.random() - 0.5) * 80);
        this._livingStage.triggerJoyReaction(pt, this._walletGlobalPos(), r.crit ? 8 : 5, r.crit);
        this._spawnFloatText(pt, r.crit ? `✦自动暴击 +¥${formatMoney(r.amount)}` : `+¥${formatMoney(r.amount)}`, r.crit ? 0xFFE87C : 0x7CFFCB, r.crit ? 30 : 24);
      });
      EventBus.on(EV.featureUnlocked, () => {
        this._syncFeatureVisibility();
        this._refreshHud();
      });
      EventBus.on(EV.tutorialStepChanged, () => {
        this._syncFeatureVisibility();
        this._refreshHud();
      });
      EventBus.on(EV.feverChanged, () => {
        AudioManager.play('level_up');
        Platform.vibrateShort('medium');
        ToastManager.show('✦ 全城疯抢爆单时刻 · 收益狂飙！', 'success');
      });
      EventBus.on(EV.chapterUnlocked, (ch: ChapterDef) => this._onChapter(ch));
      EventBus.on(EV.areaUnlocked, (a: AreaDef) => {
        AudioManager.play('level_up');
        ToastManager.show(`✦ 新商圈开放：${a.name}`, 'success');
      });
      EventBus.on(EV.outfitUnlocked, (o: OutfitDef) => {
        AudioManager.play('item_reveal');
        GameState.setOutfit(o.id);
        ToastManager.show(`✦ 解锁高定造型：${o.name}（帝国收益+8%）`, 'success');
      });
      EventBus.on(EV.shopChanged, () => {
        this._shopSheet.rebuild();
        this._staffSheet.rebuild();
      });
      EventBus.on(EV.staffChanged, () => {
        this._shopSheet.rebuild();
      });
      EventBus.on(EV.heroChanged, (id: HeroId, met: boolean) => {
        if (met) this._onMeetHero(id);
      });
    }
    void this._enterFlow();
  }

  onExit(): void {
    this._entered = false;
    this._activeMatrixRule = null;
    this._crossPromoModal.close(true);
    if (this._crossPromoBtn) {
      TweenManager.cancelTarget(this._crossPromoBtn.scale);
      this._crossPromoBtn.scale.set(1);
      this._crossPromoBtn.visible = false;
    }
  }

  private _pulseWalletSlot(): void {
    TweenManager.cancelTarget(this._cashSlot.scale);
    this._cashSlot.scale.set(1.07);
    TweenManager.to({ target: this._cashSlot.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
  }

  private _buildTopHeader(): void {
    this._titleTxt.style.dropShadow = true;
    this._titleTxt.style.dropShadowColor = 0xFFFFFF;
    this._titleTxt.style.dropShadowAlpha = 0.95;
    this._titleTxt.style.dropShadowBlur = 0;
    this._titleTxt.style.dropShadowDistance = 1.5;
    this._titleTxt.style.dropShadowAngle = Math.PI / 2;

    this._avatarSprite.anchor.set(0.5, 0.068);
    this._avatarSprite.mask = this._avatarMask;

    this._avatarHit.eventMode = 'static';
    this._avatarHit.cursor = 'pointer';
    this._avatarHit.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      this._palaceModal.openTab('buffs');
    });

    this._wealthBarFill.mask = this._wealthBarMask;
    this._wealthTxt.anchor.set(0, 0.5);

    this._setupCurrencySlot(this._roseSlot, ICONS.currencyRose, this._rosesTxt, () => this._phoneSheet.open());
    this._setupCurrencySlot(this._cashSlot, ICONS.coins, this._moneyTxt, () => this._shopSheet.open());

    this._topDock.addChild(
      this._topDockSkin,
      this._avatarMask,
      this._avatarSprite,
      this._avatarHit,
      this._titleTxt,
      this._wealthBarBg,
      this._wealthBarFill,
      this._wealthBarMask,
      this._wealthTxt,
      this._roseSlot,
      this._cashSlot,
    );

    // 底部垂挂鎏金章节牌
    this._chapterTxt.anchor.set(0.5);
    this._chapterTab.addChild(this._chapterSkin, this._chapterTxt);
    this._chapterTab.eventMode = 'static';
    this._chapterTab.cursor = 'pointer';
    this._chapterTab.hitArea = new PIXI.Rectangle(-185, -24, 370, 48);
    this._chapterTab.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      const p = pendingBattleChapter(GameState.save);
      if (p) {
        void playChapterFlow(p).then(() => this._refreshHud());
      } else {
        AudioManager.play('ui_click');
        this._setActiveNav(3);
        this._storySheet.open();
      }
    });

    // 双产速彩绘镶钻奢华胶囊（左：暖象牙金『点赚』 / 右：皇家蓝宝石金『秒赚』）
    const makeRatePill = (x: number, w: number, slicePath: string, txt: PIXI.Text): PIXI.Container => {
      const c = new PIXI.Container();
      c.position.set(x, 0);
      const skin = createNineSlice2x(
        { path: slicePath, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        w, 38, true,
      );
      txt.anchor.set(0.5);
      txt.position.set(0, -0.5);
      c.addChild(skin, txt);
      return c;
    };
    this._rateStrip.addChild(
      makeRatePill(-118, 226, UI_SLICES.v16PillIvoryGold, this._tapRateTxt),
      makeRatePill(118, 226, UI_SLICES.v16PillSapphireGold, this._secRateTxt),
    );
  }

  private _setupCurrencySlot(
    slot: PIXI.Container,
    iconPath: string,
    valTxt: PIXI.Text,
    onTap: () => void,
  ): void {
    const w = 198;
    const h = 42;
    // 深暖可可金边对比凹槽：让深红玫瑰与翠绿钞票图标及亮米金数字拥有极高视觉对比度
    const bg = new PIXI.Graphics()
      .lineStyle(1.8, 0xEBC06A, 0.98)
      .beginFill(0x472C1A, 0.90)
      .drawRoundedRect(6, 0, w - 6, h, h / 2)
      .endFill()
      .lineStyle(1, 0xFFF3CE, 0.28)
      .drawRoundedRect(8, 2, w - 10, h - 4, (h - 4) / 2);

    const ic = makeStickerSprite(iconPath, 44, 44, true);
    ic.position.set(18, h / 2 - 1);

    valTxt.anchor.set(0.5);
    valTxt.position.set(108, h / 2 - 0.5);
    valTxt.style.dropShadow = true;
    valTxt.style.dropShadowColor = 0x1E0E04;
    valTxt.style.dropShadowAlpha = 0.72;
    valTxt.style.dropShadowDistance = 1.5;
    valTxt.style.dropShadowAngle = Math.PI / 2;

    const plusBg = new PIXI.Graphics()
      .lineStyle(1.4, 0xFFF5CC, 0.95)
      .beginFill(0xF5BE38, 1)
      .drawCircle(w - 19, h / 2, 13.5)
      .endFill();
    const plus = makeText('+', 20, 0x4A2506, true);
    plus.anchor.set(0.5);
    plus.position.set(w - 19, h / 2 - 1);

    slot.addChild(bg, ic, valTxt, plusBg, plus);
    slot.eventMode = 'static';
    slot.cursor = 'pointer';
    slot.hitArea = new PIXI.Rectangle(-4, -4, w + 8, h + 8);
    slot.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      onTap();
    });
  }

  /** 统一构建悬浮高光 3D 珐琅按钮（零代码绘制丑圆框，仅轻柔底影+清晰描边字+紧凑温润金边状态签） */
  private _makeStageIconButton(
    iconPath: string,
    title: string,
    onTap: () => void,
    opts?: {
      badge?: PIXI.Container;
      dot?: PIXI.Graphics;
      subPill?: PIXI.Text;
      ringColor?: number;
      size?: number;
    },
  ): PIXI.Container {
    const wrap = new PIXI.Container();
    const icoSize = opts?.size ?? 74;

    // 极轻柔悬浮投影，彻底告别围绕图标的绘制圆圈
    const softShadow = new PIXI.Graphics()
      .beginFill(0x2B180E, 0.16)
      .drawEllipse(0, 21, 24, 6)
      .endFill();

    const ico = makeStickerSprite(iconPath, icoSize, icoSize, true);
    ico.position.set(0, -6);

    const lbl = makeDisplayText(title, 18, 0xFFFFFF, 0x3D1F0D, 4.2);
    lbl.anchor.set(0.5);
    lbl.position.set(0, 33);

    wrap.addChild(softShadow, ico, lbl);

    if (opts?.subPill) {
      const pillBg = new PIXI.Graphics()
        .lineStyle(1.2, 0xF2CE7E, 0.92)
        .beginFill(0x3A2012, 0.86)
        .drawRoundedRect(-36, 42, 72, 19, 9.5)
        .endFill();
      opts.subPill.anchor.set(0.5);
      opts.subPill.position.set(0, 51.5);
      wrap.addChild(pillBg, opts.subPill);
    }

    if (opts?.dot) {
      opts.dot.clear()
        .lineStyle(2.2, 0xFFFFFF, 1)
        .beginFill(0xFF2E4D, 1)
        .drawCircle(24, -32, 7.2)
        .endFill();
      opts.dot.visible = false;
      wrap.addChild(opts.dot);
    }
    if (opts?.badge) {
      wrap.addChild(opts.badge);
    }

    wrap.hitArea = new PIXI.Rectangle(-44, -44, 88, 106);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerdown', () => {
      TweenManager.cancelTarget(wrap.scale);
      wrap.scale.set(0.91);
    });
    const restore = (): void => {
      TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    wrap.on('pointerup', restore);
    wrap.on('pointerupoutside', restore);
    wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      onTap();
    });
    return wrap;
  }

  /**
   * 主屏左右黄金双轨：
   * - 左侧留存与成长列：7天签到 / 在线领奖(带倒计时) / 每日活跃 / 女王殿堂(10阶画大饼) / 微聊
   * - 右侧黄金 IAA 5连柱：财神×10 / 收益转盘 / 连点器 / 自动营业 / 舞台布置
   */
  private _buildQuickPills(): void {
    // ---- 左侧留存与梦想列 ----
    this._checkinBtn = this._makeStageIconButton(
      ICONS.p0Checkin, '7天签到', () => this._checkinModal.open(),
      { dot: this._checkinDot, ringColor: JEWEL.rubyTop },
    );
    this._onlineBtn = this._makeStageIconButton(
      ICONS.p0Online, '在线领奖', () => this._onlineModal.open(),
      { dot: this._onlineDot, subPill: this._onlineSubTxt, ringColor: JEWEL.sapphireTop },
    );
    this._dailyBtn = this._makeStageIconButton(
      ICONS.p0Daily, '每日活跃', () => this._dailyModal.open(),
      { badge: this._dailyBadge, ringColor: JEWEL.emeraldTop },
    );
    this._palaceBtn = this._makeStageIconButton(
      ICONS.p0Palace, '女王殿堂', () => this._palaceModal.openTab('tiers'),
      { ringColor: JEWEL.amethystTop },
    );
    this._leftRail.addChild(this._checkinBtn, this._onlineBtn, this._dailyBtn, this._palaceBtn);

    // 微聊保持独立容器并注册原有引导锚点
    const phoneBtn = this._makeStageIconButton(
      ICONS.phone, '微聊', () => this._phoneSheet.open(),
      { badge: this._phoneBadge, ringColor: 0xFF8FB1 },
    );
    this._quickPhonePill.addChild(phoneBtn);
    TutorialManager.registerTarget('home.side_phone', phoneBtn);

    // ---- 右侧黄金 IAA 4 连变现柱 ----
    this._rush10Btn = this._makeStageIconButton(
      ICONS.p0Rush10, '财神急单', () => this._fortuneRushModal.open(),
      { subPill: this._rush10SubTxt, ringColor: JEWEL.goldTop },
    );

    this._wheelBtn = this._makeStageIconButton(
      ICONS.p0Wheel, '收益转盘', () => this._spinWheelModal.open(),
      { subPill: this._wheelSubTxt, ringColor: 0xFF72B6 },
    );
    this._multiTapBtn = this._makeStageIconButton(
      ICONS.p0MultiTap, '连点器', () => this._boosterModal.openMode('multitap'),
      { subPill: this._multiTapSubTxt, ringColor: JEWEL.amethystTop },
    );
    TutorialManager.registerTarget('home.side_welfare', this._multiTapBtn);
    this._autoTapBtn = this._makeStageIconButton(
      ICONS.p0AutoTap, '自动营业', () => this._boosterModal.openMode('autotap'),
      { subPill: this._autoTapSubTxt, ringColor: JEWEL.emeraldTop },
    );
    this._crossPromoBtn = this._buildCrossPromoButton();
    this._rightIaaRail.addChild(
      this._rush10Btn,
      this._wheelBtn,
      this._multiTapBtn,
      this._autoTapBtn,
      this._crossPromoBtn,
    );

    // 开发态极简 GM 调试胶囊（线上真机不可见）
    const isDev = Platform.isDevtools || !Platform.isMinigame;
    if (isDev) {
      const gmBg = drawCreamCard(new PIXI.Graphics(), -36, -14, 72, 28, 14, {
        fill: 0xFFFDF8,
        alpha: 0.92,
        borderColor: 0xDFB870,
        borderWidth: 1.5,
      });
      const gmTxt = makeText('GM调试', 13, COLORS.goldDeep, true);
      gmTxt.anchor.set(0.5);
      this._devGmPill.addChild(gmBg, gmTxt);
      this._devGmPill.eventMode = 'static';
      this._devGmPill.cursor = 'pointer';
      this._devGmPill.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        this._drawerOpen = !this._drawerOpen;
        this._quickDrawer.visible = this._drawerOpen;
      });

      this._quickDrawer.visible = false;
      const dw = 232;
      const dh = 18 + 4 * 50;
      const dBg = new PIXI.Graphics();
      drawCreamCard(dBg, 0, 0, dw, dh, 20, { fill: 0xFFFDF9, alpha: 0.98, borderColor: 0xDFB870 });
      this._quickDrawer.addChild(dBg);
      const addDevRow = (idx: number, icon: string, title: string, color: number, onTap: () => void): void => {
        const row = new PIXI.Container();
        row.position.set(10, 10 + idx * 50);
        const rBg = new PIXI.Graphics().beginFill(0xFBF1DF, 0.94).drawRoundedRect(0, 0, dw - 20, 42, 14).endFill();
        const ic = makeStickerSprite(icon, 32, 32, true);
        ic.position.set(22, 21);
        const txt = makeText(title, 17, color, true);
        txt.anchor.set(0, 0.5);
        txt.position.set(44, 21);
        row.addChild(rBg, ic, txt);
        row.eventMode = 'static';
        row.cursor = 'pointer';
        row.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
          e.stopPropagation();
          this._drawerOpen = false;
          this._quickDrawer.visible = false;
          onTap();
        });
        this._quickDrawer.addChild(row);
      };
      addDevRow(0, ICONS.coins, 'GM +10倍身价', COLORS.goldDeep, () => {
        const amount = GameState.gmAddMoney();
        this._refreshHud();
        ToastManager.show(`GM：+¥${formatMoney(amount)} · 玫瑰+10`, 'success');
      });
      addDevRow(1, ICONS.trophy, 'GM 全剧情解锁', COLORS.roseDeep, () => {
        GameState.gmUnlockAllVideos();
        this._storySheet.rebuild();
        this._heroPage.rebuild();
        this._shopSheet.rebuild();
        this._outfitSheet.rebuild();
        this._refreshHud();
        ToastManager.show('GM：全剧情与伴侣已解锁', 'success');
      });
      addDevRow(2, ICONS.crown, 'GM 模拟离线10倍', JEWEL.sapphireDeep, () => {
        void OfflineModal.show(3600, Math.max(85306, Math.floor(GameState.incomePerSec * 1800)), () => {
          this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
        });
      });
      addDevRow(3, ICONS.lock, 'GM 一键清除存档', 0xC63B32, () => {
        void (async () => {
          const ok = await showDialog({
            title: 'GM · 一键清除存档',
            content: '确定清空当前测试账号的全部存档进度，从序章第 0 天重新开始吗？',
            confirmText: '确认清除并重开',
            cancelText: '取消',
          });
          if (!ok) return;
          await GameState.gmResetSave();
          ToastManager.show('GM：存档已清空，正在重启...', 'success');
          globalThis.setTimeout(() => {
            if (Platform.restartMiniProgram()) return;
            if (typeof window !== 'undefined' && window.location) {
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('preset')) {
                  url.searchParams.delete('preset');
                  window.history.replaceState(null, '', url.toString());
                }
              } catch (_) {}
              window.location.reload();
              return;
            }
            this._refreshHud();
          }, 360);
        })();
      });
    }
  }

  /** 纯矢量高定酒红鎏金互推入口按钮（零外部贴图依赖，仅当 GameOS 远端规则激活时显式展示） */
  private _buildCrossPromoButton(): PIXI.Container {
    const wrap = new PIXI.Container();
    wrap.visible = false;

    const softShadow = new PIXI.Graphics()
      .beginFill(0x2B180E, 0.18)
      .drawEllipse(0, 21, 24, 6)
      .endFill();

    const medallion = new PIXI.Graphics();
    medallion
      .beginFill(JEWEL.goldDeep, 1)
      .drawCircle(0, -4, 30)
      .endFill()
      .lineStyle(2.4, JEWEL.goldTop, 1)
      .beginFill(0xB81D4D, 1)
      .drawCircle(0, -7, 29)
      .endFill()
      .lineStyle(0)
      .beginFill(0xFF7FA3, 0.36)
      .drawEllipse(0, -17, 19, 9)
      .endFill()
      .lineStyle(1.1, 0xFFF5CC, 0.52)
      .drawCircle(0, -7, 23.5);
    drawDiamondStar(medallion, -22, -25, 4.5, JEWEL.goldTop, 0.95);

    const icon = new PIXI.Graphics();
    drawEditorialIcon(icon, 'gift', 32, 0xFFF7D6, 0xFFE469);
    icon.position.set(0, -7);

    const cornerBadgeBg = new PIXI.Graphics()
      .lineStyle(1.8, 0xFFF7D6, 1)
      .beginFill(JEWEL.goldTop, 1)
      .drawCircle(23, -29, 11.5)
      .endFill();
    this._crossPromoBadgeTxt.anchor.set(0.5);
    this._crossPromoBadgeTxt.position.set(23, -29.5);

    this._crossPromoTitleTxt.anchor.set(0.5);
    this._crossPromoTitleTxt.position.set(0, 33);

    const pillBg = new PIXI.Graphics()
      .lineStyle(1.2, 0xF2CE7E, 0.95)
      .beginFill(0x4A1228, 0.92)
      .drawRoundedRect(-36, 42, 72, 19, 9.5)
      .endFill();
    this._crossPromoSubTxt.anchor.set(0.5);
    this._crossPromoSubTxt.position.set(0, 51.5);

    wrap.addChild(
      softShadow,
      medallion,
      icon,
      cornerBadgeBg,
      this._crossPromoBadgeTxt,
      this._crossPromoTitleTxt,
      pillBg,
      this._crossPromoSubTxt,
    );

    wrap.hitArea = new PIXI.Rectangle(-44, -44, 88, 106);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerdown', () => {
      TweenManager.cancelTarget(wrap.scale);
      wrap.scale.set(0.91);
    });
    const restore = (): void => {
      TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    wrap.on('pointerup', restore);
    wrap.on('pointerupoutside', restore);
    wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      if (this._activeMatrixRule) {
        this._crossPromoModal.openWithRule(this._activeMatrixRule);
      }
    });
    return wrap;
  }

  /** 底部操控台正上方：彩绘象牙金镶钻经营扩展带（研发 / 外勤 / 操盘，与底舱暖香槟风格浑然一体） */
  private _buildSideHub(): void {
    const makeChip = (
      iconPath: string,
      title: string,
      onTap: () => void,
      opts?: { badge?: PIXI.Container; dot?: PIXI.Graphics },
    ): PIXI.Container => {
      const wrap = new PIXI.Container();
      const cw = 152;
      const ch = 46;
      const bg = createNineSlice2x(
        { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        cw, ch, true,
      );
      const ic = makeStickerSprite(iconPath, 44, 44, true);
      ic.position.set(-42, -2);
      const lbl = makeText(title, 20, 0x4A2B14, true);
      lbl.anchor.set(0.5);
      lbl.position.set(18, -0.5);
      wrap.addChild(bg, ic, lbl);

      if (opts?.dot) {
        opts.dot.clear().lineStyle(2, 0xFFFFFF, 1).beginFill(0xFF2E4D, 1).drawCircle(cw / 2 - 12, -ch / 2 + 5, 6.8).endFill();
        opts.dot.visible = false;
        wrap.addChild(opts.dot);
      }
      if (opts?.badge) {
        opts.badge.position.set(36, 18);
        wrap.addChild(opts.badge);
      }
      wrap.eventMode = 'static';
      wrap.cursor = 'pointer';
      wrap.hitArea = new PIXI.Rectangle(-cw / 2 - 4, -ch / 2 - 4, cw + 8, ch + 8);
      wrap.on('pointerdown', () => wrap.scale.set(0.93));
      const rel = (): void => { wrap.scale.set(1); };
      wrap.on('pointerup', rel);
      wrap.on('pointerupoutside', rel);
      wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        onTap();
      });
      return wrap;
    };

    this._labBtn = makeChip(
      ICONS.sideLab, '研发',
      () => this._recipeLabSheet.open(),
      { badge: this._labBadge },
    );
    TutorialManager.registerTarget('home.side_lab', this._labBtn);

    this._dispatchBtn = makeChip(
      ICONS.sideDispatch, '外勤',
      () => this._dispatchSheet.open(),
      { dot: this._dispatchDot },
    );
    TutorialManager.registerTarget('home.side_dispatch', this._dispatchBtn);

    this._stockBtn = makeChip(
      ICONS.sideStock, '操盘',
      () => this._stockSheet.open(),
      { dot: this._stockDot },
    );
    TutorialManager.registerTarget('home.side_stock', this._stockBtn);

    this._sideHubLayer.addChild(this._labBtn, this._dispatchBtn, this._stockBtn);
  }

  private _buildBottomConsole(): void {
    this._consoleTraySprite.eventMode = 'static';
    this._feverLabel.anchor.set(0.5);
    this._feverBadge.addChild(this._feverBadgeBg, this._feverLabel);

    // 1. 左上：宽幅主线任务槽 (426×92)
    this._questSkin.position.set(-8, -8);
    this._questTitle.position.set(92, 16);
    this._questBar.position.set(92, 52);
    this._questProgTxt.anchor.set(0.5);
    this._questProgTxt.position.set(92 + 156, 64);
    this._questCard.addChild(
      this._questSkin,
      this._questBar,
      this._questProgTxt,
      this._questTitle,
      this._questIconWrap,
    );
    this._questCard.eventMode = 'static';
    this._questCard.cursor = 'pointer';
    this._questCard.hitArea = new PIXI.Rectangle(0, 0, 426, 92);
    this._questCard.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      const q = GameState.quest;
      if (q?.done) {
        this._claimQuest();
      } else if (q) {
        AudioManager.play('ui_click');
        ToastManager.show(`完成「${q.quest.title}」可领 ¥${formatMoney(q.reward)} · 心动玫瑰+${q.roses}`);
      }
    });
    this._setQuestIcon(false);

    // 2. 右上：彩绘高光皇家金主升级大按钮 (268×92) + 斜向扫光 + 长按连续狂升 + 彩绘倍率胶囊
    this._ctaMainTxt.anchor.set(0.5);
    this._ctaMainTxt.position.set(0, -17);
    this._ctaSubTxt.anchor.set(0.5);
    this._ctaSubTxt.position.set(0, 12);
    this._ctaHoldHint.anchor.set(0.5);
    this._ctaHoldHint.position.set(0, 31);

    this._ctaShimmerMask.beginFill(0xFFFFFF).drawRoundedRect(-126, -40, 252, 80, 22).endFill();
    this._ctaShimmerBeam
      .beginFill(0xFFFFFF, 0.42)
      .drawPolygon([-18, -56, 18, -56, -24, 56, -60, 56])
      .endFill();
    this._ctaShimmerBeam.mask = this._ctaShimmerMask;
    this._ctaShimmerBeam.x = -180;

    this._buyModeTxt.anchor.set(0.5);
    this._buyModeTxt.position.set(0, -0.5);
    this._buyModePill.addChild(this._buyModePillBg, this._buyModeTxt);
    this._buyModePill.position.set(96, -43);
    this._buyModePill.eventMode = 'static';
    this._buyModePill.cursor = 'pointer';
    this._buyModePill.hitArea = new PIXI.Rectangle(-44, -20, 88, 40);
    this._buyModePill.on('pointerdown', (e: PIXI.FederatedPointerEvent) => e.stopPropagation());
    this._buyModePill.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      AudioManager.play('ui_click');
      const curIdx = BUY_MODE_CYCLE.findIndex(([m]) => m === GameState.save.buyMode);
      const nextMode = BUY_MODE_CYCLE[(curIdx + 1) % BUY_MODE_CYCLE.length][0];
      GameState.setBuyMode(nextMode);
      this._refreshBuyModeBadge();
      this._refreshHud();
    });
    this._refreshBuyModeBadge();

    this._ctaWrap.addChild(
      this._ctaGoldSkin,
      this._ctaAmberSkin,
      this._ctaShimmerMask,
      this._ctaShimmerBeam,
      this._ctaMainTxt,
      this._ctaSubTxt,
      this._ctaHoldHint,
      this._buyModePill,
    );
    this._drawCtaSkin(true);
    this._ctaWrap.eventMode = 'static';
    this._ctaWrap.cursor = 'pointer';
    this._ctaWrap.hitArea = new PIXI.Rectangle(-134, -46, 268, 92);
    this._ctaWrap.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      TweenManager.cancelTarget(this._ctaWrap.scale);
      this._ctaWrap.scale.set(0.94);
      this._ctaHolding = true;
      this._ctaHoldElapsed = 0;
      this._ctaHoldTick = 0;
      this._ctaDidRepeat = false;
      this._ctaLastGlobal.copyFrom(e.global);
    });
    const releaseCta = (): void => {
      this._ctaHolding = false;
      TweenManager.to({ target: this._ctaWrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    this._ctaWrap.on('pointerup', releaseCta);
    this._ctaWrap.on('pointerupoutside', releaseCta);
    this._ctaWrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      if (this._ctaDidRepeat) {
        this._ctaDidRepeat = false;
        return;
      }
      this._upgradeSkill(e.global);
    });

    // 3. 下层：5 大统一全彩 3D 珐琅导航栏（全彩高亮立体图标，告别灰白草图风格割裂）
    const W = Game.logicWidth;
    const navDefs: [string, string, string, FeatureId | null, string, () => void][] = [
      ['产业', ICONS.shop, '产业', 'nav_shop', 'home.nav_shop', () => { this._setActiveNav(0); this._shopSheet.open(); }],
      ['伙伴', ICONS.rose, '伙伴', 'nav_hero', 'home.nav_hero', () => { this._setActiveNav(1); this._heroPage.open(); }],
      ['店员', ICONS.staff, '店员', 'nav_staff', 'home.nav_staff', () => { this._setActiveNav(2); this._staffSheet.open(); }],
      ['剧场', ICONS.story, '剧场', null, 'home.nav_story', () => { this._setActiveNav(3); this._storySheet.open(); }],
      ['衣橱', ICONS.wardrobe, '衣橱', 'nav_wardrobe', 'home.nav_wardrobe', () => { this._setActiveNav(4); this._outfitSheet.open(); }],
    ];
    const colW = W / navDefs.length;
    navDefs.forEach(([key, icoPath, title, featureId, anchorId, onOpen], idx) => {
      const wrap = new PIXI.Container();
      wrap.position.set(colW * idx + colW / 2, 184);

      const activeBg = makeStickerSprite(UI_SLICES.v8NavTabActive, 146, 122, true);
      activeBg.position.set(0, 0);

      const iconWrap = new PIXI.Container();
      iconWrap.position.set(0, -17);
      const icon = makeStickerSprite(icoPath, 76, 76, true);
      iconWrap.addChild(icon);

      const label = makeText(title, 21, COLORS.ink, true);
      label.anchor.set(0.5);
      label.position.set(0, 36);

      const dot = new PIXI.Graphics()
        .lineStyle(2.2, 0xFFFFFF, 1)
        .beginFill(0xF0554D, 1)
        .drawCircle(0, 0, 7.5)
        .endFill();
      dot.position.set(30, -44);
      dot.visible = false;

      // 未开放状态的精致白瓷描金小锁章
      const lockBadge = new PIXI.Container();
      lockBadge.position.set(24, 4);
      const lockRing = new PIXI.Graphics()
        .lineStyle(1.8, 0xDFB870, 1)
        .beginFill(0xFFFDF8, 0.96)
        .drawCircle(0, 0, 14)
        .endFill();
      const lockIco = makeStickerSprite(ICONS.lock, 22, 22, true);
      lockBadge.addChild(lockRing, lockIco);
      lockBadge.visible = false;

      wrap.addChild(activeBg, iconWrap, label, dot, lockBadge);
      wrap.eventMode = 'static';
      wrap.cursor = 'pointer';
      wrap.hitArea = new PIXI.Rectangle(-colW / 2, -62, colW, 124);
      wrap.on('pointerdown', () => {
        TweenManager.cancelTarget(wrap.scale);
        wrap.scale.set(0.93);
      });
      const releaseNav = (): void => {
        TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
      };
      wrap.on('pointerup', releaseNav);
      wrap.on('pointerupoutside', releaseNav);
      wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        if (featureId && !isFeatureUnlocked(GameState.save, featureId)) {
          ToastManager.show(FEATURE_UNLOCK_META[featureId].lockToast);
          return;
        }
        onOpen();
      });

      this._navLayer.addChild(wrap);
      this._navTabs.push({ wrap, activeBg, iconWrap, icon, label, dot, lockBadge, featureId, key });
      TutorialManager.registerTarget(anchorId, wrap);
    });
    this._setActiveNav(0);

    this._bottomConsole.addChild(
      this._safeBottomFill,
      this._consoleTraySprite,
      this._feverBadge,
      this._questCard,
      this._ctaWrap,
      this._navLayer,
    );
  }

  private _refreshBuyModeBadge(): void {
    const cur = GameState.save.buyMode;
    const label = BUY_MODE_CYCLE.find(([m]) => m === cur)?.[1] ?? '×1';
    this._buyModeTxt.text = label;
    const pw = Math.max(70, this._buyModeTxt.width + 32);
    const ph = 30;
    for (const c of this._buyModePillBg.removeChildren()) c.destroy({ children: true });
    this._buyModePillBg.addChild(
      createNineSlice2x(
        { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        pw, ph, true,
      ),
    );
  }

  private _setActiveNav(index: number): void {
    const save = GameState.save;
    const targetUnlocked = !this._navTabs[index]?.featureId || isFeatureUnlocked(save, this._navTabs[index].featureId!);
    const effectiveIdx = targetUnlocked ? index : -1;

    this._navTabs.forEach((t, idx) => {
      const unlocked = !t.featureId || isFeatureUnlocked(save, t.featureId);
      const on = unlocked && idx === effectiveIdx;
      t.activeBg.visible = on;
      // 全部 5 枚导航均保持全彩立体高光质感，选中态抬起放大+暖金光托，未选态全彩柔和收拢
      t.iconWrap.y = on ? -20 : -15;
      t.iconWrap.scale.set(on ? 1.05 : 0.92);
      t.iconWrap.alpha = unlocked ? (on ? 1 : 0.95) : 0.48;
      t.label.alpha = unlocked ? 1 : 0.62;
      t.label.style.fill = on ? 0x4A2A0E : 0x6B4F35;
      t.lockBadge.visible = !unlocked;
      if (!unlocked) t.dot.visible = false;
    });
  }

  private _drawCtaSkin(affordable: boolean): void {
    this._ctaGoldSkin.visible = affordable;
    this._ctaAmberSkin.visible = !affordable;
    if (affordable) {
      this._ctaMainTxt.style.fill = 0xFFFFFF;
      this._ctaMainTxt.style.stroke = JEWEL.goldStroke;
      this._ctaSubTxt.style.fill = 0xFFF7C2;
      this._ctaSubTxt.style.stroke = JEWEL.goldStroke;
      this._ctaHoldHint.style.fill = 0xFFF0C4;
    } else {
      this._ctaMainTxt.style.fill = 0xFFFDF8;
      this._ctaMainTxt.style.stroke = 0x7A3218;
      this._ctaSubTxt.style.fill = 0xFFF2DC;
      this._ctaSubTxt.style.stroke = 0x7A3218;
      this._ctaHoldHint.style.fill = 0xFFE6C8;
    }
    this._ctaShimmerBeam.visible = affordable;
  }

  /** 根据 7 阶段里程碑动态排布左侧留存列、右侧黄金 IAA 5连列与底部水平经营扩展条 */
  private _syncFeatureVisibility(): void {
    const save = GameState.save;
    const W = Game.logicWidth;
    const sideX = 56;
    const firstRowY = this._topDockY + 236;
    const stepY = 102;

    const afterIntro = save.tutorialStep >= 1;
    const { retentionUnlocked, boostersUnlocked } = getSideRailUnlockPhase(save);
    const showRetention = afterIntro && retentionUnlocked;
    const showBoosters = afterIntro && boostersUnlocked;

    // 左侧留存列（核心 5 步完成后开放 7天签到 / 在线领奖 / 每日活跃 / 女王殿堂；微聊在开首店遇陆屿后即出现）
    const leftRetNodes = [this._checkinBtn, this._onlineBtn, this._dailyBtn, this._palaceBtn];
    this._leftRail.visible = showRetention;
    this._leftRail.position.set(sideX, firstRowY);
    leftRetNodes.forEach((n, idx) => {
      if (n) {
        n.visible = showRetention;
        n.position.set(0, idx * stepY);
      }
    });

    const leftRetCount = showRetention ? leftRetNodes.length : 0;
    const phoneOpen = afterIntro && isFeatureUnlocked(save, 'side_phone');
    this._quickPhonePill.visible = phoneOpen;
    this._quickPhonePill.position.set(sideX, firstRowY + leftRetCount * stepY);

    // 奇遇徽章紧贴左侧列最底部动态浮现
    const leftBaseCount = leftRetCount + (phoneOpen ? 1 : 0);
    this._relayoutEventPin(firstRowY + leftBaseCount * stepY);
    const leftTotalCount = leftBaseCount + (this._pendingEvent ? 1 : 0);

    // 右侧黄金 IAA 柱：核心 5 步后先亮【财神急单 / 收益转盘】，阶段 3（side_welfare）补齐【连点器 / 自动营业】
    // 远端热更互推入口紧随右侧柱底部，仅在微信端且 GameOS 下发匹配规则时显式展示
    const matrixRule = afterIntro
      ? MatrixCrossPromoService.pickActiveRule(matrixProgressStage(save))
      : null;
    this._activeMatrixRule = matrixRule;
    if (matrixRule) {
      const shortTitle = (matrixRule.badge_text || '同厂新作').trim().slice(0, 4) || '同厂新作';
      this._setTextFit(this._crossPromoTitleTxt, shortTitle, 78);
      this._setTextFit(this._crossPromoSubTxt, matrixRule.gift_code ? '领口令' : '免下载', 64);
      this._setTextFit(this._crossPromoBadgeTxt, matrixRule.gift_code ? '礼' : '荐');
      MatrixCrossPromoService.markExposed(matrixRule);
    }

    const rightVisible: PIXI.Container[] = [];
    const rightPairs: Array<[PIXI.Container | null, boolean]> = [
      [this._rush10Btn, showRetention],
      [this._wheelBtn, showRetention],
      [this._multiTapBtn, showBoosters],
      [this._autoTapBtn, showBoosters],
      [this._crossPromoBtn, Boolean(matrixRule)],
    ];
    this._rightIaaRail.position.set(W - sideX, firstRowY);
    for (const [node, vis] of rightPairs) {
      if (!node) continue;
      node.visible = vis;
      if (vis) {
        node.position.set(0, rightVisible.length * stepY);
        rightVisible.push(node);
      }
    }
    this._rightIaaRail.visible = rightVisible.length > 0;

    // 左右浅灰半透明磨砂底托（按当前已开放的图标数自适应绘制，未开放时彻底隐藏保持画面纯净）
    this._leftRailDock.clear();
    this._rightRailDock.clear();
    const dockW = 94;
    const topY = firstRowY - 52;
    if (leftTotalCount > 0) {
      const leftH = (leftTotalCount - 1) * stepY + 52 + 52;
      this._leftRailDock
        .lineStyle(1.2, 0xFFFFFF, 0.28)
        .beginFill(0x232630, 0.28)
        .drawRoundedRect(sideX - dockW / 2, topY, dockW, leftH, 26)
        .endFill();
    }
    if (rightVisible.length > 0) {
      const rightH = (rightVisible.length - 1) * stepY + 52 + 68;
      this._rightRailDock
        .lineStyle(1.2, 0xFFFFFF, 0.28)
        .beginFill(0x232630, 0.28)
        .drawRoundedRect(W - sideX - dockW / 2, topY, dockW, rightH, 26)
        .endFill();
    }

    // 开发态极简 GM 调试胶囊（放在顶栏左下方小角落，线上真机不可见）
    const isDev = Platform.isDevtools || !Platform.isMinigame;
    this._devGmPill.visible = isDev;
    this._devGmPill.position.set(56, this._topDockY + 132);
    this._quickDrawer.position.set(16, this._topDockY + 154);

    this._buyModePill.visible = isFeatureUnlocked(save, 'buy_mode');

    // 底部操控台正上方：彩绘象牙金镶钻经营扩展带（研发 / 外勤 / 操盘）
    const labOpen = isFeatureUnlocked(save, 'side_lab');
    const dispatchOpen = isFeatureUnlocked(save, 'side_dispatch');
    const stockOpen = isFeatureUnlocked(save, 'side_stock');
    const visibleChips: PIXI.Container[] = [];
    if (this._labBtn) {
      this._labBtn.visible = labOpen;
      if (labOpen) visibleChips.push(this._labBtn);
    }
    if (this._dispatchBtn) {
      this._dispatchBtn.visible = dispatchOpen;
      if (dispatchOpen) visibleChips.push(this._dispatchBtn);
    }
    if (this._stockBtn) {
      this._stockBtn.visible = stockOpen;
      if (stockOpen) visibleChips.push(this._stockBtn);
    }
    const chipGap = 160;
    const totalSpan = (visibleChips.length - 1) * chipGap;
    visibleChips.forEach((chip, i) => {
      chip.position.set(-totalSpan / 2 + i * chipGap, 0);
    });
    this._sideHubLayer.visible = visibleChips.length > 0;
    this._sideHubLayer.position.set(W / 2, this._consoleTopY - 38);
    // 爆单热度标签动态抬高到扩展带正上方，彻底杜绝遮挡
    this._feverBadge.position.set(W / 2, visibleChips.length > 0 ? -94 : -46);
  }

  private _setQuestIcon(done: boolean): void {
    if (this._questDoneState === done) return;
    this._questDoneState = done;
    for (const c of this._questIconWrap.removeChildren()) c.destroy();
    const ic = makeStickerSprite(done ? ICONS.trophy : ICONS.questStar, 64, 64, true);
    ic.position.set(46, 46);
    this._questIconWrap.addChild(ic);
  }

  relayout(): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const top = Game.safeTop;
    const bottom = H - Game.safeBottom;

    this._bgFill.clear().beginFill(COLORS.bg).drawRect(0, 0, W, H).endFill();
    // 爆单金晕仅在布局时绘制一次，运行期只调 visible/alpha，零每帧 Graphics.clear()
    this._feverAura.clear().beginFill(0xFFE394, 1).drawCircle(W / 2, H * 0.44, W * 0.48).endFill();
    this._feverAura.visible = GameState.feverActive;
    this._lastWealthFillW = -1;
    this._lastFeverText = '';
    this._livingStage.relayout();

    // 1. 顶部一体化状态舱布局（若在微信真机胶囊区下则自动下移避让）
    const topDockY = top > 24 ? top + 40 : Math.max(18, top + 8);
    this._topDockY = topDockY;
    this._topDock.position.set(12, topDockY);
    this._topDockSkin.position.set(-10, -10);

    const avCx = 53;
    const avCy = 59;
    this._avatarMask.clear().beginFill(0xFFFFFF).drawCircle(avCx, avCy, 39.5).endFill();
    this._avatarSprite.position.set(avCx, avCy);
    this._avatarHit.clear().beginFill(0x000000, 0.001).drawCircle(avCx, avCy, 46).endFill();

    this._titleTxt.position.set(114, 15);
    this._wealthBarBg.clear()
      .lineStyle(1.4, 0xDFBF92, 0.95)
      .beginFill(0xE8D4B7, 0.92)
      .drawRoundedRect(114, 58, 356, 38, 19)
      .endFill();
    this._wealthBarMask.clear().beginFill(0xFFFFFF).drawRoundedRect(114, 58, 356, 38, 19).endFill();
    this._wealthTxt.position.set(130, 77);

    this._roseSlot.position.set(508, 14);
    this._cashSlot.position.set(508, 62);

    // 垂挂鎏金章节牌 + 双产速高亮宝石铭牌（点赚 / 秒赚）
    this._chapterTab.position.set(W / 2, topDockY + 130);
    this._rateStrip.position.set(W / 2, topDockY + 174);

    // 3. 底部双层一体化操控台
    const consoleTop = bottom - CONSOLE_H;
    this._consoleTopY = consoleTop;
    this._stageCenterAnchor.position.set(W / 2, Math.round((topDockY + 190 + consoleTop) * 0.52));
    this._stageMask.clear().beginFill(0xFFFFFF).drawRect(0, 0, W, consoleTop + 26).endFill();
    this._livingStage.setStageBounds(topDockY + 188, consoleTop + 16);

    this._bottomConsole.position.set(0, consoleTop);
    this._consoleTraySprite.position.set(0, -12);
    this._safeBottomFill.clear();
    if (H - bottom > 0) {
      this._safeBottomFill.beginFill(0xF1DCB6, 1).drawRect(0, CONSOLE_H - 2, W, H - bottom + 6).endFill();
    }

    this._questCard.position.set(18, 16);
    this._ctaWrap.position.set(W - 18 - 133, 62);
    this._feverBadge.position.set(W / 2, -84);

    this._relayoutOrders(consoleTop);
    this._syncFeatureVisibility();
    this._drawFeverBadge();
  }

  private _outfitInStage = '';

  private _applyOutfit(): void {
    const id = GameState.save.outfit;
    if (this._outfitInStage && this._outfitInStage !== id) {
      for (const o of this._orders) o.node.destroy({ children: true });
      this._orders = [];
      this._orderTimer = 0.4;
    }
    this._outfitInStage = id;

    const figPath = outfitFigurePath(id);
    const syncAvatar = (tex: PIXI.Texture): void => {
      if (this._avatarSprite.destroyed || GameState.save.outfit !== id) return;
      this._avatarSprite.texture = tex;
      this._avatarSprite.scale.set(460 / Math.max(1, tex.height));
    };
    this._livingStage.setOutfit(id, syncAvatar);
    const curTex = gameTexture(figPath);
    if (isTextureReady(curTex)) syncAvatar(curTex);

    this.relayout();
  }

  private _walletGlobalPos(): PIXI.Point {
    return this._cashSlot.toGlobal(new PIXI.Point(24, 20));
  }

  /** 漫画奶油点单对话气泡签（`v8_bubble_speech` + 52px 糖果珐琅贴纸 + 20px 清晰粗体） */
  private _spawnCustomerOrder(): void {
    if (this._orders.length >= MAX_VISIBLE_ORDERS) return;
    const usedSlots = new Set(this._orders.map((o) => o.slot));
    const freeSlot = [0, 1].find((s) => !usedSlots.has(s));
    if (freeSlot === undefined) return;

    const save = GameState.save;
    const outfitId = save.outfit;
    const outfit = OUTFITS.find((o) => o.id === outfitId) ?? OUTFITS[0];
    const pickIdx = Math.floor(Math.random() * 3) as 0 | 1 | 2;
    let cleanName = outfit.orderItems[pickIdx].replace(/^[^\s]+\s*/, '');
    let iconPath = ORDER_BUBBLE_ICONS[outfit.id][pickIdx];

    // 若玩家已在研发室创制或挂载镇店爆品，主舞台顾客高概率直接点单自研爆品并展示成品美图
    const equippedKeys = Object.values(save.equippedRecipes ?? {}).filter(
      (k): k is string => Boolean(k && (save.discoveredRecipes?.[k] ?? 0) > 0),
    );
    const activePool = equippedKeys.length > 0
      ? equippedKeys
      : Object.keys(save.discoveredRecipes ?? {}).filter((k) => (save.discoveredRecipes[k] ?? 0) > 0);
    if (activePool.length > 0 && Math.random() < 0.68) {
      const rKey = activePool[Math.floor(Math.random() * activePool.length)];
      const rec = resolveRecipe(rKey, save.discoveredRecipes[rKey] ?? 1);
      cleanName = rec.name;
      iconPath = recipeIconPath(rec.comboKey);
    }

    const node = new PIXI.Container();
    const skin = makeStickerSprite(UI_SLICES.v8BubbleSpeech, 204, 86, true);
    const ico = makeStickerSprite(iconPath, 50, 50, true);
    ico.position.set(-56, -7);

    const txt = makeText(cleanName, 20, COLORS.ink, true);
    txt.anchor.set(0.5);
    txt.position.set(22, -7);
    if (txt.width > 112) txt.scale.set(112 / txt.width);

    node.addChild(skin, ico, txt);
    node.hitArea = new PIXI.Rectangle(-100, -44, 200, 88);

    const entry: OrderBubble = {
      node,
      slot: freeSlot,
      baseY: 0,
      phase: Math.random() * Math.PI * 2,
    };
    this._orders.push(entry);
    this._ordersLayer.addChild(node);
    TutorialManager.registerTarget('home.first_order', this._orders[0]?.node ?? null);

    this._placeOrder(entry, this._consoleTopY);
    node.scale.set(0.55);
    node.alpha = 0;
    TweenManager.to({ target: node, props: { alpha: 1 }, duration: 0.2, ease: Ease.easeOutQuad });
    TweenManager.to({ target: node.scale, props: { x: 1, y: 1 }, duration: 0.26, ease: Ease.easeOutBack });

    node.eventMode = 'static';
    node.cursor = 'pointer';
    node.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      this._collectOrder(entry, e.global);
    });
  }

  private _placeOrder(entry: OrderBubble, consoleTop: number): void {
    // 放置在中央主舞台内侧，与左右双轨宝石徽章留出充足间距
    const W = Game.logicWidth;
    const xs = [212, W - 212];
    const ys = [consoleTop - 376, consoleTop - 292];
    entry.baseY = ys[entry.slot] ?? consoleTop - 336;
    entry.node.position.set(xs[entry.slot] ?? 212, entry.baseY);
  }

  private _relayoutOrders(consoleTop: number): void {
    for (const o of this._orders) this._placeOrder(o, consoleTop);
  }

  private _collectOrder(entry: OrderBubble, globalPos: PIXI.Point): void {
    const idx = this._orders.indexOf(entry);
    if (idx >= 0) this._orders.splice(idx, 1);
    TutorialManager.registerTarget('home.first_order', this._orders[0]?.node ?? null);
    const { amount, inspirationGained } = GameState.serveOrder();
    AudioManager.play('coin_gain');
    Platform.vibrateShort('light');
    this._livingStage.triggerJoyReaction(globalPos, this._walletGlobalPos(), 6);
    const showInsp = inspirationGained > 0 && isFeatureUnlocked(GameState.save, 'side_lab');
    const floatStr = showInsp
      ? `出单 +¥${formatMoney(amount)} · 灵感+1`
      : `出单 +¥${formatMoney(amount)}`;
    this._spawnFloatText(globalPos, floatStr, 0xFFF2B2, 28);
    TweenManager.to({
      target: entry.node,
      props: { alpha: 0, y: entry.node.y - 28 },
      duration: 0.16,
      onComplete: () => entry.node.destroy({ children: true }),
    });
    this._refreshHud();
  }

  private _spawnStreetEvent(): void {
    if (this._pendingEvent) return;
    if (!isFeatureUnlocked(GameState.save, 'street_event') || !GameState.isGuideCompleted('core_loop')) return;
    const ch = currentChapter(GameState.save.netWorth);
    const pool = STREET_EVENTS.filter((ev) => ch >= ev.minChapter);
    if (!pool.length) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    this._pendingEvent = picked;

    for (const c of this._eventPinLayer.removeChildren()) c.destroy({ children: true });
    const dot = new PIXI.Graphics();
    const pin = this._makeStageIconButton(
      ICONS.event,
      '奇遇',
      () => { void this._openStreetEventModal(); },
      { dot },
    );
    dot.visible = true;
    this._eventPinLayer.addChild(pin);
    this._syncFeatureVisibility();
  }

  private _relayoutEventPin(y: number): void {
    this._eventBaseY = y;
    const child = this._eventPinLayer.children[0];
    if (child) child.position.set(56, y);
  }

  private async _openStreetEventModal(): Promise<void> {
    const ev = this._pendingEvent;
    if (!ev) return;
    this._pendingEvent = null;
    for (const c of this._eventPinLayer.removeChildren()) c.destroy({ children: true });
    this._syncFeatureVisibility();
    await DecisionModal.open(ev);
    this._refreshHud();
  }

  private _onTap(e: PIXI.FederatedPointerEvent): void {
    if (this._drawerOpen) {
      this._drawerOpen = false;
      this._quickDrawer.visible = false;
    }
    const res = GameState.tap();
    AudioManager.play(res.crit ? 'coin_gain' : 'coin_tap');
    Platform.vibrateShort('light');
    const burst = res.crit ? 14 : GameState.multiTapMult > 1 ? 10 : 7;
    this._livingStage.triggerJoyReaction(e.global, this._walletGlobalPos(), burst, res.crit);

    const showInsp = res.inspirationGained > 0 && isFeatureUnlocked(GameState.save, 'side_lab');
    const text = res.crit
      ? `✦ 暴击 +¥${formatMoney(res.amount)}${showInsp ? ' · 灵感+1' : ''}`
      : showInsp
        ? `+¥${formatMoney(res.amount)} · ✦灵感+1`
        : `+¥${formatMoney(res.amount)}`;
    const col = res.crit ? 0xFFE87C : 0xFFFFFF;
    this._spawnFloatText(e.global, text, col, res.crit ? 36 : 29);
    this._refreshHud();
  }

  private _spawnFloatText(globalPos: PIXI.Point, str: string, color: number, size: number): void {
    const p = this._floatLayer.toLocal(globalPos);
    const box = new PIXI.Container();
    const label = makeDisplayText(str, size, color, 0x5C391E, 4.6);
    label.anchor.set(0.5);
    box.addChild(label);
    box.position.set(p.x + (Math.random() - 0.5) * 24, p.y - 22);
    this._floatLayer.addChild(box);
    TweenManager.to({
      target: box,
      props: { y: box.y - 96, alpha: 0 },
      duration: 0.72,
      ease: Ease.easeOutQuad,
      onComplete: () => box.destroy({ children: true }),
    });
  }

  private _upgradeSkill(globalPos?: PIXI.Point, isRepeat = false): void {
    if (GameState.upgradeSkill(GameState.save.buyMode)) {
      AudioManager.play('upgrade');
      if (!isRepeat) Platform.vibrateShort('medium');
      this._livingStage.triggerUpgradeCelebration(globalPos, this._walletGlobalPos());
      if (globalPos) {
        this._spawnFloatText(globalPos, `✦ 手艺 Lv.${GameState.save.skillLevel}!`, 0xFFE57F, 30);
      }
    } else if (!isRepeat) {
      // 缺钱点击时直接触发一次手工制作产金并爆发撒钱喷泉
      const res = GameState.tap();
      AudioManager.play('coin_tap');
      if (globalPos) {
        this._livingStage.triggerJoyReaction(globalPos, this._walletGlobalPos(), 7, res.crit);
        this._spawnFloatText(globalPos, `+¥${formatMoney(res.amount)}`, 0xFFF4C2, 26);
      }
    }
    this._refreshHud();
  }

  private _claimQuest(): void {
    const got = GameState.claimQuest();
    if (got.cash <= 0) return;
    AudioManager.play('coin_gain');
    this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
    ToastManager.show(`✦ 目标达成 +¥${formatMoney(got.cash)} · 玫瑰+${got.roses}`, 'success');
    this._refreshHud();
  }

  private _update(dt: number): void {
    if (!this.container.visible || !this.container.parent) return;
    this._animTime += dt;

    // 驱动 Spine 苏晚爆单/自动营业律动状态
    this._livingStage.setFeverActive(GameState.feverActive || GameState.autoTapActive);
    this._livingStage.update(dt);

    // 顶栏平滑滚动印钞机：内部数值连续追赶，PIXI.Text 限制 10Hz 且仅内容变化才上传纹理（避免真机每帧 60 次 getImageData）
    const targetMoney = GameState.save.money;
    if (Math.abs(targetMoney - this._displayMoney) < 0.8) {
      this._displayMoney = targetMoney;
    } else {
      this._displayMoney += (targetMoney - this._displayMoney) * Math.min(1, dt * 14);
    }
    this._moneyTextTimer += dt;
    if (this._moneyTextTimer >= 0.1 || this._displayMoney === targetMoney) {
      this._moneyTextTimer = 0;
      this._setTextFit(this._moneyTxt, formatExactMoney(this._displayMoney), 112);
    }

    // 主升级按钮斜向扫光动画 + 长按连续狂升检测
    if (this._ctaAffordable) {
      this._ctaShimmerPhase = (this._ctaShimmerPhase + dt) % 2.5;
      if (this._ctaShimmerPhase < 0.72) {
        this._ctaShimmerBeam.visible = true;
        this._ctaShimmerBeam.x = -180 + (this._ctaShimmerPhase / 0.72) * 380;
      } else {
        this._ctaShimmerBeam.visible = false;
      }
    }
    if (this._ctaHolding) {
      this._ctaHoldElapsed += dt;
      if (this._ctaHoldElapsed >= 0.30) {
        this._ctaHoldTick += dt;
        if (this._ctaHoldTick >= 0.085) {
          this._ctaHoldTick = 0;
          this._ctaDidRepeat = true;
          this._upgradeSkill(this._ctaLastGlobal, true);
        }
      }
    }

    for (const o of this._orders) {
      o.node.y = o.baseY + Math.sin(this._animTime * 2.5 + o.phase) * 4.2;
    }
    const evPin = this._eventPinLayer.children[0];
    if (evPin) {
      evPin.y = this._eventBaseY + Math.sin(this._animTime * 3.4) * 3.8;
    }

    if (
      !this._shopSheet.isOpen
      && !this._heroPage.isOpen
      && !this._staffSheet.isOpen
      && !this._storySheet.isOpen
      && !this._outfitSheet.isOpen
      && !this._recipeLabSheet.isOpen
      && !this._dispatchSheet.isOpen
      && !this._stockSheet.isOpen
    ) {
      this._setActiveNav(0);
    }

    this._orderTimer -= dt;
    if (this._orderTimer <= 0) {
      this._orderTimer = BALANCE.orderSpawnIntervalSec;
      this._spawnCustomerOrder();
    }
    this._eventTimer -= dt;
    if (this._eventTimer <= 0) {
      this._eventTimer = BALANCE.streetEventMinSec + Math.random() * (BALANCE.streetEventMaxSec - BALANCE.streetEventMinSec);
      this._spawnStreetEvent();
    }

    if (GameState.feverActive) {
      this._feverAura.visible = true;
      this._feverAura.alpha = 0.14 + Math.sin(this._animTime * 6) * 0.05;
    } else if (this._feverAura.visible) {
      this._feverAura.visible = false;
    }

    this._hudTimer += dt;
    if (this._hudTimer >= 0.25) {
      this._hudTimer = 0;
      this._refreshHud();
    }
  }

  private _setTextFit(node: PIXI.Text, next: string, maxW?: number): boolean {
    if (node.text === next) return false;
    node.text = next;
    if (maxW !== undefined) {
      node.scale.set(1);
      if (node.width > maxW) node.scale.set(maxW / node.width);
    }
    return true;
  }

  private _drawFeverBadge(): void {
    const save = GameState.save;
    let nextTxt = '';
    if (GameState.feverActive) {
      nextTxt = `✦ 全城爆单 · 收益飙升 ${Math.ceil(GameState.feverLeftSec)}s`;
    } else if (save.feverHeat >= 0.06) {
      nextTxt = `✦ 爆单热度 ${Math.round(save.feverHeat * 100)}%`;
    }
    if (!nextTxt) {
      this._feverBadge.visible = false;
      this._lastFeverText = '';
      return;
    }
    this._feverBadge.visible = true;
    if (nextTxt === this._lastFeverText) return;
    this._lastFeverText = nextTxt;
    this._feverLabel.text = nextTxt;

    const pw = this._feverLabel.width + 38;
    this._feverBadgeBg.clear()
      .lineStyle(1.8, 0xDFB870, 0.98)
      .beginFill(0xFFFDF8, 0.98)
      .drawRoundedRect(-pw / 2, -17, pw, 34, 17)
      .endFill();
  }

  private _renderCornerCountBadge(container: PIXI.Container, count: number, fill = 0xF0554D): void {
    const normalized = count > 0 ? Math.min(100, count) : 0;
    if (this._badgeCounts.get(container) === normalized) return;
    this._badgeCounts.set(container, normalized);
    for (const c of container.removeChildren()) c.destroy({ children: true });
    if (normalized <= 0) return;
    const str = normalized > 99 ? '99+' : String(normalized);
    const txt = makeText(str, 14, 0xFFFFFF, true);
    txt.anchor.set(0.5);
    const bw = Math.max(26, txt.width + 13);
    const cx = 27;
    const cy = -36;
    const g = new PIXI.Graphics()
      .lineStyle(2.2, 0xFFFFFF, 1)
      .beginFill(fill, 1)
      .drawRoundedRect(cx - bw / 2, cy - 12, bw, 24, 12)
      .endFill();
    txt.position.set(cx, cy);
    container.addChild(g, txt);
  }

  private _refreshHud(): void {
    const save = GameState.save;
    const now = Date.now();

    const seasonPrefix = save.season > 1 ? `S${save.season}·` : '';
    this._setTextFit(this._titleTxt, `${save.skillLevel}级  ${seasonPrefix}${queenTitleFor(save.netWorth)}`, 356);

    const incVal = GameState.incomePerSec;
    const tapVal = GameState.tapValueNow;
    this._setTextFit(this._wealthTxt, `身价 ¥${formatMoney(save.netWorth)}`, 328);
    this._setTextFit(this._tapRateTxt, `点赚 +¥${formatMoney(tapVal)}/次`, 184);
    this._setTextFit(this._secRateTxt, `秒赚 +¥${formatMoney(incVal)}/秒`, 184);

    const pendingBattle = pendingBattleChapter(save);
    const goal = nextGoal(save);
    const goalRatio = pendingBattle ? 1 : (goal ? Math.max(0.18, Math.min(1, goal.progress)) : 1);
    const fillW = Math.round(356 * goalRatio);
    if (fillW !== this._lastWealthFillW) {
      this._lastWealthFillW = fillW;
      this._wealthBarFill.clear()
        .beginFill(0xF0745A, 1)
        .drawRoundedRect(114, 58, fillW, 38, 19)
        .endFill();
    }

    this._setTextFit(this._rosesTxt, String(save.roses));
    if (Math.abs(save.money - this._displayMoney) > Math.max(100, save.money * 0.5)) {
      this._displayMoney = save.money;
      this._setTextFit(this._moneyTxt, formatExactMoney(this._displayMoney), 112);
    }

    if (pendingBattle) {
      this._chapterTxt.position.set(-44, -2);
      this._setTextFit(this._chapterTxt, `第${pendingBattle.id}章 · ${pendingBattle.title}`);
      if (!this._battleBtn) {
        this._battleBtn = new Button({
          width: 92,
          height: 32,
          variant: 'rose',
          fontSize: 16,
          label: '迎战',
          onTap: () => {
            const p = pendingBattleChapter(GameState.save);
            if (p) void playChapterFlow(p).then(() => this._refreshHud());
          },
        });
        this._chapterTab.addChild(this._battleBtn);
      }
      this._battleBtn.visible = true;
      this._battleBtn.position.set(112, -2);
    } else {
      if (this._battleBtn) this._battleBtn.visible = false;
      this._chapterTxt.position.set(0, -2);
      this._setTextFit(
        this._chapterTxt,
        goal ? `${goal.label} · 目标 ¥${formatMoney(goal.target)}` : '已登顶云城首富 · 点击前往扩城',
        304,
      );
    }

    this._drawFeverBadge();

    // 高对比度皇家流光金主升级大按钮
    const skillCount = resolveSkillBuyCount(save, save.buyMode);
    const cost = skillUpgradeCostN(save.skillLevel, skillCount);
    const affordable = save.money >= cost;
    const countSuffix = skillCount > 1 ? ` +${skillCount}` : '';
    this._setTextFit(this._ctaMainTxt, `手艺升级${countSuffix}`);
    this._setTextFit(this._ctaSubTxt, `Lv.${save.skillLevel} · ¥${formatMoney(cost)}`);
    if (this._ctaAffordable !== affordable) {
      this._ctaAffordable = affordable;
      this._drawCtaSkin(affordable);
    }

    // 刷新左侧留存列角标与在线实时倒计时
    this._checkinDot.visible = canClaimCheckinToday(save, now);
    const onlineStat = nextOnlineMilestoneStatus(save, now);
    this._onlineDot.visible = onlineStat.claimableCount > 0;
    this._setTextFit(
      this._onlineSubTxt,
      onlineStat.allDone
        ? '已领完'
        : onlineStat.claimableCount > 0
          ? '可领取!'
          : formatClock(onlineStat.leftSec),
    );
    this._renderCornerCountBadge(this._dailyBadge, dailyClaimableCount(save, now), 0xFF2E4D);

    // 刷新右侧黄金 IAA 5 连柱实时角标与倒计时
    this._setTextFit(this._rush10SubTxt, `×10急单`);
    const wheelLeft = GameState.wheelLeftSec;
    this._setTextFit(this._wheelSubTxt, wheelLeft > 0 ? `×${GameState.wheelMult} ${formatClock(wheelLeft)}` : '2~10倍');
    const multiLeft = GameState.multiTapLeftSec;
    this._setTextFit(this._multiTapSubTxt, multiLeft > 0 ? `×${GameState.multiTapMult} ${formatClock(multiLeft)}` : '×4暴增');
    const autoLeft = GameState.autoTapLeftSec;
    this._setTextFit(this._autoTapSubTxt, autoLeft > 0 ? `开 ${formatClock(autoLeft)}` : '免费开');

    const phoneNews = unreadChatCount(save) + unlikedMomentCount(save);
    this._renderCornerCountBadge(this._phoneBadge, phoneNews, 0xF0554D);

    // 刷新右侧常驻三大扩充玩法大图标右上角红点/数量角标
    const insp = save.inspiration ?? 0;
    this._renderCornerCountBadge(this._labBadge, insp, 0xE46C5E);

    this._stockDot.visible = hasProfitablePosition(save)
      || ((save.insiderTokens ?? 0) > 0 && Object.keys(save.stockPositions ?? {}).length === 0 && save.money >= 500);

    const dispatchDone = hasCompletedDispatch(save, now);
    const activeCount = (save.dispatches ?? []).length;
    const canSendIdle = activeCount < 4
      && recommendDispatchTeam(save, getMissionOrFallback(save.dispatchBoard?.[0] ?? 'dp_osmanthus_pick')).length > 0;
    this._dispatchDot.visible = dispatchDone || canSendIdle;

    this._syncFeatureVisibility();
    this._refreshQuest();
    this._setNavDot('店员', isFeatureUnlocked(save, 'nav_staff') && staffHasAffordable());
    this._setNavDot('伙伴', isFeatureUnlocked(save, 'nav_hero') && HEROES.some(heroHasNews));
    this._setNavDot('剧场', !!pendingBattle || CHAPTERS.some((ch) => save.netWorth >= ch.unlockNetWorth && ch.videos.some((v) => !save.watched.includes(v))));
  }

  private _refreshQuest(): void {
    const q = GameState.quest;
    this._questCard.visible = !!q;
    if (!q) return;

    const cleanTitle = q.quest.title.replace(/^亲手/, '');
    this._setQuestIcon(q.done);
    const targetFill = q.done ? COLORS.roseDeep : COLORS.ink;
    if (this._questTitle.style.fill !== targetFill) {
      this._questTitle.style.fill = targetFill;
    }
    this._setTextFit(this._questTitle, q.done ? `✦ ${cleanTitle}（可领奖）` : cleanTitle, 312);

    this._questBar.progress = q.done ? 1 : q.current / Math.max(1, q.target);
    this._setTextFit(
      this._questProgTxt,
      q.done
        ? `点击领取 ¥${formatMoney(q.reward)} · 玫瑰+${q.roses}`
        : `${formatMoney(q.current)} / ${formatMoney(q.target)}`,
    );
  }

  private _setNavDot(key: string, on: boolean): void {
    const tab = this._navTabs.find((t) => t.key === key);
    if (tab) tab.dot.visible = on;
  }

  private async _enterFlow(): Promise<void> {
    if (this._busy) return;
    this._busy = true;
    try {
      const save = GameState.save;
      if (save.tutorialStep === 0) {
        await playStorySequence(CHAPTERS[0].videos);
        GameState.setTutorialStep(1);
        this._spawnCustomerOrder();
        this._spawnCustomerOrder();
        this._refreshHud();
        return;
      }
      await this._offlinePopup();
    } finally {
      this._busy = false;
      TutorialManager.refresh();
    }
  }

  private async _offlinePopup(): Promise<void> {
    const off = computeOffline(GameState.save, Date.now());
    if (off.seconds < OFFLINE_MIN_SEC || off.amount <= 0) {
      GameState.flush();
      return;
    }
    await OfflineModal.show(off.seconds, off.amount, () => {
      this._livingStage.triggerUpgradeCelebration(undefined, this._walletGlobalPos());
      this._pulseWalletSlot();
    });
    this._refreshHud();
  }

  private _onChapter(ch: ChapterDef): void {
    if (GameState.save.tutorialStep < TUTORIAL_DONE && ch.id >= 1) GameState.setTutorialStep(TUTORIAL_DONE);
    AudioManager.play('chapter_unlock');
    void showDialog({
      title: `第 ${ch.id} 章解锁`,
      content: `身价已碾压门槛，「${ch.title}」商战与新剧集已就绪，现在前往打脸吗？`,
      confirmText: '立即迎战',
      cancelText: '稍后',
    }).then((ok) => { if (ok) void playChapterFlow(ch).then(() => this._refreshHud()); });
  }

  private _onMeetHero(id: HeroId): void {
    const hero = heroById(id);
    AudioManager.play('meet_hero');
    ToastManager.show(`✦ 邂逅了「${hero.name} · ${hero.title}」！`, 'success');
    void playStory(hero.bondVideos[0]);
  }
}
