/**
 * 对齐花花：逻辑路径一律 `subpkg_audio/*.mp3`，整目录 CDN。
 * 播放前 resolveAudioSrc：下载到用户目录，按文件真实所在路径播。
 */
import { AUDIO_SETTINGS_KEY } from '@/config/CloudConfig';
import { CdnAssetService } from '@/core/CdnAssetService';
import { PersistService } from '@/core/PersistService';
import { Platform } from '@/core/PlatformService';

export const SFX_IDS = [
  'ui_click',
  'ui_open',
  'ui_close',
  'ui_deny',
  'coin_tap',
  'coin_gain',
  'coin_spend',
  'upgrade',
  'level_up',
  'chapter_unlock',
  'meet_hero',
  'bond_up',
  'item_reveal',
] as const;

export type SfxId = typeof SFX_IDS[number];

export type BgmId = 'home' | 'romance';

const AUDIO_DIR = 'subpkg_audio';
const BGM_VOL = 0.42;
const SFX_VOL = 0.86;
const REVEAL_VOL = 0.7;
const PICKUP_SFX = new Set<SfxId>(['coin_tap']);
const PICKUP_VOL = 0.46;
/** 解锁 / 相遇 / 升级：压过 BGM 的爽感短句 */
const REWARD_SFX = new Set<SfxId>(['level_up', 'chapter_unlock', 'meet_hero', 'bond_up']);
const REWARD_VOL = 1;
const TAG = '[Audio]';
/** 高频短音效最小播放间隔（ms），避免连点/自动营业瞬间创建大量原生音频解码器 */
const SFX_THROTTLE_MS: Partial<Record<SfxId, number>> = {
  coin_tap: 75,
  upgrade: 75,
  coin_gain: 65,
  coin_spend: 65,
  ui_click: 45,
};
const MAX_CONCURRENT_WX_SFX = 4;

function errText(err: unknown): string {
  try {
    if (err instanceof Error) return err.message;
    if (err && typeof err === 'object' && 'errMsg' in err) return String((err as { errMsg?: string }).errMsg || '');
    return String(err);
  } catch (_) {
    return 'unknown';
  }
}

interface AudioSettings {
  musicEnabled: boolean;
  soundEnabled: boolean;
}

type WxInnerAudioContext = {
  src: string;
  loop: boolean;
  volume: number;
  autoplay?: boolean;
  obeyMuteSwitch?: boolean;
  play: () => void;
  pause: () => void;
  stop?: () => void;
  destroy?: () => void;
  seek?: (position: number) => void;
  onError?: (handler: (error: unknown) => void) => void;
  onEnded?: (handler: () => void) => void;
  onCanplay?: (handler: () => void) => void;
  onPlay?: (handler: () => void) => void;
};

interface AudioSettingsState {
  musicEnabled: boolean;
  soundEnabled: boolean;
}

class AudioManagerClass {
  private wxBgm: WxInnerAudioContext | null = null;
  private webBgm: HTMLAudioElement | null = null;
  private initialized = false;
  private firstGestureBound = false;
  private hidden = false;
  private musicEnabled = this.readSettings().musicEnabled;
  private soundEnabled = this.readSettings().soundEnabled;
  private bgmId: BgmId | null = null;
  private bgmSrc = '';
  private bgmLogical = '';
  private bgmRequestSeq = 0;
  private bgmHttpsTried = false;
  private readonly webSfxPool = new Map<string, HTMLAudioElement>();
  private readonly lastSfxAt = new Map<SfxId, number>();
  private activeWxSfxCount = 0;
  private bgmPlaying = false;
  private revealToken = 0;
  private revealWx: WxInnerAudioContext | null = null;

  sfxPath(id: SfxId): string {
    return `${AUDIO_DIR}/${id}.mp3`;
  }

  bgmPath(id: BgmId): string {
    return `${AUDIO_DIR}/bgm_${id}.mp3`;
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    this.bindFirstGestureReplay();
    Platform.onHide(() => {
      this.hidden = true;
      this.pauseBackgroundMusic();
    });
    Platform.onShow(() => {
      this.hidden = false;
      if (this.musicEnabled) this.playBackgroundMusic();
    });
  }

  preloadSfx(): Promise<void> {
    this.init();
    return CdnAssetService.preloadPaths(SFX_IDS.map((id) => this.sfxPath(id))).catch((err) => {
      console.warn(TAG, `音效预加载失败 ${errText(err)}`);
    });
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  isMuted(): boolean {
    return !this.musicEnabled && !this.soundEnabled;
  }

  setMuted(muted: boolean): void {
    this.musicEnabled = !muted;
    this.soundEnabled = !muted;
    this.writeSettings();
    if (muted) this.pauseBackgroundMusic();
    else this.playBackgroundMusic();
  }

  toggleMuted(): void {
    this.setMuted(!this.isMuted());
  }

  play(id: SfxId, volume = PICKUP_SFX.has(id) ? PICKUP_VOL : REWARD_SFX.has(id) ? REWARD_VOL : SFX_VOL): void {
    if (!this.soundEnabled || this.hidden) return;
    const minGap = SFX_THROTTLE_MS[id];
    if (minGap) {
      const now = Date.now();
      const prev = this.lastSfxAt.get(id) ?? 0;
      if (now - prev < minGap) return;
      this.lastSfxAt.set(id, now);
    }
    this.init();
    const logical = this.sfxPath(id);
    const token = this.revealToken;
    void CdnAssetService.resolveAudioSrc(logical)
      .then((src) => {
        if (id === 'item_reveal' && token !== this.revealToken) return;
        this.playResolvedSfx(id, src, volume, logical);
      })
      .catch((err) => {
        console.warn(TAG, `音效 "${id}" 资源未就绪 ${errText(err)}`);
      });
  }

  /** 物品出现：花花那条组合短句。连出时重触发，避免好几条叠在一起刺耳。 */
  playGain(_opts?: { god?: boolean }): void {
    this.revealToken += 1;
    this.stopRevealWx();
    this.play('item_reveal', REVEAL_VOL);
  }

  playBgm(id: BgmId): void {
    this.init();
    const logical = this.bgmPath(id);
    if (this.bgmId === id && this.bgmSrc) {
      this.playBackgroundMusic();
      return;
    }
    this.bgmId = id;
    this.bgmLogical = logical;
    this.bgmHttpsTried = false;
    const seq = ++this.bgmRequestSeq;
    void CdnAssetService.resolveAudioSrc(logical)
      .then((src) => {
        if (seq !== this.bgmRequestSeq) return;
        this.switchBackgroundMusic(src);
      })
      .catch((err) => {
        if (seq !== this.bgmRequestSeq) return;
        console.warn(TAG, `BGM "${logical}" 资源未就绪 ${errText(err)}`);
      });
  }

  playBackgroundMusic(): void {
    if (!this.musicEnabled || this.hidden || !this.bgmSrc || this.bgmPlaying) return;
    this.init();
    try {
      if (this.wxBgm) {
        this.wxBgm.play();
        if (typeof this.wxBgm.onPlay !== 'function') this.bgmPlaying = true;
      }
      if (this.webBgm) {
        const p = this.webBgm.play?.();
        if (p && typeof p.then === 'function') {
          void p.then(() => { this.bgmPlaying = true; }).catch(() => { this.bgmPlaying = false; });
        } else {
          this.bgmPlaying = true;
        }
      }
    } catch (_) {
      this.bgmPlaying = false;
    }
  }

  pauseBackgroundMusic(): void {
    this.bgmPlaying = false;
    try {
      this.wxBgm?.pause();
      this.webBgm?.pause?.();
    } catch (_) {}
  }

  private stopRevealWx(): void {
    const audio = this.revealWx;
    this.revealWx = null;
    if (!audio) return;
    try { audio.stop?.(); } catch (_) {}
    try { audio.destroy?.(); } catch (_) {}
  }

  private playResolvedSfx(name: string, src: string, volume: number, logical?: string): void {
    if (Platform.isMinigame && name !== 'item_reveal' && this.activeWxSfxCount >= MAX_CONCURRENT_WX_SFX) {
      return;
    }
    const wxCtx = Platform.createInnerAudioContext() as WxInnerAudioContext | null;
    if (wxCtx) {
      if (name === 'item_reveal') {
        this.stopRevealWx();
        this.revealWx = wxCtx;
      }
      this.playWxSfx(name, wxCtx, src, volume, logical);
      return;
    }
    if (typeof Audio !== 'undefined') this.playWebSfx(src, volume);
  }

  private playWxSfx(
    name: string,
    audio: WxInnerAudioContext,
    src: string,
    volume: number,
    logical?: string,
  ): void {
    let done = false;
    let started = false;
    let usedHttps = false;
    this.activeWxSfxCount += 1;
    const https = logical && CdnAssetService.isCdnPath(logical) ? CdnAssetService.publicUrl(logical) : '';
    const cleanup = () => {
      if (done) return;
      done = true;
      this.activeWxSfxCount = Math.max(0, this.activeWxSfxCount - 1);
      if (this.revealWx === audio) this.revealWx = null;
      try { audio.destroy?.(); } catch (_) {}
    };
    const safetyTimer = setTimeout(cleanup, 6000);
    const finishCleanup = () => {
      clearTimeout(safetyTimer);
      cleanup();
    };
    const tryPlay = () => {
      if (done || started) return;
      started = true;
      try {
        audio.play();
      } catch (error) {
        console.warn(TAG, `音效 "${name}" play() ${errText(error)}`);
        finishCleanup();
      }
    };

    audio.loop = false;
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.obeyMuteSwitch = false;
    audio.onError?.((error) => {
      if (!usedHttps && https && src !== https) {
        usedHttps = true;
        started = false;
        try {
          audio.src = https;
          setTimeout(() => tryPlay(), typeof audio.onCanplay === 'function' ? 300 : 0);
        } catch (_) {
          finishCleanup();
        }
        return;
      }
      const msg = error && typeof error === 'object' && 'errMsg' in error
        ? String((error as { errMsg?: string }).errMsg)
        : String(error);
      console.warn(TAG, `音效 "${name}" 播放失败`, msg);
      finishCleanup();
    });
    audio.onEnded?.(() => finishCleanup());
    if (typeof audio.onCanplay === 'function') {
      audio.onCanplay(() => tryPlay());
    }
    audio.src = src;
    setTimeout(() => tryPlay(), typeof audio.onCanplay === 'function' ? 300 : 0);
  }

  private playWebSfx(src: string, volume: number): void {
    let sfx = this.webSfxPool.get(src);
    if (!sfx) {
      sfx = new Audio(src);
      sfx.preload = 'auto';
      this.webSfxPool.set(src, sfx);
    }
    try {
      sfx.volume = Math.max(0, Math.min(1, volume));
      sfx.currentTime = 0;
      void sfx.play();
    } catch (_) {}
  }

  private bindFirstGestureReplay(): void {
    if (this.firstGestureBound) return;
    this.firstGestureBound = true;
    const api = Platform.api;
    if (api?.onTouchStart) {
      const onFirstTouch = (): void => {
        this.playBackgroundMusic();
        try { api.offTouchStart?.(onFirstTouch); } catch (_) {}
      };
      api.onTouchStart(onFirstTouch);
      return;
    }
    const root = globalThis as any;
    root.addEventListener?.('pointerdown', () => this.playBackgroundMusic(), { once: true });
    root.addEventListener?.('touchstart', () => this.playBackgroundMusic(), { once: true });
  }

  private switchBackgroundMusic(src: string): void {
    this.bgmSrc = src;
    this.bgmPlaying = false;
    if (!this.initialized) this.init();
    try {
      if (!this.wxBgm) {
        const ctx = Platform.createInnerAudioContext() as WxInnerAudioContext | null;
        if (ctx) {
          ctx.loop = true;
          ctx.volume = BGM_VOL;
          ctx.autoplay = false;
          ctx.obeyMuteSwitch = false;
          ctx.onError?.((error) => {
            this.bgmPlaying = false;
            const https = this.bgmLogical && CdnAssetService.isCdnPath(this.bgmLogical)
              ? CdnAssetService.publicUrl(this.bgmLogical)
              : '';
            if (!this.bgmHttpsTried && https && this.wxBgm && this.wxBgm.src !== https) {
              this.bgmHttpsTried = true;
              try {
                this.wxBgm.src = https;
                this.bgmSrc = https;
              } catch (_) {}
              return;
            }
            console.warn(TAG, `BGM failed ${this.bgmSrc || src} ${errText(error)}`);
          });
          ctx.onPlay?.(() => { this.bgmPlaying = true; });
          if (typeof ctx.onCanplay === 'function') {
            ctx.onCanplay(() => this.playBackgroundMusic());
          }
          this.wxBgm = ctx;
        }
      }
      if (this.wxBgm) {
        this.wxBgm.pause();
        this.wxBgm.src = src;
        this.wxBgm.loop = true;
        this.wxBgm.volume = BGM_VOL;
      }
      if (typeof Audio !== 'undefined' && !this.wxBgm) {
        if (!this.webBgm) this.webBgm = new Audio(src);
        else this.webBgm.src = src;
        this.webBgm.loop = true;
        this.webBgm.volume = BGM_VOL;
        this.webBgm.load();
      }
    } catch (_) {}
    setTimeout(() => this.playBackgroundMusic(), this.wxBgm && typeof this.wxBgm.onCanplay === 'function' ? 300 : 0);
  }

  private readSettings(): AudioSettingsState {
    const stored = PersistService.readJSON<Partial<AudioSettings>>(AUDIO_SETTINGS_KEY);
    return {
      musicEnabled: stored?.musicEnabled !== false,
      soundEnabled: stored?.soundEnabled !== false,
    };
  }

  private writeSettings(): void {
    PersistService.writeJSON(AUDIO_SETTINGS_KEY, {
      musicEnabled: this.musicEnabled,
      soundEnabled: this.soundEnabled,
    }, { markDirty: false });
  }
}

const holder = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
if (!(holder as any).__duanjuAudioManager) {
  (holder as any).__duanjuAudioManager = new AudioManagerClass();
}

export const AudioManager: AudioManagerClass = (holder as any).__duanjuAudioManager;
