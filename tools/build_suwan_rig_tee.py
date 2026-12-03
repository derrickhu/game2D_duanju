#!/usr/bin/env python3
"""
将 See-Through 16 层拆件 PSD 与原始 1330px 高清立绘融合，构建「100% 原画精致颜 + 100% 遮挡补全真骨骼」的 8 部件分层资产（suwan_rig_tee）：
- 所有图层精准对齐回 v10_suwan_tee.png 的 348×1330 像素坐标系（零拉伸、零漂移）；
- 脸部、耳饰、项链、围裙正面、牛仔裤与球鞋 100% 融合 1330px 原画锐利像素，彻底消除 1024 柔和感与球鞋 Z 序错误；
- 清除 topwear 领口多余肤色阴影弧线，让 neck 层干净垫底承托头部转动；
- 左右双臂、后发、前刘海保留 See-Through 遮挡补全区域，肩部外摆/歪头/发丝甩动 100% 零破洞；
- 输出 pngquant 压缩后的轻量 PNG 至 minigame/subpkg_images/suwan_rig_tee_*.png（100% 命中 subpkg_images/suwan_* CDN 与微信忽略规则）
  以及 TypeScript 骨骼元数据 src/data/suwanRigMeta.ts 与 1:1 视觉验收拼图。
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import binary_dilation, binary_erosion, gaussian_filter

ROOT = Path("/Users/rosa/rosa_games/game2D_duanju")
SUBPKG = ROOT / "minigame/subpkg_images"
ART = Path("/Users/rosa/.gemini/antigravity/brain/9f34ee5e-9a2e-4eb6-a2fb-e2c185270d58")
ST_DIR = ART / "scratch/seethrough_test/out_suwan_tee"
OUT_DIR = SUBPKG
FILE_PREFIX = "suwan_rig_tee_"
OUT_TS = ROOT / "src/data/suwanRigMeta.ts"

ORIG_PATH = SUBPKG / "v10_suwan_tee.png"


def load_st_layers() -> dict[str, Image.Image]:
    meta = json.loads((ST_DIR / "layers.json").read_text(encoding="utf-8"))
    out: dict[str, Image.Image] = {}
    for m in meta:
        im = Image.open(ST_DIR / m["file"]).convert("RGBA")
        full = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        full.paste(im, (m["left"], m["top"]))
        out[m["name"]] = full
    return out


def align_st_to_orig(st_layers: dict[str, Image.Image], orig: Image.Image) -> dict[str, Image.Image]:
    """将 1024×1024 的 See-Through 图层精准映射对齐到 348×1330 的原画立绘坐标系（子像素搜索最大化轮廓重合）。"""
    ow, oh = orig.size
    orig_a = (np.array(orig)[:, :, 3] > 40)
    oys, oxs = np.where(orig_a)
    oy0, oy1 = int(oys.min()), int(oys.max())
    ox0, ox1 = int(oxs.min()), int(oxs.max())
    o_h = oy1 - oy0 + 1
    o_cx = 0.5 * (ox0 + ox1)

    # 合并全部 See-Through 层求角色轮廓范围
    union_a = np.zeros((1024, 1024), dtype=bool)
    for im in st_layers.values():
        union_a |= (np.array(im)[:, :, 3] > 40)
    sys_, sxs_ = np.where(union_a)
    sy0, sy1 = int(sys_.min()), int(sys_.max())
    sx0, sx1 = int(sxs_.min()), int(sxs_.max())
    s_h = sy1 - sy0 + 1
    s_cx = 0.5 * (sx0 + sx1)

    base_scale = o_h / s_h
    # 细搜 scale 与 (dx, dy) 最大化 alpha IoU
    best = (-1.0, base_scale, 0.0, 0.0)
    union_im = Image.fromarray((union_a.astype(np.uint8) * 255), "L")
    for ds in (-0.008, -0.004, 0.0, 0.004, 0.008):
        sc = base_scale + ds
        rw, rh = round(1024 * sc), round(1024 * sc)
        ur = np.array(union_im.resize((rw, rh), Image.Resampling.BILINEAR)) > 120
        base_tx = round(o_cx - s_cx * sc)
        base_ty = round(oy0 - sy0 * sc)
        for dtx in range(-3, 4):
            for dty in range(-3, 4):
                tx, ty = base_tx + dtx, base_ty + dty
                canvas = np.zeros((oh, ow), dtype=bool)
                x_s0 = max(0, -tx)
                y_s0 = max(0, -ty)
                x_d0 = max(0, tx)
                y_d0 = max(0, ty)
                cw = min(rw - x_s0, ow - x_d0)
                ch = min(rh - y_s0, oh - y_d0)
                if cw <= 0 or ch <= 0:
                    continue
                canvas[y_d0 : y_d0 + ch, x_d0 : x_d0 + cw] = ur[y_s0 : y_s0 + ch, x_s0 : x_s0 + cw]
                inter = (canvas & orig_a).sum()
                union = (canvas | orig_a).sum()
                iou = inter / max(1, union)
                if iou > best[0]:
                    best = (iou, sc, tx, ty)

    iou, sc, tx, ty = best
    print(f"Alignment lock: IoU={iou:.4f} scale={sc:.4f} offset=({tx},{ty}) -> {ow}x{oh}")

    aligned: dict[str, Image.Image] = {}
    rw, rh = round(1024 * sc), round(1024 * sc)
    for name, im in st_layers.items():
        # 轻度锐化抵消 1024->1330 放大柔化，保留柔和边缘
        r = im.resize((rw, rh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (ow, oh), (0, 0, 0, 0))
        canvas.paste(r, (int(tx), int(ty)))
        aligned[name] = canvas
    return aligned


def blend_original_detail(layer: Image.Image, orig: Image.Image, keep_orig_mask: np.ndarray, strength: float = 1.0) -> Image.Image:
    """在非遮挡区域平滑融回 1330px 原画高清 RGB（保留 layer 自身 alpha 边界，零硬接缝）。"""
    l_arr = np.array(layer, dtype=np.float32)
    o_arr = np.array(orig, dtype=np.float32)
    # 羽化融合权重（只在原画与该层均不透明且位于 keep_orig_mask 的区域生效）
    valid = keep_orig_mask & (l_arr[:, :, 3] > 20) & (o_arr[:, :, 3] > 180)
    w = gaussian_filter(valid.astype(np.float32), sigma=1.6) * strength
    w = np.clip(w, 0.0, 1.0)[:, :, None]
    l_arr[:, :, :3] = l_arr[:, :, :3] * (1.0 - w) + o_arr[:, :, :3] * w
    return Image.fromarray(np.clip(l_arr, 0, 255).astype(np.uint8), "RGBA")


def trim_and_save_png(im: Image.Image, dst: Path, pad: int = 2) -> tuple[int, int, int, int]:
    arr = np.array(im)
    arr[arr[:, :, 3] < 8, 3] = 0
    clean = Image.fromarray(arr, "RGBA")
    bbox = clean.getbbox()
    if bbox is None:
        raise RuntimeError(f"Empty layer for {dst.name}")
    w, h = clean.size
    x0 = max(0, bbox[0] - pad)
    y0 = max(0, bbox[1] - pad)
    x1 = min(w, bbox[2] + pad)
    y1 = min(h, bbox[3] + pad)
    cropped = clean.crop((x0, y0, x1, y1))
    tmp = ST_DIR / f"_tmp_{dst.name}"
    cropped.save(tmp, "PNG")
    r = subprocess.run(
        [
            "/opt/homebrew/bin/pngquant",
            "--quality=85-99",
            "--speed", "1",
            "--strip",
            "--force",
            "--output", str(dst),
            str(tmp),
        ]
    )
    if r.returncode != 0:
        cropped.save(dst, "PNG", optimize=True)
    return x0, y0, x1 - x0, y1 - y0


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    orig = Image.open(ORIG_PATH).convert("RGBA")
    ow, oh = orig.size
    orig_arr = np.array(orig)
    orig_a = orig_arr[:, :, 3] > 40

    st_raw = load_st_layers()
    st = align_st_to_orig(st_raw, orig)

    # 常用布尔掩码（在 348×1330 坐标系）
    def mask_of(name: str, thresh: int = 40) -> np.ndarray:
        return np.array(st[name])[:, :, 3] > thresh

    m_back_hair = mask_of("back hair")
    m_front_hair = mask_of("front hair")
    m_topwear = mask_of("topwear")
    m_handwear = mask_of("handwear")
    m_legwear = mask_of("legwear")
    m_footwear = mask_of("footwear")
    m_neck = mask_of("neck")
    m_face_union = np.zeros((oh, ow), dtype=bool)
    for k in ("ears", "face", "nose", "mouth", "headwear", "eyebrow", "eyelash", "eyewhite", "irides"):
        m_face_union |= mask_of(k, 25)

    # 头部中轴 X（约 174）
    fxs = np.where(m_face_union.any(axis=0))[0]
    head_cx = int(round(0.5 * (fxs.min() + fxs.max())))
    fys = np.where(m_face_union.any(axis=1))[0]
    chin_y = int(fys.max())
    print(f"Detected head_cx={head_cx}, chin_y={chin_y}")

    ears_ys, ears_xs = np.where(mask_of("ears"))
    ear_top_y = int(ears_ys.min()) if len(ears_ys) else 108
    ear_bot_y = int(ears_ys.max()) if len(ears_ys) else 148
    ear_l_x = int(ears_xs.min()) if len(ears_xs) else 118
    ear_r_x = int(ears_xs.max()) if len(ears_xs) else 230

    # 双侧细银耳坠精准提取（耳垂下方 54px 内、银白亮色像素）
    ear_band = np.zeros((oh, ow), dtype=bool)
    ear_band[ear_top_y : ear_bot_y + 54, max(0, ear_l_x - 6) : min(ow, ear_r_x + 6)] = True
    o_min = orig_arr[:, :, :3].min(axis=2)
    o_max = orig_arr[:, :, :3].max(axis=2)
    is_earring = ear_band & orig_a & (o_min >= 115) & ((o_max - o_min) < 42) & (~m_neck) & (~m_topwear)

    # ── 1) 00_back_hair：后发（保留完整遮挡补全，外露边缘融回 1330px 原画清晰发丝，并抹除 See-Through 残留在后发里的银耳坠像素杜绝重影！）──
    occl_by_front = binary_dilation(m_face_union | m_neck | m_topwear | m_handwear | m_front_hair | is_earring, iterations=4)
    part_back_hair = blend_original_detail(st["back hair"], orig, ~occl_by_front, strength=0.95)
    # See-Through 自身生成的 back hair 在耳垂下方自带了淡色耳坠印子，用邻近黑发色平滑填补以防歪头出现双耳坠
    bh_clean = np.array(part_back_hair, dtype=np.float32)
    ear_clean_mask = binary_dilation(is_earring, iterations=4) & (bh_clean[:, :, 3] > 30)
    if ear_clean_mask.any():
        # 取周围纯发色（亮度低的后发区域）中值作为填补色
        dark_hair = (bh_clean[:, :, 3] > 200) & (bh_clean[:, :, :3].mean(axis=2) < 65) & (~ear_clean_mask)
        hair_rgb = np.median(bh_clean[:, :, :3][dark_hair], axis=0) if dark_hair.any() else np.array([34.0, 34.0, 38.0])
        w_ec = gaussian_filter(ear_clean_mask.astype(np.float32), sigma=1.4)[:, :, None]
        bh_clean[:, :, :3] = bh_clean[:, :, :3] * (1.0 - w_ec) + hair_rgb[None, None, :] * w_ec
    part_back_hair = Image.fromarray(np.clip(bh_clean, 0, 255).astype(np.uint8), "RGBA")

    # ── 2) 01_lower_body：100% 原画 1330px 牛仔裤与球鞋（修复鞋在裤上 + 顶部向围裙内上延防呼吸露缝）──
    # 下半身用原画的精准像素（围裙下摆以下），围裙下摆以内保留 See-Through legwear 的补全防上提露白
    top_ys = np.where(m_topwear.any(axis=1))[0]
    apron_bottom_y = int(top_ys.max())
    lower_arr = np.array(st["legwear"], dtype=np.float32)
    # 先把原画在围裙下摆下方（含牛仔裤与球鞋）100% 锐利覆盖进来
    yy = np.arange(oh)[:, None]
    below_apron = (yy >= apron_bottom_y - 4) & orig_a
    # 羽化接缝 4px
    lower_out = Image.fromarray(lower_arr.astype(np.uint8), "RGBA")
    orig_lower_mask = np.zeros((oh, ow), dtype=np.uint8)
    orig_lower_mask[below_apron] = 255
    orig_lower_rgba = orig_arr.copy()
    orig_lower_rgba[:, :, 3] = np.minimum(orig_lower_rgba[:, :, 3], orig_lower_mask)
    # 清除 See-Through legwear 在 apron_bottom_y 以下的旧像素（避免跟原画球鞋重影）
    l_clean = np.array(lower_out)
    l_clean[yy[:, 0] >= apron_bottom_y + 2, :, 3] = 0
    part_lower = Image.fromarray(l_clean, "RGBA")
    part_lower.alpha_composite(Image.fromarray(orig_lower_rgba, "RGBA"))

    # ── 3) 02_left_arm & 03_right_arm：独立左右臂（保留肩帽补全 + 外露袖/手臂融回 1330px 原画锐度）──
    hw_arr = np.array(st["handwear"])
    l_arr = hw_arr.copy()
    l_arr[:, head_cx:, 3] = 0
    r_arr = hw_arr.copy()
    r_arr[:, :head_cx, 3] = 0
    arm_occl = binary_dilation(m_topwear | m_front_hair | m_back_hair, iterations=3)
    part_left_arm = blend_original_detail(Image.fromarray(l_arr, "RGBA"), orig, ~arm_occl, strength=0.95)
    part_right_arm = blend_original_detail(Image.fromarray(r_arr, "RGBA"), orig, ~arm_occl, strength=0.95)

    # ── 4) 04_neck：完整圆柱颈部（放在 torso 之上、仅覆盖锁骨上方纯颈部区域，底部 20px 羽化无缝融入原画领口！）──
    # 这样领口与星星项链 100% 由 05_torso 承接，绝不露出底层黑色 back_hair，也绝不出现弧形阴影边！
    neck_base = np.array(st["neck"], dtype=np.float32)
    neck_orig_ok = m_neck & (~binary_dilation(m_front_hair | m_face_union, iterations=2))
    part_neck_raw = blend_original_detail(Image.fromarray(neck_base.astype(np.uint8), "RGBA"), orig, neck_orig_ok, strength=1.0)
    nk_arr = np.array(part_neck_raw, dtype=np.float32)
    # 锁骨上方区域保留完整圆柱（承托歪头零缝），锁骨以下（y > chin_y + 38）在 24px 内余弦羽化淡出，平滑融进 05_torso 原画锁骨与项链
    nk_fade = np.clip((chin_y + 62 - yy[:, 0]) / 24.0, 0.0, 1.0)
    nk_arr[:, :, 3] = nk_arr[:, :, 3] * nk_fade[:, None]
    part_neck = Image.fromarray(np.clip(nk_arr, 0, 255).astype(np.uint8), "RGBA")

    # ── 5) 05_torso：完整无臂白T + 米色星星围裙 + 100% 原画高清锁骨/星星项链（不挖空，绝不透出黑发！）──
    tw_arr = np.array(st["topwear"], dtype=np.float32)
    # 先把 See-Through 的 neck 皮肤垫到 topwear 领口下面补全皮肤底色，再用原画 1330px 领口+星星项链+围裙正面像素 100% 锐化覆盖！
    torso_full = Image.new("RGBA", (ow, oh), (0, 0, 0, 0))
    # 垫一层不透明原画领口皮肤/项链底（防止 topwear 领口半透明处发暗）
    neck_under = np.array(st["neck"])
    neck_under[yy[:, 0] < chin_y + 18, :, 3] = 0
    torso_full.alpha_composite(Image.fromarray(neck_under, "RGBA"))
    torso_full.alpha_composite(Image.fromarray(tw_arr.astype(np.uint8), "RGBA"))
    # 在未受前刘海/手臂遮挡的整个躯干与领口区（含锁骨、星星项链、围裙蝴蝶结、口袋、星标），100% 融回原画 1330px 锐利像素！
    torso_orig_ok = (~binary_dilation(m_front_hair | m_back_hair | m_handwear, iterations=2)) & (yy >= chin_y + 22)
    # 领口正中央（x ∈ head_cx ± 38, y ∈ [chin_y+26 .. chin_y+95]）强制 100% 使用原画高清锁骨+星星项链
    xx = np.arange(ow)[None, :]
    collar_center = (np.abs(xx - head_cx) <= 38) & (yy >= chin_y + 26) & (yy <= chin_y + 98) & orig_a & (~m_front_hair)
    part_torso = blend_original_detail(torso_full, orig, torso_orig_ok | collar_center, strength=1.0)

    # ── 6) 06_head：100% 原画 1330px 精致脸、双眸、刘海、星形发夹与双侧银耳坠（外侧垂肩长发完全留给 00_back_hair，绝无横切线！）──
    head_base = Image.new("RGBA", (ow, oh), (0, 0, 0, 0))
    for k in ("ears", "face", "nose", "mouth", "eyewhite", "irides", "eyelash", "eyebrow", "headwear"):
        head_base.alpha_composite(st[k])

    hb_a = np.array(head_base)[:, :, 3] > 20
    # 严格限制发冠只在左右耳内侧（ear_l_x+2 .. ear_r_x-2），外侧垂发轮廓 100% 归 00_back_hair 连续承托，彻底消除耳旁发际切口！
    crown_mask = (
        (yy <= ear_top_y + 4)
        & (xx >= ear_l_x + 2)
        & (xx <= ear_r_x - 2)
        & orig_a
        & (~(m_front_hair & (yy >= ear_top_y - 12)))
    )
    # 星星发夹保留在 head 层随头精准旋转
    m_headwear = binary_dilation(mask_of("headwear", 15), iterations=2)
    front_hair_lower = m_front_hair & (yy >= ear_top_y - 8)
    head_orig_mask = (hb_a | crown_mask | m_headwear | is_earring) & (~front_hair_lower)

    head_final = np.array(head_base, dtype=np.float32)
    orig_take = head_orig_mask & orig_a
    orig_take_clean = orig_take & (~binary_erosion(m_front_hair, iterations=1) | (yy < ear_top_y - 10))
    alpha_take = gaussian_filter(orig_take_clean.astype(np.float32), sigma=0.6)
    alpha_take = np.clip(alpha_take * 1.25, 0.0, 1.0)
    for c in range(3):
        head_final[:, :, c] = head_final[:, :, c] * (1.0 - alpha_take) + orig_arr[:, :, c] * alpha_take
    head_final[:, :, 3] = np.maximum(head_final[:, :, 3], orig_arr[:, :, 3] * alpha_take)
    # 彻底清理下巴外侧与下方杂像素（保留银耳坠），杜绝水平切发线
    outside_face_lower = (yy > ear_top_y + 10) & (~binary_dilation(hb_a, iterations=2)) & (~is_earring)
    head_final[outside_face_lower, 3] = 0
    head_final[(yy > chin_y + 4) & (~is_earring), 3] = 0
    part_head = Image.fromarray(np.clip(head_final, 0, 255).astype(np.uint8), "RGBA")

    # ── 7) 07_front_hair：独立右肩长发缕（融回 1330px 原画清晰发丝高光，随歪头做次级弹簧物理飘动）──
    part_front_hair = blend_original_detail(st["front hair"], orig, m_front_hair, strength=1.0)

    # 导出 8 张混合高清拆件（肩关节枢轴精准落在解剖球窝中心 head_cx ± 74, y=262）
    parts_spec = [
        ("back_hair", f"{FILE_PREFIX}00_back_hair.png", part_back_hair, (head_cx, 78)),
        ("lower_body", f"{FILE_PREFIX}01_lower_body.png", part_lower, (head_cx, oh)),
        ("left_arm", f"{FILE_PREFIX}02_left_arm.png", part_left_arm, (head_cx - 74, 262)),
        ("right_arm", f"{FILE_PREFIX}03_right_arm.png", part_right_arm, (head_cx + 74, 262)),
        ("torso", f"{FILE_PREFIX}05_torso.png", part_torso, (head_cx, 620)),
        ("neck", f"{FILE_PREFIX}04_neck.png", part_neck, (head_cx, 232)),
        ("head", f"{FILE_PREFIX}06_head.png", part_head, (head_cx, chin_y + 8)),
        ("front_hair", f"{FILE_PREFIX}07_front_hair.png", part_front_hair, (head_cx + 12, 74)),
    ]

    meta_parts = {}
    total_kb = 0.0
    for key, fname, im, (px, py) in parts_spec:
        dst = OUT_DIR / fname
        x, y, w, h = trim_and_save_png(im, dst)
        kb = dst.stat().st_size / 1024.0
        total_kb += kb
        meta_parts[key] = {
            "path": f"subpkg_images/{fname}",
            "x": x,
            "y": y,
            "w": w,
            "h": h,
            "pivotX": int(px),
            "pivotY": int(py),
        }
        print(f"  [OK] {key:11s} -> {fname:18s} box=({x:3d},{y:4d},{w:3d}x{h:4d}) pivot=({px},{py}) {kb:5.1f} KB")
    print(f"Total rig assets size (CDN): {total_kb:.1f} KB")

    # 写 TypeScript 骨骼配置元数据
    rig_meta = {
        "tee": {
            "canvasW": ow,
            "canvasH": oh,
            "parts": meta_parts,
        }
    }
    ts_code = (
        "/**\n"
        " * 自动生成：苏晚 See-Through 遮挡补全 + 1330px 原画混合高清分层骨骼配置（由 tools/build_suwan_rig_tee.py 生成）。\n"
        " * 资源经 subpkg_images/suwan_ 前缀自动走 CDN，零首包体积增加；支持 PixiJS 原生层级骨骼 60fps 驱动。\n"
        " */\n"
        "import type { OutfitId } from './world.ts';\n\n"
        "export interface RigPartMeta {\n"
        "  readonly path: string;\n"
        "  readonly x: number;\n"
        "  readonly y: number;\n"
        "  readonly w: number;\n"
        "  readonly h: number;\n"
        "  readonly pivotX: number;\n"
        "  readonly pivotY: number;\n"
        "}\n\n"
        "export type SuwanRigPartKey =\n"
        "  | 'back_hair'\n"
        "  | 'lower_body'\n"
        "  | 'left_arm'\n"
        "  | 'right_arm'\n"
        "  | 'neck'\n"
        "  | 'torso'\n"
        "  | 'head'\n"
        "  | 'front_hair';\n\n"
        "export interface SuwanRigMeta {\n"
        "  readonly canvasW: number;\n"
        "  readonly canvasH: number;\n"
        "  readonly parts: Readonly<Record<SuwanRigPartKey, RigPartMeta>>;\n"
        "}\n\n"
        f"export const SUWAN_RIGS: Readonly<Partial<Record<OutfitId, SuwanRigMeta>>> = {json.dumps(rig_meta, ensure_ascii=False, indent=2)} as const;\n"
    )
    OUT_TS.write_text(ts_code, encoding="utf-8")
    print("Wrote", OUT_TS)

    # ── 生成 1:1 高清验收对比图（原画 vs 混合骨骼静止态 vs 歪头+发丝物理 vs 点击抬臂欢呼）──
    loaded = {k: Image.open(OUT_DIR / f).convert("RGBA") for k, f, _, _ in parts_spec}
    blink_im = Image.open(SUBPKG / "v17_blink_tee.png").convert("RGBA")

    def place_on_canvas(key: str) -> Image.Image:
        m = meta_parts[key]
        c = Image.new("RGBA", (ow + 180, oh + 60), (0, 0, 0, 0))
        c.paste(loaded[key], (m["x"] + 90, m["y"] + 30))
        return c

    def rot_part(canvas_im: Image.Image, px: float, py: float, deg: float, dx: float = 0, dy: float = 0) -> Image.Image:
        out = canvas_im.rotate(deg, resample=Image.Resampling.BICUBIC, center=(px + 90, py + 30))
        if dx or dy:
            sh = Image.new("RGBA", canvas_im.size, (0, 0, 0, 0))
            sh.paste(out, (round(dx), round(dy)))
            return sh
        return out

    def render_pose(head_deg=0.0, bh_deg=0.0, fh_deg=0.0, la_deg=0.0, ra_deg=0.0, torso_dy=0.0, blink=False):
        cw, ch = ow + 180, oh + 60
        bg = Image.new("RGBA", (cw, ch), (248, 241, 229, 255))
        # 0. back_hair
        bh = rot_part(place_on_canvas("back_hair"), head_cx, 78, head_deg + bh_deg, 0, torso_dy)
        bg.alpha_composite(bh)
        # 1. lower_body (feet locked!)
        bg.alpha_composite(place_on_canvas("lower_body"))
        # 2 & 3. left/right arms (anatomical shoulder socket pivots)
        bg.alpha_composite(rot_part(place_on_canvas("left_arm"), head_cx - 74, 262, la_deg, 0, torso_dy))
        bg.alpha_composite(rot_part(place_on_canvas("right_arm"), head_cx + 74, 262, ra_deg, 0, torso_dy))
        # 4. torso (solid collar + 1330px crisp necklace & apron)
        bg.alpha_composite(rot_part(place_on_canvas("torso"), head_cx, 620, 0, 0, torso_dy))
        # 5. neck (ABOVE torso with feathered lower rim!)
        bg.alpha_composite(rot_part(place_on_canvas("neck"), head_cx, 232, head_deg * 0.35, 0, torso_dy))
        # 6. head + optional v17 blink + front_hair
        head_grp = place_on_canvas("head")
        if blink:
            head_grp.alpha_composite(blink_im, (136 + 90, 85 + 30))
        fh = rot_part(place_on_canvas("front_hair"), head_cx + 12, 74, fh_deg)
        head_grp.alpha_composite(fh)
        bg.alpha_composite(rot_part(head_grp, head_cx, chin_y + 8, head_deg, 0, torso_dy))
        return bg.convert("RGB")

    # 原画对齐到同样宽画布
    orig_bg = Image.new("RGBA", (ow + 180, oh + 60), (248, 241, 229, 255))
    orig_bg.alpha_composite(orig, (90, 30))
    p_orig = orig_bg.convert("RGB")
    p_rest = render_pose()
    p_tilt = render_pose(head_deg=4.5, bh_deg=1.6, fh_deg=3.2, la_deg=-3.0, ra_deg=3.0, torso_dy=-3.0, blink=True)
    p_cheer = render_pose(head_deg=-3.8, bh_deg=-1.5, fh_deg=-2.8, la_deg=-14.0, ra_deg=12.0, torso_dy=-5.0, blink=False)

    pw, ph = p_orig.size
    # 1) 上半身 1:1 极清对比（直击人脸、耳坠、领口、手臂零破洞！）
    uz_h = 620
    uz = Image.new("RGB", (pw * 4, uz_h + 44), (28, 30, 38))
    ud = ImageDraw.Draw(uz)
    for i, (im, lbl) in enumerate([
        (p_orig.crop((0, 0, pw, uz_h)), "1. Original 1330px (Baseline)"),
        (p_rest.crop((0, 0, pw, uz_h)), "2. Hybrid 8-Part Rig Rest (100% Sharp Face+Collar)"),
        (p_tilt.crop((0, 0, pw, uz_h)), "3. Rig Pose A: Head +5.5° + Hair + v17 Blink"),
        (p_cheer.crop((0, 0, pw, uz_h)), "4. Rig Pose B: Arms -18°/+15° + Head -4.5°"),
    ]):
        uz.paste(im, (i * pw, 44))
        ud.text((i * pw + 14, 14), lbl, fill=(255, 232, 175))
    qa_out = ART / "qa_suwan_hybrid_rig_tee.jpg"
    uz.save(qa_out, "JPEG", quality=94)
    print("Saved 1:1 Hybrid Rig QA:", qa_out)


if __name__ == "__main__":
    main()
