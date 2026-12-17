# Step-by-Step Guide to Fix CSS Bloat in `kepler-repro`

This guide explains **in plain words** why the CSS is bloated right now, and the exact steps and commands to fix it phase by phase.

---

## Why Is the CSS So Big Right Now?

1. **Images are trapped inside CSS files:** Icons, a 48-frame animated spinner (`main-page.css` and `panel.css`), and huge traced SVGs are pasted straight into CSS as long `url("data:image/...")` text strings.
2. **The same image is pasted multiple times:** The 48-frame loader sprite (~197 KB PNG / ~261 KB base64) is pasted **3 times** across `main-page.css` and `panel.css`.
3. **Every user downloads everything upfront:** Even if an icon or modal is never opened, the browser still has to download, unzip, and parse all 2.7 MB of CSS.
4. **Raw copying skips optimization:** Webpack currently uses `copy-webpack-plugin` to copy CSS raw instead of letting `css-loader` and `MiniCssExtractPlugin` manage images and minify CSS.
5. **Relative URLs break in text-injected CSS:** On the on-prem build (`:8080` CDN vs `:8081` customer site), `shadow.css` is fetched as text and injected into `<style>`. Any relative `url("../images/...")` resolves against `:8081` and 404s.

---

## Phase A — Upgrade the Build Pipeline (No Visual Changes Yet)

**Goal:** Switch Webpack from "raw file copy" to real CSS processing (`css-loader` + `MiniCssExtractPlugin`), while keeping all output file names and manifest keys working.

### What changes:
- Install CSS webpack plugins:
  ```bash
  npm install -D css-loader mini-css-extract-plugin mini-svg-data-uri css-minimizer-webpack-plugin webpack-remove-empty-scripts
  ```
- Create `webpack.css.js` with:
  - `CSS_ENTRIES` mapping logical names (`panel`, `shadow`, `shadow-reset`, `main-page`, `ckeditor5`) to their source `.css` files (fixes the lowercase `capture` vs `Capture` case-sensitivity bug too).
  - `iconRules({ inlineLimitBytes })`:
    - **On-Premise (`2 * 1024` = 2 KB):** Icons smaller than 2 KB are inlined as clean URL-encoded SVGs (`mini-svg-data-uri`); larger images are saved as separate hashed files (`assets/icons/[name].[hash][ext]`) with full CDN URLs (`http://localhost:8080/...`) so they never break in shadow DOM `<style>` tags.
    - **Extension (`Infinity`):** Everything stays inlined inside the extension CSS (no network calls, no CSP issues).
- Update `webpack.base.js`, `webpack.onpremise.js`, and `webpack.extension.js` to extract CSS via `MiniCssExtractPlugin`, strip dummy `.js` stubs via `RemoveEmptyScriptsPlugin`, and minify on-prem CSS with `CssMinimizerPlugin`.

### Commands to verify Phase A:
```bash
npm run build:extension
npm run build:onpremise
npm run measure
```
Check `output/onpremise/asset-manifest.json` — it should still map `panel.css`, `shadow.css`, `shadow-reset.css`, `main-page.css`, and `ckeditor5.css` to hashed files under `assets/`.

---

## Phase B — Extract Embedded Data URIs Out of CSS

**Goal:** Pull all `url("data:image/...")` blobs out of `src/*/css/*.css`, save them as real image files in `src/*/images/icons/`, deduplicate identical images, and rewrite CSS to normal `url("../images/icons/...")` paths.

### What changes:
- Create `scripts/extract-css-icons.js`:
  - Scans CSS linearly (without slow regexes) for `url("data:...")`.
  - Decodes base64 and `utf8` SVGs, hashes each image's bytes, and deduplicates (collapsing the 3× loader sprite into 1 file!).
  - Saves each unique image into `src/<Module>/images/icons/<name>.<ext>`.
  - Rewrites the CSS files in place to `url("../images/icons/<name>.<ext>")`.
- Run the extractor once:
  ```bash
  node scripts/extract-css-icons.js
  ```
- Rebuild and check:
  ```bash
  npm run build:extension
  npm run build:onpremise
  npm run measure
  ```
  Now `output/onpremise/assets/*.css` drops sharply in size, and `output/onpremise/assets/icons/` contains the extracted hashed images!

---

## Phase C — Shrink & Optimize the Extracted Images

**Goal:** Now that images are real files, compress the huge loader sprite, traced SVGs, and small SVG icons.

### What changes:
- Install `svgo` (and `pngjs` / image tools) and add `svgo.config.js` (`floatPrecision: 1` for traced SVGs, `multipass: true`).
- Add an `optimize:icons` script in `package.json`:
  ```bash
  npm run optimize:icons
  ```
- Compress:
  - The 102×4896 loader sprite PNG (target: much smaller palette/size while keeping all 48 frames visually intact).
  - The 145-path `no-preview.svg` and 130-path modal logo SVG via SVGO (`floatPrecision: 1`).
  - All small `.svg` icons via SVGO.
- Rebuild and measure:
  ```bash
  npm run build:extension
  npm run build:onpremise
  npm run measure
  ```

---

## Phase D — Proper Caching & Compression on the Server

**Goal:** Serve hashed CSS and icon files with long-term caching and gzip compression.

### What changes:
- Update `scripts/serve-onpremise.js` so:
  - Hashed files under `/assets/` get `Cache-Control: public, max-age=31536000, immutable`.
  - `asset-manifest.json` stays `Cache-Control: no-cache`.
  - `text/css`, `application/json`, and `image/svg+xml` are served with `gzip` compression (and optionally `.gz`/`.br` pre-compressed assets via `compression-webpack-plugin`).

### Commands to verify Phase D:
```bash
npm run build:onpremise
npm run serve:onpremise
```
Open `http://localhost:8081`, click **Open Panel**, and check **DevTools → Network** to see `gzip` encoding, `immutable` caching on reload, and icons loading only when displayed.

---

## Phase E — Startup Preload, Size Budgets & Unit Tests

**Goal:** Prevent a blank spinner flash on cold cache, add automated budget checks so bloat never comes back, and add unit tests.

### What changes:
- Add `<link rel="preload" as="image" ...>` for the loader sprite where the panel iframe is created (`src/Capture/onprem-panel.html` / `onprem-loader.js`) so the spinner appears immediately on cold cache.
- Create `scripts/check-css-budget.js` + `npm run check:css` (wired into `build:onpremise`) to fail the build if:
  - Any source CSS file has a `data:` URI larger than `4 KB`, or
  - Any emitted CSS file exceeds its raw byte budget.
- Add unit tests in `scripts/__tests__/` using Node's built-in `node:test` runner (`node --test scripts/__tests__`) covering the data-URI scanner, deduplication/naming, CSS rewrite idempotency, and budget checker.

### Commands to verify Phase E:
```bash
npm run check:css
node --test scripts/__tests__
npm run build:extension
npm run build:onpremise
npm run serve:onpremise
```
