/**
 * 商业外勤中心（`DispatchSheet` · v14 全图化场景卡 + 手动圆框头像编队 + 凯旋开箱战报版）：
 * - 已将「驻店店长」完全收归门店实景厅，本页纯粹聚焦商业外勤悬赏玩法；
 * - 每张悬赏卡左侧配专属韩漫任务场景插画（`v14_dp_*.jpg`），报酬全部改为高辨识度图标胶囊；
 * - 支持 1~3 个圆形帅哥半身像槽位可视化预览，点击任意槽位弹出 `StaffPickerModal` 手动换人冲击 100% 大成功暴击；
 * - 验收战果弹出带领队立绘与大图标奖励卡的「凯旋战报开箱弹窗」。
 */
import * as PIXI from 'pixi.js';
import {
  DISPATCH_SCENE_IMAGES,
  ICONS,
  dispatchScenePath,
  staffFigurePath,
} from '@/data/art';
import { type DispatchMissionDef } from '@/data/dispatch';
import { SPECIALTY_META, STAFF, staffById, type StaffId } from '@/data/staff';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import {
  activeDispatchInSlot,
  calcDispatchGreatChance,
  getMissionOrFallback,
  isStaffOnDispatch,
  recommendDispatchTeam,
} from '@/sim/dispatchSim';
import { baseIncomePerSec, computeSynergies } from '@/sim/economy';
import { formatDuration, formatMoney } from '@/sim/format';
import { Button } from '@/ui/Button';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import { ProgressBar } from '@/ui/ProgressBar';
import { ScrollView } from '@/ui/ScrollView';
import {
  COLORS,
  drawCreamCard,
  makeCouturePlaque,
  makeDisplayText,
  makeNumText,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import {
  applyFit,
  fitCover,
  gameTexture,
  isTextureReady,
  showFigure,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';
import { StaffPickerModal, buildStaffBustAvatar } from './StaffPickerModal';

interface LootSummary {
  title: string;
  missionId: string;
  leadStaffId: StaffId | null;
  greatSuccess: boolean;
  cash: number;
  roses: number;
  inspiration: number;
  insiderTokens: number;
}

export class DispatchSheet extends Page {
  private readonly _subBar = new PIXI.Container();
  private readonly _scroll = new ScrollView();
  private readonly _customTeams = new Map<number, StaffId[]>();
  private readonly _customMissionIds = new Map<number, string>();
  private _lootModal: PIXI.Container | null = null;
  private _timerAcc = 0;

  private readonly _tickFn = (): void => {
    if (!this.isOpen) return;
    this._timerAcc += Game.ticker.deltaMS / 1000;
    if (this._timerAcc >= 0.5) {
      this._timerAcc = 0;
      this.rebuild();
    }
  };

  constructor() {
    super('商业外勤');
    this.body.addChild(this._subBar, this._scroll);
    EventBus.on(EV.dispatchChanged, () => { if (this.isOpen) this.rebuild(); });
    EventBus.on(EV.staffChanged, () => { if (this.isOpen) this.rebuild(); });
  }

  protected override onOpen(): void {
    const hiredSprites = STAFF
      .filter((s) => (GameState.save.staff[s.id] ?? 0) > 0)
      .map((s) => staffFigurePath(s.id));
    watchTextures([...Object.values(DISPATCH_SCENE_IMAGES), ...hiredSprites], () => {
      if (this.isOpen) this.rebuild();
    });
    Game.ticker.remove(this._tickFn);
    Game.ticker.add(this._tickFn);
  }

  protected override onClose(): void {
    Game.ticker.remove(this._tickFn);
  }

  protected layoutBody(top: number, bottom: number): void {
    this._buildSubBar(top);
    const listTop = top + 60;
    const fullW = Game.logicWidth - PAGE_PAD * 2;
    this._scroll.position.set(PAGE_PAD, listTop);
    this._scroll.setViewport(fullW, Math.max(240, bottom - listTop));
    this._buildMissionsList(fullW);
  }

  private _buildSubBar(top: number): void {
    for (const c of this._subBar.removeChildren()) c.destroy({ children: true });
    const W = Game.logicWidth;
    const save = GameState.save;
    const now = Date.now();

    const hiredList = STAFF.filter((s) => (save.staff[s.id] ?? 0) > 0);
    const idleCount = hiredList.filter((s) => !isStaffOnDispatch(save, s.id)).length;
    const doneSlots: number[] = [];
    for (let i = 0; i < 4; i++) {
      const act = activeDispatchInSlot(save, i);
      if (act && now >= act.endAt) doneSlots.push(i);
    }

    // 左侧：空闲精英人数徽章胶囊
    const statusPill = new PIXI.Container();
    statusPill.position.set(PAGE_PAD, top);
    const pillW = doneSlots.length > 0 ? 316 : 460;
    statusPill.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, pillW, 46, 23, {
      fill: 0xFFF9EC,
      borderColor: 0xDFB870,
      borderWidth: 1.8,
    }));
    const stIco = makeStickerSprite(ICONS.staff, 34, 34, true);
    stIco.position.set(26, 23);
    const stStr = doneSlots.length > 0
      ? `空闲精英 ${idleCount}/${hiredList.length} 人`
      : `空闲精英 ${idleCount}/${hiredList.length} 人 · 点头像自由编队冲 100% 暴击`;
    const stTxt = makeText(stStr, 16, COLORS.ink, true);
    stTxt.anchor.set(0, 0.5);
    stTxt.position.set(48, 23);
    if (stTxt.width > pillW - 62) stTxt.scale.set((pillW - 62) / stTxt.width);
    statusPill.addChild(stIco, stTxt);
    this._subBar.addChild(statusPill);

    // 右侧：一键全领（有已完成商单时出现）+ 刷新待接商单
    if (doneSlots.length > 0) {
      const claimAllBtn = new Button({
        width: 186,
        height: 44,
        variant: 'rose',
        fontSize: 17,
        label: `✦ 一键全领 (${doneSlots.length})`,
        onTap: () => this._claimAllDone(doneSlots),
      });
      claimAllBtn.position.set(W - PAGE_PAD - 168 - 10 - 93, top + 23);
      this._subBar.addChild(claimAllBtn);
    }

    const refW = doneSlots.length > 0 ? 168 : 196;
    const refBtn = new Button({
      width: refW,
      height: 44,
      variant: 'gold',
      fontSize: 17,
      label: '刷新悬赏商单',
      onTap: () => {
        this._customTeams.clear();
        this._customMissionIds.clear();
        GameState.refreshDispatchBoard();
        AudioManager.play('ui_click');
        ToastManager.show('已刷新最新商业悬赏情报');
      },
    });
    refBtn.position.set(W - PAGE_PAD - refW / 2, top + 23);
    this._subBar.addChild(refBtn);
  }

  private _resolveDraftTeam(slotIdx: number, mission: DispatchMissionDef): StaffId[] {
    const save = GameState.save;
    if (this._customMissionIds.get(slotIdx) === mission.id && this._customTeams.has(slotIdx)) {
      const custom = (this._customTeams.get(slotIdx) ?? []).filter(
        (id) => (save.staff[id] ?? 0) > 0 && !isStaffOnDispatch(save, id),
      );
      if (custom.length > 0) return custom.slice(0, mission.slots);
    }
    return recommendDispatchTeam(save, mission);
  }

  private _buildMissionsList(fullW: number): void {
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    const save = GameState.save;
    const now = Date.now();
    const syn = computeSynergies(save);
    const baseSec = baseIncomePerSec(save);

    let y = 2;
    const cardH = 228;

    for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
      const active = activeDispatchInSlot(save, slotIdx);
      const missionId = active ? active.missionId : (save.dispatchBoard[slotIdx] ?? 'dp_osmanthus_pick');
      const mission = getMissionOrFallback(missionId);
      const done = Boolean(active && now >= active.endAt);

      const card = new PIXI.Container();
      card.position.set(0, y);
      card.addChild(makeCouturePlaque(fullW, cardH, done, false));

      // 1. 左侧：专属韩漫外勤场景插画框（166 × 196）
      const px = 16;
      const py = 16;
      const pw = 166;
      const ph = cardH - 32;

      const sceneBg = new PIXI.Graphics()
        .beginFill(0xF3E6CF, 1)
        .drawRoundedRect(px, py, pw, ph, 20)
        .endFill();
      const sceneMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF, 1)
        .drawRoundedRect(px, py, pw, ph, 20)
        .endFill();
      const sceneSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      sceneSp.mask = sceneMask;
      const sPath = dispatchScenePath(mission.id);
      const fitScene = (): void => {
        if (sceneSp.destroyed) return;
        const tex = gameTexture(sPath);
        if (!isTextureReady(tex)) return;
        sceneSp.texture = tex;
        const fit = fitCover(tex.width, tex.height, pw, ph);
        applyFit(sceneSp, { ...fit, x: px + fit.x, y: py + fit.y });
      };
      if (isTextureReady(gameTexture(sPath))) fitScene();
      else whenTextureReady(sPath, fitScene);

      const sceneRim = new PIXI.Graphics()
        .lineStyle(2.0, done ? COLORS.rose : 0xDFB870, 0.96)
        .drawRoundedRect(px, py, pw, ph, 20);
      card.addChild(sceneBg, sceneMask, sceneSp, sceneRim);

      // 插画左上角星级丝带
      const starsStr = '★'.repeat(mission.stars);
      const starW = Math.max(52, mission.stars * 16 + 20);
      const starBg = new PIXI.Graphics()
        .beginFill(0x2F1E12, 0.78)
        .lineStyle(1.2, 0xF3D078, 0.9)
        .drawRoundedRect(px + 8, py + 8, starW, 24, 12)
        .endFill();
      const starTxt = makeText(starsStr, 13, 0xFFE07D, true);
      starTxt.anchor.set(0.5);
      starTxt.position.set(px + 8 + starW / 2, py + 20);
      card.addChild(starBg, starTxt);

      // 插画底部耗时/状态胶囊
      const durBadgeBg = new PIXI.Graphics()
        .beginFill(done ? 0xC85A48 : active ? 0x2F6B48 : 0x2F1E12, 0.84)
        .drawRoundedRect(px + 10, py + ph - 32, pw - 20, 24, 12)
        .endFill();
      const durLabel = done
        ? '✦ 凯旋待领奖'
        : active
          ? '✦ 外勤执行中'
          : `耗时 ${formatDuration(mission.durationSec)}`;
      const durTxt = makeText(durLabel, 13, 0xFFFDF8, true);
      durTxt.anchor.set(0.5);
      durTxt.position.set(px + pw / 2, py + ph - 20);
      card.addChild(durBadgeBg, durTxt);

      // 2. 右侧顶部：商单标题 + 专长需求色章
      const rx = 198;
      const rw = fullW - rx - 18;

      let badgeRight = rx + rw;
      [...mission.requiredSpecialties].reverse().forEach((sp) => {
        const meta = SPECIALTY_META[sp];
        const bw = 64;
        const pill = new PIXI.Graphics()
          .beginFill(meta.bg, 1)
          .lineStyle(1.5, meta.color, 0.92)
          .drawRoundedRect(badgeRight - bw, 16, bw, 28, 14)
          .endFill();
        const pTxt = makeText(meta.short, 14, meta.color, true);
        pTxt.anchor.set(0.5);
        pTxt.position.set(badgeRight - bw / 2, 30);
        card.addChild(pill, pTxt);
        badgeRight -= bw + 6;
      });

      const titleMaxW = Math.max(160, badgeRight - rx - 8);
      const title = makeText(mission.title, 22, COLORS.ink, true);
      title.position.set(rx, 15);
      if (title.width > titleMaxW) title.scale.set(titleMaxW / title.width);
      card.addChild(title);

      // 3. 右侧中部：全图标化奖励胶囊条（告别纯文字报酬串）
      const estCash = Math.max(mission.minCash, baseSec * mission.cashSec) * syn.rushMult;
      const rewards: { icon: string; val: string; tintBg: number }[] = [
        { icon: ICONS.coins, val: `+¥${formatMoney(estCash)}`, tintBg: 0xFFF6E0 },
        { icon: ICONS.currencyRose, val: `+${mission.roses}`, tintBg: 0xFFF0EC },
        { icon: ICONS.sideLab, val: `+${mission.inspiration}`, tintBg: 0xF5F1FF },
      ];
      if (mission.insiderTokens > 0) {
        rewards.push({ icon: ICONS.sideStock, val: `+${mission.insiderTokens}`, tintBg: 0xECFAF0 });
      }

      let curPillX = rx;
      const rewY = 54;
      rewards.forEach((rwItem) => {
        const vTxt = makeNumText(rwItem.val, 16, COLORS.ink);
        const pwItem = Math.round(vTxt.width + 44);
        const bg = new PIXI.Graphics()
          .beginFill(rwItem.tintBg, 0.96)
          .lineStyle(1.3, 0xE5C78E, 0.9)
          .drawRoundedRect(curPillX, rewY, pwItem, 32, 16)
          .endFill();
        const ic = makeStickerSprite(rwItem.icon, 24, 24, true);
        ic.position.set(curPillX + 18, rewY + 16);
        vTxt.anchor.set(0, 0.5);
        vTxt.position.set(curPillX + 33, rewY + 16);
        card.addChild(bg, ic, vTxt);
        curPillX += pwItem + 8;
      });

      // 4. 右侧下部：左侧 1~3 个圆形帅哥头像编队槽 + 右侧暴击率徽章与操作按钮
      const teamIds = active ? [...active.staffIds] : this._resolveDraftTeam(slotIdx, mission);
      const greatPct = teamIds.length > 0 ? Math.round(calcDispatchGreatChance(save, mission, teamIds) * 100) : 0;

      const slotStartX = rx + 30;
      const slotCenterY = 148;
      const slotStep = mission.slots === 3 ? 74 : 82;

      for (let sPos = 0; sPos < mission.slots; sPos++) {
        const staffId = teamIds[sPos] ?? null;
        const cx = slotStartX + sPos * slotStep;
        const slotNode = new PIXI.Container();
        slotNode.position.set(cx, slotCenterY);

        if (staffId) {
          const stDef = staffById(staffId);
          const matched = mission.requiredSpecialties.includes(stDef.specialty);
          const avatar = buildStaffBustAvatar(staffId, 58, matched ? COLORS.rose : 0xDFB870, true);
          slotNode.addChild(avatar);

          // 专长契合小角标
          const spMeta = SPECIALTY_META[stDef.specialty];
          const spTag = new PIXI.Graphics()
            .lineStyle(1.4, 0xFFFFFF, 1)
            .beginFill(spMeta.bg, 1)
            .drawRoundedRect(-24, -36, 48, 18, 9)
            .endFill();
          const spTxt = makeText(spMeta.short, 11, spMeta.color, true);
          spTxt.anchor.set(0.5);
          spTxt.position.set(0, -27);
          slotNode.addChild(spTag, spTxt);

          const nmBg = new PIXI.Graphics()
            .beginFill(matched ? 0xFFF1EB : 0xFFFDF8, 0.96)
            .lineStyle(1.2, matched ? COLORS.rose : 0xDFC492, 0.9)
            .drawRoundedRect(-31, 24, 62, 22, 11)
            .endFill();
          const nmTxt = makeText(stDef.name, 13, COLORS.ink, true);
          nmTxt.anchor.set(0.5);
          nmTxt.position.set(0, 35);
          if (nmTxt.width > 54) nmTxt.scale.set(54 / nmTxt.width);
          slotNode.addChild(nmBg, nmTxt);
        } else {
          const emptyCircle = new PIXI.Graphics()
            .lineStyle(2.0, COLORS.rose, 0.85)
            .beginFill(0xFFF6F0, 0.95)
            .drawCircle(0, 0, 29)
            .endFill();
          const plusTxt = makeText('+', 26, COLORS.roseDeep, true);
          plusTxt.anchor.set(0.5);
          plusTxt.position.set(0, -2);
          const pickLbl = makeText('选人', 13, COLORS.roseDeep, true);
          pickLbl.anchor.set(0.5);
          pickLbl.position.set(0, 36);
          slotNode.addChild(emptyCircle, plusTxt, pickLbl);
        }

        if (!active) {
          slotNode.hitArea = new PIXI.Rectangle(-35, -38, 70, 88);
          slotNode.eventMode = 'static';
          slotNode.cursor = 'pointer';
          slotNode.on('pointertap', () => {
            if (this._scroll.dragging) return;
            const anyHired = STAFF.some((s) => (save.staff[s.id] ?? 0) > 0);
            if (!anyHired) {
              ToastManager.show('先去底部「店员」录用帅哥精英即可编队派遣！');
              return;
            }
            AudioManager.play('ui_click');
            StaffPickerModal.pickTeamForMission(mission, teamIds, sPos, (picked) => {
              this._customMissionIds.set(slotIdx, mission.id);
              this._customTeams.set(slotIdx, picked);
              this.rebuild();
            });
          });
        }
        card.addChild(slotNode);
      }

      // 右下行动操控区：暴击率胶囊 + 出击/进度/开箱按钮
      const actW = 204;
      const actCenterX = fullW - 18 - actW / 2;

      const critFull = greatPct >= 95;
      const critBg = new PIXI.Graphics()
        .beginFill(critFull ? 0xFDE6DE : greatPct >= 60 ? 0xECFAF0 : 0xFAF1E1, 1)
        .lineStyle(1.5, critFull ? COLORS.rose : greatPct >= 60 ? COLORS.mint : 0xDFB870, 0.95)
        .drawRoundedRect(actCenterX - actW / 2, 102, actW, 28, 14)
        .endFill();
      const critStr = teamIds.length > 0
        ? `✦ 大成功暴击 ${greatPct}%`
        : '点击左侧圆槽选派店员';
      const critTxt = makeText(
        critStr,
        14,
        critFull ? COLORS.roseDeep : greatPct >= 60 ? COLORS.mint : COLORS.inkSoft,
        true,
      );
      critTxt.anchor.set(0.5);
      critTxt.position.set(actCenterX, 116);
      card.addChild(critBg, critTxt);

      if (active) {
        if (done) {
          const claimBtn = new Button({
            width: actW,
            height: 56,
            variant: 'rose',
            fontSize: 20,
            label: '✦ 开箱领奖',
            onTap: () => {
              if (this._scroll.dragging) return;
              this._claimSingleSlot(slotIdx, mission, active.staffIds[0] ?? null);
            },
          });
          claimBtn.position.set(actCenterX, 170);
          card.addChild(claimBtn);
        } else {
          const totalDur = Math.max(1, (active.endAt - active.startAt) / 1000);
          const leftSec = Math.max(0, (active.endAt - now) / 1000);
          const prog = 1 - leftSec / totalDur;

          const bar = new ProgressBar(actW, 34, COLORS.mint, 0xEAD9C3, 0.96);
          bar.progress = prog;
          bar.position.set(actCenterX - actW / 2, 146);
          const barLbl = makeDisplayText(
            `剩余 ${formatDuration(leftSec)}`,
            16,
            0xFFFFFF,
            0x26593A,
            3.0,
          );
          barLbl.anchor.set(0.5);
          barLbl.position.set(actCenterX, 163);

          const subHint = makeText('挂机产出照常生效', 13, COLORS.inkMuted, true);
          subHint.anchor.set(0.5);
          subHint.position.set(actCenterX, 194);
          card.addChild(bar, barLbl, subHint);
        }
      } else {
        const canSend = teamIds.length > 0;
        const sendBtn = new Button({
          width: actW,
          height: 56,
          variant: 'gold',
          fontSize: 19,
          label: canSend ? '✦ 派遣出击' : '暂无空闲店员',
          onTap: () => {
            if (this._scroll.dragging) return;
            if (!canSend) {
              ToastManager.show('请先录用更多店员或等待外勤队伍归来！');
              return;
            }
            if (GameState.startDispatch(slotIdx, mission.id, teamIds)) {
              this._customTeams.delete(slotIdx);
              this._customMissionIds.delete(slotIdx);
              AudioManager.play('upgrade');
              ToastManager.show(`✦ 小队已出发执行「${mission.title}」！`, 'success');
            }
          },
        });
        sendBtn.setEnabled(canSend);
        sendBtn.position.set(actCenterX, 170);
        card.addChild(sendBtn);
        if (slotIdx === 0) {
          TutorialManager.registerTarget('dispatch.first_send_btn', sendBtn);
        }
      }

      this._scroll.content.addChild(card);
      y += cardH + 14;
    }

    this._scroll.setContentHeight(y + 20);
  }

  private _claimSingleSlot(slotIdx: number, mission: DispatchMissionDef, leadStaffId: StaffId | null): void {
    const got = GameState.claimDispatch(slotIdx);
    if (!got) return;
    Platform.vibrateShort('medium');
    AudioManager.play(got.greatSuccess ? 'level_up' : 'item_reveal');
    this._showLootModal({
      title: mission.title,
      missionId: mission.id,
      leadStaffId,
      greatSuccess: got.greatSuccess,
      cash: got.cash,
      roses: got.roses,
      inspiration: got.inspiration,
      insiderTokens: got.insiderTokens,
    });
  }

  private _claimAllDone(slotIndices: number[]): void {
    const save = GameState.save;
    let totalCash = 0;
    let totalRoses = 0;
    let totalInsp = 0;
    let totalInsider = 0;
    let anyGreat = false;
    let firstMissionId = 'dp_osmanthus_pick';
    let firstLead: StaffId | null = null;
    let claimedCount = 0;

    for (const idx of slotIndices) {
      const act = activeDispatchInSlot(save, idx);
      if (!act) continue;
      if (claimedCount === 0) {
        firstMissionId = act.missionId;
        firstLead = act.staffIds[0] ?? null;
      }
      const got = GameState.claimDispatch(idx);
      if (!got) continue;
      claimedCount += 1;
      if (got.greatSuccess) anyGreat = true;
      totalCash += got.cash;
      totalRoses += got.roses;
      totalInsp += got.inspiration;
      totalInsider += got.insiderTokens;
    }

    if (claimedCount <= 0) return;
    Platform.vibrateShort('medium');
    AudioManager.play(anyGreat ? 'level_up' : 'item_reveal');
    this._showLootModal({
      title: claimedCount > 1 ? `全队凯旋 · 连收 ${claimedCount} 单战果` : getMissionOrFallback(firstMissionId).title,
      missionId: firstMissionId,
      leadStaffId: firstLead,
      greatSuccess: anyGreat,
      cash: totalCash,
      roses: totalRoses,
      inspiration: totalInsp,
      insiderTokens: totalInsider,
    });
  }

  /** 外勤凯旋开箱战报弹窗：领队全身像 + 场景插画 + 大图标战利品陈列 */
  private _showLootModal(loot: LootSummary): void {
    if (this._lootModal) {
      this._lootModal.destroy({ children: true });
      this._lootModal = null;
    }

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    const modal = new PIXI.Container();
    modal.zIndex = 98;

    const dim = new PIXI.Graphics()
      .beginFill(0x1E120A, 0.62)
      .drawRect(0, 0, W, H)
      .endFill();
    dim.eventMode = 'static';
    modal.addChild(dim);

    const cw = 640;
    const ch = 640;
    const card = new PIXI.Container();
    card.position.set(W / 2, H / 2);
    card.pivot.set(cw / 2, ch / 2);
    card.eventMode = 'static';
    modal.addChild(card);

    card.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, cw, ch, 30, {
      fill: 0xFFFDF8,
      borderColor: loot.greatSuccess ? COLORS.rose : 0xDFB870,
      borderWidth: 3.0,
    }));

    // 顶部横幅插画舞台（场景背景 + 领队帅哥立绘）
    const bannerX = 22;
    const bannerY = 22;
    const bannerW = cw - 44;
    const bannerH = 238;
    const bFallback = new PIXI.Graphics()
      .beginFill(0xF8EBD4, 1)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
      .endFill();
    const bMask = new PIXI.Graphics()
      .beginFill(0xFFFFFF, 1)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
      .endFill();
    const bSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    bSp.mask = bMask;
    const sPath = dispatchScenePath(loot.missionId);
    const fitB = (): void => {
      if (bSp.destroyed) return;
      const tex = gameTexture(sPath);
      if (!isTextureReady(tex)) return;
      bSp.texture = tex;
      const fit = fitCover(tex.width, tex.height, bannerW, bannerH);
      applyFit(bSp, { ...fit, x: bannerX + fit.x, y: bannerY + fit.y });
    };
    if (isTextureReady(gameTexture(sPath))) fitB();
    else whenTextureReady(sPath, fitB);

    const bOverlay = new PIXI.Graphics()
      .beginFill(0x2B190E, 0.22)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
      .endFill();
    card.addChild(bFallback, bMask, bSp, bOverlay);

    if (loot.leadStaffId) {
      const figMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF, 1)
        .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22)
        .endFill();
      const fig = new PIXI.Sprite(PIXI.Texture.EMPTY);
      fig.anchor.set(0.5, 0);
      fig.position.set(cw / 2, bannerY + 8);
      fig.mask = figMask;
      showFigure(fig, staffFigurePath(loot.leadStaffId), 260, 420);
      card.addChild(figMask, fig);
    }

    const bRim = new PIXI.Graphics()
      .lineStyle(2.2, loot.greatSuccess ? COLORS.rose : 0xDFB870, 0.95)
      .drawRoundedRect(bannerX, bannerY, bannerW, bannerH, 22);
    drawDiamondStar(bRim, bannerX + 34, bannerY + 34, 9, 0xFFE382, 0.98);
    drawDiamondStar(bRim, bannerX + bannerW - 34, bannerY + 40, 8, 0xFFE382, 0.95);
    card.addChild(bRim);

    // 凯旋丝带标语
    const ribbonW = 360;
    const ribbon = new PIXI.Graphics()
      .lineStyle(2.0, 0xFFF7E2, 1)
      .beginFill(loot.greatSuccess ? COLORS.rose : 0xD8962E, 1)
      .drawRoundedRect((cw - ribbonW) / 2, bannerY + bannerH - 22, ribbonW, 44, 22)
      .endFill();
    const ribStr = loot.greatSuccess ? '✦ 2.3倍大成功暴击 · 满载而归 ✦' : '✦ 外勤圆满凯旋 · 战利品到账 ✦';
    const ribTxt = makeDisplayText(ribStr, 19, 0xFFFFFF, loot.greatSuccess ? 0x8C2E24 : 0x7A4E10, 3.0);
    ribTxt.anchor.set(0.5);
    ribTxt.position.set(cw / 2, bannerY + bannerH);
    card.addChild(ribbon, ribTxt);

    const titleTxt = makeText(loot.title, 24, COLORS.ink, true);
    titleTxt.anchor.set(0.5);
    titleTxt.position.set(cw / 2, 306);
    if (titleTxt.width > cw - 60) titleTxt.scale.set((cw - 60) / titleTxt.width);
    card.addChild(titleTxt);

    // 大尺寸奖励图格陈列
    const items: { icon: string; name: string; val: string }[] = [
      { icon: ICONS.coins, name: '营业现金', val: `+¥${formatMoney(loot.cash)}` },
      { icon: ICONS.currencyRose, name: '心动玫瑰', val: `+${loot.roses}` },
      { icon: ICONS.sideLab, name: '研发灵感', val: `+${loot.inspiration}` },
    ];
    if (loot.insiderTokens > 0) {
      items.push({ icon: ICONS.sideStock, name: '内幕研报券', val: `+${loot.insiderTokens}` });
    }

    const boxGap = 14;
    const boxW = Math.min(168, Math.floor((cw - 56 - boxGap * (items.length - 1)) / items.length));
    const boxH = 166;
    const totalBoxesW = items.length * boxW + (items.length - 1) * boxGap;
    const startX = Math.round((cw - totalBoxesW) / 2);
    const boxY = 344;

    items.forEach((it, idx) => {
      const bx = startX + idx * (boxW + boxGap);
      const cell = new PIXI.Container();
      cell.position.set(bx, boxY);
      cell.addChild(drawCreamCard(new PIXI.Graphics(), 0, 0, boxW, boxH, 20, {
        fill: 0xFFF7E8,
        borderColor: loot.greatSuccess ? COLORS.rose : 0xDFB870,
        borderWidth: 1.8,
      }));
      const halo = new PIXI.Graphics()
        .beginFill(0xFFFDF9, 0.95)
        .drawCircle(boxW / 2, 56, 36)
        .endFill();
      const ic = makeStickerSprite(it.icon, 62, 62, true);
      ic.position.set(boxW / 2, 56);

      const vNode = makeNumText(it.val, 22, COLORS.roseDeep);
      vNode.anchor.set(0.5);
      vNode.position.set(boxW / 2, 114);
      if (vNode.width > boxW - 16) vNode.scale.set((boxW - 16) / vNode.width);

      const nNode = makeText(it.name, 14, COLORS.inkSoft, true);
      nNode.anchor.set(0.5);
      nNode.position.set(boxW / 2, 144);

      cell.addChild(halo, ic, vNode, nNode);
      card.addChild(cell);
    });

    const closeLoot = (): void => {
      if (!this._lootModal) return;
      const target = this._lootModal;
      this._lootModal = null;
      AudioManager.play('ui_close');
      TweenManager.to({
        target,
        props: { alpha: 0 },
        duration: 0.14,
        ease: Ease.easeInQuad,
        onComplete: () => target.destroy({ children: true }),
      });
    };

    dim.on('pointertap', closeLoot);
    const okBtn = new Button({
      width: 320,
      height: 62,
      variant: 'rose',
      fontSize: 22,
      label: '✦ 收入囊中',
      onTap: closeLoot,
    });
    okBtn.position.set(cw / 2, ch - 52);
    card.addChild(okBtn);

    OverlayManager.container.addChild(modal);
    OverlayManager.bringToFront();
    this._lootModal = modal;

    card.scale.set(0.88);
    modal.alpha = 0;
    TweenManager.to({ target: modal, props: { alpha: 1 }, duration: 0.16, ease: Ease.easeOutQuad });
    TweenManager.to({ target: card.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });
  }
}
