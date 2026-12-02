/**
 * 自动生成：苏晚全 9 套服装像素级「自然闭眼」局部贴片定位表（由 tools/build_blink_patches.mjs 生成）。
 * 每套服装仅叠加约 6~12 KB 双眼羽化贴片于原画立绘上，100% 保留原画高清分辨率与五官轮廓。
 */
import type { OutfitId } from './world.ts';

export interface BlinkPatchMeta {
  readonly path: string;
  /** 贴片左上角在原画立绘像素坐标系中的 X */
  readonly x: number;
  /** 贴片左上角在原画立绘像素坐标系中的 Y */
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly imgW: number;
  readonly imgH: number;
}

export const SUWAN_BLINK_PATCHES: Readonly<Record<OutfitId, BlinkPatchMeta>> = {
  "tee": {
    "path": "subpkg_images/v17_blink_tee.png",
    "x": 136,
    "y": 85,
    "w": 104,
    "h": 46,
    "imgW": 348,
    "imgH": 1330
  },
  "shirt": {
    "path": "subpkg_images/v17_blink_shirt.png",
    "x": 123,
    "y": 87,
    "w": 109,
    "h": 43,
    "imgW": 349,
    "imgH": 1336
  },
  "tweed": {
    "path": "subpkg_images/v17_blink_tweed.png",
    "x": 117,
    "y": 89,
    "w": 133,
    "h": 60,
    "imgW": 376,
    "imgH": 1334
  },
  "suit": {
    "path": "subpkg_images/v17_blink_suit.png",
    "x": 129,
    "y": 85,
    "w": 120,
    "h": 69,
    "imgW": 358,
    "imgH": 1335
  },
  "gown": {
    "path": "subpkg_images/v17_blink_gown.png",
    "x": 208,
    "y": 83,
    "w": 139,
    "h": 72,
    "imgW": 571,
    "imgH": 1337
  },
  "cheongsam": {
    "path": "subpkg_images/v17_blink_cheongsam.png",
    "x": 175,
    "y": 85,
    "w": 109,
    "h": 75,
    "imgW": 505,
    "imgH": 1335
  },
  "rose_dress": {
    "path": "subpkg_images/v17_blink_rose_dress.png",
    "x": 167,
    "y": 76,
    "w": 104,
    "h": 49,
    "imgW": 487,
    "imgH": 1335
  },
  "trench": {
    "path": "subpkg_images/v17_blink_trench.png",
    "x": 214,
    "y": 85,
    "w": 106,
    "h": 44,
    "imgW": 497,
    "imgH": 1335
  },
  "crimson_gown": {
    "path": "subpkg_images/v17_blink_crimson_gown.png",
    "x": 346,
    "y": 83,
    "w": 107,
    "h": 43,
    "imgW": 756,
    "imgH": 1335
  }
} as const;
