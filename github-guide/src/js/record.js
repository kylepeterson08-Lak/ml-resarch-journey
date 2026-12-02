/*
 * record.js: turns the learning log and the learner's notes into things a
 * person can read and keep.
 *
 *   rows(log, data)             one readable row for each thing finished
 *   totals(rows)                how much, and how many credited minutes
 *   toCsv(rows)                 the record as a spreadsheet file
 *   noteList(notes, data)       the notes, in the order of the curriculum
 *   notesToMarkdown(notes, data)  the notes as one Markdown document
 *
 * A date here is the calendar date where the learner was, not the date in
 * London. Every function that needs one takes an optional offset, in the
 * minutes that Date#getTimezoneOffset reports, so the tests do not depend
 * on where they run.
 *
 * No DOM and no storage, so the same file runs in the browser and under
 * Node (see tests/record.test.js).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).record = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KIND_LABEL = { lesson: 'Lesson', lab: 'Lab', incident: 'Incident', drill: 'Drill', challenge: 'Challenge', capstone: 'Capstone' };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function text(v) { return v === undefined || v === null ? '' : String(v); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  /**
   * The calendar date of a moment, as YYYY-MM-DD.
   * offset: minutes to add to local time to reach UTC (what getTimezoneOffset
   * returns). Left out, the device's own zone at that moment is used.
   */
  function isoDate(t, offset) {
    var when = new Date(Number(t) || 0);
    if (offset === undefined || offset === null) offset = when.getTimezoneOffset();
    var local = new Date(when.getTime() - offset * 60000);
    return local.getUTCFullYear() + '-' + pad(local.getUTCMonth() + 1) + '-' + pad(local.getUTCDate());
  }

  /** "1 hour 5 minutes", "2 hours", "45 minutes". Whole words, so it reads aloud properly. */
  function duration(minutes) {
    var m = Math.max(0, Math.round(Number(minutes) || 0)), hours = Math.floor(m / 60), rest = m % 60;
    if (!hours) return plural(rest, 'minute');
    return plural(hours, 'hour') + (rest ? ' ' + plural(rest, 'minute') : '');
  }

  // ---------------------------------------------------------------- looking things up

  function byId(list, id) {
    list = Array.isArray(list) ? list : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function own(map, key) {
    return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  }

  function trackTitle(data, trackId) {
    var track = byId(data && data.tracks, trackId);
    return track ? text(track.title) : '';
  }

  /** The content behind a log entry: {item, kind}, where kind may sharpen 'lab' into 'incident'. */
  function find(entry, data) {
    data = data || {};
    var kind = entry.kind, item = null;
    if (kind === 'lesson') item = own(data.lessons, entry.id);
    else if (kind === 'lab' || kind === 'challenge') item = byId(data.labs, entry.id);
    else if (kind === 'drill') item = byId(data.drills, entry.id);
    else if (kind === 'capstone') item = byId(data.capstone && data.capstone.chapters, entry.id);
    if (item && item.stub) item = null;
    if (kind === 'lab' && item && item.kind === 'incident') kind = 'incident';
    return { item: item, kind: kind };
  }

  function detailOf(entry) {
    if (entry.kind === 'drill' && typeof entry.score === 'number' && typeof entry.of === 'number') {
      return 'best choice at ' + entry.score + ' of ' + entry.of + ' steps';
    }
    if (entry.kind === 'challenge' && typeof entry.hints === 'number') {
      return entry.hints === 0 ? 'no hints' : plural(entry.hints, 'hint');
    }
    return '';
  }

  function wholeMinutes(v) {
    v = Number(v);
    return isFinite(v) && v > 0 ? Math.round(v) : 0;
  }

  // ---------------------------------------------------------------- the record

  /**
   * One row per log entry, in the order of the log (oldest first).
   * data: the guide's content ({lessons, labs, drills, capstone, tracks}).
   * opts: {offset} for the dates.
   * A row: {t, date, kind, label, id, title, track, trackId, minutes, detail, known}.
   * An entry whose content has since been renamed or removed still gets a
   * row, titled with its id, because the work was done.
   */
  function rows(log, data, opts) {
    opts = opts || {};
    return (Array.isArray(log) ? log : []).filter(function (entry) {
      return entry && typeof entry === 'object' && entry.kind && entry.id;
    }).map(function (entry) {
      var found = find(entry, data), item = found.item;
      var label = KIND_LABEL[found.kind] || text(entry.kind);
      return {
        t: Number(entry.t) || 0,
        date: isoDate(entry.t, opts.offset),
        kind: found.kind,
        label: label,
        id: text(entry.id),
        title: item && item.title ? text(item.title) : text(entry.id),
        trackId: item ? text(item.track) : '',
        track: item ? trackTitle(data, item.track) : '',
        // the minutes written down when it was finished; failing that, what the guide says today
        minutes: wholeMinutes(entry.min) || wholeMinutes(item && item.minutes),
        detail: detailOf(entry),
        known: !!item
      };
    });
  }

  /** {items, minutes, time, days}: how many rows, the credited minutes, those minutes in words, and on how many dates. */
  function totals(list) {
    var minutes = 0, days = {};
    (list || []).forEach(function (row) { minutes += wholeMinutes(row.minutes); days[row.date] = true; });
    return { items: (list || []).length, minutes: minutes, time: duration(minutes), days: Object.keys(days).length };
  }

  // ---------------------------------------------------------------- CSV

  var CSV_HEAD = ['Date', 'Type', 'Title', 'Track', 'Minutes', 'Detail'];
  var BOM = String.fromCharCode(0xFEFF);   // the byte-order mark, written as a code so it is visible here

  /**
   * One CSV field. Quoted when it holds a comma, a quote, a line break or
   * edge spaces. A field that a spreadsheet would run as a formula (it starts
   * with = + - or @) gets a leading apostrophe, so a record that was merged
   * in from somewhere else cannot make a spreadsheet do anything.
   */
  function csvField(value) {
    var s = text(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /**
   * The record as CSV text: a header line, then one line per row, in the order
   * given. Lines end in CR LF, as the CSV convention asks.
   * opts.bom: start with a byte-order mark, which is what makes Excel read
   * accented letters and curly quotes correctly.
   */
  function toCsv(list, opts) {
    var lines = [CSV_HEAD.join(',')];
    (list || []).forEach(function (row) {
      lines.push([csvField(row.date), csvField(row.label), csvField(row.title), csvField(row.track), String(wholeMinutes(row.minutes)), csvField(row.detail)].join(','));
    });
    return (opts && opts.bom ? BOM : '') + lines.join('\r\n') + '\r\n';
  }

  // ---------------------------------------------------------------- notes

  /**
   * The notes that have text, in curriculum order: track by track, lesson by
   * lesson. A note on a lesson the guide no longer has comes last.
   * An item: {id, title, trackId, track, letter, text, t, date, known}.
   */
  function noteList(notes, data, opts) {
    notes = notes || {};
    data = data || {};
    opts = opts || {};
    var out = [], placed = {};
    function add(id, lesson, track) {
      var note = own(notes, id);
      placed[id] = true;
      if (!note || !text(note.text).trim()) return;
      out.push({
        id: id,
        title: lesson && lesson.title ? text(lesson.title) : id,
        trackId: track ? text(track.id) : '',
        track: track ? text(track.title) : '',
        letter: track ? text(track.letter) : '',
        text: text(note.text),
        t: Number(note.t) || 0,
        date: isoDate(note.t, opts.offset),
        known: !!lesson
      });
    }
    (Array.isArray(data.tracks) ? data.tracks : []).forEach(function (track) {
      (track.lessons || []).forEach(function (id) {
        var lesson = own(data.lessons, id);
        if (lesson && !placed[id]) add(id, lesson, track);
      });
    });
    Object.keys(notes).sort().forEach(function (id) { if (!placed[id]) add(id, null, null); });
    return out;
  }

  /**
   * The notes as one Markdown document, grouped by track. Each note is
   * written out exactly as it was typed: a note is the learner's own text,
   * and Markdown in it is theirs to use.
   * opts: {offset, now} where now is the moment of the download.
   */
  function notesToMarkdown(notes, data, opts) {
    opts = opts || {};
    var list = noteList(notes, data, opts), site = (data && data.site && data.site.title) || 'this guide';
    var out = ['# My notes on ' + site, ''];
    out.push(plural(list.length, 'note') + '. Downloaded ' + isoDate(opts.now === undefined ? Date.now() : opts.now, opts.offset) + '.', '');
    var section = null;
    list.forEach(function (note) {
      var heading = note.known ? note.track : 'Lessons that have since been renamed or removed';
      if (heading !== section) {
        section = heading;
        out.push('## ' + heading, '');
      }
      out.push('### ' + note.title, '', 'Last edited ' + note.date + '.', '', note.text.replace(/\s+$/, ''), '');
    });
    return out.join('\n');
  }

  return {
    KIND_LABEL: KIND_LABEL, isoDate: isoDate, duration: duration,
    rows: rows, totals: totals, toCsv: toCsv, csvField: csvField,
    noteList: noteList, notesToMarkdown: notesToMarkdown
  };
});
