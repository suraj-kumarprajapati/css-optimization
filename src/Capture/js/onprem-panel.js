/* global BUILD_CDN_URL */
import { renderPanelUI, injectCssText } from './panel-ui.js';

const CDN_URL = typeof BUILD_CDN_URL !== 'undefined' ? BUILD_CDN_URL : 'http://localhost:8080';

async function init() {
  const manifest = await fetch(`${CDN_URL}/asset-manifest.json`, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`Failed to fetch asset-manifest.json (${r.status})`);
    return r.json();
  });

  const ConfigAdapter = {
    resolve(logicalName) {
      const mapped = (manifest[logicalName] || '').replace(/^\/+/, '');
      if (!mapped) throw new Error(`Missing asset in manifest: ${logicalName}`);
      return `${CDN_URL}/${mapped}`;
    },
  };

  // Load panel.css and main-page.css via <link> from CDN origin
  ['panel.css', 'main-page.css'].forEach((name) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = ConfigAdapter.resolve(name);
    document.head.appendChild(link);
  });

  // Load ckeditor5.css as text into a <style> tag
  try {
    await injectCssText(ConfigAdapter.resolve('ckeditor5.css'), 'kepler-ckeditor5-style');
  } catch (err) {
    console.error('[Kepler On-Prem Panel] Failed to load ckeditor5.css:', err);
  }

  const root = document.getElementById('kepler-panel-root');
  renderPanelUI(root, 'On-Premises CDN (localhost:8080)');
}

init().catch((err) => {
  const root = document.getElementById('kepler-panel-root');
  if (root) root.textContent = `Error initializing panel: ${err.message}`;
  console.error(err);
});
