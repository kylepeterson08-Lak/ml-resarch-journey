/*
 * record.js: turns the learning log into rows a person can read and keep.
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

  /** The rows of the learning record. Not written yet: no rows. */
  function rows() {
    return [];
  }

  return { rows: rows };
});
