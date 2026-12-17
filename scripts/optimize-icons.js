#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PNG } = require('pngjs');
const { optimize: optimizeSvg } = require('svgo');
const svgoConfig = require('../svgo.config.js');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');

const MAX_TRACED_SVG_BYTES = 30 * 1024;
const SPRITE_MAX_COLORS = 16;
const ICON_MAX_COLORS = 48;

// Standard PNG CRC32 table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Quantizes an RGBA image into a compact palette and encodes it as an indexed PNG (colorType 3).
 *
 * @param {Buffer} pngBuffer
 * @param {number} maxColors
 * @returns {Buffer}
 */
function encodeIndexedPng(pngBuffer, maxColors) {
  const png = PNG.sync.read(pngBuffer);
  const { width, height, data } = png;
  const pixelCount = width * height;

  // Bucket pixels into coarse 4-4-4-3 bit bins to build a weighted palette
  /** @type {Map<number, { count: number, rSum: number, gSum: number, bSum: number, aSum: number }>} */
  const bins = new Map();
  let hasTransparent = false;

  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const a = data[off + 3];

    if (a < 16) {
      hasTransparent = true;
      continue;
    }

    const key = ((r >> 4) << 11) | ((g >> 4) << 7) | ((b >> 4) << 3) | (a >> 5);
    let bin = bins.get(key);
    if (!bin) {
      bin = { count: 0, rSum: 0, gSum: 0, bSum: 0, aSum: 0 };
      bins.set(key, bin);
    }
    bin.count++;
    bin.rSum += r;
    bin.gSum += g;
    bin.bSum += b;
    bin.aSum += a;
  }

  /** @type {Array<[number, number, number, number]>} */
  const palette = [];
  if (hasTransparent) {
    palette.push([0, 0, 0, 0]);
  }

  const sortedBins = [...bins.values()].sort((a, b) => b.count - a.count);
  for (const bin of sortedBins) {
    if (palette.length >= maxColors) break;
    palette.push([
      Math.round(bin.rSum / bin.count),
      Math.round(bin.gSum / bin.count),
      Math.round(bin.bSum / bin.count),
      Math.round(bin.aSum / bin.count),
    ]);
  }

  if (palette.length === 0) {
    palette.push([0, 0, 0, 0]);
  }

  const bitDepth = palette.length <= 16 ? 4 : 8;
  const indices = new Uint8Array(pixelCount);
  const nearestCache = new Map();

  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    const a = data[off + 3];

    if (a < 16 && hasTransparent) {
      indices[i] = 0;
      continue;
    }

    const cacheKey = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    const cached = nearestCache.get(cacheKey);
    if (cached !== undefined) {
      indices[i] = cached;
      continue;
    }

    let bestIdx = hasTransparent && palette.length > 1 ? 1 : 0;
    let bestDist = Infinity;
    for (let p = bestIdx; p < palette.length; p++) {
      const dr = r - palette[p][0];
      const dg = g - palette[p][1];
      const db = b - palette[p][2];
      const da = a - palette[p][3];
      const dist = dr * dr + dg * dg + db * db + da * da;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = p;
        if (dist === 0) break;
      }
    }
    nearestCache.set(cacheKey, bestIdx);
    indices[i] = bestIdx;
  }

  // Pack scanlines (4-bit or 8-bit) with filter byte 0
  const rowBytes = bitDepth === 4 ? Math.ceil(width / 2) : width;
  const rawScanlines = Buffer.alloc((1 + rowBytes) * height);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + rowBytes);
    rawScanlines[rowStart] = 0; // None filter
    if (bitDepth === 4) {
      for (let x = 0; x < width; x += 2) {
        const hi = indices[y * width + x] & 0x0f;
        const lo = x + 1 < width ? indices[y * width + x + 1] & 0x0f : 0;
        rawScanlines[rowStart + 1 + (x >> 1)] = (hi << 4) | lo;
      }
    } else {
      for (let x = 0; x < width; x++) {
        rawScanlines[rowStart + 1 + x] = indices[y * width + x];
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = 3; // Indexed-color
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const plte = Buffer.alloc(palette.length * 3);
  const trnsList = [];
  for (let i = 0; i < palette.length; i++) {
    plte[i * 3] = palette[i][0];
    plte[i * 3 + 1] = palette[i][1];
    plte[i * 3 + 2] = palette[i][2];
    trnsList.push(palette[i][3]);
  }
  while (trnsList.length > 0 && trnsList[trnsList.length - 1] === 255) {
    trnsList.pop();
  }

  const idat = zlib.deflateSync(rawScanlines, { level: 9 });
  const chunks = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makeChunk('IHDR', ihdr),
    makeChunk('PLTE', plte),
  ];
  if (trnsList.length > 0) {
    chunks.push(makeChunk('tRNS', Buffer.from(trnsList)));
  }
  chunks.push(makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0)));

  const out = Buffer.concat(chunks);
  // Sanity check that pngjs can decode the optimized PNG
  PNG.sync.read(out);
  return out;
}

/**
 * Strips low-opacity auto-traced contour noise paths from SVGs still > 30 KB after SVGO,
 * simulating a clean design-source re-export while preserving the main vector shapes.
 *
 * @param {string} svgText
 * @returns {string}
 */
function stripAutoTraceNoisePaths(svgText) {
  return svgText.replace(/<path\b[^>]*stroke-opacity=["']0?\.(?:16|2)\d*["'][^>]*\/>/g, '');
}

function collectIconFiles(dirPath) {
  /** @type {string[]} */
  const files = [];
  if (!fs.existsSync(dirPath)) return files;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectIconFiles(full));
    } else if (/\.(svg|png)$/i.test(entry.name) && full.includes(`${path.sep}images${path.sep}icons${path.sep}`)) {
      files.push(full);
    }
  }
  return files;
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function main() {
  const files = collectIconFiles(SRC_DIR);
  let totalBefore = 0;
  let totalAfter = 0;
  let svgCount = 0;
  let pngCount = 0;

  console.log(`\n[optimize-icons] Optimizing ${files.length} icon assets (SVG + PNG)...`);

  for (const filePath of files) {
    const ext = path.extname(filePath).toLowerCase();
    const origBuf = fs.readFileSync(filePath);
    const before = origBuf.length;
    totalBefore += before;

    if (ext === '.svg') {
      svgCount++;
      const origText = origBuf.toString('utf8');
      let result = optimizeSvg(origText, { path: filePath, ...svgoConfig }).data;

      if (Buffer.byteLength(result, 'utf8') > MAX_TRACED_SVG_BYTES) {
        const cleaned = stripAutoTraceNoisePaths(result);
        result = optimizeSvg(cleaned, { path: filePath, ...svgoConfig }).data;
      }

      const outBuf = Buffer.from(result, 'utf8');
      if (outBuf.length < before) {
        fs.writeFileSync(filePath, outBuf);
        totalAfter += outBuf.length;
        if (before > 1024) {
          console.log(
            `  SVG  ${path.relative(ROOT, filePath).padEnd(44)} ${formatKB(before).padStart(8)} -> ${formatKB(outBuf.length).padStart(8)}`
          );
        }
      } else {
        totalAfter += before;
      }
    } else if (ext === '.png') {
      pngCount++;
      const isSprite = path.basename(filePath).includes('loader-sprite');
      const maxColors = isSprite ? SPRITE_MAX_COLORS : ICON_MAX_COLORS;
      const optBuf = encodeIndexedPng(origBuf, maxColors);
      if (optBuf.length < before) {
        fs.writeFileSync(filePath, optBuf);
        totalAfter += optBuf.length;
        console.log(
          `  PNG  ${path.relative(ROOT, filePath).padEnd(44)} ${formatKB(before).padStart(8)} -> ${formatKB(optBuf.length).padStart(8)}`
        );
      } else {
        totalAfter += before;
      }
    }
  }

  const savedPct = totalBefore > 0 ? (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1) : '0.0';
  console.log(
    `\n[optimize-icons] Done (${svgCount} SVGs, ${pngCount} PNGs): ${formatKB(totalBefore)} -> ${formatKB(totalAfter)} (-${savedPct}%)\n`
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  encodeIndexedPng,
  stripAutoTraceNoisePaths,
};
