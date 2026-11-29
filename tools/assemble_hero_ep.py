#!/usr/bin/env python3
"""Universal MiniMax-H3 Hero Episode Post-Processor & QA Sheet Builder.

Usage:
  .venv/bin/python tools/assemble_hero_ep.py \
    --id luyu_b5 \
    --shot /path/to/shot1.mp4 \
    [--shot /path/to/shot2.mp4] \
    --subs '[[0.2, 1.9, "扣好啦，还不松手？"], [2.2, 4.9, "七年前就该牵你，今晚补上。"]]' \
    --out-sub /path/to/luyu_b5_h3_sub.mp4 \
    --qa-dir /path/to/scratch
"""
from __future__ import annotations

import argparse
import json
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 720, 1280, 24
FONT = "/System/Library/Fonts/STHeiti Medium.ttc"


def wrap(text: str, d: ImageDraw.ImageDraw, f: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    if d.textlength(text, font=f) <= max_w:
        return [text]
    mid = len(text) / 2
    cuts = [i + 1 for i, ch in enumerate(text[:-1]) if ch in "，。！？、；：…—" and abs(i + 1 - mid) <= len(text) / 3]
    cut = min(cuts, key=lambda i: abs(i - mid)) if cuts else round(mid)
    return [text[:cut], text[cut:]]


def text_png(text: str, path: Path, size: int = 40, y: float = 0.80) -> None:
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, size)
    lines = wrap(text, d, f, W - 64)
    yy = int(H * y) - (len(lines) - 1) * (size + 12)
    for ln in lines:
        x = (W - d.textlength(ln, font=f)) / 2
        d.text((x, yy), ln, font=f, fill=(255, 255, 255, 255), stroke_width=3, stroke_fill=(0, 0, 0, 220))
        yy += size + 12
    im.save(str(path))


def get_dur(p: Path) -> float:
    return float(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
            capture_output=True, text=True, check=True,
        ).stdout.strip()
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True)
    ap.add_argument("--shot", action="append", required=True)
    ap.add_argument("--subs", default="[]", help="JSON array of [start, end, text]")
    ap.add_argument("--fade", type=float, default=0.40)
    ap.add_argument("--out-sub", required=True)
    ap.add_argument("--out-game", default="", help="Optional minigame/videos/<id>.mp4 path")
    ap.add_argument("--qa-dir", required=True)
    args = ap.parse_args()

    shots = [Path(s).resolve() for s in args.shot]
    subs = json.loads(args.subs)
    out_sub = Path(args.out_sub).resolve()
    qa_dir = Path(args.qa_dir).resolve()
    qa_dir.mkdir(parents=True, exist_ok=True)
    out_sub.parent.mkdir(parents=True, exist_ok=True)

    tmp = Path(tempfile.mkdtemp(prefix=f"ep_{args.id}_"))
    inputs: list[str] = []
    filters: list[str] = []

    for i, sh in enumerate(shots):
        inputs += ["-i", str(sh)]
        filters.append(f"[{i}:v]scale={W}:{H}:flags=lanczos,cas=0.2,setsar=1,fps={FPS},settb=1/{FPS}[v{i}]")
        filters.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}]")

    if len(shots) == 1:
        vcur, acur = "v0", "a0"
    else:
        vcur, acur = "v0", "a0"
        cum_dur = get_dur(shots[0])
        for i in range(1, len(shots)):
            offset = round(max(0.5, cum_dur - args.fade), 3)
            vnxt, anxt = f"vx{i}", f"ax{i}"
            filters.append(f"[{vcur}][v{i}]xfade=transition=fade:duration={args.fade}:offset={offset}[{vnxt}]")
            filters.append(f"[{acur}][a{i}]acrossfade=d={args.fade}:c1=tri:c2=tri[{anxt}]")
            vcur, acur = vnxt, anxt
            cum_dur = offset + get_dur(shots[i])

    idx = len(shots)
    for k, (a, b, txt) in enumerate(subs):
        p = tmp / f"sub_{k}.png"
        text_png(txt, p)
        inputs += ["-i", str(p)]
        filters.append(f"[{vcur}][{idx}:v]overlay=0:0:enable='gte(t,{a})*lt(t,{b})'[vo{k}]")
        vcur, idx = f"vo{k}", idx + 1

    filters.append(f"[{acur}]loudnorm=I=-16:TP=-1.5:LRA=11[afinal]")

    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", *inputs,
            "-filter_complex", ";".join(filters),
            "-map", f"[{vcur}]", "-map", "[afinal]",
            "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "19",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
            str(out_sub),
        ],
        check=True,
    )
    tdur = get_dur(out_sub)
    print(f"[OK] {out_sub.name}: {out_sub.stat().st_size/1048576:.2f} MB, {tdur:.2f}s")

    if args.out_game:
        out_game = Path(args.out_game).resolve()
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error", "-i", str(out_sub),
                "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "23", "-preset", "medium",
                "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
                str(out_game),
            ],
            check=True,
        )
        print(f"[OK] Game MP4 {out_game.name}: {out_game.stat().st_size/1048576:.2f} MB")

    sheet = qa_dir / f"{args.id}_qa_sheet.jpg"
    mp3 = qa_dir / f"{args.id}_qa.mp3"
    fps_val = 12.0 / max(tdur, 1.0)
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(out_sub),
            "-vf", f"fps={fps_val:.4f},scale=240:-1,tile=4x3",
            "-frames:v", "1", str(sheet),
        ],
        check=True,
    )
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(out_sub), "-vn", "-b:a", "128k", str(mp3)], check=True)
    print(f"[QA] Sheet={sheet} Audio={mp3}")


if __name__ == "__main__":
    main()
