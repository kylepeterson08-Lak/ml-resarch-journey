/*
 * views-capstone.js: the capstone project, one repository carried through four chapters.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};

  GG.views.capstone = function () {
    document.title = 'Capstone project \u00b7 ' + GG.data.site.title;
    return h('div.page', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Capstone project'),
        h('h1', null, 'One project, start to release'),
        h('p.lede', null, 'This page is being built. The practice lab has every guided lab in the meantime.')),
      h('p', null, h('a.btn.primary', { href: '#lab' }, GG.icon('terminal'), 'Open the practice lab')));
  };
})();
