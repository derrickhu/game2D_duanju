import * as PIXI from 'pixi.js';
import { ImageResource } from '@pixi/core';
import { CdnAssetService } from '@/core/CdnAssetService';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { ensureSubpackage, subpackageForPath } from '@/utils/bootSubpackages';

const cache = new Map<string, PIXI.Texture>();
const waiters = new Map<string, Array<() => void>>();
const failed = new Set<string>();
const imageRetries = new Map<string, number>();
const IMAGE_RETRY = 2;

function emptyTexture(): PIXI.Texture {
  const pixels = new Uint8Array([0, 0, 0, 0]);
  return new PIXI.Texture(PIXI.BaseTexture.fromBuffer(pixels, 1, 1));
}

function adopt(tex: PIXI.Texture, img: any): void {
  const resource = new ImageResource(img, { createBitmap: false, autoLoad: true });
  const base = new PIXI.BaseTexture(resource);
  const w = Math.max(1, img.width || base.width || 1);
  const h = Math.max(1, img.height || base.height || 1);
  tex.baseTexture = base;
  tex.frame = new PIXI.Rectangle(0, 0, w, h);
  tex.orig = new PIXI.Rectangle(0, 0, w, h);
  tex.updateUvs();
}

function flush(path: string): void {
  const list = waiters.get(path);
  if (!list) return;
  waiters.delete(path);
  for (const cb of list) {
    try { cb(); } catch (e) { console.warn('[assets] ready cb', e); }
  }
}

function bindWhenValid(path: string, tex: PIXI.Texture): void {
  if (isTextureReady(tex)) {
    flush(path);
    return;
  }
  const base = tex.baseTexture;
  let armed = false;
  const done = (): void => {
    if (armed) return;
    armed = true;
    base.off('loaded', done);
    base.off('update', done);
    flush(path);
  };
  base.once('loaded', done);
  base.once('update', done);
  globalThis.setTimeout(done, 800);
}

/**
 * 微信里不要 PIXI.Texture.from(path)。
 * 等 wx.createImage onload 后再绑 ImageResource，并关掉 createImageBitmap。
 */
export function gameTexture(path: string): PIXI.Texture {
  const hit = cache.get(path);
  if (hit) return hit;

  const tex = emptyTexture();
  cache.set(path, tex);

  const img = Platform.createImage();
  let httpsTried = false;
  const https = CdnAssetService.isCdnPath(path) ? CdnAssetService.publicUrl(path) : '';
  const finishFail = (err: unknown): void => {
    console.warn('[assets] 图片加载失败', path, err);
    failed.add(path);
    flush(path);
  };
  const assignSrc = (src: string): void => {
    try {
      img.src = src;
    } catch (e) {
      finishFail(e);
    }
  };
  img.onload = () => {
    try {
      adopt(tex, img);
      imageRetries.delete(path);
      failed.delete(path);
      console.log('[assets] loaded', path, img.width, img.height);
      bindWhenValid(path, tex);
      return;
    } catch (e) {
      console.warn('[assets] bind 失败', path, e);
    }
    flush(path);
  };
  img.onerror = (err: unknown) => {
    if (!httpsTried && https && img.src !== https) {
      httpsTried = true;
      assignSrc(https);
      return;
    }
    const n = imageRetries.get(path) ?? 0;
    const pkg = subpackageForPath(path);
    if (n < IMAGE_RETRY) {
      imageRetries.set(path, n + 1);
      globalThis.setTimeout(() => {
        void (async () => {
          if (pkg) await ensureSubpackage(pkg);
          if (CdnAssetService.isCdnPath(path)) {
            CdnAssetService.invalidateCache(path);
            try {
              assignSrc(await CdnAssetService.resolveOrDownload(path));
              return;
            } catch (_) { /* 下面回落相对路径 */ }
          }
          assignSrc(path);
        })().catch(finishFail);
      }, 600 * (n + 1));
      return;
    }
    finishFail(err);
  };
  globalThis.setTimeout(() => {
    if (isTextureReady(tex) || failed.has(path)) return;
    img.onerror?.(new Error('decode timeout'));
  }, 8000);
  void CdnAssetService.resolveOrDownload(path).then(assignSrc).catch((err) => {
    if (https) {
      assignSrc(https);
      return;
    }
    console.warn('[assets] CDN 解析失败，回落本地路径', path, err);
    assignSrc(path);
  });
  return tex;
}

/** 首屏分包未齐时失败的图，清掉占位后再拉一次。 */
export function retryTexture(path: string): PIXI.Texture {
  failed.delete(path);
  imageRetries.delete(path);
  cache.delete(path);
  return gameTexture(path);
}

/** 微信分包根目录；勿再用 `images/`，开发者工具会把它当纯资源目录，导致 loadSubpackage module not found。 */
export const IMG_DIR = 'subpkg_images';

export function imgPath(file: string): string {
  return `${IMG_DIR}/${file}`;
}

export function isTextureReady(tex: PIXI.Texture): boolean {
  return !!(tex.valid && tex.width > 2 && tex.height > 2);
}

export function isTextureFailed(path: string): boolean {
  return failed.has(path);
}

/** 未加载时 width 是 1，不能拿来算缩放，否则会放大几百倍盖住全屏。 */
export function readyTextureSize(tex: PIXI.Texture, fallback = 256): { w: number; h: number } {
  if (isTextureReady(tex)) return { w: tex.width, h: tex.height };
  return { w: fallback, h: fallback };
}

/** 真灰度，不要用 tint 压暗——带颜色的暗调看起来仍像没解锁的彩图。 */
type FilterKind = 'gray' | 'sil_cool' | 'sil_dark';
let _gray: PIXI.ColorMatrixFilter | null = null;
let _silhouetteCool: PIXI.ColorMatrixFilter | null = null;
let _silhouetteDark: PIXI.ColorMatrixFilter | null = null;

const MAX_BAKED_FILTERS = 48;
const bakedFilterCache = new Map<string, PIXI.RenderTexture>();
const bakedTextures = new WeakSet<PIXI.Texture>();

function getColorFilter(kind: FilterKind): PIXI.ColorMatrixFilter {
  if (kind === 'gray') {
    if (!_gray) {
      _gray = new PIXI.ColorMatrixFilter();
      _gray.desaturate();
      _gray.resolution = 1;
    }
    return _gray;
  }
  if (kind === 'sil_dark') {
    if (!_silhouetteDark) {
      _silhouetteDark = new PIXI.ColorMatrixFilter();
      _silhouetteDark.matrix = [
        0, 0, 0, 0.24, 0,
        0, 0, 0, 0.30, 0,
        0, 0, 0, 0.42, 0,
        0, 0, 0, 1, 0,
      ];
      _silhouetteDark.resolution = 1;
    }
    return _silhouetteDark;
  }
  if (!_silhouetteCool) {
    _silhouetteCool = new PIXI.ColorMatrixFilter();
    _silhouetteCool.matrix = [
      0, 0, 0, 0.38, 0,
      0, 0, 0, 0.40, 0,
      0, 0, 0, 0.45, 0,
      0, 0, 0, 1, 0,
    ];
    _silhouetteCool.resolution = 1;
  }
  return _silhouetteCool;
}

/**
 * 将静态 Sprite 的灰度/剪影离线烘焙成缓存 RenderTexture（同底图复用、上限 48 张）：
 * 消除运行期每帧 ColorMatrixFilter 的离屏 FBO 切换与清屏开销，显着降低移动端 GPU 发热。
 */
function tryBakeSpriteFilter(sprite: PIXI.Sprite, kind: FilterKind): boolean {
  const srcTex = sprite.texture;
  if (!isTextureReady(srcTex)) return false;
  if (bakedTextures.has(srcTex)) {
    sprite.filters = null;
    return true;
  }
  const renderer = Game.app?.renderer as PIXI.Renderer | undefined;
  if (!renderer || renderer.type !== PIXI.RENDERER_TYPE.WEBGL || typeof renderer.render !== 'function') {
    return false;
  }
  const key = `${srcTex.baseTexture.uid}:${srcTex.frame.x},${srcTex.frame.y},${srcTex.frame.width},${srcTex.frame.height}:${kind}`;
  const cached = bakedFilterCache.get(key);
  if (cached && cached.valid) {
    sprite.texture = cached;
    sprite.filters = null;
    return true;
  }
  try {
    const w = Math.max(1, Math.round(srcTex.width));
    const h = Math.max(1, Math.round(srcTex.height));
    const res = Math.min(1, 384 / Math.max(w, h));
    const rt = PIXI.RenderTexture.create({ width: w, height: h, resolution: res });
    const tmp = new PIXI.Sprite(srcTex);
    tmp.filters = [getColorFilter(kind)];
    renderer.render(tmp, { renderTexture: rt, clear: true });
    tmp.filters = null;
    tmp.destroy({ children: false, texture: false, baseTexture: false });

    bakedTextures.add(rt);
    bakedFilterCache.set(key, rt);
    if (bakedFilterCache.size > MAX_BAKED_FILTERS) {
      const oldestKey = bakedFilterCache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldRt = bakedFilterCache.get(oldestKey);
        bakedFilterCache.delete(oldestKey);
        oldRt?.destroy(true);
      }
    }
    sprite.texture = rt;
    sprite.filters = null;
    return true;
  } catch (_) {
    return false;
  }
}

export function applyGray(target: PIXI.DisplayObject): void {
  if (target instanceof PIXI.Sprite && tryBakeSpriteFilter(target, 'gray')) return;
  target.filters = [getColorFilter('gray')];
}

/**
 * 纯剪影效果（通过 alpha 列着色，透明底保持 0 透明无方框，人物轮廓完全变为高级灰/暗蓝剪影，零五官剧透）。
 * 若目标 Sprite 贴图已就绪则离线烘焙成缓存纹理，运行时零 Filter FBO 开销。
 */
export function applySilhouette(target: PIXI.DisplayObject, tone: 'cool' | 'dark' = 'cool'): void {
  const kind: FilterKind = tone === 'dark' ? 'sil_dark' : 'sil_cool';
  if (target instanceof PIXI.Sprite && tryBakeSpriteFilter(target, kind)) return;
  target.filters = [getColorFilter(kind)];
}

const figurePaths = new WeakMap<PIXI.Sprite, string>();

/**
 * 立绘按框等比缩放；贴图没到时先隐藏，到了只改这一张，不用重建整页。
 * onReady 在缩放完成后调用（比如做个淡入）。
 */
export function showFigure(
  sprite: PIXI.Sprite,
  path: string,
  boxW: number,
  boxH: number,
  onReady?: () => void,
  fit: 'contain' | 'height' = 'contain',
): void {
  const apply = (): void => {
    if (sprite.destroyed) return;
    const tex = sprite.texture;
    if (!isTextureReady(tex)) return;
    const byW = boxW / tex.width;
    const byH = boxH / tex.height;
    sprite.scale.set(fit === 'height' ? Math.min(byH, byW) : Math.min(byW, byH));
    sprite.visible = true;
    onReady?.();
  };
  figurePaths.set(sprite, path);
  sprite.texture = gameTexture(path);
  if (isTextureReady(sprite.texture)) {
    apply();
    return;
  }
  sprite.visible = false;
  whenTextureReady(path, () => {
    if (sprite.destroyed || figurePaths.get(sprite) !== path) return;
    sprite.texture = gameTexture(path);
    apply();
  });
}

export function fitSpriteInBox(sprite: PIXI.Sprite, boxW: number, boxH: number, fallback = 256): number {
  const { w, h } = readyTextureSize(sprite.texture, fallback);
  const scale = Math.min(boxW / Math.max(1, w), boxH / Math.max(1, h));
  sprite.scale.set(scale);
  return scale;
}

/** 仅在贴图尚未就绪时回调，避免已加载时同步重绘死循环。 */
export function whenTextureReady(path: string, onReady: () => void): void {
  const tex = gameTexture(path);
  if (isTextureReady(tex)) return;
  const list = waiters.get(path) ?? [];
  list.push(onReady);
  waiters.set(path, list);
}

/** 打开菜单时预热当前页贴图；就绪后合并成一次刷新。 */
export function watchTextures(paths: string[], onReady: () => void): void {
  const unique = [...new Set(paths.filter(Boolean))];
  let scheduled = false;
  const once = (): void => {
    if (scheduled) return;
    scheduled = true;
    const later = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: () => void) => setTimeout(cb, 0);
    later(() => {
      scheduled = false;
      onReady();
    });
  };
  for (const path of unique) {
    gameTexture(path);
    whenTextureReady(path, once);
  }
}

export function isTextureSettled(path: string): boolean {
  if (failed.has(path)) return true;
  const tex = cache.get(path);
  return !!(tex && isTextureReady(tex));
}

/** 成功或失败都算完成，用来挡在进厨房之前。 */
export function preloadTextures(
  paths: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return Promise.resolve();
  let done = 0;
  return new Promise((resolve) => {
    const tick = (): void => {
      done += 1;
      onProgress?.(done, unique.length);
      if (done >= unique.length) resolve();
    };
    for (const path of unique) {
      let armed = false;
      const once = (): void => {
        if (armed) return;
        armed = true;
        tick();
      };
      if (isTextureSettled(path)) {
        once();
        continue;
      }
      const list = waiters.get(path) ?? [];
      list.push(once);
      waiters.set(path, list);
      gameTexture(path);
      if (isTextureSettled(path)) once();
    }
  });
}

export interface SceneFit {
  x: number;
  y: number;
  scale: number;
  srcW: number;
  srcH: number;
}

/** 铺满设计宽，底对齐，保证桌面/摊面不被裁掉。 */
export function fitWidthBottom(srcW: number, srcH: number, viewW: number, viewH: number): SceneFit {
  const sw = srcW > 0 ? srcW : viewW;
  const sh = srcH > 0 ? srcH : viewH;
  const scale = viewW / sw;
  return { x: 0, y: viewH - sh * scale, scale, srcW: sw, srcH: sh };
}

/** 铺满视口，用于翻摊桌面，避免 4:3 底图只挤在屏幕下沿。 */
export function fitCover(srcW: number, srcH: number, viewW: number, viewH: number): SceneFit {
  const sw = srcW > 0 ? srcW : viewW;
  const sh = srcH > 0 ? srcH : viewH;
  const scale = Math.max(viewW / sw, viewH / sh);
  return {
    x: (viewW - sw * scale) / 2,
    y: (viewH - sh * scale) / 2,
    scale,
    srcW: sw,
    srcH: sh,
  };
}

export function mapNorm(
  fit: SceneFit,
  nx: number,
  ny: number,
  nw: number,
  nh: number,
): { x: number; y: number; w: number; h: number } {
  return {
    x: fit.x + nx * fit.srcW * fit.scale,
    y: fit.y + ny * fit.srcH * fit.scale,
    w: nw * fit.srcW * fit.scale,
    h: nh * fit.srcH * fit.scale,
  };
}

export function applyFit(sprite: PIXI.Sprite, fit: SceneFit): void {
  sprite.position.set(fit.x, fit.y);
  sprite.scale.set(fit.scale);
}
