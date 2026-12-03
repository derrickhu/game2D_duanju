/**
 * 自动生成：苏晚 See-Through 遮挡补全 + 1330px 原画混合高清分层骨骼配置（由 tools/build_suwan_rig_tee.py 生成）。
 * 资源经 subpkg_images/suwan_ 前缀自动走 CDN，零首包体积增加；支持 PixiJS 原生层级骨骼 60fps 驱动。
 */
import type { OutfitId } from './world.ts';

export interface RigPartMeta {
  readonly path: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly pivotX: number;
  readonly pivotY: number;
}

export type SuwanRigPartKey =
  | 'back_hair'
  | 'lower_body'
  | 'left_arm'
  | 'right_arm'
  | 'neck'
  | 'torso'
  | 'head'
  | 'front_hair';

export interface SuwanRigMeta {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly parts: Readonly<Record<SuwanRigPartKey, RigPartMeta>>;
}

export const SUWAN_RIGS: Readonly<Partial<Record<OutfitId, SuwanRigMeta>>> = {
  "tee": {
    "canvasW": 348,
    "canvasH": 1330,
    "parts": {
      "back_hair": {
        "path": "subpkg_images/suwan_rig_tee_00_back_hair.png",
        "x": 63,
        "y": 3,
        "w": 226,
        "h": 497,
        "pivotX": 174,
        "pivotY": 78
      },
      "lower_body": {
        "path": "subpkg_images/suwan_rig_tee_01_lower_body.png",
        "x": 62,
        "y": 763,
        "w": 228,
        "h": 563,
        "pivotX": 174,
        "pivotY": 1330
      },
      "left_arm": {
        "path": "subpkg_images/suwan_rig_tee_02_left_arm.png",
        "x": 4,
        "y": 228,
        "w": 95,
        "h": 496,
        "pivotX": 100,
        "pivotY": 262
      },
      "right_arm": {
        "path": "subpkg_images/suwan_rig_tee_03_right_arm.png",
        "x": 250,
        "y": 227,
        "w": 95,
        "h": 496,
        "pivotX": 248,
        "pivotY": 262
      },
      "torso": {
        "path": "subpkg_images/suwan_rig_tee_05_torso.png",
        "x": 30,
        "y": 192,
        "w": 292,
        "h": 654,
        "pivotX": 174,
        "pivotY": 620
      },
      "neck": {
        "path": "subpkg_images/suwan_rig_tee_04_neck.png",
        "x": 123,
        "y": 125,
        "w": 98,
        "h": 115,
        "pivotX": 174,
        "pivotY": 232
      },
      "head": {
        "path": "subpkg_images/suwan_rig_tee_06_head.png",
        "x": 110,
        "y": 4,
        "w": 128,
        "h": 176,
        "pivotX": 174,
        "pivotY": 184
      },
      "front_hair": {
        "path": "subpkg_images/suwan_rig_tee_07_front_hair.png",
        "x": 120,
        "y": 14,
        "w": 172,
        "h": 420,
        "pivotX": 186,
        "pivotY": 74
      }
    }
  }
} as const;
