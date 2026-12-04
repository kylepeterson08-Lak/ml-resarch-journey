// The capstone page, driven with a two-chapter stand-in project: saving, resuming, starting at a chapter, starting over.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '\n        ' + String(detail).slice(0, 400) : '')); };

function standIn(sha) {
  const content = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8'));
  content.capstone = {
    sha, title: 'A test project in two chapters', intro: 'A capstone used by the browser checks. Two short chapters share one repository, saved between visits.',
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
          { goal: 'Choose what to record', say: 'Which of these belongs in the commit message of an experiment?', decide: [
            { text: 'What changed and why', verdict: 'best', feedback: 'The diff shows what changed. Only the message can say why, and why is what you will want in six months.' },
            { text: 'The date and your name', verdict: 'bad', feedback: 'Git records the author and the date for every commit already.' }
          ] },
          { goal: 'Commit on the branch', say: 'Add a config file and commit it on the experiment branch.', suggest: ['echo "lr: 0.1" > config.yaml', 'git add .', 'git commit -m "Add config"'], check: { minCommits: { exp: 2 } } }
        ], outro: 'The experiment lives on its own branch.' }
    ],
    outro: 'Both chapters are done. The repository was saved after every step.'
  };
  return JSON.stringify(content);
}

(async () => {
  const browser = await chromium.launch();
  let body = standIn('test001');
  async function open(ctxOpts) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
    await page.route('**/data/content.json', route => route.fulfill({ contentType: 'application/json', body }));
    return page;
  }
  const go = async (page, hash, sel) => { await page.goto('about:blank'); await page.goto(BASE + '#' + hash); await page.waitForSelector(sel || 'main h1'); await page.waitForTimeout(250); };
  const where = async page => (await page.locator('.lab-step .eyebrow').first().textContent()).trim();
  const chapters = async page => (await page.locator('.chapters li').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim());
  const tapAll = async page => { const n = await page.locator('.suggest .chip').count(); const w = await where(page); for (let i = 0; i < n && w === await where(page); i++) { await page.locator('.suggest .chip').nth(i).click(); await page.waitForTimeout(100); } };

  const page = await open({ viewport: { width: 1280, height: 860 } });
  await go(page, 'capstone', '.chapters li');
  check('the capstone opens on chapter one with both chapters listed', (await chapters(page)).length === 2 && /You are here/.test((await chapters(page))[0]) && /Chapter 1 of 2, step 1 of 2/i.test(await where(page)), JSON.stringify(await chapters(page)) + ' | ' + await where(page));
  check('a chapter opens with its introduction', /Chapter one starts the repository/.test(await page.locator('.lab-step').textContent()));
  check('the header counts chapters and minutes', /2 chapters/i.test(await page.locator('.capstone .eyebrow').first().textContent()) && /about 10 min/i.test(await page.locator('.capstone .eyebrow').first().textContent()));
  await tapAll(page);
  check('the first step moves on inside the chapter', /Chapter 1 of 2, step 2 of 2/i.test(await where(page)), await where(page));
  await tapAll(page);
  await page.waitForTimeout(300);
  const stepText = await page.locator('.lab-step').textContent();
  check('finishing a chapter says so, with its closing words and the next introduction', /Chapter complete/i.test(stepText) && /clean working tree/.test(stepText) && /Chapter two continues/.test(stepText) && /Chapter 2 of 2, step 1 of 3/i.test(await where(page)), stepText.slice(0, 300));
  check('the chapter is marked done and the next one is where you are', /Done/.test((await chapters(page))[0]) && /You are here/.test((await chapters(page))[1]), JSON.stringify(await chapters(page)));
  check('the finished chapter is in the learning record', await page.evaluate(() => !!window.GG.store.progress().capstone['capstone-basics'] && window.GG.store.log().some(e => e.kind === 'capstone' && e.id === 'capstone-basics' && e.min === 5)));
  await tapAll(page);
  check('the project is saved on the device after each step', await page.evaluate(() => { const s = window.GG.store.capstoneState(); return !!s && s.v === 'test001' && s.state.stepIndex === 3 && /"exp"/.test(s.state.sim); }));

  // come back later
  await go(page, 'capstone', '.chapters li');
  check('reopening the page picks up at the same step, in the same repository', /Chapter 2 of 2, step 2 of 3/i.test(await where(page)) && /picked up where you left off/.test(await page.locator('.term-out').textContent()) && await page.locator('.graph-live circle.g-node').count() === 1 && /\(exp\)/.test(await page.locator('.term-prompt').textContent()), await where(page) + ' | ' + await page.locator('.term-prompt').textContent());
  await page.locator('.lab-step .choice').nth(0).click();
  await page.waitForTimeout(200);
  await tapAll(page);
  await page.waitForTimeout(400);
  check('the last step finishes the project', /Project complete/i.test(await where(page)) && /Both chapters are done/.test(await page.locator('.lab-step').textContent()) && /See your learning record/.test(await page.locator('.lab-step').textContent()), await where(page));
  check('both chapters are marked done', (await chapters(page)).every(t => /Done/.test(t)), JSON.stringify(await chapters(page)));
  await page.screenshot({ path: SHOTS + '/r3-desktop-capstone.png' });

  // start at a chapter
  await page.locator('.chapters li').nth(1).locator('button').click();
  await page.waitForTimeout(400);
  check('"Start here" opens a chapter with the earlier work already in the repository', /Chapter 2 of 2, step 1 of 3/i.test(await where(page)) && /README\.md/.test(await page.locator('.files').textContent()) && await page.locator('.graph-live circle.g-node').count() === 1, await where(page) + ' | ' + await page.locator('.files').textContent());
  await page.locator('.chapters li').nth(0).locator('button').click();
  await page.waitForTimeout(400);
  check('and going back to chapter one empties it again', /Chapter 1 of 2, step 1 of 2/i.test(await where(page)) && /working tree is empty/.test(await page.locator('.files').textContent()));

  // start over, with a confirmation
  await tapAll(page);
  await page.locator('.capstone button', { hasText: 'Start over' }).click();
  check('starting over asks first', /Clear the project/.test(await page.locator('.capstone header').textContent()) && /step 2 of 2/i.test(await where(page)));
  await page.locator('.capstone button', { hasText: 'Keep it' }).click();
  check('"Keep it" changes nothing', /step 2 of 2/i.test(await where(page)));
  await page.locator('.capstone button', { hasText: 'Start over' }).click();
  await page.locator('.capstone button', { hasText: 'Yes, start over' }).click();
  await page.waitForTimeout(300);
  check('"Yes, start over" returns to the first step, and what was finished stays finished', /step 1 of 2/i.test(await where(page)) && (await chapters(page)).every(t => /Done/.test(t)));

  // content changed since the save
  await tapAll(page);
  await page.waitForTimeout(200);
  body = standIn('test002');
  await go(page, 'capstone', '.chapters li');
  await page.waitForTimeout(500);
  check('a project saved under older content starts again and says why', /step 1 of 2/i.test(await where(page)) && /was updated since your last visit/.test(await page.locator('#toast').textContent()), await where(page) + ' | ' + await page.locator('#toast').textContent());

  check('structure audit: capstone', (await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('main button, main a[href]').forEach(el => { if (!(el.getAttribute('aria-label') || el.textContent || '').trim()) bad.push('unnamed control'); });
    document.querySelectorAll('main input, main select, main textarea').forEach(el => { if (!(el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label'))) bad.push('unlabelled ' + el.id); });
    let lastLevel = 0;
    document.querySelectorAll('main h1, main h2, main h3').forEach(hd => { const lv = +hd.tagName[1]; if (lastLevel && lv > lastLevel + 1) bad.push('heading jump to ' + hd.tagName); lastLevel = lv; });
    document.querySelectorAll('main button, main summary').forEach(el => { const r = el.getBoundingClientRect(); if (r.width && (r.width < 24 || r.height < 24)) bad.push('small target: ' + (el.textContent || '').trim().slice(0, 20)); });
    return bad;
  })).join('; ') === '');
  check('no console errors on desktop', page.errors.length === 0, page.errors.join(' | '));

  // ------------------------------------------------------------ the real project, start to finish
  const real = await browser.newContext({ viewport: { width: 1280, height: 860 } }).then(c => c.newPage());
  real.errors = [];
  real.on('pageerror', e => real.errors.push(e.message));
  const project = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8')).capstone;
  if (project) {
    const count = project.chapters.reduce((n, c) => n + c.steps.length, 0);
    await real.goto('about:blank'); await real.goto(BASE + '#capstone'); await real.waitForSelector('.chapters li');
    check('the real capstone lists its chapters, one per track', (await real.locator('.chapters li').count()) === project.chapters.length && project.chapters.length === 4);
    let sawReader = false, sawFetchFrame = false, guard = 0;
    while (!/Project complete/i.test(await where(real)) && guard++ < 120) {
      const title = await real.locator('.lab-step h2').textContent();
      sawReader = sawReader || /Workflow reader on \.github\/workflows\/ci\.yml/.test(await real.locator('.lab-step').textContent()) && /Warning/.test(await real.locator('.wf-check').textContent());
      const choices = await real.locator('.lab-step .choice').count();
      for (let c = 0; c < choices && title === await real.locator('.lab-step h2').textContent(); c++) await real.locator('.lab-step .choice').nth(c).click();
      if (choices) continue;
      const n = await real.locator('.suggest .chip').count();
      for (let i = 0; i < n && title === await real.locator('.lab-step h2').textContent(); i++) { await real.locator('.suggest .chip').nth(i).click(); await real.waitForTimeout(40); }
      if (title === await real.locator('.lab-step h2').textContent() && await real.locator('.plan').isVisible()) await real.locator('.plan button', { hasText: 'Start rebase' }).click();
    }
    check('every step of the real capstone can be done in the browser (' + count + ' steps)', /Project complete/i.test(await where(real)), await where(real) + ' | ' + (await real.locator('.lab-step h2').textContent()));
    check('the step that asks for a workflow shows the reader\'s two warnings about the draft', sawReader);
    check('all four chapters are in the learning record', await real.evaluate(() => window.GG.store.log().filter(e => e.kind === 'capstone').length) === 4);
    check('the finished project has its tag on GitHub\'s side', await real.evaluate(() => /"v0\.1\.0"/.test(window.GG.store.capstoneState().state.sim)));
    // start at each later chapter: the repository must be as the earlier chapters left it, events included
    for (const n of [1, 2, 3]) {
      await real.locator('.chapters li').nth(n).locator('button').click();
      await real.waitForTimeout(300);
      let moved = 0;
      for (let g = 0; g < 40 && moved < 2; g++) {
        const title = await real.locator('.lab-step h2').textContent();
        const choices = await real.locator('.lab-step .choice').count();
        for (let c = 0; c < choices && title === await real.locator('.lab-step h2').textContent(); c++) await real.locator('.lab-step .choice').nth(c).click();
        if (!choices) {
          const k = await real.locator('.suggest .chip').count();
          for (let i = 0; i < k && title === await real.locator('.lab-step h2').textContent(); i++) { await real.locator('.suggest .chip').nth(i).click(); await real.waitForTimeout(40); }
        }
        if (title !== await real.locator('.lab-step h2').textContent()) moved++;
      }
      check('"Start here" on chapter ' + (n + 1) + ' prepares a repository in which its first steps work', moved === 2, await where(real) + ' | ' + (await real.locator('.term-out').textContent()).slice(-200));
    }
    check('no page errors in the real capstone', real.errors.length === 0, real.errors.join(' | '));
  }

  const phone = await open({ ...devices['iPhone 15'] });
  await go(phone, 'capstone', '.chapters li');
  await phone.locator('.capstone button', { hasText: /Begin the project|Continue the project/ }).tap();
  await phone.waitForTimeout(900);
  const stepTop = await phone.evaluate(() => Math.round(document.querySelector('.lab-step').getBoundingClientRect().top));
  check('phone: one button brings the workbench up from below the chapter list', stepTop >= 40 && stepTop <= 140 && await phone.evaluate(() => document.activeElement && document.activeElement.matches('.lab-step h2')), 'step panel top at ' + stepTop);
  await phone.locator('.suggest .chip').first().tap();
  await phone.waitForTimeout(500);
  check('phone: the capstone fits the screen', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  await phone.screenshot({ path: SHOTS + '/r3-phone-capstone.png' });
  check('phone: no page errors', phone.errors.length === 0, phone.errors.join(' | '));

  console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
