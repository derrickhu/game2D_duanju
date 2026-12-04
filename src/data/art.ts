/**
 * 游戏内美术路径（v9：原设韩漫立绘与原设场景 + 一体化珠光舱 UI + 2.5D 商业帝国沙盘大地图与 10 座独立绘制地标建筑）。
 */
import type { StaffId } from './staff.ts';
import type { HeroId } from './story.ts';
import type { OutfitId, ShopId } from './world.ts';

export const ICONS = {
  // v16 统一全彩高光 3D 珐琅导航与入口图标（告别灰白草图风格割裂）
  shop: 'subpkg_images/v16_ico_nav_shop.png',
  shopOff: 'subpkg_images/v16_ico_nav_shop.png',
  rose: 'subpkg_images/v16_ico_nav_hero.png',
  roseOff: 'subpkg_images/v16_ico_nav_hero.png',
  staff: 'subpkg_images/v16_ico_nav_staff.png',
  staffOff: 'subpkg_images/v16_ico_nav_staff.png',
  story: 'subpkg_images/v16_ico_nav_story.png',
  storyOff: 'subpkg_images/v16_ico_nav_story.png',
  wardrobe: 'subpkg_images/v16_ico_nav_wardrobe.png',
  wardrobeOff: 'subpkg_images/v16_ico_nav_wardrobe.png',

  live: 'subpkg_images/v6_ico_side_live.png',
  gift: 'subpkg_images/v6_ico_side_rush.png',
  phone: 'subpkg_images/v16_ico_side_phone.png',
  crown: 'subpkg_images/v6_ico_side_buff.png',
  event: 'subpkg_images/v16_ico_side_event.png',
  sideLab: 'subpkg_images/v16_ico_side_lab.png',
  sideStock: 'subpkg_images/v16_ico_side_stock.png',
  sideDispatch: 'subpkg_images/v16_ico_side_dispatch.png',

  // P0 高对比度宝石金 IAA 与留存徽章
  p0Rush10: 'subpkg_images/v15_ico_rush10.png',
  p0Wheel: 'subpkg_images/v15_ico_wheel.png',
  p0MultiTap: 'subpkg_images/v15_ico_multitap.png',
  p0AutoTap: 'subpkg_images/v15_ico_autotap.png',
  p0StageCfg: 'subpkg_images/v15_ico_stagecfg.png',
  p0Checkin: 'subpkg_images/v15_ico_checkin.png',
  p0Online: 'subpkg_images/v15_ico_online.png',
  p0Daily: 'subpkg_images/v15_ico_daily.png',
  p0Palace: 'subpkg_images/v15_ico_palace.png',

  currencyRose: 'subpkg_images/v18_ico_currency_rose.png',
  coins: 'subpkg_images/v18_ico_currency_cash.png',
  questStar: 'subpkg_images/v6_ico_quest_star.png',
  trophy: 'subpkg_images/v6_ico_reward_trophy.png',
  lock: 'subpkg_images/v6_ico_lock_ornate.png',
  boutique: 'subpkg_images/v6_ico_shop_boutique.png',
  salon: 'subpkg_images/v6_ico_shop_salon.png',
} as const;

export const UI_SLICES = {
  btnLgGold: 'subpkg_images/v6_btn_satin_lg_gold.png',
  btnMdGreen: 'subpkg_images/v6_btn_satin_md_green.png',
  btnMdCoral: 'subpkg_images/v6_btn_satin_md_coral.png',
  btnMdCream: 'subpkg_images/v6_btn_satin_md_cream.png',
  btnMdDisabled: 'subpkg_images/v6_btn_satin_md_disabled.png',
  btnSmCoral: 'subpkg_images/v6_btn_satin_sm_coral.png',
  btnSmGold: 'subpkg_images/v6_btn_satin_sm_gold.png',
  btnBackTab: 'subpkg_images/v6_btn_back_tab.png',

  hudProfileCard: 'subpkg_images/v6_hud_profile_card.png',
  pillTopCurrency: 'subpkg_images/v6_pill_top_currency.png',
  badgeSidePearl: 'subpkg_images/v6_badge_side_pearl.png',
  questFloatPill: 'subpkg_images/v6_quest_float_pill.png',
  bubbleOrderSatin: 'subpkg_images/v6_bubble_order_satin.png',
  pillBuyMode: 'subpkg_images/v6_pill_buy_mode.png',

  dockChampagneWave: 'subpkg_images/v6_dock_champagne_wave.png',
  navActiveHalo: 'subpkg_images/v6_nav_active_halo.png',

  progTrack: 'subpkg_images/v6_prog_satin_track.png',
  progGold: 'subpkg_images/v6_prog_satin_gold.png',
  progGreen: 'subpkg_images/v6_prog_satin_green.png',

  modalCreamShell: 'subpkg_images/v6_modal_cream_shell.png',
  modalPeachHeader: 'subpkg_images/v6_modal_peach_header.png',
  cardGridUnlocked: 'subpkg_images/v6_card_grid_unlocked.png',
  cardGridReady: 'subpkg_images/v6_card_grid_ready.png',
  cardGridLocked: 'subpkg_images/v6_card_grid_locked.png',
  modalTabOn: 'subpkg_images/v6_modal_tab_on.png',
  modalTabOff: 'subpkg_images/v6_modal_tab_off.png',

  pillCurrencyLight: 'subpkg_images/v7_pill_currency_light.png',
  barChapterRibbon: 'subpkg_images/v7_bar_chapter_ribbon.png',
  cardCouturePlaque: 'subpkg_images/v7_card_couture_plaque.png',
  cardCoutureBlush: 'subpkg_images/v7_card_couture_blush.png',
  cardChapterTicket: 'subpkg_images/v7_card_chapter_ticket.png',
  cardChapterFresh: 'subpkg_images/v7_card_chapter_fresh.png',
  cardChapterLocked: 'subpkg_images/v7_card_chapter_locked.png',
  pillEpNew: 'subpkg_images/v7_pill_ep_new.png',
  pillEpDone: 'subpkg_images/v7_pill_ep_done.png',
  cardMemoryOpen: 'subpkg_images/v7_card_memory_open.png',
  cardMemoryFresh: 'subpkg_images/v7_card_memory_fresh.png',
  cardMemoryGold: 'subpkg_images/v7_card_memory_gold.png',
  cardMemoryLocked: 'subpkg_images/v7_card_memory_locked.png',
  bannerRibbonGold: 'subpkg_images/v7_banner_ribbon_gold.png',
  tagStageGlass: 'subpkg_images/v7_tag_stage_glass.png',

  // v8 一体化三段式顶底舱 & 杂志玻璃面板切片
  v8TopHeaderDock: 'subpkg_images/v8_top_header_dock.png',
  v8TopChapterTab: 'subpkg_images/v8_top_chapter_tab.png',
  v8BottomConsoleTray: 'subpkg_images/v8_bottom_console_tray.png',
  v8QuestWellCard: 'subpkg_images/v8_quest_well_card.png',
  v8BtnCtaCoral: 'subpkg_images/v8_btn_cta_coral.png',
  v8BtnCtaPeach: 'subpkg_images/v8_btn_cta_peach.png',
  v8BtnMintPill: 'subpkg_images/v8_btn_mint_pill.png',
  v8NavTabActive: 'subpkg_images/v8_nav_tab_active.png',
  v8BubbleSpeech: 'subpkg_images/v8_bubble_speech.png',
  v8GlassHeroDock: 'subpkg_images/v8_glass_hero_dock.png',
  v8CardShopBanner: 'subpkg_images/v8_card_shop_banner.png',
  v8CardShopReady: 'subpkg_images/v8_card_shop_ready.png',

  // v16 彩绘高光立体奢华按钮与宝石镶钻胶囊切片（替换首页所有代码硬绘色块）
  v16BtnCtaGold: 'subpkg_images/v16_btn_cta_gold.png',
  v16BtnCtaAmber: 'subpkg_images/v16_btn_cta_amber.png',
  v16PillIvoryGold: 'subpkg_images/v16_pill_ivory_gold.png',
  v16PillSapphireGold: 'subpkg_images/v16_pill_sapphire_gold.png',
} as const;

export const UI_SKINS = {
  ribbonHeader: UI_SLICES.modalPeachHeader,
  btnRose: UI_SLICES.btnMdCoral,
  btnGold: UI_SLICES.btnLgGold,
  cardOrnate: UI_SLICES.modalCreamShell,
  counterSweet: 'subpkg_images/ui_counter_sweet.png',
  counterExec: 'subpkg_images/ui_counter_exec.png',
} as const;

/** 10 大产业专属 2.5D 清透糖果珐琅贴纸图标 */
export const SHOP_ICONS: Readonly<Record<ShopId, string>> = {
  stall: 'subpkg_images/v6_ico_shop_stall.png',
  dessert: 'subpkg_images/v6_ico_shop_dessert.png',
  cafe: 'subpkg_images/v6_ico_shop_cafe.png',
  gym: 'subpkg_images/v6_ico_shop_gym.png',
  law: 'subpkg_images/v6_ico_shop_law.png',
  garage: 'subpkg_images/v6_ico_shop_garage.png',
  clinic: 'subpkg_images/v6_ico_shop_clinic.png',
  agency: 'subpkg_images/v6_ico_shop_agency.png',
  hotel: 'subpkg_images/v6_ico_shop_hotel.png',
  group: 'subpkg_images/v6_ico_shop_group.png',
};

export const SHOP_STICKER_ICONS = SHOP_ICONS;

/** 10 大产业门头横幅插画（用于次要列表模式与男主背景氛围） */
export const SHOP_BANNERS: Readonly<Record<ShopId, string>> = {
  stall: 'subpkg_images/v8_shop_stall.jpg',
  dessert: 'subpkg_images/v8_shop_dessert.jpg',
  cafe: 'subpkg_images/v8_shop_cafe.jpg',
  gym: 'subpkg_images/v8_shop_gym.jpg',
  law: 'subpkg_images/v8_shop_law.jpg',
  garage: 'subpkg_images/v8_shop_garage.jpg',
  clinic: 'subpkg_images/v8_shop_clinic.jpg',
  agency: 'subpkg_images/v8_shop_agency.jpg',
  hotel: 'subpkg_images/v8_shop_hotel.jpg',
  group: 'subpkg_images/v8_shop_group.jpg',
};

/** v14 10 大产业沉浸式阳光室内实景经营背景图 */
export const SHOP_INTERIORS: Readonly<Record<ShopId, string>> = {
  stall: 'subpkg_images/v14_interior_stall.jpg',
  dessert: 'subpkg_images/v14_interior_dessert.jpg',
  cafe: 'subpkg_images/v14_interior_cafe.jpg',
  gym: 'subpkg_images/v14_interior_gym.jpg',
  law: 'subpkg_images/v14_interior_law.jpg',
  garage: 'subpkg_images/v14_interior_garage.jpg',
  clinic: 'subpkg_images/v14_interior_clinic.jpg',
  agency: 'subpkg_images/v14_interior_agency.jpg',
  hotel: 'subpkg_images/v14_interior_hotel.jpg',
  group: 'subpkg_images/v14_interior_group.jpg',
};

export function shopInteriorPath(id: ShopId): string {
  return SHOP_INTERIORS[id];
}

/** v15 商业外勤 & 晚星风投：专属全幅实景氛围、丝绒底柜与精绘 2D 轻奢卡框资产（走 scene_ 前缀自动上 CDN，零首包增量） */
export const DISPATCH_UI_ASSETS = {
  salonBg: 'subpkg_images/scene_dispatch_bg.jpg',
  cabinetBg: 'subpkg_images/scene_dispatch_cabinet_bg.jpg',
  cardMatched: 'subpkg_images/scene_dispatch_card_matched.png',
  cardIdle: 'subpkg_images/scene_dispatch_card_idle.png',
  cardEmpty: 'subpkg_images/scene_dispatch_card_empty.png',
} as const;

export const STOCK_UI_ASSETS = {
  penthouseBg: 'subpkg_images/scene_stock_bg.jpg',
  cabinetBg: 'subpkg_images/scene_stock_cabinet_bg.jpg',
  intelCard: 'subpkg_images/scene_stock_intel_card.png',
  tabActive: 'subpkg_images/scene_stock_tab_active.png',
  tabIdle: 'subpkg_images/scene_stock_tab_idle.png',
  tabRumor: 'subpkg_images/scene_stock_tab_rumor.png',
} as const;

export const HERO_UI_ASSETS = {
  salonBg: 'subpkg_images/scene_hero_salon_bg.jpg',
  noirBg: 'subpkg_images/scene_hero_noir_bg.jpg',
  cabinetBg: 'subpkg_images/scene_hero_cabinet_bg.jpg',
} as const;

/** v14 商业外勤委托专属场景插画映射 */
export const DISPATCH_SCENE_IMAGES: Readonly<Record<string, string>> = {
  dp_osmanthus_pick: 'subpkg_images/v14_dp_orchard.jpg',
  dp_night_delivery: 'subpkg_images/v14_dp_delivery.jpg',
  dp_street_busking: 'subpkg_images/v14_dp_busking.jpg',
  dp_campus_fest: 'subpkg_images/v14_dp_campus.jpg',
  dp_anti_troll: 'subpkg_images/v14_dp_detective.jpg',
  dp_cbd_popup: 'subpkg_images/v14_dp_cbd.jpg',
  dp_patent_guard: 'subpkg_images/v14_dp_cbd.jpg',
  dp_sushi_audit: 'subpkg_images/v14_dp_detective.jpg',
  dp_river_carshow: 'subpkg_images/v14_dp_supercar.jpg',
  dp_paris_runway: 'subpkg_images/v14_dp_supercar.jpg',
  dp_hostile_buyout: 'subpkg_images/v14_dp_summit.jpg',
  dp_global_summit: 'subpkg_images/v14_dp_summit.jpg',
};

export function dispatchScenePath(missionId: string): string {
  return DISPATCH_SCENE_IMAGES[missionId] ?? 'subpkg_images/v14_dp_orchard.jpg';
}

/** v11 韩漫唯美清透 2D 落日江湾商业版图底板（与男女主韩漫立绘画风完全一致，包内直出） */
export const GRAND_CITY_MAP = 'subpkg_images/v11_map_base.jpg';

/** v11 大地图上单独绘制的 10 座韩漫精细线稿 2D 等距地标建筑（透明底 PNG） */
export const SHOP_BUILDINGS: Readonly<Record<ShopId, string>> = {
  stall: 'subpkg_images/v11_bldg_stall.png',
  dessert: 'subpkg_images/v11_bldg_dessert.png',
  cafe: 'subpkg_images/v11_bldg_cafe.png',
  gym: 'subpkg_images/v11_bldg_gym.png',
  law: 'subpkg_images/v11_bldg_law.png',
  garage: 'subpkg_images/v11_bldg_garage.png',
  clinic: 'subpkg_images/v11_bldg_clinic.png',
  agency: 'subpkg_images/v11_bldg_agency.png',
  hotel: 'subpkg_images/v11_bldg_hotel.png',
  group: 'subpkg_images/v11_bldg_group.png',
};

/**
 * 10 座韩漫 2D 地标建筑在 900×2000 落日江湾大地图上的精准广场坐标 [nx, ny] 与 750 宽基准尺寸
 */
export const SHOP_MAP_SPOTS: Readonly<Record<ShopId, { readonly nx: number; readonly ny: number; readonly size: number }>> = {
  stall: { nx: 0.285, ny: 0.786, size: 148 },
  dessert: { nx: 0.565, ny: 0.838, size: 154 },
  cafe: { nx: 0.655, ny: 0.682, size: 164 },
  gym: { nx: 0.155, ny: 0.538, size: 154 },
  garage: { nx: 0.825, ny: 0.562, size: 162 },
  law: { nx: 0.365, ny: 0.474, size: 164 },
  clinic: { nx: 0.625, ny: 0.4284, size: 154 },
  agency: { nx: 0.200, ny: 0.388, size: 148 },
  hotel: { nx: 0.430, ny: 0.314, size: 144 },
  group: { nx: 0.660, ny: 0.312, size: 148 },
};

/** 主界面顾客点单气泡配套的彩绘商品图标（按女主阶段演进） */
export const ORDER_BUBBLE_ICONS: Readonly<Record<OutfitId, readonly [string, string, string]>> = {
  tee: [SHOP_STICKER_ICONS.stall, SHOP_STICKER_ICONS.dessert, SHOP_STICKER_ICONS.cafe],
  shirt: [SHOP_STICKER_ICONS.dessert, ICONS.salon, SHOP_STICKER_ICONS.cafe],
  tweed: [SHOP_STICKER_ICONS.law, ICONS.gift, ICONS.boutique],
  suit: [SHOP_STICKER_ICONS.hotel, SHOP_STICKER_ICONS.agency, SHOP_STICKER_ICONS.group],
  gown: [ICONS.crown, SHOP_STICKER_ICONS.clinic, SHOP_STICKER_ICONS.group],
  cheongsam: [SHOP_STICKER_ICONS.cafe, SHOP_STICKER_ICONS.dessert, ICONS.gift],
  rose_dress: [SHOP_STICKER_ICONS.dessert, ICONS.currencyRose, SHOP_STICKER_ICONS.hotel],
  trench: [SHOP_STICKER_ICONS.cafe, ICONS.boutique, SHOP_STICKER_ICONS.agency],
  crimson_gown: [ICONS.crown, SHOP_STICKER_ICONS.hotel, SHOP_STICKER_ICONS.group],
};

/** 男主拍立得回忆卡封面插画映射（80 张专属韩漫 CG 已全量配齐） */
export const HERO_THUMB_POOL: Readonly<Record<HeroId, readonly string[]>> = {
  luyu: [
    'subpkg_images/cg_luyu_b1.jpg',
    'subpkg_images/cg_luyu_b2.jpg',
    'subpkg_images/cg_luyu_b3.jpg',
    'subpkg_images/cg_luyu_b4.jpg',
    'subpkg_images/cg_luyu_b5.jpg',
    'subpkg_images/cg_luyu_ending.jpg',
    'subpkg_images/cg_luyu_h1.jpg',
    'subpkg_images/cg_luyu_h2.jpg',
    'subpkg_images/cg_luyu_extra.jpg',
  ],
  jiangxubai: [
    'subpkg_images/cg_jiangxubai_b1.jpg',
    'subpkg_images/cg_jiangxubai_b2.jpg',
    'subpkg_images/cg_jiangxubai_b3.jpg',
    'subpkg_images/cg_jiangxubai_b4.jpg',
    'subpkg_images/cg_jiangxubai_b5.jpg',
    'subpkg_images/cg_jiangxubai_ending.jpg',
    'subpkg_images/cg_jiangxubai_h1.jpg',
    'subpkg_images/cg_jiangxubai_h2.jpg',
    'subpkg_images/cg_jiangxubai_extra.jpg',
  ],
  guye: [
    'subpkg_images/cg_guye_b1.jpg',
    'subpkg_images/cg_guye_b2.jpg',
    'subpkg_images/cg_guye_b3.jpg',
    'subpkg_images/cg_guye_b4.jpg',
    'subpkg_images/cg_guye_b5.jpg',
    'subpkg_images/cg_guye_ending.jpg',
    'subpkg_images/cg_guye_h1.jpg',
    'subpkg_images/cg_guye_h2.jpg',
    'subpkg_images/cg_guye_extra.jpg',
  ],
  shenyan: [
    'subpkg_images/cg_shenyan_b1.jpg',
    'subpkg_images/cg_shenyan_b2.jpg',
    'subpkg_images/cg_shenyan_b3.jpg',
    'subpkg_images/cg_shenyan_b4.jpg',
    'subpkg_images/cg_shenyan_b5.jpg',
    'subpkg_images/cg_shenyan_ending.jpg',
    'subpkg_images/cg_shenyan_h1.jpg',
    'subpkg_images/cg_shenyan_h2.jpg',
    'subpkg_images/cg_shenyan_extra.jpg',
  ],
  qinye: [
    'subpkg_images/cg_qinye_b1.jpg',
    'subpkg_images/cg_qinye_b2.jpg',
    'subpkg_images/cg_qinye_b3.jpg',
    'subpkg_images/cg_qinye_b4.jpg',
    'subpkg_images/cg_qinye_b5.jpg',
    'subpkg_images/cg_qinye_ending.jpg',
    'subpkg_images/cg_qinye_h1.jpg',
    'subpkg_images/cg_qinye_h2.jpg',
    'subpkg_images/cg_qinye_extra.jpg',
  ],
  xuzhiheng: [
    'subpkg_images/cg_xuzhiheng_b1.jpg',
    'subpkg_images/cg_xuzhiheng_b2.jpg',
    'subpkg_images/cg_xuzhiheng_b3.jpg',
    'subpkg_images/cg_xuzhiheng_b4.jpg',
    'subpkg_images/cg_xuzhiheng_b5.jpg',
    'subpkg_images/cg_xuzhiheng_ending.jpg',
    'subpkg_images/cg_xuzhiheng_h1.jpg',
    'subpkg_images/cg_xuzhiheng_h2.jpg',
    'subpkg_images/cg_xuzhiheng_extra.jpg',
  ],
  zhouyining: [
    'subpkg_images/cg_zhouyining_b1.jpg',
    'subpkg_images/cg_zhouyining_b2.jpg',
    'subpkg_images/cg_zhouyining_b3.jpg',
    'subpkg_images/cg_zhouyining_b4.jpg',
    'subpkg_images/cg_zhouyining_b5.jpg',
    'subpkg_images/cg_zhouyining_ending.jpg',
    'subpkg_images/cg_zhouyining_h1.jpg',
    'subpkg_images/cg_zhouyining_h2.jpg',
    'subpkg_images/cg_zhouyining_extra.jpg',
  ],
  huotingchen: [
    'subpkg_images/cg_huotingchen_b1.jpg',
    'subpkg_images/cg_huotingchen_b2.jpg',
    'subpkg_images/cg_huotingchen_b3.jpg',
    'subpkg_images/cg_huotingchen_b4.jpg',
    'subpkg_images/cg_huotingchen_b5.jpg',
    'subpkg_images/cg_huotingchen_ending.jpg',
    'subpkg_images/cg_huotingchen_h1.jpg',
    'subpkg_images/cg_huotingchen_h2.jpg',
    'subpkg_images/cg_huotingchen_extra.jpg',
  ],
  fujingshen: [
    'subpkg_images/cg_fujingshen_b1.jpg',
    'subpkg_images/cg_fujingshen_b2.jpg',
    'subpkg_images/cg_fujingshen_b3.jpg',
    'subpkg_images/cg_fujingshen_b4.jpg',
    'subpkg_images/cg_fujingshen_b5.jpg',
    'subpkg_images/cg_fujingshen_alt.jpg',
    'subpkg_images/cg_fujingshen_h1.jpg',
    'subpkg_images/cg_fujingshen_h2.jpg',
  ],
};

/** 首屏预热全部 @2x UI 切片、贴纸图标、物理喷泉与全 9 套苏晚自然眨眼局部贴片 */
export const BOOT_UI_TEXTURES: readonly string[] = [
  ...Object.values(ICONS),
  ...Object.values(UI_SLICES),
  ...Object.values(SHOP_STICKER_ICONS),
  'subpkg_images/v15_fx_cash_bundle.png',
  'subpkg_images/v15_fx_gold_gem.png',
  'subpkg_images/v15_fx_rose_petal.png',
  'subpkg_images/v15_fx_star_spark.png',
  'subpkg_images/v17_blink_tee.png',
  'subpkg_images/v17_blink_shirt.png',
  'subpkg_images/v17_blink_tweed.png',
  'subpkg_images/v17_blink_suit.png',
  'subpkg_images/v17_blink_gown.png',
  'subpkg_images/v17_blink_cheongsam.png',
  'subpkg_images/v17_blink_rose_dress.png',
  'subpkg_images/v17_blink_trench.png',
  'subpkg_images/v17_blink_crimson_gown.png',
];

export function outfitCounterPath(id: OutfitId): string {
  return id === 'tee' || id === 'shirt' ? UI_SKINS.counterSweet : UI_SKINS.counterExec;
}

export function shopBannerPath(id: ShopId): string {
  return SHOP_BANNERS[id];
}

export function shopBuildingPath(id: ShopId): string {
  return SHOP_BUILDINGS[id];
}

export function heroCardThumbPath(heroId: HeroId, index: number, hidden = false): string {
  const pool = HERO_THUMB_POOL[heroId];
  if (hidden) return pool[pool.length - 1];
  return pool[index % pool.length];
}

/** 精确匹配单集专属韩漫 CG 封面；若该集为纯视频集（如陆屿前 3 集）则优雅回落至该男主 CG 池 */
export function heroVideoThumbPath(heroId: HeroId, vid: string, fallbackIdx = 0): string {
  const pool = HERO_THUMB_POOL[heroId];
  const exact = `subpkg_images/cg_${vid}.jpg`;
  if (pool.includes(exact)) return exact;
  return pool[fallbackIdx % pool.length];
}

const V13_AD_OUTFIT_SET = new Set<OutfitId>(['cheongsam', 'rose_dress', 'trench', 'crimson_gown']);

/** v10/v13 提亮精修版 2D 场景背景图（包内直出） */
export function outfitScenePath(id: OutfitId): string {
  return V13_AD_OUTFIT_SET.has(id)
    ? `subpkg_images/v13_scene_${id}.jpg`
    : `subpkg_images/v10_scene_${id}.jpg`;
}

/** v10/v13 苏晚原设站立立绘 */
export function outfitFigurePath(id: OutfitId): string {
  return V13_AD_OUTFIT_SET.has(id)
    ? `subpkg_images/v13_suwan_${id}.png`
    : `subpkg_images/v10_suwan_${id}.png`;
}

export function staffFigurePath(id: StaffId): string {
  return `subpkg_images/staff_${id}.png`;
}

export function heroFigurePath(id: HeroId): string {
  return `subpkg_images/hero_${id}.png`;
}

export function heroPortraitPath(id: HeroId): string {
  return `subpkg_images/portrait_${id}.jpg`;
}

/** v13/v14 爆品研发室：全幅阳光高定工坊场景 + 深胡桃金丝绒底柜 + 3D 精绘瓷金托盘与卡槽 + 18款食材与20款成品插画 */
export const RECIPE_LAB_ASSETS = {
  atelierBg: 'subpkg_images/scene_lab_atelier.jpg',
  cabinetBg: 'subpkg_images/scene_lab_cabinet_bg.jpg',
  slotIdle: 'subpkg_images/scene_lab_slot_idle.png',
  slotActive: 'subpkg_images/scene_lab_slot_active.png',
  tileIdle: 'subpkg_images/scene_lab_tile_idle.png',
  tileActive: 'subpkg_images/scene_lab_tile_active.png',
  stageBg: 'subpkg_images/v13_lab_stage_bg.jpg',
  mysteryCloche: 'subpkg_images/v13_prod_mystery.png',
  notebook: 'subpkg_images/v13_ico_notebook.png',
} as const;

export const INGREDIENT_ICONS: Readonly<Record<string, string>> = {
  // 核心基底
  puff: 'subpkg_images/v13_ing_puff.png',
  mousse: 'subpkg_images/v13_ing_mousse.png',
  brew: 'subpkg_images/v13_ing_brew.png',
  nectar: 'subpkg_images/v13_ing_nectar.png',
  aroma: 'subpkg_images/v13_ing_aroma.png',
  essence: 'subpkg_images/v13_ing_essence.png',
  // 灵魂风味
  osmanthus: 'subpkg_images/v13_ing_osmanthus.png',
  berry: 'subpkg_images/v13_ing_berry.png',
  matcha: 'subpkg_images/v13_ing_matcha.png',
  truffle: 'subpkg_images/v13_ing_truffle.png',
  goldleaf: 'subpkg_images/v13_ing_goldleaf.png',
  camellia: 'subpkg_images/v13_ing_camellia.png',
  // 破圈造势
  tasting: 'subpkg_images/v13_ing_tasting.png',
  starbox: 'subpkg_images/v13_ing_starbox.png',
  campus_pop: 'subpkg_images/v13_ing_campus_pop.png',
  blindbox: 'subpkg_images/v13_ing_blindbox.png',
  patent: 'subpkg_images/v13_ing_patent.png',
  gala_auction: 'subpkg_images/v13_ing_gala_auction.png',
};

export const SIGNATURE_RECIPE_ICONS: Readonly<Record<string, string>> = {
  puff_osmanthus_starbox: 'subpkg_images/v13_sig_puff_osmanthus_starbox.png',
  puff_osmanthus_tasting: 'subpkg_images/v13_sig_puff_osmanthus_tasting.png',
  mousse_berry_starbox: 'subpkg_images/v13_sig_mousse_berry_starbox.png',
  brew_matcha_campus_pop: 'subpkg_images/v13_sig_brew_matcha_campus_pop.png',
  mousse_matcha_tasting: 'subpkg_images/v13_sig_mousse_matcha_tasting.png',
  brew_berry_campus_pop: 'subpkg_images/v13_sig_brew_berry_campus_pop.png',
  nectar_osmanthus_blindbox: 'subpkg_images/v13_sig_nectar_osmanthus_blindbox.png',
  puff_truffle_blindbox: 'subpkg_images/v13_sig_puff_truffle_blindbox.png',
  nectar_goldleaf_starbox: 'subpkg_images/v13_sig_nectar_goldleaf_starbox.png',
  aroma_matcha_patent: 'subpkg_images/v13_sig_aroma_matcha_patent.png',
  aroma_truffle_patent: 'subpkg_images/v13_sig_aroma_truffle_patent.png',
  essence_goldleaf_gala_auction: 'subpkg_images/v13_sig_essence_goldleaf_gala_auction.png',
  essence_camellia_patent: 'subpkg_images/v13_sig_essence_camellia_patent.png',
  essence_camellia_gala_auction: 'subpkg_images/v13_sig_essence_camellia_gala_auction.png',
};

export const BASE_PRODUCT_ICONS: Readonly<Record<string, string>> = {
  puff: 'subpkg_images/v13_base_puff.png',
  mousse: 'subpkg_images/v13_base_mousse.png',
  brew: 'subpkg_images/v13_base_brew.png',
  nectar: 'subpkg_images/v13_base_nectar.png',
  aroma: 'subpkg_images/v13_base_aroma.png',
  essence: 'subpkg_images/v13_base_essence.png',
};

export function ingredientIconPath(id: string): string {
  return INGREDIENT_ICONS[id] ?? INGREDIENT_ICONS.puff;
}

export function recipeIconPath(comboKey: string): string {
  const sig = SIGNATURE_RECIPE_ICONS[comboKey];
  if (sig) return sig;
  const baseId = comboKey.split('_')[0] || 'puff';
  return BASE_PRODUCT_ICONS[baseId] ?? BASE_PRODUCT_ICONS.puff;
}

export const ALL_RECIPE_LAB_TEXTURES: readonly string[] = [
  RECIPE_LAB_ASSETS.atelierBg,
  RECIPE_LAB_ASSETS.cabinetBg,
  RECIPE_LAB_ASSETS.slotIdle,
  RECIPE_LAB_ASSETS.slotActive,
  RECIPE_LAB_ASSETS.tileIdle,
  RECIPE_LAB_ASSETS.tileActive,
  RECIPE_LAB_ASSETS.stageBg,
  RECIPE_LAB_ASSETS.mysteryCloche,
  RECIPE_LAB_ASSETS.notebook,
  ...Object.values(INGREDIENT_ICONS),
  ...Object.values(SIGNATURE_RECIPE_ICONS),
  ...Object.values(BASE_PRODUCT_ICONS),
];

/** P0 主舞台物理喷泉 VFX 与商业 IAA 弹窗插画 */
export const P0_ASSETS = {
  fxCashBundle: 'subpkg_images/v15_fx_cash_bundle.png',
  fxGoldGem: 'subpkg_images/v15_fx_gold_gem.png',
  fxRosePetal: 'subpkg_images/v15_fx_rose_petal.png',
  fxStarSpark: 'subpkg_images/v15_fx_star_spark.png',
  popFortuneGod: 'subpkg_images/v15_pop_fortune_god.png',
  wheelDisc: 'subpkg_images/v15_wheel_disc.png',
  palaceTier10: 'subpkg_images/v15_palace_tier10.jpg',
} as const;

/** v18 商战对决视觉美术包（分屏对峙舞台 + 4 套韩漫反派肖像 + 飞翼 VS 与 3 系徽章） */
export const BATTLE_ASSETS = {
  stageBg: 'subpkg_images/v18_battle_stage_bg.jpg',
  vsBadge: 'subpkg_images/v18_battle_vs_badge.png',
  suitIcons: {
    rep: 'subpkg_images/v18_battle_suit_rep.png',
    cap: 'subpkg_images/v18_battle_suit_cap.png',
    leg: 'subpkg_images/v18_battle_suit_leg.png',
  },
  rivals: {
    auntie: 'subpkg_images/v18_rival_auntie.jpg',
    heiress: 'subpkg_images/v18_rival_heiress.jpg',
    tycoon: 'subpkg_images/v18_rival_tycoon.jpg',
    syndicate: 'subpkg_images/v18_rival_syndicate.jpg',
  },
} as const;

/** 全游统一轻奢 2D 珐琅丝绒切页标签切片（scene_ 前缀走 CDN，9-slice 规格同 v16Pill） */
export const LUXURY_TAB_ASSETS = {
  roseActive: 'subpkg_images/scene_ui_tab_rose_active.png',
  plumActive: 'subpkg_images/scene_ui_tab_plum_active.png',
  tealActive: 'subpkg_images/scene_ui_tab_teal_active.png',
  ivoryIdle: 'subpkg_images/scene_ui_tab_ivory_idle.png',
} as const;

/** 底栏四大页面专属分层高定底图（衣橱梅紫 / 店员孔雀青 / 剧场曜石红 / 产业胡桃古铜，全走 CDN） */
export const PAGE_LUXURY_ASSETS = {
  outfitCabinetBg: 'subpkg_images/scene_outfit_cabinet_bg.jpg',
  staffBg: 'subpkg_images/scene_staff_bg.jpg',
  storyBg: 'subpkg_images/scene_story_bg.jpg',
  shopListBg: 'subpkg_images/scene_shop_list_bg.jpg',
} as const;

/** 逆袭剧场 0~8 章专属韩漫剧照海报（复用包内原画，零体积负担） */
export const CHAPTER_POSTERS: readonly string[] = [
  'subpkg_images/cg_fujingshen_b1.jpg',
  'subpkg_images/v10_scene_tee.jpg',
  'subpkg_images/v10_scene_shirt.jpg',
  'subpkg_images/cg_fujingshen_b2.jpg',
  'subpkg_images/cg_shenyan_b1.jpg',
  'subpkg_images/cg_fujingshen_b3.jpg',
  'subpkg_images/cg_fujingshen_b4.jpg',
  'subpkg_images/v13_scene_crimson_gown.jpg',
  'subpkg_images/v15_palace_tier10.jpg',
];
