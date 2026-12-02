// What the incident labs and the capstone lean on: a log limited to one path, the merges
// filter, simulated push protection, and a GitHub CLI that names the repository it talks to.
// The labs themselves are replayed step by step in gitsim.test.js.
// Run with:  node --test github-guide/tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { fromSetup, restore, evaluate } = require('../src/js/gitsim.js');
const yaml = require('../src/js/yaml.js');
const workflow = require('../src/js/workflow.js');
// the check the lab page supplies for workflow files, as in gitsim.test.js
const MORE = { workflowClean: (v, sim) => { const r = workflow.check(sim.readFile(v.path), yaml); return r.ok && (v.warnings === true || r.warnings.length === 0); } };

const content = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', name), 'utf8'));
const lines = (res) => res.out.split('\n').filter(Boolean);
const subjects = (res) => lines(res).map(l => l.replace(/^[0-9a-f]{7} (\([^)]*\) )?/, ''));

/** main with a file added early, a folder, and one true merge. */
function history() {
  return fromSetup(['git init', 'echo a > a.txt', 'git add .', 'git commit -m one',
    'echo KEY=1 > .env', 'git add .', 'git commit -m "add env"',
    'echo b >> a.txt', 'git commit -am "edit a"',
    'git switch -c side', 'echo s > docs/guide.md', 'git add .', 'git commit -m "add guide"',
    'git switch main', 'echo m > m.txt', 'git add .', 'git commit -m "main work"',
    'git merge side', 'git rm --cached .env', 'git commit -m "stop tracking env"']);
}

// ---------------------------------------------------------------- git log -- <path>

test('git log -- <path> lists only the commits that changed that file', () => {
  const sim = history();
  assert.deepEqual(subjects(sim.run('git log --oneline -- .env')), ['stop tracking env', 'add env'], 'added, then removed');
  assert.deepEqual(subjects(sim.run('git log --oneline -- a.txt')), ['edit a', 'one']);
  assert.deepEqual(subjects(sim.run('git log --oneline -- ./a.txt')), ['edit a', 'one'], 'a leading ./ names the same file');
  assert.deepEqual(sim.run('git log --oneline -- never.txt'), { out: '', err: false, clear: false }, 'no commit touched it: no output, no error');
});

test('a folder name matches every file under it, and revisions still narrow the walk', () => {
  const sim = history();
  assert.deepEqual(subjects(sim.run('git log --oneline -- docs')), ['add guide'], 'the merge that brought the folder in unchanged is left out, as Git does');
  assert.deepEqual(subjects(sim.run('git log --oneline -- docs/')), ['add guide']);
  assert.deepEqual(subjects(sim.run('git log --oneline -- doc')), [], 'a prefix of a name is not the folder');
  assert.deepEqual(subjects(sim.run('git log --oneline HEAD~1 -- .env')), ['add env'], 'the revision comes before the --');
  assert.deepEqual(subjects(sim.run('git log --oneline -n 1 -- a.txt')), ['edit a']);
  assert.match(sim.run('git log -- .env').out, /^commit [0-9a-f]{40}/, 'the long form works with a path too');
});

test('git log --merges keeps only commits with more than one parent', () => {
  const sim = history();
  assert.deepEqual(subjects(sim.run('git log --oneline --merges')), ["Merge branch 'side'"]);
  assert.equal(lines(sim.run('git log --oneline')).length, 7);
});

// ---------------------------------------------------------------- push protection

const TOKEN = 'TRACKER_API_KEY=trk_EXAMPLE_second_fake_key_1111';

function guarded() {
  return fromSetup(['git init', 'echo a > a.txt', 'git add .', 'git commit -m one',
    'echo "TRACKER_API_KEY=trk_EXAMPLE_not_a_real_key_0000" > .env', 'git add .', 'git commit -m "add env"', '!origin']);
}

test('push protection is off until the repository turns it on', () => {
  const sim = guarded();
  sim.run(`echo "${TOKEN}" > tracker.cfg`); sim.run('git add .'); sim.run('git commit -m "add settings"');
  const res = sim.run('git push');
  assert.equal(res.err, false, res.out);
  assert.equal(evaluate({ sameCommit: ['main', 'server/main'] }, sim, []), true);
});

test('with push protection on, a commit that adds a recognizable token is refused and nothing is sent', () => {
  const sim = guarded();
  sim.run('!pushprotection');
  sim.run('echo "# settings" > tracker.cfg'); sim.run(`echo "${TOKEN}" >> tracker.cfg`); sim.run('git add .'); sim.run('git commit -m "add settings"');
  const before = JSON.stringify(sim.remote.branches), res = sim.run('git push');
  assert.equal(res.err, true);
  assert.match(res.out, /GH013/);
  assert.match(res.out, /Push cannot contain secrets/);
  assert.match(res.out, new RegExp('commit: ' + sim.short(sim.headSha())));
  assert.match(res.out, /path: tracker\.cfg:2/, 'the message names the file and the line');
  assert.match(res.out, /\[remote rejected\] main -> main/);
  assert.doesNotMatch(res.out, /trk_/, 'the refusal never repeats the secret');
  assert.equal(evaluate({ differentCommit: ['main', 'server/main'] }, sim, []), true);
  assert.equal(JSON.stringify(sim.remote.branches), before, 'no branch on the remote moved');
});

test('a blocked push goes through once the secret is out of the unpushed commits', () => {
  const sim = guarded();
  sim.run('!pushprotection');
  sim.run(`echo "${TOKEN}" > tracker.cfg`); sim.run('git add .'); sim.run('git commit -m "add settings"');
  sim.run('echo later > notes.md'); sim.run('git add .'); sim.run('git commit -m "notes"');
  assert.match(sim.run('git push').out, /GH013/, 'a later clean commit does not hide the one that added the token');
  // a new commit that deletes the file is not enough: the earlier commit still carries it
  sim.run('git rm tracker.cfg'); sim.run('git commit -m "remove settings"');
  assert.match(sim.run('git push').out, /GH013/);
  // taking the commits back is
  sim.run('git reset --hard origin/main');
  assert.equal(sim.run('git push').out, 'Everything up-to-date');
  sim.run('echo "tracker: on" > tracker.cfg'); sim.run('git add .'); sim.run('git commit -m "settings without a key"');
  assert.equal(sim.run('git push').err, false);
});

test('push protection looks at what is being sent, not at history GitHub already has', () => {
  const sim = guarded();   // the first token was published before the setting existed
  sim.run('!pushprotection');
  sim.run('git rm --cached .env'); sim.run('echo .env >> .gitignore'); sim.run('git add .gitignore'); sim.run('git commit -m "stop tracking env"');
  const res = sim.run('git push');
  assert.equal(res.err, false, res.out);
  assert.equal(evaluate({ sameCommit: ['main', 'server/main'], ignored: ['.env'] }, sim, []), true);
});

test('the setting is part of the repository: it survives a save, and it can be switched off', () => {
  let sim = guarded();
  assert.match(fromSetup(['git init']).run('!pushprotection').out, /needs !origin first/);
  sim.run('!pushprotection');
  sim = restore(sim.snapshot());
  sim.run(`echo "${TOKEN}" > tracker.cfg`); sim.run('git add .'); sim.run('git commit -m "add settings"');
  assert.match(sim.run('git push').out, /GH013/);
  sim.run('!pushprotection off');
  assert.equal(sim.run('git push').err, false);
});

// ---------------------------------------------------------------- the repository's name

test('gh names the repository the remote points at', () => {
  const start = ['git init', 'echo a > a.txt', 'git add .', 'git commit -m one'];
  const work = ['git push -u origin main', 'git switch -c f', 'echo b > b.txt', 'git add .', 'git commit -m two', 'git push -u origin f'];
  for (const address of ['git@github.com:you/noise-study.git', 'https://github.com/you/noise-study.git', 'github.com:you/noise-study.git']) {
    const sim = fromSetup(start.concat('git remote add origin ' + address, work));
    assert.equal(sim.repoSlug(), 'you/noise-study', address);
    assert.match(sim.run('gh pr create --title "Two"').out, /in you\/noise-study\n\nhttps:\/\/github\.com\/you\/noise-study\/pull\/1$/);
    assert.match(sim.run('gh pr view').out, /github\.com\/you\/noise-study\/pull\/1$/);
    assert.match(sim.run('gh repo view').out, /^you\/noise-study/);
  }
  const ssh = fromSetup(start.concat('git remote add origin git@github.com:you/noise-study.git'));
  assert.match(ssh.run('git remote -v').out, /^origin\tgit@github\.com:you\/noise-study\.git \(fetch\)/, 'git@ is shown once');
  assert.match(ssh.run('git push -u origin main').out, /^To github\.com:you\/noise-study\.git/);
  const lab = fromSetup(start.concat('!origin'));
  assert.equal(lab.repoSlug(), 'you/project', 'the labs keep their usual name');
  assert.equal(lab.run('gh pr list').out, 'no open pull requests in you/project');
});

test('a release tag can be required to be annotated', () => {
  const sim = fromSetup(['git init', 'echo a > a.txt', 'git add .', 'git commit -m one', 'git tag light', 'git tag -a v1 -m "First version"']);
  assert.equal(evaluate({ tagAnnotated: 'v1' }, sim, []), true);
  assert.equal(evaluate({ tagAnnotated: 'light' }, sim, []), false, 'a lightweight tag is only a name');
  assert.equal(evaluate({ tagAnnotated: 'missing' }, sim, []), false);
  assert.equal(evaluate({ tagAnnotated: ['v1', 'light'] }, sim, []), false);
  assert.equal(evaluate({ tagAnnotated: 'v1' }, restore(sim.snapshot()), []), true);
});

// ---------------------------------------------------------------- the content itself

const labs = content('labs.json');
const incidents = labs.filter(l => l.kind === 'incident');
const capstone = content('capstone.json');
const tracks = content('tracks.json').tracks;

test('there are three incidents, each a mix of commands and decisions that ends with the team', () => {
  assert.deepEqual(incidents.map(l => l.id), ['lab-incident-leaked-secret', 'lab-incident-force-push', 'lab-incident-broken-main']);
  const lessons = new Set(tracks.flatMap(t => t.lessons));
  for (const lab of incidents) {
    assert.ok(lessons.has(lab.lesson), `${lab.id} names a lesson that exists`);
    assert.ok(lab.steps.length >= 6 && lab.steps.length <= 9, `${lab.id} has ${lab.steps.length} steps`);
    const decisions = lab.steps.filter(s => s.decide), commands = lab.steps.filter(s => !s.decide);
    assert.ok(decisions.length >= 2 && commands.length >= 3, `${lab.id} mixes commands and decisions`);
    const last = lab.steps[lab.steps.length - 1];
    assert.ok(last.decide && /team/i.test(last.goal), `${lab.id} ends by telling the team`);
    const best = last.decide.find(c => c.verdict === 'best');
    assert.match(best.text, /\d\d:\d\d/, `${lab.id}: the best message says when it happened`);
    for (const step of decisions) {
      assert.equal(step.decide.filter(c => c.verdict === 'best').length, 1);
      assert.ok(step.decide.some(c => c.verdict === 'bad'), `${lab.id} "${step.goal}" offers a wrong turn to learn from`);
    }
    for (const step of commands) assert.ok(step.suggest.length <= 5, `${lab.id} "${step.goal}" asks for ${step.suggest.length} taps`);
  }
});

test('in the leaked-secret incident, revoking comes before any cleanup command', () => {
  const lab = incidents[0], first = lab.steps[0];
  assert.ok(first.decide, 'the first step is a decision, made before touching the repository');
  assert.match(first.decide.find(c => c.verdict === 'best').text, /revoke/i);
  for (const choice of first.decide.filter(c => /force-push|new commit/i.test(c.text))) assert.equal(choice.verdict, 'bad');
});

test('the capstone is four chapters, one per track, in order, carried by one repository', () => {
  assert.deepEqual(capstone.chapters.map(c => c.id), ['capstone-basics', 'capstone-intermediate', 'capstone-advanced', 'capstone-expert']);
  assert.deepEqual(capstone.chapters.map(c => c.track), tracks.map(t => t.id));
  for (const chapter of capstone.chapters) {
    assert.ok(chapter.steps.length >= 6 && chapter.steps.length <= 8, `${chapter.id} has ${chapter.steps.length} steps`);
    for (const step of chapter.steps.filter(s => !s.decide)) assert.ok(step.suggest.length <= 5, `${chapter.id} "${step.goal}" asks for ${step.suggest.length} taps`);
  }
  const all = capstone.chapters.flatMap(c => c.steps);
  const checks = JSON.stringify(all.map(s => s.check || {}));
  assert.match(checks, /"workflowClean"/, 'a step requires a workflow the Workflow reader accepts');
  assert.match(checks, /"tagPushed"/, 'a step requires the release tag to reach GitHub');
  assert.ok(capstone.chapters[2].steps.some(s => s.decide && /permission|token/i.test(s.say)), 'the CI chapter asks about the token');
  // the story starts before Git: the setup creates files and never runs git
  assert.ok(capstone.setup.every(line => !/^git /.test(line)));
});

test('no example key in the content has the shape of a real provider token', () => {
  const text = JSON.stringify(labs) + JSON.stringify(capstone);
  // the made-up tracker format is the only token-like text the content may hold
  for (const real of [/gh[pousr]_[A-Za-z0-9]{20,}/, /github_pat_/, /AKIA[0-9A-Z]{12,}/, /sk-[A-Za-z0-9]{20,}/, /xox[abp]-/, /AIza[0-9A-Za-z_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/]) {
    assert.doesNotMatch(text, real);
  }
  const keys = text.match(/trk_[A-Za-z0-9_]+/g) || [];
  assert.ok(keys.length >= 2);
  for (const key of keys) assert.match(key, /EXAMPLE/, `${key} says what it is`);
});

// ---------------------------------------------------------------- other routes through a step
//
// The replay in gitsim.test.js proves the suggested commands work. These prove the checks
// judge the result and not the typing: another correct route passes, the tempting wrong one does not.

function advance(sim, steps, upTo) {
  for (const step of steps.slice(0, upTo)) {
    if (step.decide) continue;
    for (const line of step.before || []) sim.run(line, { silent: true });
    for (const line of step.suggest) sim.run(line);
    if (step.plan) sim.startPlan(sim.planFromSpec(step.plan));
  }
}

/** Does step `at` (counting from 1) pass after the learner types these lines in place of the suggestions? */
function passes(setup, steps, at, typed) {
  const sim = fromSetup(setup), step = steps[at - 1], ran = [];
  advance(sim, steps, at - 1);
  for (const line of step.before || []) sim.run(line, { silent: true });
  for (const line of (typeof typed === 'function' ? typed(sim) : typed)) { sim.run(line); ran.push(line); }
  return evaluate(step.check, sim, ran, MORE);
}
const idOf = (sim, subject) => Object.keys(sim.commits).find(sha => sim.subject(sha) === subject).slice(0, 7);

test('leaked secret: the checks follow the repository, whichever commands got it there', () => {
  const { setup, steps } = incidents[0];
  assert.equal(passes(setup, steps, 3, ['git rm --cached .env', 'echo ".env" > .gitignore', 'git add .', 'git commit -m "Ignore env"']), true);
  assert.equal(passes(setup, steps, 3, ['git rm .env', 'git commit -m "Remove env"']), false, 'deleting the file loses the local copy the code needs');
  assert.equal(passes(setup, steps, 3, ['echo ".env" >> .gitignore', 'git add .', 'git commit -m "Ignore env"']), false, 'an ignore rule does nothing for a file that is already tracked');
  assert.equal(passes(setup, steps, 7, ['git reset --soft HEAD~1', 'git rm --cached tracker.cfg', 'rm tracker.cfg', 'git push']), true);
  assert.equal(passes(setup, steps, 7, ['git rm tracker.cfg', 'git commit -m "Remove settings"', 'git push']), false, 'a later commit does not take the key out of the earlier one');
});

test('force push: restoring by another route passes, and stopping halfway does not', () => {
  const { setup, steps } = incidents[1];
  assert.equal(passes(setup, steps, 1, ['git reset --hard HEAD~1', 'git push -f']), true, 'the short flag is the same mistake');
  assert.equal(passes(setup, steps, 1, ['git reset --hard HEAD~1']), false);
  assert.equal(passes(setup, steps, 3, (sim) => ['git branch rescue ' + idOf(sim, 'Add evaluation metrics'), 'git diff main rescue']), true);
  assert.equal(passes(setup, steps, 3, ['git branch rescue HEAD@{0}', 'git log --oneline main..rescue']), false, 'a rescue branch at the wrong commit rescues nothing');
  assert.equal(passes(setup, steps, 5, ['git reset --hard rescue', 'git push']), true);
  assert.equal(passes(setup, steps, 5, ['git merge rescue']), false, 'restored locally is not restored for the team');
  assert.equal(passes(setup, steps, 6, ['git revert HEAD', 'git push']), false, 'reverting the newest commit would undo Sam, not the debugging change');
});

test('broken main: only a revert of the merge, keeping the mainline, passes', () => {
  const { setup, steps } = incidents[2];
  assert.equal(passes(setup, steps, 3, (sim) => ['git revert -m 1 ' + idOf(sim, "Merge branch 'fast-loader'")]), true);
  assert.equal(passes(setup, steps, 3, ['git revert HEAD~1']), false, 'without -m Git refuses to revert a merge');
  assert.equal(passes(setup, steps, 3, ['git revert -m 2 HEAD~1']), false, 'parent 2 is the feature: keeping it would undo main instead');
  assert.equal(passes(setup, steps, 3, ['printf "model: resnet18\\nlr: 0.001\\nbatch_size: 64\\n" > config.yaml', 'git commit -am "Lower batch size"']), false);
});

test('capstone: a hand-written answer passes where it is right, and the shortcuts do not', () => {
  const steps = capstone.chapters.flatMap(c => c.steps), setup = capstone.setup;
  const at = (chapter, step) => capstone.chapters.slice(0, chapter - 1).reduce((n, c) => n + c.steps.length, 0) + step;
  assert.equal(passes(setup, steps, at(1, 2), ['echo "*.npz" > .gitignore', 'echo "*.pt" >> .gitignore']), true, 'ignoring by extension keeps the same files out');
  assert.equal(passes(setup, steps, at(1, 3), ['git add .', 'git add -f data/digits.npz', 'git commit -m "Start"']), false, 'the dataset must stay out of the first commit');
  assert.equal(passes(setup, steps, at(2, 6), ['printf "model: small-cnn\\nlr: 0.01\\nnoise: 0.2\\nseed: 7\\nepochs: 10\\n" > config.yaml', 'git add .', 'git commit -m "Merge main"']), true);
  assert.equal(passes(setup, steps, at(2, 6), ['printf "model: small-cnn\\nlr: 0.01\\nnoise: 0.2\\nepochs: 8\\nseed: 7\\n" > config.yaml', 'git add .', 'git commit']), false, 'taking one side whole loses the other change');
  const byHand = 'printf "name: CI\\non: [push, pull_request]\\n\\npermissions:\\n  contents: read\\n\\njobs:\\n  test:\\n    runs-on: ubuntu-latest\\n    timeout-minutes: 15\\n    steps:\\n      - uses: actions/checkout@v7\\n      - run: python eval.py\\n" > .github/workflows/ci.yml';
  assert.equal(passes(setup, steps, at(3, 3), [byHand]), true, 'any workflow the reader accepts will do');
  assert.equal(passes(setup, steps, at(3, 3), ['echo "# checked" >> .github/workflows/ci.yml']), false, 'the draft still has its two warnings');
  assert.equal(passes(setup, steps, at(4, 2), ['git tag -a v0.1.0 -m "First version"', 'git log --oneline -3']), false, 'the newest commit is not the one the run used');
  assert.equal(passes(setup, steps, at(4, 2), ['git tag v0.1.0 HEAD~1', 'git log --oneline -3']), false, 'a release tag is annotated');
  assert.equal(passes(setup, steps, at(4, 3), ['git push']), false, 'a plain push does not send tags');
  assert.equal(passes(setup, steps, at(4, 3), ['git push --tags']), true);
});
