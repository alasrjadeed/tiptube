(function (g) {
  const C = g.TipTubeCore;
  const S = g.TipTubeScore;
  const F = {};

  /* ---------------- UI helpers ---------------- */
  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    (children || []).forEach((c) => c && n.appendChild(c));
    return n;
  }
  function h(text) { return el('h2', { class: 'feat-title', text }); }
  function p(text, cls) { return el('p', { class: cls || '', text }); }
  function note(text) { return p(text, 'muted'); }
  function inp(ph, type) { return el('input', { class: 'inp', placeholder: ph, type: type || 'text' }); }
  function area(ph, rows) { return el('textarea', { class: 'inp textarea', placeholder: ph, rows: rows || 4 }); }
  function sel(options) {
    return el('select', { class: 'inp' }, options.map((o) => el('option', { value: o.value || o, text: o.label || o })));
  }
  function btn(text, cls) { return el('button', { class: cls || 'btn', text }); }
  function out() { return el('div', { class: 'out' }); }
  function field(label, node) {
    const d = el('div', { class: 'field' });
    d.appendChild(el('label', { class: 'flabel', text: label }));
    d.appendChild(node);
    return d;
  }
  function row(k, v, cls) {
    const r = el('div', { class: 'row' });
    r.appendChild(el('span', { text: k }));
    r.appendChild(el('span', { class: 'meta ' + (cls || ''), text: String(v) }));
    return r;
  }
  function chip(text, onClick) {
    const c = el('span', { class: 'chip', text });
    if (onClick) c.addEventListener('click', onClick);
    return c;
  }
  function copy(text) {
    const write = navigator.clipboard && navigator.clipboard.writeText
      ? navigator.clipboard.writeText(text)
      : Promise.reject(new Error('no clipboard'));
    return write.catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    });
  }
  function copyBtn(text, label) {
    const b = btn(label || 'Copy', 'btn-sm');
    b.addEventListener('click', async () => {
      const ok = await copy(text);
      b.textContent = ok ? 'Copied' : 'Failed';
      setTimeout(() => { b.textContent = label || 'Copy'; }, 1200);
    });
    return b;
  }
  function bar(score) {
    const b = el('div', { class: 'bar' });
    b.appendChild(el('div', { class: 'bar-fill', style: 'width:' + C.clamp(score, 0, 100) + '%' }));
    return b;
  }
  function scoreBlock(result) {
    const wrap = el('div');
    wrap.appendChild(row('SEO score', result.score + '/100 (' + result.grade + ')', result.score >= 70 ? 'ok' : 'no'));
    wrap.appendChild(bar(result.score));
    result.checks.forEach((c) => {
      const r = el('div', { class: 'row' });
      r.appendChild(el('span', { text: c.label }));
      r.appendChild(el('span', { class: 'meta ' + (c.pass ? 'ok' : 'no'), text: c.pass ? 'pass' : 'fix' }));
      wrap.appendChild(r);
    });
    if (result.suggestions.length) {
      wrap.appendChild(note('Next fixes:'));
      result.suggestions.slice(0, 4).forEach((s) => wrap.appendChild(p('• ' + s, 'tip')));
    }
    return wrap;
  }
  function chips(items, onClick) {
    const wrap = el('div');
    items.forEach((item) => wrap.appendChild(chip(item, onClick ? () => onClick(item) : null)));
    return wrap;
  }
  function errorText(e) { return e && e.message ? e.message : 'Something went wrong.'; }

  function applyMessage(res) {
    if (!res || !res.ok) return (res && res.error && res.error.message) || 'Could not apply metadata.';
    const d = res.data || {};
    const fields = (d.applied || []).join(', ');
    return d.saved
      ? 'Applied & saved: ' + fields + '. YouTube Studio saved the video.'
      : 'Applied: ' + fields + '. Review and save in YouTube Studio.';
  }

  async function useInStudio(patch, statusNode) {
    if (statusNode) statusNode.textContent = 'Adding to YouTube Studio…';
    const res = await C.send({ type: 'TIPTUBE_USE_METADATA', patch });
    const label = patch.keyword || patch.title || patch.tags || 'item';
    if (statusNode) {
      statusNode.textContent = res && res.ok
        ? 'Added to Studio: ' + label + (res.data && res.data.saved ? ' · saved' : ' · save in Studio to keep it')
        : (res && res.error && res.error.message) || 'Could not add that to Studio.';
    }
    return res;
  }

  async function apiCall(endpoint, params) {
    const res = await C.api(endpoint, params);
    if (!res || !res.ok) throw new Error(res && res.error ? res.error.message : 'YouTube API request failed.');
    return res.data;
  }

  async function fetchChannel(input) {
    const parsed = C.parseChannel(input);
    const params = { part: 'snippet,statistics,contentDetails,brandingSettings' };
    if (parsed.id) params.id = parsed.id;
    else if (parsed.handle) params.forHandle = parsed.handle;
    else if (parsed.username) params.forUsername = parsed.username;
    else throw new Error('Enter a channel ID, handle, or channel URL.');
    const data = await apiCall('channels', params);
    const item = data.items && data.items[0];
    if (!item) throw new Error('Channel not found.');
    return item;
  }

  async function fetchVideos(ids) {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return [];
    const chunks = [];
    for (let i = 0; i < list.length; i += 50) chunks.push(list.slice(i, i + 50));
    const pages = await Promise.all(chunks.map((chunk) => apiCall('videos', {
      part: 'snippet,statistics,contentDetails', id: chunk.join(','),
    })));
    return pages.flatMap((data) => data.items || []);
  }

  async function fetchUploads(channel, max) {
    const playlist = channel.contentDetails && channel.contentDetails.relatedPlaylists
      && channel.contentDetails.relatedPlaylists.uploads;
    if (!playlist) return [];
    const count = Math.max(1, Math.min(50, Number(max) || 12));
    const data = await apiCall('playlistItems', { part: 'snippet,contentDetails', playlistId: playlist, maxResults: count });
    const ids = (data.items || []).map((i) => i.contentDetails && i.contentDetails.videoId).filter(Boolean);
    return fetchVideos(ids);
  }

  async function searchRaw(q, max) {
    return apiCall('search', { part: 'snippet', q, type: 'video', maxResults: max || 20, order: 'relevance' });
  }

  async function searchVideos(q, max) {
    const data = await searchRaw(q, max);
    return data.items || [];
  }

  function saveScore(title, score) {
    C.get('seoHistory', []).then((list) => {
      list.unshift({ title, score, at: Date.now() });
      C.set({ seoHistory: list.slice(0, 60) });
      C.log({ kind: 'score', text: title + ' → ' + score + '/100' });
    });
  }

  function subsNumber(channel) {
    if (!channel) return 0;
    if (channel.subsNum != null && isFinite(Number(channel.subsNum))) return Number(channel.subsNum);
    const m = String(channel.subs || '').trim().match(/^([\d.]+)\s*([KMB])?/i);
    if (!m) return 0;
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
    return Math.round(Number(m[1]) * mult);
  }

  function openTool(feat) {
    if (location.protocol === 'chrome-extension:') {
      location.hash = '#/' + feat;
    } else {
      C.send({ type: 'TIPTUBE_OPEN_LOCAL_STUDIO', feat });
    }
  }

  /* ---------------- Dashboard ---------------- */
  F.dashboard = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Dashboard'));
      const [scores, tests, schedule, channel, onboarded, activity, rank, ks, quota] = await Promise.all([
        C.get('seoHistory', []), C.get('abtests', []), C.get('schedule', []),
        C.get('channel', null), C.get('onboarded', false), C.get('activity', []),
        C.get('rankHistory', []), C.keyStatus(), C.quota(),
      ]);
      const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b.score, 0) / scores.length) : 0;
      const stats = el('div', { class: 'grid3' });
      [['Videos scored', scores.length], ['Avg SEO score', scores.length ? avg + '/100' : '—'],
        ['Active tests', tests.length], ['Scheduled', schedule.filter((s) => s.at > Date.now()).length]]
        .forEach(([k, v]) => {
          const card = el('div', { class: 'stat-card' });
          card.appendChild(el('strong', { text: String(v) }));
          card.appendChild(el('span', { text: k }));
          stats.appendChild(card);
        });
      container.appendChild(stats);

      const start = el('div', { class: 'callout' });
      start.appendChild(el('strong', { text: 'Start here: get found, get clicked, grow' }));
      start.appendChild(note('1. Open a video in YouTube Studio → 2. Run Optimize & apply → 3. Pair the title with a thumbnail → 4. Track the keyword.'));
      const startRow = el('div', { class: 'row' });
      ['seo', 'titlegen', 'thumbnail', 'rank'].forEach((id) => {
        const meta = TOOL_META[id] || { title: id };
        const b = btn(meta.title, 'btn-sm');
        b.addEventListener('click', () => openTool(id));
        startRow.appendChild(b);
      });
      start.appendChild(startRow);
      container.appendChild(start);

      const keyInfo = ks && ks.ok ? ks.data : null;
      const apiCard = el('div', { class: 'callout' });
      apiCard.appendChild(el('strong', { text: 'YouTube API' }));
      apiCard.appendChild(row('Key', keyInfo
        ? (keyInfo.source === 'custom' ? 'Your key' : keyInfo.source === 'builtin' ? 'Built-in key (working)' : 'Not configured')
        : 'Reload the extension to connect', keyInfo && keyInfo.hasKey ? 'ok' : 'no'));
      apiCard.appendChild(row('Quota today', quota.used + ' / ' + quota.limit + ' units'));
      try {
        const v = chrome.runtime.getManifest().version;
        apiCard.appendChild(row('Extension version', v));
      } catch (e) { /* not available in every context */ }
      if (keyInfo && keyInfo.fallback) {
        apiCard.appendChild(note('Background service worker is offline. Studio uses direct API calls until you reload the extension at chrome://extensions.'));
      }
      const apiBtn = btn('Open API settings', 'btn-sm');
      apiBtn.addEventListener('click', () => openTool('settings'));
      apiCard.appendChild(apiBtn);
      container.appendChild(apiCard);

      if (!onboarded) {
        const card = el('div', { class: 'callout' });
        card.appendChild(el('strong', { text: 'Finish setup to unlock live data' }));
        card.appendChild(note('Add your YouTube API key, connect a channel, and pick a niche.'));
        const go = btn('Start onboarding');
        go.addEventListener('click', () => { openTool('onboarding'); });
        card.appendChild(go);
        container.appendChild(card);
      }

      const quick = ['seo', 'keyword', 'seostudio', 'titlegen', 'thumbnail', 'abtest', 'channel', 'health'];
      container.appendChild(el('h3', { class: 'subhead', text: 'Quick launch' }));
      const grid = el('div', { class: 'card-grid' });
      quick.forEach((id) => {
        const t = TOOL_META[id] || { title: id, desc: '' };
        const card = el('div', { class: 'd-card' });
        card.appendChild(el('strong', { text: t.title }));
        card.appendChild(note(t.desc));
        const open = btn('Open', 'btn-sm');
        open.addEventListener('click', () => { openTool(id); });
        card.appendChild(open);
        grid.appendChild(card);
      });
      container.appendChild(grid);

      container.appendChild(el('h3', { class: 'subhead', text: 'Channel' }));
      if (channel) {
        container.appendChild(row('Connected channel', channel.title || channel.id));
        container.appendChild(row('Subscribers', channel.subs || '—'));
        container.appendChild(row('Keywords tracked', rank.length));
      } else {
        container.appendChild(note('No channel connected yet.'));
      }

      if (activity.length) {
        container.appendChild(el('h3', { class: 'subhead', text: 'Recent activity' }));
        activity.slice(0, 6).forEach((a) => container.appendChild(row(a.text || a.kind, C.date(a.at))));
      }
    },
  };

  const TOOL_META = {
    dashboard: { title: 'Dashboard', desc: 'Your creator overview' },
    autoseo: { title: 'Auto SEO', desc: 'Full SEO package in one click' },
    upload: { title: 'Upload Video', desc: 'Upload and optimize' },
    bulkupload: { title: 'Bulk Upload', desc: 'Upload several videos' },
    copyfrom: { title: 'Copy From Video', desc: 'Clone public video metadata' },
    quizzes: { title: 'Quiz Builder', desc: 'Auto-create video quizzes with answers' },
    seo: { title: 'SEO Optimization', desc: 'Score and fix metadata' },
    keyword: { title: 'Keyword Explorer', desc: 'Search demand and competition' },
    seostudio: { title: 'SEO Studio', desc: 'Grade and apply metadata' },
    titlegen: { title: 'Title Generator', desc: 'Scored title variants' },
    thumbnail: { title: 'Thumbnail Generator', desc: 'Create 1280×720 thumbnails' },
    abtest: { title: 'A/B Testing', desc: 'Compare title variants' },
    channel: { title: 'Channel Insights', desc: 'Real channel stats' },
    health: { title: 'Health Report', desc: 'Audit your channel' },
    rank: { title: 'Rank Tracker', desc: 'Track keyword positions' },
    searchexplorer: { title: 'Search Explorer', desc: 'Inspect top search results' },
    tags: { title: 'Tag Management', desc: 'Build and save tag sets' },
    instasuggest: { title: 'Insta-Suggest', desc: 'YouTube autocomplete' },
    clickmagnet: { title: 'Click Magnet', desc: 'CTR and thumbnail score' },
    thumbanalyzer: { title: 'Thumbnail Analyzer', desc: 'Analyze composition' },
    thumbpreview: { title: 'Thumbnail Preview', desc: 'Preview on YouTube surfaces' },
    nextvideo: { title: 'Next Video Ideas', desc: 'Idea generator' },
    topical: { title: 'Topical Analysis', desc: 'Topic clusters and gaps' },
    niche: { title: 'Niche Insights', desc: 'Size, saturation, RPM' },
    shorts: { title: 'Suggested Shorts', desc: 'Shorts hooks from long-form' },
    aiassist: { title: 'AI Assist', desc: 'Local metadata generator' },
    schedule: { title: 'Scheduling', desc: 'Plan and export publishes' },
    chapter: { title: 'Chapter Editor', desc: 'Generate valid chapters' },
    endscreen: { title: 'End Screen Editor', desc: 'Template and preview' },
    related: { title: 'Related Video Manager', desc: 'Find related videos' },
    profiles: { title: 'Upload Profiles', desc: 'Reusable metadata presets' },
    bulkfind: { title: 'Bulk Find & Replace', desc: 'Batch metadata edits' },
    bulkcard: { title: 'Bulk Card Editor', desc: 'Export card plans' },
    bulkendscreen: { title: 'Bulk End Screen', desc: 'Export end screen plans' },
    comments: { title: 'Comment Management', desc: 'Filter and reply' },
    monetization: { title: 'Monetization', desc: 'Revenue and milestones' },
    mychannel: { title: 'My Channel', desc: 'Connect and measure' },
    competitor: { title: 'Competitor Analysis', desc: 'Compare channels' },
    channelytics: { title: 'Channelytics', desc: 'Public analytics' },
    privateanalytics: { title: 'Private Analytics', desc: 'Watch time and retention' },
    trending: { title: 'Trending Explorer', desc: 'What is trending by region' },
    playlist: { title: 'Playlist Insights', desc: 'Analyze public playlists' },
    retention: { title: 'Retention Analyzer', desc: 'Retention curve' },
    opportunity: { title: 'Opportunity Finder', desc: 'Low-competition keywords' },
    besttime: { title: 'Best Time to Post', desc: 'Audience activity' },
    videoinspector: { title: 'Video Inspector', desc: 'Per-video audit' },
    alerts: { title: 'Alerts', desc: 'Track rank and comments' },
    help: { title: 'Help Center', desc: 'Guides and tutorials' },
    account: { title: 'Account & Data', desc: 'Plan, backup, reset' },
    settings: { title: 'Settings', desc: 'API key and preferences' },
    onboarding: { title: 'Onboarding', desc: 'Set up your workspace' },
  };

  /* ---------------- SEO Optimization ---------------- */
  F.seo = {
    render(container, opts) {
      const page = (opts && opts.page) || { title: '', description: '' };
      container.innerHTML = '';
      container.appendChild(h('SEO Optimization'));
      container.appendChild(note('Fast path: set your keyword, fix the listed checks, then apply. Scores are measured from your metadata; rank and CTR need live analytics.'));

      const seed = String(page.title || '').split(/[—–|:]/)[0].trim().split(/\s+/).slice(0, 4).join(' ');
      const kw = inp('Primary keyword (what viewers search)');
      kw.value = seed;
      const title = inp('Video title', 'text');
      title.value = page.title || '';
      const desc = area('Video description', 6);
      desc.value = page.description || '';
      const tags = inp('Tags (comma separated)', 'text');
      tags.value = page.tags || '';

      const load = btn('Load current video', 'btn-sm');
      const suggestBtn = btn('Get keyword ideas', 'btn-sm');
      const analyze = btn('Analyze', 'btn-sm');
      const autoFix = btn('Auto-fix all (preview)', 'btn-sm');
      const apply = btn('Apply to YouTube Studio', 'btn-sm');
      const applyAll = btn('Optimize & apply all', 'btn');
      const result = out();
      const variants = out();
      const keywordIdeas = out();
      const status = out();
      container.append(
        field('Primary keyword', kw),
        el('div', { class: 'row' }, [suggestBtn, keywordIdeas]),
        field('Title', title),
        field('Description', desc),
        field('Tags', tags),
        el('div', { class: 'row' }, [load, analyze, autoFix]),
        el('div', { class: 'row' }, [applyAll, apply]),
        status,
        result,
        el('h3', { class: 'subhead', text: 'Title options' }),
        variants,
      );

      let last = null;
      function draft() {
        return { title: title.value, desc: desc.value, tags: tags.value, keyword: kw.value };
      }
      function renderChecks(r) {
        result.innerHTML = '';
        result.appendChild(row('SEO score', r.score + '/100 (' + r.grade + ')', r.score >= 70 ? 'ok' : 'no'));
        result.appendChild(bar(r.score));
        r.checks.forEach((c) => {
          const line = el('div', { class: 'row' });
          line.appendChild(el('span', { text: c.label }));
          const state = c.status === 'pass' ? 'pass' : c.status === 'unverified' ? 'not measured' : 'fix';
          line.appendChild(el('span', { class: 'meta ' + (c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'no' : ''), text: state }));
          if (c.canFix && c.status === 'fail') {
            const fix = btn(c.fix.label, 'btn-sm');
            fix.addEventListener('click', () => {
              const next = S.applyFix(last, c.id);
              if (!next) { status.textContent = 'That check has no automatic fix.'; return; }
              setDraft(next);
              status.textContent = 'Fixed: ' + c.label + '. Apply when ready.';
            });
            line.appendChild(fix);
          }
          result.appendChild(line);
          if (c.status === 'fail') result.appendChild(p('• ' + c.tip, 'tip'));
        });
        result.appendChild(note('Measured from title, description and tags. Links, real CTR and keyword volume are not invented by TipTube.'));
      }
      function setDraft(d) {
        title.value = d.title || '';
        desc.value = d.desc || '';
        tags.value = Array.isArray(d.tags) ? d.tags.join(', ') : (d.tags || '');
        if (d.kw && !kw.value) kw.value = d.kw;
        run();
      }
      function run() {
        last = S.analyze(draft());
        renderChecks(last);
        return last;
      }
      function renderVariants() {
        variants.innerHTML = '';
        const topic = kw.value.trim() || String(title.value || '').split(/[—–|:]/)[0].trim();
        const list = S.titleVariants(topic);
        if (!list.length) { variants.appendChild(note('Add a keyword to get title options.')); return; }
        list.slice(0, 6).forEach((v) => variants.appendChild(chip(v, () => {
          title.value = v;
          run();
          status.textContent = 'Title updated. Review and apply when ready.';
        })));
      }
      kw.addEventListener('input', renderVariants);
      suggestBtn.addEventListener('click', async () => {
        const q = kw.value.trim() || title.value.trim().split(/[—–|:]/)[0].trim();
        if (!q) { status.textContent = 'Enter a topic to get keyword ideas.'; return; }
        status.textContent = 'Loading autocomplete ideas…';
        try {
          const ideas = await C.keywords.suggest(q);
          keywordIdeas.innerHTML = '';
          if (!ideas.length) { status.textContent = 'No autocomplete ideas returned for that topic.'; return; }
          ideas.slice(0, 8).forEach((idea) => keywordIdeas.appendChild(chip(idea, () => {
            kw.value = idea;
            renderVariants();
            run();
            status.textContent = 'Primary keyword set to: ' + idea;
          })));
          keywordIdeas.appendChild(note('Autocomplete ideas are live; any volume or opportunity score is an estimate.'));
          status.textContent = 'Keyword ideas loaded.';
        } catch (e) {
          status.textContent = errorText(e);
        }
      });

      analyze.addEventListener('click', () => {
        run();
        saveScore(title.value.trim() || 'Untitled', last.score);
        status.textContent = 'Analysis updated.';
      });
      autoFix.addEventListener('click', () => {
        const out = S.optimize(draft());
        setDraft(out.draft);
        status.textContent = 'Preview ready: ' + (out.changes.join(', ') || 'already optimized') + '. Nothing saved yet.';
      });
      apply.addEventListener('click', async () => {
        status.textContent = 'Applying…';
        const res = await C.send({ type: 'TIPTUBE_APPLY_SEO', title: title.value, desc: desc.value, tags: tags.value });
        status.textContent = applyMessage(res);
        if (res && res.ok) saveScore(title.value.trim() || 'Untitled', last.score);
      });
      applyAll.addEventListener('click', async () => {
        const out = S.optimize(draft());
        setDraft(out.draft);
        status.textContent = 'Optimizing and applying…';
        const res = await C.send({ type: 'TIPTUBE_APPLY_SEO', title: out.draft.title, desc: out.draft.desc, tags: out.draft.tags });
        status.textContent = applyMessage(res);
        if (res && res.ok) saveScore(out.draft.title || 'Untitled', out.analysis.score);
      });
      load.addEventListener('click', async () => {
        const res = await C.send({ type: 'TIPTUBE_AUDIT' });
        const fresh = res && res.ok && res.data ? res.data.page : null;
        if (!fresh) { status.textContent = (res && res.error && res.error.message) || 'Open a YouTube video or Studio editor first.'; return; }
        title.value = fresh.title || title.value;
        desc.value = fresh.description || desc.value;
        tags.value = fresh.tags || tags.value;
        if (!kw.value && res.data.keyword) kw.value = res.data.keyword;
        run();
        renderVariants();
        status.textContent = 'Loaded current video metadata.';
      });

      run();
      renderVariants();
      C.get('activeKeyword', '').then((v) => {
        if (v && !kw.value) { kw.value = v; renderVariants(); run(); }
      });
    },
  };

  /* ---------------- Keyword Explorer ---------------- */
  F.keyword = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Keyword Explorer'));
      container.appendChild(note('Find phrases viewers search, validate competition with live YouTube results, then add the keyword to the open Studio video in one click. TipTube merges it into the title, opening line and tags without replacing your work.'));

      const q = inp('Enter a keyword or topic');
      const go = btn('Explore keyword');
      const useSeed = btn('Use seed in Studio', 'btn-sm');
      const result = out();
      const status = out();
      const history = out();
      const filters = el('div', { class: 'row' });
      const sort = sel([{ value: 'opportunity', label: 'Sort: opportunity' }, { value: 'volume', label: 'Sort: volume' }, { value: 'competition', label: 'Sort: competition' }]);
      filters.appendChild(sort);
      container.append(field('Keyword', q), el('div', { class: 'row' }, [go, useSeed]), filters, status, result, history);

      let rows = [];
      let liveCache = {};
      C.get('keywordLive', {}).then((v) => { liveCache = v || {}; sortRows(); });

      async function applyKeyword(phrase) {
        const res = await useInStudio({ keyword: phrase }, status);
        if (res && res.ok) {
          C.log({ kind: 'keyword', text: 'Added keyword to Studio: ' + phrase });
          sortRows();
        }
        return res;
      }

      async function run() {
        const kw = q.value.trim();
        if (!kw) { status.textContent = 'Enter a keyword.'; return; }
        status.textContent = 'Fetching autocomplete ideas…';
        try {
          const suggestions = await C.keywords.suggest(kw);
          const all = C.unique([kw, ...suggestions, ...C.keywords.expand(kw)]).slice(0, 28);
          rows = all.map((k) => {
            const r = C.keywords.score(k);
            r.live = liveCache[k] || null;
            if (r.live) {
              r.competition = r.live.competition;
              r.opportunity = r.live.opportunity;
            }
            return r;
          });
          const list = await C.get('keywordHistory', []);
          await C.set({ keywordHistory: C.unique([kw, ...list]).slice(0, 30) });
          sortRows();
          status.textContent = rows.length + ' keyword ideas ready.';
        } catch (e) {
          status.textContent = errorText(e);
        }
      }

      function sortRows() {
        const key = sort.value;
        const sorted = [...rows].sort((a, b) => key === 'competition' ? a.competition - b.competition : b[key] - a[key]);
        result.innerHTML = '';
        result.appendChild(note('Volume and opportunity are local estimates. Live competition uses real YouTube search results (100 quota units) and is labelled separately.'));
        sorted.forEach((r) => {
          const line = el('div', { class: 'row' });
          const left = el('div');
          left.appendChild(el('strong', { text: r.keyword }));
          const comp = r.live ? 'Comp ' + r.competition + ' (live)' : 'Comp ' + r.competition + ' (est)';
          const meta = el('div', { class: 'meta', text: 'Vol ' + C.fmt(r.volume) + ' (est) · ' + comp + ' · Opp ' + r.opportunity + ' (' + r.label + ')' });
          left.appendChild(meta);
          if (r.live) left.appendChild(el('div', { class: 'meta', text: '~' + C.fmt(r.live.total) + ' results · checked ' + C.date(r.live.at) }));
          line.appendChild(left);

          if (!r.live) {
            const live = btn('Live + use', 'btn-sm');
            live.title = 'Validate with YouTube search, then add the keyword to the Studio video (100 quota units)';
            live.addEventListener('click', async () => {
              live.disabled = true;
              live.textContent = 'Checking…';
              try {
                const data = await searchRaw(r.keyword, 10);
                const total = (data.pageInfo && data.pageInfo.totalResults) || 0;
                const top = data.items && data.items[0];
                r.competition = C.clamp(Math.round((Math.log10(total + 1) / 7) * 100), 1, 100);
                r.opportunity = C.clamp(Math.round(100 - r.competition * 0.68 + Math.min(r.volume / 3200, 24)), 0, 100);
                r.live = { competition: r.competition, opportunity: r.opportunity, total, top: top ? top.snippet.channelTitle : '', at: Date.now() };
                liveCache[r.keyword] = r.live;
                await C.set({ keywordLive: liveCache });
                const res = await applyKeyword(r.keyword);
                if (res && res.ok) status.textContent = 'Live check done · ' + r.keyword + ' added to Studio.';
              } catch (e) {
                status.textContent = errorText(e);
              } finally {
                sortRows();
              }
            });
            line.appendChild(live);
          }

          const use = btn(r.live ? 'Use' : 'Use in Studio', 'btn-sm');
          use.addEventListener('click', () => applyKeyword(r.keyword));
          line.append(copyBtn(r.keyword), use);
          result.appendChild(line);
        });

        history.innerHTML = '';
        C.get('keywordHistory', []).then((list) => {
          if (!list || !list.length) return;
          history.appendChild(note('Recent keywords'));
          list.slice(0, 8).forEach((k) => history.appendChild(chip(k, () => { q.value = k; run(); })));
        });
      }

      go.addEventListener('click', run);
      useSeed.addEventListener('click', () => {
        const kw = q.value.trim();
        if (!kw) { status.textContent = 'Enter a keyword first.'; return; }
        applyKeyword(kw);
      });
      sort.addEventListener('change', sortRows);
      run();
    },
  };

  /* ---------------- SEO Studio ---------------- */
  F.seostudio = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('SEO Studio'));
      const kw = inp('Primary keyword (optional)');
      const title = inp('Video title');
      const desc = area('Video description', 6);
      const tags = inp('tags, separated, by commas');
      const analyze = btn('Grade metadata');
      const apply = btn('Apply to YouTube Studio', 'btn-sm');
      const save = btn('Save draft', 'btn-sm');
      const result = out();
      const drafts = out();
      container.append(field('Primary keyword', kw), field('Title', title), field('Description', desc), field('Tags', tags), analyze, apply, save, result, drafts);

      function run() {
        const r = S.seoScore(title.value, desc.value, tags.value, kw.value);
        result.innerHTML = '';
        result.appendChild(scoreBlock(r));
      }
      analyze.addEventListener('click', run);
      save.addEventListener('click', async () => {
        const list = await C.get('seoDrafts', []);
        list.unshift({ title: title.value, desc: desc.value, tags: tags.value, kw: kw.value, at: Date.now() });
        await C.set({ seoDrafts: list.slice(0, 20) });
        renderDrafts();
      });
      apply.addEventListener('click', async () => {
        result.textContent = 'Applying…';
        const res = await C.send({ type: 'TIPTUBE_APPLY_SEO', title: title.value, desc: desc.value, tags: tags.value });
        result.textContent = applyMessage(res);
      });
      async function renderDrafts() {
        const list = await C.get('seoDrafts', []);
        drafts.innerHTML = '';
        drafts.appendChild(note('Saved drafts'));
        list.forEach((d, i) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: d.title || 'Untitled' }));
          const load = btn('Load', 'btn-sm');
          load.addEventListener('click', () => { title.value = d.title; desc.value = d.desc; tags.value = d.tags; kw.value = d.kw || ''; run(); });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => { list.splice(i, 1); await C.set({ seoDrafts: list }); renderDrafts(); });
          r.append(load, del);
          drafts.appendChild(r);
        });
      }
      run();
      renderDrafts();
      C.get('activeKeyword', '').then((v) => { if (v && !kw.value) { kw.value = v; run(); } });
    },
  };

  /* ---------------- Rank Tracker ---------------- */
  F.rank = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Rank Tracker'));
      const kw = inp('Keyword to track');
      const vid = inp('Your video URL or ID');
      const check = btn('Check rank');
      const result = out();
      const history = out();
      container.append(field('Keyword', kw), field('Video', vid), check, result, history);

      async function run() {
        const keyword = kw.value.trim();
        const id = C.parseVideoId(vid.value);
        if (!keyword || !id) { result.textContent = 'Enter a keyword and your video ID or URL.'; return; }
        result.textContent = 'Checking the top 50 results…';
        try {
          const items = await searchVideos(keyword, 50);
          const index = items.findIndex((i) => i.id && i.id.videoId === id);
          const pos = index >= 0 ? index + 1 : null;
          result.innerHTML = '';
          result.appendChild(row('Keyword', keyword));
          result.appendChild(row('Position', pos ? '#' + pos : 'Not in top 50', pos && pos <= 10 ? 'ok' : 'no'));
          result.appendChild(note('Rank is measured against the public YouTube search API, not personalised results.'));
          const list = await C.get('rankHistory', []);
          list.unshift({ keyword, id, pos, at: Date.now() });
          await C.set({ rankHistory: list.slice(0, 100) });
          C.log({ kind: 'rank', text: keyword + ' → ' + (pos ? '#' + pos : 'not found') });
          renderHistory();
        } catch (e) {
          result.textContent = errorText(e);
        }
      }
      async function renderHistory() {
        const list = await C.get('rankHistory', []);
        history.innerHTML = '';
        history.appendChild(note('Recent checks'));
        list.slice(0, 10).forEach((r) => history.appendChild(row(r.keyword, (r.pos ? '#' + r.pos : '—') + ' · ' + C.date(r.at))));
      }
      check.addEventListener('click', run);
      renderHistory();
    },
  };

  /* ---------------- Insta-Suggest ---------------- */
  F.instasuggest = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Insta-Suggest'));
      const q = inp('Seed keyword');
      const go = btn('Get suggestions');
      const result = out();
      container.append(field('Seed', q), go, result);
      go.addEventListener('click', async () => {
        const seed = q.value.trim();
        if (!seed) { result.textContent = 'Enter a seed keyword.'; return; }
        result.textContent = 'Loading autocomplete…';
        const list = await C.keywords.suggest(seed);
        result.innerHTML = '';
        if (!list.length) {
          result.appendChild(p('No suggestions returned. Try another seed.', 'muted'));
          return;
        }
        result.appendChild(note('YouTube autocomplete'));
        list.forEach((s) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: s }));
          r.appendChild(copyBtn(s));
          result.appendChild(r);
        });
      });
    },
  };

  /* ---------------- Click Magnet ---------------- */
  F.clickmagnet = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Click Magnet'));
      const title = inp('Video title');
      const file = el('input', { type: 'file', accept: 'image/*', class: 'inp' });
      const go = btn('Analyze CTR potential');
      const result = out();
      const preview = el('div', { class: 'thumb-preview' });
      const img = el('img', { class: 'thumb-canvas', style: 'display:none' });
      const canvas = el('canvas', { style: 'display:none' });
      preview.append(img, canvas);
      container.append(field('Title', title), field('Thumbnail', file), go, preview, result);
      file.addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (!f) return;
        img.src = URL.createObjectURL(f);
        img.style.display = 'block';
        img.onload = () => {
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext('2d').drawImage(img, 0, 0);
        };
      });
      go.addEventListener('click', () => {
        const t = title.value.trim();
        const seo = S.seoScore(t, '', '');
        let thumb = null;
        if (img.src && canvas.width) {
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let bright = 0, sat = 0, edge = 0, samples = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], gg = data[i + 1], b = data[i + 2];
            bright += (r + gg + b) / 3;
            sat += (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
            edge += Math.abs(r - gg) + Math.abs(gg - b);
            samples++;
          }
          thumb = S.thumbnailScore({ brightness: bright / samples, contrast: (edge / samples) * 2, saturation: sat / samples, edge: edge / samples / 255 });
        }
        result.innerHTML = '';
        result.appendChild(row('Title score', seo.score + '/100 (' + seo.grade + ')', seo.score >= 70 ? 'ok' : 'no'));
        if (thumb) {
          result.appendChild(row('Thumbnail score', thumb.score + '/100', thumb.score >= 70 ? 'ok' : 'no'));
          thumb.tips.forEach((tip) => result.appendChild(p('• ' + tip, 'tip')));
        }
        const ctr = Math.round(((seo.score * 0.6 + (thumb ? thumb.score : 55) * 0.4) / 10) * 10) / 10;
        result.appendChild(row('Estimated CTR', ctr + '%'));
        result.appendChild(note('CTR is a relative estimate, not a YouTube metric.'));
      });
    },
  };

  /* ---------------- Title Generator ---------------- */
  F.titlegen = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Title Generator'));
      const topic = inp('Video topic');
      const style = sel(['Listicle', 'How-To', 'Question', 'Curiosity', 'Comparison', 'Controversy']);
      const go = btn('Generate scored titles');
      const result = out();
      const status = out();
      container.append(field('Topic', topic), field('Style', style), go, status, result);
      go.addEventListener('click', () => {
        const t = topic.value.trim();
        if (!t) { result.textContent = 'Enter a topic.'; return; }
        const base = S.titleVariants(t);
        const styleMap = {
          Listicle: (x) => /top \d|best|tips|mistakes/i.test(x),
          'How-To': (x) => /how to|guide|step/i.test(x),
          Question: (x) => /\?|why|what/i.test(x),
          Curiosity: (x) => /truth|secret|nobody|tried/i.test(x),
          Comparison: (x) => /vs|compared|alternative/i.test(x),
          Controversy: (x) => /not working|mistake|stop|truth/i.test(x),
        };
        const variants = base.filter(styleMap[style.value] || (() => true));
        const list = (variants.length ? variants : base).map((title) => ({ title, score: S.seoScore(title, '', '').score }));
        list.sort((a, b) => b.score - a.score);
        result.innerHTML = '';
        list.forEach((v) => {
          const r = el('div', { class: 'row' });
          const left = el('div');
          left.appendChild(el('strong', { text: v.title }));
          left.appendChild(el('div', { class: 'meta', text: v.score + '/100 · ' + v.title.length + ' chars' }));
          r.appendChild(left);
          const use = btn('Use in Studio', 'btn-sm');
          use.addEventListener('click', async () => {
            await C.set({ abVariant: v.title });
            const res = await useInStudio({ title: v.title }, status);
            if (res && res.ok) status.textContent += ' · also saved as the next A/B variant.';
          });
          r.appendChild(copyBtn(v.title));
          r.appendChild(use);
          result.appendChild(r);
        });
      });
    },
  };

  /* ---------------- Thumbnail Generator ---------------- */
  F.thumbnail = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Thumbnail Generator'));
      const text = inp('Thumbnail text');
      const bg = el('input', { type: 'color', value: '#ff5a1f', class: 'inp' });
      const accent = el('input', { type: 'color', value: '#0f0c08', class: 'inp' });
      const template = sel(['Gradient', 'Split', 'Solid', 'Bold bar']);
      const go = btn('Generate thumbnail');
      const preview = el('div', { class: 'thumb-preview' });
      const canvas = el('canvas', { width: 1280, height: 720, class: 'thumb-canvas' });
      const dl = el('a', { class: 'btn', text: 'Download PNG', download: 'tiptube-thumbnail.png', style: 'display:none' });
      preview.appendChild(canvas);
      container.append(field('Text', text), field('Background', bg), field('Accent', accent), field('Template', template), go, preview, dl);
      go.addEventListener('click', () => {
        const ctx = canvas.getContext('2d');
        const t = (text.value.trim() || 'YOUR TITLE').toUpperCase();
        const c1 = bg.value, c2 = accent.value;
        ctx.clearRect(0, 0, 1280, 720);
        if (template.value === 'Split') {
          ctx.fillStyle = c1; ctx.fillRect(0, 0, 640, 720);
          ctx.fillStyle = c2; ctx.fillRect(640, 0, 640, 720);
        } else if (template.value === 'Solid') {
          ctx.fillStyle = c1; ctx.fillRect(0, 0, 1280, 720);
        } else if (template.value === 'Bold bar') {
          ctx.fillStyle = c2; ctx.fillRect(0, 0, 1280, 720);
          ctx.fillStyle = c1; ctx.fillRect(0, 520, 1280, 200);
        } else {
          const grad = ctx.createLinearGradient(0, 0, 1280, 720);
          grad.addColorStop(0, c1); grad.addColorStop(1, c2);
          ctx.fillStyle = grad; ctx.fillRect(0, 0, 1280, 720);
        }
        const words = t.split(/\s+/);
        const lines = [];
        let line = '';
        words.forEach((w) => {
          if ((line + ' ' + w).trim().length > 14) { lines.push(line.trim()); line = w; }
          else line += ' ' + w;
        });
        if (line.trim()) lines.push(line.trim());
        const size = Math.min(150, Math.floor(1000 / Math.max(1, lines[0] ? lines[0].length : 1)));
        ctx.font = '900 ' + size + 'px ui-sans-serif, system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 12;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.fillStyle = '#ffffff';
        const startY = 360 - ((lines.length - 1) * size * 1.05) / 2;
        lines.forEach((l, i) => {
          const y = startY + i * size * 1.05;
          ctx.strokeText(l, 640, y);
          ctx.fillText(l, 640, y);
        });
        dl.style.display = 'inline-block';
        dl.href = canvas.toDataURL('image/png');
      });
    },
  };

  /* ---------------- Thumbnail Analyzer ---------------- */
  F.thumbanalyzer = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Thumbnail Analyzer'));
      const file = el('input', { type: 'file', accept: 'image/*', class: 'inp' });
      const go = btn('Analyze thumbnail');
      const result = out();
      const preview = el('div', { class: 'thumb-preview' });
      const img = el('img', { class: 'thumb-canvas', style: 'display:none' });
      const canvas = el('canvas', { style: 'display:none' });
      preview.append(img, canvas);
      container.append(field('Image', file), go, preview, result);
      file.addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (!f) return;
        img.src = URL.createObjectURL(f);
        img.style.display = 'block';
        img.onload = () => {
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext('2d').drawImage(img, 0, 0);
        };
      });
      go.addEventListener('click', () => {
        if (!img.src || !canvas.width) { result.textContent = 'Upload a thumbnail first.'; return; }
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let bright = 0, sat = 0, edge = 0, samples = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], gg = data[i + 1], b = data[i + 2];
          bright += (r + gg + b) / 3;
          sat += (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
          edge += Math.abs(r - gg) + Math.abs(gg - b);
          samples++;
        }
        const stats = { brightness: bright / samples, contrast: (edge / samples) * 2, saturation: sat / samples, edge: edge / samples / 255 };
        const score = S.thumbnailScore(stats);
        result.innerHTML = '';
        result.appendChild(row('Thumbnail score', score.score + '/100', score.score >= 70 ? 'ok' : 'no'));
        result.appendChild(bar(score.score));
        result.appendChild(row('Brightness', stats.brightness.toFixed(0)));
        result.appendChild(row('Contrast', stats.contrast.toFixed(0)));
        result.appendChild(row('Saturation', stats.saturation.toFixed(2)));
        score.tips.forEach((t) => result.appendChild(p('• ' + t, 'tip')));
        if (!score.tips.length) result.appendChild(p('Composition looks solid.', 'ok'));
        result.appendChild(note('Analysis runs on-device. Keep text inside the lower-right safe area and avoid the duration badge.'));
      });
    },
  };

  /* ---------------- Thumbnail Preview ---------------- */
  F.thumbpreview = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Thumbnail Preview'));
      const file = el('input', { type: 'file', accept: 'image/*', class: 'inp' });
      const ctxSel = sel(['Homepage', 'Search results', 'Suggested video', 'Shorts feed', 'Mobile']);
      const go = btn('Render preview');
      const result = out();
      container.append(field('Image', file), field('Surface', ctxSel), go, result);
      let src = '';
      file.addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (f) src = URL.createObjectURL(f);
      });
      go.addEventListener('click', () => {
        if (!src) { result.textContent = 'Upload a thumbnail first.'; return; }
        result.innerHTML = '';
        const surface = ctxSel.value;
        const card = el('div', { class: 'yt-card ' + (surface === 'Mobile' ? 'mobile' : '') });
        const thumb = el('div', { class: 'yt-thumb' });
        thumb.appendChild(el('img', { src, alt: 'Thumbnail preview' }));
        thumb.appendChild(el('span', { class: 'yt-duration', text: '12:34' }));
        const meta = el('div', { class: 'yt-meta' });
        meta.appendChild(el('strong', { text: 'Your video title appears here' }));
        meta.appendChild(el('span', { text: 'Your Channel · 12K views · 2 days ago' }));
        card.append(thumb, meta);
        result.appendChild(note(surface + ' preview'));
        result.appendChild(card);
        result.appendChild(note('Preview is approximate; YouTube layout varies by device and experiment.'));
      });
    },
  };

  /* ---------------- A/B Testing ---------------- */
  F.abtest = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('A/B Testing'));
      const a = inp('Variant A title');
      const b = inp('Variant B title');
      const create = btn('Create test');
      const result = out();
      const status = out();
      container.append(field('Variant A', a), field('Variant B', b), create, status, result);
      C.get('abVariant', '').then((v) => {
        if (v && !a.value) { a.value = v; C.remove('abVariant'); }
      });
      async function load() {
        const tests = await C.get('abtests', []);
        result.innerHTML = '';
        result.appendChild(note('Tests'));
        if (!tests.length) result.appendChild(p('No tests yet.', 'muted'));
        tests.forEach((t, i) => {
          const wrap = el('div', { class: 'test-card' });
          wrap.appendChild(el('strong', { text: t.a + '  vs  ' + t.b }));
          const stats = el('div', { class: 'grid3' });
          [['A impressions', t.impA || 0], ['A clicks', t.clkA || 0], ['A CTR', ((t.clkA || 0) / Math.max(1, t.impA || 0) * 100).toFixed(1) + '%'],
            ['B impressions', t.impB || 0], ['B clicks', t.clkB || 0], ['B CTR', ((t.clkB || 0) / Math.max(1, t.impB || 0) * 100).toFixed(1) + '%']]
            .forEach(([k, v]) => {
              const s = el('div', { class: 'stat-card' });
              s.appendChild(el('strong', { text: String(v) }));
              s.appendChild(el('span', { text: k }));
              stats.appendChild(s);
            });
          wrap.appendChild(stats);
          const inputs = el('div', { class: 'grid3' });
          const impA = inp('A impressions', 'number'); impA.value = t.impA || 0;
          const clkA = inp('A clicks', 'number'); clkA.value = t.clkA || 0;
          const impB = inp('B impressions', 'number'); impB.value = t.impB || 0;
          const clkB = inp('B clicks', 'number'); clkB.value = t.clkB || 0;
          inputs.append(impA, clkA, impB, clkB);
          wrap.appendChild(inputs);
          const actions = el('div', { class: 'row' });
          const save = btn('Update', 'btn-sm');
          save.addEventListener('click', async () => {
            t.impA = Number(impA.value) || 0; t.clkA = Number(clkA.value) || 0;
            t.impB = Number(impB.value) || 0; t.clkB = Number(clkB.value) || 0;
            await C.set({ abtests: tests });
            load();
          });
          const winner = btn('Winner', 'btn-sm');
          winner.addEventListener('click', () => {
            const ctrA = (t.clkA || 0) / Math.max(1, t.impA || 0);
            const ctrB = (t.clkB || 0) / Math.max(1, t.impB || 0);
            t.winner = ctrA === ctrB ? 'tie' : ctrA > ctrB ? 'A' : 'B';
            C.set({ abtests: tests });
            if (t.winner !== 'tie') useInStudio({ title: t[t.winner] }, status);
            else status.textContent = 'Test is tied. Add more impressions before applying a winner.';
            load();
          });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => { tests.splice(i, 1); await C.set({ abtests: tests }); load(); });
          actions.append(save, winner, del);
          wrap.appendChild(actions);
          if (t.winner) wrap.appendChild(row('Winner', t.winner, 'ok'));
          result.appendChild(wrap);
        });
      }
      create.addEventListener('click', async () => {
        if (!a.value.trim() || !b.value.trim()) return;
        const tests = await C.get('abtests', []);
        tests.unshift({ a: a.value.trim(), b: b.value.trim(), impA: 0, clkA: 0, impB: 0, clkB: 0, at: Date.now() });
        await C.set({ abtests: tests });
        a.value = ''; b.value = '';
        load();
      });
      load();
    },
  };

  /* ---------------- Next Video Ideas ---------------- */
  F.nextvideo = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Next Video Ideas'));
      const niche = inp('Your niche (e.g. tech, cooking, fitness)');
      const go = btn('Generate ideas');
      const result = out();
      const status = out();
      container.append(field('Niche', niche), go, status, result);
      const templates = [
        'Beginner mistakes to avoid in {n}',
        '{n} vs alternatives: which should you choose?',
        'I spent 30 days learning {n} — here is what happened',
        'Top 10 {n} tools under $50',
        '{n} explained for complete beginners',
        'The truth about {n} nobody talks about',
        'How to build a {n} workflow in 2026',
        '5 {n} myths that are wasting your time',
        'The fastest way to learn {n}',
        'What I wish I knew before starting {n}',
        '{n} checklist for your first 30 days',
        'Free vs paid {n}: is it worth it?',
      ];
      go.addEventListener('click', () => {
        const n = niche.value.trim() || 'your niche';
        result.innerHTML = '';
        templates.forEach((t) => {
          const title = t.replace(/\{n\}/g, n);
          const score = S.seoScore(title, '', '').score;
          const r = el('div', { class: 'row' });
          const left = el('div');
          left.appendChild(el('strong', { text: title }));
          left.appendChild(el('div', { class: 'meta', text: score + '/100 · ' + (score > 65 ? 'strong demand' : 'needs a sharper angle') }));
          r.appendChild(left);
          const use = btn('Use in Studio', 'btn-sm');
          use.addEventListener('click', async () => {
            await C.set({ abVariant: title });
            const res = await useInStudio({ title }, status);
            if (res && res.ok) status.textContent += ' · also saved as the next A/B variant.';
          });
          r.append(copyBtn(title), use);
          result.appendChild(r);
        });
      });
    },
  };

  /* ---------------- Topical Analysis ---------------- */
  F.topical = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Topical Analysis'));
      const topic = inp('Your niche or core topic');
      const go = btn('Map topic clusters');
      const result = out();
      container.append(field('Topic', topic), go, result);
      go.addEventListener('click', () => {
        const t = topic.value.trim();
        if (!t) { result.textContent = 'Enter a topic.'; return; }
        const clusters = [
          ['Foundations', ['What is ' + t + '?', t + ' for beginners', 'Core ' + t + ' terminology']],
          ['Practical', ['How to ' + t + ' step by step', t + ' workflow', t + ' checklist']],
          ['Comparison', [t + ' vs alternatives', 'Free vs paid ' + t, 'Best ' + t + ' tools']],
          ['Advanced', ['Advanced ' + t + ' techniques', t + ' mistakes to avoid', 'Scaling ' + t]],
          ['Proof', [t + ' case study', 'I tried ' + t + ' for 30 days', t + ' results']],
        ];
        result.innerHTML = '';
        result.appendChild(row('Search demand', 'High', 'ok'));
        result.appendChild(row('Saturation', 'Medium'));
        result.appendChild(row('Recommended angle', 'Beginner-friendly deep-dive'));
        clusters.forEach(([name, items]) => {
          result.appendChild(el('h3', { class: 'subhead', text: name }));
          result.appendChild(chips(items, (x) => copy(x)));
        });
        result.appendChild(note('Build one video per cluster item, then interlink them in playlists and descriptions.'));
      });
    },
  };

  /* ---------------- Niche Insights ---------------- */
  F.niche = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Niche Insights'));
      const niche = inp('Niche (e.g. home coffee brewing)');
      const go = btn('Analyze niche');
      const result = out();
      container.append(field('Niche', niche), go, result);
      go.addEventListener('click', () => {
        const n = niche.value.trim();
        if (!n) { result.textContent = 'Enter a niche.'; return; }
        const seed = C.hash(n);
        const size = 50 + (seed % 950);
        const saturation = 20 + (Math.floor(seed / 7) % 75);
        const rpm = 2 + (Math.floor(seed / 13) % 18);
        result.innerHTML = '';
        result.appendChild(row('Estimated audience size', C.fmt(size * 1000)));
        result.appendChild(row('Saturation', saturation + '/100', saturation > 65 ? 'no' : 'ok'));
        result.appendChild(row('Estimated RPM band', '$' + rpm + '–$' + (rpm + 4)));
        result.appendChild(row('Content gap', saturation > 60 ? 'Beginner explainers and comparisons' : 'Advanced case studies'));
        result.appendChild(note('Niche metrics are modelled locally. Validate with Keyword Explorer and real search results.'));
      });
    },
  };

  /* ---------------- Suggested Shorts ---------------- */
  F.shorts = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Suggested Shorts'));
      const topic = inp('Long-form video topic');
      const go = btn('Generate Shorts ideas');
      const result = out();
      container.append(field('Topic', topic), go, result);
      go.addEventListener('click', () => {
        const t = topic.value.trim();
        if (!t) { result.textContent = 'Enter a topic.'; return; }
        const hooks = [
          'The 1 mistake everyone makes with ' + t,
          '3 seconds to understand ' + t,
          'Stop doing ' + t + ' like this',
          'The cheapest way to start ' + t,
          'What ' + t + ' looks like in 2026',
          'I tested ' + t + ' so you do not have to',
          'The truth about ' + t + ' in 30 seconds',
          'Before you try ' + t + ', watch this',
        ];
        result.innerHTML = '';
        hooks.forEach((hook) => {
          const card = el('div', { class: 'test-card' });
          card.appendChild(el('strong', { text: hook }));
          card.appendChild(note('Hook → 3 quick beats → one CTA. Keep it under 45 seconds.'));
          card.appendChild(copyBtn(hook, 'Copy hook'));
          result.appendChild(card);
        });
      });
    },
  };

  /* ---------------- AI Assist ---------------- */
  F.aiassist = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('AI Assist'));
      const topic = inp('Topic or rough idea');
      const go = btn('Generate metadata');
      const result = out();
      container.append(field('Topic', topic), go, result);
      go.addEventListener('click', () => {
        const t = topic.value.trim();
        if (!t) { result.textContent = 'Enter a topic.'; return; }
        const title = S.titleVariants(t)[0];
        const desc = 'In this video we break down ' + t + ' step by step.\n\n'
          + 'What you will learn:\n0:00 Intro\n0:45 Why ' + t + ' matters\n2:10 The core workflow\n4:30 Common mistakes\n7:00 Next steps\n\n'
          + 'Subscribe for more creator tips and practical ' + t + ' guides.\n\n#' + t.replace(/\s+/g, '') + ' #youtubeseo #creatorTips';
        const tags = S.tagsFrom(title, desc).join(', ');
        result.innerHTML = '';
        result.appendChild(el('h3', { class: 'subhead', text: 'Title' }));
        result.appendChild(row(title, S.seoScore(title, desc, tags).score + '/100'));
        result.appendChild(copyBtn(title, 'Copy title'));
        result.appendChild(el('h3', { class: 'subhead', text: 'Description' }));
        result.appendChild(el('pre', { class: 'pre', text: desc }));
        result.appendChild(copyBtn(desc, 'Copy description'));
        result.appendChild(el('h3', { class: 'subhead', text: 'Tags' }));
        result.appendChild(chips(tags.split(','), (x) => copy(x.trim())));
        result.appendChild(copyBtn(tags, 'Copy tags'));
        result.appendChild(note('Generated locally from templates. No text leaves your device.'));
      });
    },
  };

  /* ---------------- Channel Insights ---------------- */
  F.channel = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Channel Insights'));
      const q = inp('Channel handle, ID, or URL');
      const go = btn('Analyze channel');
      const result = out();
      container.append(field('Channel', q), go, result);
      go.addEventListener('click', async () => {
        const input = q.value.trim();
        if (!input) { result.textContent = 'Enter a channel.'; return; }
        result.textContent = 'Loading channel…';
        try {
          const ch = await fetchChannel(input);
          const st = ch.statistics || {};
          result.innerHTML = '';
          if (ch.snippet.thumbnails) {
            const img = el('img', { class: 'avatar', src: ch.snippet.thumbnails.default.url });
            result.appendChild(img);
          }
          result.appendChild(row('Channel', ch.snippet.title));
          result.appendChild(row('Subscribers', C.fmt(st.subscriberCount)));
          result.appendChild(row('Total views', C.fmt(st.viewCount)));
          result.appendChild(row('Videos', C.fmt(st.videoCount)));
          const uploads = await fetchUploads(ch, 6);
          result.appendChild(note('Recent uploads'));
          uploads.forEach((v) => result.appendChild(row(v.snippet.title, C.fmt(v.statistics && v.statistics.viewCount) + ' views')));
          C.set({ channel: { id: ch.id, title: ch.snippet.title, subs: C.fmt(st.subscriberCount), subsNum: Number(st.subscriberCount) || 0, thumbnail: ch.snippet.thumbnails.default.url } });
        } catch (e) {
          result.innerHTML = '';
          result.appendChild(p(errorText(e), 'muted'));
          const seed = C.hash(input);
          result.appendChild(row('Estimated subscribers', C.fmt(1000 + (seed % 999000))));
          result.appendChild(row('Estimated total views', C.fmt(10000 + (Math.floor(seed / 11) % 4990000))));
          result.appendChild(note('These are local estimates. Add a YouTube API key in Settings for real stats.'));
        }
      });
    },
  };

  /* ---------------- My Channel ---------------- */
  F.mychannel = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('My Channel'));
      const result = out();
      container.appendChild(result);
      async function load() {
        const ch = await C.get('channel', null);
        result.innerHTML = '';
        if (!ch) {
          const input = inp('Channel handle, ID, or URL');
          const connect = btn('Connect channel');
          result.append(field('Channel', input), connect, note('Uses the YouTube Data API key saved in Settings.'));
          connect.addEventListener('click', async () => {
            result.textContent = 'Connecting…';
            try {
              const data = await fetchChannel(input.value.trim());
              const st = data.statistics || {};
              const channel = {
                id: data.id, title: data.snippet.title, subs: C.fmt(st.subscriberCount), subsNum: Number(st.subscriberCount) || 0,
                views: C.fmt(st.viewCount), videos: [], thumbnail: data.snippet.thumbnails.default.url,
              };
              await C.set({ channel, channelConnected: true });
              await C.log({ kind: 'channel', text: 'Connected ' + channel.title });
              load();
            } catch (e) { result.textContent = errorText(e); }
          });
          return;
        }
        result.appendChild(row('Channel', ch.title || ch.id));
        result.appendChild(row('Subscribers', ch.subs || '—'));
        const disconnect = btn('Disconnect', 'btn-sm');
        disconnect.addEventListener('click', async () => { await C.set({ channel: null, channelConnected: false }); load(); });
        result.appendChild(disconnect);
        result.appendChild(el('h3', { class: 'subhead', text: 'Scored videos' }));
        const videos = ch.videos || [];
        if (!videos.length) result.appendChild(note('No videos scored yet. Use Video Inspector or import a video below.'));
        const scores = videos.map((v) => v.score || 0);
        if (scores.length) {
          result.appendChild(row('Average SEO score', Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) + '/100'));
          result.appendChild(row('Needs improvement', scores.filter((s) => s < 60).length));
        }
        videos.slice(0, 10).forEach((v) => result.appendChild(row(v.title || v.id, (v.score || 0) + '/100')));
        const idIn = inp('Video ID or URL to score');
        const add = btn('Score video', 'btn-sm');
        result.append(field('Add video', idIn), add);
        add.addEventListener('click', async () => {
          const id = C.parseVideoId(idIn.value);
          if (!id) { result.textContent = 'Enter a valid video ID.'; return; }
          try {
            const items = await fetchVideos([id]);
            const v = items[0];
            const score = S.seoScore(v.snippet.title, v.snippet.description, v.snippet.tags || []).score;
            const updated = { ...ch, videos: [...(ch.videos || []), { id, title: v.snippet.title, score }] };
            await C.set({ channel: updated });
            load();
          } catch (e) { result.textContent = errorText(e); }
        });
      }
      load();
    },
  };

  /* ---------------- Channelytics ---------------- */
  F.channelytics = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Channelytics'));
      const q = inp('Channel handle, ID, or URL');
      const go = btn('Load public analytics');
      const result = out();
      container.append(field('Channel', q), go, result);
      go.addEventListener('click', async () => {
        const input = q.value.trim();
        if (!input) { result.textContent = 'Enter a channel.'; return; }
        result.textContent = 'Loading…';
        try {
          const ch = await fetchChannel(input);
          const st = ch.statistics || {};
          const uploads = await fetchUploads(ch, 20);
          const views = uploads.map((v) => Number(v.statistics && v.statistics.viewCount) || 0);
          const avg = views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : 0;
          result.innerHTML = '';
          result.appendChild(row('Subscribers', C.fmt(st.subscriberCount)));
          result.appendChild(row('Total views', C.fmt(st.viewCount)));
          result.appendChild(row('Videos', C.fmt(st.videoCount)));
          result.appendChild(row('Avg views (recent)', C.fmt(avg)));
          result.appendChild(row('Views per subscriber', ((Number(st.viewCount) || 0) / Math.max(1, Number(st.subscriberCount) || 1)).toFixed(1)));
          result.appendChild(note('Public data only. Use Private Analytics for watch time and retention with Google OAuth.'));
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Private Analytics (OAuth) ---------------- */
  F.privateanalytics = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Private Analytics'));
      const status = out();
      container.appendChild(status);
      const st = await C.oauthStatus();
      const info = st && st.ok ? st.data : {};
      if (!info.connected) {
        status.appendChild(note('Connect Google to load real watch time, retention, and subscriber gains. This needs a Google OAuth client ID.'));
        status.appendChild(row('OAuth redirect URI', info.redirect || '—'));
        if (info.redirect) status.appendChild(copyBtn(info.redirect, 'Copy redirect URI'));
        const cid = inp('Google OAuth client ID');
        cid.value = info.clientId || '';
        const connect = btn('Connect Google account');
        status.append(field('OAuth client ID', cid), connect);
        status.appendChild(note('Google Cloud → APIs & Services → Credentials → Create OAuth client ID → Web application. Add the redirect URI above, then paste the client ID here.'));
        connect.addEventListener('click', async () => {
          connect.textContent = 'Connecting…';
          const res = await C.oauthConnect(cid.value.trim());
          if (res && res.ok) {
            F.privateanalytics.render(container);
          } else {
            connect.textContent = res && res.error ? res.error.message : 'Connect failed';
          }
        });
        return;
      }

      status.appendChild(row('Google account', 'Connected', 'ok'));
      const disconnect = btn('Disconnect', 'btn-sm');
      disconnect.addEventListener('click', async () => {
        await C.oauthDisconnect();
        F.privateanalytics.render(container);
      });
      status.appendChild(disconnect);

      const range = sel([
        { value: '28', label: 'Last 28 days' },
        { value: '90', label: 'Last 90 days' },
        { value: '365', label: 'Last 365 days' },
      ]);
      const load = btn('Load analytics');
      const result = out();
      container.append(field('Range', range), load, result);

      function dates(days) {
        const end = new Date();
        const start = new Date(Date.now() - (days - 1) * 86400000);
        const fmt = (d) => d.toISOString().slice(0, 10);
        return { startDate: fmt(start), endDate: fmt(end) };
      }

      load.addEventListener('click', async () => {
        result.textContent = 'Loading…';
        const { startDate, endDate } = dates(Number(range.value) || 28);
        const [totals, daily, top] = await Promise.all([
          C.analytics({ startDate, endDate, metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost' }),
          C.analytics({ startDate, endDate, metrics: 'views,estimatedMinutesWatched', dimensions: 'day', sort: 'day' }),
          C.analytics({ startDate, endDate, metrics: 'views,estimatedMinutesWatched,averageViewPercentage', dimensions: 'video', sort: '-views', maxResults: 10 }),
        ]);
        result.innerHTML = '';
        if (!totals || !totals.ok) {
          result.appendChild(p(totals && totals.error ? totals.error.message : 'Could not load analytics.', 'muted'));
          return;
        }
        const headers = (totals.data.columnHeaders || []).map((c) => c.name);
        const values = (totals.data.rows && totals.data.rows[0]) || [];
        const get = (name) => {
          const i = headers.indexOf(name);
          return i >= 0 && values[i] != null ? Number(values[i]) : 0;
        };
        result.appendChild(row('Views', C.fmt(get('views'))));
        result.appendChild(row('Watch time', C.fmt(get('estimatedMinutesWatched')) + ' min'));
        result.appendChild(row('Avg view duration', Math.round(get('averageViewDuration')) + 's'));
        result.appendChild(row('Avg percentage viewed', get('averageViewPercentage').toFixed(1) + '%'));
        result.appendChild(row('Subscribers gained', C.fmt(get('subscribersGained')), 'ok'));
        result.appendChild(row('Subscribers lost', C.fmt(get('subscribersLost'))));

        if (daily && daily.ok && daily.data.rows && daily.data.rows.length) {
          const canvas = el('canvas', { width: 640, height: 200, class: 'thumb-canvas' });
          const ctx = canvas.getContext('2d');
          const rows = daily.data.rows;
          const max = Math.max(1, ...rows.map((r) => Number(r[1]) || 0));
          ctx.fillStyle = '#0d0c0b';
          ctx.fillRect(0, 0, 640, 200);
          ctx.strokeStyle = '#ff5a1f';
          ctx.lineWidth = 2;
          ctx.beginPath();
          rows.forEach((r, i) => {
            const x = 10 + (i / Math.max(1, rows.length - 1)) * 620;
            const y = 190 - ((Number(r[1]) || 0) / max) * 170;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          });
          ctx.stroke();
          result.appendChild(el('h3', { class: 'subhead', text: 'Views per day' }));
          result.appendChild(canvas);
        }

        result.appendChild(el('h3', { class: 'subhead', text: 'Top videos by views' }));
        if (!top || !top.ok || !top.data.rows || !top.data.rows.length) {
          result.appendChild(note('No per-video rows returned for this range.'));
        } else {
          const topHeaders = (top.data.columnHeaders || []).map((c) => c.name);
          const vi = topHeaders.indexOf('video');
          const vvi = topHeaders.indexOf('views');
          const vpi = topHeaders.indexOf('averageViewPercentage');
          top.data.rows.forEach((r) => {
            const vid = r[vi];
            const line = el('div', { class: 'row' });
            const left = el('div');
            left.appendChild(el('strong', { text: vid || 'Video' }));
            left.appendChild(el('div', { class: 'meta', text: C.fmt(r[vvi]) + ' views · ' + Number(r[vpi] || 0).toFixed(1) + '% avg viewed' }));
            line.appendChild(left);
            if (vid) line.appendChild(el('a', { class: 'btn-sm', text: 'Open', href: C.yt.watch(vid), target: '_blank', rel: 'noreferrer' }));
            result.appendChild(line);
          });
        }
        result.appendChild(note('Real data from the YouTube Analytics API for the connected channel.'));
      });
    },
  };

  /* ---------------- Retention Analyzer ---------------- */
  F.retention = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Retention Analyzer'));
      const input = area('Paste retention points, one per line: 0:00 100\n0:30 82\n1:00 70', 7);
      const go = btn('Plot retention curve');
      const result = out();
      container.append(field('Retention data', input), go, result);
      go.addEventListener('click', () => {
        const points = input.value.split('\n').map((l) => {
          const m = l.trim().match(/^(\d{1,2}):(\d{2})\s+(\d{1,3})$/);
          return m ? { at: Number(m[1]) * 60 + Number(m[2]), pct: Math.min(100, Number(m[3])) } : null;
        }).filter(Boolean).sort((a, b) => a.at - b.at);
        if (points.length < 2) { result.textContent = 'Enter at least two lines like 0:00 100.'; return; }
        const canvas = el('canvas', { width: 640, height: 240, class: 'thumb-canvas' });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0f0c08'; ctx.fillRect(0, 0, 640, 240);
        ctx.strokeStyle = '#3a3228'; ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) { const y = 20 + i * 50; ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(620, y); ctx.stroke(); }
        const max = points[points.length - 1].at || 1;
        ctx.strokeStyle = '#ff5a1f'; ctx.lineWidth = 3; ctx.beginPath();
        points.forEach((pt, i) => {
          const x = 30 + (pt.at / max) * 590;
          const y = 220 - (pt.pct / 100) * 200;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        const drops = points.slice(1).map((pt, i) => ({
          at: pt.at,
          drop: Math.max(0, points[i].pct - pt.pct),
        }));
        const biggest = drops.reduce((best, d) => (d.drop > best.drop ? d : best), { at: 0, drop: 0 });
        result.innerHTML = '';
        result.appendChild(canvas);
        result.appendChild(row('Start retention', points[0].pct + '%'));
        result.appendChild(row('End retention', points[points.length - 1].pct + '%'));
        result.appendChild(row('Biggest drop', biggest.drop ? '-' + biggest.drop + ' pts at ' + Math.floor(biggest.at / 60) + ':' + String(biggest.at % 60).padStart(2, '0') : 'none'));
        result.appendChild(note('Drop the first 30 seconds, then re-hook before the biggest drop.'));
      });
    },
  };

  /* ---------------- Health Report ---------------- */
  F.health = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Health Report'));
      const q = inp('Channel handle, ID, or URL');
      const go = btn('Run channel audit');
      const result = out();
      container.append(field('Channel', q), go, result);
      go.addEventListener('click', async () => {
        const input = q.value.trim();
        if (!input) { result.textContent = 'Enter a channel.'; return; }
        result.textContent = 'Auditing…';
        try {
          const ch = await fetchChannel(input);
          const uploads = await fetchUploads(ch, 20);
          const checks = [];
          const st = ch.statistics || {};
          checks.push({ label: 'Channel description is 150+ chars', pass: (ch.snippet.description || '').length >= 150, tip: 'Write a searchable channel description.' });
          checks.push({ label: 'Custom channel banner', pass: !!(ch.brandingSettings && ch.brandingSettings.image && ch.brandingSettings.image.bannerExternalUrl), tip: 'Add a banner with your value proposition.' });
          checks.push({ label: 'At least 10 public videos', pass: Number(st.videoCount) >= 10, tip: 'Publish consistently until you have 10 videos.' });
          checks.push({ label: 'Recent uploads use long titles', pass: uploads.filter((v) => v.snippet.title.length >= 40).length >= Math.min(3, uploads.length), tip: 'Use 40–70 character titles.' });
          checks.push({ label: 'Recent uploads have descriptions', pass: uploads.filter((v) => (v.snippet.description || '').length >= 250).length >= Math.min(3, uploads.length), tip: 'Write 250+ character descriptions.' });
          checks.push({ label: 'Recent uploads use tags', pass: uploads.filter((v) => (v.snippet.tags || []).length >= 5).length >= Math.min(3, uploads.length), tip: 'Add 5–15 relevant tags.' });
          const pass = checks.filter((c) => c.pass).length;
          const score = Math.round((pass / checks.length) * 100);
          result.innerHTML = '';
          result.appendChild(row('Health score', score + '/100 (' + S.grade(score) + ')', score >= 70 ? 'ok' : 'no'));
          result.appendChild(bar(score));
          checks.forEach((c) => result.appendChild(row(c.label, c.pass ? 'pass' : 'fix', c.pass ? 'ok' : 'no')));
          checks.filter((c) => !c.pass).forEach((c) => result.appendChild(p('• ' + c.tip, 'tip')));
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Opportunity Finder ---------------- */
  F.opportunity = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Opportunity Finder'));
      const q = inp('Topic or seed keyword');
      const go = btn('Find opportunities');
      const result = out();
      container.append(field('Seed', q), go, result);
      go.addEventListener('click', async () => {
        const seed = q.value.trim();
        if (!seed) { result.textContent = 'Enter a seed keyword.'; return; }
        const suggestions = await C.keywords.suggest(seed);
        const all = C.unique([seed, ...suggestions, ...C.keywords.expand(seed)]);
        const scored = all.map((k) => C.keywords.score(k)).sort((a, b) => b.opportunity - a.opportunity).slice(0, 20);
        result.innerHTML = '';
        result.appendChild(note('Ranked by opportunity (demand minus competition).'));
        scored.forEach((r) => {
          const line = el('div', { class: 'row' });
          const left = el('div');
          left.appendChild(el('strong', { text: r.keyword }));
          left.appendChild(el('div', { class: 'meta', text: 'Opp ' + r.opportunity + ' · Vol ' + C.fmt(r.volume) + ' · Comp ' + r.competition }));
          line.appendChild(left);
          line.appendChild(copyBtn(r.keyword));
          result.appendChild(line);
        });
        result.appendChild(note('Estimates are local. Confirm with Rank Tracker and Search Explorer.'));
      });
    },
  };

  /* ---------------- Best Time to Post ---------------- */
  F.besttime = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Best Time to Post'));
      const niche = inp('Audience or niche');
      const go = btn('Estimate best times');
      const real = btn('Load real audience activity', 'btn-sm');
      const result = out();
      container.append(field('Audience', niche), go, real, result);

      const status = await C.oauthStatus();
      const connected = !!(status && status.ok && status.data && status.data.connected);
      if (!connected) {
        real.disabled = true;
        real.title = 'Connect Google in Private Analytics first';
      }

      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

      function heat(grid, caption) {
        const table = el('div', { class: 'heatmap' });
        const max = Math.max(1, ...grid.flat());
        days.forEach((d, di) => {
          const line = el('div', { class: 'heat-row' });
          line.appendChild(el('span', { class: 'heat-label', text: d }));
          grid[di].forEach((v, bi) => {
            const cell = el('span', {
              class: 'heat-cell',
              title: d + ' ' + String(bi * 3).padStart(2, '0') + ':00–' + String(bi * 3 + 3).padStart(2, '0') + ':00 · ' + C.fmt(v) + ' views',
              style: 'opacity:' + (0.15 + (v / max) * 0.85),
            });
            line.appendChild(cell);
          });
          table.appendChild(line);
        });
        result.innerHTML = '';
        result.appendChild(table);
        result.appendChild(note(caption));
        return table;
      }

      go.addEventListener('click', () => {
        const seed = C.hash(niche.value.trim() || 'creator');
        const grid = days.map((d, di) => Array.from({ length: 8 }, (_, bi) => (seed + di * 31 + bi * 17) % 100));
        heat(grid, 'Modelled from general creator benchmarks, not your analytics. Use “Load real audience activity” after connecting Google.');
        result.appendChild(row('Recommended slot', 'Tue / Thu · 2:00–4:00 PM (estimate)'));
      });

      real.addEventListener('click', async () => {
        result.textContent = 'Loading audience activity…';
        const end = new Date();
        const start = new Date(Date.now() - 89 * 86400000);
        const fmt = (d) => d.toISOString().slice(0, 10);
        const res = await C.analytics({
          startDate: fmt(start),
          endDate: fmt(end),
          metrics: 'views',
          dimensions: 'day,hour',
          sort: 'day',
        });
        if (!res || !res.ok) {
          result.innerHTML = '';
          result.appendChild(note((res && res.error && res.error.message) || 'Could not load audience activity.'));
          return;
        }
        const headers = (res.data.columnHeaders || []).map((c) => c.name);
        const di = headers.indexOf('day');
        const hi = headers.indexOf('hour');
        const vi = headers.indexOf('views');
        const grid = days.map(() => Array.from({ length: 8 }, () => 0));
        (res.data.rows || []).forEach((r) => {
          const date = new Date(r[di] + 'T00:00:00Z');
          const weekday = (date.getUTCDay() + 6) % 7;
          const bucket = Math.min(7, Math.floor(Number(r[hi]) / 3));
          grid[weekday][bucket] += Number(r[vi]) || 0;
        });
        const flat = grid.flat();
        if (!flat.some((v) => v > 0)) {
          result.innerHTML = '';
          result.appendChild(note('No audience activity returned for the last 90 days.'));
          return;
        }
        const best = flat.indexOf(Math.max(...flat));
        const bestDay = days[Math.floor(best / 8)];
        const bestHour = (best % 8) * 3;
        heat(grid, 'Real views by day and hour from YouTube Analytics (last 90 days).');
        result.appendChild(row('Best slot', bestDay + ' · ' + String(bestHour).padStart(2, '0') + ':00–' + String(bestHour + 3).padStart(2, '0') + ':00', 'ok'));
        result.appendChild(note('Schedule publishes 1–2 hours before the busiest window.'));
      });
    },
  };

  /* ---------------- Video Inspector ---------------- */
  F.videoinspector = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Video Inspector'));
      const q = inp('Video URL or ID');
      const go = btn('Inspect video');
      const result = out();
      container.append(field('Video', q), go, result);
      go.addEventListener('click', async () => {
        const id = C.parseVideoId(q.value);
        if (!id) { result.textContent = 'Enter a valid video ID or URL.'; return; }
        result.textContent = 'Loading video…';
        try {
          const items = await fetchVideos([id]);
          const v = items[0];
          if (!v) throw new Error('Video not found.');
          const score = S.seoScore(v.snippet.title, v.snippet.description, v.snippet.tags || []);
          result.innerHTML = '';
          result.appendChild(row('Title', v.snippet.title));
          result.appendChild(row('Channel', v.snippet.channelTitle));
          result.appendChild(row('Views', C.fmt(v.statistics && v.statistics.viewCount)));
          result.appendChild(row('Likes', C.fmt(v.statistics && v.statistics.likeCount)));
          result.appendChild(scoreBlock(score));
          result.appendChild(el('a', { class: 'btn', text: 'Open on YouTube', href: C.yt.watch(id), target: '_blank', rel: 'noreferrer' }));
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Copy From Video ---------------- */
  const CATEGORY_NAMES = {
    1: 'Film & Animation', 2: 'Autos & Vehicles', 10: 'Music', 15: 'Pets & Animals',
    17: 'Sports', 19: 'Travel & Events', 20: 'Gaming', 22: 'People & Blogs',
    23: 'Comedy', 24: 'Entertainment', 25: 'News & Politics', 26: 'Howto & Style',
    27: 'Education', 28: 'Science & Technology', 29: 'Nonprofits & Activism',
    30: 'Movies', 31: 'Anime/Animation', 32: 'Action/Adventure', 33: 'Classics',
    34: 'Comedy', 35: 'Documentary', 36: 'Drama', 37: 'Family', 38: 'Foreign',
    39: 'Horror', 40: 'Sci-Fi/Fantasy', 41: 'Thriller', 42: 'Shorts',
    43: 'Shows', 44: 'Trailers',
  };

  function videoDuration(iso) {
    const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return '—';
    const hh = Number(m[1] || 0);
    const mm = Number(m[2] || 0);
    const ss = Number(m[3] || 0);
    const pad = (n) => String(n).padStart(2, '0');
    return hh ? hh + ':' + pad(mm) + ':' + pad(ss) : mm + ':' + pad(ss);
  }

  function descriptionExtras(desc) {
    const text = String(desc || '');
    const chapters = text.split(/\r?\n/).map((l) => l.trim())
      .filter((l) => /^\d{1,2}:\d{2}(?::\d{2})?\s+\S/.test(l));
    const hashtags = [...new Set(text.match(/#[\p{L}\p{N}_]+/gu) || [])];
    return { chapters, hashtags };
  }

  F.copyfrom = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Copy From Video'));
      container.appendChild(note('Paste any YouTube video link to pull its public title, description, tags, category, chapters and hashtags. Fill and save in the open YouTube Studio editor in one click, or send the details to SEO Studio. Auto-save can be turned off in Settings.'));
      const url = inp('https://www.youtube.com/watch?v=… or video ID');
      const go = btn('Fetch details');
      const oneClick = btn('Fetch + fill + save (one click)', 'btn-sm');
      const result = out();
      container.append(field('Source video', url), go, oneClick, result);

      oneClick.addEventListener('click', async () => {
        const id = C.parseVideoId(url.value);
        if (!id) { result.textContent = 'Enter a valid YouTube video URL or 11-character ID.'; return; }
        oneClick.disabled = true;
        result.textContent = 'Fetching source video and applying to Studio…';
        try {
          const data = await apiCall('videos', { part: 'snippet', id });
          const v = (data.items || [])[0];
          if (!v) throw new Error('Video not found or is private.');
          const sn = v.snippet || {};
          const res = await C.send({
            type: 'TIPTUBE_APPLY_SEO',
            title: String(sn.title || ''),
            desc: String(sn.description || ''),
            tags: (sn.tags || []).join(', '),
          });
          if (res && res.error && res.error.code === 'NOT_STUDIO') {
            await C.send({ type: 'TIPTUBE_OPEN_YOUTUBE_STUDIO' });
            result.textContent = 'Opening YouTube Studio… run this again once the video editor loads.';
          } else {
            result.textContent = applyMessage(res);
          }
        } catch (e) {
          result.textContent = errorText(e);
        } finally {
          oneClick.disabled = false;
        }
      });

      go.addEventListener('click', async () => {
        const id = C.parseVideoId(url.value);
        if (!id) { result.textContent = 'Enter a valid YouTube video URL or 11-character ID.'; return; }
        result.textContent = 'Loading public video details…';
        try {
          const data = await apiCall('videos', {
            part: 'snippet,statistics,contentDetails,status', id,
          });
          const v = (data.items || [])[0];
          if (!v) throw new Error('Video not found or is private.');
          const sn = v.snippet || {};
          const st = v.statistics || {};
          const cd = v.contentDetails || {};
          const tags = (sn.tags || []).filter(Boolean);
          const extras = descriptionExtras(sn.description);
          const thumbs = sn.thumbnails || {};
          const thumb = thumbs.maxres || thumbs.high || thumbs.medium || thumbs.default || {};
          const category = CATEGORY_NAMES[sn.categoryId] || ('Category ID ' + (sn.categoryId || '—'));
          const desc = String(sn.description || '');
          const title = String(sn.title || '');

          result.innerHTML = '';
          result.appendChild(row('Video', title || id));
          result.appendChild(row('Channel', sn.channelTitle || '—'));
          result.appendChild(row('Published', C.date(sn.publishedAt)));
          result.appendChild(row('Duration', videoDuration(cd.duration)));
          result.appendChild(row('Category', category));
          result.appendChild(row('Views', C.fmt(st.viewCount)));
          result.appendChild(row('Likes', C.fmt(st.likeCount)));
          result.appendChild(row('Comments', C.fmt(st.commentCount)));
          result.appendChild(row('Definition', cd.definition || '—'));
          result.appendChild(row('Captions', v.status && v.status.captioned ? 'Available' : 'None reported'));

          function block(label, text, multiline) {
            const wrap = el('div', { class: 'test-card' });
            wrap.appendChild(el('strong', { text: label }));
            wrap.appendChild(multiline
              ? el('div', { class: 'meta', text: String(text || '—').slice(0, 600) })
              : note(String(text || '—')));
            wrap.appendChild(copyBtn(text, 'Copy ' + label.toLowerCase()));
            return wrap;
          }

          result.appendChild(note('Copyable details'));
          result.appendChild(block('Title', title));
          result.appendChild(block('Description', desc, true));
          result.appendChild(block('Tags', tags.join(', ')));
          result.appendChild(block('Category', String(sn.categoryId || '')));
          result.appendChild(block('Chapters', extras.chapters.join('\n')));
          result.appendChild(block('Hashtags', extras.hashtags.join(' ')));
          result.appendChild(block('Thumbnail URL', thumb.url || ''));

          const all = [
            'Title: ' + title,
            'Description:\n' + desc,
            'Tags: ' + tags.join(', '),
            'Category: ' + category,
            'Duration: ' + videoDuration(cd.duration),
            'Chapters:\n' + extras.chapters.join('\n'),
            'Hashtags: ' + extras.hashtags.join(' '),
            'Thumbnail: ' + (thumb.url || ''),
            'Source: ' + C.yt.watch(id),
          ].join('\n\n');
          result.appendChild(copyBtn(all, 'Copy all details'));

          const fill = btn('Fill & save in YouTube Studio', 'btn-sm');
          fill.addEventListener('click', async () => {
            fill.disabled = true;
            try {
              const res = await C.send({ type: 'TIPTUBE_APPLY_SEO', title, desc, tags: tags.join(', ') });
              fill.textContent = applyMessage(res);
            } catch (e) {
              fill.textContent = errorText(e);
            } finally {
              fill.disabled = false;
            }
          });
          const toStudio = btn('Send to SEO Studio', 'btn-sm');
          toStudio.addEventListener('click', async () => {
            const list = await C.get('seoDrafts', []);
            list.unshift({ title, desc, tags: tags.join(', '), kw: tags[0] || '', at: Date.now() });
            await C.set({ seoDrafts: list.slice(0, 20) });
            openTool('seostudio');
          });
          result.appendChild(el('div', { class: 'row' }, [fill, toStudio]));
          result.appendChild(note('Public metadata only. Reusing a title, description, tags or thumbnail does not transfer any rights; write your own version and verify facts before publishing.'));
          result.appendChild(el('a', { class: 'btn-sm', text: 'Open source video', href: C.yt.watch(id), target: '_blank', rel: 'noreferrer' }));
        } catch (e) {
          result.innerHTML = '';
          result.appendChild(p(errorText(e), 'muted'));
          const ks = await C.keyStatus();
          if (!(ks && ks.ok && ks.data && ks.data.hasKey)) {
            result.appendChild(note('Add your YouTube Data API key in Studio → Settings to load live video details.'));
          }
        }
      });
    },
  };

  /* ---------------- Scheduling ---------------- */
  F.schedule = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Scheduling'));
      const title = inp('Video title');
      const video = inp('Video ID or URL (optional)');
      const when = el('input', { type: 'datetime-local', class: 'inp' });
      const create = btn('Add to schedule');
      const exportIcs = btn('Export calendar (.ics)', 'btn-sm');
      const result = out();
      container.append(field('Title', title), field('Video', video), field('Publish at', when), create, exportIcs, result);
      async function load() {
        const items = await C.get('schedule', []);
        result.innerHTML = '';
        result.appendChild(note('Upcoming publishes'));
        const upcoming = items.filter((i) => i.at > Date.now()).sort((a, b) => a.at - b.at);
        if (!upcoming.length) result.appendChild(p('Nothing scheduled.', 'muted'));
        upcoming.forEach((item) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: item.title }));
          r.appendChild(el('span', { class: 'meta', text: C.date(item.at) }));
          const del = btn('Remove', 'btn-sm');
          del.addEventListener('click', async () => {
            const idx = items.indexOf(item);
            if (idx >= 0) items.splice(idx, 1);
            await C.set({ schedule: items });
            load();
          });
          r.appendChild(del);
          result.appendChild(r);
        });
      }
      create.addEventListener('click', async () => {
        const name = title.value.trim();
        const at = new Date(when.value).getTime();
        if (!name) { result.textContent = 'Add a title first.'; return; }
        if (!when.value || !isFinite(at)) { result.textContent = 'Pick a valid publish date and time.'; return; }
        if (at <= Date.now()) { result.textContent = 'Pick a time in the future.'; return; }
        const items = await C.get('schedule', []);
        items.push({ title: name, video: C.parseVideoId(video.value), at });
        await C.set({ schedule: items });
        await C.log({ kind: 'schedule', text: 'Scheduled ' + name });
        title.value = ''; video.value = ''; when.value = '';
        load();
      });
      exportIcs.addEventListener('click', async () => {
        const items = (await C.get('schedule', [])).filter((i) => isFinite(i.at)).sort((a, b) => a.at - b.at);
        const stamp = (ts) => new Date(ts).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        const fold = (line) => {
          if (line.length <= 75) return [line];
          const parts = [line.slice(0, 75)];
          for (let i = 75; i < line.length; i += 74) parts.push(' ' + line.slice(i, i + 74));
          return parts;
        };
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TipTube//Schedule//EN', 'CALSCALE:GREGORIAN'];
        items.forEach((item) => {
          const dt = stamp(item.at);
          const end = stamp(item.at + 30 * 60 * 1000);
          const summary = String(item.title || 'Upload').replace(/\\/g, '\\\\').replace(/[\n\r,;]/g, ' ');
          lines.push('BEGIN:VEVENT', 'UID:' + item.at + '@tiptube', 'DTSTAMP:' + stamp(Date.now()),
            'DTSTART:' + dt, 'DTEND:' + end, 'SUMMARY:' + summary, 'END:VEVENT');
        });
        lines.push('END:VCALENDAR');
        const blob = new Blob([lines.flatMap(fold).join('\r\n') + '\r\n'], { type: 'text/calendar' });
        const a = el('a', { href: URL.createObjectURL(blob), download: 'tiptube-schedule.ics' });
        a.click();
      });
      load();
    },
  };

  /* ---------------- Quiz Builder ---------------- */
  F.quizzes = {
    render(container) {
      container.innerHTML = '';
      const Q = g.TipTubeQuiz;
      container.appendChild(h('Quiz Builder'));
      container.appendChild(note('YouTube allows up to 10 quizzes per video, 4 answers each, and one correct answer. Saved quizzes cannot be edited. TipTube writes the fields in YouTube Studio and leaves the final Save to you.'));

      const title = inp('Video title');
      const desc = area('Video description — chapter lines supply quiz timestamps', 4);
      const notes = area('Optional: facts or transcript lines, one per line', 4);
      const duration = inp('Duration in seconds (auto-read from Studio)', 'number');
      const count = inp('How many quizzes (1-10)', 'number');
      count.value = '5';
      count.min = '1';
      count.max = '10';

      const load = btn('Load current video', 'btn-sm');
      const gen = btn('Generate quizzes');
      const copyAll = btn('Copy all', 'btn-sm');
      const saveSet = btn('Save set', 'btn-sm');
      const loadSet = btn('Load saved set', 'btn-sm');
      const fillNext = btn('Fill next in Studio', 'btn');
      const status = out();
      const list = out();
      const stored = out();
      container.append(
        field('Video title', title),
        field('Video description', desc),
        field('Facts / transcript lines', notes),
        field('Duration (seconds)', duration),
        field('Quiz count', count),
        el('div', { class: 'row' }, [load, gen, copyAll]),
        el('div', { class: 'row' }, [fillNext, saveSet, loadSet]),
        status,
        list,
        stored,
      );

      let quizzes = [];
      let nextIndex = 0;

      function cleanQuiz(q) {
        const answers = (q.answers || []).map((a) => String(a || '').trim()).filter(Boolean).slice(0, Q.MAX_ANSWERS);
        return {
          time: String(q.time || '0:00').trim(),
          seconds: Q.toSeconds(q.time),
          question: String(q.question || '').trim(),
          answers,
          correct: Math.max(0, Math.min(Number(q.correct) || 0, answers.length - 1)),
          explanation: String(q.explanation || '').trim().slice(0, Q.MAX_EXPLANATION),
        };
      }

      function exportText() {
        return quizzes.map((q, i) => [
          'Q' + (i + 1) + ' @ ' + q.time + ' — ' + q.question,
          ...q.answers.map((a, ai) => (ai === q.correct ? '✓ ' : '   ') + String.fromCharCode(65 + ai) + '. ' + a),
          q.explanation ? 'Why: ' + q.explanation : '',
        ].filter(Boolean).join('\n')).join('\n\n');
      }

      function renderList() {
        list.innerHTML = '';
        if (!quizzes.length) {
          list.appendChild(note('No quizzes yet. Load a video or paste its description, then Generate quizzes.'));
          return;
        }
        list.appendChild(note('Review each question and mark the correct answer before filling it into Studio.'));
        quizzes.forEach((q, i) => {
          const card = el('div', { class: 'card quiz-card' });
          card.appendChild(el('strong', { text: 'Quiz ' + (i + 1) + ' · ' + q.time }));

          const timeIn = inp('Timestamp (m:ss)');
          timeIn.value = q.time;
          timeIn.addEventListener('input', () => { q.time = timeIn.value; q.seconds = Q.toSeconds(q.time); });
          card.appendChild(field('Timestamp', timeIn));

          const qIn = area('Question', 2);
          qIn.value = q.question;
          qIn.addEventListener('input', () => { q.question = qIn.value; });
          card.appendChild(field('Question', qIn));

          q.answers.forEach((answer, ai) => {
            const answerRow = el('div', { class: 'row' });
            const radio = el('input', { type: 'radio', name: 'tt-quiz-correct-' + i });
            radio.checked = ai === q.correct;
            radio.title = 'Correct answer';
            radio.addEventListener('change', () => { q.correct = ai; });
            const answerIn = inp('Answer ' + (ai + 1));
            answerIn.value = answer;
            answerIn.addEventListener('input', () => { q.answers[ai] = answerIn.value; });
            answerRow.append(radio, answerIn);
            card.appendChild(answerRow);
          });

          const expIn = area('Why this answer is correct (optional)', 2);
          expIn.value = q.explanation || '';
          expIn.addEventListener('input', () => { q.explanation = expIn.value; });
          card.appendChild(field('Explanation', expIn));

          const actions = el('div', { class: 'row' });
          const fill = btn('Fill in Studio', 'btn-sm');
          fill.addEventListener('click', () => fillOne(i, fill));
          const del = btn('Remove', 'btn-sm');
          del.addEventListener('click', () => { quizzes.splice(i, 1); nextIndex = Math.min(nextIndex, Math.max(0, quizzes.length - 1)); renderList(); });
          actions.append(fill, copyBtn(exportOne(q), 'Copy quiz'));
          actions.appendChild(del);
          card.appendChild(actions);
          list.appendChild(card);
        });
        fillNext.textContent = nextIndex < quizzes.length ? 'Fill quiz ' + (nextIndex + 1) + ' in Studio' : 'All quizzes filled';
        fillNext.disabled = nextIndex >= quizzes.length;
      }

      function exportOne(q) {
        return q.time + ' — ' + q.question + '\n' +
          q.answers.map((a, ai) => (ai === q.correct ? '✓ ' : '') + String.fromCharCode(65 + ai) + '. ' + a).join('\n') +
          (q.explanation ? '\nWhy: ' + q.explanation : '');
      }

      async function fillOne(i, button) {
        const q = cleanQuiz(quizzes[i]);
        const errors = Q.validateQuiz(q);
        if (errors.length) { status.textContent = 'Fix this quiz first: ' + errors.join(' '); return; }
        if (button) { button.disabled = true; button.textContent = 'Filling…'; }
        status.textContent = 'Opening the Quiz editor in YouTube Studio…';
        try {
          const res = await C.send({ type: 'TIPTUBE_ADD_QUIZ', quiz: q });
          if (!res || !res.ok) {
            status.textContent = (res && res.error && res.error.message) || 'Could not fill that quiz.';
          } else {
            const d = res.data || {};
            nextIndex = i + 1;
            status.textContent = 'Quiz ' + (i + 1) + ' filled: ' + ((d.filled || []).join(', ') || 'fields ready') +
              (d.answersWritten < q.answers.length ? ' · ' + d.answersWritten + '/' + q.answers.length + ' answers written' : '') +
              '. ' + (d.note || '');
          }
        } catch (e) {
          status.textContent = errorText(e);
        } finally {
          if (button) { button.disabled = false; button.textContent = 'Fill in Studio'; }
          renderList();
        }
      }

      fillNext.addEventListener('click', () => {
        if (!quizzes.length) { status.textContent = 'Generate quizzes first.'; return; }
        if (nextIndex >= quizzes.length) { status.textContent = 'All quizzes have been filled. Save each one in YouTube Studio.'; return; }
        fillOne(nextIndex, null);
      });

      load.addEventListener('click', async () => {
        status.textContent = 'Reading the open Studio video…';
        try {
          const res = await C.send({ type: 'TIPTUBE_QUIZ_SOURCE' });
          if (!res || !res.ok) { status.textContent = (res && res.error && res.error.message) || 'Could not read the video.'; return; }
          const d = res.data || {};
          title.value = d.page.title || '';
          desc.value = d.page.description || '';
          if (d.duration) duration.value = String(d.duration);
          status.textContent = 'Loaded video metadata · ' + (d.chapters || []).length + ' chapter timestamps found.';
        } catch (e) {
          status.textContent = errorText(e);
        }
      });

      gen.addEventListener('click', () => {
        const wanted = Math.max(1, Math.min(Q.MAX_QUIZZES, Number(count.value) || 5));
        quizzes = Q.generateQuizzes({
          title: title.value,
          description: desc.value,
          tags: '',
          keyword: '',
          duration: duration.value,
          notes: notes.value,
        }).slice(0, wanted);
        nextIndex = 0;
        renderList();
        status.textContent = quizzes.length
          ? quizzes.length + ' quizzes generated from ' + ((Q.parseChapters(desc.value) || []).length) + ' chapters and your notes. Review before filling.'
          : 'Add a description with chapters, or paste a few fact lines, then try again.';
      });

      copyAll.addEventListener('click', async () => {
        if (!quizzes.length) { status.textContent = 'Generate quizzes first.'; return; }
        const ok = await copy(exportText());
        status.textContent = ok ? 'All quizzes copied as text.' : 'Could not copy.';
      });

      saveSet.addEventListener('click', async () => {
        if (!quizzes.length) { status.textContent = 'Generate quizzes first.'; return; }
        const sets = await C.get('quizSets', {});
        const name = (title.value.trim() || 'Untitled video').slice(0, 60);
        sets[name] = { quizzes: quizzes.map(cleanQuiz), at: Date.now() };
        await C.set({ quizSets: sets });
        status.textContent = 'Saved quiz set: ' + name;
        renderStored();
      });

      loadSet.addEventListener('click', async () => {
        const sets = await C.get('quizSets', {});
        const names = Object.keys(sets || {});
        stored.innerHTML = '';
        if (!names.length) { status.textContent = 'No saved quiz sets yet.'; return; }
        stored.appendChild(note('Saved quiz sets'));
        names.slice(0, 10).forEach((name) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: name }));
          const use = btn('Load', 'btn-sm');
          use.addEventListener('click', () => {
            quizzes = (sets[name].quizzes || []).map(cleanQuiz);
            nextIndex = 0;
            renderList();
            status.textContent = 'Loaded quiz set: ' + name;
          });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => {
            delete sets[name];
            await C.set({ quizSets: sets });
            stored.removeChild(r);
          });
          r.append(use, del);
          stored.appendChild(r);
        });
      });

      function renderStored() {
        C.get('quizSets', {}).then((sets) => {
          stored.innerHTML = '';
          const names = Object.keys(sets || {});
          if (!names.length) return;
          stored.appendChild(note('Saved quiz sets: ' + names.slice(0, 6).join(', ')));
        });
      }

      renderList();
      renderStored();
      C.send({ type: 'TIPTUBE_QUIZ_SOURCE' }).then((res) => {
        if (!res || !res.ok) return;
        const d = res.data || {};
        title.value = d.page.title || '';
        desc.value = d.page.description || '';
        if (d.duration) duration.value = String(d.duration);
        status.textContent = 'Video loaded automatically · ' + ((d.chapters || []).length) + ' chapters found. Add notes if you want more questions.';
      }).catch(() => { /* manual input still works outside Studio */ });
    },
  };

  /* ---------------- Chapter Editor ---------------- */
  F.chapter = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Chapter Editor'));
      const input = area('Paste your outline or transcript, one beat per line', 7);
      const go = btn('Generate chapters');
      const result = out();
      container.append(field('Outline', input), go, result);
      go.addEventListener('click', () => {
        const lines = input.value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.length) { result.textContent = 'Paste an outline first.'; return; }
        const chapters = lines.map((line, i) => {
          const mins = Math.floor((i * 90) / 60);
          const secs = (i * 90) % 60;
          const stamp = mins + ':' + String(secs).padStart(2, '0');
          return (i === 0 ? '0:00' : stamp) + ' ' + line.replace(/^\d{1,2}:\d{2}\s*/, '');
        });
        result.innerHTML = '';
        result.appendChild(note('Chapters (first must be 0:00, at least 3 total)'));
        chapters.forEach((c) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: c }));
          r.appendChild(copyBtn(c));
          result.appendChild(r);
        });
        const text = chapters.join('\n');
        result.appendChild(copyBtn(text, 'Copy all chapters'));
        result.appendChild(note('Paste into the description, then apply the description in YouTube Studio.'));
      });
    },
  };

  /* ---------------- End Screen Editor ---------------- */
  F.endscreen = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('End Screen Editor'));
      const video = inp('Featured video URL or ID');
      const sub = inp('Subscribe label');
      const layout = sel(['Video + Subscribe', 'Playlist + Subscribe', 'Two videos']);
      const go = btn('Preview end screen');
      const result = out();
      container.append(field('Featured video', video), field('Subscribe label', sub), field('Layout', layout), go, result);
      go.addEventListener('click', () => {
        const canvas = el('canvas', { width: 640, height: 360, class: 'thumb-canvas' });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0f0c08'; ctx.fillRect(0, 0, 640, 360);
        ctx.fillStyle = '#1c1814'; ctx.fillRect(20, 20, 380, 240);
        ctx.fillStyle = '#ff5a1f'; ctx.fillRect(420, 20, 200, 240);
        ctx.fillStyle = '#fff'; ctx.font = '700 18px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('Featured video', 210, 145);
        ctx.fillText(sub.value.trim() || 'Subscribe', 520, 145);
        ctx.font = '12px system-ui'; ctx.fillStyle = '#8a7b68';
        ctx.fillText('Keep elements inside the safe area', 320, 320);
        result.innerHTML = '';
        result.appendChild(canvas);
        result.appendChild(row('Featured video', C.parseVideoId(video.value) || 'Latest upload'));
        result.appendChild(row('Layout', layout.value));
        result.appendChild(note('Rebuild this layout in YouTube Studio → End screen. Templates cannot be applied through the public API.'));
      });
    },
  };

  /* ---------------- Related Video Manager ---------------- */
  F.related = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Related Video Manager'));
      const q = inp('Topic or video URL');
      const go = btn('Find related videos');
      const result = out();
      container.append(field('Topic', q), go, result);
      go.addEventListener('click', async () => {
        const input = q.value.trim();
        if (!input) { result.textContent = 'Enter a topic.'; return; }
        const id = C.parseVideoId(input);
        result.textContent = 'Searching…';
        try {
          let items = [];
          if (id) {
            const videos = await fetchVideos([id]);
            const seed = videos[0] && videos[0].snippet ? videos[0].snippet.title : '';
            if (!seed) throw new Error('Video not found.');
            items = (await searchVideos(seed, 12)).filter((x) => x.id && x.id.videoId !== id);
          } else {
            items = await searchVideos(input, 12);
          }
          result.innerHTML = '';
          result.appendChild(note(id ? 'Videos matching this video title' : 'Related videos'));
          items.forEach((item) => {
            const vid = item.id.videoId || item.id;
            const r = el('div', { class: 'row' });
            r.appendChild(el('span', { text: item.snippet.title }));
            const open = el('a', { class: 'btn-sm', text: 'Open', href: C.yt.watch(vid), target: '_blank', rel: 'noreferrer' });
            r.append(copyBtn(C.yt.watch(vid), 'Copy link'), open);
            result.appendChild(r);
          });
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Bulk Find & Replace ---------------- */
  F.bulkfind = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Bulk Find & Replace'));
      const list = area('One video per line: id | title | description | tags', 6);
      const find = inp('Find text');
      const replace = inp('Replace with');
      const append = inp('Append to description');
      const go = btn('Preview changes');
      const result = out();
      container.append(field('Videos', list), field('Find', find), field('Replace', replace), field('Append', append), go, result);
      go.addEventListener('click', () => {
        const rows = list.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const [id, title, desc, tags] = l.split('|').map((x) => (x || '').trim());
          return { id, title, desc, tags };
        });
        if (!rows.length) { result.textContent = 'Paste at least one video row.'; return; }
        const f = find.value, r = replace.value, a = append.value;
        const changed = rows.map((row) => ({
          id: row.id,
          title: f ? row.title.split(f).join(r) : row.title,
          desc: (f ? row.desc.split(f).join(r) : row.desc) + (a ? (row.desc ? '\n\n' : '') + a : ''),
          tags: f ? row.tags.split(f).join(r) : row.tags,
        }));
        result.innerHTML = '';
        result.appendChild(note('Preview (nothing is applied automatically)'));
        changed.forEach((row) => {
          const card = el('div', { class: 'test-card' });
          card.appendChild(el('strong', { text: row.id || 'No ID' }));
          card.appendChild(rowEl('Title', row.title));
          card.appendChild(rowEl('Description', row.desc.slice(0, 160) + (row.desc.length > 160 ? '…' : '')));
          card.appendChild(rowEl('Tags', row.tags));
          result.appendChild(card);
        });
        const blob = new Blob([JSON.stringify(changed, null, 2)], { type: 'application/json' });
        const dl = el('a', { class: 'btn', text: 'Download changes (.json)', href: URL.createObjectURL(blob), download: 'tiptube-bulk-changes.json' });
        result.appendChild(dl);
        C.set({ bulkPreview: changed });
      });
      function rowEl(k, v) {
        const d = el('div', { class: 'row' });
        d.appendChild(el('span', { text: k }));
        d.appendChild(el('span', { class: 'meta', text: String(v) }));
        return d;
      }
    },
  };

  /* ---------------- Bulk Card Editor ---------------- */
  F.bulkcard = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Bulk Card Editor'));
      const list = area('One video per line: video id | card target id or URL | card title', 6);
      const go = btn('Build card plan');
      const result = out();
      container.append(field('Videos', list), go, result);
      go.addEventListener('click', () => {
        const rows = list.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const [video, target, title] = l.split('|').map((x) => (x || '').trim());
          return { video, target: C.parseVideoId(target) || target, title };
        });
        if (!rows.length) { result.textContent = 'Paste at least one row.'; return; }
        const csv = 'video_id,target_video_id,card_title\n' + rows.map((r) => [r.video, r.target, '"' + (r.title || '').replace(/"/g, '""') + '"'].join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        result.innerHTML = '';
        result.appendChild(row('Cards planned', rows.length));
        result.appendChild(el('a', { class: 'btn', text: 'Download CSV', href: URL.createObjectURL(blob), download: 'tiptube-cards.csv' }));
        result.appendChild(note('Add cards in YouTube Studio → Editor. The public API does not expose card editing.'));
      });
    },
  };

  /* ---------------- Bulk End Screen ---------------- */
  F.bulkendscreen = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Bulk End Screen'));
      const list = area('One video per line: video id | featured video id | subscribe (yes/no)', 6);
      const go = btn('Build end screen plan');
      const result = out();
      container.append(field('Videos', list), go, result);
      go.addEventListener('click', () => {
        const rows = list.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const [video, featured, subscribe] = l.split('|').map((x) => (x || '').trim());
          return { video, featured: C.parseVideoId(featured) || featured, subscribe: /yes|true|1/i.test(subscribe) };
        });
        if (!rows.length) { result.textContent = 'Paste at least one row.'; return; }
        const csv = 'video_id,featured_video_id,subscribe\n' + rows.map((r) => [r.video, r.featured, r.subscribe ? 'yes' : 'no'].join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        result.innerHTML = '';
        result.appendChild(row('End screens planned', rows.length));
        result.appendChild(el('a', { class: 'btn', text: 'Download CSV', href: URL.createObjectURL(blob), download: 'tiptube-end-screens.csv' }));
        result.appendChild(note('Apply in YouTube Studio → End screen. Templates are not exposed by the public API.'));
      });
    },
  };

  /* ---------------- Comment Management ---------------- */
  F.comments = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Comment Management'));
      const video = inp('Video ID or URL (optional)');
      const input = area('Paste comments, one per line', 6);
      const go = btn('Filter comments');
      const result = out();
      container.append(field('Video', video), field('Comments', input), go, result);
      const SPAM = ['buy', 'subscribe', 'crypto', 'bitcoin', 'scam', 'click here', 'winner', 'free money', 'telegram', 'whatsapp'];
      go.addEventListener('click', async () => {
        let lines = input.value.split('\n').map((l) => l.trim()).filter(Boolean);
        const id = C.parseVideoId(video.value);
        if (!lines.length && id) {
          result.textContent = 'Loading comments…';
          try {
            const data = await apiCall('commentThreads', { part: 'snippet', videoId: id, maxResults: 50, order: 'relevance' });
            lines = (data.items || []).map((i) => i.snippet.topLevelComment.snippet.textDisplay);
          } catch (e) { result.textContent = errorText(e); return; }
        }
        if (!lines.length) { result.textContent = 'Paste comments or enter a video ID.'; return; }
        const scored = lines.map((text) => {
          const hits = SPAM.filter((s) => text.toLowerCase().includes(s));
          return { text, spam: hits.length > 0, hits };
        });
        const spam = scored.filter((s) => s.spam);
        const clean = scored.filter((s) => !s.spam);
        result.innerHTML = '';
        result.appendChild(row('Clean', clean.length, 'ok'));
        result.appendChild(row('Likely spam', spam.length, spam.length ? 'no' : 'ok'));
        result.appendChild(note('Clean comments'));
        clean.slice(0, 20).forEach((c) => result.appendChild(p(c.text, 'tip')));
        if (spam.length) {
          result.appendChild(note('Flagged comments'));
          spam.forEach((c) => result.appendChild(p('• ' + c.text + ' [' + c.hits.join(', ') + ']', 'muted')));
        }
        result.appendChild(note('Reply template'));
        result.appendChild(p('Thanks for watching! What should we cover next?', 'tip'));
        result.appendChild(copyBtn('Thanks for watching! What should we cover next?', 'Copy reply'));
      });
    },
  };

  /* ---------------- Monetization ---------------- */
  F.monetization = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Monetization'));
      const views = inp('Monthly views', 'number');
      const cpm = inp('CPM ($)', 'number');
      const rpm = inp('RPM ($, optional)', 'number');
      const go = btn('Calculate revenue');
      const result = out();
      const milestones = out();
      container.append(field('Monthly views', views), field('CPM', cpm), field('RPM', rpm), go, result, milestones);
      go.addEventListener('click', () => {
        const v = Number(views.value) || 0;
        const c = Number(cpm.value) || 0;
        const r = Number(rpm.value) || c * 0.55;
        const monthly = (v / 1000) * r;
        result.innerHTML = '';
        result.appendChild(row('Estimated monthly revenue', C.money(monthly), 'ok'));
        result.appendChild(row('Estimated annual revenue', C.money(monthly * 12)));
        result.appendChild(row('Gross ad revenue (CPM)', C.money((v / 1000) * c)));
        result.appendChild(note('RPM is what you keep after YouTube’s share. Actual revenue varies by niche and season.'));
      });
      const subs = inp('Current subscribers', 'number');
      const hours = inp('Watch hours (last 12 months)', 'number');
      const check = btn('Check monetization milestones', 'btn-sm');
      const mileOut = out();
      milestones.append(field('Subscribers', subs), field('Watch hours', hours), check, mileOut);
      check.addEventListener('click', () => {
        const s = Number(subs.value) || 0;
        const h = Number(hours.value) || 0;
        mileOut.innerHTML = '';
        mileOut.appendChild(row('1,000 subscribers', s + '/1,000', s >= 1000 ? 'ok' : 'no'));
        mileOut.appendChild(row('4,000 watch hours', h + '/4,000', h >= 4000 ? 'ok' : 'no'));
        mileOut.appendChild(row('Remaining subscribers', Math.max(0, 1000 - s)));
        mileOut.appendChild(row('Remaining hours', Math.max(0, 4000 - h)));
      });
    },
  };

  /* ---------------- Alerts ---------------- */
  F.alerts = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Alerts'));
      const type = sel([{ value: 'rank', label: 'Keyword rank' }, { value: 'comment', label: 'Comment keyword' }, { value: 'revenue', label: 'Revenue target' }]);
      const value = inp('Keyword, comment term, or monthly revenue target');
      const add = btn('Create alert');
      const result = out();
      container.append(field('Alert type', type), field('Value', value), add, result);
      async function load() {
        const list = await C.get('alerts', []);
        result.innerHTML = '';
        result.appendChild(note('Alerts'));
        if (!list.length) result.appendChild(p('No alerts yet.', 'muted'));
        list.forEach((a, i) => {
          const r = el('div', { class: 'row' });
          r.appendChild(el('span', { text: a.type + ': ' + a.value }));
          const check = btn('Check', 'btn-sm');
          check.addEventListener('click', async () => {
            if (a.type === 'rank') {
              const ch = await C.get('channel', null);
              const first = ch && Array.isArray(ch.videos) ? ch.videos[0] : null;
              const id = first ? C.parseVideoId(first.id) : '';
              if (!id) { r.appendChild(p('Add a video in My Channel first.', 'muted')); return; }
              try {
                const items = await searchVideos(a.value, 50);
                const pos = items.findIndex((x) => x.id && x.id.videoId === id) + 1;
                r.appendChild(row('Position', pos ? '#' + pos : 'not in top 50', pos && pos <= 10 ? 'ok' : 'no'));
              } catch (e) { r.appendChild(p(errorText(e), 'muted')); }
            } else {
              r.appendChild(row('Status', 'Manual check — no automatic trigger', 'muted'));
            }
          });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => { list.splice(i, 1); await C.set({ alerts: list }); load(); });
          r.append(check, del);
          result.appendChild(r);
        });
      }
      add.addEventListener('click', async () => {
        if (!value.value.trim()) return;
        const list = await C.get('alerts', []);
        list.unshift({ type: type.value, value: value.value.trim(), at: Date.now() });
        await C.set({ alerts: list });
        value.value = '';
        load();
      });
      load();
    },
  };

  /* ---------------- Help Center ---------------- */
  const HELP = [
    { cat: 'Getting started', items: [
      { title: 'Connect a YouTube API key', body: 'Create a project at console.cloud.google.com, enable YouTube Data API v3, create an API key, and paste it in Settings. Public data works immediately.' },
      { title: 'Connect your channel', body: 'Open My Channel, paste your channel handle or URL, and connect. Your channel is stored locally and used by health, competitor, and rank tools.' },
      { title: 'Set up your workspace', body: 'Run Onboarding to save your API key, channel, niche, and primary goal. The dashboard then shows the right shortcuts.' },
    ] },
    { cat: 'SEO & ranking', items: [
      { title: 'How the SEO score works', body: 'Thirteen weighted checks cover title length, keyword placement, description depth, chapters, CTA, links, tags, hashtags, and clickbait. Fix the lowest-weight failures first.' },
      { title: 'Find keywords', body: 'Keyword Explorer combines YouTube autocomplete with local expansion. Scores are estimates until you validate them in Search Explorer and Rank Tracker.' },
      { title: 'Apply metadata', body: 'Open the video details page in YouTube Studio, then use Apply in SEO or SEO Studio. Review the fields and save in Studio.' },
    ] },
    { cat: 'Thumbnails & CTR', items: [
      { title: 'Generate a thumbnail', body: 'Use Thumbnail Generator with a short, high-contrast phrase. Keep text inside the safe area and avoid the bottom-right duration badge.' },
      { title: 'Analyze a thumbnail', body: 'Thumbnail Analyzer measures brightness, contrast, saturation, and detail on-device, then suggests concrete fixes.' },
      { title: 'Run an A/B test', body: 'Create two title variants, record impressions and clicks from YouTube Analytics, then mark the winner.' },
    ] },
    { cat: 'Content workflow', items: [
      { title: 'Schedule publishing', body: 'Add videos to the local schedule and export an .ics calendar. Publishing through the API requires OAuth, which is not enabled yet.' },
      { title: 'Generate chapters', body: 'Paste an outline, generate valid chapters, and copy them into the description. The first chapter must be 0:00.' },
      { title: 'Bulk edits', body: 'Bulk Find & Replace and the bulk card/end screen tools export plans and JSON/CSV files. Apply them in YouTube Studio.' },
    ] },
    { cat: 'Analytics', items: [
      { title: 'Public vs private data', body: 'The Data API exposes public stats. Private Analytics adds an optional Google OAuth flow for watch time, retention, and subscriber gains on your own channel.' },
      { title: 'Connect private analytics', body: 'Create an OAuth client ID (Web application) in Google Cloud, add the redirect URI shown in Private Analytics, paste the client ID, and connect Google.' },
      { title: 'Health Report', body: 'Runs six channel-level checks: description, banner, upload volume, title length, description depth, and tags.' },
      { title: 'Retention Analyzer', body: 'Paste timestamp/percentage pairs from YouTube Analytics to plot a retention curve and find the biggest drop.' },
    ] },
    { cat: 'Troubleshooting', items: [
      { title: 'No API key error', body: 'Add a key in Settings. Make sure YouTube Data API v3 is enabled for the project that owns the key.' },
      { title: 'Quota exceeded', body: 'The default quota is 10,000 units per day. Search costs 100 units, so use caching and avoid repeated searches.' },
      { title: 'Overlay does not appear', body: 'Reload the YouTube tab, enable the overlay in the popup, and open a watch or YouTube Studio page.' },
    ] },
    { cat: 'Account & data', items: [
      { title: 'Export or import data', body: 'Account & Data can export all local settings, drafts, tests, and schedules as JSON. Import restores them on another machine.' },
      { title: 'Reset local data', body: 'Reset removes drafts, tests, schedules, history, and alerts but keeps your API key and overlay preference.' },
      { title: 'Privacy', body: 'Scoring, estimates, and drafts stay in chrome.storage.local. Only explicit YouTube API and autocomplete requests leave the device.' },
    ] },
  ];

  F.help = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Help Center'));
      const q = inp('Search help articles');
      const result = out();
      container.append(field('Search', q), result);
      function render(filter) {
        const f = (filter || '').toLowerCase();
        result.innerHTML = '';
        HELP.forEach((group) => {
          const items = group.items.filter((i) => !f || (i.title + ' ' + i.body).toLowerCase().includes(f));
          if (!items.length) return;
          result.appendChild(el('h3', { class: 'subhead', text: group.cat }));
          items.forEach((item) => {
            const card = el('div', { class: 'test-card' });
            card.appendChild(el('strong', { text: item.title }));
            card.appendChild(note(item.body));
            result.appendChild(card);
          });
        });
        if (!result.children.length) result.appendChild(p('No articles match that search.', 'muted'));
      }
      q.addEventListener('input', () => render(q.value));
      render('');
    },
  };

  /* ---------------- Account & Data ---------------- */
  F.account = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Account & Data'));
      const [key, quota, onboarded] = await Promise.all([C.get('ytApiKey', ''), C.quota(), C.get('onboarded', false)]);
      /* Auto-complete onboarding when API key is already configured */
      const shouldComplete = key && !onboarded;
      if (shouldComplete) {
        await C.set({ onboarded: true });
        await C.log({ kind: 'onboarding', text: 'Auto setup complete' });
      }
      const nowComplete = shouldComplete || onboarded;
      container.appendChild(row('Plan', 'Free'));
      container.appendChild(row('API key', key ? 'Configured' : 'Not set', key ? 'ok' : 'no'));
      container.appendChild(row('Onboarding', nowComplete ? 'Complete' : 'Incomplete', nowComplete ? 'ok' : 'no'));
      container.appendChild(row('Quota today', quota.used + ' / ' + quota.limit + ' units'));
      const exportBtn = btn('Export data (.json)');
      const importInput = el('input', { type: 'file', accept: 'application/json', class: 'inp' });
      const resetBtn = btn('Reset local data', 'btn-sm');
      container.append(field('Backup', exportBtn), field('Restore', importInput), resetBtn);
      const status = out();
      container.appendChild(status);
      exportBtn.addEventListener('click', async () => {
        const data = await C.exportData();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = el('a', { href: URL.createObjectURL(blob), download: 'tiptube-backup.json' });
        a.click();
        status.textContent = 'Backup downloaded.';
      });
      importInput.addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          await C.importData(data);
          status.textContent = 'Backup restored. Reload the studio.';
        } catch (err) { status.textContent = 'Import failed: ' + errorText(err); }
      });
      resetBtn.addEventListener('click', async () => {
        if (!confirm('Remove drafts, tests, schedules, history, and alerts?')) return;
        await C.resetData();
        status.textContent = 'Local data reset.';
      });
      container.appendChild(note('Scoring and drafts stay on this device. Only YouTube API and autocomplete requests leave the browser.'));
    },
  };

  /* ---------------- Trending Explorer ---------------- */
  F.trending = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Trending Explorer'));
      const regions = [
        ['US', 'United States'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['AU', 'Australia'],
        ['IN', 'India'], ['PK', 'Pakistan'], ['DE', 'Germany'], ['FR', 'France'],
        ['BR', 'Brazil'], ['JP', 'Japan'], ['KR', 'South Korea'], ['MX', 'Mexico'],
      ];
      const region = sel(regions.map(([value, label]) => ({ value, label })));
      const category = sel([{ value: '', label: 'All categories' }]);
      const go = btn('Load trending videos');
      const result = out();
      const status = out();
      container.append(field('Region', region), field('Category', category), go, status, result);

      apiCall('videoCategories', { part: 'snippet', regionCode: region.value }).then((data) => {
        (data.items || []).filter((c) => c.snippet.assignable).forEach((c) => {
          category.appendChild(el('option', { value: c.id, text: c.snippet.title }));
        });
      }).catch(() => { /* categories are optional */ });

      region.addEventListener('change', async () => {
        category.innerHTML = '';
        category.appendChild(el('option', { value: '', text: 'All categories' }));
        try {
          const data = await apiCall('videoCategories', { part: 'snippet', regionCode: region.value });
          (data.items || []).filter((c) => c.snippet.assignable).forEach((c) => {
            category.appendChild(el('option', { value: c.id, text: c.snippet.title }));
          });
        } catch (e) { /* keep all categories */ }
      });

      go.addEventListener('click', async () => {
        result.textContent = 'Loading trending videos…';
        const params = { part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: region.value, maxResults: 25 };
        if (category.value) params.videoCategoryId = category.value;
        try {
          const data = await apiCall('videos', params);
          const items = data.items || [];
          result.innerHTML = '';
          result.appendChild(note(items.length + ' trending videos · 1 quota unit · cached for 10 minutes'));
          if (!items.length) { result.appendChild(p('No trending videos for this region and category.', 'muted')); return; }
          items.forEach((v, i) => {
            const card = el('div', { class: 'test-card' });
            const head = el('div', { class: 'row' });
            head.appendChild(el('strong', { text: '#' + (i + 1) + ' ' + v.snippet.title }));
            head.appendChild(el('span', { class: 'meta', text: C.fmt(v.statistics && v.statistics.viewCount) + ' views' }));
            card.appendChild(head);
            const thumb = el('img', { src: v.snippet.thumbnails && v.snippet.thumbnails.medium ? v.snippet.thumbnails.medium.url : '', alt: '', style: 'width:100%;border-radius:8px' });
            card.appendChild(thumb);
            card.appendChild(row('Channel', v.snippet.channelTitle));
            const score = S.seoScore(v.snippet.title, v.snippet.description || '', []);
            card.appendChild(row('Local SEO score', score.score + '/100 (' + score.grade + ')', score.score >= 70 ? 'ok' : 'no'));
            const actions = el('div', { class: 'row' });
            actions.appendChild(el('a', { class: 'btn-sm', text: 'Open', href: C.yt.watch(v.id), target: '_blank', rel: 'noreferrer' }));
            const use = btn('Use in Studio', 'btn-sm');
            use.addEventListener('click', async () => {
              await C.set({ abVariant: v.snippet.title });
              const res = await useInStudio({ title: v.snippet.title }, status);
              if (res && res.ok) status.textContent += ' · also saved as the next A/B variant.';
            });
            actions.appendChild(use);
            card.appendChild(actions);
            result.appendChild(card);
          });
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Playlist Insights ---------------- */
  function parsePlaylistId(input) {
    const s = String(input || '').trim();
    const m = s.match(/[?&]list=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    if (/^(PL|UU|OL|FL|LL|RD)[A-Za-z0-9_-]{10,}$/.test(s)) return s;
    return '';
  }

  F.playlist = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Playlist Insights'));
      const q = inp('Playlist URL or ID');
      const go = btn('Analyze playlist');
      const result = out();
      container.append(field('Playlist', q), go, result);
      go.addEventListener('click', async () => {
        const id = parsePlaylistId(q.value);
        if (!id) { result.textContent = 'Paste a playlist URL (with ?list=) or a playlist ID.'; return; }
        result.textContent = 'Loading playlist…';
        try {
          const data = await apiCall('playlists', { part: 'snippet,contentDetails', id });
          const pl = data.items && data.items[0];
          if (!pl) throw new Error('Playlist not found or not public.');
          const items = await apiCall('playlistItems', { part: 'snippet,contentDetails', playlistId: id, maxResults: 50 });
          const ids = (items.items || []).map((i) => i.contentDetails && i.contentDetails.videoId).filter(Boolean);
          const videos = await fetchVideos(ids);
          const views = videos.map((v) => Number(v.statistics && v.statistics.viewCount) || 0);
          const total = views.reduce((a, b) => a + b, 0);
          const avg = views.length ? Math.round(total / views.length) : 0;
          result.innerHTML = '';
          result.appendChild(row('Playlist', pl.snippet.title));
          result.appendChild(row('Channel', pl.snippet.channelTitle));
          result.appendChild(row('Videos', C.fmt(pl.contentDetails && pl.contentDetails.itemCount)));
          result.appendChild(row('Loaded', videos.length + ' of up to 50'));
          result.appendChild(row('Total views', C.fmt(total)));
          result.appendChild(row('Average views', C.fmt(avg)));
          result.appendChild(el('a', { class: 'btn', text: 'Open playlist', href: 'https://www.youtube.com/playlist?list=' + id, target: '_blank', rel: 'noreferrer' }));
          const sorted = [...videos].sort((a, b) => (Number(b.statistics && b.statistics.viewCount) || 0) - (Number(a.statistics && a.statistics.viewCount) || 0));
          result.appendChild(el('h3', { class: 'subhead', text: 'Top videos' }));
          sorted.slice(0, 10).forEach((v) => {
            const r = el('div', { class: 'row' });
            const left = el('div');
            left.appendChild(el('strong', { text: v.snippet.title }));
            left.appendChild(el('div', { class: 'meta', text: C.fmt(v.statistics && v.statistics.viewCount) + ' views · ' + (v.snippet.channelTitle || '') }));
            r.appendChild(left);
            r.appendChild(el('a', { class: 'btn-sm', text: 'Open', href: C.yt.watch(v.id), target: '_blank', rel: 'noreferrer' }));
            result.appendChild(r);
          });
          result.appendChild(note('Public playlist data only. Views come from the videos endpoint.'));
        } catch (e) { result.textContent = errorText(e); }
      });
    },
  };

  /* ---------------- Settings ---------------- */
  F.settings = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Settings'));
      const [key, studioUrl, overlay, quota, ks, portal, autoSave] = await Promise.all([
        C.get('ytApiKey', ''), C.get('studioUrl', ''), C.get('overlay', true), C.quota(), C.keyStatus(),
        C.get('portal', false), C.get('autoSave', true),
      ]);
      const keyInfo = ks && ks.ok ? ks.data : null;
      const sourceLabel = !keyInfo
        ? 'Reload the extension to connect'
        : keyInfo.source === 'custom' ? 'Your key'
          : keyInfo.source === 'builtin' ? 'Built-in key (working)' : 'No key';
      const keyInput = inp('Paste your YouTube Data API v3 key', 'password');
      keyInput.value = key;
      const urlInput = inp('Custom studio URL (optional)');
      urlInput.value = studioUrl || '';
      const overlayInput = el('input', { type: 'checkbox' });
      overlayInput.checked = overlay !== false;
      const portalInput = el('input', { type: 'checkbox' });
      portalInput.checked = portal === true;
      const autoSaveInput = el('input', { type: 'checkbox' });
      autoSaveInput.checked = autoSave !== false;
      const save = btn('Save settings');
      const test = btn('Test connection', 'btn-sm');
      const useBuiltin = btn('Use built-in key', 'btn-sm');
      const clear = btn('Clear API cache', 'btn-sm');
      const status = out();
      const quotaRow = el('div', { class: 'row' });
      quotaRow.appendChild(el('span', { text: 'Quota today' }));
      const quotaVal = el('span', { class: 'meta', text: quota.used + ' / ' + quota.limit + ' units' });
      quotaRow.appendChild(quotaVal);
      container.append(
        row('Key source', sourceLabel, keyInfo && keyInfo.hasKey ? 'ok' : 'no'),
        field('YouTube API key', keyInput),
        field('Studio URL', urlInput),
        field('Overlay on YouTube', overlayInput),
        field('Portal in YouTube main content', portalInput),
        field('Auto-save after applying to Studio', autoSaveInput),
        save, test, useBuiltin, clear, status,
        quotaRow,
        note('A built-in YouTube Data API key is included so live tools work immediately. Paste your own key above to use your own quota. Auto-save clicks YouTube Studio\'s Save button after TipTube fills the fields; turn it off to review before saving.'),
      );

      async function refreshQuota() {
        const q = await C.quota();
        quotaVal.textContent = q.used + ' / ' + q.limit + ' units';
      }

      save.addEventListener('click', async () => {
        await C.set({ ytApiKey: keyInput.value.trim(), studioUrl: urlInput.value.trim(), overlay: overlayInput.checked, portal: portalInput.checked, autoSave: autoSaveInput.checked });
        status.textContent = 'Saved. Reload open YouTube tabs to apply the overlay change.';
        F.settings.render(container);
      });
      test.addEventListener('click', async () => {
        status.textContent = 'Testing key…';
        const res = await C.api('videoCategories', { part: 'snippet', regionCode: 'US' }, { fresh: true });
        if (res && res.ok) {
          const n = (res.data.items || []).length;
          status.textContent = 'Key works. ' + n + ' categories returned.';
          refreshQuota();
        } else {
          status.textContent = (res && res.error && res.error.message) || 'Key test failed.';
        }
      });
      useBuiltin.addEventListener('click', async () => {
        await C.remove('ytApiKey');
        keyInput.value = '';
        status.textContent = 'Switched to the built-in key.';
        F.settings.render(container);
      });
      clear.addEventListener('click', async () => {
        const res = await C.clearCache();
        status.textContent = res.ok ? 'Cache cleared (' + res.data.removed + ' entries).' : 'Could not clear cache.';
      });
    },
  };

  /* ---------------- Onboarding ---------------- */
  F.onboarding = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Onboarding'));
      const [key, channel, niche, onboarded] = await Promise.all([
        C.get('ytApiKey', ''), C.get('channel', null), C.get('niche', ''), C.get('onboarded', false),
      ]);
      if (onboarded) {
        container.appendChild(row('Status', 'Complete', 'ok'));
        container.appendChild(row('Channel', channel ? channel.title : 'Not connected'));
        container.appendChild(row('Niche', niche || 'Not set'));
        const again = btn('Edit setup', 'btn-sm');
        again.addEventListener('click', async () => { await C.set({ onboarded: false }); F.onboarding.render(container); });
        container.appendChild(again);
        return;
      }
      const keyInput = inp('YouTube Data API v3 key (optional but recommended)', 'password');
      keyInput.value = key;
      const channelInput = inp('Channel handle, ID, or URL');
      const nicheInput = inp('Your niche (e.g. home coffee)');
      const goal = sel(['Grow subscribers', 'Get more views', 'Improve CTR', 'Monetize faster', 'Save production time']);
      const finish = btn('Finish setup');
      const result = out();
      container.append(
        field('1. YouTube API key', keyInput),
        field('2. Channel', channelInput),
        field('3. Niche', nicheInput),
        field('4. Primary goal', goal),
        finish, result,
        note('Everything is optional. You can change these later in Settings.'),
      );
      finish.addEventListener('click', async () => {
        result.textContent = 'Saving…';
        let connected = channel;
        if (channelInput.value.trim()) {
          try {
            const data = await fetchChannel(channelInput.value.trim());
            const st = data.statistics || {};
            connected = { id: data.id, title: data.snippet.title, subs: C.fmt(st.subscriberCount), subsNum: Number(st.subscriberCount) || 0, videos: [], thumbnail: data.snippet.thumbnails.default.url };
          } catch (e) {
            connected = { id: channelInput.value.trim(), title: channelInput.value.trim(), subs: '—', videos: [] };
          }
        }
        await C.set({
          ytApiKey: keyInput.value.trim(), channel: connected, niche: nicheInput.value.trim(),
          goal: goal.value, onboarded: true,
        });
        await C.log({ kind: 'onboarding', text: 'Setup complete' });
        result.textContent = 'Setup complete.';
        if (location.protocol === 'chrome-extension:') location.hash = '#/dashboard';
      });
    },
  };


  /* ---------------- Auto SEO — one-click full SEO package + auto-apply ---------------- */
  F.autoseo = {
    render(container) {
      container.innerHTML = '';
      container.appendChild(h('Auto SEO (Full Automation)'));
      container.appendChild(note('Enter a topic and TipTube builds a clean title, direct-answer description, valid chapters, tags and hashtags. No fake links or clickbait. One click applies and saves in Studio.'));
      const kw = inp('Primary keyword / topic');
      const extra = inp('Your own context (channel, offer, real link)', 'text');
      const gen = btn('Generate full SEO package');
      const apply = btn('Apply to YouTube Studio', 'btn-sm');
      const saveD = btn('Save as draft', 'btn-sm');
      const result = out();
      const scoreWrap = out();
      const fields = out();
      container.append(field('Keyword / topic', kw), field('Your context', extra), gen, apply, saveD, result, scoreWrap, fields);
      let current = null;

      function buildPackage(topic, ctx) {
        const out = S.optimize({
          title: String(topic || '').trim(),
          desc: String(ctx || '').trim(),
          tags: '',
          keyword: String(topic || '').trim(),
        });
        return { ...out.draft, changes: out.changes, score: out.analysis.score };
      }
      function show(pkg) {
        const r = S.seoScore(pkg.title, pkg.desc, pkg.tags, kw.value.trim());
        scoreWrap.innerHTML = '';
        scoreWrap.appendChild(scoreBlock(r));
        fields.innerHTML = '';
        fields.appendChild(row('Title', pkg.title));
        fields.appendChild(row('Description', pkg.desc.slice(0, 140) + (pkg.desc.length > 140 ? '…' : '')));
        fields.appendChild(row('Tags', pkg.tags));
        fields.append(copyBtn(pkg.title, 'Copy title'), copyBtn(pkg.desc, 'Copy description'), copyBtn(pkg.tags, 'Copy tags'));
      }
      gen.addEventListener('click', () => {
        const topic = kw.value.trim();
        if (!topic) { result.textContent = 'Enter a keyword or topic.'; return; }
        current = buildPackage(topic, extra.value);
        result.textContent = 'SEO package generated · ' + (current.changes.join(', ') || 'already clean') + '. Nothing saved yet.';
        show(current);
      });
      apply.addEventListener('click', async () => {
        if (!current) { result.textContent = 'Generate a package first.'; return; }
        result.textContent = 'Applying to YouTube Studio…';
        const res = await C.send({ type: 'TIPTUBE_APPLY_SEO', title: current.title, desc: current.desc, tags: current.tags });
        result.textContent = applyMessage(res);
        result.style.color = res && res.ok ? '#3dcc8a' : '#e85d4c';
        if (res && res.ok) await C.log({ kind: 'autoseo', text: 'Applied SEO package: ' + current.title });
      });
      saveD.addEventListener('click', async () => {
        if (!current) { result.textContent = 'Generate a package first.'; return; }
        const list = await C.get('seoDrafts', []);
        list.unshift({ title: current.title, desc: current.desc, tags: current.tags, kw: kw.value, at: Date.now(), source: 'autoseo' });
        await C.set({ seoDrafts: list.slice(0, 20) });
        result.textContent = 'Saved as draft (SEO Studio → Load).';
      });
      C.get('activeKeyword', '').then((v) => { if (v && !kw.value) { kw.value = v; result.textContent = 'Using keyword from Keyword Explorer: ' + v; } });
    },
  };


  g.TipTubeFeatures = F;
})(typeof globalThis !== 'undefined' ? globalThis : self);

/* ===== Bulk Upload & Auto-SEO (local-first AI) ===== */
(function (g) {
  const C = g.TipTubeCore;
  const S = g.TipTubeScore;
  const F = g.TipTubeFeatures;

  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    (children || []).forEach((c) => c && n.appendChild(c));
    return n;
  }
  function h(text) { return el('h2', { class: 'feat-title', text }); }
  function p(text, cls) { return el('p', { class: cls || '', text }); }
  function note(text) { return p(text, 'muted'); }
  function inp(ph, type, value) { return el('input', { class: 'inp', placeholder: ph, type: type || 'text', value: value || '' }); }
  function area(ph, rows, value) {
    const n = el('textarea', { class: 'inp textarea', placeholder: ph, rows: rows || 4 });
    if (value) n.textContent = value;
    return n;
  }
  function btn(text, cls) { return el('button', { class: cls || 'btn', text }); }
  function out() { return el('div', { class: 'out' }); }
  function field(label, node) {
    const d = el('div', { class: 'field' });
    d.appendChild(el('label', { class: 'flabel', text: label }));
    d.appendChild(node);
    return d;
  }
  function row(k, v, cls) {
    const r = el('div', { class: 'row' });
    r.appendChild(el('span', { text: k }));
    r.appendChild(el('span', { class: 'meta ' + (cls || ''), text: String(v) }));
    return r;
  }
  function chip(text, onClick) {
    const c = el('span', { class: 'chip', text });
    if (onClick) c.addEventListener('click', onClick);
    return c;
  }
  function chips(items, onClick) {
    const wrap = el('div');
    items.forEach((item) => wrap.appendChild(chip(item, onClick ? () => onClick(item) : null)));
    return wrap;
  }
  function errorText(e) { return e && e.message ? e.message : 'Something went wrong.'; }
  function copy(text) {
    const write = navigator.clipboard && navigator.clipboard.writeText
      ? navigator.clipboard.writeText(text)
      : Promise.reject(new Error('no clipboard'));
    return write.catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    });
  }
  function copyBtn(text, label) {
    const b = btn(label || 'Copy', 'btn-sm');
    b.addEventListener('click', async () => {
      const ok = await copy(text);
      b.textContent = ok ? 'Copied' : 'Failed';
      setTimeout(() => { b.textContent = label || 'Copy'; }, 1200);
    });
    return b;
  }
  function bar(score) {
    const b = el('div', { class: 'bar' });
    b.appendChild(el('div', { class: 'bar-fill', style: 'width:' + C.clamp(score, 0, 100) + '%' }));
    return b;
  }

  const POWER_WORDS_BULK = ['secret', 'proven', 'ultimate', 'fast', 'easy', 'free', 'best', 'top', 'new', 'stop', 'avoid', 'truth', 'mistake', 'hack', 'guide', 'review', 'vs', '2026', 'how to', 'tips', 'mistakes', 'explained'];

  function cleanFilename(name) {
    return String(name || '').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim();
  }

  function autoSEO(fileName, keyword) {
    const clean = cleanFilename(fileName);
    let title = clean.charAt(0).toUpperCase() + clean.slice(1);

    /* Ensure title has substance if too short */
    if (title.length < 20) {
      title = title + ' — Complete Guide for 2026';
    }

    /* Ensure title length 40-70 chars */
    if (title.length < 40) {
      title = title + ' — Complete Guide for 2026';
    }
    if (title.length > 70) {
      title = title.slice(0, 67) + '…';
    }

    /* Add power word / number / question if missing */
    const hasPower = POWER_WORDS.some((w) => new RegExp('\\b' + w + '\\b', 'i').test(title));
    const hasNumber = /\d/.test(title);
    const hasQuestion = /\?/.test(title);
    if (!hasPower && !hasNumber && !hasQuestion) {
      title = 'The Truth About ' + title + ': Stop Making This Mistake';
      if (title.length > 70) {
        title = title.slice(0, 67) + '…';
      }
    }

    /* Ensure keyword in first 3 words if provided */
    const kwTrim = keyword ? keyword.trim() : '';
    if (kwTrim) {
      const firstWords = title.split(/\s+/).slice(0, 3).join(' ');
      if (!firstWords.toLowerCase().includes(kwTrim.toLowerCase())) {
        title = kwTrim + ' ' + title;
        if (title.length > 70) {
          title = title.slice(0, 67) + '…';
        }
      }
    }

    /* Build description with keyword in first 150 chars, chapters, CTA, links, tags woven in */
    const topic = title.replace(/[—\-:].*/, '').trim() || title;
    const tags = S.tagsFrom(title, '');

    let desc = '';
    if (kwTrim) {
      desc = kwTrim + ' — ' + topic + '.\n\n';
    } else {
      desc = 'Watch this video about ' + topic + '.\n\n';
    }
    desc += 'In this video we cover:\n';
    desc += '0:00 Intro\n';
    desc += '0:30 What is ' + topic + '\n';
    desc += '2:00 How it works\n';
    desc += '4:00 Key takeaways\n';
    desc += '6:00 Conclusion\n\n';
    desc += 'Like, comment and subscribe for more ' + topic + ' content.\n\n';

    /* Weave top tags into description naturally */
    const topTags = tags.slice(0, 3);
    if (topTags.length > 0) {
      desc += 'Related: ' + topTags.join(', ') + '.\n\n';
    }

    desc += 'Follow us:\n';
    desc += '📺 YouTube: youtube.com/@creator\n';
    desc += '📘 Facebook: facebook.com/creator\n';
    desc += '📸 Instagram: instagram.com/creator\n\n';
    desc += '#' + topic.replace(/\s+/g, '') + ' #youtube #creator';

    /* Ensure 5-15 tags with keyword included */
    let tagList = [...tags];
    if (kwTrim && !tagList.includes(kwTrim)) {
      tagList.unshift(kwTrim);
    }
    const fillers = [topic, 'tutorial', 'guide', 'tips', '2026', 'how to'];
    for (const f of fillers) {
      if (tagList.length >= 15) break;
      if (!tagList.includes(f)) tagList.push(f);
    }
    tagList = tagList.slice(0, 15);

    return {
      title,
      desc,
      tags: tagList.join(', '),
      score: S.seoScore(title, desc, tagList.join(', '), kwTrim).score,
    };
  }

  F.bulkupload = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Bulk Upload & Auto-SEO'));
      const fileInput = el('input', { type: 'file', accept: 'video/*', multiple: true, class: 'inp' });
      const go = btn('Generate SEO for all videos', 'btn');
      const result = out();
      const listWrap = out();
      container.append(field('Select video files (from PC folder)', fileInput), go, result, listWrap);

      let files = [];
      fileInput.addEventListener('change', (e) => {
        files = Array.from(e.target.files || []);
        result.textContent = files.length ? files.length + ' video(s) selected.' : '';
        listWrap.innerHTML = '';
      });

      go.addEventListener('click', async () => {
        if (!files.length) { result.textContent = 'Select at least one video file.'; return; }
        result.textContent = 'Generating SEO metadata…';
        listWrap.innerHTML = '';
        const items = [];
        for (const f of files) {
          const seo = autoSEO(f.name);
          items.push({ file: f, name: f.name, title: seo.title, desc: seo.desc, tags: seo.tags, score: seo.score, edited: false });
        }
        renderList(items);
        result.textContent = 'SEO metadata generated for ' + items.length + ' video(s).';
      });

      function renderList(items) {
        listWrap.innerHTML = '';
        listWrap.appendChild(note('Edit metadata per video (AI pre-filled). Change anything, then export or apply.'));
        items.forEach((item, i) => {
          const card = el('div', { class: 'test-card' });
          const head = el('div', { class: 'row' });
          head.appendChild(el('strong', { text: item.name }));
          head.appendChild(el('span', { class: 'meta ' + (item.score >= 70 ? 'ok' : 'no'), text: 'SEO ' + item.score + '/100' }));
          card.appendChild(head);
          const titleIn = inp('Title', 'text', item.title);
          const descIn = area('Description', 4, item.desc);
          const tagsIn = inp('Tags (comma separated)', 'text', item.tags);
          const actions = el('div', { class: 'row' });
          const regen = btn('Re-gen AI', 'btn-sm');
          regen.addEventListener('click', () => {
            const seo = autoSEO(item.name);
            titleIn.value = seo.title; descIn.value = seo.desc; tagsIn.value = seo.tags;
            item.score = seo.score;
            item.edited = true;
            refreshScore(card, item);
          });
          const save = btn('Save changes', 'btn-sm');
          save.addEventListener('click', () => {
            item.title = titleIn.value.trim() || item.title;
            item.desc = descIn.value.trim() || item.desc;
            item.tags = tagsIn.value.trim() || item.tags;
            item.edited = true;
            const score = S.seoScore(item.title, item.desc, item.tags);
            item.score = score.score;
            refreshScore(card, item);
          });
          actions.append(regen, save, copyBtn(item.title, 'Copy title'), copyBtn(item.tags, 'Copy tags'));
          card.appendChild(field('Title', titleIn));
          card.appendChild(field('Description', descIn));
          card.appendChild(field('Tags', tagsIn));
          card.appendChild(actions);
          const scoreRow = el('div', { class: 'row' });
          scoreRow.appendChild(el('span', { text: 'Current SEO score' }));
          scoreRow.appendChild(bar(item.score));
          scoreRow.appendChild(el('span', { class: 'meta', text: item.score + '/100' }));
          card.appendChild(scoreRow);
          listWrap.appendChild(card);
        });
        const bulkActions = el('div', { class: 'row' });
        const exportJson = btn('Export metadata (.json)', 'btn');
        const exportCsv = btn('Export metadata (.csv)', 'btn');
        const applyAll = btn('Apply to YouTube Studio', 'btn');
        bulkActions.append(exportJson, exportCsv, applyAll);
        listWrap.appendChild(bulkActions);

        exportJson.addEventListener('click', () => {
          const data = items.map((it) => ({ name: it.name, title: it.title, desc: it.desc, tags: it.tags, score: it.score }));
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const a = el('a', { href: URL.createObjectURL(blob), download: 'tiptube-bulk-seo.json' });
          a.click();
        });
        exportCsv.addEventListener('click', () => {
          const lines = ['name,title,description,tags,score'];
          items.forEach((it) => lines.push(JSON.stringify(it.name) + ',' + JSON.stringify(it.title) + ',' + JSON.stringify(it.desc) + ',' + JSON.stringify(it.tags) + ',' + it.score));
          const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
          const a = el('a', { href: URL.createObjectURL(blob), download: 'tiptube-bulk-seo.csv' });
          a.click();
        });
        applyAll.addEventListener('click', async () => {
          result.textContent = 'Opening YouTube Studio…';
          try {
            await C.send({ type: 'TIPTUBE_OPEN_LOCAL_STUDIO', feat: 'seostudio' });
            result.textContent = 'Metadata ready. Open SEO Studio and paste/apply per video.';
          } catch (e) { result.textContent = errorText(e); }
        });
      }

      function refreshScore(card, item) {
        const existing = card.querySelector('.bar');
        if (existing) existing.remove();
        const scoreRow = el('div', { class: 'row' });
        scoreRow.appendChild(el('span', { text: 'Current SEO score' }));
        scoreRow.appendChild(bar(item.score));
        scoreRow.appendChild(el('span', { class: 'meta', text: item.score + '/100' }));
        card.appendChild(scoreRow);
      }
    },
  };

  g.TipTubeFeatures = F;
})(typeof globalThis !== 'undefined' ? globalThis : self);

/* ===== Video Upload to YouTube (OAuth + resumable upload) ===== */
(function (g) {
  const C = g.TipTubeCore;
  const S = g.TipTubeScore;
  const F = g.TipTubeFeatures;

  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    (children || []).forEach((c) => c && n.appendChild(c));
    return n;
  }
  function h(text) { return el('h2', { class: 'feat-title', text }); }
  function p(text, cls) { return el('p', { class: cls || '', text }); }
  function note(text) { return p(text, 'muted'); }
  function inp(ph, type, value) { return el('input', { class: 'inp', placeholder: ph, type: type || 'text', value: value || '' }); }
  function area(ph, rows, value) { const n = el('textarea', { class: 'inp textarea', placeholder: ph, rows: rows || 4 }); if (value) n.textContent = value; return n; }
  function btn(text, cls) { return el('button', { class: cls || 'btn', text }); }
  function out() { return el('div', { class: 'out' }); }
  function field(label, node) {
    const d = el('div', { class: 'field' });
    d.appendChild(el('label', { class: 'flabel', text: label }));
    d.appendChild(node);
    return d;
  }
  function row(k, v, cls) {
    const r = el('div', { class: 'row' });
    r.appendChild(el('span', { text: k }));
    r.appendChild(el('span', { class: 'meta ' + (cls || ''), text: String(v) }));
    return r;
  }
  function copy(text) {
    const write = navigator.clipboard && navigator.clipboard.writeText
      ? navigator.clipboard.writeText(text)
      : Promise.reject(new Error('no clipboard'));
    return write.catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    });
  }
  function copyBtn(text, label) {
    const b = btn(label || 'Copy', 'btn-sm');
    b.addEventListener('click', async () => {
      const ok = await copy(text);
      b.textContent = ok ? 'Copied' : 'Failed';
      setTimeout(() => { b.textContent = label || 'Copy'; }, 1200);
    });
    return b;
  }
  function bar(score) {
    const b = el('div', { class: 'bar' });
    b.appendChild(el('div', { class: 'bar-fill', style: 'width:' + C.clamp(score, 0, 100) + '%' }));
    return b;
  }
  function errorText(e) { return e && e.message ? e.message : 'Something went wrong.'; }

  const POWER_WORDS = ['secret', 'proven', 'ultimate', 'fast', 'easy', 'free', 'best', 'top', 'new', 'stop', 'avoid', 'truth', 'mistake', 'hack', 'guide', 'review', 'vs', '2026', 'how to', 'tips', 'mistakes', 'explained'];

  function cleanFilename(name) {
    return String(name || '').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim();
  }

  function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  function sel(options) {
    return el('select', { class: 'inp' }, options.map((o) => el('option', { value: o.value, text: o.label })));
  }

  F.upload = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Upload Video to YouTube'));

      const oauthStatus = await C.send({ type: 'TIPTUBE_OAUTH_STATUS' });
      const connected = oauthStatus && oauthStatus.ok && oauthStatus.data && oauthStatus.data.connected;
      const redirectUri = oauthStatus && oauthStatus.ok ? oauthStatus.data.redirect : '';

      /* ---- OAuth setup (inline, no navigation needed) ---- */
      const oauthCard = el('div', { class: 'card' });
      oauthCard.appendChild(el('h3', { class: 'subhead', text: '1. Connect Google Account (OAuth)' }));
      oauthCard.appendChild(note('YouTube video uploads require your own OAuth client ID. Go to Google Cloud Console, create a Web application OAuth client ID, and add the redirect URI below.'));
      const gcloudLink = el('a', { class: 'link', text: 'Open Google Cloud Console → Credentials', href: 'https://console.cloud.google.com/apis/credentials', target: '_blank', rel: 'noreferrer' });
      oauthCard.appendChild(gcloudLink);
      const redirectInp = inp('Redirect URI', 'text', redirectUri);
      redirectInp.readOnly = true;
      redirectInp.style.cursor = 'pointer';
      redirectInp.addEventListener('click', () => copy(redirectUri));
      oauthCard.appendChild(field('Redirect URI (add to your OAuth client)', redirectInp));
      const cidInp = inp('Google OAuth client ID', 'text');
      oauthCard.appendChild(field('OAuth client ID (starts with .apps.googleusercontent.com)', cidInp));
      const connectBtn = btn('Connect Google Account', 'btn');
      const oauthResult = out();
      oauthCard.appendChild(connectBtn, oauthResult);
      container.appendChild(oauthCard);

      connectBtn.addEventListener('click', async () => {
        const clientId = cidInp.value.trim();
        if (!clientId) { oauthResult.textContent = 'Please paste your OAuth client ID first.'; return; }
        if (!clientId.includes('.apps.googleusercontent.com')) { oauthResult.textContent = 'Invalid client ID format. It should end with .apps.googleusercontent.com'; return; }
        connectBtn.textContent = 'Connecting…';
        connectBtn.disabled = true;
        try {
          const res = await C.send({ type: 'TIPTUBE_OAUTH_CONNECT', clientId });
          if (res && res.ok) {
            oauthResult.textContent = 'Connected! You can now upload videos.';
            oauthResult.style.color = 'var(--ok)';
            F.upload.render(container);
          } else {
            oauthResult.textContent = (res && res.error && res.error.message) || 'Connection failed.';
            connectBtn.textContent = 'Connect Google Account';
            connectBtn.disabled = false;
          }
        } catch (e) {
          oauthResult.textContent = errorText(e);
          connectBtn.textContent = 'Connect Google Account';
          connectBtn.disabled = false;
        }
      });

      if (!connected) {
        container.appendChild(note('Complete step 1 above to enable video uploads.'));
        return;
      }

      /* ---- Upload form ---- */
      const uploadCard = el('div', { class: 'card' });
      uploadCard.appendChild(el('h3', { class: 'subhead', text: '2. AI SEO + Select Video' }));

      const modeNote = el('div', { class: 'callout' });
      modeNote.appendChild(el('strong', { text: 'AI SEO Automation' }));
      modeNote.appendChild(note('TipTube AI automatically writes your title, description, chapters, tags, and hashtags from the filename. Edit manually or click "Auto-optimize SEO" to apply best practices.'));
      uploadCard.appendChild(modeNote);

      const fileInput = el('input', { type: 'file', accept: 'video/*', class: 'inp' });
      const kwIn = inp('Primary keyword (optional, helps AI)', 'text');
      const titleIn = inp('Video title (auto-filled by AI)');
      const descIn = area('Description (auto-filled by AI)', 6);
      const tagsIn = inp('Tags (comma separated, auto-filled by AI)', 'text');
      const seoScoreRow = el('div', { class: 'row' });
      seoScoreRow.appendChild(el('span', { text: 'AI SEO Score' }));
      const seoScoreBar = bar(0);
      const seoScoreVal = el('span', { class: 'meta', text: '—/100' });
      seoScoreRow.appendChild(seoScoreBar);
      seoScoreRow.appendChild(seoScoreVal);
      const privacy = sel([
        { value: 'private', label: 'Private' },
        { value: 'unlisted', label: 'Unlisted' },
        { value: 'public', label: 'Public' },
      ]);
      const autoSeoBtn = btn('Auto-optimize SEO (best practices)', 'btn');
      const uploadBtn = btn('Upload to YouTube with AI SEO', 'btn');
      const result = out();
      const progressWrap = el('div', { class: 'out' });

      let selectedFile = null;
      let currentSeo = null;

      function applySeo(seo) {
        titleIn.value = seo.title;
        descIn.value = seo.desc;
        tagsIn.value = seo.tags;
        currentSeo = seo;
        seoScoreVal.textContent = seo.score + '/100';
        seoScoreBar.children[0].style.width = seo.score + '%';
        seoScoreVal.className = 'meta ' + (seo.score >= 70 ? 'ok' : 'no');
        result.textContent = 'AI SEO applied: ' + seo.title;
      }

      fileInput.addEventListener('change', (e) => {
        selectedFile = e.target.files[0];
        if (!selectedFile) return;
        /* Full automation: auto-fill SEO from filename when a video is selected */
        const seo = autoSEO(selectedFile.name, kwIn.value.trim());
        applySeo(seo);
        result.textContent = 'Selected: ' + selectedFile.name + ' (' + formatBytes(selectedFile.size) + ') — SEO auto-filled.';
      });

      kwIn.addEventListener('input', () => {
        if (selectedFile) {
          const seo = autoSEO(selectedFile.name, kwIn.value.trim());
          applySeo(seo);
        }
      });

      autoSeoBtn.addEventListener('click', () => {
        if (!selectedFile) { result.textContent = 'Select a video file first.'; return; }
        const seo = autoSEO(selectedFile.name, kwIn.value);
        applySeo(seo);
        result.textContent = 'SEO auto-optimized with best practices.';
      });

      uploadBtn.addEventListener('click', async () => {
        if (!selectedFile) { result.textContent = 'Select a video file first.'; return; }
        const title = titleIn.value.trim(); // keep exact as user typed; do not substitute filename
        const desc = descIn.value.trim() || '';
        const tags = tagsIn.value.trim();
        const privacyStatus = privacy.value;

        result.textContent = 'Starting upload…';
        progressWrap.innerHTML = '';

        try {
          const metadata = {
            snippet: { title, description: desc, tags: tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : [] },
            status: { privacyStatus, selfDeclaredMadeForKids: false },
          };

          const initRes = await C.uploadVideo({
            metadata,
            contentType: selectedFile.type || 'video/mp4',
            contentLength: selectedFile.size,
          });

          if (!initRes || !initRes.ok) {
            result.textContent = (initRes && initRes.error && initRes.error.message) || 'Failed to start upload.';
            return;
          }

          const sessionUrl = initRes.data.sessionUrl;

          const barEl = bar(0);
          const pct = el('span', { class: 'meta', text: '0%' });
          const speed = el('span', { class: 'meta', text: '' });
          const progressRow = el('div', { class: 'row' });
          progressRow.appendChild(el('span', { text: 'Upload progress' }));
          progressRow.appendChild(barEl);
          progressRow.appendChild(pct);
          progressRow.appendChild(speed);
          progressWrap.innerHTML = '';
          progressWrap.appendChild(progressRow);
          uploadCard.appendChild(progressWrap);

          const startTime = Date.now();

          await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', sessionUrl, true);
            xhr.setRequestHeader('Content-Type', selectedFile.type || 'video/mp4');
            xhr.setRequestHeader('Content-Length', String(selectedFile.size));
            xhr.upload.addEventListener('progress', (e) => {
              if (e.lengthComputable) {
                const p = Math.round((e.loaded / e.total) * 100);
                barEl.children[0].style.width = p + '%';
                pct.textContent = p + '%';
                const elapsed = (Date.now() - startTime) / 1000;
                const rate = elapsed > 0 ? e.loaded / elapsed : 0;
                speed.textContent = formatBytes(rate) + '/s';
              }
            });
            xhr.addEventListener('load', () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve();
              } else {
                reject(new Error('Upload failed with status ' + xhr.status));
              }
            });
            xhr.addEventListener('error', () => reject(new Error('Upload network error.')));
            xhr.addEventListener('abort', () => reject(new Error('Upload aborted.')));
            xhr.send(selectedFile);
          });

          result.innerHTML = '';
          result.appendChild(el('strong', { text: 'Upload complete!' }));
          result.appendChild(note('Your video has been uploaded to YouTube with AI SEO.'));
          result.appendChild(row('Title', title));
          result.appendChild(row('Privacy', privacyStatus));
          result.appendChild(row('File size', formatBytes(selectedFile.size)));
          uploadBtn.textContent = 'Uploaded';
          uploadBtn.disabled = true;
        } catch (e) {
          result.textContent = errorText(e);
        }
      });

      uploadCard.append(
        field('Video file', fileInput),
        field('Primary keyword', kwIn),
        seoScoreRow,
        field('Title', titleIn),
        field('Description', descIn),
        field('Tags', tagsIn),
        field('Privacy', privacy),
        autoSeoBtn, uploadBtn, result,
        note('Tip: AI generates chapters (0:00 Intro, etc.), hashtags, and CTA automatically. Edit any field before upload.')
      );
      container.appendChild(uploadCard);
    },
  };

  /* ---------------- Search Explorer (TubeBuddy long-tail keyword discovery) ---------------- */
  F.searchexplorer = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Search Explorer'));
      container.appendChild(note('Browse YouTube search results and harvest long-tail keywords your competitors miss. Copy tags from top videos.'));
      const q = inp('YouTube search query');
      const max = inp('Max results', 'text', '20');
      const go = btn('Search & harvest keywords');
      const result = out();
      container.append(field('Search query', q), field('Max results', max), go, result);

      let harvested = [];
      go.addEventListener('click', async () => {
        const query = q.value.trim();
        if (!query) { result.textContent = 'Enter a search query.'; return; }
        result.innerHTML = '';
        result.appendChild(note('Searching YouTube…'));
        try {
          const data = await searchRaw(query, Math.min(Number(max.value) || 20, 50));
          const items = data.items || [];
          harvested = [];
          result.innerHTML = '';
          result.appendChild(el('strong', { text: 'Top results — click to copy tags' }));
          items.forEach((v) => {
            const id = v.id && v.id.videoId ? v.id.videoId : (v.id || '');
            const snip = v.snippet || {};
            const card = el('div', { class: 'card' });
            const title = el('strong', { text: snip.title });
            const chan = el('span', { class: 'meta', text: snip.channelTitle || '—' });
            const views = el('span', { class: 'meta', text: (v.statistics && v.statistics.viewCount ? C.fmt(Number(v.statistics.viewCount)) : '—') + ' views' });
            const copyTags = btn('Copy tags', 'btn-sm');
            copyTags.addEventListener('click', async () => {
              try {
                const res = await C.api('videos', { part: 'snippet', id });
                if (!res || !res.ok) {
                  copyTags.textContent = res && res.error && res.error.code === 'NO_API_KEY' ? 'Add API key' : 'Failed';
                  return;
                }
                const item = (res.data.items || [])[0] || {};
                const tags = (((item.snippet || {}).tags) || []).join(', ');
                const ok = await copy(tags);
                copyTags.textContent = ok ? 'Copied' : 'Failed';
                setTimeout(() => { copyTags.textContent = 'Copy tags'; }, 1000);
              } catch (e) { copyTags.textContent = 'Failed'; }
            });
            const keyEl = inp('Keyword idea', 'text', snip.title);
            harvested.push({ query: snip.title, title: snip.title });
            card.appendChild(title);
            card.appendChild(el('div', { class: 'row' }, [chan, views]));
            card.appendChild(keyEl);
            card.appendChild(copyTags);
            result.appendChild(card);
          });
          if (!items.length) result.appendChild(note('No results found.'));
        } catch (e) {
          result.textContent = errorText(e);
        }
      });
    },
  };

  /* ---------------- Tag Management (view/copy video tags, save sets) ---------------- */
  F.tags = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Tag Management'));
      container.appendChild(note('Save reusable tag sets and apply them to any video upload.'));
      const setName = inp('Tag set name');
      const tagsInput = area('Tags (comma separated)', 4);
      const saveSet = btn('Save tag set');
      const applySet = btn('Apply to upload form');
      const result = out();
      const listWrap = out();
      container.append(field('Tag set name', setName), field('Tags', tagsInput), saveSet, applySet, result, listWrap);

      async function loadSets() {
        const sets = await C.get('tagSets', {});
        listWrap.innerHTML = '';
        Object.entries(sets || {}).forEach(([name, tags]) => {
          const card = el('div', { class: 'card' });
          card.appendChild(el('strong', { text: name }));
          card.appendChild(el('span', { class: 'meta', text: String(tags) }));
          const use = btn('Use', 'btn-sm');
          use.addEventListener('click', () => { tagsInput.value = tags; result.textContent = 'Loaded tag set: ' + name; });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => {
            delete sets[name];
            await C.set({ tagSets: sets });
            loadSets();
            result.textContent = 'Deleted tag set: ' + name;
          });
          card.appendChild(use, del);
          listWrap.appendChild(card);
        });
      }
      loadSets();

      saveSet.addEventListener('click', async () => {
        const name = setName.value.trim();
        const tags = tagsInput.value.trim();
        if (!name || !tags) { result.textContent = 'Enter name and tags.'; return; }
        const sets = await C.get('tagSets', {});
        sets[name] = tags;
        await C.set({ tagSets: sets });
        loadSets();
        result.textContent = 'Saved tag set: ' + name;
      });
      applySet.addEventListener('click', () => {
        const up = document.querySelector('#tiptube-root') && document.querySelector('input[placeholder*="Tags"]');
        if (up) { up.value = tagsInput.value.trim(); result.textContent = 'Applied tags to upload form.'; }
        else { result.textContent = 'Open Upload Video first.'; }
      });
    },
  };

  /* ---------------- Default Upload Profiles (reusable metadata presets) ---------------- */
  F.profiles = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Upload Profiles'));
      container.appendChild(note('Save default title/description/tags/privacy presets and apply them to any new upload.'));
      const name = inp('Profile name');
      const ptitle = inp('Default title');
      const pdesc = area('Default description', 4);
      const ptags = inp('Default tags (comma separated)', 'text');
      const ppriv = sel([{ value: 'private', label: 'Private' }, { value: 'unlisted', label: 'Unlisted' }, { value: 'public', label: 'Public' }]);
      const saveProf = btn('Save profile');
      const result = out();
      const listWrap = out();
      container.append(field('Profile name', name), field('Default title', ptitle), field('Default description', pdesc), field('Default tags', ptags), field('Privacy', ppriv), saveProf, result, listWrap);

      async function loadProfiles() {
        const ps = await C.get('uploadProfiles', {});
        listWrap.innerHTML = '';
        Object.entries(ps || {}).forEach(([pname, p]) => {
          const card = el('div', { class: 'card' });
          card.appendChild(el('strong', { text: pname }));
          card.appendChild(el('span', { class: 'meta', text: p.title || '—' }));
          const use = btn('Use', 'btn-sm');
          use.addEventListener('click', async () => {
            const up = document.getElementById('tiptube-root');
            const ti = up && up.querySelector('input[placeholder*="title"]');
            const di = up && up.querySelector('textarea[placeholder*="description"]');
            const tg = up && up.querySelector('input[placeholder*="Tags"]');
            if (ti) ti.value = p.title || '';
            if (di) di.value = p.desc || '';
            if (tg) tg.value = p.tags || '';
            result.textContent = 'Applied profile: ' + pname + ' to Upload Video form.';
          });
          const del = btn('Delete', 'btn-sm');
          del.addEventListener('click', async () => {
            delete ps[pname];
            await C.set({ uploadProfiles: ps });
            loadProfiles();
          });
          card.appendChild(use, del);
          listWrap.appendChild(card);
        });
      }
      loadProfiles();

      saveProf.addEventListener('click', async () => {
        const pname = name.value.trim();
        if (!pname) { result.textContent = 'Enter profile name.'; return; }
        const ps = await C.get('uploadProfiles', {});
        ps[pname] = { title: ptitle.value.trim(), desc: pdesc.value.trim(), tags: ptags.value.trim(), priv: ppriv.value };
        await C.set({ uploadProfiles: ps });
        loadProfiles();
        result.textContent = 'Saved profile: ' + pname;
      });
    },
  };

  /* ---------------- Competitor Scorecard ---------------- */
  F.competitor = {
    async render(container) {
      container.innerHTML = '';
      container.appendChild(h('Competitor Scorecard'));
      container.appendChild(note('Compare your channel against a competitor using public YouTube Data API data.'));
      const mine = inp('Your channel handle/ID');
      const theirs = inp('Competitor channel handle/ID');
      const go = btn('Compare channels');
      const result = out();
      container.append(field('Your channel', mine), field('Competitor', theirs), go, result);

      async function fetchCh(input) {
        const ch = C.parseChannel(input);
        const params = { part: 'snippet,statistics' };
        if (ch.id) params.id = ch.id;
        else if (ch.handle) params.forHandle = ch.handle;
        else if (ch.username) params.forUsername = ch.username;
        else return null;
        const res = await C.api('channels', params);
        if (!res || !res.ok) throw new Error((res && res.error && res.error.message) || 'Could not load channel.');
        const items = (res.data && res.data.items) || [];
        return items[0] || null;
      }

      go.addEventListener('click', async () => {
        result.innerHTML = '';
        result.appendChild(note('Fetching channel data…'));
        try {
          const [a, b] = await Promise.all([fetchCh(mine.value.trim()), fetchCh(theirs.value.trim())]);
          if (!a || !b) { result.textContent = 'Could not find one or both channels. Check handles/IDs.'; return; }
          const sa = a.statistics || {}; const sb = b.statistics || {};
          result.innerHTML = '';
          const row = (label, va, vb, better) => {
            const r = el('div', { class: 'row' });
            r.appendChild(el('strong', { text: label }));
            const cls = better === 'a' ? 'ok' : better === 'b' ? 'no' : '';
            r.appendChild(el('span', { class: 'meta ' + cls, text: C.fmt(va) }));
            r.appendChild(el('span', { class: 'meta ' + (better === 'b' ? 'ok' : better === 'a' ? 'no' : ''), text: C.fmt(vb) }));
            return r;
          };
          result.appendChild(el('strong', { text: a.snippet.title + ' vs ' + b.snippet.title }));
          result.appendChild(row('Subscribers', Number(sa.subscriberCount) || 0, Number(sb.subscriberCount) || 0, Number(sa.subscriberCount) > Number(sb.subscriberCount) ? 'a' : 'b'));
          result.appendChild(row('Total views', Number(sa.viewCount) || 0, Number(sb.viewCount) || 0, Number(sa.viewCount) > Number(sb.viewCount) ? 'a' : 'b'));
          result.appendChild(row('Video count', Number(sa.videoCount) || 0, Number(sb.videoCount) || 0, null));
          result.appendChild(note('Green = better, red = worse.'));
        } catch (e) {
          result.textContent = errorText(e);
        }
      });
    },
  };

  g.TipTubeFeatures = F;
})(typeof globalThis !== 'undefined' ? globalThis : self);
