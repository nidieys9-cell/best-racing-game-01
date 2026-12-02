// Headless screenshot capture for APEX GRAND TOUR.
// Serves game/ on localhost, drives chrome-headless-shell over CDP,
// waits for window.__shotReady, captures 1280x720 JPEG quality 85.
// Usage: node tools/shots.mjs [shot...]  (default: all four)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAME_DIR = path.join(ROOT, 'game');
const SHOTS_DIR = path.join(ROOT, 'screenshots');
const CHROME = path.join(process.env.HOME, 'workspace/makefun/browsers/chrome-headless-shell-linux64/chrome-headless-shell');
const ALL = [
  ['cover', '1-cover.jpg'],
  ['start', '2-start.jpg'],
  ['night', '3-night.jpg'],
  ['drift', '4-drift.jpg'],
];
const WANTED = process.argv.slice(2);
const JOBS = ALL.filter(([name]) => WANTED.length === 0 || WANTED.includes(name));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      const fp = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
      if (!fp.startsWith(GAME_DIR)) { res.writeHead(403); res.end(); return; }
      fs.readFile(fp, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.events = []; }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  call(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.call('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function captureOne(port, shot, outFile) {
  const dbgPort = 9333;
  const chrome = spawn(CHROME, [
    '--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    `--remote-debugging-port=${dbgPort}`, '--window-size=1280,720',
    `--user-data-dir=/tmp/apex-shot-${shot}`,
    'about:blank',
  ], { stdio: 'ignore' });
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try { targets = await getJson(`http://127.0.0.1:${dbgPort}/json`); break; }
      catch { await sleep(250); }
    }
    if (!targets) throw new Error('chrome devtools did not come up');
    const page = targets.find((t) => t.type === 'page');
    const cdp = new CDP(page.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.call('Page.enable');
    await cdp.call('Runtime.enable');
    await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await cdp.call('Page.navigate', { url: `http://127.0.0.1:${port}/index.html?shot=${shot}&seed=7` });
    const deadline = Date.now() + 180000;
    let ready = false, info = '';
    while (Date.now() < deadline) {
      await sleep(500);
      try {
        ready = await cdp.eval('window.__shotReady === true');
        info = await cdp.eval('window.__shotInfo || ""');
        if (ready) break;
        const g = await cdp.eval('window.__game ? JSON.stringify(window.__game()) : "{}"');
        if (Date.now() % 10000 < 600) console.log(`  [${shot}] waiting: ${g} info=${info}`);
      } catch (e) { /* page still loading */ }
    }
    if (!ready) throw new Error(`shot ${shot} never became ready (last info: ${info})`);
    const game = await cdp.eval('JSON.stringify(window.__game())');
    const errs = await cdp.eval('JSON.stringify(window.__errors || [])');
    console.log(`  [${shot}] ready: ${info} | game=${game} | errors=${errs}`);
    const shot2 = await cdp.call('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOTS_DIR, outFile), Buffer.from(shot2.data, 'base64'));
    const size = fs.statSync(path.join(SHOTS_DIR, outFile)).size;
    console.log(`  [${shot}] saved ${outFile} (${size} bytes)`);
    cdp.close();
    if (size > 256 * 1024) throw new Error(`${outFile} is ${size} bytes, over the 256 KiB cap`);
    return { shot, outFile, size, info };
  } finally {
    chrome.kill('SIGKILL');
  }
}

const { server, port } = await serve();
console.log(`serving game/ on :${port}`);
const results = [];
try {
  for (const [shot, outFile] of JOBS) {
    console.log(`capturing ${shot}...`);
    results.push(await captureOne(port, shot, outFile));
  }
} finally {
  server.close();
}
console.log('done:', JSON.stringify(results.map((r) => `${r.shot}=${r.size}B`)));
