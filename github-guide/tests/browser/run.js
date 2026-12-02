// Runs the guide's browser checks: serves the built site on a spare port and
// drives it in a real browser, suite after suite.
//
//   python3 github-guide/tools/build.py --strict --offline
//   node github-guide/tests/browser/run.js            every suite
//   node github-guide/tests/browser/run.js lab notes  only suites whose name contains a word
//   node github-guide/tests/browser/run.js --verbose  also print the checks that pass
//
// Needs Playwright with Chromium (see README.md in this folder). Exits 1 if
// any check fails, a suite crashes, or a suite reports nothing.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const DIST = path.join(__dirname, '..', '..', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };

const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const verbose = process.argv.includes('--verbose');

if (!fs.existsSync(path.join(DIST, 'index.html')) || !fs.existsSync(path.join(DIST, 'offline.html'))) {
  console.error('The built site is missing. Run:  python3 github-guide/tools/build.py --strict --offline');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(DIST, path.normalize(rel));
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }   // nothing outside the built site
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

function runSuite(file, env) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, file)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('close', code => {
      const total = /(\d+) of (\d+) checks passed/.exec(out);
      const routes = /routes checked: (\d+) x (\d+) viewports[\s\S]*no problems found/.exec(out);
      let passed = 0, all = 0;
      if (total) { passed = +total[1]; all = +total[2]; }
      else if (routes) { passed = all = +routes[1] * +routes[2]; }
      const ok = code === 0 && all > 0 && passed === all && !/SCRIPT ERROR/.test(out);
      const lines = out.split('\n');
      const shown = verbose ? lines : lines.filter((l, i) => /^FAIL|SCRIPT ERROR|Error:/.test(l) || (/^ {4,}/.test(l) && /^FAIL/.test(lines[i - 1] || '')));
      if (!ok && !total && !routes) shown.push(...lines.slice(-12));
      resolve({ file, ok, passed, all, seconds: Math.round((Date.now() - started) / 1000), shown: shown.filter(Boolean) });
    });
  });
}

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const env = Object.assign({}, process.env, {
    BASE: 'http://127.0.0.1:' + port + '/index.html',
    DIST,
    SHOTS: process.env.SHOTS || path.join(os.tmpdir(), 'gg-browser-shots')
  });
  const suites = fs.readdirSync(__dirname).filter(f => /^(\d\d-.*|routes)\.js$/.test(f)).sort()
    .filter(f => !words.length || words.some(w => f.includes(w)));
  if (!suites.length) { console.error('No suite matches: ' + words.join(' ')); server.close(); process.exit(1); }

  let passed = 0, all = 0, failed = [];
  for (const file of suites) {
    process.stdout.write(file.padEnd(30));
    const r = await runSuite(file, env);
    console.log((r.ok ? 'ok    ' : 'FAILED') + '  ' + String(r.passed).padStart(4) + ' of ' + String(r.all).padEnd(4) + '  ' + r.seconds + ' s');
    r.shown.forEach(l => console.log('    ' + l));
    passed += r.passed; all += r.all;
    if (!r.ok) failed.push(file);
  }
  console.log('\n' + passed + ' of ' + all + ' browser checks passed in ' + suites.length + ' suites' + (failed.length ? '. Failed: ' + failed.join(', ') : '.'));
  console.log('Screenshots: ' + env.SHOTS);
  server.close();
  process.exit(failed.length ? 1 : 0);
});
