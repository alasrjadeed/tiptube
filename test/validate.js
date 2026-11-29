const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const errors = [];

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

function read(f) {
  return fs.readFileSync(path.join(root, f), 'utf8');
}

// ---------------- Manifest ----------------
let manifest;
try {
  manifest = JSON.parse(read('manifest.json'));
  check(manifest.manifest_version === 3, 'manifest_version must be 3');
  check(manifest.name === 'TipTube', 'name must be TipTube');
  check(manifest.version === '3.5.0', 'version must be 3.5.0');
  check(Array.isArray(manifest.permissions) && manifest.permissions.includes('tabs'), 'tabs permission required');
  check(manifest.permissions.includes('identity'), 'identity permission required for optional OAuth analytics');
  check(Array.isArray(manifest.host_permissions), 'host_permissions required');
  ['https://www.googleapis.com/*', 'https://suggestqueries.google.com/*', 'https://youtubeanalytics.googleapis.com/*'].forEach((h) => {
    check(manifest.host_permissions.includes(h), 'host permission required: ' + h);
  });
  check(manifest.background && manifest.background.service_worker === 'background.js', 'service worker required');
  const war = (manifest.web_accessible_resources || []).flatMap((w) => w.resources || []);
  war.forEach((r) => {
    const base = r.replace(/\/\*$/, '');
    check(fs.existsSync(path.join(root, base)), 'web_accessible_resources missing: ' + r);
  });
  const scripts = (manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]);
  scripts.forEach((f) => check(fs.existsSync(path.join(root, f)), 'content_script file missing: ' + f));
  const js = (manifest.content_scripts || []).flatMap((c) => c.js || []);
  ['score.js', 'quiz.js', 'core.js', 'features.js', 'content.js'].forEach((f) => {
    check(js.includes(f), f + ' must be injected into content scripts');
  });
  check(js.indexOf('core.js') < js.indexOf('features.js'), 'core.js must load before features.js');
} catch (e) {
  errors.push('manifest.json invalid: ' + e.message);
}

// ---------------- Required files ----------------
[
  'background.js', 'content.js', 'core.js', 'score.js', 'content.css', 'config.js',
  'popup.html', 'popup.js', 'popup.css', 'options.html', 'options.js',
  'features.js', 'features.css', 'studio/index.html', 'studio/app.js', 'studio/style.css',
  'README.txt', 'package.json', 'test/validate.js', 'test/render-check.js',
  'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
].forEach((f) => check(fs.existsSync(path.join(root, f)), 'missing file: ' + f));

// ---------------- Version consistency ----------------
try {
  const pkg = JSON.parse(read('package.json'));
  check(pkg.version === manifest.version, 'package.json version must match manifest');
  check(read('options.html').includes('<span>' + manifest.version + '</span>'), 'options.html must show version ' + manifest.version);
  check(read('README.txt').includes('v' + manifest.version), 'README.txt must show version ' + manifest.version);
} catch (e) {
  errors.push('version check failed: ' + e.message);
}

// ---------------- Core ----------------
try {
  delete globalThis.TipTubeCore;
  new Function(read('core.js'))();
  const C = globalThis.TipTubeCore;
  check(C && typeof C === 'object', 'core.js must export TipTubeCore');
  ['get', 'set', 'send', 'api', 'suggest', 'parseVideoId', 'parseChannel', 'fmt', 'quota', 'exportData'].forEach((k) => {
    check(C && typeof C[k] === 'function', 'core.js missing function: ' + k);
  });
  check(C && C.parseVideoId('https://youtu.be/dQw4w9WgXcQ') === 'dQw4w9WgXcQ', 'parseVideoId must parse short URLs');
  check(C && C.parseVideoId('dQw4w9WgXcQ') === 'dQw4w9WgXcQ', 'parseVideoId must accept bare IDs');
  check(C && C.parseChannel('@mkbhd').handle === 'mkbhd', 'parseChannel must parse handles');
  check(C && C.parseChannel('https://youtube.com/channel/UC1234567890123456789012').id === 'UC1234567890123456789012', 'parseChannel must parse channel URLs');
  check(C && C.fmt(1500) === '1.5K', 'fmt must shorten numbers');
  check(C && C.clamp(150, 0, 100) === 100, 'clamp must bound values');
  const kws = C && C.keywords.expand('coffee');
  check(Array.isArray(kws) && kws.length > 4, 'keywords.expand must return variants');
  const ks = C && C.keywords.score('coffee');
  check(ks && ks.estimate === true, 'keyword scores must be labelled as estimates');
  delete globalThis.TipTubeCore;
} catch (e) {
  errors.push('core.js test failed: ' + e.message);
}

// ---------------- Score ----------------
try {
  delete globalThis.TipTubeScore;
  new Function(read('score.js'))();
  const S = globalThis.TipTubeScore;
  check(S && typeof S === 'object', 'score.js must export TipTubeScore');
  check(typeof S.seoScore === 'function', 'seoScore must be a function');
  check(typeof S.tagsFrom === 'function', 'tagsFrom must be a function');
  const good = S.seoScore(
    'How to Brew Better Coffee at Home in 2026',
    'In this guide we cover how to brew better coffee at home, step by step.\n\n0:00 Intro\n0:45 Gear\n2:10 Grind size\n4:30 Ratios\n7:00 Next steps\n\nSubscribe for more creator tips. https://example.com #coffee #brewing',
    'coffee brewing, home coffee, coffee guide, pour over, grind size, coffee ratio',
  );
  check(typeof good.score === 'number' && good.score >= 0 && good.score <= 100, 'seoScore must return 0–100');
  check(Array.isArray(good.checks) && good.checks.length >= 10, 'seoScore must return all checks');
  check(typeof good.grade === 'string', 'seoScore must return a grade');
  const weak = S.seoScore('x', '', '');
  check(weak.score < good.score, 'weak metadata must score lower than strong metadata');
  const tags = S.tagsFrom('How to brew better coffee', 'Coffee brewing guide with ratios and grind size.');
  check(Array.isArray(tags) && tags.length > 0 && tags.length <= 15, 'tagsFrom must return 1–15 tags');
  check(S.titleVariants('coffee').length >= 8, 'titleVariants must return multiple options');
  check(S.thumbnailScore({ brightness: 120, contrast: 60, saturation: 0.5, edge: 0.2 }).score > 50, 'thumbnailScore must score a good image');
  const weakAnalysis = S.analyze({ title: 'x', desc: '', tags: '', keyword: 'coffee brewing' });
  check(weakAnalysis.checks.some((c) => c.status === 'fail' && c.canFix), 'analyze must expose fixable failed checks');
  check(weakAnalysis.checks.some((c) => c.status === 'unverified'), 'analyze must label unverified checks');
  const optimized = S.optimize({ title: 'x', desc: '', tags: '', keyword: 'coffee brewing' });
  check(optimized.changes.length >= 3, 'optimize must return concrete changes');
  check(optimized.analysis.score > weakAnalysis.score, 'optimize must improve the measured score');
  check(S.applyFix(weakAnalysis, 'title_len') !== null, 'applyFix must return a draft');
  const withKeyword = S.applyKeyword({ title: 'My coffee setup', desc: 'Gear list.', tags: 'coffee, gear' }, 'coffee brewing');
  check(withKeyword.title.toLowerCase().startsWith('coffee brewing'), 'applyKeyword must front-load the keyword in the title');
  check(withKeyword.desc.startsWith('coffee brewing'), 'applyKeyword must add the keyword to the description opening');
  check(withKeyword.tags.split(',').map((t) => t.trim()).includes('coffee brewing'), 'applyKeyword must add the keyword to tags');
  delete globalThis.TipTubeScore;

  delete globalThis.TipTubeQuiz;
  require(path.join(root, 'quiz.js'));
  const Q = globalThis.TipTubeQuiz;
  check(Q && typeof Q === 'object', 'quiz.js must export TipTubeQuiz');
  const quizChapters = Q.parseChapters('0:00 Intro\n0:20 What is coffee brewing\n1:10 Step by step\n3:00 Key takeaways');
  check(quizChapters.length === 4 && quizChapters[2].time === 70, 'parseChapters must read chapter timestamps');
  const quizList = Q.generateQuizzes({
    title: 'Coffee Brewing Guide',
    description: '0:00 Intro\n0:20 What is coffee brewing\n1:10 Step by step\n3:00 Key takeaways',
    tags: 'coffee, brewing, guide',
    keyword: 'coffee brewing',
    duration: 270,
  });
  check(quizList.length >= 3 && quizList.length <= Q.MAX_QUIZZES, 'generateQuizzes must produce up to 10 quizzes');
  check(quizList.every((q) => q.answers.length === 4 && Number.isInteger(q.correct)), 'each quiz must have four answers and one correct index');
  check(quizList.every((q) => Q.validateQuiz(q).length === 0), 'generated quizzes must pass validation');
  check(Q.validateQuiz({ question: 'Q', answers: ['A', 'A'], correct: 0, time: '0:10' }).length > 0, 'validateQuiz must reject duplicate answers');
  delete globalThis.TipTubeQuiz;
} catch (e) {
  errors.push('score.js test failed: ' + e.message);
}

// ---------------- Features ----------------
const ALL_FEATURES = [
  'dashboard', 'onboarding', 'help',
  'seo', 'seostudio', 'keyword', 'searchexplorer', 'opportunity', 'rank', 'tags', 'instasuggest', 'videoinspector', 'copyfrom',
  'thumbnail', 'thumbanalyzer', 'thumbpreview', 'clickmagnet', 'titlegen', 'abtest',
  'nextvideo', 'topical', 'niche', 'shorts', 'aiassist', 'chapter', 'quizzes', 'endscreen', 'related', 'profiles', 'schedule', 'playlist',
  'channel', 'mychannel', 'competitor', 'channelytics', 'privateanalytics', 'health', 'retention', 'besttime', 'monetization', 'alerts',
  'bulkfind', 'bulkcard', 'bulkendscreen', 'bulkupload', 'upload', 'comments',
  'settings', 'account',
];
const featuresSrc = read('features.js');
check(!/Math\.random/.test(featuresSrc), 'features.js must not use Math.random');
check(!/relatedToVideoId/.test(featuresSrc), 'features.js must not use the removed relatedToVideoId parameter');
check(!/(^|[^.\w])Score(?:\.|\s*\?)/.test(featuresSrc), 'features.js must reference g.TipTubeScore, not bare Score');
const cfgSrc = read('config.js');
const bgSrc0 = read('background.js');
const builtInKey = (cfgSrc.match(/defaultApiKey:\s*'([^']+)'/) || [])[1];
check(!!builtInKey, 'config.js must provide the built-in YouTube API key');
check(bgSrc0.includes("defaultApiKey: '" + builtInKey + "'"), 'background.js key must match config.js');
check(!/GOCSPX-/.test(['config.js', 'background.js', 'core.js', 'features.js', 'content.js'].map(read).join('\n')), 'OAuth client secret must never be bundled');
const featureDefs = [...featuresSrc.matchAll(/F\.([a-z][a-z0-9]*)\s*=\s*\{/g)].map((m) => m[1]);
check(new Set(featureDefs).size === featureDefs.length, 'features.js must not define a feature more than once');
const contentSrc0 = read('content.js');
check(/autoSave/.test(contentSrc0), 'content.js must support the auto-save setting');
check(/saveBtn\.click\(\)/.test(contentSrc0), 'content.js must auto-save after applying metadata');
check(/TIPTUBE_AUDIT/.test(contentSrc0) && /TIPTUBE_OPTIMIZE/.test(contentSrc0), 'content.js must support audit and one-click optimize');
check(/seoUndo/.test(contentSrc0), 'content.js must store an undo snapshot before optimizing');
check(/TIPTUBE_USE_METADATA/.test(contentSrc0), 'content.js must merge "Use" actions into Studio metadata');
check(/applyKeyword/.test(contentSrc0), 'content.js must use the keyword merge helper');
check(/TIPTUBE_USE_METADATA/.test(read('features.js')), 'features must call the Studio metadata bridge');
check(/TIPTUBE_USE_METADATA/.test(bgSrc0), 'background must route metadata bridge messages');
check(read('popup.html').includes('id="btnOptimize"'), 'popup must expose the primary Optimize action');
check(/TIPTUBE_OPTIMIZE/.test(read('popup.js')), 'popup.js must call the optimize action');
check(/TIPTUBE_AUDIT/.test(bgSrc0), 'background must route audit messages to the YouTube tab');
check(/TIPTUBE_QUIZ_SOURCE/.test(contentSrc0) && /TIPTUBE_ADD_QUIZ/.test(contentSrc0), 'content.js must read video metadata and fill quizzes in Studio');
check(/deepElements/.test(contentSrc0) && /shadowRoot/.test(contentSrc0), 'content.js must search Studio shadow DOM for the Quiz editor');
check(!/function fillQuizInStudio[\s\S]*?saveBtn\.click\(\)/.test(contentSrc0), 'quiz automation must not auto-save irreversible quizzes');
check(/TIPTUBE_ADD_QUIZ/.test(bgSrc0) && /TIPTUBE_QUIZ_SOURCE/.test(bgSrc0), 'background must route quiz messages to the YouTube tab');
check(/TIPTUBE_ADD_QUIZ/.test(featuresSrc), 'Quiz Builder must call the Studio quiz bridge');
try {
  delete globalThis.TipTubeFeatures;
  delete globalThis.TipTubeScore;
  delete globalThis.TipTubeCore;
  new Function(read('score.js'))();
  new Function(read('core.js'))();
  new Function(featuresSrc)();
  const F = globalThis.TipTubeFeatures;
  check(F && typeof F === 'object', 'features.js must export TipTubeFeatures');
  ALL_FEATURES.forEach((k) => check(F && F[k] && typeof F[k].render === 'function', 'feature missing render: ' + k));
  delete globalThis.TipTubeFeatures;
  delete globalThis.TipTubeScore;
  delete globalThis.TipTubeCore;
} catch (e) {
  errors.push('features.js test failed: ' + e.message);
}

// ---------------- Studio routing ----------------
const appSrc = read('studio/app.js');
const htmlSrc = read('studio/index.html');
['../score.js', '../quiz.js', '../core.js', '../features.js', 'app.js'].forEach((s) => {
  check(htmlSrc.includes('src="' + s + '"'), 'studio/index.html must load ' + s);
});
const toolIds = [...appSrc.matchAll(/id:\s*'([a-z]+)'/g)].map((m) => m[1]);
check(toolIds.length >= ALL_FEATURES.length, 'studio app must register every feature');
ALL_FEATURES.forEach((id) => check(toolIds.includes(id), 'studio app missing tool: ' + id));
check(/'dashboard'/.test(appSrc), 'studio app must route to dashboard');
check(/hashchange/.test(appSrc), 'studio app must handle hash routing');

// ---------------- Content script & background ----------------
const contentSrc = read('content.js');
check(/TIPTUBE_APPLY_SEO/.test(contentSrc), 'content.js must handle TIPTUBE_APPLY_SEO');
check(!/class: 'closed'/.test(contentSrc), 'overlay must not mount in the closed state');
check(/tiptube-handle/.test(contentSrc), 'overlay must render a reopen handle');

const bgSrc = read('background.js');
check(/NOT_CONFIGURED/.test(bgSrc), 'background must return NOT_CONFIGURED instead of fake competitor data');
check(!/views: '--'/.test(bgSrc), 'background must not return placeholder competitor data');
check(/TIPTUBE_OPEN_LOCAL_STUDIO/.test(bgSrc), 'background must open the local studio');
check(/msg\.feat/.test(bgSrc), 'background must route deep links into the studio');
check(/QUOTA/.test(bgSrc), 'background must surface quota errors');
check(/cache:/.test(bgSrc), 'background must cache API responses');
check(/TIPTUBE_OAUTH_CONNECT/.test(bgSrc), 'background must support OAuth connect');
check(/TIPTUBE_ANALYTICS/.test(bgSrc), 'background must proxy YouTube Analytics');
check(/youtubeanalytics\.googleapis\.com/.test(bgSrc), 'background must call the YouTube Analytics API');

// ---------------- CSS ----------------
const contentCss = read('content.css');
const rootBlocks = (contentCss.match(/#tiptube-root\s*\{/g) || []).length;
check(rootBlocks === 1, 'content.css must define #tiptube-root exactly once (found ' + rootBlocks + ')');
const studioCss = read('studio/style.css');
['.feat-title', '.out', '.chip', '.bar-fill', '.stat-card', '.s-group', '.heatmap', '.yt-card', '.d-card'].forEach((sel) => {
  check(studioCss.includes(sel), 'studio/style.css missing ' + sel);
});
['.d-card', '.stat-card', '.heatmap', '.yt-card'].forEach((sel) => {
  check(contentCss.includes('#tiptube-root ' + sel), 'content.css missing scoped ' + sel);
});

// ---------------- Syntax ----------------
['content.js', 'core.js', 'score.js', 'features.js', 'popup.js', 'options.js', 'background.js', 'studio/app.js', 'test/validate.js'].forEach((f) => {
  try {
    new Function(read(f));
  } catch (e) {
    errors.push(f + ' syntax error: ' + e.message);
  }
});

if (errors.length) {
  console.error('TEST FAILED:');
  errors.forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('All tests passed. Extension files valid.');
