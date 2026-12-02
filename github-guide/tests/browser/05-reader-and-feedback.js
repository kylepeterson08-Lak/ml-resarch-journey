// The Workflow reader inside a lab step, and the feedback button with a stand-in host.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '\n        ' + String(detail).slice(0, 500) : '')); };

function standIn() {
  const content = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8'));
  content.labs.push({
    id: 'lab-test-workflow', track: 'advanced', title: 'A test lab that asks for a workflow', minutes: 3,
    intro: 'A lab used by the browser checks. Its one step asks for a workflow file the Workflow reader accepts.',
    setup: ['git init', 'echo one > a.txt', 'git add .', 'git commit -m "one"'],
    steps: [
      { goal: 'Write a workflow the reader accepts', say: 'Create `.github/workflows/ci.yml` with a trigger, read-only permissions, one job and a time limit.',
        suggest: ['echo "name: CI" > .github/workflows/ci.yml', 'echo "on: [push, pull_request]" >> .github/workflows/ci.yml', 'echo "permissions:" >> .github/workflows/ci.yml',
          'echo "  contents: read" >> .github/workflows/ci.yml', 'echo "jobs:" >> .github/workflows/ci.yml', 'echo "  test:" >> .github/workflows/ci.yml',
          'echo "    runs-on: ubuntu-latest" >> .github/workflows/ci.yml', 'echo "    timeout-minutes: 10" >> .github/workflows/ci.yml', 'echo "    steps:" >> .github/workflows/ci.yml',
          'echo "      - uses: actions/checkout@v7" >> .github/workflows/ci.yml', 'echo "      - run: pytest -q" >> .github/workflows/ci.yml'],
        check: { workflowClean: { path: '.github/workflows/ci.yml' } } }
    ],
    outro: 'That was the workflow test lab. It exists only inside the browser checks.'
  });
  return JSON.stringify(content);
}

(async () => {
  const browser = await chromium.launch();
  const body = standIn();
  async function open(ctxOpts, init) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
    await page.route('**/data/content.json', route => route.fulfill({ contentType: 'application/json', body }));
    if (init) await page.addInitScript(init);
    return page;
  }
  const go = async (page, hash, sel) => { await page.goto('about:blank'); await page.goto(BASE + '#' + hash); await page.waitForSelector(sel || 'main h1'); await page.waitForTimeout(250); };

  // ------------------------------------------------------------ the reader inside a step
  const page = await open({ viewport: { width: 1280, height: 860 } });
  await go(page, 'lab-test-workflow', '.suggest .chip');
  const box = () => page.locator('.wf-check').textContent();
  check('a step that asks for a workflow says the file is not there yet', /does not exist yet/.test(await box()), await box());
  // write a broken file by hand in the editor
  await page.fill('.new-file input', '.github/workflows/ci.yml');
  await page.locator('.new-file button').click();
  await page.fill('.editor textarea', 'name: CI\non: push\njobs:\n\ttest:\n    runs-on: ubuntu-latest\n');
  await page.locator('.editor button', { hasText: 'Save file' }).click();
  await page.waitForTimeout(200);
  check('a file that is not valid YAML is explained, with the line', /Not valid YAML yet/.test(await box()) && /tab/i.test(await box()) && /line 4/.test(await box()), await box());
  await page.locator('.file-row', { hasText: 'ci.yml' }).click();
  await page.fill('.editor textarea', 'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout\n');
  await page.locator('.editor button', { hasText: 'Save file' }).click();
  await page.waitForTimeout(200);
  const flagged = await box();
  check('a file with problems lists the reader\'s findings, errors first', /Error/.test(flagged) && /does not say which version/.test(flagged) && /Warning/.test(flagged) && /token may do/.test(flagged), flagged);
  check('the step is not done while the reader objects', /Step 1 of 1/.test(await page.locator('.lab-step .eyebrow').first().textContent()));
  await page.locator('.wf-check button', { hasText: 'Open it in the Workflow reader' }).click();
  await page.waitForSelector('#wf-text');
  check('the file opens in the Workflow reader with the same text', (await page.inputValue('#wf-text')).includes('uses: actions/checkout') && /From the practice lab/.test(await page.locator('#wf-sample').textContent()) && /What .CI. does/.test(await page.locator('.wf').textContent()));
  await go(page, 'lab-test-workflow', '.suggest .chip');
  const n = await page.locator('.suggest .chip').count();
  // the file is acceptable one line before the end, so stop tapping when the step is done
  for (let i = 0; i < n && await page.locator('.suggest .chip').count() > i; i++) { await page.locator('.suggest .chip').nth(i).click(); await page.waitForTimeout(60); }
  await page.waitForTimeout(300);
  check('writing an acceptable workflow completes the step', /Lab complete/.test(await page.locator('.lab-step .eyebrow').first().textContent()), await page.locator('.lab-step').textContent());
  check('no console errors', page.errors.length === 0, page.errors.join(' | '));

  // ------------------------------------------------------------ the feedback button
  const plain = await open({ viewport: { width: 1280, height: 860 } });
  await go(plain, 'basics-commits', '.lesson h1');
  check('on plain hosting there is no feedback button, and nothing is left behind', await plain.locator('.part-flag:visible').count() === 0 && await plain.locator('.part-flag').count() > 5);

  const hosted = await open({ viewport: { width: 1280, height: 860 } }, () => {
    window.__composer = [];
    window.claude = { use: (name) => Promise.resolve(name === 'comments' ? {
      openComposer: (target) => { window.__composer.push(target.element ? (target.element.getAttribute('data-part') || target.element.tagName) + ':' + (target.element.querySelector('h2') || {}).textContent : 'no element'); return Promise.resolve({ opened: true }); },
      anchorFor: () => Promise.resolve({ path: 'x', x: 0, y: 0 })
    } : null) };
  });
  await go(hosted, 'basics-commits', '.lesson h1');
  await hosted.waitForTimeout(400);
  const flags = hosted.locator('.part-flag:visible button');
  const count = await flags.count();
  check('with a host that takes comments, every visible part offers "This part is unclear"', count >= 5 && /This part is unclear/.test(await flags.first().textContent()), count + ' buttons');
  await flags.nth(1).click();
  const sent = await hosted.evaluate(() => window.__composer);
  check('the button opens the host\'s comment box on that exact part', sent.length === 1 && /:/.test(sent[0]) && !/no element/.test(sent[0]), JSON.stringify(sent));
  check('every part of the lesson is marked as a comment target for the host', await hosted.locator('.part[data-comment-target]').count() === await hosted.locator('.part:not([data-part="notes"])').count());
  await hosted.locator('.lesson-tools button', { hasText: 'Step view' }).click();
  await hosted.waitForTimeout(200);
  check('in Step view the button belongs to the part on screen', await hosted.locator('.part-flag:visible').count() === 1);
  check('no console errors with the stand-in host', hosted.errors.length === 0, hosted.errors.join(' | '));

  const phone = await open({ ...devices['iPhone 15'] }, () => {
    window.claude = { use: (name) => Promise.resolve(name === 'comments' ? { openComposer: () => Promise.resolve({ opened: false }), anchorFor: () => Promise.resolve({ path: 'x', x: 0, y: 0 }) } : null) };
  });
  await go(phone, 'basics-commits', '.lesson h1');
  await phone.waitForTimeout(400);
  const small = await phone.evaluate(() => [...document.querySelectorAll('.part-flag button')].filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.width < 24 || r.height < 24); }).length);
  check('phone: the feedback buttons are at least 24px and the page still fits', small === 0 && await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  await phone.locator('.part-flag:visible button').first().tap();
  await phone.waitForTimeout(200);
  check('when the comment box does not open, the page says so', /did not open/.test(await phone.locator('#toast').textContent()), await phone.locator('#toast').textContent());

  console.log('\n' + pass + ' of ' + (pass + fail) + ' checks passed');
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
