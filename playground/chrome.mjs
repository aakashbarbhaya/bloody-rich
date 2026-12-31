import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const installed = process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome';

// Drives one headless tab over the DevTools protocol. Chrome quits by itself when the pipe
// closes, so a killed check leaves no browser behind.
export async function openChrome() {
  const executable = process.env.CHROME_BIN || installed;
  const profile = mkdtempSync(join(tmpdir(), 'bloodyrichtext-playground-'));
  const child = spawn(executable, [
    '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--proxy-server=127.0.0.1:1',
    '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , commands, replies] = child.stdio;

  const waiting = new Map();
  const listeners = new Set();
  let failure;
  function stop(error) {
    failure ??= error;
    for (const { reject } of waiting.values()) reject(failure);
    waiting.clear();
  }
  const exited = new Promise(resolve => {
    child.once('exit', resolve);
    child.once('error', resolve);
  });
  child.once('exit', code => stop(new Error(`Chrome exited (${code})`)));
  child.once('error', ({ code }) =>
    stop(new Error(`Could not start Chrome at ${executable} (${code}). Set CHROME_BIN to its executable.`)));
  commands.on('error', stop);

  let pending = [];
  replies.on('data', chunk => {
    for (let end; (end = chunk.indexOf(0)) >= 0; chunk = chunk.subarray(end + 1)) {
      const message = JSON.parse(Buffer.concat([...pending, chunk.subarray(0, end)]));
      pending = [];
      if (!message.id) {
        for (const listener of listeners) listener(message);
        continue;
      }
      // A reply can arrive after stop() has already rejected its command.
      const command = waiting.get(message.id);
      if (!command) continue;
      const { resolve, reject, method } = command;
      waiting.delete(message.id);
      if (message.error) reject(new Error(`${method}: ${message.error.message}`));
      else resolve(message.result);
    }
    pending.push(chunk);
  });

  let id = 0;
  let sessionId;
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      waiting.set(++id, { resolve, reject, method });
      commands.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  // The profile is disposable, so skip Chrome's orderly shutdown, which takes seconds.
  async function close() {
    child.kill('SIGKILL');
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  try {
    const { targetInfos } = await send('Target.getTargets');
    const { targetId } = targetInfos.find(target => target.type === 'page');
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
    for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await send(domain + '.enable');
  } catch (error) {
    await close();
    throw error;
  }

  return {
    send,
    close,
    listen: listener => listeners.add(listener),
    // Runs a function, given as source or as a closure-free function, inside the page.
    async evaluate(action, ...args) {
      const expression = `(${action})(...${JSON.stringify(args)})`;
      const { result, exceptionDetails } =
        await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    next(method) {
      return new Promise(resolve => {
        const listener = message => {
          if (message.method !== method) return;
          listeners.delete(listener);
          resolve(message.params);
        };
        listeners.add(listener);
      });
    },
  };
}
