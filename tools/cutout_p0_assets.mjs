/**
 * 零依赖高清 Chroma-Key 外部洪水填充抠图脚本（基于 Node 24 + ffmpeg 原始 RGBA 编解码）：
 * - 从每个图块四边外部发起 BFS 洪水填充剔除绿幕，绝不误伤内部绿色物体（如绿钞票、绿宝石宝箱、翡翠转盘扇区）；
 * - 自动执行边缘柔和抗锯齿 + 绿色溢色消除（Despill）+ 紧致裁切与标准尺寸输出到 minigame/subpkg_images/。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/rosa/.gemini/antigravity/brain/4f0e2c1c-2961-4a1a-8bf2-7ac4acb9e765';
const OUT_DIR = path.resolve('minigame/subpkg_images');

function probeSize(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0:s=x',
    filePath,
  ], { encoding: 'utf8' }).trim();
  const [w, h] = out.split('x').map(Number);
  return { w, h };
}

function loadRgba(filePath) {
  const { w, h } = probeSize(filePath);
  const buf = execFileSync('ffmpeg', [
    '-v', 'error',
    '-i', filePath,
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba',
    '-',
  ], { maxBuffer: 64 * 1024 * 1024 });
  return { w, h, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
}

function savePng(outPath, w, h, data, targetW, targetH) {
  const vf = targetW && targetH
    ? ['-vf', `scale=${targetW}:${targetH}:flags=lanczos`]
    : [];
  execFileSync('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba',
    '-s', `${w}x${h}`,
    '-i', '-',
    ...vf,
    '-frames:v', '1',
    outPath,
  ], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
}

function cropRgba(src, x0, y0, cw, ch) {
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= src.h) continue;
    const srcOff = (sy * src.w + x0) * 4;
    const dstOff = y * cw * 4;
    out.set(src.data.subarray(srcOff, srcOff + cw * 4), dstOff);
  }
  return { w: cw, h: ch, data: out };
}

/**
 * 外部边缘种子 BFS 抠除绿幕（保留所有物体内部绿色像素！）+ 边缘柔和去绿溢色
 */
function floodKeyGreen(img, {
  minG = 100,
  greenExcess = 28,
  softExcess = 14,
  seedMargin = 2,
} = {}) {
  const { w, h, data } = img;
  const total = w * h;
  const bg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // 采样四角平均底色，适配不同深浅的纯绿幕
  let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
  for (const [cx, cy] of [[4, 4], [w - 5, 4], [4, h - 5], [w - 5, h - 5]]) {
    const idx = (cy * w + cx) * 4;
    sumR += data[idx];
    sumG += data[idx + 1];
    sumB += data[idx + 2];
    cnt++;
  }
  const refR = sumR / cnt;
  const refG = sumG / cnt;
  const refB = sumB / cnt;

  const isBgColor = (i) => {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const maxRB = r > b ? r : b;
    const excess = g - maxRB;
    const dist = Math.hypot(r - refR, g - refG, b - refB);
    return (g >= minG && excess >= greenExcess) || dist < 56;
  };

  const tryPush = (x, y) => {
    const i = y * w + x;
    if (bg[i]) return;
    if (isBgColor(i)) {
      bg[i] = 1;
      queue[tail++] = i;
    }
  };

  for (let x = 0; x < w; x++) {
    for (let m = 0; m < seedMargin; m++) {
      tryPush(x, m);
      tryPush(x, h - 1 - m);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let m = 0; m < seedMargin; m++) {
      tryPush(m, y);
      tryPush(w - 1 - m, y);
    }
  }

  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w;
    const y = (cur - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < w) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < h) tryPush(x, y + 1);
  }

  // 将标记的背景像素透明化
  for (let i = 0; i < total; i++) {
    if (bg[i]) {
      data[i * 4 + 3] = 0;
    }
  }

  // 对紧邻透明背景的 2px 边缘带执行柔和羽化与去绿溢色（Despill）
  const edge = new Uint8Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (bg[i]) continue;
      if (bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w]) {
        edge[i] = 1;
      }
    }
  }
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (bg[i] || edge[i]) continue;
      if (edge[i - 1] === 1 || edge[i + 1] === 1 || edge[i - w] === 1 || edge[i + w] === 1) {
        edge[i] = 2;
      }
    }
  }

  for (let i = 0; i < total; i++) {
    const e = edge[i];
    if (!e) continue;
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const maxRB = r > b ? r : b;
    const excess = g - maxRB;
    if (excess > softExcess) {
      if (e === 1) {
        // 最外圈半透明像素柔化并去绿
        const alpha = Math.max(0, Math.min(255, Math.round(255 * (1 - (excess - softExcess) / (greenExcess + 18)))));
        data[off + 3] = alpha;
      }
      // 去绿溢色：把多出来的绿色压回邻近色均值
      data[off + 1] = Math.min(g, Math.round(maxRB + softExcess * 0.45));
    }
  }

  return img;
}

function trimToSquare(img, padRatio = 0.06) {
  const { w, h, data } = img;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return img;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const side = Math.ceil(Math.max(bw, bh) * (1 + padRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - bw) / 2);
  const oy = Math.floor((side - bh) / 2);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const sOff = ((minY + y) * w + (minX + x)) * 4;
      const dOff = ((oy + y) * side + (ox + x)) * 4;
      out[dOff] = data[sOff];
      out[dOff + 1] = data[sOff + 1];
      out[dOff + 2] = data[sOff + 2];
      out[dOff + 3] = data[sOff + 3];
    }
  }
  return { w: side, h: side, data: out };
}

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. 切割 3x3 商业宝石徽章图集
const iconsSrc = loadRgba(path.join(ARTIFACT_DIR, 'v15_icons_grid_raw_1796112434765.jpg'));
const iconNames = [
  'v15_ico_rush10.png',
  'v15_ico_wheel.png',
  'v15_ico_multitap.png',
  'v15_ico_autotap.png',
  'v15_ico_stagecfg.png',
  'v15_ico_checkin.png',
  'v15_ico_online.png',
  'v15_ico_daily.png',
  'v15_ico_palace.png',
];
const cellW = Math.floor(iconsSrc.w / 3);
const cellH = Math.floor(iconsSrc.h / 3);
iconNames.forEach((name, idx) => {
  const col = idx % 3;
  const row = Math.floor(idx / 3);
  const tile = cropRgba(iconsSrc, col * cellW, row * cellH, cellW, cellH);
  floodKeyGreen(tile);
  const sq = trimToSquare(tile, 0.05);
  savePng(path.join(OUT_DIR, name), sq.w, sq.h, sq.data, 160, 160);
  console.log('saved icon', name);
});

// 2. 切割 2x2 主舞台物理喷泉粒子件
const vfxSrc = loadRgba(path.join(ARTIFACT_DIR, 'v15_fx_vfx_sheet_raw_1796112497243.jpg'));
const vfxNames = [
  'v15_fx_cash_bundle.png',
  'v15_fx_gold_gem.png',
  'v15_fx_rose_petal.png',
  'v15_fx_star_spark.png',
];
const vCellW = Math.floor(vfxSrc.w / 2);
const vCellH = Math.floor(vfxSrc.h / 2);
vfxNames.forEach((name, idx) => {
  const col = idx % 2;
  const row = Math.floor(idx / 2);
  const tile = cropRgba(vfxSrc, col * vCellW, row * vCellH, vCellW, vCellH);
  floodKeyGreen(tile);
  const sq = trimToSquare(tile, 0.05);
  savePng(path.join(OUT_DIR, name), sq.w, sq.h, sq.data, 128, 128);
  console.log('saved vfx', name);
});

// 3. 抠图 Q 版小财神弹窗插画
const godSrc = loadRgba(path.join(ARTIFACT_DIR, 'v15_pop_fortune_god_raw_1796112444241.jpg'));
floodKeyGreen(godSrc);
const godSq = trimToSquare(godSrc, 0.04);
savePng(path.join(OUT_DIR, 'v15_pop_fortune_god.png'), godSq.w, godSq.h, godSq.data, 360, 360);
console.log('saved v15_pop_fortune_god.png');

// 4. 抠图 8 格璀璨转盘盘面
const wheelSrc = loadRgba(path.join(ARTIFACT_DIR, 'v15_wheel_disc_raw_1796112564283.jpg'));
floodKeyGreen(wheelSrc, { minG: 85, greenExcess: 22 });
const wheelSq = trimToSquare(wheelSrc, 0.02);
savePng(path.join(OUT_DIR, 'v15_wheel_disc.png'), wheelSq.w, wheelSq.h, wheelSq.data, 560, 560);
console.log('saved v15_wheel_disc.png');

// 5. 优化导出第 10 阶「云顶星空女皇」终极画大饼主视觉
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-i', path.join(ARTIFACT_DIR, 'v15_palace_tier10_raw_1796112589129.jpg'),
  '-vf', 'scale=720:-1:flags=lanczos',
  '-q:v', '3',
  path.join(OUT_DIR, 'v15_palace_tier10.jpg'),
]);
console.log('saved v15_palace_tier10.jpg');
