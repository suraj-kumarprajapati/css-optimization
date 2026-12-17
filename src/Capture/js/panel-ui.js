const PANEL_ICON_LIST = [
  { name: 'close', cls: 'kp-icon-close' },
  { name: 'check', cls: 'kp-icon-check' },
  { name: 'capture', cls: 'kp-icon-capture' },
  { name: 'record', cls: 'kp-icon-record' },
  { name: 'play', cls: 'kp-icon-play' },
  { name: 'pause', cls: 'kp-icon-pause' },
  { name: 'edit', cls: 'kp-icon-edit' },
  { name: 'trash', cls: 'kp-icon-trash' },
  { name: 'copy', cls: 'kp-icon-copy' },
  { name: 'settings', cls: 'kp-icon-settings' },
  { name: 'search', cls: 'kp-icon-search' },
  { name: 'folder', cls: 'kp-icon-folder' },
  { name: 'share', cls: 'kp-icon-share' },
  { name: 'download', cls: 'kp-icon-download' },
  { name: 'upload', cls: 'kp-icon-upload' },
  { name: 'layers', cls: 'kp-icon-layers' },
  { name: 'star', cls: 'kp-icon-star' },
  { name: 'png-badge', cls: 'kp-icon-png-badge' },
  { name: 'png-alert', cls: 'kp-icon-png-alert' },
  { name: 'jpeg-thumb', cls: 'kp-icon-jpeg-thumb' },
];

const CKEDITOR_TOOLBAR_ICONS = [
  { label: 'Bold', cls: 'ck-icon--bold' },
  { label: 'Italic', cls: 'ck-icon--italic' },
  { label: 'Underline', cls: 'ck-icon--underline' },
  { label: 'Link', cls: 'ck-icon--link' },
  { label: 'List', cls: 'ck-icon--list' },
  { label: 'Code', cls: 'ck-icon--code' },
];

export function renderPanelUI(root, modeLabel) {
  root.innerHTML = '';

  // Header
  const header = document.createElement('div');
  header.className = 'kp-panel-header';
  header.innerHTML = `
    <div>
      <strong>Kepler Capture Panel</strong>
      <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Mode: ${modeLabel}</div>
    </div>
    <button id="kp-close-iframe-btn" class="kp-btn">Close Panel</button>
  `;
  root.appendChild(header);

  const closeBtn = header.querySelector('#kp-close-iframe-btn');
  closeBtn.addEventListener('click', () => {
    window.parent.postMessage({ type: 'KEPLER_CLOSE_PANEL' }, '*');
  });

  // Tabs
  const tabs = document.createElement('div');
  tabs.className = 'kp-panel-tabs';
  tabs.innerHTML = `
    <button class="kp-tab active">Steps</button>
    <button class="kp-tab">Icons (${PANEL_ICON_LIST.length})</button>
    <button class="kp-tab">Editor</button>
  `;
  root.appendChild(tabs);

  // Loader animation section
  const loaderSection = document.createElement('div');
  loaderSection.className = 'kp-section';
  loaderSection.innerHTML = `
    <h2>Animated Sprite Loader (.app_preloader — 48 frames)</h2>
    <div class="kp-loader-stage">
      <div class="app_preloader" title="102x4896 sprite embedded 3x across CSS"></div>
      <div style="font-size:12px;color:#cbd5e1;line-height:1.5;">
        <div>Sprite: <code>102x4896</code> PNG (~195 KB raw / ~261 KB base64)</div>
        <div>Stepping via <code>steps(48)</code> on <code>background-position</code></div>
        <div>Embedded twice in <code>main-page.css</code> + once in <code>panel.css</code></div>
      </div>
    </div>
  `;
  root.appendChild(loaderSection);

  // No-image-preview traced SVG section
  const previewSection = document.createElement('div');
  previewSection.className = 'kp-section';
  previewSection.innerHTML = `
    <h2>Traced SVG Preview (--app-no-image-preview)</h2>
    <div class="kp-no-preview-box" title="145+ path traced SVG (~205 KB base64)"></div>
  `;
  root.appendChild(previewSection);

  // Fake CKEditor5 toolbar (styled via text-injected ckeditor5.css <style>)
  const editorSection = document.createElement('div');
  editorSection.className = 'kp-section';
  const editorHeading = document.createElement('h2');
  editorHeading.textContent = 'CKEditor5 Toolbar (ckeditor5.css injected as <style>)';
  editorSection.appendChild(editorHeading);

  const toolbar = document.createElement('div');
  toolbar.className = 'ck ck-toolbar';
  CKEDITOR_TOOLBAR_ICONS.forEach((item) => {
    const btn = document.createElement('button');
    btn.className = 'ck ck-button';
    btn.title = item.label;
    btn.type = 'button';
    const icon = document.createElement('span');
    icon.className = `ck-icon ${item.cls}`;
    btn.appendChild(icon);
    toolbar.appendChild(btn);
  });
  editorSection.appendChild(toolbar);
  root.appendChild(editorSection);

  // 20-icon grid from CSS variables
  const iconsSection = document.createElement('div');
  iconsSection.className = 'kp-section';
  const iconsHeading = document.createElement('h2');
  iconsHeading.textContent = `Embedded CSS Variable Icons (${PANEL_ICON_LIST.length} shown)`;
  iconsSection.appendChild(iconsHeading);

  const grid = document.createElement('div');
  grid.className = 'kp-icon-grid';
  PANEL_ICON_LIST.forEach((item) => {
    const tile = document.createElement('div');
    tile.className = 'kp-icon-tile';
    const glyph = document.createElement('div');
    glyph.className = `kp-icon-glyph ${item.cls}`;
    const label = document.createElement('span');
    label.textContent = item.name;
    tile.appendChild(glyph);
    tile.appendChild(label);
    grid.appendChild(tile);
  });
  iconsSection.appendChild(grid);
  root.appendChild(iconsSection);
}

export async function injectCssText(url, id) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch CSS: ${url} (${res.status})`);
  }
  const cssText = await res.text();
  const style = document.createElement('style');
  if (id) style.id = id;
  style.textContent = cssText;
  document.head.appendChild(style);
}
