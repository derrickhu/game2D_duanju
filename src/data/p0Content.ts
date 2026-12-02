/**
 * P0 商业化留存与 10 阶「女王殿堂」进化预览静态配置：
 * - 7 天豪门签到（含第 7 天 SSR 高定/海量玫瑰大奖）
 * - 每日 5 档在线领好礼（5/10/20/30/60 分钟）
 * - 每日 6 项高频活跃任务 + 4 档鎏金活跃宝箱
 * - 10 阶女王进化“画大饼”预览（Lv.1 即可提前点看第 10 阶云顶星空女皇）
 */
import type { OutfitId } from './world.ts';

export interface CheckinRewardDef {
  day: number;
  title: string;
  subtitle: string;
  cashSec: number;
  minCash: number;
  roses: number;
  inspiration?: number;
  insiderTokens?: number;
  boostMult?: number;
  boostSec?: number;
  /** 第 7 天大奖：优先免费解锁 1 套未拥有的广告高定，若已全解锁则发额外 88 玫瑰 */
  grantRareOutfit?: boolean;
  highlight?: boolean;
}

export const CHECKIN_REWARDS: readonly CheckinRewardDef[] = [
  { day: 1, title: '首日起航金', subtitle: '创业启动包', cashSec: 600, minCash: 5000, roses: 3 },
  { day: 2, title: '心动玫瑰束', subtitle: '羁绊飙升礼', cashSec: 450, minCash: 8000, roses: 12, inspiration: 6 },
  { day: 3, title: '商海内幕包', subtitle: '风投翻盘券', cashSec: 1200, minCash: 30000, roses: 6, insiderTokens: 3 },
  { day: 4, title: '爆红热搜卡', subtitle: '5倍狂飙3分钟', cashSec: 900, minCash: 50000, roses: 18, boostMult: 5, boostSec: 180 },
  { day: 5, title: '研发秘方匣', subtitle: '十连灵感礼', cashSec: 2100, minCash: 150000, roses: 12, inspiration: 10 },
  { day: 6, title: '豪门红毯邀', subtitle: '巨额玫瑰礼', cashSec: 2400, minCash: 300000, roses: 28, insiderTokens: 5 },
  {
    day: 7,
    title: '限定高定礼服',
    subtitle: '永久帝国+8% · 或88玫瑰',
    cashSec: 3600,
    minCash: 800000,
    roses: 38,
    grantRareOutfit: true,
    highlight: true,
  },
];

export interface OnlineMilestoneDef {
  idx: number;
  minutes: number;
  seconds: number;
  title: string;
  desc: string;
  cashSec: number;
  minCash: number;
  roses: number;
  inspiration?: number;
  insiderTokens?: number;
  boostMult?: number;
  boostSec?: number;
}

export const ONLINE_MILESTONES: readonly OnlineMilestoneDef[] = [
  { idx: 0, minutes: 5, seconds: 300, title: '现金礼盒×5', desc: '在线满 5 分钟', cashSec: 300, minCash: 2500, roses: 2 },
  { idx: 1, minutes: 10, seconds: 600, title: '灵感爆棚袋', desc: '在线满 10 分钟', cashSec: 480, minCash: 8000, roses: 3, inspiration: 4 },
  { idx: 2, minutes: 20, seconds: 1200, title: '收益翻倍卡', desc: '在线满 20 分钟', cashSec: 600, minCash: 20000, roses: 5, boostMult: 3, boostSec: 300 },
  { idx: 3, minutes: 30, seconds: 1800, title: '商海金砖包', desc: '在线满 30 分钟', cashSec: 900, minCash: 60000, roses: 8, insiderTokens: 2 },
  { idx: 4, minutes: 60, seconds: 3600, title: '女王终极宝匣', desc: '在线满 60 分钟', cashSec: 1800, minCash: 200000, roses: 18, inspiration: 6 },
];

export type DailyTaskKey = 'tap' | 'upgrade' | 'order' | 'ad' | 'interact' | 'onlineMin';

export interface DailyTaskDef {
  id: string;
  key: DailyTaskKey;
  title: string;
  target: number;
  activity: number;
  cashSec: number;
  minCash: number;
  roses: number;
}

export const DAILY_TASKS: readonly DailyTaskDef[] = [
  { id: 'dt_tap', key: 'tap', title: '主舞台手艺营业 30 次', target: 30, activity: 20, cashSec: 180, minCash: 2000, roses: 2 },
  { id: 'dt_upgrade', key: 'upgrade', title: '升级手艺或产业 5 次', target: 5, activity: 20, cashSec: 240, minCash: 3500, roses: 2 },
  { id: 'dt_order', key: 'order', title: '接待顾客点单气泡 5 次', target: 5, activity: 20, cashSec: 300, minCash: 5000, roses: 3 },
  { id: 'dt_ad', key: 'ad', title: '体验任意福利加速 1 次', target: 1, activity: 20, cashSec: 420, minCash: 8000, roses: 4 },
  { id: 'dt_interact', key: 'interact', title: '研发 / 外勤 / 微聊互动 1 次', target: 1, activity: 20, cashSec: 360, minCash: 6000, roses: 3 },
  { id: 'dt_online', key: 'onlineMin', title: '今日累计营业 10 分钟', target: 10, activity: 20, cashSec: 600, minCash: 12000, roses: 5 },
];

export interface DailyChestDef {
  threshold: number;
  label: string;
  cashSec: number;
  minCash: number;
  roses: number;
  inspiration: number;
}

export const DAILY_CHESTS: readonly DailyChestDef[] = [
  { threshold: 20, label: '启程礼盒', cashSec: 240, minCash: 3000, roses: 3, inspiration: 2 },
  { threshold: 40, label: '鎏金宝箱', cashSec: 480, minCash: 10000, roses: 6, inspiration: 3 },
  { threshold: 60, label: '星耀宝匣', cashSec: 900, minCash: 30000, roses: 10, inspiration: 5 },
  { threshold: 100, label: '女皇御赐', cashSec: 1800, minCash: 100000, roses: 20, inspiration: 8 },
];

export interface PalaceTierDef {
  tier: number;
  name: string;
  rankTitle: string;
  unlockNetWorth: number;
  bonusLabel: string;
  empireMultHint: string;
  sceneImg: string;
  figureImg?: string;
  /** 若为完整构图插画（如第 10 阶云顶星空女皇）则直接全框铺陈，不再叠立绘 */
  fullIllustration?: boolean;
  outfitId?: OutfitId;
  tagline: string;
}

export const PALACE_TIERS: readonly PalaceTierDef[] = [
  {
    tier: 1, name: '一阶 · 老街微光', rankTitle: '夜市甜品摊主',
    unlockNetWorth: 0, bonusLabel: '初露锋芒 · 基础气场 ×1.0', empireMultHint: '×1.0',
    sceneImg: 'subpkg_images/v10_scene_tee.jpg', figureImg: 'subpkg_images/v10_suwan_tee.png',
    outfitId: 'tee', tagline: '一块外婆传下的桂花酥木牌，开启打脸逆袭第一幕。',
  },
  {
    tier: 2, name: '二阶 · 晚星首店', rankTitle: '晚星人气店长',
    unlockNetWorth: 1e4, bonusLabel: '解锁法式首店 · 收益加速 ×1.3', empireMultHint: '×1.3',
    sceneImg: 'subpkg_images/v10_scene_shirt.jpg', figureImg: 'subpkg_images/v10_suwan_shirt.png',
    outfitId: 'shirt', tagline: '网红排队三条街，陆屿与阿北助你稳稳站稳脚跟。',
  },
  {
    tier: 3, name: '三阶 · 江南茶韵', rankTitle: '连锁品牌主理人',
    unlockNetWorth: 1e5, bonusLabel: '国风非遗联名 · 收益加速 ×1.6', empireMultHint: '×1.6',
    sceneImg: 'subpkg_images/v13_scene_cheongsam.jpg', figureImg: 'subpkg_images/v13_suwan_cheongsam.png',
    outfitId: 'cheongsam', tagline: '玉兰珠扣旗袍亮相大学城，一口气吃下整条网红街。',
  },
  {
    tier: 4, name: '四阶 · 塞纳玫瑰', rankTitle: '商圈新锐投资人',
    unlockNetWorth: 1e6, bonusLabel: '击剑私邸入局 · 收益加速 ×2.0', empireMultHint: '×2.0',
    sceneImg: 'subpkg_images/v13_scene_rose_dress.jpg', figureImg: 'subpkg_images/v13_suwan_rose_dress.png',
    outfitId: 'rose_dress', tagline: '跻身 CBD 精英圈层，名流茶歇订单排至半年后。',
  },
  {
    tier: 5, name: '五阶 · 律政锋芒', rankTitle: '打脸维权女总裁',
    unlockNetWorth: 1e7, bonusLabel: '小香风总裁办 · 收益加速 ×2.4', empireMultHint: '×2.4',
    sceneImg: 'subpkg_images/v10_scene_tweed.jpg', figureImg: 'subpkg_images/v10_suwan_tweed.png',
    outfitId: 'tweed', tagline: '手握专利胜诉书，把苏氏抄袭案拍在全城热搜榜首。',
  },
  {
    tier: 6, name: '六阶 · 静奢画廊', rankTitle: '江景跨界大亨',
    unlockNetWorth: 5e7, bonusLabel: '超跑医美并进 · 收益加速 ×2.8', empireMultHint: '×2.8',
    sceneImg: 'subpkg_images/v13_scene_trench.jpg', figureImg: 'subpkg_images/v13_suwan_trench.png',
    outfitId: 'trench', tagline: '江景霓虹尽收眼底，顶奢俱乐部全员奉你为座上宾。',
  },
  {
    tier: 7, name: '七阶 · 红毯女王', rankTitle: '亿万慈善企业家',
    unlockNetWorth: 2e8, bonusLabel: '绯红星光红毯 · 收益加速 ×3.3', empireMultHint: '×3.3',
    sceneImg: 'subpkg_images/v13_scene_crimson_gown.jpg', figureImg: 'subpkg_images/v13_suwan_crimson_gown.png',
    outfitId: 'crimson_gown', tagline: '一袭正红拖尾惊艳慈善夜，旧日豪门再也高攀不起。',
  },
  {
    tier: 8, name: '八阶 · 摩天执掌', rankTitle: '百亿商界猎手',
    unlockNetWorth: 1e9, bonusLabel: '晚星大厦顶楼 · 收益加速 ×3.8', empireMultHint: '×3.8',
    sceneImg: 'subpkg_images/v10_scene_suit.jpg', figureImg: 'subpkg_images/v10_suwan_suit.png',
    outfitId: 'suit', tagline: '雪白高定西装俯瞰娱乐与资本中枢，一言定市场沉浮。',
  },
  {
    tier: 9, name: '九阶 · 盛氏归位', rankTitle: '盛家真千金掌门',
    unlockNetWorth: 1e10, bonusLabel: '星河藏青盛典 · 收益加速 ×4.4', empireMultHint: '×4.4',
    sceneImg: 'subpkg_images/v10_scene_gown.jpg', figureImg: 'subpkg_images/v10_suwan_gown.png',
    outfitId: 'gown', tagline: '盛氏家族信托正式合流，百亿商业帝国尽归晚星麾下。',
  },
  {
    tier: 10, name: '十阶 · 云顶星空女皇', rankTitle: '终极帝国掌舵人',
    unlockNetWorth: 1e11, bonusLabel: '终极形态 · 帝国气场 ×5.0', empireMultHint: '×5.0',
    sceneImg: 'subpkg_images/v15_palace_tier10.jpg',
    fullIllustration: true,
    tagline: '立于百层云顶玻璃殿堂之上，整座金色都市为你加冕！',
  },
];
