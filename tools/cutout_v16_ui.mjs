/**
 * v16 统一图标 & 彩绘按钮 零依赖高清抠图脚本（Node 24 + ffmpeg 原始 RGBA）：
 * - 基于投影检测精准切分不规则行距的彩绘按钮条与 3x2 导航图标；
 * - 外部四边 BFS 洪水填充剔除绿幕，完全保留内部绿色像素（如钞票/宝石）；
 * - 输出 10 枚统一质感 3D 珐琅图标（160x160）与 4 张 9-slice 彩绘按钮/胶囊贴图到 minigame/subpkg_images/。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/rosa/.gemini/antigravity/brain/4f0e2c1c-2961-4a1a-8bf2-7ac4acb9e765';
const SCRATCH_DIR = path.join(ARTIFACT_DIR, 'scratch', 'v16_preview');
const OUT_DIR = path.resolve('minigame/subpkg_images');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(SCRATCH_DIR, { recursive: true });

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

function floodKeyGreen(img, {
  minG = 95,
  greenExcess = 26,
  softExcess = 14,
  seedMargin = 3,
  clearEnclosedGreen = false,
} = {}) {
  const { w, h, data } = img;
  const total = w * h;
  const bg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // 采样四边角落底色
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
    return (g >= minG && excess >= greenExcess) || dist < 54;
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

  // 对于不含绿色主体的图标，同步清除封闭镂空区（如衣架领口）的绿幕
  if (clearEnclosedGreen) {
    for (let i = 0; i < total; i++) {
      if (bg[i]) continue;
      const off = i * 4;
      const r = data[off], g = data[off + 1], b = data[off + 2];
      const maxRB = r > b ? r : b;
      const dist = Math.hypot(r - refR, g - refG, b - refB);
      if ((g >= 115 && g - maxRB >= 40) || dist < 56) {
        bg[i] = 1;
        queue[tail++] = i;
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
  }

  for (let i = 0; i < total; i++) {
    if (bg[i]) data[i * 4 + 3] = 0;
  }

  // 两圈边界羽化与严格去绿溢色（仅检查 edge===1 避免级联误伤内部绿色）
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
        const alpha = Math.max(0, Math.min(255, Math.round(255 * (1 - (excess - softExcess) / (greenExcess + 16)))));
        data[off + 3] = alpha;
      }
      data[off + 1] = Math.min(g, Math.round(maxRB + softExcess * 0.45));
    }
  }
  return img;
}

/** 找出垂直或水平非透明投影连续区间 */
function findSegments(counts, minCount, minSpan) {
  const segs = [];
  let start = -1;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] >= minCount) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= minSpan) segs.push([start, i - 1]);
      start = -1;
    }
  }
  if (start >= 0 && counts.length - start >= minSpan) segs.push([start, counts.length - 1]);
  return segs;
}

function getAlphaRowCounts(img) {
  const counts = new Int32Array(img.h);
  for (let y = 0; y < img.h; y++) {
    let c = 0;
    for (let x = 0; x < img.w; x++) {
      if (img.data[(y * img.w + x) * 4 + 3] > 24) c++;
    }
    counts[y] = c;
  }
  return counts;
}

function getAlphaColCounts(img, y0, y1) {
  const counts = new Int32Array(img.w);
  for (let x = 0; x < img.w; x++) {
    let c = 0;
    for (let y = y0; y <= y1; y++) {
      if (img.data[(y * img.w + x) * 4 + 3] > 24) c++;
    }
    counts[x] = c;
  }
  return counts;
}

function trimTight(img, pad = 2) {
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
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  return cropRgba(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

function trimToSquare(img, padRatio = 0.05) {
  const tight = trimTight(img, 0);
  const bw = tight.w;
  const bh = tight.h;
  const side = Math.ceil(Math.max(bw, bh) * (1 + padRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - bw) / 2);
  const oy = Math.floor((side - bh) / 2);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const sOff = (y * bw + x) * 4;
      const dOff = ((oy + y) * side + (ox + x)) * 4;
      out[dOff] = tight.data[sOff];
      out[dOff + 1] = tight.data[sOff + 1];
      out[dOff + 2] = tight.data[sOff + 2];
      out[dOff + 3] = tight.data[sOff + 3];
    }
  }
  return { w: side, h: side, data: out };
}

// =========================================================================
// 1. 切割 6 枚导航+微聊统一质感 3D 图标（基于透明投影自动定位 2 行 × 3 列）
// =========================================================================
const navSrc = loadRgba(path.join(ARTIFACT_DIR, 'v16_nav_icons_raw_1796126375080.jpg'));
floodKeyGreen(navSrc, { clearEnclosedGreen: true });
const navRows = findSegments(getAlphaRowCounts(navSrc), 20, 80);
console.log('navRows detected:', navRows);
const navNames = [
  ['v16_ico_nav_shop.png', 'v16_ico_nav_hero.png', 'v16_ico_nav_staff.png'],
  ['v16_ico_nav_story.png', 'v16_ico_nav_wardrobe.png', 'v16_ico_side_phone.png'],
];
if (navRows.length !== 2) throw new Error(`Expected 2 nav rows, got ${navRows.length}`);
navRows.forEach(([y0, y1], r) => {
  const cols = findSegments(getAlphaColCounts(navSrc, y0, y1), 15, 80);
  console.log(`nav row ${r} cols:`, cols);
  if (cols.length !== 3) throw new Error(`Expected 3 cols in nav row ${r}, got ${cols.length}`);
  cols.forEach(([x0, x1], c) => {
    const pad = 8;
    const cx0 = Math.max(0, x0 - pad);
    const cy0 = Math.max(0, y0 - pad);
    const cw = Math.min(navSrc.w - cx0, x1 - x0 + 1 + pad * 2);
    const ch = Math.min(navSrc.h - cy0, y1 - y0 + 1 + pad * 2);
    const tile = cropRgba(navSrc, cx0, cy0, cw, ch);
    const sq = trimToSquare(tile, 0.05);
    const outPath = path.join(OUT_DIR, navNames[r][c]);
    savePng(outPath, sq.w, sq.h, sq.data, 160, 160);
    console.log(`saved ${navNames[r][c]} (${sq.w}x${sq.h} -> 160x160)`);
  });
});

// =========================================================================
// 2. 切割 4 枚额外玩法统一质感 3D 图标（2×2 网格）
// =========================================================================
const extraSrc = loadRgba(path.join(ARTIFACT_DIR, 'v16_extra_icons_raw_1796126406669.jpg'));
floodKeyGreen(extraSrc);
const extraRows = findSegments(getAlphaRowCounts(extraSrc), 20, 80);
console.log('extraRows detected:', extraRows);
const extraNames = [
  ['v16_ico_side_event.png', 'v16_ico_side_lab.png'],
  ['v16_ico_side_dispatch.png', 'v16_ico_side_stock.png'],
];
if (extraRows.length !== 2) throw new Error(`Expected 2 extra rows, got ${extraRows.length}`);
extraRows.forEach(([y0, y1], r) => {
  const cols = findSegments(getAlphaColCounts(extraSrc, y0, y1), 15, 80);
  console.log(`extra row ${r} cols:`, cols);
  if (cols.length !== 2) throw new Error(`Expected 2 cols in extra row ${r}, got ${cols.length}`);
  cols.forEach(([x0, x1], c) => {
    const pad = 8;
    const cx0 = Math.max(0, x0 - pad);
    const cy0 = Math.max(0, y0 - pad);
    const cw = Math.min(extraSrc.w - cx0, x1 - x0 + 1 + pad * 2);
    const ch = Math.min(extraSrc.h - cy0, y1 - y0 + 1 + pad * 2);
    const tile = cropRgba(extraSrc, cx0, cy0, cw, ch);
    const sq = trimToSquare(tile, 0.05);
    const outPath = path.join(OUT_DIR, extraNames[r][c]);
    savePng(outPath, sq.w, sq.h, sq.data, 160, 160);
    console.log(`saved ${extraNames[r][c]} (${sq.w}x${sq.h} -> 160x160)`);
  });
});

// =========================================================================
// 3. 切割 4 条彩绘 9-slice 奢华按钮 / 胶囊贴图（基于垂直投影）
// =========================================================================
const btnSrc = loadRgba(path.join(ARTIFACT_DIR, 'v16_ui_buttons_raw_1796126364599.jpg'));
floodKeyGreen(btnSrc);
const btnRows = findSegments(getAlphaRowCounts(btnSrc), 40, 40);
console.log('btnRows detected:', btnRows);
const btnSpecs = [
  { name: 'v16_btn_cta_gold.png', targetH: 136 },
  { name: 'v16_btn_cta_amber.png', targetH: 136 },
  { name: 'v16_pill_ivory_gold.png', targetH: 84 },
  { name: 'v16_pill_sapphire_gold.png', targetH: 84 },
];
if (btnRows.length !== 4) throw new Error(`Expected 4 button rows, got ${btnRows.length}`);
btnRows.forEach(([y0, y1], r) => {
  const pad = 6;
  const cy0 = Math.max(0, y0 - pad);
  const ch = Math.min(btnSrc.h - cy0, y1 - y0 + 1 + pad * 2);
  const strip = cropRgba(btnSrc, 0, cy0, btnSrc.w, ch);
  const tight = trimTight(strip, 2);
  const spec = btnSpecs[r];
  const scale = spec.targetH / tight.h;
  const targetW = Math.round(tight.w * scale);
  const outPath = path.join(OUT_DIR, spec.name);
  savePng(outPath, tight.w, tight.h, tight.data, targetW, spec.targetH);
  console.log(`saved ${spec.name} (${tight.w}x${tight.h} -> ${targetW}x${spec.targetH})`);
});

// =========================================================================
// 4. 拼合一张带棋盘底色的全量验收图便于一眼核验抠图边缘质量
// =========================================================================
const iconFiles = [
  ...navNames.flat(),
  ...extraNames.flat(),
].map((n) => path.join(OUT_DIR, n));
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...iconFiles.flatMap((f) => ['-i', f]),
  '-filter_complex',
  'color=c=#2A2233:s=840x360[bg];' +
  iconFiles.map((_, i) => `[${i}:v]scale=150:150[i${i}]`).join(';') + ';' +
  '[bg][i0]overlay=15:15[t0];[t0][i1]overlay=180:15[t1];[t1][i2]overlay=345:15[t2];[t2][i3]overlay=510:15[t3];[t3][i4]overlay=675:15[t4];' +
  '[t4][i5]overlay=15:190[t5];[t5][i6]overlay=180:190[t6];[t6][i7]overlay=345:190[t7];[t7][i8]overlay=510:190[t8];[t8][i9]overlay=675:190[out]',
  '-map', '[out]',
  '-frames:v', '1',
  path.join(SCRATCH_DIR, 'v16_icons_verify.png'),
]);

const btnFiles = btnSpecs.map((s) => path.join(OUT_DIR, s.name));
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...btnFiles.flatMap((f) => ['-i', f]),
  '-filter_complex',
  'color=c=#2A2233:s=700x540[bg];' +
  '[bg][0:v]overlay=(W-w)/2:20[b0];' +
  '[b0][1:v]overlay=(W-w)/2:176[b1];' +
  '[b1][2:v]overlay=(W-w)/2:332[b2];' +
  '[b2][3:v]overlay=(W-w)/2:436[out]',
  '-map', '[out]',
  '-frames:v', '1',
  path.join(SCRATCH_DIR, 'v16_buttons_verify.png'),
]);
console.log('Saved verification sheets in', SCRATCH_DIR);
