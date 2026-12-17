(function () {
  if (window.__keplerContentScriptLoaded) return;
  window.__keplerContentScriptLoaded = true;

  const SHADOW_HOST_ID = 'kepler-shadow-host';
  const IFRAME_ID = 'kepler-panel-iframe';
  const MAIN_CSS_LINK_ID = 'kepler-main-page-css';

  function ensureMainPageCssLink() {
    if (document.getElementById(MAIN_CSS_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = MAIN_CSS_LINK_ID;
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('capture/css/main-page.css');
    (document.head || document.documentElement).appendChild(link);
  }

  function openPanelIframe() {
    let iframe = document.getElementById(IFRAME_ID);
    if (iframe) {
      iframe.style.display = 'block';
      return;
    }
    iframe = document.createElement('iframe');
    iframe.id = IFRAME_ID;
    iframe.src = chrome.runtime.getURL('panel.html');
    Object.assign(iframe.style, {
      position: 'fixed',
      top: '16px',
      right: '16px',
      width: '430px',
      height: 'calc(100vh - 32px)',
      border: '1px solid #334155',
      borderRadius: '12px',
      boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)',
      zIndex: '2147483647',
      backgroundColor: '#0f172a',
    });
    document.body.appendChild(iframe);
  }

  async function openShadowModal() {
    let host = document.getElementById(SHADOW_HOST_ID);
    if (host) {
      host.style.display = 'block';
      return;
    }

    host = document.createElement('div');
    host.id = SHADOW_HOST_ID;
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });

    // Fetch shadow-reset.css and shadow.css as text and inject into <style> inside shadow root
    const [resetCss, shadowCss] = await Promise.all([
      fetch(chrome.runtime.getURL('capture/css/shadow-reset.css')).then((r) => r.text()),
      fetch(chrome.runtime.getURL('capture/css/shadow.css')).then((r) => r.text()),
    ]);

    const resetStyle = document.createElement('style');
    resetStyle.textContent = resetCss;
    shadow.appendChild(resetStyle);

    const mainStyle = document.createElement('style');
    mainStyle.textContent = shadowCss;
    shadow.appendChild(mainStyle);

    const backdrop = document.createElement('div');
    backdrop.className = 'kepler-shadow-backdrop';
    backdrop.innerHTML = `
      <div class="kepler-shadow-modal" role="dialog" aria-label="Kepler Capture Modal">
        <div class="kepler-shadow-header">
          <div class="kepler-shadow-title">
            <div class="kepler-shadow-logo" title="--modal-start-icon-logo-img"></div>
            <span>Kepler Shadow Modal</span>
          </div>
          <button class="kepler-shadow-close" type="button" title="Close modal"></button>
        </div>
        <div class="kepler-shadow-body">
          <div class="kepler-shadow-loader-row">
            <div class="app_preloader" title="Shadow loader using inherited --app-logo-loader-img"></div>
            <div style="font-size:12px;color:#cbd5e1;">
              <div><strong>Shadow Root Active</strong></div>
              <div style="color:#94a3b8;margin-top:4px;">Injected <code>shadow-reset.css</code> + <code>shadow.css</code> as raw text &lt;style&gt;</div>
            </div>
          </div>
          <div class="kepler-shadow-actions">
            <button class="kepler-shadow-action-btn" type="button">
              <span class="kepler-shadow-action-icon kepler-shadow-action-icon--capture"></span>
              <span>Capture</span>
            </button>
            <button class="kepler-shadow-action-btn" type="button">
              <span class="kepler-shadow-action-icon kepler-shadow-action-icon--record"></span>
              <span>Record</span>
            </button>
            <button class="kepler-shadow-action-btn" type="button">
              <span class="kepler-shadow-action-icon kepler-shadow-action-icon--play"></span>
              <span>Play</span>
            </button>
            <button class="kepler-shadow-action-btn" type="button">
              <span class="kepler-shadow-action-icon kepler-shadow-action-icon--check"></span>
              <span>Verify</span>
            </button>
            <button class="kepler-shadow-action-btn" type="button">
              <span class="kepler-shadow-action-icon kepler-shadow-action-icon--settings"></span>
              <span>Settings</span>
            </button>
          </div>
        </div>
      </div>
    `;
    shadow.appendChild(backdrop);

    const closeBtn = backdrop.querySelector('.kepler-shadow-close');
    closeBtn.addEventListener('click', () => {
      host.style.display = 'none';
    });
  }

  async function openBoth() {
    ensureMainPageCssLink();
    openPanelIframe();
    await openShadowModal();
  }

  function injectFloatingButton() {
    if (document.getElementById('kepler-floating-open-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'kepler-floating-open-btn';
    btn.type = 'button';
    btn.textContent = 'Open Panel';
    Object.assign(btn.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '2147483644',
      padding: '10px 16px',
      borderRadius: '9999px',
      border: '1px solid #6366f1',
      backgroundColor: '#4f46e5',
      color: '#ffffff',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: '13px',
      fontWeight: '600',
      boxShadow: '0 8px 24px rgba(79, 70, 229, 0.4)',
      cursor: 'pointer',
    });
    btn.addEventListener('click', () => {
      openBoth();
    });
    document.body.appendChild(btn);
  }

  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'KEPLER_CLOSE_PANEL') {
      const iframe = document.getElementById(IFRAME_ID);
      if (iframe) iframe.style.display = 'none';
    }
  });

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'KEPLER_OPEN_PANEL') {
        openBoth();
      }
    });
  }

  if (document.body) {
    injectFloatingButton();
  } else {
    document.addEventListener('DOMContentLoaded', injectFloatingButton);
  }
})();
