const DEFAULTS = { overlay: true, studioUrl: chrome.runtime.getURL('studio/index.html') };

const statusPill = document.getElementById('statusPill');
const statusText = document.getElementById('statusText');
const scoreBadge = document.getElementById('scoreBadge');
const scoreBig = document.getElementById('scoreBig');
const scoreNote = document.getElementById('scoreNote');
const overlay = document.getElementById('overlay');
const btnOptimize = document.getElementById('btnOptimize');
const btnUndo = document.getElementById('btnUndo');
const topFixes = document.getElementById('topFixes');

let currentTab = null;

chrome.storage.local.get(DEFAULTS, (s) => {
  overlay.checked = s.overlay !== false;
});

overlay.addEventListener('change', () => {
  chrome.storage.local.set({ overlay: overlay.checked });
  chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://studio.youtube.com/*'] }, (tabs) => {
    (tabs || []).forEach((tab) => {
      if (!tab.id) return;
      chrome.tabs.sendMessage(tab.id, { type: 'TIPTUBE_OVERLAY', on: overlay.checked }, () => { void chrome.runtime.lastError; });
    });
  });
});

function labelFor(url) {
  if (url.includes('studio.youtube.com')) return 'YouTube Studio';
  if (url.includes('youtube.com/watch')) return 'Watch page';
  if (url.includes('youtube.com')) return 'YouTube';
  return 'Not YouTube';
}

function setScore(val, grade) {
  const n = val == null ? '—' : String(val);
  scoreBadge.textContent = n;
  scoreBig.textContent = n;
  scoreNote.textContent = val == null
    ? 'Open a YouTube video to analyze.'
    : 'Grade ' + (grade || '—') + ' · measured from title, description and tags.';
  if (val != null) {
    scoreBadge.style.color = '#ff5a1f';
    scoreBadge.style.borderColor = 'rgba(255,90,31,0.35)';
  }
}

function flash(text) {
  scoreNote.textContent = text;
  window.setTimeout(refresh, 2200);
}

function applyMessage(res, changes) {
  if (!res || !res.ok) return (res && res.error && res.error.message) || 'Could not apply metadata.';
  const fields = ((res.data && res.data.applied) || []).join(', ');
  const saved = res.data && res.data.saved;
  return (saved ? 'Applied & saved: ' : 'Applied — review and save: ')
    + fields + ' · ' + ((changes && changes.join(', ')) || 'already optimized');
}

function sendToTab(msg, done) {
  if (!currentTab || !currentTab.id) { done(null); return; }
  chrome.tabs.sendMessage(currentTab.id, msg, (res) => {
    if (chrome.runtime.lastError) { done(null); return; }
    done(res || null);
  });
}

function renderFixes(checks) {
  topFixes.innerHTML = '';
  const fails = (checks || []).filter((c) => c.status === 'fail').slice(0, 3);
  fails.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'fix';
    b.textContent = c.label;
    const small = document.createElement('small');
    small.textContent = c.tip || '';
    b.appendChild(small);
    if (!c.canFix) {
      b.disabled = true;
      small.textContent = (small.textContent ? small.textContent + ' ' : '') + 'Add this yourself — TipTube will not invent facts or links.';
    } else {
      b.addEventListener('click', () => {
        flash('Fixing ' + c.label + '…');
        sendToTab({ type: 'TIPTUBE_FIX', id: c.id }, (res) => {
          if (!res || !res.ok) { flash((res && res.error && res.error.message) || 'Could not fix that check.'); return; }
          setScore(res.analysis.score, res.analysis.grade);
          renderFixes(res.analysis.checks);
          btnUndo.hidden = false;
          flash('Fixed and applied. Undo is available.');
        });
      });
    }
    topFixes.appendChild(b);
  });
}

function refresh() {
  if (!currentTab) { setScore(null); return; }
  sendToTab({ type: 'TIPTUBE_AUDIT' }, (res) => {
    if (!res || !res.ok) { setScore(null); renderFixes([]); return; }
    const a = res.data.analysis;
    setScore(a.score, a.grade);
    renderFixes(a.checks);
  });
}

btnOptimize.addEventListener('click', () => {
  btnOptimize.disabled = true;
  flash('Optimizing and applying…');
  sendToTab({ type: 'TIPTUBE_OPTIMIZE' }, (res) => {
    btnOptimize.disabled = false;
    if (!res || !res.ok) { flash((res && res.error && res.error.message) || 'Could not optimize this video.'); return; }
    btnUndo.hidden = false;
    flash(applyMessage(res, res.changes));
    window.setTimeout(refresh, 600);
  });
});

btnUndo.addEventListener('click', () => {
  flash('Restoring previous metadata…');
  sendToTab({ type: 'TIPTUBE_UNDO' }, (res) => {
    if (!res || !res.ok) { flash((res && res.error && res.error.message) || 'Could not undo.'); return; }
    flash('Previous metadata restored.');
    window.setTimeout(refresh, 600);
  });
});

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0];
  const url = tab?.url || '';
  currentTab = tab || null;
  statusText.textContent = labelFor(url);
  statusText.style.color = url.includes('youtube.com') ? '#ff5a1f' : 'var(--muted)';
  if (!tab?.id) { setScore(null); return; }
  const ready = /^https:\/\/(www\.)?(youtube|studio\.youtube)\.com\//.test(url);
  btnOptimize.disabled = !ready;
  if (!ready) { setScore(null); return; }
  refresh();
});

function openLocal(feat) {
  chrome.runtime.sendMessage({ type: 'TIPTUBE_OPEN_LOCAL_STUDIO', feat: feat || '' });
  window.close();
}

document.getElementById('btnStudio').addEventListener('click', (e) => {
  e.preventDefault();
  openLocal('');
});
document.getElementById('lnkStudio').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.sendMessage({ type: 'TIPTUBE_OPEN_STUDIO' });
  window.close();
});
document.getElementById('btnOpts').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});
[['btnSeo', 'seo'], ['btnKeyword', 'keyword'], ['btnThumb', 'thumbnail'], ['btnQuiz', 'quizzes']].forEach(([id, feat]) => {
  document.getElementById(id).addEventListener('click', () => openLocal(feat));
});
