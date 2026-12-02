/**
 * v19 暖奢都市短剧风「商战对决」+ 章节高光抉择弹窗（与整套游戏暖奶油香槟画风 100% 统一）：
 * - 外壳回归游戏统一的暖白瓷鎏金高定面板（makeOrnatePanel），让上半区 636×316 全幅分屏对峙舞台（苏晚 vs 韩漫反派 + 飞翼 VS）成为绝对视觉焦点；
 * - 中段精简为 1 条彩绘象牙金反派单句台词签 + 清爽女王绝杀槽；
 * - 下半区采用与全局画风完全一致的清爽轻奢丝缎底牌卡（makeCouturePlaque），克制底牌以暖粉光晕+翡翠克制章+流光金破防钮清晰凸显，其余底牌克制柔和绝不抢镜。
 */
import * as PIXI from 'pixi.js';
import { BATTLE_ASSETS, ICONS, UI_SLICES, outfitFigurePath } from '@/data/art';
import {
  CHAPTER_BATTLES,
  SUIT_META,
  getAreaCrownEncounter,
  type BattleEncounterDef,
  type BattleSuit,
} from '@/data/battleCards';
import type { ChapterDef } from '@/data/story';
import { CHAPTER_CLIMAXES } from '@/data/streetEvents';
import { AREAS, type AreaId } from '@/data/world';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { TutorialManager } from '@/managers/TutorialManager';
import { buildBattleHand, evaluateSuitRelation, resolveCardClash, type PlayerBattleCard } from '@/sim/battle';
import { formatMoney } from '@/sim/format';
import {
  COLORS,
  createNineSlice2x,
  drawCreamCard,
  makeCouturePlaque,
  makeDisplayText,
  makeNumText,
  makeOrnatePanel,
  makeRibbonHeader,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import { applyFit, fitCover, gameTexture, isTextureReady, showFigure, whenTextureReady } from '@/utils/assets';

function rivalPortraitFor(enc: BattleEncounterDef): string {
  if (enc.id === 'ch_1') return BATTLE_ASSETS.rivals.auntie;
  if (enc.id === 'ch_3' || enc.id === 'ch_7') return BATTLE_ASSETS.rivals.heiress;
  if (enc.id === 'ch_2' || enc.id === 'ch_5' || enc.id === 'ch_6') return BATTLE_ASSETS.rivals.tycoon;
  return BATTLE_ASSETS.rivals.syndicate;
}

/** 彩绘高光立体大按钮（统一复用 v16 奢华金 / 暖玫瑰香槟 9-slice 贴图） */
function makePaintedBtn(opts: {
  width: number;
  height: number;
  label: string;
  sub?: string;
  gold?: boolean;
  fontSize?: number;
  onTap: () => void;
}): PIXI.Container {
  const wrap = new PIXI.Container();
  const isGold = opts.gold !== false;
  const skin = createNineSlice2x(
    {
      path: isGold ? UI_SLICES.v16BtnCtaGold : UI_SLICES.v16BtnCtaAmber,
      pad2x: 0,
      left2x: 56,
      top2x: 36,
      right2x: 56,
      bottom2x: 36,
    },
    opts.width,
    opts.height,
    true,
  );
  const stroke = isGold ? 0x6B2E00 : 0x7A2D18;
  const main = makeDisplayText(opts.label, opts.fontSize ?? 22, 0xFFFFFF, stroke, 3.8);
  main.anchor.set(0.5);
  main.position.set(0, opts.sub ? -10 : -1);
  if (main.width > opts.width - 36) main.scale.set((opts.width - 36) / main.width);
  wrap.addChild(skin, main);

  if (opts.sub) {
    const subTxt = makeDisplayText(opts.sub, 15, 0xFFF4CC, stroke, 2.6);
    subTxt.anchor.set(0.5);
    subTxt.position.set(0, 18);
    if (subTxt.width > opts.width - 36) subTxt.scale.set((opts.width - 36) / subTxt.width);
    wrap.addChild(subTxt);
  }

  wrap.eventMode = 'static';
  wrap.cursor = 'pointer';
  wrap.hitArea = new PIXI.Rectangle(-opts.width / 2, -opts.height / 2, opts.width, opts.height);
  wrap.on('pointerdown', () => {
    TweenManager.cancelTarget(wrap.scale);
    wrap.scale.set(0.94);
  });
  const rel = (): void => {
    TweenManager.to({ target: wrap.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
  };
  wrap.on('pointerup', rel);
  wrap.on('pointerupoutside', rel);
  wrap.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
    e.stopPropagation();
    AudioManager.play('ui_click');
    opts.onTap();
  });
  return wrap;
}

class BusinessBattleModalClass extends PIXI.Container {
  private readonly _dim = new PIXI.Graphics();
  private readonly _card = new PIXI.Container();
  private _resolve: ((ok: boolean) => void) | null = null;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 160;
    this._dim.eventMode = 'static';
    this._card.eventMode = 'static';
    this.addChild(this._dim, this._card);
    OverlayManager.container.addChild(this);
  }

  /** 主线章节恶人商战对决（已通关则直接放行） */
  showBattle(ch: ChapterDef): Promise<boolean> {
    if (!ch.rival || GameState.save.clearedBattles.includes(ch.id)) return Promise.resolve(true);
    const enc = CHAPTER_BATTLES.get(ch.id);
    if (!enc) {
      GameState.clearChapterBattle(ch.id);
      return Promise.resolve(true);
    }
    return this._runEncounter(enc, '▶ 进入本章逆袭剧情', () => {
      const roses = GameState.clearChapterBattle(ch.id);
      return `✦ 完胜！玫瑰 +${roses}${enc.insiderReward > 0 ? ` · 内幕券 +${enc.insiderReward}` : ''}`;
    });
  }

  /** 产业大地图 6 大城区「商圈冠名竞标战」 */
  showAreaCrown(areaId: AreaId): Promise<boolean> {
    const save = GameState.save;
    const curTier = save.areaCrownLevels?.[areaId] ?? 0;
    if (curTier >= 3) {
      ToastManager.show('本商圈三阶女皇冠名权已全部拿下！');
      return Promise.resolve(false);
    }
    const area = AREAS.find((a) => a.id === areaId);
    if (!area || save.netWorth < area.unlockNetWorth) return Promise.resolve(false);

    const enc = getAreaCrownEncounter(areaId, area.name, (curTier + 1) as 1 | 2 | 3);
    return this._runEncounter(enc, '✦ 收下商圈冠名权', () => {
      const res = GameState.winAreaCrown(areaId);
      if (!res) return '✦ 商战完胜！';
      return `✦ 夺得「${area.name}」${res.newTier}阶冠名！+¥${formatMoney(res.cash)} · 玫瑰+${res.roses}`;
    });
  }

  private _runEncounter(
    enc: BattleEncounterDef,
    finishBtnLabel: string,
    onWinGrant: () => string,
  ): Promise<boolean> {
    this._closeCurrent(false);
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');

    gameTexture(BATTLE_ASSETS.stageBg);
    gameTexture(BATTLE_ASSETS.vsBadge);
    gameTexture(rivalPortraitFor(enc));

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._dim.clear().beginFill(0x2E2018, 0.58).drawRect(0, 0, W, H).endFill();

    let roundIdx = 0;
    let rivalHp = 100;
    let auraCount = 0;
    let moraleBoost = false;
    let animating = false;
    let battleWon = false;
    let rewardBannerStr = '';

    let rivalWrapRef: PIXI.Container | null = null;
    let fxOverlayRef: PIXI.Container | null = null;

    const render = (): void => {
      for (const c of this._card.removeChildren()) c.destroy({ children: true });
      rivalWrapRef = null;
      fxOverlayRef = null;

      const cw = 692;
      const chH = 918;
      this._card.position.set(W / 2, H / 2 + 10);

      // 1. 统一回归整套游戏的暖白瓷鎏金高定外壳（视觉温和高级，绝不抢戏）
      const panel = makeOrnatePanel(cw, chH);
      panel.position.set(-cw / 2, -chH / 2);
      const ribbon = makeRibbonHeader(enc.title, 540);
      ribbon.position.set(0, -chH / 2 + 12);
      this._card.addChild(panel, ribbon);

      // 右上角圆润白瓷鎏金关闭钮
      const closeBtn = new PIXI.Container();
      closeBtn.position.set(cw / 2 - 40, -chH / 2 + 40);
      const closeBg = drawCreamCard(new PIXI.Graphics(), -22, -22, 44, 44, 22, {
        fill: 0xFFFDF8, borderColor: 0xDFB870,
      });
      const closeTxt = makeText('×', 28, COLORS.inkSoft, true);
      closeTxt.anchor.set(0.5);
      closeTxt.position.set(0, -2);
      closeBtn.addChild(closeBg, closeTxt);
      closeBtn.eventMode = 'static';
      closeBtn.cursor = 'pointer';
      closeBtn.on('pointertap', () => {
        AudioManager.play('ui_close');
        this._closeCurrent(battleWon);
      });
      this._card.addChild(closeBtn);

      // 2. 全幅电影分屏对峙舞台（636 × 316）—— 全屏视觉 C 位核心
      const stageW = cw - 56;
      const stageH = 316;
      const stageX = -stageW / 2;
      const stageY = -chH / 2 + 88;

      const stageMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF)
        .drawRoundedRect(stageX, stageY, stageW, stageH, 22)
        .endFill();
      const stageWrap = new PIXI.Container();
      stageWrap.mask = stageMask;

      const bgSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      const applyBg = (): void => {
        if (bgSp.destroyed) return;
        const tex = gameTexture(BATTLE_ASSETS.stageBg);
        if (!isTextureReady(tex)) return;
        bgSp.texture = tex;
        const fit = fitCover(tex.width, tex.height, stageW, stageH);
        applyFit(bgSp, fit);
        bgSp.x += stageX;
        bgSp.y += stageY;
      };
      if (isTextureReady(gameTexture(BATTLE_ASSETS.stageBg))) applyBg();
      else whenTextureReady(BATTLE_ASSETS.stageBg, applyBg);
      stageWrap.addChild(bgSp);

      // 左侧：苏晚全清原画半身特写
      const suwanFig = new PIXI.Sprite();
      suwanFig.anchor.set(0.5, 0.04);
      suwanFig.position.set(stageX + stageW * 0.24, stageY + 6);
      showFigure(suwanFig, outfitFigurePath(GameState.save.outfit), 330, 660, undefined, 'height');
      stageWrap.addChild(suwanFig);

      // 右侧：韩漫反派肖像（受击震动容器）
      const rivalWrap = new PIXI.Container();
      rivalWrap.position.set(stageX + stageW * 0.77, stageY + 132);
      rivalWrapRef = rivalWrap;

      const rivalPortSize = 226;
      const rMask = new PIXI.Graphics()
        .beginFill(0xFFFFFF)
        .drawRoundedRect(-rivalPortSize / 2, -rivalPortSize / 2, rivalPortSize, rivalPortSize, 20)
        .endFill();
      const rivalSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      const rivalPath = rivalPortraitFor(enc);
      const applyRival = (): void => {
        if (rivalSp.destroyed) return;
        const tex = gameTexture(rivalPath);
        if (!isTextureReady(tex)) return;
        rivalSp.texture = tex;
        const sc = Math.max(rivalPortSize / tex.width, rivalPortSize / tex.height);
        rivalSp.scale.set(sc);
        rivalSp.anchor.set(0.5);
        rivalSp.position.set(0, 0);
      };
      if (isTextureReady(gameTexture(rivalPath))) applyRival();
      else whenTextureReady(rivalPath, applyRival);
      rivalSp.mask = rMask;
      if (battleWon) rivalSp.alpha = 0.42;

      const rBorder = new PIXI.Graphics()
        .lineStyle(2.8, battleWon ? 0x9C9289 : 0xF5756B, 0.95)
        .drawRoundedRect(-rivalPortSize / 2, -rivalPortSize / 2, rivalPortSize, rivalPortSize, 20);
      rivalWrap.addChild(rMask, rivalSp, rBorder);
      stageWrap.addChild(rivalWrap);

      // 舞台底部深暖渐隐衬条
      const stageShade = new PIXI.Graphics()
        .beginFill(0x21131C, 0.72)
        .drawRect(stageX, stageY + stageH - 70, stageW, 70)
        .endFill();
      stageWrap.addChild(stageShade);

      // 左名牌：苏晚
      const swTag = createNineSlice2x(
        { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        136, 34, true,
      );
      swTag.position.set(stageX + 90, stageY + stageH - 35);
      const swTxt = makeText('苏晚', 19, 0x52280B, true);
      swTxt.anchor.set(0.5);
      swTxt.position.set(stageX + 90, stageY + stageH - 35);
      stageWrap.addChild(swTag, swTxt);

      // 右侧名牌 + 嚣张气焰血条
      const hpX = stageX + stageW * 0.47;
      const hpW = stageW * 0.50;
      const rNameTxt = makeDisplayText(`${enc.rivalName} · ${enc.rivalTitle}`, 17, 0xFFE5D2, 0x260A14, 2.8);
      rNameTxt.anchor.set(0, 0.5);
      rNameTxt.position.set(hpX, stageY + stageH - 51);
      if (rNameTxt.width > hpW) rNameTxt.scale.set(hpW / rNameTxt.width);
      stageWrap.addChild(rNameTxt);

      const hpTrack = new PIXI.Graphics()
        .lineStyle(1.6, 0xF5CBA7, 0.88)
        .beginFill(0x36141E, 0.92)
        .drawRoundedRect(hpX, stageY + stageH - 33, hpW, 23, 11.5)
        .endFill();
      const fillW = Math.max(0, Math.round((hpW - 4) * (rivalHp / 100)));
      const hpFill = new PIXI.Graphics();
      if (fillW > 2) {
        hpFill
          .beginFill(rivalHp > 35 ? 0xE2524C : 0xF09336, 1)
          .drawRoundedRect(hpX + 2, stageY + stageH - 31, fillW, 19, 9.5)
          .endFill()
          .beginFill(0xFFFFFF, 0.28)
          .drawRoundedRect(hpX + 6, stageY + stageH - 29, Math.max(0, fillW - 8), 6, 3)
          .endFill();
      }
      const hpVal = makeDisplayText(`嚣张气焰 ${rivalHp}%`, 15, 0xFFFFFF, 0x4A0C14, 2.8);
      hpVal.anchor.set(0.5);
      hpVal.position.set(hpX + hpW / 2, stageY + stageH - 21.5);
      stageWrap.addChild(hpTrack, hpFill, hpVal);

      // 中央飞翼 VS 徽章 + 回合签
      const vsCrest = makeStickerSprite(BATTLE_ASSETS.vsBadge, 102, 102, true);
      vsCrest.position.set(0, stageY + 118);
      const vsTxt = makeDisplayText('VS', 25, 0xFFF9D6, 0x6E1212, 4.8);
      vsTxt.anchor.set(0.5);
      vsTxt.position.set(0, stageY + 118);
      stageWrap.addChild(vsCrest, vsTxt);

      if (!battleWon && roundIdx < 3) {
        const rdPill = new PIXI.Graphics()
          .lineStyle(1.5, 0xF3D082, 0.96)
          .beginFill(0x3B2014, 0.90)
          .drawRoundedRect(-54, stageY + 176, 108, 27, 13.5)
          .endFill();
        const rdTxt = makeDisplayText(`第 ${roundIdx + 1}/3 回合`, 15, 0xFFF2C2, 0x261006, 2.4);
        rdTxt.anchor.set(0.5);
        rdTxt.position.set(0, stageY + 189.5);
        stageWrap.addChild(rdPill, rdTxt);
      }

      const stageBorder = new PIXI.Graphics()
        .lineStyle(2.4, 0xDFB870, 0.98)
        .drawRoundedRect(stageX, stageY, stageW, stageH, 22);

      const fxOverlay = new PIXI.Container();
      fxOverlayRef = fxOverlay;
      this._card.addChild(stageMask, stageWrap, stageBorder, fxOverlay);

      // 3. 胜利 / 惜败 / 回合对决下半区
      const belowStageY = stageY + stageH + 14;
      if (battleWon) {
        this._renderVictoryView(cw, chH, belowStageY, enc, rewardBannerStr, finishBtnLabel);
        return;
      }

      if (roundIdx >= 3 && rivalHp > 0) {
        this._renderRetryView(cw, chH, belowStageY, rivalHp, () => {
          roundIdx = 0;
          rivalHp = 100;
          auraCount = 0;
          render();
        }, () => {
          const boostCost = Math.max(200, Math.floor(GameState.save.money * 0.08));
          if (GameState.save.money >= boostCost) GameState.save.money -= boostCost;
          moraleBoost = true;
          roundIdx = 0;
          rivalHp = 100;
          auraCount = 1;
          AudioManager.play('upgrade');
          ToastManager.show('✦ 公关预算加码就位 · 全底牌威力 +55%！', 'success');
          render();
        });
        return;
      }

      // 4. 单句反派挑衅台词气泡（清爽象牙金条，彻底砍掉冗余长段文字）
      const curMove = enc.moves[Math.min(2, roundIdx)];
      const suitInfo = SUIT_META[curMove.suit];

      const quoteH = 68;
      const quoteSkin = createNineSlice2x(
        { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
        stageW, quoteH, true,
      );
      quoteSkin.position.set(0, belowStageY + quoteH / 2);

      const moveIcon = makeStickerSprite(BATTLE_ASSETS.suitIcons[curMove.suit], 46, 46, true);
      moveIcon.position.set(stageX + 46, belowStageY + quoteH / 2);

      const suitChip = new PIXI.Graphics()
        .beginFill(suitInfo.color, 1)
        .drawRoundedRect(stageX + 76, belowStageY + quoteH / 2 - 14, 70, 28, 14)
        .endFill();
      const suitChipTxt = makeText(`${suitInfo.short}招`, 16, 0xFFFFFF, true);
      suitChipTxt.anchor.set(0.5);
      suitChipTxt.position.set(stageX + 111, belowStageY + quoteH / 2);

      const tauntTxt = makeText(curMove.taunt, 19, COLORS.ink, true);
      tauntTxt.style.wordWrap = true;
      tauntTxt.style.wordWrapWidth = stageW - 178;
      tauntTxt.style.breakWords = true;
      tauntTxt.style.lineHeight = 24;
      tauntTxt.anchor.set(0, 0.5);
      tauntTxt.position.set(stageX + 158, belowStageY + quoteH / 2);
      this._card.addChild(quoteSkin, moveIcon, suitChip, suitChipTxt, tauntTxt);

      // 5. 清爽暖金女王绝杀槽（满 2 星亮起流光金一键掀桌按钮）
      const auraY = belowStageY + quoteH + 14;
      let cardsTopY = auraY + 46;
      if (auraCount >= 2) {
        const ultBtn = makePaintedBtn({
          width: stageW - 60,
          height: 56,
          label: '✦ 女王气场满 · 一键掀桌绝杀！',
          gold: true,
          fontSize: 22,
          onTap: () => {
            if (animating) return;
            animating = true;
            Platform.vibrateShort('medium');
            AudioManager.play('level_up');
            rivalHp = 0;
            battleWon = true;
            rewardBannerStr = onWinGrant();
            ToastManager.show(rewardBannerStr, 'success');
            animating = false;
            render();
          },
        });
        ultBtn.position.set(0, auraY + 28);
        this._card.addChild(ultBtn);
        cardsTopY = auraY + 72;
      } else {
        const auraRow = new PIXI.Container();
        auraRow.position.set(0, auraY + 16);
        const aLbl = makeText('女王绝杀槽', 17, COLORS.goldDeep, true);
        aLbl.anchor.set(1, 0.5);
        aLbl.position.set(-46, 0);
        auraRow.addChild(aLbl);
        for (let i = 0; i < 2; i++) {
          const lit = i < auraCount;
          const orb = new PIXI.Graphics()
            .lineStyle(1.8, lit ? 0xD48A18 : 0xDFC398, 1)
            .beginFill(lit ? 0xFFB800 : 0xF5EAD8, 1)
            .drawCircle(-18 + i * 36, 0, 12.5)
            .endFill();
          const st = makeText(lit ? '★' : '☆', 16, lit ? 0xFFFFFF : 0xB89B74, true);
          st.anchor.set(0.5);
          st.position.set(-18 + i * 36, -1);
          auraRow.addChild(orb, st);
        }
        const aHint = makeText('克制出牌 +1', 15, COLORS.inkSoft, true);
        aHint.anchor.set(0, 0.5);
        aHint.position.set(40, 0);
        auraRow.addChild(aHint);
        this._card.addChild(auraRow);
        cardsTopY = auraY + 46;
      }

      // 6. 底部 3 张清爽轻奢丝缎底牌（完全融入整套游戏暖白瓷鎏金风，绝不复杂抢镜）
      TutorialManager.registerTarget('battle.counter_card', null);
      const hand = buildBattleHand(GameState.save, enc, moraleBoost);
      const cardGap = 14;
      const cardW = Math.floor((stageW - cardGap * 2) / 3);
      const cardH = Math.min(312, chH / 2 - cardsTopY - 26);

      hand.forEach((card, idx) => {
        const isCounterCard = evaluateSuitRelation(card.suit, curMove.suit) === 'counter';
        const node = this._buildHandCard(card, curMove.suit, enc.recommendedPower, cardW, cardH, () => {
          if (animating) return;
          animating = true;
          TutorialManager.notifyBattleCardPlayed();
          const res = resolveCardClash(card, curMove, enc.recommendedPower);
          const isCrit = res.relation === 'counter';

          if (isCrit) {
            auraCount = Math.min(2, auraCount + 1);
            Platform.vibrateShort('medium');
            AudioManager.play('level_up');
          } else {
            Platform.vibrateShort('light');
            AudioManager.play('coin_tap');
          }

          TweenManager.to({ target: node, props: { y: node.y - 22 }, duration: 0.14, ease: Ease.easeOutQuad });
          if (rivalWrapRef) {
            const origX = rivalWrapRef.x;
            TweenManager.to({
              target: rivalWrapRef,
              props: { x: origX + 12 },
              duration: 0.06,
              onComplete: () => {
                if (!rivalWrapRef || rivalWrapRef.destroyed) return;
                TweenManager.to({ target: rivalWrapRef, props: { x: origX - 10 }, duration: 0.06 });
              },
            });
          }
          if (fxOverlayRef) {
            const pop = makeDisplayText(
              isCrit ? `✦ 破防暴击 -${res.damagePct}%!` : `交锋 -${res.damagePct}%`,
              isCrit ? 32 : 24,
              isCrit ? 0xFFF275 : 0xFFFFFF,
              isCrit ? 0x8F1010 : 0x3D1F0D,
              4.8,
            );
            pop.anchor.set(0.5);
            pop.position.set(stageX + stageW * 0.76, stageY + 128);
            pop.scale.set(0.5);
            fxOverlayRef.addChild(pop);
            TweenManager.to({ target: pop.scale, props: { x: 1.06, y: 1.06 }, duration: 0.18, ease: Ease.easeOutBack });
            TweenManager.to({ target: pop, props: { y: pop.y - 40, alpha: 0 }, duration: 0.36 });
          }

          rivalHp = Math.max(0, rivalHp - res.damagePct);
          roundIdx += 1;
          if (rivalHp <= 0) {
            battleWon = true;
            rewardBannerStr = onWinGrant();
            AudioManager.play('chapter_unlock');
            ToastManager.show(rewardBannerStr, 'success');
          }

          setTimeout(() => {
            animating = false;
            if (this.visible) render();
          }, 340);
        });
        const cx = stageX + idx * (cardW + cardGap) + cardW / 2;
        node.position.set(cx, cardsTopY + cardH / 2);
        this._card.addChild(node);
        if (isCounterCard) {
          TutorialManager.registerTarget('battle.counter_card', node);
        }
      });
    };

    render();
    TutorialManager.notifyBattleOpened();
    this.alpha = 0;
    this._card.scale.set(0.92);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18 });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });

    return new Promise((resolve) => { this._resolve = resolve; });
  }

  /** 清爽现代轻奢丝缎底牌（克制卡柔光高亮+流光金破防钮，非克制卡温润雅致绝不抢戏） */
  private _buildHandCard(
    card: PlayerBattleCard,
    enemySuit: BattleSuit,
    recPower: number,
    w: number,
    h: number,
    onPlay: () => void,
  ): PIXI.Container {
    const wrap = new PIXI.Container();
    const meta = SUIT_META[card.suit];
    const rel = evaluateSuitRelation(card.suit, enemySuit);
    const isCounter = rel === 'counter';
    const preview = resolveCardClash(card, { suit: enemySuit, title: '', taunt: '' }, recPower);

    // 仅克制底牌叠加一层极柔和的暖粉金光晕，视觉焦点一眼锁定
    if (isCounter) {
      const glow = new PIXI.Graphics()
        .beginFill(0xFFD99E, 0.42)
        .drawRoundedRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 24)
        .endFill();
      wrap.addChild(glow);
    }

    // 与全游戏一脉相承的暖白瓷双金线高定丝缎底卡（干净通透，彻底告别繁复花纹抢镜）
    const plaque = makeCouturePlaque(w, h, isCounter, true);
    wrap.addChild(plaque);

    // 克制 2× 顶部雅致翡翠小签
    if (isCounter) {
      const badge = new PIXI.Graphics()
        .lineStyle(2.0, 0xFFFDF8, 1)
        .beginFill(COLORS.mint, 1)
        .drawRoundedRect(-54, -h / 2 - 14, 108, 26, 13)
        .endFill();
      const bTxt = makeText('✦ 2× 克制', 14, 0xFFFFFF, true);
      bTxt.anchor.set(0.5);
      bTxt.position.set(0, -h / 2 - 1);
      wrap.addChild(badge, bTxt);
    }

    // 柔和系别色标（克制小胶囊，清爽现代）
    const suitChip = new PIXI.Graphics()
      .beginFill(meta.softBg, 1)
      .lineStyle(1.2, meta.color, 0.55)
      .drawRoundedRect(-56, -h / 2 + 20, 112, 26, 13)
      .endFill();
    const suitTxt = makeText(meta.name, 14, meta.color, true);
    suitTxt.anchor.set(0.5);
    suitTxt.position.set(0, -h / 2 + 33);
    wrap.addChild(suitChip, suitTxt);

    // 高光 3D 系别图标
    const ico = makeStickerSprite(BATTLE_ASSETS.suitIcons[card.suit], 72, 72, true);
    ico.position.set(0, -h / 2 + 94);
    wrap.addChild(ico);

    // 精炼底牌名
    const title = makeText(card.title, 18, COLORS.ink, true);
    title.style.align = 'center';
    title.style.wordWrap = true;
    title.style.wordWrapWidth = w - 26;
    title.style.breakWords = true;
    title.style.lineHeight = 23;
    title.anchor.set(0.5, 0);
    title.position.set(0, -h / 2 + 138);
    wrap.addChild(title);

    // 气焰削减数字
    const dmgCol = isCounter ? COLORS.mint : rel === 'weak' ? COLORS.inkMuted : COLORS.goldDeep;
    const dmgTxt = makeNumText(`气焰 -${preview.damagePct}%`, 20, dmgCol);
    dmgTxt.anchor.set(0.5);
    dmgTxt.position.set(0, h / 2 - 74);
    wrap.addChild(dmgTxt);

    // 底部彩绘操作按钮：克制卡用皇家金「亮牌破防!」，常规卡用雅致象牙金「出牌交锋」
    const playW = w - 28;
    const playH = 40;
    const playSkin = createNineSlice2x(
      isCounter
        ? { path: UI_SLICES.v16BtnCtaGold, pad2x: 0, left2x: 56, top2x: 36, right2x: 56, bottom2x: 36 }
        : { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
      playW, playH, true,
    );
    playSkin.position.set(0, h / 2 - 34);
    const playTxt = isCounter
      ? makeDisplayText('亮牌破防!', 17, 0xFFFFFF, 0x6B2E00, 3.2)
      : makeText('出牌交锋', 16, 0x5B3516, true);
    playTxt.anchor.set(0.5);
    playTxt.position.set(0, h / 2 - 35);
    wrap.addChild(playSkin, playTxt);

    wrap.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerdown', () => wrap.scale.set(0.95));
    const restore = (): void => { wrap.scale.set(1); };
    wrap.on('pointerup', restore);
    wrap.on('pointerupoutside', restore);
    wrap.on('pointertap', onPlay);
    return wrap;
  }

  private _renderVictoryView(
    cw: number,
    chH: number,
    startY: number,
    enc: BattleEncounterDef,
    rewardStr: string,
    finishBtnLabel: string,
  ): void {
    const boxW = cw - 56;
    const boxH = 310;
    const plaque = makeCouturePlaque(boxW, boxH, true, false);
    plaque.position.set(-boxW / 2, startY + 6);
    this._card.addChild(plaque);

    const stampBg = createNineSlice2x(
      { path: UI_SLICES.v16PillIvoryGold, pad2x: 0, left2x: 68, top2x: 24, right2x: 68, bottom2x: 24 },
      420, 52, true,
    );
    stampBg.position.set(0, startY + 54);
    const trophy = makeStickerSprite(ICONS.trophy, 38, 38, true);
    trophy.position.set(-158, startY + 54);
    const stampTxt = makeText('商战完胜 · 气焰彻底粉碎！', 22, COLORS.roseDeep, true);
    stampTxt.anchor.set(0.5);
    stampTxt.position.set(14, startY + 54);
    this._card.addChild(stampBg, trophy, stampTxt);

    const quote = makeText(`“${enc.slapQuote}”`, 23, COLORS.ink, true);
    quote.style.align = 'center';
    quote.style.wordWrap = true;
    quote.style.wordWrapWidth = boxW - 64;
    quote.style.breakWords = true;
    quote.style.lineHeight = 34;
    quote.anchor.set(0.5, 0);
    quote.position.set(0, startY + 108);
    this._card.addChild(quote);

    const rewTxt = makeText(rewardStr, 20, COLORS.goldDeep, true);
    rewTxt.anchor.set(0.5);
    rewTxt.position.set(0, startY + 258);
    if (rewTxt.width > boxW - 60) rewTxt.scale.set((boxW - 60) / rewTxt.width);
    this._card.addChild(rewTxt);

    const nextBtn = makePaintedBtn({
      width: 440,
      height: 78,
      label: finishBtnLabel,
      gold: true,
      fontSize: 24,
      onTap: () => this._closeCurrent(true),
    });
    nextBtn.position.set(0, chH / 2 - 66);
    this._card.addChild(nextBtn);
  }

  private _renderRetryView(
    cw: number,
    chH: number,
    startY: number,
    leftHp: number,
    onFreeRetry: () => void,
    onBoostRetry: () => void,
  ): void {
    const boxW = cw - 56;
    const plaque = makeCouturePlaque(boxW, 186, false, false);
    plaque.position.set(-boxW / 2, startY + 12);
    const head = makeText(`对手尚余 ${leftHp}% 残余气焰！`, 25, COLORS.roseDeep, true);
    head.anchor.set(0.5);
    head.position.set(0, startY + 72);
    const tip = makeText('认准带【✦ 2× 克制】绿标的底牌出击，两回合即可破防完胜！', 18, COLORS.inkSoft, true);
    tip.anchor.set(0.5);
    tip.position.set(0, startY + 132);
    if (tip.width > boxW - 44) tip.scale.set((boxW - 44) / tip.width);
    this._card.addChild(plaque, head, tip);

    const boostCost = Math.max(200, Math.floor(GameState.save.money * 0.08));
    const boostBtn = makePaintedBtn({
      width: boxW - 40,
      height: 76,
      label: '✦ 公关加码再战（威力 +55%）',
      sub: GameState.save.money >= boostCost ? `消耗公关预算 ¥${formatMoney(boostCost)}` : '免费激励助威开启',
      gold: true,
      fontSize: 22,
      onTap: onBoostRetry,
    });
    boostBtn.position.set(0, chH / 2 - 156);

    const freeBtn = makePaintedBtn({
      width: boxW - 40,
      height: 68,
      label: '免费重整出牌再战',
      gold: false,
      fontSize: 21,
      onTap: onFreeRetry,
    });
    freeBtn.position.set(0, chH / 2 - 66);

    this._card.addChild(boostBtn, freeBtn);
  }

  /** 播放章节结尾的高潮二选一爽点抉择（暖白瓷鎏金高定统一风格） */
  showClimax(chapterId: number): Promise<boolean> {
    const def = CHAPTER_CLIMAXES.get(chapterId);
    if (!def || GameState.save.claimedClimaxes.includes(chapterId)) return Promise.resolve(false);
    this._closeCurrent(false);
    this.visible = true;
    OverlayManager.bringToFront();
    AudioManager.play('item_reveal');

    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._dim.clear().beginFill(0x2E2018, 0.56).drawRect(0, 0, W, H).endFill();
    for (const c of this._card.removeChildren()) c.destroy({ children: true });

    const cw = 656;
    const chH = 560;
    this._card.position.set(W / 2, H / 2 + 12);

    const panel = makeOrnatePanel(cw, chH);
    panel.position.set(-cw / 2, -chH / 2);
    const ribbon = makeRibbonHeader('女主高光战略抉择', 520);
    ribbon.position.set(0, -chH / 2 + 12);

    const prompt = makeText(def.prompt, 22, COLORS.ink, true);
    prompt.style.wordWrap = true;
    prompt.style.wordWrapWidth = cw - 88;
    prompt.style.breakWords = true;
    prompt.style.lineHeight = 34;
    prompt.style.align = 'center';
    prompt.anchor.set(0.5, 0);
    prompt.position.set(0, -chH / 2 + 98);
    this._card.addChild(panel, ribbon, prompt);

    const formatSub = (c: { roses: number; inspiration: number; insiderTokens: number }): string => {
      const parts = [`玫瑰+${c.roses}`, `灵感+${c.inspiration}`];
      if (c.insiderTokens > 0) parts.push(`内幕券+${c.insiderTokens}`);
      return parts.join(' · ');
    };

    const pick = (which: 'A' | 'B'): void => {
      const chosen = which === 'A' ? def.choiceA : def.choiceB;
      GameState.claimChapterClimax(chapterId, which);
      AudioManager.play('bond_up');
      ToastManager.show(`${chosen.reply}（玫瑰+${chosen.roses} · 灵感+${chosen.inspiration}）`, 'success');
      this._closeCurrent(true);
    };

    const btnA = makePaintedBtn({
      width: cw - 76,
      height: 84,
      label: def.choiceA.label,
      sub: formatSub(def.choiceA),
      gold: true,
      fontSize: 21,
      onTap: () => pick('A'),
    });
    btnA.position.set(0, chH / 2 - 180);

    const btnB = makePaintedBtn({
      width: cw - 76,
      height: 84,
      label: def.choiceB.label,
      sub: formatSub(def.choiceB),
      gold: false,
      fontSize: 21,
      onTap: () => pick('B'),
    });
    btnB.position.set(0, chH / 2 - 78);

    this._card.addChild(btnA, btnB);
    this.alpha = 0;
    this._card.scale.set(0.92);
    TweenManager.to({ target: this, props: { alpha: 1 }, duration: 0.18 });
    TweenManager.to({ target: this._card.scale, props: { x: 1, y: 1 }, duration: 0.24, ease: Ease.easeOutBack });

    return new Promise((resolve) => { this._resolve = resolve; });
  }

  private _closeCurrent(ok: boolean): void {
    const resolve = this._resolve;
    this._resolve = null;
    this.visible = false;
    if (resolve) resolve(ok);
  }
}

export const BusinessBattleModal = new BusinessBattleModalClass();
