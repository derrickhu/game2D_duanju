/**
 * P0 留存系统纯逻辑层（零 Pixi 依赖）：
 * - 7 天豪门签到（自然日递增，支持双倍领取，第 7 天送限定高定/88玫瑰）
 * - 每日 5 档在线领好礼（自动累计在线秒数 + 自然日重置）
 * - 每日 6 项活跃任务 + 4 档鎏金活跃宝箱
 * - 主舞台陪站帅哥自动补位与切换
 */
import {
  CHECKIN_REWARDS,
  DAILY_CHESTS,
  DAILY_TASKS,
  ONLINE_MILESTONES,
  type DailyTaskKey,
} from '../data/p0Content.ts';
import { STAFF } from '../data/staff.ts';
import { HEROES } from '../data/story.ts';
import { OUTFITS, type OutfitId } from '../data/world.ts';
import { baseIncomePerSec } from './economy.ts';
import type { GameSave, StagePartnerSlot } from './save.ts';
import { isOutfitUnlocked } from './unlocks.ts';

export function todayKey(now: number): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ensureDailyReset(save: GameSave, now: number): void {
  const day = todayKey(now);
  if (!save.onlineReward || save.onlineReward.day !== day) {
    save.onlineReward = { day, elapsedSec: 0, claimed: [] };
  }
  if (!save.dailyTask || save.dailyTask.day !== day) {
    save.dailyTask = { day, progress: {}, claimedTasks: [], claimedChests: [] };
  }
}

// ==================== 1. 7 天豪门签到 ====================

export function canClaimCheckinToday(save: GameSave, now: number): boolean {
  const ck = save.checkin ?? { daysClaimed: 0, lastClaimDay: '' };
  if (ck.daysClaimed >= CHECKIN_REWARDS.length) return false;
  return ck.lastClaimDay !== todayKey(now);
}

export interface CheckinClaimResult {
  dayIndex: number;
  cash: number;
  roses: number;
  inspiration: number;
  insiderTokens: number;
  unlockedOutfit: OutfitId | null;
}

export function claimCheckinToday(save: GameSave, now: number, mult: 1 | 2 = 1): CheckinClaimResult | null {
  if (!canClaimCheckinToday(save, now)) return null;
  const idx = save.checkin.daysClaimed;
  const def = CHECKIN_REWARDS[idx];
  if (!def) return null;

  const cash = Math.floor(Math.max(def.minCash, baseIncomePerSec(save) * def.cashSec) * mult);
  let roses = def.roses * mult;
  const inspiration = (def.inspiration ?? 0) * mult;
  const insiderTokens = (def.insiderTokens ?? 0) * mult;

  save.money += cash;
  save.netWorth += cash;
  if (inspiration > 0) save.inspiration = (save.inspiration ?? 0) + inspiration;
  if (insiderTokens > 0) save.insiderTokens = (save.insiderTokens ?? 0) + insiderTokens;

  if (def.boostMult && def.boostSec) {
    const leftMs = Math.max(0, (save.wheelUntil ?? 0) - now);
    save.wheelMult = leftMs > 0 ? Math.max(save.wheelMult ?? 1, def.boostMult) : def.boostMult;
    save.wheelUntil = now + Math.min(1800_000, leftMs + def.boostSec * 1000 * mult);
  }

  let unlockedOutfit: OutfitId | null = null;
  if (def.grantRareOutfit) {
    const lockedAdOutfit = OUTFITS.find((o) => o.unlockByAd && !isOutfitUnlocked(save, o));
    if (lockedAdOutfit) {
      const key = `outfit:${lockedAdOutfit.id}`;
      if (!save.adUnlocked.includes(key)) save.adUnlocked.push(key);
      unlockedOutfit = lockedAdOutfit.id;
    } else {
      roses += 88;
    }
  }
  save.roses = Math.floor((save.roses ?? 0) + roses);

  save.checkin = {
    daysClaimed: idx + 1,
    lastClaimDay: todayKey(now),
  };

  return { dayIndex: idx + 1, cash, roses, inspiration, insiderTokens, unlockedOutfit };
}

// ==================== 2. 每日在线领好礼 ====================

export function tickOnlineSeconds(save: GameSave, dtSec: number, now: number): void {
  ensureDailyReset(save, now);
  if (dtSec <= 0) return;
  save.onlineReward.elapsedSec += dtSec;
  const mins = Math.floor(save.onlineReward.elapsedSec / 60);
  if (mins > (save.dailyTask.progress.onlineMin ?? 0)) {
    save.dailyTask.progress.onlineMin = mins;
  }
}

export function nextOnlineMilestoneStatus(save: GameSave, now: number): {
  claimableCount: number;
  nextIdx: number | null;
  leftSec: number;
  allDone: boolean;
} {
  ensureDailyReset(save, now);
  const elapsed = save.onlineReward.elapsedSec;
  const claimed = new Set(save.onlineReward.claimed);
  let claimableCount = 0;
  let nextIdx: number | null = null;
  let leftSec = 0;
  for (const m of ONLINE_MILESTONES) {
    if (claimed.has(m.idx)) continue;
    if (elapsed >= m.seconds) {
      claimableCount += 1;
      if (nextIdx === null) {
        nextIdx = m.idx;
        leftSec = 0;
      }
    } else if (nextIdx === null) {
      nextIdx = m.idx;
      leftSec = Math.max(0, m.seconds - elapsed);
    }
  }
  return { claimableCount, nextIdx, leftSec, allDone: nextIdx === null };
}

export interface OnlineClaimResult {
  idx: number;
  cash: number;
  roses: number;
  inspiration: number;
  insiderTokens: number;
}

export function claimOnlineMilestone(
  save: GameSave,
  idx: number,
  now: number,
  mult: 1 | 2 = 1,
): OnlineClaimResult | null {
  ensureDailyReset(save, now);
  const def = ONLINE_MILESTONES[idx];
  if (!def) return null;
  if (save.onlineReward.claimed.includes(idx)) return null;
  if (save.onlineReward.elapsedSec < def.seconds) return null;

  const cash = Math.floor(Math.max(def.minCash, baseIncomePerSec(save) * def.cashSec) * mult);
  const roses = def.roses * mult;
  const inspiration = (def.inspiration ?? 0) * mult;
  const insiderTokens = (def.insiderTokens ?? 0) * mult;

  save.money += cash;
  save.netWorth += cash;
  save.roses = Math.floor((save.roses ?? 0) + roses);
  if (inspiration > 0) save.inspiration = (save.inspiration ?? 0) + inspiration;
  if (insiderTokens > 0) save.insiderTokens = (save.insiderTokens ?? 0) + insiderTokens;
  if (def.boostMult && def.boostSec) {
    const leftMs = Math.max(0, (save.wheelUntil ?? 0) - now);
    save.wheelMult = leftMs > 0 ? Math.max(save.wheelMult ?? 1, def.boostMult) : def.boostMult;
    save.wheelUntil = now + Math.min(1800_000, leftMs + def.boostSec * 1000);
  }
  save.onlineReward.claimed.push(idx);
  return { idx, cash, roses, inspiration, insiderTokens };
}

// ==================== 3. 每日活跃任务与宝箱 ====================

export function recordDailyProgress(save: GameSave, key: DailyTaskKey, delta: number, now: number): void {
  ensureDailyReset(save, now);
  if (delta <= 0) return;
  save.dailyTask.progress[key] = (save.dailyTask.progress[key] ?? 0) + delta;
}

export function dailyActivityPoints(save: GameSave, now: number): number {
  ensureDailyReset(save, now);
  let pts = 0;
  for (const t of DAILY_TASKS) {
    if (save.dailyTask.claimedTasks.includes(t.id)) pts += t.activity;
  }
  return pts;
}

export function dailyClaimableCount(save: GameSave, now: number): number {
  ensureDailyReset(save, now);
  let count = 0;
  for (const t of DAILY_TASKS) {
    if (save.dailyTask.claimedTasks.includes(t.id)) continue;
    if ((save.dailyTask.progress[t.key] ?? 0) >= t.target) count += 1;
  }
  const pts = dailyActivityPoints(save, now);
  for (const c of DAILY_CHESTS) {
    if (save.dailyTask.claimedChests.includes(c.threshold)) continue;
    if (pts >= c.threshold) count += 1;
  }
  return count;
}

export function claimDailyTask(save: GameSave, taskId: string, now: number): { cash: number; roses: number; activity: number } | null {
  ensureDailyReset(save, now);
  const def = DAILY_TASKS.find((t) => t.id === taskId);
  if (!def) return null;
  if (save.dailyTask.claimedTasks.includes(taskId)) return null;
  if ((save.dailyTask.progress[def.key] ?? 0) < def.target) return null;

  const cash = Math.floor(Math.max(def.minCash, baseIncomePerSec(save) * def.cashSec));
  save.money += cash;
  save.netWorth += cash;
  save.roses = Math.floor((save.roses ?? 0) + def.roses);
  save.dailyTask.claimedTasks.push(taskId);
  return { cash, roses: def.roses, activity: def.activity };
}

export function claimDailyChest(save: GameSave, threshold: number, now: number): { cash: number; roses: number; inspiration: number } | null {
  ensureDailyReset(save, now);
  const def = DAILY_CHESTS.find((c) => c.threshold === threshold);
  if (!def) return null;
  if (save.dailyTask.claimedChests.includes(threshold)) return null;
  if (dailyActivityPoints(save, now) < threshold) return null;

  const cash = Math.floor(Math.max(def.minCash, baseIncomePerSec(save) * def.cashSec));
  save.money += cash;
  save.netWorth += cash;
  save.roses = Math.floor((save.roses ?? 0) + def.roses);
  save.inspiration = Math.floor((save.inspiration ?? 0) + def.inspiration);
  save.dailyTask.claimedChests.push(threshold);
  return { cash, roses: def.roses, inspiration: def.inspiration };
}

// ==================== 4. 主舞台陪站帅哥自动补位 ====================

export function listAvailableStagePartners(save: GameSave): StagePartnerSlot[] {
  const out: StagePartnerSlot[] = [];
  for (const h of HEROES) {
    if ((save.bonds?.[h.id] ?? 0) > 0) out.push({ kind: 'hero', id: h.id });
  }
  for (const s of STAFF) {
    if ((save.staff?.[s.id] ?? 0) > 0) out.push({ kind: 'staff', id: s.id });
  }
  return out;
}

/** 获取当前主舞台最多 2 位陪站角色（若玩家未手动设为空且已有解锁角色，自动补满前 2 位） */
export function resolveStagePartners(save: GameSave): StagePartnerSlot[] {
  const available = listAvailableStagePartners(save);
  const availKeys = new Set(available.map((p) => `${p.kind}:${p.id}`));
  const current = (save.stagePartners ?? []).filter((p) => availKeys.has(`${p.kind}:${p.id}`));
  if (current.length > 0) return current.slice(0, 2);
  // 若玩家从未手动配置（stagePartnersConfigured 不为 true），则自动派前 2 位已解锁帅哥登台陪站！
  if (!save.stagePartnersManual && available.length > 0) {
    return available.slice(0, 2);
  }
  return [];
}
