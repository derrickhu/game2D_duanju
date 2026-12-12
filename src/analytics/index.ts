/**
 * 经分埋点：统一接入 @gp/publish-sdk v0.4.0（PublishAnalyticsClient）
 *
 * - GAME_KEY 单一真源：@/config/gameKeyScope（duanju）
 * - 自动采集启动/回流归因触点、真实在线时长 duration_ms、真实版本号、env 隔离、设备档位与网络类型
 * - 内置同会话 tutorial_step 去重、防刷屏限流、死信队列持久化与定时/切后台冲刷
 */
import {
  PublishAnalyticsClient,
  resolveAppVersion,
  type AnalyticsEnv,
  type MiniGameLaunchOptionsSnapshot,
} from '@gp/publish-sdk';

import { BASE_GAME_KEY } from '@/config/gameKeyScope';
import { Platform } from '@/core/PlatformService';

export const EVENT_NAMES = {
  SESSION_START: 'session_start',
  SESSION_END: 'session_end',
  APP_SHOW: 'app_show',
  APP_ERROR: 'app_error',
  LOGIN: 'login',
  BOOT_MILESTONE: 'boot_milestone',
  TUTORIAL_STEP: 'tutorial_step',
  QUEST_START: 'quest_start',
  QUEST_COMPLETE: 'quest_complete',
  QUEST_ABANDON: 'quest_abandon',
  AD_ENTRY_SHOW: 'ad_entry_show',
  AD_REQUEST: 'ad_request',
  AD_SHOW: 'ad_show',
  AD_CLOSE: 'ad_close',
  AD_ERROR: 'ad_error',
  CURRENCY_CHANGE: 'currency_change',
  PURCHASE_COMPLETE: 'purchase_complete',
  SHARE_APP_MESSAGE: 'share_app_message',
  SHARE_TIMELINE: 'share_timeline',
  CROSS_PROMO_EXPOSE: 'cross_promo_expose',
  CROSS_PROMO_CLICK: 'cross_promo_click',
} as const;

export type EventParamValue = string | number | boolean | null | undefined;
export type AnalyticsParams = Record<string, EventParamValue>;

/** 新手漏斗 step_id，顺序即漏斗顺序；上线后不要改名。 */
export const TUTORIAL_STEPS = {
  prologue: 'prologue',
  first_orders: 'first_orders',
  claim_first_quest: 'claim_first_quest',
  upgrade_skill: 'upgrade_skill',
  open_first_shop: 'open_first_shop',
  hire_first_staff: 'hire_first_staff',
  assign_first_manager: 'assign_first_manager',
  completed: 'completed',
  guide_lab: 'guide_lab',
  guide_battle: 'guide_battle',
  guide_dispatch: 'guide_dispatch',
  guide_stock: 'guide_stock',
} as const;

declare const __APP_VERSION__: string;

const client = new PublishAnalyticsClient();
let inited = false;
let flushTimer: ReturnType<typeof setInterval> | null = null;
const AUTO_FLUSH_BATCH = 10;
const AUTO_FLUSH_INTERVAL_MS = 15_000;

function sanitizeParams(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k || v === undefined || v === null) continue;
    if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number') out[k] = Number.isFinite(v) ? v : 0;
    else if (typeof v === 'string') out[k] = v.length > 240 ? v.slice(0, 240) : v;
  }
  return out;
}

function track(eventName: string, params: AnalyticsParams = {}): void {
  if (!inited || !eventName) return;
  try {
    client.track(eventName, sanitizeParams(params));
    if (client.getPendingCount() >= AUTO_FLUSH_BATCH) {
      void client.flush();
    }
  } catch {
    /* SDK 未就绪或上报失败不挡玩 */
  }
}

function mapPlatform(): string {
  if (Platform.name === 'douyin') return 'douyin';
  if (Platform.name === 'wechat') return 'wechat';
  return Platform.isMinigame ? 'unknown' : 'h5';
}

function resolveEnv(): AnalyticsEnv {
  if (Platform.isDevtools) return 'devtools';
  return resolveAppVersion(typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.1').envVersion;
}

function buildDeviceInfo(): {
  brand: string;
  model: string;
  system: string;
  sdk_version: string;
  screen_w: number;
  screen_h: number;
  benchmark_level?: number;
} {
  const sys = Platform.getSystemInfoSync() || {};
  const bm = typeof sys.benchmarkLevel === 'number' && Number.isFinite(sys.benchmarkLevel)
    ? sys.benchmarkLevel
    : undefined;
  return {
    brand: String(sys.brand || ''),
    model: String(sys.model || ''),
    system: String(sys.system || sys.platform || ''),
    sdk_version: String(sys.SDKVersion || sys.sdkVersion || ''),
    screen_w: Number(sys.screenWidth) || 0,
    screen_h: Number(sys.screenHeight) || 0,
    ...(bm !== undefined ? { benchmark_level: bm } : {}),
  };
}

/** SDK 初始化：main.ts 启动尽早调用；此时不要打 session_start。 */
export function initAnalytics(opts?: { endpoint?: string; userId?: string; debug?: boolean }): void {
  if (inited) return;

  const buildVer = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.1';
  client.init({
    gameKey: BASE_GAME_KEY,
    appVersion: buildVer,
    platform: mapPlatform(),
    env: resolveEnv(),
    device: buildDeviceInfo(),
    storage: {
      get: Platform.getStorageSync.bind(Platform),
      set: Platform.setStorageSync.bind(Platform),
      remove: Platform.removeStorageSync.bind(Platform),
    },
    transport: {
      request: (reqOpts) => Platform.request({
        url: reqOpts.url,
        method: reqOpts.method === 'GET' ? 'GET' : 'POST',
        data: reqOpts.data,
        headers: reqOpts.headers,
        timeoutMs: reqOpts.timeoutMs,
      }),
    },
    autoCaptureAttribution: true,
    autoRefreshNetwork: true,
  });

  if (opts?.userId) {
    client.setUserId(opts.userId, { trackLogin: false });
  }

  client.installGlobalErrorHook();

  if (!flushTimer) {
    flushTimer = globalThis.setInterval(() => {
      if (client.getPendingCount() > 0) void client.flush();
    }, AUTO_FLUSH_INTERVAL_MS);
  }

  inited = true;
  console.log(
    `[analytics] init gameKey=${BASE_GAME_KEY} platform=${mapPlatform()} version=${client.getResolvedVersion()} env=${client.getResolvedEnv()}`,
  );
}

/** 登录拿到 openid 后调用；SDK 内部自动 track login + flush */
export function setAnalyticsUserId(userId: string): void {
  if (!inited) return;
  client.setUserId(userId || '');
  if (userId) {
    void client.flush();
    console.log(`[analytics] setUserId userId=${userId}`);
  } else {
    console.warn('[analytics] setUserId skipped: empty userId');
  }
}

export function flushAnalytics(): Promise<boolean> {
  if (!inited) return Promise.resolve(false);
  return client.flush();
}

export const analytics = {
  track,

  flush(): Promise<boolean> {
    return flushAnalytics();
  },

  trackBootMilestone(stage: string, elapsedMs?: number, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackBootMilestone(stage, elapsedMs, sanitizeParams(extra));
  },

  trackSessionStart(params: AnalyticsParams = {}): void {
    if (!inited) return;
    const entry = typeof params.entry === 'string' ? params.entry : 'main';
    const syncStatus = typeof params.cloud_sync_status === 'string' ? params.cloud_sync_status : 'unknown';
    client.trackSessionStart(entry, syncStatus);
    void client.flush();
  },

  trackSessionEnd(reasonOrParams: string | AnalyticsParams = 'app-hide'): void {
    if (!inited) return;
    const reason = typeof reasonOrParams === 'string'
      ? reasonOrParams
      : String(reasonOrParams.reason || 'app-hide');
    const explicitDur = typeof reasonOrParams === 'object' && typeof reasonOrParams.duration_ms === 'number'
      ? reasonOrParams.duration_ms
      : undefined;
    client.trackSessionEnd(reason, explicitDur);
    void client.flush();
  },

  trackAppShow(params: AnalyticsParams = {}, launchOptions?: MiniGameLaunchOptionsSnapshot | null): void {
    if (!inited) return;
    const bgMs = typeof params.background_ms === 'number' ? params.background_ms : 0;
    client.trackAppShow(bgMs, launchOptions);
  },

  trackAppError(error: unknown, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    const err = error as { message?: string; errMsg?: string; stack?: string };
    const msg = String(err?.message || err?.errMsg || error || 'unknown');
    const src = typeof extra.source === 'string' ? extra.source : 'js';
    const stack = err?.stack ? String(err.stack) : '';
    client.trackAppError(msg, src, stack);
  },

  trackTutorialStep(stepId: string, params: {
    stepIndex: number;
    status?: 'done' | 'skip';
    durationMs?: number;
  } & AnalyticsParams): void {
    if (!inited) return;
    const { stepIndex, status, durationMs, ...extra } = params;
    client.trackTutorialStep(stepId, sanitizeParams({
      step_index: Math.max(1, Math.floor(stepIndex)),
      status: status || 'done',
      ...(durationMs != null ? { duration_ms: Math.max(0, Math.floor(durationMs)) } : {}),
      ...extra,
    }), true);
  },

  trackQuestStart(questId: string, questType: string, extra: AnalyticsParams = {}): void {
    track(EVENT_NAMES.QUEST_START, { quest_id: questId, quest_type: questType, ...extra });
  },

  trackQuestComplete(questId: string, questType: string, params: {
    durationMs?: number;
  } & AnalyticsParams = {}): void {
    const { durationMs, ...extra } = params;
    track(EVENT_NAMES.QUEST_COMPLETE, {
      quest_id: questId,
      quest_type: questType,
      ...(durationMs != null ? { duration_ms: Math.max(0, Math.floor(durationMs)) } : {}),
      ...extra,
    });
  },

  trackQuestAbandon(questId: string, questType: string, reason: string, extra: AnalyticsParams = {}): void {
    track(EVENT_NAMES.QUEST_ABANDON, {
      quest_id: questId,
      quest_type: questType,
      reason,
      ...extra,
    });
  },

  trackAdEntryShow(scene: string, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackAdEntryShow(scene, 'reward', sanitizeParams(extra));
  },

  trackAdRequest(scene: string, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackAdRequest(scene, 'reward', '', sanitizeParams(extra));
  },

  trackAdShow(scene: string, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackAdShow(scene, 'reward', '', sanitizeParams(extra));
  },

  trackAdClose(scene: string, isEnded: boolean, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackAdClose(scene, isEnded, 'reward', '', sanitizeParams({ is_ended: isEnded, ...extra }));
  },

  trackAdError(scene: string, errCode: number, errMsg: string, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackAdError(scene, Number(errCode), String(errMsg || 'unknown'), 'reward', '', sanitizeParams(extra));
  },

  trackCurrencyChange(currency: string, delta: number, balanceAfter: number, reason: string, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackCurrencyChange(currency, delta, balanceAfter, reason, sanitizeParams(extra));
  },

  trackPurchaseComplete(orderId: string, productId: string, amountCny: number, extra: AnalyticsParams = {}): void {
    if (!inited) return;
    client.trackPurchaseComplete(orderId, productId, amountCny, 'CNY', sanitizeParams(extra));
  },

  trackShareAppMessage(entryPoint: string, extra: AnalyticsParams = {}): void {
    track(EVENT_NAMES.SHARE_APP_MESSAGE, { scene: entryPoint, entry_point: entryPoint, ...extra });
  },

  trackShareTimeline(entryPoint: string, extra: AnalyticsParams = {}): void {
    track(EVENT_NAMES.SHARE_TIMELINE, { scene: entryPoint, entry_point: entryPoint, ...extra });
  },

  /** 工作室 15 游矩阵跨游互推曝光（对齐 GameOS 矩阵漏斗协议） */
  trackCrossPromoExpose(params: {
    targetGame: string;
    slotId: string;
    creativeId: string;
  }): void {
    track(EVENT_NAMES.CROSS_PROMO_EXPOSE, {
      target_game: params.targetGame,
      slot_id: params.slotId,
      creative_id: params.creativeId,
      from_game: BASE_GAME_KEY,
    });
  },

  /** 工作室 15 游矩阵跨游互推点击（跳转前立即 flush，防切出小程序丢埋点） */
  trackCrossPromoClick(params: {
    targetGame: string;
    slotId: string;
    creativeId: string;
    action: 'open_modal' | 'jump';
  }): void {
    track(EVENT_NAMES.CROSS_PROMO_CLICK, {
      target_game: params.targetGame,
      slot_id: params.slotId,
      creative_id: params.creativeId,
      action: params.action,
      from_game: BASE_GAME_KEY,
    });
    if (params.action === 'jump') {
      void flushAnalytics().catch(() => {});
    }
  },
};
