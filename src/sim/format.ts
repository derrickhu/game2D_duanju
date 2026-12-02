const UNITS: readonly [number, string][] = [
  [1e16, '京'],
  [1e12, '万亿'],
  [1e8, '亿'],
  [1e4, '万'],
];

/** 1234 → "1234"，12345 → "1.23万"，1.5e9 → "15.0亿"，保留 3 位有效数字。 */
export function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  for (const [base, unit] of UNITS) {
    if (abs >= base) return sign + significant(abs / base) + unit;
  }
  return sign + Math.floor(abs).toString();
}

function significant(n: number): string {
  if (n >= 1000) return Math.floor(n).toString();
  if (n >= 100) return n.toFixed(0);
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}小时${m}分`;
  if (m > 0) return `${m}分${s % 60}秒`;
  return `${s}秒`;
}

/**
 * 顶栏逐帧印钞精确格式（参考爆款 `27万1848元` 分段精确到元，消除低位冻结感）：
 * - < 1万：`8520元`
 * - 1万 ~ 9999万：`27万1848元`（低 4 位精确到个位元，实时狂跳）
 * - 1亿 ~ 9999亿：`1亿5420万`
 * - >= 1万亿：`2万亿3800亿`
 */
export function formatExactMoney(value: number): string {
  if (!Number.isFinite(value)) return '∞';
  const sign = value < 0 ? '-' : '';
  const abs = Math.floor(Math.max(0, Math.abs(value)));
  if (abs < 1e4) return `${sign}${abs}元`;
  if (abs < 1e8) {
    const wan = Math.floor(abs / 1e4);
    const rem = abs % 1e4;
    return `${sign}${wan}万${String(rem).padStart(4, '0')}元`;
  }
  if (abs < 1e12) {
    const yi = Math.floor(abs / 1e8);
    const wan = Math.floor((abs % 1e8) / 1e4);
    return `${sign}${yi}亿${String(wan).padStart(4, '0')}万`;
  }
  if (abs < 1e16) {
    const wy = Math.floor(abs / 1e12);
    const yi = Math.floor((abs % 1e12) / 1e8);
    return `${sign}${wy}万亿${String(yi).padStart(4, '0')}亿`;
  }
  return `${sign}${formatMoney(abs)}`;
}

/** 紧凑倒计时格式 `MM:SS`（用于主屏在线领奖/增益图标底部实时角标） */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
