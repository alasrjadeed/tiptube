(function (g) {
  const C = {};

  C.get = function (key, def) {
    return new Promise((resolve) => {
      chrome.storage.local.get(key, (v) => resolve(v[key] !== undefined ? v[key] : def));
    });
  };

  C.set = function (obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  };

  C.remove = function (keys) {
    return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
  };

  C.send = function (msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: { code: 'RUNTIME', message: chrome.runtime.lastError.message } });
          } else {
            resolve(res || { ok: false, error: { code: 'EMPTY', message: 'No response from the extension.' } });
          }
        });
      } catch (e) {
        resolve({ ok: false, error: { code: 'RUNTIME', message: String(e.message || e) } });
      }
    });
  };

  C.emitQuota = function () {
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(new CustomEvent('tiptube:quota'));
      }
    } catch (e) { /* non-window context */ }
  };

  C.directApi = async function (endpoint, params) {
    if (typeof location === 'undefined' || location.protocol !== 'chrome-extension:') return null;
    const cfg = g.TIPTUBE_CONFIG || {};
    const stored = String(await C.get('ytApiKey', '') || '').trim();
    const key = stored || String(cfg.defaultApiKey || '');
    if (!key) return null;
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if ((typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') && v !== '') qs.set(k, v);
    });
    qs.set('key', key);
    try {
      const res = await fetch('https://www.googleapis.com/youtube/v3/' + endpoint + '?' + qs.toString());
      const json = await res.json();
      if (!res.ok) {
        const err = json && json.error;
        const reason = err && err.errors && err.errors[0] && err.errors[0].reason;
        if (reason === 'quotaExceeded') return { ok: false, error: { code: 'QUOTA', message: 'Daily YouTube API quota reached. Try again tomorrow or use another key.' } };
        if (reason === 'keyInvalid' || reason === 'badRequest') return { ok: false, error: { code: 'BAD_KEY', message: 'The YouTube API key is invalid. Update it in Settings.' } };
        return { ok: false, error: { code: 'API_ERROR', message: (err && err.message) || 'YouTube API request failed.' } };
      }
      await C.bumpQuota(endpoint === 'search' ? 100 : 1);
      C.emitQuota();
      return { ok: true, data: json };
    } catch (e) {
      return null;
    }
  };

  C.api = async function (endpoint, params, opts) {
    const res = await C.send({
      type: 'TIPTUBE_API',
      endpoint,
      params: params || {},
      fresh: !!(opts && opts.fresh),
    });
    if (res && res.ok) {
      if (!res.cached) C.emitQuota();
      return res;
    }
    if (res && res.error && (res.error.code === 'RUNTIME' || res.error.code === 'EMPTY')) {
      const direct = await C.directApi(endpoint, params);
      if (direct) return direct;
    }
    return res;
  };

  C.keyStatus = async function () {
    const res = await C.send({ type: 'TIPTUBE_KEY_STATUS' });
    if (res && res.ok && res.data) return res;
    const stored = String(await C.get('ytApiKey', '') || '').trim();
    const cfg = g.TIPTUBE_CONFIG || {};
    const builtin = String(cfg.defaultApiKey || '');
    return {
      ok: true,
      data: {
        hasKey: !!(stored || builtin),
        source: stored ? 'custom' : builtin ? 'builtin' : 'none',
        keyHint: '',
        limit: Number(cfg.defaultQuotaLimit) || 10000,
        fallback: false,
      },
    };
  };

  C.suggest = function (q) {
    return C.send({ type: 'TIPTUBE_SUGGEST', q });
  };

  C.hash = function (text) {
    let h = 2166136261;
    const s = String(text || '').toLowerCase();
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  C.clamp = function (n, min, max) {
    return Math.max(min, Math.min(max, Number(n) || 0));
  };

  C.fmt = function (n) {
    n = Number(n);
    if (!isFinite(n)) return '—';
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return String(n);
  };

  C.money = function (n) {
    return '$' + (Number(n) || 0).toFixed(2);
  };

  C.date = function (ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString();
  };

  C.unique = function (list) {
    return [...new Set((list || []).filter(Boolean))];
  };

  C.parseVideoId = function (input) {
    const s = String(input || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  };

  C.parseChannel = function (input) {
    const s = String(input || '').trim();
    if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return { id: s };
    const id = s.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
    if (id) return { id: id[1] };
    const user = s.match(/user\/([A-Za-z0-9._-]+)/);
    if (user) return { username: user[1] };
    const custom = s.match(/\/c\/([A-Za-z0-9._-]+)/);
    if (custom) return { handle: custom[1] };
    const handle = s.match(/@([A-Za-z0-9._-]+)/);
    if (handle) return { handle: handle[1] };
    if (/^[A-Za-z0-9._-]+$/.test(s)) return { handle: s };
    return {};
  };

  C.yt = {
    watch: (id) => 'https://www.youtube.com/watch?v=' + id,
    search: (q) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q),
    studio: 'https://studio.youtube.com',
    channel: (id) => 'https://www.youtube.com/channel/' + id,
  };

  const MODIFIERS = [
    'how to', 'best', 'top 10', 'tutorial', 'for beginners', '2026', 'review', 'vs',
    'tips', 'mistakes', 'explained', 'guide', 'free', 'course', 'ideas', 'strategy',
  ];

  C.keywords = {
    modifiers: MODIFIERS,
    expand(topic) {
      const t = String(topic || '').trim();
      if (!t) return [];
      const out = [];
      MODIFIERS.forEach((m) => {
        if (m === 'how to') out.push('how to ' + t);
        else if (m === 'for beginners') out.push(t + ' for beginners');
        else if (m === '2026') out.push(t + ' 2026');
        else if (m === 'vs') out.push(t + ' vs alternatives');
        else out.push(m + ' ' + t);
      });
      out.push(t + ' step by step', t + ' checklist', t + ' examples', 'learn ' + t, t + ' mistakes to avoid');
      return C.unique(out).slice(0, 24);
    },
    score(kw) {
      const h = C.hash(kw);
      const words = String(kw).trim().split(/\s+/).filter(Boolean).length;
      const volume = 400 + (h % 58000) + (words <= 2 ? 18000 : 0);
      const competition = C.clamp(18 + (Math.floor(h / 7) % 68) + (words <= 1 ? 16 : 0), 1, 100);
      const opportunity = C.clamp(Math.round(100 - competition * 0.68 + Math.min(volume / 3200, 24)), 0, 100);
      return {
        keyword: kw,
        volume,
        competition,
        opportunity,
        label: opportunity >= 70 ? 'High' : opportunity >= 45 ? 'Medium' : 'Low',
        estimate: true,
      };
    },
    async suggest(topic) {
      const res = await C.suggest(topic);
      return res && res.ok && Array.isArray(res.data) ? res.data : [];
    },
  };

  C.quota = async function () {
    const day = new Date().toISOString().slice(0, 10);
    const q = await C.get('quota', {});
    const cfg = g.TIPTUBE_CONFIG || {};
    return { day, used: q.day === day ? q.used || 0 : 0, limit: Number(cfg.defaultQuotaLimit) || 10000 };
  };

  C.bumpQuota = async function (units) {
    const day = new Date().toISOString().slice(0, 10);
    const q = await C.get('quota', {});
    const used = (q.day === day ? q.used || 0 : 0) + (Number(units) || 0);
    await C.set({ quota: { day, used } });
    return used;
  };

  C.clearCache = function () {
    return C.send({ type: 'TIPTUBE_CLEAR_CACHE' });
  };

  C.oauthConnect = function (clientId) {
    const cfg = g.TIPTUBE_CONFIG || {};
    return C.send({ type: 'TIPTUBE_OAUTH_CONNECT', clientId: clientId || cfg.defaultOAuthClientId || '' });
  };

  C.oauthStatus = function () {
    return C.send({ type: 'TIPTUBE_OAUTH_STATUS' });
  };

  C.oauthDisconnect = function () {
    return C.send({ type: 'TIPTUBE_OAUTH_DISCONNECT' });
  };

  C.analytics = function (params) {
    return C.send({ type: 'TIPTUBE_ANALYTICS', params: params || {} });
  };

  C.uploadVideo = async function (msg) {
    const ctx = typeof location !== 'undefined' ? location.protocol : '';
    if (ctx === 'chrome-extension:') {
      try {
        const area = chrome.storage.session || chrome.storage.local;
        const oauth = await new Promise((resolve) => area.get('oauthToken', (v) => resolve(v.oauthToken || null)));
        if (!oauth || !oauth.token || oauth.exp <= Date.now()) {
          return { ok: false, error: { code: 'NO_OAUTH', message: 'Connect Google account to upload videos.' } };
        }
        const url = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + oauth.token,
            'X-Upload-Content-Type': msg.contentType || 'video/mp4',
            'X-Upload-Content-Length': String(msg.contentLength || 0),
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify(msg.metadata || {}),
        });
        if (!res.ok) {
          let msgErr = 'Upload session failed.';
          try {
            const json = await res.json();
            msgErr = (json && json.error && json.error.message) || msgErr;
          } catch (e) { /* ignore */ }
          if (res.status === 401) {
            await new Promise((resolve) => area.remove('oauthToken', resolve));
            return { ok: false, error: { code: 'OAUTH_EXPIRED', message: 'Google access expired. Reconnect.' } };
          }
          return { ok: false, error: { code: 'UPLOAD_INIT_FAILED', message: msgErr } };
        }
        const sessionUrl = res.headers.get('Location') || res.headers.get('location');
        if (!sessionUrl) return { ok: false, error: { code: 'UPLOAD_INIT_FAILED', message: 'No upload session URL.' } };
        return { ok: true, data: { sessionUrl, token: oauth.token } };
      } catch (e) {
        return { ok: false, error: { code: 'UPLOAD_INIT_FAILED', message: String(e.message || e) } };
      }
    }
    return C.send({ type: 'TIPTUBE_VIDEO_UPLOAD_INIT', metadata: msg.metadata, contentType: msg.contentType, contentLength: msg.contentLength });
  };

  C.exportData = async function () {
    const all = await new Promise((resolve) => chrome.storage.local.get(null, resolve));
    const clean = {};
    Object.keys(all).forEach((k) => {
      if (!k.startsWith('cache:')) clean[k] = all[k];
    });
    return clean;
  };

  const IMPORT_BLOCKED = /^(cache:|oauth$|ytApiKey$|quota$)/;
  C.importData = async function (obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Invalid backup file.');
    const clean = {};
    Object.keys(obj).forEach((k) => {
      const v = obj[k];
      if (!IMPORT_BLOCKED.test(k) && v !== null && ['string', 'number', 'boolean', 'object'].includes(typeof v)) clean[k] = v;
    });
    if (!Object.keys(clean).length) throw new Error('Backup contains no importable data.');
    if (JSON.stringify(clean).length > 5 * 1024 * 1024) throw new Error('Backup is too large to import.');
    await C.set(clean);
    return Object.keys(clean).length;
  };

  C.resetData = async function () {
    const all = await new Promise((resolve) => chrome.storage.local.get(null, resolve));
    const keys = Object.keys(all).filter((k) => !['ytApiKey', 'studioUrl', 'overlay', 'schemaVersion'].includes(k));
    if (keys.length) await C.remove(keys);
  };

  C.log = async function (entry) {
    const stored = await C.get('activity', []);
    const log = Array.isArray(stored) ? stored : [];
    log.unshift({ at: Date.now(), ...entry });
    await C.set({ activity: log.slice(0, 40) });
  };

  g.TipTubeCore = C;
})(typeof globalThis !== 'undefined' ? globalThis : self);
