// Tappable glossary terms: where they appear, opening and closing a definition, repaints, Step view, the setting.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const OUT = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || detail === undefined ? '' : '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}

const FORBIDDEN = 'code, pre, kbd, a, h1, h2, h3, h4, table, figure, label, strong, summary, .muted, .badge, [data-part="quiz"], [data-part="terms"], [data-part="ask"], [data-part="commands"], [data-part="links"], [data-part="notes"]';

async function open(page, hash) {
  await page.goto(BASE + '#' + hash);
  await page.waitForSelector('.lesson h1');
  await page.waitForTimeout(250);
}

// What the page holds, measured inside the page.
const audit = (forbidden) => {
  const buttons = [...document.querySelectorAll('.lesson button.term')];
  const index = GG.terms.buildIndex(GG.data.lessons, GG.app.order);
  const lessonId = location.hash.slice(1);
  const perPart = new Map();
  let dupInPart = 0, unknown = 0, wrongAttrs = 0;
  for (const b of buttons) {
    const part = b.closest('.part'), key = b.getAttribute('data-term');
    if (!perPart.has(part)) perPart.set(part, new Set());
    if (perPart.get(part).has(key)) dupInPart++;
    perPart.get(part).add(key);
    if (!GG.terms.pick(index, key, lessonId)) unknown++;
    if (b.type !== 'button' || b.getAttribute('aria-expanded') !== 'false' || !b.textContent.trim()) wrongAttrs++;
  }
  const coreCounts = GG.terms.CORE.map(k => buttons.filter(b => b.getAttribute('data-term') === k).length);
  return {
    total: buttons.length,
    inForbidden: buttons.filter(b => b.closest(forbidden)).length,
    outsideParts: buttons.filter(b => !b.closest('.part')).length,
    dupInPart, unknown, wrongAttrs,
    coreMax: Math.max(0, ...coreCounts),
    distinct: new Set(buttons.map(b => b.getAttribute('data-term'))).size,
    overflow: document.documentElement.scrollWidth - innerWidth,
    spoken: [...document.querySelectorAll('.lesson [data-speak]')].map(el => el.textContent).join('\n'),
    words: [...document.querySelectorAll('.lesson .part')].map(p => p.textContent).join(' ').split(/\s+/).length
  };
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('desktop: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|Failed to load resource/.test(m.text())) errors.push('desktop console: ' + m.text()); });

  // ------------------------------------------------------------ where terms are, lesson by lesson
  for (const id of ['basics-remotes', 'intermediate-merge-strategies', 'advanced-secrets-environments', 'expert-supply-chain']) {
    await open(page, id);
    const a = await page.evaluate(audit, FORBIDDEN);
    check(id + ': terms are tappable in the prose', a.total >= 8, a.total);
    check(id + ': none in code, links, headings, tables, bold labels, the quiz or the word list', a.inForbidden === 0 && a.outsideParts === 0, a);
    check(id + ': a term is offered once per part, and a core word once per lesson', a.dupInPart === 0 && a.coreMax <= 1, { dup: a.dupInPart, coreMax: a.coreMax });
    check(id + ': every term button is a real button that knows its definition', a.unknown === 0 && a.wrongAttrs === 0, a);
    check(id + ': no sideways scroll', a.overflow <= 1, a.overflow);
    // Listen reads the same words with term help on and off
    const off = await page.evaluate((f) => { GG.store.setPref('terms', 'off'); GG.terms.refresh(); return { n: document.querySelectorAll('.lesson button.term').length, spoken: [...document.querySelectorAll('.lesson [data-speak]')].map(el => el.textContent).join('\n') }; }, FORBIDDEN);
    const back = await page.evaluate(() => { GG.store.setPref('terms', 'on'); GG.terms.refresh(); return document.querySelectorAll('.lesson button.term').length; });
    check(id + ': what Listen reads is the same with term help on and off', a.spoken === off.spoken && a.spoken.length > 500);
    check(id + ': switching term help off removes every button, and on brings the same ones back', off.n === 0 && back === a.total, { off: off.n, back, was: a.total });
  }

  // ------------------------------------------------------------ every lesson: how many, how fast
  const totals = [], distinct = [];
  let slow = 0, any = { inForbidden: 0, dupInPart: 0, unknown: 0, overflow: 0 };
  const order = await page.evaluate(() => GG.app.order.slice());
  for (const id of order) {
    await open(page, id);
    const a = await page.evaluate(audit, FORBIDDEN);
    totals.push(a.total); distinct.push(a.distinct);
    any.inForbidden += a.inForbidden; any.dupInPart += a.dupInPart; any.unknown += a.unknown; any.overflow += a.overflow > 1 ? 1 : 0;
    const ms = await page.evaluate(() => { const t = performance.now(); GG.store.setPref('terms', 'off'); GG.terms.refresh(); GG.store.setPref('terms', 'on'); GG.terms.refresh(); return performance.now() - t; });
    slow = Math.max(slow, ms);
  }
  const sorted = totals.slice().sort((x, y) => x - y), ds = distinct.slice().sort((x, y) => x - y);
  console.log(`      all ${order.length} lessons: term buttons min ${sorted[0]}, median ${sorted[sorted.length >> 1]}, max ${sorted[sorted.length - 1]}, total ${totals.reduce((x, y) => x + y, 0)}; distinct terms per lesson median ${ds[ds.length >> 1]}; slowest strip-and-rescan ${slow.toFixed(1)} ms`);
  check('all lessons: nothing in a forbidden place, no repeats in a part, no unknown term, no overflow', any.inForbidden === 0 && any.dupInPart === 0 && any.unknown === 0 && any.overflow === 0, any);
  check('all lessons: every lesson has some terms and none is peppered', sorted[0] >= 5 && sorted[sorted.length - 1] <= 60, { min: sorted[0], max: sorted[sorted.length - 1] });
  check('all lessons: scanning a lesson is quick', slow < 120, slow);

  // ------------------------------------------------------------ opening and closing
  await open(page, 'basics-remotes');
  const first = page.locator('.lesson .part.body button.term').first();
  await first.scrollIntoViewIfNeeded();
  const mark = () => page.evaluate(() => [...document.querySelectorAll('.lesson .part h2')].map(h => Math.round(h.getBoundingClientRect().top + scrollY)).join(','));
  const before = await mark();
  await first.click();
  const state1 = await page.evaluate(() => {
    const b = document.querySelector('.lesson button.term[aria-expanded="true"]'), card = document.querySelector('.term-card');
    const r = card.getBoundingClientRect(), br = b.getBoundingClientRect();
    return { next: b.nextElementSibling === card, controls: b.getAttribute('aria-controls') === card.id, role: card.getAttribute('role'), label: card.getAttribute('aria-label'),
      text: card.textContent, below: r.top >= br.bottom - 1, left: r.left, right: r.right, width: innerWidth, cards: document.querySelectorAll('.term-card').length,
      def: GG.plain(GG.terms.pick(GG.terms.buildIndex(GG.data.lessons, GG.app.order), b.getAttribute('data-term'), location.hash.slice(1)).def) };
  });
  check('a click opens the definition straight after its term, in the page and on screen', state1.next && state1.controls && state1.below && state1.cards === 1, state1);
  check('the card is a labelled note that holds the glossary definition', state1.role === 'note' && /^Definition of /.test(state1.label) && state1.text.replace(/\s+/g, ' ').includes(state1.def.replace(/\s+/g, ' ').slice(0, 40)), state1);
  check('the card stays inside the screen', state1.left >= 0 && state1.right <= state1.width, state1);
  check('opening a definition moves nothing else on the page', before === await mark());
  await page.screenshot({ path: OUT + '/check-desktop-open.png' });
  await page.keyboard.press('Escape');
  const state2 = await page.evaluate(() => ({ cards: document.querySelectorAll('.term-card').length, expanded: document.querySelectorAll('button.term[aria-expanded="true"]').length, focus: document.activeElement && document.activeElement.className, hosts: document.querySelectorAll('.term-host').length }));
  check('Escape closes it and puts the keyboard back on the term', state2.cards === 0 && state2.expanded === 0 && state2.focus === 'term' && state2.hosts === 0, state2);
  check('closing moves nothing either', before === await mark());

  await first.click();
  await page.locator('.lesson h1').click();
  check('a click elsewhere closes it', await page.locator('.term-card').count() === 0);
  await first.click();
  await page.locator('.term-card').click({ position: { x: 30, y: 30 } });
  check('a click inside the card keeps it open', await page.locator('.term-card').count() === 1);
  await page.locator('.term-close').click();
  check('the close button closes it and returns focus', await page.locator('.term-card').count() === 0 && await page.evaluate(() => document.activeElement.className === 'term'));
  await first.click();
  await first.click();
  check('a second click on the term closes it', await page.locator('.term-card').count() === 0);
  const second = page.locator('.lesson .part.body button.term').nth(1);
  await first.click();
  await second.click();
  const two = await page.evaluate(() => ({ cards: document.querySelectorAll('.term-card').length, expanded: [...document.querySelectorAll('button.term[aria-expanded="true"]')].length }));
  check('only one definition is open at a time', two.cards === 1 && two.expanded === 1, two);
  await page.keyboard.press('Escape');

  // ------------------------------------------------------------ Listen and copy see the sentence, not the card
  await first.click();
  const heard = await page.evaluate(() => {
    const listen = [...document.querySelectorAll('.lesson-tools button')].find(b => /Listen/.test(b.textContent));
    listen.hidden = false;
    GG.speech.speak = (lines) => { window.__heard = lines.join('\n'); };
    listen.click();
    return { text: window.__heard || '', cards: document.querySelectorAll('.term-card').length };
  });
  check('pressing Listen with a card open reads the lesson, not the card', heard.text.length > 500 && !/Open the glossary/.test(heard.text) && heard.cards === 0, { length: heard.text.length, cards: heard.cards });
  const copied = await page.evaluate(() => {
    const b = document.querySelector('.lesson .part.body button.term'), p = b.closest('p, li');
    const sel = getSelection(); sel.removeAllRanges(); sel.selectAllChildren(p);
    const text = sel.toString(); sel.removeAllRanges();
    return { has: text.replace(/\s+/g, ' ').includes(b.textContent), same: text.replace(/\s+/g, ' ').trim() === p.textContent.replace(/\s+/g, ' ').trim(), select: getComputedStyle(b).userSelect };
  });
  check('a selected sentence still includes its terms when copied', copied.has && copied.same, copied);

  // ------------------------------------------------------------ keyboard only
  const tabbed = await page.evaluate(() => {
    // put the keyboard on whatever comes just before the first term in a lesson section
    const term = document.querySelector('.lesson .part.body button.term');
    const all = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(el => !el.disabled && el.offsetParent !== null && el.tabIndex >= 0);
    const at = all.indexOf(term);
    all[at - 1].focus();
    return at > 0;
  });
  await page.keyboard.press('Tab');
  check('Tab reaches a term like any other control', tabbed && await page.evaluate(() => document.activeElement === document.querySelector('.lesson .part.body button.term')));
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + ' ' + s.outlineWidth; });
  check('a focused term shows a focus ring', /solid|auto/.test(ring) && !/ 0px/.test(ring), ring);
  await page.keyboard.press('Enter');
  check('Enter opens the definition', await page.locator('.term-card').count() === 1);
  await page.keyboard.press('Tab');
  check('the next Tab stop is inside the card', await page.evaluate(() => !!document.activeElement.closest('.term-card')));
  await page.keyboard.press('Escape');
  check('Escape from inside the card closes it and returns to the term', await page.locator('.term-card').count() === 0 && await page.evaluate(() => document.activeElement === document.querySelector('.lesson .part.body button.term')));
  await page.keyboard.press('Space');
  check('Space opens it too', await page.locator('.term-card').count() === 1);
  for (let i = 0; i < 6 && await page.locator('.term-card').count(); i++) await page.keyboard.press('Tab');
  check('tabbing on past the card closes it, so it never hides the focused control', await page.locator('.term-card').count() === 0);

  // ------------------------------------------------------------ definitions from other lessons, and the links in the card
  await open(page, 'advanced-secrets-environments');
  const foreign = await page.evaluate(() => {
    const index = GG.terms.buildIndex(GG.data.lessons, GG.app.order), here = location.hash.slice(1);
    const b = [...document.querySelectorAll('.lesson button.term')].find(x => GG.terms.pick(index, x.getAttribute('data-term'), here).lesson !== here);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' }); b.click();
    const card = document.querySelector('.term-card'), link = card.querySelector('a[href^="#"]:not([href="#glossary"])');
    const from = GG.terms.pick(index, b.getAttribute('data-term'), here).lesson;
    return { from, href: link && link.getAttribute('href'), title: link && link.textContent, expected: GG.app.lesson(from).title, glossary: !!card.querySelector('a[href="#glossary"]') };
  });
  check('a term taught elsewhere names its lesson and links to it', !!foreign && foreign.href === '#' + foreign.from && foreign.title === foreign.expected && foreign.glossary, foreign);
  const own = await page.evaluate(() => {
    const index = GG.terms.buildIndex(GG.data.lessons, GG.app.order), here = location.hash.slice(1);
    const b = [...document.querySelectorAll('.lesson button.term')].find(x => GG.terms.pick(index, x.getAttribute('data-term'), here).lesson === here);
    if (!b) return null;
    b.click();
    return document.querySelector('.term-card').textContent;
  });
  check('a term taught in this lesson says so', !!own && /Taught in this lesson/.test(own), own);
  await page.locator('.term-card a[href="#glossary"]').click();
  await page.waitForSelector('#gl-q');
  check('the glossary link goes to the glossary, and the card is gone', await page.locator('.term-card').count() === 0 && /glossary/.test(page.url()));

  // ------------------------------------------------------------ parts that repaint
  await open(page, 'basics-remotes');
  const lens = page.locator('.lesson [data-part="lens"]');
  await lens.scrollIntoViewIfNeeded();
  const lensNames = await lens.locator('.seg button').allTextContents();
  let repaint = [];
  for (let i = 0; i < lensNames.length; i++) {
    await lens.locator('.seg button').nth(i).click();
    await page.waitForTimeout(220);
    repaint.push(await page.evaluate(() => {
      const part = document.querySelector('.lesson [data-part="lens"]');
      const index = GG.terms.buildIndex(GG.data.lessons, GG.app.order);
      const text = part.querySelector('.lens-text').textContent;
      const expected = new Set(GG.terms.find(text, index, { lesson: location.hash.slice(1) }).map(h => h.key));
      const got = [...part.querySelectorAll('button.term')].map(b => b.getAttribute('data-term'));
      return { got: got.length, expectedAtMost: expected.size, dup: got.length - new Set(got).size, nested: part.querySelectorAll('button.term button.term, .term-card button.term').length };
    }));
  }
  check('after the lens changes, the new text has its terms, none twice', repaint.every(r => r.dup === 0 && r.nested === 0 && r.got <= r.expectedAtMost) && repaint.some(r => r.got > 0), repaint);
  await lens.locator('button.term').first().click();
  check('a term in redrawn text opens like any other', await page.locator('.term-card').count() === 1);
  await lens.locator('.seg button').nth(0).click();
  await page.waitForTimeout(220);
  check('redrawing the sentence under an open card leaves no stray card', await page.locator('.term-card').count() === 0 && await page.locator('.term-host').count() === 0);
  await lens.locator('input[type=checkbox]').check();
  await page.waitForTimeout(220);
  const four = await page.evaluate(() => { const part = document.querySelector('.lesson [data-part="lens"]'); const got = [...part.querySelectorAll('button.term')].map(b => b.getAttribute('data-term')); return { cards: part.querySelectorAll('.lens-card').length, got: got.length, dup: got.length - new Set(got).size }; });
  check('all four lenses side by side: terms once across the part', four.cards === 4 && four.got > 0 && four.dup === 0, four);
  await lens.locator('input[type=checkbox]').uncheck();
  const howto = page.locator('.lesson [data-part="howto"]');
  await howto.scrollIntoViewIfNeeded();
  const tools = await howto.locator('.seg button').count();
  let toolRuns = [];
  for (let i = 0; i < tools; i++) {
    await howto.locator('.seg button').nth(i).click();
    await page.waitForTimeout(220);
    toolRuns.push(await page.evaluate(() => { const part = document.querySelector('.lesson [data-part="howto"]'); const got = [...part.querySelectorAll('button.term')].map(b => b.getAttribute('data-term')); return { got: got.length, dup: got.length - new Set(got).size, inCode: part.querySelectorAll('code button.term, strong button.term').length }; }));
  }
  check('after the tool changes, the new steps have their terms', toolRuns.every(r => r.dup === 0 && r.inCode === 0) && toolRuns.some(r => r.got > 0), toolRuns);
  const core = await page.evaluate(() => GG.terms.CORE.map(k => document.querySelectorAll('.lesson button.term[data-term="' + k + '"]').length));
  check('after all that redrawing, a core word is still offered at most once in the lesson', core.every(n => n <= 1), core);

  // ------------------------------------------------------------ Step view
  await open(page, 'intermediate-merge-strategies');
  const partsFor = () => page.evaluate(() => { const root = document.querySelector('.lesson'), mode = root.getAttribute('data-mode'); return [...root.querySelectorAll('.part')].filter(p => !p.hidden && (p.getAttribute('data-modes') || '').split(' ').includes(mode)).length; });
  await page.locator('.lesson-tools button', { hasText: 'Step view' }).click();
  await page.waitForTimeout(150);
  const expectedParts = await partsFor();
  const count1 = await page.locator('.stepper .mono').textContent();
  check('Step view counts the same parts as before', count1 === 'Part 1 of ' + expectedParts, count1 + ' vs ' + expectedParts);
  let stepped = 0, opened = 0;
  for (let i = 0; i < 4; i++) {
    await page.locator('.stepper button', { hasText: 'Next' }).click();
    await page.waitForTimeout(120);
    stepped++;
    const term = page.locator('.lesson .part[data-step-on] button.term').first();
    if (await term.count()) {
      await term.click();
      const ok = await page.evaluate(() => { const c = document.querySelector('.term-card'); if (!c) return false; const r = c.getBoundingClientRect(); return r.width > 150 && r.height > 40 && r.left >= 0 && r.right <= innerWidth; });
      if (ok) opened++;
      await page.keyboard.press('Escape');
    }
  }
  check('in Step view a term on the current part opens its card', opened >= 2, { stepped, opened });
  check('the count is unchanged after opening and closing terms', (await page.locator('.stepper .mono').textContent()).endsWith('of ' + expectedParts));
  await page.evaluate(() => { GG.store.setPref('terms', 'off'); GG.terms.refresh(); });
  check('and it is the same count with term help off', await partsFor() === expectedParts);
  await page.evaluate(() => { GG.store.setPref('terms', 'on'); GG.terms.refresh(); });
  await page.locator('.lesson-tools button', { hasText: 'Step view' }).click();

  // ------------------------------------------------------------ the setting
  await open(page, 'basics-remotes');
  const withHelp = await page.locator('.lesson button.term').count();
  await page.click('#btn-display');
  await page.waitForSelector('dialog#prefs[open]');
  const field = page.locator('dialog#prefs fieldset', { hasText: 'Term help' });
  check('Display and reading has a Term help setting, set to On', await field.count() === 1 && await field.locator('button[aria-pressed="true"]').textContent() === 'On');
  await field.locator('button', { hasText: 'Off' }).click();
  check('Off removes the buttons from the lesson behind the dialog at once', await page.locator('.lesson button.term').count() === 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);   // settings are written to storage a moment after they change
  await page.reload();
  await page.waitForSelector('.lesson h1');
  await page.waitForTimeout(250);
  check('Off is remembered after a reload', await page.locator('.lesson button.term').count() === 0);
  await open(page, 'basics-commits');
  check('Off holds on other lessons', await page.locator('.lesson button.term').count() === 0);
  await page.click('#btn-display');
  await page.waitForSelector('dialog#prefs[open]');
  await page.locator('dialog#prefs fieldset', { hasText: 'Term help' }).locator('button', { hasText: 'On' }).click();
  await page.keyboard.press('Escape');
  check('On brings them back without a reload', await page.locator('.lesson button.term').count() > 0);
  await open(page, 'basics-remotes');
  check('and the first lesson has the same terms as before', await page.locator('.lesson button.term').count() === withHelp);

  // ------------------------------------------------------------ the rest of the guide is untouched
  await page.goto(BASE + '#lab-merge-conflict');
  await page.waitForSelector('section.term');
  const lab = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('section.term')); return { display: s.display, border: s.borderTopWidth, deco: s.textDecorationLine, cursor: s.cursor, overflow: s.overflow, terms: document.querySelectorAll('button.term').length }; });
  check('the practice lab\'s terminal keeps its own look (it shares a class name)', lab.display !== 'inline' && lab.border === '1px' && lab.deco === 'none' && lab.cursor !== 'help' && lab.overflow === 'hidden' && lab.terms === 0, lab);
  for (const hash of ['home', 'glossary', 'cards', 'workflow', 'drills', 'progress']) {
    await page.goto(BASE + '#' + hash);
    await page.waitForSelector('main h1');
    await page.waitForTimeout(120);
    if (await page.locator('button.term').count()) check('no term buttons outside lessons (' + hash + ')', false);
  }
  check('no term buttons outside lessons', true);

  // dark and high-contrast: a look for the person running this
  await open(page, 'basics-remotes');
  await page.evaluate(() => { GG.store.setPref('theme', 'dark'); GG.app.applyPrefs(); });
  const dterm = page.locator('.lesson .part.body button.term').first();
  await dterm.scrollIntoViewIfNeeded();
  await dterm.click();
  await page.screenshot({ path: OUT + '/check-desktop-dark.png' });
  const dark = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.term-card')), b = getComputedStyle(document.querySelector('button.term')); return { bg: c.backgroundColor, ink: c.color, underline: b.textDecorationLine + ' ' + b.textDecorationStyle }; });
  check('the card follows the theme', dark.bg !== 'rgb(255, 255, 255)' && dark.bg !== dark.ink, dark);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { GG.store.setPref('theme', 'light'); GG.store.setPref('contrast', 'more'); GG.app.applyPrefs(); });
  await dterm.click();
  await page.screenshot({ path: OUT + '/check-desktop-contrast.png' });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { GG.store.setPref('contrast', 'normal'); GG.store.setPref('theme', 'auto'); GG.app.applyPrefs(); });

  // ------------------------------------------------------------ phone
  const pctx = await browser.newContext({ ...devices['iPhone 15'] });
  const phone = await pctx.newPage();
  phone.on('pageerror', e => errors.push('phone: ' + e.message));
  for (const id of ['basics-pull-requests', 'advanced-actions-fundamentals', 'expert-git-internals']) {
    await open(phone, id);
    const a = await phone.evaluate(audit, FORBIDDEN);
    check('phone ' + id + ': terms present, well placed, no sideways scroll', a.total >= 8 && a.inForbidden === 0 && a.dupInPart === 0 && a.overflow <= 1, { total: a.total, bad: a.inForbidden, dup: a.dupInPart, overflow: a.overflow });
  }
  // open several terms in different kinds of container and make sure each card fits the screen
  const fits = await phone.evaluate(async () => {
    const out = [];
    const pickFrom = (sel) => [...document.querySelectorAll(sel)].slice(0, 2);
    const targets = [...pickFrom('.lesson .part.body p > button.term'), ...pickFrom('.lesson li button.term'), ...pickFrom('.lesson .callout button.term'), ...pickFrom('.lesson [data-part="pitfalls"] button.term')];
    for (const b of targets) {
      b.scrollIntoView({ block: 'center' });
      b.click();
      await new Promise(r => setTimeout(r, 60));
      const c = document.querySelector('.term-card'); if (!c) { out.push({ none: b.textContent }); continue; }
      const r = c.getBoundingClientRect(), br = b.getBoundingClientRect();
      out.push({ term: b.textContent, host: b.closest('p, li, .body').tagName, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), below: r.top >= br.bottom - 1, page: document.documentElement.scrollWidth - innerWidth });
      b.click();
    }
    return { out, vw: innerWidth };
  });
  check('phone: every card opens under its term, inside the screen, in paragraphs, lists and callouts', fits.out.length >= 4 && fits.out.every(o => !o.none && o.left >= 0 && o.right <= fits.vw && o.width >= 200 && o.below && o.page <= 1), fits);
  const pterm = phone.locator('.lesson .part.body button.term').first();
  await pterm.scrollIntoViewIfNeeded();
  await phone.evaluate(() => window.scrollBy(0, -160));
  await pterm.tap();
  await phone.waitForTimeout(120);
  check('phone: a tap opens the definition', await phone.locator('.term-card').count() === 1);
  const close = await phone.evaluate(() => { const b = document.querySelector('.term-close').getBoundingClientRect(); return { w: b.width, h: b.height }; });
  check('phone: the close button is a full-size touch target', close.w >= 24 && close.h >= 24, close);
  await phone.screenshot({ path: OUT + '/check-phone-open.png' });
  await phone.locator('.lesson h1').scrollIntoViewIfNeeded();
  await phone.locator('.lesson h1').tap();
  check('phone: a tap elsewhere closes it', await phone.locator('.term-card').count() === 0);
  // Step view on the phone
  const stepBtn = phone.getByRole('button', { name: 'Step view', exact: true });
  await stepBtn.scrollIntoViewIfNeeded();
  await stepBtn.tap();
  await phone.waitForTimeout(150);
  await phone.locator('.stepper button', { hasText: 'Next' }).tap();
  await phone.locator('.stepper button', { hasText: 'Next' }).tap();
  await phone.waitForTimeout(150);
  const sterm = phone.locator('.lesson .part[data-step-on] button.term').first();
  if (await sterm.count()) {
    await sterm.scrollIntoViewIfNeeded();
    await sterm.tap();
    await phone.waitForTimeout(900);   // the page glides the card into view
    const vis = await phone.evaluate(() => { const c = document.querySelector('.term-card'); if (!c) return null; const r = c.getBoundingClientRect(); const bar = document.querySelector('.stepper').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(bar.top), vh: innerHeight, left: r.left, right: r.right, vw: innerWidth }; });
    check('phone, Step view: the card is brought into view above the Back and Next bar', !!vis && vis.left >= 0 && vis.right <= vis.vw && vis.top >= 0 && vis.bottom <= vis.barTop + 2, vis);
    await phone.screenshot({ path: OUT + '/check-phone-step.png' });
    await phone.keyboard.press('Escape');
  } else check('phone, Step view: a part with a term to try', false, 'no term on the third part');
  check('phone: no sideways scroll at the end', await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);

  check('no page errors on either device', errors.length === 0, errors.slice(0, 5));
  console.log(`\n${pass} of ${pass + fail} checks passed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(2); });
