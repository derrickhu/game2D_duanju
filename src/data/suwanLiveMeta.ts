/**
 * 自动生成：苏晚全 9 套高定 LivePortrait 双预设（d1 弧形眨眼+俏皮wink / d0 温暖甜笑+灵动回眸）活体动态头图集元数据。
 * 由 tools/pack_suwan_live_atlases.py 生成；单张 4×4 精灵图约 150~240 KB，经 subpkg_images/suwan_ 前缀自动走 CDN 加载。
 */
import type { OutfitId } from './world.ts';

export interface SuwanLiveAtlasMeta {
  readonly path: string;
  readonly x: number;
  readonly y: number;
  readonly fw: number;
  readonly fh: number;
  readonly cols: number;
  readonly rows: number;
  readonly count: number;
  readonly imgW: number;
  readonly imgH: number;
  readonly neckOverlap: number;
  /** 服装裙摆/披风/大衣下摆微风摆动权重（礼服/斗篷/纱裙更舒展，职场裤装更克制利落） */
  readonly breezeWeight: number;
}

export const SUWAN_LIVE_ATLASES: Readonly<Partial<Record<OutfitId, SuwanLiveAtlasMeta>>> = {
  "tee": {
    "path": "subpkg_images/suwan_live_tee.png",
    "x": 32,
    "y": 2,
    "fw": 288,
    "fh": 238,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 348,
    "imgH": 1330,
    "neckOverlap": 26,
    "breezeWeight": 0.72
  },
  "shirt": {
    "path": "subpkg_images/suwan_live_shirt.png",
    "x": 36,
    "y": 2,
    "fw": 286,
    "fh": 238,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 349,
    "imgH": 1336,
    "neckOverlap": 26,
    "breezeWeight": 0.75
  },
  "tweed": {
    "path": "subpkg_images/suwan_live_tweed.png",
    "x": 43,
    "y": 2,
    "fw": 304,
    "fh": 246,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 376,
    "imgH": 1334,
    "neckOverlap": 26,
    "breezeWeight": 0.85
  },
  "suit": {
    "path": "subpkg_images/suwan_live_suit.png",
    "x": 26,
    "y": 2,
    "fw": 316,
    "fh": 246,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 358,
    "imgH": 1335,
    "neckOverlap": 26,
    "breezeWeight": 0.78
  },
  "gown": {
    "path": "subpkg_images/suwan_live_gown.png",
    "x": 142,
    "y": 2,
    "fw": 272,
    "fh": 232,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 571,
    "imgH": 1337,
    "neckOverlap": 26,
    "breezeWeight": 1.18
  },
  "cheongsam": {
    "path": "subpkg_images/suwan_live_cheongsam.png",
    "x": 47,
    "y": 0,
    "fw": 328,
    "fh": 232,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 505,
    "imgH": 1335,
    "neckOverlap": 26,
    "breezeWeight": 1.15
  },
  "rose_dress": {
    "path": "subpkg_images/suwan_live_rose_dress.png",
    "x": 67,
    "y": 0,
    "fw": 296,
    "fh": 232,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 487,
    "imgH": 1335,
    "neckOverlap": 26,
    "breezeWeight": 1.12
  },
  "trench": {
    "path": "subpkg_images/suwan_live_trench.png",
    "x": 99,
    "y": 0,
    "fw": 310,
    "fh": 238,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 497,
    "imgH": 1335,
    "neckOverlap": 26,
    "breezeWeight": 1.1
  },
  "crimson_gown": {
    "path": "subpkg_images/suwan_live_crimson_gown.png",
    "x": 299,
    "y": 0,
    "fw": 244,
    "fh": 208,
    "cols": 4,
    "rows": 4,
    "count": 16,
    "imgW": 756,
    "imgH": 1335,
    "neckOverlap": 26,
    "breezeWeight": 1.22
  }
} as const;
