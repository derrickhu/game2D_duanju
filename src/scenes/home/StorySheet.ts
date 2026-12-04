/**
 * 逆袭剧场（`StorySheet` · 曜石绯金电影院 × 章节专属韩漫剧照海报票卡重构版）：
 * - 全幅深曜石绯红影院穹顶背景（`scene_story_bg.jpg`）+ 暗夜香槟金顶栏，彻底告别惨白灰底；
 * - 每一章升级为「左侧韩漫剧照竖幅海报 + 右侧高对比象牙剧名、宿敌玫瑰赏金、丝缎分幕胶囊与 v16 立体迎战/阅读主钮」；
 * - 远期未解锁章节维持深丝绒鎏金封印防剧透，仅紧邻下一章展示身价进度条。
 */
import * as PIXI from 'pixi.js';
import { CHAPTER_POSTERS, ICONS, PAGE_LUXURY_ASSETS, UI_SLICES } from '@/data/art';
import { BALANCE } from '@/data/balance';
import { CHAPTERS, type ChapterDef } from '@/data/story';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { ToastManager } from '@/core/ToastManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { GameState } from '@/managers/GameState';
import { playChapterFlow, playStory } from '@/services/StoryService';
import { formatMoney } from '@/sim/format';
import { canPrestigeSeason } from '@/sim/unlocks';
import { showDialog } from '@/ui/Dialog';
import { drawDiamondStar } from '@/ui/EditorialIcons';
import { PAGE_PAD, Page } from '@/ui/Page';
import { ProgressBar } from '@/ui/ProgressBar';
import { ScrollView } from '@/ui/ScrollView';
import {
  createNineSlice2x,
  makeDisplayText,
  makeStickerSprite,
  makeText,
} from '@/ui/theme';
import {
  applyFit,
  fitCover,
  gameTexture,
  isTextureReady,
  watchTextures,
  whenTextureReady,
} from '@/utils/assets';

const CARD_H = 204;
const GAP = 16;
const POSTER_W = 142;
const EP_W = 74;
const EP_H = 42;

export class StorySheet extends Page {
  private readonly _bgLayer = new PIXI.Container();
  private readonly _seasonRibbon = new PIXI.Container();
  private readonly _scroll = new ScrollView();
  private _jumpOnLayout = false;

  constructor() {
    super('逆袭剧场');
    this.hideDefaultBg = true;
    this.body.addChild(this._bgLayer, this._seasonRibbon, this._scroll);
  }

  protected override onOpen(): void {
    this._jumpOnLayout = true;
    this.setDarkTheme(true);
    watchTextures(
      [
        PAGE_LUXURY_ASSETS.storyBg,
        UI_SLICES.v16BtnCtaAmber,
        UI_SLICES.v16BtnCtaGold,
        ...CHAPTER_POSTERS,
      ],
      () => { if (this.isOpen) this.rebuild(); },
    );
  }

  protected layoutBody(top: number, bottom: number): void {
    const W = Game.logicWidth;
    const H = Game.logicHeight;
    this._layoutBackdrop(W, H);

    const save = GameState.save;
    const w = W - PAGE_PAD * 2;
    this._buildSeasonRibbon(top, w);

    const scrollTop = top + 62;
    for (const c of this._scroll.content.removeChildren()) c.destroy({ children: true });
    this._scroll.position.set(0, scrollTop);
    this._scroll.setViewport(W, bottom - scrollTop);

    let latest = 0;
    let firstFresh = -1;
    let nextLockedShown = false;

    CHAPTERS.forEach((ch, i) => {
      const open = save.netWorth >= ch.unlockNetWorth;
      if (open) latest = i;
      if (firstFresh < 0 && open && ch.videos.some((v) => !save.watched.includes(v))) firstFresh = i;
      const showProgress = !open && !nextLockedShown;
      if (!open) nextLockedShown = true;
      const card = this._card(ch, w, open, showProgress);
      card.position.set(PAGE_PAD, 4 + i * (CARD_H + GAP));
      this._scroll.content.addChild(card);
    });

    const prestigeY = 4 + CHAPTERS.length * (CARD_H + GAP) + 6;
    const prestigeCard = this._buildPrestigeCard(w);
    prestigeCard.position.set(PAGE_PAD, prestigeY);
    this._scroll.content.addChild(prestigeCard);

    this._scroll.setContentHeight(prestigeY + 214);
    if (this._jumpOnLayout) {
      this._jumpOnLayout = false;
      const focus = firstFresh >= 0 ? firstFresh : latest;
      this._scroll.scrollTo(Math.max(0, focus * (CARD_H + GAP) - 10));
    }
  }

  private _layoutBackdrop(W: number, H: number): void {
    for (const c of this._bgLayer.removeChildren()) c.destroy({ children: true });
    this._bgLayer.addChild(new PIXI.Graphics().beginFill(0x180D14, 1).drawRect(0, 0, W, H).endFill());
    const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const apply = (): void => {
      if (sp.destroyed) return;
      const tex = gameTexture(PAGE_LUXURY_ASSETS.storyBg);
      if (!isTextureReady(tex)) return;
      sp.texture = tex;
      applyFit(sp, fitCover(tex.width, tex.height, W, H));
    };
    if (isTextureReady(gameTexture(PAGE_LUXURY_ASSETS.storyBg))) apply();
    else whenTextureReady(PAGE_LUXURY_ASSETS.storyBg, apply);
    this._bgLayer.addChild(sp);
  }

  private _buildSeasonRibbon(top: number, w: number): void {
    for (const c of this._seasonRibbon.removeChildren()) c.destroy({ children: true });
    const save = GameState.save;
    const opened = CHAPTERS.filter((c) => save.netWorth >= c.unlockNetWorth).length;
    const cleared = CHAPTERS.filter((c) => save.netWorth >= c.unlockNetWorth && (!c.rival || save.clearedBattles.includes(c.id))).length;
    const season = save.season ?? 1;
    const h = 48;

    const bar = new PIXI.Container();
    bar.position.set(PAGE_PAD, top + 2);
    bar.addChild(
      new PIXI.Graphics()
        .lineStyle(1.4, 0xDFB870, 0.72)
        .beginFill(0x2B1320, 0.88)
        .drawRoundedRect(0, 0, w, h, 24)
        .endFill(),
    );

    const star = new PIXI.Graphics();
    drawDiamondStar(star, 24, h / 2, 5.5, 0xF5D488, 0.96);
    bar.addChild(star);

    const leftTxt = makeText(`第 ${season} 季 · 豪门逆袭主线`, 19, 0xFFE9BA, true);
    leftTxt.anchor.set(0, 0.5);
    leftTxt.position.set(38, h / 2);

    const rightTxt = makeText(`已启幕 ${opened}/${CHAPTERS.length} 章  ·  商战全胜 ${cleared}/${CHAPTERS.length}`, 16, 0xE6C6CF, true);
    rightTxt.anchor.set(1, 0.5);
    rightTxt.position.set(w - 20, h / 2);
    if (rightTxt.width > w - leftTxt.width - 70) {
      rightTxt.scale.set((w - leftTxt.width - 70) / rightTxt.width);
    }

    bar.addChild(leftTxt, rightTxt);
    this._seasonRibbon.addChild(bar);
  }

  private _card(ch: ChapterDef, w: number, open: boolean, showProgress: boolean): PIXI.Container {
    const save = GameState.save;
    const card = new PIXI.Container();
    const seenCount = ch.videos.filter((v) => save.watched.includes(v)).length;
    const fresh = open && seenCount < ch.videos.length;
    const battleDone = !ch.rival || save.clearedBattles.includes(ch.id);
    const activeGlow = open && (fresh || !battleDone);
    const isFarFuture = !open && !showProgress;

    // 卡片主体：深曜石绯红丝绒 + 2D 香槟双金线
    const bg = new PIXI.Graphics()
      .beginFill(0x0A0308, 0.42)
      .drawRoundedRect(2, 6, w - 4, CARD_H, 22)
      .endFill()
      .lineStyle(activeGlow ? 2.2 : 1.4, activeGlow ? 0xF7C67E : open ? 0xDFB870 : 0x7A5566, activeGlow ? 0.98 : 0.62)
      .beginFill(open ? 0x2B1420 : 0x1E1017, open ? 0.94 : 0.88)
      .drawRoundedRect(0, 0, w, CARD_H, 22)
      .endFill()
      .lineStyle(0.9, 0xF7DFAA, activeGlow ? 0.34 : 0.16)
      .drawRoundedRect(7, 7, w - 14, CARD_H - 14, 16);
    card.addChild(bg);

    // 左侧：章节专属竖幅剧照海报（远期章节深丝绒封印防剧透！）
    const px = 12;
    const py = 12;
    const ph = CARD_H - 24;
    const posterPath = CHAPTER_POSTERS[ch.id] ?? CHAPTER_POSTERS[0];

    const pBase = new PIXI.Graphics().beginFill(0x160910, 1).drawRoundedRect(px, py, POSTER_W, ph, 15).endFill();
    card.addChild(pBase);

    if (!isFarFuture) {
      const pMask = new PIXI.Graphics().beginFill(0xFFFFFF).drawRoundedRect(px, py, POSTER_W, ph, 15).endFill();
      const pSp = new PIXI.Sprite(PIXI.Texture.EMPTY);
      pSp.mask = pMask;
      const fitPoster = (): void => {
        if (pSp.destroyed) return;
        const tex = gameTexture(posterPath);
        if (!isTextureReady(tex)) return;
        pSp.texture = tex;
        const fit = fitCover(tex.width, tex.height, POSTER_W, ph);
        applyFit(pSp, { ...fit, x: px + fit.x, y: py + Math.min(0, fit.y * 0.36) });
      };
      if (isTextureReady(gameTexture(posterPath))) fitPoster();
      else whenTextureReady(posterPath, fitPoster);
      if (!open) pSp.alpha = 0.42;
      card.addChild(pMask, pSp);
    }

    // 海报底部暗角与金色细边框
    if (!open) {
      const dim = new PIXI.Graphics().beginFill(0x12060D, isFarFuture ? 0.52 : 0.38).drawRoundedRect(px, py, POSTER_W, ph, 15).endFill();
      card.addChild(dim);
      const lock = makeStickerSprite(ICONS.lock, 42, 42, true);
      lock.position.set(px + POSTER_W / 2, py + ph / 2 + 6);
      card.addChild(lock);
    }

    const pRim = new PIXI.Graphics()
      .lineStyle(1.4, activeGlow ? 0xFFE29E : 0xDFB870, open ? 0.85 : 0.42)
      .drawRoundedRect(px, py, POSTER_W, ph, 15);
    card.addChild(pRim);

    // 左上角剧集编号微章（序章 / CH.01..08）
    const chLabel = ch.id === 0 ? 'PROLOGUE' : `CH.${String(ch.id).padStart(2, '0')}`;
    const chTxt = makeText(chLabel, 13, 0xFFE8B0, true);
    const chW = Math.max(66, Math.round(chTxt.width + 18));
    const chBg = new PIXI.Graphics()
      .lineStyle(1, 0xDFB870, 0.78)
      .beginFill(0x1A0812, 0.86)
      .drawRoundedRect(px + 8, py + 8, chW, 24, 12)
      .endFill();
    chTxt.anchor.set(0.5);
    chTxt.position.set(px + 8 + chW / 2, py + 20);
    card.addChild(chBg, chTxt);

    // 右侧主体内容区
    const x0 = px + POSTER_W + 18;
    const right = w - 18;
    const availW = right - x0;

    const titleStr = isFarFuture ? `第 ${ch.id} 章 · 神秘剧情` : ch.title;
    const title = makeText(titleStr, 27, open ? 0xFFF7E8 : 0xA88E99, true);
    title.position.set(x0, 18);
    if (title.width > availW - 108) title.scale.set((availW - 108) / title.width);
    card.addChild(title);

    // 右上角状态徽章
    if (open) {
      const isNew = fresh || !battleDone;
      const badgeW = 92;
      const badgeH = 30;
      const bx = right - badgeW;
      const by = 20;
      card.addChild(
        new PIXI.Graphics()
          .lineStyle(1.2, isNew ? 0xFFE4A6 : 0xDFB870, 0.9)
          .beginFill(isNew ? 0xD94B57 : 0x3D1E2E, 0.96)
          .drawRoundedRect(bx, by, badgeW, badgeH, 15)
          .endFill(),
      );
      const statusStr = !battleDone ? '待迎战' : fresh ? (seenCount === 0 ? '新启幕' : '待看完') : '✦ 已通关';
      const tag = makeText(statusStr, 15, isNew ? 0xFFFDF8 : 0xF5D58E, true);
      tag.anchor.set(0.5);
      tag.position.set(bx + badgeW / 2, by + badgeH / 2);
      card.addChild(tag);
    }

    // 宿敌商战赏金条
    if (ch.rival && !isFarFuture) {
      const ry = 60;
      const rivalStr = battleDone
        ? `✦ 已打脸 · ${ch.rival.rivalName}`
        : `⚔ 宿敌 · ${ch.rival.rivalName}`;
      const rivalTxt = makeText(rivalStr, 17, battleDone ? 0xF2D28C : 0xFF9EA6, true);
      rivalTxt.position.set(x0, ry);
      card.addChild(rivalTxt);

      if (!battleDone) {
        const roseIco = makeStickerSprite(ICONS.currencyRose, 24, 24, true);
        roseIco.position.set(x0 + rivalTxt.width + 18, ry + 11);
        const bonusTxt = makeText(`+${ch.rival.roseReward}`, 17, 0xFFE09E, true);
        bonusTxt.position.set(x0 + rivalTxt.width + 32, ry);
        card.addChild(roseIco, bonusTxt);
      }
    } else if (ch.id === 0) {
      const sub = makeText('豪门退婚夜 · 逆袭人生起点', 17, 0xD8BCC7, true);
      sub.position.set(x0, 60);
      card.addChild(sub);
    }

    // 未解锁态：身价门槛 + 玫瑰金进度条
    if (!open) {
      const tip = makeText(`身价达到 ¥${formatMoney(ch.unlockNetWorth)} 解锁本章`, 19, 0xD9C0CA, true);
      tip.position.set(x0, showProgress ? 102 : 114);
      if (tip.width > availW) tip.scale.set(availW / tip.width);
      card.addChild(tip);

      if (showProgress) {
        const bar = new ProgressBar(availW, 14, 0xE66470, 0x3D1E2C, 0.95);
        bar.progress = save.netWorth / Math.max(1, ch.unlockNetWorth);
        bar.position.set(x0, 138);
        const pct = makeText(`当前 ¥${formatMoney(save.netWorth)} / ¥${formatMoney(ch.unlockNetWorth)}`, 15, 0xF5D590, true);
        pct.position.set(x0, 160);
        card.addChild(bar, pct);
      }

      card.eventMode = 'static';
      card.on('pointertap', () => {
        if (this._scroll.dragging) return;
        AudioManager.play('ui_deny');
        ToastManager.show(`身价达到 ¥${formatMoney(ch.unlockNetWorth)} 解锁本章`);
      });
      return card;
    }

    // 已解锁态：4 枚高辨识丝缎分幕胶囊 + 右侧 v16 立体迎战/阅读主钮
    const chipY = CARD_H - 36;
    const isSingle = ch.videos.length === 1;
    ch.videos.forEach((vid, i) => {
      const seen = save.watched.includes(vid);
      const cw = isSingle ? 156 : EP_W;
      const label = isSingle ? (seen ? '✦ 重温序章' : '▶ 阅读序章') : `第${i + 1}幕`;
      const chip = this._episodeChip(label, seen, cw);
      chip.position.set(x0 + cw / 2 + i * (EP_W + 8), chipY);
      chip.on('pointertap', () => {
        if (this._scroll.dragging) return;
        AudioManager.play('ui_click');
        void playStory(vid).then(() => this.rebuild());
      });
      card.addChild(chip);
    });

    if (!isSingle) {
      const ctaW = 166;
      const ctaH = 48;
      const ctaSlice = !battleDone || fresh ? UI_SLICES.v16BtnCtaAmber : UI_SLICES.v16BtnCtaGold;
      const ctaLabel = !battleDone ? '迎战开启' : seenCount === 0 ? '从头阅读' : '阅读本章';
      const ctaStroke = !battleDone || fresh ? 0x6E1B16 : 0x7A4808;
      const cta = this._buildV16Btn(ctaW, ctaH, ctaSlice, ctaLabel, 19, ctaStroke, () => {
        if (this._scroll.dragging) return;
        const from = ch.videos.findIndex((v) => !save.watched.includes(v));
        void playChapterFlow(ch, Math.max(0, from)).then(() => this.rebuild());
      });
      cta.position.set(right - ctaW / 2, chipY);
      card.addChild(cta);
    }

    return card;
  }

  private _episodeChip(label: string, seen: boolean, w: number): PIXI.Container {
    const chip = new PIXI.Container();
    chip.addChild(
      new PIXI.Graphics()
        .lineStyle(1.4, seen ? 0xDFB870 : 0xFFE3A6, seen ? 0.62 : 0.96)
        .beginFill(seen ? 0x3C1C2D : 0xCE4554, seen ? 0.92 : 0.98)
        .drawRoundedRect(-w / 2, -EP_H / 2, w, EP_H, 14)
        .endFill(),
    );
    const text = makeText(label, 16, seen ? 0xF3D9A6 : 0xFFFDF8, true);
    text.anchor.set(0.5);
    text.position.set(0, -0.5);
    chip.addChild(text);

    chip.hitArea = new PIXI.Rectangle(-w / 2, -EP_H / 2, w, EP_H);
    chip.eventMode = 'static';
    chip.cursor = 'pointer';
    chip.on('pointerdown', () => {
      TweenManager.cancelTarget(chip.scale);
      chip.scale.set(0.93);
    });
    const release = (): void => {
      TweenManager.to({ target: chip.scale, props: { x: 1, y: 1 }, duration: 0.16, ease: Ease.easeOutBack });
    };
    chip.on('pointerup', release);
    chip.on('pointerupoutside', release);
    return chip;
  }

  private _buildV16Btn(
    w: number,
    h: number,
    slicePath: string,
    label: string,
    fontSize: number,
    strokeCol: number,
    onTap: () => void,
    sub?: string,
  ): PIXI.Container {
    const wrap = new PIXI.Container();
    wrap.addChild(
      createNineSlice2x(
        { path: slicePath, pad2x: 8, left2x: 80, top2x: 42, right2x: 80, bottom2x: 42 },
        w,
        h,
        true,
      ),
    );
    const txt = makeDisplayText(label, fontSize, 0xFFFDF8, strokeCol, 3.2);
    txt.anchor.set(0.5);
    txt.position.set(0, sub ? -9 : -1);
    if (txt.width > w - 24) txt.scale.set((w - 24) / txt.width);
    wrap.addChild(txt);
    if (sub) {
      const subNode = makeText(sub, 14, 0xFFF2CF, true);
      subNode.anchor.set(0.5);
      subNode.position.set(0, 14);
      wrap.addChild(subNode);
    }
    wrap.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    wrap.eventMode = 'static';
    wrap.cursor = 'pointer';
    wrap.on('pointerdown', () => wrap.scale.set(0.95));
    const up = (): void => { wrap.scale.set(1); };
    wrap.on('pointerup', up);
    wrap.on('pointerupoutside', up);
    wrap.on('pointertap', () => {
      AudioManager.play('ui_click');
      onTap();
    });
    return wrap;
  }

  /** 跨城商业扩张转生卡（黑金皇冠质感） */
  private _buildPrestigeCard(w: number): PIXI.Container {
    const save = GameState.save;
    const ready = canPrestigeSeason(save);
    const nextSeason = (save.season ?? 1) + 1;
    const nextMult = (BALANCE.seasonBaseMult ** (nextSeason - 1)).toFixed(1);
    const ch = 188;
    const c = new PIXI.Container();

    c.addChild(
      new PIXI.Graphics()
        .lineStyle(2.0, ready ? 0xFFE39A : 0xDFB870, ready ? 0.98 : 0.65)
        .beginFill(0x2F1623, 0.95)
        .drawRoundedRect(0, 0, w, ch, 22)
        .endFill()
        .lineStyle(0.9, 0xF7DFAA, 0.28)
        .drawRoundedRect(7, 7, w - 14, ch - 14, 16),
    );

    const crown = makeStickerSprite(ICONS.crown, 52, 52, true);
    crown.position.set(46, 48);

    const head = makeText(`跨城商业扩张 · 第 ${nextSeason} 季（海城篇）`, 24, 0xFFE9B6, true);
    head.position.set(82, 24);
    if (head.width > w - 110) head.scale.set((w - 110) / head.width);

    const desc = makeText(
      `全保留男主羁绊、玫瑰与剧情图鉴，重开产业享永久全局收益 ×${nextMult} 并获赠 15 朵心动玫瑰！`,
      17,
      0xE2C7D0,
      false,
    );
    desc.style.wordWrap = true;
    desc.style.wordWrapWidth = w - 238;
    desc.style.breakWords = true;
    desc.style.lineHeight = 26;
    desc.position.set(28, 78);
    c.addChild(crown, head, desc);

    const triggerPrestige = (): void => {
      if (!ready) {
        ToastManager.show('身价达到 1000 亿成为云城首富后即可开启跨城新赛季！');
        return;
      }
      void showDialog({
        title: `开启第 ${nextSeason} 季 · 跨城扩张`,
        content: `确认带领晚星集团上市扩城吗？\n\n✦ 保留：所有男主羁绊、玫瑰、微聊与剧情图鉴\n✦ 重置：当前城市现金、门店与店员等级\n✦ 永久奖励：全商业帝国总收益 ×${nextMult}，并获赠心动玫瑰 +15！`,
        confirmText: '立即启程',
        cancelText: '再逛逛',
      }).then((ok) => {
        if (!ok) return;
        if (GameState.prestigeSeason()) {
          AudioManager.play('chapter_unlock');
          ToastManager.show(`✦ 步入第 ${nextSeason} 季！全帝国永久 ×${nextMult}`, 'success');
          this.close();
        }
      });
    };

    const btnW = 176;
    const btnH = 66;
    if (ready) {
      const btn = this._buildV16Btn(
        btnW,
        btnH,
        UI_SLICES.v16BtnCtaAmber,
        '上市扩城',
        20,
        0x6E1B16,
        triggerPrestige,
        `永久 ×${nextMult}`,
      );
      btn.position.set(w - 108, 108);
      c.addChild(btn);
    } else {
      const locked = new PIXI.Container();
      locked.position.set(w - 108, 108);
      locked.addChild(
        new PIXI.Graphics()
          .lineStyle(1.4, 0xDFB870, 0.56)
          .beginFill(0x1E0E17, 0.90)
          .drawRoundedRect(-btnW / 2, -btnH / 2, btnW, btnH, 18)
          .endFill(),
      );
      const t1 = makeText('千亿开启', 19, 0xEED39B, true);
      t1.anchor.set(0.5);
      t1.position.set(0, -10);
      const t2 = makeText('需第 8 章', 14, 0xB898A4, true);
      t2.anchor.set(0.5);
      t2.position.set(0, 14);
      locked.addChild(t1, t2);
      locked.eventMode = 'static';
      locked.cursor = 'pointer';
      locked.on('pointertap', triggerPrestige);
      c.addChild(locked);
    }

    return c;
  }
}
