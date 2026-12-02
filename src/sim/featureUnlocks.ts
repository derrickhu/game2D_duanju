/**
 * 渐进式功能开放（7阶段里程碑）与新手指引元数据纯逻辑层：
 * - 纯函数、零 Pixi 依赖，可直接由 `tools/test-sim.ts` 单测；
 * - 统一管控主界面侧边悬浮栏（未开放完全隐藏，达成时贺卡飞入）与底部主导航栏（带锁预告）。
 */
import { ICONS } from '../data/art.ts';
import { STAFF } from '../data/staff.ts';
import type { GameSave } from './save.ts';

export type FeatureId =
  | 'nav_shop'
  | 'nav_hero'
  | 'side_phone'
  | 'nav_staff'
  | 'side_lab'
  | 'side_welfare'
  | 'buy_mode'
  | 'nav_wardrobe'
  | 'street_event'
  | 'side_dispatch'
  | 'side_stock';

export type GuideId =
  | 'core_loop'
  | 'guide_lab'
  | 'guide_battle'
  | 'guide_dispatch'
  | 'guide_stock';

export interface FeatureUnlockMeta {
  id: FeatureId;
  stage: number;
  title: string;
  subtitle: string;
  benefitLine: string;
  lockToast: string;
  iconPath: string;
  /** 是否在解锁时弹出「✦ 新玩法开启」仪式贺卡并播放飞入槽位动效 */
  ceremonyPopup: boolean;
  /** 贺卡飞入的目标槽位锚点 ID */
  flyTargetAnchor?: string;
  /** 解锁后可衔接的首秀微引导 ID */
  microGuideId?: GuideId;
}

export const ALL_FEATURE_IDS: readonly FeatureId[] = [
  'nav_shop',
  'nav_hero',
  'side_phone',
  'nav_staff',
  'side_lab',
  'side_welfare',
  'buy_mode',
  'nav_wardrobe',
  'street_event',
  'side_dispatch',
  'side_stock',
];

export const FEATURE_UNLOCK_META: Readonly<Record<FeatureId, FeatureUnlockMeta>> = {
  nav_shop: {
    id: 'nav_shop',
    stage: 1,
    title: '名下产业版图',
    subtitle: '挂牌首家实体门店 · 开启每秒自动躺赚',
    benefitLine: '解锁 2.5D 商业版图与实景门店经营厅',
    lockToast: '先完成首单甜品并精进手艺（或攒够 ¥100）解锁「产业」',
    iconPath: ICONS.shop,
    ceremonyPopup: false,
    flyTargetAnchor: 'home.nav_shop',
  },
  nav_hero: {
    id: 'nav_hero',
    stage: 2,
    title: '心动合伙人',
    subtitle: '邂逅宿命男主 · 激活专属商业特权',
    benefitLine: '培养心动羁绊解锁专属暴击、自动接单与剧情',
    lockToast: '在「产业」开启首家甜品摊结识合伙人后开放',
    iconPath: ICONS.rose,
    ceremonyPopup: false,
    flyTargetAnchor: 'home.nav_hero',
  },
  side_phone: {
    id: 'side_phone',
    stage: 2,
    title: '晚星微聊手机',
    subtitle: '私人暧昧消息与名利场朋友圈动态',
    benefitLine: '回复男主私信与点赞动态可免费领取心动玫瑰',
    lockToast: '开启首家甜品摊结识陆屿后解锁手机微聊',
    iconPath: ICONS.phone,
    ceremonyPopup: false,
    flyTargetAnchor: 'home.side_phone',
  },
  nav_staff: {
    id: 'nav_staff',
    stage: 2,
    title: '精英店员团队',
    subtitle: '招募高颜值专长店员 · 委任驻店金牌主理人',
    benefitLine: '店员提供每秒收益，进店驻守更享 ×1.35 专长共振',
    lockToast: '先在「产业」开启甜品摊后再招募店员',
    iconPath: ICONS.staff,
    ceremonyPopup: false,
    flyTargetAnchor: 'home.nav_staff',
  },
  side_lab: {
    id: 'side_lab',
    stage: 3,
    title: '爆品研发工坊',
    subtitle: '破译外婆传世秘方 · 打造镇店招牌与贵宾茶歇',
    benefitLine: '首创配方赠心动玫瑰，挂载门店秒伤与客单价暴涨',
    lockToast: '甜品摊升至 Lv.5 解锁爆品研发工坊',
    iconPath: ICONS.sideLab,
    ceremonyPopup: true,
    flyTargetAnchor: 'home.side_lab',
    microGuideId: 'guide_lab',
  },
  side_welfare: {
    id: 'side_welfare',
    stage: 3,
    title: '极速增益中心',
    subtitle: '闺蜜连点器 ×4 暴增 · 全自动营业管家',
    benefitLine: '解锁连点器与全自动营业，解放双手高速印钞',
    lockToast: '甜品摊升至 Lv.5 解锁连点器与自动营业',
    iconPath: ICONS.p0MultiTap,
    ceremonyPopup: false,
    flyTargetAnchor: 'home.side_welfare',
  },
  buy_mode: {
    id: 'buy_mode',
    stage: 3,
    title: '批量连升档位',
    subtitle: '支持 ×1 / ×10 / 直冲质变里程碑',
    benefitLine: '一键连升直达里程碑翻倍节点',
    lockToast: '甜品摊升至 Lv.5 解锁批量升级档位',
    iconPath: ICONS.questStar,
    ceremonyPopup: false,
  },
  nav_wardrobe: {
    id: 'nav_wardrobe',
    stage: 4,
    title: '千金高定衣橱',
    subtitle: '解锁高定礼服与专属名流场景 · 永久收益加成',
    benefitLine: '每解锁一套高定穿搭，商业帝国总收益永久 +8%',
    lockToast: '身价达 ¥1万 并打赢第 1 章商战解锁「千金衣橱」',
    iconPath: ICONS.wardrobe,
    ceremonyPopup: true,
    flyTargetAnchor: 'home.nav_wardrobe',
  },
  street_event: {
    id: 'street_event',
    stage: 4,
    title: '总裁街头奇遇',
    subtitle: '突发商海交锋 · 稳健公关 / 实力反击 / 资本掀桌',
    benefitLine: '凭店员专长与门店底蕴赢取多倍赔偿与全城爆单',
    lockToast: '推进至第 1 章后触发街头商业奇遇',
    iconPath: ICONS.event,
    ceremonyPopup: false,
  },
  side_dispatch: {
    id: 'side_dispatch',
    stage: 5,
    title: '商业外勤中心',
    subtitle: '选派空闲帅哥精英组队 · 冲击 100% 大成功暴击',
    benefitLine: '赢取大额现金、玫瑰、研发灵感与股市研报券',
    lockToast: '录用满 2 名店员（或开启甜品店）后开放商业外勤',
    iconPath: ICONS.sideDispatch,
    ceremonyPopup: true,
    flyTargetAnchor: 'home.side_dispatch',
    microGuideId: 'guide_dispatch',
  },
  side_stock: {
    id: 'side_stock',
    stage: 6,
    title: '晚星风投 · 股市操盘',
    subtitle: '掌握男主内幕风声 · 重仓做空宿敌「苏氏食品」',
    benefitLine: '低买高卖或借券做空痛宰仇家，亏损绝不倒扣身价',
    lockToast: '身价达到 ¥10万（进军第 2 章大学城）解锁风投操盘',
    iconPath: ICONS.sideStock,
    ceremonyPopup: true,
    flyTargetAnchor: 'home.side_stock',
    microGuideId: 'guide_stock',
  },
};

function hiredStaffCount(save: GameSave): number {
  let count = 0;
  for (const s of STAFF) {
    if ((save.staff?.[s.id] ?? 0) > 0) count += 1;
  }
  return count;
}

function hasAnyHeroBond(save: GameSave): boolean {
  return Object.values(save.bonds ?? {}).some((v) => (v ?? 0) > 0);
}

/** 纯条件判定：不读缓存，仅判断当前数值/经营状态是否已达某功能门槛 */
export function isFeatureConditionMet(save: GameSave, id: FeatureId): boolean {
  if ((save.season ?? 1) > 1) return true;
  const stallLv = save.shops?.stall ?? 0;
  const dessertLv = save.shops?.dessert ?? 0;
  const hired = hiredStaffCount(save);

  switch (id) {
    case 'nav_shop':
      return save.skillLevel >= 2 || save.netWorth >= 100 || stallLv >= 1 || save.questIndex >= 1;
    case 'nav_hero':
    case 'side_phone':
      return stallLv >= 1 || hasAnyHeroBond(save);
    case 'nav_staff':
      return stallLv >= 1 || hired >= 1;
    case 'side_lab':
    case 'side_welfare':
    case 'buy_mode':
      return (
        stallLv >= 5
        || (hired >= 1 && save.netWorth >= 2_000)
        || Object.keys(save.discoveredRecipes ?? {}).some((k) => (save.discoveredRecipes[k] ?? 0) > 0)
      );
    case 'nav_wardrobe':
    case 'street_event':
      return (
        (save.clearedBattles ?? []).includes(1)
        || save.netWorth >= 25_000
        || save.outfit !== 'tee'
        || (save.adUnlocked ?? []).some((k) => k.startsWith('outfit:'))
      );
    case 'side_dispatch':
      return hired >= 2 || dessertLv >= 1 || (save.dispatches?.length ?? 0) > 0;
    case 'side_stock':
      return save.netWorth >= 100_000 || Object.keys(save.stockPositions ?? {}).length > 0;
  }
}

/** 计算当前存档满足条件的全部功能列表 */
export function evaluateMetFeatures(save: GameSave): FeatureId[] {
  return ALL_FEATURE_IDS.filter((id) => isFeatureConditionMet(save, id));
}

/** 判断某功能当前是否已开放（持久化记录优先，保证一旦解锁永不回退） */
export function isFeatureUnlocked(save: GameSave, id: FeatureId): boolean {
  if ((save.season ?? 1) > 1) return true;
  if (save.unlockedFeatures?.includes(id)) return true;
  return isFeatureConditionMet(save, id);
}

/**
 * 首页左右商业/留存侧栏的渐进开放判定：
 * - 开局核心 5 步教学期间完全隐藏（保持极简清爽且不冲乱启动资金节奏）；
 * - 核心 5 步完成后开放左侧留存/殿堂（签到/在线/活跃/女王殿堂）与右侧前 2 项（财神急单/收益转盘）；
 * - 阶段 3（side_welfare，甜品摊 Lv.5）补齐右侧「连点器 / 自动营业」。
 */
export function getSideRailUnlockPhase(save: GameSave): {
  retentionUnlocked: boolean;
  boostersUnlocked: boolean;
} {
  const retentionUnlocked = (save.season ?? 1) > 1
    || (save.tutorialStep ?? 0) >= 99
    || Boolean(save.completedGuides?.includes('core_loop'));
  const boostersUnlocked = retentionUnlocked && isFeatureUnlocked(save, 'side_welfare');
  return { retentionUnlocked, boostersUnlocked };
}

/** 将新达标的功能写入 `save.unlockedFeatures`，并返回本次新解锁的 `FeatureId[]`（按阶段排序） */
export function syncNewlyUnlockedFeatures(save: GameSave): FeatureId[] {
  if (!Array.isArray(save.unlockedFeatures)) save.unlockedFeatures = [];
  const newlyUnlocked: FeatureId[] = [];
  for (const id of ALL_FEATURE_IDS) {
    if (save.unlockedFeatures.includes(id)) continue;
    if (isFeatureConditionMet(save, id)) {
      save.unlockedFeatures.push(id);
      newlyUnlocked.push(id);
    }
  }
  return newlyUnlocked;
}

/** 为升级前的老存档自动推断已完成的引导，避免老玩家读档重复弹教学 */
export function inferCompletedGuidesForLegacySave(save: GameSave): GuideId[] {
  const done: GuideId[] = [];
  const stallLv = save.shops?.stall ?? 0;
  const hired = hiredStaffCount(save);

  if (save.tutorialStep >= 99 || (stallLv >= 1 && hired >= 1) || save.netWorth >= 1000) {
    done.push('core_loop');
  }
  if (Object.keys(save.discoveredRecipes ?? {}).length > 0 || save.netWorth >= 10_000) {
    done.push('guide_lab');
  }
  if ((save.clearedBattles ?? []).length > 0 || save.netWorth >= 50_000) {
    done.push('guide_battle');
  }
  if ((save.dispatches ?? []).length > 0 || hired >= 3 || save.netWorth >= 100_000) {
    done.push('guide_dispatch');
  }
  if (Object.keys(save.stockPositions ?? {}).length > 0 || save.netWorth >= 500_000) {
    done.push('guide_stock');
  }
  return done;
}
