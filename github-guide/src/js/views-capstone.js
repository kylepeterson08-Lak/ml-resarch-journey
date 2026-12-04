/*
 * views-capstone.js: the capstone project.
 *
 * One small research project, carried through four chapters, one per track.
 * It is the practice lab's workbench with three differences: the steps come
 * in chapters, the repository is the same one from the first step to the
 * last, and it is saved on this device after every action, so the project
 * is still there tomorrow.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  GG.views.capstone = function () {
    var cap = GG.data.capstone;
    document.title = 'Capstone project \u00b7 ' + GG.data.site.title;
    if (!cap) {
      return h('div.page', null,
        h('header.stack', null,
          h('p.eyebrow', null, 'Capstone project'),
          h('h1', null, 'One project, start to release'),
          h('p.lede', null, 'The capstone has not been written into this build. The practice lab has every guided lab in the meantime.')),
        h('p', null, h('a.btn.primary', { href: '#lab' }, GG.icon('terminal'), 'Open the practice lab')));
    }

    // One flat list of steps for the workbench, and where each chapter starts and stops in it.
    var steps = [], chapters = [];
    cap.chapters.forEach(function (c) {
      chapters.push({ id: c.id, track: c.track, title: c.title, minutes: c.minutes, intro: c.intro, outro: c.outro, from: steps.length, to: steps.length + c.steps.length });
      steps = steps.concat(c.steps);
    });
    var total = cap.chapters.reduce(function (sum, c) { return sum + c.minutes; }, 0);

    // A project saved under an older version of the content cannot be trusted to line up with these steps.
    var saved = GG.store.capstoneState(), outdated = !!saved && saved.v !== cap.sha;
    var at = saved && !outdated && saved.state ? saved.state.stepIndex : 0;

    var chapterList = h('ol.chapters');
    var confirmBox = h('div.row');
    var bench = GG.lab.workbench({
      id: 'capstone', title: cap.title, setup: cap.setup, steps: steps, chapters: chapters, outro: cap.outro,
      saved: saved && !outdated ? saved.state : null,
      onChange: function (state) {
        at = state.stepIndex;
        GG.store.setCapstoneState({ v: cap.sha, state: state });
        paintChapters();
      },
      onChapter: function (chapter) { GG.store.setCapstoneChapter(chapter.id); },
      finishActions: function () {
        return [
          h('a.btn.primary', { href: '#notes' }, GG.icon('pencil'), 'See your learning record'),
          h('a.btn', { href: '#lab' }, GG.icon('terminal'), 'More practice')
        ];
      }
    });

    /** Put the project at the start of a chapter, with the repository as the earlier chapters would have left it. */
    function jumpTo(chapter) {
      var walked = GG.lab.replay(cap.setup, steps, chapter.from, true);
      if (!walked) { GG.toast('That chapter could not be prepared. Start from the beginning instead.'); return; }
      bench.resume({ stepIndex: chapter.from, lastAfter: '', finished: false, hintsUsed: 0, hintLevel: 0, sim: walked.sim.snapshot() });
      GG.toast('The project is at the start of chapter ' + (chapters.indexOf(chapter) + 1) + ', with the earlier chapters\u2019 work already in the repository.');
    }

    function paintChapters() {
      var done = GG.store.progress().capstone || {};
      GG.clear(chapterList);
      chapters.forEach(function (c, n) {
        var track = GG.app.track(c.track), here = at >= c.from && at < c.to;
        chapterList.appendChild(h('li', { class: 't-' + c.track + (here ? ' is-here' : '') },
          h('span.roundel.sm', { 'aria-hidden': 'true' }, track ? track.letter : String(n + 1)),
          h('span.chapter-text', null,
            h('span.xs.muted.mono', null, 'Chapter ' + (n + 1) + ' \u00b7 ' + c.minutes + ' min'),
            h('span.chapter-title', null, c.title)),
          done[c.id] ? h('span.badge.done', null, 'Done') : null,
          here ? h('span.badge', null, 'You are here')
            : h('button.btn.sm', { type: 'button', 'aria-label': 'Go to the start of chapter ' + (n + 1) + ': ' + c.title, onclick: function () { jumpTo(c); } }, 'Start here')));
      });
    }

    function askStartOver() {
      GG.clear(confirmBox);
      confirmBox.appendChild(h('span.small', null, 'Clear the project\u2019s repository and start from the first step?'));
      confirmBox.appendChild(h('button.btn.sm', { type: 'button', onclick: function () {
        bench.reset();
        paintConfirm();
        GG.toast('The project starts again from an empty folder.');
      } }, 'Yes, start over'));
      confirmBox.appendChild(h('button.btn.sm', { type: 'button', onclick: paintConfirm }, 'Keep it'));
    }
    function paintConfirm() {
      GG.clear(confirmBox);
      confirmBox.appendChild(h('button.btn.sm', { type: 'button', onclick: askStartOver }, GG.icon('refresh'), 'Start over'));
    }

    // On a phone the workbench is a long way below the chapter list. One button takes you to it.
    var goBtn = h('button.btn.primary', { type: 'button', onclick: function () {
      var step = bench.el.querySelector('.lab-step'), heading = step && step.querySelector('h2');
      if (!step) return;
      // One scroll to one place, 80px short of the panel so the bar at the top does not cover it.
      // (Two scroll calls in a row would cancel each other where scrolling is animated.)
      window.scrollTo(0, Math.max(0, step.getBoundingClientRect().top + window.scrollY - 80));
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    } }, GG.icon('right'), at > 0 ? 'Continue the project' : 'Begin the project');

    paintChapters();
    paintConfirm();
    if (outdated) setTimeout(function () { GG.toast('The project was updated since your last visit, so it starts from the beginning.'); }, 300);

    return h('div.page.lab-page.capstone', null,
      h('header.stack', null,
        h('p.eyebrow', null, h('span', null, 'Capstone project'), h('span', null, cap.chapters.length + ' chapters'), h('span', null, 'about ' + total + ' min in all')),
        h('h1', null, cap.title),
        h('p.lede', null, GG.inline(cap.intro)),
        h('nav.stack', { 'aria-label': 'Chapters' }, chapterList),
        h('p.xs.muted', null, (GG.store.isPersistent()
          ? 'The project\u2019s repository is saved on this device after every step, so you can stop anywhere and come back.'
          : 'This browser is not letting the guide save, so the project lasts only until you close this page.') +
          ' \u201cStart here\u201d sets the repository up as the earlier chapters would have left it.'),
        h('div.row', null, goBtn, confirmBox)),
      bench.el);
  };
})();
