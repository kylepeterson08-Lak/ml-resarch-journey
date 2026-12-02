/*
 * views-today.js: the Today page, one ready-made study session.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  GG.views.today = function () {
    document.title = 'Today \u00b7 ' + GG.data.site.title;
    return h('div.page', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Today'),
        h('h1', null, 'Today\u2019s session'),
        h('p.lede', null, 'This page is being built. Until it is ready, pick up where you left off from the home page.')),
      h('p', null, h('a.btn.primary', { href: '#home' }, 'Back to the start')));
  };
})();
