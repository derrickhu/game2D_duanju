/**
 * 玩法状态门面：UI 只通过这里改存档。
 * 负责每帧结算挂机收益（含江叙白自动接单与股市定时跳动）、跨门槛发解锁事件、爆单状态与定时存盘。
 */
import { BALANCE } from '@/data/balance';
import type { StaffId } from '@/data/staff';
import type { StockId } from '@/data/stocks';
import type { HeroId } from '@/data/story';
import type { StreetEventDef } from '@/data/streetEvents';
import type { AreaId, OutfitId, ShopId } from '@/data/world';
import { TUTORIAL_STEPS, analytics } from '@/analytics';
import { EV } from '@/config/events';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { CloudSyncManager } from '@/managers/CloudSyncManager';
import { SaveManager } from '@/managers/SaveManager';
import * as A from '@/sim/actions';
import { computeSynergies, incomePerSec, isFeverActive, tapValue, type EmpireSynergies } from '@/sim/economy';
import { syncNewlyUnlockedFeatures, type FeatureId } from '@/sim/featureUnlocks';
import {
  activateAutoTap,
  activateMultiTap,
  activeMultiTapMultiplier,
  activeWheelMultiplier,
  autoTapTimeLeftSec,
  claimFortuneRush,
  computeFortuneRushBase,
  isAutoTapActive,
  multiTapTimeLeftSec,
  spinIncomeWheel,
  wheelTimeLeftSec,
  type WheelSpinResult,
} from '@/sim/iaaBoostSim';
import { claimQuest, currentQuest, type QuestProgress } from '@/sim/quests';
import {
  claimCheckinToday,
  claimDailyChest,
  claimDailyTask,
  claimOnlineMilestone,
  recordDailyProgress,
  resolveStagePartners,
  tickOnlineSeconds,
  type CheckinClaimResult,
  type OnlineClaimResult,
} from '@/sim/retentionSim';
import type { BuyMode, GameSave, StagePartnerSlot } from '@/sim/save';
import { crossedThresholds } from '@/sim/unlocks';
import { IAA_BALANCE } from '@/data/balance';

const AUTOSAVE_MS = 10_000;
/** 被动秒赚/自动营业产生的余额广播节流间隔（ms），避免每帧 60 次触发全页 UI 重算与文字上传 */
const PASSIVE_MONEY_EMIT_MS = 240;

class GameStateClass {
  private _lastSaveAt = 0;
  private _lastMoneyEmitAt = 0;
  private _moneyEmitDirty = false;
  private _tapTimes: number[] = [];
  private _comboUntil = 0;
  private _autoTapAcc = 0;
  private _started = false;
  private _resetting = false;

  get save(): GameSave {
    return SaveManager.data;
  }

  get incomePerSec(): number {
    return incomePerSec(this.save, Date.now());
  }

  get tapValueNow(): number {
    return tapValue(this.save, Date.now(), this.comboActive);
  }

  get wheelMult(): number {
    return activeWheelMultiplier(this.save, Date.now());
  }

  get wheelLeftSec(): number {
    return wheelTimeLeftSec(this.save, Date.now());
  }

  get multiTapMult(): number {
    return activeMultiTapMultiplier(this.save, Date.now());
  }

  get multiTapLeftSec(): number {
    return multiTapTimeLeftSec(this.save, Date.now());
  }

  get autoTapActive(): boolean {
    return isAutoTapActive(this.save, Date.now());
  }

  get autoTapLeftSec(): number {
    return autoTapTimeLeftSec(this.save, Date.now());
  }

  get activeStagePartners(): StagePartnerSlot[] {
    return resolveStagePartners(this.save);
  }

  get synergies(): EmpireSynergies {
    return computeSynergies(this.save);
  }

  get comboActive(): boolean {
    return Date.now() < this._comboUntil;
  }

  get feverActive(): boolean {
    return isFeverActive(this.save, Date.now());
  }

  get feverLeftSec(): number {
    return Math.max(0, (this.save.feverUntil - Date.now()) / 1000);
  }

  start(): void {
    if (this._started) return;
    this._started = true;
    this._lastSaveAt = Date.now();
    Game.ticker.add(() => this._update(Game.ticker.deltaMS / 1000));
  }

  tap(): A.InteractiveTapResult {
    const now = Date.now();
    this._tapTimes = this._tapTimes.filter((t) => now - t < 1000);
    this._tapTimes.push(now);
    if (this._tapTimes.length >= BALANCE.comboTapsPerSec) {
      this._comboUntil = now + BALANCE.comboDurationSec * 1000;
    }
    const r = this._mutate(() => {
      const res = A.tapInteractive(this.save, now, this.comboActive);
      recordDailyProgress(this.save, 'tap', 1, now);
      return res;
    });
    if (r.feverTriggered) EventBus.emit(EV.feverChanged, true);
    return r;
  }

  serveOrder(): { amount: number; feverTriggered: boolean; inspirationGained: number } {
    const now = Date.now();
    const r = this._mutate(() => {
      const res = A.serveCustomerOrder(this.save, now);
      recordDailyProgress(this.save, 'order', 1, now);
      return res;
    });
    if (r.feverTriggered) EventBus.emit(EV.feverChanged, true);
    return r;
  }

  setBuyMode(mode: BuyMode): void {
    if (this.save.buyMode === mode) return;
    this.save.buyMode = mode;
    EventBus.emit(EV.saveChanged);
  }

  buyShop(id: ShopId, count: number | 'max' | BuyMode = this.save.buyMode): A.BuyShopResult | null {
    const now = Date.now();
    const r = this._mutate(() => {
      const res = A.buyShop(this.save, id, count);
      if (res) recordDailyProgress(this.save, 'upgrade', 1, now);
      return res;
    });
    if (r) {
      EventBus.emit(EV.shopChanged, id);
      if (r.metHero) {
        EventBus.emit(EV.heroChanged, r.metHero, true);
        EventBus.emit(EV.stageConfigChanged);
      }
    }
    return r;
  }

  upgradeStaff(id: StaffId, mode: number | BuyMode = this.save.buyMode): A.StaffUpgradeResult | null {
    const now = Date.now();
    const r = this._mutate(() => {
      const res = A.upgradeStaff(this.save, id, mode);
      if (res) recordDailyProgress(this.save, 'upgrade', 1, now);
      return res;
    });
    if (r) {
      EventBus.emit(EV.staffChanged, id, r);
      if (r.hired) EventBus.emit(EV.stageConfigChanged);
    }
    return r;
  }

  get quest(): QuestProgress | null {
    return currentQuest(this.save);
  }

  claimQuest(): { cash: number; roses: number } {
    const p = currentQuest(this.save);
    if (!p || !p.done) return { cash: 0, roses: 0 };
    const questIndex = this.save.questIndex;
    const questType = p.quest.goal.kind;
    const title = p.quest.title;
    const roses = p.roses;
    const cash = this._mutate(() => claimQuest(this.save));
    if (cash > 0) {
      EventBus.emit(EV.questChanged);
      this.flush();
      analytics.trackQuestComplete(`q${questIndex}`, questType, { title });
      const next = currentQuest(this.save);
      if (next) {
        analytics.trackQuestStart(`q${this.save.questIndex}`, next.quest.goal.kind, { title: next.quest.title });
      }
    }
    return { cash, roses: cash > 0 ? roses : 0 };
  }

  upgradeSkill(mode: number | BuyMode = this.save.buyMode): boolean {
    const now = Date.now();
    return this._mutate(() => {
      const ok = A.upgradeSkill(this.save, mode);
      if (ok) recordDailyProgress(this.save, 'upgrade', 1, now);
      return ok;
    });
  }

  investBond(heroId: HeroId): boolean {
    const ok = this._mutate(() => A.investBond(this.save, heroId));
    if (ok) EventBus.emit(EV.heroChanged, heroId, false);
    return ok;
  }

  resolveStreetEvent(event: StreetEventDef, optionIdx: 0 | 1 | 2): A.StreetEventResolution {
    const r = this._mutate(() => A.resolveStreetEvent(this.save, event, optionIdx, Date.now()));
    if (r.feverTriggered) EventBus.emit(EV.feverChanged, true);
    this.flush();
    return r;
  }

  clearChapterBattle(chapterId: number): number {
    const roses = this._mutate(() => A.clearChapterBattle(this.save, chapterId));
    if (roses > 0) this.flush();
    return roses;
  }

  winAreaCrown(areaId: AreaId): ReturnType<typeof A.winAreaCrownBattle> {
    const res = this._mutate(() => A.winAreaCrownBattle(this.save, areaId));
    if (res) {
      EventBus.emit(EV.areaCrownChanged, areaId);
      EventBus.emit(EV.shopChanged, null);
      this.flush();
    }
    return res;
  }

  claimChapterClimax(chapterId: number, choice: 'A' | 'B'): number {
    const roses = this._mutate(() => A.claimChapterClimax(this.save, chapterId, choice));
    if (roses > 0) this.flush();
    return roses;
  }

  // ---- 招牌爆品研发室 ----
  craftRecipe(baseId: string, soulId: string, hypeId: string): A.CraftRecipeResult | null {
    const res = this._mutate(() => A.craftRecipe(this.save, baseId, soulId, hypeId));
    if (res) {
      recordDailyProgress(this.save, 'interact', 1, Date.now());
      EventBus.emit(EV.recipeChanged);
      EventBus.emit(EV.shopChanged, null);
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return res;
  }

  buyInspiration(): boolean {
    const ok = this._mutate(() => A.buyInspiration(this.save));
    if (ok) {
      EventBus.emit(EV.recipeChanged);
      this.flush();
    }
    return ok;
  }

  equipShopRecipe(shopId: ShopId, comboKey: string | null): boolean {
    const ok = this._mutate(() => A.equipShopRecipe(this.save, shopId, comboKey));
    if (ok) {
      EventBus.emit(EV.recipeChanged);
      EventBus.emit(EV.shopChanged, shopId);
      this.flush();
    }
    return ok;
  }

  // ---- 店员专长驻店 & 商业外勤差遣 ----
  assignShopManager(shopId: ShopId, staffId: StaffId | null): boolean {
    const ok = this._mutate(() => A.assignShopManager(this.save, shopId, staffId));
    if (ok) {
      EventBus.emit(EV.dispatchChanged);
      EventBus.emit(EV.shopChanged, shopId);
      this.flush();
    }
    return ok;
  }

  startDispatch(slotIdx: number, missionId: string, staffIds: StaffId[]): boolean {
    const ok = this._mutate(() => A.startStaffDispatch(this.save, slotIdx, missionId, staffIds, Date.now()));
    if (ok) {
      recordDailyProgress(this.save, 'interact', 1, Date.now());
      EventBus.emit(EV.dispatchChanged);
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return ok;
  }

  claimDispatch(slotIdx: number): A.DispatchClaimResult | null {
    const res = this._mutate(() => A.claimStaffDispatch(this.save, slotIdx, Date.now()));
    if (res) {
      EventBus.emit(EV.dispatchChanged);
      this.flush();
    }
    return res;
  }

  refreshDispatchBoard(): void {
    A.refreshDispatchBoard(this.save);
    EventBus.emit(EV.dispatchChanged);
    this.flush();
  }

  // ---- 晚星风投 · 股市做空操盘 ----
  tradeStock(stockId: StockId, direction: 'long' | 'short', budgetRatio: number): ReturnType<typeof A.tradeStock> {
    const res = this._mutate(() => A.tradeStock(this.save, stockId, direction, budgetRatio));
    if (res.ok) {
      EventBus.emit(EV.stockChanged);
      this.flush();
    }
    return res;
  }

  settleStock(stockId: StockId): ReturnType<typeof A.settleStock> {
    const res = this._mutate(() => A.settleStock(this.save, stockId));
    if (res.ok) {
      EventBus.emit(EV.stockChanged);
      this.flush();
    }
    return res;
  }

  spendInsiderToken(): boolean {
    const ok = this._mutate(() => A.spendInsiderToken(this.save, Date.now()));
    if (ok) {
      EventBus.emit(EV.stockChanged);
      this.flush();
    }
    return ok;
  }

  replyChat(threadId: string, optionIdx: 0 | 1): number {
    const roses = this._mutate(() => A.replyChat(this.save, threadId, optionIdx));
    if (roses > 0) {
      recordDailyProgress(this.save, 'interact', 1, Date.now());
      EventBus.emit(EV.chatChanged);
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return roses;
  }

  likeMoment(postId: string): number {
    const roses = this._mutate(() => A.likeMoment(this.save, postId));
    if (roses > 0) {
      recordDailyProgress(this.save, 'interact', 1, Date.now());
      EventBus.emit(EV.chatChanged);
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return roses;
  }

  prestigeSeason(): boolean {
    const ok = A.prestigeSeason(this.save, Date.now());
    if (ok) {
      EventBus.emit(EV.seasonChanged, this.save.season);
      EventBus.emit(EV.saveChanged);
      EventBus.emit(EV.moneyChanged);
      EventBus.emit(EV.rosesChanged);
      EventBus.emit(EV.shopChanged, null);
      this.flush();
    }
    return ok;
  }

  claimOffline(multiplier: number): number {
    const { amount } = A.computeOffline(this.save, Date.now());
    const total = amount * multiplier;
    this._mutate(() => A.earn(this.save, total));
    this.save.lastActiveAt = Date.now();
    return total;
  }

  claimRushOrder(): number {
    return this._mutate(() => A.claimRushOrder(this.save, Date.now()));
  }

  startLiveBoost(): void {
    A.startLiveBoost(this.save, Date.now());
    EventBus.emit(EV.boostChanged);
    this.flush();
  }

  // ---- P0 IAA 黄金 5 联与留存闭环 ----
  fortuneRushBaseAmount(): number {
    return computeFortuneRushBase(this.save, Date.now());
  }

  claimFortuneRush(multiplier: 1 | 10): number {
    const now = Date.now();
    const got = this._mutate(() => {
      const amt = claimFortuneRush(this.save, now, multiplier);
      if (multiplier === 10) recordDailyProgress(this.save, 'ad', 1, now);
      return amt;
    });
    EventBus.emit(EV.iaaChanged);
    EventBus.emit(EV.retentionChanged);
    this.flush();
    return got;
  }

  spinIncomeWheel(): WheelSpinResult {
    const now = Date.now();
    const res = this._mutate(() => {
      const r = spinIncomeWheel(this.save, now);
      recordDailyProgress(this.save, 'ad', 1, now);
      return r;
    });
    EventBus.emit(EV.boostChanged);
    EventBus.emit(EV.iaaChanged);
    EventBus.emit(EV.retentionChanged);
    this.flush();
    return res;
  }

  activateMultiTap(mode: 'free' | 'ad'): { mult: number; durationSec: number } {
    const now = Date.now();
    const res = this._mutate(() => {
      const r = activateMultiTap(this.save, mode, now);
      if (mode === 'ad') recordDailyProgress(this.save, 'ad', 1, now);
      return r;
    });
    EventBus.emit(EV.iaaChanged);
    EventBus.emit(EV.retentionChanged);
    this.flush();
    return res;
  }

  activateAutoTap(): { durationSec: number } {
    const now = Date.now();
    const res = this._mutate(() => {
      const r = activateAutoTap(this.save, now);
      recordDailyProgress(this.save, 'ad', 1, now);
      return r;
    });
    EventBus.emit(EV.iaaChanged);
    EventBus.emit(EV.retentionChanged);
    this.flush();
    return res;
  }

  claimCheckin(mult: 1 | 2 = 1): CheckinClaimResult | null {
    const now = Date.now();
    const res = this._mutate(() => {
      const r = claimCheckinToday(this.save, now, mult);
      if (r && mult === 2) recordDailyProgress(this.save, 'ad', 1, now);
      return r;
    });
    if (res) {
      EventBus.emit(EV.retentionChanged);
      EventBus.emit(EV.saveChanged);
      this.flush();
    }
    return res;
  }

  claimOnlineReward(idx: number, mult: 1 | 2 = 1): OnlineClaimResult | null {
    const now = Date.now();
    const res = this._mutate(() => {
      const r = claimOnlineMilestone(this.save, idx, now, mult);
      if (r && mult === 2) recordDailyProgress(this.save, 'ad', 1, now);
      return r;
    });
    if (res) {
      EventBus.emit(EV.retentionChanged);
      EventBus.emit(EV.iaaChanged);
      this.flush();
    }
    return res;
  }

  claimDailyTask(taskId: string): { cash: number; roses: number; activity: number } | null {
    const now = Date.now();
    const res = this._mutate(() => claimDailyTask(this.save, taskId, now));
    if (res) {
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return res;
  }

  claimDailyChest(threshold: number): { cash: number; roses: number; inspiration: number } | null {
    const now = Date.now();
    const res = this._mutate(() => claimDailyChest(this.save, threshold, now));
    if (res) {
      EventBus.emit(EV.retentionChanged);
      this.flush();
    }
    return res;
  }

  recordDailyInteract(): void {
    recordDailyProgress(this.save, 'interact', 1, Date.now());
    EventBus.emit(EV.retentionChanged);
  }

  setStagePartners(slots: StagePartnerSlot[]): void {
    this.save.stagePartners = slots.slice(0, 2);
    this.save.stagePartnersManual = true;
    EventBus.emit(EV.stageConfigChanged);
    this.flush();
  }

  setStageDanceOn(on: boolean): void {
    this.save.stageDanceOn = on;
    EventBus.emit(EV.stageConfigChanged);
    this.flush();
  }

  markWatched(videoId: string): void {
    if (A.markWatched(this.save, videoId)) {
      EventBus.emit(EV.videoWatched, videoId);
      this.flush();
    }
  }

  unlockByAd(videoId: string): void {
    A.unlockByAd(this.save, videoId);
    this.flush();
  }

  unlockOutfitByAd(id: OutfitId): void {
    A.unlockByAd(this.save, `outfit:${id}`);
    this.save.outfit = id;
    EventBus.emit(EV.moneyChanged);
    EventBus.emit(EV.saveChanged);
    this.flush();
  }

  setOutfit(id: OutfitId): void {
    this.save.outfit = id;
    EventBus.emit(EV.saveChanged);
  }

  setTutorialStep(step: number): void {
    if (this.save.tutorialStep === step) return;
    this.save.tutorialStep = step;
    EventBus.emit(EV.tutorialStepChanged, step);
    this.flush();
    if (step === 1) {
      analytics.trackTutorialStep(TUTORIAL_STEPS.prologue, { stepIndex: 1 });
      const quest = currentQuest(this.save);
      if (quest && this.save.questIndex === 0) {
        analytics.trackQuestStart('q0', quest.quest.goal.kind, { title: quest.quest.title });
      }
    } else if (step >= 99) {
      analytics.trackTutorialStep(TUTORIAL_STEPS.completed, { stepIndex: 7 });
      EventBus.emit(EV.tutorialCompleted);
    }
  }

  markGuideCompleted(guideId: string): void {
    if (!Array.isArray(this.save.completedGuides)) this.save.completedGuides = [];
    if (this.save.completedGuides.includes(guideId)) return;
    this.save.completedGuides.push(guideId);
    this.flush();
  }

  isGuideCompleted(guideId: string): boolean {
    return Boolean(this.save.completedGuides?.includes(guideId));
  }

  gmAddMoney(): number {
    const amount = this._mutate(() => A.gmAddMoney(this.save));
    EventBus.emit(EV.recipeChanged);
    EventBus.emit(EV.stockChanged);
    EventBus.emit(EV.saveChanged);
    this.flush();
    return amount;
  }

  gmUnlockAllVideos(): void {
    A.gmUnlockAllVideos(this.save);
    const newly = syncNewlyUnlockedFeatures(this.save);
    if (newly.length) EventBus.emit(EV.featureUnlocked, newly);
    EventBus.emit(EV.moneyChanged);
    EventBus.emit(EV.rosesChanged);
    EventBus.emit(EV.shopChanged, null);
    EventBus.emit(EV.saveChanged);
    this.flush();
  }

  /** GM 一键清空存档（同步清空内存、本地缓存及云端旧档） */
  async gmResetSave(): Promise<void> {
    this._resetting = true;
    this._tapTimes = [];
    this._comboUntil = 0;
    this._autoTapAcc = 0;
    this._lastSaveAt = Date.now();
    SaveManager.reset();
    if (CloudSyncManager.enabled) {
      try {
        await CloudSyncManager.flushNow('gm-reset');
      } catch (e) {
        console.warn('[GM] 重置存档同步云端失败:', e);
      }
    }
    EventBus.emit(EV.moneyChanged);
    EventBus.emit(EV.rosesChanged);
    EventBus.emit(EV.inspirationChanged);
    EventBus.emit(EV.shopChanged, null);
    EventBus.emit(EV.staffChanged);
    EventBus.emit(EV.recipeChanged);
    EventBus.emit(EV.dispatchChanged);
    EventBus.emit(EV.stockChanged);
    EventBus.emit(EV.saveChanged);
    console.log(`[GM] 存档已清空 openid=${CloudSyncManager.openId || '(无)'} userId=${CloudSyncManager.userId || '(本地)'}`);
  }

  flush(): void {
    if (this._resetting) return;
    this.save.lastActiveAt = Date.now();
    SaveManager.flush();
    this._lastSaveAt = Date.now();
  }

  private _update(dtSec: number): void {
    const dt = Math.min(dtSec, 1);
    const now = Date.now();
    const prevStockTick = this.save.stockNextTickAt;
    this._mutate(() => {
      A.tick(this.save, dt, now);
      tickOnlineSeconds(this.save, dt, now);
    }, { throttleMoney: true, now });
    if (this.save.stockNextTickAt !== prevStockTick) {
      EventBus.emit(EV.stockChanged);
    }
    // 自动营业管家脉冲：每秒自动触发 5 次真实点击产金 + 派发舞台撒钱动效事件
    if (isAutoTapActive(this.save, now)) {
      this._autoTapAcc += dt;
      const interval = 1 / IAA_BALANCE.autoTapRatePerSec;
      while (this._autoTapAcc >= interval) {
        this._autoTapAcc -= interval;
        const r = this._mutate(() => {
          const tapRes = A.tapInteractive(this.save, now, false);
          recordDailyProgress(this.save, 'tap', 1, now);
          return tapRes;
        }, { throttleMoney: true, now });
        EventBus.emit(EV.autoTapPulse, r);
      }
    } else {
      this._autoTapAcc = 0;
    }
    if (this._moneyEmitDirty && now - this._lastMoneyEmitAt >= PASSIVE_MONEY_EMIT_MS) {
      this._moneyEmitDirty = false;
      this._lastMoneyEmitAt = now;
      EventBus.emit(EV.moneyChanged);
    }
    if (now - this._lastSaveAt > AUTOSAVE_MS) this.flush();
  }

  private _mutate<T>(fn: () => T, opts?: { throttleMoney?: boolean; now?: number }): T {
    const before = this.save.netWorth;
    const moneyBefore = this.save.money;
    const rosesBefore = this.save.roses;
    const inspBefore = this.save.inspiration;
    const result = fn();
    if (this.save.money !== moneyBefore) {
      if (opts?.throttleMoney) {
        this._moneyEmitDirty = true;
      } else {
        this._moneyEmitDirty = false;
        this._lastMoneyEmitAt = opts?.now ?? Date.now();
        EventBus.emit(EV.moneyChanged);
      }
    }
    if (this.save.roses !== rosesBefore) EventBus.emit(EV.rosesChanged);
    if (this.save.inspiration !== inspBefore) EventBus.emit(EV.inspirationChanged);
    if (this.save.netWorth > before) this._emitCrossed(before, this.save.netWorth);
    if (!opts?.throttleMoney || this.save.netWorth > before) {
      const newlyUnlocked: FeatureId[] = syncNewlyUnlockedFeatures(this.save);
      if (newlyUnlocked.length > 0) {
        EventBus.emit(EV.featureUnlocked, newlyUnlocked);
        EventBus.emit(EV.saveChanged);
      }
    }
    return result;
  }

  private _emitCrossed(before: number, after: number): void {
    const c = crossedThresholds(before, after);
    for (const ch of c.chapters) EventBus.emit(EV.chapterUnlocked, ch);
    for (const area of c.areas) EventBus.emit(EV.areaUnlocked, area);
    for (const o of c.outfits) EventBus.emit(EV.outfitUnlocked, o);
    if (c.shops.length) EventBus.emit(EV.shopChanged, null);
  }
}

export const GameState = new GameStateClass();
