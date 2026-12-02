/*
 * plan.js: builds today's study session from what the learner has done.
 *
 * Give it the minutes available and it returns a short list in the order to
 * do it: recall first (review cards, open questions), then apply (one lab or
 * drill), then new material (the lesson to read, last, because reading is the
 * one thing that can stop wherever the time runs out).
 *
 * It is pure. The same input always gives the same plan, so the page can
 * rebuild it safely and the tests can pin it down.
 *
 * No DOM and no storage, so the same file runs in the browser and under
 * Node (see tests/plan.test.js).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).plan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BUDGETS = [10, 20, 40];
  var PLACEMENT_MIN = 4;   // eight short questions
  var MIN_READ = 5;        // less reading time than this is not worth planning
  var SECOND_READ = 8;     // spare minutes needed before a second lesson is started
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var OPEN_QUOTE = String.fromCharCode(8220), CLOSE_QUOTE = String.fromCharCode(8221);

  /** A plan may run a little over the minutes asked for, never more than this. */
  function slackFor(minutes) { return minutes >= 40 ? 3 : minutes >= 20 ? 2 : 1; }
  /** How many cards one session takes: a short, fixed slice. */
  function cardSlice(minutes) { return minutes >= 40 ? 10 : minutes >= 20 ? 8 : 5; }
  function cardMinutes(count) { return Math.max(1, Math.round(count * 0.4)); }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function quote(text) { return OPEN_QUOTE + text + CLOSE_QUOTE; }

  function orderOf(data) {
    var out = [];
    (data.tracks || []).forEach(function (t) { (t.lessons || []).forEach(function (id) { out.push(id); }); });
    return out;
  }

  /** Everything the planner looks at, read once. */
  function context(input) {
    var data = input.data || {}, progress = input.progress || {}, lessons = data.lessons || {};
    var C = {
      data: data, progress: progress, lessons: lessons, tracks: data.tracks || [],
      minutes: +input.minutes > 0 ? +input.minutes : 20, day: +input.day || 0, places: input.places || {},
      recs: progress.lessons || {}, trackIndex: {}, trackById: {}
    };
    C.slack = slackFor(C.minutes);
    C.tracks.forEach(function (t, n) { C.trackIndex[t.id] = n; C.trackById[t.id] = t; });
    // lessons that are written, in curriculum order
    C.order = (input.order || orderOf(data)).filter(function (id) { return lessons[id] && !lessons[id].stub; });
    // finished lessons, the most recently finished first
    C.finished = C.order.filter(function (id) { return (C.recs[id] || {}).done; })
      .sort(function (a, b) { return C.recs[b].done - C.recs[a].done; });
    C.touched = C.order.some(function (id) { var r = C.recs[id]; return !!r && !!(r.seen || r.done); });
    return C;
  }

  // ---------------------------------------------------------------- review cards

  /** Card ids exactly as the flashcard page builds them: terms and commands, in curriculum order, no repeats. */
  function deckIds(C) {
    var ids = [], seen = {};
    C.order.forEach(function (id) {
      var lesson = C.lessons[id];
      (lesson.terms || []).forEach(function (t) {
        var key = 't:' + String(t.term).toLowerCase();
        if (!seen[key]) { seen[key] = true; ids.push(key); }
      });
      (lesson.commands || []).forEach(function (c) {
        var key = 'c:' + c.cmd;
        if (!seen[key]) { seen[key] = true; ids.push(key); }
      });
    });
    return ids;
  }

  function cardsItem(C) {
    var cards = C.progress.cards || {}, due = 0, fresh = 0, n;
    deckIds(C).forEach(function (id) {
      var rec = cards[id];
      if (!rec) fresh++;
      else if ((rec.due || 0) <= C.day) due++;
    });
    if (due > 0) {
      n = Math.min(due, cardSlice(C.minutes));
      return {
        kind: 'cards', id: 'due', title: 'Review ' + plural(n, 'card', 'cards'), min: cardMinutes(n), route: '#cards', count: n,
        why: due > n
          ? plural(due, 'card is', 'cards are') + ' due. This session takes ' + n + ' of them, and the rest keep until tomorrow.'
          : plural(due, 'card is', 'cards are') + ' due today. Recalling ' + (due === 1 ? 'it' : 'them') + ' now is what moves ' + (due === 1 ? 'it' : 'them') + ' to a longer gap.',
        done: false
      };
    }
    // Nothing due: new cards make sense only once there is something read to draw them from.
    if (C.finished.length && fresh > 0) {
      n = Math.min(fresh, 5);
      return {
        kind: 'cards', id: 'new', title: 'Meet ' + plural(n, 'new card', 'new cards'), min: cardMinutes(n), route: '#cards', count: n,
        why: 'Nothing is due today, so meet ' + plural(n, 'card', 'cards') + ' you have not seen yet.', done: false
      };
    }
    return null;
  }

  // ---------------------------------------------------------------- the lesson to read

  function stamp(rec) { return rec ? Math.max(rec.seen || 0, rec.done || 0) : 0; }

  /**
   * The lesson to read next: the one opened most recently and not finished;
   * else the next unfinished lesson of the track the learner is in (the track
   * last worked in, or the one the starting-point check suggested, or the
   * first); then the tracks after it, then the tracks before it.
   * skip: lesson ids already in the plan.
   */
  function pickLesson(C, skip) {
    var best = null, recent = null;
    C.order.forEach(function (id) {
      var r = C.recs[id];
      if (skip[id] || !r) return;
      if (r.seen && !r.done && (!best || r.seen > C.recs[best].seen)) best = id;
    });
    if (best) return { id: best, reason: 'continue' };
    C.order.forEach(function (id) {
      if (stamp(C.recs[id]) && (!recent || stamp(C.recs[id]) > stamp(C.recs[recent]))) recent = id;
    });
    var placement = C.progress.placement;
    var placed = placement && C.trackIndex[placement.track] !== undefined ? placement.track : null;
    var start = recent ? C.trackIndex[C.lessons[recent].track] : placed ? C.trackIndex[placed] : 0;
    if (start === undefined) start = 0;
    for (var step = 0; step < C.tracks.length; step++) {
      var at = (start + step) % C.tracks.length, track = C.tracks[at], next = null;
      (track.lessons || []).forEach(function (id) {
        if (!next && C.lessons[id] && !C.lessons[id].stub && !skip[id] && !(C.recs[id] || {}).done) next = id;
      });
      if (next) {
        return { id: next, reason: step > 0 ? (at < start ? 'earlier' : 'nextTrack') : recent ? 'next' : placed ? 'placed' : 'first' };
      }
    }
    return null;
  }

  /**
   * The parts of a lesson in reading order, as Step view names them, each with
   * a rough share of the reading time. The written sections carry most of it;
   * the closing parts are looked at, not read.
   */
  function partWeights(lesson) {
    var parts = [['part-outcomes', 1], ['part-lens', 1]];
    (lesson.sections || []).forEach(function (s, n) { parts.push(['sec-' + (n + 1), 3]); });
    parts.push(['part-howto', 2], ['part-pitfalls', 1]);
    if (lesson.lab) parts.push(['part-lab', 1]);
    parts.push(['part-mission', 1], ['part-quiz', 2], ['part-commands', 1], ['part-terms', 1], ['part-notes', 0], ['part-ask', 0], ['part-links', 0]);
    return parts;
  }

  /** Minutes of a lesson still to read, judged from the part where Step view was left. */
  function minutesLeft(lesson, place) {
    var parts = partWeights(lesson), whole = lesson.minutes || 10, at = -1, all = 0, ahead = 0;
    parts.forEach(function (p, n) {
      if (p[0] === place) at = n;
      all += p[1];
      if (at !== -1) ahead += p[1];   // the part stopped on is still to read
    });
    if (at <= 0) return { min: whole, resumed: false };
    return { min: Math.max(3, Math.round(whole * ahead / all)), resumed: true };
  }

  var LESSON_WHY = {
    'continue': function () { return 'You opened this lesson and have not finished it.'; },
    next: function (track) { return 'Next in the ' + track.title + ' track.'; },
    placed: function (track) { return 'Your starting-point check suggested the ' + track.title + ' track. This is its first unfinished lesson.'; },
    first: function () { return 'The first lesson of the guide.'; },
    nextTrack: function (track) { return 'The track you were in is finished. ' + track.title + ' comes next.'; },
    earlier: function (track) { return 'The later tracks are finished. This lesson from ' + track.title + ' is still open.'; }
  };

  /**
   * A lesson item sized to the room left. A lesson that fits is planned whole.
   * One that does not is planned as reading for the minutes there are.
   * Returns null when there is too little room to read at all.
   * extra: this is a second lesson, started with time to spare, so it never
   * pushes the session past the minutes asked for.
   */
  function lessonItem(C, pick, room, extra) {
    var lesson = C.lessons[pick.id], track = C.trackById[lesson.track] || { title: lesson.track };
    var left = minutesLeft(lesson, C.places[pick.id]);
    var why = extra ? 'There is time left, so start the next lesson.' : LESSON_WHY[pick.reason](track) + (pick.note ? ' ' + pick.note : '');
    var item = { kind: 'lesson', id: pick.id, title: lesson.title, track: lesson.track, route: '#' + pick.id, done: false };
    if (left.min <= room + (extra ? 0 : C.slack)) {
      item.min = left.min;
      item.part = false;
      item.why = why + (left.resumed ? ' You stopped part-way through, and about ' + plural(left.min, 'minute is', 'minutes are') + ' left.' : '');
      return item;
    }
    if (room < MIN_READ) return null;
    item.min = room;
    item.part = true;
    item.why = why + ' ' + (left.resumed ? 'About ' + left.min + ' minutes of it are left.' : 'The whole lesson takes about ' + left.min + ' minutes.') +
      ' Read for ' + room + ' and stop where you are. Step view, at the top of the lesson, keeps your place.';
    return item;
  }

  // ---------------------------------------------------------------- one practice step

  /**
   * Practice worth offering, best first:
   *   1. the lab that goes with the lesson finished most recently and has not been run ("owed")
   *   2. any other lab whose lesson is finished
   *   3. a drill from a finished lesson that has not been run, the current track first
   * Practice is only ever drawn from lessons already finished.
   */
  function practiceList(C, currentTrack) {
    var out = [], used = {}, labs = C.data.labs || [], byId = {}, labLesson = {};
    var ranLabs = C.progress.labs || {}, ranDrills = C.progress.drills || {};
    labs.forEach(function (lab) { byId[lab.id] = lab; });
    C.order.forEach(function (id) {
      var lesson = C.lessons[id];
      [lesson.lab].concat(lesson.moreLabs || []).forEach(function (labId) { if (labId && !labLesson[labId]) labLesson[labId] = id; });
    });
    function open(lab) { return !!lab && !lab.free && !lab.draft && lab.kind !== 'incident' && !ranLabs[lab.id]; }
    function push(item) {
      if (used[item.kind + ':' + item.id]) return;
      used[item.kind + ':' + item.id] = true;
      out.push(item);
    }
    function labItem(lab, lessonId, owed) {
      return {
        kind: 'lab', id: lab.id, title: lab.title, track: lab.track, min: lab.minutes || 8, route: '#' + lab.id, owed: owed, done: false,
        why: owed ? 'You finished ' + quote(C.lessons[lessonId].title) + ' and have not run its lab yet.'
          : 'A lab from a lesson you have finished: ' + quote(C.lessons[lessonId].title) + '.'
      };
    }
    var last = C.finished[0];
    if (last) {
      [C.lessons[last].lab].concat(C.lessons[last].moreLabs || []).forEach(function (labId) {
        if (open(byId[labId])) push(labItem(byId[labId], last, true));
      });
    }
    labs.forEach(function (lab) {
      var lessonId = labLesson[lab.id];
      if (open(lab) && lessonId && (C.recs[lessonId] || {}).done) push(labItem(lab, lessonId, false));
    });
    var drills = (C.data.drills || []).filter(function (d) { return !ranDrills[d.id] && C.lessons[d.lesson] && (C.recs[d.lesson] || {}).done; });
    drills.filter(function (d) { return d.track === currentTrack; })
      .concat(drills.filter(function (d) { return d.track !== currentTrack; }))
      .forEach(function (d) {
        push({
          kind: 'drill', id: d.id, title: d.title, track: d.track, min: d.minutes || 5, route: '#' + d.id, owed: false, done: false,
          why: 'A short incident with decisions to make, from ' + quote(C.lessons[d.lesson].title) + ', which you have finished.'
        });
      });
    return out;
  }

  // ---------------------------------------------------------------- open questions

  /** The finished lesson, most recent first, that still has quiz questions not answered correctly. */
  function quizItem(C) {
    for (var i = 0; i < C.finished.length; i++) {
      var id = C.finished[i], lesson = C.lessons[id], answers = (C.recs[id] || {}).quiz || {}, right = 0;
      var total = (lesson.quiz || []).length;
      Object.keys(answers).forEach(function (k) { if (answers[k]) right++; });
      var open = total - right;
      if (open > 0) {
        return {
          kind: 'quiz', id: id, title: 'Answer ' + plural(open, 'open question', 'open questions'), track: lesson.track,
          min: Math.max(2, Math.round(open * 0.6)), route: '#' + id, open: open, done: false,
          why: plural(open, 'question', 'questions') + ' in ' + quote(lesson.title) + (open === 1 ? ' is' : ' are') +
            ' still open. Choose Test at the top of the lesson to see only the questions.'
        };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- the plan

  /**
   * Build a session.
   *   input: {minutes, day, now, progress, data, order?, places?, keep?}
   *     day     today's day number (GG.today())
   *     now     the time the plan is made, in milliseconds; kept as `made`
   *     places  lesson id -> the Step view part the learner stopped on
   *     keep    items already done today; they stay at the top, ticked, and
   *             their minutes count against the budget
   * Returns {day, minutes, made, items}. Each item is
   *   {kind, id, title, min, route, why, done} plus small extras
   *   (cards: count; lesson: part; quiz: open; all but cards and placement: track).
   */
  function build(input) {
    input = input || {};
    var C = context(input), items = [], used = 0, has = {}, skip = {};
    function room() { return C.minutes - used; }
    function add(item) {
      items.push(item);
      used += item.min;
      has[item.kind] = true;
      if (item.kind === 'lesson') skip[item.id] = true;
    }
    function fits(item) { return used + item.min <= C.minutes + C.slack; }

    (input.keep || []).forEach(function (item) {
      var copy = {};
      Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
      copy.done = true;
      add(copy);
    });

    // A learner who has opened nothing and taken no starting-point check does that first.
    if (C.order.length && !C.touched && !C.progress.placement && !has.placement) {
      add({
        kind: 'placement', id: 'placement', title: 'Find your starting point', min: PLACEMENT_MIN, route: '#placement', done: false,
        why: 'You have not started yet. Eight short questions suggest which of the four tracks to begin with.'
      });
    }

    // Recall first: a short slice of cards.
    var cards = has.cards ? null : cardsItem(C);
    if (cards && fits(cards)) add(cards);

    var pick = pickLesson(C, skip);
    // Planned alongside the starting-point check, the first lesson is a guess, and says so.
    if (pick && pick.reason === 'first' && has.placement) pick.note = 'If the check above suggests another track, this changes to match.';
    var current = pick ? C.lessons[pick.id].track : C.finished.length ? C.lessons[C.finished[0]].track : null;
    var practice = has.lab || has.drill ? [] : practiceList(C, current);
    var owed = practice.filter(function (p) { return p.owed; }), chosen = null, i;

    // Owed practice is planned before reading. In a short session it takes the place of
    // reading; in a longer one the reading is shortened to make room for it.
    if (pick) {
      for (i = 0; i < owed.length && !chosen; i++) {
        if (C.minutes < 20 ? owed[i].min <= room() + C.slack : owed[i].min <= room() - MIN_READ) chosen = owed[i];
      }
    } else {
      for (i = 0; i < practice.length && !chosen; i++) if (fits(practice[i])) chosen = practice[i];
    }
    if (chosen && pick && C.minutes < 20) {
      chosen.why += ' A session this short fits one main thing, so the next lesson waits until next time.';
      pick = null;
    }

    var reading = pick ? lessonItem(C, pick, room() - (chosen ? chosen.min : 0), false) : null;
    var whole = !reading || !reading.part;   // nothing was squeezed, so extras may follow
    function planned() { return used + (chosen ? chosen.min : 0) + (reading ? reading.min : 0); }

    // Practice that is not owed joins only when the lesson fits whole and there is still room.
    if (!chosen && whole && pick) {
      for (i = 0; i < practice.length && !chosen; i++) {
        if (planned() + practice[i].min <= C.minutes + C.slack) chosen = practice[i];
      }
    }

    var quiz = quizItem(C);
    if (quiz && whole && planned() + quiz.min <= C.minutes + C.slack) add(quiz);
    if (chosen) add(chosen);
    if (reading) add(reading);

    // A long session with room to spare starts the lesson after this one.
    if (reading && whole && room() >= SECOND_READ) {
      var second = pickLesson(C, skip), more = second ? lessonItem(C, second, room(), true) : null;
      if (more) add(more);
    }

    items.forEach(function (item) { delete item.owed; });
    return { day: C.day, minutes: C.minutes, made: +input.now || 0, items: items };
  }

  /**
   * Which items progress itself shows to be done, as a list of true and false
   * in the plan's order. A manual tick is kept in item.done and is not read here.
   */
  function status(plan, progress, data) {
    var made = plan.made || 0, recs = progress.lessons || {}, cards = progress.cards || {};
    return (plan.items || []).map(function (item) {
      if (item.kind === 'placement') return !!progress.placement;
      if (item.kind === 'cards') {
        var reviewed = 0;
        Object.keys(cards).forEach(function (id) { if ((cards[id].seen || 0) >= made) reviewed++; });
        return reviewed >= (item.count || 1);
      }
      if (item.kind === 'lesson') return !!(recs[item.id] || {}).done;
      if (item.kind === 'lab') return !!(progress.labs || {})[item.id];
      if (item.kind === 'drill') return !!(progress.drills || {})[item.id];
      if (item.kind === 'quiz') {
        var lesson = ((data || {}).lessons || {})[item.id], answers = (recs[item.id] || {}).quiz || {}, right = 0;
        Object.keys(answers).forEach(function (k) { if (answers[k]) right++; });
        return !!lesson && (lesson.quiz || []).length > 0 && right >= lesson.quiz.length;
      }
      return false;
    });
  }

  /**
   * The last seven days, oldest first: {day, name, active, today}. A day is
   * active when something was finished, reviewed or opened on it.
   * offsetMinutes is Date.prototype.getTimezoneOffset() for the device.
   */
  function week(progress, day, offsetMinutes) {
    var active = {}, out = [], recs = progress.lessons || {}, cards = progress.cards || {};
    function mark(t) { if (t) active[Math.floor((t - (offsetMinutes || 0) * 60000) / 86400000)] = true; }
    (progress.log || []).forEach(function (e) { mark(e && e.t); });
    Object.keys(cards).forEach(function (id) { mark(cards[id] && cards[id].seen); });
    Object.keys(recs).forEach(function (id) { mark(recs[id].seen); mark(recs[id].done); });
    for (var d = day - 6; d <= day; d++) {
      out.push({ day: d, name: DAYS[(((d + 4) % 7) + 7) % 7], active: !!active[d], today: d === day });
    }
    return out;
  }

  return { BUDGETS: BUDGETS, build: build, status: status, week: week, minutesLeft: minutesLeft };
});
