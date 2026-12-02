/*
 * terms.js: makes glossary terms inside a lesson tappable.
 *
 * The matching is pure and runs under Node (see tests/terms.test.js).
 * The part that touches the page is added only where there is a page.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).terms = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Make the terms in a rendered lesson tappable. Not written yet: does nothing. */
  function enhance() {}

  return { enhance: enhance };
});
