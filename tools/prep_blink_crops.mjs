/**
 * 自动定位苏晚全 9 套立绘的头部中心并导出精准 256×256 面部裁切图 + manifest.json，
 * 用于后续 1:1 像素对齐生成「闭眼」贴片（仅遮罩替换双眸区域，100% 保留原画分辨率与轮廓）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/rosa/.gemini/antigravity/brain/4f0e2c1c-2961-4a1a-8bf2-7ac4acb9e765';
const WORK_DIR = path.join(ARTIFACT_DIR, 'scratch', 'blink_faces');
fs.mkdirSync(WORK_DIR, { recursive: true });

const OUTFITS = [
  { id: 'tee', file: 'minigame/subpkg_images/v10_suwan_tee.png' },
  { id: 'shirt', file: 'minigame/subpkg_images/v10_suwan_shirt.png' },
  { id: 'tweed', file: 'minigame/subpkg_images/v10_suwan_tweed.png' },
  { id: 'suit', file: 'minigame/subpkg_images/v10_suwan_suit.png' },
  { id: 'gown', file: 'minigame/subpkg_images/v10_suwan_gown.png' },
  { id: 'cheongsam', file: 'minigame/subpkg_images/v13_suwan_cheongsam.png' },
  { id: 'rose_dress', file: 'minigame/subpkg_images/v13_suwan_rose_dress.png' },
  { id: 'trench', file: 'minigame/subpkg_images/v13_suwan_trench.png' },
  { id: 'crimson_gown', file: 'minigame/subpkg_images/v13_suwan_crimson_gown.png' },
];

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

function saveRgbaPng(outPath, w, h, data, scaleW, scaleH) {
  const vf = scaleW && scaleH ? ['-vf', `scale=${scaleW}:${scaleH}:flags=lanczos`] : [];
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-',
    ...vf, '-frames:v', '1', outPath,
  ], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
}

const manifest = {};

for (const item of OUTFITS) {
  const img = loadRgba(item.file);
  // 找到立绘最顶部非透明像素 yTop（头发顶点）
  let yTop = img.h;
  for (let y = 0; y < Math.min(img.h, 300); y++) {
    for (let x = 0; x < img.w; x++) {
      if (img.data[(y * img.w + x) * 4 + 3] > 32) {
        yTop = y;
        break;
      }
    }
    if (yTop < img.h) break;
  }

  // 在头部区间 [yTop+25 .. yTop+165] 内按皮肤色/非透明区计算头部水平重心，避免大礼服裙摆带偏中心
  let sumX = 0, cnt = 0;
  let skinSumX = 0, skinCnt = 0;
  let skinSumY = 0;
  for (let y = yTop + 20; y < Math.min(img.h, yTop + 190); y++) {
    for (let x = 0; x < img.w; x++) {
      const off = (y * img.w + x) * 4;
      const a = img.data[off + 3];
      if (a < 180) continue;
      sumX += x;
      cnt++;
      const r = img.data[off], g = img.data[off + 1], b = img.data[off + 2];
      // 柔和白皙肤色启发式检测（定位五官中心）
      if (r > 185 && g > 140 && b > 125 && r >= g && g >= b - 10 && r - b < 75) {
        skinSumX += x;
        skinSumY += y;
        skinCnt++;
      }
    }
  }
  const cx = Math.round(skinCnt > 200 ? skinSumX / skinCnt : (cnt > 0 ? sumX / cnt : img.w / 2));
  const faceCy = Math.round(skinCnt > 200 ? skinSumY / skinCnt : yTop + 110);

  // 裁切 240×240 正方形面部特写（保证完整包含刘海、双眉、双眼、鼻唇与下颌，AI 改图稳如磐石）
  const cropSize = 240;
  let x0 = Math.round(cx - cropSize / 2);
  let y0 = Math.round(faceCy - cropSize * 0.48);
  x0 = Math.max(0, Math.min(img.w - cropSize, x0));
  y0 = Math.max(0, Math.min(img.h - cropSize, y0));

  // 同时导出纯透明原生裁切 & 暖米白底 512×512 高清编辑输入图
  const rawCrop = new Uint8Array(cropSize * cropSize * 4);
  const flatCrop = new Uint8Array(cropSize * cropSize * 4);
  for (let y = 0; y < cropSize; y++) {
    for (let x = 0; x < cropSize; x++) {
      const sOff = ((y0 + y) * img.w + (x0 + x)) * 4;
      const dOff = (y * cropSize + x) * 4;
      const r = img.data[sOff], g = img.data[sOff + 1], b = img.data[sOff + 2], a = img.data[sOff + 3];
      rawCrop[dOff] = r; rawCrop[dOff + 1] = g; rawCrop[dOff + 2] = b; rawCrop[dOff + 3] = a;
      const af = a / 255;
      flatCrop[dOff] = Math.round(r * af + 249 * (1 - af));
      flatCrop[dOff + 1] = Math.round(g * af + 242 * (1 - af));
      flatCrop[dOff + 2] = Math.round(b * af + 232 * (1 - af));
      flatCrop[dOff + 3] = 255;
    }
  }

  const rawPath = path.join(WORK_DIR, `open_raw_${item.id}.png`);
  const flatPath = path.join(WORK_DIR, `open_edit_${item.id}.png`);
  saveRgbaPng(rawPath, cropSize, cropSize, rawCrop);
  saveRgbaPng(flatPath, cropSize, cropSize, flatCrop, 512, 512);

  manifest[item.id] = {
    file: item.file,
    imgW: img.w,
    imgH: img.h,
    cropX: x0,
    cropY: y0,
    cropSize,
    cxInCrop: cx - x0,
    faceCyInCrop: faceCy - y0,
  };
  console.log(`${item.id}: img=${img.w}x${img.h}, yTop=${yTop}, crop=(${x0},${y0},${cropSize}x${cropSize}), skinCenter=(${cx},${faceCy})`);
}

fs.writeFileSync(path.join(WORK_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

// 拼合 3×3 全 9 套面部预览图便于检查居中准确度
const flatInputs = OUTFITS.map((o) => path.join(WORK_DIR, `open_edit_${o.id}.png`));
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...flatInputs.flatMap((f) => ['-i', f]),
  '-filter_complex',
  flatInputs.map((_, i) => `[${i}:v]scale=260:260[f${i}]`).join(';') + ';' +
  '[f0][f1][f2]hstack=inputs=3[r0];' +
  '[f3][f4][f5]hstack=inputs=3[r1];' +
  '[f6][f7][f8]hstack=inputs=3[r2];' +
  '[r0][r1][r2]vstack=inputs=3[out]',
  '-map', '[out]', '-frames:v', '1',
  path.join(WORK_DIR, 'all_9_faces_open.png'),
]);
console.log('Saved all_9_faces_open.png');
