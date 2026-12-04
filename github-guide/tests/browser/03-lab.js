// The practice lab's engine: the living graph, narration, Undo, the timeline, decisions, challenge mode, the tutor and reduced motion.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '\n        ' + String(detail).slice(0, 400) : '')); };

// a lab with a decision in the middle, and a two-chapter capstone, added to the real content for these checks
function withTestContent() {
  const content = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8'));
  content.labs.push({
    id: 'lab-test-decide', track: 'basics', title: 'A test incident with a decision', minutes: 3, kind: 'incident', lesson: 'basics-commits',
    intro: 'A lab used by the browser checks. It has a command step, a decision and a last command step.',
    setup: ['git init', 'echo one > a.txt', 'git add .', 'git commit -m "one"'],
    steps: [
      { goal: 'Make a second commit', say: 'Change the file and commit it so there is something to undo.', suggest: ['echo two >> a.txt', 'git commit -am "two"'], check: { minCommits: { HEAD: 2 } }, after: 'Two commits now.' },
      { goal: 'Decide what to do first', say: 'A key was pushed by mistake. What is the first move?', decide: [
        { text: 'Delete the file and push again', verdict: 'bad', feedback: 'The key is still in history and still valid. Deleting the file changes neither.' },
        { text: 'Tell the team later', verdict: 'ok', feedback: 'Telling the team matters, but a live key is being exposed while you write.' },
        { text: 'Revoke the key', verdict: 'best', feedback: 'A revoked key is worthless to whoever copied it. Everything else can wait a minute.' }
      ] },
      { goal: 'Tag the result', say: 'Mark this commit with a tag so the checks can see a third step.', suggest: ['git tag done'], check: { tagExists: 'done' } }
    ],
    outro: 'That was the test incident. It exists only inside the browser checks.'
  });
  if (!content.capstone) {
    content.capstone = {
      sha: 'test001', title: 'A test project in two chapters', intro: 'A capstone used by the browser checks. Two short chapters share one repository, saved between visits.',
      setup: ['git init'],
      chapters: [
        { id: 'capstone-basics', track: 'basics', title: 'Start the record', minutes: 5, intro: 'Chapter one starts the repository and makes the first commit of the project.',
          steps: [
            { goal: 'Write a readme', say: 'Create the first file of the project with one line in it.', suggest: ['echo "# Project" > README.md'], check: { fileExists: 'README.md' } },
            { goal: 'Commit it', say: 'Stage the file and record the first commit of the project.', suggest: ['git add .', 'git commit -m "Start the project"'], check: { minCommits: { HEAD: 1 }, clean: true } }
          ], outro: 'The project has a first commit and a clean working tree.' },
        { id: 'capstone-intermediate', track: 'intermediate', title: 'Work on a branch', minutes: 5, intro: 'Chapter two continues in the same repository, on a branch of its own.',
          steps: [
            { goal: 'Branch off', say: 'Create a branch for an experiment and switch to it.', suggest: ['git switch -c exp'], check: { branch: 'exp' } },
            { goal: 'Commit on the branch', say: 'Add a config file and commit it on the experiment branch.', suggest: ['echo "lr: 0.1" > config.yaml', 'git add .', 'git commit -m "Add config"'], check: { minCommits: { exp: 2 } } }
          ], outro: 'The experiment lives on its own branch.' }
      ],
      outro: 'Both chapters are done. The repository was saved after every step.'
    };
  }
  return JSON.stringify(content);
}

(async () => {
  const browser = await chromium.launch();
  const body = withTestContent();
  async function open(ctxOpts, init) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route('**/data/content.json', route => route.fulfill({ contentType: 'application/json', body }));
    if (init) await page.addInitScript(init);
    page.errors = errors;
    return page;
  }
  // a fresh load each time, so a lab left in challenge mode does not carry over
  const go = async (page, hash, sel) => { await page.goto('about:blank'); await page.goto(BASE + '#' + hash); await page.waitForSelector(sel || 'main h1'); await page.waitForTimeout(250); };
  const run = async (page, cmd) => { await page.fill('#term-input', cmd); await page.press('#term-input', 'Enter'); await page.waitForTimeout(120); };
  const termText = page => page.locator('.term-out').textContent();
  const toldText = async page => (await page.locator('.lab-told').count()) ? (await page.locator('.lab-told').textContent()).replace(/\s+/g, ' ') : '';
  const nodes = page => page.locator('.lab-graphs .graph-live').first().locator('circle.g-node').count();
  const stepWhere = async page => (await page.locator('.lab-step .eyebrow').first().textContent()).trim();

  // ------------------------------------------------------------ desktop
  const page = await open({ viewport: { width: 1280, height: 860 } });
  await go(page, 'lab-branching', '.suggest .chip');
  check('a lab opens with its graph, its step and no narration yet', await nodes(page) >= 1 && /Step 1 of/.test(await stepWhere(page)) && !(await page.locator('.lab-told').isVisible()));
  check('Undo is off at the start', await page.locator('.term-tools button', { hasText: 'Undo' }).isDisabled());
  check('the tutor button is absent on plain hosting', !(await page.locator('.term-tools button', { hasText: 'Why did that happen' }).isVisible()));

  await run(page, 'git switch -c idea');
  check('a new branch is told in a sentence', /New branch `?idea/.test(await toldText(page)) && /HEAD is on/.test(await toldText(page)), await toldText(page));
  await run(page, 'echo hello > idea.txt');
  await run(page, 'git add idea.txt');
  check('staging is told when the graph did not change', /Staged for the next commit/.test(await toldText(page)), await toldText(page));
  const before = await nodes(page);
  await page.fill('#term-input', 'git commit -m "Try an idea"');
  await page.press('#term-input', 'Enter');
  await page.waitForTimeout(90);
  const moving = await page.evaluate(() => [...document.querySelectorAll('.graph-live g, .graph-live circle')].some(el => el.hasAttribute('transform') || el.hasAttribute('opacity')));
  await page.waitForTimeout(900);
  const settled = await page.evaluate(() => ![...document.querySelectorAll('.graph-live svg > g, .graph-live svg > circle')].some(el => el.hasAttribute('transform') || (el.hasAttribute('opacity') && !el.classList.contains('g-ghost'))));
  check('a commit plays on the graph and then settles', moving && settled && await nodes(page) === before + 1, `moving ${moving} settled ${settled} nodes ${before} -> ${await nodes(page)}`);
  check('the new commit is told with its message', /New commit .*Try an idea/.test(await toldText(page)), await toldText(page));
  check('the graph keeps its text alternative', /Commit graph with \d+ commits/.test(await page.locator('.graph-live svg').first().getAttribute('aria-label')));

  // undo
  const whereBefore = await stepWhere(page);
  await page.locator('.term-tools button', { hasText: 'Undo' }).click();
  await page.waitForTimeout(700);
  check('Undo takes the commit away again and says so', await nodes(page) === before && /undid: git commit/.test(await termText(page)) && /Undid/.test(await toldText(page)), `${await nodes(page)} nodes; told: ${await toldText(page)}`);
  check('the undone work is back in the staging area', /staged/.test(await page.locator('.files').textContent()));
  await run(page, 'git commit -m "Try an idea"');
  await page.waitForTimeout(700);

  // timeline
  await page.locator('.timeline summary').click();
  const entries = await page.locator('.timeline-list li').count();
  check('the timeline lists every action and marks where you are', entries >= 5 && /You are here/.test(await page.locator('.timeline-list li').last().textContent()), entries + ' entries');
  await page.locator('.timeline-list li').nth(1).locator('button').click();
  await page.waitForTimeout(700);
  check('going back on the timeline restores that moment', await page.locator('.timeline-list li').count() === 2 && /went back \d+ actions/.test(await termText(page)) && !/idea\.txt/.test(await page.locator('.files').textContent()), await page.locator('.files').textContent());
  check('the step goes back with the repository', await stepWhere(page) !== '' && /Step [12] of/.test(await stepWhere(page)), whereBefore + ' -> ' + await stepWhere(page));

  // a rebase is played commit by commit
  await go(page, 'lab-merge-strategies', '.suggest .chip');
  check('a graph with nothing abandoned has no key for dashed commits', await page.locator('.lab-graphs .graph-key').count() === 0);
  let sawReplay = false;
  for (let step = 0; step < 9 && !sawReplay; step++) {
    const n = await page.locator('.suggest .chip').count();
    for (let i = 0; i < n; i++) {
      const chips = page.locator('.suggest .chip');
      if (i >= await chips.count()) break;
      const text = await chips.nth(i).textContent();
      await chips.nth(i).click();
      if (/rebase/.test(text)) { await page.waitForTimeout(400); sawReplay = /Replays|moving to the new base/.test(await toldText(page)); }
      await page.waitForTimeout(150);
    }
    if (!n) break;
  }
  await page.waitForTimeout(3200);
  const rebaseTold = await toldText(page);
  check('a rebase is narrated one replayed commit at a time', sawReplay && /Replays “/.test(rebaseTold) && /new parent, new id/.test(rebaseTold), rebaseTold);
  check('and ends by saying what became unreachable', /no longer reachable|different line of history/.test(rebaseTold), rebaseTold);
  const keyText = await page.locator('.lab-graphs .graph-key').count() ? await page.locator('.lab-graphs .graph-key').first().textContent() : '';
  check('once commits are abandoned, the graph says what its dashed circles mean', await page.locator('.lab-graphs .g-ghost').count() > 0 && /^Dashed: a commit that no branch or tag leads to/.test(keyText), keyText);
  await page.screenshot({ path: SHOTS + '/r3-desktop-lab-rebase.png' });

  // decisions
  await go(page, 'lab-test-decide', '.suggest .chip');
  check('an incident says so in its header and its title', /Incident/.test(await page.locator('.lab-page .eyebrow').first().textContent()) && /Incident/.test(await page.title()));
  for (const i of [0, 1]) await page.locator('.suggest .chip').nth(i).click();
  await page.waitForSelector('.lab-step .choice');
  check('a decision step shows choices and no commands', await page.locator('.lab-step .choice').count() === 3 && await page.locator('.suggest .chip').count() === 0);
  await page.locator('.lab-step .choice').nth(0).click();
  check('a wrong choice explains itself and asks again', /Not this one/.test(await page.locator('.lab-step .why').textContent()) && /Step 2 of 3/.test(await stepWhere(page)));
  await page.locator('.lab-step .choice').nth(1).click();
  check('a workable choice says there is a stronger one', /That would work/.test(await page.locator('.lab-step .why').textContent()) && /Step 2 of 3/.test(await stepWhere(page)));
  await page.locator('.lab-step .choice').nth(2).click();
  await page.waitForTimeout(200);
  check('the best choice moves on and its reasoning stays on screen', /Step 3 of 3/.test(await stepWhere(page)) && /revoked key is worthless/.test(await page.locator('.lab-step .callout').textContent()));
  await page.locator('.term-tools button', { hasText: 'Undo' }).click();
  await page.waitForTimeout(300);
  check('a decision can be undone like anything else', /Step 2 of 3/.test(await stepWhere(page)) && await page.locator('.lab-step .choice').count() === 3, await stepWhere(page));
  await page.locator('.lab-step .choice').nth(2).click();
  await page.locator('.suggest .chip').first().click();
  await page.waitForTimeout(300);
  check('the lab with a decision can be finished', /Lab complete/.test(await stepWhere(page)));
  check('finishing is recorded', await page.evaluate(() => !!window.GG.store.progress().labs['lab-test-decide'] && window.GG.store.log().some(e => e.kind === 'lab' && e.id === 'lab-test-decide')));

  // challenge mode
  await go(page, 'lab-branching', '.suggest .chip');
  await page.locator('.lab-page button', { hasText: 'Challenge mode' }).click();
  await page.waitForTimeout(300);
  check('challenge mode hides the commands and the instructions', await page.locator('.suggest .chip').count() === 0 && await page.locator('.lab-page button', { hasText: 'Challenge mode' }).getAttribute('aria-pressed') === 'true');
  const stepTextBefore = await page.locator('.lab-step').textContent();
  await page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ }).click();
  check('the first hint is words, not commands', /Hint 1/.test(await page.locator('.lab-step').textContent()) && await page.locator('.suggest .chip').count() === 0 && /1 hint used/.test(await page.locator('.lab-step').textContent()), stepTextBefore.slice(0, 120));
  let clicks = 0;
  while (await page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ }).count() && clicks++ < 4) await page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ }).click();
  check('the last hint is the commands themselves', await page.locator('.suggest .chip').count() > 0);
  // finish the lab in challenge mode by running what each step suggests, revealing where needed
  let guard = 0;
  while (!/Lab complete/.test(await stepWhere(page)) && guard++ < 60) {
    if (await page.locator('.lab-step .choice').count()) { await page.locator('.lab-step .choice').last().click(); continue; }
    if (!(await page.locator('.suggest .chip').count())) {
      const more = page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ });
      if (await more.count()) { await more.click(); continue; }
      break;
    }
    const where = await stepWhere(page), n = await page.locator('.suggest .chip').count();
    for (let i = 0; i < n && where === await stepWhere(page); i++) { await page.locator('.suggest .chip').nth(i).click(); await page.waitForTimeout(80); }
  }
  check('a lab can be finished in challenge mode', /Lab complete/.test(await stepWhere(page)) && /Challenge/.test(await page.locator('.lab-step').textContent()), await stepWhere(page));
  check('the challenge is recorded with its hints', await page.evaluate(() => { const c = window.GG.store.challenge('lab-branching'); return !!c && c.hints > 0; }));
  await go(page, 'lab', 'main h1');
  check('the lab list shows the challenge badge and an Incidents section', /Challenge, \d+ hints?/.test(await page.locator('main').textContent()) && /Incidents/.test(await page.locator('main').textContent()));

  // the target picture
  await go(page, 'lab-merge-strategies', '.suggest .chip');
  await page.locator('.lab-page button', { hasText: 'Challenge mode' }).click();
  await page.waitForTimeout(300);
  let sawTarget = false, sawNoShape = false;
  for (let g = 0; g < 40 && !(sawTarget && sawNoShape) && !/Lab complete/.test(await stepWhere(page)); g++) {
    sawTarget = sawTarget || await page.locator('.lab-target figure.graph').count() > 0;
    sawNoShape = sawNoShape || /does not change the shape/.test(await page.locator('.lab-step').textContent());
    while (await page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ }).count()) await page.locator('.lab-step button', { hasText: /Give me a hint|Show me how/ }).click();
    const where = await stepWhere(page), n = await page.locator('.suggest .chip').count();
    for (let i = 0; i < n && where === await stepWhere(page); i++) { await page.locator('.suggest .chip').nth(i).click(); await page.waitForTimeout(60); }
    if (!n) break;
  }
  check('challenge mode shows the picture to aim for on steps that change the graph', sawTarget);
  check('and says so when a step does not change it', sawNoShape);
  await go(page, 'lab-merge-strategies', '.suggest .chip');
  await page.locator('.lab-page button', { hasText: 'Challenge mode' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: SHOTS + '/r3-desktop-lab-challenge.png' });
  check('the target picture hides commit ids, which will differ from yours', await page.locator('.lab-target text.g-id').count() === 0);

  // keyboard focus never falls off the page when the control that had it is redrawn
  await go(page, 'lab-test-decide', '.suggest .chip');
  const focusIs = (sel) => page.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel);
  await page.locator('.suggest .chip').nth(0).focus();
  await page.keyboard.press('Enter');
  check('a command that does not finish the step leaves focus on its button', await focusIs('.suggest .chip'));
  await page.locator('.suggest .chip').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.lab-step .choice');
  check('when a tapped command finishes the step, focus moves to the new step', await focusIs('.lab-step h2'));
  await page.locator('.lab-step .choice').nth(2).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('after the best answer, focus moves to the next step', await focusIs('.lab-step h2') && /Tag the result/.test(await page.evaluate(() => document.activeElement.textContent)));
  await page.locator('.timeline summary').click();
  await page.locator('.timeline-list li').nth(0).locator('button').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('after going back on the timeline, focus stays on the timeline', await focusIs('.timeline summary'));
  await go(page, 'lab-branching', '.suggest .chip');
  await page.locator('.lab-page button', { hasText: 'Challenge mode' }).click();
  await page.waitForTimeout(200);
  await page.locator('.lab-step .hint-more').focus();
  await page.keyboard.press('Enter');
  check('asking for a hint keeps focus on the hint button, one press from the next', await focusIs('.lab-step .hint-more'));

  // structure
  await go(page, 'lab-branching', '.suggest .chip');
  await run(page, 'git log --oneline');
  check('structure audit: lab', (await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('main button, main a[href]').forEach(el => { if (!(el.getAttribute('aria-label') || el.textContent || '').trim()) bad.push('unnamed control'); });
    document.querySelectorAll('main input, main select, main textarea').forEach(el => { if (!(el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label'))) bad.push('unlabelled ' + el.id); });
    let lastLevel = 0;
    document.querySelectorAll('main h1, main h2, main h3').forEach(hd => { const lv = +hd.tagName[1]; if (lastLevel && lv > lastLevel + 1) bad.push('heading jump to ' + hd.tagName + ' ' + hd.textContent.slice(0, 30)); lastLevel = lv; });
    document.querySelectorAll('main button, main summary').forEach(el => { const r = el.getBoundingClientRect(); if (r.width && (r.width < 24 || r.height < 24)) bad.push('small target: ' + (el.textContent || '').trim().slice(0, 20) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
    return bad;
  })).join('; ') === '', await page.evaluate(() => 'see audit'));
  check('no console errors on desktop', page.errors.length === 0, page.errors.join(' | '));

  // ------------------------------------------------------------ the tutor, with a stand-in host
  const hosted = await open({ viewport: { width: 1280, height: 860 } }, () => {
    window.__asked = [];
    window.claude = { use: (name) => Promise.resolve(name === 'sample' ? Object.assign(async (input, opts) => {
      window.__asked.push({ input, opts: { model: opts.model, effort: opts.effort, modelTier: opts.modelTier } });
      opts.onText({ text: 'The push was rejected', delta: 'The push was rejected' });
      await new Promise(r => setTimeout(r, 60));
      const text = 'The push was rejected because `origin/main` has a commit you do not have.\n\n- Run `git pull`\n- Then `git push` again';
      opts.onText({ text, delta: text.slice(21) });
      return { text, truncated: false, modelTierApplied: 'complex', modelApplied: opts.model };
    }, { limits: async () => ({ maxPromptBytes: 262144 }) }) : null) };
  });
  await go(hosted, 'lab-remote-sync', '.suggest .chip');
  await hosted.waitForTimeout(300);
  const why = hosted.locator('.term-tools button', { hasText: 'Why did that happen' });
  check('with a host that offers the tutor, the button appears, off until a command has run', await why.isVisible() && await why.isDisabled());
  await run(hosted, 'git status');
  await why.click();
  await hosted.waitForSelector('.explain li');
  const asked = await hosted.evaluate(() => window.__asked[0]);
  check('the tutor is asked for Fable 5.2 at high effort, falling back to the complex tier', asked.opts.model === 'claude-fable-5-2' && asked.opts.effort === 'high' && asked.opts.modelTier === 'complex', JSON.stringify(asked.opts));
  check('the question carries the command, its output and the real repository state', /Command: git status/.test(asked.input) && /On branch main/.test(asked.input) && /git log --oneline --all/.test(asked.input) && /Goal of the current step/.test(asked.input), asked.input.slice(-600));
  check('the answer is shown as paragraphs and a list, with code marked', await hosted.locator('.explain li').count() === 2 && await hosted.locator('.explain code').count() >= 3 && /Answered by Fable 5\.2/.test(await hosted.locator('.explain').textContent()), await hosted.locator('.explain').textContent());
  check('no console errors with the tutor', hosted.errors.length === 0, hosted.errors.join(' | '));

  // ------------------------------------------------------------ reduced motion
  const calm = await open({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  await go(calm, 'lab-branching', '.suggest .chip');
  await calm.fill('#term-input', 'git commit --allow-empty -m "No motion"');
  await calm.press('#term-input', 'Enter');
  await calm.waitForTimeout(40);
  check('with reduced motion nothing moves: the graph simply changes', await calm.evaluate(() => ![...document.querySelectorAll('.graph-live svg > g, .graph-live svg > circle, .graph-live path')].some(el => el.hasAttribute('transform'))));

  // ------------------------------------------------------------ phone
  const phone = await open({ ...devices['iPhone 15'] });
  await go(phone, 'lab-branching', '.suggest .chip');
  await phone.locator('.suggest .chip').first().tap();
  await phone.waitForTimeout(700);
  await phone.locator('.timeline summary').tap();
  check('phone: the lab fits the screen with the new tools open', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  const small = await phone.evaluate(() => [...document.querySelectorAll('main button, main summary, main a.btn')].filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.width < 24 || r.height < 24); }).map(el => (el.textContent || '').trim().slice(0, 18)));
  check('phone: every lab control is at least 24px', small.length === 0, small.join(', '));
  await phone.locator('.term-tools button', { hasText: 'Undo' }).tap();
  await phone.waitForTimeout(300);
  check('phone: Undo works by touch', /undid:/.test(await phone.locator('.term-out').textContent()));
  await phone.screenshot({ path: SHOTS + '/r3-phone-lab.png', fullPage: true });
  check('phone: no page errors', phone.errors.length === 0, phone.errors.join(' | '));

  console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
