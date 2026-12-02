// Browser playtest: title -> quick race -> countdown -> racing with keys,
// pause/resume, and a check that every request stays local.
// Usage: node tools/playtest.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAME_DIR = path.join(ROOT, 'game');
const CHROME = path.join(process.env.HOME, 'workspace/makefun/browsers/chrome-headless-shell-linux64/chrome-headless-shell');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures.push(name);
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const fp = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!fp.startsWith(GAME_DIR)) { res.writeHead(403); res.end(); return; }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=9334', '--window-size=1280,720', '--user-data-dir=/tmp/apex-playtest', 'about:blank'],
  { stdio: 'ignore' });
try {
  let targets = null;
  for (let i = 0; i < 40; i++) {
    try { targets = await (await fetch('http://127.0.0.1:9334/json')).json(); break; }
    catch { await sleep(250); }
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const requests = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method === 'Network.requestWillBeSent') {
      requests.push(msg.params.request.url);
    }
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result?.value;
  };
  const click = async (x, y) => {
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const key = async (type, k, code, vk) => {
    await call('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk });
  };

  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  await sleep(2500);
  let g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('title screen loads', g.screen === 'title', JSON.stringify(g).slice(0, 160));
  check('attract race running', g.phase === 'racing' || g.phase === 'countdown');
  check('no page errors on load', (await evalJs('window.__errors.length')) === 0);

  await click(640, 338); // QUICK RACE
  await sleep(400);
  g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('quick race -> track select', g.screen === 'tracks', g.screen);

  await click(270, 300); // Harbour Loop RACE HERE
  await sleep(1200);
  g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('race starts (countdown)', g.screen === 'race' && (g.phase === 'countdown' || g.phase === 'racing'), `${g.screen}/${g.phase}`);

  // Wait for green, then hold Up for 4 s.
  for (let i = 0; i < 20 && g.phase !== 'racing'; i++) {
    await sleep(500);
    g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  }
  check('green light reached', g.phase === 'racing', g.phase);
  await key('keyDown', 'ArrowUp', 'ArrowUp', 38);
  await sleep(4000);
  await key('keyUp', 'ArrowUp', 'ArrowUp', 38);
  g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('player accelerates with ArrowUp', g.speed > 60, `speed=${g.speed}`);
  check('player moved along track', g.cars.find((c) => c.name === 'You').dist > 500, JSON.stringify(g.cars.find((c) => c.name === 'You')));
  check('HUD shows lap/place', g.lap >= 1 && g.place >= 1 && g.place <= 8);

  await key('keyDown', 'p', 'KeyP', 80);
  await key('keyUp', 'p', 'KeyP', 80);
  await sleep(300);
  g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('P pauses', g.screen === 'pause', g.screen);
  await click(640, 298); // RESUME
  await sleep(300);
  g = JSON.parse(await evalJs('JSON.stringify(window.__game())'));
  check('resume works', g.screen === 'race', g.screen);

  await key('keyDown', 'r', 'KeyR', 82);
  await key('keyUp', 'r', 'KeyR', 82);
  await sleep(300);
  check('R reset does not error', (await evalJs('window.__errors.length')) === 0);

  const external = requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && u !== 'about:blank');
  check('only local requests', external.length === 0, `${requests.length} requests, external: ${external.join(', ')}`);
  console.log('requests:', [...new Set(requests)].join('\n  '));
  const errs = await evalJs('JSON.stringify(window.__errors)');
  check('zero page errors at end', errs === '[]', errs);
  ws.close();
} finally {
  chrome.kill('SIGKILL');
  server.close();
}
console.log(failures.length === 0 ? 'PLAYTEST OK' : `PLAYTEST FAILURES: ${failures.join(', ')}`);
process.exit(failures.length === 0 ? 0 : 1);
