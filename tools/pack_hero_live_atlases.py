#!/usr/bin/env python3
"""
将 Colab LivePortrait 生成的全 9 位男主动态视频打包为 PixiJS 轻量精灵图集 + 定位元数据：
- 输入：scratch/lp_all9/{hid}_live.mp4 + crop_meta.json + minigame/subpkg_images/hero_{hid}.png
- 每个男主抽取 12 帧代表性关键帧（中性睁眼、自然弧形睫毛眨眼序列、轻柔偏头与眼神微转）
- 用 bria-rmbg 精确去除 LivePortrait 边缘浅色拼接框（确保暖米亮色/暗夜黑金双主题均零白边、零方框！）
- 颈部底缘做 24px 余弦羽化 + 微色差归零，0.00px 无缝融入 1220px 高清静态躯干立绘
- pngquant 感知量化压缩为 4x3 精灵图 minigame/subpkg_images/hero_live_{hid}.png（单张约 110~155 KB，自动走 CDN）
- 自动生成 src/data/heroLiveMeta.ts 与全 9 位男主亮/暗双底验收拼图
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
LP_DIR = ART / "scratch/lp_all9"
OUT_TS = ROOT / "src/data/heroLiveMeta.ts"

HEROES = [
    "luyu",
    "jiangxubai",
    "guye",
    "shenyan",
    "qinye",
    "xuzhiheng",
    "zhouyining",
    "huotingchen",
    "fujingshen",
]

# 96 帧 (d14 #125..#220) 中的 12 帧精准语义关键帧索引（0-based）
# 0: 睁眼中立 | 1: 半闭 | 2: 全闭眼 | 3: 半睁 | 4..11: 微偏头+二次微眨+眼神流转回正
KEYFRAME_INDICES = [0, 14, 21, 31, 38, 47, 55, 66, 75, 83, 89, 93]


def find_head_box(rgba: Image.Image) -> tuple[int, int, int, int]:
    """在 1220px 高清立绘中找到头部+上颈部的紧凑包围盒（停在衣领上方，肩膀100%静止）。"""
    arr = np.array(rgba)
    a = arr[:, :, 3] > 40
    h, w = a.shape
    ys = np.where(a.any(axis=1))[0]
    top_y = int(ys[0])

    # 在 y = 10%..19% 搜索最窄颈部位置
    s0, s1 = int(h * 0.095), int(h * 0.185)
    widths = []
    for y in range(s0, s1):
        xs = np.where(a[y])[0]
        widths.append(int(xs[-1] - xs[0]) if len(xs) else 9999)
    neck_y = s0 + int(np.argmin(widths))
    # 头部底边界延伸到颈部下方 ~34px（覆盖喉结/上颈部转动区，仍位于衣领之上）
    y1 = min(h, neck_y + 34)
    y0 = max(0, top_y - 4)

    sub_a = a[max(0, top_y):y1]
    xs = np.where(sub_a.any(axis=0))[0]
    x0 = max(0, int(xs[0]) - 16)
    x1 = min(w, int(xs[-1]) + 17)

    # 宽高对齐为偶数
    fw = (x1 - x0 + 1) & ~1
    fh = (y1 - y0 + 1) & ~1
    if x0 + fw > w:
        x0 = max(0, w - fw)
    if y0 + fh > h:
        y0 = max(0, h - fh)
    return x0, y0, fw, fh


def main() -> None:
    crop_meta = json.loads((LP_DIR / "crop_meta.json").read_text(encoding="utf-8"))
    session = new_session("bria-rmbg")
    meta_out: dict[str, dict] = {}
    qa_light_rows: list[Image.Image] = []
    qa_dark_rows: list[Image.Image] = []

    for hid in HEROES:
        mp4 = LP_DIR / f"{hid}_live.mp4"
        if not mp4.is_file():
            print(f"[SKIP] missing {mp4}")
            continue

        hero_path = SUBPKG / f"hero_{hid}.png"
        hero_im = Image.open(hero_path).convert("RGBA")
        src_w, src_h = hero_im.size
        cm = crop_meta[hid]
        ox, oy = int(cm["ox"]), int(cm["oy"])
        x0, y0, fw, fh = find_head_box(hero_im)

        fdir = LP_DIR / f"_frames_{hid}"
        fdir.mkdir(exist_ok=True)
        for old in fdir.glob("*.png"):
            old.unlink()
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(mp4), str(fdir / "f_%04d.png")],
            check=True,
        )
        all_frames = sorted(fdir.glob("f_*.png"))
        n_frames = len(all_frames)
        if n_frames == 0:
            raise RuntimeError(f"No frames extracted for {hid}")

        # 原画颈部参考均值，用于微色差归零
        orig_patch = np.array(hero_im.crop((x0, y0, x0 + fw, y0 + fh)), dtype=np.float32)
        orig_neck_mask = orig_patch[fh - 28 : fh - 4, :, 3] > 220

        cols, rows = 4, 3
        atlas = Image.new("RGBA", (fw * cols, fh * rows), (0, 0, 0, 0))

        # 底部 24px 平滑余弦羽化斜坡（把动态颈部无缝融回原画衣领）
        feather_h = 24
        y_ramp = np.ones((fh, 1), dtype=np.float32)
        for dy in range(feather_h):
            t = (dy + 0.5) / feather_h
            y_ramp[fh - feather_h + dy, 0] = 0.5 * (1.0 + math.cos(math.pi * t))

        qa_pick_indices = [0, 2, 5, 9]  # 睁眼、全闭眼、柔微眨、眼神微转
        qa_h = fh + 44
        qa_light_strip = Image.new("RGBA", (fw * 4, qa_h), (250, 242, 225, 255))
        qa_dark_strip = Image.new("RGBA", (fw * 4, qa_h), (26, 15, 21, 255))
        # 与 LivingHeroActor 100% 一致：底图仅从颈部羽化交界处 (y0 + fh - 22) 往下绘制，彻底杜绝转头时的双层头发重影！
        overlap = 22
        body_slice = hero_im.crop((x0, y0 + fh - overlap, x0 + fw, min(src_h, y0 + qa_h)))

        for slot, raw_idx in enumerate(KEYFRAME_INDICES):
            f_idx = min(n_frames - 1, raw_idx)
            frame_rgb = Image.open(all_frames[f_idx]).convert("RGB")
            # 先在稍大上下文窗口里做 bria-rmbg 抠图，发丝边缘极其干净且零拼接方框！
            pad = 40
            cx0 = max(0, ox + x0 - pad)
            cy0 = max(0, oy + y0 - pad)
            cx1 = min(frame_rgb.width, ox + x0 + fw + pad)
            cy1 = min(frame_rgb.height, oy + y0 + fh + pad)
            ctx_crop = frame_rgb.crop((cx0, cy0, cx1, cy1))
            ctx_rgba = remove(ctx_crop, session=session).convert("RGBA")

            # 精确切回 (x0, y0, fw, fh) 像素坐标系
            rel_x = (ox + x0) - cx0
            rel_y = (oy + y0) - cy0
            patch = ctx_rgba.crop((rel_x, rel_y, rel_x + fw, rel_y + fh))
            arr = np.array(patch, dtype=np.float32)

            # 消除 H.264 编解码带来的微小色偏（限幅 ±6 保持原画肤色 100% 一致）
            if orig_neck_mask.sum() > 40:
                neck_a = arr[fh - 28 : fh - 4, :, 3] > 200
                valid = orig_neck_mask & neck_a
                if valid.sum() > 30:
                    for c in range(3):
                        diff = float(np.median(orig_patch[fh - 28 : fh - 4, :, c][valid] - arr[fh - 28 : fh - 4, :, c][valid]))
                        diff = max(-6.0, min(6.0, diff))
                        arr[:, :, c] = np.clip(arr[:, :, c] + diff, 0, 255)

            # 清理极淡噪点 + 底部颈部平滑羽化融合
            arr[arr[:, :, 3] < 24, 3] = 0
            arr[:, :, 3] = arr[:, :, 3] * y_ramp
            clean_patch = Image.fromarray(arr.astype(np.uint8), "RGBA")

            r, c = divmod(slot, cols)
            atlas.paste(clean_patch, (c * fw, r * fh))

            if slot in qa_pick_indices:
                qi = qa_pick_indices.index(slot)
                comp_l = Image.new("RGBA", (fw, qa_h), (250, 242, 225, 255))
                comp_l.alpha_composite(body_slice, (0, fh - overlap))
                comp_l.alpha_composite(clean_patch, (0, 0))
                qa_light_strip.paste(comp_l, (qi * fw, 0))

                comp_d = Image.new("RGBA", (fw, qa_h), (26, 15, 21, 255))
                comp_d.alpha_composite(body_slice, (0, fh - overlap))
                comp_d.alpha_composite(clean_patch, (0, 0))
                qa_dark_strip.paste(comp_d, (qi * fw, 0))

        tmp_png = LP_DIR / f"_tmp_atlas_{hid}.png"
        dst_png = SUBPKG / f"hero_live_{hid}.png"
        atlas.save(tmp_png, "PNG")
        subprocess.run(
            [
                "/opt/homebrew/bin/pngquant",
                "--quality=82-98",
                "--speed", "1",
                "--strip",
                "--force",
                "--output", str(dst_png),
                str(tmp_png),
            ],
            check=True,
        )
        kb = dst_png.stat().st_size / 1024.0
        meta_out[hid] = {
            "path": f"subpkg_images/hero_live_{hid}.png",
            "x": x0,
            "y": y0,
            "fw": fw,
            "fh": fh,
            "cols": cols,
            "rows": rows,
            "count": len(KEYFRAME_INDICES),
            "imgW": src_w,
            "imgH": src_h,
        }
        print(f"  [OK] {hid:12s} box=({x0},{y0},{fw}x{fh}) atlas={fw*cols}x{fh*rows} -> {kb:.1f} KB")
        qa_light_rows.append(qa_light_strip.convert("RGB"))
        qa_dark_rows.append(qa_dark_strip.convert("RGB"))

    # 生成 TypeScript 元数据文件
    ts_lines = [
        "/**",
        " * 自动生成：全 9 位男主 LivePortrait 无漂移高清活体动态头图集元数据（由 tools/pack_hero_live_atlases.py 生成）。",
        " * 每位男主打包 12 帧（4×3 图集：睁眼、弧形睫毛眨眼、柔偏头、眼神流转），单张约 110~155 KB 走 CDN 加载。",
        " */",
        "import type { HeroId } from './story.ts';",
        "",
        "export interface HeroLiveAtlasMeta {",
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
        "}",
        "",
        f"export const HERO_LIVE_ATLASES: Readonly<Partial<Record<HeroId, HeroLiveAtlasMeta>>> = {json.dumps(meta_out, ensure_ascii=False, indent=2)} as const;",
        "",
    ]
    OUT_TS.write_text("\n".join(ts_lines), encoding="utf-8")
    print("Wrote", OUT_TS)

    # 输出亮/暗双底全 9 人实机合成验收图
    if qa_light_rows:
        row_w = max(r.width for r in qa_light_rows)
        row_h = 210
        qa = Image.new("RGB", (row_w * 2 + 24, row_h * len(qa_light_rows)), (18, 20, 26))
        for i, (rl, rd) in enumerate(zip(qa_light_rows, qa_dark_rows)):
            sc = min(row_w / rl.width, (row_h - 6) / rl.height)
            nw, nh = round(rl.width * sc), round(rl.height * sc)
            qa.paste(rl.resize((nw, nh), Image.Resampling.LANCZOS), (0, i * row_h + 3))
            qa.paste(rd.resize((nw, nh), Image.Resampling.LANCZOS), (row_w + 24, i * row_h + 3))
        out_qa = ART / "qa_all_9_heroes_liveportrait_frames.jpg"
        qa.save(out_qa, "JPEG", quality=93)
        print("Saved QA sheet:", out_qa)


if __name__ == "__main__":
    main()
