(function (g) {
  'use strict';

  const MAX_QUIZZES = 10;
  const MAX_ANSWERS = 4;
  const MAX_EXPLANATION = 500;

  function clean(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function toSeconds(value) {
    if (typeof value === 'number' && isFinite(value)) return Math.max(0, Math.floor(value));
    const parts = String(value || '').trim().split(':').map((p) => Number(p));
    if (parts.some((n) => !isFinite(n))) return 0;
    return parts.reduce((sum, n) => sum * 60 + n, 0);
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h > 0
      ? h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0')
      : m + ':' + String(sec).padStart(2, '0');
  }

  /* Chapters are the only timestamped, creator-written facts in normal metadata. */
  function parseChapters(description) {
    const lines = String(description || '').split(/\r?\n/);
    const out = [];
    lines.forEach((line) => {
      const m = line.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*(?:[-–—:|]?\s*)?(.+)$/);
      if (!m) return;
      const hours = Number(m[1] || 0);
      const mins = Number(m[2]);
      const secs = Number(m[3]);
      if (mins > 59 || secs > 59) return;
      const label = clean(m[4]);
      if (!label || label.length < 2) return;
      out.push({ time: hours * 3600 + mins * 60 + secs, label: label.slice(0, 120) });
    });
    return out.filter((c, i) => i === 0 || c.time > out[i - 1].time);
  }

  function factLines(source) {
    const raw = String(source.notes || source.transcript || '').split(/\r?\n/);
    const lines = raw.map((l) => clean(l.replace(/^[\d:.\s\-\u2022*]+/, '')))
      .filter((l) => l.length >= 12 && l.length <= 220);
    const seen = new Set();
    return lines.filter((l) => {
      const key = l.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function distractorPool(source, chapters) {
    const pool = [];
    chapters.forEach((c) => pool.push(c.label));
    clean(source.description || '').split(/(?:\r?\n)|(?:\.\s+|!\s+|\?\s+)/).forEach((s) => {
      const line = clean(s);
      if (line.length >= 8 && line.length <= 100 && !/^#|^\d|https?:/i.test(line)) pool.push(line);
    });
    String(source.tags || '').split(',').forEach((t) => {
      const tag = clean(t);
      if (tag.length >= 3) pool.push(tag);
    });
    if (clean(source.keyword)) pool.push(clean(source.keyword));
    if (clean(source.title)) pool.push(clean(source.title));
    const seen = new Set();
    return pool.filter((p) => {
      const key = p.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function makeAnswers(correct, pool, count) {
    const answers = [clean(correct)];
    const wanted = Math.min(count || MAX_ANSWERS, MAX_ANSWERS);
    for (let i = 0; i < pool.length && answers.length < wanted; i++) {
      const candidate = clean(pool[i]);
      if (!candidate || candidate.toLowerCase() === answers[0].toLowerCase()) continue;
      if (answers.some((a) => a.toLowerCase() === candidate.toLowerCase())) continue;
      answers.push(candidate.slice(0, 120));
    }
    while (answers.length < wanted) {
      answers.push('None of the above');
      if (answers.length < wanted) answers.push('All of the above');
    }
    return answers;
  }

  function shuffle(list, correctIndex, seed) {
    const pairs = list.map((text, i) => ({ text, correct: i === correctIndex }));
    let state = (seed || 7) >>> 0;
    for (let i = pairs.length - 1; i > 0; i--) {
      state = (state * 1664525 + 1013904223) >>> 0;
      const j = state % (i + 1);
      const tmp = pairs[i];
      pairs[i] = pairs[j];
      pairs[j] = tmp;
    }
    return {
      answers: pairs.map((p) => p.text),
      correct: pairs.findIndex((p) => p.correct),
    };
  }

  function buildChapterQuiz(chapter, pool, index, duration) {
    const time = Math.min(chapter.time, duration ? Math.max(0, duration - 1) : chapter.time);
    const answers = makeAnswers(chapter.label, pool, MAX_ANSWERS);
    const ordered = shuffle(answers, 0, chapter.time + index * 13);
    return {
      time: formatTime(time),
      seconds: time,
      question: 'What is the topic of the section that starts at ' + formatTime(time) + '?',
      answers: ordered.answers,
      correct: ordered.correct,
      explanation: ('At ' + formatTime(time) + ' the video moves into the “' + chapter.label + '” section.'
        + ' The other options are from different parts of this video.').slice(0, MAX_EXPLANATION),
      source: 'chapter',
      review: false,
    };
  }

  function buildFactQuiz(line, pool, index, seconds) {
    const answers = makeAnswers(line, pool, MAX_ANSWERS);
    const ordered = shuffle(answers, 0, seconds + index * 29);
    return {
      time: formatTime(seconds),
      seconds,
      question: 'Which statement is taught in this video?',
      answers: ordered.answers,
      correct: ordered.correct,
      explanation: ('This point is taken directly from your notes at ' + formatTime(seconds)
        + '. The other options are from other parts of your material.').slice(0, MAX_EXPLANATION),
      source: 'note',
      review: true,
    };
  }

  function spreadTimes(count, duration) {
    if (!duration || duration < 30) return [];
    const out = [];
    for (let i = 0; i < count; i++) {
      const fraction = (i + 1) / (count + 1);
      out.push(Math.max(5, Math.floor(duration * fraction)));
    }
    return out;
  }

  function generateQuizzes(source) {
    const input = source || {};
    const duration = toSeconds(input.duration);
    const chapters = parseChapters(input.description);
    const facts = factLines(input);
    const pool = distractorPool(input, chapters);
    const list = [];

    chapters.slice(0, MAX_QUIZZES).forEach((c, i) => {
      list.push(buildChapterQuiz(c, pool, i, duration));
    });

    if (facts.length && list.length < MAX_QUIZZES) {
      const times = spreadTimes(facts.length, duration);
      facts.forEach((line, i) => {
        if (list.length >= MAX_QUIZZES) return;
        list.push(buildFactQuiz(line, pool, list.length, times[i] || Math.floor(duration * (i + 1) / (facts.length + 1)) || 0));
      });
    }

    if (!list.length && clean(input.title)) {
      const answers = makeAnswers(input.title, pool, MAX_ANSWERS);
      const ordered = shuffle(answers, 0, 3);
      list.push({
        time: '0:15',
        seconds: 15,
        question: 'What is this video mainly about?',
        answers: ordered.answers,
        correct: ordered.correct,
        explanation: 'The correct answer is the video title. The other options come from the tags and description.',
        source: 'title',
        review: true,
      });
    }

    return list.slice(0, MAX_QUIZZES);
  }

  function validateQuiz(q) {
    const errors = [];
    if (!q || !clean(q.question)) errors.push('Question is empty.');
    if (!q || !Array.isArray(q.answers) || q.answers.length < 2) errors.push('Add at least two answers.');
    if (q && q.answers && q.answers.length > MAX_ANSWERS) errors.push('YouTube allows up to four answers.');
    if (q && q.answers && new Set(q.answers.map((a) => clean(a).toLowerCase())).size !== q.answers.length) {
      errors.push('Answers must be different from each other.');
    }
    if (!q || !Number.isInteger(q.correct) || q.correct < 0 || (q.answers && q.correct >= q.answers.length)) {
      errors.push('Choose one correct answer.');
    }
    if (q && clean(q.explanation).length > MAX_EXPLANATION) errors.push('Explanation must be 500 characters or fewer.');
    if (q && toSeconds(q.time) === 0 && clean(q.time) !== '0:00') errors.push('Enter a valid timestamp.');
    return errors;
  }

  g.TipTubeQuiz = {
    MAX_QUIZZES,
    MAX_ANSWERS,
    MAX_EXPLANATION,
    clean,
    toSeconds,
    formatTime,
    parseChapters,
    generateQuizzes,
    validateQuiz,
  };
})(typeof window !== 'undefined' ? window : globalThis);
