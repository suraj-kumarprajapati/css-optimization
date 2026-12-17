# kepler-repro

Faithful reproduction of CSS bloat, duplicate base64 sprite embeddings, and un-optimised asset delivery in a Chrome extension and on-premises CDN build.

> **Intentional Problem State:** Nothing is optimised or fixed here. All bloated CSS files in `src/` are committed as inspectable source files, and webpack copies them raw.

## Prerequisites

- Node.js 18+ (macOS)

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Chrome Extension Flow

Build the unpacked Chrome extension into `output/extension/`:

```bash
npm run build:extension
```

Load and test in Chrome:

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `output/extension` folder.
4. Open any web page and click the floating **Open Panel** button (bottom-right), or click the extension toolbar icon to open `popup.html`.
5. Confirm that:
   - The **Panel iframe** renders on the right with the 20-icon grid, animating 48-frame `.app_preloader` sprite, `--app-no-image-preview` traced SVG, and 6-button CKEditor5 toolbar (`ckeditor5.css` injected as `<style>`).
   - The **Shadow DOM modal** renders with the `--modal-start-icon-logo-img` traced SVG logo, animating `.app_preloader`, and action icon buttons (`shadow-reset.css` + `shadow.css` fetched as text into `<style>`).
6. Open **DevTools → Network** (both on the host page and inside the `panel.html` iframe frame) to inspect the raw CSS transfer sizes.

### 3. On-Premises CDN Flow

Build the on-prem CDN bundle (`output/onpremise/`) and dummy customer host (`output/onpremise-host/`):

```bash
npm run build:onpremise
```

Start both local HTTP servers (`:8080` CDN with CORS + gzip, `:8081` customer host):

```bash
npm run serve:onpremise
```

1. Open `http://localhost:8081` in Chrome.
2. Click **Open Panel** (either the page button or the floating button).
3. Check **DevTools → Network** to see `asset-manifest.json`, hashed CSS files served with `gzip` from `http://localhost:8080`, and confirm icons, loader, and shadow modal render.

## What to Observe

- **Huge CSS payloads in Network:** `panel.css` (~1.4 MB raw / ~396 KB gzipped), `main-page.css` (~533 KB raw / ~371 KB gzipped), `shadow.css` (~333 KB raw), and `ckeditor5.css` (~142 KB raw).
- **Duplicate 102x4896 sprite embedded 3×:** The exact same ~197 KB PNG (~260 KB base64) appears twice in `main-page.css` (`body --app-logo-loader-img` and `.app_preloader`) and a third time in `panel.css` (`--app-logo-loader-img`).
- **Cross-origin relative `url()` bug on `:8081`:** Because `shadow.css` is fetched as text and injected into `<style>` inside the host page's shadow root, its relative `url("../images/modal-backdrop.svg")` resolves against `http://localhost:8081/images/modal-backdrop.svg` (404) instead of the CDN origin `http://localhost:8080`.
- **Coverage tab:** Open **DevTools → More tools → Coverage**, reload/re-open the panel, and observe ~90%+ unused CSS bytes across `panel.css` and `shadow.css`.
- **Performance tab:** Record opening the panel to observe style parse / recalculation spikes from injecting multi-megabyte CSS stylesheets and large base64 data URIs.
- **Optional CLI measurement:** Run `npm run measure` after building to print raw/gzip sizes, embedded data-URI bytes, image percentage, and duplicate hashes.
