const DEFAULTS = { studioUrl: chrome.runtime.getURL('studio/index.html'), overlay: true };

const studioInput = document.getElementById('studioUrl');
const overlayInput = document.getElementById('overlay');
const btnSave = document.getElementById('btnSave');
const status = document.getElementById('status');

chrome.storage.local.get(DEFAULTS, (s) => {
  studioInput.value = s.studioUrl || DEFAULTS.studioUrl;
  overlayInput.checked = s.overlay !== false;
});

btnSave.addEventListener('click', () => {
  const studioUrl = studioInput.value.trim() || DEFAULTS.studioUrl;
  const overlay = overlayInput.checked;
  chrome.storage.local.set({ studioUrl, overlay }, () => {
    status.textContent = 'Saved';
    setTimeout(() => { status.textContent = ''; }, 1500);
    chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://studio.youtube.com/*'] }, (tabs) => {
      tabs.forEach((tab) => {
        if (!tab.id) return;
        chrome.tabs.sendMessage(tab.id, { type: 'TIPTUBE_OVERLAY', on: overlay }, () => { void chrome.runtime.lastError; });
      });
    });
  });
});
