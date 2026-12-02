/*
 * views-notes.js: your own notes on each lesson, and the learning record.
 *
 *   GG.notes.part(lesson)   the "My notes" part near the end of a lesson
 *   GG.views.notes()        the #notes page: every note, then the record
 *
 * record.js does the reading and the two export formats. This file draws.
 * A note is the learner's own text. It is only ever placed on the page as
 * text, never as markup, so nothing typed into a note can change the page.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  var LIMIT = 4000;        // characters in one note: room for a page of writing
  var NEAR = 300;          // start counting down this close to the limit
  var FIRST_ROWS = 100;    // rows of the record drawn before "show all"

  // ---------------------------------------------------------------- small parts

  /** "2 Dec 2026" in the reader's own locale, from YYYY-MM-DD. */
  function friendly(iso) {
    var p = String(iso).split('-');
    try {
      return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (e) {
      return iso;
    }
  }

  function when(iso) {
    return h('time', { datetime: iso }, friendly(iso));
  }

  function tile(value, label) {
    return h('div.card.tile', null, h('p.tile-num', null, String(value)), h('p.small.muted', null, label));
  }

  /** Where a finished item lives now, so a row can link back to it. */
  function routeFor(row) {
    if (!row.known) return null;
    return row.kind === 'capstone' ? 'capstone' : row.id;
  }

  // ---------------------------------------------------------------- the part inside a lesson

  // The notes box on screen, if a lesson is open: lets a note that arrives
  // from another device appear without overwriting what is being typed.
  var live = null;

  GG.notes = {
    part: function (lesson) {
      var headId = 'part-notes', areaId = GG.uid('note'), hintId = GG.uid('nh');
      var saved = GG.store.note(lesson.id), dirty = false;
      var status = h('span.small.muted.note-status', { role: 'status' });
      var left = h('span', null);
      var area = h('textarea.note-area', {
        id: areaId, rows: '5', maxlength: String(LIMIT), 'aria-describedby': hintId,
        placeholder: 'What you want to remember, in your own words'
      });
      area.value = saved ? saved.text : '';

      function paintLeft() {
        var n = LIMIT - area.value.length;
        left.textContent = n <= NEAR ? ' ' + GG.plural(Math.max(0, n), 'character') + ' left.' : '';
      }
      function save() {
        if (!dirty) return;
        dirty = false;
        var text = area.value.trim() ? area.value : '';
        GG.store.setNote(lesson.id, text);
        status.textContent = !text ? 'Note removed' : GG.store.isPersistent() ? 'Saved' : 'Kept until you close this tab';
      }
      var saveSoon = GG.debounce(save, 900);
      area.addEventListener('input', function () {
        dirty = true;
        status.textContent = '';
        paintLeft();
        saveSoon();
      });
      area.addEventListener('blur', save);

      // Leaving the lesson, switching apps or closing the tab must not lose the last few words.
      function onHide() { if (document.visibilityState === 'hidden') save(); }
      document.addEventListener('visibilitychange', onHide);
      window.addEventListener('pagehide', save);
      var me = { lessonId: lesson.id, area: area, isDirty: function () { return dirty; }, say: function (text) { status.textContent = text; paintLeft(); } };
      live = me;
      if (GG.app && GG.app.cleanups) {
        GG.app.cleanups.push(function () {
          save();
          document.removeEventListener('visibilitychange', onHide);
          window.removeEventListener('pagehide', save);
          if (live === me) live = null;
        });
      }
      paintLeft();

      return h('section.part.stack', { 'data-part': 'notes', 'data-modes': 'skim learn do test', 'aria-labelledby': headId },
        h('h2', { id: headId }, 'My notes'),
        h('label.small', { for: areaId }, 'Your notes on this lesson'),
        area,
        h('p.xs.muted', { id: hintId }, 'For you alone. Plain text or Markdown, as you like. It saves by itself.', left),
        h('div.spread', null, status, h('a.small', { href: '#notes' }, 'All my notes')));
    }
  };

  GG.store.onChange(function (what) {
    if (what !== 'merge') return;
    if (live && document.body.contains(live.area) && !live.isDirty() && document.activeElement !== live.area) {
      var note = GG.store.note(live.lessonId), text = note ? note.text : '';
      if (live.area.value !== text) {
        live.area.value = text;
        live.say('Updated from your other device');
      }
    }
    if (document.querySelector('.notes-page')) GG.app.rerender();
  });

  // The line about where things are saved depends on the host, which answers after the page is
  // drawn. Redraw only when that line would change, so nothing moves under the reader otherwise.
  var shownSync = null;
  GG.platform.onReady.push(function () {
    if (document.querySelector('.notes-page') && GG.platform.sync !== shownSync) GG.app.rerender();
  });

  // ---------------------------------------------------------------- downloads

  function download(kind) {
    var progress = GG.store.progress(), today = GG.record.isoDate(Date.now()), name, text;
    if (kind === 'notes') {
      name = 'github-inside-out-notes-' + today + '.md';
      text = GG.record.notesToMarkdown(progress.notes, GG.data);
    } else {
      name = 'github-inside-out-learning-record-' + today + '.csv';
      text = GG.record.toCsv(GG.record.rows(progress.log, GG.data), { bom: true });
    }
    GG.platform.save(name, text).then(function (result) {
      GG.toast(result === 'saved' ? (kind === 'notes' ? 'Notes downloaded as a Markdown file.' : 'Record downloaded as a CSV file.')
        : result === 'declined' ? 'Download cancelled. Nothing was saved to your device.'
          : 'The download did not go through here. Your notes and record are still safe in the guide.');
    });
  }

  // ---------------------------------------------------------------- the page

  function notesSection(notes) {
    var body;
    if (!notes.length) {
      var progress = GG.store.progress(), order = GG.app.order, target = null;
      for (var i = 0; i < order.length && !target; i++) {
        var lesson = GG.app.lesson(order[i]);
        if (lesson && !lesson.stub && !(progress.lessons[order[i]] || {}).done) target = lesson;
      }
      target = target || GG.app.lesson(order[0]);
      body = h('div.card.stack', null,
        h('p', null, 'No notes yet. Every lesson has a “My notes” box near the end. Write there, in your own words, and the note appears here.'),
        target ? h('div', null, h('a.btn', { href: '#' + target.id }, GG.icon('pencil'), 'Open ' + target.title)) : null);
    } else {
      body = h('div.stack', null, notes.map(function (note) {
        var hid = GG.uid('nt');
        return h('article.card.lined.stack.note-card', { class: note.trackId ? 't-' + note.trackId : null, 'aria-labelledby': hid },
          h('div.row.note-head', null,
            note.letter ? h('span.roundel.sm', { 'aria-hidden': 'true' }, note.letter) : null,
            h('h3', { id: hid }, note.known ? h('a', { href: '#' + note.id }, note.title) : note.title)),
          h('p.note-text', null, note.text),
          h('p.xs.muted', null,
            note.known ? note.track + ' track. ' : 'This lesson has since been renamed or removed. Your note is kept. ',
            'Last edited ', when(note.date), '.'));
      }));
    }
    return h('section.stack', { 'aria-labelledby': 'notes-h' },
      h('div.spread', null,
        h('h2', { id: 'notes-h' }, 'Notes'),
        notes.length ? h('button.btn.sm', { type: 'button', onclick: function () { download('notes'); } }, GG.icon('download'), 'Download notes (.md)') : null),
      notes.length ? h('p.small.muted', null, GG.plural(notes.length, 'note') + ', in the order of the lessons. To change one, open its lesson.') : null,
      body);
  }

  function recordSection(rows) {
    var totals = GG.record.totals(rows), newest = rows.slice().reverse(), tbody = h('tbody');
    var more = null;

    function line(row) {
      var route = routeFor(row);
      // On a narrow screen the Detail column is folded into this cell, so the title keeps its room.
      return h('tr', null,
        h('td.date', null, when(row.date)),
        h('td', null, h('span.badge', null, row.label), ' ', route ? h('a', { href: '#' + route }, row.title) : h('span', null, row.title),
          row.detail ? h('span.record-detail-inline', null, ' ' + row.detail) : null),
        h('td.num', null, String(row.minutes)),
        h('td.detail', null, row.detail));
    }
    function paint(all) {
      GG.clear(tbody);
      (all ? newest : newest.slice(0, FIRST_ROWS)).forEach(function (row) { tbody.appendChild(line(row)); });
      if (more) more.hidden = all || newest.length <= FIRST_ROWS;
    }
    more = h('div', { hidden: true }, h('button.btn.sm', { type: 'button', onclick: function () { paint(true); } }, 'Show all ' + newest.length + ' rows'));
    paint(false);

    return h('section.stack', { 'aria-labelledby': 'record-h' },
      h('div.spread', null,
        h('h2', { id: 'record-h' }, 'Learning record'),
        rows.length ? h('button.btn.sm', { type: 'button', onclick: function () { download('record'); } }, GG.icon('download'), 'Download record (.csv)') : null),
      h('p.small.muted.record-note', null,
        'Minutes are the guide’s estimate for each item, written down when you finished it. They are not a stopwatch. ' +
        'This is your own record of study, not a certificate: no accrediting body has reviewed this guide, and whether any of it counts toward a CPE, CLE or similar requirement is for your licensing body to say.'),
      rows.length
        ? [
          h('div.grid.tiles', null,
            tile(totals.items, totals.items === 1 ? 'item finished' : 'items finished'),
            tile(totals.minutes, (totals.minutes === 1 ? 'credited minute' : 'credited minutes') + (totals.minutes >= 60 ? ', which is ' + totals.time : '')),
            tile(totals.days, totals.days === 1 ? 'day with something finished' : 'days with something finished')),
          h('div.table-wrap', { tabindex: '0', role: 'region', 'aria-label': 'Learning record, newest first' },
            h('table.record-table', null,
              h('caption', null, 'Newest first. The download lists the same rows oldest first.'),
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'What'),
                h('th.num', { scope: 'col' }, 'Minutes'), h('th.detail', { scope: 'col' }, 'Detail'))),
              tbody)),
          more
        ]
        : h('div.card', null, h('p', null, 'Nothing recorded yet. Finishing a lesson, a lab, a drill or a capstone chapter adds a line here with the date.')));
  }

  GG.views.notes = function () {
    document.title = 'Notes and record · ' + GG.data.site.title;
    var progress = GG.store.progress();
    var notes = GG.record.noteList(progress.notes, GG.data);
    var rows = GG.record.rows(progress.log, GG.data);

    shownSync = GG.platform.sync;
    var where = GG.platform.sync === 'on'
      ? 'Both are saved in this browser and with your account, so your other devices see them.'
      : GG.store.isPersistent()
        ? 'Both are saved in this browser only. Export on the Progress page carries them to another device, and the downloads below give you a copy to keep.'
        : 'This browser is not letting the guide save, so both last only until you close the tab. Download a copy before you go.';

    return h('div.page.notes-page', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Notes and record'),
        h('h1', null, 'Your notes and your learning record'),
        h('p.lede', null, 'What you wrote down, and a dated list of what you finished. Both are yours to download and keep.'),
        h('p.muted', null, where)),
      notesSection(notes),
      recordSection(rows));
  };
})();
