// Notes on a lesson, the notes page, the learning record and both downloads.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const fs = require('fs');

const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
const content = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8'));

const BOM_RE = new RegExp('^' + String.fromCharCode(0xFEFF));
const results = [];
let scope = '';
const check = (name, ok, detail) => results.push({ name: scope + name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });

const NOTE = 'Use <b>git switch</b>, not "checkout".\nSecond line, with a comma.\n\n<img src=x onerror="window.__xss=1">';

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const SMALL_TARGETS = (rootSel) => {
  const out = [];
  document.querySelectorAll(rootSel + ' a[href], ' + rootSel + ' button, ' + rootSel + ' input, ' + rootSel + ' select, ' + rootSel + ' textarea, ' + rootSel + ' summary').forEach(el => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.offsetParent === null) return;
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
    if (inline) return; // links inside sentences are exempt under WCAG 2.5.8
    if (r.width < 24 || r.height < 24) out.push(el.tagName + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.textContent || '').trim().slice(0, 24) + '"');
  });
  return out;
};

const STRUCTURE = (rootSel) => {
  const bad = [];
  document.querySelectorAll(rootSel + ' button, ' + rootSel + ' a[href]').forEach(el => { if (!(el.getAttribute('aria-label') || el.textContent || '').trim()) bad.push('unnamed ' + el.tagName); });
  document.querySelectorAll(rootSel + ' input, ' + rootSel + ' select, ' + rootSel + ' textarea').forEach(el => {
    if (!(el.getAttribute('aria-label') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label'))) bad.push('unlabelled ' + el.tagName + ' ' + el.id);
  });
  let last = 0;
  document.querySelectorAll('main h1, main h2, main h3, main h4').forEach(hd => {
    if (hd.offsetParent === null) return;
    const lv = +hd.tagName[1];
    if (last && lv > last + 1) bad.push('heading jump h' + last + ' to h' + lv + ' at "' + hd.textContent.slice(0, 30) + '"');
    last = lv;
  });
  if (document.querySelectorAll('main h1').length !== 1) bad.push('h1 count ' + document.querySelectorAll('main h1').length);
  return bad;
};

async function scenario(browser, name, contextOptions) {
  scope = name + ': ';
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const go = async (route, sel) => { await page.goto(BASE + '#' + route); await page.waitForSelector(sel); await page.waitForTimeout(150); };
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const toast = async () => (await page.locator('#toast').textContent()).trim();
  const part = 'section[data-part="notes"]';
  const area = part + ' textarea';

  // ------------------------------------------------------------ the notes part in a lesson
  await go('basics-branches', part);
  const shape = await page.evaluate((sel) => {
    const el = document.querySelector(sel), h2 = el.querySelector('h2'), ta = el.querySelector('textarea');
    return {
      cls: el.className, modes: el.getAttribute('data-modes'), labelled: el.getAttribute('aria-labelledby'), h2id: h2 && h2.id, h2: h2 && h2.textContent,
      label: ta && ta.id && (document.querySelector('label[for="' + ta.id + '"]') || {}).textContent, focused: document.activeElement === ta,
      font: getComputedStyle(ta).fontFamily, before: el.nextElementSibling && el.nextElementSibling.getAttribute('data-part'), all: document.querySelectorAll(sel).length
    };
  }, part);
  check('the notes part has the shape of the other parts', /\bpart\b/.test(shape.cls) && /\bstack\b/.test(shape.cls) && shape.modes === 'skim learn do test' && shape.labelled === 'part-notes' && shape.h2id === 'part-notes' && shape.h2 === 'My notes' && shape.all === 1, JSON.stringify(shape));
  check('the notes box is labelled', /notes on this lesson/i.test(shape.label || ''), shape.label);
  check('opening a lesson does not move focus into the notes box', shape.focused === false);
  check('notes use the reading typeface, not the code typeface', !/Mono/i.test(shape.font.split(',')[0]), shape.font);

  for (const mode of ['Skim', 'Do', 'Test', 'Learn']) {
    await page.locator('.lesson-tools .seg button', { hasText: new RegExp('^' + mode + '$') }).click();
    check('the notes part shows in ' + mode + ' mode', await page.locator(part).isVisible());
  }

  await page.fill(area, NOTE);
  check('typing does not claim to be saved before it is', (await page.locator(part + ' [role="status"]').textContent()) === '');
  await page.waitForFunction((sel) => document.querySelector(sel + ' [role="status"]').textContent === 'Saved', part, { timeout: 4000 }).catch(() => {});
  check('a note saves by itself shortly after typing stops', (await page.locator(part + ' [role="status"]').textContent()) === 'Saved', await page.locator(part + ' [role="status"]').textContent());
  check('the saved note is exactly what was typed', await page.evaluate(() => GG.store.note('basics-branches').text) === NOTE);
  check('no sideways scroll in the lesson', await overflow() <= 1, await overflow());
  const smallInPart = await page.evaluate(SMALL_TARGETS, part);
  check('controls in the notes part are at least 24px', smallInPart.length === 0, smallInPart.join(' | '));
  await page.locator(part).scrollIntoViewIfNeeded();
  await page.screenshot({ path: SHOTS + '/' + name + '-lesson-notes.png' });

  await page.waitForTimeout(400);   // let the store write to the browser
  await page.reload();
  await page.waitForSelector(area);
  check('the note is still there after a reload', await page.inputValue(area) === NOTE, JSON.stringify(await page.inputValue(area)).slice(0, 80));

  // a note typed and then left at once (no pause) is saved on the way out
  await go('basics-commits', area);
  await page.fill(area, 'left in a hurry');
  await page.evaluate(() => { window.location.hash = 'notes'; });
  await page.waitForSelector('.notes-page');
  check('leaving the lesson straight after typing still saves the note', await page.evaluate(() => (GG.store.note('basics-commits') || {}).text) === 'left in a hurry');

  // Step view: the notes part is one more step
  await go('basics-branches', part);
  await page.locator('.lesson-tools button', { hasText: /^Step view$/ }).click();
  let reached = false, steps = 0;
  for (let i = 0; i < 30 && !reached; i++) {
    reached = (await page.locator('.stepper .stepper-title').textContent()) === 'My notes';
    if (!reached) { const next = page.locator('.stepper button.primary'); if (await next.isDisabled()) break; await next.click(); steps++; }
  }
  check('in Step view the notes part is one of the steps', reached && await page.locator(area).isVisible() && await page.evaluate((sel) => document.querySelector(sel).hasAttribute('data-step-on'), part), 'after ' + steps + ' steps');
  check('in Step view the note is the saved one', await page.inputValue(area) === NOTE);
  await page.locator('.lesson-tools button', { hasText: /^Step view$/ }).click();

  // a note arriving from another device
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); GG.store.mergeIn({ notes: { 'basics-branches': { text: 'from the laptop', t: Date.now() + 60000 } } }); });
  check('a newer note from another device appears in the open box', await page.inputValue(area) === 'from the laptop' && /other device/.test(await page.locator(part + ' [role="status"]').textContent()));
  await page.locator(area).focus();
  await page.keyboard.type(' and more');
  await page.evaluate(() => { GG.store.mergeIn({ notes: { 'basics-branches': { text: 'a second arrival', t: Date.now() + 120000 } } }); });
  check('an arrival never overwrites what is being typed', await page.inputValue(area) === 'from the laptop and more', await page.inputValue(area));
  await page.fill(area, NOTE);
  await page.locator(area).blur();
  check('leaving the box saves at once', await page.evaluate(() => GG.store.note('basics-branches').text) === NOTE);

  // ------------------------------------------------------------ the notes page
  await go('notes', '.notes-page');
  const cards = await page.evaluate(() => Array.from(document.querySelectorAll('.note-card')).map(c => ({
    title: c.querySelector('h3').textContent, href: (c.querySelector('h3 a') || {}).hash, text: c.querySelector('.note-text').textContent,
    kids: c.querySelector('.note-text').children.length, ws: getComputedStyle(c.querySelector('.note-text')).whiteSpace, time: (c.querySelector('time') || {}).dateTime, roundel: (c.querySelector('.roundel') || {}).textContent
  })));
  check('each note is listed with its lesson, in curriculum order', cards.length === 2 && cards[0].title === content.lessons['basics-commits'].title && cards[1].title === content.lessons['basics-branches'].title && cards[1].href === '#basics-branches' && cards[1].roundel === 'B', JSON.stringify(cards.map(c => c.title)));
  check('a note is shown as text, exactly as typed, line breaks kept', cards[1] && cards[1].text === NOTE && cards[1].kids === 0 && /pre-wrap/.test(cards[1].ws), JSON.stringify(cards[1]));
  check('markup typed into a note is never run', await page.evaluate(() => window.__xss === undefined && !document.querySelector('.notes-page img')));
  check('each note says when it was last edited', /^\d{4}-\d{2}-\d{2}$/.test((cards[1] || {}).time || ''), (cards[1] || {}).time);
  check('with nothing finished, the record says so', /Nothing recorded yet/.test(await page.locator('.notes-page').textContent()) && await page.locator('.record-table').count() === 0);
  check('the page says once what the minutes are and are not', (await page.locator('.notes-page').textContent()).match(/not a stopwatch/g).length === 1 && /not a certificate/.test(await page.locator('.notes-page').textContent()));

  // ------------------------------------------------------------ finishing things adds rows
  await go('basics-branches', '.lesson-nav');
  await page.locator('.lesson-nav button', { hasText: 'Mark lesson complete' }).click();

  await go('lab-branching', '.lab-step');
  for (let guard = 0; guard < 60; guard++) {
    if (await page.locator('.lab-step h2', { hasText: 'You finished the lab' }).count()) break;
    const title = await page.locator('.lab-step h2').textContent();
    const n = await page.locator('.suggest .chip').count();
    for (let i = 0; i < n; i++) {
      if ((await page.locator('.lab-step h2').textContent()) !== title) break;
      await page.locator('.suggest .chip').nth(i).click();
    }
  }
  check('the lab was finished through the interface', await page.locator('.lab-step h2', { hasText: 'You finished the lab' }).count() === 1);

  await go('drill-leaked-secret', 'fieldset.q');
  for (let i = 0; i < 8; i++) {
    if (await page.locator('h2', { hasText: 'best choices' }).count()) break;
    await page.locator('fieldset.q .choice').first().click();
    await page.locator('button', { hasText: /Next decision|See the debrief/ }).click();
  }
  check('the drill was finished through the interface', await page.locator('h2', { hasText: 'best choices' }).count() === 1);

  await go('notes', '.record-table');
  const table = await page.evaluate(() => Array.from(document.querySelectorAll('.record-table tbody tr')).map(tr => Array.from(tr.cells).map(td => td.textContent.trim())));
  const lessonMin = content.lessons['basics-branches'].minutes, labMin = content.labs.find(l => l.id === 'lab-branching').minutes, drill = content.drills.find(d => d.id === 'drill-leaked-secret');
  check('three things finished make three rows, newest first', table.length === 3 && /^Drill/.test(table[0][1]) && /^Lab/.test(table[1][1]) && /^Lesson/.test(table[2][1]), JSON.stringify(table));
  check('each row carries its title and the guide\'s minutes', table.length === 3 && table[2][1].includes(content.lessons['basics-branches'].title) && +table[2][2] === lessonMin && table[1][1].includes('Branch, commit, switch back') && +table[1][2] === labMin && table[0][1].includes(drill.title) && +table[0][2] === drill.minutes, JSON.stringify(table.map(r => [r[1].slice(0, 30), r[2]])) + ' expected ' + [drill.minutes, labMin, lessonMin]);
  check('a drill row says how it went', /best choice at \d of \d steps/.test((table[0] || [])[3] || ''), (table[0] || [])[3]);
  const today = await page.evaluate(() => GG.record.isoDate(Date.now()));
  check('rows are dated today, in machine-readable form too', await page.evaluate((d) => Array.from(document.querySelectorAll('.record-table time')).every(t => t.dateTime === d), today));
  const tiles = await page.evaluate(() => Array.from(document.querySelectorAll('.notes-page .tile')).map(t => t.textContent.replace(/\s+/g, ' ')));
  check('totals add up', tiles.length === 3 && tiles[0].startsWith('3') && tiles[1].startsWith(String(lessonMin + labMin + drill.minutes)) && tiles[2].startsWith('1'), JSON.stringify(tiles));
  check('a row links back to what was finished', await page.evaluate(() => Array.from(document.querySelectorAll('.record-table tbody a')).map(a => a.hash).join(',')) === '#drill-leaked-secret,#lab-branching,#basics-branches');
  const region = await page.evaluate(() => { const w = document.querySelector('.notes-page .table-wrap'); return { tab: w.tabIndex, role: w.getAttribute('role'), label: w.getAttribute('aria-label'), inner: w.scrollWidth - w.clientWidth, overflowX: getComputedStyle(w).overflowX, heads: Array.from(w.querySelectorAll('th')).map(t => t.textContent + ':' + t.scope).join(',') }; });
  check('the table sits in its own labelled, keyboard-reachable scroll region', region.tab === 0 && region.role === 'region' && !!region.label && region.overflowX === 'auto' && region.heads === 'Date:col,What:col,Minutes:col,Detail:col', JSON.stringify(region));
  const cols = await page.evaluate(() => {
    const tr = document.querySelector('.record-table tbody tr'), wrap = document.querySelector('.notes-page .table-wrap');
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none';
    return { detailCol: shown(tr.querySelector('td.detail')), detailHead: shown(document.querySelector('.record-table th.detail')), inline: shown(tr.querySelector('.record-detail-inline')), whatWidth: Math.round(tr.cells[1].getBoundingClientRect().width), inner: wrap.scrollWidth - wrap.clientWidth };
  });
  check('the detail shows once: its own column on a wide screen, under the title on a narrow one', cols.detailCol !== cols.inline && cols.detailCol === cols.detailHead && cols.detailCol === (name === 'desktop'), JSON.stringify(cols));
  check('the title column keeps room to be read', cols.whatWidth >= 150, JSON.stringify(cols));
  await page.locator('.notes-page .table-wrap').scrollIntoViewIfNeeded();
  await page.screenshot({ path: SHOTS + '/' + name + '-record-table.png' });
  check('the page itself never scrolls sideways', await overflow() <= 1, await overflow());
  const structure = await page.evaluate(STRUCTURE, '.notes-page');
  check('headings in order, every control named', structure.length === 0, structure.join(' | '));
  const small = await page.evaluate(SMALL_TARGETS, '.notes-page');
  check('controls on the page are at least 24px', small.length === 0, small.join(' | '));
  await page.screenshot({ path: SHOTS + '/' + name + '-notes-page.png', fullPage: true });

  // ------------------------------------------------------------ downloads
  const grab = async (label) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('.notes-page button', { hasText: label }).click()]);
    return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
  };
  const md = await grab('Download notes');
  const mdText = md.bytes.toString('utf8');
  check('notes download as a dated Markdown file', md.name === 'github-inside-out-notes-' + today + '.md', md.name);
  check('the Markdown holds each note exactly as typed, under its lesson', mdText.startsWith('# My notes on GitHub Inside Out\n\n2 notes. Downloaded ' + today + '.\n\n## Basics\n\n### ' + content.lessons['basics-commits'].title + '\n') && mdText.includes('\n### ' + content.lessons['basics-branches'].title + '\n\nLast edited ' + today + '.\n\n' + NOTE + '\n'), mdText.slice(0, 200));
  check('the outcome of the notes download is announced', /Notes downloaded as a Markdown file/.test(await toast()), await toast());
  const csv = await grab('Download record');
  const csvText = csv.bytes.toString('utf8');
  const parsed = parseCsv(csvText.replace(BOM_RE, ''));
  check('the record downloads as a dated CSV file', csv.name === 'github-inside-out-learning-record-' + today + '.csv', csv.name);
  check('the CSV starts with the mark Excel needs and uses CR LF', csv.bytes[0] === 0xEF && csv.bytes[1] === 0xBB && csv.bytes[2] === 0xBF && /Detail\r\n/.test(csvText) && !/[^\r]\n/.test(csvText));
  check('the CSV has a header and the three rows, oldest first', parsed.length === 4 && parsed[0].join('|') === 'Date|Type|Title|Track|Minutes|Detail' && parsed[1][1] === 'Lesson' && parsed[2][1] === 'Lab' && parsed[3][1] === 'Drill' && parsed.slice(1).every(r => r.length === 6 && r[0] === today), JSON.stringify(parsed));
  check('the CSV carries titles, tracks and minutes', parsed[1][2] === content.lessons['basics-branches'].title && parsed[1][3] === 'Basics' && +parsed[1][4] === lessonMin && parsed[3][2] === drill.title && +parsed[3][4] === drill.minutes, JSON.stringify(parsed[1]) + JSON.stringify(parsed[3]));
  check('the outcome of the record download is announced', /Record downloaded as a CSV file/.test(await toast()), await toast());

  // ------------------------------------------------------------ text from outside: quoting and formulas, end to end
  const hostile = { app: 'github-inside-out', v: 1, progress: { log: [
    { t: Date.now() - 86400000 * 3, kind: 'lesson', id: '=SUM(1,2)', min: 5 },
    { t: Date.now() - 86400000 * 2, kind: 'lab', id: 'odd "id", with\nnewline', min: 7 }
  ], notes: { 'lesson-that-is-gone': { text: 'An old note, kept.', t: Date.now() - 86400000 } } } };
  await go('progress', '#imp');
  await page.fill('#imp', JSON.stringify(hostile));
  await page.locator('button', { hasText: 'Merge this in' }).click();
  await go('notes', '.record-table');
  const rows2 = await page.evaluate(() => Array.from(document.querySelectorAll('.record-table tbody tr')).map(tr => Array.from(tr.cells).map(td => td.textContent.trim())));
  check('work on content the guide no longer has still shows, by its id', rows2.length === 5 && rows2[4][1].includes('=SUM(1,2)') && rows2[3][1].includes('odd "id", with') && +rows2[4][2] === 5, JSON.stringify(rows2.slice(3)));
  check('a note on a lesson that is gone is kept and says so', /renamed or removed/.test(await page.locator('.note-card').last().textContent()) && (await page.locator('.note-card').last().locator('a[href]').count()) === 0);
  const csv2 = parseCsv((await grab('Download record')).bytes.toString('utf8').replace(BOM_RE, ''));
  check('quotes, commas and line breaks survive the CSV', csv2.length === 6 && csv2[2][2] === 'odd "id", with\nnewline' && csv2[2].length === 6, JSON.stringify(csv2[2]));
  check('a field that looks like a formula is defused in the CSV', csv2[1][2] === "'=SUM(1,2)", JSON.stringify(csv2[1]));
  check('no sideways scroll with the long rows either', await overflow() <= 1, await overflow());

  // ------------------------------------------------------------ the Progress page: link, and what a reset keeps
  await go('progress', '#exp');
  check('the Progress page links to notes and record', await page.locator('main a[href="#notes"]').count() >= 1);
  check('the Progress page says what a reset keeps', /notes and your learning record are kept/i.test(await page.locator('main').textContent()));
  const reset = page.locator('button', { hasText: 'Erase all progress' });
  await reset.click();
  await page.locator('button', { hasText: 'Tap again to erase all progress' }).click();
  const after = await page.evaluate(() => { const p = GG.store.progress(); return { lessons: Object.keys(p.lessons).length, labs: Object.keys(p.labs).length, notes: Object.keys(p.notes).length, log: p.log.length }; });
  check('a reset clears progress and keeps notes and the record', after.lessons === 0 && after.labs === 0 && after.notes === 3 && after.log === 5, JSON.stringify(after));
  check('the reset says so', /notes and record are kept/i.test(await toast()), await toast());

  // ------------------------------------------------------------ removing a note
  await go('basics-commits', area);
  await page.fill(area, '   ');
  await page.locator(area).blur();
  check('emptying the box removes the note, and says so', (await page.locator(part + ' [role="status"]').textContent()) === 'Note removed' && await page.evaluate(() => GG.store.note('basics-commits').text) === '');
  await go('basics-branches', area);
  await page.fill(area, '');
  await page.locator(area).blur();
  await go('notes', '.notes-page');
  check('a removed note is gone from the notes page', await page.evaluate(() => Array.from(document.querySelectorAll('.note-card h3')).map(h => h.textContent).join('|')) === 'lesson-that-is-gone');

  // the limit: counted down near the end, never exceeded
  await go('basics-commits', area);
  await page.fill(area, 'x'.repeat(3990));
  const near = await page.locator(part + ' .xs.muted').textContent();
  await page.locator(area).focus();
  await page.keyboard.type('y'.repeat(30));
  check('near the limit the box counts down, and it stops at the limit', /10 characters left/.test(near) && (await page.inputValue(area)).length === 4000 && /0 characters left/.test(await page.locator(part + ' .xs.muted').textContent()), near);
  await page.fill(area, '');
  await page.locator(area).blur();

  check('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function emptyState(browser) {
  scope = 'empty: ';
  const page = await (await browser.newContext({ ...devices['iPhone 15'] })).newPage();
  await page.goto(BASE + '#notes');
  await page.waitForSelector('.notes-page');
  const text = await page.locator('.notes-page').textContent();
  check('with no notes the page explains where notes are written', /No notes yet/.test(text) && /My notes/.test(text));
  check('the empty page offers a lesson to open', await page.locator('.notes-page a.btn').getAttribute('href') === '#' + content.tracks[0].lessons[0]);
  check('no download buttons with nothing to download', await page.locator('.notes-page button', { hasText: 'Download' }).count() === 0);
  check('the empty page fits a phone', await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1);
  check('headings in order on the empty page', (await page.evaluate(STRUCTURE, '.notes-page')).length === 0, (await page.evaluate(STRUCTURE, '.notes-page')).join(' | '));
  await page.screenshot({ path: SHOTS + '/phone-notes-empty.png' });
}

// Inside a host that manages downloads, the host is asked and each outcome is announced.
async function hosted(browser) {
  scope = 'hosted: ';
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.addInitScript(() => {
    window.__saves = [];
    window.__outcome = 'saved';
    window.claude = { use: (name) => Promise.resolve(name !== 'downloads' ? null : {
      save: (req) => { window.__saves.push({ filename: req.filename, type: typeof req.data, length: req.data.length, first: req.data.charCodeAt(0) });
        return window.__outcome === 'saved' ? Promise.resolve({ status: 'saved' }) : Promise.reject({ code: window.__outcome, message: 'x' }); }
    }) };
  });
  const page = await context.newPage();
  let browserDownload = false;
  page.on('download', () => { browserDownload = true; });
  await page.goto(BASE + '#basics-commits');
  await page.waitForSelector('section[data-part="notes"] textarea');
  await page.fill('section[data-part="notes"] textarea', 'hosted note');
  await page.locator('section[data-part="notes"] textarea').blur();
  await page.locator('.lesson-nav button', { hasText: 'Mark lesson complete' }).click();
  await page.goto(BASE + '#notes');
  await page.waitForSelector('.record-table');
  const toast = async () => (await page.locator('#toast').textContent()).trim();
  await page.locator('.notes-page button', { hasText: 'Download notes' }).click();
  await page.waitForFunction(() => window.__saves.length === 1);
  await page.waitForFunction(() => document.getElementById('toast').textContent !== '');
  const s1 = await page.evaluate(() => window.__saves[0]);
  check('the host is asked to save the notes file', /^github-inside-out-notes-\d{4}-\d{2}-\d{2}\.md$/.test(s1.filename) && s1.type === 'string' && s1.first === 35, JSON.stringify(s1));
  check('saved is announced', /Notes downloaded/.test(await toast()), await toast());
  await page.evaluate(() => { window.__outcome = 'declined'; });
  await page.locator('.notes-page button', { hasText: 'Download record' }).click();
  await page.waitForFunction(() => window.__saves.length === 2);
  await page.waitForFunction(() => /cancelled/.test(document.getElementById('toast').textContent));
  const s2 = await page.evaluate(() => window.__saves[1]);
  check('the host is asked to save the record file, with the Excel mark', /^github-inside-out-learning-record-\d{4}-\d{2}-\d{2}\.csv$/.test(s2.filename) && s2.first === 0xFEFF, JSON.stringify(s2));
  check('a declined download is announced as cancelled', /Download cancelled/.test(await toast()), await toast());
  await page.evaluate(() => { window.__outcome = 'unavailable'; });
  await page.locator('.notes-page button', { hasText: 'Download record' }).click();
  await page.waitForFunction(() => /did not go through/.test(document.getElementById('toast').textContent));
  check('a failed download is announced, with reassurance', /still safe in the guide/.test(await toast()), await toast());
  check('inside a host the browser is not asked to download behind its back', browserDownload === false);
  await context.close();
}

// Where the host keeps progress with the account, notes and the record travel with it.
async function synced(browser) {
  scope = 'synced: ';
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.addInitScript(() => {
    const calls = (window.__calls = { set: [], path: null });
    const t = Date.now() - 3600000;
    const stored = { v: 1, progress: { lessons: {}, cards: [], drills: {}, labs: {}, placement: null, t: t,
      notes: { 'basics-remotes': { text: 'Written on the laptop.', t: t } }, log: [{ t: t, kind: 'lesson', id: 'basics-commits', min: 12 }] } };
    const caps = {
      user: { id: () => Promise.resolve('u_test') },
      db: { doc: (path) => { calls.path = path; return { get: () => Promise.resolve({ exists: true, data: () => stored }), set: (body) => { calls.set.push(JSON.parse(JSON.stringify(body))); return Promise.resolve(); } }; } }
    };
    window.claude = { use: (name) => Promise.resolve(caps[name] || null) };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '#notes');
  await page.waitForSelector('.notes-page');
  await page.waitForFunction(() => /with your account/.test(document.querySelector('.notes-page').textContent), null, { timeout: 5000 }).catch(() => {});
  const text = await page.locator('.notes-page').textContent();
  check('the page says notes and record are saved with the account', /with your account/.test(text));
  check('a note written on another device shows up', /Written on the laptop\./.test(text) && await page.locator('.note-card').count() === 1);
  check('a lesson finished on another device is in the record', await page.locator('.record-table tbody tr').count() === 1);
  await page.goto(BASE + '#basics-remotes');
  await page.waitForSelector('section[data-part="notes"] textarea');
  check('the lesson opens with the note from the other device', await page.inputValue('section[data-part="notes"] textarea') === 'Written on the laptop.');
  const edited = 'Edited on the phone: "quotes", commas, <tags>.';
  await page.fill('section[data-part="notes"] textarea', edited);
  await page.locator('section[data-part="notes"] textarea').blur();
  await page.waitForFunction((want) => window.__calls.set.some(b => b.progress && b.progress.notes && b.progress.notes['basics-remotes'] && b.progress.notes['basics-remotes'].text === want), edited, { timeout: 9000 }).catch(() => {});
  const sent = await page.evaluate(() => window.__calls.set[window.__calls.set.length - 1]);
  check('an edited note is sent to the account, as written', !!sent && sent.progress.notes['basics-remotes'].text === edited && Array.isArray(sent.progress.log) && sent.progress.log.length === 1, JSON.stringify(sent && sent.progress && sent.progress.notes));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  await synced(browser);
  await emptyState(browser);
  await scenario(browser, 'desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
  await scenario(browser, 'phone', { ...devices['iPhone 15'] });
  await hosted(browser);
  await browser.close();
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.ok || !r.detail ? '' : '\n        ' + r.detail.slice(0, 600)));
  }
  console.log('\n' + (results.length - failed) + ' of ' + results.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(2); });
