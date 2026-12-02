/**
 * P0 高转化 IAA 商业化纯逻辑层（零 Pixi 依赖）：
 * - 热搜飙升 2~10 倍收益大转盘（可累计升档 Lv.1~Lv.5）
 * - 闺蜜助阵连点器（免费 ×2 / 广告 ×4）
 * - 全自动营业管家（每秒自动 5 次点击 + 舞台喷泉脉冲）
 * - 豪门财神急单 ×10（附今日 5 档阶梯进度条增幅）
 */
import { BALANCE, IAA_BALANCE } from '../data/balance.ts';
import { baseIncomePerSec, computeSynergies } from './economy.ts';
import type { GameSave } from './save.ts';
import { todayKey } from './retentionSim.ts';

/** 当前生效的收益转盘倍率（未激活返回 1） */
export function activeWheelMultiplier(save: GameSave, now: number): number {
  if (now < (save.wheelUntil ?? 0) && (save.wheelMult ?? 1) > 1) {
    return save.wheelMult;
  }
  return 1;
}

export function wheelTimeLeftSec(save: GameSave, now: number): number {
  return Math.max(0, ((save.wheelUntil ?? 0) - now) / 1000);
}

/** 当前生效的连点器点击倍率（未激活返回 1） */
export function activeMultiTapMultiplier(save: GameSave, now: number): number {
  if (now < (save.multiTapUntil ?? 0) && (save.multiTapMult ?? 1) > 1) {
    return save.multiTapMult;
  }
  return 1;
}

export function multiTapTimeLeftSec(save: GameSave, now: number): number {
  return Math.max(0, ((save.multiTapUntil ?? 0) - now) / 1000);
}

/** 自动营业管家是否正在运行 */
export function isAutoTapActive(save: GameSave, now: number): boolean {
  return now < (save.autoTapUntil ?? 0);
}

export function autoTapTimeLeftSec(save: GameSave, now: number): number {
  return Math.max(0, ((save.autoTapUntil ?? 0) - now) / 1000);
}

/** 根据当前转盘等级生成 8 个扇区的权重，等级越高 6~10 倍概率越高 */
export function wheelWeightsForLevel(level: number): number[] {
  const lv = Math.max(1, Math.min(IAA_BALANCE.wheelMaxLevel, Math.floor(level || 1)));
  // 对应 [2, 3, 4, 5, 6, 7, 8, 10]
  const base = [24, 20, 16, 14, 10, 8, 5, 3];
  const shift = lv - 1;
  return base.map((w, idx) => {
    if (idx <= 2) return Math.max(4, w - shift * 4);
    return w + shift * (idx - 1) * 2;
  });
}

export interface WheelSpinResult {
  sliceIndex: number;
  mult: number;
  durationSec: number;
  wheelLevel: number;
  leveledUp: boolean;
}

export function spinIncomeWheel(save: GameSave, now: number, rand = Math.random()): WheelSpinResult {
  const prevLv = Math.max(1, Math.min(IAA_BALANCE.wheelMaxLevel, save.wheelLevel || 1));
  const weights = wheelWeightsForLevel(prevLv);
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = Math.max(0, Math.min(0.999999, rand)) * total;
  let sliceIndex = weights.length - 1;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i];
    if (roll < 0) {
      sliceIndex = i;
      break;
    }
  }
  const mult = IAA_BALANCE.wheelSlices[sliceIndex] ?? 2;
  save.wheelSpins = (save.wheelSpins ?? 0) + 1;
  const nextLv = Math.min(
    IAA_BALANCE.wheelMaxLevel,
    1 + Math.floor(save.wheelSpins / IAA_BALANCE.wheelSpinsPerLevel),
  );
  save.wheelLevel = Math.max(prevLv, nextLv);
  const durationSec = IAA_BALANCE.wheelBaseDurationSec + (save.wheelLevel - 1) * IAA_BALANCE.wheelDurationPerLevelSec;

  // 若已有更高倍率仍在持续，保留高倍并顺延时间；否则切新倍率并叠加时长（上限 30 分钟）
  const leftMs = Math.max(0, (save.wheelUntil ?? 0) - now);
  const effectiveMult = leftMs > 0 ? Math.max(save.wheelMult ?? 1, mult) : mult;
  save.wheelMult = effectiveMult;
  save.wheelUntil = now + Math.min(1800_000, leftMs + durationSec * 1000);
  save.liveBoosts = (save.liveBoosts ?? 0) + 1;

  return {
    sliceIndex,
    mult,
    durationSec,
    wheelLevel: save.wheelLevel,
    leveledUp: save.wheelLevel > prevLv,
  };
}

export function activateMultiTap(save: GameSave, mode: 'free' | 'ad', now: number): { mult: number; durationSec: number } {
  const mult = mode === 'ad' ? IAA_BALANCE.multiTapAdMult : IAA_BALANCE.multiTapFreeMult;
  const durationSec = mode === 'ad' ? IAA_BALANCE.multiTapAdDurationSec : IAA_BALANCE.multiTapFreeDurationSec;
  const leftMs = Math.max(0, (save.multiTapUntil ?? 0) - now);
  save.multiTapMult = leftMs > 0 ? Math.max(save.multiTapMult ?? 1, mult) : mult;
  save.multiTapUntil = now + Math.min(1200_000, leftMs + durationSec * 1000);
  return { mult: save.multiTapMult, durationSec };
}

export function activateAutoTap(save: GameSave, now: number): { durationSec: number } {
  const leftMs = Math.max(0, (save.autoTapUntil ?? 0) - now);
  const durationSec = IAA_BALANCE.autoTapDurationSec;
  save.autoTapUntil = now + Math.min(1800_000, leftMs + durationSec * 1000);
  return { durationSec };
}

/** 豪门财神急单当前档位（0..4，随今日领取次数递进） */
export function currentRushTierIndex(save: GameSave, now: number): number {
  const day = todayKey(now);
  const count = save.rushOrder?.day === day ? (save.rushOrder.count ?? 0) : 0;
  return Math.min(IAA_BALANCE.rushTierBonus.length - 1, count);
}

/** 豪门财神急单单倍基础现金（已含车行/秦野急单加成与今日阶梯增幅） */
export function computeFortuneRushBase(save: GameSave, now: number): number {
  const syn = computeSynergies(save);
  const tierIdx = currentRushTierIndex(save, now);
  const tierMult = 1 + (IAA_BALANCE.rushTierBonus[tierIdx] ?? 0);
  const base = Math.max(BALANCE.rushOrderMin, baseIncomePerSec(save) * BALANCE.rushOrderIncomeSec);
  return Math.floor(base * syn.rushMult * tierMult);
}

export function claimFortuneRush(save: GameSave, now: number, multiplier: 1 | 10): number {
  const day = todayKey(now);
  if (save.rushOrder.day !== day) {
    save.rushOrder = { day, count: 0, lastAt: 0 };
  }
  const base = computeFortuneRushBase(save, now);
  const amount = Math.floor(base * multiplier);
  save.money += amount;
  save.netWorth += amount;
  save.rushOrder.count += 1;
  save.rushOrder.lastAt = now;
  save.rushTierCount = save.rushOrder.count;
  return amount;
}
