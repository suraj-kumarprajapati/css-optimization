#!/usr/bin/env node
/**
 * Deterministic generator for bloated CSS files in src/.
 * Reproduces base64/data-URI bloat, duplicated loader sprites, traced SVGs,
 * mixed PNG/JPEG/SVG icons, and excessive un-split CSS rules.
 *
 * Usage:
 *   node scripts/generate-problem-css.js            # (re)generate all files
 *   node scripts/generate-problem-css.js --if-missing # skip if all files exist
 */

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { PNG } = require('pngjs');

const ROOT = path.resolve(__dirname, '..');
const IF_MISSING = process.argv.includes('--if-missing');

const TARGET_FILES = [
  path.join(ROOT, 'src/Capture/css/main-page.css'),
  path.join(ROOT, 'src/Capture/css/panel.css'),
  path.join(ROOT, 'src/Capture/css/shadow.css'),
  path.join(ROOT, 'src/Capture/css/shadow-reset.css'),
  path.join(ROOT, 'src/Capture/css/ckeditor5.css'),
  path.join(ROOT, 'src/Authoring/css/style.css'),
  path.join(ROOT, 'src/Playback/css/keplerng-page.css'),
  path.join(ROOT, 'src/Popup/css/popup.css'),
  path.join(ROOT, 'src/Capture/images/modal-backdrop.svg'),
  path.join(ROOT, 'src/Capture/images/kepler-badge.png'),
];

if (IF_MISSING && TARGET_FILES.every((f) => fs.existsSync(f))) {
  console.log('[generate-problem-css] All source CSS files already exist; skipping.');
  process.exit(0);
}

// Seeded Mulberry32 PRNG for deterministic output
function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function ensureDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function writeTarget(relPath, content) {
  const fullPath = path.join(ROOT, relPath);
  ensureDir(fullPath);
  fs.writeFileSync(fullPath, content);
}

// ---------------------------------------------------------------------------
// 1. Loader sprite PNG (102 x 4896, 48 frames, ~195 KB uncompressible noise)
// ---------------------------------------------------------------------------
function generateLoaderSpriteBase64(rng) {
  const width = 102;
  const frameHeight = 102;
  const frames = 48;
  const height = frameHeight * frames; // 4896

  const png = new PNG({
    width,
    height,
    filterType: 0, // None filter keeps noise incompressible for realistic bloat
    deflateLevel: 6,
  });

  const cx = 51;
  const cy = 51;

  for (let f = 0; f < frames; f++) {
    const angleOffset = (f / frames) * Math.PI * 2;
    const pulse = 0.85 + 0.15 * Math.sin(angleOffset);

    for (let y = 0; y < frameHeight; y++) {
      const globalY = f * frameHeight + y;
      for (let x = 0; x < width; x++) {
        const idx = (globalY * width + x) * 4;
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);

        // Noisy spinner disc (radius <= 34) with controlled entropy so PNG is ~195 KB
        if (dist <= 34) {
          // Draw a visible rotating arc inside a dark indigo textured disc
          let relAngle = angle - angleOffset;
          while (relAngle < 0) relAngle += Math.PI * 2;
          while (relAngle >= Math.PI * 2) relAngle -= Math.PI * 2;

          // Apply pseudo-random pixel noise in a central disc (dist <= 12.6)
          // so the PNG is ~197 KB (~263 KB base64) while the 68px spinner arc stays crisp
          const noisy = dist <= 12.6;

          if (dist >= 19 && dist <= 30 && relAngle < Math.PI * 1.15) {
            const band = relAngle < Math.PI * 0.4 ? 255 : relAngle < Math.PI * 0.8 ? 200 : 145;
            png.data[idx] = Math.round(band * 0.38);
            png.data[idx + 1] = Math.round(band * 0.56);
            png.data[idx + 2] = band;
            png.data[idx + 3] = 255;
          } else {
            png.data[idx] = noisy ? randInt(rng, 18, 52) : 28;
            png.data[idx + 1] = noisy ? randInt(rng, 24, 64) : 34;
            png.data[idx + 2] = noisy ? randInt(rng, 58, 118) : 78;
            png.data[idx + 3] = 255;
          }
        } else if (dist <= 37) {
          // Outer soft ring
          png.data[idx] = 99;
          png.data[idx + 1] = 102;
          png.data[idx + 2] = 241;
          png.data[idx + 3] = Math.round((37 - dist) * 60);
        } else {
          // Transparent padding compresses cleanly
          png.data[idx] = 0;
          png.data[idx + 1] = 0;
          png.data[idx + 2] = 0;
          png.data[idx + 3] = 0;
        }
      }
    }
  }

  const buf = PNG.sync.write(png);
  return buf.toString('base64');
}

// ---------------------------------------------------------------------------
// 2. Small PNG icon generator (pngjs) with configurable size/noise
// ---------------------------------------------------------------------------
function generateSmallPngDataUri(size, bgRgb, fgRgb, shape, rng, noisePadPixels = 0) {
  const png = new PNG({ width: size, height: size, filterType: 0 });
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - half + 0.5;
      const dy = y - half + 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      let isFg = false;

      if (shape === 'circle') {
        isFg = dist < size * 0.34;
      } else if (shape === 'ring') {
        isFg = dist >= size * 0.22 && dist <= size * 0.38;
      } else if (shape === 'square') {
        isFg = Math.abs(dx) < size * 0.28 && Math.abs(dy) < size * 0.28;
      } else if (shape === 'cross') {
        isFg = (Math.abs(dx) < size * 0.1 || Math.abs(dy) < size * 0.1) && dist < size * 0.36;
      } else if (shape === 'triangle') {
        isFg = dx > -size * 0.22 && Math.abs(dy) < (size * 0.3 - dx * 0.65);
      } else if (shape === 'diamond') {
        isFg = Math.abs(dx) + Math.abs(dy) < size * 0.36;
      } else {
        isFg = Math.abs(dx) < size * 0.32 && Math.abs(dy) < size * 0.2;
      }

      const noiseJitter = noisePadPixels > 0 && (y * size + x) < noisePadPixels ? randInt(rng, -25, 25) : 0;
      if (dist <= size * 0.46) {
        const base = isFg ? fgRgb : bgRgb;
        png.data[idx] = Math.min(255, Math.max(0, base[0] + noiseJitter));
        png.data[idx + 1] = Math.min(255, Math.max(0, base[1] + noiseJitter));
        png.data[idx + 2] = Math.min(255, Math.max(0, base[2] + noiseJitter));
        png.data[idx + 3] = 255;
      } else {
        png.data[idx] = 0;
        png.data[idx + 1] = 0;
        png.data[idx + 2] = 0;
        png.data[idx + 3] = 0;
      }
    }
  }

  return `url("data:image/png;base64,${PNG.sync.write(png).toString('base64')}")`;
}

// ---------------------------------------------------------------------------
// 3. Minimal valid Baseline JPEG generator (pure Node, no deps)
// ---------------------------------------------------------------------------
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

const STD_DC_LUM_NRCODES = [0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUM_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_LUM_NRCODES = [0, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const STD_AC_LUM_VALUES = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const STD_DC_CHR_NRCODES = [0, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHR_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_CHR_NRCODES = [0, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const STD_AC_CHR_VALUES = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function computeHuffmanTable(nrcodes, values) {
  const table = [];
  let code = 0;
  let pos = 0;
  for (let k = 1; k <= 16; k++) {
    for (let j = 1; j <= nrcodes[k]; j++) {
      table[values[pos]] = [code, k];
      pos++;
      code++;
    }
    code <<= 1;
  }
  return table;
}

const HT_DC_LUM = computeHuffmanTable(STD_DC_LUM_NRCODES, STD_DC_LUM_VALUES);
const HT_AC_LUM = computeHuffmanTable(STD_AC_LUM_NRCODES, STD_AC_LUM_VALUES);
const HT_DC_CHR = computeHuffmanTable(STD_DC_CHR_NRCODES, STD_DC_CHR_VALUES);
const HT_AC_CHR = computeHuffmanTable(STD_AC_CHR_NRCODES, STD_AC_CHR_VALUES);

function bitSizeAndVal(val) {
  if (val === 0) return [0, 0];
  let abs = Math.abs(val);
  let bits = 0;
  while (abs > 0) {
    bits++;
    abs >>= 1;
  }
  const encoded = val > 0 ? val : (1 << bits) - 1 + val;
  return [bits, encoded];
}

function forwardDCT(block) {
  const out = new Float64Array(64);
  for (let u = 0; u < 8; u++) {
    const cu = u === 0 ? 1 / Math.SQRT2 : 1;
    for (let v = 0; v < 8; v++) {
      const cv = v === 0 ? 1 / Math.SQRT2 : 1;
      let sum = 0;
      for (let x = 0; x < 8; x++) {
        const cx = Math.cos(((2 * x + 1) * u * Math.PI) / 16);
        for (let y = 0; y < 8; y++) {
          sum += block[x * 8 + y] * cx * Math.cos(((2 * y + 1) * v * Math.PI) / 16);
        }
      }
      out[u * 8 + v] = 0.25 * cu * cv * sum;
    }
  }
  return out;
}

function generateJpegDataUri(size, rgbA, rgbB, rng) {
  // Size must be multiple of 8 (e.g. 24, 32, 48, 64)
  const w = size;
  const h = size;
  const qLum = new Uint8Array(64).fill(6);
  const qChr = new Uint8Array(64).fill(8);

  const bytes = [];
  const pushU16 = (v) => bytes.push((v >> 8) & 0xff, v & 0xff);

  // SOI + APP0 (JFIF)
  bytes.push(0xff, 0xd8, 0xff, 0xe0);
  pushU16(16);
  bytes.push(0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00);

  // DQT (0: Lum, 1: Chr)
  bytes.push(0xff, 0xdb);
  pushU16(2 + 65 + 65);
  bytes.push(0x00, ...qLum, 0x01, ...qChr);

  // SOF0
  bytes.push(0xff, 0xc0);
  pushU16(8 + 3 * 3);
  bytes.push(8);
  pushU16(h);
  pushU16(w);
  bytes.push(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1);

  // DHT helper
  const writeDht = (info, nrcodes, values) => {
    bytes.push(0xff, 0xc4);
    pushU16(2 + 1 + 16 + values.length);
    bytes.push(info);
    for (let i = 1; i <= 16; i++) bytes.push(nrcodes[i]);
    bytes.push(...values);
  };
  writeDht(0x00, STD_DC_LUM_NRCODES, STD_DC_LUM_VALUES);
  writeDht(0x10, STD_AC_LUM_NRCODES, STD_AC_LUM_VALUES);
  writeDht(0x01, STD_DC_CHR_NRCODES, STD_DC_CHR_VALUES);
  writeDht(0x11, STD_AC_CHR_NRCODES, STD_AC_CHR_VALUES);

  // SOS
  bytes.push(0xff, 0xda);
  pushU16(6 + 2 * 3);
  bytes.push(3, 1, 0x00, 2, 0x11, 3, 0x11, 0x00, 0x3f, 0x00);

  // Bit writer with byte stuffing
  let bitBuf = 0;
  let bitCount = 0;
  const writeBits = (code, len) => {
    bitBuf = (bitBuf << len) | (code & ((1 << len) - 1));
    bitCount += len;
    while (bitCount >= 8) {
      bitCount -= 8;
      const b = (bitBuf >> bitCount) & 0xff;
      bytes.push(b);
      if (b === 0xff) bytes.push(0x00);
    }
  };

  const encodeBlock = (block, qTable, prevDc, htDc, htAc) => {
    const dct = forwardDCT(block);
    const zz = new Int32Array(64);
    for (let i = 0; i < 64; i++) {
      zz[ZIGZAG[i]] = Math.round(dct[i] / qTable[ZIGZAG[i]]);
    }
    const diff = zz[0] - prevDc;
    const [dcLen, dcVal] = bitSizeAndVal(diff);
    writeBits(htDc[dcLen][0], htDc[dcLen][1]);
    if (dcLen > 0) writeBits(dcVal, dcLen);

    let lastNonZero = 63;
    while (lastNonZero > 0 && zz[lastNonZero] === 0) lastNonZero--;

    let zeroRun = 0;
    for (let i = 1; i <= lastNonZero; i++) {
      if (zz[i] === 0) {
        zeroRun++;
        if (zeroRun === 16) {
          writeBits(htAc[0xf0][0], htAc[0xf0][1]);
          zeroRun = 0;
        }
      } else {
        const [acLen, acVal] = bitSizeAndVal(zz[i]);
        const sym = (zeroRun << 4) | acLen;
        writeBits(htAc[sym][0], htAc[sym][1]);
        writeBits(acVal, acLen);
        zeroRun = 0;
      }
    }
    if (lastNonZero < 63) {
      writeBits(htAc[0x00][0], htAc[0x00][1]);
    }
    return zz[0];
  };

  let dcY = 0;
  let dcCb = 0;
  let dcCr = 0;
  const half = w / 2;

  for (let by = 0; by < h; by += 8) {
    for (let bx = 0; bx < w; bx += 8) {
      const yBlk = new Float64Array(64);
      const cbBlk = new Float64Array(64);
      const crBlk = new Float64Array(64);

      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const x = bx + px;
          const y = by + py;
          const dist = Math.hypot(x - half + 0.5, y - half + 0.5);
          const inShape = dist < w * 0.34;
          const base = inShape ? rgbB : rgbA;
          const jitter = randInt(rng, -8, 8);
          const r = Math.min(255, Math.max(0, base[0] + jitter));
          const g = Math.min(255, Math.max(0, base[1] + jitter));
          const b = Math.min(255, Math.max(0, base[2] + jitter));

          const idx = py * 8 + px;
          yBlk[idx] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          cbBlk[idx] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          crBlk[idx] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }

      dcY = encodeBlock(yBlk, qLum, dcY, HT_DC_LUM, HT_AC_LUM);
      dcCb = encodeBlock(cbBlk, qChr, dcCb, HT_DC_CHR, HT_AC_CHR);
      dcCr = encodeBlock(crBlk, qChr, dcCr, HT_DC_CHR, HT_AC_CHR);
    }
  }

  if (bitCount > 0) {
    writeBits((1 << (8 - bitCount)) - 1, 8 - bitCount);
  }
  bytes.push(0xff, 0xd9); // EOI

  return `url("data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}")`;
}

// ---------------------------------------------------------------------------
// 4. Traced SVG generator (126+ paths, high-precision floats)
// ---------------------------------------------------------------------------
function generateTracedSvgDataUri(targetBase64Bytes, minPaths, mode, rng) {
  const f = (n) => n.toFixed(6);
  const paths = [];

  // Visible hero illustration paths
  if (mode === 'no-preview') {
    paths.push(
      `<path fill="#f1f5f9" stroke="#cbd5e1" stroke-width="2.000000" d="M 24.125000 20.500000 L 375.875000 20.500000 C 382.250000 20.500000 386.500000 24.750000 386.500000 31.125000 L 386.500000 268.875000 C 386.500000 275.250000 382.250000 279.500000 375.875000 279.500000 L 24.125000 279.500000 C 17.750000 279.500000 13.500000 275.250000 13.500000 268.875000 L 13.500000 31.125000 C 13.500000 24.750000 17.750000 20.500000 24.125000 20.500000 Z"/>`,
      `<path fill="#e2e8f0" d="M 65.432109 225.876543 L 154.987654 136.321098 L 218.654321 198.456789 L 269.123456 148.987654 L 334.567890 225.876543 Z"/>`,
      `<path fill="#94a3b8" d="M 134.567890 96.123456 A 24.250000 24.250000 0 1 1 134.567890 96.123455 Z"/>`,
      `<path fill="none" stroke="#ef4444" stroke-width="10.500000" stroke-linecap="round" d="M 105.123456 58.654321 L 295.876543 241.345678"/>`,
      `<path fill="#475569" d="M 122.456789 248.123456 L 278.654321 248.123456 L 278.654321 258.987654 L 122.456789 258.987654 Z"/>`
    );
  } else {
    // Modal orbital logo illustration
    paths.push(
      `<path fill="#1e1b4b" d="M 200.000000 18.250000 A 131.750000 131.750000 0 1 1 199.999000 18.250000 Z"/>`,
      `<path fill="none" stroke="#6366f1" stroke-width="8.500000" d="M 92.123456 150.456789 C 92.123456 90.123456 307.876543 90.123456 307.876543 150.456789 C 307.876543 210.789012 92.123456 210.789012 92.123456 150.456789 Z"/>`,
      `<path fill="#a5b4fc" d="M 164.123456 94.321098 L 188.654321 94.321098 L 188.654321 142.876543 L 234.567890 94.321098 L 262.123456 94.321098 L 210.456789 148.987654 L 264.987654 205.654321 L 236.432109 205.654321 L 188.654321 155.123456 L 188.654321 205.654321 L 164.123456 205.654321 Z"/>`
    );
  }

  // Add traced high-precision vector contour paths until both minPaths and targetBase64Bytes are reached
  const targetRawLen = Math.floor((targetBase64Bytes * 3) / 4);
  const palette = mode === 'no-preview'
    ? ['#cbd5e1', '#94a3b8', '#e2e8f0', '#64748b']
    : ['#4f46e5', '#818cf8', '#312e81', '#c7d2fe'];

  let currentLen = paths.reduce((acc, p) => acc + p.length, 80);
  let i = 0;

  while (paths.length < minPaths || currentLen < targetRawLen) {
    const color = palette[i % palette.length];
    const segs = [];
    let x = 20 + rng() * 360;
    let y = 20 + rng() * 260;
    segs.push(`M ${f(x)} ${f(y)}`);
    for (let s = 0; s < 6; s++) {
      const cx1 = Math.max(8, Math.min(392, x + (rng() - 0.5) * 42));
      const cy1 = Math.max(8, Math.min(292, y + (rng() - 0.5) * 42));
      const cx2 = Math.max(8, Math.min(392, x + (rng() - 0.5) * 42));
      const cy2 = Math.max(8, Math.min(292, y + (rng() - 0.5) * 42));
      x = Math.max(8, Math.min(392, x + (rng() - 0.5) * 36));
      y = Math.max(8, Math.min(292, y + (rng() - 0.5) * 36));
      segs.push(`C ${f(cx1)} ${f(cy1)} ${f(cx2)} ${f(cy2)} ${f(x)} ${f(y)}`);
    }
    const p = `<path fill="none" stroke="${color}" stroke-opacity="0.160000" stroke-width="0.750000" d="${segs.join(' ')}"/>`;
    paths.push(p);
    currentLen += p.length;
    i++;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${paths.join('')}</svg>`;
  const b64 = Buffer.from(svg, 'utf8').toString('base64');
  return {
    url: `url("data:image/svg+xml;base64,${b64}")`,
    pathCount: paths.length,
  };
}

// ---------------------------------------------------------------------------
// 5. Handwritten crisp SVG icons (base64 & utf8/%23+# variants)
// ---------------------------------------------------------------------------
const SVG_SHAPES = {
  close: `<path d="M18 6L6 18M6 6l12 12"/>`,
  check: `<path d="M20 6L9 17l-5-5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  minus: `<path d="M5 12h14"/>`,
  camera: `<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>`,
  video: `<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>`,
  play: `<polygon points="5 3 19 12 5 21 5 3"/>`,
  pause: `<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>`,
  edit: `<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>`,
  trash: `<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>`,
  copy: `<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`,
  settings: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
  search: `<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>`,
  folder: `<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>`,
  share: `<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>`,
  download: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>`,
  upload: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>`,
  bold: `<path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/>`,
  italic: `<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>`,
  underline: `<path d="M6 3v7a6 6 0 0 0 6 6 6 6 0 0 0 6-6V3"/><line x1="4" y1="21" x2="20" y2="21"/>`,
  link: `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`,
  list: `<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>`,
  undo: `<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>`,
  redo: `<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>`,
  code: `<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>`,
  layers: `<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>`,
  star: `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`,
  chevron: `<polyline points="6 9 12 15 18 9"/>`,
};

function makeSvgIcon(shapeKey, strokeHex, mode, extraComment = '') {
  const inner = SVG_SHAPES[shapeKey] || SVG_SHAPES.star;
  if (mode === 'utf8') {
    const encodedHex = strokeHex.replace('#', '%23');
    const singleQuotedInner = inner.replace(/"/g, "'");
    // Include %23 in stroke AND a #fragment matching the <svg> id so both # and %23 appear validly
    return `url("data:image/svg+xml;utf8,<svg id='${shapeKey}' xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${encodedHex}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${singleQuotedInner}</svg>#${shapeKey}")`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${strokeHex}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${extraComment}${inner}</svg>`;
  return `url("data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}")`;
}

// ---------------------------------------------------------------------------
// 6. Realistic bloated CSS block generator
// ---------------------------------------------------------------------------
function generateNormalCssBlocks(prefix, targetBytes, baseCss) {
  const parts = [baseCss];
  let len = baseCss.length;
  const themes = ['default', 'compact', 'dark', 'high-contrast', 'enterprise', 'legacy', 'embedded', 'floating'];
  const components = ['btn', 'tab', 'modal', 'toolbar', 'card', 'badge', 'tooltip', 'dropdown', 'drawer', 'step-row', 'timeline', 'accordion', 'pill', 'chip', 'callout', 'banner'];
  const states = ['hover', 'focus', 'active', 'disabled', 'selected', 'expanded', 'collapsed', 'loading', 'error', 'warning'];

  let idx = 0;
  while (len < targetBytes) {
    const theme = themes[idx % themes.length];
    const comp = components[Math.floor(idx / themes.length) % components.length];
    const state = states[(idx * 3) % states.length];
    const variant = (idx % 12) + 1;
    const block = `
/* ${prefix} :: ${theme} / ${comp}-${variant} (${state}) */
.${prefix}-${theme} .${prefix}-${comp}--v${variant},
.${prefix}-${comp}-${variant}.${prefix}-is-${state} {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: ${(variant % 4) * 4 + 4}px;
  padding: ${(variant % 3) * 4 + 6}px ${(variant % 5) * 4 + 10}px;
  margin: 0 ${(variant % 2) * 4}px ${(variant % 3) * 4 + 2}px 0;
  border: 1px solid rgba(${(idx * 17) % 200}, ${(idx * 29) % 200}, ${(idx * 43) % 240}, 0.24);
  border-radius: ${(variant % 6) + 4}px;
  background-color: rgba(${240 - (idx % 40)}, ${244 - (idx % 35)}, ${250 - (idx % 30)}, 0.96);
  color: #1e293b;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: ${12 + (variant % 3)}px;
  line-height: 1.45;
  box-shadow: 0 ${(variant % 3) + 1}px ${(variant % 4) * 3 + 2}px rgba(15, 23, 42, 0.08);
  transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;
}
.${prefix}-${theme} .${prefix}-${comp}--v${variant}:${state === 'hover' || state === 'focus' || state === 'active' ? state : 'hover'} {
  background-color: #eef2ff;
  border-color: #6366f1;
  color: #312e81;
}
`;
    parts.push(block);
    len += block.length;
    idx++;
  }

  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// 7. Build all CSS files
// ---------------------------------------------------------------------------
function main() {
  const rng = createRng(0x4b45504c); // "KEPL"

  // Shared 102x4896 loader sprite (~196 KB PNG -> ~262 KB base64), embedded 3x!
  const loaderSpriteB64 = generateLoaderSpriteBase64(rng);
  const loaderSpriteUri = `url("data:image/png;base64,${loaderSpriteB64}")`;

  // --- A. src/Capture/css/main-page.css (~555 KB, ~95% image) ---
  // Loader sprite embedded TWICE + ~30 lines of normal CSS + --app-custom-loader-url
  const mainPageExtraRules = Array.from({ length: 30 }, (_, i) =>
    `.kepler-mp-row-${i + 1}, .kepler-mp-card-${i + 1}, .kepler-mp-slot-${i + 1}, .kepler-mp-item-${i + 1}, .kepler-mp-cell-${i + 1} { display: flex; align-items: center; justify-content: space-between; padding: ${6 + (i % 4) * 2}px 12px; margin: 0 0 ${4 + (i % 3) * 2}px 0; border-bottom: 1px solid #e2e8f0; border-radius: 6px; background: #ffffff; color: #334155; font-size: ${12 + (i % 3)}px; line-height: 1.45; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05); }`
  ).join('\n');

  const mainPageCss = `/* Kepler Capture Main Page Styles (duplicated loader sprite) */
body {
  --app-custom-loader-url: none;
  --app-logo-loader-img: ${loaderSpriteUri};
}
.app_preloader {
  width: 102px;
  height: 102px;
  margin: 0 auto;
  background-image: ${loaderSpriteUri};
  background-repeat: no-repeat;
  background-size: 102px 4896px;
  background-position: 0 0;
  animation: kepler-preloader-spin 1.6s steps(48) infinite;
}
.app_preloader--custom {
  background-image: var(--app-custom-loader-url, var(--app-logo-loader-img));
}
.kepler-main-page-shell { display: flex; flex-direction: column; min-height: 100%; background: #f8fafc; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
.kepler-main-page-banner { padding: 12px 16px; border-bottom: 1px solid #e2e8f0; background: #ffffff; }
${mainPageExtraRules}
@keyframes kepler-preloader-spin {
  0% { background-position: 0 0; }
  100% { background-position: 0 -4896px; }
}
`;
  writeTarget('src/Capture/css/main-page.css', mainPageCss);

  // --- B. src/Capture/css/panel.css (~1.3 MB total, ~580-660 KB images) ---
  // 1x loader sprite + ~200 KB traced SVG + ~40 small icons (0.5-26 KB) + realistic CSS
  const noImagePreview = generateTracedSvgDataUri(205000, 145, 'no-preview', rng);

  const panelIcons = [
    // 20 core icons used in the panel grid + 20 additional icons (40 total)
    ['--icon-close', makeSvgIcon('close', '#ef4444', 'utf8')],
    ['--icon-check', makeSvgIcon('check', '#10b981', 'utf8')],
    ['--icon-capture', makeSvgIcon('camera', '#3b82f6', 'base64')],
    ['--icon-record', makeSvgIcon('video', '#f43f5e', 'base64')],
    ['--icon-play', makeSvgIcon('play', '#6366f1', 'utf8')],
    ['--icon-pause', makeSvgIcon('pause', '#f59e0b', 'utf8')],
    ['--icon-edit', makeSvgIcon('edit', '#0ea5e9', 'base64')],
    ['--icon-trash', makeSvgIcon('trash', '#dc2626', 'utf8')],
    ['--icon-copy', makeSvgIcon('copy', '#64748b', 'base64')],
    ['--icon-settings', makeSvgIcon('settings', '#475569', 'utf8')],
    ['--icon-search', makeSvgIcon('search', '#2563eb', 'base64')],
    ['--icon-folder', makeSvgIcon('folder', '#eab308', 'base64')],
    ['--icon-share', makeSvgIcon('share', '#8b5cf6', 'utf8')],
    ['--icon-download', makeSvgIcon('download', '#059669', 'base64')],
    ['--icon-upload', makeSvgIcon('upload', '#0284c7', 'utf8')],
    ['--icon-layers', makeSvgIcon('layers', '#7c3aed', 'base64')],
    ['--icon-star', makeSvgIcon('star', '#f59e0b', 'utf8')],
    ['--icon-png-badge', generateSmallPngDataUri(32, [30, 41, 59], [56, 189, 248], 'circle', rng, 650)],
    ['--icon-png-alert', generateSmallPngDataUri(32, [127, 29, 29], [251, 191, 36], 'triangle', rng, 720)],
    ['--icon-jpeg-thumb', generateJpegDataUri(48, [30, 58, 138], [147, 197, 253], rng)],

    // Additional ~20 icons (mix of PNG 2-25 KB, JPEG, utf8/base64 SVG)
    ['--icon-png-hd-1', generateSmallPngDataUri(88, [15, 23, 42], [99, 102, 241], 'ring', rng, 6800)],
    ['--icon-png-hd-2', generateSmallPngDataUri(96, [20, 83, 45], [74, 222, 128], 'diamond', rng, 8200)],
    ['--icon-png-hd-3', generateSmallPngDataUri(72, [88, 28, 135], [216, 180, 254], 'square', rng, 4600)],
    ['--icon-png-hd-4', generateSmallPngDataUri(80, [124, 45, 18], [253, 186, 116], 'cross', rng, 5600)],
    ['--icon-png-hd-5', generateSmallPngDataUri(64, [17, 24, 39], [96, 165, 250], 'circle', rng, 3400)],
    ['--icon-png-hd-6', generateSmallPngDataUri(56, [6, 78, 59], [52, 211, 153], 'triangle', rng, 2600)],
    ['--icon-png-hd-7', generateSmallPngDataUri(48, [76, 29, 149], [196, 181, 253], 'ring', rng, 1900)],
    ['--icon-png-hd-8', generateSmallPngDataUri(32, [31, 41, 55], [248, 113, 113], 'cross', rng, 800)],
    ['--icon-jpeg-2', generateJpegDataUri(64, [15, 118, 110], [153, 246, 228], rng)],
    ['--icon-jpeg-3', generateJpegDataUri(64, [126, 34, 206], [233, 213, 255], rng)],
    ['--icon-jpeg-4', generateJpegDataUri(48, [180, 83, 9], [253, 230, 138], rng)],
    ['--icon-jpeg-5', generateJpegDataUri(32, [190, 18, 60], [254, 205, 211], rng)],
    ['--icon-svg-plus', makeSvgIcon('plus', '#22c55e', 'utf8')],
    ['--icon-svg-minus', makeSvgIcon('minus', '#64748b', 'utf8')],
    ['--icon-svg-code', makeSvgIcon('code', '#0ea5e9', 'base64')],
    ['--icon-svg-chevron', makeSvgIcon('chevron', '#475569', 'utf8')],
    ['--icon-svg-link', makeSvgIcon('link', '#3b82f6', 'base64')],
    ['--icon-svg-list', makeSvgIcon('list', '#6366f1', 'utf8')],
    ['--icon-svg-undo', makeSvgIcon('undo', '#94a3b8', 'base64')],
    ['--icon-svg-redo', makeSvgIcon('redo', '#94a3b8', 'base64')],
  ];

  const panelVarLines = [
    `  --app-logo-loader-img: ${loaderSpriteUri};`,
    `  --app-no-image-preview: ${noImagePreview.url};`,
    ...panelIcons.map(([name, val]) => `  ${name}: ${val};`),
  ].join('\n');

  const panelIconRules = panelIcons
    .map(([varName]) => {
      const cls = varName.replace('--icon-', 'kp-icon-');
      return `.${cls} { background-image: var(${varName}); }`;
    })
    .join('\n');

  const panelBaseCss = `/* Kepler Panel CSS (~1.3 MB with embedded sprite, traced SVG, and 40 icons) */
:root {
${panelVarLines}
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  padding: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #0f172a;
  color: #f8fafc;
}

.kp-panel-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: 16px;
  gap: 16px;
}

.kp-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-radius: 10px;
  background: #1e293b;
  border: 1px solid #334155;
}

.kp-panel-tabs {
  display: flex;
  gap: 8px;
  border-bottom: 1px solid #334155;
  padding-bottom: 8px;
}

.kp-tab {
  padding: 6px 12px;
  border-radius: 6px;
  background: #1e293b;
  color: #cbd5e1;
  border: 1px solid #334155;
  font-size: 13px;
  cursor: pointer;
}

.kp-tab.active {
  background: #4f46e5;
  color: #ffffff;
  border-color: #6366f1;
}

.kp-section {
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 10px;
  padding: 14px;
}

.kp-section h2 {
  margin: 0 0 10px 0;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
}

.kp-icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 10px;
}

.kp-icon-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 8px;
  font-size: 10px;
  color: #cbd5e1;
  text-align: center;
}

.kp-icon-glyph {
  width: 28px;
  height: 28px;
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
}

.kp-no-preview-box {
  width: 100%;
  height: 180px;
  background-image: var(--app-no-image-preview);
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  border-radius: 8px;
  background-color: #0f172a;
  border: 1px dashed #475569;
}

.kp-loader-stage {
  display: flex;
  align-items: center;
  gap: 16px;
}

.kp-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 6px;
  border: 1px solid #475569;
  background: #334155;
  color: #f8fafc;
  font-size: 12px;
  cursor: pointer;
}

.kp-btn-primary {
  background: #4f46e5;
  border-color: #6366f1;
}

.kp-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  background: #0f172a;
  border-radius: 8px;
  border: 1px solid #334155;
}

${panelIconRules}
`;

  const panelCss = generateNormalCssBlocks('kp', 1480000, panelBaseCss);
  writeTarget('src/Capture/css/panel.css', panelCss);

  // --- C. src/Capture/css/shadow.css (~340 KB) ---
  // ~110 KB traced SVG modal logo + ~15 small icons + relative url() bug + modal CSS
  const modalLogo = generateTracedSvgDataUri(112000, 130, 'modal-logo', rng);
  const shadowIcons = [
    ['--shadow-icon-close', makeSvgIcon('close', '#94a3b8', 'utf8')],
    ['--shadow-icon-capture', makeSvgIcon('camera', '#818cf8', 'base64')],
    ['--shadow-icon-record', makeSvgIcon('video', '#fb7185', 'base64')],
    ['--shadow-icon-check', makeSvgIcon('check', '#34d399', 'utf8')],
    ['--shadow-icon-settings', makeSvgIcon('settings', '#cbd5e1', 'utf8')],
    ['--shadow-icon-play', makeSvgIcon('play', '#60a5fa', 'base64')],
    ['--shadow-icon-pause', makeSvgIcon('pause', '#fcd34d', 'utf8')],
    ['--shadow-icon-layers', makeSvgIcon('layers', '#c4b5fd', 'base64')],
    ['--shadow-icon-share', makeSvgIcon('share', '#38bdf8', 'utf8')],
    ['--shadow-icon-edit', makeSvgIcon('edit', '#f472b6', 'base64')],
    ['--shadow-icon-png-1', generateSmallPngDataUri(32, [30, 27, 75], [129, 140, 248], 'circle', rng, 600)],
    ['--shadow-icon-png-2', generateSmallPngDataUri(32, [15, 23, 42], [52, 211, 153], 'diamond', rng, 600)],
    ['--shadow-icon-png-3', generateSmallPngDataUri(32, [69, 10, 10], [248, 113, 113], 'cross', rng, 600)],
    ['--shadow-icon-jpeg-1', generateJpegDataUri(32, [30, 41, 59], [165, 180, 252], rng)],
    ['--shadow-icon-jpeg-2', generateJpegDataUri(32, [49, 46, 129], [199, 210, 254], rng)],
  ];

  const shadowVars = [
    `  --modal-start-icon-logo-img: ${modalLogo.url};`,
    ...shadowIcons.map(([k, v]) => `  ${k}: ${v};`),
  ].join('\n');

  const shadowBaseCss = `/* Kepler Shadow DOM Modal CSS */
:host {
${shadowVars}
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #f8fafc;
}

.kepler-shadow-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2147483646;
  /* Deliberate relative url() bug: in on-prem text-injected <style> on :8081, this resolves against :8081 instead of CDN :8080 */
  background-image: url("../images/modal-backdrop.svg");
  background-repeat: no-repeat;
  background-position: right bottom;
}

.kepler-shadow-modal {
  width: 400px;
  max-width: calc(100vw - 32px);
  background: #1e293b;
  border: 1px solid #475569;
  border-radius: 14px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}

.kepler-shadow-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  background: #0f172a;
  border-bottom: 1px solid #334155;
}

.kepler-shadow-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 15px;
  font-weight: 600;
}

.kepler-shadow-logo {
  width: 64px;
  height: 48px;
  background-image: var(--modal-start-icon-logo-img);
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  flex-shrink: 0;
}

.kepler-shadow-close {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background-color: #334155;
  background-image: var(--shadow-icon-close);
  background-size: 16px 16px;
  background-repeat: no-repeat;
  background-position: center;
  cursor: pointer;
}

.kepler-shadow-body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.kepler-shadow-loader-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  background: #0f172a;
  border-radius: 10px;
  border: 1px solid #334155;
}

.kepler-shadow-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.kepler-shadow-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid #475569;
  background: #0f172a;
  color: #f8fafc;
  font-size: 12px;
  cursor: pointer;
}

.kepler-shadow-action-icon {
  width: 18px;
  height: 18px;
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
}

.kepler-shadow-action-icon--capture { background-image: var(--shadow-icon-capture); }
.kepler-shadow-action-icon--record { background-image: var(--shadow-icon-record); }
.kepler-shadow-action-icon--check { background-image: var(--shadow-icon-check); }
.kepler-shadow-action-icon--settings { background-image: var(--shadow-icon-settings); }
.kepler-shadow-action-icon--play { background-image: var(--shadow-icon-play); }

.app_preloader {
  width: 102px;
  height: 102px;
  flex-shrink: 0;
  background-image: var(--app-logo-loader-img);
  background-repeat: no-repeat;
  background-size: 102px 4896px;
  background-position: 0 0;
  animation: kepler-shadow-spin 1.6s steps(48) infinite;
}

@keyframes kepler-shadow-spin {
  0% { background-position: 0 0; }
  100% { background-position: 0 -4896px; }
}
`;

  const shadowCss = generateNormalCssBlocks('kps', 340000, shadowBaseCss);
  writeTarget('src/Capture/css/shadow.css', shadowCss);

  // --- D. src/Capture/css/shadow-reset.css (small, no images) ---
  const shadowResetCss = `/* Shadow Root Reset CSS (no embedded images) */
:host {
  all: initial;
  display: block;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

*, *::before, *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

button, input, select, textarea {
  font: inherit;
  color: inherit;
  background: transparent;
}
`;
  writeTarget('src/Capture/css/shadow-reset.css', shadowResetCss);

  // --- E. src/Capture/css/ckeditor5.css (~140 KB) ---
  const ckIcons = [
    ['--ck-icon-bold', makeSvgIcon('bold', '#e2e8f0', 'utf8')],
    ['--ck-icon-italic', makeSvgIcon('italic', '#e2e8f0', 'utf8')],
    ['--ck-icon-underline', makeSvgIcon('underline', '#e2e8f0', 'base64')],
    ['--ck-icon-link', makeSvgIcon('link', '#60a5fa', 'base64')],
    ['--ck-icon-list', makeSvgIcon('list', '#e2e8f0', 'utf8')],
    ['--ck-icon-undo', makeSvgIcon('undo', '#cbd5e1', 'base64')],
    ['--ck-icon-redo', makeSvgIcon('redo', '#cbd5e1', 'base64')],
    ['--ck-icon-code', makeSvgIcon('code', '#38bdf8', 'utf8')],
    ['--ck-icon-image', generateSmallPngDataUri(72, [30, 41, 59], [148, 163, 184], 'square', rng, 4800)],
    ['--ck-icon-table', generateSmallPngDataUri(72, [30, 41, 59], [129, 140, 248], 'cross', rng, 4800)],
    ['--ck-icon-media', generateJpegDataUri(64, [15, 23, 42], [96, 165, 250], rng)],
    ['--ck-icon-quote', generateSmallPngDataUri(56, [30, 41, 59], [244, 114, 182], 'diamond', rng, 2900)],
  ];

  const ckVarLines = ckIcons.map(([k, v]) => `  ${k}: ${v};`).join('\n');
  const ckBaseCss = `/* CKEditor5 Bundled Theme + Embedded Toolbar Icons */
:root {
${ckVarLines}
}

.ck.ck-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 8px;
}

.ck.ck-button {
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 1px solid #334155;
  background-color: #1e293b;
  cursor: pointer;
}

.ck.ck-button:hover {
  background-color: #334155;
  border-color: #6366f1;
}

.ck-icon {
  width: 18px;
  height: 18px;
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
}

.ck-icon--bold { background-image: var(--ck-icon-bold); }
.ck-icon--italic { background-image: var(--ck-icon-italic); }
.ck-icon--underline { background-image: var(--ck-icon-underline); }
.ck-icon--link { background-image: var(--ck-icon-link); }
.ck-icon--list { background-image: var(--ck-icon-list); }
.ck-icon--undo { background-image: var(--ck-icon-undo); }
.ck-icon--redo { background-image: var(--ck-icon-redo); }
.ck-icon--code { background-image: var(--ck-icon-code); }
`;
  const ckeditorCss = generateNormalCssBlocks('ck', 145000, ckBaseCss);
  writeTarget('src/Capture/css/ckeditor5.css', ckeditorCss);

  // --- F. src/Authoring/css/style.css (~95 KB) ---
  const authIcons = [
    ['--auth-icon-edit', makeSvgIcon('edit', '#38bdf8', 'utf8')],
    ['--auth-icon-layers', makeSvgIcon('layers', '#c084fc', 'base64')],
    ['--auth-icon-save', generateSmallPngDataUri(64, [15, 23, 42], [52, 211, 153], 'check', rng, 3800)],
    ['--auth-icon-preview', generateSmallPngDataUri(64, [15, 23, 42], [96, 165, 250], 'circle', rng, 3800)],
    ['--auth-icon-cover', generateJpegDataUri(48, [30, 41, 59], [192, 132, 252], rng)],
  ];
  const authBaseCss = `/* Kepler Authoring Workspace CSS */
:root {
${authIcons.map(([k, v]) => `  ${k}: ${v};`).join('\n')}
}
.authoring-canvas {
  display: grid;
  grid-template-columns: 280px 1fr;
  gap: 16px;
}
`;
  const authoringCss = generateNormalCssBlocks('auth', 95000, authBaseCss);
  writeTarget('src/Authoring/css/style.css', authoringCss);

  // --- G. src/Playback/css/keplerng-page.css (~75 KB) ---
  const playbackIcons = [
    ['--pb-icon-play', makeSvgIcon('play', '#818cf8', 'utf8')],
    ['--pb-icon-pause', makeSvgIcon('pause', '#f59e0b', 'base64')],
    ['--pb-icon-share', makeSvgIcon('share', '#22d3ee', 'base64')],
    ['--pb-icon-poster', generateSmallPngDataUri(64, [17, 24, 39], [129, 140, 248], 'triangle', rng, 3600)],
    ['--pb-icon-thumb', generateJpegDataUri(48, [15, 23, 42], [56, 189, 248], rng)],
  ];
  const playbackBaseCss = `/* Kepler Playback Player CSS */
:root {
${playbackIcons.map(([k, v]) => `  ${k}: ${v};`).join('\n')}
}
.keplerng-player {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  background: #020617;
}
`;
  const playbackCss = generateNormalCssBlocks('pb', 75000, playbackBaseCss);
  writeTarget('src/Playback/css/keplerng-page.css', playbackCss);

  // --- H. src/Popup/css/popup.css (~12 KB) ---
  const popupIcons = [
    ['--popup-icon-capture', makeSvgIcon('camera', '#38bdf8', 'utf8')],
    ['--popup-icon-record', makeSvgIcon('video', '#f43f5e', 'base64')],
    ['--popup-icon-folder', makeSvgIcon('folder', '#fbbf24', 'utf8')],
    ['--popup-icon-settings', makeSvgIcon('settings', '#94a3b8', 'base64')],
    ['--popup-icon-badge', generateSmallPngDataUri(24, [30, 27, 75], [165, 180, 252], 'circle', rng, 180)],
  ];
  const popupBaseCss = `/* Kepler Extension Popup CSS */
:root {
${popupIcons.map(([k, v]) => `  ${k}: ${v};`).join('\n')}
}

body {
  width: 320px;
  margin: 0;
  padding: 14px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: #0f172a;
  color: #f8fafc;
}

.popup-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid #334155;
  margin-bottom: 12px;
}

.popup-logo {
  width: 24px;
  height: 24px;
  background-image: var(--popup-icon-badge);
  background-size: contain;
  background-repeat: no-repeat;
}

.popup-title {
  font-size: 15px;
  font-weight: 600;
}

.popup-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.popup-action-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #1e293b;
  color: #f8fafc;
  font-size: 13px;
  cursor: pointer;
  text-align: left;
}

.popup-action-btn:hover {
  background: #334155;
  border-color: #6366f1;
}

.popup-icon {
  width: 20px;
  height: 20px;
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  flex-shrink: 0;
}

.popup-icon--capture { background-image: var(--popup-icon-capture); }
.popup-icon--record { background-image: var(--popup-icon-record); }
.popup-icon--folder { background-image: var(--popup-icon-folder); }
.popup-icon--settings { background-image: var(--popup-icon-settings); }

.popup-status {
  margin-top: 12px;
  font-size: 11px;
  color: #94a3b8;
}
`;
  const popupCss = generateNormalCssBlocks('pop', 11000, popupBaseCss);
  writeTarget('src/Popup/css/popup.css', popupCss);

  // --- I. Static image files in src/Capture/images/ (for web_accessible_resources & relative url() repro) ---
  const backdropSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <circle cx="180" cy="180" r="90" fill="#4f46e5" fill-opacity="0.14"/>
  <circle cx="140" cy="200" r="55" fill="#38bdf8" fill-opacity="0.10"/>
</svg>\n`;
  writeTarget('src/Capture/images/modal-backdrop.svg', backdropSvg);

  const badgePng = new PNG({ width: 48, height: 48 });
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const idx = (y * 48 + x) * 4;
      const dist = Math.hypot(x - 23.5, y - 23.5);
      if (dist <= 20) {
        badgePng.data[idx] = 79;
        badgePng.data[idx + 1] = 70;
        badgePng.data[idx + 2] = 229;
        badgePng.data[idx + 3] = 255;
      } else {
        badgePng.data[idx + 3] = 0;
      }
    }
  }
  writeTarget('src/Capture/images/kepler-badge.png', PNG.sync.write(badgePng));

  // Print file-size summary
  printSummary();
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function printSummary() {
  const cssFiles = [
    'src/Capture/css/main-page.css',
    'src/Capture/css/panel.css',
    'src/Capture/css/shadow.css',
    'src/Capture/css/shadow-reset.css',
    'src/Capture/css/ckeditor5.css',
    'src/Authoring/css/style.css',
    'src/Playback/css/keplerng-page.css',
    'src/Popup/css/popup.css',
  ];

  const dataUriRegex = /url\(\s*["']?(data:[^)"']+)["']?\s*\)/g;
  const hashCounts = new Map();
  let totalRaw = 0;
  let totalGzip = 0;
  let totalImg = 0;

  console.log('\n[generate-problem-css] Generated source CSS summary:');
  console.log('File                                  |     Raw |    Gzip |  Images |  Img %');
  console.log('--------------------------------------+---------+---------+---------+-------');

  for (const rel of cssFiles) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    const text = buf.toString('utf8');
    const gz = zlib.gzipSync(buf).length;

    let imgBytes = 0;
    let match;
    while ((match = dataUriRegex.exec(text)) !== null) {
      const uri = match[1];
      imgBytes += Buffer.byteLength(uri, 'utf8');
      const h = crypto.createHash('sha256').update(uri).digest('hex').slice(0, 12);
      hashCounts.set(h, (hashCounts.get(h) || 0) + 1);
    }

    totalRaw += buf.length;
    totalGzip += gz;
    totalImg += imgBytes;
    const pct = buf.length > 0 ? ((imgBytes / buf.length) * 100).toFixed(1) : '0.0';
    console.log(
      `${rel.padEnd(37)} | ${formatKB(buf.length).padStart(7)} | ${formatKB(gz).padStart(7)} | ${formatKB(imgBytes).padStart(7)} | ${pct.padStart(5)}%`
    );
  }

  const dupes = [...hashCounts.entries()].filter(([, count]) => count > 1);
  const totalPct = ((totalImg / totalRaw) * 100).toFixed(1);
  console.log('--------------------------------------+---------+---------+---------+-------');
  console.log(
    `${'TOTAL'.padEnd(37)} | ${formatKB(totalRaw).padStart(7)} | ${formatKB(totalGzip).padStart(7)} | ${formatKB(totalImg).padStart(7)} | ${totalPct.padStart(5)}%`
  );
  console.log(`Total Raw: ${(totalRaw / (1024 * 1024)).toFixed(2)} MiB (${(totalRaw / 1000000).toFixed(2)} MB)`);
  console.log(`Total Gzip: ${(totalGzip / (1024 * 1024)).toFixed(2)} MiB (${(totalGzip / 1000000).toFixed(2)} MB)`);
  console.log(`Duplicate data URIs across files: ${dupes.map(([h, c]) => `${h}(x${c})`).join(', ') || 'none'}\n`);
}

main();
