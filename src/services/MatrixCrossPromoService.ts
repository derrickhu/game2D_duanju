/**
 * 工作室 15 游矩阵远端热更互推服务（翻盘女王 · duanju）
 *
 * - 100% 远端热控制：直接从 CloudBase HTTP 域拉取 GameOS 公共接口 `/game-analysis/api/client/matrix-rules`
 *   （不受存档同步 `BACKEND_ENABLED` 开关限制）；
 * - 未来在 GameOS 发行中台一键切换目标游戏、文案、角标、口令或关闭开关，线上 60 秒生效，无需再发游戏包；
 * - 严格非阻塞：网络异常或域名未加白时静默降级为不展示，绝不拖慢启动或干扰正常游玩。
 */
import { analytics } from '@/analytics';
import { BACKEND_BASE_URL, GAME_KEY } from '@/config/CloudConfig';
import { Platform } from '@/core/PlatformService';
import {
  buildMatrixJumpPath,
  parseMatrixRules,
  selectActiveMatrixRule,
  type MatrixCrossPromoRule,
} from '@/sim/matrixRules';

export type { MatrixCrossPromoRule };

const MATRIX_RULES_URL = `${BACKEND_BASE_URL}/game-analysis/api/client/matrix-rules?source_game=${encodeURIComponent(GAME_KEY)}`;
const CACHE_TTL_MS = 5 * 60 * 1000;

class MatrixCrossPromoManager {
  private _rules: MatrixCrossPromoRule[] = [];
  private _fetchedAt = 0;
  private _inflight = false;
  private _exposedKeys = new Set<string>();

  /** 非阻塞拉取最新远端互推规则（带 5 分钟内存缓存，6 秒超时，仅微信小游戏生效）。 */
  refresh(onUpdated?: () => void, force = false): void {
    if (!Platform.isWechat) return;
    if (this._inflight) return;
    if (!force && this._fetchedAt > 0 && Date.now() - this._fetchedAt < CACHE_TTL_MS) {
      return;
    }
    this._inflight = true;
    void Platform.request({
      url: MATRIX_RULES_URL,
      method: 'GET',
      timeoutMs: 6000,
    })
      .then((res) => {
        if (res.statusCode !== 200) return;
        this._rules = parseMatrixRules(res.data, GAME_KEY);
        this._fetchedAt = Date.now();
        onUpdated?.();
      })
      .catch(() => {
        // 静默降级：域名未加白或网络异常时不展示互推入口，绝不阻塞主流程
      })
      .finally(() => {
        this._inflight = false;
      });
  }

  /** 按当前玩家进度选出权重最高的一条生效互推规则（未过门槛或中台已关则返回 null）。 */
  pickActiveRule(playerProgressStage: number): MatrixCrossPromoRule | null {
    if (!Platform.isWechat) return null;
    return selectActiveMatrixRule(this._rules, playerProgressStage);
  }

  /** 本会话首次曝光上报（按 target_game_key + creative_id 去重）。 */
  markExposed(rule: MatrixCrossPromoRule): void {
    const key = `${rule.target_game_key}:${rule.creative_id}`;
    if (this._exposedKeys.has(key)) return;
    this._exposedKeys.add(key);
    analytics.trackCrossPromoExpose({
      targetGame: rule.target_game_key,
      slotId: rule.slot,
      creativeId: rule.creative_id,
    });
  }

  /**
   * 同步触发上报点击 + 复制口令 + 微信直跳（必须直接在 pointertap 同步调用栈内触发）。
   */
  triggerJump(rule: MatrixCrossPromoRule, onAfterAttempt?: () => void): void {
    analytics.trackCrossPromoClick({
      targetGame: rule.target_game_key,
      slotId: rule.slot,
      creativeId: rule.creative_id,
      action: 'jump',
    });

    if (rule.gift_code) {
      Platform.setClipboard(rule.gift_code);
    }

    const queryPath = buildMatrixJumpPath(rule, GAME_KEY);

    Platform.navigateToMiniProgram({
      appId: rule.target_app_id,
      path: queryPath,
      envVersion: 'release',
      onSuccess: () => {
        onAfterAttempt?.();
      },
      onFail: (errMsg) => {
        onAfterAttempt?.();
        if (/cancel/i.test(errMsg)) return;
        const tip = rule.gift_code
          ? `已复制口令 ${rule.gift_code}，微信搜目标游戏即可试玩`
          : '微信搜一搜即可免费试玩同厂新作';
        Platform.showToast(tip);
      },
    });
  }
}

export const MatrixCrossPromoService = new MatrixCrossPromoManager();
