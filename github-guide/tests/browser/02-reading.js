// Reading and practice extras: the rebase plan editor, ignore rules, adaptive defaults, Step view and the Workflow reader.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail || '' });

(async () => {
  const browser = await chromium.launch();

  // ---------------------------------------------------------------- desktop
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  const go = async (route, sel) => { await page.goto(BASE + '#' + route); await page.waitForSelector(sel); };
  const run = async (cmd) => { await page.fill('#term-input', cmd); await page.press('#term-input', 'Enter'); };

  // the plan editor, operated by hand
  await go('lab-interactive-rebase', '.lab-step');
  await run('git log --oneline main..HEAD');
  await run('git rebase -i main');
  await page.waitForSelector('.plan:not([hidden])');
  check('rebase -i opens the plan editor with one row per commit', await page.locator('.plan-rows li').count() === 5);
  await run('git commit --allow-empty -m "sneaky"');
  check('other commands are held while the plan is open', /plan is open/.test(await page.locator('.term-out').textContent()));
  const rows = page.locator('.plan-rows li');
  // rows: 0 Add eval script, 1 wip, 2 Add metrics, 3 fix typo, 4 debug print
  await rows.nth(1).locator('select').selectOption('fixup');
  await rows.nth(3).locator('button[aria-label^="Move up"]').click();        // fix typo -> row 2
  await page.locator('.plan-rows li').nth(2).locator('select').selectOption('fixup');
  await page.locator('.plan-rows li').nth(3).locator('select').selectOption('reword');
  await page.locator('.plan-rows li').nth(3).locator('input').fill('Document evaluation metrics');
  await page.locator('.plan-rows li').nth(4).locator('select').selectOption('drop');
  await page.screenshot({ path: SHOTS + '/r2-desktop-plan.png', fullPage: true });
  await page.locator('.plan button', { hasText: 'Start rebase' }).click();
  await run('git log --oneline main..HEAD');
  const out = await page.locator('.term-out').textContent();
  check('a hand-built plan produces the two tidy commits', /Successfully rebased/.test(out) && /Document evaluation metrics/.test(out) && !/debug print\n?$/.test(out.split('git log --oneline main..HEAD').pop()));
  check('the plan editor closes after the rebase', !(await page.locator('.plan').isVisible()));
  check('the lab step advanced past the plan', /Check the result/.test(await page.locator('.lab-step h2').textContent()));

  // an invalid plan is refused with an explanation, and stays open
  await go('lab-playground', '.lab-step');
  await run('git switch idea');
  await run('echo more >> notes.md && git commit -am "More notes"');
  await run('git rebase -i main');
  await page.waitForSelector('.plan:not([hidden])');
  await page.locator('.plan-rows li').nth(0).locator('select').selectOption('fixup');
  await page.locator('.plan button', { hasText: 'Start rebase' }).click();
  check('an impossible plan is explained and stays open', /without a previous commit/.test(await page.locator('.plan [role="alert"]').textContent()) && await page.locator('.plan').isVisible());
  await page.locator('.plan button', { hasText: 'Cancel' }).click();
  check('cancel closes the plan and changes nothing', !(await page.locator('.plan').isVisible()) && /discarded/.test(await page.locator('.term-out').textContent()));

  // ignored badge in the Files panel
  await go('lab-keep-data-out', '.lab-step');
  await run('echo "checkpoints/" > .gitignore');
  check('the Files panel marks an ignored file', await page.locator('.file-row .badge.ignored').count() === 1);

  // adaptive defaults
  await go('home', '.map');
  const pressed = async (label) => (await page.locator('.ways .way', { hasText: label }).locator('button[aria-pressed="true"]').textContent()).trim();
  check('fresh defaults are Rotate, Auto, Auto', (await pressed('Explain ideas as')) === 'Rotate' && (await pressed('Show steps for')) === 'Auto' && (await pressed('Open lessons in')) === 'Auto');
  await page.screenshot({ path: SHOTS + '/r2-desktop-dials.png' });
  const lensOf = async (id) => { await go(id, '.lesson'); return (await page.locator('[data-part="lens"] .seg button[aria-pressed="true"]').textContent()).trim(); };
  const seen = [await lensOf('basics-mental-model'), await lensOf('basics-repo-tour'), await lensOf('basics-commits'), await lensOf('basics-branches'), await lensOf('basics-remotes')];
  check('the lens rotates through all four, lesson by lesson', new Set(seen.slice(0, 4)).size === 4 && seen[4] === seen[0], seen.join(' > '));
  check('on a wide screen Auto shows browser steps', (await page.locator('[data-part="howto"] .seg button[aria-pressed="true"]').textContent()).trim() === 'Browser');
  await page.locator('[data-part="lens"] .seg button', { hasText: 'Technical' }).click();
  await go('basics-pull-requests', '.lesson');
  check('a lens picked inside a lesson does not stop the rotation', (await page.evaluate(() => JSON.parse(localStorage.getItem('gg-inside-out:v1')).prefs.lens)) === 'rotate');
  check('Auto opens an unfinished lesson in Learn', (await page.locator('.lesson').getAttribute('data-mode')) === 'learn');
  await page.locator('.lesson-tools .seg button', { hasText: 'Do' }).click();
  await go('basics-markdown', '.lesson');
  check('a mode picked inside a lesson is for that visit only', (await page.locator('.lesson').getAttribute('data-mode')) === 'learn');

  // placement below a track opens it in Skim
  // through the app, not by editing storage behind its back: the app saves what it holds when the page goes away
  await page.evaluate(() => window.GG.store.setPlacement('advanced'));
  await page.reload();
  await page.waitForSelector('.lesson');
  check('a track below your placement opens in Skim, and says why', (await page.locator('.lesson').getAttribute('data-mode')) === 'skim' && /placement check/.test(await page.locator('.mode-hint').textContent()));
  await go('advanced-actions-fundamentals', '.lesson');
  check('your own track still opens in Learn', (await page.locator('.lesson').getAttribute('data-mode')) === 'learn');

  // Step view (clear the placement first, so this lesson opens in Learn)
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('gg-inside-out:v1')); s.progress.placement = null; localStorage.setItem('gg-inside-out:v1', JSON.stringify(s)); });
  await page.reload();
  await go('intermediate-merge-conflicts', '.lesson');
  const visibleParts = () => page.evaluate(() => Array.from(document.querySelectorAll('.lesson .part')).filter(p => p.offsetParent !== null).length);
  const many = await visibleParts();
  await page.locator('.lesson-tools button', { hasText: 'Step view' }).click();
  check('Step view shows exactly one part', many > 5 && (await visibleParts()) === 1, many + ' parts before');
  const total = +(await page.locator('.stepper .stepper-where span').first().textContent()).split(' of ')[1];
  check('the stepper counts the parts of the current mode', total === many, total + ' vs ' + many);
  await page.locator('.stepper button', { hasText: 'Next' }).click();
  await page.locator('.stepper button', { hasText: 'Next' }).click();
  check('Next moves forward and names the part', /Part 3 of/.test(await page.locator('.stepper').textContent()) && (await visibleParts()) === 1);
  check('focus lands on the new part heading', await page.evaluate(() => document.activeElement.tagName === 'H2'));
  await page.keyboard.press('ArrowRight');
  check('the right arrow key steps forward', /Part 4 of/.test(await page.locator('.stepper').textContent()));
  await page.keyboard.press('ArrowLeft');
  check('the left arrow key steps back', /Part 3 of/.test(await page.locator('.stepper').textContent()));
  const title3 = await page.locator('.stepper-title').textContent();
  await page.screenshot({ path: SHOTS + '/r2-desktop-step.png' });
  await page.locator('.lesson-tools .seg button', { hasText: 'Test' }).click();
  check('changing mode recounts the steps', /Part 1 of 3|Part 1 of 2/.test(await page.locator('.stepper').textContent()), await page.locator('.stepper').textContent());
  await page.locator('.lesson-tools .seg button', { hasText: 'Learn' }).click();
  for (let i = 0; i < 2; i++) await page.locator('.stepper button', { hasText: 'Next' }).click();
  const stoppedAt = await page.locator('.stepper-title').textContent();
  await page.waitForTimeout(350);
  await page.reload();
  await page.waitForSelector('.lesson');
  check('Step view remembers where you stopped', (await page.locator('.stepper-title').textContent()) === stoppedAt && /stopped here/.test(await page.locator('.stepper').textContent()), stoppedAt + ' / ' + await page.locator('.stepper').textContent());
  await page.locator('.lesson-tools button', { hasText: 'Step view' }).click();
  check('turning Step view off restores the full page', (await visibleParts()) === many && !(await page.locator('.stepper').isVisible()));
  // ---------------------------------------------------------------- workflow reader
  await go('workflow', '#wf-text');
  const wfText = () => page.locator('.wf').textContent();
  check('reader opens on this guide\'s real workflow file', (await page.inputValue('#wf-text')).includes('name: Guide') && (await page.inputValue('#wf-text')).includes('actions/deploy-pages@v5'));
  check('reader explains the triggers in plain words', /someone pushes commits/.test(await wfText()) && /starts it by hand/.test(await wfText()));
  check('this guide\'s workflow reads with no errors and no warnings', /2 jobs, 0 errors, 0 warnings/.test(await wfText()), (await wfText()).match(/\d+ jobs?, \d+ errors?, \d+ warnings?/));
  const simRows = async () => (await page.locator('.wf-sim li').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' '));
  await page.selectOption('#wf-event', 'push');
  await page.selectOption('#wf-ref', 'refs/heads/main');
  check('push to main: build runs, deploy runs', JSON.stringify(await simRows()) === JSON.stringify(['Runs build', 'Runs deploy']), JSON.stringify(await simRows()));
  await page.selectOption('#wf-ref', 'refs/heads/feature/example');
  check('push to a feature branch: build runs, deploy skipped', JSON.stringify(await simRows()) === JSON.stringify(['Runs build', 'Skipped deploy']), JSON.stringify(await simRows()));
  await page.selectOption('#wf-event', 'pull_request');
  check('pull request from this repository: both skipped', JSON.stringify(await simRows()) === JSON.stringify(['Skipped build', 'Skipped deploy']), JSON.stringify(await simRows()));
  await page.check('#wf-fork');
  check('pull request from a fork: build runs, deploy skipped, secrets note shown', JSON.stringify(await simRows()) === JSON.stringify(['Runs build', 'Skipped deploy']) && /secrets/i.test(await wfText()), JSON.stringify(await simRows()));

  await page.selectOption('#wf-sample', 'risky');
  const problems = await page.locator('.wf-problems li').allTextContents();
  const has = (re) => problems.some(t => re.test(t));
  check('the risky example is flagged for each planted problem', problems.length >= 7 && has(/pull_request_target/) && has(/3\.1/) && has(/main/) && has(/secret/i) && has(/permissions/i) && has(/pasted|inject/i), problems.length + ' problems: ' + problems.map(t => t.slice(0, 40)).join(' | '));
  check('every flagged problem links to a lesson', (await page.locator('.wf-problems li a[href^="#"]').count()) === problems.length);
  check('errors are listed before warnings and notes', /Error/.test(problems[0]) && /Note/.test(problems[problems.length - 1]), problems[0].slice(0, 30) + ' ... ' + problems[problems.length - 1].slice(0, 30));
  await page.screenshot({ path: SHOTS + '/r2-desktop-workflow.png', fullPage: true });

  await page.fill('#wf-text', 'on: push\njobs:\n\tbuild:\n    runs-on: ubuntu-latest\n');
  await page.locator('.wf button', { hasText: 'Read it' }).click();
  check('a tab in the indentation is explained, with its line', /Not valid YAML yet/.test(await wfText()) && /tab/i.test(await wfText()) && /line 3/.test(await wfText()), (await wfText()).slice(-260));
  await page.fill('#wf-text', 'name: Tiny\non: push\npermissions:\n  contents: read\njobs:\n  hello:\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps:\n      - run: echo hello\n');
  await page.waitForFunction(() => /Tiny/.test(document.querySelector('.wf').textContent), null, { timeout: 4000 }).catch(() => {});
  check('typing is read without pressing the button', /What .Tiny. does/.test(await wfText()) && /Nothing flagged/.test(await wfText()), (await wfText()).slice(300, 520));
  check('structure audit: workflow', (await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.wf button, .wf a[href]').forEach(el => { if (!(el.getAttribute('aria-label') || el.textContent || '').trim()) bad.push('unnamed'); });
    document.querySelectorAll('.wf input, .wf select, .wf textarea').forEach(el => { if (!(el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label'))) bad.push('unlabelled ' + el.id); });
    let last = 0;
    document.querySelectorAll('main h1, main h2, main h3').forEach(hd => { const lv = +hd.tagName[1]; if (last && lv > last + 1) bad.push('heading jump'); last = lv; });
    return bad;
  })).length === 0);
  await page.click('#btn-search');
  await page.waitForSelector('dialog#search[open]');
  await page.fill('#search-q', 'workflow reader');
  check('search finds the Workflow reader page', /Workflow reader/.test(await page.locator('.search-results a').first().textContent()));
  await page.keyboard.press('Escape');

  check('no console errors on desktop', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();

  // ---------------------------------------------------------------- saved-preference upgrade
  const mctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mctx.addInitScript(() => {
    if (!localStorage.getItem('gg-inside-out:v1')) {
      localStorage.setItem('gg-inside-out:v1', JSON.stringify({ v: 1, last: 'home', progress: { lessons: {}, cards: {}, drills: {}, labs: {}, placement: null, t: 0 },
        prefs: { theme: 'dark', contrast: 'normal', size: 'l', font: 'default', spacing: 'normal', motion: 'auto', lens: 'everyday', tool: 'cli', mode: 'learn', rate: 1, focus: 'off', allLenses: false } }));
    }
  });
  const mp = await mctx.newPage();
  await mp.goto(BASE + '#home');
  await mp.waitForSelector('.map');
  const up = await mp.evaluate(() => ({ theme: document.documentElement.dataset.theme, size: document.documentElement.dataset.size }));
  const mpressed = async (label) => (await mp.locator('.ways .way', { hasText: label }).locator('button[aria-pressed="true"]').textContent()).trim();
  check('upgrade keeps deliberate choices (theme, size, Command line)', up.theme === 'dark' && up.size === 'l' && (await mpressed('Show steps for')) === 'Command line');
  check('upgrade moves the old fixed defaults to the adaptive ones', (await mpressed('Explain ideas as')) === 'Rotate' && (await mpressed('Open lessons in')) === 'Auto');
  await mctx.close();

  // ---------------------------------------------------------------- phone
  const pctx = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await pctx.newPage();
  const perrors = [];
  phone.on('pageerror', e => perrors.push(e.message));
  await phone.goto(BASE + '#basics-commits');
  await phone.waitForSelector('.lesson');
  check('phone: Auto shows phone steps', (await phone.locator('[data-part="howto"] .seg button[aria-pressed="true"]').textContent()).trim() === 'Phone');
  check('phone: Step view is offered once', await phone.locator('.lesson-tools .callout', { hasText: 'Step view' }).count() === 1);
  await phone.screenshot({ path: SHOTS + '/r2-phone-tip.png' });
  await phone.locator('.lesson-tools .callout button', { hasText: 'Try Step view' }).tap();
  check('phone: the offer turns Step view on', (await phone.locator('.lesson').getAttribute('data-pace')) === 'step' && await phone.locator('.stepper').isVisible());
  await phone.locator('.stepper button', { hasText: 'Next' }).tap();
  await phone.locator('.stepper button', { hasText: 'Next' }).tap();
  await phone.waitForTimeout(250);
  await phone.screenshot({ path: SHOTS + '/r2-phone-step.png' });
  const box = await phone.locator('.stepper').boundingBox(), tab = await phone.locator('.tabbar').boundingBox();
  check('phone: the stepper sits above the tab bar, not under it', box && tab && box.y + box.height <= tab.y + 1, JSON.stringify({ stepper: box && Math.round(box.y + box.height), tab: tab && Math.round(tab.y) }));
  check('phone: no sideways scroll in Step view', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  await phone.goto(BASE + '#basics-branches');
  await phone.waitForSelector('.lesson');
  check('phone: the offer does not come back', await phone.locator('.lesson-tools .callout').count() === 0);
  await phone.goto(BASE + '#lab-interactive-rebase');
  await phone.waitForSelector('.suggest .chip');
  await phone.locator('.suggest .chip').first().tap();
  await phone.locator('.suggest .chip').first().tap();
  await phone.waitForSelector('.plan:not([hidden])');
  await phone.locator('.plan').scrollIntoViewIfNeeded();
  await phone.screenshot({ path: SHOTS + '/r2-phone-plan.png' });
  check('phone: the plan editor fits the screen', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  const small = await phone.evaluate(() => Array.from(document.querySelectorAll('.plan button, .plan select, .plan input')).filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect()).filter(r => r.width < 24 || r.height < 24).length);
  check('phone: plan editor controls are at least 24px', small === 0, small + ' too small');
  await phone.goto(BASE + '#workflow');
  await phone.waitForSelector('#wf-text');
  check('phone: the workflow reader fits the screen', await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  const wfSmall = await phone.evaluate(() => Array.from(document.querySelectorAll('.wf button, .wf select, .wf input, .wf a[href]')).filter(el => el.offsetParent !== null && getComputedStyle(el).display !== 'inline').map(el => el.getBoundingClientRect()).filter(r => r.width < 24 || r.height < 24).length);
  check('phone: workflow reader controls are at least 24px', wfSmall === 0, wfSmall + ' too small');
  await phone.screenshot({ path: SHOTS + '/r2-phone-workflow.png' });
  check('phone: no page errors', perrors.length === 0, perrors.join(' | '));
  await pctx.close();
  await browser.close();

  const failed = results.filter(r => !r.ok);
  results.forEach(r => console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.ok || !r.detail ? '' : '\n        ' + r.detail)));
  console.log('\n' + (results.length - failed.length) + ' of ' + results.length + ' checks passed');
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
