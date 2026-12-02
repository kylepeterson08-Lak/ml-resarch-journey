// The Today page: a new learner, a learner mid-track, each time budget, ticking and reloading.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const KEY = 'gg-inside-out:v1';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || detail === undefined ? '' : '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}

/** A learner four lessons into Basics: twelve cards due, the last lesson's lab not run. */
function seedMidTrack() {
  const GG = window.GG, day = GG.today(), now = Date.now(), order = GG.app.order, p = GG.progress.empty();
  order.slice(0, 4).forEach((id, n) => {
    const at = now - (4 - n) * 20 * 3600000;
    p.lessons[id] = { done: at, seen: at, quiz: n === 3 ? { 0: 1 } : { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1 }, mission: {} };
  });
  p.labs['lab-first-commit'] = now - 30 * 3600000;
  GG.deck().slice(0, 12).forEach(c => { p.cards[c.id] = { box: 1, due: day - 1, seen: now - 2 * 86400000 }; });
  p.log.push({ t: now - 2 * 86400000, kind: 'lesson', id: order[0], min: 11 });
  localStorage.setItem('gg-inside-out:v1', JSON.stringify({ v: 1, prefs: { pv: 2 }, progress: p, last: '', places: {} }));
}

async function open(page, hash, selector) {
  await page.goto(BASE + '#' + hash);
  await page.waitForSelector(selector || 'main h1');
  await page.waitForTimeout(200);
}
async function seed(page, fn) {
  await open(page, 'home');
  await page.waitForTimeout(400);          // let any pending save finish before overwriting it
  await page.evaluate(fn);
  await page.reload();
  await page.waitForSelector('main h1');
}
const items = (page) => page.locator('.today-item').evaluateAll(els => els.map(el => ({
  kind: el.getAttribute('data-kind'), done: el.getAttribute('data-done'), title: el.querySelector('h3').textContent,
  minutes: el.querySelector('.badge').textContent, why: el.querySelector('p').textContent,
  auto: !!el.querySelector('.today-auto'), ticked: el.querySelector('input') ? el.querySelector('input').checked : null,
  primary: el.querySelector('a.btn').classList.contains('primary'), start: el.querySelector('a.btn').getAttribute('href')
})));
const statusText = (page) => page.locator('.today-status').textContent();
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const audit = (page) => page.evaluate(() => {
  const bad = [], root = document.querySelector('.page.today');
  root.querySelectorAll('a[href], button, input, select, textarea').forEach(el => {
    if (el.offsetParent === null) return;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) bad.push('small target ' + el.tagName + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30));
    const name = (el.getAttribute('aria-label') || el.textContent || '').trim() || (el.id && document.querySelector('label[for="' + el.id + '"]'));
    if (!name) bad.push('unnamed ' + el.tagName);
  });
  let last = 0;
  document.querySelectorAll('main h1, main h2, main h3, main h4').forEach(hd => {
    if (hd.offsetParent === null) return;
    const level = +hd.tagName[1];
    if (last && level > last + 1) bad.push('heading jump h' + last + ' to h' + level + ' at ' + hd.textContent.slice(0, 30));
    last = level;
  });
  if (document.querySelectorAll('main h1').length !== 1) bad.push('h1 count ' + document.querySelectorAll('main h1').length);
  return bad;
});

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page, label) => {
    page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fonts\.g/.test(m.text())) errors.push(label + ' console: ' + m.text()); });
  };

  // ============================================================ desktop, a brand-new learner
  const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await deskCtx.newPage();
  watch(page, 'desktop');
  await open(page, 'today', '.today-item');
  check('new learner: the page opens with its title', (await page.locator('main h1').textContent()) === 'Today’s session' && /^Today/.test(await page.title()));
  let list = await items(page);
  check('new learner: starting-point check, then the first lesson', list.map(i => i.kind).join(',') === 'placement,lesson' && list[0].start === '#placement' && list[1].start === '#basics-mental-model', list);
  check('new learner: 20 minutes is chosen to begin with', (await page.locator('.today .seg button[aria-pressed="true"]').textContent()) === '20 minutes');
  check('new learner: the status line counts items and minutes', /^0 of 2 done\. About 15 minutes to go\.$/.test(await statusText(page)), await statusText(page));
  check('new learner: only the next thing to do has the primary button', list[0].primary && !list[1].primary);
  check('new learner: each item says why it is there', list.every(i => i.why.length > 30 && /\.$/.test(i.why)), list.map(i => i.why));
  check('new learner: no week strip before anything has been studied', (await page.locator('.today-week').count()) === 0);
  check('new learner: structure and target sizes', (await audit(page)).length === 0, await audit(page));
  check('new learner: no sideways scroll', (await overflow(page)) <= 1);
  check('the Today link in the rail is marked current', (await page.locator('#rail a[aria-current="page"]').textContent()).trim() === 'Today');

  // ---- time budgets
  await page.locator('.today .seg button', { hasText: '10 minutes' }).click();
  list = await items(page);
  check('10 minutes: the lesson becomes a timed read', list.length === 2 && list[1].minutes === 'read for 6 min' && /Read for 6 and stop/.test(list[1].why), list);
  check('10 minutes: status follows', /^0 of 2 done\. About 10 minutes to go\.$/.test(await statusText(page)), await statusText(page));
  await page.locator('.today .seg button', { hasText: '40 minutes' }).click();
  list = await items(page);
  check('40 minutes: room to start a second lesson', list.map(i => i.kind).join(',') === 'placement,lesson,lesson' && list[2].start === '#basics-repo-tour', list);
  const total40 = list.reduce((sum, i) => sum + +i.minutes.match(/\d+/)[0], 0);
  check('40 minutes: the plan keeps to the time', total40 <= 43 && total40 >= 25, total40);
  await page.locator('.today .seg button', { hasText: '20 minutes' }).click();

  // ---- ticking by hand, and the plan surviving a reload
  const tick = page.locator('.today-item').nth(1).locator('input[type=checkbox]');
  await tick.focus();
  await page.keyboard.press('Space');
  list = await items(page);
  check('a manual tick marks the item done', list[1].done === 'true' && list[1].ticked === true, list[1]);
  check('status counts the tick', /^1 of 2 done\./.test(await statusText(page)), await statusText(page));
  check('after the tick, the keyboard is still on that checkbox', await page.evaluate(() => document.activeElement && document.activeElement.type === 'checkbox' && document.activeElement.getAttribute('data-focus') === 'tick-1'));
  const before = JSON.stringify(await items(page));
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('.today-item');
  check('reloading shows the same plan with the same ticks', JSON.stringify(await items(page)) === before, { before, after: JSON.stringify(await items(page)) });
  await page.locator('.today-item').nth(1).locator('input[type=checkbox]').click();
  await page.waitForTimeout(80);
  check('a manual tick can be taken back', (await items(page))[1].done === 'false');

  // ---- the starting-point check changes the plan
  await page.evaluate(() => window.GG.store.setPlacement('intermediate'));
  await open(page, 'home');
  await open(page, 'today', '.today-item');
  list = await items(page);
  check('after the check: it shows as done by itself', list[0].kind === 'placement' && list[0].auto && list[0].done === 'true', list[0]);
  check('after the check: reading moves to the suggested track', list[1].start === '#intermediate-merge-conflicts' && /suggested the Intermediate track/.test(list[1].why), list[1]);
  check('after the check: status counts it', /^1 of 2 done\./.test(await statusText(page)), await statusText(page));
  await page.screenshot({ path: SHOTS + '/desktop-new.png', fullPage: true });
  await deskCtx.close();

  // ============================================================ desktop, mid-track with cards due
  const midCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const mid = await midCtx.newPage();
  watch(mid, 'desktop-mid');
  await seed(mid, seedMidTrack);
  await open(mid, 'today', '.today-item');
  list = await items(mid);
  check('mid-track: cards, the owed lab, then a timed read', list.map(i => i.kind + ' ' + i.start).join(' | ') === 'cards #cards | lab #lab-branching | lesson #basics-remotes', list);
  check('mid-track: 8 of the 12 due cards', list[0].title === 'Review 8 cards' && /^12 cards are due\. This session takes 8 of them/.test(list[0].why), list[0]);
  check('mid-track: the lab is named as owed', /have not run its lab yet/.test(list[1].why), list[1].why);
  check('mid-track: reading is shortened to fit', list[2].minutes === 'read for 9 min', list[2]);
  check('mid-track: the week strip names the days studied', /Days you studied in the last seven days: /.test(await mid.locator('.today-week').getAttribute('aria-label')), await mid.locator('.today-week').getAttribute('aria-label'));
  check('mid-track: structure and target sizes', (await audit(mid)).length === 0, await audit(mid));
  await mid.screenshot({ path: SHOTS + '/desktop-mid.png', fullPage: true });

  // ---- the cards round is exactly the size the plan asked for
  await mid.locator('.today-item').nth(0).locator('a.btn').click();
  await mid.waitForSelector('.flashcard');
  check('cards: the round has 8 cards, as planned', /Card 1 of 8/.test(await mid.locator('.flashcard').textContent()), await mid.locator('.flashcard').textContent());
  for (let i = 0; i < 8; i++) {
    await mid.locator('.flashcard button', { hasText: 'Show the answer' }).click();
    await mid.locator('.flashcard button', { hasText: 'I knew it' }).click();
  }
  const back = mid.locator('a.btn', { hasText: 'Back to today' });
  check('cards: the finished round offers the way back', (await back.count()) === 1);
  await back.click();
  await mid.waitForSelector('.today-item');
  list = await items(mid);
  check('cards: reviewed cards tick the item by themselves', list[0].auto && list[0].done === 'true' && list[0].ticked === null, list[0]);
  check('cards: the next thing to do is now the lab', !list[0].primary && list[1].primary);
  check('cards: status moved on', /^1 of 3 done\. About 17 minutes to go\.$/.test(await statusText(mid)), await statusText(mid));
  // a later visit to the flashcards is an ordinary round again
  await open(mid, 'cards', '.flashcard, .card');
  check('cards: opened on its own, the page deals its usual round', !/Card 1 of 8\b/.test(await mid.locator('main').textContent()) || /Card 1 of 10/.test(await mid.locator('main').textContent()), (await mid.locator('main').textContent()).slice(0, 200));

  // ---- the lab ticks when it is finished
  await open(mid, 'today', '.today-item');
  await mid.locator('.today-item').nth(1).locator('a.btn').click();
  await mid.waitForSelector('.lab-step');
  check('lab: Start opens the planned lab', /Branch, commit, switch back/.test(await mid.locator('main h1').textContent()));
  await mid.evaluate(() => window.GG.store.setLab('lab-branching'));
  await open(mid, 'today', '.today-item');
  list = await items(mid);
  check('lab: finishing it ticks the item', list[1].auto && list[1].done === 'true', list[1]);

  // ---- plan again keeps what is done; a longer time adds to it
  await mid.locator('button', { hasText: 'Plan again' }).click();
  list = await items(mid);
  check('plan again: done items stay at the top, ticked', list[0].done === 'true' && list[1].done === 'true' && list[0].kind === 'cards' && list[1].kind === 'lab', list);
  check('plan again: focus goes to the list heading', await mid.evaluate(() => document.activeElement && document.activeElement.id === 'today-list-h'));
  await mid.locator('.today .seg button', { hasText: '40 minutes' }).click();
  list = await items(mid);
  check('40 minutes after two items: the rest is planned around them', list.length >= 3 && list[0].done === 'true' && list[1].done === 'true' && list.filter(i => i.kind === 'cards').length === 1 && list.filter(i => i.kind === 'lab' || i.kind === 'drill').length === 1, list);
  check('40 minutes: open questions are offered', list.some(i => i.kind === 'quiz' && /open question/.test(i.title)), list.map(i => i.kind + ':' + i.title));

  // ---- finishing: tick whatever is left
  // the list is redrawn after each tick, so click (not check(), which waits on the element it clicked)
  for (let guard = 0; guard < 10; guard++) {
    const open1 = mid.locator('.today-item[data-done="false"] input[type=checkbox]');
    if (!(await open1.count())) break;
    await open1.first().click();
    await mid.waitForTimeout(80);
  }
  check('finished: the status says so', /^All \d+ done\.$/.test(await statusText(mid)), await statusText(mid));
  check('finished: a calm closing card appears', /That is today’s session/.test(await mid.locator('main').textContent()));
  check('finished: structure still sound', (await audit(mid)).length === 0, await audit(mid));
  await mid.screenshot({ path: SHOTS + '/desktop-finished.png', fullPage: true });
  await mid.locator('button', { hasText: 'Plan another session' }).click();
  list = await items(mid);
  check('another session: a fresh list with nothing ticked', list.length >= 1 && list.every(i => i.done === 'false' || i.auto), list);
  check('another session: the closing card is gone', !/That is today’s session/.test(await mid.locator('main').textContent()));
  check('mid-track: no sideways scroll', (await overflow(mid)) <= 1);

  // ---- dark theme, for a look
  await mid.evaluate(() => { window.GG.store.setPref('theme', 'dark'); window.GG.app.applyPrefs(); });
  await mid.screenshot({ path: SHOTS + '/desktop-dark.png', fullPage: true });
  await midCtx.close();

  // ============================================================ phone
  const phoneCtx = await browser.newContext({ ...devices['iPhone 15'] });
  const phone = await phoneCtx.newPage();
  watch(phone, 'phone');
  await open(phone, 'today', '.today-item');
  check('phone, new learner: fits the screen', (await overflow(phone)) <= 1, await overflow(phone));
  check('phone, new learner: structure and target sizes', (await audit(phone)).length === 0, await audit(phone));
  check('phone: the Today tab is marked current', (await phone.locator('#tabbar [aria-current="page"]').textContent()).trim() === 'Today');
  await phone.screenshot({ path: SHOTS + '/phone-new.png' });
  await seed(phone, seedMidTrack);
  await open(phone, 'today', '.today-item');
  list = await items(phone);
  check('phone, mid-track: the same plan as on the desktop', list.map(i => i.kind).join(',') === 'cards,lab,lesson', list.map(i => i.kind));
  check('phone, mid-track: fits the screen', (await overflow(phone)) <= 1, await overflow(phone));
  check('phone, mid-track: structure and target sizes', (await audit(phone)).length === 0, await audit(phone));
  await phone.locator('.today .seg button', { hasText: '10 minutes' }).tap();
  list = await items(phone);
  check('phone, 10 minutes: cards and the owed lab, reading waits', list.map(i => i.kind).join(',') === 'cards,lab' && /one main thing/.test(list[1].why), list);
  await phone.locator('.today-item').nth(0).locator('input[type=checkbox]').tap();
  check('phone: a tap ticks an item', (await items(phone))[0].done === 'true');
  await phone.locator('.today .seg button', { hasText: '20 minutes' }).tap();
  await phone.evaluate(() => window.scrollTo(0, 0));
  await phone.screenshot({ path: SHOTS + '/phone-mid.png', fullPage: true });
  check('phone: still fits after changing the time', (await overflow(phone)) <= 1);
  await phoneCtx.close();

  check('no page errors anywhere', errors.length === 0, errors);
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' of ' + results.length + ' checks passed');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(2); });
