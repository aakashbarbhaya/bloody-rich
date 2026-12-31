import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [, , browser, modulePath] = process.argv;
const source = path => readFileSync(new URL(path, import.meta.url));
const files = new Map([
  ['', ['text/html', source('browser.html')]],
  ['wasm.mjs', ['text/javascript', source('wasm.mjs')]],
  ['bloodyrichtext.wasm', ['application/wasm', readFileSync(modulePath)]],
  ['input.json', ['application/json', source('fixture/input.json')]],
  ['expected.json', ['application/json', source('fixture/expected.json')]],
  ['clusters.json', ['application/json', source('fixture/clusters.json')]],
  ['clusters-expected.json', ['application/json', source('fixture/clusters-expected.json')]],
]);

const mac = process.platform === 'darwin';
const defaults = {
  chrome: mac ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome',
  firefox: mac ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox',
};
const variable = `${browser.toUpperCase()}_BIN`;
const executable = process.env[variable] || defaults[browser];

function launch(profile, url) {
  // A process group of its own lets one signal reach the browser and its helpers.
  const options = { stdio: 'ignore', detached: true };
  if (browser === 'chrome') {
    return spawn(executable, [
      '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--disable-component-update', '--disable-sync', '--proxy-server=127.0.0.1:1',
      `--user-data-dir=${profile}`, url,
    ], options);
  }
  if (browser === 'firefox') {
    writeFileSync(join(profile, 'user.js'), `
      user_pref("network.proxy.type", 1);
      user_pref("network.proxy.http", "127.0.0.1");
      user_pref("network.proxy.http_port", 1);
      user_pref("network.proxy.ssl", "127.0.0.1");
      user_pref("network.proxy.ssl_port", 1);
      user_pref("datareporting.policy.dataSubmissionEnabled", false);
    `);
    return spawn(executable, ['-headless', '-no-remote', '-profile', profile, url], options);
  }
  throw new Error(`Unknown browser ${browser}`);
}

let child;

// A process may already be gone. The process list decides whether the browser stopped.
function signalProcess(pid, signal) {
  try {
    process.kill(pid, signal);
  } catch {}
}

// Search by profile path too, in case a helper has left the process group.
function browserProcesses() {
  const { status, stdout, error } = spawnSync('ps', ['-Aww', '-o', 'pid=,pgid=,command='],
    { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (status !== 0) throw new Error(`Could not list processes: ${error?.message ?? `ps exited ${status}`}`);
  return stdout.split('\n').flatMap(line => {
    const [, pid, group] = line.match(/^\s*(\d+)\s+(\d+)\s/) ?? [];
    return Number(group) === child.pid || line.includes(profile) ? [Number(pid)] : [];
  });
}

async function stopBrowser() {
  if (!child?.pid) return;
  signalProcess(-child.pid, 'SIGTERM');
  browserProcesses().forEach(pid => signalProcess(pid, 'SIGTERM'));
  const started = Date.now();
  for (let left; (left = browserProcesses()).length > 0; await sleep(50)) {
    const waited = Date.now() - started;
    if (waited > 7000) throw new Error(`Could not stop ${browser} processes ${left.join(', ')}`);
    if (waited > 2000) left.forEach(pid => signalProcess(pid, 'SIGKILL'));
  }
}

// Handle signals before creating anything, and until cleanup has finished.
let stopSignal, stop;
const stopped = new Promise((_, reject) => { stop = reject; });
stopped.catch(() => {});
const signals = ['SIGHUP', 'SIGINT', 'SIGTERM'];
function onSignal(signal) {
  stopSignal ??= signal;
  stop(new Error(`Stopped by ${signal}`));
}
for (const signal of signals) process.on(signal, onSignal);

// A fresh URL ties the report to this run. Serve only the five proof files.
const prefix = `/${randomUUID()}/`;
const profile = mkdtempSync(join(tmpdir(), 'bloodyrichtext-'));
const server = createServer();
let timeout;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const reported = new Promise((resolve, reject) => {
    server.on('request', (req, res) => {
      const file = req.url.startsWith(prefix) && files.get(req.url.slice(prefix.length));
      if (req.method === 'GET' && file) {
        res.writeHead(200, { 'Content-Type': file[0] }).end(file[1]);
      } else if (req.method === 'POST' && req.url === prefix + 'result' && req.headers.origin === origin) {
        let result = '';
        req.setEncoding('utf8');
        req.on('data', chunk => { result += chunk; });
        req.on('error', reject);
        req.on('end', () => {
          res.writeHead(204).end();
          if (result === 'PASS') resolve();
          else reject(new Error(`${browser} reported ${result}`));
        });
      } else {
        res.writeHead(404).end();
      }
    });
    if (stopSignal) return;
    child = launch(profile, origin + prefix);
    child.once('error', ({ code }) => {
      reject(new Error(`Could not start ${browser} at ${executable} (${code}). Set ${variable} to its executable.`));
    });
    child.once('exit', (code, signal) => reject(new Error(`${browser} exited early (${signal ?? code})`)));
    timeout = setTimeout(() => reject(new Error(`${browser} did not report within 20s`)), 20000);
  });
  await Promise.race([reported, stopped]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  server.close();
  server.closeAllConnections();
  try {
    await stopBrowser();
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    for (const signal of signals) process.off(signal, onSignal);
  }
}
if (stopSignal) process.exitCode = 128 + constants.signals[stopSignal];
