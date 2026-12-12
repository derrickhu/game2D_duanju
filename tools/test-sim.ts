import assert from 'node:assert/strict';
import { STAFF } from '../src/data/staff.ts';
import { STREET_EVENTS } from '../src/data/streetEvents.ts';
import { formatClock, formatExactMoney, formatMoney } from '../src/sim/format.ts';
import {
  activateAutoTap,
  activateMultiTap,
  activeMultiTapMultiplier,
  activeWheelMultiplier,
  claimFortuneRush,
  computeFortuneRushBase,
  isAutoTapActive,
  spinIncomeWheel,
} from '../src/sim/iaaBoostSim.ts';
import {
  canClaimCheckinToday,
  claimCheckinToday,
  claimDailyChest,
  claimDailyTask,
  claimOnlineMilestone,
  dailyActivityPoints,
  nextOnlineMilestoneStatus,
  recordDailyProgress,
  resolveStagePartners,
  tickOnlineSeconds,
} from '../src/sim/retentionSim.ts';
import { createSave, normalizeSave } from '../src/sim/save.ts';
import {
  areaStaffMultiplier, baseIncomePerSec, computeSynergies, maxAffordableLevels,
  shopIncome, shopUpgradeCost, shopUpgradeCostN, skillValue, staffIncome,
  staffStar, staffUpgradeCost, tapValue,
} from '../src/sim/economy.ts';
import {
  buyShop, claimRushOrder, clearChapterBattle, computeOffline, investBond,
  likeMoment, prestigeSeason, replyChat, resolveStreetEvent, serveCustomerOrder,
  startLiveBoost, tap, tapInteractive, tick, upgradeSkill, upgradeStaff,
  assignShopManager, claimStaffDispatch, craftRecipe, equipShopRecipe,
  settleStock, spendInsiderToken, startStaffDispatch, tradeStock, winAreaCrownBattle,
} from '../src/sim/actions.ts';
import { CHAPTER_BATTLES } from '../src/data/battleCards.ts';
import { buildBattleHand, evaluateSuitRelation, resolveCardClash } from '../src/sim/battle.ts';
import { shopIncomeIn } from '../src/sim/economy.ts';
import { DISPATCH_BY_ID } from '../src/data/dispatch.ts';
import { STOCK_RUMORS } from '../src/data/stocks.ts';
import { rollDispatchBoard } from '../src/sim/dispatchSim.ts';
import { advanceStockMarket, currentRumor, currentStockPrice, isInsiderUnlocked, isStockUnlocked } from '../src/sim/stockSim.ts';
import { claimQuest, currentQuest } from '../src/sim/quests.ts';
import {
  ALL_FEATURE_IDS,
  getSideRailUnlockPhase,
  isFeatureUnlocked,
  syncNewlyUnlockedFeatures,
} from '../src/sim/featureUnlocks.ts';
import {
  bondBlockReason, crossedThresholds, currentChapter, effectiveBond,
  isVideoAdPending, isVideoUnlocked, nextGoal, unreadChatCount,
} from '../src/sim/unlocks.ts';
import {
  buildMatrixJumpPath,
  matrixProgressStage,
  parseMatrixRules,
  selectActiveMatrixRule,
} from '../src/sim/matrixRules.ts';

const NOW = 1_800_000_000_000;
let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test('formatMoney 中文单位', () => {
  assert.equal(formatMoney(999), '999');
  assert.equal(formatMoney(12345), '1.23万');
  assert.equal(formatMoney(1.5e9), '15.0亿');
  assert.equal(formatMoney(2e12), '2.00万亿');
  assert.equal(formatMoney(3e16), '3.00京');
});

test('门店价格几何级数，批量 = 逐级之和', () => {
  let sum = 0;
  for (let l = 3; l < 8; l++) sum += shopUpgradeCost('stall', l);
  assert.ok(Math.abs(shopUpgradeCostN('stall', 3, 5) - sum) < 1e-6);
  const n = maxAffordableLevels('stall', 3, sum + 1);
  assert.equal(n, 5);
});

test('里程碑翻倍与玫瑰奖励', () => {
  assert.equal(shopIncome('stall', 9, 0), 9);
  assert.equal(shopIncome('stall', 10, 0), 20);
  assert.ok(Math.abs(shopIncome('stall', 10, 2) - 28) < 1e-9);
  assert.equal(skillValue(10), 100);
  const s = createSave(NOW);
  s.money = 1e6;
  const r = buyShop(s, 'stall', 10);
  assert.equal(r?.milestoneReached, 10);
  assert.equal(s.roses, 2);
});

test('点击：技能 + 4% 每秒收益，连击 ×2，Fever 满槽触发', () => {
  const s = createSave(NOW);
  assert.equal(tapValue(s, NOW, false), 5);
  assert.equal(tapValue(s, NOW, true), 10);
  s.money = 1e6;
  buyShop(s, 'stall', 10);
  assert.ok(Math.abs(tapValue(s, NOW, false) - (5 + 20 * 0.04)) < 1e-9);
  for (let i = 0; i < 9; i++) serveCustomerOrder(s, NOW);
  const tenth = serveCustomerOrder(s, NOW);
  assert.equal(tenth.feverTriggered, true);
  assert.ok(s.feverUntil > NOW);
});

test('开店遇到男主，优先用玫瑰升羁绊且受章节门槛限制', () => {
  const s = createSave(NOW);
  s.netWorth = 1e4;
  s.money = 1e6;
  s.roses = 10;
  const r = buyShop(s, 'dessert', 1);
  assert.equal(r?.metHero, 'luyu');
  const moneyAfterShop = s.money;
  assert.ok(investBond(s, 'luyu'));
  assert.equal(s.bonds.luyu, 2);
  assert.equal(s.roses, 4); // 优先扣玫瑰，不扣开店现金
  assert.equal(s.money, moneyAfterShop);
  assert.equal(bondBlockReason(s, 'luyu'), '主线第 4 章后解锁');
  assert.ok(!investBond(s, 'luyu'));
  s.netWorth = 1e7;
  s.roses = 20;
  assert.ok(investBond(s, 'luyu'));
  assert.equal(s.bonds.luyu, 3);
});

test('老店 Lv25/50 商业协同光环与男主合伙人特权生效', () => {
  const s = createSave(NOW);
  s.netWorth = 1e7;
  s.money = 1e11;
  buyShop(s, 'law', 25); // 律所 Lv25 -8% 升级费 + 沈砚 Lv1 -3% = -11%
  const syn = computeSynergies(s);
  assert.ok(Math.abs(syn.costDiscount - 0.11) < 1e-9);
  buyShop(s, 'cafe', 1); // 遇到江叙白 Lv1 -> 每秒自动点击 1 次
  const before = s.money;
  tick(s, 1, NOW);
  assert.ok(s.money > before + baseIncomePerSec(s) * 0.99);
  // 陆屿暴击测试
  buyShop(s, 'dessert', 1);
  const critRes = tapInteractive(s, NOW, false, 0.01);
  assert.equal(critRes.crit, true);
});

test('未解锁门店不能买 & 身价只涨不跌', () => {
  const s = createSave(NOW);
  s.money = 1e12;
  assert.equal(buyShop(s, 'cafe', 1), null);

  const s2 = createSave(NOW);
  for (let i = 0; i < 10; i++) tap(s2, NOW, false);
  assert.equal(s2.netWorth, 50);
  s2.money = 100;
  s2.netWorth = 100;
  buyShop(s2, 'stall', 1);
  assert.equal(s2.money, 0);
  assert.equal(s2.netWorth, 100);
});

test('tick、离线与急单直播', () => {
  const s = createSave(NOW);
  s.money = 1e6;
  buyShop(s, 'stall', 10);
  const base = baseIncomePerSec(s);
  tick(s, 2, NOW);
  assert.ok(Math.abs(s.netWorth - base * 2) < 1e-6);
  const off = computeOffline(s, NOW + 10 * 3600 * 1000);
  assert.equal(off.seconds, 2 * 3600);
  assert.ok(Math.abs(off.amount - base * 7200 * 0.5) < 1e-6);

  const s2 = createSave(NOW);
  assert.equal(claimRushOrder(s2, NOW), 1000);
  startLiveBoost(s2, NOW);
  startLiveBoost(s2, NOW);
  assert.equal(s2.boostUntil, NOW + 1200 * 1000);
});

test('章节、视频解锁、微聊、商战与赛季转生', () => {
  const s = createSave(NOW);
  assert.equal(currentChapter(0), 0);
  assert.ok(isVideoUnlocked(s, 'ch00'));
  s.netWorth = 1e4;
  assert.ok(isVideoUnlocked(s, 'ch01_s01'));
  assert.equal(nextGoal(s)?.target, 1e5);
  assert.equal(clearChapterBattle(s, 1), 3);
  assert.equal(clearChapterBattle(s, 1), 0);

  s.money = 1e6;
  buyShop(s, 'dessert', 1);
  assert.ok(unreadChatCount(s) >= 1);
  assert.equal(replyChat(s, 'luyu_1', 0), 2);
  assert.equal(likeMoment(s, 'm_ch1'), 1);

  const evRes = resolveStreetEvent(s, STREET_EVENTS[0], 0, NOW);
  assert.ok(evRes.cash > 0 && evRes.roses > 0);

  s.netWorth = 1e9;
  assert.equal(effectiveBond(s, 'fujingshen'), 5);
  assert.ok(isVideoAdPending(s, 'fujingshen_alt'));
  s.adUnlocked.push('fujingshen_alt');
  assert.ok(isVideoUnlocked(s, 'fujingshen_alt'));

  // 终章转生测试
  s.netWorth = 1e11;
  const rosesBefore = s.roses;
  assert.ok(prestigeSeason(s, NOW));
  assert.equal(s.season, 2);
  assert.equal(s.netWorth, 0);
  assert.equal(s.bonds.luyu, 1);
  assert.equal(s.roses, rosesBefore + 15);
  assert.ok(Math.abs(computeSynergies(s).seasonMult - 2.2) < 1e-9);
});

test('跨门槛检测与坏档兜底', () => {
  const c = crossedThresholds(5e3, 2e5);
  assert.deepEqual(c.chapters.map((x) => x.id), [1, 2]);
  assert.deepEqual(c.areas.map((x) => x.id), ['campus']);

  const s = normalizeSave({ version: 1, money: NaN, netWorth: -5, skillLevel: 0 }, NOW);
  assert.equal(s.money, 0);
  assert.equal(s.netWorth, 0);
  assert.equal(s.skillLevel, 1);
});

test('店员批量升级、升星与团建加成', () => {
  const s = createSave(NOW);
  s.money = 1e9;
  assert.equal(upgradeStaff(s, 'abei'), null);
  buyShop(s, 'stall', 1);
  assert.equal(staffUpgradeCost('abei', 0), 250);
  const hired = upgradeStaff(s, 'abei');
  assert.equal(hired?.hired, true);
  const toStar = upgradeStaff(s, 'abei', 'next');
  assert.equal(s.staff.abei, 10);
  assert.equal(toStar?.newStar, 2);
  assert.equal(staffStar(10), 2);
  assert.equal(STAFF.length, 20);

  s.netWorth = 1e4;
  buyShop(s, 'dessert', 1);
  for (const id of ['linqi', 'xiaoman', 'wenyan'] as const) upgradeStaff(s, id);
  assert.equal(areaStaffMultiplier(s, 'oldstreet'), 2);
  assert.ok(staffIncome('abei', 10) > 0);
});

test('主线任务含玫瑰奖励且 56 条后无缝衔接无限帝国任务', () => {
  const s = createSave(NOW);
  assert.equal(currentQuest(s)?.done, false);
  for (let i = 0; i < 6; i++) tap(s, NOW, false);
  assert.equal(currentQuest(s)?.done, true);
  assert.equal(claimQuest(s), 200);
  assert.equal(s.roses, 1);
  assert.equal(s.questIndex, 1);
  s.questIndex = 999;
  assert.ok(currentQuest(s) !== null);
});

test('招牌爆品研发室：命中传世配方 SS 月宫金桂星星酥 + 挂载门店秒伤提升', () => {
  const s = createSave(NOW);
  s.money = 1e6;
  buyShop(s, 'stall', 5);
  const incBefore = shopIncomeIn(s, 'stall');
  const crafted = craftRecipe(s, 'puff', 'osmanthus', 'starbox');
  assert.ok(crafted);
  assert.equal(crafted.isNew, true);
  assert.equal(crafted.recipe.grade, 'SS');
  assert.equal(crafted.recipe.name, '月宫金桂星星酥');
  assert.equal(crafted.rosesGained, 5);
  assert.ok(equipShopRecipe(s, 'stall', crafted.recipe.comboKey));
  const incAfter = shopIncomeIn(s, 'stall');
  assert.ok(incAfter > incBefore * 1.65);
});

test('店员四大专长驻店共振 + 商业外勤组队派遣与结算', () => {
  const s = createSave(NOW);
  s.netWorth = 1e4;
  s.money = 1e7;
  buyShop(s, 'dessert', 5);
  upgradeStaff(s, 'wenyan', 10); // 温禾 Lv10 = ★2，craft 专长契合甜品店
  const beforeMgr = shopIncomeIn(s, 'dessert');
  assert.ok(assignShopManager(s, 'dessert', 'wenyan'));
  const afterMgr = shopIncomeIn(s, 'dessert');
  assert.ok(afterMgr > beforeMgr * 1.35);

  assert.ok(startStaffDispatch(s, 0, 'dp_osmanthus_pick', ['wenyan'], NOW));
  assert.equal(claimStaffDispatch(s, 0, NOW + 10_000), null); // 未到期不可领
  const got = claimStaffDispatch(s, 0, NOW + 80_000, 0.01);
  assert.ok(got);
  assert.equal(got.greatSuccess, true);
  assert.ok(got.cash > 0 && got.roses >= 3 && got.inspiration >= 3);
});

test('晚星风投：借券做空苏氏食品暴利 + 亏损绝不倒扣历史身价', () => {
  const s = createSave(NOW);
  s.money = 10_000;
  s.netWorth = 10_000;
  const openPrice = currentStockPrice(s, 'sushi');
  const opened = tradeStock(s, 'sushi', 'short', 0.5); // 5000 做空苏氏
  assert.equal(opened.ok, true);
  assert.equal(s.money, 5_000);

  // 苏氏股价腰斩暴跌 -> 做空狂赚
  s.stockPrices.sushi = [openPrice, openPrice * 0.5];
  const closedWin = settleStock(s, 'sushi');
  assert.equal(closedWin.ok, true);
  assert.equal(closedWin.wasShortSushi, true);
  assert.ok(closedWin.pnl > 2_000);
  assert.ok(s.netWorth > 12_000);

  // 反向测试：若做多遇到下跌，只亏本金，绝不倒扣历史最高 netWorth
  const peakNetWorth = s.netWorth;
  tradeStock(s, 'oldst', 'long', 0.5);
  s.stockPrices.oldst = [24, 15];
  const closedLoss = settleStock(s, 'oldst');
  assert.ok(closedLoss.pnl < 0);
  assert.equal(s.netWorth, peakNetWorth);

  assert.equal(spendInsiderToken(s, NOW), true);

  // 渐进开放校验：初始仅开放苏氏与老街，其余三股未解锁且拒绝下单
  assert.equal(isStockUnlocked(s, 'sushi'), true);
  assert.equal(isStockUnlocked(s, 'oldst'), true);
  assert.equal(isStockUnlocked(s, 'chain'), false);
  assert.equal(isStockUnlocked(s, 'glow'), false);
  assert.equal(isStockUnlocked(s, 'star'), false);
  assert.equal(tradeStock(s, 'star', 'long', 0.5).ok, false);

  // 即使老档 stockRumorId 指向未解锁标的，currentRumor 也自动回落到已开放标的；且多次刷新绝不刷出未解锁赛道风声
  s.stockRumorId = 'rm_star_flop';
  assert.equal(isStockUnlocked(s, currentRumor(s).stockId), true);
  for (let i = 0; i < 12; i++) {
    advanceStockMarket(s, NOW + i * 20_000);
    assert.equal(isStockUnlocked(s, currentRumor(s).stockId), true);
  }

  // 严格男主结识门禁：哪怕养出 3★ 风控店员，未结识对应男主也不得提前泄露男主密报！
  s.staff.chenlie = 50; // ★4 风控店员
  const shenRumor = STOCK_RUMORS.find((r) => r.insiderHero === 'shenyan')!;
  assert.equal(isInsiderUnlocked(s, shenRumor), false);
  s.bonds.shenyan = 1;
  assert.equal(isInsiderUnlocked(s, shenRumor), true);

  // 开业「经纪公司」或结识「周以宁」即可解锁「顶流娱乐」
  s.bonds.zhouyining = 1;
  assert.equal(isStockUnlocked(s, 'star'), true);

  // 外勤商单严格按章节过滤：第 0 章绝不越级刷出第 1~2 章 CBD 商单
  const ch0 = createSave(NOW);
  const board = rollDispatchBoard(ch0);
  assert.equal(board.length, 4);
  for (const mid of board) {
    assert.equal(DISPATCH_BY_ID.get(mid)?.minChapter, 0);
  }
});

test('3回合商战三系克制倍率、商圈冠名加成与三选一检定/豪赌奇遇', () => {
  assert.equal(evaluateSuitRelation('rep', 'cap'), 'counter');
  assert.equal(evaluateSuitRelation('cap', 'leg'), 'counter');
  assert.equal(evaluateSuitRelation('leg', 'rep'), 'counter');

  const s = createSave(NOW);
  s.netWorth = 1e4;
  s.money = 5e4;
  buyShop(s, 'stall', 5);
  const enc = CHAPTER_BATTLES.get(1)!;
  const hand = buildBattleHand(s, enc);
  assert.equal(hand.length, 3);
  const legCard = hand.find((c) => c.suit === 'leg')!;
  const clashCounter = resolveCardClash(legCard, enc.moves[0], enc.recommendedPower); // leg beats rep
  assert.equal(clashCounter.relation, 'counter');
  assert.ok(clashCounter.damagePct >= 45);

  const beforeCrown = shopIncomeIn(s, 'stall');
  const crown = winAreaCrownBattle(s, 'oldstreet');
  assert.equal(crown?.newTier, 1);
  assert.ok(shopIncomeIn(s, 'stall') > beforeCrown * 1.19);

  // 突发事件：方案二实力检定 & 方案三资本豪赌
  const checkRes = resolveStreetEvent(s, STREET_EVENTS[0], 1, NOW, 0.01);
  assert.equal(checkRes.won, true);
  const gambleWin = resolveStreetEvent(s, STREET_EVENTS[0], 2, NOW, 0.01);
  assert.equal(gambleWin.won, true);
  assert.equal(gambleWin.feverTriggered, true);
});

test('渐进式 7 阶段功能开放、新手零断档资金链、老档无损回填与转生永久保留', () => {
  const s = createSave(NOW);
  // Stage 0：开局全部 11 个进阶/侧边功能均未解锁，左右商业/留存侧栏同样全部隐藏
  for (const fid of ALL_FEATURE_IDS) {
    assert.equal(isFeatureUnlocked(s, fid), false, `expected ${fid} locked on fresh save`);
  }
  s.tutorialStep = 1;
  assert.deepEqual(getSideRailUnlockPhase(s), { retentionUnlocked: false, boostersUnlocked: false });

  // Step 1~3：制作 6 次甜品 -> 领首单 ¥200 -> 升手艺 Lv.2 (花 ¥50) -> 解锁「产业」且剩余现金 >= ¥100！
  for (let i = 0; i < 6; i++) tap(s, NOW, false);
  assert.equal(claimQuest(s), 200);
  assert.equal(upgradeSkill(s, 1), true);
  assert.ok(s.money >= 100);
  const u1 = syncNewlyUnlockedFeatures(s);
  assert.ok(u1.includes('nav_shop'));
  assert.equal(isFeatureUnlocked(s, 'side_lab'), false);

  // Step 4：花 ¥100 挂牌甜品摊 -> 解锁伙伴、微聊、店员，并完成 q1 (+¥300，立刻够 ¥250 招阿北！)
  assert.ok(buyShop(s, 'stall', 1));
  const u2 = syncNewlyUnlockedFeatures(s);
  assert.ok(u2.includes('nav_hero') && u2.includes('side_phone') && u2.includes('nav_staff'));
  assert.equal(claimQuest(s), 300);
  assert.ok(s.money >= 250);

  // Step 5：招阿北 -> 完成 q2 (+¥400) -> 委任驻店店长 -> 核心 5 步完成，先亮左侧留存/殿堂与右侧前 2 项（财神/转盘）
  assert.ok(upgradeStaff(s, 'abei', 1));
  assert.equal(claimQuest(s), 400);
  assert.ok(assignShopManager(s, 'stall', 'abei'));
  s.completedGuides.push('core_loop');
  assert.deepEqual(getSideRailUnlockPhase(s), { retentionUnlocked: true, boostersUnlocked: false });

  // Stage 3：甜品摊升至 Lv.5 -> 解锁爆品研发、极速增益（连点器/自动营业）与档位胶囊
  s.money += 1000;
  assert.ok(buyShop(s, 'stall', 4));
  const u3 = syncNewlyUnlockedFeatures(s);
  assert.ok(u3.includes('side_lab') && u3.includes('side_welfare') && u3.includes('buy_mode'));
  assert.deepEqual(getSideRailUnlockPhase(s), { retentionUnlocked: true, boostersUnlocked: true });
  assert.equal(isFeatureUnlocked(s, 'side_dispatch'), false);

  // Stage 4：打赢第 1 章商战 -> 解锁千金衣橱与街头奇遇
  s.netWorth = 10_000;
  clearChapterBattle(s, 1);
  const u4 = syncNewlyUnlockedFeatures(s);
  assert.ok(u4.includes('nav_wardrobe') && u4.includes('street_event'));

  // Stage 5：录用第 2 位店员林栖 -> 解锁商业外勤
  s.money += 5000;
  assert.ok(upgradeStaff(s, 'linqi', 1));
  const u5 = syncNewlyUnlockedFeatures(s);
  assert.ok(u5.includes('side_dispatch'));
  assert.equal(isFeatureUnlocked(s, 'side_stock'), false);

  // Stage 6：身价达 10 万 -> 解锁晚星风投操盘
  s.netWorth = 100_000;
  const u6 = syncNewlyUnlockedFeatures(s);
  assert.ok(u6.includes('side_stock'));

  // 老存档无损兼容：不含 unlockedFeatures 的中期存档读入后自动补齐对应功能与已完成引导
  const legacy = normalizeSave({
    version: 1,
    money: 50_000,
    netWorth: 200_000,
    shops: { stall: 12, dessert: 3 },
    staff: { abei: 5, linqi: 2 },
    clearedBattles: [1],
  }, NOW);
  assert.equal(legacy.unlockedFeatures.length, ALL_FEATURE_IDS.length);
  assert.ok(legacy.completedGuides.includes('core_loop'));

  // 终章转生第 2 季：保留全部已解锁功能，不逼老玩家重做新手期
  s.netWorth = 1e11;
  assert.equal(prestigeSeason(s, NOW), true);
  assert.equal(s.season, 2);
  for (const fid of ALL_FEATURE_IDS) {
    assert.equal(isFeatureUnlocked(s, fid), true);
  }
});

test('P0 精确滚数格式化与倒计时格式', () => {
  assert.equal(formatExactMoney(852), '852元');
  assert.equal(formatExactMoney(271848), '27万1848元');
  assert.equal(formatExactMoney(10005), '1万0005元');
  assert.equal(formatExactMoney(154200000), '1亿5420万');
  assert.equal(formatClock(285), '04:45');
  assert.equal(formatClock(0), '00:00');
});

test('P0 IAA 钩子：2~10倍转盘升档、连点器、自动营业与十倍财神急单', () => {
  const s = createSave(NOW);
  s.money = 1e6;
  buyShop(s, 'stall', 10);
  const baseTap = tapValue(s, NOW, false);

  // 收益转盘：首次抽取（高 rand 命中 10 倍）并自动生效于点击与秒赚
  const w1 = spinIncomeWheel(s, NOW, 0.999);
  assert.equal(w1.mult, 10);
  assert.equal(activeWheelMultiplier(s, NOW), 10);
  assert.ok(Math.abs(tapValue(s, NOW, false) - baseTap * 10) < 1e-6);

  // 连抽第 2 次升档 Lv.2
  const w2 = spinIncomeWheel(s, NOW, 0.01);
  assert.equal(w2.wheelLevel, 2);
  assert.equal(w2.leveledUp, true);
  assert.equal(activeWheelMultiplier(s, NOW), 10); // 保留已激活的更高倍率

  // 连点器：免费 ×2 -> 广告升 ×4，与转盘连乘
  activateMultiTap(s, 'free', NOW);
  assert.equal(activeMultiTapMultiplier(s, NOW), 2);
  activateMultiTap(s, 'ad', NOW);
  assert.equal(activeMultiTapMultiplier(s, NOW), 4);
  assert.ok(Math.abs(tapValue(s, NOW, false) - baseTap * 10 * 4) < 1e-5);

  // 自动营业管家
  assert.equal(isAutoTapActive(s, NOW), false);
  activateAutoTap(s, NOW);
  assert.equal(isAutoTapActive(s, NOW), true);

  // 财神急单十倍与阶梯增幅
  const base1 = computeFortuneRushBase(s, NOW);
  const got10 = claimFortuneRush(s, NOW, 10);
  assert.equal(got10, base1 * 10);
  const base2 = computeFortuneRushBase(s, NOW);
  assert.ok(base2 > base1); // 领取一次后进入第 2 阶梯 +20%
});

test('P0 留存系统：7天签到、在线领奖、每日活跃宝箱与舞台陪站自动补位', () => {
  const s = createSave(NOW);

  // 7 天签到：当日可领 1 次，同日重复领返回 null，次日可领第 2 天
  assert.equal(canClaimCheckinToday(s, NOW), true);
  const ck1 = claimCheckinToday(s, NOW, 2);
  assert.ok(ck1 && ck1.dayIndex === 1 && ck1.roses === 6);
  assert.equal(canClaimCheckinToday(s, NOW), false);
  assert.equal(claimCheckinToday(s, NOW, 1), null);
  const nextDay = NOW + 24 * 3600 * 1000;
  assert.equal(canClaimCheckinToday(s, nextDay), true);

  // 在线领奖：累计 300s 后第 1 档（5分钟）可领
  tickOnlineSeconds(s, 180, NOW);
  assert.equal(nextOnlineMilestoneStatus(s, NOW).claimableCount, 0);
  tickOnlineSeconds(s, 125, NOW);
  assert.equal(nextOnlineMilestoneStatus(s, NOW).claimableCount, 1);
  const ol = claimOnlineMilestone(s, 0, NOW, 2);
  assert.ok(ol && ol.roses === 4);
  assert.equal(claimOnlineMilestone(s, 0, NOW, 1), null);

  // 每日活跃任务与宝箱
  recordDailyProgress(s, 'tap', 30, NOW);
  const dt = claimDailyTask(s, 'dt_tap', NOW);
  assert.ok(dt && dt.activity === 20);
  assert.equal(dailyActivityPoints(s, NOW), 20);
  const ch = claimDailyChest(s, 20, NOW);
  assert.ok(ch && ch.roses === 3);

  // 舞台陪站自动补位：解锁陆屿（开甜品店）与阿北（开甜品摊并录用）后自动登台 2 人，老存档 normalizeSave 无损补齐 P0 字段
  s.money = 1e6;
  s.netWorth = 1e4;
  buyShop(s, 'stall', 1);
  buyShop(s, 'dessert', 1);
  upgradeStaff(s, 'abei', 1);
  const partners = resolveStagePartners(s);
  assert.equal(partners.length, 2);
  assert.equal(partners[0].id, 'luyu');
  assert.equal(partners[1].id, 'abei');

  const migrated = normalizeSave({ version: 1, money: 1234, netWorth: 5678 }, NOW);
  assert.equal(migrated.wheelLevel, 1);
  assert.equal(migrated.stageDanceOn, true);
  assert.equal(migrated.checkin.daysClaimed, 0);
});

test('M3.1 矩阵跨游互推规则解析、权重筛选、进度门槛与跳转 query', () => {
  const rules = parseMatrixRules({
    rules: [
      { rule_id: 1, target_game_key: 'duanju', target_app_id: 'wx_self', weight: 999, min_cleared_stage: 0 },
      { rule_id: 2, target_game_key: 'jiancai', target_app_id: 'wx_disabled', weight: 500, enabled: false },
      { rule_id: 3, target_game_key: 'xiaochu2', target_app_id: 'wx_xc', weight: 120, min_cleared_stage: 0, badge_text: '解压三消', gift_code: 'VIP888' },
      { rule_id: 4, target_game_key: 'jiancai', target_app_id: 'wx_jc', weight: 200, min_cleared_stage: 2, utm_query: 'utm_source=matrix&from=duanju' },
    ],
  }, 'duanju');

  assert.equal(rules.length, 2);
  assert.equal(rules[0].target_game_key, 'jiancai');
  assert.equal(rules[1].target_game_key, 'xiaochu2');

  const s = createSave(NOW);
  assert.equal(matrixProgressStage(s), 0);
  const pickedCh0 = selectActiveMatrixRule(rules, matrixProgressStage(s));
  assert.equal(pickedCh0?.target_game_key, 'xiaochu2');
  assert.equal(buildMatrixJumpPath(pickedCh0!, 'duanju'), '?utm_source=studio_matrix&utm_medium=lobby_float&from_game=duanju');

  s.netWorth = 1e5; // 第 2 章
  assert.equal(matrixProgressStage(s), 2);
  const pickedCh2 = selectActiveMatrixRule(rules, matrixProgressStage(s));
  assert.equal(pickedCh2?.target_game_key, 'jiancai');
  assert.equal(buildMatrixJumpPath(pickedCh2!, 'duanju'), '?utm_source=matrix&from=duanju');

  // 赛季转生后进度不回退
  s.season = 2;
  s.netWorth = 0;
  assert.equal(matrixProgressStage(s), 8);
});

console.log(`\n${passed} passed`);
