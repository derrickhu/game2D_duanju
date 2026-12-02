/**
 * 全局新手指引与渐进式功能开启编排中心（`TutorialManager`）：
 * 1. 动态锚点注册表（零硬编码坐标，各页面直接注册真实按钮引用）；
 * 2. 开局前 2 分钟「核心 5 步经营闭环」聚光灯强引导（点单 → 领启动金 → 升手艺 → 开甜品摊遇陆屿 → 招阿北进店驻守）；
 * 3. 中后期 4 套新玩法「✦ 开启贺卡 + 飞入侧边栏 + 1~2 步首秀微引导」（研发工坊 / 恶人商战 / 商业外勤 / 股市做空）。
 */
import type * as PIXI from 'pixi.js';
import { TUTORIAL_STEPS, analytics } from '@/analytics';
import { EV } from '@/config/events';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { ToastManager } from '@/core/ToastManager';
import { GameState } from '@/managers/GameState';
import { TUTORIAL_DONE } from '@/managers/SaveManager';
import { isStoryBusy } from '@/services/StoryService';
import {
  FEATURE_UNLOCK_META,
  isFeatureUnlocked,
  type FeatureId,
  type GuideId,
} from '@/sim/featureUnlocks';
import { FeatureUnlockModal } from '@/ui/FeatureUnlockModal';
import { TutorialOverlay, type TutorialVisualSpec } from '@/ui/TutorialOverlay';

interface UIHostBridge {
  isHomeIdle: () => boolean;
  isBlockingPopupOpen: () => boolean;
  isShopMapOpen: () => boolean;
  isShopInteriorOpen: () => boolean;
  isStaffSheetOpen: () => boolean;
  isRecipeLabOpen: () => boolean;
  isDispatchOpen: () => boolean;
  isStockOpen: () => boolean;
  isBattleOpen: () => boolean;
  isStaffPickerOpen: () => boolean;
  openFeatureEntry: (featureId: FeatureId) => void;
}

class TutorialManagerClass {
  private readonly _anchors = new Map<string, PIXI.DisplayObject>();
  private _overlay: TutorialOverlay | null = null;
  private _unlockModal: FeatureUnlockModal | null = null;
  private _host: UIHostBridge | null = null;

  private readonly _ceremonyQueue: FeatureId[] = [];
  private _activeMicroGuide: GuideId | null = null;
  private _trackedStepIds = new Set<string>();
  private _bound = false;
  private _pollAcc = 0;

  init(host: UIHostBridge): void {
    this._host = host;
    if (!this._overlay) {
      this._overlay = new TutorialOverlay(
        (id) => this.getTarget(id),
        () => !isStoryBusy() && !(this._host?.isBlockingPopupOpen() ?? false) && !(this._unlockModal?.isShowing ?? false),
      );
    }
    if (!this._unlockModal) {
      this._unlockModal = new FeatureUnlockModal((id) => this.getTarget(id));
    }

    if (!this._bound) {
      this._bound = true;
      EventBus.on(EV.featureUnlocked, (newly: FeatureId[]) => {
        this._enqueueCeremonies(newly);
        this.refresh();
      });
      const onStateChange = (): void => this.refresh();
      EventBus.on(EV.moneyChanged, onStateChange);
      EventBus.on(EV.saveChanged, onStateChange);
      EventBus.on(EV.shopChanged, onStateChange);
      EventBus.on(EV.staffChanged, onStateChange);
      EventBus.on(EV.recipeChanged, onStateChange);
      EventBus.on(EV.dispatchChanged, onStateChange);
      EventBus.on(EV.stockChanged, onStateChange);
      EventBus.on(EV.tutorialStepChanged, onStateChange);

      Game.ticker.add(() => {
        this._pollAcc += Game.ticker.deltaMS / 1000;
        if (this._pollAcc >= 0.25) {
          this._pollAcc = 0;
          this.refresh();
        }
      });
    }

    this.refresh();
  }

  registerTarget(id: string, node: PIXI.DisplayObject | null): void {
    if (!node) {
      this._anchors.delete(id);
    } else {
      this._anchors.set(id, node);
    }
  }

  getTarget(id: string): PIXI.DisplayObject | null {
    const node = this._anchors.get(id) ?? null;
    if (node && node.destroyed) {
      this._anchors.delete(id);
      return null;
    }
    return node;
  }

  /** 当恶人商战首次打开时由 `BusinessBattleModal` 主动唤起 1 步克制微引导 */
  notifyBattleOpened(): void {
    if (!GameState.isGuideCompleted('guide_battle')) {
      this._activeMicroGuide = 'guide_battle';
      this.refresh();
    }
  }

  notifyBattleCardPlayed(): void {
    if (!GameState.isGuideCompleted('guide_battle')) {
      this._completeMicroGuide('guide_battle', TUTORIAL_STEPS.guide_battle, 9, 'done');
    }
  }

  private _enqueueCeremonies(newly: FeatureId[]): void {
    for (const id of newly) {
      const meta = FEATURE_UNLOCK_META[id];
      if (!meta?.ceremonyPopup) continue;
      if (!this._ceremonyQueue.includes(id)) {
        this._ceremonyQueue.push(id);
      }
    }
  }

  refresh(): void {
    if (!this._host || !this._overlay || !this._unlockModal) return;
    const save = GameState.save;

    // 序章尚未播放完成时不展示任何教学层
    if (save.tutorialStep === 0 || isStoryBusy()) {
      this._overlay.hide();
      return;
    }

    if (this._unlockModal.isShowing || this._host.isBlockingPopupOpen()) {
      this._overlay.hide();
      return;
    }

    // 1. 优先检查开局核心 5 步闭环
    if (!GameState.isGuideCompleted('core_loop')) {
      const coreSpec = this._computeCoreLoopStep();
      if (coreSpec) {
        this._overlay.showStep(coreSpec);
        return;
      }
    }

    // 2. 若有待弹出的「✦ 新玩法开启」仪式贺卡，且当前处于主界面空闲态，立即弹出贺卡！
    if (this._ceremonyQueue.length > 0 && this._host.isHomeIdle()) {
      this._overlay.hide();
      const nextFeature = this._ceremonyQueue.shift()!;
      this._unlockModal.show(nextFeature, (fId, goNow) => {
        const meta = FEATURE_UNLOCK_META[fId];
        if (goNow) {
          if (meta.microGuideId && !GameState.isGuideCompleted(meta.microGuideId)) {
            this._activeMicroGuide = meta.microGuideId;
          }
          this._host?.openFeatureEntry(fId);
        } else if (meta.microGuideId && !GameState.isGuideCompleted(meta.microGuideId)) {
          // 稍后探索时记录待触发微引导，等玩家点开对应页面时自动浮现 1 步指引
          this._activeMicroGuide = null;
        }
        this.refresh();
      });
      return;
    }

    // 3. 检查 4 大进阶系统的 1~2 步首秀微引导
    const microSpec = this._computeMicroGuideStep();
    if (microSpec) {
      this._overlay.showStep(microSpec);
      return;
    }

    this._overlay.hide();
  }

  private _trackOnce(stepId: string, stepIndex: number, status: 'done' | 'skip' = 'done'): void {
    const key = `${stepId}:${status}`;
    if (this._trackedStepIds.has(key)) return;
    this._trackedStepIds.add(key);
    analytics.trackTutorialStep(stepId, { stepIndex, status });
  }

  private _skipCoreLoop(): void {
    GameState.markGuideCompleted('core_loop');
    if (GameState.save.tutorialStep < TUTORIAL_DONE) {
      GameState.setTutorialStep(TUTORIAL_DONE);
    }
    this._trackOnce(TUTORIAL_STEPS.completed, 7, 'skip');
    this._overlay?.hide();
    ToastManager.show('已跳过基础指引，跟随左下角主线目标即可逐步解锁全部玩法！');
  }

  private _completeMicroGuide(
    guideId: GuideId,
    analyticsStepId: string,
    stepIndex: number,
    status: 'done' | 'skip',
  ): void {
    GameState.markGuideCompleted(guideId);
    if (this._activeMicroGuide === guideId) this._activeMicroGuide = null;
    this._trackOnce(analyticsStepId, stepIndex, status);
    this._overlay?.hide();
  }

  private _computeCoreLoopStep(): TutorialVisualSpec | null {
    const save = GameState.save;
    const host = this._host!;
    const stallLv = save.shops.stall ?? 0;
    const abeiLv = save.staff.abei ?? 0;
    const hasStallMgr = Boolean(save.shopManagers?.stall);

    // 若玩家已完成最后一步（阿北已驻守甜品摊），圆满收官！
    if (stallLv >= 1 && abeiLv >= 1 && hasStallMgr) {
      this._trackOnce(TUTORIAL_STEPS.assign_first_manager, 6, 'done');
      GameState.markGuideCompleted('core_loop');
      if (save.tutorialStep < TUTORIAL_DONE) {
        GameState.setTutorialStep(TUTORIAL_DONE);
      }
      ToastManager.show('✦ 门店经营闭环达成！继续将甜品摊升至 Lv.5 即可开启「爆品研发工坊」！', 'success');
      return null;
    }

    const q = GameState.quest;

    // Step 1：制作首炉招牌甜品 6 次（点击前景点单气泡或柜台）
    if (save.questIndex === 0 && q && !q.done) {
      const hasOrderAnchor = Boolean(this.getTarget('home.first_order')?.worldVisible);
      return {
        stepKey: hasOrderAnchor ? 'core_1_order' : 'core_1_stage',
        anchorId: hasOrderAnchor ? 'home.first_order' : 'home.stage_center',
        speakerTitle: '苏晚 · 夜市支摊 (1/5)',
        message: hasOrderAnchor
          ? '外婆的木摊刚支起来！轻点顾客【点单气泡】立即高倍率出单赚第一桶金！'
          : '继续轻触甜品柜台亲手制作糕点，攒满左下角首单进度！',
        pad: 12,
        radius: 26,
        spotlight: hasOrderAnchor,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    // Step 2：领取首笔启动资金 ¥200
    if (save.questIndex === 0 && q?.done) {
      this._trackOnce(TUTORIAL_STEPS.first_orders, 2, 'done');
      return {
        stepKey: 'core_2_claim_q0',
        anchorId: 'home.quest_card',
        speakerTitle: '第一桶金到账 (2/5)',
        message: '漂亮！完成左下角主线小目标都会奖励大笔启动金与心动玫瑰，点击领奖！',
        pad: 8,
        radius: 22,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    // Step 3：升级主理人手艺 Lv.1 -> Lv.2（花费 ¥50，剩余 ¥150+ 足够开甜品摊）
    if (stallLv === 0 && save.skillLevel < 2) {
      this._trackOnce(TUTORIAL_STEPS.claim_first_quest, 3, 'done');
      return {
        stepKey: 'core_3_skill',
        anchorId: 'home.skill_cta',
        speakerTitle: '精进点心手艺 (3/5)',
        message: '先花 ¥50 升级外婆传下的点心手艺，每次点击和出单收入都会暴涨！',
        pad: 10,
        radius: 26,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    // Step 4：打开「产业」挂牌首家【甜品摊】（花费 ¥100，触发邂逅陆屿）
    if (stallLv === 0) {
      this._trackOnce(TUTORIAL_STEPS.upgrade_skill, 4, 'done');
      if (!host.isShopMapOpen()) {
        return {
          stepKey: 'core_4_open_shop_tab',
          anchorId: 'home.nav_shop',
          speakerTitle: '挂牌首家门店 (4/5)',
          message: '底栏「产业」已解锁！快进去花 ¥100 正式挂牌晚星甜品摊，开启每秒自动进账！',
          pad: 6,
          radius: 22,
          onSkip: () => this._skipCoreLoop(),
        };
      }
      return {
        stepKey: 'core_4_buy_stall',
        anchorId: 'shop_map.stall_buy_btn',
        speakerTitle: '挂牌首家门店 (4/5)',
        message: '点击「新店开业 · ¥100」，开启自动躺赚并邂逅第一位命运合伙人！',
        pad: 8,
        radius: 22,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    // Step 5：录用首位店员阿北（¥250）并进店实景委任为驻店店长！
    this._trackOnce(TUTORIAL_STEPS.open_first_shop, 5, 'done');

    if (abeiLv === 0) {
      // 若现金还差一点（未领「挂牌甜品摊」¥300 奖金），引导回主界面领任务奖！
      if (save.money < 250) {
        if (host.isShopMapOpen()) {
          return {
            stepKey: 'core_5_back_from_map',
            anchorId: 'shop_map.back_btn',
            speakerTitle: '领取开业贺礼 (5/5)',
            message: '甜品摊已开始每秒自动赚钱！点左上「返回」回主界面领取 ¥300 开业奖金！',
            pad: 8,
            radius: 20,
            onSkip: () => this._skipCoreLoop(),
          };
        }
        if (q?.done) {
          return {
            stepKey: 'core_5_claim_q1',
            anchorId: 'home.quest_card',
            speakerTitle: '领取开业贺礼 (5/5)',
            message: '点击领取「挂牌甜品摊」¥300 奖金，去招募第一位帅哥店员！',
            pad: 8,
            radius: 22,
            onSkip: () => this._skipCoreLoop(),
          };
        }
        return null;
      }

      if (host.isShopMapOpen()) {
        return {
          stepKey: 'core_5_close_map_for_staff',
          anchorId: 'shop_map.back_btn',
          speakerTitle: '招募精英店员 (5/5)',
          message: '启动金充足！点左上「返回」，去底栏「店员」招募外卖骑士阿北！',
          pad: 8,
          radius: 20,
          onSkip: () => this._skipCoreLoop(),
        };
      }

      if (!host.isStaffSheetOpen()) {
        return {
          stepKey: 'core_5_open_staff_tab',
          anchorId: 'home.nav_staff',
          speakerTitle: '招募精英店员 (5/5)',
          message: '底栏「店员」已解锁！点开录用头号骑士【阿北】，帮苏晚跑单增收！',
          pad: 6,
          radius: 22,
          onSkip: () => this._skipCoreLoop(),
        };
      }

      return {
        stepKey: 'core_5_hire_abei',
        anchorId: 'staff_sheet.hire_abei_btn',
        speakerTitle: '招募精英店员 (5/5)',
        message: '点击录用【阿北】（赠心动玫瑰+1），录用后还能派他驻守门店！',
        pad: 8,
        radius: 22,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    // 已录用阿北，最后半步：进甜品摊实景厅委任驻店店长！
    this._trackOnce(TUTORIAL_STEPS.hire_first_staff, 6, 'done');

    if (host.isStaffPickerOpen()) {
      return {
        stepKey: 'core_5_pick_abei_mgr',
        anchorId: 'staff_picker.first_card',
        speakerTitle: '委任驻店店长 (5/5)',
        message: '点击阿北卡片立即上任！驻店店长会亲自站在店内迎宾并提升全店产出！',
        pad: 8,
        radius: 20,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    if (host.isShopInteriorOpen()) {
      return {
        stepKey: 'core_5_tap_mgr_slot',
        anchorId: 'shop_interior.mgr_slot',
        speakerTitle: '委任驻店店长 (5/5)',
        message: '欢迎来到门店 2D 实景厅！点击右下「委任驻店店长」让阿北进店驻场！',
        pad: 8,
        radius: 20,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    if (host.isShopMapOpen()) {
      return {
        stepKey: 'core_5_enter_interior',
        anchorId: 'shop_map.enter_interior_btn',
        speakerTitle: '步入门店实景 (5/5)',
        message: '点击珊瑚色「进店经营」，步入甜品摊实景小院委任阿北当主理人！',
        pad: 8,
        radius: 22,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    if (host.isStaffSheetOpen()) {
      return {
        stepKey: 'core_5_back_from_staff',
        anchorId: 'staff_sheet.back_btn',
        speakerTitle: '前往门店上任 (5/5)',
        message: '阿北已入职！点左上「返回」，去「产业」把他委任为甜品摊店长！',
        pad: 8,
        radius: 20,
        onSkip: () => this._skipCoreLoop(),
      };
    }

    return {
      stepKey: 'core_5_reopen_shop_for_mgr',
      anchorId: 'home.nav_shop',
      speakerTitle: '前往门店上任 (5/5)',
      message: '最后一步：打开「产业」进入甜品摊实景厅，让阿北进店驻场迎宾！',
      pad: 6,
      radius: 22,
      onSkip: () => this._skipCoreLoop(),
    };
  }

  private _computeMicroGuideStep(): TutorialVisualSpec | null {
    const save = GameState.save;
    const host = this._host!;

    // A. 恶人商战首秀 1 步克制微引导（当商战弹窗打开且未完成时触发）
    if (host.isBattleOpen() && !GameState.isGuideCompleted('guide_battle')) {
      if (this.getTarget('battle.counter_card')) {
        return {
          stepKey: 'micro_battle_counter',
          anchorId: 'battle.counter_card',
          speakerTitle: '商战破招秘诀',
          message: '看破对手招式属性！点击带绿章【✦ 2× 克制】的王牌，双倍破防打脸恶霸！',
          pad: 10,
          radius: 24,
          onSkip: () => this._completeMicroGuide('guide_battle', TUTORIAL_STEPS.guide_battle, 9, 'skip'),
          onMissingTimeout: () => this._completeMicroGuide('guide_battle', TUTORIAL_STEPS.guide_battle, 9, 'skip'),
        };
      }
    }

    // B. 爆品研发室首秀微引导
    if (isFeatureUnlocked(save, 'side_lab') && !GameState.isGuideCompleted('guide_lab')) {
      const hasCrafted = Object.values(save.discoveredRecipes ?? {}).some((v) => v > 0);
      if (hasCrafted) {
        this._completeMicroGuide('guide_lab', TUTORIAL_STEPS.guide_lab, 8, 'done');
      } else if (host.isRecipeLabOpen()) {
        return {
          stepKey: 'micro_lab_craft',
          anchorId: 'recipe_lab.craft_btn',
          speakerTitle: '首创镇店秘方',
          message: '开局已赠 3 点研发灵感！点击「开炉调配爆品」首创甜品，自动上架门店秒伤飙升！',
          pad: 10,
          radius: 26,
          onSkip: () => this._completeMicroGuide('guide_lab', TUTORIAL_STEPS.guide_lab, 8, 'skip'),
          onMissingTimeout: () => this._completeMicroGuide('guide_lab', TUTORIAL_STEPS.guide_lab, 8, 'skip'),
        };
      } else if (this._activeMicroGuide === 'guide_lab' && host.isHomeIdle()) {
        return {
          stepKey: 'micro_lab_entry',
          anchorId: 'home.side_lab',
          speakerTitle: '爆品研发工坊',
          message: '点击底栏上方新开启的「研发」按钮，亲手调配第一款传世甜品！',
          pad: 10,
          radius: 26,
          onSkip: () => this._completeMicroGuide('guide_lab', TUTORIAL_STEPS.guide_lab, 8, 'skip'),
        };
      }
    }

    // C. 商业外勤首秀微引导
    if (isFeatureUnlocked(save, 'side_dispatch') && !GameState.isGuideCompleted('guide_dispatch')) {
      if ((save.dispatches?.length ?? 0) > 0) {
        this._completeMicroGuide('guide_dispatch', TUTORIAL_STEPS.guide_dispatch, 10, 'done');
      } else if (host.isDispatchOpen()) {
        return {
          stepKey: 'micro_dispatch_send',
          anchorId: 'dispatch.first_send_btn',
          speakerTitle: '商业外勤差遣',
          message: '已自动填入空闲专长店员（外勤不影响门店每秒挂机收益），点击「派遣出击」赢丰厚战利品！',
          pad: 8,
          radius: 22,
          onSkip: () => this._completeMicroGuide('guide_dispatch', TUTORIAL_STEPS.guide_dispatch, 10, 'skip'),
          onMissingTimeout: () => this._completeMicroGuide('guide_dispatch', TUTORIAL_STEPS.guide_dispatch, 10, 'skip'),
        };
      }
    }

    // D. 晚星风投 · 股市做空首秀微引导
    if (isFeatureUnlocked(save, 'side_stock') && !GameState.isGuideCompleted('guide_stock')) {
      if (Object.keys(save.stockPositions ?? {}).length > 0) {
        this._completeMicroGuide('guide_stock', TUTORIAL_STEPS.guide_stock, 11, 'done');
      } else if (host.isStockOpen()) {
        return {
          stepKey: 'micro_stock_short',
          anchorId: 'stock.short_btn',
          speakerTitle: '风投做空打脸',
          message: '看准顶部男主内幕风声！对宿敌「苏氏食品」点击「借券做空」，它跌得越惨你赚得越多！',
          pad: 10,
          radius: 24,
          onSkip: () => this._completeMicroGuide('guide_stock', TUTORIAL_STEPS.guide_stock, 11, 'skip'),
          onMissingTimeout: () => this._completeMicroGuide('guide_stock', TUTORIAL_STEPS.guide_stock, 11, 'skip'),
        };
      }
    }

    return null;
  }
}

export const TutorialManager = new TutorialManagerClass();
