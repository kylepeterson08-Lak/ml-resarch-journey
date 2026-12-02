// Tap any term: finding glossary terms in a lesson's prose.
// Run with:  node --test github-guide/tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const terms = require('../src/js/terms.js');

// A small glossary with every shape of term the real one has.
const LESSONS = {
  one: { terms: [
    { term: 'commit', def: 'A snapshot.' },
    { term: 'branch', def: 'A pointer to a commit.' },
    { term: 'repository', def: 'A project and its history.' },
    { term: 'pull', def: 'To fetch and merge.' },
    { term: 'fork', def: 'Your own copy of a repository.' },
    { term: 'HEAD', def: 'Where you are.' },
    { term: '.gitignore', def: 'A file of patterns.' },
    { term: 'gh', def: 'Too short to match.' }
  ] },
  two: { terms: [
    { term: 'pull request', def: 'A proposal to merge.' },
    { term: 'branch protection rule', def: 'Conditions on a branch.' },
    { term: 'fast-forward', def: 'Moving a pointer ahead.' },
    { term: 'GitHub Pages', def: 'Static hosting.' },
    { term: 'commit ID', def: 'The name of a commit.' },
    { term: 'status check', def: 'A result attached to a commit.' },
    { term: 'fork', def: 'The same word, taught again with more detail.' }
  ] },
  actions: { terms: [
    { term: 'step', def: 'One unit of work in a job.' },
    { term: 'action', def: 'Reusable packaged code.' },
    { term: 'GITHUB_TOKEN', def: 'A token for one job.' },
    { term: 'github.dev', def: 'An editor in the browser.' }
  ] },
  planned: { stub: true, terms: [{ term: 'ghost', def: 'Never indexed.' }] }
};
const ORDER = ['one', 'two', 'actions', 'planned'];
const index = terms.buildIndex(LESSONS, ORDER);

/** The terms found in a sentence, as the words that were matched. */
function found(text, opts) {
  return terms.find(text, index, opts || { lesson: 'one' }).map(hit => text.slice(hit.start, hit.end));
}
/** The same, as glossary keys. */
function keys(text, opts) {
  return terms.find(text, index, opts || { lesson: 'one' }).map(hit => hit.key);
}

test('the index gathers every lesson, skips planned lessons and words too short to pick out', () => {
  assert.equal(index.count, 17);
  assert.equal(index.byKey.gh, undefined);
  assert.equal(index.byKey.ghost, undefined);
  assert.equal(index.maxWords, 3);
  assert.deepEqual(index.byKey.fork.map(e => e.lesson), ['one', 'two']);
});

test('whole words only, in reading order, wherever they stand in the sentence', () => {
  assert.deepEqual(found('A branch is a pointer to one commit in the repository.'), ['branch', 'commit', 'repository']);
  assert.deepEqual(found('(commit)'), ['commit']);
  assert.deepEqual(found('branch, commit; repository!'), ['branch', 'commit', 'repository']);
  assert.deepEqual(found('the branch’s label and the commit\'s author'), ['branch', 'commit']);
  assert.deepEqual(found(''), []);
  assert.deepEqual(found(null), []);
});

test('nothing inside another word, a hyphenated word, a path or a file name', () => {
  assert.deepEqual(found('recommit the subbranch and the branching model'), []);
  assert.deepEqual(found('a feature-branch and a commit-msg hook'), []);
  assert.deepEqual(found('see origin/branch and commit/abc'), []);
  assert.deepEqual(found('open commit.md and repository.json'), []);
  assert.deepEqual(found('use --commit and the @branch handle and #commit'), []);
  assert.deepEqual(found('call commit() and set branch=main'), []);
  assert.deepEqual(found('the non-fast-forward case'), []);
});

test('the longest term wins and uses up its words', () => {
  assert.deepEqual(keys('Open a pull request, then pull.', { lesson: 'two' }), ['pull request', 'pull']);
  assert.deepEqual(keys('A branch protection rule guards the branch.', { lesson: 'two' }), ['branch protection rule', 'branch']);
  assert.deepEqual(keys('Every commit ID names one commit.', { lesson: 'two' }), ['commit id', 'commit']);
  // a longer term is found across a line break or a run of spaces, not across punctuation
  assert.deepEqual(keys('a pull\n  request', { lesson: 'two' }), ['pull request']);
  assert.deepEqual(keys('pull, request', { lesson: 'two' }), ['pull']);
});

test('simple plurals are the same term, on the last word of a longer one too', () => {
  assert.deepEqual(keys('Two commits on three branches in four repositories.'), ['commit', 'branch', 'repository']);
  assert.deepEqual(keys('Review open pull requests and their status checks.', { lesson: 'two' }), ['pull request', 'status check']);
  assert.deepEqual(found('She pushes and he pulls.'), ['pulls']);
  // a plural that is really a verb with another meaning is passed over
  assert.deepEqual(found('The history forks into two lines. Keep your fork in sync.'), ['fork']);
  assert.ok(terms.SINGULAR_ONLY.includes('fork'));
});

test('capitals in a term are part of its spelling, and small letters are free at a sentence start', () => {
  assert.deepEqual(found('HEAD moves. Go ahead, head over to the header.'), ['HEAD']);
  assert.deepEqual(found('Branch names are short. Commit often.'), ['Branch', 'Commit']);
  assert.deepEqual(found('Note: Branch names are short.'), ['Branch']);
  assert.deepEqual(found('GitHub Pages hosts it. Many GitHub pages load fast.', { lesson: 'two' }), ['GitHub Pages']);
  // "commit id" is not how the term is spelled, so only the shorter term inside it is found
  assert.deepEqual(found('The commit ID is short. Commit ID prefixes work too. The commit id is wrong.', { lesson: 'two' }), ['commit ID', 'Commit ID', 'commit']);
});

test('a capital in the middle of a sentence marks a name, not a term', () => {
  assert.deepEqual(found('Open the Branch menu and the Commit list.'), []);
  assert.deepEqual(found('Open the Pull requests tab.', { lesson: 'two' }), []);
  // text that carries on after a piece of code or a link does not start a sentence
  assert.deepEqual(found('Branch names are short.', { lesson: 'one', continues: true }), []);
  assert.deepEqual(found('. Branch names are short.', { lesson: 'one', continues: true }), ['Branch']);
  assert.deepEqual(found(' branch names are short.', { lesson: 'one', continues: true }), ['branch']);
});

test('names with dots and underscores are matched whole', () => {
  assert.deepEqual(found('Add it to .gitignore first.'), ['.gitignore']);
  assert.deepEqual(found('The file .gitignore. Then commit.'), ['.gitignore', 'commit']);
  assert.deepEqual(found('a gitignore file'), []);
  assert.deepEqual(found('The GITHUB_TOKEN expires. Press period to open github.dev.', { lesson: 'actions' }), ['GITHUB_TOKEN', 'github.dev']);
  assert.deepEqual(found('the github_token is not the same thing', { lesson: 'actions' }), []);
});

test('an everyday word is a term only in the lesson that teaches it, and only written small', () => {
  assert.ok(terms.EVERYDAY.includes('step') && terms.EVERYDAY.includes('action'));
  assert.deepEqual(found('The next step is to take action.', { lesson: 'one' }), []);
  assert.deepEqual(found('Each step calls an action.', { lesson: 'actions' }), ['step', 'action']);
  assert.deepEqual(found('Steps run in order. GitHub Actions runs them. Actions is the product.', { lesson: 'actions' }), []);
  assert.deepEqual(found('Later steps reuse actions.', { lesson: 'actions' }), ['steps', 'actions']);
  // passed over, but its words are still used up: no shorter term is found inside it
  assert.deepEqual(terms.find('step', index, {}), []);
});

test('the definition shown is this lesson’s own when it has one', () => {
  assert.equal(terms.pick(index, 'fork', 'two').def, 'The same word, taught again with more detail.');
  assert.equal(terms.pick(index, 'fork', 'one').def, 'Your own copy of a repository.');
  assert.equal(terms.pick(index, 'fork', 'actions').def, 'Your own copy of a repository.', 'elsewhere, the first lesson to teach it');
  assert.equal(terms.pick(index, 'Pull Request', 'one').lesson, 'two');
  assert.equal(terms.pick(index, 'nothing', 'one'), null);
});

test('matches never overlap and always sit on word edges', () => {
  const text = 'A pull request from a fork runs each status check on the branch, and the branch protection rule waits for every commit.';
  const hits = terms.find(text, index, { lesson: 'two' });
  assert.deepEqual(hits.map(h => h.key), ['pull request', 'fork', 'status check', 'branch', 'branch protection rule', 'commit']);
  let last = 0;
  for (const hit of hits) {
    assert.ok(hit.start >= last && hit.end > hit.start);
    assert.ok(hit.start === 0 || /[^A-Za-z0-9]/.test(text[hit.start - 1]));
    assert.ok(hit.end === text.length || /[^A-Za-z0-9]/.test(text[hit.end]));
    last = hit.end;
  }
});

// ---------------------------------------------------------------- the real glossary

const ROOT = path.join(__dirname, '..', 'content');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'tracks.json'), 'utf8'));
const order = manifest.tracks.flatMap(t => t.lessons);
const lessons = {};
for (const track of fs.readdirSync(path.join(ROOT, 'lessons'))) {
  const dir = path.join(ROOT, 'lessons', track);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const lesson = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    lessons[lesson.id] = lesson;
  }
}
const real = terms.buildIndex(lessons, order);

test('every term in the guide can be found when it is written in a sentence', () => {
  let checked = 0;
  for (const id of order) {
    for (const t of lessons[id].terms) {
      if (t.term.length < terms.MIN_LENGTH) continue;
      for (const sentence of [`It is about ${t.term} here.`, `Then, ${t.term}.`]) {
        const hits = terms.find(sentence, real, { lesson: id });
        assert.deepEqual(hits.map(h => sentence.slice(h.start, h.end)), [t.term], `${id}: "${t.term}" in "${sentence}"`);
        assert.equal(hits[0].key, t.term.toLowerCase());
      }
      checked++;
    }
  }
  assert.ok(checked > 200, `expected the whole glossary, checked ${checked}`);
});

test('the words given special treatment are real terms, so a renamed term cannot leave a rule behind', () => {
  for (const word of terms.EVERYDAY.concat(terms.CORE, terms.SINGULAR_ONLY)) {
    assert.ok(real.byKey[word], `"${word}" is not in the glossary`);
  }
  assert.deepEqual(terms.CORE.filter(w => terms.EVERYDAY.includes(w)), [], 'a core word is offered everywhere, an everyday word is not');
});

test('no definition is lost to a longer one: each lesson’s own terms resolve to that lesson', () => {
  for (const id of order) {
    for (const t of lessons[id].terms) {
      if (t.term.length < terms.MIN_LENGTH) continue;
      assert.equal(terms.pick(real, t.term, id).lesson, id, `${t.term} in ${id}`);
    }
  }
});

test('under Node there is no page, and the page half stays out of the way', () => {
  assert.equal(typeof terms.enhance, 'function');
  assert.doesNotThrow(() => { terms.enhance(null, null); terms.refresh(); terms.close(); });
});
