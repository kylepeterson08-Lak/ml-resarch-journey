// The learning record and the notes export: rows, totals, CSV and Markdown.
// Run with:  node --test github-guide/tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const R = require('../src/js/record.js');

// A small guide, in the shape the built site loads (dist/data/content.json).
const DATA = {
  site: { title: 'GitHub Inside Out' },
  tracks: [
    { id: 'basics', letter: 'B', title: 'Basics', lessons: ['basics-commits', 'basics-branches'] },
    { id: 'expert', letter: 'E', title: 'Expert', lessons: ['expert-internals', 'expert-planned'] }
  ],
  lessons: {
    'basics-commits': { id: 'basics-commits', track: 'basics', title: 'Commits: snapshots with a signature', minutes: 12 },
    'basics-branches': { id: 'basics-branches', track: 'basics', title: 'Branches: parallel lines of work', minutes: 13 },
    'expert-internals': { id: 'expert-internals', track: 'expert', title: 'Git internals, "blobs" and trees', minutes: 20 },
    'expert-planned': { id: 'expert-planned', track: 'expert', title: 'Planned', stub: true }
  },
  labs: [
    { id: 'lab-branching', track: 'basics', title: 'Branch, commit, switch back', minutes: 8 },
    { id: 'lab-leaked-secret', track: 'expert', title: 'A secret was pushed', minutes: 10, kind: 'incident' }
  ],
  drills: [{ id: 'drill-legal-hold', track: 'expert', title: 'A dispute is coming, and cleanup is scheduled', minutes: 6 }],
  capstone: { chapters: [{ id: 'capstone-basics', track: 'basics', title: 'Start the record', minutes: 15 }] }
};

const NOON = Date.UTC(2026, 11, 2, 12, 0, 0);   // 2 December 2026, midday in London
const DAY = 24 * 60 * 60 * 1000;
const UTC = { offset: 0 };

/** A reader for CSV as the convention defines it, to check that what is written can be read back. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---------------------------------------------------------------- dates and durations

test('a date is the calendar date where the learner was', () => {
  const lateEvening = Date.UTC(2026, 11, 2, 3, 0, 0);          // 03:00 in London
  assert.equal(R.isoDate(lateEvening, 0), '2026-12-02');
  assert.equal(R.isoDate(lateEvening, 360), '2026-12-01', 'still the evening before in Chicago');
  assert.equal(R.isoDate(lateEvening, -600), '2026-12-02', 'already afternoon in Sydney');
  assert.equal(R.isoDate(Date.UTC(2027, 0, 1, 0, 30, 0), 300), '2026-12-31', 'a year boundary');
  assert.equal(R.isoDate(Date.UTC(2026, 1, 28, 23, 59, 0), -60), '2026-03-01', 'a month boundary');
  // with no offset given, it agrees with the device's own clock
  const d = new Date(NOON);
  const local = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  assert.equal(R.isoDate(NOON), local);
});

test('a length of time is written in whole words', () => {
  assert.equal(R.duration(0), '0 minutes');
  assert.equal(R.duration(1), '1 minute');
  assert.equal(R.duration(45), '45 minutes');
  assert.equal(R.duration(60), '1 hour');
  assert.equal(R.duration(61), '1 hour 1 minute');
  assert.equal(R.duration(125), '2 hours 5 minutes');
  assert.equal(R.duration(-5), '0 minutes');
  assert.equal(R.duration('not a number'), '0 minutes');
});

// ---------------------------------------------------------------- rows

test('every kind of finished work becomes a readable row', () => {
  const log = [
    { t: NOON, kind: 'lesson', id: 'basics-commits', min: 12 },
    { t: NOON + 1000, kind: 'lab', id: 'lab-branching', min: 8 },
    { t: NOON + 2000, kind: 'lab', id: 'lab-leaked-secret', min: 10 },
    { t: NOON + 3000, kind: 'challenge', id: 'lab-branching', min: 8, hints: 0 },
    { t: NOON + 4000, kind: 'challenge', id: 'lab-branching', min: 8, hints: 2 },
    { t: NOON + 5000, kind: 'drill', id: 'drill-legal-hold', min: 6, score: 3, of: 4 },
    { t: NOON + 6000, kind: 'capstone', id: 'capstone-basics', min: 15 }
  ];
  const rows = R.rows(log, DATA, UTC);
  assert.deepEqual(rows.map(r => [r.label, r.title, r.track, r.minutes, r.detail]), [
    ['Lesson', 'Commits: snapshots with a signature', 'Basics', 12, ''],
    ['Lab', 'Branch, commit, switch back', 'Basics', 8, ''],
    ['Incident', 'A secret was pushed', 'Expert', 10, ''],
    ['Challenge', 'Branch, commit, switch back', 'Basics', 8, 'no hints'],
    ['Challenge', 'Branch, commit, switch back', 'Basics', 8, '2 hints'],
    ['Drill', 'A dispute is coming, and cleanup is scheduled', 'Expert', 6, 'best choice at 3 of 4 steps'],
    ['Capstone', 'Start the record', 'Basics', 15, '']
  ]);
  assert.ok(rows.every(r => r.date === '2026-12-02' && r.known && r.t >= NOON));
  assert.deepEqual(rows.map(r => r.kind), ['lesson', 'lab', 'incident', 'challenge', 'challenge', 'drill', 'capstone']);
  assert.deepEqual(rows.map(r => r.trackId), ['basics', 'basics', 'expert', 'basics', 'basics', 'expert', 'basics']);
  assert.equal(R.rows([{ t: NOON, kind: 'challenge', id: 'lab-branching', hints: 1 }], DATA, UTC)[0].detail, '1 hint');
});

test('the log keeps its order, and each row is dated where the learner was', () => {
  const log = [{ t: NOON - DAY, kind: 'lesson', id: 'basics-commits', min: 12 }, { t: NOON + 13 * 60 * 60 * 1000, kind: 'lesson', id: 'basics-branches', min: 13 }];
  assert.deepEqual(R.rows(log, DATA, { offset: 0 }).map(r => r.date), ['2026-12-01', '2026-12-03']);
  assert.deepEqual(R.rows(log, DATA, { offset: 360 }).map(r => r.date), ['2026-12-01', '2026-12-02']);
});

test('work on content that was later renamed or removed still has a row', () => {
  const rows = R.rows([
    { t: NOON, kind: 'lesson', id: 'basics-old-name', min: 9 },
    { t: NOON, kind: 'lab', id: 'lab-gone' },
    { t: NOON, kind: 'lesson', id: 'expert-planned', min: 4 },          // listed in the curriculum, never written
    { t: NOON, kind: 'capstone', id: 'capstone-basics', min: 15 },
    { t: NOON, kind: 'seminar', id: 'something-new', min: 30 }          // a kind this version has not heard of
  ], Object.assign({}, DATA, { capstone: null }), UTC);
  assert.deepEqual(rows.map(r => [r.label, r.title, r.track, r.minutes, r.known]), [
    ['Lesson', 'basics-old-name', '', 9, false],
    ['Lab', 'lab-gone', '', 0, false],
    ['Lesson', 'expert-planned', '', 4, false],
    ['Capstone', 'capstone-basics', '', 15, false],
    ['seminar', 'something-new', '', 30, false]
  ]);
});

test('minutes come from the entry, then from the guide, and are never negative or fractional', () => {
  const minutes = (entry) => R.rows([Object.assign({ t: NOON, kind: 'lesson', id: 'basics-commits' }, entry)], DATA, UTC)[0].minutes;
  assert.equal(minutes({ min: 7 }), 7, 'what was written down when it was finished');
  assert.equal(minutes({}), 12, 'missing: what the guide says today');
  assert.equal(minutes({ min: 0 }), 12);
  assert.equal(minutes({ min: -3 }), 12);
  assert.equal(minutes({ min: 'abc' }), 12);
  assert.equal(minutes({ min: 7.6 }), 8);
});

test('things that are not log entries are left out, and nothing crashes on an empty log', () => {
  assert.deepEqual(R.rows(undefined, DATA, UTC), []);
  assert.deepEqual(R.rows([], undefined, UTC), []);
  assert.equal(R.rows([null, 'text', {}, { kind: 'lesson' }, { id: 'x' }, { t: NOON, kind: 'lesson', id: 'basics-commits' }], DATA, UTC).length, 1);
  assert.equal(R.rows([{ t: NOON, kind: 'lesson', id: 'constructor' }], DATA, UTC)[0].title, 'constructor', 'an id is never looked up on the object itself');
});

test('totals count the rows, the minutes and the days', () => {
  const rows = R.rows([
    { t: NOON - DAY, kind: 'lesson', id: 'basics-commits', min: 12 },
    { t: NOON, kind: 'lab', id: 'lab-branching', min: 8 },
    { t: NOON + 60000, kind: 'drill', id: 'drill-legal-hold', min: 45, score: 4, of: 4 }
  ], DATA, UTC);
  assert.deepEqual(R.totals(rows), { items: 3, minutes: 65, time: '1 hour 5 minutes', days: 2 });
  assert.deepEqual(R.totals([]), { items: 0, minutes: 0, time: '0 minutes', days: 0 });
});

// ---------------------------------------------------------------- CSV

test('the record as CSV: a header, one line per row, ISO dates, CR LF line ends', () => {
  const rows = R.rows([
    { t: NOON, kind: 'lesson', id: 'basics-commits', min: 12 },
    { t: NOON, kind: 'drill', id: 'drill-legal-hold', min: 6, score: 3, of: 4 }
  ], DATA, UTC);
  assert.equal(R.toCsv(rows),
    'Date,Type,Title,Track,Minutes,Detail\r\n' +
    '2026-12-02,Lesson,Commits: snapshots with a signature,Basics,12,\r\n' +
    '2026-12-02,Drill,"A dispute is coming, and cleanup is scheduled",Expert,6,best choice at 3 of 4 steps\r\n');
  assert.equal(R.toCsv([]), 'Date,Type,Title,Track,Minutes,Detail\r\n');
  const marked = R.toCsv(rows, { bom: true });
  assert.equal(marked.charCodeAt(0), 0xFEFF, 'the mark that tells Excel the file is UTF-8');
  assert.equal(marked.slice(1), R.toCsv(rows));
});

test('commas, quotes and line breaks in a title survive the trip through CSV', () => {
  const nasty = ['plain', 'a, b', 'say "hi"', 'two\nlines', 'cr\r\nlf', ' padded ', '"', ',', 'curly “quotes” and é'];
  const rows = nasty.map(title => ({ date: '2026-12-02', label: 'Lesson', title, track: 'Basics', minutes: 5, detail: title }));
  const back = parseCsv(R.toCsv(rows));
  assert.equal(back.length, nasty.length + 1);
  back.slice(1).forEach((cells, i) => {
    assert.equal(cells.length, 6, `row ${i} has six fields`);
    assert.equal(cells[2], nasty[i]);
    assert.equal(cells[5], nasty[i]);
    assert.equal(cells[4], '5');
  });
});

test('a field a spreadsheet would run as a formula is defused', () => {
  for (const start of ['=', '+', '-', '@']) {
    const field = R.csvField(start + 'HYPERLINK("http://example.com","x")');
    assert.ok(field.startsWith('"\'' + start) || field.startsWith("'" + start), field);
  }
  assert.equal(R.csvField('=1+1'), "'=1+1");
  assert.equal(R.csvField('a=b'), 'a=b', 'only the start of a field matters');
  // an id merged in from a pasted export is the one place outside text can arrive
  const rows = R.rows([{ t: NOON, kind: 'lesson', id: '=cmd|\' /C calc\'!A0', min: 1 }], DATA, UTC);
  assert.match(R.toCsv(rows).split('\r\n')[1], /^2026-12-02,Lesson,'=cmd/);
  // minutes are always a plain whole number
  assert.match(R.toCsv([{ date: '2026-12-02', label: 'Lesson', title: 't', track: '', minutes: '=1+1', detail: '' }]), /,0,\r\n$/);
});

// ---------------------------------------------------------------- notes

const NOTES = {
  'expert-internals': { text: 'Objects are named by their content.', t: NOON },
  'basics-branches': { text: 'A branch is a pointer.\nHEAD says where I am.', t: NOON - DAY },
  'basics-commits': { text: '   \n', t: NOON },                                   // emptied: a deletion that still syncs
  'basics-retired': { text: 'A note on a lesson that was later renamed.', t: NOON - 2 * DAY }
};

test('notes are listed in curriculum order, empty ones left out, orphans last', () => {
  const list = R.noteList(NOTES, DATA, UTC);
  assert.deepEqual(list.map(n => [n.id, n.title, n.track, n.letter, n.date, n.known]), [
    ['basics-branches', 'Branches: parallel lines of work', 'Basics', 'B', '2026-12-01', true],
    ['expert-internals', 'Git internals, "blobs" and trees', 'Expert', 'E', '2026-12-02', true],
    ['basics-retired', 'basics-retired', '', '', '2026-11-30', false]
  ]);
  assert.equal(list[0].text, 'A branch is a pointer.\nHEAD says where I am.');
  assert.deepEqual(R.noteList({}, DATA, UTC), []);
  assert.deepEqual(R.noteList(undefined, undefined, UTC), []);
});

test('the notes as Markdown: grouped by track, each note exactly as typed', () => {
  const md = R.notesToMarkdown(NOTES, DATA, { offset: 0, now: NOON });
  assert.equal(md, [
    '# My notes on GitHub Inside Out',
    '',
    '3 notes. Downloaded 2026-12-02.',
    '',
    '## Basics',
    '',
    '### Branches: parallel lines of work',
    '',
    'Last edited 2026-12-01.',
    '',
    'A branch is a pointer.',
    'HEAD says where I am.',
    '',
    '## Expert',
    '',
    '### Git internals, "blobs" and trees',
    '',
    'Last edited 2026-12-02.',
    '',
    'Objects are named by their content.',
    '',
    '## Lessons that have since been renamed or removed',
    '',
    '### basics-retired',
    '',
    'Last edited 2026-11-30.',
    '',
    'A note on a lesson that was later renamed.',
    ''
  ].join('\n'));
  assert.match(R.notesToMarkdown({}, DATA, { offset: 0, now: NOON }), /^# My notes on GitHub Inside Out\n\n0 notes\. Downloaded 2026-12-02\.\n$/);
  assert.match(R.notesToMarkdown({ 'basics-commits': { text: 'x', t: NOON } }, DATA, { offset: 0, now: NOON }), /\n1 note\. /);
});

test('a note with markup, quotes, commas and line breaks is exported untouched', () => {
  const text = 'Use <b>git switch</b>, not "checkout".\n\n- one, two\n- `three`\n\n# my own heading';
  const md = R.notesToMarkdown({ 'basics-commits': { text, t: NOON } }, DATA, { offset: 0, now: NOON });
  assert.ok(md.includes('\n' + text + '\n'), 'the note appears character for character');
  assert.equal(R.noteList({ 'basics-commits': { text, t: NOON } }, DATA, UTC)[0].text, text);
});

// ---------------------------------------------------------------- against the real content

test('every lesson, lab, drill and capstone chapter in the guide resolves to a titled row', () => {
  const content = path.join(__dirname, '..', 'content');
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const manifest = read(path.join(content, 'tracks.json'));
  const lessons = {};
  for (const track of fs.readdirSync(path.join(content, 'lessons'))) {
    const dir = path.join(content, 'lessons', track);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
      const lesson = read(path.join(dir, name));
      lessons[lesson.id] = lesson;
    }
  }
  const drills = fs.readdirSync(path.join(content, 'drills')).filter(f => f.endsWith('.json')).flatMap(f => read(path.join(content, 'drills', f)));
  const capstoneFile = path.join(content, 'capstone.json');
  const data = {
    site: manifest.site, tracks: manifest.tracks, lessons,
    labs: read(path.join(content, 'labs.json')), drills,
    capstone: fs.existsSync(capstoneFile) ? read(capstoneFile) : null
  };
  const log = [];
  let t = NOON;
  Object.keys(lessons).forEach(id => log.push({ t: t++, kind: 'lesson', id }));
  data.labs.filter(l => !l.free).forEach(l => log.push({ t: t++, kind: 'lab', id: l.id }, { t: t++, kind: 'challenge', id: l.id, hints: 1 }));
  drills.forEach(d => log.push({ t: t++, kind: 'drill', id: d.id, score: 1, of: 2 }));
  ((data.capstone || {}).chapters || []).forEach(c => log.push({ t: t++, kind: 'capstone', id: c.id }));

  const rows = R.rows(log, data, UTC);
  assert.equal(rows.length, log.length);
  assert.ok(rows.length >= 34 + 13 * 2 + 16, `expected the whole guide, got ${rows.length} rows`);
  for (const row of rows) {
    assert.ok(row.known, `${row.kind} ${row.id} was not found in the content`);
    assert.ok(row.title.length > 3 && row.title !== row.id, `${row.id} has no title`);
    assert.ok(row.track.length > 3, `${row.id} has no track`);
    assert.ok(row.minutes >= 1 && row.minutes <= 90, `${row.id} credits ${row.minutes} minutes`);
  }
  // and a note on every lesson comes out in curriculum order
  const notes = {};
  Object.keys(lessons).forEach(id => { notes[id] = { text: 'note on ' + id, t: NOON }; });
  const order = manifest.tracks.flatMap(tr => tr.lessons);
  assert.deepEqual(R.noteList(notes, data, UTC).map(n => n.id), order);
  assert.equal(parseCsv(R.toCsv(rows)).length, rows.length + 1);
});
