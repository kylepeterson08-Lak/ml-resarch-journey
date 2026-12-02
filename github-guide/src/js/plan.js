/*
 * plan.js: builds today's study session from what the learner has done.
 *
 * No DOM and no storage, so the same file runs in the browser and under
 * Node (see tests/plan.test.js).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).plan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** A session for the given number of minutes. Not written yet: an empty plan. */
  function build() {
    return { minutes: 0, items: [] };
  }

  return { build: build };
});
