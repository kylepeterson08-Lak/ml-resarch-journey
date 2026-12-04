/*
 * graph.js: draws a commit graph as SVG.
 *
 * One renderer serves the diagrams in lessons and the live picture in the
 * practice lab. Time runs left to right. Each line of work gets its own
 * lane, labels are stacked so they never overlap, and every figure carries
 * a text description for readers who cannot see it.
 *
 * render(spec) draws a graph once. live() returns a graph that stays on the
 * page and moves from each state to the next: commits appear, labels slide,
 * the ring around HEAD travels. With reduced motion it simply changes.
 *
 * Input:
 *   { commits: [{id, parents, msg, ghost}],   oldest first
 *     branches: {name: commitId}, remotes: {...}, tags: {...},
 *     head: branchName | commitId, highlight: [commitId] }
 */
(function () {
  'use strict';
  var GG = window.GG;

  var DX = 64, R = 9, PILL_H = 18, PILL_GAP = 3, ID_H = 18, BAND_PAD = 12, EDGE = 8;
  var LANE_COLORS = ['var(--ink-2)', 'var(--line-b)', 'var(--line-a)', 'var(--line-e)', 'var(--line-i)'];

  function layout(spec) {
    var commits = spec.commits || [], byId = {}, laneLast = [];
    commits.forEach(function (c, i) { byId[c.id] = { c: c, i: i, lane: -1, labels: [] }; });

    // A chain of unclaimed commits, walked from a tip along first parents,
    // continues an existing lane only if it grows from that lane's newest
    // commit. Otherwise it is a fork and gets a lane of its own.
    function claim(tip) {
      var chain = [], id = tip;
      while (id && byId[id] && byId[id].lane === -1) {
        chain.push(byId[id]);
        id = (byId[id].c.parents || [])[0];
      }
      if (!chain.length) return;
      var base = id && byId[id], lane;
      if (base && laneLast[base.lane] === base.i) lane = base.lane;
      else { lane = laneLast.length; laneLast.push(-1); }
      chain.forEach(function (n) { n.lane = lane; laneLast[lane] = Math.max(laneLast[lane], n.i); });
    }

    var branches = spec.branches || {}, remotes = spec.remotes || {}, tags = spec.tags || {};
    var names = Object.keys(branches);
    ['master', 'main'].forEach(function (primary) {
      var at = names.indexOf(primary);
      if (at > 0) { names.splice(at, 1); names.unshift(primary); }
    });
    names.forEach(function (b) { claim(branches[b]); });
    if (spec.head && !branches[spec.head]) claim(spec.head);
    Object.keys(tags).forEach(function (t) { claim(tags[t]); });
    Object.keys(remotes).forEach(function (r) { claim(remotes[r]); });
    for (var k = commits.length - 1; k >= 0; k--) claim(commits[k].id);

    // Labels
    names.forEach(function (b) {
      var n = byId[branches[b]];
      if (!n) return;
      if (spec.head === b) n.labels.unshift({ text: 'HEAD → ' + b, cls: 'is-head' });
      else n.labels.push({ text: b, cls: '' });
    });
    if (spec.head && !branches[spec.head] && byId[spec.head]) byId[spec.head].labels.unshift({ text: 'HEAD', cls: 'is-head' });
    Object.keys(remotes).forEach(function (r) { if (byId[remotes[r]]) byId[remotes[r]].labels.push({ text: r, cls: 'is-remote' }); });
    Object.keys(tags).forEach(function (t) { if (byId[tags[t]]) byId[tags[t]].labels.push({ text: 'tag: ' + t, cls: 'is-tag' }); });

    // Stack labels above each node without horizontal overlap inside a lane.
    var levels = laneLast.map(function () { return []; });
    commits.forEach(function (c) {
      var n = byId[c.id];
      n.labels.forEach(function (label) {
        label.w = Math.round(label.text.length * 6.7 + 14);
        var x0 = n.i * DX - label.w / 2 - 3, x1 = n.i * DX + label.w / 2 + 3, lv = 0;
        for (;; lv++) {
          var row = levels[n.lane][lv] || (levels[n.lane][lv] = []);
          var clash = row.some(function (iv) { return x0 < iv[1] && x1 > iv[0]; });
          if (!clash) { row.push([x0, x1]); break; }
        }
        label.level = lv;
      });
    });

    // Vertical bands: each lane is as tall as its label stack needs.
    var laneY = [], y = EDGE;
    levels.forEach(function (rows, lane) {
      y += rows.length * (PILL_H + PILL_GAP) + R + 4;
      laneY[lane] = y;
      y += R + ID_H + BAND_PAD;
    });
    var height = Math.max(y - BAND_PAD + EDGE, 60);

    var minX = -R - 4, maxX = (commits.length - 1) * DX + R + 4;
    commits.forEach(function (c) {
      var n = byId[c.id];
      n.labels.forEach(function (label) {
        minX = Math.min(minX, n.i * DX - label.w / 2);
        maxX = Math.max(maxX, n.i * DX + label.w / 2);
      });
      var idW = String(c.id).length * 6.7 / 2;
      minX = Math.min(minX, n.i * DX - idW);
      maxX = Math.max(maxX, n.i * DX + idW);
    });
    var shift = EDGE - minX;

    var nodes = commits.map(function (c) {
      var n = byId[c.id];
      n.x = n.i * DX + shift;
      n.y = laneY[n.lane];
      return n;
    });

    var edges = [];
    nodes.forEach(function (n) {
      (n.c.parents || []).forEach(function (pid, k) {
        var p = byId[pid];
        if (!p) return;
        var shape = p.lane === n.lane ? 'line' : k === 0 ? 'fork' : 'join';
        edges.push({
          d: edgePath(shape, p.x, p.y, n.x, n.y), shape: shape, from: p.c.id, to: n.c.id,
          lane: k === 0 ? n.lane : p.lane, ghost: !!(n.c.ghost || p.c.ghost)
        });
      });
    });

    return { nodes: nodes, edges: edges, width: Math.ceil(maxX - minX + EDGE * 2), height: Math.ceil(height), byId: byId };
  }

  /** The line from a parent at (px, py) to its child at (nx, ny). */
  function edgePath(shape, px, py, nx, ny) {
    if (shape === 'line') return 'M' + px + ',' + py + ' L' + nx + ',' + ny;
    // branching off: drop to the new lane right away, then run along it
    if (shape === 'fork') return 'M' + px + ',' + py + ' C' + (px + DX / 2) + ',' + py + ' ' + (px + DX / 2) + ',' + ny + ' ' + (px + DX) + ',' + ny + ' L' + nx + ',' + ny;
    // merging in: run along the source lane, then curve into the merge
    return 'M' + px + ',' + py + ' L' + (nx - DX) + ',' + py + ' C' + (nx - DX / 2) + ',' + py + ' ' + (nx - DX / 2) + ',' + ny + ' ' + nx + ',' + ny;
  }

  /** A stable name for a label, so the same label can be followed from one picture to the next. */
  function labelKey(label) {
    if (label.cls === 'is-remote') return 'remote:' + label.text;
    if (label.cls === 'is-tag') return 'tag:' + label.text.replace(/^tag: /, '');
    if (label.cls === 'is-head') return label.text === 'HEAD' ? 'head' : 'branch:' + label.text.replace(/^HEAD \u2192 /, '');
    return 'branch:' + label.text;
  }

  function laneColor(lane) {
    return LANE_COLORS[lane % LANE_COLORS.length];
  }

  /** A sentence that says what the picture shows. */
  function describe(spec) {
    var parts = ['Commit graph with ' + GG.plural((spec.commits || []).length, 'commit') + '.'];
    Object.keys(spec.branches || {}).forEach(function (b) { parts.push('Branch ' + b + ' points at ' + spec.branches[b] + '.'); });
    Object.keys(spec.remotes || {}).forEach(function (r) { parts.push(r + ' points at ' + spec.remotes[r] + '.'); });
    if (spec.head) parts.push((spec.branches || {})[spec.head] ? 'HEAD is on ' + spec.head + '.' : 'HEAD is detached at ' + spec.head + '.');
    return parts.join(' ');
  }

  function textList(spec, L) {
    return GG.h('ul', null, L.nodes.map(function (n) {
      var c = n.c, bits = [c.id];
      if (c.msg) bits.push('“' + c.msg + '”');
      bits.push((c.parents || []).length ? 'parent ' + c.parents.join(' and ') : 'first commit');
      if (n.labels.length) bits.push('labels: ' + n.labels.map(function (l) { return l.text; }).join(', '));
      if (c.ghost) bits.push('not reachable from any branch');
      return GG.h('li', null, bits.join(', '));
    }));
  }

  /** One line under a graph that has dashed commits, saying what the dashes mean. */
  function ghostKey() {
    return GG.h('p.graph-key', null, GG.h('span.g-mark', { 'aria-hidden': 'true' }),
      GG.h('span', null, 'Dashed: a commit that no branch or tag leads to any more. Git keeps it for a while, so it can still be recovered.'));
  }

  /**
   * Draw a graph and keep hold of its parts.
   * opts: {caption, title, scrollEnd, hideIds}
   * Returns {fig, svg, scroller, details, L, nodes, pills, ring, edges}: the
   * figure, and every moving part by a stable name with its position.
   */
  function draw(spec, opts) {
    opts = opts || {};
    var L = layout(spec), s = GG.s;
    var highlight = spec.highlight || [];
    var svg = s('svg', {
      viewBox: '0 0 ' + L.width + ' ' + L.height, width: L.width, height: L.height,
      role: 'img', 'aria-label': (opts.title ? opts.title + '. ' : '') + describe(spec), style: 'max-width:none'
    });
    svg.style.setProperty('--gw', L.width + 'px');   // its natural width, for layouts that shrink it to fit
    var parts = { L: L, svg: svg, nodes: {}, pills: {}, ring: null, edges: [] };

    L.edges.forEach(function (e) {
      var el = s('path.g-edge', { d: e.d, style: 'stroke:' + laneColor(e.lane), 'stroke-dasharray': e.ghost ? '4 4' : null, opacity: e.ghost ? '0.6' : null });
      svg.appendChild(el);
      parts.edges.push({ el: el, from: e.from, to: e.to, shape: e.shape, opacity: e.ghost ? 0.6 : 1 });
    });

    var pillLayer = [];
    L.nodes.forEach(function (n) {
      var g = s('g', { class: n.c.ghost ? 'g-ghost' : '' });
      g.appendChild(s('title', null, n.c.id + (n.c.msg ? ': ' + n.c.msg : '')));
      if (highlight.indexOf(n.c.id) !== -1) g.appendChild(s('circle.g-hi', { cx: n.x, cy: n.y, r: R + 7 }));
      g.appendChild(s('circle.g-node', {
        cx: n.x, cy: n.y, r: R,
        style: n.c.ghost ? 'stroke:' + laneColor(n.lane) : 'fill:' + laneColor(n.lane)
      }));
      if (!opts.hideIds) g.appendChild(s('text.g-id', { x: n.x, y: n.y + R + 13 }, String(n.c.id)));
      svg.appendChild(g);
      parts.nodes[n.c.id] = { el: g, x: n.x, y: n.y };

      if (n.labels.some(function (l) { return l.cls === 'is-head'; })) {
        var ring = s('circle.g-ring', { cx: n.x, cy: n.y, r: R + 4 });
        parts.ring = { el: ring, x: n.x, y: n.y };
      }
      n.labels.forEach(function (label) {
        var py = n.y - R - 6 - (label.level + 1) * (PILL_H + PILL_GAP) + PILL_GAP;
        var pill = s('g', { class: 'g-pill ' + label.cls });
        pill.appendChild(s('rect', { x: n.x - label.w / 2, y: py, width: label.w, height: PILL_H, rx: label.cls === 'is-tag' ? 2 : 9 }));
        pill.appendChild(s('text', { x: n.x, y: py + 13, 'text-anchor': 'middle' }, label.text));
        pillLayer.push(pill);
        parts.pills[labelKey(label)] = { el: pill, x: n.x, y: py };
      });
    });
    // The ring and the labels are drawn last, so they sit above every commit and line.
    if (parts.ring) svg.appendChild(parts.ring.el);
    pillLayer.forEach(function (pill) { svg.appendChild(pill); });

    parts.scroller = GG.h('div.graph-scroll', { tabindex: '0', role: 'group', 'aria-label': 'Commit graph, scrolls sideways' }, svg);
    parts.details = GG.h('details', null, GG.h('summary', null, 'Read this graph as text'), textList(spec, L));
    parts.fig = GG.h('figure.graph', null,
      opts.title ? GG.h('div.xs.muted.mono', { style: 'margin-bottom:.35rem' }, opts.title) : null,
      parts.scroller,
      L.nodes.some(function (n) { return n.c.ghost; }) ? ghostKey() : null,
      opts.caption ? GG.h('figcaption', null, GG.inline(opts.caption)) : null,
      parts.details
    );
    if (opts.scrollEnd) {
      // show the newest commit, which is at the right-hand end
      setTimeout(function () { parts.scroller.scrollLeft = parts.scroller.scrollWidth; }, 0);
    }
    return parts;
  }

  /** Draw a graph once. Returns a <figure>. opts: {caption, title, scrollEnd, hideIds} */
  function render(spec, opts) {
    return draw(spec, opts).fig;
  }

  function stillPreferred() {
    try {
      return document.documentElement.getAttribute('data-motion') === 'reduce' ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  /**
   * A graph that stays on the page. update(spec, {animate, ms}) moves it to a
   * new state and resolves when it has arrived. A second update while one is
   * running finishes the first at once.
   * opts: {title, hideIds}
   */
  function live(opts) {
    opts = opts || {};
    var el = GG.h('div.graph-live'), scene = null, frame = 0, finish = null;

    function settle() {
      if (frame) { window.cancelAnimationFrame(frame); frame = 0; }
      if (finish) { var done = finish; finish = null; done(); }
    }

    function update(spec, how) {
      how = how || {};
      settle();
      var prev = scene, next = draw(spec, { title: opts.title, hideIds: opts.hideIds });
      var hadFocus = prev && document.activeElement === prev.scroller;
      var scrollFrom = prev ? prev.scroller.scrollLeft : 0;
      if (prev && prev.details.open) next.details.open = true;
      GG.clear(el).appendChild(next.fig);
      scene = next;
      if (hadFocus) next.scroller.focus({ preventScroll: true });
      var scrollTo = Math.max(0, next.scroller.scrollWidth - next.scroller.clientWidth);

      if (!prev || !how.animate || stillPreferred()) {
        next.scroller.scrollLeft = scrollTo;
        return Promise.resolve();
      }
      next.scroller.scrollLeft = scrollFrom;

      // Where every part was, and where it is going.
      var movers = [], entering = [];
      Object.keys(next.nodes).forEach(function (id) {
        var now = next.nodes[id], was = prev.nodes[id];
        if (!was) entering.push({ part: now, scale: true });
        else if (was.x !== now.x || was.y !== now.y) movers.push({ part: now, dx: was.x - now.x, dy: was.y - now.y });
      });
      Object.keys(next.pills).forEach(function (key) {
        var now = next.pills[key], was = prev.pills[key];
        if (!was) entering.push({ part: now, scale: false });
        else if (was.x !== now.x || was.y !== now.y) movers.push({ part: now, dx: was.x - now.x, dy: was.y - now.y });
      });
      if (next.ring) {
        if (!prev.ring) entering.push({ part: next.ring, scale: false });
        else if (prev.ring.x !== next.ring.x || prev.ring.y !== next.ring.y) movers.push({ part: next.ring, dx: prev.ring.x - next.ring.x, dy: prev.ring.y - next.ring.y });
      }
      function at(id, e) {
        var now = next.nodes[id], was = prev.nodes[id];
        return was ? { x: was.x + (now.x - was.x) * e, y: was.y + (now.y - was.y) * e } : now;
      }
      var lines = next.edges.map(function (edge) {
        return { edge: edge, isNew: !prev.nodes[edge.from] || !prev.nodes[edge.to] };
      });

      function paint(e) {
        movers.forEach(function (m) {
          m.part.el.setAttribute('transform', 'translate(' + (m.dx * (1 - e)).toFixed(2) + ',' + (m.dy * (1 - e)).toFixed(2) + ')');
        });
        entering.forEach(function (n) {
          n.part.el.setAttribute('opacity', e.toFixed(3));
          if (n.scale) {
            var k = 0.4 + 0.6 * e;
            n.part.el.setAttribute('transform', 'translate(' + n.part.x + ',' + n.part.y + ') scale(' + k.toFixed(3) + ') translate(' + (-n.part.x) + ',' + (-n.part.y) + ')');
          }
        });
        lines.forEach(function (l) {
          var p = at(l.edge.from, e), c = at(l.edge.to, e);
          l.edge.el.setAttribute('d', edgePath(l.edge.shape, p.x, p.y, c.x, c.y));
          if (l.isNew) l.edge.el.setAttribute('opacity', (l.edge.opacity * e).toFixed(3));
        });
        next.scroller.scrollLeft = scrollFrom + (scrollTo - scrollFrom) * e;
      }
      function rest() {
        movers.forEach(function (m) { m.part.el.removeAttribute('transform'); });
        entering.forEach(function (n) { n.part.el.removeAttribute('opacity'); n.part.el.removeAttribute('transform'); });
        lines.forEach(function (l) {
          var p = next.nodes[l.edge.from], c = next.nodes[l.edge.to];
          l.edge.el.setAttribute('d', edgePath(l.edge.shape, p.x, p.y, c.x, c.y));
          if (l.edge.opacity < 1) l.edge.el.setAttribute('opacity', String(l.edge.opacity)); else l.edge.el.removeAttribute('opacity');
        });
        next.scroller.scrollLeft = scrollTo;
      }

      if (!movers.length && !entering.length) { rest(); return Promise.resolve(); }
      var ms = how.ms || 460, began = 0;
      paint(0);
      return new Promise(function (resolve) {
        finish = function () { rest(); resolve(); };
        frame = window.requestAnimationFrame(function step(now) {
          if (!began) began = now;
          var t = Math.min(1, (now - began) / ms);
          paint(ease(t));
          if (t < 1) frame = window.requestAnimationFrame(step);
          else { frame = 0; settle(); }
        });
      });
    }

    return { el: el, update: update, settle: settle, clear: function () { settle(); scene = null; GG.clear(el); } };
  }

  /** A short fingerprint of a graph's shape and labels, ignoring commit ids. Two states that look alike share it. */
  function shape(spec) {
    var index = {};
    (spec.commits || []).forEach(function (c, i) { index[c.id] = i; });
    function refs(map) { return Object.keys(map || {}).sort().map(function (k) { return k + '@' + index[map[k]]; }).join(','); }
    return (spec.commits || []).map(function (c) { return (c.parents || []).map(function (p) { return index[p]; }).join('+') + (c.ghost ? 'g' : ''); }).join('|') +
      ' b:' + refs(spec.branches) + ' r:' + refs(spec.remotes) + ' t:' + refs(spec.tags) +
      ' h:' + (spec.branches && spec.branches[spec.head] ? spec.head : index[spec.head]);
  }

  GG.graph = { layout: layout, render: render, live: live, describe: describe, shape: shape };
})();
