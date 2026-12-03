/**
 * 自动生成：全 9 位男主 LivePortrait 无漂移高清活体动态头图集元数据（由 tools/pack_hero_live_atlases.py 生成）。
 * 每位男主打包 12 帧（4×3 图集：睁眼、弧形睫毛眨眼、柔偏头、眼神流转），单张约 110~155 KB 走 CDN 加载。
 */
import type { HeroId } from './story.ts';

export interface HeroLiveAtlasMeta {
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
}

export const HERO_LIVE_ATLASES: Readonly<Partial<Record<HeroId, HeroLiveAtlasMeta>>> = {
  "luyu": {
    "path": "subpkg_images/hero_live_luyu.png",
    "x": 53,
    "y": 0,
    "fw": 196,
    "fh": 172,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 343,
    "imgH": 1220
  },
  "jiangxubai": {
    "path": "subpkg_images/hero_live_jiangxubai.png",
    "x": 64,
    "y": 0,
    "fw": 210,
    "fh": 174,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 350,
    "imgH": 1220
  },
  "guye": {
    "path": "subpkg_images/hero_live_guye.png",
    "x": 128,
    "y": 0,
    "fw": 182,
    "fh": 174,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 411,
    "imgH": 1220
  },
  "shenyan": {
    "path": "subpkg_images/hero_live_shenyan.png",
    "x": 111,
    "y": 0,
    "fw": 198,
    "fh": 164,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 454,
    "imgH": 1220
  },
  "qinye": {
    "path": "subpkg_images/hero_live_qinye.png",
    "x": 72,
    "y": 0,
    "fw": 182,
    "fh": 168,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 359,
    "imgH": 1220
  },
  "xuzhiheng": {
    "path": "subpkg_images/hero_live_xuzhiheng.png",
    "x": 59,
    "y": 0,
    "fw": 180,
    "fh": 178,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 341,
    "imgH": 1220
  },
  "zhouyining": {
    "path": "subpkg_images/hero_live_zhouyining.png",
    "x": 60,
    "y": 0,
    "fw": 178,
    "fh": 170,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 333,
    "imgH": 1220
  },
  "huotingchen": {
    "path": "subpkg_images/hero_live_huotingchen.png",
    "x": 56,
    "y": 0,
    "fw": 200,
    "fh": 174,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 337,
    "imgH": 1220
  },
  "fujingshen": {
    "path": "subpkg_images/hero_live_fujingshen.png",
    "x": 65,
    "y": 0,
    "fw": 178,
    "fh": 172,
    "cols": 4,
    "rows": 3,
    "count": 12,
    "imgW": 332,
    "imgH": 1220
  }
} as const;
