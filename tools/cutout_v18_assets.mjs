/**
 * v18 高对比货币图标 + 商战分屏舞台 + 4 套韩漫反派肖像 + 3 系奢华底牌卡框切图脚本（Node 24 + ffmpeg）：
 * - 严格使用外部四边 BFS 洪水填充剔除绿幕，100% 保护钞票绿、玫瑰叶绿与法务翡翠色不被误伤；
 * - 自动输出深底验收图便于逐一核验无绿边。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/rosa/.gemini/antigravity/brain/4f0e2c1c-2961-4a1a-8bf2-7ac4acb9e765';
const PREVIEW_DIR = path.join(ARTIFACT_DIR, 'scratch', 'v18_preview');
const OUT_DIR = path.resolve('minigame/subpkg_images');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(PREVIEW_DIR, { recursive: true });

function probeSize(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', filePath,
  ], { encoding: 'utf8' }).trim();
  const [w, h] = out.split('x').map(Number);
  return { w, h };
}

function loadRgba(filePath) {
  const { w, h } = probeSize(filePath);
  const buf = execFileSync('ffmpeg', [
    '-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ], { maxBuffer: 64 * 1024 * 1024 });
  return { w, h, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
}

function savePng(outPath, w, h, data, targetW, targetH) {
  const vf = targetW && targetH ? ['-vf', `scale=${targetW}:${targetH}:flags=lanczos`] : [];
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-',
    ...vf, '-compression_level', '9', '-frames:v', '1', outPath,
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

function floodKeyGreen(img, { minG = 98, greenExcess = 26, softExcess = 14, seedMargin = 3 } = {}) {
  const { w, h, data } = img;
  const total = w * h;
  const bg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;

  let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
  for (const [cx, cy] of [[4, 4], [w - 5, 4], [4, h - 5], [w - 5, h - 5]]) {
    const idx = (cy * w + cx) * 4;
    sumR += data[idx]; sumG += data[idx + 1]; sumB += data[idx + 2]; cnt++;
  }
  const refR = sumR / cnt, refG = sumG / cnt, refB = sumB / cnt;

  const isBg = (i) => {
    const off = i * 4;
    const r = data[off], g = data[off + 1], b = data[off + 2];
    const maxRB = r > b ? r : b;
    const dist = Math.hypot(r - refR, g - refG, b - refB);
    return (g >= minG && g - maxRB >= greenExcess) || dist < 52;
  };
  const tryPush = (x, y) => {
    const i = y * w + x;
    if (bg[i]) return;
    if (isBg(i)) { bg[i] = 1; queue[tail++] = i; }
  };

  for (let x = 0; x < w; x++) {
    for (let m = 0; m < seedMargin; m++) { tryPush(x, m); tryPush(x, h - 1 - m); }
  }
  for (let y = 0; y < h; y++) {
    for (let m = 0; m < seedMargin; m++) { tryPush(m, y); tryPush(w - 1 - m, y); }
  }
  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w, y = (cur - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < w) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < h) tryPush(x, y + 1);
  }
  for (let i = 0; i < total; i++) if (bg[i]) data[i * 4 + 3] = 0;

  const edge = new Uint8Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!bg[i] && (bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w])) edge[i] = 1;
    }
  }
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (!bg[i] && !edge[i] && (edge[i - 1] === 1 || edge[i + 1] === 1 || edge[i - w] === 1 || edge[i + w] === 1)) edge[i] = 2;
    }
  }
  for (let i = 0; i < total; i++) {
    const e = edge[i];
    if (!e) continue;
    const off = i * 4;
    const r = data[off], g = data[off + 1], b = data[off + 2];
    const maxRB = r > b ? r : b;
    const excess = g - maxRB;
    if (excess > softExcess) {
      if (e === 1) {
        data[off + 3] = Math.max(0, Math.min(255, Math.round(255 * (1 - (excess - softExcess) / (greenExcess + 16)))));
      }
      data[off + 1] = Math.min(g, Math.round(maxRB + softExcess * 0.45));
    }
  }
  return img;
}

function trimTight(img, pad = 2) {
  const { w, h, data } = img;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return img;
  const x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad), y1 = Math.min(h - 1, maxY + pad);
  return cropRgba(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

function trimToSquare(img, padRatio = 0.04) {
  const tight = trimTight(img, 0);
  const side = Math.ceil(Math.max(tight.w, tight.h) * (1 + padRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - tight.w) / 2);
  const oy = Math.floor((side - tight.h) / 2);
  for (let y = 0; y < tight.h; y++) {
    for (let x = 0; x < tight.w; x++) {
      const sOff = (y * tight.w + x) * 4;
      const dOff = ((oy + y) * side + (ox + x)) * 4;
      out[dOff] = tight.data[sOff]; out[dOff + 1] = tight.data[sOff + 1];
      out[dOff + 2] = tight.data[sOff + 2]; out[dOff + 3] = tight.data[sOff + 3];
    }
  }
  return { w: side, h: side, data: out };
}

function findSegments(counts, minCount, minSpan) {
  const segs = [];
  let start = -1;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] >= minCount) { if (start < 0) start = i; }
    else if (start >= 0) { if (i - start >= minSpan) segs.push([start, i - 1]); start = -1; }
  }
  if (start >= 0 && counts.length - start >= minSpan) segs.push([start, counts.length - 1]);
  return segs;
}

// 1. 切割 6 枚高对比货币 & 商战徽章（取 3×3 图集前两行）
const icoSheet = loadRgba(path.join(ARTIFACT_DIR, 'v18_icons_currency_battle_1796134051888.jpg'));
const cellW = Math.floor(icoSheet.w / 3);
const cellH = Math.floor(icoSheet.h / 3);
const icoDefs = [
  { row: 0, col: 0, name: 'v18_ico_currency_rose.png' },
  { row: 0, col: 1, name: 'v18_ico_currency_cash.png' },
  { row: 0, col: 2, name: 'v18_battle_vs_badge.png' },
  { row: 1, col: 0, name: 'v18_battle_suit_rep.png' },
  { row: 1, col: 1, name: 'v18_battle_suit_cap.png' },
  { row: 1, col: 2, name: 'v18_battle_suit_leg.png' },
];
for (const d of icoDefs) {
  const tile = cropRgba(icoSheet, d.col * cellW, d.row * cellH, cellW, cellH);
  floodKeyGreen(tile);
  const sq = trimToSquare(tile, 0.04);
  savePng(path.join(OUT_DIR, d.name), sq.w, sq.h, sq.data, 160, 160);
  console.log(`saved ${d.name} (${sq.w}x${sq.h} -> 160x160)`);
}

// 2. 切割 3 系奢华底牌卡框（按列投影精准裁切，输出 320px 宽供 9-slice 清晰拉伸）
const cardSheet = loadRgba(path.join(ARTIFACT_DIR, 'v18_battle_card_frames_1796134079455.jpg'));
floodKeyGreen(cardSheet);
const colCounts = new Int32Array(cardSheet.w);
for (let x = 0; x < cardSheet.w; x++) {
  let c = 0;
  for (let y = 0; y < cardSheet.h; y++) if (cardSheet.data[(y * cardSheet.w + x) * 4 + 3] > 24) c++;
  colCounts[x] = c;
}
const cardCols = findSegments(colCounts, 100, 120);
console.log('cardCols:', cardCols);
if (cardCols.length !== 3) throw new Error(`Expected 3 battle cards, got ${cardCols.length}`);
const cardNames = ['v18_card_battle_rep.png', 'v18_card_battle_cap.png', 'v18_card_battle_leg.png'];
cardCols.forEach(([x0, x1], idx) => {
  const pad = 6;
  const cx0 = Math.max(0, x0 - pad);
  const cw = Math.min(cardSheet.w - cx0, x1 - x0 + 1 + pad * 2);
  const strip = cropRgba(cardSheet, cx0, 0, cw, cardSheet.h);
  const tight = trimTight(strip, 2);
  const targetW = 300;
  const targetH = Math.round((tight.h / tight.w) * targetW);
  savePng(path.join(OUT_DIR, cardNames[idx]), tight.w, tight.h, tight.data, targetW, targetH);
  console.log(`saved ${cardNames[idx]} (${tight.w}x${tight.h} -> ${targetW}x${targetH})`);
});

// 3. 导出 16:9 商战对决分屏舞台背景
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-i', path.join(ARTIFACT_DIR, 'v18_battle_stage_bg_1796134053548.jpg'),
  '-vf', 'scale=720:405:flags=lanczos',
  '-q:v', '3',
  path.join(OUT_DIR, 'v18_battle_stage_bg.jpg'),
]);
console.log('saved v18_battle_stage_bg.jpg');

// 4. 切割 2×2 四套韩漫反派肖像（各内缩 12px 去除中缝黑框）
const rivalSrc = path.join(ARTIFACT_DIR, 'v18_battle_rivals_grid_1796134065672.jpg');
const { w: rw, h: rh } = probeSize(rivalSrc);
const halfW = Math.floor(rw / 2);
const halfH = Math.floor(rh / 2);
const inset = 14;
const rivalDefs = [
  { name: 'v18_rival_auntie.jpg', x: inset, y: inset },
  { name: 'v18_rival_heiress.jpg', x: halfW + inset, y: inset },
  { name: 'v18_rival_tycoon.jpg', x: inset, y: halfH + inset },
  { name: 'v18_rival_syndicate.jpg', x: halfW + inset, y: halfH + inset },
];
for (const r of rivalDefs) {
  const cw = halfW - inset * 2;
  const ch = halfH - inset * 2;
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-i', rivalSrc,
    '-vf', `crop=${cw}:${ch}:${r.x}:${r.y},scale=360:360:flags=lanczos`,
    '-q:v', '3',
    path.join(OUT_DIR, r.name),
  ]);
  console.log(`saved ${r.name}`);
}

// 5. 生成深底质检验收图
const icoFiles = icoDefs.map((d) => path.join(OUT_DIR, d.name));
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...icoFiles.flatMap((f) => ['-i', f]),
  '-filter_complex',
  'color=c=#241A2E:s=520x350[bg];' +
  icoFiles.map((_, i) => `[${i}:v]scale=150:150[i${i}]`).join(';') + ';' +
  '[bg][i0]overlay=15:15[t0];[t0][i1]overlay=185:15[t1];[t1][i2]overlay=355:15[t2];' +
  '[t2][i3]overlay=15:185[t3];[t3][i4]overlay=185:185[t4];[t4][i5]overlay=355:185[out]',
  '-map', '[out]', '-frames:v', '1',
  path.join(PREVIEW_DIR, 'v18_icons_verify.png'),
]);

const cardFiles = cardNames.map((n) => path.join(OUT_DIR, n));
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...cardFiles.flatMap((f) => ['-i', f]),
  '-filter_complex',
  'color=c=#241A2E:s=980x860[bg];' +
  '[bg][0:v]overlay=20:(H-h)/2[c0];[c0][1:v]overlay=340:(H-h)/2[c1];[c1][2:v]overlay=660:(H-h)/2[out]',
  '-map', '[out]', '-frames:v', '1',
  path.join(PREVIEW_DIR, 'v18_cards_verify.png'),
]);
console.log('Saved verification sheets in', PREVIEW_DIR);
