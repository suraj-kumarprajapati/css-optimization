#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SRC_DIR = path.join(ROOT, 'src');

/** @type {Record<string, string>} */
const MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/svg+xml': '.svg',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

/** @type {Record<string, string>} */
const KNOWN_VAR_NAMES = {
  '--app-logo-loader-img': 'loader-sprite',
  '--kepler-logo-loader-img': 'loader-sprite',
  '--app-no-image-preview': 'no-preview',
  '--kepler-no-image-preview': 'no-preview',
  '--modal-start-icon-logo-img': 'modal-start-logo',
};

/** @type {Record<string, string>} */
const KNOWN_SELECTOR_NAMES = {
  '.app_preloader': 'loader-sprite',
  '.keplerng_preloader': 'loader-sprite',
};

/**
 * @typedef {Object} DataUriMatch
 * @property {number} start - Index of the start of `url(`
 * @property {number} end - Index right after the closing `)`
 * @property {string} rawUri - The raw `data:...` URI string without outer quotes
 * @property {string} context - Nearest preceding declaration/selector text for naming
 */

/**
 * Linear O(n) scanner for `url(data:...)` occurrences in CSS text.
 * Avoids regex backtracking on multi-megabyte CSS files.
 *
 * @param {string} cssText
 * @returns {DataUriMatch[]}
 */
function scanDataUris(cssText) {
  /** @type {DataUriMatch[]} */
  const matches = [];
  const len = cssText.length;
  let i = 0;

  while (i < len) {
    // Skip CSS comments /* ... */
    if (cssText[i] === '/' && cssText[i + 1] === '*') {
      const closeComment = cssText.indexOf('*/', i + 2);
      if (closeComment === -1) break;
      i = closeComment + 2;
      continue;
    }

    // Match case-insensitive `url(`
    if (
      (cssText[i] === 'u' || cssText[i] === 'U') &&
      (cssText[i + 1] === 'r' || cssText[i + 1] === 'R') &&
      (cssText[i + 2] === 'l' || cssText[i + 2] === 'L') &&
      cssText[i + 3] === '('
    ) {
      // Check word boundary before `url(` so `custom-url(` isn't matched as `url(`
      const prevChar = i > 0 ? cssText[i - 1] : ' ';
      if (/[a-zA-Z0-9_-]/.test(prevChar)) {
        i += 4;
        continue;
      }

      let cursor = i + 4;
      while (cursor < len && /\s/.test(cssText[cursor])) cursor++;

      const quote = cssText[cursor] === '"' || cssText[cursor] === "'" ? cssText[cursor] : null;
      if (quote) cursor++;

      if (cssText.slice(cursor, cursor + 5).toLowerCase() !== 'data:') {
        i += 4;
        continue;
      }

      const uriStart = cursor;
      let uriEnd = -1;
      let closeParen = -1;

      if (quote) {
        // Scan until matching quote (respecting backslash escapes)
        while (cursor < len) {
          if (cssText[cursor] === '\\') {
            cursor += 2;
            continue;
          }
          if (cssText[cursor] === quote) {
            uriEnd = cursor;
            cursor++;
            while (cursor < len && /\s/.test(cssText[cursor])) cursor++;
            if (cssText[cursor] === ')') {
              closeParen = cursor + 1;
            }
            break;
          }
          cursor++;
        }
      } else {
        // Unquoted url(data:...) — track parenthesis depth until matching `)`
        let depth = 1;
        while (cursor < len) {
          if (cssText[cursor] === '\\') {
            cursor += 2;
            continue;
          }
          if (cssText[cursor] === '(') depth++;
          else if (cssText[cursor] === ')') {
            depth--;
            if (depth === 0) {
              uriEnd = cursor;
              closeParen = cursor + 1;
              break;
            }
          }
          cursor++;
        }
      }

      if (uriEnd !== -1 && closeParen !== -1) {
        const rawUri = cssText.slice(uriStart, uriEnd).trim();
        const contextStart = Math.max(0, i - 160);
        const context = cssText.slice(contextStart, i);
        matches.push({ start: i, end: closeParen, rawUri, context });
        i = closeParen;
        continue;
      }
    }

    i++;
  }

  return matches;
}

/**
 * Decodes a `data:image/...` URI (base64 or utf8/percent-encoded) into raw bytes + extension.
 *
 * @param {string} rawUri
 * @returns {{ buffer: Buffer, ext: string, mime: string } | null}
 */
function decodeDataUri(rawUri) {
  const commaIdx = rawUri.indexOf(',');
  if (commaIdx === -1) return null;

  const header = rawUri.slice(5, commaIdx).toLowerCase(); // strip `data:`
  const payload = rawUri.slice(commaIdx + 1);
  const parts = header.split(';').map((s) => s.trim()).filter(Boolean);
  const mime = parts[0] || 'application/octet-stream';
  const ext = MIME_TO_EXT[mime];
  if (!ext) return null;

  const isBase64 = parts.includes('base64');
  if (isBase64) {
    const clean = payload.replace(/\s+/g, '');
    return { buffer: Buffer.from(clean, 'base64'), ext, mime };
  }

  // Handle utf8 / percent-encoded SVG payloads (including optional trailing `#fragment` after `</svg>`)
  let text = payload;
  if (mime === 'image/svg+xml') {
    const closeTagIdx = text.lastIndexOf('</svg>');
    if (closeTagIdx !== -1) {
      const afterClose = text.slice(closeTagIdx + 6);
      if (afterClose.startsWith('#')) {
        text = text.slice(0, closeTagIdx + 6);
      }
    }
  }

  let decoded;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // Fallback when literal `%` appears without valid hex digits
    decoded = text.replace(/%23/gi, '#').replace(/%20/gi, ' ');
  }

  return { buffer: Buffer.from(decoded, 'utf8'), ext, mime };
}

/**
 * Converts an identifier or CSS selector into a filesystem-safe slug.
 *
 * @param {string} raw
 * @returns {string}
 */
function slugify(raw) {
  return raw
    .toLowerCase()
    .replace(/^--+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Derives a clean filename stem from the CSS context preceding `url(...)`.
 *
 * @param {string} context
 * @param {string} hash6
 * @returns {string}
 */
function deriveIconName(context, hash6) {
  // Check custom property name in current declaration (e.g. `--icon-close: `)
  const propMatches = context.match(/(--[a-zA-Z0-9_-]+)\s*:\s*[^;{}]*$/);
  if (propMatches) {
    const propName = propMatches[1];
    if (KNOWN_VAR_NAMES[propName]) {
      return KNOWN_VAR_NAMES[propName];
    }
    const stripped = propName
      .replace(/^--(popup|shadow|ck|auth|pb)-icon-/, '')
      .replace(/^--icon-/, '')
      .replace(/^--/, '');
    const slug = slugify(stripped);
    if (slug) return slug;
  }

  // Check enclosing CSS selector (e.g. `.app_preloader { background-image: `)
  const braceIdx = context.lastIndexOf('{');
  if (braceIdx !== -1) {
    const beforeBrace = context.slice(0, braceIdx).trim();
    const lines = beforeBrace.split(/[;}]/);
    const selector = (lines[lines.length - 1] || '').trim();
    for (const [sel, mapped] of Object.entries(KNOWN_SELECTOR_NAMES)) {
      if (selector.includes(sel)) return mapped;
    }
    const selSlug = slugify(selector);
    if (selSlug) return `${selSlug}-${hash6}`;
  }

  return `icon-${hash6}`;
}

/**
 * Discovers all `src/<Module>/css/*.css` files in deterministic order.
 *
 * @param {string} srcDir
 * @returns {string[]}
 */
function findCssFiles(srcDir) {
  /** @type {string[]} */
  const results = [];
  if (!fs.existsSync(srcDir)) return results;

  const entries = fs.readdirSync(srcDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const cssDir = path.join(srcDir, entry.name, 'css');
    if (!fs.existsSync(cssDir)) continue;
    const cssFiles = fs
      .readdirSync(cssDir)
      .filter((f) => f.endsWith('.css'))
      .sort();
    for (const file of cssFiles) {
      results.push(path.join(cssDir, file));
    }
  }
  return results;
}

/**
 * Extracts embedded data-URI images from CSS files under `srcDir`, deduplicating by SHA-256 hash.
 *
 * @param {{ srcDir?: string, dryRun?: boolean }} [options]
 * @returns {{
 *   filesProcessed: number,
 *   totalDataUrisFound: number,
 *   uniqueFilesWritten: number,
 *   dedupedCount: number,
 *   totalBeforeBytes: number,
 *   totalAfterBytes: number,
 *   fileStats: Array<{ file: string, beforeBytes: number, afterBytes: number, replaced: number }>
 * }}
 */
function extractCssIcons(options = {}) {
  const srcDir = options.srcDir || DEFAULT_SRC_DIR;
  const dryRun = Boolean(options.dryRun);
  const cssFiles = findCssFiles(srcDir);

  /** @type {Map<string, { filePath: string }>} */
  const hashToAsset = new Map();
  /** @type {Set<string>} */
  const usedPaths = new Set();

  let totalDataUrisFound = 0;
  let totalBeforeBytes = 0;
  let totalAfterBytes = 0;
  /** @type {Array<{ file: string, beforeBytes: number, afterBytes: number, replaced: number }>} */
  const fileStats = [];

  for (const cssPath of cssFiles) {
    const cssText = fs.readFileSync(cssPath, 'utf8');
    const beforeBytes = Buffer.byteLength(cssText, 'utf8');
    const matches = scanDataUris(cssText);

    if (matches.length === 0) {
      totalBeforeBytes += beforeBytes;
      totalAfterBytes += beforeBytes;
      fileStats.push({
        file: path.relative(ROOT, cssPath),
        beforeBytes,
        afterBytes: beforeBytes,
        replaced: 0,
      });
      continue;
    }

    const moduleDir = path.dirname(path.dirname(cssPath)); // e.g. src/Capture
    const iconsDir = path.join(moduleDir, 'images', 'icons');
    const cssDir = path.dirname(cssPath);

    let out = '';
    let lastPos = 0;
    let replaced = 0;

    for (const match of matches) {
      const decoded = decodeDataUri(match.rawUri);
      if (!decoded) continue;

      totalDataUrisFound++;
      const hash = crypto.createHash('sha256').update(decoded.buffer).digest('hex');
      const hash6 = hash.slice(0, 6);

      let asset = hashToAsset.get(hash);
      if (!asset) {
        const stem = deriveIconName(match.context, hash6);
        let candidate = path.join(iconsDir, `${stem}${decoded.ext}`);
        let suffix = 2;
        while (usedPaths.has(candidate)) {
          candidate = path.join(iconsDir, `${stem}-${suffix}${decoded.ext}`);
          suffix++;
        }
        usedPaths.add(candidate);
        asset = { filePath: candidate };
        hashToAsset.set(hash, asset);

        if (!dryRun) {
          fs.mkdirSync(path.dirname(candidate), { recursive: true });
          fs.writeFileSync(candidate, decoded.buffer);
        }
      }

      const relUrl = path.relative(cssDir, asset.filePath).split(path.sep).join('/');
      out += cssText.slice(lastPos, match.start);
      out += `url("${relUrl}")`;
      lastPos = match.end;
      replaced++;
    }

    out += cssText.slice(lastPos);
    const afterBytes = Buffer.byteLength(out, 'utf8');
    if (!dryRun && replaced > 0) {
      fs.writeFileSync(cssPath, out, 'utf8');
    }

    totalBeforeBytes += beforeBytes;
    totalAfterBytes += afterBytes;
    fileStats.push({
      file: path.relative(ROOT, cssPath),
      beforeBytes,
      afterBytes,
      replaced,
    });
  }

  return {
    filesProcessed: cssFiles.length,
    totalDataUrisFound,
    uniqueFilesWritten: hashToAsset.size,
    dedupedCount: totalDataUrisFound - hashToAsset.size,
    totalBeforeBytes,
    totalAfterBytes,
    fileStats,
  };
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const report = extractCssIcons({ dryRun });

  console.log(`\n[extract-css-icons] ${dryRun ? '(DRY RUN) ' : ''}Processed ${report.filesProcessed} CSS files:`);
  console.log('File                                  |  Before |   After | Saved % | Replaced');
  console.log('--------------------------------------+---------+---------+---------+---------');
  for (const s of report.fileStats) {
    const savedPct = s.beforeBytes > 0 ? (((s.beforeBytes - s.afterBytes) / s.beforeBytes) * 100).toFixed(1) : '0.0';
    console.log(
      `${s.file.padEnd(37)} | ${formatKB(s.beforeBytes).padStart(7)} | ${formatKB(s.afterBytes).padStart(7)} | ${savedPct.padStart(6)}% | ${String(s.replaced).padStart(8)}`
    );
  }
  const totalSavedPct =
    report.totalBeforeBytes > 0
      ? (((report.totalBeforeBytes - report.totalAfterBytes) / report.totalBeforeBytes) * 100).toFixed(1)
      : '0.0';
  console.log('--------------------------------------+---------+---------+---------+---------');
  console.log(
    `${'TOTAL'.padEnd(37)} | ${formatKB(report.totalBeforeBytes).padStart(7)} | ${formatKB(report.totalAfterBytes).padStart(7)} | ${totalSavedPct.padStart(6)}% | ${String(report.totalDataUrisFound).padStart(8)}`
  );
  console.log(
    `Unique icon files written: ${report.uniqueFilesWritten} (deduplicated ${report.dedupedCount} duplicate embedding(s))\n`
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  scanDataUris,
  decodeDataUri,
  deriveIconName,
  findCssFiles,
  extractCssIcons,
};
