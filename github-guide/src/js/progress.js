/*
 * progress.js: pure functions over the learner's progress record.
 *
 * No DOM and no storage, so the same file runs in the browser and under
 * Node (see tests/progress.test.js).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).progress = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * lessons, cards, drills, labs, placement: what has been finished.
   * challenges: labs finished without the tap-to-run commands, {t, hints}.
   * capstone:   chapters of the capstone project finished, id -> time.
   * notes:      the learner's own notes, lesson id -> {text, t}.
   * log:        a dated record of what was finished, oldest first.
   * today:      the session planned on the Today page, or null.
   */
  function empty() {
    return {
      lessons: {}, cards: {}, drills: {}, labs: {}, placement: null, t: 0,
      challenges: {}, capstone: {}, notes: {}, log: [], today: null
    };
  }

  var LOG_LIMIT = 3000;

  /** Two log entries are the same event when time, kind and id all match. */
  function logKey(e) { return (e.t || 0) + '|' + e.kind + '|' + e.id; }

  function mergeLog(a, b) {
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (e) {
      if (!e || !e.kind || !e.id || seen[logKey(e)]) return;
      seen[logKey(e)] = true;
      out.push(e);
    });
    out.sort(function (x, y) { return (x.t || 0) - (y.t || 0); });
    return out.length > LOG_LIMIT ? out.slice(out.length - LOG_LIMIT) : out;
  }

  /** The later day's plan wins. On the same day and the same plan, anything ticked on either side stays ticked. */
  function mergeToday(a, b) {
    if (!a || !b) return a || b || null;
    if (a.day !== b.day) return a.day > b.day ? a : b;
    var ids = function (p) { return (p.items || []).map(function (i) { return i.kind + ':' + i.id; }).join(','); };
    if (ids(a) !== ids(b) || a.minutes !== b.minutes) return (b.t || 0) > (a.t || 0) ? b : a;
    var out = JSON.parse(JSON.stringify(a));
    out.items.forEach(function (item, n) { item.done = !!(item.done || (b.items[n] && b.items[n].done)); });
    out.t = Math.max(a.t || 0, b.t || 0);
    return out;
  }

  /**
   * Combine two progress records, for example the phone's and the laptop's.
   * Nothing a learner has earned is ever lost: finished stays finished, a
   * correct answer stays correct, and for flashcards the more recent review
   * wins.
   */
  function merge(a, b) {
    a = a || empty();
    b = b || empty();
    var out = empty();

    var ids = Object.keys(Object.assign({}, a.lessons, b.lessons));
    ids.forEach(function (id) {
      var x = (a.lessons || {})[id] || {}, y = (b.lessons || {})[id] || {};
      var quiz = {}, mission = {};
      [x.quiz || {}, y.quiz || {}].forEach(function (q) {
        Object.keys(q).forEach(function (k) { quiz[k] = Math.max(quiz[k] || 0, q[k] ? 1 : 0); });
      });
      [x.mission || {}, y.mission || {}].forEach(function (m) {
        Object.keys(m).forEach(function (k) { if (m[k]) mission[k] = 1; });
      });
      out.lessons[id] = {
        done: Math.max(x.done || 0, y.done || 0),
        seen: Math.max(x.seen || 0, y.seen || 0),
        quiz: quiz,
        mission: mission
      };
    });

    Object.keys(Object.assign({}, a.cards, b.cards)).forEach(function (id) {
      var x = (a.cards || {})[id], y = (b.cards || {})[id];
      out.cards[id] = !x ? y : !y ? x : (y.seen || 0) > (x.seen || 0) ? y : x;
    });

    Object.keys(Object.assign({}, a.drills, b.drills)).forEach(function (id) {
      var x = (a.drills || {})[id], y = (b.drills || {})[id];
      out.drills[id] = !x ? y : !y ? x : (y.best || 0) > (x.best || 0) ? y : x;
    });

    Object.keys(Object.assign({}, a.labs, b.labs)).forEach(function (id) {
      out.labs[id] = Math.max((a.labs || {})[id] || 0, (b.labs || {})[id] || 0);
    });

    var pa = a.placement, pb = b.placement;
    out.placement = !pa ? pb || null : !pb ? pa : (pb.ts || 0) > (pa.ts || 0) ? pb : pa;

    // A challenge is remembered by its best run: fewest hints, then earliest.
    Object.keys(Object.assign({}, a.challenges, b.challenges)).forEach(function (id) {
      var x = (a.challenges || {})[id], y = (b.challenges || {})[id];
      out.challenges[id] = !x ? y : !y ? x
        : (y.hints || 0) < (x.hints || 0) || ((y.hints || 0) === (x.hints || 0) && (y.t || 0) < (x.t || 0)) ? y : x;
    });

    Object.keys(Object.assign({}, a.capstone, b.capstone)).forEach(function (id) {
      out.capstone[id] = Math.max((a.capstone || {})[id] || 0, (b.capstone || {})[id] || 0);
    });

    // Notes: the more recent edit wins, including an edit that emptied the note.
    Object.keys(Object.assign({}, a.notes, b.notes)).forEach(function (id) {
      var x = (a.notes || {})[id], y = (b.notes || {})[id];
      out.notes[id] = !x ? y : !y ? x : (y.t || 0) > (x.t || 0) ? y : x;
    });

    out.log = mergeLog(a.log, b.log);
    out.today = mergeToday(a.today || null, b.today || null);
    out.t = Math.max(a.t || 0, b.t || 0);
    return out;
  }

  // Spaced repetition, Leitner style: five boxes, longer gaps as you climb.
  var INTERVALS = [0, 1, 3, 7, 16];

  /** The next state of a flashcard after a review. `today` is a day number. */
  function review(card, correct, today, now) {
    var box = correct ? Math.min(((card && card.box) || 0) + 1, INTERVALS.length - 1) : 0;
    return { box: box, due: today + INTERVALS[box], seen: now };
  }

  function isDue(card, today) {
    return !card || card.due <= today;
  }

  /** Completion numbers for one track. */
  function trackStats(track, lessons, progress) {
    var total = 0, done = 0, quizRight = 0, quizTotal = 0, next = null;
    track.lessons.forEach(function (id) {
      var lesson = lessons[id];
      if (!lesson || lesson.stub) return;
      total++;
      var rec = (progress.lessons || {})[id] || {};
      if (rec.done) done++;
      else if (!next) next = id;
      quizTotal += (lesson.quiz || []).length;
      Object.keys(rec.quiz || {}).forEach(function (k) { if (rec.quiz[k]) quizRight++; });
    });
    return {
      total: total, done: done, next: next,
      percent: total ? Math.round((done / total) * 100) : 0,
      quizRight: quizRight, quizTotal: quizTotal
    };
  }

  /**
   * Turn placement-check answers into a suggested starting track: the first
   * track where the learner missed a question.
   */
  function placeFrom(questions, answers, trackOrder) {
    for (var t = 0; t < trackOrder.length; t++) {
      var missed = questions.some(function (q, i) {
        return q.track === trackOrder[t] && answers[i] !== q.answer;
      });
      if (missed) return trackOrder[t];
    }
    return trackOrder[trackOrder.length - 1];
  }

  // ---- Adaptive defaults. A preference can name a fixed choice, or ask the
  // guide to decide from context. These three functions are that decision.

  var LENSES = ['everyday', 'legal', 'ml', 'technical'];

  /** 'rotate' walks through the four lenses, one per lesson, in curriculum order. */
  function resolveLens(pref, lessonIndex) {
    if (pref === 'rotate') return LENSES[((lessonIndex % LENSES.length) + LENSES.length) % LENSES.length];
    return LENSES.indexOf(pref) === -1 ? LENSES[0] : pref;
  }

  /** 'auto' follows the screen: phone steps on a narrow one, browser steps on a wide one. */
  function resolveTool(pref, narrowScreen) {
    return pref === 'auto' ? (narrowScreen ? 'phone' : 'browser') : pref;
  }

  /**
   * 'auto' opens a lesson in Skim when the full text is probably not what
   * you came for: you have finished it, or your placement check put you
   * past its track. Otherwise it opens in Learn.
   * facts: {done, trackIndex, placedIndex} with placedIndex null when unknown.
   */
  function resolveMode(pref, facts) {
    if (pref !== 'auto') return { mode: pref, why: '' };
    if (facts.done) return { mode: 'skim', why: 'done' };
    if (facts.placedIndex !== null && facts.placedIndex !== undefined && facts.trackIndex < facts.placedIndex) return { mode: 'skim', why: 'below' };
    return { mode: 'learn', why: '' };
  }

  return {
    empty: empty, merge: merge, mergeLog: mergeLog, review: review, isDue: isDue, trackStats: trackStats, placeFrom: placeFrom, INTERVALS: INTERVALS,
    resolveLens: resolveLens, resolveTool: resolveTool, resolveMode: resolveMode, LENSES: LENSES
  };
});
