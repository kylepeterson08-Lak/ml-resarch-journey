// Every route on a desktop and a phone screen: it must draw, without errors and without sideways scrolling.
// Run with:  node github-guide/tests/browser/run.js   (see README.md in this folder)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const DIST = process.env.DIST || require('path').join(__dirname, '..', '..', 'dist');
const SHOTS = process.env.SHOTS || require('path').join(require('os').tmpdir(), 'gg-browser-shots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const content = JSON.parse(fs.readFileSync(DIST + '/data/content.json', 'utf8'));

(async () => {
  const browser = await chromium.launch();
  const problems = [];
  const routes = ['home', 'today', 'lab', 'capstone', 'workflow', 'drills', 'cards', 'cheatsheet', 'glossary', 'notes', 'progress', 'placement', 'about']
    .concat(content.tracks.map(t => 'track-' + t.id))
    .concat(Object.keys(content.lessons))
    .concat(content.labs.map(l => l.id))
    .concat(content.drills.map(d => d.id));

  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 860 } }], ['phone', { ...devices['iPhone 13'] }]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') problems.push(`[${name}] console: ${m.text()}`); });
    page.on('pageerror', e => problems.push(`[${name}] pageerror: ${e.message}`));
    await page.goto(BASE + '#home');
    await page.waitForSelector('.map', { timeout: 10000 });
    for (const r of routes) {
      await page.evaluate(route => { location.hash = route; }, r);
      await page.waitForTimeout(60);
      const info = await page.evaluate(() => ({
        h1: (document.querySelector('main h1') || {}).textContent || '',
        broke: /hit a problem/.test(document.querySelector('main').textContent),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }));
      if (info.broke) problems.push(`[${name}] ${r}: view crashed`);
      if (!info.h1) problems.push(`[${name}] ${r}: no h1`);
      if (info.overflow > 1) problems.push(`[${name}] ${r}: page scrolls sideways by ${info.overflow}px`);
    }
    for (const r of ['home', 'intermediate-merge-conflicts', 'lab-merge-conflict', 'track-intermediate', 'cards', 'cheatsheet', 'about']) {
      await page.evaluate(route => { location.hash = route; }, r);
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${SHOTS}/${name}-${r}.png`, fullPage: r !== 'intermediate-merge-conflicts' && r !== 'about' });
    }
    await ctx.close();
  }
  await browser.close();
  console.log(`routes checked: ${routes.length} x 2 viewports`);
  console.log(problems.length ? problems.slice(0, 60).join('\n') : 'no problems found');
  if (problems.length > 60) console.log(`... and ${problems.length - 60} more`);
})();
