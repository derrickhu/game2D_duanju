#!/usr/bin/env python3
"""通用本机 CLI：远程调用 Colab 2D 美术拆层与微动效工作站（See-Through / BiRefNet / LivePortrait / Qwen-Image-Layered）。

首次绑定 Colab 隧道地址（只需贴一次，后续自动读取 ~/.config/studio_2d/endpoint.json）：
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/studio_2d.py \
    --save-endpoint "https://xxxx.trycloudflare.com" --token "<TOKEN>"

1. See-Through 角色立绘自动拆层（输出 PSD + 全部分层透明 PNG + layers.json + preview_grid.jpg）：
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/studio_2d.py --mode seethrough \
    --image character.png --output-dir out/layered_char

2. BiRefNet 发丝级超高精度抠图（直接输出无损透明 PNG，L4/A100 可加 --hr 2048px）：
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/studio_2d.py --mode birefnet \
    --image raw_sprite.jpg --output cutout.png

3. LivePortrait 静态头像/半身立绘微动效驱动（内置驱动模板 d0/d1/d14 或自定义驱动视频）：
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/studio_2d.py --mode liveportrait \
    --image portrait.png --driving-preset d1 --output idle.mp4

4. Qwen-Image-Layered 通用场景/UI/门店图拆层（需 Colab L4/A100 并勾选 ENABLE_QWEN_LAYERED）：
  python3 ~/.cursor/skills/colab-gpu-studio/scripts/studio_2d.py --mode qwen_layered \
    --image scene.jpg --prompt "clean layered game interior" --output-dir out/scene_layers
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

CFG_FILE = Path.home() / ".config" / "studio_2d" / "endpoint.json"


class Studio2DError(RuntimeError):
    pass


def load_endpoint(explicit_url: str | None, explicit_token: str | None) -> tuple[str, str]:
    url = (explicit_url or os.environ.get("STUDIO2D_ENDPOINT") or "").strip()
    token = (explicit_token or os.environ.get("STUDIO2D_TOKEN") or "").strip()
    if (not url or not token) and CFG_FILE.is_file():
        saved = json.loads(CFG_FILE.read_text(encoding="utf-8"))
        url = url or saved.get("endpoint", "").strip()
        token = token or saved.get("token", "").strip()
    if not url or not token:
        raise Studio2DError(
            "缺少 Colab STUDIO2D_ENDPOINT 或 STUDIO2D_TOKEN。\n"
            "请先在 Colab 运行 colab_2d_studio.ipynb，然后执行：\n"
            "  python3 studio_2d.py --save-endpoint https://xxxx.trycloudflare.com --token <TOKEN>"
        )
    return url.rstrip("/"), token


def _opener() -> urllib.request.OpenerDirector:
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or os.environ.get("HTTP_PROXY")
    if proxy:
        return urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    return urllib.request.build_opener()


def api_json(method: str, url: str, token: str, payload: dict | None = None, timeout: int = 90) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json", "User-Agent": "dev-skill-studio2d-cli/1.0"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    last_err = None
    for attempt in range(4):
        try:
            with _opener().open(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (502, 503, 504, 524) and attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
            detail = e.read().decode("utf-8", errors="replace")[:800]
            raise Studio2DError(f"HTTP {e.code}: {detail}") from e
        except Exception as e:
            last_err = e
            if attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
    raise Studio2DError(
        f"网络请求失败（若本机需代理访问 trycloudflare.com，请带 HTTPS_PROXY=http://127.0.0.1:7897）: {last_err}"
    ) from last_err


def download_file(url: str, token: str, dest: Path, timeout: int = 300) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {token}", "User-Agent": "dev-skill-studio2d-cli/1.0"},
        method="GET",
    )
    with _opener().open(req, timeout=timeout) as resp, tmp.open("wb") as f:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            f.write(chunk)
    size = tmp.stat().st_size
    if size < 128:
        tmp.unlink(missing_ok=True)
        raise Studio2DError(f"下载文件异常（{size} bytes）")
    tmp.replace(dest)
    return size


def b64_file(p: str) -> tuple[str, str]:
    path = Path(p).expanduser().resolve()
    if not path.is_file():
        raise Studio2DError(f"文件不存在: {path}")
    return path.suffix.lower() or ".png", base64.b64encode(path.read_bytes()).decode("ascii")


def unpack_local_psd(psd_path: Path, out_dir: Path) -> None:
    """在本机用 psd-tools 解包 Colab 回传的原始 .psd，输出 layers/*.png、layers.json 与棋盘格预览图（零 Colab RAM 风险）。"""
    try:
        from PIL import Image, ImageDraw
        from psd_tools import PSDImage
    except ImportError:
        print(f"提示：已保存原始 PSD -> {psd_path}（若需自动拆 PNG，请在本机安装 pip install psd-tools pillow）")
        return

    psd = PSDImage.open(str(psd_path))
    layers_dir = out_dir / "layers"
    layers_dir.mkdir(parents=True, exist_ok=True)
    flat_layers = []

    def walk(node, prefix=""):
        for child in node:
            if child.is_group():
                walk(child, prefix=f"{prefix}{child.name}/" if child.name else prefix)
            else:
                flat_layers.append((f"{prefix}{child.name}", child))

    walk(psd)
    meta = []
    saved = []
    for idx, (full_name, layer) in enumerate(flat_layers):
        rgba = layer.composite()
        if rgba is None or rgba.width == 0 or rgba.height == 0:
            continue
        rgba = rgba.convert("RGBA")
        bbox = rgba.getbbox()
        if bbox is None:
            continue
        sname = re.sub(r"[^0-9A-Za-z_\-\u4e00-\u9fff]+", "_", (full_name or "").strip()).strip("_") or f"layer_{idx:02d}"
        fname = f"{idx:02d}_{sname}.png"
        cropped = rgba.crop(bbox)
        left, top = int(layer.left + bbox[0]), int(layer.top + bbox[1])
        cropped.save(layers_dir / fname, "PNG")
        info = {
            "index": idx,
            "name": full_name or sname,
            "file": f"layers/{fname}",
            "left": left,
            "top": top,
            "width": int(cropped.width),
            "height": int(cropped.height),
            "canvas_width": int(psd.width),
            "canvas_height": int(psd.height),
            "visible": bool(layer.visible),
            "opacity": int(layer.opacity),
        }
        meta.append(info)
        saved.append((info, cropped))

    (out_dir / "layers.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    if saved:
        cols = min(5, max(1, math.ceil(math.sqrt(len(saved)))))
        rows = math.ceil(len(saved) / cols)
        cw, ch = 280, 360
        grid = Image.new("RGB", (cols * cw, rows * ch), (32, 35, 44))
        draw = ImageDraw.Draw(grid)
        tile = Image.new("RGBA", (cw - 14, ch - 40), (112, 116, 126, 255))
        td = ImageDraw.Draw(tile)
        for yy in range(0, tile.height, 16):
            for xx in range(0, tile.width, 16):
                if ((xx // 16) + (yy // 16)) % 2 == 0:
                    td.rectangle([xx, yy, xx + 15, yy + 15], fill=(134, 138, 148, 255))
        for i, (info, im) in enumerate(saved):
            cell = tile.copy()
            sc = min((cell.width - 10) / max(1, im.width), (cell.height - 10) / max(1, im.height))
            nw, nh = max(1, round(im.width * sc)), max(1, round(im.height * sc))
            cell.alpha_composite(im.resize((nw, nh), Image.Resampling.LANCZOS), ((cell.width - nw) // 2, (cell.height - nh) // 2))
            ox, oy = (i % cols) * cw + 7, (i // cols) * ch + 7
            grid.paste(cell.convert("RGB"), (ox, oy))
            draw.text((ox + 2, oy + cell.height + 4), f"#{info['index']:02d} {info['name']}"[:32], fill=(255, 232, 175))
        grid.save(out_dir / "preview_grid.jpg", "JPEG", quality=92)
    print(f"本机已解包 PSD（{psd.width}x{psd.height}），共 {len(meta)} 个图层 -> {out_dir}")
    for ly in meta:
        print(f"  [{ly['index']:02d}] {ly['name']} ({ly['width']}x{ly['height']} @ {ly['left']},{ly['top']})")


def main() -> int:
    ap = argparse.ArgumentParser(description="调用 Colab 2D 美术拆层与微动效工作站")
    ap.add_argument("--endpoint", help="Colab trycloudflare 地址")
    ap.add_argument("--token", help="Colab 打印的 STUDIO2D_TOKEN")
    ap.add_argument("--save-endpoint", help="保存端点到 ~/.config/studio_2d/endpoint.json 并探活")
    ap.add_argument("--health", action="store_true", help="检查 Colab 服务连通性与已启用引擎")
    ap.add_argument("--mode", default="seethrough", choices=("seethrough", "birefnet", "liveportrait", "qwen_layered"))
    ap.add_argument("--image", default="", help="输入源图路径")
    ap.add_argument("--driving", default="", help="LivePortrait 自定义驱动视频或 .pkl 路径")
    ap.add_argument("--driving-preset", default="d0", help="LivePortrait 内置驱动模板名（如 d0, d1, d2, d14）")
    ap.add_argument("--prompt", default="", help="Qwen-Image-Layered 场景描述提示词")
    ap.add_argument("--steps", type=int, default=40, help="Qwen-Image-Layered 推理步数")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--hr", action="store_true", help="BiRefNet 启用 2048px 高清模式")
    ap.add_argument("--bg-color", default="white", choices=("white", "keep"), help="See-Through 对透明底图的预填充方式")
    ap.add_argument("--resume", default="", help="传入已有 job_id 继续轮询下载")
    ap.add_argument("--output", "-o", default="", help="单文件输出路径（birefnet .png / liveportrait .mp4 / 原始 .zip）")
    ap.add_argument("--output-dir", default="", help="拆层 zip 自动解压输出目录（seethrough / qwen_layered 推荐）")
    ap.add_argument("--poll-interval", type=int, default=5)
    ap.add_argument("--timeout", type=int, default=900)
    args = ap.parse_args()

    try:
        if args.save_endpoint:
            if not args.token:
                raise Studio2DError("--save-endpoint 需要同时传 --token")
            CFG_FILE.parent.mkdir(parents=True, exist_ok=True)
            CFG_FILE.write_text(
                json.dumps({"endpoint": args.save_endpoint.strip().rstrip("/"), "token": args.token.strip()}, indent=2),
                encoding="utf-8",
            )
            os.chmod(CFG_FILE, 0o600)
            print(f"已保存端点配置 -> {CFG_FILE}")
            info = api_json("GET", f"{args.save_endpoint.strip().rstrip('/')}/v1/health", args.token.strip())
            print("远端健康检查通过:", json.dumps(info, ensure_ascii=False))
            return 0

        endpoint, token = load_endpoint(args.endpoint, args.token)
        if args.health:
            print(json.dumps(api_json("GET", f"{endpoint}/v1/health", token), ensure_ascii=False, indent=2))
            return 0

        if args.resume:
            jid = args.resume
            print(f"继续轮询任务 {jid} ...")
        else:
            if not args.image:
                raise Studio2DError("请通过 --image 指定输入图片路径")
            ext, img_b64 = b64_file(args.image)
            payload: dict = {
                "mode": args.mode,
                "image_ext": ext,
                "image_b64": img_b64,
                "prompt": args.prompt,
                "steps": args.steps,
                "seed": args.seed,
                "hr": args.hr,
                "bg_color": args.bg_color,
                "driving_preset": args.driving_preset,
            }
            if args.driving:
                dext, db64 = b64_file(args.driving)
                payload["driving_ext"] = dext
                payload["driving_b64"] = db64
            created = api_json("POST", f"{endpoint}/v1/jobs", token, payload=payload, timeout=120)
            jid = created["job_id"]
            print(f"已提交 Colab 任务: job_id={jid} mode={args.mode}")

        t0 = time.time()
        while True:
            status = api_json("GET", f"{endpoint}/v1/jobs/{jid}", token, timeout=60)
            state = status.get("state")
            elapsed = int(time.time() - t0)
            print(f"  [{elapsed:3d}s] state={state} {status.get('detail', '')}", flush=True)
            if state == "success":
                break
            if state == "failed":
                raise Studio2DError(f"远端任务失败:\n{status.get('error', 'unknown')}")
            if elapsed > args.timeout:
                raise Studio2DError(f"轮询超时（>{args.timeout}s），可用 --resume {jid} 续接")
            time.sleep(args.poll_interval)

        out_ext = status.get("ext", ".zip")
        if args.output_dir:
            out_dir = Path(args.output_dir).expanduser().resolve()
            out_dir.mkdir(parents=True, exist_ok=True)
            archive = out_dir / (f"result_{jid}{out_ext}" if out_ext != ".psd" else "result.psd")
            nbytes = download_file(f"{endpoint}/v1/jobs/{jid}/result", token, archive)
            print(f"下载完成: {archive} ({nbytes / 1024:.1f} KB, 远端耗时 {status.get('elapsed_sec')}s)")
            if out_ext == ".psd":
                unpack_local_psd(archive, out_dir)
                return 0
            if out_ext == ".zip":
                with zipfile.ZipFile(archive, "r") as zf:
                    zf.extractall(out_dir)
                archive.unlink(missing_ok=True)
                manifest = out_dir / "layers.json"
                print(f"已自动解压全部图层到: {out_dir}")
                if manifest.is_file():
                    layers = json.loads(manifest.read_text(encoding="utf-8"))
                    print(f"共拆出 {len(layers)} 个图层:")
                    for ly in layers:
                        print(f"  [{ly['index']:02d}] {ly['name']} ({ly['width']}x{ly['height']} @ {ly['left']},{ly['top']})")
            return 0

        if not args.output:
            default_name = f"studio2d_{args.mode}_{jid}{out_ext}"
            dest = Path(default_name).resolve()
        else:
            dest = Path(args.output).expanduser().resolve()
        nbytes = download_file(f"{endpoint}/v1/jobs/{jid}/result", token, dest)
        print(f"下载完成: {dest} ({nbytes / 1024:.1f} KB, 远端耗时 {status.get('elapsed_sec')}s)")
        return 0
    except Studio2DError as e:
        print(f"[studio_2d error] {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
