// The Today page's session planner: what it picks, in what order, and that it keeps to the time.
// Run with:  node --test github-guide/tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const plan = require('../src/js/plan.js');
const { empty } = require('../src/js/progress.js');

const DAY = 20000;                       // a day number, as GG.today() gives
const NOW = DAY * 86400000 + 3600000;    // one hour into that day, in UTC

/** A small curriculum: two tracks of three lessons, with labs, drills and things that must never be planned. */
function world() {
  const lessons = {};
  const mk = (id, track, minutes, extra) => {
    lessons[id] = Object.assign({
      id, track, title: 'Lesson ' + id.toUpperCase(), minutes,
      sections: [{}, {}, {}], quiz: [{}, {}, {}],
      terms: [{ term: 'Term ' + id, def: 'x' }], commands: [{ cmd: 'git ' + id, does: 'x' }]
    }, extra || {});
  };
  mk('a1', 'a', 12); mk('a2', 'a', 14, { lab: 'lab-a2' }); mk('a3', 'a', 15, { lab: 'lab-a3' });
  mk('b1', 'b', 18, { lab: 'lab-b1', moreLabs: ['lab-b1-more'] }); mk('b2', 'b', 20); mk('b3', 'b', 22);
  return {
    tracks: [{ id: 'a', title: 'Alpha', lessons: ['a1', 'a2', 'a3'] }, { id: 'b', title: 'Beta', lessons: ['b1', 'b2', 'b3'] }],
    lessons,
    labs: [
      { id: 'lab-a2', track: 'a', title: 'Lab A2', minutes: 8 }, { id: 'lab-a3', track: 'a', title: 'Lab A3', minutes: 9 },
      { id: 'lab-b1', track: 'b', title: 'Lab B1', minutes: 12 }, { id: 'lab-b1-more', track: 'b', title: 'Lab B1 more', minutes: 14 },
      { id: 'lab-playground', track: 'a', title: 'Free play', minutes: 5, free: true },
      { id: 'lab-incident', track: 'a', title: 'An incident', minutes: 7, kind: 'incident', lesson: 'a1' }
    ],
    drills: [{ id: 'drill-a1', track: 'a', title: 'Drill A1', minutes: 5, lesson: 'a1' }, { id: 'drill-b1', track: 'b', title: 'Drill B1', minutes: 6, lesson: 'b1' }]
  };
}

const CARD_IDS = ['t:term a1', 'c:git a1', 't:term a2', 'c:git a2', 't:term a3', 'c:git a3', 't:term b1', 'c:git b1', 't:term b2', 'c:git b2', 't:term b3', 'c:git b3'];

/** Progress with the given lessons finished, in that order, an hour apart, ending well before NOW. */
function finished(ids, extra) {
  const p = empty();
  ids.forEach((id, n) => { p.lessons[id] = { done: NOW - 86400000 * 3 + n * 3600000, seen: NOW - 86400000 * 3 + n * 3600000, quiz: { 0: 1, 1: 1, 2: 1 }, mission: {} }; });
  return Object.assign(p, extra || {});
}
function build(progress, minutes, more) {
  return plan.build(Object.assign({ minutes, day: DAY, now: NOW, progress, data: world() }, more || {}));
}
const kinds = (p) => p.items.map(i => i.kind);
const total = (p) => p.items.reduce((sum, i) => sum + i.min, 0);
const find = (p, kind) => p.items.find(i => i.kind === kind);

// ---------------------------------------------------------------- who gets what

test('a brand-new learner gets the starting-point check, then the first lesson', () => {
  const ten = build(empty(), 10), twenty = build(empty(), 20), forty = build(empty(), 40);
  assert.deepEqual(kinds(twenty), ['placement', 'lesson']);
  assert.equal(find(twenty, 'placement').route, '#placement');
  assert.equal(find(twenty, 'lesson').id, 'a1');
  assert.equal(find(twenty, 'lesson').part, false, 'twelve minutes of lesson fit after four of questions');
  assert.match(find(twenty, 'lesson').why, /^The first lesson of the guide\. If the check above suggests another track, this changes to match\.$/);
  // ten minutes: the check, then reading for what is left
  assert.deepEqual(kinds(ten), ['placement', 'lesson']);
  assert.equal(find(ten, 'lesson').part, true);
  assert.equal(find(ten, 'lesson').min, 6);
  assert.match(find(ten, 'lesson').why, /whole lesson takes about 12 minutes\. Read for 6 and stop/);
  assert.equal(total(ten), 10);
  // forty minutes: room to start a second lesson, and nothing to review or practice yet
  assert.deepEqual(forty.items.map(i => i.kind + ':' + i.id), ['placement:placement', 'lesson:a1', 'lesson:a2']);
  assert.match(forty.items[2].why, /^There is time left, so start the next lesson\./);
  assert.equal(forty.made, NOW);
  assert.equal(forty.day, DAY);
  assert.equal(forty.minutes, 40);
});

test('after the check, reading starts in the track it suggested', () => {
  const p = empty();
  p.placement = { track: 'b', ts: NOW - 1000 };
  const made = build(p, 20);
  assert.deepEqual(kinds(made), ['lesson']);
  assert.equal(made.items[0].id, 'b1');
  assert.match(made.items[0].why, /suggested the Beta track/);
});

test('a lesson that was opened and not finished is the one to continue', () => {
  const p = finished(['a1']);
  p.lessons.b2 = { done: 0, seen: NOW - 5000, quiz: {}, mission: {} };   // opened out of order, most recently
  p.lessons.a2 = { done: 0, seen: NOW - 90000, quiz: {}, mission: {} };
  const lesson = find(build(p, 40), 'lesson');
  assert.equal(lesson.id, 'b2');
  assert.match(lesson.why, /^You opened this lesson and have not finished it\./);
});

test('the next lesson follows the track last worked in, then the next track, then earlier ones', () => {
  assert.equal(find(build(finished(['a1']), 20), 'lesson').id, 'a2');
  assert.match(find(build(finished(['a1']), 20), 'lesson').why, /^Next in the Alpha track\./);
  const acrossTracks = find(build(finished(['a1', 'a2', 'a3'], { labs: { 'lab-a2': 1, 'lab-a3': 1 } }), 40), 'lesson');
  assert.equal(acrossTracks.id, 'b1');
  assert.match(acrossTracks.why, /Beta comes next/);
  const back = find(build(finished(['b1', 'b2', 'b3'], { labs: { 'lab-b1': 1, 'lab-b1-more': 1 } }), 40), 'lesson');
  assert.equal(back.id, 'a1', 'placed past Alpha, then finished Beta: Alpha is what is left');
  assert.match(back.why, /later tracks are finished/);
});

test('when every lesson is finished the session is recall and practice only', () => {
  const p = finished(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);
  const made = build(p, 40);
  assert.equal(find(made, 'lesson'), undefined);
  assert.deepEqual(kinds(made), ['cards', 'lab']);
  // and with nothing left at all, the plan is simply empty
  p.labs = { 'lab-a2': 1, 'lab-a3': 1, 'lab-b1': 1, 'lab-b1-more': 1 };
  p.drills = { 'drill-a1': { best: 1, of: 2 }, 'drill-b1': { best: 1, of: 2 } };
  CARD_IDS.forEach(id => { p.cards[id] = { box: 4, due: DAY + 9, seen: 5 }; });
  assert.deepEqual(build(p, 40).items, []);
});

// ---------------------------------------------------------------- review cards

test('cards that are due come first, as a short slice sized to the session', () => {
  const p = finished(['a1']);
  CARD_IDS.forEach(id => { p.cards[id] = { box: 1, due: DAY - 1, seen: NOW - 86400000 * 2 }; });
  p.cards['t:not in the deck any more'] = { box: 1, due: DAY - 5, seen: 1 };
  for (const [minutes, count, min] of [[10, 5, 2], [20, 8, 3], [40, 10, 4]]) {
    const cards = build(p, minutes).items[0];
    assert.equal(cards.kind, 'cards');
    assert.equal(cards.id, 'due');
    assert.equal(cards.count, count, minutes + ' minutes');
    assert.equal(cards.min, min);
    assert.equal(cards.title, 'Review ' + count + ' cards');
    assert.match(cards.why, /^12 cards are due\. This session takes \d+ of them/);
    assert.equal(cards.route, '#cards');
  }
  const few = finished(['a1']);
  few.cards['t:term a1'] = { box: 1, due: DAY, seen: 5 };
  CARD_IDS.slice(1).forEach(id => { few.cards[id] = { box: 2, due: DAY + 3, seen: 5 }; });
  assert.equal(build(few, 20).items[0].title, 'Review 1 card');
  assert.match(build(few, 20).items[0].why, /^1 card is due today\. Recalling it now is what moves it to a longer gap\.$/);
});

test('with nothing due, new cards are offered only once a lesson has been finished', () => {
  const reader = build(finished(['a1']), 20).items[0];
  assert.equal(reader.kind + ':' + reader.id, 'cards:new');
  assert.equal(reader.count, 5);
  assert.equal(reader.title, 'Meet 5 new cards');
  const opened = empty();
  opened.lessons.a1 = { done: 0, seen: NOW - 5000, quiz: {}, mission: {} };
  assert.equal(find(build(opened, 20), 'cards'), undefined, 'nothing read to the end yet, so nothing to draw cards from');
});

test('card ids are built the way the flashcard page builds them', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'views-review.js'), 'utf8');
  assert.ok(page.includes("'t:' + t.term.toLowerCase()"), 'the flashcard page changed how it names term cards');
  assert.ok(page.includes("'c:' + c.cmd"), 'the flashcard page changed how it names command cards');
});

// ---------------------------------------------------------------- practice

test('a lab owed for the lesson just finished is planned ahead of reading', () => {
  const p = finished(['a1', 'a2']);                          // a2 finished last; its lab has not been run
  const twenty = build(p, 20);
  assert.deepEqual(twenty.items.map(i => i.kind + ':' + i.id), ['cards:new', 'lab:lab-a2', 'lesson:a3']);
  assert.match(find(twenty, 'lab').why, /^You finished .Lesson A2. and have not run its lab yet\.$/);
  assert.equal(find(twenty, 'lesson').part, true, 'reading is shortened to make room');
  assert.equal(find(twenty, 'lesson').min, 10);
  assert.equal(total(twenty), 20);
  // ten minutes fits one main thing: today it is the lab
  const ten = build(p, 10);
  assert.deepEqual(kinds(ten), ['cards', 'lab']);
  assert.match(find(ten, 'lab').why, /fits one main thing, so the next lesson waits until next time\.$/);
  // forty minutes fits everything, in the order recall, apply, read
  const forty = build(p, 40);
  assert.deepEqual(forty.items.map(i => i.kind + ':' + i.id), ['cards:new', 'lab:lab-a2', 'lesson:a3', 'lesson:b1']);
  assert.equal(forty.items[2].part, false);
  assert.equal(forty.items[3].part, true);
  assert.equal(total(forty), 40);
  assert.equal(forty.items.some(i => 'owed' in i), false, 'working fields do not leak into the plan');
});

test('a lab too long for a short session leaves the reading in place', () => {
  const p = finished(['a1', 'a2', 'a3', 'b1'], { labs: { 'lab-a2': 1, 'lab-a3': 1 } });   // b1's lab is 12 minutes
  const ten = build(p, 10);
  assert.deepEqual(kinds(ten), ['cards', 'lesson']);
  assert.equal(find(ten, 'lesson').id, 'b2');
  const twenty = build(p, 20);
  assert.deepEqual(twenty.items.map(i => i.kind + ':' + i.id), ['cards:new', 'lab:lab-b1', 'lesson:b2']);
  assert.equal(total(twenty), 20);
});

test('practice that is not owed joins only when the lesson still fits whole', () => {
  const p = finished(['a1']);                                // a1 has no lab; its drill has not been run
  const twenty = build(p, 20);
  assert.deepEqual(twenty.items.map(i => i.kind + ':' + i.id), ['cards:new', 'drill:drill-a1', 'lesson:a2']);
  assert.equal(find(twenty, 'lesson').part, false);
  assert.ok(total(twenty) <= 22);
  assert.match(find(twenty, 'drill').why, /^A short incident with decisions to make, from .Lesson A1., which you have finished\.$/);
  const ten = build(p, 10);
  assert.deepEqual(kinds(ten), ['cards', 'lesson'], 'no room for a drill beside the reading');
});

test('practice comes only from finished lessons, and never from free play or incidents', () => {
  const opened = empty();
  opened.lessons.a2 = { done: 0, seen: NOW - 5000, quiz: {}, mission: {} };
  assert.deepEqual(kinds(build(opened, 40)), ['lesson', 'lesson']);
  const all = finished(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);
  for (const minutes of plan.BUDGETS) {
    for (const item of build(all, minutes).items) assert.ok(!/playground|incident/.test(item.id), item.id);
  }
});

test('an older lab from a finished lesson is offered when the session has room', () => {
  const p = finished(['a2', 'a1']);                          // a1 finished last (no lab); a2's lab was never run
  const forty = build(p, 40);
  assert.equal(find(forty, 'lab').id, 'lab-a2');
  assert.match(find(forty, 'lab').why, /^A lab from a lesson you have finished/);
});

// ---------------------------------------------------------------- open questions

test('open questions in a finished lesson are offered when there is room', () => {
  const p = finished(['a1', 'a2'], { labs: { 'lab-a2': 1 }, drills: { 'drill-a1': { best: 2, of: 2 } } });
  p.lessons.a2.quiz = { 0: 1 };                              // two of three still open
  const forty = build(p, 40), quiz = find(forty, 'quiz');
  assert.deepEqual(kinds(forty).slice(0, 2), ['cards', 'quiz'], 'recall comes before reading');
  assert.equal(quiz.id, 'a2');
  assert.equal(quiz.open, 2);
  assert.equal(quiz.title, 'Answer 2 open questions');
  assert.match(quiz.why, /^2 questions in .Lesson A2. are still open\. Choose Test/);
  assert.equal(quiz.route, '#a2');
  p.lessons.a2.quiz = { 0: 1, 1: 1 };
  assert.equal(find(build(p, 40), 'quiz').title, 'Answer 1 open question');
});

// ---------------------------------------------------------------- keeping to the time

test('a lesson partly read in Step view is sized by what is left of it', () => {
  const lesson = world().lessons.b3;                         // 22 minutes, three sections, no lab
  assert.deepEqual(plan.minutesLeft(lesson, undefined), { min: 22, resumed: false });
  assert.deepEqual(plan.minutesLeft(lesson, 'part-outcomes'), { min: 22, resumed: false }, 'the first part means not started');
  assert.deepEqual(plan.minutesLeft(lesson, 'sec-3'), { min: 13, resumed: true });
  assert.deepEqual(plan.minutesLeft(lesson, 'part-links'), { min: 3, resumed: true });
  assert.deepEqual(plan.minutesLeft(lesson, 'no-such-part'), { min: 22, resumed: false });
  const p = finished(['a1', 'a2', 'a3', 'b1', 'b2'], { labs: { 'lab-a2': 1, 'lab-a3': 1, 'lab-b1': 1, 'lab-b1-more': 1 } });
  p.lessons.b3 = { done: 0, seen: NOW - 5000, quiz: {}, mission: {} };
  const without = find(build(p, 20), 'lesson'), withPlace = find(build(p, 20, { places: { b3: 'sec-3' } }), 'lesson');
  assert.equal(without.part, true);
  assert.equal(withPlace.part, false);
  assert.equal(withPlace.min, 13);
  assert.match(withPlace.why, /You stopped part-way through, and about 13 minutes are left\.$/);
});

test('items already done today are kept at the top and count against the time', () => {
  const p = finished(['a1', 'a2']);
  const first = build(p, 10);                                // cards, then the owed lab
  const kept = first.items.map(i => Object.assign({}, i));
  const grown = build(p, 40, { keep: kept });
  assert.deepEqual(grown.items.slice(0, 2).map(i => i.kind + ':' + i.id + ':' + i.done), ['cards:new:true', 'lab:lab-a2:true']);
  assert.equal(grown.items.filter(i => i.kind === 'cards').length, 1, 'no second helping of cards');
  assert.equal(grown.items.filter(i => i.kind === 'lab' || i.kind === 'drill').length, 1, 'one practice step a session');
  assert.equal(grown.items[2].kind, 'lesson');
  assert.ok(total(grown) <= 43);
  assert.equal(kept[0].done, false, 'the items handed in are not changed');
});

function randomProgress(seed) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const w = world(), p = empty();
  Object.keys(w.lessons).forEach((id, n) => {
    const roll = rnd();
    if (roll < 0.45) p.lessons[id] = { done: NOW - 900000 + n * 1000 + Math.floor(rnd() * 500), seen: NOW - 950000, quiz: rnd() < 0.5 ? { 0: 1, 1: 1, 2: 1 } : { 0: 1 }, mission: {} };
    else if (roll < 0.6) p.lessons[id] = { done: 0, seen: NOW - 800000 + Math.floor(rnd() * 1000), quiz: {}, mission: {} };
  });
  CARD_IDS.forEach(id => { if (rnd() < 0.5) p.cards[id] = { box: 1, due: DAY - 2 + Math.floor(rnd() * 5), seen: NOW - 86400000 }; });
  w.labs.forEach(l => { if (rnd() < 0.3) p.labs[l.id] = NOW - 1000; });
  w.drills.forEach(d => { if (rnd() < 0.3) p.drills[d.id] = { best: 1, of: 2 }; });
  if (rnd() < 0.3) p.placement = { track: rnd() < 0.5 ? 'a' : 'b', ts: NOW - 2000 };
  return p;
}

test('whatever the learner has done, a plan is well formed and keeps to the time', () => {
  const KINDS = ['placement', 'cards', 'quiz', 'lab', 'drill', 'lesson'];
  for (let seed = 1; seed <= 400; seed++) {
    const p = randomProgress(seed);
    for (const minutes of plan.BUDGETS) {
      const made = build(p, minutes), where = `seed ${seed}, ${minutes} minutes: ${made.items.map(i => i.kind + ':' + i.id + '(' + i.min + ')').join(' ')}`;
      assert.deepEqual(made, build(p, minutes), 'the same input gives the same plan: ' + where);
      assert.ok(total(made) <= minutes + 3, 'over time: ' + where);
      assert.ok(made.items.length <= 6, where);
      assert.equal(new Set(made.items.map(i => i.kind + ':' + i.id)).size, made.items.length, 'a repeat: ' + where);
      assert.ok(made.items.filter(i => i.kind === 'cards').length <= 1, where);
      assert.ok(made.items.filter(i => i.kind === 'lab' || i.kind === 'drill').length <= 1, where);
      assert.ok(made.items.filter(i => i.kind === 'lesson').length <= 2, where);
      // the order is always: starting point, recall, apply, read
      const rank = made.items.map(i => KINDS.indexOf(i.kind));
      assert.deepEqual(rank, rank.slice().sort((x, y) => x - y), 'out of order: ' + where);
      for (const item of made.items) {
        assert.ok(KINDS.includes(item.kind), where);
        assert.ok(Number.isInteger(item.min) && item.min >= 1, 'minutes: ' + where);
        assert.match(item.route, /^#[a-z0-9-]+$/, where);
        assert.equal(item.done, false, where);
        assert.ok(typeof item.title === 'string' && item.title.length > 3, where);
        assert.ok(typeof item.why === 'string' && item.why.length > 20 && /\.$/.test(item.why), 'needs a reason in a full sentence: ' + where);
        assert.ok(!/[!—]/.test(item.why + item.title), 'no exclamation marks or long dashes: ' + item.why);
        if (item.kind === 'lesson' && item.part) assert.ok(item.min >= 5, 'too little reading to plan: ' + where);
      }
    }
  }
});

test('any number of minutes is kept to, not only the three the page offers', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const p = randomProgress(seed);
    for (const minutes of [5, 12, 15, 25, 30, 60, 90]) {
      const made = build(p, minutes);
      assert.ok(total(made) <= minutes + 3, `seed ${seed}, ${minutes} minutes: ${total(made)} planned`);
      assert.equal(made.minutes, minutes);
    }
  }
  // no minutes given: a 20-minute session
  assert.equal(plan.build({ day: DAY, now: NOW, progress: empty(), data: world() }).minutes, 20);
  // nothing given at all: an empty plan, not an error
  assert.deepEqual(plan.build().items, []);
});

// ---------------------------------------------------------------- what counts as done

test('progress itself ticks an item: the check taken, cards reviewed, a lesson, lab or drill finished, questions answered', () => {
  const data = world(), p = finished(['a1', 'a2']);
  p.lessons.a2.quiz = { 0: 1 };
  const made = { day: DAY, minutes: 40, made: NOW, items: [
    { kind: 'placement', id: 'placement' }, { kind: 'cards', id: 'due', count: 2 }, { kind: 'quiz', id: 'a2' },
    { kind: 'lab', id: 'lab-a2' }, { kind: 'drill', id: 'drill-a1' }, { kind: 'lesson', id: 'a3' }, { kind: 'mystery', id: 'x' }
  ] };
  assert.deepEqual(plan.status(made, p, data), [false, false, false, false, false, false, false]);
  p.placement = { track: 'a', ts: NOW + 1 };
  p.cards['t:term a1'] = { box: 1, due: DAY + 1, seen: NOW + 5 };
  p.cards['c:git a1'] = { box: 1, due: DAY + 1, seen: NOW - 5 };   // reviewed before the plan was made: does not count
  assert.deepEqual(plan.status(made, p, data).slice(0, 2), [true, false]);
  p.cards['c:git a1'].seen = NOW + 9;
  p.lessons.a2.quiz = { 0: 1, 1: 1, 2: 1 };
  p.labs['lab-a2'] = NOW + 10;
  p.drills['drill-a1'] = { best: 1, of: 2, ts: NOW + 11 };
  p.lessons.a3 = { done: NOW + 12, seen: NOW + 2, quiz: {}, mission: {} };
  assert.deepEqual(plan.status(made, p, data), [true, true, true, true, true, true, false]);
  assert.deepEqual(plan.status({ items: [] }, p, data), []);
});

test('the last seven days are named in order, and a day counts when something happened on it', () => {
  const p = empty();
  p.log.push({ t: (DAY - 2) * 86400000 + 1000, kind: 'lesson', id: 'a1' });
  p.cards['t:term a1'] = { box: 1, due: DAY, seen: (DAY - 5) * 86400000 + 1000 };
  p.lessons.a2 = { done: 0, seen: DAY * 86400000 + 1000, quiz: {}, mission: {} };
  const days = plan.week(p, DAY, 0);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map(d => d.day), [DAY - 6, DAY - 5, DAY - 4, DAY - 3, DAY - 2, DAY - 1, DAY]);
  assert.deepEqual(days.map(d => d.active), [false, true, false, false, true, false, true]);
  assert.deepEqual(days.map(d => d.today), [false, false, false, false, false, false, true]);
  // day 0 was a Thursday, so day 20000 (2024-10-04) was a Friday
  assert.deepEqual(days.map(d => d.name), ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  // one second into a UTC day is still the evening before for someone five hours behind UTC
  const west = plan.week(p, DAY, 300);
  assert.deepEqual(west.map(d => d.active), [true, false, false, true, false, true, false]);
});

// ---------------------------------------------------------------- the real curriculum

test('with the real lessons, labs and drills, every plan points at things that exist', () => {
  const content = path.join(__dirname, '..', 'content');
  const manifest = JSON.parse(fs.readFileSync(path.join(content, 'tracks.json'), 'utf8'));
  const data = { tracks: manifest.tracks, lessons: {}, labs: JSON.parse(fs.readFileSync(path.join(content, 'labs.json'), 'utf8')), drills: [] };
  for (const track of fs.readdirSync(path.join(content, 'lessons'))) {
    const dir = path.join(content, 'lessons', track);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
      const lesson = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      data.lessons[lesson.id] = lesson;
    }
  }
  for (const name of fs.readdirSync(path.join(content, 'drills')).filter(f => f.endsWith('.json'))) {
    data.drills.push(...JSON.parse(fs.readFileSync(path.join(content, 'drills', name), 'utf8')));
  }
  const order = manifest.tracks.flatMap(t => t.lessons);
  const routes = new Set(['placement', 'cards'].concat(order, data.labs.map(l => l.id), data.drills.map(d => d.id)));
  let plans = 0, withPractice = 0;
  for (let done = 0; done <= order.length; done++) {
    const p = empty();
    order.slice(0, done).forEach((id, n) => { p.lessons[id] = { done: NOW - 86400000 + n * 60000, seen: NOW - 86400000 + n * 60000, quiz: {}, mission: {} }; });
    for (const minutes of plan.BUDGETS) {
      const made = plan.build({ minutes, day: DAY, now: NOW, progress: p, data, order });
      plans++;
      assert.ok(total(made) <= minutes + 3, `${done} lessons done, ${minutes} minutes: ${total(made)} planned`);
      assert.ok(made.items.length >= 1, `${done} lessons done, ${minutes} minutes: an empty plan`);
      for (const item of made.items) {
        assert.ok(routes.has(item.route.slice(1)), `${item.route} does not exist`);
        if (item.kind === 'lab') { withPractice++; assert.ok(!data.labs.find(l => l.id === item.id).free); }
        if (item.kind === 'drill') withPractice++;
        if (item.kind === 'lesson') assert.equal(item.track, data.lessons[item.id].track);
      }
      if (done < order.length) assert.ok(find(made, 'lesson') || find(made, 'lab'), `${done} done, ${minutes} min: neither reading nor an owed lab`);
    }
  }
  assert.equal(plans, (order.length + 1) * 3);
  assert.ok(withPractice > 20, `practice should be a regular part of sessions, found it in ${withPractice} of ${plans}`);
});
