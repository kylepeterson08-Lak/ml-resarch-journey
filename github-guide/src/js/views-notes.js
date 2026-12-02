/*
 * views-notes.js: your notes on each lesson, and the learning record.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  // GG.notes.part(lesson) returns the "My notes" part of a lesson, or null.
  GG.notes = { part: function () { return null; } };

  GG.views.notes = function () {
    document.title = 'Notes and record \u00b7 ' + GG.data.site.title;
    return h('div.page', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Notes and record'),
        h('h1', null, 'Your notes and your learning record'),
        h('p.lede', null, 'This page is being built.')),
      h('p', null, h('a.btn.primary', { href: '#home' }, 'Back to the start')));
  };
})();
