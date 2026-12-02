/*
 * lab.js: the practice lab.
 *
 * A terminal wired to the Git simulator (gitsim.js), a living picture of the
 * commit graph for your clone and for the pretend GitHub remote, a file panel
 * with an editor, and guided steps that check themselves.
 *
 * The workbench at the heart of it is shared: a guided lab, an incident, free
 * play and the capstone project are the same bench with different steps.
 *
 *   - Every action is told in a sentence and played on the graph. A command
 *     that does several things (a rebase, a pull) is played one stop at a time.
 *   - Every action can be undone, and the timeline goes back to any point.
 *   - A step is done by commands or by a decision.
 *   - Challenge mode hides the commands and shows the picture to aim for.
 *
 * Everything runs in memory in this tab. No real repository is involved.
 */
(function () {
  'use strict';
  var GG = window.GG, h = GG.h;
  GG.views = GG.views || {};
  GG.lab = {};

  var STATE_LABEL = { clean: 'clean', modified: 'modified', staged: 'staged', untracked: 'untracked', conflict: 'conflict', ignored: 'ignored' };

  var PLAN_HELP = [
    ['pick', 'keep the commit as it is'],
    ['reword', 'keep it, with a new message'],
    ['squash', 'fold it into the line above and keep both messages'],
    ['fixup', 'fold it into the line above and keep that line’s message'],
    ['drop', 'leave the commit out']
  ];

  var FRAME_PAUSE = 750;      // how long each stop of a multi-step command stays on screen
  var TIMELINE_LIMIT = 250;

  // Checks that belong to other modules. gitsim.js calls these by name.
  var MORE_CHECKS = {
    // {path, warnings?: true}: the workflow file parses and the Workflow reader raises no error
    workflowClean: function (v, sim) {
      var res = GG.workflow.check(sim.readFile(v.path), GG.yaml);
      return res.ok && (v.warnings === true || res.warnings.length === 0);
    }
  };

  function still() {
    try {
      return document.documentElement.getAttribute('data-motion') === 'reduce' ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  /**
   * Walk a lab with its own suggested commands in a hidden repository.
   * Returns {sim, after: [{spec, shape}]} with the graph after each step, or
   * null when the content cannot be replayed. With `enter`, the step the walk
   * stops in front of is entered as the page would enter it: the things that
   * happen as it begins (a teammate pushes, a setting is switched on) happen.
   */
  function replay(setup, steps, upTo, enter) {
    try {
      var sim = GG.gitsim.fromSetup(setup), after = [];
      var begin = function (step) { (step && step.before || []).forEach(function (line) { sim.run(line, { silent: true }); }); };
      for (var i = 0; i < steps.length && i < upTo; i++) {
        var step = steps[i];
        begin(step);
        (step.suggest || []).forEach(function (line) { sim.run(line); });
        if (step.plan) sim.startPlan(sim.planFromSpec(step.plan));
        var spec = sim.graph('local');
        after.push({ spec: spec, shape: GG.graph.shape(spec) });
      }
      if (enter) begin(steps[upTo]);
      sim.frames = [];
      return { sim: sim, after: after };
    } catch (e) {
      return null;
    }
  }
  GG.lab.replay = replay;

  /**
   * Build a workbench.
   * cfg: {
   *   id, title, setup, steps, outro, free,
   *   chapters: [{id, title, intro, outro, from, to}]   step ranges, for the capstone
   *   challenge: true to start without the tap-to-run commands
   *   saved: a state from an earlier visit, as onChange received it
   *   onChange(state)   after every action: {stepIndex, lastAfter, finished, sim, hintsUsed}
   *   onFinish({challenge, hints}), onChapter(chapter)
   *   finishActions()   nodes for the row of buttons shown when everything is done
   * }
   * Returns {el, reset(), setChallenge(on), isChallenge()}.
   */
  function workbench(cfg) {
    var steps = cfg.steps || [], chapters = cfg.chapters || null;
    var sim, stepIndex, ranThisStep, lastAfter, lastKind, finished, hintLevel, hintsUsed;
    var history = [], historyAt = 0, timeline = [], last = null, playId = 0;
    var challenge = !!cfg.challenge && !cfg.free, targets = null, startShape = '';

    var stepBox = h('section.lab-step.card.stack', { 'aria-live': 'polite', 'aria-label': 'Current step' });
    var told = h('div.lab-told', { role: 'status', 'aria-live': 'polite', hidden: true });
    var noCommits = h('p.muted.small', null, 'No commits yet. The graph appears after your first commit.');
    var localLive = GG.graph.live({ title: 'Your clone' }), serverLive = GG.graph.live({ title: 'On GitHub (origin)' });
    var graphBox = h('section.lab-graphs.stack', { 'aria-label': 'Commit graphs' }, noCommits, localLive.el, told, serverLive.el);
    var out = h('div.term-out', { role: 'log', 'aria-live': 'polite', 'aria-label': 'Terminal output', tabindex: '0' });
    var prompt = h('label.term-prompt.mono', { for: 'term-input' }, '$');
    var input = h('input#term-input.mono', {
      type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
      enterkeyhint: 'go', 'aria-label': 'Type a command', placeholder: 'git status',
      onkeydown: function (e) {
        if (e.key === 'ArrowUp' && history.length) {
          e.preventDefault();
          historyAt = Math.max(0, historyAt - 1);
          input.value = history[historyAt];
        } else if (e.key === 'ArrowDown' && history.length) {
          e.preventDefault();
          historyAt = Math.min(history.length, historyAt + 1);
          input.value = history[historyAt] || '';
        }
      }
    });
    var filesBox = h('div.stack');
    var editorBox = h('div.stack');
    var planBox = h('section.plan.card.stack', { hidden: true, 'aria-label': 'Rebase plan editor' });
    var planRows = [], planFor = null;

    // Under the terminal: undo, the timeline, and the tutor.
    var undoBtn = h('button.btn.sm', { type: 'button', disabled: true, onclick: function () { undo(); } }, GG.icon('undo'), 'Undo');
    var timeCount = h('span', null, 'Timeline');
    var timeList = h('ol.timeline-list');
    var timeBox = h('details.timeline', null, h('summary', null, GG.icon('history'), timeCount), timeList);
    var whyBtn = h('button.btn.sm', {
      type: 'button', 'data-needs': 'explain', hidden: !GG.platform.explain || null, disabled: true,
      onclick: function () { explain(); }
    }, GG.icon('help'), 'Why did that happen?');
    var explainBox = h('div.explain.stack', { hidden: true });
    var explainCtl = null;

    // ------------------------------------------------------------ terminal

    function print(text, cls) {
      if (!text) return;
      out.appendChild(h('pre.term-line.' + cls, null, text));
      while (out.childNodes.length > 250) out.removeChild(out.firstChild);
      out.scrollTop = out.scrollHeight;
    }

    function paintPrompt() {
      var branch = sim.currentBranch();
      prompt.textContent = (sim.initialized ? '(' + (branch || 'detached') + ') ' : '') + '$';
    }

    // ------------------------------------------------------------ graphs and narration

    function picture() {
      return { local: sim.graph('local'), server: sim.graph('server'), status: sim.status() };
    }

    function paintTold(lines, more) {
      GG.clear(told);
      told.hidden = !lines.length;
      if (!lines.length) return;
      told.appendChild(h('p.xs.muted.told-head', null, 'What Git just did'));
      told.appendChild(h(lines.length > 1 ? 'ol' : 'ul', { class: 'told-list' }, lines.map(function (line) { return h('li', null, GG.inline(line)); })));
      if (more) told.appendChild(h('p.xs.muted', null, 'Playing the next step…'));
    }

    /**
     * Bring the graphs to the repository's present state. With `before`, play
     * the change: each stop of a multi-step command in turn, then the result,
     * and say what happened. Without it, just show the state.
     */
    function showGraphs(before, note, trouble) {
      var id = ++playId, local = sim.graph('local'), server = sim.graph('server');
      var frames = before ? (sim.frames || []).slice() : [];
      var hasLocal = local.commits.length > 0, hasServer = !!(server && server.commits.length);
      noCommits.hidden = hasLocal;
      localLive.el.hidden = !hasLocal;
      serverLive.el.hidden = !hasServer;
      if (!hasLocal) localLive.clear();
      if (!hasServer) serverLive.clear();
      if (!before) {
        paintTold(note ? [note] : [], false);
        if (hasLocal) localLive.update(local, { animate: false });
        if (hasServer) serverLive.update(server, { animate: false });
        return;
      }
      var lines = note ? [note] : [], chain = Promise.resolve(), quiet = still();
      frames.forEach(function (f, n) {
        chain = chain.then(function () {
          if (id !== playId) return null;
          lines.push(f.caption);
          paintTold(lines, true);
          return localLive.update(f.graph, { animate: true }).then(function () { return quiet || id !== playId ? null : wait(FRAME_PAUSE); });
        });
      });
      chain.then(function () {
        if (id !== playId) return;
        var changed = GG.gitsim.describeChange(before.local, local);
        if (hasServer || before.server) changed = changed.concat(GG.gitsim.describeChange(before.server, server, 'server'));
        if (!changed.length && !frames.length) changed = GG.gitsim.describeStatus(before.status, sim.status());
        if (trouble) {
          changed.unshift('Git stopped with a message' + (changed.length ? '' : ' and changed nothing') + ': \u201c' + trouble + '\u201d The full text is in the terminal.');
        }
        paintTold(lines.concat(changed), false);
        if (hasLocal) localLive.update(local, { animate: true });
        if (hasServer) serverLive.update(server, { animate: true });
      });
    }

    // ------------------------------------------------------------ files

    function openEditor(path, isNew) {
      var id = GG.uid('ed');
      var area = h('textarea', { id: id, rows: '8', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' });
      area.value = isNew ? '' : (sim.readFile(path) || '');
      GG.clear(editorBox);
      editorBox.appendChild(h('div.editor.card.stack', null,
        h('label.mono.small', { for: id }, (isNew ? 'New file: ' : 'Editing: ') + path),
        area,
        h('div.row', null,
          h('button.btn.primary.sm', { type: 'button', onclick: function () {
            var before = picture();
            sim.frames = [];
            sim.writeFile(path, area.value);
            print('(saved ' + path + ' in the editor)', 'note');
            GG.clear(editorBox);
            afterAction(before, 'Edited ' + path);
          } }, 'Save file'),
          h('button.btn.sm', { type: 'button', onclick: function () { GG.clear(editorBox); } }, 'Cancel'))));
      area.focus();
    }

    function paintFiles() {
      GG.clear(filesBox);
      var files = sim.files();
      if (!files.length) filesBox.appendChild(h('p.muted.small', null, 'The working tree is empty.'));
      files.forEach(function (f) {
        filesBox.appendChild(h('button.file-row', { type: 'button', 'aria-label': 'Edit ' + f.path + ', ' + STATE_LABEL[f.state], onclick: function () { openEditor(f.path, false); } },
          GG.icon('file'), h('span.mono', null, f.path), h('span.badge.' + f.state, null, STATE_LABEL[f.state])));
      });
      var nameId = GG.uid('nf');
      var name = h('input.mono', { id: nameId, type: 'text', placeholder: 'notes.md', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
      filesBox.appendChild(h('form.row.new-file', { onsubmit: function (e) {
        e.preventDefault();
        var path = name.value.trim().replace(/^\.\//, '');
        if (!path || /\s/.test(path)) { GG.toast('Give the file a name with no spaces.'); return; }
        openEditor(path, sim.readFile(path) === undefined);
      } }, h('label.vh', { for: nameId }, 'New file name'), name, h('button.btn.sm', { type: 'submit' }, 'New file')));
    }

    // ------------------------------------------------------------ the rebase plan editor

    /**
     * Real Git opens this list as text in your editor: one line per commit,
     * a verb at the start of each line.
     */
    function paintPlan(focusRow) {
      var plan = sim.todoPlan;
      planBox.hidden = !plan;
      GG.clear(planBox);
      if (!plan) { planFor = null; return; }
      if (planFor !== plan) {
        planFor = plan;
        planRows = plan.items.map(function (i) { return { sha: i.sha, action: i.action, message: i.message }; });
      }
      var alert = h('p.small', { role: 'alert', style: 'color:var(--bad)' });
      var step = !cfg.free && !finished ? steps[stepIndex] : null;
      function move(from, to) {
        var row = planRows.splice(from, 1)[0];
        planRows.splice(to, 0, row);
        GG.toast('Moved “' + sim.subject(row.sha) + '” to line ' + (to + 1));
        paintPlan(to);
      }
      var list = h('ol.plan-rows', null, planRows.map(function (row, n) {
        var subject = sim.subject(row.sha), short = sim.short(row.sha);
        var label = 'line ' + (n + 1) + ', ' + subject;
        var messageId = GG.uid('pm');
        var message = h('input.mono.plan-message', {
          id: messageId, type: 'text', 'aria-label': 'New message for ' + label, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
          hidden: row.action !== 'reword' || null,
          oninput: function (e) { row.message = e.target.value; }
        });
        message.value = row.message.split('\n')[0];
        var text = h('span.plan-subject', { hidden: row.action === 'reword' || null }, subject);
        var select = h('select', {
          'aria-label': 'Action for ' + label,
          onchange: function (e) {
            row.action = e.target.value;
            message.hidden = row.action !== 'reword';
            text.hidden = row.action === 'reword';
            item.setAttribute('data-action', row.action);
            if (row.action === 'reword') message.focus();
          }
        }, PLAN_HELP.map(function (a) { return h('option', { value: a[0], selected: a[0] === row.action || null }, a[0]); }));
        var up = h('button.icon-btn', { type: 'button', 'aria-label': 'Move up: ' + label, disabled: n === 0 || null, onclick: function () { move(n, n - 1); } }, GG.icon('left'));
        var down = h('button.icon-btn', { type: 'button', 'aria-label': 'Move down: ' + label, disabled: n === planRows.length - 1 || null, onclick: function () { move(n, n + 1); } }, GG.icon('right'));
        var item = h('li', { 'data-action': row.action }, select, h('span.mono.xs.muted.plan-sha', null, short), text, message, h('span.plan-move', null, up, down));
        return item;
      }));
      // In challenge mode the suggested plan is the last hint, not a button that is always there.
      var mayFill = step && step.plan && step.plan !== 'default' && (!challenge || hintLevel >= hintsFor(step).length);
      planBox.appendChild(h('div', null,
        h('h2', { style: 'font-size:var(--t-m)' }, 'Rebase plan'),
        h('p.small.muted', null, 'Oldest commit first. Git replays them from the top down, doing what each line says.')));
      planBox.appendChild(list);
      planBox.appendChild(h('dl.plan-help.xs.muted', null, PLAN_HELP.map(function (a) { return [h('dt.mono', null, a[0]), h('dd', null, a[1])]; })));
      planBox.appendChild(alert);
      planBox.appendChild(h('div.row', null,
        h('button.btn.primary', { type: 'button', onclick: function () {
          var before = picture(), res;
          try { res = sim.startPlan(planRows); }
          catch (e) { alert.textContent = e.message; return; }
          print('(started the rebase from the plan editor)', 'note');
          print(typeof res === 'string' ? res : res.out, typeof res === 'string' || !res.err ? 'out' : 'err');
          ranThisStep.push('(start rebase plan)');
          last = { line: 'git rebase -i (the plan was started from the plan editor)', out: typeof res === 'string' ? res : res.out };
          afterAction(before, 'Started the rebase plan');
          input.focus();
        } }, GG.icon('play'), 'Start rebase'),
        h('button.btn', { type: 'button', onclick: function () {
          var before = picture();
          sim.frames = [];
          print(sim.cancelPlan(), 'note');
          afterAction(before, 'Cancelled the rebase plan');
        } }, 'Cancel'),
        mayFill ? h('button.btn.quiet', { type: 'button', onclick: function () {
          try { planRows = sim.planFromSpec(step.plan); } catch (e) { alert.textContent = e.message; return; }
          GG.toast('Plan filled in. Read it, then start the rebase.');
          paintPlan();
        } }, 'Fill in the suggested plan') : null));
      if (typeof focusRow === 'number') {
        var rows = list.querySelectorAll('li');
        if (rows[focusRow]) rows[focusRow].querySelector('select').focus();
      }
    }

    // ------------------------------------------------------------ steps

    function chapterOf(index) {
      if (!chapters) return null;
      for (var i = 0; i < chapters.length; i++) if (index >= chapters[i].from && index < chapters[i].to) return chapters[i];
      return null;
    }

    /** The hints a step can give in challenge mode, mildest first. The last one is the commands themselves. */
    function hintsFor(step) {
      var list = [{ kind: 'say', text: step.say }];
      if (step.hint) list.push({ kind: 'hint', text: step.hint });
      if (step.suggest && step.suggest.length) list.push({ kind: 'commands' });
      else if (step.plan && step.plan !== 'default') list.push({ kind: 'plan' });
      return list;
    }

    function chips(step) {
      return h('div.stack', null,
        h('span.xs.muted', null, 'Tap to run, or type it yourself for practice'),
        h('div.suggest', null, step.suggest.map(function (cmd) {
          return h('button.chip.cmd', { type: 'button', onclick: function () { runCommand(cmd); } }, cmd);
        })));
    }

    // Parts of the step panel that must be redrawn after every action, not only when the step changes.
    var refreshers = [];

    /**
     * For a step that asks for a workflow file: what the Workflow reader says
     * about the file as it stands now, and a way to open it there in full.
     */
    function workflowBox(step) {
      var want = step.check && step.check.workflowClean;
      if (!want) return null;
      var box = h('div.wf-check.stack', { role: 'status', 'aria-live': 'polite' });
      function paint() {
        var source = sim.readFile(want.path);
        GG.clear(box);
        box.appendChild(h('p.xs.muted.told-head', null, 'The Workflow reader on ' + want.path));
        if (source === undefined) {
          box.appendChild(h('p.small', null, 'The file does not exist yet. Create it from the Files panel or with the commands.'));
          return;
        }
        var res = GG.workflow.check(source, GG.yaml);
        if (res.parseError) {
          box.appendChild(h('p.small', null, h('span.badge.danger', null, 'Not valid YAML yet'), ' ', res.parseError + (res.line ? ' (line ' + res.line + ')' : '')));
        } else if (!res.errors.length && !res.warnings.length) {
          box.appendChild(h('p.small', null, h('span.badge.safe', null, 'Nothing flagged'), ' The reader accepts this file.'));
        } else {
          box.appendChild(h('ul.wf-check-list', null, res.errors.concat(res.warnings).map(function (p) {
            return h('li', null, h('span.badge.' + (p.level === 'error' ? 'danger' : 'caution'), null, p.level === 'error' ? 'Error' : 'Warning'),
              p.line ? h('span.mono.xs.muted', null, ' line ' + p.line + ' ') : ' ', GG.inline(p.message));
          })));
          if (!res.errors.length && want.warnings === true) box.appendChild(h('p.xs.muted', null, 'Warnings do not block this step. They are worth reading.'));
        }
        box.appendChild(h('div', null, h('button.btn.quiet.sm', { type: 'button', onclick: function () {
          GG.workflowDraft = { path: want.path, text: source };
          GG.app.go('workflow');
        } }, GG.icon('file'), 'Open it in the Workflow reader')));
      }
      paint();
      refreshers.push(paint);
      return box;
    }

    function paintDecision(step) {
      var why = h('div.why', { hidden: true, role: 'status' });
      var buttons = step.decide.map(function (choice, ci) {
        return h('button.choice', { type: 'button', 'aria-pressed': 'false', onclick: function () { pick(ci); } },
          h('span.mark', { 'aria-hidden': 'true' }, 'ABCD'.charAt(ci)),
          h('span', null, GG.inline(choice.text)));
      });
      function pick(ci) {
        var choice = step.decide[ci];
        buttons.forEach(function (b, i) {
          b.classList.remove('is-right', 'is-wrong');
          b.setAttribute('aria-pressed', String(i === ci));
        });
        if (choice.verdict === 'best') {
          advance(choice.feedback + (step.after ? ' ' + step.after : ''), 'Decided: ' + GG.plain(choice.text));
          return;
        }
        buttons[ci].classList.add(choice.verdict === 'ok' ? 'is-right' : 'is-wrong');
        GG.clear(why);
        why.hidden = false;
        why.appendChild(h('strong', null, choice.verdict === 'ok' ? 'That would work. ' : 'Not this one. '));
        why.appendChild(GG.inline(choice.feedback));
        why.appendChild(h('p.small', { style: 'margin-top:.4rem' }, choice.verdict === 'ok' ? 'There is a stronger choice. Look again.' : 'Choose again.'));
      }
      stepBox.appendChild(h('h2', null, GG.inline(step.goal)));
      stepBox.appendChild(h('p', null, GG.inline(step.say)));
      stepBox.appendChild(h('div.choices', { role: 'group', 'aria-label': 'Your choices' }, buttons));
      stepBox.appendChild(why);
    }

    function paintChallenge(step) {
      var ladder = hintsFor(step), shown = Math.min(hintLevel, ladder.length);
      stepBox.appendChild(h('h2', null, GG.inline(step.goal)));
      var target = targets && targets[stepIndex], prevShape = stepIndex ? targets && targets[stepIndex - 1] && targets[stepIndex - 1].shape : startShape;
      if (target && target.shape !== prevShape && target.spec.commits.length) {
        stepBox.appendChild(h('div.lab-target', null, GG.graph.render(target.spec, { title: 'Aim for this picture', hideIds: true, scrollEnd: true })));
      } else if (target) {
        stepBox.appendChild(h('p.small.muted', null, 'This step does not change the shape of the graph. It is about looking, or about files.'));
      }
      for (var i = 0; i < shown; i++) {
        var hint = ladder[i];
        if (hint.kind === 'commands') stepBox.appendChild(chips(step));
        else if (hint.kind === 'plan') stepBox.appendChild(h('p.small', null, 'The plan editor now offers to fill in the suggested plan.'));
        else stepBox.appendChild(h('p.small.lab-hint', null, h('span.badge', null, 'Hint ' + (i + 1)), ' ', GG.inline(hint.text)));
      }
      if (step.plan) stepBox.appendChild(h('p.small.muted', null, 'This step is finished in the plan editor.'));
      if (shown < ladder.length) {
        stepBox.appendChild(h('div', null, h('button.btn.quiet.sm.hint-more', { type: 'button', onclick: function () {
          hintLevel++;
          hintsUsed++;
          paintStep();
          paintPlan();
          save();
          // stay on the hint button while there is one, so the next hint is one more press away
          var more = stepBox.querySelector('.hint-more');
          if (more) more.focus({ preventScroll: true });
        } }, GG.icon('tip'), shown === ladder.length - 1 ? 'Show me how (last hint)' : 'Give me a hint')));
      }
      var reader = workflowBox(step);
      if (reader) stepBox.appendChild(reader);
      stepBox.appendChild(h('p.xs.muted', null, GG.plural(hintsUsed, 'hint') + ' used so far in this run.'));
    }

    /** Put keyboard focus on the heading of the step panel, for when the control that had it is gone. */
    function focusStep() {
      var heading = stepBox.querySelector('h2');
      if (!heading) return;
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }

    function paintStep() {
      // A tapped command or a chosen answer is redrawn away. Remember that focus was in here.
      var hadFocus = stepBox.contains(document.activeElement);
      paintStepBody();
      if (hadFocus && !stepBox.contains(document.activeElement)) focusStep();
    }

    function paintStepBody() {
      GG.clear(stepBox);
      refreshers = [];
      if (cfg.free) {
        stepBox.appendChild(h('h2', null, 'Free play'));
        stepBox.appendChild(h('p', null, GG.inline(cfg.outro)));
        stepBox.appendChild(h('p.small.muted', null, 'Type ', h('code', null, 'help'), ' to see what this terminal supports.'));
        return;
      }
      var chapter = chapterOf(Math.min(stepIndex, steps.length - 1));
      var from = chapter ? chapter.from : 0, to = chapter ? chapter.to : steps.length;
      var where = finished ? (chapters ? 'Project complete' : 'Lab complete')
        : (chapter ? 'Chapter ' + (chapters.indexOf(chapter) + 1) + ' of ' + chapters.length + ', step ' : 'Step ') + (stepIndex - from + 1) + ' of ' + (to - from);
      stepBox.appendChild(h('div.spread', null,
        h('span.eyebrow', null, where),
        h('div.dots', { 'aria-hidden': 'true' }, steps.slice(from, to).map(function (s, n) {
          return h('span', { class: from + n < stepIndex || finished ? 'is-done' : from + n === stepIndex ? 'is-now' : '' });
        }))));
      if (lastAfter) {
        stepBox.appendChild(h('div.callout.kind-tip', { role: 'note' }, GG.icon('check'), h('span.kind', null, lastKind || 'Done'), h('div.body', null, GG.inline(lastAfter))));
      }
      if (finished) {
        stepBox.appendChild(h('h2', null, chapters ? 'You finished the project' : 'You finished the lab'));
        stepBox.appendChild(h('p', null, GG.inline(cfg.outro)));
        if (challenge) stepBox.appendChild(h('p.small', null, h('span.badge.done', null, 'Challenge'), ' Finished without the tap-to-run commands, using ' + GG.plural(hintsUsed, 'hint') + '.'));
        stepBox.appendChild(h('div.row', null, cfg.finishActions ? cfg.finishActions() : null));
        return;
      }
      var step = steps[stepIndex];
      if (chapter && stepIndex === chapter.from) {
        stepBox.appendChild(h('div.callout.kind-note', { role: 'note' }, GG.icon('note'), h('span.kind', null, chapter.title), h('div.body', null, GG.inline(chapter.intro))));
      }
      if (step.decide) { paintDecision(step); return; }
      if (challenge) { paintChallenge(step); return; }

      var hintBox = h('p.small', { hidden: true }, GG.inline(step.hint || 'Try the first suggested command below.'));
      stepBox.appendChild(h('h2', null, GG.inline(step.goal)));
      stepBox.appendChild(h('p', null, GG.inline(step.say)));
      if (step.suggest.length) stepBox.appendChild(chips(step));
      if (step.plan) {
        stepBox.appendChild(h('p.small.muted', null, step.suggest.length
          ? 'The command opens the plan editor. Finish the step there.'
          : 'Work in the plan editor, which is open below.'));
      }
      var reader = workflowBox(step);
      if (reader) stepBox.appendChild(reader);
      stepBox.appendChild(h('div', null, h('button.btn.quiet.sm', { type: 'button', 'aria-expanded': 'false', onclick: function (e) {
        hintBox.hidden = !hintBox.hidden;
        e.currentTarget.setAttribute('aria-expanded', String(!hintBox.hidden));
      } }, 'Stuck? Show a hint')));
      stepBox.appendChild(hintBox);
    }

    function runBefore() {
      var step = steps[stepIndex];
      (step && step.before || []).forEach(function (line) { sim.run(line, { silent: true }); });
    }

    /** Leave the current step behind. `afterText` is shown as the "Done" note on the next one. */
    function advance(afterText, decision) {
      var chapter = chapterOf(stepIndex);
      lastAfter = afterText || 'Step complete.';
      lastKind = 'Done';
      stepIndex++;
      ranThisStep = [];
      hintLevel = 0;
      if (chapter && stepIndex === chapter.to) {
        lastAfter = (afterText ? afterText + ' ' : '') + chapter.outro;
        lastKind = 'Chapter complete';
        if (cfg.onChapter) cfg.onChapter(chapter);
      }
      if (stepIndex >= steps.length) {
        finished = true;
        if (cfg.onFinish) cfg.onFinish({ challenge: challenge, hints: hintsUsed });
      } else {
        runBefore();
      }
      if (decision) {
        // a decision changes no file and no commit, so it records itself here
        record(decision);
        paintStep();
        paintPlan();
        paintTools();
        save();
      } else {
        paintStep();
      }
    }

    function checkStep() {
      if (cfg.free || finished) return;
      var step = steps[stepIndex];
      // One step per action, so each explanation gets read.
      if (!step || step.decide || !GG.gitsim.evaluate(step.check, sim, ranThisStep, MORE_CHECKS)) return;
      advance(step.after);
    }

    // ------------------------------------------------------------ undo and the timeline

    function state() {
      return { stepIndex: stepIndex, lastAfter: lastAfter, lastKind: lastKind, finished: finished, hintsUsed: hintsUsed, hintLevel: hintLevel, sim: sim.snapshot() };
    }

    function save() {
      if (cfg.onChange) cfg.onChange(state());
    }

    function record(label) {
      var entry = state();
      entry.label = label;
      entry.ran = ranThisStep.slice();
      timeline.push(entry);
      if (timeline.length > TIMELINE_LIMIT) timeline.splice(1, timeline.length - TIMELINE_LIMIT);
    }

    function load(entry) {
      sim = GG.gitsim.restore(entry.sim);
      stepIndex = entry.stepIndex;
      lastAfter = entry.lastAfter || '';
      lastKind = entry.lastKind || 'Done';
      finished = !!entry.finished;
      hintsUsed = entry.hintsUsed || 0;
      hintLevel = entry.hintLevel || 0;
      ranThisStep = (entry.ran || []).slice();
    }

    function paintTools() {
      var inList = timeList.contains(document.activeElement);
      undoBtn.disabled = timeline.length < 2;
      whyBtn.disabled = !last;
      timeCount.textContent = 'Timeline (' + GG.plural(timeline.length - 1, 'action') + ')';
      GG.clear(timeList);
      timeline.forEach(function (entry, n) {
        var here = n === timeline.length - 1;
        timeList.appendChild(h('li', { class: here ? 'is-here' : '' },
          h('span.mono.small', null, entry.label),
          here ? h('span.badge', null, 'You are here')
            : h('button.btn.sm', { type: 'button', 'aria-label': 'Go back to just after: ' + entry.label, onclick: function () { goTo(n); } }, 'Back to here')));
      });
      // the button that was pressed has been redrawn away: keep focus on the timeline
      if (inList) timeBox.querySelector('summary').focus({ preventScroll: true });
    }

    /** Return to a point on the timeline. Everything after it is dropped. */
    function goTo(n) {
      if (n < 0 || n >= timeline.length - 1) return;
      var before = picture(), dropped = timeline.length - 1 - n;
      timeline.length = n + 1;
      load(timeline[n]);
      sim.frames = [];
      GG.clear(editorBox);
      print('(went back ' + GG.plural(dropped, 'action') + ': the repository is as it was just after “' + timeline[n].label + '”)', 'note');
      repaint(before, 'You went back in time. The repository is exactly as it was then, and what came after is forgotten.');
    }

    function undo() {
      if (timeline.length < 2) return;
      var before = picture(), undone = timeline.pop();
      load(timeline[timeline.length - 1]);
      sim.frames = [];
      GG.clear(editorBox);
      print('(undid: ' + undone.label + ')', 'note');
      repaint(before, 'Undid “' + undone.label + '”. The repository is as it was before it.');
    }

    function repaint(before, note) {
      paintPrompt();
      showGraphs(before, note);
      paintFiles();
      paintStep();
      paintPlan();
      paintTools();
      save();
    }

    // ------------------------------------------------------------ actions

    function afterAction(before, label, trouble) {
      var stepWas = stepIndex;
      paintPrompt();
      showGraphs(before, null, trouble);
      paintFiles();
      checkStep();
      if (stepIndex === stepWas) refreshers.forEach(function (paint) { paint(); });
      paintPlan();
      record(label);
      paintTools();
      save();
    }

    function runCommand(line) {
      line = String(line).trim();
      if (!line) return;
      history.push(line);
      historyAt = history.length;
      print(prompt.textContent + ' ' + line, 'cmd');
      var before = picture();
      var res = sim.run(line);
      if (res.clear) GG.clear(out);
      print(res.out, res.err ? 'err' : 'out');
      ranThisStep.push(line);
      last = { line: line, out: res.out, err: res.err };
      // the first line that says what went wrong, without Git's "hint:" lines
      var trouble = res.err ? (String(res.out).split('\n').filter(function (l) { return l.trim() && !/^hint:/.test(l); })[0] || '').trim() : '';
      afterAction(before, line, trouble);
    }

    // ------------------------------------------------------------ the tutor

    function repoFacts() {
      if (!sim.initialized) return 'There is no repository yet: `git init` has not been run.';
      var parts = [sim.run('git status', { silent: true }).out];
      var log = sim.run('git log --oneline --all', { silent: true });
      if (!log.err && log.out) parts.push('History, newest first (git log --oneline --all):\n' + log.out.split('\n').slice(0, 18).join('\n'));
      if (sim.pending) parts.push('In progress: a ' + sim.pending.kind + ' that is not finished.');
      if (sim.remote) parts.push('There is a remote named origin with branches: ' + Object.keys(sim.remote.branches).join(', ') + '.');
      return parts.join('\n\n').slice(0, 5000);
    }

    function explain() {
      if (!GG.platform.explain || !last) return;
      if (explainCtl) explainCtl.abort();
      var ctl = explainCtl = new AbortController();
      var step = !cfg.free && !finished ? steps[stepIndex] : null;
      var body = h('div.stack', { role: 'status', 'aria-live': 'polite' }, h('p.muted', null, 'Thinking… A careful answer can take up to a minute.'));
      var foot = h('p.xs.muted');
      var stop = h('button.btn.sm', { type: 'button', onclick: function () { ctl.abort(); } }, 'Stop');
      GG.clear(explainBox);
      explainBox.hidden = false;
      explainBox.appendChild(h('div.spread', null, h('h3', { style: 'font-size:var(--t-base)' }, 'Why “' + last.line + '” did that'), stop));
      explainBox.appendChild(body);
      explainBox.appendChild(foot);
      whyBtn.disabled = true;
      GG.platform.explain({
        lab: cfg.title, goal: step ? GG.plain(step.goal) : '',
        command: last.line, output: String(last.out || '').slice(0, 2500), state: repoFacts()
      }, function (text) { GG.ui.renderAnswer(body, text); }, ctl.signal).then(function (res) {
        GG.ui.renderAnswer(body, res.text);
        foot.textContent = (res.model ? 'Answered by Fable 5.2 at high effort.' : 'Answered by the most capable model this page is allowed to use.') +
          ' An AI tutor can be wrong: the repository on this page is the evidence.';
      }, function (err) {
        if (err && err.code === 'cancelled') { if (!body.textContent || /^Thinking/.test(body.textContent)) explainBox.hidden = true; return; }
        GG.clear(body).appendChild(h('p.muted', null,
          err && err.code === 'rate_limited' ? 'The tutor is busy, or your usage limit has been reached. Try again later.'
            : err && (err.code === 'not_granted' || err.code === 'sampling_disabled') ? 'The tutor is turned off for this page.'
              : 'The tutor could not answer just now.'));
      }).then(function () {
        stop.hidden = true;
        if (explainCtl === ctl) explainCtl = null;
        whyBtn.disabled = !last;
      });
    }

    // ------------------------------------------------------------ start

    function start(saved) {
      playId++;
      if (explainCtl) explainCtl.abort();
      explainBox.hidden = true;
      history = []; historyAt = 0; timeline = []; last = null;
      targets = null;
      startShape = '';
      if (challenge) {
        // The picture to aim for at each step comes from walking the lab with its own commands.
        var walked = replay(cfg.setup, steps, steps.length), opening = replay(cfg.setup, steps, 0);
        targets = walked ? walked.after : null;
        startShape = opening ? GG.graph.shape(opening.sim.graph('local')) : '';
      }
      var fresh = true;
      if (saved) {
        try { load(saved); fresh = false; } catch (e) { fresh = true; }
      }
      if (fresh) {
        sim = GG.gitsim.fromSetup(cfg.setup);
        stepIndex = 0;
        ranThisStep = [];
        lastAfter = '';
        lastKind = 'Done';
        finished = false;
        hintLevel = 0;
        hintsUsed = 0;
        if (!cfg.free && steps.length) runBefore();
      }
      sim.frames = [];
      GG.clear(out);
      GG.clear(editorBox);
      print('Practice terminal. Nothing here touches a real repository. Type help for the command list.', 'note');
      if (!fresh) print('(picked up where you left off)', 'note');
      record(fresh ? 'Start' : 'Where you left off');
      paintPrompt();
      paintStep();
      showGraphs(null);
      paintFiles();
      paintPlan();
      paintTools();
      if (fresh) save();
    }

    var el = h('div.lab', null,
      stepBox,
      planBox,
      graphBox,
      h('section.term', { 'aria-label': 'Terminal' },
        out,
        h('form.term-form', { onsubmit: function (e) { e.preventDefault(); var v = input.value; input.value = ''; runCommand(v); } },
          prompt, input, h('button.btn.primary.sm', { type: 'submit' }, 'Run')),
        h('div.term-tools', null, undoBtn, whyBtn, timeBox),
        explainBox),
      h('section.files.card.stack', { 'aria-label': 'Files' },
        h('h2', { style: 'font-size:var(--t-base)' }, 'Files in your working tree'),
        h('p.xs.muted', null, 'Tap a file to edit it. The badge shows what Git thinks of it.'),
        filesBox, editorBox));

    GG.app.cleanups.push(function () { playId++; if (explainCtl) explainCtl.abort(); localLive.settle(); serverLive.settle(); });
    start(cfg.saved || null);

    return {
      el: el,
      reset: function () { start(null); },
      /** Continue from a state: one that onChange handed out, or one built by replaying the content. */
      resume: function (saved) { start(saved); save(); },
      isChallenge: function () { return challenge; },
      setChallenge: function (on) { challenge = !!on && !cfg.free; start(null); }
    };
  }
  GG.lab.workbench = workbench;

  // ---------------------------------------------------------------- one lab

  GG.views.lab = function (labId) {
    var lab = GG.app.lab(labId);
    var track = GG.app.track(lab.track), lesson = GG.app.lessonForLab(lab.id);
    var incident = lab.kind === 'incident';
    document.title = lab.title + ' · ' + (incident ? 'Incident' : 'Practice lab');

    var bench = workbench({
      id: lab.id, title: lab.title, setup: lab.setup, steps: lab.steps, outro: lab.outro, free: !!lab.free,
      onFinish: function (how) {
        GG.store.setLab(lab.id);
        if (how.challenge) GG.store.setChallenge(lab.id, how.hints);
      },
      finishActions: function () {
        return [
          lesson ? h('a.btn.primary', { href: '#' + lesson.id }, 'Back to the lesson') : null,
          h('button.btn', { type: 'button', onclick: function () { bench.reset(); } }, 'Run it again'),
          !bench.isChallenge() ? h('button.btn', { type: 'button', onclick: function () { setChallenge(true); } }, GG.icon('bolt'), 'Try it as a challenge') : null,
          h('a.btn', { href: '#lab-playground' }, 'Free play')
        ];
      }
    });

    var challengeBtn = lab.free ? null : h('button.btn', {
      type: 'button', 'aria-pressed': 'false', title: 'Hide the tap-to-run commands. You get the goal, the picture to aim for, and hints when you ask.',
      onclick: function () { setChallenge(!bench.isChallenge()); }
    }, GG.icon('bolt'), 'Challenge mode');
    function setChallenge(on) {
      bench.setChallenge(on);
      if (challengeBtn) challengeBtn.setAttribute('aria-pressed', String(on));
      GG.toast(on ? 'Challenge mode: the lab starts again without the commands.' : 'Guided mode: the lab starts again with the commands.');
    }

    var picker = h('select', { id: 'lab-pick', onchange: function (e) { GG.app.go(e.target.value); } },
      GG.data.tracks.map(function (t) {
        var labs = GG.data.labs.filter(function (l) { return l.track === t.id; });
        return labs.length ? h('optgroup', { label: t.title }, labs.map(function (l) {
          return h('option', { value: l.id, selected: l.id === lab.id || null }, (l.kind === 'incident' && !/^incident/i.test(l.title) ? 'Incident: ' : '') + l.title);
        })) : null;
      }));

    return h('div.page.lab-page.t-' + track.id, null,
      h('header.stack', null,
        h('p.eyebrow', null, h('span.roundel.sm', null, track.letter), h('span', null, incident ? 'Incident' : 'Practice lab'), lab.free ? null : h('span', null, 'about ' + lab.minutes + ' min')),
        h('h1', null, lab.title),
        h('p.lede', null, GG.inline(lab.intro)),
        h('div.row', null,
          h('label.vh', { for: 'lab-pick' }, 'Choose a lab'), h('div.pick', null, picker),
          h('button.btn', { type: 'button', onclick: function () { bench.reset(); GG.toast('Lab reset'); } }, GG.icon('refresh'), 'Reset'),
          challengeBtn,
          lesson ? h('a.btn.quiet', { href: '#' + lesson.id }, GG.icon('book'), 'Lesson') : null)),
      bench.el);
  };

  // ---------------------------------------------------------------- the list of labs

  GG.views.labs = function () {
    document.title = 'Practice lab · ' + GG.data.site.title;
    var progress = GG.store.progress(), done = progress.labs, challenges = progress.challenges || {};
    var free = GG.app.lab('lab-playground'), capstone = GG.data.capstone;
    var incidents = GG.data.labs.filter(function (l) { return l.kind === 'incident'; });

    function card(l) {
      var lesson = GG.app.lessonForLab(l.id), best = challenges[l.id];
      return h('a.card.link.lined', { href: '#' + l.id },
        h('div.spread', null, h('h3', null, l.title),
          h('span.row', null,
            best ? h('span.badge.done', { title: 'Finished in challenge mode' }, 'Challenge' + (best.hints ? ', ' + GG.plural(best.hints, 'hint') : ', no hints')) : null,
            done[l.id] ? h('span.badge.done', null, 'Done') : h('span.badge', null, l.minutes + ' min'))),
        h('p.small.muted', null, lesson ? 'Goes with: ' + lesson.title : GG.plain(l.intro)));
    }

    return h('div.page', null,
      h('header.stack', null,
        h('p.eyebrow', null, 'Practice lab'),
        h('h1', null, 'A terminal where nothing can break'),
        h('p.lede', null, 'Type real Git commands against a simulated repository and watch the commit graph move. Guided labs check each step, every action can be undone, and any lab can be run again as a challenge with the commands hidden.'),
        h('div.row', null,
          free ? h('a.btn.primary', { href: '#' + free.id }, GG.icon('terminal'), 'Open free play') : null,
          capstone ? h('a.btn', { href: '#capstone' }, GG.icon('peak'), 'Capstone project') : null)),
      GG.data.tracks.map(function (t) {
        var labs = GG.data.labs.filter(function (l) { return l.track === t.id && !l.free && l.kind !== 'incident'; });
        if (!labs.length) return null;
        return h('section.stack.t-' + t.id, null,
          h('h2', null, h('span.roundel.sm', { style: 'vertical-align:middle;margin-right:.5rem' }, t.letter), t.title),
          h('div.grid', null, labs.map(card)));
      }),
      incidents.length ? h('section.stack', null,
        h('h2', null, 'Incidents'),
        h('p.muted', null, 'Something has already gone wrong. Recover, then decide what to tell the team.'),
        h('div.grid', null, incidents.map(function (l) {
          var el = card(l);
          el.classList.add('t-' + l.track);
          return el;
        }))) : null);
  };
})();
