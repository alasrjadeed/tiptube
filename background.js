// Inlined so the service worker never depends on importScripts() at startup.
// config.js mirrors these values for the Studio page.
const CONFIG = {
  defaultApiKey: 'AIzaSyDxhdS7SprJOO8Wmuqv2yxvIBLtnf1Q6PU',
  defaultOAuthClientId: '92221349520-ak27nc27ot6po725q6ae2thont7smgmk.apps.googleusercontent.com',
  defaultQuotaLimit: 10000,
};
const DEFAULT_API_KEY = String(CONFIG.defaultApiKey || '');
const QUOTA_LIMIT = Number(CONFIG.defaultQuotaLimit) || 10000;
const DEFAULT_STUDIO = chrome.runtime.getURL('studio/index.html');
const DEFAULTS = { overlay: true, studioUrl: DEFAULT_STUDIO, autoSave: true };
const YT_URL = /^https:\/\/(www|studio)\.youtube\.com\//;
const API_BASE = 'https://www.googleapis.com/youtube/v3/';
const ALLOWED = new Set(['search', 'videos', 'channels', 'playlistItems', 'playlists', 'commentThreads', 'videoCategories', 'captions']);
const COST = { search: 100 };
const TTL = { search: 10 * 60 * 1000, channels: 60 * 60 * 1000, videos: 60 * 60 * 1000, playlists: 60 * 60 * 1000 };

function resolveStudio(url) {
  const u = String(url || '').trim();
  if (!u) return DEFAULT_STUDIO;
  try {
    const parsed = new URL(u);
    const ownExtension = chrome.runtime.getURL('');
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'chrome-extension:' && parsed.href.startsWith(ownExtension))) return DEFAULT_STUDIO;
    if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(parsed.hostname)) return DEFAULT_STUDIO;
    return parsed.href;
  } catch (e) {
    return DEFAULT_STUDIO;
  }
}

const SCHEMA = 3;

function migrate() {
  chrome.storage.local.get(null, (all) => {
    const patch = { schemaVersion: SCHEMA };
    patch.overlay = all.overlay !== false;
    patch.autoSave = all.autoSave !== false;
    patch.studioUrl = resolveStudio(all.studioUrl);
    if (all.quota && typeof all.quota !== 'object') patch.quota = { day: today(), used: 0 };
    if (Array.isArray(all.activity) && all.activity.length > 40) patch.activity = all.activity.slice(0, 40);
    chrome.storage.local.set(patch);
  });
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

function getStore(key, def) {
  return new Promise((resolve) => {
    chrome.storage.local.get(key, (v) => resolve(v[key] !== undefined ? v[key] : def));
  });
}

function setStore(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

const SESSION = chrome.storage.session || chrome.storage.local;
function getSession(key, def) {
  return new Promise((resolve) => SESSION.get(key, (v) => resolve(v[key] !== undefined ? v[key] : def)));
}
function setSession(obj) {
  return new Promise((resolve) => SESSION.set(obj, resolve));
}
function removeSession(keys) {
  return new Promise((resolve) => SESSION.remove(keys, resolve));
}

function oauthState() {
  if (self.crypto && typeof self.crypto.randomUUID === 'function') return self.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (self.crypto && self.crypto.getRandomValues) self.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Date.now() % 256;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getKey() {
  const stored = String(await getStore('ytApiKey', '') || '').trim();
  return stored || DEFAULT_API_KEY;
}

async function keyStatus() {
  const stored = String(await getStore('ytApiKey', '') || '').trim();
  const active = stored || DEFAULT_API_KEY;
  return {
    ok: true,
    data: {
      hasKey: !!active,
      source: stored ? 'custom' : active ? 'builtin' : 'none',
      keyHint: active ? active.slice(0, 4) + '…' + active.slice(-4) : '',
      limit: QUOTA_LIMIT,
    },
  };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

async function bumpQuota(units) {
  const q = await getStore('quota', {});
  const used = (q.day === today() ? q.used || 0 : 0) + (units || 0);
  await setStore({ quota: { day: today(), used } });
  return used;
}

async function youtube(endpoint, params, opts) {
  if (!ALLOWED.has(endpoint)) return fail('BAD_ENDPOINT', 'Unsupported YouTube endpoint: ' + endpoint);
  const key = await getKey();
  if (!key) {
    return fail('NO_API_KEY', 'Add your YouTube Data API v3 key in Studio → Settings to load live data.');
  }
  const fresh = !!(opts && opts.fresh);
  const clean = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if ((typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') && v !== '') clean[k] = v;
  });
  const cacheKey = 'cache:' + endpoint + ':' + JSON.stringify(clean);
  if (!fresh) {
    const cached = await getStore(cacheKey, null);
    if (cached && cached.exp > Date.now()) {
      return { ok: true, data: cached.data, cached: true };
    }
  }
  const qs = new URLSearchParams({ ...clean, key });
  let res;
  try {
    res = await fetch(API_BASE + endpoint + '?' + qs.toString());
  } catch (e) {
    return fail('NETWORK', 'Could not reach the YouTube API. Check your connection.');
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    return fail('BAD_RESPONSE', 'The YouTube API returned an invalid response.');
  }
  if (!res.ok) {
    const err = json && json.error;
    const reason = err && err.errors && err.errors[0] && err.errors[0].reason;
    if (reason === 'quotaExceeded') return fail('QUOTA', 'Daily YouTube API quota reached. Try again tomorrow or use another key.');
    if (reason === 'keyInvalid' || reason === 'badRequest') return fail('BAD_KEY', 'The YouTube API key is invalid. Update it in Settings.');
    return fail('API_ERROR', (err && err.message) || 'YouTube API request failed.');
  }
  const ttl = TTL[endpoint] || 10 * 60 * 1000;
  await setStore({ [cacheKey]: { exp: Date.now() + ttl, data: json } });
  await bumpQuota(COST[endpoint] || 1);
  await pruneCache();
  return { ok: true, data: json, cached: false };
}

async function suggest(q) {
  const query = String(q || '').trim();
  if (!query) return { ok: true, data: [] };
  const cacheKey = 'cache:suggest:' + query.toLowerCase();
  const cached = await getStore(cacheKey, null);
  if (cached && cached.exp > Date.now()) return { ok: true, data: cached.data, cached: true };
  const url = 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&q=' + encodeURIComponent(query);
  try {
    const res = await fetch(url);
    const text = await res.text();
    const json = JSON.parse(text);
    const data = Array.isArray(json[1]) ? json[1] : [];
    await setStore({ [cacheKey]: { exp: Date.now() + 60 * 60 * 1000, data } });
    await pruneCache();
    return { ok: true, data };
  } catch (e) {
    return fail('SUGGEST_FAILED', 'Autocomplete is unavailable right now.');
  }
}

async function clearCache() {
  const all = await new Promise((resolve) => chrome.storage.local.get(null, resolve));
  const keys = Object.keys(all).filter((k) => k.startsWith('cache:'));
  if (keys.length) await new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
  return { ok: true, data: { removed: keys.length } };
}

async function pruneCache() {
  const all = await new Promise((resolve) => chrome.storage.local.get(null, resolve));
  const keys = Object.keys(all).filter((k) => k.startsWith('cache:'));
  const now = Date.now();
  const expired = keys.filter((k) => !all[k] || !all[k].exp || all[k].exp <= now);
  const live = keys
    .filter((k) => !expired.includes(k))
    .sort((a, b) => (all[a].exp || 0) - (all[b].exp || 0));
  const overflow = live.slice(0, Math.max(0, live.length - 200));
  const remove = [...expired, ...overflow];
  if (remove.length) await new Promise((resolve) => chrome.storage.local.remove(remove, resolve));
}

const OAUTH_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly';
const ANALYTICS_BASE = 'https://youtubeanalytics.googleapis.com/v2/reports';

function oauthRedirect() {
  try {
    return chrome.identity.getRedirectURL();
  } catch (e) {
    return '';
  }
}

async function oauthConnect(clientId, interactive) {
  const saved = await getStore('oauthMeta', {});
  const id = String(clientId || saved.clientId || CONFIG.defaultOAuthClientId || '').trim();
  if (!id) return fail('NO_CLIENT_ID', 'Add a Google OAuth client ID first.');
  const redirect = oauthRedirect();
  if (!redirect) return fail('NO_REDIRECT', 'Chrome identity is unavailable.');
  const state = oauthState();
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: id,
    response_type: 'token',
    redirect_uri: redirect,
    scope: OAUTH_SCOPE,
    include_granted_scopes: 'true',
    state,
    prompt: interactive === false ? 'none' : 'consent',
  }).toString();
  let finalUrl;
  try {
    finalUrl = await chrome.identity.launchWebAuthFlow({ url, interactive: interactive !== false });
  } catch (e) {
    return fail('OAUTH_CANCELLED', 'Google sign-in was cancelled or blocked.');
  }
  const hash = String(finalUrl || '').split('#')[1] || '';
  const params = new URLSearchParams(hash);
  if (params.get('state') !== state) return fail('OAUTH_STATE', 'Google sign-in could not be verified. Try again.');
  const token = params.get('access_token');
  if (!token) {
    return fail('OAUTH_FAILED', params.get('error_description') || 'Google did not return an access token.');
  }
  const exp = Date.now() + (Number(params.get('expires_in')) || 3600) * 1000 - 60000;
  await setStore({ oauthMeta: { clientId: id, connectedAt: saved.connectedAt || Date.now() } });
  await setSession({ oauthToken: { token, exp } });
  return { ok: true, data: { connected: true, redirect, expiresAt: exp } };
}

async function oauthToken() {
  const t = await getSession('oauthToken', null);
  if (t && t.token && t.exp > Date.now()) return t.token;
  const meta = await getStore('oauthMeta', null);
  if (!meta || !meta.clientId) return '';
  const res = await oauthConnect(meta.clientId, false);
  if (!res.ok) return '';
  const fresh = await getSession('oauthToken', null);
  return fresh && fresh.token ? fresh.token : '';
}

async function analytics(params) {
  const allowed = ['startDate', 'endDate', 'metrics', 'dimensions', 'sort', 'maxResults', 'filters'];
  const clean = { ids: 'channel==MINE' };
  Object.entries(params || {}).forEach(([k, v]) => {
    if (allowed.includes(k) && (typeof v === 'string' || typeof v === 'number') && v !== '') clean[k] = v;
  });
  if (!clean.startDate || !clean.endDate || !clean.metrics) {
    return fail('BAD_PARAMS', 'startDate, endDate, and metrics are required.');
  }
  const token = await oauthToken();
  if (!token) return fail('NO_OAUTH', 'Connect Google Analytics in Private Analytics to load watch time and retention.');
  let res;
  try {
    res = await fetch(ANALYTICS_BASE + '?' + new URLSearchParams(clean).toString(), {
      headers: { Authorization: 'Bearer ' + token },
    });
  } catch (e) {
    return fail('NETWORK', 'Could not reach YouTube Analytics. Check your connection.');
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    return fail('BAD_RESPONSE', 'YouTube Analytics returned an invalid response.');
  }
  if (!res.ok) {
    if (res.status === 401) {
      await removeSession('oauthToken');
      return fail('OAUTH_EXPIRED', 'Google access expired. Reconnect in Private Analytics.');
    }
    const msg = json && json.error && json.error.message;
    return fail('ANALYTICS_ERROR', msg || 'YouTube Analytics request failed.');
  }
  return { ok: true, data: json };
}

async function uploadVideoInit(metadata, contentType, contentLength) {
  const token = await oauthToken();
  if (!token) return fail('NO_OAUTH', 'Connect Google account in Private Analytics to upload videos.');
  const url = API_BASE + 'videos?uploadType=resumable&part=snippet,status';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Upload-Content-Type': contentType,
        'X-Upload-Content-Length': String(contentLength),
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(metadata),
    });
    if (!res.ok) {
      let msg = 'Upload session failed.';
      try {
        const json = await res.json();
        msg = (json && json.error && json.error.message) || msg;
      } catch (e) { /* ignore */ }
      if (res.status === 401) {
        await removeSession('oauthToken');
        return fail('OAUTH_EXPIRED', 'Google access expired. Reconnect in Private Analytics.');
      }
      return fail('UPLOAD_INIT_FAILED', msg);
    }
    const sessionUrl = res.headers.get('Location') || res.headers.get('location');
    if (!sessionUrl) return fail('UPLOAD_INIT_FAILED', 'No upload session URL returned.');
    return { ok: true, data: { sessionUrl, token } };
  } catch (e) {
    return fail('UPLOAD_INIT_FAILED', (e && e.message) || String(e));
  }
}

async function findYouTubeTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active && YT_URL.test(active.url || '')) return active;
  const tabs = await chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://studio.youtube.com/*'] });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}

async function sendToYouTubeTab(msg) {
  const tab = await findYouTubeTab();
  if (!tab || !tab.id) return fail('NO_YOUTUBE_TAB', 'Open a YouTube or YouTube Studio tab first.');
  try {
    const res = await chrome.tabs.sendMessage(tab.id, msg);
    return res || fail('NO_RESPONSE', 'The YouTube page did not respond. Reload the tab.');
  } catch (e) {
    return fail('NO_CONTENT_SCRIPT', 'TipTube is not connected to this tab. Reload the YouTube tab.');
  }
}

function handle(promise, sendResponse) {
  Promise.resolve(promise)
    .then((res) => sendResponse(res))
    .catch((e) => sendResponse(fail('UNEXPECTED', (e && e.message) || String(e))));
}

chrome.runtime.onInstalled.addListener(migrate);
chrome.runtime.onStartup.addListener(migrate);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'TIPTUBE_OPEN_STUDIO') {
    chrome.storage.local.get(DEFAULTS, (s) => {
      chrome.tabs.create({ url: resolveStudio(s.studioUrl) })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse(fail('OPEN_FAILED', 'Could not open the studio tab.')));
    });
    return true;
  }
  if (msg?.type === 'TIPTUBE_OPEN_LOCAL_STUDIO') {
    const url = chrome.runtime.getURL('studio/index.html') + (msg.feat ? '#/' + encodeURIComponent(msg.feat) : '');
    chrome.tabs.create({ url })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse(fail('OPEN_FAILED', 'Could not open the studio tab.')));
    return true;
  }
  if (msg?.type === 'TIPTUBE_OPEN_YOUTUBE_STUDIO') {
    chrome.tabs.create({ url: 'https://studio.youtube.com' })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse(fail('OPEN_FAILED', 'Could not open YouTube Studio.')));
    return true;
  }
  if (msg?.type === 'TIPTUBE_COMPETITOR') {
    sendResponse(fail('NOT_CONFIGURED', 'Competitor analysis now runs inside the studio with a YouTube API key.'));
    return true;
  }
  if (msg?.type === 'TIPTUBE_APPLY_SEO') {
    handle(sendToYouTubeTab({ type: 'TIPTUBE_APPLY_SEO', title: msg.title, desc: msg.desc, tags: msg.tags }), sendResponse);
    return true;
  }
  if (['TIPTUBE_AUDIT', 'TIPTUBE_OPTIMIZE', 'TIPTUBE_FIX', 'TIPTUBE_USE_METADATA', 'TIPTUBE_UNDO', 'TIPTUBE_QUIZ_SOURCE', 'TIPTUBE_ADD_QUIZ'].includes(msg?.type)) {
    handle(sendToYouTubeTab({ type: msg.type, id: msg.id, patch: msg.patch, quiz: msg.quiz }), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_API') {
    handle(youtube(msg.endpoint, msg.params, { fresh: !!msg.fresh }), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_SUGGEST') {
    handle(suggest(msg.q), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_CLEAR_CACHE') {
    handle(clearCache(), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_KEY_STATUS') {
    handle(keyStatus(), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_OAUTH_CONNECT') {
    handle(oauthConnect(msg.clientId, true), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_OAUTH_STATUS') {
    Promise.all([getStore('oauthMeta', null), getSession('oauthToken', null)]).then(([m, t]) => sendResponse({
      ok: true,
      data: {
        connected: !!(t && t.token && t.exp > Date.now()),
        clientId: (m && m.clientId) || CONFIG.defaultOAuthClientId || '',
        redirect: oauthRedirect(),
      },
    })).catch(() => sendResponse(fail('UNEXPECTED', 'Could not read OAuth state.')));
    return true;
  }
  if (msg?.type === 'TIPTUBE_OAUTH_DISCONNECT') {
    Promise.all([
      new Promise((resolve) => chrome.storage.local.remove('oauthMeta', resolve)),
      removeSession('oauthToken'),
    ]).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'TIPTUBE_ANALYTICS') {
    handle(analytics(msg.params), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_VIDEO_UPLOAD_INIT') {
    handle(uploadVideoInit(msg.metadata, msg.contentType, msg.contentLength), sendResponse);
    return true;
  }
  if (msg?.type === 'TIPTUBE_QUOTA') {
    getStore('quota', {}).then((q) => sendResponse({
      ok: true,
      data: { day: q.day || today(), used: q.day === today() ? q.used || 0 : 0, limit: QUOTA_LIMIT },
    })).catch(() => sendResponse(fail('UNEXPECTED', 'Could not read quota.')));
    return true;
  }
  return false;
});
