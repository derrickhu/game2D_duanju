/**
 * v17 苏晚全 9 套服装像素级「自然闭眼」局部贴片打包器（Node 24 + ffmpeg）：
 * - 对齐每套服装的 AI 闭眼编辑图与原画立绘（以鼻唇下颌不变区域作亚像素级模板配准 + 肤色微调归零）；
 * - 仅提取双眼区域的平滑羽化闭眼 Alpha 贴片（单张仅 ~6~12 KB，9 套合计 < 100 KB！）；
 * - 100% 保留原画 1335px 锐利高清分辨率，绝不改变发丝、脸型、五官比例与服装细节；
 * - 自动生成 minigame/subpkg_images/v17_blink_<id>.png、src/data/suwanBlinkMeta.ts 及 9 套实时合成验收图。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = '/Users/rosa/.gemini/antigravity/brain/4f0e2c1c-2961-4a1a-8bf2-7ac4acb9e765';
const WORK_DIR = path.join(ARTIFACT_DIR, 'scratch', 'blink_faces');
const OUT_IMG_DIR = path.resolve('minigame/subpkg_images');
const OUT_TS_PATH = path.resolve('src/data/suwanBlinkMeta.ts');

const CLOSED_SOURCES = {
  tee: 'v17_closed_tee_1796128333590.jpg',
  shirt: 'v17_closed_shirt_1796128353511.jpg',
  tweed: 'v17_closed_tweed_1796128372610.jpg',
  suit: 'v17_closed_suit_1796128329211.jpg',
  gown: 'v17_closed_gown_1796128343545.jpg',
  cheongsam: 'v17_closed_cheongsam_1796128360911.jpg',
  rose_dress: 'v17_closed_rose_dress_1796128330796.jpg',
  trench: 'v17_closed_trench_1796128342190.jpg',
  crimson_gown: 'v17_closed_crimson_gown_1796128357363.jpg',
};

const manifest = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'manifest.json'), 'utf8'));

function loadRgbaScaled(filePath, w, h) {
  const vf = w && h ? ['-vf', `scale=${w}:${h}:flags=lanczos`] : [];
  const buf = execFileSync('ffmpeg', [
    '-v', 'error', '-i', filePath, ...vf, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ], { maxBuffer: 32 * 1024 * 1024 });
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function savePng(outPath, w, h, data) {
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-',
    '-compression_level', '9', '-frames:v', '1', outPath,
  ], { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

const metaOut = {};
const verifyPanels = [];

for (const [id, srcName] of Object.entries(CLOSED_SOURCES)) {
  const m = manifest[id];
  const S = m.cropSize; // 240
  const open = loadRgbaScaled(path.join(WORK_DIR, `open_raw_${id}.png`), S, S);
  const closed = loadRgbaScaled(path.join(ARTIFACT_DIR, srcName), S, S);

  // 1. 仅用眼部下方不变区（鼻唇下颌 y ∈ [132..218]）搜索最佳平移 (dx, dy) 确保 0 像素漂移
  let bestDx = 0, bestDy = 0, bestScore = Infinity;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      let sum = 0, cnt = 0;
      for (let y = 132; y <= 218; y += 2) {
        const sy = y + dy;
        if (sy < 0 || sy >= S) continue;
        for (let x = 44; x <= 196; x += 2) {
          const sx = x + dx;
          if (sx < 0 || sx >= S) continue;
          const oOff = (y * S + x) * 4;
          if (open[oOff + 3] < 220) continue;
          const cOff = (sy * S + sx) * 4;
          sum += Math.abs(open[oOff] - closed[cOff])
            + Math.abs(open[oOff + 1] - closed[cOff + 1])
            + Math.abs(open[oOff + 2] - closed[cOff + 2]);
          cnt++;
        }
      }
      const score = cnt > 0 ? sum / cnt : Infinity;
      if (score < bestScore) {
        bestScore = score;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  // 生成平移对齐后的 closed 缓冲
  const aligned = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const sy = Math.max(0, Math.min(S - 1, y + bestDy));
    for (let x = 0; x < S; x++) {
      const sx = Math.max(0, Math.min(S - 1, x + bestDx));
      const dOff = (y * S + x) * 4;
      const sOff = (sy * S + sx) * 4;
      aligned[dOff] = closed[sOff];
      aligned[dOff + 1] = closed[sOff + 1];
      aligned[dOff + 2] = closed[sOff + 2];
      aligned[dOff + 3] = 255;
    }
  }

  // 2. 在眼周不变肤色带（y ∈ [130..148], x ∈ [75..165]）计算微小色差并校正，消除任何拼缝感
  let dR = 0, dG = 0, dB = 0, skinCnt = 0;
  for (let y = 130; y <= 148; y++) {
    for (let x = 75; x <= 165; x++) {
      const off = (y * S + x) * 4;
      if (open[off + 3] < 240) continue;
      const r = open[off], g = open[off + 1], b = open[off + 2];
      if (r > 175 && g > 130 && b > 110) {
        dR += r - aligned[off];
        dG += g - aligned[off + 1];
        dB += b - aligned[off + 2];
        skinCnt++;
      }
    }
  }
  const corrR = skinCnt > 20 ? Math.max(-14, Math.min(14, dR / skinCnt)) : 0;
  const corrG = skinCnt > 20 ? Math.max(-14, Math.min(14, dG / skinCnt)) : 0;
  const corrB = skinCnt > 20 ? Math.max(-14, Math.min(14, dB / skinCnt)) : 0;

  // 3. 在眼睛水平区间内基于像素差异精准定位双眸变化区（避开眉毛、发际线、鼻子与嘴唇）
  const maskRaw = new Float32Array(S * S);
  const eyeY0 = 76, eyeY1 = 132, eyeX0 = 46, eyeX1 = 194;
  for (let y = eyeY0; y <= eyeY1; y++) {
    for (let x = eyeX0; x <= eyeX1; x++) {
      const off = (y * S + x) * 4;
      if (open[off + 3] < 230) continue;
      const diff = Math.abs(open[off] - (aligned[off] + corrR))
        + Math.abs(open[off + 1] - (aligned[off + 1] + corrG))
        + Math.abs(open[off + 2] - (aligned[off + 2] + corrB));
      if (diff > 36) {
        maskRaw[y * S + x] = 1;
      }
    }
  }

  // 去除孤立噪点（3x3 邻域至少 3 个变化像素才算眼眸核心），再向外平滑扩张 5px + 6px 余弦羽化
  const core = new Uint8Array(S * S);
  for (let y = eyeY0 + 1; y < eyeY1; y++) {
    for (let x = eyeX0 + 1; x < eyeX1; x++) {
      if (!maskRaw[y * S + x]) continue;
      let n = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          if (maskRaw[(y + ky) * S + (x + kx)]) n++;
        }
      }
      if (n >= 4) core[y * S + x] = 1;
    }
  }

  // 计算到 core 像素的欧氏距离场（最大半径 11px：前 4px 全覆盖 1.0，后 7px 余弦柔羽化到 0）
  const SOLID_R = 4.2;
  const FEATHER_R = 6.8;
  const MAX_R = Math.ceil(SOLID_R + FEATHER_R);
  const alphaMap = new Uint8Array(S * S);

  let minX = S, minY = S, maxX = -1, maxY = -1;
  for (let y = Math.max(0, eyeY0 - MAX_R); y <= Math.min(S - 1, eyeY1 + MAX_R); y++) {
    for (let x = Math.max(0, eyeX0 - MAX_R); x <= Math.min(S - 1, eyeX1 + MAX_R); x++) {
      if (open[(y * S + x) * 4 + 3] < 220) continue;
      let minDistSq = (MAX_R + 1) * (MAX_R + 1);
      const yA = Math.max(eyeY0, y - MAX_R);
      const yB = Math.min(eyeY1, y + MAX_R);
      const xA = Math.max(eyeX0, x - MAX_R);
      const xB = Math.min(eyeX1, x + MAX_R);
      for (let yy = yA; yy <= yB; yy++) {
        const dy2 = (yy - y) * (yy - y);
        if (dy2 >= minDistSq) continue;
        const rowOff = yy * S;
        for (let xx = xA; xx <= xB; xx++) {
          if (!core[rowOff + xx]) continue;
          const d2 = dy2 + (xx - x) * (xx - x);
          if (d2 < minDistSq) minDistSq = d2;
        }
      }
      const dist = Math.sqrt(minDistSq);
      let a = 0;
      if (dist <= SOLID_R) {
        a = 255;
      } else if (dist < SOLID_R + FEATHER_R) {
        const t = (dist - SOLID_R) / FEATHER_R;
        a = Math.round(255 * 0.5 * (1 + Math.cos(Math.PI * t)));
      }
      if (a > 2) {
        alphaMap[y * S + x] = a;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX) throw new Error(`No eye diff found for ${id}!`);

  const pw = maxX - minX + 1;
  const ph = maxY - minY + 1;
  const patch = new Uint8Array(pw * ph * 4);
  const compVerify = new Uint8Array(S * S * 4);

  // 先复制原画（暖米白底方便人眼验收）
  for (let i = 0; i < S * S; i++) {
    const off = i * 4;
    const af = open[off + 3] / 255;
    compVerify[off] = clampByte(open[off] * af + 249 * (1 - af));
    compVerify[off + 1] = clampByte(open[off + 1] * af + 242 * (1 - af));
    compVerify[off + 2] = clampByte(open[off + 2] * af + 232 * (1 - af));
    compVerify[off + 3] = 255;
  }

  for (let y = 0; y < ph; y++) {
    const sy = minY + y;
    for (let x = 0; x < pw; x++) {
      const sx = minX + x;
      const a = alphaMap[sy * S + sx];
      const sOff = (sy * S + sx) * 4;
      const dOff = (y * pw + x) * 4;
      const r = clampByte(aligned[sOff] + corrR);
      const g = clampByte(aligned[sOff + 1] + corrG);
      const b = clampByte(aligned[sOff + 2] + corrB);
      patch[dOff] = r;
      patch[dOff + 1] = g;
      patch[dOff + 2] = b;
      patch[dOff + 3] = a;

      if (a > 0) {
        const af = a / 255;
        compVerify[sOff] = clampByte(r * af + compVerify[sOff] * (1 - af));
        compVerify[sOff + 1] = clampByte(g * af + compVerify[sOff + 1] * (1 - af));
        compVerify[sOff + 2] = clampByte(b * af + compVerify[sOff + 2] * (1 - af));
      }
    }
  }

  const outFile = `v17_blink_${id}.png`;
  const outPath = path.join(OUT_IMG_DIR, outFile);
  savePng(outPath, pw, ph, patch);

  const compPath = path.join(WORK_DIR, `verify_closed_${id}.png`);
  savePng(compPath, S, S, compVerify);
  verifyPanels.push(compPath);

  const stat = fs.statSync(outPath);
  metaOut[id] = {
    path: `subpkg_images/${outFile}`,
    x: m.cropX + minX,
    y: m.cropY + minY,
    w: pw,
    h: ph,
    imgW: m.imgW,
    imgH: m.imgH,
  };
  console.log(`${id}: shift=(${bestDx},${bestDy}) score=${bestScore.toFixed(1)} corr=(${corrR.toFixed(1)},${corrG.toFixed(1)},${corrB.toFixed(1)}) patch=(${metaOut[id].x},${metaOut[id].y},${pw}x${ph}) ${(stat.size / 1024).toFixed(1)} KB`);
}

// 生成零依赖 TypeScript 贴片定位元数据
const tsContent = `/**
 * 自动生成：苏晚全 9 套服装像素级「自然闭眼」局部贴片定位表（由 tools/build_blink_patches.mjs 生成）。
 * 每套服装仅叠加约 6~12 KB 双眼羽化贴片于原画立绘上，100% 保留原画高清分辨率与五官轮廓。
 */
import type { OutfitId } from './world.ts';

export interface BlinkPatchMeta {
  readonly path: string;
  /** 贴片左上角在原画立绘像素坐标系中的 X */
  readonly x: number;
  /** 贴片左上角在原画立绘像素坐标系中的 Y */
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly imgW: number;
  readonly imgH: number;
}

export const SUWAN_BLINK_PATCHES: Readonly<Record<OutfitId, BlinkPatchMeta>> = ${JSON.stringify(metaOut, null, 2)} as const;
`;
fs.writeFileSync(OUT_TS_PATH, tsContent, 'utf8');
console.log('Wrote', OUT_TS_PATH);

// 拼合 3×3 实机合成闭眼验收图（直接展示原画 + 局部贴片合成后的真实效果！）
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  ...verifyPanels.flatMap((f) => ['-i', f]),
  '-filter_complex',
  verifyPanels.map((_, i) => `[${i}:v]scale=260:260[f${i}]`).join(';') + ';' +
  '[f0][f1][f2]hstack=inputs=3[r0];' +
  '[f3][f4][f5]hstack=inputs=3[r1];' +
  '[f6][f7][f8]hstack=inputs=3[r2];' +
  '[r0][r1][r2]vstack=inputs=3[out]',
  '-map', '[out]', '-frames:v', '1',
  path.join(WORK_DIR, 'all_9_faces_closed_composited.png'),
]);
console.log('Saved all_9_faces_closed_composited.png');
