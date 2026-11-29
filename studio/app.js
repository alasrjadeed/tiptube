(function () {
  const TOOLS = [
    /* ---------- Quick Start (main workflow) ---------- */
    { group: 'Quick Start', id: 'upload', title: 'Upload Video', desc: 'Upload PC videos + AI SEO', hidden: false },
    { group: 'Quick Start', id: 'aiassist', title: 'AI Assist', desc: 'Local metadata generator', hidden: false },
    { group: 'Quick Start', id: 'seo', title: 'SEO Optimization', desc: 'Score and fix metadata', hidden: false },
    { group: 'Quick Start', id: 'seostudio', title: 'SEO Studio', desc: 'Grade, draft, and apply metadata', hidden: false },
    { group: 'Quick Start', id: 'autoseo', title: 'Auto SEO', desc: 'Generate + apply full SEO in one click', hidden: false },
    { group: 'Quick Start', id: 'copyfrom', title: 'Copy From Video', desc: 'Pull details from any YouTube link', hidden: false },

    /* ---------- SEO ---------- */
    { group: 'SEO Tools', id: 'keyword', title: 'Keyword Explorer', desc: 'Demand and competition', hidden: false },
    { group: 'SEO Tools', id: 'searchexplorer', title: 'Search Explorer', desc: 'Long-tail keyword discovery', hidden: false },
    { group: 'SEO Tools', id: 'tags', title: 'Tag Management', desc: 'Save and apply tag sets', hidden: false },
    { group: 'SEO Tools', id: 'videoinspector', title: 'Video Inspector', desc: 'Per-video audit', hidden: false },
    { group: 'SEO Tools', id: 'opportunity', title: 'Opportunity Finder', desc: 'Low-competition keywords', hidden: false },
    { group: 'SEO Tools', id: 'rank', title: 'Rank Tracker', desc: 'Track keyword positions', hidden: false },
    { group: 'SEO Tools', id: 'trending', title: 'Trending Explorer', desc: 'What is trending by region', hidden: false },
    { group: 'SEO Tools', id: 'instasuggest', title: 'Insta-Suggest', desc: 'YouTube autocomplete', hidden: false },

    /* ---------- Content ---------- */
    { group: 'Content Tools', id: 'chapter', title: 'Chapter Editor', desc: 'Generate valid chapters', hidden: false },
    { group: 'Content Tools', id: 'quizzes', title: 'Quiz Builder', desc: 'Auto-add quizzes and answers in Studio', hidden: false },
    { group: 'Content Tools', id: 'thumbnail', title: 'Thumbnail Generator', desc: 'Create 1280×720 thumbnails', hidden: false },
    { group: 'Content Tools', id: 'titlegen', title: 'Title Generator', desc: 'Scored title variants', hidden: false },
    { group: 'Content Tools', id: 'endscreen', title: 'End Screen Editor', desc: 'Template and preview', hidden: false },
    { group: 'Content Tools', id: 'nextvideo', title: 'Next Video Ideas', desc: 'Idea generator', hidden: false },
    { group: 'Content Tools', id: 'topical', title: 'Topical Analysis', desc: 'Topic clusters and gaps', hidden: false },
    { group: 'Content Tools', id: 'niche', title: 'Niche Insights', desc: 'Size, saturation, RPM', hidden: false },
    { group: 'Content Tools', id: 'shorts', title: 'Suggested Shorts', desc: 'Shorts hooks from long-form', hidden: false },
    { group: 'Content Tools', id: 'related', title: 'Related Video Manager', desc: 'Find related videos', hidden: false },
    { group: 'Content Tools', id: 'profiles', title: 'Upload Profiles', desc: 'Reusable metadata presets', hidden: false },
    { group: 'Content Tools', id: 'schedule', title: 'Scheduling', desc: 'Plan and export publishes', hidden: false },
    { group: 'Content Tools', id: 'playlist', title: 'Playlist Insights', desc: 'Analyze public playlists', hidden: false },

    /* ---------- Thumbnails & CTR ---------- */
    { group: 'Thumbnails & CTR', id: 'thumbanalyzer', title: 'Thumbnail Analyzer', desc: 'Analyze composition', hidden: false },
    { group: 'Thumbnails & CTR', id: 'thumbpreview', title: 'Thumbnail Preview', desc: 'Preview on YouTube surfaces', hidden: false },
    { group: 'Thumbnails & CTR', id: 'clickmagnet', title: 'Click Magnet', desc: 'CTR and thumbnail score', hidden: false },
    { group: 'Thumbnails & CTR', id: 'abtest', title: 'A/B Testing', desc: 'Compare title variants', hidden: false },

    /* ---------- Bulk tools ---------- */
    { group: 'Bulk tools', id: 'bulkupload', title: 'Bulk Upload & Auto-SEO', desc: 'Upload PC videos + AI SEO', hidden: false },
    { group: 'Bulk tools', id: 'bulkfind', title: 'Bulk Find & Replace', desc: 'Batch metadata edits', hidden: false },
    { group: 'Bulk tools', id: 'bulkcard', title: 'Bulk Card Editor', desc: 'Export card plans', hidden: false },
    { group: 'Bulk tools', id: 'bulkendscreen', title: 'Bulk End Screen', desc: 'Export end screen plans', hidden: false },
    { group: 'Bulk tools', id: 'comments', title: 'Comment Management', desc: 'Filter and reply', hidden: false },

    /* ---------- Analytics ---------- */
    { group: 'Analytics', id: 'mychannel', title: 'My Channel', desc: 'Connect and measure', hidden: false },
    { group: 'Analytics', id: 'health', title: 'Health Report', desc: 'Audit your channel', hidden: false },
    { group: 'Analytics', id: 'retention', title: 'Retention Analyzer', desc: 'Retention curve', hidden: false },
    { group: 'Analytics', id: 'besttime', title: 'Best Time to Post', desc: 'Audience activity', hidden: false },
    { group: 'Analytics', id: 'channel', title: 'Channel Insights', desc: 'Real channel stats', hidden: false },
    { group: 'Analytics', id: 'competitor', title: 'Competitor Analysis', desc: 'Compare channels', hidden: false },
    { group: 'Analytics', id: 'channelytics', title: 'Channelytics', desc: 'Public analytics', hidden: false },
    { group: 'Analytics', id: 'privateanalytics', title: 'Private Analytics', desc: 'Watch time and retention (OAuth)', hidden: false },
    { group: 'Analytics', id: 'monetization', title: 'Monetization', desc: 'Revenue and milestones', hidden: false },
    { group: 'Analytics', id: 'alerts', title: 'Alerts', desc: 'Track rank and comments', hidden: false },

    /* ---------- Workspace ---------- */
    { group: 'Workspace', id: 'dashboard', title: 'Dashboard', desc: 'Channel command center', hidden: false },
    { group: 'Workspace', id: 'onboarding', title: 'Onboarding', desc: 'Set up your workspace', hidden: false },

    /* ---------- Account ---------- */
    { group: 'Account', id: 'settings', title: 'Settings', desc: 'API key and preferences', hidden: false },
    { group: 'Account', id: 'account', title: 'Account & Data', desc: 'Plan, backup, reset', hidden: false },
    { group: 'Account', id: 'help', title: 'Help Center', desc: 'Guides and troubleshooting', hidden: false },
  ];

  const BY_ID = {};
  TOOLS.forEach((t) => { BY_ID[t.id] = t; });

  const PATHS = [
    { id: 'start', label: 'Start Here', feats: ['upload', 'aiassist', 'seo', 'seostudio', 'autoseo', 'copyfrom', 'quizzes'] },
    { id: 'found', label: 'Get Found', feats: ['keyword', 'searchexplorer', 'rank', 'seo', 'seostudio', 'autoseo', 'copyfrom', 'trending', 'instasuggest', 'opportunity'] },
    { id: 'clicked', label: 'Get Clicked', feats: ['titlegen', 'thumbnail', 'thumbanalyzer', 'thumbpreview', 'clickmagnet', 'abtest', 'copyfrom'] },
    { id: 'smarter', label: 'Grow Smarter', feats: ['dashboard', 'mychannel', 'privateanalytics', 'health', 'retention', 'besttime', 'comments', 'monetization', 'schedule', 'quizzes'] },
  ];
  let activePath = 'start';

  const nav = document.getElementById('sNav');
  const view = document.getElementById('view');
  const bread = document.getElementById('mBread');
  const search = document.getElementById('toolSearch');
  const footStatus = document.getElementById('footStatus');
  const quotaFoot = document.getElementById('quotaFoot');

  const pathBar = el('div', { class: 's-paths' });
  PATHS.forEach((path) => {
    const b = el('button', { class: 's-path', text: path.label });
    b.dataset.path = path.id;
    b.title = 'Show tools for this goal';
    b.addEventListener('click', () => {
      activePath = activePath === path.id ? '' : path.id;
      pathBar.querySelectorAll('.s-path').forEach((x) => x.classList.toggle('active', x.dataset.path === activePath));
      buildNav(search.value);
    });
    pathBar.appendChild(b);
  });
  nav.parentNode.insertBefore(pathBar, nav);

  function buildNav(filter) {
    const q = String(filter || '').trim().toLowerCase();
    const path = PATHS.find((p) => p.id === activePath);
    nav.innerHTML = '';
    let lastGroup = '';
    let shown = 0;
    TOOLS.forEach((tool) => {
      if (tool.hidden) return;
      if (path && !q && !path.feats.includes(tool.id)) return;
      const hay = (tool.title + ' ' + tool.desc + ' ' + tool.group).toLowerCase();
      if (q && !hay.includes(q)) return;
      if (tool.group !== lastGroup) {
        lastGroup = tool.group;
        nav.appendChild(el('div', { class: 's-group', text: tool.group }));
      }
      const b = el('button', { class: 's-item', 'data-feat': tool.id, title: tool.desc, text: tool.title });
      b.addEventListener('click', () => show(tool.id));
      nav.appendChild(b);
      shown++;
    });
    if (!shown) nav.appendChild(el('div', { class: 's-empty', text: 'No tools match that search.' }));
    markActive(current);
  }

  function el(tag, attrs) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v);
    });
    return n;
  }

  let current = 'dashboard';

  function markActive(feat) {
    nav.querySelectorAll('.s-item').forEach((n) => {
      n.classList.toggle('active', n.dataset.feat === feat);
    });
  }

  function show(feat, skipHash) {
    const tool = BY_ID[feat] || BY_ID.dashboard;
    current = tool.id;
    markActive(current);
    if (!skipHash) {
      const next = '#/' + current;
      if (location.hash !== next) history.replaceState(null, '', next);
    }
    bread.textContent = tool.title;
    document.title = tool.title + ' · TipTube Studio';
    view.innerHTML = '';
    view.classList.add('active');
    const mod = window.TipTubeFeatures && window.TipTubeFeatures[current];
    if (!mod || typeof mod.render !== 'function') {
      view.appendChild(el('h2', { class: 'feat-title', text: tool.title }));
      view.appendChild(el('p', { class: 'muted', text: 'This tool is not available in this build.' }));
      return;
    }
    try {
      const res = mod.render(view);
      if (res && typeof res.then === 'function') {
        res.catch((err) => fail(err));
      }
    } catch (err) {
      fail(err);
    }
  }

  function fail(err) {
    view.innerHTML = '';
    view.appendChild(el('h2', { class: 'feat-title', text: 'Something went wrong' }));
    view.appendChild(el('p', { class: 'muted', text: err && err.message ? err.message : String(err) }));
    const retry = el('button', { class: 'btn', text: 'Retry' });
    retry.addEventListener('click', () => show(current, true));
    view.appendChild(retry);
  }

  function route() {
    const feat = decodeURIComponent(String(location.hash || '').replace(/^#\/?/, '')).trim();
    show(BY_ID[feat] ? feat : 'dashboard', true);
  }

  search.addEventListener('input', () => buildNav(search.value));
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    if (e.key === '/' && !typing) {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (e.key === 'Escape' && e.target === search) {
      search.value = '';
      buildNav('');
      search.blur();
    }
  });

  window.addEventListener('hashchange', route);

  async function refreshQuota() {
    if (!window.TipTubeCore) return;
    try {
      const q = await window.TipTubeCore.quota();
      quotaFoot.textContent = 'Quota ' + q.used + ' / ' + q.limit;
    } catch (e) {
      quotaFoot.textContent = 'Quota —';
    }
  }

  window.addEventListener('tiptube:quota', refreshQuota);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshQuota(); });

  buildNav('');
  route();
  refreshQuota();
})();
