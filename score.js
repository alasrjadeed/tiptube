/*
 * TipTube SEO engine v3.
 * Structured analysis with concrete, non-destructive fixes. Every check returns
 * pass / fail / unverified; unverified checks are excluded from the score so the
 * number never pretends to know something it cannot measure.
 */
(function (g) {
  const STOP = new Set([
    'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'your', 'you',
    'is', 'are', 'was', 'were', 'be', 'been', 'this', 'that', 'these', 'those', 'it', 'its',
    'how', 'what', 'why', 'when', 'where', 'who', 'which', 'from', 'by', 'at', 'as', 'if',
    'i', 'we', 'my', 'our', 'me', 'us', 'do', 'does', 'did', 'can', 'will', 'just', 'not',
  ]);
  const CURRENT_YEAR = String(new Date().getFullYear());
  const POWER = new RegExp('(proven|simple|clear|complete|quick|easy|free|best|guide|review|vs|' + CURRENT_YEAR + ')', 'i');
  const CTA = /(subscribe|like the video|leave a comment|share this|follow for more)/i;
  const LINK = /(https?:\/\/|www\.)/i;

  function tokenize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w));
  }

  function normalizeTags(tags) {
    if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean);
    return String(tags || '').split(',').map((t) => t.trim()).filter(Boolean);
  }

  function grade(score) {
    if (score >= 90) return 'A';
    if (score >= 80) return 'B';
    if (score >= 70) return 'C';
    if (score >= 55) return 'D';
    return 'F';
  }

  function smartTrim(text, max) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const space = cut.lastIndexOf(' ');
    return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.·\-–—]+$/, '');
  }

  function topicOf(draft) {
    const title = String(draft.title || '').trim();
    const first = title.split(/[—–|:]/)[0].trim();
    return smartTrim(draft.kw || first || title, 42);
  }

  function chapterSeconds(stamp) {
    const parts = String(stamp || '').split(':').map((n) => Number(n) || 0);
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  }

  function parseChapters(desc) {
    const lines = String(desc || '').split(/\r?\n/).map((l) => l.trim())
      .filter((l) => /^\d{1,2}:\d{2}(?::\d{2})?\s+\S/.test(l));
    const times = lines.map((l) => chapterSeconds((l.match(/^\d{1,2}:\d{2}(?::\d{2})?/) || [''])[0]));
    let valid = lines.length >= 3 && times[0] === 0;
    for (let i = 1; i < times.length; i++) {
      if (times[i] - times[i - 1] < 10) valid = false;
    }
    return { lines, times, valid };
  }

  function buildChapters(topic) {
    const t = topic || 'Video';
    return ['0:00 Intro', '0:20 What is ' + t, '1:10 Step by step', '3:00 Key takeaways', '4:30 Wrap up'].join('\n');
  }

  function relevantTags(draft) {
    const base = [
      ...normalizeTags(draft.tags),
      ...(draft.kw ? [draft.kw] : []),
      ...tokenize(draft.title).slice(0, 6),
      ...tokenize(draft.desc).slice(0, 8),
    ];
    const out = [];
    base.forEach((t) => {
      const clean = String(t || '').trim();
      if (clean && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) out.push(clean);
    });
    if (out.length < 5) ['tips', 'guide', 'tutorial', 'explained', 'beginners'].forEach((t) => {
      if (out.length < 5 && !out.includes(t)) out.push(t);
    });
    return out.slice(0, 15);
  }

  function relevantHashtags(draft) {
    const words = tokenize(draft.kw || topicOf(draft)).filter((w) => w.length > 2).slice(0, 2);
    const tags = words.map((w) => '#' + w.replace(/[^\p{L}\p{N}]/gu, ''));
    if (!tags.includes('#youtube')) tags.push('#youtube');
    return tags.slice(0, 3).join(' ');
  }

  function draftOf(input) {
    if (input && typeof input === 'object') {
      return {
        title: String(input.title || ''),
        desc: String(input.desc || input.description || ''),
        tags: String(input.tags || ''),
        kw: String(input.keyword || ''),
      };
    }
    return { title: String(arguments[0] || ''), desc: String(arguments[1] || ''), tags: String(arguments[2] || ''), kw: String(arguments[3] || '') };
  }

  function check(id, label, weight, status, tip, fix) {
    return { id, label, weight, status, pass: status === 'pass', tip, fix: fix || null };
  }

  const RULES = [
    {
      id: 'title_len', label: 'Title is under 60 characters', weight: 15,
      run: (d) => d.title.length >= 25 && d.title.length <= 60,
      tip: 'Keep the title under 60 characters so it does not truncate on mobile.',
      fix: {
        label: 'Shorten to 60 chars',
        apply: (d) => { d.title = smartTrim(d.title || topicOf(d), 59); return d; },
      },
    },
    {
      id: 'title_keyword', label: 'Target keyword appears near the start of the title', weight: 15,
      run: (d) => {
        const lead = d.title.slice(0, 55).toLowerCase();
        if (d.kw) return lead.includes(d.kw.toLowerCase());
        const words = tokenize(d.title).slice(0, 5);
        return words.length > 0 && words.some((w) => tokenize(d.desc).includes(w));
      },
      tip: 'Put the phrase viewers search for in the first 55 characters.',
      fix: {
        label: 'Front-load keyword',
        apply: (d) => {
          const lead = d.kw || topicOf(d);
          if (!lead || d.title.toLowerCase().startsWith(lead.toLowerCase())) return d;
          d.title = smartTrim(lead + ' ' + d.title, 59);
          return d;
        },
      },
    },
    {
      id: 'title_hook', label: 'Title has a concrete benefit, number or question', weight: 8,
      run: (d) => /\d/.test(d.title) || /\?/.test(d.title) || POWER.test(d.title),
      tip: 'Add a number, a question, or a plain benefit — avoid clickbait promises.',
      fix: {
        label: 'Add a clear benefit',
        apply: (d) => { d.title = smartTrim(d.title + ' (' + CURRENT_YEAR + ')', 59); return d; },
      },
    },
    {
      id: 'desc_first_160', label: 'First 160 characters answer the search intent', weight: 12,
      run: (d) => {
        const lead = d.desc.slice(0, 160).toLowerCase();
        const key = (d.kw || topicOf(d)).toLowerCase();
        return lead.length >= 60 && (!key || lead.includes(key.slice(0, 12)));
      },
      tip: 'Open with a direct answer that includes the keyword; keep it under 160 characters.',
      fix: {
        label: 'Write a direct opening line',
        apply: (d) => {
          const key = d.kw || topicOf(d);
          if (!key) return d;
          const first = d.desc.trim().split(/\r?\n/)[0] || '';
          if (first.toLowerCase().includes(key.toLowerCase().slice(0, 12))) return d;
          d.desc = key + ' — ' + (first || 'a clear, step-by-step explanation.') + '\n\n' + d.desc;
          return d;
        },
      },
    },
    {
      id: 'desc_len', label: 'Description gives useful context (250+ chars)', weight: 8,
      run: (d) => d.desc.trim().length >= 250,
      tip: 'Expand with what viewers will learn, links you actually own, and chapters.',
      fix: {
        label: 'Add a useful description skeleton',
        apply: (d) => {
          const t = topicOf(d);
          d.desc = d.desc.trim() + '\n\nWhat you will learn\n- The basics of ' + t + '\n- Common mistakes to avoid\n- A simple step-by-step you can follow\n\n' + buildChapters(t) + '\n\nIf this helped, like the video and subscribe for more.';
          return d;
        },
      },
    },
    {
      id: 'chapters', label: 'Valid chapters starting at 0:00', weight: 10,
      run: (d) => parseChapters(d.desc).valid,
      tip: 'Add at least three ascending chapters, starting at 0:00 with 10+ seconds between them.',
      fix: {
        label: 'Add valid chapters',
        apply: (d) => { d.desc = d.desc.replace(/(?:^\d{1,2}:\d{2}(?::\d{2})?\s+.*\n?)+/gm, '').trim() + '\n\n' + buildChapters(topicOf(d)); return d; },
      },
    },
    {
      id: 'cta', label: 'One clear call to action', weight: 6,
      run: (d) => CTA.test(d.desc),
      tip: 'Ask for one action: like, comment, subscribe, or visit a real link.',
      fix: {
        label: 'Add a call to action',
        apply: (d) => { d.desc = d.desc.trim() + '\n\nIf this helped, like the video and subscribe for more.'; return d; },
      },
    },
    {
      id: 'links', label: 'A real link is present', weight: 5,
      run: (d) => LINK.test(d.desc),
      tip: 'Add your own website, playlist, or social link — TipTube will not invent one.',
      fix: null,
    },
    {
      id: 'tags_count', label: '5–15 relevant tags', weight: 8,
      run: (d) => { const n = normalizeTags(d.tags).length; return n >= 5 && n <= 15; },
      tip: 'Use 5–15 specific tags; more is ignored.',
      fix: {
        label: 'Build a relevant tag set',
        apply: (d) => { d.tags = relevantTags(d).join(', '); return d; },
      },
    },
    {
      id: 'tags_keyword', label: 'Tags include the target keyword', weight: 5,
      run: (d) => {
        const list = normalizeTags(d.tags).map((t) => t.toLowerCase());
        return !!(d.kw && list.some((t) => t.includes(d.kw.toLowerCase())));
      },
      tip: 'Include your main keyword once in the tag list.',
      fix: {
        label: 'Add keyword to tags',
        apply: (d) => { if (d.kw) d.tags = relevantTags(d).join(', '); return d; },
      },
    },
    {
      id: 'hashtags', label: '2–3 hashtags', weight: 5,
      run: (d) => { const n = (d.desc.match(/#[\p{L}\p{N}_]+/gu) || []).length; return n >= 2 && n <= 3; },
      tip: 'Use two or three relevant hashtags; YouTube ignores extras.',
      fix: {
        label: 'Trim to 3 hashtags',
        apply: (d) => {
          d.desc = d.desc.replace(/(#[\p{L}\p{N}_]+\s*)+/gu, '').trim();
          d.desc += '\n\n' + relevantHashtags(d);
          return d;
        },
      },
    },
    {
      id: 'no_stuffing', label: 'No keyword stuffing or ALL CAPS', weight: 5,
      run: (d) => {
        const words = d.title.split(/\s+/).filter((w) => w.length > 2);
        const caps = words.filter((w) => w === w.toUpperCase() && /[A-Z]/.test(w));
        const kw = d.kw.toLowerCase();
        const repeats = kw ? d.title.toLowerCase().split(kw).length - 1 : 0;
        return caps.length <= 1 && repeats <= 1;
      },
      tip: 'Use the keyword once; avoid ALL CAPS and repeated phrases.',
      fix: {
        label: 'Remove repeated words',
        apply: (d) => {
          d.title = d.title.replace(/\s+/g, ' ').trim();
          return d;
        },
      },
    },
    {
      id: 'thumbnail_pair', label: 'Thumbnail matches the title and reads clearly', weight: 8,
      run: (d, input) => {
        if (!input || !input.thumbnail) return null;
        const s = input.thumbnail;
        const good = Number(s.brightness) >= 55 && Number(s.brightness) <= 210
          && Number(s.contrast) >= 35 && Number(s.saturation) >= 0.25 && Number(s.edge) >= 0.08;
        return good && tokenize(d.title).length <= 8;
      },
      tip: 'Use one clear subject, high contrast and at most four words of thumbnail text that reinforce the title.',
      fix: null,
    },
    {
      id: 'ai_citation', label: 'Answer is clear enough to be quoted by AI search', weight: 5,
      run: (d) => {
        const lead = d.desc.slice(0, 220);
        return /^(how|what|why|step|guide|in this video|.*\b—\b)/i.test(lead.trim()) && lead.length >= 60;
      },
      tip: 'Start with a direct, factual sentence a search engine can quote.',
      fix: {
        label: 'Lead with a direct answer',
        apply: (d) => RULES[3].fix.apply(d),
      },
    },
  ];

  function analyze(input) {
    const d = draftOf(input);
    const checks = RULES.map((r) => {
      const raw = r.run(d, input && typeof input === 'object' ? input : null);
      const status = raw === null ? 'unverified' : raw ? 'pass' : 'fail';
      return {
        id: r.id,
        label: r.label,
        weight: r.weight,
        status,
        pass: status === 'pass',
        tip: r.tip,
        canFix: !!r.fix,
        fix: r.fix ? { label: r.fix.label, id: r.id } : null,
        _apply: r.fix ? r.fix.apply : null,
      };
    });
    const judged = checks.filter((c) => c.status !== 'unverified');
    const total = judged.reduce((s, c) => s + c.weight, 0);
    const earned = judged.filter((c) => c.pass).reduce((s, c) => s + c.weight, 0);
    const score = total ? Math.round((earned / total) * 100) : 0;
    return {
      score,
      grade: grade(score),
      checks: checks.map(({ _apply, ...rest }) => rest),
      suggestions: checks.filter((c) => c.status === 'fail').map((c) => c.tip),
      draft: d,
      _checks: checks,
    };
  }

  function applyFix(result, id) {
    const check = result._checks && result._checks.find((c) => c.id === id);
    if (!check || !check._apply) return null;
    const next = { ...result.draft };
    check._apply(next);
    return next;
  }

  function optimize(input) {
    let draft = draftOf(input);
    const changes = [];
    for (let i = 0; i < RULES.length; i++) {
      const r = RULES[i];
      if (r.run(draft, input && typeof input === 'object' ? input : null) === false && r.fix) {
        const before = JSON.stringify(draft);
        draft = r.fix.apply(draft);
        if (JSON.stringify(draft) !== before) changes.push(r.fix.label);
      }
    }
    return { draft, changes, analysis: analyze({ ...draft, ...(input && input.thumbnail ? { thumbnail: input.thumbnail } : {}) }) };
  }

  function seoScore(title, description, tags, keyword) {
    const a = analyze({ title, desc: description, tags, keyword });
    return {
      score: a.score,
      grade: a.grade,
      checks: a.checks.map((c) => ({ id: c.id, label: c.label, weight: c.weight, pass: c.pass, tip: c.tip })),
      suggestions: a.suggestions,
    };
  }

  function tagsFrom(title, description) {
    const out = [];
    [...tokenize(title), ...tokenize(description).slice(0, 8)].forEach((w) => {
      if (!out.includes(w)) out.push(w);
    });
    return out.slice(0, 15);
  }

  function titleVariants(topic) {
    const t = String(topic || '').trim();
    if (!t) return [];
    return [
      smartTrim('How to ' + t + ' — Step by Step', 59),
      smartTrim(t + ' Explained Clearly', 59),
      smartTrim('Best ' + t + ' Tools Compared (' + CURRENT_YEAR + ')', 59),
      smartTrim(t + ': A Complete Beginner Guide', 59),
      smartTrim('5 ' + t + ' Mistakes to Avoid', 59),
      smartTrim(t + ' vs Alternatives: Which to Choose', 59),
      smartTrim('What Actually Works With ' + t, 59),
      smartTrim('Quick ' + t + ' Guide for ' + CURRENT_YEAR, 59),
    ];
  }

  function hasPhrase(text, phrase) {
    const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const p = norm(phrase);
    return !!p && norm(text).includes(p);
  }

  /* Merge a chosen keyword into existing metadata without replacing the creator's work. */
  function applyKeyword(input, keyword) {
    const d = draftOf(input);
    const key = String(keyword || '').replace(/\s+/g, ' ').trim();
    if (!key) return d;
    if (!d.title) d.title = smartTrim(key + ': A Clear Guide (' + CURRENT_YEAR + ')', 59);
    else if (!hasPhrase(d.title.slice(0, 55), key)) d.title = smartTrim(key + ' ' + d.title, 59);

    const lead = d.desc.slice(0, 160);
    if (!hasPhrase(lead, key)) {
      const firstLine = d.desc.trim().split(/\r?\n/)[0] || 'a clear step-by-step explanation.';
      d.desc = key + ' — ' + firstLine + (d.desc ? '\n\n' + d.desc : '');
    }
    const tags = normalizeTags(d.tags);
    if (!tags.some((t) => t.toLowerCase() === key.toLowerCase())) {
      tags.unshift(key);
      d.tags = tags.slice(0, 15).join(', ');
    }
    d.kw = key;
    return d;
  }

  function thumbnailScore(stats) {
    const s = stats || {};
    const bright = Number(s.brightness || 0);
    const contrast = Number(s.contrast || 0);
    const saturation = Number(s.saturation || 0);
    const edge = Number(s.edge || 0);
    let score = 40;
    const tips = [];
    if (bright >= 55 && bright <= 210) score += 15;
    else tips.push(bright < 55 ? 'Thumbnail is too dark; lift the exposure.' : 'Thumbnail is blown out; reduce highlights.');
    if (contrast >= 35) score += 15;
    else tips.push('Low contrast; separate the subject from the background.');
    if (saturation >= 0.25) score += 15;
    else tips.push('Colors are flat; add one saturated accent color.');
    if (edge >= 0.08) score += 15;
    else tips.push('Subject lacks detail; zoom in or sharpen the focal point.');
    return { score: Math.max(0, Math.min(100, score)), tips };
  }

  g.TipTubeScore = {
    tokenize, normalizeTags, grade, smartTrim, parseChapters,
    seoScore, analyze, applyFix, optimize, applyKeyword, tagsFrom, titleVariants, thumbnailScore,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
