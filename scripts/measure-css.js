#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function measureDir(label, dirPath) {
  console.log(`\n=== ${label} (${path.relative(ROOT, dirPath)}) ===`);
  if (!fs.existsSync(dirPath)) {
    console.log('  (directory not found — run the corresponding build first)');
    return;
  }

  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.css'))
    .sort();

  if (files.length === 0) {
    console.log('  (no .css files found)');
    return;
  }

  const dataUriRegex = /url\(\s*["']?(data:[^)"']+)["']?\s*\)/g;
  const hashMap = new Map();
  let totalRaw = 0;
  let totalGzip = 0;
  let totalImg = 0;

  console.log('File                                  |     Raw |    Gzip |  Images |  Img %');
  console.log('--------------------------------------+---------+---------+---------+-------');

  for (const name of files) {
    const buf = fs.readFileSync(path.join(dirPath, name));
    const text = buf.toString('utf8');
    const gz = zlib.gzipSync(buf).length;

    let imgBytes = 0;
    let match;
    while ((match = dataUriRegex.exec(text)) !== null) {
      const uri = match[1];
      imgBytes += Buffer.byteLength(uri, 'utf8');
      const h = crypto.createHash('sha256').update(uri).digest('hex').slice(0, 12);
      if (!hashMap.has(h)) hashMap.set(h, []);
      hashMap.get(h).push(name);
    }

    totalRaw += buf.length;
    totalGzip += gz;
    totalImg += imgBytes;

    const pct = buf.length > 0 ? ((imgBytes / buf.length) * 100).toFixed(1) : '0.0';
    console.log(
      `${name.padEnd(37)} | ${formatKB(buf.length).padStart(7)} | ${formatKB(gz).padStart(7)} | ${formatKB(imgBytes).padStart(7)} | ${pct.padStart(5)}%`
    );
  }

  const totalPct = totalRaw > 0 ? ((totalImg / totalRaw) * 100).toFixed(1) : '0.0';
  console.log('--------------------------------------+---------+---------+---------+-------');
  console.log(
    `${'TOTAL'.padEnd(37)} | ${formatKB(totalRaw).padStart(7)} | ${formatKB(totalGzip).padStart(7)} | ${formatKB(totalImg).padStart(7)} | ${totalPct.padStart(5)}%`
  );

  const dupes = [...hashMap.entries()].filter(([, owners]) => owners.length > 1);
  if (dupes.length > 0) {
    console.log('Duplicate data URIs by hash:');
    for (const [hash, owners] of dupes) {
      console.log(`  - ${hash} (x${owners.length}): ${owners.join(', ')}`);
    }
  } else {
    console.log('Duplicate data URIs by hash: none');
  }
}

measureDir('Extension CSS', path.join(ROOT, 'output/extension/capture/css'));
measureDir('On-Premise Hashed CSS', path.join(ROOT, 'output/onpremise/assets'));
