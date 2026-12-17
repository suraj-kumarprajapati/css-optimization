import { renderPanelUI, injectCssText } from './panel-ui.js';

async function init() {
  const ckUrl = chrome.runtime.getURL('capture/css/ckeditor5.css');
  try {
    await injectCssText(ckUrl, 'kepler-ckeditor5-style');
  } catch (err) {
    console.error('[Kepler Panel] Failed to load ckeditor5.css:', err);
  }

  const root = document.getElementById('kepler-panel-root');
  renderPanelUI(root, 'Chrome Extension (iframe)');
}

init();
