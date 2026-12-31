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
// trap, and `broken` makes the instance after it unavailable. `instances` counts them, since the
// page replaces its instance when an operation throws, and `live` the documents the last one holds.
// `fault` is a kind of error for adding a mark to throw. `select` sets the browser's selection and
// `press` presses a key in the view, both at once, before any pending selectionchange event.
function instrument() {
  window.violations = [];
  window.targets = [];
  window.instances = 0;

  // An end is [block, text index], [selector, child index] or [selector, text index, 'text'].
  const end = ([where, index, inText]) => {
    const element = document.querySelector(typeof where === 'number' ? `#view > [data-block="${where}"]` : where);
    if (typeof where === 'string' && !inText) return [element, index];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode()); index -= node.length) {
      if (index <= node.length) return [node, index];
    }
    return [element, 0];
  };
  window.select = (anchor, focus = anchor) => getSelection().setBaseAndExtent(...end(anchor), ...end(focus));
  // Resolves once the page has heard of the selection: this listener runs after the page's own.
  window.selected = (...ends) => new Promise(resolve => {
    getSelection().removeAllRanges();
    document.addEventListener('selectionchange', resolve, { once: true });
    select(...ends);
  });
  // Returns whether the page took the key for itself.
  window.press = (key, modifiers) => !document.getElementById('view')
    .dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers, bubbles: true, cancelable: true }));

  // The position shown, and whether the caret is drawn there (null: hidden).
  window.look = () => {
    const caret = document.getElementById('caret');
    const position = document.getElementById('position').textContent;
    if (caret.hidden) return [position, null];
    const [block, byte] = position.match(/\d+/g).map(Number);
    const element = document.querySelector(`#view > p[data-block="${block}"]`);
    const before = new TextEncoder().encode(element.textContent).slice(0, byte);
    const range = document.createRange();
    range.setStart(...end([block, new TextDecoder().decode(before).length]));
    const box = element.getBoundingClientRect();
    const rtl = getComputedStyle(element).direction === 'rtl';
    const line = element.textContent ? range.getClientRects()[0]
      : { left: rtl ? box.right : box.left, top: box.top, height: box.height };
    const drawn = caret.getBoundingClientRect();
    return [position, ['left', 'top', 'height'].every(side => Math.abs(drawn[side] - line[side]) < 1.5)];
  };
  document.addEventListener('securitypolicyviolation', event => violations.push(event.effectiveDirective));
  const { Instance } = WebAssembly;
  WebAssembly.Instance = class {
    constructor(module) {
      instances++;
      if (window.broken) throw new Error('No instance');
      const { exports } = new Instance(module);
      window.live = 0;
      this.exports = {
        ...exports,
        bloodyrichtext_load(...args) {
          const status = exports.bloodyrichtext_load(...args);
          if (status === 1) live++;
          return status;
        },
        bloodyrichtext_free(handle) {
          live--;
          return exports.bloodyrichtext_free(handle);
        },
        bloodyrichtext_byte_offset(handle, block, index, unit, out) {
          if (window.trapRead) {
            window.trapRead = false;
            out = 0;
          }
          window.offsets?.push([Number(block), Number(index), unit]);
          return exports.bloodyrichtext_byte_offset(handle, block, index, unit, out);
        },
        bloodyrichtext_add_mark(handle, block, ...args) {
          targets.push(Number(block));
          if (window.fault) throw new window.fault('In a mark');
          return exports.bloodyrichtext_add_mark(handle, block, ...args);
        },
        bloodyrichtext_remove_mark(handle, block, ...args) {
          targets.push(Number(block));
          return exports.bloodyrichtext_remove_mark(handle, block, ...args);
        },
        bloodyrichtext_insert_text(handle, block, offset, ptr, length) {
          targets.push(Number(block));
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

// An unexpected exception inside an operation replaces the instance and restores the document, so
// the page can look right after it. The count of instances shows it.
async function clean(instances = 1) {
  equal(await evaluate(() => window.instances), instances, 'WebAssembly instances made');
  equal(await evaluate(() => window.live), 1, 'documents held');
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

const documentOf = (...blocks) => JSON.stringify({ format: 'bloodyrich', version: 1, blocks });
const editable = (id, text, attrs) =>
  ({ id, kind: 'paragraph', ...(attrs && { attrs }), content: typeof text === 'string' ? [{ text }] : text });
const box = (id, text) => ({ id, kind: 'note', label: 'Read ' + id, content: [{ text }] });
const note = (...texts) => documentOf(...texts.map((text, i) => editable('p' + i, text)));
const at = (block, from, to) => `Block ${block} · ` + (to === undefined ? `byte ${from}` : `bytes ${from}–${to}`);
const crossing = 'Select text within one paragraph. Edits can’t cross blocks.';
const nothing = 'No paragraph selected';
const look = () => evaluate(() => window.look());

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

// A native range can run past the paragraph it starts in, up to or into a read-only box.
async function besideReadOnlyBlocks() {
  const poll = { id: 'q', kind: 'app.poll', label: 'Lunch?', attrs: { 'app.votes': 3 },
    content: [{ text: 'Vote by noon.' }], children: [editable('a', 'Soup')] };
  const first = editable('p', 'Déjà vu 🌍');
  const drag = async (from, to) => {
    // Scrolling a second time would invalidate the first point.
    const [x, y] = await point(from);
    const [endX, endY] = await evaluate(selector => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [box.left + 20, box.top + 12];
    }, to);
    await mouse('mousePressed', x, y, 1);
    await mouse('mouseMoved', (x + endX) / 2, (y + endY) / 2, 1);
    await mouse('mouseMoved', endX + 60, endY, 1);
    await mouse('mouseReleased', endX + 60, endY, 1);
    await settled();
  };
  for (const rest of [[poll, editable('r', 'After')], [poll], [poll, { id: 's', kind: 'note' }]]) {
    const blocks = [first, ...rest];
    const load = () => loadSource(JSON.stringify({ format: 'bloodyrich', version: 1, blocks }));
    const others = JSON.stringify(rest);
    await load();
    await evaluate(() => { targets.length = 0; });
    await click('#view > p[data-block="0"]', 3);
    equal(await text('#position'), 'Block 0 · bytes 0–14', 'triple-click before a box');
    await click('#bold');
    equal(await text('#call'), 'add_mark(block 0, 0, 14, bold) → OK');
    let saved = JSON.parse(await text('#json')).blocks;
    equal(saved[0].content, [{ text: 'Déjà vu 🌍', marks: ['bold'] }]);
    equal(JSON.stringify(saved.slice(1)), others, 'blocks after the paragraph');

    await load();
    await drag('#view > p[data-block="0"]', '#view > .readonly > span');
    equal(/^Block 0 · bytes [1-9]\d*–14$/.test(await text('#position')), true, 'drag into a box');
    await click('#italic');
    saved = JSON.parse(await text('#json')).blocks;
    equal(saved[0].content.at(-1).marks, ['italic']);
    equal(JSON.stringify(saved.slice(1)), others, 'blocks after a drag');
    equal(await evaluate(() => targets), [0, 0], 'only the paragraph is edited');
  }

  const across = [first, poll, editable('r', 'After')];
  await loadSource(JSON.stringify({ format: 'bloodyrich', version: 1, blocks: across }));
  // A range that starts in a box and ends in the paragraph after it selects that paragraph's part.
  await evaluate(() => {
    const textIn = selector =>
      document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT).nextNode();
    getSelection().setBaseAndExtent(textIn('#view > .readonly > span'), 2, textIn('#view > p[data-block="2"]'), 3);
  });
  await settled();
  equal(await text('#position'), 'Block 2 · bytes 0–3', 'range from a box into the next paragraph');
  await click('#bold');
  equal(await text('#call'), 'add_mark(block 2, 0, 3, bold) → OK');
  const marked = JSON.parse(await text('#json')).blocks;
  equal(marked.slice(0, 2), across.slice(0, 2), 'blocks before the paragraph');
  equal(marked[2].content, [{ text: 'Aft', marks: ['bold'] }, { text: 'er' }]);
  await loadSource(JSON.stringify({ format: 'bloodyrich', version: 1, blocks: across }));
  await evaluate(() => getSelection().selectAllChildren(document.getElementById('view')));
  await settled();
  await click('#bold');
  equal(await text('#call'), 'No edit made. Select text within one paragraph. Edits can’t cross blocks.');
  equal(JSON.parse(await text('#json')).blocks, across);
}

// The page hears of every selection in the document, wherever its ends are.
async function nativeRanges() {
  const show = async (expected, name, ...ends) => {
    await evaluate((...ends) => selected(...ends), ...ends);
    equal(await look(), expected, name);
  };
  const title = ['h1 span', 0, 'text'];
  const below = ['#hint', 5, 'text'];
  const kept = () => evaluate(() => getSelection().rangeCount > 0);
  await loadSource(documentOf(
    editable('a', [{ text: 'ab' }, { text: 'cd', marks: ['bold'] }, { text: 'éf' }]), editable('b'), editable('c', 'Last')));
  for (const [name, expected, ...ends] of [
    ['a caret in the first run', at(0, 1), [0, 1]],
    ['a caret between runs', at(0, 4), [0, 4]],
    ['a caret in the last run', at(0, 6), [0, 5]],
    ['a caret at the end', at(0, 7), [0, 6]],
    ['a caret in an empty paragraph', at(1, 0), [1, 0]],
    ['a caret between the children of a paragraph', at(0, 2), ['#view > p', 1]],
  ]) await show([expected, true], name, ...ends);
  for (const [name, expected, ...ends] of [
    ['children of a paragraph', at(0, 2, 4), ['#view > p', 1], ['#view > p', 2]],
    ['the child of a run', at(0, 2, 4), ['#view span.bold', 0], ['#view span.bold', 1]],
    ['a backwards selection', at(0, 1, 6), [0, 5], [0, 1]],
    ['one child of the view', at(0, 0, 7), ['#view', 0], ['#view', 1]],
    ['the last child of the view', at(2, 0, 4), ['#view', 2], ['#view', 3]],
    ['from above the view', at(0, 0, 3), title, [0, 3]],
    ['to below the view', at(2, 1, 4), [2, 1], below],
    ['from the view to below it', at(2, 0, 4), ['#view', 2], below],
    ['the whole page', crossing, title, below],
  ]) await show([expected, null], name, ...ends);

  // The end of a range is exclusive, so none of these reaches a paragraph. They change nothing.
  for (const [name, ...ends] of [
    ['to the start of the first paragraph', title, [0, 0]],
    ['to the first paragraph element', title, ['#view > p', 0]],
    ['to the start of the view', title, ['#view', 0]],
    ['from the view to its first paragraph', ['#view', 0], [0, 0]],
    ['from the view to a later paragraph', ['#view', 1], [1, 0]],
    ['above the view', title, ['h1 span', 4, 'text']],
    ['below the view', ['#hint', 1, 'text'], below],
  ]) {
    await evaluate(() => selected([2, 3]));
    await evaluate((...ends) => selected(...ends), ...ends);
    equal(await kept(), true, name + ' stays selected');
    equal(await evaluate(() => [document.getElementById('position').textContent,
      document.getElementById('caret').hidden, document.getElementById('bold').disabled]),
    [at(2, 3), false, false], name);
  }
  // The same with the mouse, from the page title to the margin beside the first paragraph.
  await click('#view > p[data-block="2"]');
  const before = await text('#position');
  const [x, y] = await point('h1 span');
  const [endX, endY] = await evaluate(() => {
    const box = document.querySelector('#view > p').getBoundingClientRect();
    return [box.left - 30, box.top + 5];
  });
  await mouse('mousePressed', x, y, 1);
  await mouse('mouseMoved', (x + endX) / 2, (y + endY) / 2, 1);
  await mouse('mouseMoved', endX, endY, 1);
  await mouse('mouseReleased', endX, endY, 1);
  await settled();
  equal(await kept(), true, 'a drag from the title stays selected');
  equal([await text('#position'), await evaluate(() => document.getElementById('caret').hidden)], [before, false],
    'a drag from the title to the margin');

  // A selection wholly on read-only content is cleared, wherever its ends are inside the view.
  const only = '#view > .readonly';
  await loadSource(documentOf(editable('a', 'Before'), box('x', 'one'), box('y', 'two'), editable('b', 'After')));
  for (const [name, ...ends] of [
    ['text in a box', [1, 1], [1, 4]],
    ['a caret in a box', [1, 2]],
    ['a caret on a box element', [only, 1]],
    ['a box as a node', ['#view', 1], ['#view', 2]],
    ['text in two boxes', [1, 2], [2, 2]],
    ['a box to the start of the next paragraph', [2, 1], [3, 0]],
  ]) {
    await evaluate(() => selected([0, 3]));
    await evaluate((...ends) => selected(...ends), ...ends);
    equal(await evaluate(() => [...look(), getSelection().rangeCount, document.getElementById('bold').disabled,
      document.getElementById('bold').ariaPressed]), [nothing, null, 0, true, 'false'], name);
  }
  // Between blocks there is nothing to clear. With other page text, a box is not the whole selection.
  for (const [name, ...ends] of [
    ['between a paragraph and a box', ['#view', 1]],
    ['between two boxes', ['#view', 2]],
    ['page text to the first paragraph', title, [0, 0]],
    ['after the last block, to page text', ['#view', 4], below],
  ]) {
    await evaluate(() => selected([3, 2]));
    await evaluate((...ends) => selected(...ends), ...ends);
    equal(await evaluate(() => [document.getElementById('position').textContent,
      document.getElementById('caret').hidden, getSelection().rangeCount]), [at(3, 2), false, 1], name);
  }
  for (const [blocks, paragraph, ...cases] of [
    [[box('x', 'one'), editable('a', 'After')], 1,
      ['page text into a box', title, [0, 3]], ['page text across a box', title, [1, 0]]],
    [[editable('a', 'Before'), box('x', 'one')], 0,
      ['a box to page text', [1, 3], below], ['page text back to a box', below, ['#view', 1]]],
  ]) {
    await loadSource(documentOf(...blocks));
    for (const [name, ...ends] of cases) {
      await evaluate(paragraph => selected([paragraph, 2]), paragraph);
      await evaluate((...ends) => selected(...ends), ...ends);
      equal(await kept(), true, name + ' stays selected');
      equal(await text('#position'), at(paragraph, 2), name);
    }
  }
  await loadSource(documentOf(box('x', 'one')));
  await show([nothing, null], 'the whole page around a read-only document', title, below);
  equal(await kept(), true, 'the page can be selected around a read-only document');

  // An end between the halves of a surrogate pair has no byte offset.
  await loadSource(documentOf(editable('a', 'a🌍b')));
  for (const ends of [[[0, 2]], [[0, 0], [0, 2]], [[0, 2], [0, 4]]]) {
    await evaluate(() => selected([0, 0], [0, 1]));
    await show(['Choose a position between characters.', null], 'inside a surrogate pair', ...ends);
    equal(await evaluate(() => [document.getElementById('bold').ariaPressed, CSS.highlights.has('picked')]),
      ['false', false]);
  }
  await insert('x');
  equal(await text('#call'), 'No edit made. Choose a position between characters.');
  equal(await evaluate(() => { press('Home'); return look(); }), [at(0, 0), true], 'out of a surrogate pair');

  // The selection stays marked while the focus is on a control.
  const picked = () => evaluate(() => [...CSS.highlights.get('picked') ?? []].map(String));
  await evaluate(() => selected([0, 1], [0, 4]));
  equal(await picked(), ['🌍b']);
  await evaluate(() => selected([0, 1]));
  equal(await picked(), [], 'nothing is marked at a caret');
  await clean();
}

async function clicks() {
  await loadSource(documentOf(box('x', 'one'), editable('a', 'Hello world'), editable('b', 'Second one'), editable('c')));
  // A click on `target` at the place of a text position, which need not be in it.
  const clickAt = (target, position, options) => evaluate((target, position, options) => {
    const kept = [getSelection().anchorNode, getSelection().anchorOffset, getSelection().focusNode, getSelection().focusOffset];
    select(position);
    const { left, top, height } = getSelection().getRangeAt(0).getBoundingClientRect();
    getSelection().setBaseAndExtent(...kept);
    document.querySelector(target).dispatchEvent(new MouseEvent('click',
      { bubbles: true, clientX: left, clientY: top + height / 2, ...options }));
    return look();
  }, target, position, options);
  const hello = '#view > p[data-block="1"]';
  const start = () => evaluate(() => selected([2, 2]));
  await start();
  equal(await clickAt(hello, [1, 5]), [at(1, 5), true], 'a click');
  await start();
  equal(await clickAt(hello + ' > span', [1, 7]), [at(1, 7), true], 'a click on a run');
  await start();
  equal(await clickAt(hello, [2, 4]), [at(1, 0), true], 'a click whose place is in another block');
  await start();
  equal(await clickAt(hello, [1, 5], { shiftKey: true }), [at(2, 2), true], 'Shift and a click extend, never move');
  await start();
  equal(await clickAt('#view', [1, 5]), [at(2, 2), true], 'a click beside the paragraphs');
  await evaluate(() => selected([2, 1], [2, 6]));
  equal(await clickAt(hello, [1, 5]), [at(2, 1, 6), null], 'a click that ends a drag');
  await click('#view > p[data-block="3"]');
  equal(await look(), [at(3, 0), true], 'a click on an empty paragraph');

  // A click on a box, or on anything in it, drops the paragraph's caret and the browser's selection.
  for (const target of ['#view > .readonly', '#view > .readonly > span']) {
    for (const ends of [[[2, 2]], [[2, 1], [2, 6]]]) {
      await evaluate((...ends) => selected(...ends), ...ends);
      equal(await evaluate(target => {
        document.querySelector(target).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return [...look(), getSelection().rangeCount];
      }, target), [nothing, null, 0], 'a click on ' + target);
    }
  }
  equal(await evaluate(() => { press('ArrowRight'); return look(); }), [at(1, 1), true], 'then an arrow key');
  await clean();
}

async function keyboard() {
  const shift = { shiftKey: true };
  const alt = { altKey: true };
  const ctrl = { ctrlKey: true };
  // Each case starts from a caret, or from a selection given by its two ends.
  const moves = async (name, cases) => {
    const results = await evaluate(cases => cases.map(([start, key, modifiers]) => {
      select(...(Array.isArray(start[0]) ? start : [start]));
      const taken = press(key, modifiers);
      const inside = ['anchorNode', 'focusNode'].every(end =>
        document.querySelector('#view').contains(getSelection()[end]) &&
        !getSelection()[end].parentElement.closest('.readonly'));
      return [...look(), taken, inside];
    }), cases);
    for (const [i, [start, key, modifiers, expected]] of cases.entries()) {
      equal(results[i], [expected, expected.includes(' · byte ') ? true : null, true, true],
        `${name}: ${[...Object.keys(modifiers), key].join(' ')} from ${JSON.stringify(start)}`);
    }
    // The browser's own report of the last move, which comes later, agrees with it.
    await settled();
    equal(await text('#position'), cases.at(-1)[3], name + ', afterwards');
  };

  await loadSource(documentOf(editable('a', 'one two three'), editable('b'), editable('c', 'last words')));
  await moves('inside a paragraph', [
    [[0, 5], 'ArrowLeft', {}, at(0, 4)], [[0, 5], 'ArrowRight', {}, at(0, 6)],
    [[0, 5], 'ArrowLeft', shift, at(0, 4, 5)], [[0, 5], 'ArrowRight', shift, at(0, 5, 6)],
    [[0, 5], 'ArrowLeft', alt, at(0, 4)], [[0, 6], 'ArrowLeft', ctrl, at(0, 4)],
    [[0, 5], 'ArrowRight', alt, at(0, 7)], [[0, 5], 'ArrowRight', ctrl, at(0, 7)],
    [[0, 6], 'ArrowLeft', { ...shift, ...alt }, at(0, 4, 6)], [[0, 5], 'ArrowRight', { ...shift, ...ctrl }, at(0, 5, 7)],
    [[0, 5], 'Home', {}, at(0, 0)], [[0, 5], 'End', {}, at(0, 13)],
    [[0, 5], 'Home', shift, at(0, 0, 5)], [[0, 5], 'End', shift, at(0, 5, 13)],
    [[0, 5], 'Home', ctrl, at(0, 0)], [[0, 5], 'End', alt, at(0, 13)],
  ]);
  await moves('from a selection', [
    [[[0, 2], [0, 5]], 'ArrowRight', shift, at(0, 2, 6)], [[[0, 2], [0, 5]], 'ArrowLeft', shift, at(0, 2, 4)],
    [[[0, 5], [0, 2]], 'ArrowRight', shift, at(0, 3, 5)], [[[0, 5], [0, 2]], 'ArrowLeft', shift, at(0, 1, 5)],
    [[[0, 4], [0, 5]], 'ArrowLeft', shift, at(0, 4)],
    [[[0, 2], [0, 5]], 'ArrowLeft', {}, at(0, 2)], [[[0, 2], [0, 5]], 'ArrowRight', {}, at(0, 5)],
  ]);
  await moves('at the ends of paragraphs', [
    [[0, 0], 'ArrowLeft', {}, at(0, 0)], [[0, 0], 'ArrowLeft', shift, at(0, 0)], [[0, 0], 'ArrowLeft', alt, at(0, 0)],
    [[0, 0], 'ArrowUp', {}, at(0, 0)], [[0, 0], 'ArrowUp', shift, at(0, 0)], [[0, 0], 'Home', {}, at(0, 0)],
    [[0, 5], 'ArrowUp', {}, at(0, 5)], [[0, 5], 'ArrowUp', shift, at(0, 5)],
    [[0, 13], 'End', {}, at(0, 13)], [[0, 13], 'ArrowRight', {}, at(1, 0)], [[0, 13], 'ArrowRight', shift, at(0, 13)],
    [[0, 5], 'ArrowDown', {}, at(1, 0)], [[0, 5], 'ArrowDown', shift, at(0, 5, 13)],
    [[1, 0], 'ArrowLeft', {}, at(0, 13)], [[1, 0], 'ArrowRight', {}, at(2, 0)],
    [[1, 0], 'ArrowUp', {}, at(0, 0)], [[1, 0], 'ArrowDown', {}, at(2, 0)],
    [[1, 0], 'Home', {}, at(1, 0)], [[1, 0], 'End', {}, at(1, 0)], [[1, 0], 'End', shift, at(1, 0)],
    [[2, 0], 'ArrowLeft', {}, at(1, 0)], [[2, 5], 'ArrowUp', {}, at(1, 0)], [[2, 5], 'ArrowUp', shift, crossing],
    [[2, 5], 'ArrowDown', {}, at(2, 5)], [[2, 5], 'ArrowDown', shift, at(2, 5)],
    [[2, 10], 'ArrowRight', {}, at(2, 10)], [[2, 10], 'ArrowRight', shift, at(2, 10)],
    [[2, 10], 'ArrowRight', alt, at(2, 10)], [[2, 10], 'ArrowDown', {}, at(2, 10)], [[2, 10], 'End', shift, at(2, 10)],
    [[[2, 4], [2, 10]], 'ArrowRight', shift, at(2, 4, 10)], [[[2, 4], [2, 10]], 'ArrowDown', shift, at(2, 4, 10)],
    [[[0, 5], [0, 0]], 'ArrowLeft', shift, at(0, 0, 5)], [[[0, 5], [0, 0]], 'ArrowUp', shift, at(0, 0, 5)],
  ]);

  // The last box has nothing after it to move to, and the first nothing before it.
  await loadSource(documentOf(
    box('x', 'alpha'), editable('a', 'one two'), box('y', 'beta'), editable('b', 'last'), box('z', 'gamma')));
  await moves('beside read-only boxes', [
    [[1, 0], 'ArrowLeft', {}, at(1, 0)], [[1, 0], 'ArrowLeft', shift, at(1, 0)], [[1, 0], 'ArrowLeft', alt, at(1, 0)],
    [[1, 0], 'ArrowUp', {}, at(1, 0)], [[1, 0], 'ArrowUp', shift, at(1, 0)],
    [[1, 0], 'Home', {}, at(1, 0)], [[1, 0], 'Home', shift, at(1, 0)],
    [[1, 7], 'ArrowRight', {}, at(3, 0)], [[1, 7], 'ArrowRight', shift, at(1, 7)], [[1, 5], 'ArrowRight', shift, at(1, 5, 6)],
    [[1, 7], 'ArrowDown', {}, at(3, 4)], [[1, 7], 'ArrowDown', shift, crossing],
    [[1, 7], 'End', {}, at(1, 7)], [[1, 7], 'End', shift, at(1, 7)],
    [[3, 0], 'ArrowLeft', {}, at(1, 7)], [[3, 0], 'ArrowLeft', shift, at(1, 7)],
    [[3, 0], 'ArrowUp', {}, at(1, 0)], [[3, 0], 'ArrowUp', shift, at(1, 0, 7)],
    [[3, 0], 'Home', {}, at(3, 0)], [[3, 0], 'Home', shift, at(3, 0)],
    [[3, 4], 'ArrowRight', {}, at(3, 4)], [[3, 4], 'ArrowRight', shift, at(3, 4)], [[3, 4], 'ArrowRight', alt, at(3, 4)],
    [[3, 4], 'ArrowDown', {}, at(3, 4)], [[3, 4], 'ArrowDown', shift, at(3, 4)], [[3, 2], 'ArrowDown', {}, at(3, 2)],
    [[3, 4], 'End', {}, at(3, 4)], [[3, 4], 'End', shift, at(3, 4)],
    [[[3, 1], [3, 4]], 'ArrowRight', shift, at(3, 1, 4)], [[[1, 3], [1, 0]], 'ArrowLeft', shift, at(1, 0, 3)],
  ]);
  // With an end of the browser's selection in a box or off the view, keys move the page's own caret.
  for (const ends of [
    [[0, 2]], [[2, 2], [3, 1]], [[3, 1], [2, 2]], [['#hint', 2, 'text']],
    [['h1 span', 1, 'text'], [3, 1]], [[3, 1], ['#hint', 2, 'text']],
  ]) {
    await evaluate(() => selected([1, 3]));
    equal(await evaluate((...ends) => {
      select(...ends);
      press('ArrowRight');
      return look();
    }, ...ends), [at(1, 4), true], 'a key with the selection at ' + JSON.stringify(ends));
  }
  await evaluate(() => selected([1, 2], [1, 4]));
  equal(await evaluate(() => {
    select(['#hint', 2, 'text']);
    press('ArrowRight', { shiftKey: true });
    return look();
  }), [at(1, 2, 5), null], 'Shift and a key with the selection off the view');
  // After a refused selection there is no caret to go back to, so keys start from the first paragraph.
  await evaluate(() => selected([1, 3], [3, 2]));
  equal(await text('#position'), crossing);
  equal(await evaluate(() => {
    select(['#hint', 2, 'text']);
    press('ArrowRight');
    return look();
  }), [at(1, 1), true], 'a key after a refused selection');

  await loadSource(documentOf(
    editable('a', 'صباح الخير', { dir: 'rtl' }), editable('b', undefined, { dir: 'rtl' })));
  await moves('right to left', [
    [[0, 3], 'ArrowLeft', {}, at(0, 8)], [[0, 3], 'ArrowRight', {}, at(0, 4)],
    [[0, 3], 'Home', {}, at(0, 0)], [[0, 3], 'End', {}, at(0, 19)],
    [[0, 3], 'ArrowLeft', shift, at(0, 6, 8)], [[0, 10], 'ArrowLeft', {}, at(1, 0)],
    [[1, 0], 'ArrowUp', shift, at(0, 0, 19)], [[1, 0], 'ArrowUp', {}, at(0, 0)], [[0, 3], 'ArrowDown', {}, at(1, 0)],
  ]);

  // In a wrapped paragraph, up and down move by lines, and Home and End keep to one.
  const wrapped = 'word '.repeat(100).trim();
  await loadSource(note(wrapped));
  equal(await evaluate(length => {
    const byte = () => Number(look()[0].match(/\d+$/)[0]);
    const caret = document.getElementById('caret');
    const from = (index, key) => {
      select([0, index]);
      press(key);
      return byte();
    };
    select([0, 7]);
    press('ArrowRight');
    const { left, top, height } = caret.getBoundingClientRect();
    press('ArrowDown');
    const next = caret.getBoundingClientRect();
    const down = byte();
    press('ArrowUp');
    const [first, last] = [from(0, 'End'), from(length, 'Home')];
    return {
      column: Math.abs(next.left - left) < 15,
      line: next.top - top > height / 2 && next.top - top < 2 * height,
      down: down > 20 && down < 200, up: byte() !== down, first: first > 20 && first < 200,
      last: last > 200 && last < length,
    };
  }, wrapped.length), { column: true, line: true, down: true, up: true, first: true, last: true }, 'lines');

  // A narrower page wraps the text again, and the caret goes with it.
  await evaluate(() => selected([0, 400]));
  const wide = await evaluate(() => [document.getElementById('view').clientWidth, caret.offsetTop]);
  await width(360);
  await evaluate(async wide => {
    while (document.getElementById('view').clientWidth === wide) await new Promise(requestAnimationFrame);
  }, wide[0]);
  await settled();
  equal(await evaluate(() => caret.offsetTop) > wide[1], true, 'the caret is on a later line');
  equal(await look(), [at(0, 400), true], 'caret after a resize');
  await width(1280);

  // The caret is scrolled into view as it moves and after an insertion.
  await loadSource(note(...Array(40).fill('A line')));
  const visible = () => evaluate(() => {
    const line = caret.getBoundingClientRect();
    const sheet = document.querySelector('.sheet').getBoundingClientRect();
    return [...look(), line.top >= sheet.top - 1 && line.bottom <= sheet.bottom + 1,
      document.querySelector('.sheet').scrollTop > 0];
  });
  const repeat = key => evaluate(key => { for (let i = 0; i < 45; i++) press(key); }, key);
  await evaluate(() => select([0, 0]));
  await repeat('ArrowDown');
  equal(await visible(), [at(39, 0), true, true, true], 'down a long document');
  await repeat('ArrowUp');
  equal((await visible()).slice(0, 3), [at(0, 0), true, true], 'back up');
  await evaluate(() => selected([39, 6]));
  await evaluate(() => { document.querySelector('.sheet').scrollTop = 0; });
  await insert('!');
  equal((await visible()).slice(2), [true, true], 'an insertion off screen');
  equal(await text('#position'), at(39, 7));
  await evaluate(() => {
    document.getElementById('json').scrollTop = document.getElementById('source').scrollTop = 200;
  });
  await loadSource(note(...Array(40).fill('A line')));
  equal(await evaluate(() => ['.sheet', '#json', '#source'].map(q => document.querySelector(q).scrollTop)), [0, 0, 0],
    'a loaded document shows from its start');

  // Every other key is left to the browser.
  await loadSource(note('One', 'Two'));
  await evaluate(() => selected([1, 1], [1, 3]));
  equal(await evaluate(() => {
    const keys = [['Tab'], ['Tab', { shiftKey: true }], ['Enter'], ['Escape'], [' '], ['PageDown'], ['Backspace'],
      ['Shift', { shiftKey: true }], ['a'], ['a', { metaKey: true }], ['c', { metaKey: true }], ['c', { ctrlKey: true }]];
    return [keys.filter(key => press(...key)), ...look(), getSelection().toString()];
  }), [[], at(1, 1, 3), null, 'wo'], 'keys that do not move the caret');
  const strike = async (key, code) => {
    for (const type of ['keyDown', 'keyUp']) {
      await chrome.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
    }
    await settled();
  };
  await evaluate(() => { document.getElementById('view').focus(); select([0, 1]); });
  await strike('ArrowRight', 39);
  equal(await look(), [at(0, 2), true], 'a real arrow key');
  await strike('Tab', 9);
  equal(await evaluate(() => document.activeElement.id), 'copy', 'Tab leaves the document');

  await pickSample('Empty document');
  equal(await evaluate(() => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
    .flatMap(key => [press(key), press(key, { shiftKey: true })]).concat(look())),
  [...Array(12).fill(false), 'No blocks', null], 'movement keys on the empty document');
  await clean();
}

async function selectionAcrossLoads() {
  const state = () => evaluate(() => [...look(), getSelection().rangeCount]);
  const load = async source => {
    await loadSource(source);
    await settled();
  };
  const [title, below] = [['h1 span', 0, 'text'], ['#hint', 5, 'text']];
  // An old selection with an end in the view would otherwise run through the new document.
  for (const ends of [[[0, 1]], [[0, 1], [0, 3]], [title, [0, 2]], [[0, 2], title], [[0, 1], below], [below, [0, 1]]]) {
    await load(note('One'));
    await evaluate((...ends) => selected(...ends), ...ends);
    await loadSource(note('Another'));
    equal(await evaluate(() => getSelection().rangeCount), 0, 'selection after a load from ' + JSON.stringify(ends));
    await settled();
    equal(await text('#position'), at(0, 0), 'position after a load from ' + JSON.stringify(ends));
  }
  // Text selected elsewhere on the page has nothing to do with the document.
  await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 4, 'text']));
  await load(note('Again'));
  equal(await evaluate(() => getSelection().toString()), 'Play');
  equal(await text('#position'), at(0, 0));

  // After a mark the same text is selected, even if the browser's selection had gone elsewhere.
  await load(note('Hello', 'world'));
  for (const elsewhere of [false, true]) {
    await evaluate(() => selected([1, 1], [1, 4]));
    if (elsewhere) await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 4, 'text']));
    await evaluate(() => document.getElementById('bold').click());
    await settled();
    equal(await evaluate(() => [getSelection().toString(), ...look()]), ['orl', at(1, 1, 4), null], 'after a mark');
  }
  // A caret is only drawn. Selecting it would take the selection out of the insert field.
  await evaluate(() => selected([1, 2]));
  await evaluate(() => getSelection().removeAllRanges());
  await insert('é');
  equal(await evaluate(() => getSelection().rangeCount), 0, 'an insertion selects nothing');
  equal(await text('#position'), at(1, 4));

  // The Load button hands the focus to the document it loaded, and only then.
  await click('#load');
  equal(await evaluate(() => document.activeElement.id), 'view');
  await evaluate(() => document.getElementById('copy').focus());
  await load(note('One'));
  equal(await evaluate(() => document.activeElement.id), 'copy');
  await clean();
}

async function edits() {
  const field = () => evaluate(() => document.getElementById('text').value);
  const call = () => evaluate(() => {
    const element = document.getElementById('call');
    return [element.textContent, element.classList.contains('error')];
  });
  const pressed = () => evaluate(() => ['bold', 'italic'].map(id => document.getElementById(id).ariaPressed));
  await loadSource(documentOf(editable('a', [
    { text: 'é1' }, { text: 'bold', marks: ['bold'] }, { text: 'both', marks: ['bold', 'italic'] }, { text: 'end' }])));
  for (const [from, to, expected] of [
    [2, 6, ['true', 'false']], [2, 10, ['true', 'false']], [6, 10, ['true', 'true']], [5, 7, ['true', 'false']],
    [1, 3, ['false', 'false']], [9, 11, ['false', 'false']], [0, 13, ['false', 'false']], [4, 4, ['false', 'false']],
  ]) {
    await evaluate((from, to) => selected([0, from], [0, to]), from, to);
    equal(await pressed(), expected, `marks from ${from} to ${to}`);
  }
  const before = await text('#json');
  await evaluate(() => { targets.length = 0; });
  await evaluate(() => selected([0, 4]));
  await click('#bold');
  equal(await call(), ['Select text in one paragraph first.', true]);
  await evaluate(() => selected([0, 1], [0, 4]));
  await insert('kept');
  equal(await call(), ['Place the caret without selecting text to insert.', true]);
  equal([await field(), await text('#json'), await evaluate(() => targets)], ['kept', before, []], 'refused edits');

  await evaluate(() => selected([0, 2], [0, 10]));
  await click('#bold');
  equal(await call(), ['remove_mark(block 0, 3, 11, bold) → OK', false]);
  equal(await text('#call > strong'), 'OK');
  equal(await pressed(), ['false', 'false']);
  await click('#italic');
  equal(await call(), ['add_mark(block 0, 3, 11, italic) → OK', false]);
  equal(await pressed(), ['false', 'true']);
  equal(JSON.parse(await text('#json')).blocks[0].content,
    [{ text: 'é1' }, { text: 'boldboth', marks: ['italic'] }, { text: 'end' }]);
  equal(await evaluate(() => [...document.querySelectorAll('#view span')].map(run => run.className)), ['', 'italic', '']);

  await evaluate(() => { document.getElementById('copied').textContent = 'Copied'; });
  await evaluate(() => selected([0, 1]));
  const size = Number((await text('#size')).split(' ')[0]);
  await insert('🌍"');
  equal(await call(), ['insert_text(block 0, offset 2, "🌍\\"") → OK', false]);
  equal(await text('#position'), at(0, 7), 'the caret follows the insertion');
  equal([await field(), await text('#copied')], ['', '']);
  // The quotation mark takes two bytes in JSON.
  equal(await text('#size'), `${size + 6} of 16,777,216 bytes`);
  equal(await text('#view'), 'é🌍"1boldbothend');

  // Marks are read from the selected paragraph, not from the first.
  await loadSource(documentOf(editable('a', 'One'), editable('b', [{ text: 'Two', marks: ['bold'] }])));
  await evaluate(() => selected([0, 0], [0, 3]));
  equal(await pressed(), ['false', 'false']);
  await evaluate(() => selected([1, 0], [1, 3]));
  equal(await pressed(), ['true', 'false']);
  await click('#bold');
  equal(await call(), ['remove_mark(block 1, 0, 3, bold) → OK', false]);

  // Without a click first, the caret is in the first paragraph, and the view follows it from there too.
  await loadSource(documentOf(box('x', 'one'), editable('a', 'End')));
  await insert('y'.repeat(80000));
  equal(await look(), [at(1, 80000), true], 'a long insertion into a document just loaded');
  await clean();
}

// Without highlights, and with the older or no way to find the text under the pointer.
async function olderBrowsers() {
  const old = none => {
    delete Document.prototype.caretPositionFromPoint;
    if (none) delete Document.prototype.caretRangeFromPoint;
    delete window.Highlight;
    Object.defineProperty(CSS, 'highlights', { value: undefined });
  };
  for (const none of [false, true]) {
    const { identifier } = await chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${old})(${none})` });
    await navigate();
    await started();
    await loadSource(note('First', 'Second'));
    await evaluate(() => selected([0, 3]));
    const spot = await evaluate(() => {
      const range = document.createRange();
      range.setStart(document.querySelector('#view > p + p > span').firstChild, 4);
      const { left, top, height } = range.getBoundingClientRect();
      return [left, top + height / 2];
    });
    equal(await evaluate(([clientX, clientY]) => {
      document.querySelector('#view > p + p').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
      return look();
    }, spot), [at(1, none ? 0 : 4), true], 'a click');
    await evaluate(() => selected([0, 1], [0, 3]));
    await click('#italic');
    equal(await text('#call'), 'add_mark(block 0, 1, 3, italic) → OK');
    equal(await look(), [at(0, 1, 3), null]);
    await clean();
    await chrome.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
}

// Member names in the saved JSON are coloured, unless there are too many to mark.
async function savedJSON() {
  const keys = () => evaluate(() => CSS.highlights.has('keys') && [...CSS.highlights.get('keys')].map(String));
  await loadSource(documentOf(editable('a', 'not a "key": 1', { 'app.a': { '1"c': ' ', ':d': [] } })));
  equal(await keys(), ['format', 'version', 'blocks', 'id', 'kind', 'attrs', 'app.a', '1\\"c', ':d', 'content', 'text']
    .map(key => `"${key}"`), 'names in the saved JSON');
  await loadSource(note('x'.repeat(70000)));
  equal(await keys(), false, 'names in a long document');
  await loadSource(documentOf());
  equal(await keys(), ['"format"', '"version"', '"blocks"']);
  await loadSource(note('Short'));
  equal([await text('#json-notice'), await text('#view-notice')], ['', ''], 'no notice when all is shown');
  await clean();
}

// Each block has its own language, or the document's. Without either, none is claimed.
async function languages() {
  const shown = () => evaluate(() => [...document.querySelectorAll('#view p, #view div')].map(block =>
    [block.getAttribute('lang'), block.dir]));
  await pickSample('Languages and RTL');
  equal(await shown(), [['en', 'auto'], ['ar', 'rtl'], ['ja', 'ltr'], ['fr-ca', 'auto']]);
  await loadSource(documentOf(editable('a', 'One'),
    { ...box('x', 'one'), attrs: { lang: 'de' }, children: [editable('b', 'Two', { lang: 'fr', dir: 'rtl' })] }));
  equal(await shown(), [[null, 'auto'], ['de', 'auto'], ['fr', 'rtl']]);
}

// Below, at and past the end of the view, a label is whole, cut or left out, never an empty element.
async function readOnlyLabels() {
  const labels = async (length, ...boxes) => {
    await loadSource(JSON.stringify({ format: 'bloodyrich', version: 1, blocks: [
      ...(length ? [{ id: 'p', kind: 'paragraph', content: [{ text: 'x'.repeat(length) }] }] : []),
      ...boxes.map((label, i) => ({ id: 'b' + i, kind: 'note', label })),
    ] }));
    return evaluate(() => [...document.querySelectorAll('.readonly')].map(box =>
      [box.querySelector('code').textContent, box.querySelector('strong')?.textContent ?? null]));
  };
  const kind = 'note · Read-only';
  equal(await labels(0, undefined, 'note', 'Lunch', ' '), [[kind, null], [kind, 'note'], [kind, 'Lunch'], [kind, ' ']]);
  const fits = 65536 - 64 - 100;
  for (const room of [1, 68, 100]) equal(await labels(fits + 100 - room, undefined), [[kind, null]]);
  for (const [room, shown] of [[5, 'Lunch'], [4, 'Lunc'], [0, null], [-99, null]]) {
    equal(await labels(fits - room, 'Lunch'), [[kind, shown]], `label with room for ${room}`);
  }
}

async function inlineChips() {
  await pickSample('Line breaks');
  equal(JSON.parse(await text('#json')).blocks[0].content[1], { kind: 'break' });
  equal(await text('#view p'), 'Café du Pont\ufffc12 rue des Lilas');
  equal(await evaluate(() => {
    const [first, second] = document.querySelectorAll('#view p');
    const top = node => node.getBoundingClientRect().top;
    const [before, , after] = first.children;
    const [above, , blank, below] = second.children;
    return [top(after) > top(before), top(blank) > top(above), top(below) > top(blank)];
  }), [true, true, true], 'one break starts a line and two leave a blank line');
  await evaluate(() => selected([0, 12], [0, 13]));
  equal(await text('#position'), at(0, 13, 16), 'a hard break occupies three bytes after accented text');

  await loadSource(documentOf(editable('raw', [{ text: 'a\r\nb\u2028c\u2029d' }, { kind: 'break', label: 'hidden' }, { text: 'e' }])));
  equal(await text('#view p'), 'a  b c d\ufffce');
  equal(await evaluate(() => {
    const [from, , to] = document.querySelector('#view p').children;
    return to.getBoundingClientRect().top > from.getBoundingClientRect().top;
  }), true, 'a labelled break still ends the line');
  await evaluate(() => selected([0, 8], [0, 10]));
  equal(await text('#position'), at(0, 12, 16));

  await pickSample('Hard clusters');
  equal(await evaluate(() => [...document.querySelectorAll('#view p')].map(p => p.textContent)),
    ['Family 👨‍👩‍👧‍👦', 'Flags 🇮🇳🇯🇵🇺', 'Cafe\u0301\u0323 · क्षि', '\ufffc\u0301 beside a chip']);
  await evaluate(() => { window.offsets = []; return selected([0, 7], [0, 18]); });
  equal(await text('#position'), at(0, 7, 32));
  equal(await evaluate(() => window.offsets.splice(0)), [[0, 7, 1], [0, 18, 1]]);
  await evaluate(() => { delete window.offsets; });
  await click('#bold');
  equal(await text('#call'), 'add_mark(block 0, 7, 32, bold) → OK');

  await loadSource(documentOf(editable('cut', [{ text: 'a'.repeat(65536 - 97) }, { kind: 'app.user', label: 'X' }])));
  equal(await evaluate(() => document.querySelector('#view .chip').ariaLabel), 'app.user');

  await pickSample('Mention and link');
  const original = JSON.parse(await text('#json')).blocks[0].content;
  equal(await text('#view p'), 'Meet \ufffc at the riverside café at noon.');
  equal(await evaluate(() => [...document.querySelectorAll('#view p span')].map(run => run.className)),
    ['', 'chip', '', '', ''], 'no styling for link or underline');
  equal(await evaluate(() => {
    const chip = document.querySelector('#view .chip');
    return [chip.dataset.label, chip.ariaLabel, getComputedStyle(chip, '::before').content, chip.children.length];
  }), ['@Zoë', '@Zoë', '"@Zoë"', 0]);

  const clickChip = async (edge, byte) => {
    const [x, y] = await evaluate(edge => {
      const chip = document.querySelector('#view .chip');
      chip.scrollIntoView({ block: 'center' });
      const rect = chip.getBoundingClientRect();
      return [rect[edge] + (edge === 'left' ? 3 : -3), rect.top + rect.height / 2];
    }, edge);
    await mouse('mousePressed', x, y, 1);
    await mouse('mouseReleased', x, y, 1);
    await settled();
    equal(await text('#position'), at(0, byte), 'click ' + edge + ' of chip');
  };
  await clickChip('left', 5);
  await clickChip('right', 8);

  const beside = (index, edge) => evaluate(async (index, edge) => {
    await selected([0, index]);
    const caret = document.getElementById('caret').getBoundingClientRect();
    const chip = document.querySelector('#view .chip').getBoundingClientRect();
    return [Math.abs(caret.left - chip[edge]) < 1.5, caret.height > 10, caret.top < chip.bottom && caret.bottom > chip.top];
  }, index, edge);
  for (const [index, edge, byte] of [[5, 'left', 5], [6, 'right', 8]]) {
    await pickSample('Mention and link');
    equal(await beside(index, edge), [true, true, true], edge + ' edge of chip');
    equal(await text('#position'), at(0, byte));
    await insert('中');
    const expected = structuredClone(original);
    expected[index === 5 ? 0 : 2].text = index === 5 ? 'Meet 中' : '中 at the ';
    equal(JSON.parse(await text('#json')).blocks[0].content, expected);
    equal(await text('#position'), at(0, byte + 3));
  }

  await pickSample('Mention and link');
  await evaluate(() => selected([0, 5]));
  await evaluate(() => press('ArrowRight'));
  equal(await text('#position'), at(0, 8), 'one arrow crosses one node');
  await evaluate(() => press('ArrowLeft'));
  equal(await text('#position'), at(0, 5));
  await evaluate(() => selected([0, 5], [0, 6]));
  await click('#italic');
  equal(await text('#call'), 'add_mark(block 0, 5, 8, italic) → OK');
  equal(JSON.parse(await text('#json')).blocks[0].content, original);
  await evaluate(() => selected([0, 5], [0, 8]));
  await click('#bold');
  equal(await text('#call'), 'add_mark(block 0, 5, 10, bold) → OK');
  const marked = JSON.parse(await text('#json')).blocks[0].content;
  equal(marked[1], original[1]);
  equal(marked[2], { text: ' a', marks: ['bold'] });
  equal(await evaluate(() => document.getElementById('bold').ariaPressed), 'true');
  await click('#bold');
  equal(JSON.parse(await text('#json')).blocks[0].content, original);

  const label = '<b onclick="bad()">x</b>';
  await loadSource(documentOf(editable('x', [
    { kind: 'clock', marks: ['bold', 'italic'] }, { kind: 'app.user', label }, { text: '\ufffc' },
  ])));
  equal(await text('#view p'), '\ufffc\ufffc\ufffc');
  equal(await evaluate(() => [...document.querySelectorAll('#view p span')].map(run =>
    [run.className, run.getAttribute('data-label'), run.childElementCount])),
    [['chip', 'clock', 0], ['chip', label, 0], ['', null, 0]]);
  equal(await beside(0, 'left'), [true, true, true], 'before a leading chip');
  equal(await beside(1, 'right'), [true, true, true], 'between chips');
  await insert('!');
  equal(await text('#view p'), '\ufffc!\ufffc\ufffc');
  await loadSource(documentOf(editable('rtl', [{ kind: 'clock' }], { dir: 'rtl' })));
  equal(await beside(0, 'right'), [true, true, true], 'before the node in RTL');
  equal(await beside(1, 'left'), [true, true, true], 'after the node in RTL');
  await clickChip('right', 0);
  await clickChip('left', 3);
  await loadSource(documentOf(editable('safe', [{ text: '<em>é</em>' }, { kind: 'icon' }])));
  equal(await text('#view p'), '<em>é</em>\ufffc');
  await evaluate(() => selected([0, 1]));
  equal(await look(), [at(0, 1), true]);
  await clean();
}

async function readOnlyBlocks() {
  for (const [scheme, pixels] of [['light', 1280], ['dark', 1280], ['light', 360]]) {
    await media(scheme);
    await width(pixels);
    await pickSample('Read-only poll');
    await settled();
    const style = await evaluate(() => {
      const box = document.querySelector('#view > .readonly');
      return [getComputedStyle(box).userSelect, box.scrollWidth <= box.clientWidth,
        document.documentElement.scrollWidth <= innerWidth, box.querySelectorAll('[data-block]').length];
    });
    equal(style, ['none', true, true, 0], scheme + ' read-only box at ' + pixels);
    equal(await text('#view > .readonly > strong'), 'Where should we meet?');
    equal(await text('#view > .readonly > code'), 'app.poll · Read-only');
    equal(await text('#view > .readonly > span'), 'Choose a spot by Friday.');
    equal(await text('.readonly > div:not(.readonly)'), 'The café by the bridge.');
    equal(await text('.readonly .readonly strong'), 'Riverside café');
    equal(await text('#position'), 'Block 1 · byte 0');
  }
  await width(1280);
  const before = JSON.parse(await text('#json'));
  await evaluate(() => { targets.length = 0; });
  await insert('Yes! ');
  const after = JSON.parse(await text('#json'));
  equal(after.blocks[0], before.blocks[0]);
  equal(after.blocks[1].content[0].text, 'Yes! I’ll bring the postcards.');
  await click('.readonly > div:not(.readonly)');
  equal(await text('#position'), 'No paragraph selected');
  equal(await evaluate(() => document.getElementById('caret').hidden), true);
  // A selection that moves onto a box without a click leaves no paragraph selected either.
  await click('#view > p[data-block="1"]');
  equal(/^Block 1 · byte \d+$/.test(await text('#position')), true, 'paragraph selected again');
  await evaluate(() => getSelection().selectAllChildren(document.querySelector('.readonly strong')));
  await settled();
  equal(await evaluate(() => [getSelection().rangeCount, document.getElementById('position').textContent,
    document.getElementById('caret').hidden,
    [...document.getElementById('insert').elements].every(el => el.disabled)]),
  [0, 'No paragraph selected', true, true], 'a selection moved onto a box');
  await click('#bold');
  const call = await text('#call');
  await insert('Never');
  equal(await text('#call'), call, 'no call and no recovery without a paragraph selected');
  equal(JSON.parse(await text('#json')), after);
  // An arrow key pressed before the page hears of a selection inside a box moves the paragraph's caret.
  await pickSample('Read-only poll');
  equal(await text('#position'), 'Block 1 · byte 0');
  await evaluate(() => {
    getSelection().collapse(document.querySelector('.readonly strong').firstChild, 3);
    press('ArrowLeft');
  });
  await settled();
  equal(await text('#position'), 'Block 1 · byte 0', 'arrow key with the selection in a box');
  // With no paragraph selected, an arrow key starts from the first paragraph, not from block 0.
  await click('#view > .readonly > strong');
  equal(await text('#position'), 'No paragraph selected');
  await evaluate(() => press('ArrowLeft'));
  await settled();
  equal(await text('#position'), 'Block 1 · byte 0', 'arrow key after a click on a box');

  await loadSource(JSON.stringify({ format: 'bloodyrich', version: 1,
    blocks: [{ id: 'x', kind: 'future', label: '<b>Later</b>', attrs: { dir: 'rtl' },
      content: [{ text: '<img src=x>' }], children: [{ id: 'y', kind: 'paragraph' }, { id: 'z', kind: 'note' }] }] }));
  // The line naming the kind reads left to right, and only an empty paragraph needs a line break.
  equal(await evaluate(() => [document.querySelector('.readonly').dir, document.querySelector('.readonly code').dir,
    [...document.querySelectorAll('#view br')].map(br => br.parentElement.className + br.parentElement.tagName)]),
  ['rtl', 'ltr', ['DIV']]);
  equal(await text('.readonly code'), 'future · Read-only');
  equal(await text('.readonly strong'), '<b>Later</b>');
  equal(await text('.readonly span'), '<img src=x>');
  equal(await evaluate(() => document.querySelector('#view img, #view b') === null), true);
  equal(await evaluate(() => [...document.getElementById('insert').elements].every(el => el.disabled)), true);
  // With no paragraph to move in, arrow keys do nothing.
  for (const shiftKey of [false, true]) {
    await evaluate(shiftKey => press('ArrowRight', { shiftKey }), shiftKey);
    await settled();
    equal(await evaluate(() => [document.getElementById('position').textContent,
      document.getElementById('caret').hidden]), ['No paragraph selected', true], 'arrow key without a paragraph');
  }
  const loaded = await text('#call');
  await insert('Never');
  equal(await text('#call'), loaded, 'no call and no recovery in a read-only document');
  equal(await evaluate(() => targets), [1], 'only the editable paragraph reached Wasm');
  await clean();
}

async function refusals() {
  await pickSample('Empty document');
  equal(await text('#view'), '', 'interface text stays out of the document');
  equal(await text('#view-notice'), 'This document has no paragraphs. Load another document to try edits.');
  await pickSample('Plain text');
  const before = await text('#json');
  for (const [sample, status] of [
    ['Newer version', 'DECODE_NEWER_VERSION'],
    ['Older version', 'DECODE_OLDER_VERSION'],
  ]) {
    await pickSample(sample);
    equal(await text('#call'), `load(60 bytes) → ${status}`);
    equal(await text('#problem'), `${status} at byte 41. The current document is unchanged.`);
    equal(await text('#json'), before);
  }

  for (const [sample, status, token] of [
    ['Paragraph with children', 'DECODE_UNEXPECTED_MEMBER', '['],
    ['Blocks too deep', 'DECODE_BLOCK_TOO_DEEP', '{'],
  ]) {
    await pickSample(sample);
    equal((await text('#problem')).startsWith(status + ' at byte '), true);
    equal(await evaluate(() => {
      const source = document.getElementById('source');
      return source.value.slice(source.selectionStart, source.selectionEnd);
    }), token);
    equal(await text('#json'), before);
  }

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
  await clean(2);

  // Any other error is handled the same, but not called a trap. Marks are covered like insertions.
  for (const [i, kind, reason, mark] of [[3, 'Error', 'The operation failed.', 'bold'],
    [4, 'RuntimeError', 'WebAssembly trapped.', 'italic']]) {
    const before = await text('#json');
    await evaluate(() => selected([0, 0], [0, 3]));
    await evaluate((kind, mark) => {
      window.fault = window[kind] ?? WebAssembly[kind];
      document.getElementById(mark).click();
      window.fault = undefined;
    }, kind, mark);
    equal(await text('#call'), reason + ' Restored the last saved document in a new instance.');
    equal([await text('#json'), await text('#position')], [before, at(0, 0)]);
    await evaluate(() => selected([0, 0], [0, 3]));
    await evaluate(mark => document.getElementById(mark).click(), mark);
    equal(await text('#call'), `add_mark(block 0, 0, 3, ${mark}) → OK`, 'the new instance works');
    await clean(i);
  }
  await evaluate(() => selected([0, 0]));

  await evaluate(() => { window.trap = window.broken = true; });
  await insert('lost');
  equal(await evaluate(() => {
    const { role, className, hidden, firstElementChild } = document.getElementById('startup');
    return [role, className, hidden, firstElementChild.textContent];
  }), ['alert', 'error', false, 'WebAssembly trapped. Recovery failed. Copy the saved JSON before retrying.']);
  equal(await evaluate(() => [document.getElementById('insert').inert, document.getElementById('load').disabled,
    document.getElementById('samples').disabled, document.getElementById('copy').disabled]), [true, true, true, false],
  'only copying is left');
  await evaluate(() => { window.offsets = []; return selected([0, 1]); });
  equal(await evaluate(() => window.offsets), [], 'no reads from a discarded instance');
  await clean(5);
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

  // With no room left, edits are refused: the view stays and the typed text can be shortened.
  const call = () => evaluate(() => {
    const element = document.getElementById('call');
    return [element.textContent, element.classList.contains('error'), element.children.length,
      element.firstElementChild.tagName, window.shown === document.querySelector('#view > p')];
  });
  await evaluate(() => { window.shown = document.querySelector('#view > p'); });
  await insert('x');
  equal(await call(),
    ['insert_text(block 0, offset 0, 1 bytes) → EDIT_DOCUMENT_TOO_LARGE', true, 1, 'SPAN', true]);
  equal(await evaluate(() => document.getElementById('text').value), 'x', 'the refused text stays in the field');
  await evaluate(() => selected([0, 0], [0, 3]));
  await evaluate(() => document.getElementById('bold').click());
  equal(await call(), ['add_mark(block 0, 0, 3, bold) → EDIT_DOCUMENT_TOO_LARGE', true, 1, 'SPAN', true]);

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
  await besideReadOnlyBlocks();
  await nativeRanges();
  await clicks();
  await keyboard();
  await selectionAcrossLoads();
  await edits();
  await savedJSON();
  await languages();
  await readOnlyLabels();
  await inlineChips();
  await readOnlyBlocks();
  await refusals();
  await clean();
  const times = await largeInputs();
  await clean();
  await recovery();
  await navigate();
  await started();
  const saved = await text('#json');
  await evaluate(() => { window.trapRead = true; return selected([0, 7]); });
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance.');
  equal(await text('#json'), saved);
  await clean(2);
  await navigate();
  await started();
  await clean();
  await olderBrowsers();
  await navigate();
  await started();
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
