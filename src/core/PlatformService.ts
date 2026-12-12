import { BACKEND_ENABLED } from '@/config/CloudConfig';
import { analytics } from '@/analytics';
import { scopeStorageKey, getScopedGameKey } from '@/config/gameKeyScope';
import type { RewardedAdScene } from '@/config/AdsConfig';
import { playRewardedAd } from '@/services/RewardedAdService';
import {
  detectMinigamePlatform,
  getNativePlatformApi,
  toBackendPlatformCode,
  type BackendPlatformCode,
  type PlatformName,
} from './platformDetect';
import { ToastManager } from './ToastManager';

export type { PlatformName, BackendPlatformCode };
export { detectMinigamePlatform };

class PlatformServiceClass {
  readonly name: PlatformName;
  private readonly _api: any;

  constructor() {
    this.name = detectMinigamePlatform();
    this._api = getNativePlatformApi(this.name);
    const apiLabel = this.name === 'douyin' ? 'tt' : this.name === 'wechat' ? 'wx' : 'none';
    console.log(`[Platform] 当前平台: ${this.name}, api=${apiLabel}, gameKey=${getScopedGameKey(this.name)}`);
  }

  get backendPlatformCode(): BackendPlatformCode {
    return toBackendPlatformCode(this.name);
  }

  get scopedGameKey(): string {
    return getScopedGameKey(this.name);
  }

  get isMinigame(): boolean {
    return this.name === 'wechat' || this.name === 'douyin';
  }

  get isWechat(): boolean {
    return this.name === 'wechat';
  }

  get isDouyin(): boolean {
    return this.name === 'douyin';
  }

  /**
   * 是否有可用的后端 HTTP 通道
   * - 微信 / 抖音小游戏：有原生 request API
   * - 浏览器：有全局 fetch
   */
  get canUseBackend(): boolean {
    if (!BACKEND_ENABLED) return false;
    if (this._api && typeof this._api.request === 'function') return true;
    return typeof (globalThis as any).fetch === 'function';
  }

  get api(): any {
    return this._api;
  }

  createImage(): any {
    if (this._api?.createImage) return this._api.createImage();
    if (typeof Image !== 'undefined') return new (Image as any)();
    return { src: '', onload: null, onerror: null };
  }

  createInnerAudioContext(): any {
    try {
      if (this._api?.createInnerAudioContext) return this._api.createInnerAudioContext();
    } catch (_) {}
    return null;
  }

  storageKey(key: string): string {
    return scopeStorageKey(key, this.name);
  }

  getStorageSync(key: string): string | null {
    const physicalKey = this.storageKey(key);
    try {
      if (this._api?.getStorageSync) {
        return this._api.getStorageSync(physicalKey) || null;
      }
      if (typeof localStorage !== 'undefined') return localStorage.getItem(physicalKey);
    } catch (_) {}
    return null;
  }

  setStorageSync(key: string, value: string): void {
    const physicalKey = this.storageKey(key);
    try {
      if (this._api?.setStorageSync) {
        this._api.setStorageSync(physicalKey, value);
        return;
      }
      if (typeof localStorage !== 'undefined') localStorage.setItem(physicalKey, value);
    } catch (_) {}
  }

  removeStorageSync(key: string): void {
    const physicalKey = this.storageKey(key);
    try {
      if (this._api?.removeStorageSync) {
        this._api.removeStorageSync(physicalKey);
        return;
      }
      if (typeof localStorage !== 'undefined') localStorage.removeItem(physicalKey);
    } catch (_) {}
  }

  request(opts: {
    url: string;
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    data?: unknown;
    headers?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{ statusCode: number; data: any }> {
    const method = (opts.method || 'POST').toUpperCase();
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(opts.headers || {}),
    };
    const timeoutMs = opts.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : 10000;

    if (this._isDevtools() && typeof (globalThis as any).fetch === 'function') {
      return this._requestViaFetch(opts.url, method, opts.data, headers, timeoutMs);
    }
    if (this._api && typeof this._api.request === 'function') {
      return this._requestViaMiniApi(opts.url, method, opts.data, headers, timeoutMs);
    }
    if (typeof (globalThis as any).fetch === 'function') {
      return this._requestViaFetch(opts.url, method, opts.data, headers, timeoutMs);
    }
    return Promise.reject(new Error('no http transport available'));
  }

  private _requestViaMiniApi(
    url: string,
    method: string,
    data: unknown,
    headers: Record<string, string>,
    timeoutMs: number,
  ): Promise<{ statusCode: number; data: any }> {
    return new Promise((resolve, reject) => {
      let done = false;
      const requestData = data === undefined || typeof data === 'string'
        ? data
        : JSON.stringify(data);
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(new Error(`request timeout after ${timeoutMs}ms: ${url}`));
      }, timeoutMs);

      try {
        this._api.request({
          url,
          method,
          data: requestData,
          header: headers,
          timeout: timeoutMs,
          success: (res: any) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({
              statusCode: res?.statusCode ?? 0,
              data: res?.data,
            });
          },
          fail: (err: any) => {
            if (done) return;
            clearTimeout(timer);
            const msg = err?.errMsg || err?.message || String(err);
            const fetchFn = (globalThis as any).fetch as typeof fetch | undefined;
            if (typeof fetchFn === 'function' && /request:fail/i.test(msg)) {
              void this._requestViaFetch(url, method, data, headers, timeoutMs)
                .then((result) => {
                  if (done) return;
                  done = true;
                  resolve(result);
                })
                .catch((e2) => {
                  if (done) return;
                  done = true;
                  reject(new Error(`request failed: ${msg}; fetchFallback=${e2 instanceof Error ? e2.message : String(e2)}`));
                });
              return;
            }
            done = true;
            reject(new Error(`request failed: ${msg}; url=${url}`));
          },
        });
      } catch (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  private _requestViaFetch(
    url: string,
    method: string,
    data: unknown,
    headers: Record<string, string>,
    timeoutMs: number,
  ): Promise<{ statusCode: number; data: any }> {
    const fetchFn = (globalThis as any).fetch as typeof fetch;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    const init: any = {
      method,
      headers,
      signal: ctrl ? ctrl.signal : undefined,
    };
    if (data !== undefined && method !== 'GET') {
      init.body = typeof data === 'string' ? data : JSON.stringify(data);
    }
    return fetchFn(url, init).then(async (res) => {
      if (timer) clearTimeout(timer);
      const text = await res.text();
      let parsed: any = text;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch (_) {
          parsed = text;
        }
      }
      return { statusCode: res.status, data: parsed };
    }).catch((e) => {
      if (timer) clearTimeout(timer);
      throw e instanceof Error ? e : new Error(String(e));
    });
  }

  get isDevtools(): boolean {
    return this._isDevtools();
  }

  /**
   * 微信/抖音资源分包。开发者工具里 loadSubpackage 常挂起，调用方应设超时。
   * 不支持时 resolve('unsupported')，下载失败 reject。
   */
  loadSubpackage(name: string): Promise<'loaded' | 'unsupported'> {
    return new Promise((resolve, reject) => {
      if (typeof this._api?.loadSubpackage !== 'function') {
        resolve('unsupported');
        return;
      }
      try {
        this._api.loadSubpackage({
          name,
          success: () => resolve('loaded'),
          fail: (err: { errMsg?: string; message?: string } | undefined) => {
            const errMsg = err?.errMsg || err?.message || 'unknown';
            reject(new Error(`loadSubpackage(${name}) 失败: ${errMsg}`));
          },
        });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  private _isDevtools(): boolean {
    if (!this.isMinigame) return false;
    try {
      const info = this._api?.getSystemInfoSync?.();
      if (!info) return false;
      const platform = String(info.platform || '').toLowerCase();
      const brand = String(info.brand || '').toLowerCase();
      const model = String(info.model || '').toLowerCase();
      const environment = String(info.environment || '').toLowerCase();
      return platform === 'devtools'
        || brand === 'devtools'
        || environment === 'devtools'
        || model.includes('devtools');
    } catch (_) {
      return false;
    }
  }

  loginCode(): Promise<string> {
    return new Promise((resolve) => {
      if (!this._api || typeof this._api.login !== 'function') {
        resolve('');
        return;
      }
      try {
        this._api.login({
          success: (res: any) => resolve(res?.code || ''),
          fail: () => resolve(''),
        });
      } catch (_) {
        resolve('');
      }
    });
  }

  getSystemInfoSync(): any {
    try {
      return this._api?.getSystemInfoSync?.() || null;
    } catch (_) {
      return null;
    }
  }

  restartMiniProgram(): boolean {
    try {
      if (typeof this._api?.restartMiniProgram !== 'function') return false;
      this._api.restartMiniProgram();
      return true;
    } catch (e) {
      console.warn('[Platform] restartMiniProgram 失败:', e);
      return false;
    }
  }

  onHide(callback: () => void): void {
    try { this._api?.onHide?.(callback); } catch (_) {}
  }

  onShow(callback: (res?: any) => void): void {
    try { this._api?.onShow?.(callback); } catch (_) {}
  }

  setClipboard(text: string): void {
    try {
      if (this._api?.setClipboardData) {
        this._api.setClipboardData({ data: text });
        return;
      }
    } catch (_) {}
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text);
      }
    } catch (_) {}
  }

  /**
   * 跨小游戏直跳（必须在用户点击事件的同步调用栈内调用，严禁前置 await）。
   * 仅微信小游戏生效；目标 AppID / path 全部由 GameOS 远端热下发，未来换推无需发包。
   */
  navigateToMiniProgram(opts: {
    appId: string;
    path?: string;
    envVersion?: 'release' | 'trial' | 'develop';
    onSuccess?: () => void;
    onFail?: (errMsg: string) => void;
  }): void {
    const appId = String(opts.appId || '').trim();
    if (!appId) {
      opts.onFail?.('empty_appid');
      return;
    }
    const api = this._api;
    if (this.isWechat && api && typeof api.navigateToMiniProgram === 'function') {
      try {
        api.navigateToMiniProgram({
          appId,
          path: opts.path || '',
          envVersion: opts.envVersion || 'release',
          success: () => opts.onSuccess?.(),
          fail: (err: any) => {
            const msg = String(err?.errMsg || err?.message || 'fail');
            opts.onFail?.(msg);
          },
        });
        return;
      } catch (e: any) {
        opts.onFail?.(String(e?.message || e || 'exception'));
        return;
      }
    }
    opts.onFail?.('unsupported_env');
  }

  showToast(title: string, icon: 'success' | 'none' | 'error' = 'none'): void {
    try { this._api?.hideToast?.(); } catch (_) {}
    try {
      ToastManager.show(title, icon);
      return;
    } catch (e) {
      console.log('[Toast]', title, e);
    }
  }

  /** 主包分享文案池，转发时与 shareImageUrls 独立随机组合。 */
  readonly shareTitles: readonly string[] = [
    '被赶出豪门？四大顶级大佬排着队帮我翻盘！',
    '从老街甜品摊到云顶首富女皇，这波逆袭太爽了！',
    '搞钱恋爱两不误，今晚的皇冠和大佬我全都要！',
    '点点屏幕就赚翻？看我一步步从地摊逆袭成云城首富！',
  ];

  /** 主包分享图池（5:4，1000×800，位于主包 boot/ 目录），转发时与 shareTitles 独立随机组合。 */
  readonly shareImageUrls: string[] = [
    'boot/share_queen.jpg',
    'boot/share_glowup.jpg',
    'boot/share_counter.jpg',
    'boot/share_romance.jpg',
  ];

  pickShareTitle(): string {
    const list = this.shareTitles;
    return list[Math.floor(Math.random() * list.length)] || '翻盘女王';
  }

  pickShareImage(): string | undefined {
    const list = this.shareImageUrls;
    return list[Math.floor(Math.random() * list.length)];
  }

  bindShareMenu(getTitle?: () => string, getImageUrl?: () => string): void {
    const api = this._api;
    if (!api) return;
    const resolvePayload = (): { title: string; imageUrl: string | undefined } => ({
      title: getTitle ? getTitle() : this.pickShareTitle(),
      imageUrl: getImageUrl ? getImageUrl() : this.pickShareImage(),
    });
    try {
      api.showShareMenu?.({
        withShareTicket: true,
        menus: ['shareAppMessage', 'shareTimeline'],
      });
    } catch (_) {}
    try {
      api.onShareAppMessage?.((res?: { from?: string }) => {
        const from = String(res?.from || '');
        const entryPoint = from === 'button' ? 'wx_button' : from === 'menu' ? 'wx_menu' : 'wx_other';
        const { title, imageUrl } = resolvePayload();
        analytics.trackShareAppMessage(entryPoint, { title, image_url: imageUrl ?? "" });
        return { title, imageUrl };
      });
    } catch (_) {}
    try {
      api.onShareTimeline?.(() => {
        const { title, imageUrl } = resolvePayload();
        analytics.trackShareTimeline('wx_timeline', { title, image_url: imageUrl ?? "" });
        return { title, imageUrl };
      });
    } catch (_) {}
  }

  shareAppMessage(opts: { title?: string; imageUrl?: string } = {}): boolean {
    try {
      if (typeof this._api?.shareAppMessage !== 'function') return false;
      const title = opts.title || this.pickShareTitle();
      const imageUrl = opts.imageUrl || this.pickShareImage();
      analytics.trackShareAppMessage('api_share_game', { title, image_url: imageUrl ?? "" });
      this._api.shareAppMessage({
        title,
        imageUrl,
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 轻触反馈。翻堆捡菜这类手感用 light；微信/抖音走 vibrateShort，浏览器用 navigator.vibrate。 */
  vibrateShort(type: 'light' | 'medium' | 'heavy' = 'light'): void {
    try {
      if (typeof this._api?.vibrateShort === 'function') {
        this._api.vibrateShort({ type });
        return;
      }
    } catch (_) {}
    try {
      const ms = type === 'heavy' ? 30 : type === 'medium' ? 18 : 10;
      navigator.vibrate?.(ms);
    } catch (_) {}
  }

  showModal(opts: {
    title: string;
    content: string;
    confirmText?: string;
    cancelText?: string;
    showCancel?: boolean;
    icon?: string;
  }): Promise<boolean> {
    const holder = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
    const show = (holder as { __duanjuShowPrompt?: (o: typeof opts) => Promise<boolean> }).__duanjuShowPrompt;
    if (show) return show(opts);
    if (typeof this._api?.showModal !== 'function') return Promise.resolve(false);
    return new Promise((resolve) => {
      this._api.showModal({
        title: opts.title,
        content: opts.content,
        confirmText: opts.confirmText,
        cancelText: opts.cancelText,
        showCancel: opts.showCancel !== false,
        success: (res: { confirm?: boolean }) => resolve(!!res.confirm),
        fail: () => resolve(false),
      });
    });
  }

  /** 看完激励视频才发奖。浏览器 / 模拟器没有广告 SDK 时直接发，方便本地试。 */
  showRewardedVideo(scene: RewardedAdScene, onReward: () => void, onSettle?: () => void): void {
    if (this.isDevtools || !this.api?.createRewardedVideoAd) {
      onReward();
      onSettle?.();
      return;
    }
    void playRewardedAd(scene).then((result) => {
      try {
        if (result === 'completed') {
          onReward();
          return;
        }
        if (result === 'skipped') this.showToast('看完才能领');
        else this.showToast('广告暂时播不了');
      } finally {
        onSettle?.();
      }
    });
  }

  getFileSystemManager(): any {
    try {
      return this._api?.getFileSystemManager?.() ?? null;
    } catch (_) {
      return null;
    }
  }

  get userDataPath(): string {
    try {
      return this._api?.env?.USER_DATA_PATH || '';
    } catch (_) {
      return '';
    }
  }

  /**
   * 以纯文本取回响应体，绕过宿主对 CloudBase JSON 的协议解析。
   */
  requestText(url: string, timeoutMs?: number): Promise<string> {
    if (typeof this._api?.request === 'function') {
      return new Promise((resolve, reject) => {
        this._api.request({
          url,
          method: 'GET',
          responseType: 'text',
          dataType: 'text',
          timeout: timeoutMs,
          success: (res: any) => {
            const statusCode = Number(res?.statusCode || 0);
            if (statusCode < 200 || statusCode >= 300) {
              reject(new Error(`request status=${statusCode || 'unknown'} url=${url}`));
              return;
            }
            const data = res?.data;
            resolve(typeof data === 'string' ? data : (data ? JSON.stringify(data) : ''));
          },
          fail: (err: any) => {
            const msg = err?.errMsg || err?.message || String(err);
            reject(new Error(msg));
          },
        });
      });
    }

    const fetchFn = (globalThis as any).fetch as typeof fetch | undefined;
    if (typeof fetchFn !== 'function') {
      return Promise.reject(new Error('no http transport available'));
    }
    return fetchFn(url).then((res) => {
      if (!res.ok) throw new Error(`request status=${res.status} url=${url}`);
      return res.text();
    });
  }

  /**
   * 二进制下载。开发者工具对 *.tcb.qcloud.la 的 wx.downloadFile 会直接 aborted，
   * 同一条地址用 request + arraybuffer 可以拿到文件。
   */
  requestArrayBuffer(url: string, timeoutMs?: number): Promise<ArrayBuffer> {
    if (typeof this._api?.request === 'function') {
      return new Promise((resolve, reject) => {
        this._api.request({
          url,
          method: 'GET',
          responseType: 'arraybuffer',
          dataType: '其他',
          timeout: timeoutMs,
          success: (res: any) => {
            const statusCode = Number(res?.statusCode || 0);
            if (statusCode < 200 || statusCode >= 300) {
              reject(new Error(`request status=${statusCode || 'unknown'} url=${url}`));
              return;
            }
            const data = res?.data;
            if (!(data instanceof ArrayBuffer) || data.byteLength < 64) {
              reject(new Error(`request empty body url=${url}`));
              return;
            }
            resolve(data);
          },
          fail: (err: any) => {
            let msg = 'request fail';
            try { msg = err?.errMsg || err?.message || msg; } catch (_) {}
            reject(new Error(msg));
          },
        });
      });
    }
    const fetchFn = (globalThis as any).fetch as typeof fetch | undefined;
    if (typeof fetchFn !== 'function') {
      return Promise.reject(new Error('no http transport available'));
    }
    return fetchFn(url).then((res) => {
      if (!res.ok) throw new Error(`request status=${res.status} url=${url}`);
      return res.arrayBuffer();
    });
  }

  downloadFile(opts: { url: string; timeoutMs?: number }): Promise<{ tempFilePath: string }> {
    return new Promise((resolve, reject) => {
      if (typeof this._api?.downloadFile !== 'function') {
        reject(new Error('downloadFile unavailable'));
        return;
      }
      try {
        this._api.downloadFile({
          url: opts.url,
          timeout: opts.timeoutMs,
          success: (res: any) => {
            const statusCode = Number(res?.statusCode || 0);
            if (statusCode < 200 || statusCode >= 300) {
              reject(new Error(`downloadFile status=${statusCode || 'unknown'} url=${opts.url}`));
              return;
            }
            if (!res?.tempFilePath) {
              reject(new Error(`downloadFile missing tempFilePath url=${opts.url}`));
              return;
            }
            resolve({ tempFilePath: res.tempFilePath });
          },
          fail: (err: any) => {
            const msg = err?.errMsg || err?.message || String(err);
            reject(new Error(msg));
          },
        });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }
}

const _global: any = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
if (!_global.__platformService) {
  _global.__platformService = new PlatformServiceClass();
}
export const Platform: PlatformServiceClass = _global.__platformService;
