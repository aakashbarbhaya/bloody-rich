import assert from 'node:assert/strict';
import { openChrome } from './chrome.mjs';
import { serve } from './serve.mjs';

const LIMIT = 16777216;
let checks = 0;
function equal(actual, expected, message = 'unexpected value') {
  try {
    assert.deepStrictEqual(actual, expected);
  } catch {
    throw new Error(`${message}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
  checks++;
}
function atLeast(actual, minimum, message) {
  assert.ok(actual >= minimum, `${message}: ${actual}, expected at least ${minimum}`);
  checks++;
}

let chrome, server, page;
let problems = [];
const evaluate = (...values) => chrome.evaluate(...values);
const text = selector => evaluate(q => document.querySelector(q).textContent, selector);

// Runs in the page before its own scripts. `trap` makes the next text insertion a real Wasm
// trap, and `broken` makes the instance after it unavailable.
function instrument() {
  window.violations = [];
  document.addEventListener('securitypolicyviolation', event => violations.push(event.effectiveDirective));
  const { Instance } = WebAssembly;
  WebAssembly.Instance = class {
    constructor(module) {
      if (window.broken) throw new Error('No instance');
      const { exports } = new Instance(module);
      this.exports = {
        ...exports,
        bloodyrichtext_insert_text(handle, block, offset, ptr, length) {
          return exports.bloodyrichtext_insert_text(handle, block, offset, window.trap ? 0xfffffff0 : ptr, length);
        },
      };
    }
  };
}

function record({ method, params }) {
  if (method === 'Network.requestWillBeSent' && !params.request.url.startsWith('data:') &&
      !params.request.url.startsWith(page)) problems.push('request outside the page: ' + params.request.url);
  if (method === 'Network.loadingFailed') problems.push('failed request: ' + params.errorText);
  if (method === 'Network.responseReceived' && params.response.status >= 400) {
    problems.push(`status ${params.response.status}: ${params.response.url}`);
  }
  if (method === 'Runtime.exceptionThrown') problems.push('exception: ' + params.exceptionDetails.text);
  if (method === 'Runtime.consoleAPICalled' && params.type === 'error') problems.push('console error');
  if (method === 'Log.entryAdded' && params.entry.level === 'error') problems.push(params.entry.text);
}

async function clean() {
  equal(await evaluate(() => violations), [], 'CSP violations');
  equal(problems, [], 'page problems');
}

async function navigate() {
  const loaded = chrome.next('Page.loadEventFired');
  await chrome.send('Page.navigate', { url: page });
  await loaded;
}

const started = () => evaluate(async () => {
  while (document.getElementById('workspace').hidden) {
    if (document.getElementById('startup').role === 'alert') throw new Error('The page did not start');
    await new Promise(requestAnimationFrame);
  }
});

function loadSource(source) {
  return evaluate(source => {
    document.getElementById('source').value = source;
    document.getElementById('load').click();
  }, source);
}

const note = (...texts) => JSON.stringify({ format: 'bloodyrich', version: 1,
  blocks: texts.map((text, i) => ({ id: 'p' + i, kind: 'paragraph', content: [{ text }] })) });

function insert(text) {
  return evaluate(text => {
    document.getElementById('text').value = text;
    document.getElementById('insert').requestSubmit();
  }, text);
}

function pickSample(name) {
  return evaluate(name => {
    const menu = document.getElementById('samples');
    menu.value = [...menu.options].find(option => option.text === name).value;
    menu.dispatchEvent(new Event('change'));
  }, name);
}

// Browsers report a selection change in a later task than the input that caused it.
const settled = () => evaluate(() => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve))));

const mouse = (type, x, y, clickCount = 0) =>
  chrome.send('Input.dispatchMouseEvent', { type, x, y, clickCount, button: clickCount ? 'left' : 'none' });

async function point(selector) {
  return evaluate(selector => {
    const element = document.querySelector(selector);
    element.scrollIntoView({ block: 'center' });
    const box = element.getBoundingClientRect();
    return [box.left + Math.min(20, box.width / 2), box.top + Math.min(12, box.height / 2)];
  }, selector);
}

async function click(selector, times = 1) {
  const [x, y] = await point(selector);
  for (let i = 1; i <= times; i++) {
    await mouse('mousePressed', x, y, i);
    await mouse('mouseReleased', x, y, i);
  }
  await settled();
}

const media = (scheme, motion = 'no-preference') => chrome.send('Emulation.setEmulatedMedia', { features: [
  { name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: motion },
] });
const width = pixels => chrome.send('Emulation.setDeviceMetricsOverride',
  { width: pixels, height: 900, deviceScaleFactor: 1, mobile: false });

function contrast(foreground, background) {
  const [a, b] = [foreground, background].map(color => {
    const [red, green, blue] = color.match(/[\d.]+/g).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  });
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function startup() {
  await chrome.send('Fetch.enable', { patterns: [{ urlPattern: '*.wasm' }] });
  const paused = chrome.next('Fetch.requestPaused');
  const state = () => evaluate(() => {
    const { role, className, hidden } = document.getElementById('startup');
    return { role, className, hidden, noscript: document.querySelector('noscript').checkVisibility() };
  });
  await navigate();
  // A page that fails before it asks for the Wasm file must not leave the check waiting.
  const early = started();
  await Promise.race([paused, early]);
  let { requestId } = await paused;
  equal(await state(), { role: 'status', className: '', hidden: false, noscript: false }, 'loading notice');
  await chrome.send('Fetch.continueRequest', { requestId });
  await early;
  equal((await state()).hidden, true, 'the notice goes away');
  await clean();

  const again = chrome.next('Fetch.requestPaused');
  await navigate();
  ({ requestId } = await again);
  await chrome.send('Fetch.failRequest', { requestId, errorReason: 'Failed' });
  await evaluate(async () => {
    while (document.getElementById('startup').role !== 'alert') await new Promise(requestAnimationFrame);
  });
  equal(await state(), { role: 'alert', className: 'error', hidden: false, noscript: false }, 'startup failure');
  equal(await evaluate(() => document.getElementById('workspace').hidden), true);
  equal(await evaluate(() => violations), [], 'CSP violations after a failed startup');
  await chrome.send('Fetch.disable');

  await chrome.send('Emulation.setScriptExecutionDisabled', { value: true });
  await navigate();
  equal((await evaluate(() => document.querySelector('main').innerText)).trim(),
    'Enable JavaScript to run the playground.', 'JavaScript off');
  await chrome.send('Emulation.setScriptExecutionDisabled', { value: false });
  problems = [];
}

async function appearance() {
  for (const scheme of ['light', 'dark']) {
    await media(scheme);
    await pickSample('Bold and italic');
    for (const selector of ['.primary', '#bold', '#copy', '#load', '#samples']) {
      // The first paragraph is bold throughout, so selecting it leaves Bold pressed.
      if (selector === '#bold') await click('#view p', 3);
      for (const state of ['rest', 'hover']) {
        const [x, y] = await point(selector);
        await mouse('mouseMoved', ...(state === 'hover' ? [x, y] : [0, 0]));
        const { color, backgroundColor, hovered, pressed } = await evaluate(selector => {
          const element = document.querySelector(selector);
          const { color, backgroundColor } = getComputedStyle(element);
          return { color, backgroundColor, hovered: element.matches(':hover'), pressed: element.ariaPressed };
        }, selector);
        equal(hovered, state === 'hover', `${selector} ${state}`);
        if (selector === '#bold') equal(pressed, 'true');
        atLeast(contrast(color, backgroundColor), 4.5, `${selector} contrast, ${scheme} ${state}`);
      }
    }
  }
  await media('light', 'reduce');
  for (const pixels of [360, 1280]) {
    await width(pixels);
    const { overflow, number, lines } = await evaluate(() => {
      const view = document.getElementById('view');
      const p = view.firstElementChild;
      p.dataset.block = '99999';
      const style = getComputedStyle(p, '::before');
      const number = p.offsetWidth - parseFloat(style.right) - parseFloat(style.width);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        lines: Math.round(parseFloat(style.height) / parseFloat(style.lineHeight)),
        number: p.getBoundingClientRect().left + number - view.getBoundingClientRect().left,
      };
    });
    equal(overflow <= 0, true, `no sideways scroll at ${pixels}px`);
    equal(lines, 1, `lines taken by a five-digit block number at ${pixels}px`);
    atLeast(number, 0, `room left of a five-digit block number at ${pixels}px`);
    const { root } = await chrome.send('DOM.getDocument');
    const { nodeId } = await chrome.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#samples' });
    const { nodes } = await chrome.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    equal(nodes[0].name.value, 'Samples', `name of the samples menu at ${pixels}px`);
  }
}

async function selections() {
  await pickSample('Bold and italic');
  for (const [block, range] of [[1, 'bytes 0–92'], [3, 'bytes 0–19']]) {
    const paragraph = `#view p:nth-child(${block + 1})`;
    await click(paragraph, 3);
    equal(await text('#position'), `Block ${block} · ${range}`, 'triple-click');
    await click('#bold');
    equal(await text('#call'), `add_mark(block ${block}, ${range.slice(6).replace('–', ', ')}, bold) → OK`);
    equal(await evaluate(paragraph =>
      [...document.querySelector(paragraph).children].every(run => run.classList.contains('bold')), paragraph), true);
  }

  const selectAll = async () => {
    await evaluate(() => getSelection().selectAllChildren(document.getElementById('view')));
    await settled();
  };
  await loadSource(note('Déjà 🌍'));
  await selectAll();
  equal(await text('#position'), 'Block 0 · bytes 0–11');
  await click('#italic');
  equal(await text('#call'), 'add_mark(block 0, 0, 11, italic) → OK');

  await loadSource(note('One', 'Two'));
  const before = await text('#json');
  await selectAll();
  await click('#bold');
  equal(await text('[role=status]#call'), 'No edit made. Select text within one paragraph. Edits can’t cross blocks.');
  equal(await text('#json'), before);
}

async function refusals() {
  await pickSample('Empty document');
  equal(await text('#view'), '', 'interface text stays out of the document');
  equal(await text('#view-notice'), 'This document has no paragraphs. Load another document to try edits.');
  await pickSample('Plain text');
  const before = await text('#json');
  await pickSample('Unsupported version');
  equal(await text('#call'), 'load(60 bytes) → DECODE_UNSUPPORTED_VERSION');
  equal(await text('#problem'), 'DECODE_UNSUPPORTED_VERSION at byte 41. The current document is unchanged.');
  equal(await text('#json'), before);

  // The offending place must be scrolled into view, far down a long source.
  await loadSource('[\n' + '1,\n'.repeat(1000) + '?\n' + ',1\n'.repeat(1000) + ']');
  const { selected, line, top, bottom } = await evaluate(() => {
    const source = document.getElementById('source');
    const { lineHeight, paddingTop } = getComputedStyle(source);
    return {
      selected: source.value.slice(source.selectionStart, source.selectionEnd),
      line: parseFloat(paddingTop) + 1001.5 * parseFloat(lineHeight),
      top: source.scrollTop, bottom: source.scrollTop + source.clientHeight,
    };
  });
  equal(selected, '?');
  equal(line > top && line < bottom, true, 'the offending line is visible');
}

async function recovery() {
  await pickSample('Plain text');
  await insert('Now: ');
  const saved = await text('#json');
  equal(JSON.parse(saved).blocks[0].content[0].text, 'Now: The last train leaves at eight.');
  await evaluate(() => { window.trap = true; });
  await insert('lost');
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance.');
  equal(await text('#json'), saved);
  await evaluate(() => { window.trap = false; });
  await insert('Again: ');
  equal(JSON.parse(await text('#json')).blocks[0].content[0].text, 'Again: Now: The last train leaves at eight.');
  await clean();

  await evaluate(() => { window.trap = window.broken = true; });
  await insert('lost');
  equal(await evaluate(() => {
    const { role, className, hidden, firstElementChild } = document.getElementById('startup');
    return [role, className, hidden, firstElementChild.textContent];
  }), ['alert', 'error', false, 'WebAssembly trapped. Recovery failed. Copy the saved JSON before retrying.']);
  await clean();
}

// The targets are 300 ms and 1 s. The ceilings and the better of two runs allow for a busy machine.
async function largeInputs() {
  const measure = size => evaluate(async size => {
    const close = '"}]}]}';
    const open = '{"format":"bloodyrich","version":1,"blocks":[{"id":"a","kind":"paragraph","content":[{"text":"';
    const source = document.getElementById('source');
    source.value = open + 'x'.repeat(size - open.length - close.length) + close;
    // Laying out and painting the pasted text is the browser's work, not the page's.
    for (let i = 0; i < 2; i++) await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    const start = performance.now();
    document.getElementById('load').click();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    return Math.round(performance.now() - start);
  }, size);
  const load = async size => Math.min(await measure(size), await measure(size));
  const refused = await load(LIMIT + 1);
  equal(await text('#problem'),
    'DECODE_DOCUMENT_TOO_LARGE at byte 16777216. The current document is unchanged.');
  const valid = await load(LIMIT);
  equal(await text('#call'), 'load(16,777,216 bytes) → OK');
  equal([refused < 800, valid < 2000], [true, true], `load times ${refused} ms and ${valid} ms`);

  const { view, json, copied, last } = await evaluate(async () => {
    const element = id => document.getElementById(id);
    // Keeps the check away from the real clipboard.
    let copied;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { copied = text; } } });
    element('copy').click();
    const view = element('view');
    getSelection().collapse(view.querySelector('span').firstChild, view.textContent.length);
    await new Promise(resolve => setTimeout(resolve));
    return {
      view: view.textContent.length, json: element('json').textContent.length,
      copied: copied === element('source').value, last: element('position').textContent,
    };
  });
  equal([view < 100000, json <= 262144, copied], [true, true, true], 'bounded view, bounded preview, whole copy');
  equal(await text('#json-notice'),
    'Preview cut after 262,144 bytes. Copy JSON copies the complete saved document.');
  equal(await text('#view-notice'), 'Too large to show in full. Paragraphs shown: 1 of 1, ' +
    `the last one cut at byte ${view.toLocaleString('en-US')}. The saved document is complete.`);
  equal(last, `Block 0 · byte ${view}`);

  // The view follows text inserted at its cut end, up to a limit. The caret never leaves it.
  await loadSource(note('x'.repeat(200000)));
  await evaluate(() => {
    const view = document.getElementById('view');
    getSelection().collapse(view.querySelector('span').firstChild, view.textContent.length);
  });
  await settled();
  await insert('END');
  equal((await text('#view')).slice(-4), 'xEND');
  equal(await text('#position'), `Block 0 · byte ${view + 3}`);
  await insert('y'.repeat(200000));
  equal(await text('#position'), `Block 0 · byte ${(await text('#view')).length}`);
  return `refused 16 MiB load ${refused} ms, valid ${valid} ms`;
}

// Without this, removing the policy would still leave zero violations.
async function policy() {
  equal(await evaluate(async () => {
    const script = document.createElement('script');
    script.textContent = 'window.ran = true';
    document.body.append(script);
    document.body.setAttribute('style', 'color: red');
    await fetch('https://example.com/').catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 50));
    return [Boolean(window.ran), violations.sort()];
  }), [false, ['connect-src', 'script-src-elem', 'style-src-attr']], 'the policy blocks what it should');
}

async function run() {
  server = await serve();
  page = `http://127.0.0.1:${server.address().port}/bloody-rich-text/`;
  chrome = await openChrome();
  chrome.listen(record);
  await chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument})()` });
  await width(1280);
  await startup();
  await navigate();
  await started();
  await appearance();
  await selections();
  await refusals();
  await clean();
  const times = await largeInputs();
  await clean();
  await recovery();
  await navigate();
  await started();
  await clean();
  await policy();
  return times;
}

let timeout;
const expired = new Promise((_, reject) => {
  timeout = setTimeout(() => reject(new Error('no result within 60 s')), 60000);
});
try {
  const times = await Promise.race([run(), expired]);
  console.log(`PASS playground browser (${checks} checks, ${times})`);
} catch (error) {
  console.error(`FAIL playground browser: ${error.message}`);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  await chrome?.close();
  server?.close();
  server?.closeAllConnections();
}
