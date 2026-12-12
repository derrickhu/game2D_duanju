/**
 * 工作室 15 游矩阵跨游互推纯逻辑（零 Pixi / 平台依赖，可供单测直接校验）。
 */
import { FINAL_CHAPTER } from '../data/story.ts';
import type { GameSave } from './save.ts';
import { currentChapter } from './unlocks.ts';

export interface MatrixCrossPromoRule {
  rule_id: number;
  target_game_key: string;
  target_app_id: string;
  slot: string;
  title: string;
  subtitle: string;
  badge_text: string;
  gift_code: string;
  creative_id: string;
  campaign_id: string;
  utm_query: string;
  weight: number;
  min_cleared_stage: number;
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 将玩家章节/赛季进度映射为单调递增阶段数（转生新赛季不回退）。 */
export function matrixProgressStage(save: GameSave): number {
  const ch = currentChapter(save.netWorth);
  const season = Math.max(1, Math.floor(save.season || 1));
  return season > 1 ? (season - 1) * FINAL_CHAPTER + ch : ch;
}

/** 解析 GameOS `/api/client/matrix-rules` 响应，过滤禁用项与自推项并按权重降序排序。 */
export function parseMatrixRules(rawData: unknown, sourceGameKey: string): MatrixCrossPromoRule[] {
  const body = typeof rawData === 'string' ? safeJsonParse(rawData) : rawData;
  if (!body || typeof body !== 'object') return [];
  const rawList = (body as { rules?: unknown }).rules;
  if (!Array.isArray(rawList)) return [];

  const parsed: MatrixCrossPromoRule[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.enabled === false || rec.enabled === 0 || rec.enabled === 'false') continue;

    const appId = String(rec.target_app_id || '').trim();
    const targetKey = String(rec.target_game_key || '').trim();
    if (!appId || !targetKey || targetKey === sourceGameKey) continue;

    const rawWeight = Number(rec.weight);
    const rawMinStage = Number(rec.min_cleared_stage);

    parsed.push({
      rule_id: Number(rec.rule_id || 0),
      target_game_key: targetKey,
      target_app_id: appId,
      slot: String(rec.slot || 'lobby_float').trim() || 'lobby_float',
      title: String(rec.title || '同厂精选新作').trim() || '同厂精选新作',
      subtitle: String(rec.subtitle || '免下载即点即玩 · 幸运呱同厂精品').trim() || '免下载即点即玩 · 幸运呱同厂精品',
      badge_text: String(rec.badge_text || '同厂新作').trim() || '同厂新作',
      gift_code: String(rec.gift_code || '').trim(),
      creative_id: String(rec.creative_id || `${targetKey}_mat_${sourceGameKey}`).trim(),
      campaign_id: String(rec.campaign_id || `${targetKey}_matrix`).trim(),
      utm_query: String(rec.utm_query || '').trim(),
      weight: Number.isFinite(rawWeight) ? rawWeight : 100,
      min_cleared_stage: Math.max(0, Number.isFinite(rawMinStage) ? rawMinStage : 0),
    });
  }

  parsed.sort((a, b) => (b.weight - a.weight) || (a.rule_id - b.rule_id));
  return parsed;
}

/** 按当前玩家进度选出权重最高的一条生效互推规则。 */
export function selectActiveMatrixRule(
  rules: readonly MatrixCrossPromoRule[],
  playerProgressStage: number,
): MatrixCrossPromoRule | null {
  const stage = Number.isFinite(playerProgressStage) ? playerProgressStage : 0;
  let best: MatrixCrossPromoRule | null = null;
  for (const rule of rules) {
    if (stage < rule.min_cleared_stage) continue;
    if (!best || rule.weight > best.weight) {
      best = rule;
    }
  }
  return best;
}

/** 构造微信跨小游戏跳转 query 路径。 */
export function buildMatrixJumpPath(rule: MatrixCrossPromoRule, sourceGameKey: string): string {
  if (rule.utm_query) {
    return rule.utm_query.startsWith('?') ? rule.utm_query : `?${rule.utm_query}`;
  }
  return `?utm_source=studio_matrix&utm_medium=${encodeURIComponent(rule.slot)}&from_game=${encodeURIComponent(sourceGameKey)}`;
}
