#!/usr/bin/env python3
"""本机远程调用 Colab MiniMax-H3（海螺 3.0 开源音画同出）生成短视频。

首次绑定 Colab 隧道地址（只需贴一次，后续命令自动读取 ~/.config/minimax_h3/endpoint.json）：
  python3 tools/h3_video.py --save-endpoint "https://xxxx.trycloudflare.com" --token "yyy"

1. 主体+音色参考生（ref2va，对齐 Vidu 参考生，提示词中按顺序用 <Picture 1>、<Picture 2>、<Audio 1> 指代）：
  python3 tools/h3_video.py --mode ref2va \
    --image suwan_scene.jpg --image luyu_scene.jpg \
    --audio suwan_voice.wav --audio luyu_voice.wav \
    --prompt-file docs/prompt/luyu_b4_h3_ref_prompt.txt \
    --aspect-ratio 9:16 --duration 12 \
    --output ../game_assets/duanju/assets/live_v1/luyu_b4_h3.mp4

2. 首尾帧生音画（fl2va，极适合做双关键帧丝滑转场）：
  python3 tools/h3_video.py --mode fl2va \
    --image kf_luyu_b4_v2.jpg --last-frame kf_luyu_b4_cu.jpg \
    --prompt-file docs/prompt/luyu_b4_h3_fl_prompt.txt \
    --aspect-ratio 9:16 --duration 10 \
    --output ../game_assets/duanju/assets/live_v1/luyu_b4_h3_fl.mp4
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CFG_FILE = Path.home() / ".config" / "minimax_h3" / "endpoint.json"


class H3Error(RuntimeError):
    pass


def load_endpoint(explicit_url: str | None, explicit_token: str | None) -> tuple[str, str]:
    url = (explicit_url or os.environ.get("H3_ENDPOINT") or "").strip()
    token = (explicit_token or os.environ.get("H3_TOKEN") or "").strip()
    if (not url or not token) and CFG_FILE.is_file():
        saved = json.loads(CFG_FILE.read_text(encoding="utf-8"))
        url = url or saved.get("endpoint", "").strip()
        token = token or saved.get("token", "").strip()
    if not url or not token:
        raise H3Error(
            "缺少 Colab H3_ENDPOINT 或 H3_TOKEN。\n"
            "请先在 Colab 运行 tools/colab_minimax_h3.ipynb，然后执行：\n"
            "  python3 tools/h3_video.py --save-endpoint https://xxxx.trycloudflare.com --token <TOKEN>"
        )
    return url.rstrip("/"), token


def _opener() -> urllib.request.OpenerDirector:
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or os.environ.get("HTTP_PROXY")
    if proxy:
        return urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    return urllib.request.build_opener()


def api_json(method: str, url: str, token: str, payload: dict | None = None, timeout: int = 60) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json", "User-Agent": "duanju-h3-cli/1.0"}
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
            detail = e.read().decode("utf-8", errors="replace")[:600]
            raise H3Error(f"HTTP {e.code}: {detail}") from e
        except Exception as e:
            last_err = e
            if attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
    raise H3Error(f"网络请求失败（若本机需代理访问 trycloudflare.com，请带 HTTPS_PROXY=http://127.0.0.1:7890）: {last_err}") from last_err


def download_video(url: str, token: str, dest: Path, timeout: int = 300) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {token}", "User-Agent": "duanju-h3-cli/1.0"},
        method="GET",
    )
    with _opener().open(req, timeout=timeout) as resp, tmp.open("wb") as f:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            f.write(chunk)
    size = tmp.stat().st_size
    if size < 1000:
        tmp.unlink(missing_ok=True)
        raise H3Error(f"下载文件异常（{size} bytes）")
    tmp.replace(dest)
    return size


def b64_file(p: str) -> tuple[str, str]:
    path = Path(p).expanduser().resolve()
    if not path.is_file():
        raise H3Error(f"文件不存在: {path}")
    return path.suffix.lower() or ".bin", base64.b64encode(path.read_bytes()).decode("ascii")


def main() -> int:
    ap = argparse.ArgumentParser(description="调用 Colab MiniMax-H3 远端推理生成音画视频")
    ap.add_argument("--endpoint", help="Colab trycloudflare 地址")
    ap.add_argument("--token", help="Colab 打印的 H3_TOKEN")
    ap.add_argument("--save-endpoint", help="保存 Colab 地址到 ~/.config/minimax_h3/endpoint.json 并探活")
    ap.add_argument("--health", action="store_true", help="检查 Colab 服务连通性与 GPU 状态")
    ap.add_argument("--mode", default="ref2va", choices=("ref2va", "fl2va", "t2va"))
    ap.add_argument("--prompt", default="")
    ap.add_argument("--prompt-file", default="")
    ap.add_argument("--image", action="append", default=[], help="ref2va 按序传参考图 (<Picture 1>..)，fl2va 传首帧")
    ap.add_argument("--last-frame", default="", help="fl2va 尾帧")
    ap.add_argument("--audio", action="append", default=[], help="ref2va 按序传音色参考 (<Audio 1>..)")
    ap.add_argument("--aspect-ratio", default="9:16", choices=("9:16", "16:9", "1:1"))
    ap.add_argument("--duration", type=float, default=10.0, help="时长 5~14.4 秒")
    ap.add_argument("--steps", type=int, default=20)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--fast", action="store_true", help="使用 544x960 快速画布（速度快约 2.3 倍）")
    ap.add_argument("--resume", default="", help="传入已有 job_id 继续轮询下载")
    ap.add_argument("--output", "-o", default="")
    ap.add_argument("--poll-interval", type=int, default=10)
    ap.add_argument("--timeout", type=int, default=1200)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    try:
        if args.save_endpoint:
            if not args.token:
                raise H3Error("--save-endpoint 需要同时传 --token")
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

        if not args.output:
            raise H3Error("需要 --output <mp4路径>")
        out = Path(args.output).expanduser().resolve()
        if out.exists() and not args.force and not args.resume:
            print(f"跳过（已存在，加 --force 覆盖）: {out}")
            return 0

        job_id = args.resume.strip()
        if not job_id:
            prompt = Path(args.prompt_file).expanduser().read_text(encoding="utf-8").strip() if args.prompt_file else args.prompt.strip()
            if not prompt:
                raise H3Error("需要 --prompt 或 --prompt-file")

            req_body: dict = {
                "mode": args.mode,
                "prompt": prompt,
                "aspect_ratio": args.aspect_ratio,
                "duration": args.duration,
                "steps": args.steps,
                "seed": args.seed,
                "fast": bool(args.fast),
                "references": [],
            }
            if args.mode == "ref2va":
                for img in args.image:
                    ext, b64 = b64_file(img)
                    req_body["references"].append({"kind": "image", "ext": ext, "b64": b64})
                for aud in args.audio:
                    ext, b64 = b64_file(aud)
                    req_body["references"].append({"kind": "audio", "ext": ext, "b64": b64})
            elif args.mode == "fl2va":
                if args.image:
                    _, req_body["image_b64"] = b64_file(args.image[0])
                if args.last_frame:
                    _, req_body["last_image_b64"] = b64_file(args.last_frame)

            created = api_json("POST", f"{endpoint}/v1/jobs", token, req_body, timeout=120)
            job_id = created["job_id"]
            print(f"已提交 Colab MiniMax-H3 任务: job_id={job_id} mode={args.mode} duration={args.duration}s fast={args.fast}", flush=True)

        deadline = time.time() + args.timeout
        while time.time() < deadline:
            time.sleep(args.poll_interval)
            st = api_json("GET", f"{endpoint}/v1/jobs/{job_id}", token, timeout=30)
            state = st.get("state")
            print(f"  job {job_id}: {state}", flush=True)
            if state == "success":
                size = download_video(f"{endpoint}/v1/jobs/{job_id}/video", token, out)
                side = out.with_suffix(".h3.json")
                side.write_text(json.dumps({**st, "output": str(out), "bytes": size}, ensure_ascii=False, indent=2), encoding="utf-8")
                print(f"完成 -> {out} ({size / 1048576:.2f} MB, 耗时 {st.get('elapsed_sec')}s)")
                return 0
            if state == "failed":
                raise H3Error(f"远端推理失败:\n{st.get('error')}")
        raise H3Error(f"等待超时，稍后可恢复: python3 tools/h3_video.py --resume {job_id} --output {out}")
    except H3Error as e:
        print(f"错误: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
