(function () {
  const statusEl = document.getElementById('popup-status');
  const buttons = document.querySelectorAll('.popup-action-btn');

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.getAttribute('data-action');
      statusEl.textContent = `Selected: ${action}`;

      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0] && tabs[0].id) {
            chrome.tabs.sendMessage(tabs[0].id, { type: 'KEPLER_OPEN_PANEL', action }, () => {
              // Ignore pages where content script cannot run (e.g. chrome://)
              void chrome.runtime.lastError;
            });
          }
        });
      }
    });
  });
})();
