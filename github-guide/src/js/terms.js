/*
 * terms.js: makes glossary terms inside a lesson tappable.
 *
 * Every lesson ends with the words it introduced. This file finds those
 * words wherever they turn up in the prose of any lesson and gives them a
 * dotted underline. Tapping one opens its definition right under it, so
 * the reader keeps their place.
 *
 * The matching is pure and runs under Node (see tests/terms.test.js).
 * The part that touches the page is added only where there is a page.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GG = root.GG || {}).terms = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // ------------------------------------------------------------------ matching

  var MIN_LENGTH = 3;   // "gh" and the like are too short to pick out of a sentence safely

  /*
   * Terms that are also everyday words. "The next step" is not a step in a
   * workflow job, and "tell the team" is not a GitHub team. These are made
   * tappable only inside the lesson that teaches them, where the technical
   * meaning is the likely one, and only when written small: "GitHub Actions"
   * is the product, not an action. Everywhere else they stay plain text.
   */
  var EVERYDAY = [
    'action', 'alert', 'artifact', 'blame', 'context', 'deployment', 'discard', 'endpoint', 'environment',
    'event', 'fetch', 'job', 'label', 'matrix', 'organization', 'origin', 'pinning', 'reachable', 'reset',
    'review', 'secret', 'sign-off', 'star', 'step', 'subscription', 'switch', 'symbol', 'team', 'tip',
    'topics', 'tree', 'upstream', 'variable', 'visibility', 'watch', 'watching', 'workflow'
  ];

  /*
   * The handful of words the whole guide is built on turn up in almost every
   * part of every lesson. Offering them once per part would pepper the text,
   * so they are offered once per lesson: at their first use.
   */
  var CORE = ['commit', 'branch', 'repository', 'pull request', 'push', 'clone'];

  /*
   * Terms whose plural is passed over. "The history forks into two lines"
   * is a verb, and it does not mean a copy of someone else's repository.
   */
  var SINGULAR_ONLY = ['fork'];

  // A word: letters, digits and underscores, with single dots or hyphens allowed inside it.
  var WORD = /[A-Za-z0-9_]+(?:[.\-][A-Za-z0-9_]+)*/g;
  // Punctuation glued to a word marks a path, an option, a handle or a call: text that is code in all but dress.
  var GLUED_BEFORE = /[\/\\@#$\-=~+%&*.]/;
  var GLUED_AFTER = /[\/\\@#$\-=~+%&*(]/;

  function clean(text) { return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim(); }

  function setOf(list) {
    var out = Object.create(null);
    list.forEach(function (word) { out[word] = true; });
    return out;
  }

  /**
   * Gather every lesson's terms into one index.
   *   lessons: id -> {terms: [{term, def}], stub}
   *   order:   lesson ids in curriculum order (the earliest definition is the default one)
   */
  function buildIndex(lessons, order) {
    var byKey = Object.create(null), maxWords = 1, count = 0;
    (order || Object.keys(lessons || {})).forEach(function (id) {
      var lesson = (lessons || {})[id];
      if (!lesson || lesson.stub) return;
      (lesson.terms || []).forEach(function (t) {
        var term = clean(t && t.term), key = term.toLowerCase();
        if (key.length < MIN_LENGTH) return;
        if (!byKey[key]) { byKey[key] = []; count++; }
        byKey[key].push({ term: term, def: String(t.def || ''), lesson: id });
        maxWords = Math.max(maxWords, key.split(' ').length);
      });
    });
    return { byKey: byKey, everyday: setOf(EVERYDAY), core: setOf(CORE), singular: setOf(SINGULAR_ONLY), maxWords: maxWords, count: count };
  }

  /** The definition to show for a term: this lesson's own if it has one, else the first in the curriculum. */
  function pick(index, key, lessonId) {
    var entries = index.byKey[String(key).toLowerCase()];
    if (!entries) return null;
    for (var i = 0; i < entries.length; i++) if (entries[i].lesson === lessonId) return entries[i];
    return entries[0];
  }

  /** The written forms a term may take at the end: itself, then its simple plurals. Each is [key, lettersToCompare]. */
  function forms(lower) {
    var n = lower.length, out = [[lower, n]];
    if (/[a-z]s$/.test(lower) && !/ss$/.test(lower)) out.push([lower.slice(0, n - 1), n - 1]);             // commits
    if (/(?:s|x|z|ch|sh)es$/.test(lower)) out.push([lower.slice(0, n - 2), n - 2]);                         // branches
    if (/[^aeiou]ies$/.test(lower)) out.push([lower.slice(0, n - 3) + 'y', n - 3]);                         // repositories
    return out;
  }

  /**
   * Capitals in a term are part of its spelling: HEAD is not "head", and GitHub
   * Pages is not "GitHub pages". Small letters are free, so a term may start a
   * sentence with a capital.
   */
  function caseFits(term, shown, length) {
    for (var i = 0; i < length && i < term.length; i++) {
      var c = term.charAt(i);
      if (c !== c.toLowerCase() && shown.charAt(i) !== c) return false;
    }
    return true;
  }

  /**
   * Does a sentence start at this position? True at the start of the text and
   * after a full stop, question mark, exclamation mark or colon. `continues`
   * says the text follows other words on the same line (it comes after a
   * piece of code or a link), so its own start is not a sentence start.
   */
  function startsSentence(text, start, continues) {
    var i = start - 1;
    while (i >= 0 && /[\s"'“‘(\[]/.test(text.charAt(i))) i--;
    if (i < 0) return !continues;
    return /[.!?:]/.test(text.charAt(i));
  }

  /** The term written from `start` to `end`, if those characters are one, standing on its own. */
  function termAt(text, start, end, index, continues) {
    var before = start > 0 ? text.charAt(start - 1) : '', after = end < text.length ? text.charAt(end) : '';
    if ((before && GLUED_BEFORE.test(before)) || (after && GLUED_AFTER.test(after))) return null;
    var shown = text.slice(start, end).replace(/\s+/g, ' '), options = forms(shown.toLowerCase());
    var first = shown.charAt(0), capital = first !== first.toLowerCase();
    for (var i = 0; i < options.length; i++) {
      var key = options[i][0], entries = index.byKey[key];
      if (!entries || key.length < MIN_LENGTH) continue;
      if (i > 0 && index.singular[key]) continue;
      for (var j = 0; j < entries.length; j++) {
        var term = entries[j].term;
        if (!caseFits(term, shown, options[i][1])) continue;
        if (capital && term.charAt(0) === term.charAt(0).toLowerCase()) {
          // A capital the term does not have is fine where a sentence starts. Anywhere else it marks
          // a name: "the Releases tab" is a label on the page. An everyday word gets no such benefit
          // of the doubt: "Actions turns that checklist into a control" is about the product.
          if (index.everyday[key] || !startsSentence(text, start, continues)) continue;
        }
        return key;
      }
    }
    return null;
  }

  /** True when the n words from k are separated by nothing but blank space. */
  function spaced(text, words, k, n) {
    for (var j = k; j < k + n - 1; j++) {
      if (!/^\s+$/.test(text.slice(words[j][1], words[j + 1][0]))) return false;
    }
    return true;
  }

  /**
   * Find glossary terms in a piece of prose.
   * Returns [{start, end, key}] in reading order, never overlapping.
   *
   * Whole words only. At each word the longest term wins and uses up its
   * text, so "pull" is never found inside "pull request", whether or not
   * the longer term ends up being shown.
   *
   * opts.lesson: the id of the lesson being read. Its own everyday words
   * (see EVERYDAY) are found; other lessons' everyday words are passed over.
   * opts.continues: the text carries on a line that other text began.
   */
  function find(text, index, opts) {
    var lesson = opts && opts.lesson, continues = !!(opts && opts.continues), words = [], out = [], m, k, n, key, start, end;
    text = String(text === undefined || text === null ? '' : text);
    WORD.lastIndex = 0;
    while ((m = WORD.exec(text))) words.push([m.index, m.index + m[0].length]);

    for (k = 0; k < words.length; k++) {
      key = null;
      for (n = Math.min(index.maxWords, words.length - k); n >= 1; n--) {
        if (!spaced(text, words, k, n)) continue;
        end = words[k + n - 1][1];
        // a name that starts with a dot, such as .gitignore, is tried with its dot first
        start = words[k][0];
        if (start > 0 && text.charAt(start - 1) === '.') key = termAt(text, start - 1, end, index, continues);
        if (key) start -= 1;
        else key = termAt(text, start, end, index, continues);
        if (key) break;
      }
      if (!key) continue;
      k += n - 1;   // the term's words are used up, whatever happens next
      if (index.everyday[key] && !index.byKey[key].some(function (e) { return e.lesson === lesson; })) continue;
      out.push({ start: start, end: end, key: key });
    }
    return out;
  }

  var api = {
    buildIndex: buildIndex, find: find, pick: pick,
    EVERYDAY: EVERYDAY, CORE: CORE, SINGULAR_ONLY: SINGULAR_ONLY, MIN_LENGTH: MIN_LENGTH,
    enhance: function () {}, refresh: function () {}, close: function () {}
  };

  // ------------------------------------------------------------------ on the page

  var doc = root && root.document;
  if (!doc || typeof doc.createTreeWalker !== 'function') return api;

  // Parts of a lesson that are left alone: the word list itself, anything that tests
  // you, anything you type in, and parts that are tables or lists of links.
  var SKIP_PARTS = { terms: 1, quiz: 1, ask: 1, notes: 1, note: 1, commands: 1, links: 1 };
  // Running prose lives in these...
  var PROSE = 'p, li, dd, .callout .body, .answer';
  // ...and never in these, even when one of them sits inside a paragraph.
  // Bold text is either a label on GitHub's page or a word the sentence is busy introducing.
  var NOT_PROSE = 'code, pre, kbd, samp, a, button, label, input, textarea, select, summary, h1, h2, h3, h4, h5, h6, ' +
    'table, figure, svg, legend, dt, strong, b, .term-card, .muted, .badge, .kind, .tag, .eyebrow, .part-flag, .seg, .stepper, [contenteditable]';

  var cache = null;   // the index, built once
  var live = null;    // the lesson on screen: {root, lesson, observer, timer, pending}
  var open = null;    // the definition on screen: {button, card, host}

  function G() { return root.GG; }

  function getIndex() {
    var GG = G();
    if (!cache && GG && GG.data && GG.app) cache = buildIndex(GG.data.lessons, GG.app.order);
    return cache;
  }

  function enabled() {
    var GG = G();
    return !(GG && GG.store && GG.store.prefs().terms === 'off');
  }

  /** Changes this file makes to the page are not news to its own observer. */
  function settle() {
    if (live && live.observer) live.observer.takeRecords();
  }

  function isProse(node) {
    var parent = node.parentElement;
    return !!parent && !!parent.closest(PROSE) && !parent.closest(NOT_PROSE);
  }

  function termButton(text, key) {
    return G().h('button.term', { type: 'button', 'aria-expanded': 'false', 'data-term': key, onclick: function (e) { toggle(e.currentTarget); } }, text);
  }

  /**
   * Make the first use of each term in one part of the lesson tappable. Safe to run again.
   * A core word counts as used once it is tappable anywhere in the lesson.
   */
  function scanPart(part) {
    var index = getIndex();
    if (!index || !live || SKIP_PARTS[part.getAttribute('data-part')]) return;
    var seen = Object.create(null), nodes = [], node;
    Array.prototype.forEach.call(part.querySelectorAll('button.term'), function (b) { seen[b.getAttribute('data-term')] = true; });
    Array.prototype.forEach.call(live.root.querySelectorAll('button.term'), function (b) {
      if (index.core[b.getAttribute('data-term')]) seen[b.getAttribute('data-term')] = true;
    });
    var walker = doc.createTreeWalker(part, 4 /* text nodes */, null);
    while ((node = walker.nextNode())) {
      if (/[A-Za-z]{3}/.test(node.nodeValue) && isProse(node)) nodes.push(node);
    }
    nodes.forEach(function (textNode) {
      var text = textNode.nodeValue, at = 0, frag = null;
      find(text, index, { lesson: live.lesson.id, continues: !!textNode.previousSibling }).forEach(function (hit) {
        if (seen[hit.key]) return;
        seen[hit.key] = true;
        frag = frag || doc.createDocumentFragment();
        if (hit.start > at) frag.appendChild(doc.createTextNode(text.slice(at, hit.start)));
        frag.appendChild(termButton(text.slice(hit.start, hit.end), hit.key));
        at = hit.end;
      });
      if (!frag) return;
      if (at < text.length) frag.appendChild(doc.createTextNode(text.slice(at)));
      textNode.parentNode.replaceChild(frag, textNode);
    });
  }

  /** Every part, in reading order. */
  function scan(rootEl) {
    Array.prototype.forEach.call(rootEl.querySelectorAll('.part'), scanPart);
    settle();
  }

  /** Put plain text back where the term buttons were. */
  function strip(rootEl) {
    close(false);
    Array.prototype.forEach.call(rootEl.querySelectorAll('button.term'), function (b) {
      var parent = b.parentNode;
      parent.replaceChild(doc.createTextNode(b.textContent), b);
      parent.normalize();
    });
    settle();
  }

  // ---- the definition

  /**
   * Put the card just under its term, across the width of the lesson's column.
   * It is laid over the lines below, so nothing in the lesson moves. The sums are
   * done from where things are on screen, so they hold whatever the card is nested in.
   */
  function place() {
    if (!open) return;
    var card = open.card, frame = card.offsetParent || doc.body;
    var f = frame.getBoundingClientRect(), b = open.button.getBoundingClientRect(), column = open.host.getBoundingClientRect();
    card.style.top = Math.round(b.bottom - f.top - frame.clientTop + 6) + 'px';
    card.style.left = Math.round(column.left - f.left - frame.clientLeft) + 'px';
    card.style.width = Math.round(column.width) + 'px';
  }

  function show(button) {
    var GG = G(), index = getIndex(), lessonId = live && live.lesson ? live.lesson.id : null;
    var entry = index && pick(index, button.getAttribute('data-term'), lessonId);
    close(false);
    if (!entry) return;
    var id = GG.uid('term'), from = entry.lesson !== lessonId ? GG.app.lesson(entry.lesson) : null;
    // The card sits straight after its term in the page, so a screen reader meets it next.
    // It is built from spans because it lives inside a sentence.
    var card = GG.h('span.term-card', { id: id, role: 'note', 'aria-label': 'Definition of ' + entry.term },
      GG.h('span.term-head', null,
        GG.h('strong', null, entry.term),
        GG.h('button.icon-btn.term-close', { type: 'button', 'aria-label': 'Close the definition of ' + entry.term, onclick: function () { close(true); } }, GG.icon('x'))),
      GG.h('span.term-def', null, GG.inline(entry.def)),
      GG.h('span.term-more', null,
        from ? GG.h('span', null, 'From: ', GG.h('a', { href: '#' + from.id }, from.title)) : GG.h('span', null, 'Taught in this lesson.'),
        GG.h('a', { href: '#glossary' }, 'Open the glossary')));
    // the part of the lesson the term is in gives the card its width and something to be placed against
    var host = button.closest('.part') || button.parentElement;
    host.classList.add('term-host');
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', id);
    button.parentNode.insertBefore(card, button.nextSibling);
    open = { button: button, card: card, host: host };
    place();
    settle();
    reveal();
  }

  /**
   * If the card runs off the bottom of the screen, or under the bars fixed there,
   * scroll by just enough to show it, and never so far that its term leaves the top.
   */
  function reveal() {
    var card = open.card.getBoundingClientRect(), term = open.button.getBoundingClientRect();
    var floor = root.innerHeight, ceiling = 0;
    Array.prototype.forEach.call(doc.querySelectorAll('.topbar, .tabbar, .stepper'), function (bar) {
      var r = bar.getBoundingClientRect();
      if (!r.height) return;                                     // not shown on this screen
      if (r.top < root.innerHeight / 2) ceiling = Math.max(ceiling, r.bottom);
      else floor = Math.min(floor, r.top);
    });
    var need = card.bottom - (floor - 8), room = term.top - (ceiling + 8);
    var by = Math.min(need, room);
    if (by <= 0) return;
    var calm = doc.documentElement.getAttribute('data-motion') === 'reduce' ||
      (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.scrollBy({ top: Math.ceil(by), behavior: calm ? 'auto' : 'smooth' });
  }

  /** Close the open definition. refocus: put the keyboard back on the term it belongs to. */
  function close(refocus) {
    if (!open) return;
    var was = open;
    open = null;
    was.button.setAttribute('aria-expanded', 'false');
    was.button.removeAttribute('aria-controls');
    was.host.classList.remove('term-host');
    if (was.card.parentNode) was.card.parentNode.removeChild(was.card);
    if (refocus && was.button.isConnected) was.button.focus();
    settle();
  }

  function toggle(button) {
    if (open && open.button === button) close(true);
    else show(button);
  }

  function outside(target) {
    return !!open && !(open.card.contains(target) || open.button.contains(target));
  }

  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !open) return;
    if (doc.querySelector('dialog[open]')) return;   // a dialog on top of the page closes first
    close(true);
  });
  // Heard before the thing that was clicked hears it: by the time the Listen button gathers
  // the lesson's words, the card and its text are gone from the sentence.
  doc.addEventListener('click', function (e) { if (outside(e.target)) close(false); }, true);
  // The card covers the lines under it. When the keyboard moves on to another control, it gets
  // out of the way. A click on the card's own text hands focus to the page around it (an element
  // that contains the card), and that is not moving on.
  doc.addEventListener('focusin', function (e) {
    if (outside(e.target) && !e.target.contains(open.card)) close(false);
  });
  root.addEventListener('resize', place);

  // ---- keeping up with a lesson that repaints itself

  function watch(state) {
    if (typeof root.MutationObserver !== 'function') return null;
    var observer = new root.MutationObserver(function (records) {
      if (live !== state) return;
      if (open && !open.button.isConnected) open = null;   // the sentence it sat in was redrawn
      records.forEach(function (rec) {
        if (!rec.addedNodes.length) return;
        var el = rec.target.nodeType === 1 ? rec.target : rec.target.parentElement;
        var part = el && el.closest('.part');
        var found = part ? [part] : [];
        Array.prototype.forEach.call(rec.addedNodes, function (added) {
          if (added.nodeType !== 1) return;
          if (added.classList.contains('part')) found.push(added);
          else Array.prototype.push.apply(found, added.querySelectorAll('.part'));
        });
        found.forEach(function (p) {
          if (!SKIP_PARTS[p.getAttribute('data-part')]) state.pending = true;
        });
      });
      if (!state.pending || state.timer) return;
      state.timer = root.setTimeout(function () {
        state.timer = 0;
        state.pending = false;
        // Every part, in reading order: a core word whose one button was redrawn away
        // is offered again at what is now its first use.
        if (live === state && enabled()) scan(state.root);
      }, 60);
    });
    observer.observe(state.root, { childList: true, subtree: true });
    return observer;
  }

  function release(state) {
    if (state.observer) state.observer.disconnect();
    state.observer = null;
    if (state.timer) root.clearTimeout(state.timer);
    state.timer = 0;
    if (live === state) { close(false); live = null; }
  }

  /**
   * Make the glossary terms in a rendered lesson tappable, and keep them so
   * as parts of the lesson are redrawn. Call it again at any time.
   *   rootEl: the lesson's element. lesson: the lesson object.
   */
  api.enhance = function (rootEl, lesson) {
    var GG = G();
    if (!rootEl || !lesson || !GG || !GG.data) return;
    if (live) release(live);
    var state = live = { root: rootEl, lesson: lesson, observer: null, timer: 0, pending: false };
    if (GG.app && GG.app.cleanups) GG.app.cleanups.push(function () { release(state); });
    if (!enabled()) return;
    scan(rootEl);
    state.observer = watch(state);
  };

  /** The Term help setting changed: add or remove the buttons on the lesson that is open. */
  api.refresh = function () {
    if (!live) return;
    if (enabled()) {
      scan(live.root);
      if (!live.observer) live.observer = watch(live);
    } else {
      if (live.observer) { live.observer.disconnect(); live.observer = null; }
      strip(live.root);
    }
  };

  api.close = function () { close(false); };

  return api;
});
