/*
 * Render smoke test: loads score.js, core.js, features.js against a minimal DOM stub
 * and calls render() for every registered feature to catch runtime errors.
 * Run: node test/render-check.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

class ClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...c) { c.forEach((x) => this.set.add(x)); this.sync(); }
  remove(...c) { c.forEach((x) => this.set.delete(x)); this.sync(); }
  toggle(c, on) {
    if (on === undefined) { this.set.has(c) ? this.set.delete(c) : this.set.add(c); }
    else if (on) this.set.add(c);
    else this.set.delete(c);
    this.sync();
  }
  contains(c) { return this.set.has(c); }
  sync() { this.el._class = [...this.set].join(' '); }
}

class El {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = [];
    this.attrs = {};
    this.style = {};
    this.dataset = {};
    this._text = '';
    this._class = '';
    this.classList = new ClassList(this);
    this.value = '';
    this.checked = false;
    this.files = [];
    this.width = 0;
    this.height = 0;
  }
  get className() { return this._class; }
  set className(v) { this._class = String(v || ''); this.classList.set = new Set(this._class.split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v == null ? '' : v); this.children = []; }
  get innerHTML() { return this._text; }
  set innerHTML(v) { this._text = String(v == null ? '' : v); this.children = []; }
  appendChild(c) { if (c) this.children.push(c); return c; }
  append(...c) { c.forEach((x) => this.appendChild(x)); }
  insertBefore(c, ref) {
    const i = this.children.indexOf(ref);
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    return c;
  }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); }
  remove() {}
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  focus() {}
  select() {}
  click() {}
  getContext() {
    return {
      clearRect() {}, fillRect() {}, fillText() {}, strokeText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      getImageData() { return { data: new Uint8ClampedArray(4) }; },
      drawImage() {},
      set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
    };
  }
  toDataURL() { return 'data:image/png;base64,'; }
}

const doc = {
  createElement: (t) => new El(t),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  body: new El('body'),
  documentElement: new El('html'),
};

const store = {};
const chromeStub = {
  storage: {
    local: {
      get(key, cb) {
        if (typeof key === 'function') { cb({ ...store }); return; }
        const out = {};
        if (key === null) Object.assign(out, store);
        else if (typeof key === 'string') { if (store[key] !== undefined) out[key] = store[key]; }
        else if (Array.isArray(key)) key.forEach((k) => { if (store[k] !== undefined) out[k] = store[k]; });
        else if (key && typeof key === 'object') Object.keys(key).forEach((k) => { out[k] = store[k] !== undefined ? store[k] : key[k]; });
        cb(out);
      },
      set(obj, cb) { Object.assign(store, obj); if (cb) cb(); },
      remove(keys, cb) { (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete store[k]); if (cb) cb(); },
    },
  },
  runtime: {
    sendMessage(_msg, cb) { if (cb) setTimeout(() => cb({ ok: true, data: [] }), 0); },
    lastError: undefined,
    getURL: (p) => 'chrome-extension://test/' + p,
  },
};

global.chrome = chromeStub;
global.document = doc;
global.navigator = { clipboard: { writeText: () => Promise.resolve() } };
global.location = { hash: '#/dashboard', hostname: 'www.youtube.com', pathname: '/watch', protocol: 'https:' };
global.history = { replaceState() {}, pushState() {} };
global.confirm = () => false;
global.URL = { createObjectURL: () => 'blob:test' };
global.Blob = class { constructor() {} };
global.Event = class { constructor() {} };
global.HTMLInputElement = class {};
global.HTMLTextAreaElement = class {};

for (const f of ['score.js', 'quiz.js', 'core.js', 'features.js']) {
  new Function(fs.readFileSync(path.join(root, f), 'utf8'))();
}

const F = global.TipTubeFeatures;
if (!F) {
  console.error('FEATURE RENDER FAILED: TipTubeFeatures was not exported.');
  process.exit(1);
}

const ids = Object.keys(F);
const failures = [];
const pending = [];
for (const id of ids) {
  const container = new El('section');
  try {
    const r = F[id].render(container);
    if (r && typeof r.then === 'function') pending.push(r.catch((e) => failures.push(id + ' async: ' + e.message)));
    if (container.children.length === 0) failures.push(id + ': rendered nothing');
  } catch (e) {
    failures.push(id + ': ' + e.message);
  }
}

Promise.all(pending).then(() => {
  setTimeout(() => {
    if (failures.length) {
      console.error('FEATURE RENDER FAILURES (' + failures.length + '):');
      failures.forEach((f) => console.error(' - ' + f));
      process.exit(1);
    }
    console.log('All ' + ids.length + ' features rendered without throwing.');
  }, 50);
});
