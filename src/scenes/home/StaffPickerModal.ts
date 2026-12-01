/**
 * 可视化「精英店员点将画廊弹窗」（`StaffPickerModal`）：
 * 统一服务【门店委任驻店店长】与【商业外勤小队自由点将换人】：
 * - 高清帅哥半身立绘圆框/方框卡 + 星级 + 彩色专长章 + 实时共振/暴击率动态跳升反馈！
 */
import * as PIXI from 'pixi.js';
import { ICONS, SHOP_ICONS, staffFigurePath } from '@/data/art';
import type { DispatchMissionDef } from '@/data/dispatch';
import { SPECIALTY_META, STAFF, staffById, type StaffDef, type StaffId } from '@/data/staff';
import { shopById, type ShopId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import {
  assignedShopOfStaff,
  calcDispatchGreatChance,
  isStaffOnDispatch,
} from '@/sim/dispatchSim';
import { staffStar } from '@/sim/economy';
import { Button } from '@/ui/Button';
import { ProgressBar } from '@/ui/ProgressBar';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  drawCreamCard,
  drawStars,
  makeNumText,
  makeOrnatePanel,
  makeRibbonHeader,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import { gameTexture, isTextureReady, watchTextures, whenTextureReady } from '@/utils/assets';

type StaffPickerMode =
  | { kind: 'shopManager'; shopId: ShopId; onGoHire?: () => void }
  | {
      kind: 'dispatchTeam';
      mission: DispatchMissionDef;
      draftTeam: StaffId[];
      focusSlot: number;
      onConfirm: (team: StaffId[]) => void;
    };

/** 将店员全身立绘上半身（头部与胸像）精准裁入给定框内作为高清头像 */
export function buildStaffBustAvatar(
  staffId: StaffId,
  size: number,
  borderColor: number = COLORS.borderGold,
  circle = true,
): PIXI.Container {
  const wrap = new PIXI.Container();
  const bg = new PIXI.Graphics()
    .lineStyle(2.4, borderColor, 1)
    .beginFill(0xFFF6EA, 1);
  if (circle) bg.drawCircle(0, 0, size / 2);
  else bg.drawRoundedRect(-size / 2, -size / 2, size, size, 18);
  bg.endFill();

  const mask = new PIXI.Graphics().beginFill(0xFFFFFF, 1);
  if (circle) mask.drawCircle(0, 0, size / 2 - 2);
  else mask.drawRoundedRect(-size / 2 + 2, -size / 2 + 2, size - 4, size - 4, 16);
  mask.endFill();

  const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
  sp.mask = mask;

  const path = staffFigurePath(staffId);
  const fit = (): void => {
    if (sp.destroyed) return;
    const tex = gameTexture(path);
    if (!isTextureReady(tex)) return;
    sp.texture = tex;
    // 立绘全身像头部在顶部 ~28% 区域，放大约 2.3x 聚焦帅气胸像与脸部
    const targetW = size * 1.48;
    const sc = Math.max(targetW / tex.width, (size * 2.55) / tex.height);
    sp.scale.set(sc);
    sp.anchor.set(0.5, 0);
    sp.position.set(0, -size / 2 + 2);
  };
  if (isTextureReady(gameTexture(path))) fit();
  else whenTextureReady(path, fit);
  wrap.addChild(bg, mask, sp);
  return wrap;
}

class StaffPickerModalView extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private readonly _scroll = new ScrollView();
  private _mode: StaffPickerMode | null = null;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 98;
    this._dim.eventMode = 'static';
    this._dim.on('pointertap', () => this.close());
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card);
    OverlayManager.container.addChild(this);
  }

  pickManagerForShop(shopId: ShopId, onGoHire?: () => void): void {
    this._mode = { kind: 'shopManager', shopId, onGoHire };
    this._open();
  }

  pickTeamForMission(
    mission: DispatchMissionDef,
    initialTeam: readonly StaffId[],
    focusSlot: number,
    onConfirm: (team: StaffId[]) => void,
  ): void {
    this._mode = {
      kind: 'dispatchTeam',
      mission,
      draftTeam: [...initialTeam].slice(0, mission.slots),
      focusSlot: Math.max(0, Math.min(mission.slots - 1, focusSlot)),
      onConfirm,
    };
    this._open();
  }

  close(): void {
    if (!this.visible) return;
    AudioManager.play('ui_close');
    TweenManager.to({
      target: this,
      props: { alpha: 0 },
      duration: 0.14,
      ease: Ease.easeInQuad,
      onComplete: () => {
        this.visible = false;
        this.alpha = 1;
        this._mode = null;
      },
    });
  }

  private _open(): void {
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');

    const hiredPaths = STAFF
      .filter((s) => (GameState.save.staff[s.id] ?? 0) > 0)
      .map((s) => staffFigurePath(s.id));
    watchTextures(hiredPaths, () => {
      if (this.visible) this.relayout();
    });

    this.relayout();
    TweenManager.cancelTarget(this);
    TweenManager.cancelTarget(this._card.scale);
    this.alpha = 0;
    this._card.scale.set(0.92);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18, ease: Ease.easeOutQuad });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.25, ease: Ease.easeOutBack });
  }

  relayout(): void {
    const mode = this._mode;
    if (!mode) return;

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._dim.clear().beginFill(COLORS.mask, 0.56).drawRect(0, 0, W, H).endFill();

    this._scroll.parent?.removeChild(this._scroll);
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    for (const c of this._card.removeChildren()) c.destroy({ children: true });

    const cw = 688;
    const ch = Math.min(1040, H - Game.safeTop - Game.safeBottom - 70);
    this._card.position.set(W / 2, H / 2 + 8);

    const panel = makeOrnatePanel(cw, ch);
    panel.position.set(-cw / 2, -ch / 2);
    this._card.addChild(panel);

    const titleStr = mode.kind === 'shopManager' ? '委任驻店金牌主理人' : '商业外勤 · 小队点将编成';
    const ribbon = makeRibbonHeader(titleStr, cw - 80);
    ribbon.position.set(0, -ch / 2 + 12);
    this._card.addChild(ribbon);

    const closeBtn = new PIXI.Container();
    closeBtn.position.set(cw / 2 - 42, -ch / 2 + 40);
    closeBtn.addChild(drawCreamCard(new PIXI.Graphics(), -22, -22, 44, 44, 22, { fill: 0xFFFDF8, borderColor: 0xDFB870 }));
    const xTxt = makeText('×', 28, COLORS.inkSoft, true);
    xTxt.anchor.set(0.5);
    xTxt.position.set(0, -2);
    closeBtn.addChild(xTxt);
    closeBtn.eventMode = 'static';
    closeBtn.cursor = 'pointer';
    closeBtn.on('pointertap', () => this.close());
    this._card.addChild(closeBtn);

    if (mode.kind === 'shopManager') {
      this._buildManagerGallery(mode.shopId, cw, ch, mode.onGoHire);
    } else {
      this._buildDispatchSquadBuilder(mode, cw, ch);
    }
  }

  private _buildManagerGallery(shopId: ShopId, cw: number, ch: number, onGoHire?: () => void): void {
    const save = GameState.save;
    const shop = shopById(shopId);
    const prefMeta = SPECIALTY_META[shop.preferredSpecialty];
    const curMgrId = save.shopManagers[shopId] ?? null;

    // 顶部门店专长共振说明卡
    const topY = -ch / 2 + 88;
    const bannerW = cw - 56;
    const bannerH = 96;
    const banner = drawCreamCard(new PIXI.Graphics(), -bannerW / 2, topY, bannerW, bannerH, 22, {
      fill: 0xFFF7EA, borderColor: 0xDFB870, borderWidth: 2,
    });
    const sIco = makeStickerSprite(SHOP_ICONS[shopId], 68, 68, true);
    sIco.position.set(-bannerW / 2 + 50, topY + bannerH / 2);

    const head = makeText(`${shop.name} · 契合专长：`, 21, COLORS.ink, true);
    head.position.set(-bannerW / 2 + 96, topY + 16);

    const spPill = new PIXI.Graphics()
      .beginFill(prefMeta.bg, 1)
      .lineStyle(1.6, prefMeta.color, 1)
      .drawRoundedRect(-bannerW / 2 + 96 + head.width + 6, topY + 14, 112, 30, 15)
      .endFill();
    const spTxt = makeText(prefMeta.label, 16, prefMeta.color, true);
    spTxt.anchor.set(0.5);
    spTxt.position.set(-bannerW / 2 + 96 + head.width + 62, topY + 29);

    const sub = makeText('✦ 委任契合专长店员触发 ×1.35 共振增幅！（不影响店员基础秒伤与外勤）', 15, COLORS.roseDeep, true);
    sub.position.set(-bannerW / 2 + 96, topY + 56);
    if (sub.width > bannerW - 112) sub.scale.set((bannerW - 112) / sub.width);

    this._card.addChild(banner, sIco, head, spPill, spTxt, sub);

    const hiredList: StaffDef[] = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    hiredList.sort((a, b) => {
      if (a.id === curMgrId) return -1;
      if (b.id === curMgrId) return 1;
      const mA = a.specialty === shop.preferredSpecialty ? 1 : 0;
      const mB = b.specialty === shop.preferredSpecialty ? 1 : 0;
      if (mA !== mB) return mB - mA;
      return (save.staff[b.id] ?? 0) - (save.staff[a.id] ?? 0);
    });

    const listTop = topY + bannerH + 14;
    const listH = ch / 2 - 26 - listTop;
    const innerW = cw - 56;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(180, listH));
    this._card.addChild(this._scroll);

    if (hiredList.length === 0) {
      const ico = makeStickerSprite(ICONS.staff, 96, 96, true);
      ico.position.set(innerW / 2, 86);
      const t = makeText('尚未录用任何精英店员，先去录用一位帅哥即可委任驻店店长！', 19, COLORS.inkSoft, true);
      t.style.wordWrap = true;
      t.style.wordWrapWidth = innerW - 80;
      t.style.align = 'center';
      t.anchor.set(0.5, 0);
      t.position.set(innerW / 2, 152);
      this._scroll.content.addChild(ico, t);

      if (onGoHire) {
        const btn = new Button({
          width: 300,
          height: 62,
          variant: 'rose',
          fontSize: 21,
          label: '✦ 前往录用精英店员',
          onTap: () => {
            this.close();
            onGoHire();
          },
        });
        btn.position.set(innerW / 2, 250);
        this._scroll.content.addChild(btn);
      }
      this._scroll.setContentHeight(320);
      return;
    }

    const gap = 14;
    const cardW = Math.floor((innerW - gap) / 2);
    const cardH = 198;

    hiredList.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lv = save.staff[st.id] ?? 1;
      const star = staffStar(lv);
      const isCur = curMgrId === st.id;
      const isResonance = st.specialty === shop.preferredSpecialty;
      const otherShop = assignedShopOfStaff(save, st.id);

      const baseBoost = 0.22 + star * 0.08;
      const finalMult = 1 + baseBoost * (isResonance ? 1.35 : 1.0);
      const boostPct = Math.round((finalMult - 1) * 100);

      const cell = new PIXI.Container();
      cell.position.set(col * (cardW + gap), row * (cardH + gap));
      if (idx === 0) {
        TutorialManager.registerTarget('staff_picker.first_card', cell);
      }
      cell.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cardW, cardH, 20, {
        fill: isCur ? 0xFFF1E8 : isResonance ? 0xFFF9EC : 0xFFFDF9,
        borderColor: isCur ? COLORS.rose : isResonance ? 0xDF9E38 : 0xDFB870,
        borderWidth: isCur || isResonance ? 2.6 : 1.6,
      }));

      // 左侧高清帅哥胸像
      const avatar = buildStaffBustAvatar(st.id, 86, isCur ? COLORS.rose : isResonance ? 0xDF9E38 : COLORS.borderGold, false);
      avatar.position.set(58, 60);
      cell.addChild(avatar);

      // 姓名 + 专长章 + 星级
      const nTxt = makeText(st.name, 21, COLORS.ink, true);
      nTxt.position.set(112, 16);
      cell.addChild(nTxt);

      const spMeta = SPECIALTY_META[st.specialty];
      const spChip = new PIXI.Graphics()
        .beginFill(spMeta.bg, 1)
        .lineStyle(1.3, spMeta.color, 0.9)
        .drawRoundedRect(cardW - 76, 16, 62, 26, 13)
        .endFill();
      const spChipTxt = makeText(spMeta.short, 14, spMeta.color, true);
      spChipTxt.anchor.set(0.5);
      spChipTxt.position.set(cardW - 45, 29);
      cell.addChild(spChip, spChipTxt);

      const starsNode = drawStars(new PIXI.Graphics(), star, 5, 8.5, 4);
      starsNode.position.set(114, 52);
      cell.addChild(starsNode);

      if (isResonance) {
        const resPill = new PIXI.Graphics()
          .beginFill(0xFCE7C2, 1)
          .lineStyle(1.2, 0xD98F26, 1)
          .drawRoundedRect(112, 74, 152, 24, 12)
          .endFill();
        const resTxt = makeText('✦ 专长共振 ×1.35', 13, COLORS.goldDeep, true);
        resTxt.anchor.set(0.5);
        resTxt.position.set(188, 86);
        cell.addChild(resPill, resTxt);
      } else {
        const roleTxt = makeText(st.title, 15, COLORS.inkSoft);
        roleTxt.position.set(112, 75);
        cell.addChild(roleTxt);
      }

      // 底部增幅与操作条
      const boostTxt = makeNumText(`本店总产出 +${boostPct}%`, 17, isResonance ? COLORS.roseDeep : COLORS.mint);
      boostTxt.position.set(16, 118);
      cell.addChild(boostTxt);

      const stateHint = isCur
        ? '当前驻守本店（点击可卸任）'
        : otherShop
          ? `原驻守：${shopById(otherShop).name}（点击调任）`
          : '当前空闲 · 点击立即上任';
      const stHintTxt = makeText(stateHint, 14, isCur ? COLORS.roseDeep : COLORS.inkSoft, isCur);
      stHintTxt.position.set(16, 152);
      if (stHintTxt.width > cardW - 32) stHintTxt.scale.set((cardW - 32) / stHintTxt.width);
      cell.addChild(stHintTxt);

      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      cell.on('pointertap', () => {
        if (this._scroll.dragging) return;
        if (isCur) {
          GameState.assignShopManager(shopId, null);
          AudioManager.play('ui_click');
          ToastManager.show(`已卸任「${st.name}」的驻店职务`);
        } else {
          GameState.assignShopManager(shopId, st.id);
          AudioManager.play('upgrade');
          const tag = isResonance ? '（触发专长共振 ×1.35！）' : '';
          ToastManager.show(`✦ 已委任「${st.name}」任${shop.name}店长${tag}`, 'success');
        }
        this.close();
      });

      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(hiredList.length / 2);
    this._scroll.setContentHeight(totalRows * (cardH + gap) + 14);
  }

  private _buildDispatchSquadBuilder(
    mode: Extract<StaffPickerMode, { kind: 'dispatchTeam' }>,
    cw: number,
    ch: number,
  ): void {
    const save = GameState.save;
    const { mission, draftTeam } = mode;
    const greatChance = calcDispatchGreatChance(save, mission, draftTeam);
    const greatPct = Math.round(greatChance * 100);

    // 1. 顶部实时编队头像槽 + 大成功暴击率进度条
    const topY = -ch / 2 + 86;
    const bannerW = cw - 56;
    const bannerH = 148;
    const banner = drawCreamCard(new PIXI.Graphics(), -bannerW / 2, topY, bannerW, bannerH, 22, {
      fill: 0xFFF7EA, borderColor: 0xDFB870, borderWidth: 2,
    });
    this._card.addChild(banner);

    const mTitle = makeText(`委托：${mission.title}（需 ${mission.slots} 人小队）`, 19, COLORS.ink, true);
    mTitle.position.set(-bannerW / 2 + 20, topY + 14);
    this._card.addChild(mTitle);

    // 1~3 个编队圆槽
    for (let i = 0; i < mission.slots; i++) {
      const reqSp = mission.requiredSpecialties[i] ?? mission.requiredSpecialties[0];
      const spMeta = SPECIALTY_META[reqSp];
      const memberId = draftTeam[i] ?? null;
      const sx = -bannerW / 2 + 60 + i * 106;
      const sy = topY + 90;

      const slotNode = new PIXI.Container();
      slotNode.position.set(sx, sy);

      if (memberId) {
        slotNode.addChild(buildStaffBustAvatar(memberId, 74, mode.focusSlot === i ? COLORS.rose : 0xDF9E38, true));
        const nameP = new PIXI.Graphics().beginFill(0x3A281A, 0.85).drawRoundedRect(-36, 22, 72, 20, 10).endFill();
        const nameT = makeText(staffById(memberId).name, 12, 0xFFFDF8, true);
        nameT.anchor.set(0.5);
        nameT.position.set(0, 32);
        slotNode.addChild(nameP, nameT);
      } else {
        const emptyG = new PIXI.Graphics()
          .lineStyle(2.4, mode.focusSlot === i ? COLORS.rose : spMeta.color, 0.9)
          .beginFill(0xFFFDF8, 0.95)
          .drawCircle(0, 0, 37)
          .endFill();
        const plus = makeText(`+${spMeta.short}`, 15, spMeta.color, true);
        plus.anchor.set(0.5);
        slotNode.addChild(emptyG, plus);
      }

      // 槽位右上角需求专长小角标
      const reqPill = new PIXI.Graphics()
        .beginFill(spMeta.bg, 1)
        .lineStyle(1.3, spMeta.color, 1)
        .drawRoundedRect(6, -42, 46, 20, 10)
        .endFill();
      const reqT = makeText(spMeta.short, 11, spMeta.color, true);
      reqT.anchor.set(0.5);
      reqT.position.set(29, -32);
      slotNode.addChild(reqPill, reqT);

      slotNode.eventMode = 'static';
      slotNode.cursor = 'pointer';
      slotNode.on('pointertap', () => {
        AudioManager.play('ui_click');
        if (memberId) {
          draftTeam.splice(i, 1);
        }
        mode.focusSlot = i;
        this.relayout();
      });
      this._card.addChild(slotNode);
    }

    // 右侧大成功暴击率进度仪表
    const rightX = -bannerW / 2 + 370;
    const rightW = bannerW - 392;
    const critTitle = makeText(
      greatPct >= 100 ? '✦ 满暴击 100%（必出2.3倍战果！）' : `大成功暴击率：${greatPct}%`,
      18,
      greatPct >= 85 ? COLORS.roseDeep : COLORS.goldDeep,
      true,
    );
    critTitle.position.set(rightX, topY + 56);
    if (critTitle.width > rightW) critTitle.scale.set(rightW / critTitle.width);

    const critBar = new ProgressBar(rightW, 24, greatPct >= 85 ? COLORS.rose : COLORS.mint, 0xE7D7C0, 0.96);
    critBar.progress = Math.min(1, greatChance);
    critBar.position.set(rightX, topY + 90);
    this._card.addChild(critTitle, critBar);

    // 2. 中部可选店员画廊（底部留确认按钮）
    const listTop = topY + bannerH + 14;
    const footerH = 88;
    const listH = ch / 2 - footerH - 12 - listTop;
    const innerW = cw - 56;
    this._scroll.position.set(-innerW / 2, listTop);
    this._scroll.setViewport(innerW, Math.max(160, listH));
    this._card.addChild(this._scroll);

    const reqSet = new Set(mission.requiredSpecialties);
    const hired = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    hired.sort((a, b) => {
      const busyA = isStaffOnDispatch(save, a.id) ? 1 : 0;
      const busyB = isStaffOnDispatch(save, b.id) ? 1 : 0;
      if (busyA !== busyB) return busyA - busyB;
      const mA = reqSet.has(a.specialty) ? 1 : 0;
      const mB = reqSet.has(b.specialty) ? 1 : 0;
      if (mA !== mB) return mB - mA;
      return (save.staff[b.id] ?? 0) - (save.staff[a.id] ?? 0);
    });

    const gap = 12;
    const cardW = Math.floor((innerW - gap) / 2);
    const cardH = 148;

    hired.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lv = save.staff[st.id] ?? 1;
      const star = staffStar(lv);
      const busy = isStaffOnDispatch(save, st.id);
      const inDraft = draftTeam.includes(st.id);
      const matchesReq = reqSet.has(st.specialty);
      const spMeta = SPECIALTY_META[st.specialty];

      const cell = new PIXI.Container();
      cell.position.set(col * (cardW + gap), row * (cardH + gap));
      if (idx === 0) {
        TutorialManager.registerTarget('staff_picker.first_card', cell);
      }
      cell.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cardW, cardH, 18, {
        fill: busy ? 0xECE4D7 : inDraft ? 0xFFF0E6 : matchesReq ? 0xFFF9EC : 0xFFFDF9,
        borderColor: inDraft ? COLORS.rose : matchesReq ? 0xDF9E38 : 0xDFB870,
        borderWidth: inDraft ? 2.8 : 1.6,
      }));

      const av = buildStaffBustAvatar(st.id, 72, inDraft ? COLORS.rose : COLORS.borderGold, false);
      av.position.set(48, 52);
      if (busy) av.alpha = 0.48;
      cell.addChild(av);

      const nTxt = makeText(st.name, 20, busy ? COLORS.inkMuted : COLORS.ink, true);
      nTxt.position.set(94, 14);
      cell.addChild(nTxt);

      const spBadge = new PIXI.Graphics()
        .beginFill(spMeta.bg, 1)
        .lineStyle(1.2, spMeta.color, 0.9)
        .drawRoundedRect(cardW - 72, 14, 58, 24, 12)
        .endFill();
      const spT = makeText(spMeta.short, 13, spMeta.color, true);
      spT.anchor.set(0.5);
      spT.position.set(cardW - 43, 26);
      cell.addChild(spBadge, spT);

      const starsNode = drawStars(new PIXI.Graphics(), star, 5, 8, 3.5);
      starsNode.position.set(96, 48);
      cell.addChild(starsNode);

      const tagStr = busy
        ? '执行其他外勤中'
        : inDraft
          ? '✓ 已编入本队（点击移出）'
          : matchesReq
            ? '✦ 契合需求专长（高暴击加成）'
            : '基础支援上阵';
      const tagT = makeText(tagStr, 14, busy ? COLORS.inkMuted : inDraft ? COLORS.roseDeep : matchesReq ? COLORS.goldDeep : COLORS.inkSoft, inDraft || matchesReq);
      tagT.position.set(14, 108);
      if (tagT.width > cardW - 28) tagT.scale.set((cardW - 28) / tagT.width);
      cell.addChild(tagT);

      if (!busy) {
        cell.eventMode = 'static';
        cell.cursor = 'pointer';
        cell.on('pointertap', () => {
          if (this._scroll.dragging) return;
          AudioManager.play('ui_click');
          const existIdx = draftTeam.indexOf(st.id);
          if (existIdx >= 0) {
            draftTeam.splice(existIdx, 1);
          } else if (draftTeam.length < mission.slots) {
            draftTeam.push(st.id);
          } else {
            draftTeam[Math.min(draftTeam.length - 1, mode.focusSlot)] = st.id;
            mode.focusSlot = (mode.focusSlot + 1) % mission.slots;
          }
          this.relayout();
        });
      }

      this._scroll.content.addChild(cell);
    });

    const totalRows = Math.ceil(hired.length / 2);
    this._scroll.setContentHeight(totalRows * (cardH + gap) + 14);

    // 3. 底部确认编队大按钮
    const confirmBtn = new Button({
      width: 420,
      height: 66,
      variant: 'rose',
      fontSize: 23,
      label: draftTeam.length > 0 ? `✦ 确认上阵小队（${draftTeam.length}/${mission.slots}人 · 暴击${greatPct}%）` : '请至少点选 1 名店员',
      onTap: () => {
        if (draftTeam.length === 0) return;
        mode.onConfirm([...draftTeam]);
        this.close();
      },
    });
    confirmBtn.setEnabled(draftTeam.length > 0);
    confirmBtn.position.set(0, ch / 2 - 50);
    this._card.addChild(confirmBtn);
  }
}

export const StaffPickerModal = new StaffPickerModalView();
