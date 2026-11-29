(function () {
  const Score = globalThis.TipTubeScore;
  const Quiz = globalThis.TipTubeQuiz;
  const F = globalThis.TipTubeFeatures;
  let debounce = 0;
  let overlayOn = true;
  let portalOn = false;
  let obs = null;

  function textOf(sel) {
    const n = document.querySelector(sel);
    return (n && (n.innerText || n.textContent) || '').trim();
  }

  function valueOf(node) {
    if (!node) return '';
    if (node.isContentEditable || node.getAttribute('contenteditable') === 'true') {
      return String(node.innerText || node.textContent || '').trim();
    }
    return String(node.value || '').trim();
  }

  function studioFields() {
    return {
      titleNode: document.querySelector('#title-textarea #textbox') || document.querySelector('ytcp-social-suggestions-textbox #textbox'),
      descNode: document.querySelector('#description-textarea #textbox') || document.querySelector('ytcp-video-description #textbox'),
      tagNode: document.querySelector('#tags-container input') || document.querySelector('ytcp-chip-bar input'),
    };
  }

  function readPage() {
    if (/studio\.youtube\.com/.test(location.hostname) && /\/video\//.test(location.pathname)) {
      const f = studioFields();
      if (f.titleNode || f.descNode) {
        return {
          title: valueOf(f.titleNode),
          description: valueOf(f.descNode),
          tags: valueOf(f.tagNode),
        };
      }
    }
    const title =
      textOf('h1.ytd-watch-metadata yt-formatted-string') ||
      textOf('#title h1') ||
      textOf('yt-formatted-string.ytd-watch-metadata') ||
      textOf('yt-formatted-string#video-title') ||
      textOf('#container h1') ||
      textOf('ytd-reel-video-renderer h1') ||
      textOf('ytd-reel-video-renderer yt-formatted-string') ||
      textOf('h1') ||
      document.title.replace(/ - YouTube$/, '').replace(/ - YouTube Studio$/, '');
    const description =
      textOf('#description-inline-expander') ||
      textOf('ytd-text-inline-expander') ||
      textOf('#description') ||
      textOf('#description-textarea #textbox') ||
      textOf('ytcp-video-description #textbox') ||
      textOf('#content #description') ||
      textOf('ytd-reel-video-renderer #description') ||
      textOf('ytd-reel-video-renderer yt-formatted-string') ||
      '';
    const tagChips = Array.from(document.querySelectorAll('#tags-container ytcp-chip, ytcp-chip-bar ytcp-chip'))
      .map((n) => (n.innerText || n.textContent || '').trim()).filter(Boolean);
    const metaTags = (document.querySelector('meta[name="keywords"]') || {}).content || '';
    const tags = tagChips.join(', ') || String(metaTags);
    return { title, description, tags };
  }

  function keywordFrom(page) {
    const head = String(page.title || '').split(/[—–|:]/)[0].trim();
    return head ? head.split(/\s+/).slice(0, 4).join(' ') : '';
  }

  function auditPage() {
    const page = readPage();
    const keyword = keywordFrom(page);
    const analysis = Score.analyze({ title: page.title, desc: page.description, tags: page.tags, keyword });
    return { page, keyword, analysis };
  }

  function sendApply(draft) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({
        type: 'TIPTUBE_APPLY_SEO',
        title: draft.title,
        desc: draft.desc,
        tags: draft.tags,
      }, (res) => {
        void chrome.runtime.lastError;
        resolve(res || { ok: false, error: { message: 'No response from YouTube Studio.' } });
      });
    });
  }

  function applyStatus(res, changes) {
    if (!res || !res.ok) return (res && res.error && res.error.message) || 'Could not apply.';
    return (res.data && res.data.saved ? 'Applied & saved' : 'Applied — review and save in Studio')
      + ' · ' + ((changes && changes.join(', ')) || 'already optimized');
  }

  async function applyOptimized() {
    const page = readPage();
    const input = { title: page.title, desc: page.description, tags: page.tags, kw: keywordFrom(page) };
    const out = Score.optimize(input);
    if (!out.draft.title && !out.draft.desc) return { ok: false, error: { message: 'Open a video with a title or description first.' } };
    await new Promise((resolve) => chrome.storage.local.set({ seoUndo: { page, at: Date.now() } }, resolve));
    const res = await sendApply(out.draft);
    return { ...res, changes: out.changes, draft: out.draft, analysis: out.analysis };
  }

  async function optimizeAndApply(statusNode) {
    if (statusNode) statusNode.textContent = 'Optimizing…';
    const res = await applyOptimized();
    const message = res.ok ? applyStatus(res, res.changes) : (res.error && res.error.message) || 'Could not apply.';
    if (statusNode) statusNode.textContent = message;
    return res;
  }

  async function applyOneFix(id) {
    const audit = auditPage();
    const draft = Score.applyFix(audit.analysis, id);
    if (!draft) return { ok: false, error: { message: 'That check has no automatic fix.' } };
    await new Promise((resolve) => chrome.storage.local.set({ seoUndo: { page: audit.page, at: Date.now() } }, resolve));
    const res = await sendApply(draft);
    return { ...res, analysis: Score.analyze(draft) };
  }

  async function useMetadata(patch) {
    const page = readPage();
    const input = { title: page.title, desc: page.description, tags: page.tags, kw: (patch && patch.keyword) || keywordFrom(page) };
    let draft = input;
    if (patch && patch.keyword) draft = Score.applyKeyword(input, patch.keyword);
    if (patch && typeof patch.title === 'string' && patch.title.trim()) draft.title = patch.title.trim();
    if (patch && typeof patch.desc === 'string' && patch.desc.trim()) draft.desc = patch.desc.trim();
    if (patch && typeof patch.tags === 'string' && patch.tags.trim()) draft.tags = patch.tags.trim();
    if (!draft.title && !draft.desc) return { ok: false, error: { message: 'Open a video in YouTube Studio first.' } };
    if (patch && patch.keyword) {
      await new Promise((resolve) => chrome.storage.local.set({ activeKeyword: patch.keyword.trim() }, resolve));
    }
    await new Promise((resolve) => chrome.storage.local.set({ seoUndo: { page, at: Date.now() } }, resolve));
    const res = await sendApply(draft);
    return { ...res, draft, analysis: Score.analyze(draft), keyword: (patch && patch.keyword) || '' };
  }

  function applyUndo() {
    return new Promise((resolve) => {
      chrome.storage.local.get({ seoUndo: null }, (s) => {
        const snap = s.seoUndo;
        if (!snap || !snap.page) { resolve({ ok: false, error: { message: 'No previous optimization to undo.' } }); return; }
        sendApply({ title: snap.page.title, desc: snap.page.description, tags: snap.page.tags }).then(resolve);
      });
    });
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    });
    ;(children || []).forEach((c) => node.appendChild(c));
    return node;
  }

  const TABS = [
    { id: 'seo', label: 'SEO', feat: 'seo' },
    { id: 'keyword', label: 'Keyword', feat: 'keyword' },
    { id: 'titlegen', label: 'Titles', feat: 'titlegen' },
    { id: 'rank', label: 'Rank', feat: 'rank' },
    { id: 'thumbnail', label: 'Thumbnail', feat: 'thumbnail' },
    { id: 'abtest', label: 'A/B Test', feat: 'abtest' },
    { id: 'schedule', label: 'Schedule', feat: 'schedule' },
    { id: 'comments', label: 'Comments', feat: 'comments' },
    { id: 'monetization', label: 'Monetize', feat: 'monetization' },
  ];

  function mount() {
    if (document.getElementById('tiptube-root')) return;
    const root = el('div', { id: 'tiptube-root' });
    if (portalOn) root.setAttribute('data-portal', 'true');
    const header = el('div', { class: 'panel-header' }, [
      el('div', { class: 'brand' }, [
        el('span', { text: 'T' }),
        el('strong', { text: 'TipTube' }),
      ]),
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn-icon btn-open-studio', title: 'Open TipTube Studio', text: '⟳' }),
        el('button', { class: 'btn-icon btn-close', title: 'Close', text: '×' }),
      ]),
    ]);
    const tabs = el('div', { class: 'tabs' });
    TABS.forEach((t) => {
      const b = el('button', { class: 'tab' + (t.id === 'seo' ? ' active' : ''), 'data-feat': t.feat, text: t.label });
      tabs.appendChild(b);
    });
    const panels = el('div', { class: 'panels' });
    TABS.forEach((t) => {
      const p = el('div', { class: 'panel', id: 'tiptube-panel-' + t.id, style: t.id === 'seo' ? '' : 'display:none' });
      panels.appendChild(p);
    });
    const scoreBar = el('div', { class: 'scorebar' }, [
      el('span', { class: 'scorelabel', text: 'SEO Score' }),
      el('span', { class: 'score', id: 'tiptube-score', text: '—' }),
      el('button', { class: 'btn-optimize', id: 'tiptube-optimize', text: 'Optimize & apply' }),
      el('span', { class: 'action-status', id: 'tiptube-action-status', text: '' }),
    ]);
    root.appendChild(header);
    root.appendChild(scoreBar);
    root.appendChild(tabs);
    root.appendChild(panels);
    const target = portalOn ? document.querySelector('#primary.ytd-watch-flexy, #primary') : document.documentElement;
    if (target) target.appendChild(root);
    const handle = el('button', { id: 'tiptube-handle', class: 'tiptube-handle', title: 'Open TipTube', text: 'T', style: 'display:none' });
    handle.addEventListener('click', () => {
      root.classList.remove('closed');
      handle.style.display = 'none';
    });
    document.documentElement.appendChild(handle);

    header.querySelector('.btn-open-studio').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'TIPTUBE_OPEN_LOCAL_STUDIO' });
    });
    header.querySelector('.btn-close').addEventListener('click', () => {
      root.classList.add('closed');
      const h = document.getElementById('tiptube-handle');
      if (h) h.style.display = 'grid';
    });

    tabs.querySelectorAll('.tab').forEach((b) => {
      b.addEventListener('click', () => {
        tabs.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        panels.querySelectorAll('.panel').forEach((p) => (p.style.display = 'none'));
        document.getElementById('tiptube-panel-' + b.dataset.feat).style.display = '';
        renderPanel(b.dataset.feat, readPage());
      });
    });

    root.querySelector('#tiptube-optimize').addEventListener('click', () => {
      optimizeAndApply(document.getElementById('tiptube-action-status'));
    });

    renderScore();
    renderPanel('seo', readPage());
  }

  function renderScore() {
    const page = readPage();
    let score = 0;
    if (Score) {
      score = Score.seoScore(page.title, page.description, page.tags, keywordFrom(page)).score;
    }
    const s = document.getElementById('tiptube-score');
    if (s) s.textContent = score + '/100';
    window.__tiptubeScore = score;
  }

  function renderPanel(feat, pageData) {
    const p = document.getElementById('tiptube-panel-' + feat);
    if (!p || !F || !F[feat]) return;
    if (p.children.length > 0 && feat !== 'seo') return;
    F[feat].render(p, {
      sendMessage(msg) { return new Promise((res) => chrome.runtime.sendMessage(msg, res)); },
      get(key, def) { return new Promise((res) => chrome.storage.local.get(key, (v) => res(v[key] !== undefined ? v[key] : def))); },
      set(obj) { return new Promise((res) => chrome.storage.local.set(obj, res)); },
      page: pageData || { title: '', description: '' },
    });
  }

  function setNativeValue(node, value) {
    if (!node) return false;
    if (node.isContentEditable || node.getAttribute('contenteditable') === 'true') {
      node.focus();
      node.textContent = value;
    } else {
      const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value');
      if (setter && setter.set) setter.set.call(node, value);
      else node.value = value;
    }
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function commitChip(node) {
    ['keydown', 'keypress', 'keyup'].forEach((type) => {
      node.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    });
  }

  function findSaveButton() {
    return document.querySelector('ytcp-button#save-button') ||
      document.querySelector('button#save') ||
      document.querySelector('ytcp-video-info #save-button') ||
      document.querySelector('[aria-label="Save"]');
  }

  async function applySeo(msg) {
    if (!/studio\.youtube\.com/.test(location.hostname)) {
      return { ok: false, error: { code: 'NOT_STUDIO', message: 'Open the video in YouTube Studio to apply metadata.' } };
    }
    const titleNode =
      document.querySelector('#title-textarea #textbox') ||
      document.querySelector('ytcp-social-suggestions-textbox #textbox');
    const descNode =
      document.querySelector('#description-textarea #textbox') ||
      document.querySelector('ytcp-video-description #textbox');
    const tagNode =
      document.querySelector('#tags-container input') ||
      document.querySelector('ytcp-chip-bar input');
    const applied = [];
    if (titleNode && typeof msg.title === 'string' && msg.title.trim()) {
      if (setNativeValue(titleNode, msg.title.trim())) applied.push('title');
    }
    if (descNode && typeof msg.desc === 'string' && msg.desc.trim()) {
      if (setNativeValue(descNode, msg.desc.trim())) applied.push('description');
    }
    if (tagNode && typeof msg.tags === 'string' && msg.tags.trim()) {
      if (setNativeValue(tagNode, msg.tags.trim())) {
        commitChip(tagNode);
        applied.push('tags');
      }
    }
    if (!applied.length) {
      return { ok: false, error: { code: 'NO_FIELDS', message: 'No editable metadata fields found. Open the video details page in YouTube Studio.' } };
    }

    /* Automation: after filling the fields, click Studio's own Save button.
     * Opt out in Studio → Settings → "Auto-save after applying to Studio". */
    const settings = await new Promise((resolve) => {
      chrome.storage.local.get({ autoSave: true }, resolve);
    });
    let saved = false;
    if (settings.autoSave !== false) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      const saveBtn = findSaveButton();
      if (saveBtn && !saveBtn.disabled) {
        saveBtn.click();
        saved = true;
      }
    }
    return { ok: true, data: { applied, saved } };
  }

  /* ---------------- YouTube Studio Quizzes ----------------
   * Studio renders video elements inside Polymer shadow roots. Walk every
   * shadow tree so the Quiz card and its editor can be found reliably.
   * A saved quiz cannot be edited, so TipTube fills the fields but never
   * clicks YouTube's Save button. */
  function deepElements(root) {
    const out = [];
    const seen = new Set();
    function walk(node, depth) {
      if (!node || depth > 14 || out.length > 6000) return;
      let kids;
      try { kids = node.querySelectorAll('*'); } catch (e) { return; }
      for (let i = 0; i < kids.length; i++) {
        const el = kids[i];
        if (seen.has(el)) continue;
        seen.add(el);
        out.push(el);
        if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      }
    }
    walk(root || document, 0);
    return out;
  }

  function quizLabel(node) {
    if (!node) return '';
    const attrs = ['aria-label', 'placeholder', 'title', 'name', 'id'];
    return attrs.map((a) => node.getAttribute ? (node.getAttribute(a) || '') : '')
      .concat([node.innerText || '', node.textContent || '', node.value || ''])
      .join(' ').replace(/\s+/g, ' ').trim();
  }

  function isTipTubeUi(node) {
    return !!(node && node.closest && (node.closest('#tiptube-root') || node.closest('#tiptube-studio-toolbox')));
  }

  function clickable(node) {
    if (!node || isTipTubeUi(node)) return false;
    const tag = String(node.tagName || '').toLowerCase();
    return tag === 'button' || node.getAttribute('role') === 'button' ||
      /^(button|ytcp-button|ytcp-icon-button|paper-button|cr-button)$/.test(tag);
  }

  function openQuizEditor() {
    const nodes = deepElements(document);
    const candidates = [];
    nodes.forEach((n) => {
      if (isTipTubeUi(n)) return;
      const label = quizLabel(n).toLowerCase();
      if (!label.includes('quiz')) return;
      let score = 0;
      if (/add\s*(a\s*)?quiz/.test(label)) score += 6;
      if (clickable(n)) score += 4;
      if (/^(add|create)$/i.test(quizLabel(n).trim())) score += 5;
      if (n.getAttribute && /quiz/i.test(n.getAttribute('aria-label') || '')) score += 3;
      if (score) candidates.push({ node: n, score });
    });
    candidates.sort((a, b) => b.score - a.score);
    for (const candidate of candidates) {
      const node = candidate.node;
      if (clickable(node)) {
        node.click();
        return { opened: true, via: quizLabel(node).slice(0, 80) };
      }
      let inner = [];
      try { inner = node.querySelectorAll('button,[role="button"],ytcp-button,cr-button'); } catch (e) { inner = []; }
      const add = Array.from(inner).find((b) => /^(add|create)$/i.test(quizLabel(b).trim()) && !isTipTubeUi(b));
      if (add) {
        add.click();
        return { opened: true, via: quizLabel(node).slice(0, 80) };
      }
    }
    return {
      opened: false,
      via: '',
      message: 'Quiz card not found. Open Studio → Editor (or Video elements) and make sure the Quiz option is available on this channel.',
    };
  }

  function quizFields() {
    const nodes = deepElements(document);
    const editable = nodes.filter((n) => {
      if (isTipTubeUi(n)) return false;
      const tag = String(n.tagName || '');
      return tag === 'INPUT' || tag === 'TEXTAREA' || n.isContentEditable;
    });
    const by = (re) => editable.filter((n) => re.test(quizLabel(n).toLowerCase()));
    const question = by(/question|quiz text|prompt/i)[0] || null;
    const explanation = by(/explanation|why this|correct because|feedback/i)[0] || null;
    const time = by(/time|timestamp|when.*appear|appear.*when/i)[0] || null;
    const labelled = by(/answer|option|choice/i).filter((n) => n !== question && n !== explanation && n !== time);
    let answers = labelled;
    if (!answers.length) {
      answers = editable.filter((n) => n !== question && n !== explanation && n !== time &&
        String(n.type || '') !== 'checkbox' && String(n.type || '') !== 'radio' &&
        String(n.type || '').toLowerCase() !== 'number' &&
        String(n.getAttribute('aria-label') || '').toLowerCase().indexOf('search') < 0);
    }
    const addAnswer = nodes.find((n) => !isTipTubeUi(n) && /add\s*(an?\s*)?answer|add option/i.test(quizLabel(n)) && clickable(n)) || null;
    const choices = editable.filter((n) => /checkbox|radio/i.test(String(n.type || '')) && !isTipTubeUi(n));
    const quizEditorDetected = !!(question || explanation || time || labelled.length);
    return { nodes, editable, question, explanation, time, answers, labelled, addAnswer, choices, quizEditorDetected };
  }

  function correctControl(fields, index) {
    const answer = fields.answers && fields.answers[index];
    let node = answer;
    for (let depth = 0; node && depth < 5; depth++) {
      let found = [];
      try { found = node.querySelectorAll('input[type="radio"],input[type="checkbox"]'); } catch (e) { found = []; }
      const control = Array.from(found).find((n) => n !== answer);
      if (control) return control;
      node = node.parentElement || (node.parentNode && node.parentNode.host);
    }
    return fields.choices[Math.min(index, Math.max(0, fields.choices.length - 1))] || null;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function fillQuizInStudio(quiz) {
    if (!/studio\.youtube\.com/.test(location.hostname)) {
      return { ok: false, error: { message: 'Open the video in YouTube Studio first.' } };
    }
    const Q = Quiz || globalThis.TipTubeQuiz;
    if (!Q) return { ok: false, error: { message: 'Quiz engine is not loaded.' } };
    const errors = Q.validateQuiz(quiz);
    if (errors.length) return { ok: false, error: { message: errors.join(' ') } };

    const opened = openQuizEditor();
    if (!opened.opened) return { ok: false, error: { message: opened.message } };
    await sleep(650);

    const fields = quizFields();
    if (!fields.quizEditorDetected) {
      return {
        ok: false,
        error: {
          message: 'The Quiz editor did not open, or its fields could not be read. TipTube did not change any video fields. Open Studio → Editor → Video elements → Quiz, then try again.',
        },
      };
    }
    const filled = [];
    if (fields.question) {
      setNativeValue(fields.question, Q.clean(quiz.question));
      filled.push('question');
    }
    if (fields.time) {
      setNativeValue(fields.time, Q.clean(quiz.time));
      filled.push('timestamp');
    }
    if (fields.explanation && quiz.explanation) {
      setNativeValue(fields.explanation, Q.clean(quiz.explanation));
      filled.push('explanation');
    }

    let addButton = fields.addAnswer;
    while (addButton && fields.answers.length < quiz.answers.length) {
      addButton.click();
      await sleep(180);
      const fresh = quizFields();
      if (fresh.answers.length <= fields.answers.length) break;
      fields.answers = fresh.answers;
      addButton = fresh.addAnswer;
    }
    quiz.answers.slice(0, fields.answers.length).forEach((answer, i) => {
      setNativeValue(fields.answers[i], Q.clean(answer));
    });
    if (fields.answers.length) filled.push('answers');

    const target = correctControl(fields, quiz.correct);
    if (target) {
      target.click();
      filled.push('correct answer');
    }

    return {
      ok: true,
      data: {
        filled,
        missing: ['correct answer'].filter((x) => filled.indexOf(x) < 0),
        answersWritten: Math.min(quiz.answers.length, fields.answers.length),
        saved: false,
        note: 'Review every word, choose the correct answer if it is missing, then click Save in YouTube Studio. Saved quizzes cannot be edited.',
      },
    };
  }

  function quizSource() {
    if (!/studio\.youtube\.com/.test(location.hostname) || !/\/video\//.test(location.pathname)) {
      return { ok: false, error: { message: 'Open a video in YouTube Studio to build quizzes from its metadata.' } };
    }
    const page = readPage();
    const video = document.querySelector('video') || deepElements(document).find((n) => String(n.tagName || '').toLowerCase() === 'video');
    const duration = video && isFinite(video.duration) && video.duration > 0 ? Math.floor(video.duration) : 0;
    const Q = Quiz || globalThis.TipTubeQuiz;
    return {
      ok: true,
      data: {
        page,
        keyword: keywordFrom(page),
        duration,
        chapters: Q && Q.parseChapters ? Q.parseChapters(page.description) : [],
      },
    };
  }

  /* ---------------- YouTube Studio Toolbox Container ---------------- */
  function mountStudioToolbox() {
    if (document.getElementById('tiptube-studio-toolbox')) return;
    if (!/studio\.youtube\.com/.test(location.hostname)) return;
    if (!/\/video\//.test(location.pathname)) return;

    const root = el('div', { id: 'tiptube-studio-toolbox' });
    const header = el('div', { class: 'tt-toolbox-header' }, [
      el('div', { class: 'tt-brand' }, [
        el('span', { text: 'T' }),
        el('strong', { text: 'TipTube Toolbox' }),
      ]),
      el('button', { class: 'tt-close', title: 'Close Toolbox', text: '\u00d7' }),
    ]);
    const tabs = el('div', { class: 'tt-toolbox-tabs' });
    const studioTabs = [
      { id: 'seo', label: 'SEO' },
      { id: 'keyword', label: 'Keyword' },
      { id: 'titlegen', label: 'Titles' },
      { id: 'thumbnail', label: 'Thumbnail' },
      { id: 'abtest', label: 'A/B Test' },
    ];
    studioTabs.forEach((t) => {
      const b = el('button', {
        class: 'tt-tab' + (t.id === 'seo' ? ' active' : ''),
        'data-feat': t.id,
        text: t.label,
      });
      tabs.appendChild(b);
    });
    const panels = el('div', { class: 'tt-toolbox-panels' });
    studioTabs.forEach((t) => {
      const p = el('div', {
        class: 'tt-toolbox-panel',
        id: 'tiptube-studio-panel-' + t.id,
        style: t.id === 'seo' ? '' : 'display:none',
      });
      panels.appendChild(p);
    });
    const applyBar = el('div', { class: 'tt-toolbox-applybar' }, [
      el('span', { class: 'tt-scorelabel', text: 'SEO Score' }),
      el('span', { class: 'tt-score', id: 'tiptube-studio-score', text: '\u2014' }),
      el('button', {
        class: 'tt-btn-apply',
        text: 'Apply to YouTube Studio',
        title: 'Fills Studio fields, then saves automatically (toggle in Settings)',
      }),
      el('button', { class: 'btn-optimize', id: 'tiptube-studio-optimize', text: 'Optimize & apply' }),
      el('span', { class: 'action-status', id: 'tiptube-studio-status', text: '' }),
    ]);
    root.appendChild(header);
    root.appendChild(applyBar);
    root.appendChild(tabs);
    root.appendChild(panels);

    const target =
      document.querySelector('#content #ytcp-video-details, #ytcp-video-details, main, #primary') ||
      document.documentElement;
    if (target) target.appendChild(root);

    header.querySelector('.tt-close').addEventListener('click', () => {
      unmountStudioToolbox();
    });

    tabs.querySelectorAll('.tt-tab').forEach((b) => {
      b.addEventListener('click', () => {
        tabs.querySelectorAll('.tt-tab').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        panels.querySelectorAll('.tt-toolbox-panel').forEach((p) => (p.style.display = 'none'));
        const panel = document.getElementById('tiptube-studio-panel-' + b.dataset.feat);
        if (panel) panel.style.display = '';
        const feat = b.dataset.feat;
        if (F && F[feat]) {
          F[feat].render(panel, {
            sendMessage(msg) {
              return new Promise((res) => chrome.runtime.sendMessage(msg, res));
            },
            get(key, def) {
              return new Promise((res) =>
                chrome.storage.local.get(key, (v) =>
                  res(v[key] !== undefined ? v[key] : def)
                )
              );
            },
            set(obj) {
              return new Promise((res) => chrome.storage.local.set(obj, res));
            },
            page: { title: '', description: '' },
          });
        }
      });
    });

    renderStudioScore();

    const studioOptimize = root.querySelector('#tiptube-studio-optimize');
    if (studioOptimize) {
      studioOptimize.addEventListener('click', () => {
        optimizeAndApply(document.getElementById('tiptube-studio-status'));
      });
    }

    /* Real-time SEO score updates as user types in Studio fields */
    const studioTitle = document.querySelector('#title-textarea #textbox') || document.querySelector('ytcp-social-suggestions-textbox #textbox');
    const studioDesc = document.querySelector('#description-textarea #textbox') || document.querySelector('ytcp-video-description #textbox');
    const scheduleScoreRefresh = () => { window.clearTimeout(window.__ttScoreDebounce); window.__ttScoreDebounce = window.setTimeout(renderStudioScore, 300); };
    [studioTitle, studioDesc].forEach((n) => { if (n) { n.addEventListener('input', scheduleScoreRefresh); n.addEventListener('change', scheduleScoreRefresh); } });

    if (F && F.seo) {
      const seoPanel = document.getElementById('tiptube-studio-panel-seo');
      if (seoPanel) {
        F.seo.render(seoPanel, {
          sendMessage(msg) {
            return new Promise((res) => chrome.runtime.sendMessage(msg, res));
          },
          get(key, def) {
            return new Promise((res) =>
              chrome.storage.local.get(key, (v) =>
                res(v[key] !== undefined ? v[key] : def)
              )
            );
          },
          set(obj) {
            return new Promise((res) => chrome.storage.local.set(obj, res));
          },
          page: { title: '', description: '' },
        });
      }
    }
  }

  function unmountStudioToolbox() {
    const root = document.getElementById('tiptube-studio-toolbox');
    if (root) root.remove();
  }

  function renderStudioScore() {
    if (!Score) return;
    const s = document.getElementById('tiptube-studio-score');
    if (!s) return;
    try {
      const page = readPage();
      const a = Score.analyze({ title: page.title, desc: page.description, tags: page.tags, keyword: keywordFrom(page) });
      s.textContent = a.score + '/100';
      window.__tiptubeScore = a.score;
    } catch (e) {
      s.textContent = '\u2014';
    }
  }

  function isWatchPage() {
    if (location.hostname === 'studio.youtube.com') {
      // Only video detail / edit pages have editable metadata fields to apply SEO to.
      return /\/video\//.test(location.pathname);
    }
    return location.hostname === 'www.youtube.com' && /^\/(watch|shorts\/)/.test(location.pathname);
  }

  function unmount() {
    const root = document.getElementById('tiptube-root');
    if (root) root.remove();
    const handle = document.getElementById('tiptube-handle');
    if (handle) handle.remove();
  }

  function setVisible(on) {
    overlayOn = on;
    const root = document.getElementById('tiptube-root');
    const handle = document.getElementById('tiptube-handle');
    if (on) {
      if (!isWatchPage()) return;
      if (!root) mount();
      else root.classList.remove('closed');
      if (handle && !portalOn) handle.style.display = 'none';
    } else if (root) {
      root.classList.add('closed');
      if (handle && !portalOn) handle.style.display = 'grid';
    }
  }

  function scheduleRender() {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      renderScore();
    }, 400);
  }

  function startObserver() {
    if (obs) obs.disconnect();
    obs = new MutationObserver((mutations) => {
      const root = document.getElementById('tiptube-root');
      const toolbox = document.getElementById('tiptube-studio-toolbox');
      let selfTouch = false;
      for (const m of mutations) {
        if ((root && (root === m.target || root.contains(m.target))) ||
            (toolbox && (toolbox === m.target || toolbox.contains(m.target)))) { selfTouch = true; continue; }
        scheduleRender();
      }
      if (!selfTouch) scheduleRender();
      /* Auto-mount studio toolbox on SPA navigation within studio.youtube.com */
      if (overlayOn && isWatchPage() && location.hostname === 'studio.youtube.com' &&
          !document.getElementById('tiptube-studio-toolbox')) {
        mountStudioToolbox();
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }

  chrome.storage.local.get({ overlay: true, portal: false }, (s) => {
    overlayOn = s.overlay !== false;
    portalOn = s.portal === true;
    if (overlayOn && isWatchPage() && location.hostname === 'www.youtube.com') mount();
    if (overlayOn && isWatchPage() && location.hostname === 'studio.youtube.com') mountStudioToolbox();
    startObserver();
  });

  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg?.type === 'TIPTUBE_OVERLAY') setVisible(!!msg.on);
    if (msg?.type === 'TIPTUBE_PING') sendResponse({ score: window.__tiptubeScore ?? null });
    if (msg?.type === 'TIPTUBE_AUDIT') {
      try {
        const { page, keyword, analysis } = auditPage();
        sendResponse({ ok: true, data: { page, keyword, analysis } });
      } catch (e) {
        sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not audit this page.' } });
      }
      return true;
    }
    if (msg?.type === 'TIPTUBE_OPTIMIZE') {
      applyOptimized().then(sendResponse).catch((e) => sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not optimize.' } }));
      return true;
    }
    if (msg?.type === 'TIPTUBE_FIX') {
      applyOneFix(msg.id).then(sendResponse).catch((e) => sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not fix that check.' } }));
      return true;
    }
    if (msg?.type === 'TIPTUBE_USE_METADATA') {
      useMetadata(msg.patch || {}).then(sendResponse).catch((e) => sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not use that item.' } }));
      return true;
    }
    if (msg?.type === 'TIPTUBE_UNDO') {
      applyUndo().then(sendResponse).catch(() => sendResponse({ ok: false, error: { message: 'Could not undo.' } }));
      return true;
    }
    if (msg?.type === 'TIPTUBE_APPLY_SEO') {
      applySeo(msg).then(sendResponse).catch(() => sendResponse({ ok: false, error: { code: 'APPLY_FAILED', message: 'Could not apply metadata.' } }));
      return true;
    }
    if (msg?.type === 'TIPTUBE_QUIZ_SOURCE') {
      try { sendResponse(quizSource()); }
      catch (e) { sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not read this video.' } }); }
      return true;
    }
    if (msg?.type === 'TIPTUBE_ADD_QUIZ') {
      fillQuizInStudio(msg.quiz).then(sendResponse)
        .catch((e) => sendResponse({ ok: false, error: { message: e && e.message ? e.message : 'Could not fill the Quiz editor.' } }));
      return true;
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.overlay) setVisible(changes.overlay.newValue !== false);
    if (changes.portal) {
      portalOn = changes.portal.newValue === true;
      const root = document.getElementById('tiptube-root');
      if (root) {
        root.remove();
        if (overlayOn && isWatchPage() && location.hostname === 'www.youtube.com') mount();
        if (overlayOn && isWatchPage() && location.hostname === 'studio.youtube.com') mountStudioToolbox();
      }
    }
  });

  document.addEventListener('yt-navigate-finish', () => {
    unmount();
    unmountStudioToolbox();
    if (overlayOn && isWatchPage() && location.hostname === 'www.youtube.com') mount();
    if (overlayOn && isWatchPage() && location.hostname === 'studio.youtube.com') mountStudioToolbox();
    scheduleRender();
  });
  document.addEventListener('yt-page-data-updated', () => {
    scheduleRender();
    renderStudioScore();
  });
})();
