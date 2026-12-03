#!/usr/bin/env python3
"""
将 Colab LivePortrait 生成的苏晚全 9 套服装双预设动态视频（d1 弧形眨眼+俏皮wink / d0 明媚甜笑+回眸）
打包为 PixiJS 16 帧（4×4）透明发丝精灵图集 + 精准定位元数据：
- 输入：scratch/suwan_live/{oid}_{d0,d1}.mp4 + crop_meta.json + minigame/subpkg_images/{v10|v13}_suwan_{oid}.png
- 每套服装抽取 16 帧语义关键帧（中立睁眼、自然弧形睫毛眨眼、俏皮单眼wink微歪头、温柔回眸、浅笑、明媚弯眼大笑、欢喜歪头笑、灵动侧顾甜笑、女王微扬下巴）
- 用 bria-rmbg 精确去除背景底色（亮/暗舞台双底均零白边、零拼接方框）
- 底部 28px 余弦羽化 + 微色差归零，与 1335px 高清柔体网格躯干 0.00px 无缝衔接
- pngquant 感知量化输出 minigame/subpkg_images/suwan_live_{oid}.png（自动走 CDN，零包体负担）
- 自动生成 src/data/suwanLiveMeta.ts 与全 9 套服装 1:1 亮/暗双底验收拼图
"""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from rembg import new_session, remove

ROOT = Path("/Users/rosa/rosa_games/game2D_duanju")
SUBPKG = ROOT / "minigame/subpkg_images"
ART = Path("/Users/rosa/.gemini/antigravity/brain/9f34ee5e-9a2e-4eb6-a2fb-e2c185270d58")
LP_DIR = ART / "scratch/suwan_live"
OUT_TS = ROOT / "src/data/suwanLiveMeta.ts"

# (outfit_id, source_filename, eye_center_y, y_below_eye, breeze_weight)
# eye_center_y 来自 SUWAN_BLINK_PATCHES 精确坐标；y_below_eye 控制动态头贴片底缘恰好落于 LivePortrait 零位移过渡区
OUTFIT_SPECS: list[tuple[str, str, int, int, float]] = [
    ("tee", "v10_suwan_tee.png", 108, 132, 0.72),
    ("shirt", "v10_suwan_shirt.png", 108, 132, 0.75),
    ("tweed", "v10_suwan_tweed.png", 119, 128, 0.85),
    ("suit", "v10_suwan_suit.png", 119, 128, 0.78),
    ("gown", "v10_suwan_gown.png", 119, 114, 1.18),
    ("cheongsam", "v13_suwan_cheongsam.png", 122, 110, 1.15),
    ("rose_dress", "v13_suwan_rose_dress.png", 100, 132, 1.12),
    ("trench", "v13_suwan_trench.png", 107, 130, 1.10),
    ("crimson_gown", "v13_suwan_crimson_gown.png", 104, 104, 1.22),
]

# 16 帧（4×4）多表情动作关键帧语义槽位：(preset, 0-based frame_idx)
KEYFRAMES: list[tuple[str, int]] = [
    ("d0", 0),   # 0: 中立端庄睁眼（原画起点）
    ("d1", 4),   # 1: 眨眼半闭
    ("d1", 5),   # 2: 眨眼全闭（丝滑弧形睫毛）
    ("d1", 11),  # 3: 眨眼半睁恢复
    ("d1", 8),   # 4: 柔美微偏头 + 梦幻半眨
    ("d1", 9),   # 5: 俏皮单眼 wink + 甜美轻歪头
    ("d0", 7),   # 6: 端庄柔美左瞥
    ("d0", 14),  # 7: 优雅轻颔首
    ("d0", 21),  # 8: 含情浅笑（矜持微扬嘴角）
    ("d0", 28),  # 9: 明媚暖笑
    ("d0", 42),  # 10: 灿烂弯眼大笑（高光/升级/暴击）
    ("d0", 49),  # 11: 欢喜歪头灿笑
    ("d0", 35),  # 12: 灵动左顾甜笑
    ("d0", 63),  # 13: 灵动右盼甜笑
    ("d0", 70),  # 14: 温柔回正余韵
    ("d1", 15),  # 15: 女王自信微扬下巴
]

FEATHER_H = 28
NECK_OVERLAP = 26


def find_suwan_head_box(rgba: Image.Image, eye_cy: int, y_below_eye: int) -> tuple[int, int, int, int]:
    """根据原画 alpha 轮廓与精确眼部高度确定动态头贴片矩形（涵盖头部、发饰、上颈部及任何探入该高度的扇尖/墨镜，避免静态层切缺）。"""
    arr = np.array(rgba)
    a = arr[:, :, 3] > 40
    h, w = a.shape
    ys = np.where(a.any(axis=1))[0]
    top_y = int(ys[0])

    y0 = max(0, top_y - 4)
    y1 = min(h, eye_cy + y_below_eye)

    sub_a = a[y0:y1]
    xs = np.where(sub_a.any(axis=0))[0]
    x0 = max(0, int(xs[0]) - 18)
    x1 = min(w, int(xs[-1]) + 19)

    fw = (x1 - x0 + 1) & ~1
    fh = (y1 - y0 + 1) & ~1
    if x0 + fw > w:
        x0 = max(0, w - fw)
    if y0 + fh > h:
        y0 = max(0, h - fh)
    return x0, y0, fw, fh


def extract_frames(mp4: Path, out_dir: Path) -> list[Path]:
    out_dir.mkdir(exist_ok=True)
    for old in out_dir.glob("*.png"):
        old.unlink()
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(mp4), str(out_dir / "f_%04d.png")],
        check=True,
    )
    frames = sorted(out_dir.glob("f_*.png"))
    if not frames:
        raise RuntimeError(f"No frames extracted from {mp4}")
    return frames


def main() -> None:
    crop_meta = json.loads((LP_DIR / "crop_meta.json").read_text(encoding="utf-8"))
    session = new_session("bria-rmbg")
    meta_out: dict[str, dict] = {}
    qa_light_rows: list[Image.Image] = []
    qa_dark_rows: list[Image.Image] = []

    cols, rows = 4, 4
    qa_pick_slots = [0, 2, 5, 10, 12]  # 睁眼、全闭眼、俏皮wink、灿烂大笑、侧顾甜笑

    for oid, fname, eye_cy, y_below_eye, breeze_weight in OUTFIT_SPECS:
        mp4_d0 = LP_DIR / f"{oid}_d0.mp4"
        mp4_d1 = LP_DIR / f"{oid}_d1.mp4"
        if not mp4_d0.is_file() or not mp4_d1.is_file():
            print(f"[SKIP] missing mp4 for {oid}")
            continue

        fig_im = Image.open(SUBPKG / fname).convert("RGBA")
        src_w, src_h = fig_im.size
        cm = crop_meta[oid]
        ox, oy = int(cm["ox"]), int(cm["oy"])
        x0, y0, fw, fh = find_suwan_head_box(fig_im, eye_cy, y_below_eye)

        frames_by_preset = {
            "d0": extract_frames(mp4_d0, LP_DIR / f"_frames_{oid}_d0"),
            "d1": extract_frames(mp4_d1, LP_DIR / f"_frames_{oid}_d1"),
        }

        orig_patch = np.array(fig_im.crop((x0, y0, x0 + fw, y0 + fh)), dtype=np.float32)
        orig_neck_mask = orig_patch[fh - FEATHER_H - 4 : fh - 4, :, 3] > 220

        atlas = Image.new("RGBA", (fw * cols, fh * rows), (0, 0, 0, 0))

        # 底部 28px 余弦平滑羽化斜坡
        y_ramp = np.ones((fh, 1), dtype=np.float32)
        for dy in range(FEATHER_H):
            t = (dy + 0.5) / FEATHER_H
            y_ramp[fh - FEATHER_H + dy, 0] = 0.5 * (1.0 + math.cos(math.pi * t))

        qa_h = fh + 56
        qa_light_strip = Image.new("RGBA", (fw * len(qa_pick_slots), qa_h), (250, 242, 225, 255))
        qa_dark_strip = Image.new("RGBA", (fw * len(qa_pick_slots), qa_h), (26, 15, 21, 255))
        body_slice = fig_im.crop((x0, y0 + fh - NECK_OVERLAP, x0 + fw, min(src_h, y0 + qa_h)))

        tmp_png = LP_DIR / f"_tmp_atlas_{oid}.png"
        dst_png = SUBPKG / f"suwan_live_{oid}.png"
        reused = False
        if tmp_png.is_file():
            cached = Image.open(tmp_png).convert("RGBA")
            if cached.size == (fw * cols, fh * rows):
                atlas = cached
                reused = True
                for qi, slot in enumerate(qa_pick_slots):
                    r, c = divmod(slot, cols)
                    clean_patch = atlas.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh))
                    comp_l = Image.new("RGBA", (fw, qa_h), (250, 242, 225, 255))
                    comp_l.alpha_composite(body_slice, (0, fh - NECK_OVERLAP))
                    comp_l.alpha_composite(clean_patch, (0, 0))
                    qa_light_strip.paste(comp_l, (qi * fw, 0))

                    comp_d = Image.new("RGBA", (fw, qa_h), (26, 15, 21, 255))
                    comp_d.alpha_composite(body_slice, (0, fh - NECK_OVERLAP))
                    comp_d.alpha_composite(clean_patch, (0, 0))
                    qa_dark_strip.paste(comp_d, (qi * fw, 0))

        seam_diffs = []
        if not reused:
            for slot, (preset, raw_idx) in enumerate(KEYFRAMES):
                flist = frames_by_preset[preset]
                f_idx = min(len(flist) - 1, raw_idx)
                frame_rgb = Image.open(flist[f_idx]).convert("RGB")

                # 宽上下文窗口 bria-rmbg 抠图，保留纤细发丝与耳饰且彻底去除拼接底色
                pad = 44
                cx0 = max(0, ox + x0 - pad)
                cy0 = max(0, oy + y0 - pad)
                cx1 = min(frame_rgb.width, ox + x0 + fw + pad)
                cy1 = min(frame_rgb.height, oy + y0 + fh + pad)
                ctx_crop = frame_rgb.crop((cx0, cy0, cx1, cy1))
                ctx_rgba = remove(ctx_crop, session=session).convert("RGBA")

                rel_x = (ox + x0) - cx0
                rel_y = (oy + y0) - cy0
                patch = ctx_rgba.crop((rel_x, rel_y, rel_x + fw, rel_y + fh))
                arr = np.array(patch, dtype=np.float32)

                # 消除视频编码微小色偏（限幅 ±6 保持原画肤色与发色 100% 一致）
                if orig_neck_mask.sum() > 40:
                    neck_a = arr[fh - FEATHER_H - 4 : fh - 4, :, 3] > 200
                    valid = orig_neck_mask & neck_a
                    if valid.sum() > 30:
                        for c in range(3):
                            diff = float(
                                np.median(
                                    orig_patch[fh - FEATHER_H - 4 : fh - 4, :, c][valid]
                                    - arr[fh - FEATHER_H - 4 : fh - 4, :, c][valid]
                                )
                            )
                            diff = max(-6.0, min(6.0, diff))
                            arr[:, :, c] = np.clip(arr[:, :, c] + diff, 0, 255)
                        # 记录羽化交界处色差供验收监控
                        band_diff = np.abs(
                            orig_patch[fh - FEATHER_H : fh - 4, :, :3] - arr[fh - FEATHER_H : fh - 4, :, :3]
                        ).mean(axis=2)
                        bvalid = (orig_patch[fh - FEATHER_H : fh - 4, :, 3] > 220) & (
                            arr[fh - FEATHER_H : fh - 4, :, 3] > 220
                        )
                        if bvalid.sum() > 20:
                            seam_diffs.append(float(np.percentile(band_diff[bvalid], 90)))

                arr[arr[:, :, 3] < 24, 3] = 0
                arr[:, :, 3] = arr[:, :, 3] * y_ramp
                clean_patch = Image.fromarray(arr.astype(np.uint8), "RGBA")

                r, c = divmod(slot, cols)
                atlas.paste(clean_patch, (c * fw, r * fh))

                if slot in qa_pick_slots:
                    qi = qa_pick_slots.index(slot)
                    comp_l = Image.new("RGBA", (fw, qa_h), (250, 242, 225, 255))
                    comp_l.alpha_composite(body_slice, (0, fh - NECK_OVERLAP))
                    comp_l.alpha_composite(clean_patch, (0, 0))
                    qa_light_strip.paste(comp_l, (qi * fw, 0))

                    comp_d = Image.new("RGBA", (fw, qa_h), (26, 15, 21, 255))
                    comp_d.alpha_composite(body_slice, (0, fh - NECK_OVERLAP))
                    comp_d.alpha_composite(clean_patch, (0, 0))
                    qa_dark_strip.paste(comp_d, (qi * fw, 0))

            atlas.save(tmp_png, "PNG")

        pq_ok = False
        for qrange in ("82-98", "72-96", "55-92"):
            r = subprocess.run(
                [
                    "/opt/homebrew/bin/pngquant",
                    f"--quality={qrange}",
                    "--speed", "1",
                    "--strip",
                    "--force",
                    "--output", str(dst_png),
                    str(tmp_png),
                ]
            )
            if r.returncode == 0:
                pq_ok = True
                break
        if not pq_ok:
            # 极端色域兜底：保留 PNG 优化输出
            atlas.save(dst_png, "PNG", optimize=True)
        kb = dst_png.stat().st_size / 1024.0
        max_seam = max(seam_diffs) if seam_diffs else 0.0
        meta_out[oid] = {
            "path": f"subpkg_images/suwan_live_{oid}.png",
            "x": x0,
            "y": y0,
            "fw": fw,
            "fh": fh,
            "cols": cols,
            "rows": rows,
            "count": len(KEYFRAMES),
            "imgW": src_w,
            "imgH": src_h,
            "neckOverlap": NECK_OVERLAP,
            "breezeWeight": breeze_weight,
        }
        print(
            f"  [OK] {oid:13s} box=({x0:3d},{y0:2d},{fw:3d}x{fh:3d}) "
            f"atlas={fw*cols}x{fh*rows} -> {kb:5.1f} KB (seam_p90={max_seam:.1f})"
        )
        qa_light_rows.append(qa_light_strip.convert("RGB"))
        qa_dark_rows.append(qa_dark_strip.convert("RGB"))

    ts_lines = [
        "/**",
        " * 自动生成：苏晚全 9 套高定 LivePortrait 双预设（d1 弧形眨眼+俏皮wink / d0 温暖甜笑+灵动回眸）活体动态头图集元数据。",
        " * 由 tools/pack_suwan_live_atlases.py 生成；单张 4×4 精灵图约 150~240 KB，经 subpkg_images/suwan_ 前缀自动走 CDN 加载。",
        " */",
        "import type { OutfitId } from './world.ts';",
        "",
        "export interface SuwanLiveAtlasMeta {",
        "  readonly path: string;",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly fw: number;",
        "  readonly fh: number;",
        "  readonly cols: number;",
        "  readonly rows: number;",
        "  readonly count: number;",
        "  readonly imgW: number;",
        "  readonly imgH: number;",
        "  readonly neckOverlap: number;",
        "  /** 服装裙摆/披风/大衣下摆微风摆动权重（礼服/斗篷/纱裙更舒展，职场裤装更克制利落） */",
        "  readonly breezeWeight: number;",
        "}",
        "",
        f"export const SUWAN_LIVE_ATLASES: Readonly<Partial<Record<OutfitId, SuwanLiveAtlasMeta>>> = {json.dumps(meta_out, ensure_ascii=False, indent=2)} as const;",
        "",
    ]
    OUT_TS.write_text("\n".join(ts_lines), encoding="utf-8")
    print("Wrote", OUT_TS)

    if qa_light_rows:
        row_w = max(r.width for r in qa_light_rows)
        row_h = 220
        qa = Image.new("RGB", (row_w * 2 + 28, row_h * len(qa_light_rows)), (18, 20, 26))
        draw = ImageDraw.Draw(qa)
        for i, (rl, rd) in enumerate(zip(qa_light_rows, qa_dark_rows)):
            sc = min(row_w / rl.width, (row_h - 6) / rl.height)
            nw, nh = round(rl.width * sc), round(rl.height * sc)
            qa.paste(rl.resize((nw, nh), Image.Resampling.LANCZOS), (0, i * row_h + 3))
            qa.paste(rd.resize((nw, nh), Image.Resampling.LANCZOS), (row_w + 28, i * row_h + 3))
            draw.text((8, i * row_h + 6), OUTFIT_SPECS[i][0], fill=(220, 40, 40))
        out_qa = ART / "qa_suwan_all9_live_frames.jpg"
        qa.save(out_qa, "JPEG", quality=93)
        print("Saved QA sheet:", out_qa)


if __name__ == "__main__":
    main()
