import codes from '../dist/playground/status.mjs';
import { samples, invalid } from '../dist/playground/samples.mjs';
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
function instrument(codes) {
  window.violations = [];
  window.instances = 0;
  window.calls = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const $ = id => document.getElementById(id);
  document.addEventListener('beforeinput', () => { window.start = performance.now(); }, true);
  document.addEventListener('beforeinput', event => {
    window.duration = performance.now() - start;
    if (event.cancelable && !event.defaultPrevented) violations.push('native edit: ' + event.inputType);
  });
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
  window.selected = (...ends) => new Promise(resolve => {
    getSelection().removeAllRanges();
    document.addEventListener('selectionchange', () => resolve(), { once: true });
    select(...ends);
  });

  // Read the live handle independently, including the direction of selection.
  function inspect(api, handle, provisional, outside) {
    const ptr = api.blood_alloc(88, 16);
    const read = p => Number(new DataView(api.memory.buffer).getBigUint64(p, true));
    const ok = status => { if (status !== codes.OK) throw new Error('probe status ' + status); };
    ok(api.bloodyrichtext_state_save_length(handle, ptr));
    const length = read(ptr);
    const buffer = api.blood_alloc(length, 16);
    ok(api.bloodyrichtext_state_save(handle, buffer, length, ptr));
    const saved = decoder.decode(new Uint8Array(api.memory.buffer, buffer, length));
    api.blood_free(buffer, length);
    const { blocks } = JSON.parse(saved);
    const view = $('view');
    const selection = getSelection();
    const problem = message => { throw new Error(message + ' at ' + $('position').textContent + ', ' + $('call').textContent.slice(0, 150)); };
    const preview = $('json').textContent;
    if ($('json-notice').textContent) {
      if (preview !== window.preview(saved).text) problem('clipped preview');
    } else if (preview !== window.preview(saved).text) problem('JSON mismatch');
    if (!provisional) {
      if (!$('view-notice').textContent && view.children.length !== blocks.length) problem('block count');
      for (const [i, element] of [...view.children].entries()) {
        const block = blocks[i];
        if (!['paragraph', 'heading', 'quote', 'code', 'bullet', 'numbered', 'task'].includes(block.kind)) continue;
        const text = (block.content ?? []).map(item => item.text ?? '\ufffc').join('');
        const clipped = $('view-notice').textContent && i === view.children.length - 1;
        if ((clipped ? !text.startsWith(element.textContent) : text !== element.textContent) ||
            element.dataset.kind !== block.kind) problem('incorrect block ' + i);
      }
    }
    function endpoint(which, node, offset) {
      const status = api.bloodyrichtext_state_selection(handle, which, ptr + 24, 64, ptr, ptr + 8, ptr + 16);
      if (status === codes.NO_SELECTION) return null;
      ok(status);
      const id = decoder.decode(new Uint8Array(api.memory.buffer, ptr + 24, read(ptr)));
      const place = new DataView(api.memory.buffer).getUint32(ptr + 8, true);
      const byte = read(ptr + 16);
      const i = blocks.findIndex(block => block.id === id);
      const element = view.children[i];
      if (!outside && !provisional && !$('position').textContent.includes('Outside preview')) {
        if (place === codes.PLACE_OFFSET) {
          if (!element?.contains(node)) problem('wrong DOM block for ' + id);
          const prefix = document.createRange();
          prefix.setStart(element, 0);
          prefix.setEnd(node, offset);
          if (encoder.encode(prefix.toString()).length !== byte) problem('DOM offset for ' + id);
        } else if (node !== view || offset !== i + Number(place === codes.PLACE_AFTER)) problem('atomic edge ' + id);
      }
      return [id, place === codes.PLACE_OFFSET ? byte : place === codes.PLACE_BEFORE ? 'Before' : 'After'];
    }
    const anchor = endpoint(codes.END_ANCHOR, selection.anchorNode, selection.anchorOffset);
    const head = endpoint(codes.END_HEAD, selection.focusNode, selection.focusOffset);
    ok(api.bloodyrichtext_state_composing(handle, ptr));
    const composing = new DataView(api.memory.buffer).getUint32(ptr, true);
    api.blood_free(ptr, 88);
    const describe = ([id, place]) => id + ' · ' + (typeof place === 'number' ? 'byte ' + place : place);
    const label = !anchor ? (blocks.length ? 'No selection' : 'No blocks') : describe(anchor) +
      (describe(anchor) === describe(head) ? '' : ' → ' + describe(head));
    if ($('position').textContent !== label + (view.classList.contains('clipped') ? ' · Outside preview' : '')) {
      problem('position label');
    }
    if (Boolean(composing) !== provisional) problem('composition');
    if (!outside && !provisional && anchor && !view.classList.contains('clipped')) {
      const headBlock = view.children[blocks.findIndex(b => b.id === head[0])];
      const chip = selection.focusNode?.parentElement?.closest('.chip');
      const drawn = document.getElementById('caret');
      const needsCaret = typeof head[1] === 'number' && describe(anchor) === describe(head) &&
        (Boolean(chip) || selection.focusNode === headBlock);
      if (needsCaret !== !drawn.hidden) problem('drawn caret');
    }
    if (live !== 1 || violations.length) problem('lifetime or CSP ' + violations);
    return { saved: length < 100000 ? saved : length, anchor, head, call: $('call').textContent.slice(0, 150) };
  }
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
        bloodyrichtext_state_new(p, n, out, offset) {
          const status = exports.bloodyrichtext_state_new(p, n, out, offset);
          if (status === codes.OK) {
            live++;
            const h = new DataView(exports.memory.buffer).getBigUint64(out, true);
            window.inspect = (...args) => inspect(exports, h, ...args);
          }
          return status;
        },
        bloodyrichtext_state_free(handle) {
          live--;
          return exports.bloodyrichtext_state_free(handle);
        },
        bloodyrichtext_state_available() { throw new Error('dry run'); },
        bloodyrichtext_state_select(...args) {
          calls.push('select');
          return exports.bloodyrichtext_state_select(...args);
        },
        bloodyrichtext_state_update_composition(h, p, n) {
          calls.push(decoder.decode(new Uint8Array(exports.memory.buffer, p, n)));
          return exports.bloodyrichtext_state_update_composition(h, p, n);
        },
        bloodyrichtext_state_commit_composition(...args) {
          if (window.refuseCommit) return codes.COMPOSITION_REFUSED;
          return exports.bloodyrichtext_state_commit_composition(...args);
        },
        bloodyrichtext_byte_offset(handle, block, index, unit, out) {
          if (window.trapRead) {
            window.trapRead = false;
            out = 0;
          }
          window.offsets?.push([Number(block), Number(index), unit]);
          return exports.bloodyrichtext_byte_offset(handle, block, index, unit, out);
        },
        bloodyrichtext_state_run(handle, command, param, ptr, length) {
          if (window.fault) throw new window.fault('In a mark');
          return exports.bloodyrichtext_state_run(handle, command, param, window.trap ? 0xfffffff0 : ptr, length);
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
  window.preview = (await import('./render.mjs')).preview;
  while (!document.getElementById('startup').hidden) {
    if (document.getElementById('startup').role === 'alert') throw new Error('The page did not start');
    await new Promise(requestAnimationFrame);
  }
});

async function invariant(expected, provisional = false, outside = false) {
  const result = await evaluate((...args) => inspect(...args), provisional, outside);
  checks++;
  if (expected !== undefined) equal(result.saved, expected, result.call);
  return result;
}

async function loadSource(source) {
  await evaluate(source => {
    document.getElementById('source').value = source;
    document.getElementById('load').click();
  }, source);
  return invariant(undefined, false, Boolean(await text('#problem')));
}

const documentOf = (...blocks) => JSON.stringify({ format: 'bloodyrich', version: 1, blocks });
const editable = (id, text, attrs) =>
  ({ id, kind: 'paragraph', ...(attrs && { attrs }), content: typeof text === 'string' ? [{ text }] : text });
const box = (id, text) => ({ id, kind: 'note', label: 'Read ' + id, content: [{ text }] });
const note = (...texts) => documentOf(...texts.map((text, i) => editable('p' + i, text)));
async function pickSample(name) {
  await evaluate(name => {
    const menu = document.getElementById('samples');
    menu.value = [...menu.options].find(option => option.text === name).value;
    menu.dispatchEvent(new Event('change'));
  }, name);
  return invariant(undefined, false, Boolean(await text('#problem')));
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
  return invariant(undefined, false, selector === '#source');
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
    for (const selector of ['#italic', '#bold', '#copy', '#load', '#samples']) {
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
      const old = p.dataset.block;
      p.dataset.block = '99999';
      const style = getComputedStyle(p, '::before');
      const number = p.offsetWidth - parseFloat(style.right) - parseFloat(style.width);
      const lines = Math.round(parseFloat(style.height) / parseFloat(style.lineHeight));
      p.dataset.block = old;
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        lines,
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

const shift = 8, ctrl = 2;
let mod, word;
const insert = async (text, expected) => {
  await chrome.send('Input.insertText', { text });
  return invariant(expected);
};
const select = async (...ends) => {
  await evaluate((...ends) => selected(...ends), ...ends);
  return invariant();
};
const button = async id => {
  await evaluate(id => document.getElementById(id).click(), id);
  return invariant();
};
const keys = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, Escape: 27,
  Enter: 13, Home: 36, End: 35, Backspace: 8, Delete: 46, PageUp: 33, PageDown: 34 };
async function key(key, modifiers = 0, expected) {
  for (const type of ['keyDown', 'keyUp']) {
    await chrome.send('Input.dispatchKeyEvent', { type, key, modifiers,
      code: keys[key] ? key : 'Key' + key.toUpperCase(), windowsVirtualKeyCode: keys[key] ?? key.toUpperCase().charCodeAt(0) });
  }
  return invariant(expected, false, await evaluate(() => document.activeElement.id !== 'view'));
}
async function input(inputType, data, expected) {
  const prevented = await evaluate((inputType, data) => {
    const event = new InputEvent('beforeinput', { cancelable: true, bubbles: true, inputType, data });
    return !document.getElementById('view').dispatchEvent(event);
  }, inputType, data);
  equal(prevented, true, inputType);
  return invariant(expected);
}
const states = () => evaluate(() => ['undo', 'redo'].map(id => !document.getElementById(id).disabled));
const pressed = id => evaluate(id => document.getElementById(id).ariaPressed, id);
const block = (kind, text, attrs, id = 'p') => ({ ...editable(id, text, attrs), kind });
const doc = (kind, text, attrs) => documentOf(block(kind, text, attrs));
const empty = note(undefined);
const marked = (text, ...marks) => ({ text, marks });

async function scenarios() {
  const mac = await evaluate(() => navigator.platform.startsWith('Mac'));
  mod = mac ? 4 : ctrl;
  word = mac ? 1 : ctrl;
  equal(await evaluate(() => {
    const view = document.getElementById('view');
    return [view.isContentEditable, view.spellcheck, view.getAttribute('autocorrect'), view.autocapitalize,
      view.role, view.ariaMultiLine, view.getAttribute('aria-labelledby')];
  }), [true, false, 'off', 'none', 'textbox', 'true', 'document-title']);
  await invariant();
  await loadSource(empty);
  equal((await key('Tab', 0, empty)).call.endsWith('COMMAND_NOT_TEXT'), true, 'first Tab stays in the view');
  await input('insertText', null, empty);
  equal(await states(), [false, false]);
  equal((await key('Backspace', 0, empty)).call, 'state_run(delete_backward) → COMMAND_NOTHING_TO_CHANGE');
  equal((await key('Delete', 0, empty)).call, 'state_run(delete_forward) → COMMAND_NOTHING_TO_CHANGE');
  for (const flags of [0, shift]) equal((await key('Tab', flags, empty)).call.endsWith('COMMAND_NOT_TEXT'), true);
  let typed = '';
  for (const ch of 'type') {
    typed += ch;
    equal((await insert(ch, note(typed))).call, `state_run(insert_text, "${ch}") → OK`);
  }
  equal(await states(), [true, false]);
  await key('z', mod, empty);
  equal(await states(), [false, true]);
  await key('z', shift + mod, note('type'));
  equal((await click('#undo')).saved, empty);
  equal((await click('#redo')).saved, note('type'));
  await input('historyUndo', null, empty);
  await input('historyRedo', null, note('type'));
  await key('z', mod, empty);
  await key('y', ctrl, note('type'));
  equal((await key('a', mod, note('type'))).call, 'state_select_all → OK');
  await insert('a', note('a'));
  await key('Backspace', 0, empty);
  await input('insertText', 'a', note('a'));
  equal((await key('ArrowLeft')).call, 'state_move(cluster, backward, false) → OK');
  await key('Delete', 0, empty);
  await key('Escape');
  await key('Tab');
  equal(await evaluate(() => document.activeElement.id), 'copy');
  await formatting();
  await blocksAndLists();
  await movement();
  await pointer();
  await clipboard();
  await compositions();
  await rendering();
  await clean();

  const largest = samples.reduce((a, b) => a.source.length > b.source.length ? a : b);
  await pickSample(largest.name);
  const after = JSON.parse(largest.source);
  after.blocks[0].content[0].text = 'x' + after.blocks[0].content[0].text;
  await insert('x', JSON.stringify(after));
  const ms = await evaluate(() => duration);
  equal(ms < 100, true, 'one typed key in ' + largest.name + ': ' + ms + ' ms');
  return largest.name + ' key ' + ms.toFixed(2) + ' ms';
}

async function formatting() {
  for (const [mark, shortcut, format] of [
    ['bold', 'b', 'formatBold'], ['italic', 'i', 'formatItalic'], ['underline', 'u', 'formatUnderline'],
    ['strikethrough', 'x', 'formatStrikeThrough'], ['code', 'e'],
  ]) {
    const saved = note([marked('x', mark)]);
    await loadSource(empty);
    equal(await pressed(mark), 'false');
    equal((await click('#' + mark)).saved, empty);
    equal(await evaluate(() => document.activeElement.id), 'view');
    equal(await pressed(mark), 'true');
    equal(await states(), [false, false]);
    await insert('x', saved);
    equal(await pressed(mark), 'true');
    const flags = mod + (shortcut === 'x' ? shift : 0);
    await key(shortcut, flags, saved);
    equal(await pressed(mark), 'false');
    await insert('!', note([marked('x', mark), { text: '!' }]));
    if (format) {
      await loadSource(empty);
      await input(format, null, empty);
      equal(await pressed(mark), 'true');
    }
  }
  const original = note([{ text: 'é1' }, marked('bold', 'bold'), marked('both', 'bold', 'italic'), { text: 'end' }]);
  await loadSource(original);
  for (const [from, to, bold, italic] of [[2, 6, 'true', 'false'], [2, 10, 'true', 'mixed'],
    [6, 10, 'true', 'true'], [5, 7, 'true', 'mixed'], [1, 3, 'mixed', 'false'], [9, 11, 'mixed', 'mixed'],
    [0, 13, 'mixed', 'mixed'], [4, 4, 'true', 'false']]) {
    await select([0, from], [0, to]);
    equal([await pressed('bold'), await pressed('italic')], [bold, italic]);
  }
  await select([0, 10], [0, 2]);
  await button('bold');
  equal((await button('italic')).saved, note([{ text: 'é1' }, marked('boldboth', 'italic'), { text: 'end' }]));
  equal(await evaluate(() => [...document.querySelectorAll('#view span')].map(run => run.className)), ['', 'italic', '']);
  await evaluate(() => { document.getElementById('copied').textContent = 'Copied'; });
  await select([0, 1]);
  const size = Number((await text('#size')).split(' ')[0]);
  equal((await insert('🌍"')).head, ['p0', 7]);
  equal(await text('#size'), `${size + 6} of 16,777,216 bytes`);
  equal(await text('#copied'), '');
  equal(await text('#view'), 'é🌍"1boldbothend');
  for (const mark of ['code', { kind: 'link', attrs: { href: '/guide' } }]) {
    await loadSource(note([marked('cat', 'bold', mark)]));
    await key('End', ctrl);
    await insert('s', note([marked('cat', 'bold', mark), marked('s', 'bold')]));
  }
  await loadSource(empty);
  await evaluate(mac => {
    const view = document.getElementById('view');
    view.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: mac, ctrlKey: !mac, cancelable: true }));
    view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'formatBold', cancelable: true }));
    view.dispatchEvent(new KeyboardEvent('keyup', { key: 'b' }));
  }, mod === 4);
  await invariant(empty);
  equal(await pressed('bold'), 'true', 'key and input toggle once');
  await input('formatBold', null, empty);
  equal(await pressed('bold'), 'false');
}

async function blocksAndLists() {
  for (const kind of ['paragraph', 'heading', 'quote', 'code', 'bullet', 'numbered', 'task']) {
    const attrs = kind === 'heading' ? { level: 3 } : kind === 'task' ? { checked: true } : undefined;
    const initial = doc(kind, 'a', attrs);
    await loadSource(initial);
    await insert('x', doc(kind, 'xa', attrs));
    const second = block(kind, 'a', kind === 'task' ? undefined : attrs, 'b-0');
    await key('Enter', 0, kind === 'code' ? doc('code', 'x\na') : documentOf(block(kind, 'x', attrs), second));
    await loadSource(initial);
    await key('Backspace', 0, doc('paragraph', 'a'));
    await loadSource(initial);
    await key('End', ctrl);
    const next = kind === 'heading' ? 'paragraph' : kind;
    await key('Enter', 0, kind === 'code' ? doc('code', 'a\n') :
      documentOf(block(kind, 'a', attrs), block(next, undefined, undefined, 'b-0')));
  }
  await loadSource(doc('quote'));
  await key('Enter', 0, doc('paragraph'));
  await loadSource(doc('code'));
  equal((await key('b', mod)).call, 'state_run(toggle_mark, bold) → COMMAND_NOT_ALLOWED');
  await key('Enter', shift, doc('code', '\n'));
  await key('Enter', mod, documentOf(block('code', '\n'), editable('b-0')));
  await loadSource(doc('code', 'a\nb'));
  await key('Backspace', 0, doc('paragraph', [{ text: 'a' }, { kind: 'break' }, { text: 'b' }]));
  for (const kind of ['bullet', 'numbered', 'task']) {
    for (const name of ['Enter', 'Backspace']) {
      await loadSource(doc(kind, undefined, { indent: 1 }));
      await key(name, 0, doc(kind));
      await key(name, 0, doc('paragraph'));
    }
  }
  const first = block('bullet', 'a');
  const list = level => documentOf(first, block('numbered', 'b', level ? { indent: level } : undefined, 'n'));
  await loadSource(list(0));
  equal((await key('Tab', 0, list(0))).call.endsWith('COMMAND_NOTHING_TO_CHANGE'), true);
  await key('ArrowDown', mod);
  await key('Tab', 0, list(1));
  await key('Tab', 0, list(1));
  await key('Tab', shift, list(0));
  await loadSource(note('a', 'b'));
  await select([1, 0]);
  await key('Backspace', 0, note('ab'));
  await key('Enter', shift, note([{ text: 'a' }, { kind: 'break' }, { text: 'b' }]));
  await loadSource(empty);
  await input('insertParagraph', null, documentOf(editable('p0'), editable('b-0')));
  await input('insertLineBreak', null, documentOf(editable('p0'), editable('b-0', [{ kind: 'break' }])));
  await input('deleteContentBackward', null, documentOf(editable('p0'), editable('b-0')));
  await key('Home', ctrl);
  await input('deleteContentForward', null, documentOf(editable('b-0')));
}

async function movement() {
  const original = note('one two three', undefined, 'last words');
  for (const [start, k, flags, expected] of [
    [5, 'ArrowLeft', 0, 4], [5, 'ArrowRight', 0, 6], [5, 'ArrowLeft', word, 4], [5, 'ArrowRight', word, 7],
    [6, 'ArrowLeft', word + shift, 4], [5, 'ArrowRight', word + shift, 7],
    [5, 'Home', 0, 0], [5, 'End', 0, 13], [5, 'Home', shift, 0], [5, 'End', shift, 13],
    [0, 'ArrowLeft', 0, 0], [0, 'ArrowLeft', shift, 0], [13, 'ArrowRight', 0, [1, 0]],
    [5, 'ArrowDown', 0, [1, 0]], [5, 'ArrowDown', shift, [1, 0]], [[1, 0], 'ArrowUp', 0, 0],
    [[1, 0], 'ArrowLeft', 0, 13], [[1, 0], 'ArrowRight', 0, [2, 0]], [[1, 0], 'Home', shift, [1, 0]],
    [[2, 5], 'ArrowUp', shift, [1, 0]], [[2, 10], 'ArrowRight', shift, [2, 10]],
    [[2, 5], 'ArrowUp', mod + shift, 0], [5, 'ArrowDown', mod, [2, 10]],
    [5, 'End', ctrl + shift, [2, 10]], [[2, 5], 'Home', ctrl, 0],
    ...(mod === ctrl ? [] : [[5, 'ArrowLeft', mod, 0], [5, 'ArrowRight', mod, 13], [5, 'ArrowLeft', mod + shift, 0],
      [5, 'ArrowRight', mod + shift, 13], [[2, 5], 'ArrowUp', mod, 0]]),
  ]) {
    await loadSource(original);
    const pos = n => Array.isArray(n) ? n : [0, n];
    const name = n => ['p' + pos(n)[0], pos(n)[1]];
    await select(pos(start));
    const { anchor, head } = await key(k, flags, original);
    equal([anchor, head], [name(flags & shift ? start : expected), name(expected)], k + ' from ' + start);
  }
  for (const [a, b, k, flags, newA, newB] of [
    [2, 5, 'ArrowRight', shift, 2, 6], [5, 2, 'ArrowRight', shift, 5, 3],
    [2, 5, 'ArrowLeft', 0, 2, 2], [5, 2, 'ArrowRight', 0, 5, 5], [4, 5, 'ArrowLeft', shift, 4, 4],
  ]) {
    await select([0, a], [0, b]);
    const result = await key(k, flags, original);
    equal([result.anchor, result.head], [['p0', newA], ['p0', newB]]);
  }
  for (const dir of ['ltr', 'rtl']) {
    const content = [{ text: '👨‍👩‍👧‍👦🇮🇳éक्षि' }, { kind: 'chip' }, { text: '\u0301' }, { kind: 'break' }];
    const source = doc('paragraph', content, { dir });
    await loadSource(source);
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const offsets = [0, 25, 33, 36, 48, 51, 53, 56];
    for (const byte of offsets.slice(1)) equal((await key(forward, 0, source)).head, ['p', byte]);
    for (const byte of offsets.slice(0, -1).reverse()) equal((await key(back, 0, source)).head, ['p', byte]);
    for (const remainder of ['🇮🇳éक्षि', 'éक्षि', 'क्षि', '']) {
      await key('Delete', 0, doc('paragraph', [...(remainder ? [{ text: remainder }] : []), ...content.slice(1)], { dir }));
      await insert('x', doc('paragraph', [{ text: 'x' + remainder }, ...content.slice(1)], { dir }));
      await key('Backspace');
    }
    await key('Delete', 0, doc('paragraph', content.slice(2), { dir }));
    await key('Delete', 0, doc('paragraph', content.slice(3), { dir }));
    await key('Delete', 0, doc('paragraph', undefined, { dir }));
  }

  const divider = { id: 'd', kind: 'divider' };
  const unknown = box('u', 'Unknown');
  const surround = (...middle) => documentOf(editable('a', 'AB'), ...middle, editable('b', 'CD'));
  const whole = surround(divider, unknown);
  await loadSource(whole);
  equal((await select(['#view', 0])).head, ['a', 0]);
  equal((await select(['#view', 4])).head, ['b', 2]);
  equal((await select(['#view', 1])).head, ['d', 'Before']);
  equal((await select(['#view', 2])).head, ['d', 'After']);
  equal((await select(['#view', 3])).head, ['u', 'After']);
  equal((await select(['#view', 1], ['#view', 2])).head, ['d', 'After']);
  equal((await select(['.divider', 0], [3, 1])).anchor, ['d', 'Before']);
  equal((await select([0, 1], ['.divider', 0])).head, ['d', 'After']);
  equal((await select(['#view > .readonly', 0])).head, ['u', 'Before']);
  equal((await select(['#view > .readonly > span', 2, 'text'])).head, ['u', 'After']);
  for (const [selector, id] of [['.divider', 'd'], ['.readonly', 'u']]) {
    await select([0, 1]);
    const [x, y] = await evaluate(selector => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [box.right - 5, box.top + box.height / 2];
    }, selector);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await chrome.send('Input.dispatchMouseEvent', { type, x, y, modifiers: shift, button: 'left', clickCount: 1 });
    }
    await settled();
    const result = await invariant(whole);
    equal([result.anchor, result.head], [['a', 1], [id, 'After']]);
    equal((await click(selector)).head, [id, 'Before']);
  }
  await select([0, 2]);
  await key('ArrowRight');
  await key('ArrowRight', shift);
  equal(await evaluate(() => document.querySelector('.divider').className), 'divider selected');
  await key('ArrowLeft');
  equal(await evaluate(() => document.querySelector('.divider').className), 'divider before');
  await select([0, 2]);
  for (const pos of [['d', 'Before'], ['d', 'After'], ['u', 'Before'], ['u', 'After'], ['b', 0]]) {
    equal((await key('ArrowRight', 0, whole)).head, pos);
    if (pos[1] !== 0) equal(await evaluate(edge => document.querySelector('#view > .' + edge) !== null,
      pos[1].toLowerCase()), true);
  }
  await key('Backspace', 0, whole);
  equal(await evaluate(() => document.querySelector('#view > .readonly').classList.contains('selected')), true);
  await key('Backspace', 0, surround(divider));
  await select([0, 2]);
  await key('Delete', 0, surround(divider));
  equal(await evaluate(() => document.querySelector('#view > .divider').classList.contains('selected')), true);
  await key('Delete', 0, surround());
  for (const atom of [unknown, divider]) {
    await loadSource(surround(atom));
    await select([2, 1], [0, 1]);
    equal(await evaluate(() => document.querySelectorAll('#view > .selected').length), 1);
    await insert('x', documentOf(editable('a', 'AxD')));
    await key('z', mod, surround(atom));
    await button('bold');
    await invariant(documentOf(editable('a', [{ text: 'A' }, marked('B', 'bold')]), atom,
      editable('b', [marked('C', 'bold'), { text: 'D' }])));
  }
  await loadSource(documentOf(divider));
  await key('Enter', 0, documentOf(editable('b-0'), divider));
  await loadSource(documentOf(divider));
  await key('ArrowRight');
  await key('Backspace');
  await key('Backspace', 0, documentOf(editable('b-0')));

  const wrapped = 'word '.repeat(100).trim();
  await loadSource(note(wrapped));
  await select([0, 8]);
  const down = await key('ArrowDown');
  equal(down.head[1] > 20 && down.head[1] < 200, true);
  const up = await key('ArrowUp');
  equal(up.head, ['p0', 8]);
  equal(up.call, 'state_select → OK');
  equal((await key('End')).head[1] < 200, true);
  await select([0, wrapped.length]);
  equal((await key('Home')).head[1] > 200, true);
  await select([0, 400]);
  const y = () => evaluate(() => getSelection().getRangeAt(0).getBoundingClientRect().top);
  const wide = await y();
  await width(360);
  await settled();
  equal(await y() > wide, true);
  await invariant(note(wrapped));
  await width(1280);
  await loadSource(note(...Array(40).fill('A line')));
  const paged = await key('PageDown', shift);
  equal(Number(paged.head[0].slice(1)) >= 8 && Number(paged.head[0].slice(1)) < 20, true, JSON.stringify(paged.head));
  equal(paged.anchor, ['p0', 0]);
  equal((await key('PageUp')).head, ['p0', 0]);
  await evaluate(() => {
    const selection = getSelection();
    window.moves = 0;
    selection.modify = function (...args) {
      moves++;
      return Selection.prototype.modify.apply(this, args);
    };
  });
  equal((await key('PageUp')).head, ['p0', 0]);
  equal(await evaluate(() => { delete getSelection().modify; return moves; }), 1, 'stop when layout cannot move');
  await key('End', ctrl);
  equal(await evaluate(() => document.querySelector('.sheet').scrollTop > 100), true);
  await key('Home', ctrl);
  equal(await evaluate(() => document.querySelector('.sheet').scrollTop < 50), true);
  await key('End', ctrl);
  await evaluate(() => { document.querySelector('.sheet').scrollTop = 0; });
  equal((await insert('!')).head, ['p39', 7]);
  equal(await evaluate(() => {
    const line = getSelection().getRangeAt(0).getBoundingClientRect();
    const sheet = document.querySelector('.sheet').getBoundingClientRect();
    return line.top >= sheet.top - 1 && line.bottom <= sheet.bottom + 1;
  }), true, 'caret scrolled into view');
  await evaluate(() => { document.getElementById('json').scrollTop = document.getElementById('source').scrollTop = 200; });
  await loadSource(note(...Array(40).fill('A line')));
  equal(await evaluate(() => ['.sheet', '#json', '#source'].map(q => document.querySelector(q).scrollTop)), [0, 0, 0]);
}

async function pointer() {
  const original = note('Hello world', 'Second one', undefined);
  await loadSource(original);
  const spot = (block, offset) => evaluate((block, offset) => {
    const line = document.createRange();
    line.setStart(document.querySelector('#view').children[block].firstChild.firstChild, offset);
    const { x, y, height } = line.getBoundingClientRect();
    return [x, y + height / 2];
  }, block, offset);
  const chosen = async (pos, count, modifiers = 0) => {
    const [x, y] = pos;
    for (const type of ['mousePressed', 'mouseReleased']) {
      await chrome.send('Input.dispatchMouseEvent', { type, x, y, modifiers, button: 'left', clickCount: count });
    }
    await settled();
    return invariant(original);
  };
  const one = await spot(0, 2), two = await spot(1, 5);
  equal((await chosen(one, 1)).head, ['p0', 2]);
  const extended = await chosen(two, 1, shift);
  equal([extended.anchor, extended.head], [['p0', 2], ['p1', 5]]);
  await chosen(one, 1);
  const twice = await chosen(one, 2);
  equal([twice.anchor, twice.head], [['p0', 0], ['p0', 5]]);
  const triple = await chosen(one, 3);
  equal(triple.anchor, ['p0', 0]);
  equal(triple.head, ['p1', 0]);
  await mouse('mousePressed', ...two, 1);
  await mouse('mouseMoved', ...one, 1);
  await mouse('mouseReleased', ...one, 1);
  await settled();
  const drag = await invariant(original);
  equal([drag.anchor, drag.head], [['p1', 5], ['p0', 2]]);
  equal((await click('#view > p:last-child')).head, ['p2', 0]);
  await loadSource(note([{ text: 'ab' }, marked('cd', 'bold'), { text: 'éf' }], undefined, 'Last'));
  for (const [a, b, start, end] of [
    [['#view > p', 1], ['#view > p', 2], ['p0', 2], ['p0', 4]],
    [['#view span.bold', 0], ['#view span.bold', 1], ['p0', 2], ['p0', 4]],
    [[0, 5], [0, 1], ['p0', 6], ['p0', 1]],
    [[0, 5], [2, 1], ['p0', 6], ['p2', 1]],
    [['#view', 0], ['#view', 1], ['p0', 0], ['p0', 7]],
    [['#view', 2], ['#view', 3], ['p2', 0], ['p2', 4]],
  ]) {
    const result = await select(a, b);
    equal([result.anchor, result.head], [start, end]);
  }
  for (const ends of [[['h1 span', 0, 'text'], [0, 0]], [[0, 2], ['#hint', 4, 'text']]]) {
    await evaluate(ends => selected(...ends), ends);
    equal((await invariant(undefined, false, true)).anchor, ['p2', 0]);
  }
  await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 4, 'text']));
  equal(await evaluate(() => getSelection().toString()), 'Play');
  equal((await invariant(undefined, false, true)).anchor, ['p2', 0]);
  await button('bold');
  equal(await evaluate(() => getSelection().toString()), 'Last');
  await loadSource(note('a🌍éb'));
  equal((await select([0, 0])).head, ['p0', 0]);
  for (const [a, b, start, end] of [[2, 2, 5, 5], [2, 4, 1, 8], [4, 2, 8, 1], [4, 4, 8, 8]]) {
    const result = await select([0, a], [0, b]);
    equal([result.anchor, result.head], [['p0', start], ['p0', end]]);
  }
  await loadSource(documentOf(...Array.from({ length: 30 }, (_, i) => ({ id: 'r' + i, kind: 'divider' }))));
  await key('End', ctrl);
  equal(await evaluate(() => document.querySelector('.sheet').scrollTop > 100), true);
  await pickSample('Mention and link');
  equal(await text('#view p'), 'Meet \ufffc at the riverside café at noon.');
  equal(await evaluate(() => {
    const chip = document.querySelector('#view .chip');
    return [chip.dataset.label, chip.ariaLabel, getComputedStyle(chip, '::before').content, chip.children.length];
  }), ['@Zoë', '@Zoë', '"@Zoë"', 0]);
  await select([0, 1]);
  const [cx, cy] = await evaluate(() => {
    const box = document.querySelector('.chip').getBoundingClientRect();
    return [box.right - 2, box.top + box.height / 2];
  });
  for (const type of ['mousePressed', 'mouseReleased']) {
    await chrome.send('Input.dispatchMouseEvent', { type, x: cx, y: cy, modifiers: shift, button: 'left', clickCount: 1 });
  }
  await settled();
  const chipRange = await invariant();
  equal([chipRange.anchor, chipRange.head], [['meet', 1], ['meet', 8]]);
  await select([0, 0]);
  for (const [side, byte] of [['left', 5], ['right', 8]]) {
    const [x, y] = await evaluate(side => {
      const box = document.querySelector('.chip').getBoundingClientRect();
      return [box[side] + (side === 'left' ? 3 : -3), box.top + box.height / 2];
    }, side);
    await mouse('mousePressed', x, y, 1);
    await mouse('mouseReleased', x, y, 1);
    await settled();
    equal((await invariant()).head, ['meet', byte]);
    const before = JSON.parse(await text('#json'));
    before.blocks[0].content[side === 'left' ? 0 : 2].text = side === 'left' ? 'Meet 中' : '中 at the ';
    await insert('中', JSON.stringify(before));
    await key('z', mod);
  }
  await select([0, 5], [0, 6]);
  equal((await button('italic')).call.endsWith('COMMAND_NOTHING_TO_CHANGE'), true);
  await select([0, 5], [0, 8]);
  const applied = JSON.parse((await button('bold')).saved).blocks[0].content;
  equal(applied[1].marks, ['app.pin']);
  equal(applied[2], { text: ' a', marks: ['bold'] });
  await button('bold');
  await loadSource(doc('paragraph', [{ kind: 'clock' }, { kind: 'icon', label: '<b>Hi</b>' }], { dir: 'rtl' }));
  equal(await evaluate(() => [...document.querySelectorAll('#view .chip')].map(e => [e.dataset.label, e.childElementCount])),
    [['clock', 0], ['<b>Hi</b>', 0]]);
  for (const [index, edge] of [[0, 'right'], [1, 'left']]) {
    await select([0, index]);
    equal(await evaluate(edge => {
      const caret = document.getElementById('caret').getBoundingClientRect();
      const chip = document.querySelector('.chip').getBoundingClientRect();
      return Math.abs(caret.left - chip[edge]) < 1.5 && caret.height > 10;
    }, edge), true);
  }
  await loadSource(note([{ text: 'a'.repeat(65536 - 97) }, { kind: 'app.user', label: 'X' }]));
  equal(await evaluate(() => document.querySelector('#view .chip').ariaLabel), 'app.user');
  await click('#load');
  equal(await evaluate(() => document.activeElement.id), 'view');
  await evaluate(() => document.getElementById('copy').focus());
  await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 4, 'text']));
  await loadSource(documentOf());
  equal(await evaluate(() => getSelection().toString()), 'Play', 'no core selection leaves an outside range intact');
  await loadSource(note('One'));
  equal(await evaluate(() => document.activeElement.id), 'copy');
  await click('#load');
}

async function clipboard() {
  for (const op of ['deleteWord', 'deleteSoftLine', 'deleteHardLine']) {
    const word = op === 'deleteWord';
    for (const way of ['Backward', 'Forward']) {
      const back = way === 'Backward';
      await loadSource(note('one two'));
      await select([0, back ? 7 : 0]);
      await input(op + way, null, word ? note(back ? 'one ' : ' two') : empty);
      await loadSource(note('one two'));
      await select([0, 5], [0, 2]);
      await input(op + way, null, note('onwo'));
    }
  }
  await loadSource(note('one two'));
  equal((await key('Backspace', word, note('one two'))).call, 'state_move(word, backward, true) → OK');
  await key('Delete', word, note(' two'));
  await key('End', ctrl);
  await key('Backspace', word, note(' '));
  const line = [{ text: 'a' }, { kind: 'break' }, { text: 'b' }];
  await loadSource(note(line));
  await input('deleteHardLineForward', null, note(line.slice(1)));
  const paste = 'a\r\nb\nc\rd\u2028e\u2029f';
  for (const kind of ['paragraph', 'code']) {
    const expected = kind === 'code' ? doc(kind, 'a\nb\nc\nd\ne\nf') :
      doc(kind, [...'abcdef'].flatMap((text, i) => i ? [{ kind: 'break' }, { text }] : [{ text }]));
    for (const type of ['beforeinput', 'paste']) {
      await loadSource(doc(kind));
      equal(await evaluate((type, paste) => {
        const data = new DataTransfer();
        data.setData('text/plain', paste);
        data.setData('text/html', '<b>ignored</b>');
        const event = type === 'paste' ? new ClipboardEvent(type, { clipboardData: data, cancelable: true }) :
          new InputEvent(type, { inputType: 'insertFromPaste', dataTransfer: data, cancelable: true });
        return !document.getElementById('view').dispatchEvent(event);
      }, type, paste), true);
      await invariant(expected);
    }
  }
  for (const type of ['cut', 'beforeinput']) {
    await loadSource(note([...line, { kind: 'app.user', label: '@Zoë' }], 'word'));
    await select([1, 2], [0, 0]);
    equal(await evaluate(type => {
      const data = new DataTransfer();
      const event = type === 'cut' ? new ClipboardEvent(type, { clipboardData: data, cancelable: true }) :
        new InputEvent(type, { inputType: 'deleteByCut', dataTransfer: data, cancelable: true });
      return [!document.getElementById('view').dispatchEvent(event), data.getData('text/plain')];
    }, type), [true, 'a\nb@Zoë\nwo']);
    await invariant(note('rd'));
  }
  await loadSource(note('rd'));
  equal(await evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'keep');
    document.getElementById('view').dispatchEvent(new ClipboardEvent('cut', { clipboardData: data, cancelable: true }));
    return data.getData('text/plain');
  }), 'keep', 'cut at a caret leaves the clipboard alone');
  await invariant(note('rd'));
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: text => new Promise(resolve => { window.cut = { text, resolve }; }),
    } });
  });
  await select([0, 0], [0, 1]);
  await input('deleteByCut', null, note('rd'));
  equal(await evaluate(() => cut.text), 'r');
  await evaluate(() => cut.resolve());
  await invariant(note('d'));
  await key('z', mod, note('rd'));
  await select([0, 0], [0, 1]);
  await input('deleteByCut', null, note('rd'));
  await select([0, 1], [0, 2]);
  await evaluate(() => { cut.resolve(); delete navigator.clipboard; });
  await invariant(note('rd'));
  for (const type of ['insertFromDrop', 'deleteByDrag', 'insertReplacementText', 'formatIndent']) {
    equal((await input(type, 'wrong', note('rd'))).call, 'Not supported here: ' + type);
  }
  await evaluate(() => {
    const view = document.getElementById('view');
    view.textContent = 'native edit';
    view.dispatchEvent(new InputEvent('input', { inputType: 'insertReplacementText' }));
  });
  await invariant(note('rd'));
}

async function keyWhileComposing() {
  equal(await evaluate(() => {
    const view = document.getElementById('view');
    const original = view.firstChild;
    const allowed = view.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    for (const type of ['paste', 'cut']) {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'no');
      view.dispatchEvent(new ClipboardEvent(type, { clipboardData, cancelable: true }));
    }
    document.getElementById('bold').click();
    view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'no', cancelable: true }));
    return [allowed, original === view.firstChild, document.getElementById('call').textContent];
  }), [true, true, 'state_update_composition → OK']);
}

async function compositions() {
  const ime = async (text, expected) => {
    await chrome.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    return invariant(expected, Boolean(text));
  };
  await loadSource(empty);
  await insert('a', note('a'));
  await evaluate(() => { calls.length = 0; });
  await ime('k', note('a'));
  await keyWhileComposing();
  equal((await invariant(note('a'), true)).head, ['p0', 1]);
  equal(await states(), [false, false]);
  await ime('か', note('a'));
  equal(await text('#view'), 'aか');
  equal(await evaluate(() => calls), ['k', 'か']);
  equal((await ime('', note('a'))).call, 'state_cancel_composition → OK');
  await ime('ni', note('a'));
  await insert('日', note('a日'));
  equal(await text('#call'), 'state_commit_composition → OK');
  equal(await evaluate(() => calls.slice(-2)), ['日', '日']);
  await insert('!', note('a日!'));
  await key('z', mod, note('a日'));
  await key('z', mod, note('a'));
  await key('z', mod, empty);
  await loadSource(note([{ text: 'a' }, { kind: 'icon' }]));
  await select([0, 0], [0, 1]);
  await ime('a', note([{ text: 'a' }, { kind: 'icon' }]));
  await keyWhileComposing();
  equal(await evaluate(() => {
    const selection = getSelection();
    const before = selection.focusNode;
    document.querySelector('.chip').dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    return [before === selection.focusNode, document.getElementById('call').textContent];
  }), [true, 'state_update_composition → OK'], 'click ignored during composition');
  await ime('', note([{ text: 'a' }, { kind: 'icon' }]));
  await loadSource(empty);
  await ime('click', empty);
  await click('#source');
  await invariant(note('click'), false, true);
  await loadSource(empty);
  await evaluate(() => { window.refuseCommit = true; });
  await ime('open', empty);
  equal((await insert('closed', empty)).call, 'state_commit_composition → COMPOSITION_REFUSED');
  await evaluate(() => { window.refuseCommit = false; });
  await insert('y', note('y'));
  await pickSample('Empty document');
  await evaluate(() => {
    const view = document.getElementById('view');
    for (const type of ['compositionstart', 'compositionupdate', 'compositionend']) {
      view.dispatchEvent(new CompositionEvent(type, { data: 'not inserted' }));
    }
  });
  equal((await invariant(documentOf())).call, 'state_begin_composition → COMPOSITION_NO_SELECTION');
}

async function rendering() {
  for (const sample of samples) {
    const { saved } = await pickSample(sample.name);
    equal(JSON.parse(saved), JSON.parse(sample.source));
  }
  await pickSample('Line breaks');
  await key('End', ctrl);
  equal(await evaluate(() => {
    const caret = document.getElementById('caret').getBoundingClientRect();
    const last = document.querySelector('#view > p:last-child');
    return [last.lastChild.nodeName, caret.height > 10 && Math.abs(caret.left - last.getBoundingClientRect().left) < 2,
      caret.top > last.children[3].getBoundingClientRect().bottom];
  }), ['BR', true, true]);
  equal(await text('#view p'), 'Café du Pont\ufffc12 rue des Lilas');
  equal(await evaluate(() => {
    const [first, second] = document.querySelectorAll('#view p');
    const top = node => node.getBoundingClientRect().top;
    const [before, , after] = first.children;
    const [above, , blank, below] = second.children;
    return [top(after) > top(before), top(blank) > top(above), top(below) > top(blank)];
  }), [true, true, true]);
  equal((await select([0, 12], [0, 13])).head, ['cafe', 16]);
  await loadSource(note([{ kind: 'break' }, { text: '\u2028next' }]));
  await key('ArrowRight');
  equal(await evaluate(() => document.getElementById('caret').getBoundingClientRect().height > 10),
    true, 'visible caret before a zero-height space');
  await loadSource(note([{ text: 'a\r\nb\u2028c\u2029d' }, { kind: 'break', label: 'ignored' }, { text: 'e' }]));
  equal(await evaluate(() => {
    const p = document.querySelector('#view p');
    const top = node => node.getBoundingClientRect().top;
    return [top(p.firstChild) === top(p.children[7]), top(p.lastChild) > top(p.firstChild)];
  }), [true, true]);
  equal((await select([0, 8], [0, 10])).head, ['p0', 16]);
  await pickSample('Hard clusters');
  await evaluate(() => { window.offsets = []; });
  await select([0, 7], [0, 18]);
  equal(await text('#position'), 'family · byte 7 → family · byte 32');
  equal(await evaluate(() => window.offsets.splice(0)), [[0, 7, codes.UNIT_UTF16], [0, 18, codes.UNIT_UTF16]]);
  await evaluate(() => { delete window.offsets; });
  await button('bold');
  equal(await text('#view .bold'), '👨‍👩‍👧‍👦');
  await pickSample('Five marks');
  equal(await evaluate(() => {
    const run = document.querySelector('#view .bold.code.italic.strikethrough.underline');
    return getComputedStyle(run).textDecorationLine;
  }), 'underline line-through');
  await loadSource(note('x'.repeat(90), [{ kind: 'app.user' }]));
  await select([1, 0]);
  await width(360);
  await settled();
  await invariant();
  equal(await evaluate(() => {
    const chip = document.querySelector('.chip').getBoundingClientRect();
    const caret = document.getElementById('caret').getBoundingClientRect();
    return Math.abs(caret.left - chip.left) < 2 && Math.abs(caret.top - chip.top) < 2;
  }), true, 'chip caret after reflow');
  await width(1280);
  await pickSample('Stored links');
  equal(await evaluate(() => [...document.querySelectorAll('#view .link')].map(e => [e.tagName, e.title, e.hasAttribute('href')])),
    [['SPAN', 'https://example.org/guide', false], ['SPAN', 'javascript:alert(1)', false]]);
  await pickSample('Headings and quote');
  equal(await evaluate(() => [...document.querySelectorAll('#view [role=heading]')].map(e => e.ariaLevel)),
    ['1', '2', '3', '4', '5', '6']);
  equal(await evaluate(() => new Set([...document.querySelectorAll('#view [role=heading]')].map(e => getComputedStyle(e).fontSize)).size), 6);
  equal(await text('#view [role=separator]'), '');
  equal(await evaluate(() => document.querySelector('#view [role=separator]').childElementCount), 0);
  equal(await text('#view [data-kind=quote]'), 'We stayed until the rain stopped.');
  await loadSource(doc('task', 'Open'));
  equal(await evaluate(() => document.querySelector('#view p').dataset.marker), '☐');
  await pickSample('Code block');
  equal(await evaluate(() => document.querySelector('#view p').lastChild.nodeName), 'BR');
  equal(await evaluate(() => {
    const code = document.querySelector('#view p');
    return [getComputedStyle(code).whiteSpace, code.offsetHeight >= 6 * parseFloat(getComputedStyle(code).lineHeight),
      code.textContent.endsWith('\n'), code.textContent.includes('\t')];
  }), ['pre-wrap', true, true, true]);
  for (const [scheme, pixels] of [['light', 1280], ['dark', 1280], ['light', 360]]) {
    await media(scheme);
    await width(pixels);
    await pickSample('Nested lists');
    equal(await evaluate(() => [...document.querySelectorAll('#view > p')].map(e =>
      [getComputedStyle(e, '::after').content, getComputedStyle(e).getPropertyValue('--indent')])),
    [['"1."', '0'], ['"•"', '1'], ['"☑"', '2'], ['"☐"', '2'], ['"•"', '1'], ['"2."', '0']]);
    await pickSample('Poll and reply');
    equal(await evaluate(() => {
      const box = document.querySelector('#view > .readonly');
      return [getComputedStyle(box).userSelect, box.scrollWidth <= box.clientWidth,
        document.documentElement.scrollWidth <= innerWidth, box.querySelectorAll('[data-block]').length];
    }), ['none', true, true, 0]);
    equal(await text('.readonly > strong'), 'Where should we meet?');
    equal(await text('.readonly > code'), 'app.poll · Select as a whole');
    equal(await text('.readonly > span'), 'Choose a spot by Friday.');
    equal(await text('.readonly > div:not(.readonly)'), 'The café by the bridge.');
    equal(await text('.readonly .readonly strong'), 'Riverside café');
    equal(await text('#position'), 'poll · Before');
  }
  await width(1280);
  await key('ArrowRight');
  await key('ArrowRight');
  const poll = JSON.parse(await text('#json'));
  poll.blocks[1].content[0].text = 'Yes! I’ll bring the postcards.';
  await insert('Yes! ', JSON.stringify(poll));
  await click('.readonly > strong');
  equal(await text('#position'), 'poll · Before');
  await loadSource(documentOf({ id: 'x', kind: 'future', label: '<b>Later</b>', attrs: { dir: 'rtl' },
    content: [{ text: '<img src=x>' }], children: [editable('y'), { id: 'z', kind: 'note' }] }));
  equal(await evaluate(() => [document.querySelector('.readonly').dir, document.querySelector('.readonly code').dir,
    [...document.querySelectorAll('#view br')].map(br => br.parentElement.tagName)]), ['rtl', 'ltr', ['DIV']]);
  equal(await text('.readonly strong'), '<b>Later</b>');
  equal(await text('.readonly span'), '<img src=x>');
  equal(await evaluate(() => document.querySelector('#view img, #view b') === null), true);
  const prior = await loadSource(note('keep'));
  for (const [i, sample] of invalid.slice(-5).entries()) {
    const status = ['DECODE_MISSING_MEMBER', 'DECODE_INVALID_CONTENT', 'DECODE_INVALID_ATTRIBUTE',
      'DECODE_INVALID_ATTRIBUTE', 'DECODE_MISSING_MEMBER'][i];
    equal((await pickSample(sample.name)).saved, prior.saved);
    equal(await text('#problem'), status + ' at byte ' + [113, 191, 145, 142, 314][i] + '. The current document is unchanged.');
  }
}

async function olderBrowsers() {
  await evaluate(() => {
    delete window.Highlight;
    Object.defineProperty(CSS, 'highlights', { value: undefined });
  });
  await loadSource(note('First', 'Second'));
  await select([0, 1], [0, 3]);
  equal((await click('#italic')).saved, note([{ text: 'F' }, marked('ir', 'italic'), { text: 'st' }], 'Second'));
  await clean();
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
  const kind = 'note · Select as a whole';
  equal(await labels(0, undefined, 'note', 'Lunch', ' '), [[kind, null], [kind, 'note'], [kind, 'Lunch'], [kind, ' ']]);
  const fits = 65536 - 64 - 100;
  for (const room of [1, 68, 100]) equal(await labels(fits + 100 - room, undefined), [[kind, null]]);
  for (const [room, shown] of [[5, 'Lunch'], [4, 'Lunc'], [0, null], [-99, null]]) {
    equal(await labels(fits - room, 'Lunch'), [[kind, shown]], `label with room for ${room}`);
  }
}

async function refusals() {
  await pickSample('Empty document');
  await key('ArrowLeft');
  await key('ArrowRight');
  equal((await insert('no', documentOf())).call, 'state_run(insert_text, "no") → COMMAND_NO_SELECTION');
  equal(await text('#view'), '', 'interface text stays out of the document');
  equal(await text('#view-notice'), 'This document has no blocks. Load another document to try edits.');
  await pickSample('Plain text');
  const before = await text('#json');
  for (const [sample, status] of [
    ['Newer version', 'DECODE_NEWER_VERSION'],
    ['Older version', 'DECODE_OLDER_VERSION'],
  ]) {
    await pickSample(sample);
    equal(await text('#call'), `state_new(60 bytes) → ${status}`);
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
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance. Selection and undo history lost.');
  equal(await text('#json'), saved);
  await evaluate(() => { window.trap = false; });
  await select([0, 0]);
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
    await invariant();
    equal(await text('#call'), reason + ' Restored the last saved document in a new instance. Selection and undo history lost.');
    equal([await text('#json'), await text('#position')], [before, 'No selection']);
    await evaluate(() => selected([0, 0], [0, 3]));
    await evaluate(mark => document.getElementById(mark).click(), mark);
    equal(await text('#call'), `state_run(toggle_mark, ${mark}) → OK`, 'the new instance works');
    await clean(i);
  }
  await evaluate(() => selected([0, 0]));

  await evaluate(() => { window.trap = window.broken = true; });
  await chrome.send('Input.insertText', { text: 'lost' });
  equal(await evaluate(() => {
    const { role, className, hidden, firstElementChild } = document.getElementById('startup');
    return [role, className, hidden, firstElementChild.textContent];
  }), ['alert', 'error', false, 'WebAssembly trapped. Recovery failed. Copy the saved JSON before retrying.']);
  equal(await evaluate(() => [document.getElementById('toolbar').inert, document.getElementById('load').disabled,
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
  equal(await text('#call'), 'state_new(16,777,216 bytes) → OK');
  equal([refused < 800, valid < 2000], [true, true], `load times ${refused} ms and ${valid} ms`);

  await evaluate(() => { window.shown = document.querySelector('#view > p'); });
  equal((await insert('x')).call, 'state_run(insert_text, "x") → COMMAND_REFUSED');
  await select([0, 0], [0, 3]);
  equal((await button('bold')).call, 'state_run(toggle_mark, bold) → COMMAND_REFUSED');
  equal(await evaluate(() => shown === document.querySelector('#view > p')), true, 'refusal preserves the view');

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
  equal(last, `a · byte ${view}`);

  // The view follows text inserted at its cut end, up to a limit. Outside that limit keep the real byte offset.
  await loadSource(note('x'.repeat(200000)));
  equal((await key('End', ctrl)).head, ['p0', 200000]);
  await settled();
  equal((await insert('A')).head, ['p0', 200001]);
  equal((await insert('B')).head, ['p0', 200002]);
  equal((await key('Home')).head, ['p0', 200002]);
  await key('a', mod);
  await insert('replaced', note('replaced'));
  await loadSource(documentOf(editable('long', 'x'.repeat(100000)), editable('rtl', 'سلام', { dir: 'rtl' })));
  equal((await key('End', ctrl)).head, ['rtl', 8]);
  equal((await key('ArrowRight')).head, ['rtl', 6], 'direction in an unrendered block');
  await loadSource(note('x'.repeat(200000)));
  await evaluate(() => {
    const view = document.getElementById('view');
    getSelection().collapse(view.querySelector('span').firstChild, view.textContent.length);
  });
  await settled();
  await insert('END');
  equal((await text('#view')).slice(-4), 'xEND');
  equal(await text('#position'), `p0 · byte ${view + 3}`);
  await insert('y'.repeat(200000));
  equal(await text('#position'), `p0 · byte ${view + 200003} · Outside preview`);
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
  await chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument})(${JSON.stringify(codes)})` });
  await width(1280);
  await startup();
  await navigate();
  await started();
  const timing = await scenarios();
  await appearance();
  await savedJSON();
  await languages();
  await readOnlyLabels();

  await refusals();
  await clean();
  const times = await largeInputs();
  await clean();
  await recovery();
  await navigate();
  await started();
  await pickSample('Mention and link');
  const saved = await text('#json');
  await evaluate(() => { window.trapRead = true; return selected([0, 7]); });
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance. Selection and undo history lost.');
  equal(await text('#json'), saved);
  await evaluate(() => {
    document.querySelector('.chip').dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, shiftKey: true }));
  });
  equal((await invariant()).head, ['meet', 5], 'Shift+click can start a selection after recovery');
  await clean(2);
  await navigate();
  await started();
  await clean();
  await olderBrowsers();
  await navigate();
  await started();
  await policy();
  return timing + ', ' + times;
}

let timeout;
const expired = new Promise((_, reject) => {
  timeout = setTimeout(() => reject(new Error('no result within 60 s')), 60000);
});
try {
  const times = await Promise.race([run(), expired]);
  console.log(`PASS playground browser (${checks} checks, ${times})`);
} catch (error) {
  console.error(`FAIL playground browser: ${error.stack}`);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  await chrome?.close();
  server?.close();
  server?.closeAllConnections();
}
