/*
 * views-today.js: the Today page, one ready-made study session.
 *
 * You say how long you have. plan.js picks what to do and in what order, and
 * this page shows it as a short checklist. There is one plan a day: it is
 * saved with your progress, so it is the same list, with the same ticks,
 * when you come back, on this device or another.
 *
 * An item is ticked in one of two ways. Progress ticks it by itself when it
 * shows the thing was done (a lesson finished, a lab run, enough cards
 * reviewed since the plan was made). Anything else you tick yourself.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  var APOSTROPHE = String.fromCharCode(8217), MIDDLE_DOT = String.fromCharCode(183);

  var KIND = {
    placement: { icon: 'compass', label: 'Starting point' },
    cards: { icon: 'cards', label: 'Review' },
    quiz: { icon: 'check', label: 'Questions' },
    lab: { icon: 'terminal', label: 'Practice lab' },
    drill: { icon: 'target', label: 'Drill' },
    lesson: { icon: 'book', label: 'Lesson' }
  };
  var TIMES = [{ id: 10, label: '10 minutes' }, { id: 20, label: '20 minutes' }, { id: 40, label: '40 minutes' }];
  var DEFAULT_MINUTES = 20;

  // The page on screen, if it is the Today page: a function that reads the plan again and repaints.
  var mounted = null;
  // Progress can arrive from another device while the page is open, and bring that device's plan with it.
  GG.store.onChange(function (what) { if (mounted && what === 'merge') mounted(); });

  function planInput(minutes, keep) {
    var places = {};
    GG.app.order.forEach(function (id) {
      var at = GG.store.place(id);
      if (at) places[id] = at;
    });
    return {
      minutes: minutes, day: GG.today(), now: Date.now(), progress: GG.store.progress(),
      data: GG.data, order: GG.app.order, places: places, keep: keep || []
    };
  }

  GG.views.today = function () {
    document.title = 'Today ' + MIDDLE_DOT + ' ' + GG.data.site.title;
    var plan = null, focusAfter = null;

    var status = h('p.today-status', { role: 'status' });
    // role="list" keeps the list a list for screen readers once its markers are styled away
    var list = h('ol.today-list', { role: 'list' });
    var picker = h('div');
    var after = h('div.stack');
    var weekBox = h('div');

    /** Build a plan for the minutes given, keep the items handed in as done, and save it as today's. */
    function make(minutes, keep) {
      GG.store.setToday(GG.plan.build(planInput(minutes, keep)));
      plan = GG.store.today();
    }

    function marks() {
      var auto = GG.plan.status(plan, GG.store.progress(), GG.data);
      return plan.items.map(function (item, n) { return { auto: !!auto[n], done: !!(item.done || auto[n]) }; });
    }

    function doneItems() {
      var state = marks();
      return plan.items.filter(function (item, n) { return state[n].done; });
    }

    /** Today's plan: the saved one if it was made today, otherwise a new one for the minutes used last time. */
    function load() {
      var saved = GG.store.today();
      var minutes = saved && GG.plan.BUDGETS.indexOf(saved.minutes) !== -1 ? saved.minutes : DEFAULT_MINUTES;
      if (saved && saved.day === GG.today() && Array.isArray(saved.items)) plan = saved;
      else make(minutes, []);
      // A plan made before the starting-point check had to guess the first lesson.
      // Once the check is taken, plan again around its answer and keep what is done.
      var placement = GG.store.progress().placement;
      var guessed = plan.items.some(function (item) { return item.kind === 'placement'; });
      if (guessed && placement && (placement.ts || 0) >= (plan.made || 0)) make(plan.minutes, doneItems());
    }

    function save() {
      GG.store.setToday(plan);
      plan = GG.store.today();
    }

    function card(item, n, mark, isNext) {
      var kind = KIND[item.kind] || KIND.lesson, tickId = GG.uid('today');
      var minutes = item.kind === 'lesson' && item.part ? 'read for ' + item.min + ' min' : 'about ' + item.min + ' min';
      var start = h('a.btn' + (isNext ? '.primary' : ''), {
        href: item.route,
        'aria-label': (mark.done ? 'Open again: ' : 'Start: ') + item.title,
        onclick: function () {
          // The page that opens may read this once, for example to deal a round of exactly this many cards.
          GG.todayHint = { kind: item.kind, id: item.id, count: item.count || 0, mode: item.kind === 'quiz' ? 'test' : '', t: Date.now() };
        }
      }, mark.done ? 'Open again' : 'Start', GG.icon('right'));
      var tick = mark.auto
        ? h('span.badge.done.today-auto', null, GG.icon('check'), 'Done')
        : h('label.today-tick', { for: tickId },
          h('input', {
            id: tickId, type: 'checkbox', checked: item.done || null, 'data-focus': 'tick-' + n, 'aria-label': 'Done: ' + item.title,
            onchange: function (e) {
              item.done = e.target.checked;
              save();
              focusAfter = 'tick-' + n;
              paint();
            }
          }),
          h('span', null, 'Done'));
      return h('li.today-item.card.lined', { class: item.track ? 't-' + item.track : null, 'data-kind': item.kind, 'data-done': String(mark.done) },
        h('div.spread', null,
          h('span.today-kind', null, GG.icon(kind.icon), h('span', null, kind.label)),
          h('span.badge', null, minutes)),
        h('h3', null, item.title),
        h('p.small.muted', null, item.why),
        h('div.row', null, start, tick));
    }

    function finishedState() {
      return h('section.card.stack.today-note', { 'aria-labelledby': 'today-finished-h' },
        h('h2', { id: 'today-finished-h' }, 'That is today' + APOSTROPHE + 's session'),
        h('p', null, 'Everything on the list is done. A new session is ready tomorrow. If you have more time now, plan another.'),
        h('div.row', null,
          h('button.btn.primary', { type: 'button', onclick: function () { make(plan.minutes, []); focusAfter = 'list-heading'; paint(); } }, GG.icon('refresh'), 'Plan another session'),
          h('a.btn', { href: '#home' }, 'Back to the start')));
    }

    function emptyState() {
      var free = GG.app.lab('lab-playground');
      return h('section.card.stack.today-note', { 'aria-labelledby': 'today-empty-h' },
        h('h2', { id: 'today-empty-h', tabindex: '-1', 'data-focus': 'list-heading' }, 'Nothing is waiting today'),
        h('p', null, 'Every lesson is finished, no cards are due and no practice is left to run. Free play in the practice lab is always open.'),
        h('div.row', null,
          h('a.btn.primary', { href: free ? '#' + free.id : '#lab' }, GG.icon('terminal'), 'Open free play'),
          h('a.btn', { href: '#cards' }, GG.icon('cards'), 'Flashcards')));
    }

    function paintWeek() {
      GG.clear(weekBox);
      var days = GG.plan.week(GG.store.progress(), GG.today(), new Date().getTimezoneOffset());
      var active = days.filter(function (d) { return d.active; });
      if (!active.length) return;
      weekBox.appendChild(h('div.stack.today-week-wrap', null,
        h('p.xs.muted', null, 'Days you studied, last seven days'),
        h('div.today-week', {
          role: 'img',
          'aria-label': 'Days you studied in the last seven days: ' + active.map(function (d) { return d.today ? 'today' : d.name; }).join(', ')
        }, days.map(function (d) {
          return h('span', { class: (d.active ? 'is-on' : '') + (d.today ? ' is-today' : ''), 'aria-hidden': 'true' }, d.name.slice(0, 2));
        }))));
    }

    function paintPicker() {
      GG.clear(picker).appendChild(GG.segmented('How long do you have', TIMES, plan.minutes, function (minutes) {
        if (minutes === plan.minutes) return;
        make(minutes, doneItems());   // what is done stays done; the rest is planned again for the new time
        paint();
      }));
    }

    function paint() {
      var state = marks(), total = plan.items.length, left = 0, next = -1;
      var doneCount = state.filter(function (m) { return m.done; }).length;
      plan.items.forEach(function (item, n) {
        if (state[n].done) return;
        left += item.min;
        if (next === -1) next = n;
      });
      status.textContent = !total ? '' : doneCount === total ? 'All ' + total + ' done.'
        : doneCount + ' of ' + total + ' done. About ' + GG.plural(left, 'minute') + ' to go.';
      GG.clear(list);
      plan.items.forEach(function (item, n) { list.appendChild(card(item, n, state[n], n === next)); });
      session.hidden = !total;
      GG.clear(after);
      if (!total) after.appendChild(emptyState());
      else if (doneCount === total) after.appendChild(finishedState());
      paintWeek();
      if (focusAfter) {
        // After a repaint, put the keyboard back where it was: the first visible element carrying that name.
        var targets = root.querySelectorAll('[data-focus="' + focusAfter + '"]');
        for (var i = 0; i < targets.length; i++) {
          if (targets[i].offsetParent !== null) { targets[i].focus(); break; }
        }
        focusAfter = null;
      }
    }

    var session = h('section.stack', { 'aria-labelledby': 'today-list-h' },
      h('h2', { id: 'today-list-h', tabindex: '-1', 'data-focus': 'list-heading' }, 'Your session'),
      status,
      list,
      h('div.row', null,
        h('button.btn.quiet.sm', { type: 'button', onclick: function () { make(plan.minutes, doneItems()); focusAfter = 'list-heading'; paint(); } }, GG.icon('refresh'), 'Plan again'),
        h('span.xs.muted', null, 'One plan a day: it is the same list when you come back.')));

    var root = h('div.page.today', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Today'),
        h('h1', null, 'Today' + APOSTROPHE + 's session'),
        h('p.lede', null, 'Say how long you have. The guide picks what to do and puts it in order: recall first, then practice, then something new.')),
      h('fieldset.field', null, h('legend', null, 'How long do you have?'), picker),
      session,
      after,
      weekBox);

    mounted = function () { load(); paintPicker(); paint(); };
    GG.app.cleanups.push(function () { mounted = null; });
    mounted();
    return root;
  };
})();
