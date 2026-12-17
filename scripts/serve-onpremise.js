#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const CDN_DIR = path.join(ROOT, 'output/onpremise');
const HOST_DIR = path.join(ROOT, 'output/onpremise-host');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const COMPRESSIBLE_MIME_PREFIXES = [
  'text/css',
  'application/json',
  'image/svg+xml',
  'application/javascript',
  'text/html',
];

function getCacheControl(safeRel, isCdn) {
  if (!isCdn) return 'no-store';
  // Hashed CSS and icon assets under assets/ are immutable for 1 year
  if (safeRel.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  // asset-manifest.json and unhashed entrypoints stay no-cache
  return 'no-cache';
}

function createStaticServer({ label, rootDir, cors, enableCompression, isCdn }) {
  return http.createServer((req, res) => {
    if (cors) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      console.log(`[${label}] ${req.method} ${req.url} -> 204 (0 B)`);
      return;
    }

    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.resolve(rootDir, safeRel);

    if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      console.log(`[${label}] ${req.method} ${req.url} -> 403 (9 B)`);
      return;
    }

    fs.readFile(filePath, (err, rawData) => {
      if (err) {
        const msg = `Not Found: ${safeRel}`;
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end(msg);
        console.log(`[${label}] ${req.method} ${req.url} -> 404 (${Buffer.byteLength(msg)} B)`);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheControl = getCacheControl(safeRel, isCdn);
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      const isCompressible =
        enableCompression &&
        COMPRESSIBLE_MIME_PREFIXES.some((prefix) => contentType.startsWith(prefix));

      if (isCompressible && acceptEncoding.includes('br')) {
        const brPath = `${filePath}.br`;
        if (fs.existsSync(brPath)) {
          const brData = fs.readFileSync(brPath);
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Encoding': 'br',
            Vary: 'Accept-Encoding',
            'Cache-Control': cacheControl,
          });
          res.end(brData);
          console.log(
            `[${label}] ${req.method} ${req.url} -> 200 (${brData.length} B br precompressed, ${rawData.length} B raw)`
          );
          return;
        }
        zlib.brotliCompress(rawData, (brErr, brData) => {
          if (brErr) {
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end('Compression Error');
            return;
          }
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Encoding': 'br',
            Vary: 'Accept-Encoding',
            'Cache-Control': cacheControl,
          });
          res.end(brData);
          console.log(
            `[${label}] ${req.method} ${req.url} -> 200 (${brData.length} B br, ${rawData.length} B raw)`
          );
        });
        return;
      }

      if (isCompressible && acceptEncoding.includes('gzip')) {
        const gzPath = `${filePath}.gz`;
        if (fs.existsSync(gzPath)) {
          const gzData = fs.readFileSync(gzPath);
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Encoding': 'gzip',
            Vary: 'Accept-Encoding',
            'Cache-Control': cacheControl,
          });
          res.end(gzData);
          console.log(
            `[${label}] ${req.method} ${req.url} -> 200 (${gzData.length} B gzip precompressed, ${rawData.length} B raw)`
          );
          return;
        }
        zlib.gzip(rawData, (gzErr, gzData) => {
          if (gzErr) {
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end('Gzip Error');
            return;
          }
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Encoding': 'gzip',
            Vary: 'Accept-Encoding',
            'Cache-Control': cacheControl,
          });
          res.end(gzData);
          console.log(
            `[${label}] ${req.method} ${req.url} -> 200 (${gzData.length} B gzipped, ${rawData.length} B raw)`
          );
        });
        return;
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      });
      res.end(rawData);
      console.log(`[${label}] ${req.method} ${req.url} -> 200 (${rawData.length} B)`);
    });
  });
}

if (!fs.existsSync(CDN_DIR) || !fs.existsSync(HOST_DIR)) {
  console.error('Missing build output. Run `npm run build:onpremise` first.');
  process.exit(1);
}

const cdnServer = createStaticServer({
  label: 'CDN :8080',
  rootDir: CDN_DIR,
  cors: true,
  enableCompression: true,
  isCdn: true,
});

const hostServer = createStaticServer({
  label: 'HOST :8081',
  rootDir: HOST_DIR,
  cors: false,
  enableCompression: false,
  isCdn: false,
});

cdnServer.listen(8080, () => {
  console.log(`CDN server listening on http://localhost:8080 (serving ${CDN_DIR})`);
});

hostServer.listen(8081, () => {
  console.log(`Customer host listening on http://localhost:8081 (serving ${HOST_DIR})`);
});
