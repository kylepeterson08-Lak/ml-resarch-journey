// The guide's core flows: reading a lesson, every guided lab, drills, flashcards, search, settings, the hosted extras and the single-file build.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail || '' });

const AUDIT = () => {
  const bad = [];
  const name = el => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim();
  document.querySelectorAll('button, a[href]').forEach(el => { if (!name(el)) bad.push('unnamed: ' + el.outerHTML.slice(0, 90)); });
  document.querySelectorAll('input, select, textarea').forEach(el => {
    const labelled = el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label');
    if (!labelled) bad.push('unlabelled: ' + el.outerHTML.slice(0, 90));
  });
  const ids = {};
  document.querySelectorAll('[id]').forEach(el => { ids[el.id] = (ids[el.id] || 0) + 1; });
  Object.keys(ids).forEach(k => { if (ids[k] > 1) bad.push('duplicate id: ' + k); });
  let last = 0;
  document.querySelectorAll('main h1, main h2, main h3, main h4').forEach(hd => {
    if (hd.offsetParent === null) return;
    const lv = +hd.tagName[1];
    if (last && lv > last + 1) bad.push('heading jumps h' + last + ' to h' + lv + ': ' + hd.textContent.slice(0, 40));
    last = lv;
  });
  if (document.querySelectorAll('main h1').length !== 1) bad.push('expected one h1, found ' + document.querySelectorAll('main h1').length);
  return bad;
};

const SMALL_TARGETS = () => {
  const out = [];
  document.querySelectorAll('a[href], button, input, select, textarea, summary').forEach(el => {
    if (el.closest('svg')) return; // svg stations carry their own hit circle
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.offsetParent === null) return;
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
    if (inline) return; // links inside sentences are exempt under WCAG 2.5.8
    if (r.width < 24 || r.height < 24) out.push(el.tagName + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + (el.className || '') + ' "' + (el.textContent || '').trim().slice(0, 24) + '"');
  });
  return out;
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  const go = async (route, sel) => { await page.goto(BASE + '#' + route); await page.waitForSelector(sel); };

  await go('home', '.map');
  check('fresh home offers the placement check', await page.locator('a.btn.primary', { hasText: 'Find your starting point' }).count() === 1);
  await page.screenshot({ path: SHOTS + '/v2-desktop-home.png' });

  // ---- every guided lab, start to finish, through the interface
  const runLab = async (id) => {
    await go(id, '.lab-step');
    for (let guard = 0; guard < 60; guard++) {
      if (await page.locator('.lab-step h2', { hasText: 'You finished the lab' }).count()) return true;
      const title = await page.locator('.lab-step h2').textContent();
      const choices = await page.locator('.lab-step .choice').count();
      for (let c = 0; c < choices; c++) {
        // a decision: the wrong answers explain themselves and stay, the best one moves on
        if ((await page.locator('.lab-step h2').textContent()) !== title) break;
        await page.locator('.lab-step .choice').nth(c).click();
      }
      if (choices) continue;
      const n = await page.locator('.suggest .chip').count();
      for (let i = 0; i < n; i++) {
        if ((await page.locator('.lab-step h2').textContent()) !== title) break;
        await page.locator('.suggest .chip').nth(i).click();
      }
      if ((await page.locator('.lab-step h2').textContent()) === title && await page.locator('.plan').isVisible()) {
        const fill = page.locator('.plan button', { hasText: 'Fill in the suggested plan' });
        if (await fill.count()) await fill.click();
        await page.locator('.plan button', { hasText: 'Start rebase' }).click();
      }
    }
    return false;
  };
  const guided = JSON.parse(require('fs').readFileSync(DIST + '/data/content.json', 'utf8')).labs.filter(l => !l.free).map(l => l.id);
  for (const id of guided) {
    if (id === 'lab-merge-conflict') continue;
    check('lab completes in the browser: ' + id, await runLab(id));
  }
  check('lab completes through its suggested commands', await runLab('lab-merge-conflict'));
  check('lab graph drew the merge', await page.locator('.lab-graphs svg circle.g-node').count() >= 4);
  await page.fill('#term-input', 'git log --oneline');
  await page.press('#term-input', 'Enter');
  check('a typed command prints output', (await page.locator('.term-out').textContent()).includes("Merge branch 'main' into tune-lr"));
  await page.locator('.file-row').first().click();
  await page.fill('.editor textarea', 'model: resnet50\n');
  await page.locator('.editor button', { hasText: 'Save file' }).click();
  check('editing a file marks it modified', await page.locator('.file-row .badge.modified').count() === 1);
  await page.screenshot({ path: SHOTS + '/v2-desktop-lab-done.png', fullPage: true });

  // ---- remote lab shows two graphs
  await go('lab-remote-sync', '.lab-step');
  check('remote lab shows a GitHub-side graph', await page.locator('.lab-graphs figure').count() === 2);

  // ---- lesson
  await go('intermediate-merge-conflicts', '.lesson');
  const vis = sel => page.locator(sel).first().isVisible();
  check('Learn mode shows the body sections', await vis('[data-part="section"]'));
  await page.locator('.lesson-tools .seg button', { hasText: 'Skim' }).click();
  check('Skim hides the body and keeps the core idea', !(await vis('[data-part="section"]')) && await vis('[data-part="lens"]'));
  await page.locator('.lesson-tools .seg button', { hasText: 'Do' }).click();
  check('Do shows steps and mission, hides the quiz', await vis('[data-part="howto"]') && await vis('[data-part="mission"]') && !(await vis('[data-part="quiz"]')));
  await page.locator('.lesson-tools .seg button', { hasText: 'Test' }).click();
  check('Test shows the quiz, hides the steps', await vis('[data-part="quiz"]') && !(await vis('[data-part="howto"]')));
  await page.locator('.lesson-tools .seg button', { hasText: 'Learn' }).click();
  const lensBefore = await page.locator('.lens-text').textContent();
  await page.locator('[data-part="lens"] .seg button', { hasText: 'Legal & tax' }).click();
  const lensAfter = await page.locator('.lens-text').textContent();
  check('switching lens changes the explanation', lensBefore !== lensAfter && /redline/i.test(lensAfter));
  // pin the lens on the home page so it is a saved choice, then come back
  await go('home', '.map');
  await page.locator('.ways .way', { hasText: 'Explain ideas as' }).locator('button', { hasText: 'Legal & tax' }).click();
  await go('intermediate-merge-conflicts', '.lesson');
  await page.locator('.lesson-tools .seg button', { hasText: 'Learn' }).click();
  await page.locator('[data-part="howto"] .seg button', { hasText: 'Phone' }).click();
  check('switching tool shows phone steps', /phone|mobile/i.test(await page.locator('[data-part="howto"] .steps').first().textContent()));
  const q1 = page.locator('[data-part="quiz"] fieldset').first();
  await q1.locator('.choice').nth(1).click();
  check('a right quiz answer is confirmed with the reason', /Correct/.test(await q1.locator('.why').textContent()));
  const q2 = page.locator('[data-part="quiz"] fieldset').nth(1);
  await q2.locator('.choice').nth(3).click();
  check('a wrong quiz answer invites a retry', /Not quite/.test(await q2.locator('.why').textContent()));
  await page.locator('[data-part="mission"] input[type=checkbox]').first().check();
  await page.locator('.lesson-nav button', { hasText: 'Mark lesson complete' }).click();
  const count = () => page.locator('.rail a[data-nav="track-intermediate"] .count').textContent();
  check('completing a lesson updates the track count', (await count()) === '1/9', await count());
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('.lesson');
  check('a finished lesson reopens in Skim, and says why', (await page.locator('.lesson').getAttribute('data-mode')) === 'skim' && /finished this lesson/.test(await page.locator('.mode-hint').textContent()));
  await page.locator('.lesson-tools .seg button', { hasText: 'Learn' }).click();
  check('progress and preferences survive a reload',
    (await count()) === '1/9' &&
    await page.locator('[data-part="mission"] input[type=checkbox]').first().isChecked() &&
    /Legal/.test(await page.locator('[data-part="lens"] .seg button[aria-pressed="true"]').textContent()));
  check('code blocks are colored', await page.locator('figure.code .tok-mark').count() > 0);
  check('lesson graph rendered', await page.locator('[data-part="section"] figure.graph svg').count() >= 1);

  // ---- display settings
  await page.click('#btn-display');
  await page.waitForSelector('dialog#prefs[open]');
  await page.locator('#prefs .seg button', { hasText: 'Dark' }).click();
  await page.locator('#prefs .seg button', { hasText: 'Extra large' }).click();
  await page.locator('#prefs .seg button', { hasText: 'Roomy' }).click();
  let a = await page.evaluate(() => Object.assign({}, document.documentElement.dataset));
  check('display settings apply to the page', a.theme === 'dark' && a.size === 'xl' && a.spacing === 'relaxed', JSON.stringify(a));
  await page.locator('#prefs button[aria-label="Close"]').click();
  await page.screenshot({ path: SHOTS + '/v2-dark-xl-lesson.png' });
  check('no sideways scroll at extra-large text', await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  await page.click('#btn-display');
  await page.locator('#prefs .seg button', { hasText: 'Medium' }).click();
  await page.locator('#prefs fieldset', { hasText: 'Spacing' }).locator('button', { hasText: 'Standard' }).click();
  await page.locator('#prefs .seg button', { hasText: 'Match device' }).first().click();
  await page.locator('#prefs button[aria-label="Close"]').click();
  a = await page.evaluate(() => Object.assign({}, document.documentElement.dataset));
  check('display settings can be put back', !a.theme && !a.size && !a.spacing, JSON.stringify(a));

  // ---- search
  await page.keyboard.press('/');
  await page.waitForSelector('dialog#search[open]');
  await page.fill('#search-q', 'rebase');
  const hits = await page.locator('.search-results a').count();
  check('search finds results', hits > 3, hits + ' hits');
  await page.locator('.search-results a').first().click();
  check('choosing a result closes search and navigates', (await page.locator('dialog#search').count()) === 0);

  // ---- flashcards, drill, placement, cheat sheet, glossary, progress
  await go('cards', '.flashcard');
  await page.locator('.flashcard button', { hasText: 'Show the answer' }).click();
  await page.locator('.flashcard button', { hasText: 'I knew it' }).click();
  check('a flashcard advances after grading', /Card 2 of/.test(await page.locator('.flashcard').textContent()));

  await go('drill-leaked-secret', 'fieldset.q');
  for (let i = 0; i < 8; i++) {
    if (await page.locator('h2', { hasText: 'best choices' }).count()) break;
    await page.locator('fieldset.q .choice').first().click();
    await page.locator('button', { hasText: /Next decision|See the debrief/ }).click();
  }
  check('a drill reaches its debrief', await page.locator('h2', { hasText: 'best choices' }).count() === 1);

  await go('placement', 'form');
  const answers = [0, 2, 1, 3, 0, 2, 2, 1];
  for (let i = 0; i < answers.length; i++) await page.check('#pq' + i + '-' + answers[i]);
  await page.locator('button', { hasText: 'Show my starting point' }).click();
  check('placement suggests Expert when every answer is right', await page.locator('h2', { hasText: 'Start with Expert' }).count() === 1);

  await go('cheatsheet', '.cmd-list');
  const total = await page.locator('.cmd-list li').count();
  await page.fill('#cs-q', 'stash');
  const filtered = await page.locator('.cmd-list li').count();
  check('the cheat sheet filters', filtered > 0 && filtered < total, filtered + ' of ' + total);

  await go('glossary', 'dl.terms');
  await page.fill('#gl-q', 'merge base');
  check('the glossary filters', await page.locator('dl.terms dt').count() >= 1);

  await go('progress', '#exp');
  check('progress exports as text', (await page.inputValue('#exp')).includes('github-inside-out'));

  // ---- keyboard entry point
  await go('home', '.map');
  await page.reload();
  await page.waitForSelector('.map');
  await page.keyboard.press('Tab');
  check('the first tab stop is the skip link', await page.evaluate(() => document.activeElement.className === 'skip'));
  await page.keyboard.press('Enter');
  check('the skip link moves focus to the content', await page.evaluate(() => document.activeElement.id === 'main'));
  await page.reload();
  await page.waitForSelector('.map');
  check('a reload on #main still draws the home page', await page.locator('.map').count() === 1);

  // ---- structure audit on the main page types
  for (const [route, sel] of [['home', '.map'], ['track-basics', '.stations'], ['basics-commits', '.lesson'], ['expert-law-tax-access', '.lesson'], ['lab-first-commit', '.lab-step'], ['cards', '.flashcard'], ['cheatsheet', '.cmd-list'], ['progress', '#exp'], ['placement', 'form'], ['about', 'table'], ['drills', '.grid'], ['glossary', 'dl.terms']]) {
    await go(route, sel);
    const bad = await page.evaluate(AUDIT);
    check('structure audit: ' + route, bad.length === 0, bad.slice(0, 5).join(' | '));
  }
  check('no console errors on desktop', errors.length === 0, errors.slice(0, 3).join(' | '));

  // ---- offline single file, straight from disk
  const off = await ctx.newPage();
  const offErrors = [];
  off.on('pageerror', e => offErrors.push(e.message));
  await off.goto('file://' + DIST + '/offline.html');
  let offlineOk = true;
  try { await off.waitForSelector('.map', { timeout: 8000 }); } catch (e) { offlineOk = false; }
  check('the offline single file works from disk', offlineOk && offErrors.length === 0, offErrors.join(' | '));
  await off.close();
  await ctx.close();

  // ---- focus mode never strands the reader
  {
    const fctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const fp = await fctx.newPage();
    await fp.goto(BASE + '#basics-commits');
    await fp.waitForSelector('.lesson');
    await fp.locator('.lesson-tools button', { hasText: 'Focus' }).click();
    check('focus mode hides the rail inside a lesson', (await fp.evaluate(() => document.documentElement.dataset.focus)) === 'on' && !(await fp.locator('.rail').isVisible()));
    await fp.locator('.brand').click();
    await fp.waitForSelector('.map');
    check('focus mode switches off outside lessons', !(await fp.evaluate(() => document.documentElement.dataset.focus)) && await fp.locator('.rail').isVisible());
    await fp.goto(BASE + '#basics-branches');
    await fp.waitForSelector('.lesson');
    check('focus mode returns on the next lesson', (await fp.evaluate(() => document.documentElement.dataset.focus)) === 'on');
    await fctx.close();
  }

  // ---- hosted extras, with a stand-in for the host's capabilities
  {
    const hctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await hctx.addInitScript(() => {
      const calls = (window.__calls = { speak: [], set: [], ask: [], path: null });
      const stored = { v: 1, progress: { lessons: { 'basics-commits': { done: 5, seen: 5, quiz: {}, mission: {} } }, cards: [{ id: 't:commit', box: 2, due: 1, seen: 9 }], drills: {}, labs: {}, placement: null, t: 5 } };
      const caps = {
        tts: { speak: (lines, opts) => { calls.speak.push({ lines, opts }); return new Promise(() => {}); }, stop() { calls.stopped = true; }, onState() {} },
        sample: (input, opts) => { calls.ask.push(input); opts.onText({ text: 'Rebase when', delta: '' }); return Promise.resolve({ text: 'Rebase when the branch is **yours**.\n\n- point one\n- point two', truncated: false }); },
        user: { id: () => Promise.resolve('u_test') },
        db: { doc: (path) => { calls.path = path; return { get: () => Promise.resolve({ exists: true, data: () => stored }), set: (body) => { calls.set.push(JSON.parse(JSON.stringify(body))); return Promise.resolve(); } }; } }
      };
      window.claude = { use: (name) => Promise.resolve(caps[name] || null) };
    });
    const hp = await hctx.newPage();
    const herrors = [];
    hp.on('pageerror', e => herrors.push(e.message));
    await hp.goto(BASE + '#home');
    await hp.waitForSelector('.map');
    await hp.waitForFunction(() => document.querySelector('.rail a[data-nav="track-basics"] .count').textContent === '1/8', null, { timeout: 5000 }).catch(() => {});
    check('hosted: progress from the account merges in on load', (await hp.locator('.rail a[data-nav="track-basics"] .count').textContent()) === '1/8');
    check('hosted: the private per-person path is used', (await hp.evaluate(() => window.__calls.path)) === 'data/users/u_test/progress');
    check('hosted: the map shows the synced lesson as finished', await hp.locator('.map a.m-done').count() === 1);

    await hp.goto(BASE + '#intermediate-merge-strategies');
    await hp.waitForSelector('.lesson');
    await hp.locator('.lesson-tools button', { hasText: 'Listen' }).click();
    const spoke = await hp.evaluate(() => window.__calls.speak[0]);
    check('hosted: Listen hands the lesson to the host voice as lines', spoke && Array.isArray(spoke.lines) && spoke.lines.length > 5 && typeof spoke.lines[0].text === 'string' && spoke.lines.every(l => l.text.length <= 2000));
    check('hosted: the Listen button turns into Stop', /Stop/.test(await hp.locator('.lesson-tools button', { hasText: /Listen|Stop/ }).textContent()));
    await hp.locator('.lesson-tools button', { hasText: 'Stop' }).click();
    check('hosted: Stop reaches the host voice', await hp.evaluate(() => window.__calls.stopped === true));

    const ask = hp.locator('[data-part="ask"]');
    check('hosted: the tutor section appears', await ask.isVisible());
    await ask.locator('textarea').fill('When would I rebase instead?');
    await ask.locator('button', { hasText: 'Ask' }).click();
    await hp.waitForSelector('.ask-answer li');
    check('hosted: the tutor answer renders as text and a list', (await ask.locator('.ask-answer li').count()) === 2 && (await ask.locator('.ask-answer strong').textContent()) === 'yours');
    const prompt = await hp.evaluate(() => window.__calls.ask[0]);
    check('hosted: the tutor is given the lesson as context', /--- LESSON ---/.test(prompt) && /squash/i.test(prompt) && /When would I rebase instead\?/.test(prompt));

    await hp.locator('.lesson-nav button', { hasText: 'Mark lesson complete' }).click();
    await hp.waitForFunction(() => window.__calls.set.some(b => (b.progress.lessons['intermediate-merge-strategies'] || {}).done), null, { timeout: 9000 }).catch(() => {});
    const saved = await hp.evaluate(() => window.__calls.set[window.__calls.set.length - 1]);
    const plain = k => /^[A-Za-z0-9_-]+$/.test(k);
    check('hosted: a change is written back to the account', !!saved && saved.v === 1 && !!saved.progress.lessons['intermediate-merge-strategies'].done);
    check('hosted: stored field names are plain and cards are rows', !!saved && Array.isArray(saved.progress.cards) && saved.progress.cards.some(c => c.id === 't:commit') && Object.keys(saved.progress).every(plain) && Object.keys(saved.progress.lessons).every(plain));
    await hp.goto(BASE + '#progress');
    await hp.waitForSelector('#exp');
    check('hosted: the progress page says it is synced', /with your account/.test(await hp.locator('[data-needs="sync"]').textContent()));
    check('hosted: no page errors', herrors.length === 0, herrors.join(' | '));
    await hctx.close();
  }

  // ---- phone
  const pctx = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await pctx.newPage();
  const perrors = [];
  phone.on('pageerror', e => perrors.push(e.message));
  await phone.goto(BASE + '#home');
  await phone.waitForSelector('.map');
  await phone.screenshot({ path: SHOTS + '/v2-phone-home.png' });
  await phone.locator('.tabbar button', { hasText: 'More' }).tap();
  await phone.waitForSelector('dialog#more[open]');
  await phone.screenshot({ path: SHOTS + '/v2-phone-more.png' });
  await phone.locator('#more a', { hasText: 'Glossary' }).tap();
  await phone.waitForSelector('dl.terms');
  check('phone: the More menu navigates', (await phone.evaluate(() => location.hash)) === '#glossary');
  check('phone: glossary no longer scrolls sideways', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  for (const [route, sel] of [['home', '.map'], ['intermediate-merge-conflicts', '.lesson'], ['lab-merge-conflict', '.lab-step'], ['cheatsheet', '.cmd-list'], ['track-basics', '.stations']]) {
    await phone.goto(BASE + '#' + route);
    await phone.waitForSelector(sel);
    const small = await phone.evaluate(SMALL_TARGETS);
    check('phone: touch targets at least 24px on ' + route, small.length === 0, small.slice(0, 6).join(' | '));
  }
  await phone.goto(BASE + '#lab-branching');
  await phone.waitForSelector('.suggest .chip');
  await phone.locator('.suggest .chip').first().tap();
  check('phone: tapping a suggested command runs it', /\* main/.test(await phone.locator('.term-out').textContent()));
  await phone.screenshot({ path: SHOTS + '/v2-phone-lab.png' });

  // A new page starts at its top at once: no glide through a page nobody has read yet.
  await phone.goto(BASE + '#' + await phone.evaluate(() => window.GG.app.order[0]));
  await phone.waitForSelector('.lesson-nav .spread a.btn');
  const onward = phone.locator('.lesson-nav .spread a.btn').last();
  await onward.scrollIntoViewIfNeeded();
  await phone.waitForTimeout(700);
  const deep = await phone.evaluate(() => Math.round(window.scrollY));
  const leaving = await phone.locator('.lesson h1').textContent();
  await onward.tap();
  await phone.waitForFunction(t => { const h1 = document.querySelector('.lesson h1'); return h1 && h1.textContent !== t; }, leaving);
  const landed = await phone.evaluate(() => Math.round(window.scrollY));
  check('phone: the next page starts at its top at once', deep > 1000 && landed === 0, 'left from ' + deep + ', landed at ' + landed);
  check('no page errors on phone', perrors.length === 0, perrors.join(' | '));
  await pctx.close();
  await browser.close();

  const failed = results.filter(r => !r.ok);
  results.forEach(r => console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.ok || !r.detail ? '' : '\n        ' + r.detail)));
  console.log('\n' + (results.length - failed.length) + ' of ' + results.length + ' checks passed');
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
