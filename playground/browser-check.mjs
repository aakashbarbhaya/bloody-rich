import codes from '../dist/playground/status.mjs';
import { samples, invalid, htmlSamples } from '../dist/playground/samples.mjs';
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
const requests = [], storage = [];
const evaluate = (...values) => chrome.evaluate(...values);
const text = selector => evaluate(q => document.querySelector(q).textContent, selector);

// Runs in the page before its own scripts. `trap` makes the next text insertion a real Wasm
// trap, and `broken` makes the instance after it unavailable. `instances` counts them, since the
// page replaces its instance when an operation throws, and `live` the documents the last one holds.
function instrument(codes) {
  window.violations = [];
  window.spoken = [];
  document.addEventListener('DOMContentLoaded', () => {
    for (const region of document.querySelectorAll('[role=status], [role=alert], [aria-live]')) {
      const id = region.id || region.closest('[role=tabpanel]').id;
      new MutationObserver(() => {
        if (region.textContent && region.checkVisibility()) spoken.push([id, region.textContent]);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    }
  });
  // Trap even transient writes, including localStorage[key] and document.cookie.
  for (const key of ['localStorage', 'indexedDB', 'caches', 'cookieStore']) {
    Object.defineProperty(window, key, { get() { usedStorage(key); throw new Error(key); } });
  }
  const local = window.sessionStorage;
  const denied = name => { usedStorage(String(name)); throw new Error('Unexpected storage access'); };
  const guarded = new Proxy(local, {
    get(target, name) {
      if (!['getItem', 'setItem', 'removeItem'].includes(name)) return denied(name);
      return (key, ...args) => {
        if (key !== 'bloodyrichtext.draft') return denied(key);
        if (window.failStore === name) throw new DOMException('Storage unavailable');
        return target[name](key, ...args);
      };
    },
    set: (_, key) => denied(key),
    deleteProperty: (_, key) => denied(key),
  });
  Object.defineProperty(window, 'sessionStorage', { get() { return guarded; } });
  Object.defineProperty(document, 'cookie', { set() { usedStorage('cookie'); } });
  window.instances = 0;
  window.calls = [];
  window.onHide = [];
  const listen = window.addEventListener;
  window.addEventListener = function (type, handler, ...rest) {
    if (type === 'pagehide') onHide.push(handler);
    listen.call(this, type, handler, ...rest);
  };
  window.begins = [];
  window.finishes = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const $ = id => document.getElementById(id);
  document.addEventListener('beforeinput', () => { window.start = performance.now(); }, true);
  document.addEventListener('beforeinput', event => {
    window.duration = performance.now() - start;
    if ($('view').contains(event.target) && event.cancelable && !event.defaultPrevented) violations.push('native edit: ' + event.inputType);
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

  function probe(api, handle) {
    const ptr = api.blood_alloc(272, 16);
    const word = (n = 0) => new DataView(api.memory.buffer).getUint32(ptr + n, true);
    const big = (n = 0) => Number(new DataView(api.memory.buffer).getBigUint64(ptr + n, true));
    const read = (method, ...args) => {
      const status = api['bloodyrichtext_' + method](...args);
      if (status !== codes.OK) throw new Error('probe ' + method + ' status ' + status);
    };
    read('abi_version', ptr);
    const abi = word();
    read('state_policy', handle, ptr, ptr + 4);
    const policy = [word(), word(4)];
    read('state_revision', handle, ptr, ptr + 8);
    const decimal = n => String(new DataView(api.memory.buffer).getBigUint64(ptr + n, true));
    const revision = decimal(0);
    const origin = ['none', 'command', 'transaction', 'composition', 'undo', 'redo', 'host'][word(8)];
    read('state_history', handle, ptr, ptr + 4);
    const history = [Boolean(word()), Boolean(word(4))];
    read('state_composing', handle, ptr);
    const composing = Boolean(word());
    const marks = ['BOLD', 'ITALIC', 'UNDERLINE', 'STRIKETHROUGH', 'CODE'].map(mark => {
      read('state_coverage', handle, codes['MARK_' + mark], ptr);
      return ['', 'none', 'mixed', 'all'][word()];
    });
    read('state_link', handle, ptr, ptr + 8, ptr + 16, ptr + 24, ptr + 32);
    const link = word() ? `[${big(8)}, ${big(16)}) · ${word(24) ? 'safe to open' : 'unsafe'}` : 'none';
    read('state_change', handle, ptr, ptr + 8, ptr + 16);
    const change = decimal(0) + '.' + decimal(8);
    read('state_document_id', handle, ptr + 16, 256, ptr, ptr + 8);
    const id = word(8) ? decoder.decode(new Uint8Array(api.memory.buffer, ptr + 16, big())) : 'none';
    api.blood_free(ptr, 272);
    return { abi, policy, revision, origin, history, composing, marks, link, change, id };
  }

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
    // A hidden panel is lazy. Exercise activation and restore the current tab
    // before checking the rest of the live view.
    const active = document.querySelector('[role=tab][aria-selected=true]');
    if ($('saved').hidden) $('saved-title').click();
    const preview = $('json').textContent;
    if (active.id !== 'saved-title') active.click();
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
      const row = view.children[blocks.findIndex(b => b.id === head[0])];
      const headBlock = row.dataset.kind === 'task' ? row.lastElementChild : row;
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
      function publish(status, out) {
        // A second session only tries some bytes. The page's own document stays the probed one.
        if (status === codes.OK && live++ === 0) {
          const h = new DataView(exports.memory.buffer).getBigUint64(out, true);
          window.inspect = (...args) => inspect(exports, h, ...args);
          window.readState = () => probe(exports, h);
        }
        return status;
      }
      this.exports = {
        ...exports,
        bloodyrichtext_state_create(out) {
          return publish(exports.bloodyrichtext_state_create(out), out);
        },
        bloodyrichtext_state_new(p, n, out, offset) {
          return publish(exports.bloodyrichtext_state_new(p, n, out, offset), out);
        },
        bloodyrichtext_state_free(handle) {
          live--;
          return exports.bloodyrichtext_state_free(handle);
        },
        bloodyrichtext_state_save_begin(...args) {
          begins.push(Math.floor(performance.now()));
          return exports.bloodyrichtext_state_save_begin(...args);
        },
        bloodyrichtext_state_save_finish(...args) {
          finishes.push(instances);
          return exports.bloodyrichtext_state_save_finish(...args);
        },
        bloodyrichtext_state_available() { throw new Error('dry run'); },
        bloodyrichtext_state_set_policy(...args) {
          if (window.rejectPolicy) return codes.INVALID_FEATURE;
          return exports.bloodyrichtext_state_set_policy(...args);
        },
        bloodyrichtext_state_select(...args) {
          if (window.rejectSelection) return codes.POSITION_UNKNOWN_BLOCK;
          calls.push('select');
          return exports.bloodyrichtext_state_select(...args);
        },
        bloodyrichtext_state_update_composition(h, p, n) {
          calls.push(decoder.decode(new Uint8Array(exports.memory.buffer, p, n)));
          return exports.bloodyrichtext_state_update_composition(h, p, n);
        },
        bloodyrichtext_state_begin_composition(...args) {
          if (window.refuseStart) return codes.COMPOSITION_REFUSED;
          return exports.bloodyrichtext_state_begin_composition(...args);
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
        bloodyrichtext_state_selection(...args) {
          if (window.noRange) {
            window.noRange = false;
            return codes.NO_SELECTION;
          }
          return exports.bloodyrichtext_state_selection(...args);
        },
        bloodyrichtext_state_import_html(...args) {
          return window.importFailure ?? exports.bloodyrichtext_state_import_html(...args);
        },
        bloodyrichtext_state_export_length(...args) {
          return window.exportFailure ? codes.INVALID_FLAVOUR : exports.bloodyrichtext_state_export_length(...args);
        },
        bloodyrichtext_state_cut(...args) {
          if (window.refuseDelete) return codes.COMMAND_REFUSED;
          return exports.bloodyrichtext_state_cut(...args);
        },
        bloodyrichtext_state_clip(handle, flavour, ptr, length, written) {
          const status = exports.bloodyrichtext_state_clip(handle, flavour, ptr, length, written);
          if (status === codes.OK && window.parts) {
            parts[flavour] = [...new Uint8Array(exports.memory.buffer, ptr, length)];
          }
          return status;
        },
        bloodyrichtext_state_run(handle, command, param, ptr, length) {
          window.lastCommand = command;
          if (window.refuseTask && command === codes.COMMAND_TOGGLE_TASK) return codes.COMMAND_DISABLED;
          if (window.refuseDelete && command === codes.COMMAND_DELETE_SELECTION) return codes.COMMAND_REFUSED;
          if (window.fault) throw new window.fault('In a mark');
          return exports.bloodyrichtext_state_run(handle, command, param, window.trap ? 0xfffffff0 : ptr, length);
        },
      };
    }
  };
}

function record({ method, params }) {
  if (method === 'Runtime.bindingCalled') storage.push(params.payload);
  if (method === 'Network.requestWillBeSent') requests.push(params.request.url);
  if (method === 'Page.javascriptDialogOpening' && params.type === 'beforeunload') {
    chrome.send('Page.handleJavaScriptDialog', { accept: true });
  }
  if (method === 'Network.requestWillBeSent' && !params.request.url.startsWith('data:') &&
      !params.request.url.startsWith(page)) problems.push('request outside the page: ' + params.request.url);
  if (method === 'Network.loadingFailed') problems.push('failed request: ' + params.errorText);
  if (method === 'Network.responseReceived' && params.response.status >= 400) {
    problems.push(`status ${params.response.status}: ${params.response.url}`);
  }
  if (method === 'Runtime.exceptionThrown') problems.push('exception: ' + params.exceptionDetails.text);
  if (method === 'Runtime.consoleAPICalled') problems.push('unexpected console ' + params.type);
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

async function navigate(path = 'tools.html') {
  const loaded = chrome.next('Page.loadEventFired');
  await chrome.send('Page.navigate', { url: page + path });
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

const documentOf = (...blocks) => JSON.stringify({ format: 'bloodyrichtext', version: 1, blocks });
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
  if (['#load', '#source'].includes(selector)) await evaluate(() => document.getElementById('load-title').click());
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

async function layout() {
  for (const scheme of ['dark', 'light']) {
    await media(scheme, 'reduce');
    for (const pixels of [1280, 360]) {
      await width(pixels);
      await pickSample('Release checklist');
      const info = await evaluate(() => {
        const el = selector => document.querySelector(selector);
        const style = selector => getComputedStyle(el(selector));
        const bounds = selector => el(selector).getBoundingClientRect();
        const root = style(':root');
        const toolbar = bounds('#toolbar'), editor = bounds('.editor'), inspector = bounds('#inspector');
        return {
          order: [...document.querySelectorAll('header, .editor, #inspector')].map(e => e.tagName),
          below: bounds('header').bottom <= editor.top && editor.bottom <= inspector.top &&
            toolbar.bottom <= bounds('#view').top && bounds('.sheet').bottom <= bounds('.strip').top,
          wrapped: bounds('#undo').bottom < bounds('#samples').top,
          facts: bounds('.facts').top >= bounds('[role=tablist]').bottom,
          mono: [root.fontFamily, style('#block').fontFamily, style('#view').fontFamily,
            style('#view [data-kind=code]').fontFamily].map(font => font.includes('monospace')),
          backgrounds: [root.backgroundColor, style('.paper').backgroundColor, style('#toolbar').backgroundColor],
          ink: root.color, muted: style('.features p').color, red: style('#view .link').color,
          accent: style('[aria-selected=true]').borderBottomColor,
          control: style('#samples').borderTopColor, check: style('#view input').accentColor,
          caret: style('#view').caretColor,
          selection: getComputedStyle(el('#view'), '::selection').backgroundColor,
          actions: [...document.querySelectorAll('#toolbar button, #toolbar select')].every(e => {
            const b = e.getBoundingClientRect();
            return e.title && b.top >= toolbar.top && b.bottom <= toolbar.bottom && b.left >= toolbar.left &&
              b.right <= toolbar.right && b.width >= 24 && b.height >= 24;
          }),
        };
      });
      equal(info.order, ['HEADER', 'SECTION', 'SECTION']);
      equal([info.below, info.actions, info.wrapped, info.facts], [true, true, pixels === 360, true]);
      equal(info.mono, [true, true, false, true]);
      equal([info.backgrounds[0], info.ink], scheme === 'dark'
        ? ['rgb(10, 10, 10)', 'rgb(242, 242, 242)'] : ['rgb(246, 245, 242)', 'rgb(20, 20, 20)']);
      equal([info.accent, info.check, info.caret], Array(3).fill('rgb(220, 31, 58)'));
      await key('Escape');
      await key('Tab');
      const focus = await evaluate(() => {
        const style = getComputedStyle(document.activeElement);
        return [style.outlineColor, style.outlineStyle, style.outlineWidth];
      });
      equal(focus, [info.accent, 'solid', '2px']);
      for (const background of info.backgrounds) {
        for (const color of [info.ink, info.muted, info.red]) atLeast(contrast(color, background), 4.5, color);
        for (const color of [info.control, focus[0]]) atLeast(contrast(color, background), 3, color);
      }
      atLeast(contrast(info.ink, info.selection), 4.5, 'selected text');
      atLeast(contrast('rgb(255, 255, 255)', info.check), 4.5, 'checked glyph');
      const fits = () => evaluate(() => {
        const targets = document.querySelectorAll('button, select, input, textarea, summary, a, #view');
        return document.documentElement.scrollWidth <= innerWidth && [...targets].filter(e => e.checkVisibility()).every(e => {
          const r = e.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth && r.height >= 24 && r.width >= 24;
        });
      });
      for (const id of ['state', 'calls', 'load', 'policy', 'save', 'saved']) {
        await tap('#' + id + '-title');
        equal(await fits(), true, scheme + ' ' + pixels + ' ' + id);
        if (id === 'load') equal(await evaluate(() => [...document.querySelectorAll('#loader button')].map(button => {
          const label = document.createRange();
          label.selectNodeContents(button);
          return label.getClientRects().length;
        })), [1, 1, 1, 1, 1], 'lines of each label in Load at ' + pixels);
      }
      await focusView();
      await select([0, 1]);
      await tap('#link');
      equal(await fits(), true, 'dialog at ' + pixels);
      equal(await evaluate(() => {
        const box = document.querySelector('dialog').getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
      }), true);
      await tap('#cancel-link');
      await select([1, 42]);
      await tap('#link');
      equal(await fits(), true, 'dialog with Open at ' + pixels);
      await tap('#cancel-link');
    }
  }
  await width(1280);
}

async function appearance() {
  for (const scheme of ['light', 'dark']) {
    await media(scheme);
    await pickSample('Bold and italic');
    for (const selector of ['#italic', '#bold', '#copy', '#load', '#samples']) {
      await evaluate(id => document.getElementById(id).click(), selector === '#load' ? 'load-title' : 'saved-title');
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
  await evaluate(() => document.getElementById('saved-title').click());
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
const keys = { ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, Escape: 27,
  Enter: 13, Home: 36, End: 35, Backspace: 8, Delete: 46, PageUp: 33, PageDown: 34 };
async function key(key, modifiers = 0, expected) {
  for (const type of ['keyDown', 'keyUp']) {
    await chrome.send('Input.dispatchKeyEvent', { type, key, modifiers,
      code: key === ' ' ? 'Space' : keys[key] ? key : 'Key' + key.toUpperCase(), windowsVirtualKeyCode: keys[key] ?? key.toUpperCase().charCodeAt(0) });
  }
  if (key === 'Escape') await settled();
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

const active = () => evaluate(() => document.activeElement.id);
const value = selector => evaluate(q => document.querySelector(q).value, selector);
const chosen = () => evaluate(() => document.querySelector('#block').value);
const focusView = () => evaluate(() => document.getElementById('view').focus({ preventScroll: true }));
const tap = async selector => {
  const pos = await point(selector);
  await mouse('mousePressed', ...pos, 1);
  await mouse('mouseReleased', ...pos, 1);
  await settled();
};
const field = async (selector, text) => {
  await tap(selector);
  await evaluate(q => document.querySelector(q).select(), selector);
  await chrome.send('Input.insertText', { text });
};

async function checkState(type, expectedRevision) {
  const previous = await evaluate(() => document.getElementById('state').textContent);
  const { anchor, head } = await invariant(undefined, false, true);
  equal(await text('#state'), previous, 'visible state was current before tab activation');
  const data = await evaluate(() => readState());
  const describe = end => end ? end[0] + ' · ' + (typeof end[1] === 'number' ? 'byte ' : '') + end[1] : 'none';
  equal(await evaluate(() => [...document.querySelectorAll('#state dt')].map(node => node.textContent)),
    ['Anchor', 'Head', 'Block', 'Bold', 'Italic', 'Underline', 'Strikethrough', 'Inline code', 'Link',
      'Revision', 'Origin', 'Change ID', 'Document ID', 'Undo', 'Redo', 'Composing', 'Disabled', 'Hidden']);
  equal(await evaluate(() => [...document.querySelectorAll('#state dd')].map(node => node.textContent)),
    [describe(anchor), describe(head), type, ...data.marks, data.link, data.revision, data.origin, data.change, data.id,
      ...data.history, data.composing, ...data.policy].map(String));
  equal(await text('#revision'), 'Revision ' + data.revision + ' · ' + data.origin);
  equal(await text('#revision'), 'Revision ' + expectedRevision);
}

async function tabs() {
  const names = ['saved', 'state', 'calls', 'loader', 'policy', 'save'];
  async function selectedPanel(id) {
    equal(await evaluate(() => [...document.querySelectorAll('#inspector [role=tablist] > [role=tab]')].map(tab => {
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      return [panel.id, panel.role, panel.getAttribute('aria-labelledby') === tab.id,
        tab.ariaSelected, tab.tabIndex, panel.hidden, panel.checkVisibility()];
    })), names.map(name => [name, 'tabpanel', true, String(name === id), name === id ? 0 : -1, name !== id, name === id]));
  }
  await selectedPanel('saved');
  equal(await text('#state dl'), '', 'hidden State waits for activation');
  equal(await evaluate(() => document.getElementById('block').title.includes('Ctrl/Cmd')), true);
  const titles = () => evaluate(() => ['undo', 'redo'].map(id => document.getElementById(id).title));
  equal(await titles(), ['Undo (Ctrl/Cmd+Z) · No history available', 'Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y) · No history available']);
  await evaluate(async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async () => { throw new Error('clipboard denied'); },
    } });
    await document.getElementById('copy').onclick();
    delete navigator.clipboard;
  });
  equal(await text('#copied'), 'Copy blocked. Select the JSON and copy manually.');
  equal(await text('#abi'), 'proof ABI ' + (await evaluate(() => readState())).abi);
  const bytes = await evaluate(async () => (await (await fetch('./bloodyrichtext.wasm')).arrayBuffer()).byteLength);
  equal(await text('#wasm'), 'wasm ' + bytes.toLocaleString('en-US') + ' B');
  await tap('#saved-title');
  for (const [action, id] of [['ArrowLeft', 'save'], ['ArrowLeft', 'policy'], ['ArrowRight', 'save'],
    ['ArrowRight', 'saved'], ['End', 'save'],
    ['Home', 'saved'], ['ArrowRight', 'state'], ['ArrowDown', 'state']]) {
    await key(action);
    await selectedPanel(id);
    equal(await active(), (id === 'loader' ? 'load' : id) + '-title');
  }
  await focusView();
  const hiddenJSON = await text('#json');
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: () => new Promise((_, reject) => { window.deny = reject; }),
    } });
    document.getElementById('saved-title').click();
    window.pendingCopy = document.getElementById('copy').onclick();
    document.getElementById('state-title').click();
    delete navigator.clipboard;
  });
  await chrome.send('Input.insertText', { text: 'a' });
  await evaluate(async () => { deny(new Error('late refusal')); await pendingCopy; });
  equal(await text('#copied'), '', 'a late clipboard refusal belongs to the previous save');
  equal(await text('#json'), hiddenJSON, 'JSON waits until selected');
  await checkState('paragraph', '1 · command');
  await loadSource(note([marked('a', 'bold'), { text: 'bc' }]));
  await checkState('paragraph', '0 · none');
  await select([0, 0], [0, 2]);
  await checkState('paragraph', '0 · none');
  equal(await pressed('bold'), 'mixed');
  await click('#italic');
  equal((await titles())[0], 'Undo (Ctrl/Cmd+Z)');
  await checkState('paragraph', '1 · command');
  await click('#undo');
  await checkState('paragraph', '2 · undo');
  const updated = note('abcd');
  await tap('#load-title');
  await field('#source', updated);
  await tap('#host');
  await invariant(updated);
  equal(await states(), [false, false]);
  await tap('#state-title');
  await checkState('paragraph', '3 · host');
  await pickSample('Release checklist');
  await select([1, 42]);
  equal(await pressed('link'), 'true');
  await checkState('paragraph', '0 · none');
  await select([1, 55]);
  await checkState('paragraph', '0 · none');
  await pickSample('Empty document');
  equal(await evaluate(() => document.getElementById('block').title), 'Select a block to change its type');
  await checkState('none', '0 · none');
  equal(await evaluate(() => document.getElementById('block').disabled), true);
  await tap('#saved-title');
  await focusView();
}

async function menuAndLists() {
  await loadSource(doc('paragraph', 'edit'));
  // Use type-ahead on the focused select. The OS popup lives outside Chrome.
  const menu = async (keyName, expected) => {
    await evaluate(() => document.getElementById('block').focus());
    for (const ch of keyName) {
      await chrome.send('Input.dispatchKeyEvent', { type: 'char', key: ch, text: ch });
    }
    await settled();
    equal(await active(), 'view');
    await invariant(expected);
  };
  for (let level = 1; level <= 6; level++) {
    await menu('h', doc('heading', 'edit', { level }));
    equal(await chosen(), 'heading_' + level);
    equal(await text('#call'), 'state_run(set_block_type, ' + codes['BLOCK_HEADING_' + level] + ') → OK');
  }
  await menu('q', doc('quote', 'edit'));
  await menu('c', doc('code', 'edit'));
  await menu('p', doc('paragraph', 'edit'));
  for (const kind of ['bullet', 'numbered', 'task']) {
    equal((await click('#' + kind)).saved, doc(kind, 'edit'));
    equal(await pressed(kind), 'true');
    equal(await chosen(), 'mixed');
    equal((await click('#' + kind)).saved, doc('paragraph', 'edit'));
    equal(await pressed(kind), 'false');
  }
  await loadSource(documentOf(block('bullet', 'one'), editable('two', 'two')));
  await select([1, 0], [0, 1]);
  equal(await chosen(), 'mixed');
  equal(await pressed('bullet'), 'false');
  const list = indent => documentOf(block('bullet', 'one'), block('bullet', 'two', indent ? { indent } : undefined, 'two'));
  equal((await click('#bullet')).saved, list(0));
  equal(await pressed('bullet'), 'true');
  await select([1, 0]);
  equal((await click('#indent')).saved, list(1));
  equal((await click('#outdent')).saved, list(0));
  await loadSource(note('one'));
  equal((await click('#divider')).saved, documentOf(editable('p0', 'one'), { id: 'b-0', kind: 'divider' }));
  equal(await chosen(), 'mixed');
  await loadSource(documentOf(box('n', 'x')));
  equal(await chosen(), 'mixed');
  await menu('p', documentOf(box('n', 'x')));
  equal(await evaluate(() => document.getElementById('call').classList.contains('error')), true);
}

async function links() {
  const link = href => ({ kind: 'link', attrs: { href } });
  const linked = href => note([marked('cat', link(href))]);
  const modal = () => evaluate(() => document.querySelector('dialog').matches(':modal'));
  const closed = async expected => {
    await settled();
    equal(await modal(), false);
    equal(await active(), 'view');
    await invariant(expected);
  };
  await loadSource(empty);
  await tap('#link');
  equal(await modal(), true);
  equal(await evaluate(() => document.getElementById('unsafe').hidden), true);
  equal(await active(), 'destination');
  equal(await text('#link-title'), 'Insert link');
  equal(await evaluate(() => document.getElementById('label').checkVisibility()), true);
  for (const id of ['label', 'save-link', 'cancel-link', 'destination']) {
    await key('Tab');
    equal(await active(), id, 'focus stays inside the modal');
  }
  await evaluate(() => {
    const view = document.getElementById('view');
    view.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'wrong', cancelable: true }));
  });
  await invariant(empty, false, true);
  for (const [destination, id, status] of [['javascript:alert(1)', 'destination', 'INVALID_LINK'],
    ['/café', 'label', 'COMMAND_NOTHING_TO_CHANGE']]) {
    await field('#destination', destination);
    await tap('#save-link');
    await invariant(empty, false, true);
    equal(await modal(), true);
    equal(await text('#link-error'), status);
    equal(await evaluate(id => {
      const field = document.getElementById(id);
      return [field.ariaInvalid, field.getAttribute('aria-describedby').includes('link-error')];
    }, id), ['true', true]);
  }
  await field('#label', 'cat');
  await tap('#save-link');
  await closed(linked('/café'));
  equal(await text('#call'), 'state_run(insert_link, 6, "/cafécat") → OK');
  await key('k', mod);
  equal(await text('#link-title'), 'Edit link');
  equal(await evaluate(() => document.getElementById('unsafe').hidden), true);
  equal(await value('#destination'), '/café');
  equal(await evaluate(() => {
    const a = document.querySelector('dialog a');
    return [a.getAttribute('href'), a.target, a.rel, a.textContent];
  }), ['/café', '_blank', 'noopener noreferrer', 'Open']);
  await field('#destination', '/new');
  await tap('#save-link');
  await closed(linked('/new'));
  await tap('#link');
  await tap('#remove-link');
  await closed(note('cat'));
  await select([0, 3], [0, 0]);
  for (const cancel of ['cancel', 'escape', 'save']) {
    await key('k', mod);
    equal(await text('#link-title'), 'Link selection');
    equal(await evaluate(() => ['label', 'remove-link'].map(id => document.getElementById(id).checkVisibility())),
      [false, false]);
    await field('#destination', '/map');
    if (cancel === 'escape') await key('Escape');
    else await tap('#' + cancel + '-link');
    await closed(cancel === 'save' ? linked('/map') : note('cat'));
    const { anchor, head } = await invariant();
    equal([anchor, head], [['p0', 3], ['p0', 0]]);
  }
  await loadSource(linked('javascript:alert(1)'));
  await tap('#link');
  equal(await value('#destination'), '');
  equal(await evaluate(() => [document.getElementById('unsafe').checkVisibility(), document.querySelector('dialog a')]),
    [true, null]);
  await tap('#remove-link');
  await closed(note('cat'));
}

async function tasks() {
  const source = checked => documentOf(editable('p', 'first'), block('task', 'aé中🌍', checked ? { checked } : undefined, 't'));
  await loadSource(source(false));
  const box = '#view input[type=checkbox]';
  for (const [units, byte] of [[0, 0], [1, 1], [2, 3], [3, 6], [5, 10]]) {
    equal((await select([1, units])).head, ['t', byte]);
  }
  const check = async checked => {
    const { anchor, head } = await invariant(source(checked));
    equal([anchor, head], [['t', 0], ['t', 0]]);
    equal(await evaluate(q => {
      const box = document.querySelector(q);
      return [box === document.activeElement, box.checked, box.ariaLabel, box.nextElementSibling.textContent];
    }, box), [true, checked, 'Done: aé中🌍', 'aé中🌍']);
  };
  equal(await evaluate(() => getComputedStyle(document.querySelector('#view > [data-kind=task]')).getPropertyValue('--indent')), '0');
  await tap(box);
  await check(true);
  await key(' ');
  await check(false);
  await focusView();
  await select([1, 1]);
  equal((await key('Enter', mod, source(true))).head, ['t', 1]);
  equal(await active(), 'view');
  await select([0, 1], [1, 0]);
  await key('Enter', mod, source(false));
  await evaluate(() => { window.refuseTask = true; });
  await tap(box);
  await check(false);
  equal(await text('#call'), 'state_run(toggle_task) → COMMAND_DISABLED');
  await evaluate(() => { window.refuseTask = false; window.rejectSelection = true; });
  await tap(box);
  await check(false);
  equal(await text('#call'), 'state_select → POSITION_UNKNOWN_BLOCK');
  await evaluate(() => { window.rejectSelection = false; });
  await focusView();
}

async function callsAndLoad() {
  await loadSource(note('abc'));
  await tap('#calls-title');
  const log = () => evaluate(() => [...document.querySelectorAll('#log li')].map(item => [item.value, item.textContent]));
  equal(await log(), []);
  await focusView();
  await select([0, 1]);
  await chrome.send('Input.imeSetComposition', { text: 'a', selectionStart: 1, selectionEnd: 1 });
  equal((await log())[0][1], 'state_update_composition → OK (1)');
  await chrome.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await insert('z', note('azbc'));
  equal(await text('#revision'), 'Revision 1 · command');
  equal((await log())[0][1], 'state_run(insert_text, "z") → OK (1)');
  await tap('#outdent');
  equal((await log())[0][1], 'Refused · state_run(outdent) → COMMAND_NOT_TEXT (403)');
  const last = await text('#call');
  await tap('#clear');
  equal(await log(), []);
  equal(await text('#call'), last);
  await evaluate(() => {
    for (let i = 0; i < 101; i++) document.getElementById('bold').click();
  });
  const rows = await log();
  equal(rows.length, 100);
  equal(rows.map(row => row[0]), Array.from({ length: 100 }, (_, i) => rows[0][0] - i));
  equal(rows.every(row => row[1] === 'state_run(toggle_mark, bold) → OK (1)'), true);
  await tap('#load-title');
  await field('#source', note('azbc'));
  await tap('#host');
  equal(await text('#call'), 'state_update(109 bytes) unchanged → OK');
  equal(await text('#revision'), 'Revision 1 · command');
  equal(await states(), [true, false]);
  equal((await invariant(note('azbc'))).head, ['p0', 2]);
  await field('#source', 'bad');
  for (const action of ['#host', '#load']) {
    await tap(action);
    equal(await text('#problem'), 'DECODE_MALFORMED_JSON at byte 0. The current document is unchanged.');
    equal(await active(), 'source');
    equal(await states(), [true, false]);
    await invariant(note('azbc'), false, true);
  }
  await field('#source', note('new text'));
  await tap('#host');
  equal(await text('#revision'), 'Revision 2 · host');
  equal(await states(), [false, false]);
  equal((await invariant(note('new text'))).head, ['p0', 2]);
  await tap('#load');
  equal((await invariant(note('new text'))).head, ['p0', 0]);
  equal(await text('#revision'), 'Revision 0 · none');
  await tap('#calls-title');
  // Replace clears earlier calls. The visible Load tab then reads the new export.
  equal((await log()).map(([, line]) => line), ['state_export(flavour=HTML, html=15 bytes) → OK (1)']);
  await click('#bold');
  await pickSample('Release checklist');
  equal(await log(), []);
  await tap('#saved-title');
  await focusView();
}

const changeFeature = async (label, column) => tap('#policy input[aria-label="' + label + ' ' + column + '"]');
async function permissions() {
  const items = [
    ['Bold', '#bold'], ['Italic', '#italic'], ['Underline', '#underline'], ['Strikethrough', '#strikethrough'],
    ['Inline code', '#code'], ['Link', '#link'], ['Heading', '#block option[value^=heading]'],
    ['Quote', '#block option[value=quote]'], ['Code block', '#block option[value=code]'], ['Divider', '#divider'],
    ['Bullet list', '#bullet'], ['Numbered list', '#numbered'], ['Task list', '#task, #view input'],
  ];
  const original = doc('task', [marked('abc', 'bold'), { text: 'd' }]);
  await loadSource(original);
  await select([0, 0], [0, 4]);
  await tap('#policy-title');
  const policy = async (disabled, hidden) => {
    equal(await evaluate(() => readState().policy), [disabled, hidden]);
    equal(await evaluate(() => [...document.querySelectorAll('#policy tbody input')].map(input => [input.ariaLabel, input.checked])),
      items.flatMap(([name], i) => [[name + ' Enabled', !(disabled & (1 << i))], [name + ' Shown', !(hidden & (1 << i))]]));
  };
  await policy(0, 0);
  // The panel must read back the masks even when the requested change fails.
  await evaluate(() => { window.rejectPolicy = true; });
  await changeFeature('Bold', 'Enabled');
  await changeFeature('Heading', 'Shown');
  equal(await text('#call'), 'state_set_policy(0, 64) → INVALID_FEATURE');
  await policy(0, 0);
  equal(await chosen(), 'mixed');
  equal(await evaluate(() => document.getElementById('block').disabled), false);
  await evaluate(() => { window.rejectPolicy = false; });
  for (const [i, [name, selector]] of items.entries()) {
    await changeFeature(name, 'Enabled');
    await policy(1 << i, 0);
    const state = () => evaluate(q => [...document.querySelectorAll(q)].map(control =>
      [control.disabled, control.hidden, control.title.includes('Disabled by policy')]), selector);
    const count = name === 'Heading' ? 6 : name === 'Task list' ? 2 : 1;
    equal(await state(), Array(count).fill([true, false, true]));
    if (name === 'Bold') equal(await pressed('bold'), 'mixed');
    await changeFeature(name, 'Shown');
    await policy(1 << i, 1 << i);
    equal(await state(), Array(count).fill([true, true, true]));
    await changeFeature(name, 'Enabled');
    equal(await state(), Array(count).fill([false, true, false]));
    await changeFeature(name, 'Shown');
    equal(await state(), Array(count).fill([false, false, false]));
    await invariant(original, false, true);
  }
  for (const [name, initial, expected, selector, shortcut, modifier] of [
    ['Bold', note('cat'), note([marked('cat', 'bold')]), '#view .bold', 'b', mod],
    ['Link', note('cat'), note([marked('cat', { kind: 'link', attrs: { href: '/cat' } })]), '#view .link', 'k', mod],
    ['Heading', note('cat'), documentOf(block('heading', 'cat', { level: 2 }, 'p0')), '#view [aria-level="2"]', '2', mod + 1],
    ['Task list', doc('task', 'cat'), doc('task', 'cat', { checked: true }), '#view [data-marker="☑"]', 'Enter', mod],
  ]) {
    await focusView();
    await loadSource(initial);
    await select([0, 0], [0, 3]);
    for (const disabled of [true, false]) {
      await changeFeature(name, 'Enabled');
      if (!disabled) await changeFeature(name, 'Shown');
      await focusView();
      await key(shortcut, modifier);
      if (name === 'Link') {
        await field('#destination', '/cat');
        await tap('#save-link');
        if (disabled) {
          equal(await text('#link-error'), 'COMMAND_DISABLED');
          await tap('#cancel-link');
        }
      }
      if (disabled) equal((await text('#call')).endsWith('→ COMMAND_DISABLED'), true, name);
      await invariant(disabled ? initial : expected);
    }
    equal(await evaluate(q => document.querySelector(q).checkVisibility(), selector), true);
    if (name === 'Task list') equal(await evaluate(q => getComputedStyle(document.querySelector(q), '::after').content, selector), '"☑"');
    await changeFeature(name, 'Shown');
  }
  await changeFeature('Bold', 'Enabled');
  await changeFeature('Heading', 'Shown');
  await pickSample('Release checklist');
  await policy(1, 64);
  await tap('#load-title');
  await field('#source', note('host'));
  await tap('#host');
  await tap('#policy-title');
  await policy(1, 64);
  await changeFeature('Bold', 'Enabled');
  await changeFeature('Heading', 'Shown');
  await tap('#saved-title');
  await focusView();
}

const waitFor = (selector, word) => evaluate(async (selector, word) => {
  const start = performance.now();
  const node = document.querySelector(selector);
  while (!node.textContent.includes(word)) {
    if (performance.now() - start > 2500) throw new Error(selector + ' still says ' + node.textContent);
    await new Promise(requestAnimationFrame);
  }
}, selector, word);

// What the two boxes of Load say about their last refusal, each with its aria-invalid.
const problemLines = () => evaluate(() => [['source', 'problem'], ['html', 'html-problem']].map(([box, line]) =>
  document.getElementById(line).textContent + (document.getElementById(box).ariaInvalid ? ' !' : '')));
const jsonProblem = 'DECODE_MALFORMED_JSON at byte 1. The current document is unchanged. !';
const htmlProblem = 'HTML is nested too deeply. The current document is unchanged. !';
// Refuse one attempt of each box, then return to the tab that was open.
async function refuseBoth() {
  await evaluate(() => {
    const $ = id => document.getElementById(id);
    const tab = document.querySelector('[role=tab][aria-selected=true]');
    $('source').value = '{';
    $('load').click();
    $('html').value = '<div>'.repeat(257);
    $('open-html').click();
    tab.click();
  });
  await pause();
  equal(await problemLines(), [jsonProblem, htmlProblem]);
}

async function saving() {
  const saved = async (status, json, failure = 'none') => {
    const facts = await evaluate(() => {
      const read = id => document.getElementById(id).textContent;
      return { status: read('save-status'), failure: read('failure'), queued: read('queued'),
        change: read('change-id'), core: readState().change, disabled: document.getElementById('interrupt').disabled };
    });
    equal([facts.status, facts.failure, facts.queued], [status, failure, '0']);
    equal(facts.change, facts.core);
    equal(facts.disabled, status !== 'PENDING');
    equal(await evaluate(() => ['retry-key', 'conflict'].map(id => document.getElementById(id).checkVisibility())),
      [status === 'PENDING', status === 'CONFLICTED']);
    await invariant(json, false, true);
  };
  const plan = async word => {
    await evaluate(word => {
      const menu = document.getElementById('plan');
      menu.value = word;
      menu.dispatchEvent(new Event('change'));
    }, word);
    equal(await value('#plan'), word);
  };
  const type = async (letters, json) => {
    await focusView();
    await key('End', ctrl);
    await insert(letters, json);
  };
  const events = () => evaluate(() => [...document.querySelectorAll('#events li')]
    .map(e => e.textContent.replace(/ · \d+ ms$/, '')));
  const unload = () => evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  const hide = () => evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  const visibility = hidden => evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  }, hidden);

  await loadSource(empty);
  await tap('#save-title');
  await saved('CONFIRMED', empty);
  const { nodes } = await chrome.send('Accessibility.getFullAXTree');
  const names = nodes.map(node => node.name?.value);
  for (const name of ['Document ID', 'Set', 'Clear document ID', 'Save now', 'Next save', 'after ms',
    'Interrupt', 'Autosave', 'quiet ms', 'max ms', 'Store draft', 'Another device saves', 'Clear events']) {
    equal(names.includes(name), true, 'accessible name: ' + name);
  }
  equal(await text('#warning'), 'nothing to lose');
  equal(await text('#due'), 'not due');
  equal(await unload(), false);
  await hide();
  equal(await text('#draft'), 'nothing stored');
  equal(await text('#server'), `none, state 2.0, ${Buffer.byteLength(empty)} bytes, revision r2`);
  equal(await text('#base'), 'r2');
  equal(await evaluate(() => document.getElementById('conflict').hidden), true);
  equal(await evaluate(() => document.querySelector('#save [role=status]').ariaLive), 'polite');
  equal([await value('#delay'), await value('#quiet'), await value('#max')], ['800', '1000', '']);
  await tap('#clear-events');
  await type('a', note('a'));
  await saved('EDITED', note('a'));
  equal(await unload(), true);
  equal(await events(), ['1. command · 0 → 1 · epoch 2']);
  await key('ArrowLeft', 0, note('a'));
  await select([0, 1]);
  await tap('#outdent');
  equal((await text('#call')).includes('COMMAND_NOT_TEXT'), true);
  await tap('#policy-title');
  await changeFeature('Bold', 'Enabled');
  await tap('#save-title');
  await saved('EDITED', note('a'));
  equal((await events()).length, 1);
  await tap('#undo');
  await saved('EDITED', empty);
  await tap('#redo');
  await saved('EDITED', note('a'));
  await chrome.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await invariant(note('a'), true);
  equal((await events()).length, 3);
  await insert('日', note('a日'));
  await saved('EDITED', note('a日'));
  equal(await events(), ['4. composition · 3 → 4 · epoch 2', '3. redo · 2 → 3 · epoch 2',
    '2. undo · 1 → 2 · epoch 2', '1. command · 0 → 1 · epoch 2']);
  await pickSample('Empty document');
  await saved('CONFIRMED', documentOf());
  equal((await events())[0], '— document replaced, epoch 3 —');
  await loadSource(empty);
  await tap('#load-title');
  await field('#source', note('host'));
  await tap('#host');
  await tap('#save-title');
  await saved('CONFIRMED', note('host'));
  equal((await events()).slice(0, 2), ['5. host · 0 → 1 · epoch 4', '— document replaced, epoch 4 —']);
  await tap('#clear-events');
  equal(await events(), []);

  await field('#document-id', 'café');
  await tap('#set-id');
  await saved('CONFIRMED', note('host'));
  equal((await evaluate(() => readState())).id, 'café');
  for (const invalid of ['', 'é'.repeat(129)]) {
    await field('#document-id', invalid);
    await tap('#set-id');
    equal(await text('#id-error'), 'Refused · INVALID_DOCUMENT_ID (20)');
    equal(await evaluate(() => document.getElementById('document-id').ariaInvalid), 'true');
    equal(await value('#document-id'), 'café');
    equal((await evaluate(() => readState())).id, 'café');
    await saved('CONFIRMED', note('host'));
  }
  await tap('#clear-id');
  equal(await value('#document-id'), '');
  equal(await text('#id-error'), '');
  equal((await evaluate(() => readState())).id, 'none');
  await field('#document-id', 'note');
  await tap('#set-id');
  await tap('#state-title');
  await checkState('paragraph', '1 · host');
  await tap('#save-title');
  equal(await events(), []);
  await field('#delay', '10001');
  await tap('#save-now');
  equal(await value('#delay'), '800');
  await field('#delay', '450');
  const first = note('hosté');
  await type('é', first);
  await tap('#save-now');
  await saved('PENDING', first);
  equal(await text('#save-meaning'), 'Save 1 is in flight.');
  equal(await text('#retry-key'), '1');
  equal(await text('#base'), 'r4');
  await tap('#save-now');
  equal(await text('#save-error'), 'Refused · SAVE_PENDING (700)');
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', first);
  equal(await unload(), false);
  equal(await text('#server'), `note, state 4.2, ${Buffer.byteLength(first)} bytes, by save 1, revision r5`);
  await tap('#save-now');
  equal(await text('#save-error'), 'Refused · SAVE_NOTHING_TO_SAVE (703)');
  await saved('CONFIRMED', first);
  await tap('#calls-title');
  const log = await text('#log');
  equal(log.includes('café'), false);
  equal(log.includes('é'.repeat(129)), false);
  for (const call of ['state_set_document_id(1, 4 bytes) → OK (1)', 'state_set_document_id(0, 0 bytes) → OK (1)',
    'state_set_document_id(1, 258 bytes) → INVALID_DOCUMENT_ID (20)', 'state_save_begin() → OK (1)',
    'state_save_finish(1, 1) → OK (1)', 'Refused · state_save_begin() → SAVE_NOTHING_TO_SAVE (703)']) {
    equal(log.includes(call), true, call);
  }
  await tap('#save-title');
  const second = note('hosté2'), third = note('hosté23');
  await type('2', second);
  await tap('#save-now');
  await saved('PENDING', second);
  await type('3', third);
  await saved('PENDING', third);
  await waitFor('#save-status', 'EDITED');
  await saved('EDITED', third);
  const earlier = `note, state 4.3, ${Buffer.byteLength(second)} bytes, by save 2, revision r6`;
  equal(await text('#server'), earlier);
  await plan('fails');
  await tap('#save-now');
  await waitFor('#failure', 'error');
  await saved('FAILED', third, 'error');
  equal(await text('#save-now'), 'Retry');
  equal(await text('#warning'), 'edits would be lost');
  equal(await text('#server'), earlier);
  await plan('succeeds');
  await tap('#save-now');
  await saved('PENDING', third);
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', third);
  const fourth = note('hosté234');
  await type('4', fourth);
  await plan('times out');
  await tap('#save-now');
  await waitFor('#failure', 'timeout');
  await saved('FAILED', fourth, 'timeout');
  equal(await text('#server'), `note, state 4.5, ${Buffer.byteLength(fourth)} bytes, by save 5, revision r8`);
  await waitFor('#call', 'stale report ignored');
  await saved('FAILED', fourth, 'timeout');
  await tap('#calls-title');
  equal((await text('#log')).includes('state_save_finish(5, 1) · stale report ignored → OK (1)'), true);
  await tap('#save-title');
  const fifth = note('hosté2345');
  await type('5', fifth);
  await saved('EDITED', fifth);
  equal(await text('#save-now'), 'Save now');
  await plan('conflicts');
  await tap('#save-now');
  await waitFor('#save-status', 'CONFLICTED');
  await saved('CONFLICTED', fifth);
  await tap('#save-now');
  equal(await text('#save-error'), 'Refused · SAVE_CONFLICTED (701)');
  await saved('CONFLICTED', fifth);
  equal(await text('#base'), 'r7');
  await tap('#reload');
  equal(await text('#base'), 'r9');
  const remote = documentOf(editable('p0', 'hosté234'), editable('server-1', 'Edited elsewhere.'));
  await saved('CONFIRMED', remote);
  equal(await text('#change-id'), '5.0');
  equal(await value('#document-id'), 'note');
  equal((await text('#view')).includes('Edited elsewhere.'), true);

  await loadSource(empty);
  await type('a', note('a'));
  await tap('#store-draft');
  await saved('LOCAL DRAFT', note('a'));
  equal(await text('#draft'), `none, state 6.1, ${Buffer.byteLength(note('a'))} bytes`);
  equal(await text('#warning'), 'a draft holds the edits');
  equal(await unload(), true);
  await tap('#another');
  await plan('succeeds');
  await tap('#save-now');
  await waitFor('#save-status', 'CONFLICTED');
  await saved('CONFLICTED', note('a'));
  await refuseBoth();
  await tap('#save-copy');
  equal(await problemLines(), [jsonProblem, htmlProblem], 'a copy of the open document changes neither line');
  await saved('CONFIRMED', note('a'));
  equal(await value('#document-id'), 'document-copy-1');
  equal((await evaluate(() => readState())).id, 'document-copy-1');
  equal(await text('#server'), `document-copy-1, state 6.1, ${Buffer.byteLength(note('a'))} bytes, revision r12`);
  await plan('succeeds');
  await type('b', note('ab'));
  await tap('#save-now');
  await tap('#interrupt');
  await saved('FAILED', note('ab'), 'interrupted');
  await type('c', note('abc'));
  await tap('#save-now');
  await visibility(false);
  equal(await text('#draft'), 'nothing stored');
  await visibility(true);
  await saved('PENDING', note('abc'));
  equal(await text('#warning'), 'a draft holds the edits');
  equal((await text('#draft')).includes('state 6.3'), true);
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('abc'));
  await type('d', note('abcd'));
  await tap('#save-now');
  await hide();
  await saved('FAILED', note('abcd'), 'interrupted');
  equal(await text('#warning'), 'a draft holds the edits');
  equal((await text('#draft')).includes('state 6.4'), true);
  await hide();
  equal(await text('#call'), 'state_save_finish(10, 4) → OK');
  await tap('#save-now');
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('abcd'));
  await field('#quiet', '200');
  await tap('#autosave');
  const before = await evaluate(() => begins.length);
  await type('e', note('abcde'));
  await saved('EDITED', note('abcde'));
  equal((await text('#due')).startsWith('due in '), true);
  await insert('f', note('abcdef'));
  await saved('EDITED', note('abcdef'));
  // Compare timestamps in the browser. Sampling after a sleep could miss
  // an early begin or arrive after the deadline on a busy machine.
  const editedAt = Number((await text('#events li')).match(/(\d+) ms$/)[1]);
  await waitFor('#save-status', 'PENDING');
  await saved('PENDING', note('abcdef'));
  const starts = await evaluate(index => begins.slice(index), before);
  equal(starts.length, 1);
  atLeast(starts[0] - editedAt, 200, 'autosave after the last edit');
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('abcdef'));
  await field('#quiet', '5000');
  await field('#max', '150');
  await type('g', note('abcdefg'));
  await waitFor('#save-status', 'PENDING');
  await saved('PENDING', note('abcdefg'));
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('abcdefg'));
  await tap('#autosave');
  await type('h', note('abcdefgh'));
  equal(await text('#due'), 'not due');
  await field('#delay', '1200');
  await tap('#saved-title');
  await key('End');
  equal(await active(), 'save-title');
  for (const id of ['document-id', 'set-id', 'clear-id', 'save-now']) {
    await key('Tab');
    equal(await active(), id);
    equal(await evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
  }
  await key(' ', 0, note('abcdefgh'));
  await saved('PENDING', note('abcdefgh'));
  for (const id of ['plan', 'delay', 'interrupt', 'autosave', 'quiet', 'max',
    'store-draft', 'another', 'clear-events']) {
    await key('Tab');
    equal(await active(), id);
    equal(await evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
  }
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('abcdefgh'));
  await tap('#clear-events');
  await loadSource(empty);
  await focusView();
  await evaluate(() => {
    for (let i = 0; i < 101; i++) document.getElementById('view').dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'insertText', data: 'a', bubbles: true, cancelable: true }));
  });
  await saved('EDITED', note('a'.repeat(101)));
  const changes = (await events()).filter(line => !line.startsWith('—'));
  equal(changes.length, 100);
  equal(changes.at(-1).includes('1 → 2'), true);
  await clean();
  await tap('#clear-events');
  await loadSource(empty);
  await evaluate(() => {
    for (let i = 0; i < 102; i++) document.getElementById('load').click();
  });
  equal((await events()).filter(line => line.startsWith('—')).length, 100);
  equal((await events())[0], '— document replaced, epoch 110 —');
  equal((await events()).length, 100);

  // Recovery creates a new session. The old clock must never report into
  // the new controller, even if its first attempt reuses the same number.
  const reports = await evaluate(() => finishes.length);
  await tap('#autosave');
  await field('#delay', '400');
  await type('x', note('x'));
  await tap('#save-now');
  await saved('PENDING', note('x'));
  await focusView();
  await evaluate(() => { window.trap = true; });
  await chrome.send('Input.insertText', { text: 'lost' });
  await evaluate(() => { window.trap = false; });
  await select([0, 1]);
  await insert('y', note('xy'));
  equal((await text('#due')).startsWith('due in '), true);
  await waitFor('#save-status', 'PENDING');
  await waitFor('#save-status', 'CONFIRMED');
  await saved('CONFIRMED', note('xy'));
  equal(await text('#server'), `none, state 0.1, ${Buffer.byteLength(note('xy'))} bytes, by save 1, revision r2`);
  equal(await evaluate(index => finishes.slice(index), reports), [2], 'only the new instance finishes a save');
  await clean(2);
}

// The page's own timer, so that a busy page has first run what was due before.
const pause = () => evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
async function heard(action) {
  await evaluate(() => { window.spoken = []; });
  await action();
  await pause();
  return evaluate(() => spoken);
}

// What a screen reader would say: each change of a shown live region that leaves it holding text.
// Typing and moving must stay silent apart from the save status. Every refusal is said once.
async function announcements() {
  const edit = async () => {
    for (const letter of 'abcd') {
      await chrome.send('Input.insertText', { text: letter });
      await pause();
    }
    for (let i = 0; i < 2; i++) {
      await key('ArrowLeft');
      await pause();
    }
  };
  await loadSource(empty);
  await evaluate(() => {
    window.deadlines = [];
    const watch = (node, note) => new MutationObserver(note)
      .observe(node, { childList: true, characterData: true, subtree: true });
    const due = document.getElementById('due');
    watch(due, () => deadlines.push(due.textContent));
  });
  await tap('#saved-title');
  await focusView();
  equal(await heard(edit), [], 'typing with the JSON tab open announces nothing');

  await loadSource(empty);
  await tap('#save-title');
  await tap('#autosave');
  await field('#quiet', '1000');
  await field('#max', '2000');
  await focusView();
  equal(await text('#save-status'), 'CONFIRMED');
  await evaluate(() => { deadlines.length = 0; });
  equal(await heard(edit), [['save', 'EDITEDEdits are waiting to be saved.']],
    'typing with the Save tab open announces the change of status once');
  atLeast(await evaluate(() => deadlines.length), 3, 'changes of the autosave deadline');
  equal(await evaluate(() => document.getElementById('due').closest('[role=status], [role=alert], [aria-live]') === null),
    true, 'the autosave deadline is outside every live region');
  await tap('#autosave');

  await tap('#policy-title');
  await changeFeature('Bold', 'Enabled');
  await focusView();
  const twice = async (action, region, line) => {
    for (const time of ['first', 'second']) equal(await heard(action), [[region, line]], `${time} refusal`);
  };
  await twice(() => key('b', mod), 'refusal', 'state_run(toggle_mark, bold) → COMMAND_DISABLED');
  equal(await heard(() => evaluate(() => {
    document.getElementById('outdent').click();
    window.gap = document.getElementById('refusal').textContent;
  })), [['refusal', 'state_run(outdent) → COMMAND_NOT_TEXT']]);
  equal(await evaluate(() => gap), '', 'the region is empty before the next refusal');
  equal(await heard(() => key('ArrowLeft')), [], 'a successful call announces nothing');
  equal(await text('#refusal'), '', 'a successful call empties the region');
  equal(await heard(() => evaluate(() => {
    document.getElementById('outdent').click();
    document.getElementById('italic').click();
  })), [], 'a refusal followed at once by a success is not announced late');
  // These refusals are also shown beside a field. That text must not be said as well.
  await twice(() => loadSource('?'), 'refusal', 'state_replace(1 bytes) → DECODE_MALFORMED_JSON');
  await loadSource(empty);
  await tap('#save-title');
  await twice(() => tap('#save-now'), 'refusal', 'state_save_begin() → SAVE_NOTHING_TO_SAVE');
  await twice(async () => {
    await field('#document-id', 'x'.repeat(257));
    await tap('#set-id');
  }, 'refusal', 'state_set_document_id(1, 257 bytes) → INVALID_DOCUMENT_ID');
  await tap('#policy-title');
  await tap('#read-only');
  await focusView();
  await twice(() => insert('x', empty), 'refusal', 'state_run(insert_text, "x") → READ_ONLY');
  await tap('#read-only');
  await tap('#save-title');
  await field('#delay', '0');
  await focusView();
  await insert('a');
  equal(await heard(() => tap('#store-draft')), [['save', 'LOCAL DRAFTA local draft holds the edits. Server confirmation is missing.']]);
  equal(await heard(() => tap('#another')), []);
  equal(await heard(() => tap('#save-now')), [['save', 'PENDINGSave 1 is in flight.'],
    ['save', 'CONFLICTEDThe server has a newer version. Your edits are still here.']]);
  equal(await heard(() => tap('#keep')), [['save', 'PENDINGSave 2 is in flight.'],
    ['save', 'CONFIRMEDEvery committed edit is saved.']]);
  // The page outside a modal dialog is inert, so the dialog has a region of its own.
  await focusView();
  await key('k', mod);
  await field('#destination', 'javascript:alert(1)');
  await twice(() => tap('#save-link'), 'link-error', 'INVALID_LINK');
  equal(await heard(() => tap('#cancel-link')), [], 'closing the dialog announces nothing');
  await evaluate(() => { window.trap = true; });
  equal(await heard(() => chrome.send('Input.insertText', { text: 'lost' })), [['refusal', 'WebAssembly trapped. ' +
    'Restored the last saved document in a new instance. Selection and undo history lost.']], 'a trap');
  await evaluate(() => { window.trap = false; });
  await clean(2);
}

const draftKey = 'bloodyrichtext.draft';
const stored = () => evaluate(key => sessionStorage.getItem(key), draftKey);
const visible = selector => evaluate(q => document.querySelector(q).checkVisibility(), selector);

async function tabThrough(ids) {
  for (const id of ids) {
    await key('Tab');
    equal(await active(), id);
    equal(await evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
  }
}

async function fitsPanel() {
  for (const scheme of ['dark', 'light']) {
    await media(scheme);
    await width(360);
    equal(await evaluate(() => {
      const panel = document.querySelector('[role=tabpanel]:not([hidden])');
      return document.documentElement.scrollWidth <= innerWidth && panel.scrollWidth <= panel.clientWidth &&
        [...panel.querySelectorAll('button, input, select')].filter(e => e.checkVisibility()).every(e => {
          const r = e.getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth && r.height >= 24 && r.width >= 24;
        });
    }), true, scheme + ' 360 px');
  }
  await width(1280);
}

async function drafts() {
  const reload = async () => {
    const loaded = chrome.next('Page.loadEventFired');
    await chrome.send('Page.reload');
    await loaded;
    await started();
    await tap('#save-title');
    await evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
    await clean();
  };
  const actions = () => evaluate(() => [...document.querySelectorAll('#recovery button')]
    .filter(button => button.checkVisibility()).map(button => button.textContent));
  const set = raw => evaluate((key, raw) => sessionStorage.setItem(key, raw), draftKey, raw);
  const status = () => text('#save-status');
  const shortDelay = () => field('#delay', '0');
  await loadSource(empty);
  await insert('draft 🌏', note('draft 🌏'));
  await tap('#save-title');
  await evaluate(() => { window.failStore = 'setItem'; });
  await tap('#store-draft');
  equal(await text('#call'), 'Refused · Cannot access the draft in session storage.');
  equal(await status(), 'EDITED');
  equal(await stored(), null);
  await evaluate(() => { window.failStore = undefined; });
  await tap('#store-draft');
  const raw = await stored();
  const data = JSON.parse(raw);
  equal(data, { format: 'bloodyrichtext-draft', version: 1, account: 'demo', document_id: null,
    base: 'r2', document: JSON.parse(note('draft 🌏')) });
  equal(await text('#account'), data.account);
  equal(await text('#retry-key'), '');
  equal(await visible('#retry-key'), false);
  await reload();
  equal(await text('#base'), 'r2');
  equal(await text('#found'), 'A draft of this document from before the reload.');
  equal(await text('#draft'), 'see stored draft above');
  equal(await evaluate(() => spoken), [['refusal', 'Save tab · A draft of this document from before the reload.']]);
  equal(await actions(), ['Restore', 'Save as a copy', 'Discard']);
  equal(await evaluate(() => {
    const region = document.getElementById('recovery');
    return [region.tagName, document.getElementById(region.getAttribute('aria-labelledby')).tagName,
      region.closest('[role=status], [role=alert], [aria-live]')];
  }), ['SECTION', 'H2', null]);
  const canStore = () => evaluate(() => !document.getElementById('store-draft').disabled);
  equal(await canStore(), false, 'an offered draft cannot be overwritten');
  await fitsPanel();
  await tap('#save-title');
  await tabThrough(['restore', 'draft-copy', 'discard']);
  await refuseBoth();
  await tap('#restore');
  equal(await problemLines(), ['', ''], 'Restore');
  equal(await visible('#recovery'), false);
  equal(await canStore(), true);
  equal(await status(), 'LOCAL DRAFT');
  equal(await stored(), raw);
  await invariant(note('draft 🌏'), false, true);
  await shortDelay();
  await tap('#save-now');
  equal(await status(), 'CONFIRMED');
  equal(await text('#base'), 'r3');
  equal(await stored(), null);
  equal(await text('#draft'), 'nothing stored');

  // A create-only draft and an existing sample cannot have the same base.
  await set(JSON.stringify({ ...data, base: null }));
  await reload();
  equal(await text('#found'), 'A draft of this document. The server has a newer version.');
  equal(await actions(), ['Restore', 'Save as a copy', 'Discard']);
  await tap('#restore');
  equal(await text('#base'), 'none');
  await shortDelay();
  await tap('#save-now');
  equal(await status(), 'CONFLICTED');
  await invariant(note('draft 🌏'), false, true);
  await fitsPanel();
  await tap('#save-title');
  await tabThrough(['reload', 'save-copy', 'keep']);
  await key(' ');
  await settled();
  equal(await status(), 'CONFIRMED');
  equal(await text('#base'), 'r2');
  equal(await stored(), null);
  await invariant(note('draft 🌏'), false, true);
  await set(raw);
  await reload();
  await evaluate(() => { window.spoken = []; });
  await tap('#another');
  await evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
  equal(await evaluate(() => spoken), [], 'a visible draft panel does not announce a second time');
  equal(await text('#found'), 'A draft of this document. The server has a newer version.');
  await refuseBoth();
  await tap('#draft-copy');
  equal(await problemLines(), ['', ''], 'Save as a copy of a draft');
  equal(await status(), 'CONFIRMED');
  equal(await value('#document-id'), 'document-copy-1');
  equal(await text('#base'), 'r4');
  equal(await stored(), null);
  await invariant(note('draft 🌏'), false, true);
  const foreign = raw.replace('demo', 'another');
  await set(foreign);
  await reload();
  equal(await text('#found'), 'A draft of another document or account. Left alone.');
  equal(await actions(), []);
  await focusView();
  await insert('x');
  await evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  equal(await stored(), foreign);
  await shortDelay();
  await tap('#save-now');
  equal(await status(), 'CONFIRMED');
  equal(await stored(), foreign);

  for (const [record, refusal] of [['{', 'DRAFT_MALFORMED'], [JSON.stringify({ ...data,
    document: { ...data.document, version: 2 } }), 'DECODE_NEWER_VERSION']]) {
    await set(record);
    await reload();
    equal(await text('#found'), 'Refused · ' + refusal);
    equal(await actions(), ['Discard']);
    await evaluate(() => { window.failStore = 'removeItem'; });
    await tap('#discard');
    equal(await stored(), record);
    equal(await visible('#recovery'), true);
    await evaluate(() => { window.failStore = undefined; });
    await tap('#discard');
    equal(await stored(), null);
    equal(await visible('#recovery'), false);
  }
  await set(raw);
  await reload();
  await tap('#discard');
  equal(await stored(), null);
  equal(await status(), 'CONFIRMED');
  await clean();
}

async function readOnlySession() {
  const original = note('a');
  await loadSource(empty);
  await insert('a', original);
  await tap('#save-title');
  await field('#delay', '100');
  // One task, so the save is pending when the session becomes read-only however slow the machine is.
  // Let it finish before the rest: its report would replace the last call at any later moment.
  equal(await evaluate(() => {
    document.getElementById('save-now').click();
    document.getElementById('read-only').click();
    return [document.getElementById('save-status').textContent, document.getElementById('read-only').checked];
  }), ['PENDING', true]);
  await waitFor('#save-status', 'CONFIRMED');
  equal(/^state_save_finish\(\d+, 1\) → OK$/.test(await text('#call')), true, 'a save finishes in a read-only session');
  equal(await evaluate(() => {
    document.getElementById('read-only').click();
    return document.getElementById('read-only').checked;
  }), false);
  await tap('#policy-title');
  await tabThrough(['read-only']);
  await evaluate(() => { window.beforeToggle = document.querySelector('#view p'); });
  await key(' ');
  equal(await active(), 'read-only');
  equal(await evaluate(() => beforeToggle === document.querySelector('#view p')), true,
    'without a composition the switch preserves the rendered selection');
  equal(await evaluate(() => [document.getElementById('read-only').checked, document.getElementById('view').ariaReadOnly,
    [...document.querySelectorAll('#toolbar button, #block')].every(e => e.disabled)]), [true, 'true', true]);
  await changeFeature('Bold', 'Enabled');
  equal(await evaluate(() => document.getElementById('read-only').checked), true);
  await fitsPanel();
  const refused = async () => {
    equal((await text('#call')).endsWith(' → READ_ONLY'), true, await text('#call'));
    await invariant(original, false, true);
  };
  await evaluate(() => document.getElementById('toolbar').dispatchEvent(new PointerEvent('pointerdown')));
  await tap('#divider');
  equal(await text('#call'), 'state_run(insert_divider) → READ_ONLY');
  await tap('#italic');
  equal(await text('#call'), 'state_run(toggle_mark, italic) → READ_ONLY');
  await refused();
  await tap('#block');
  equal(await text('#call'), 'state_run(set_block_type, 1) → READ_ONLY');
  await refused();
  await focusView();
  await insert('x', original);
  await refused();
  for (const [k, flags] of [['b', mod], ['k', mod], ['z', mod], ['z', mod + shift], ['Backspace', word]]) {
    await key(k, flags, original);
    await refused();
  }
  equal((await invariant(original)).head, ['p0', 1], 'refused word deletion keeps the caret');
  for (const type of ['insertText', 'insertFromPaste', 'insertFromDrop', 'deleteByDrag']) {
    await key('End', ctrl);
    await input(type, 'wrong', original);
    await refused();
  }
  equal(await evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'wrong');
    const event = new DragEvent('drop', { dataTransfer: data, cancelable: true });
    return !document.getElementById('view').dispatchEvent(event);
  }), true);
  await refused();
  await evaluate(() => { window.beforeUndo = document.querySelector('#view p'); });
  for (const [id, line] of [['undo', 'state_undo'], ['redo', 'state_redo']]) {
    await tap('#' + id);
    equal(await text('#call'), line + ' → READ_ONLY');
  }
  equal(await evaluate(() => beforeUndo === document.querySelector('#view p')), true, 'a refused undo keeps the nodes');
  await focusView();
  await key('Home', ctrl);
  await clipboardKey('cut');
  equal(await text('#call'), 'state_cut → READ_ONLY', 'cut at a caret');
  equal((await key('ArrowRight', shift)).head, ['p0', 1]);
  equal(await evaluate(() => getSelection().toString()), 'a');
  await clipboardKey('copy');
  equal(await text('#call'), 'state_copy → OK');
  const beforeCut = await readClipboard();
  equal(beforeCut['text/plain'], 'a');
  await focusView();
  await select([0, 0], [0, 1]);
  for (const type of ['paste', 'cut']) {
    equal(await heard(() => clipboardKey(type)), [['refusal', 'state_' + type + ' → READ_ONLY']]);
    await refused();
  }
  equal(await readClipboard(), beforeCut);
  await focusView();
  await select([0, 0], [0, 1]);
  await evaluate(() => {
    window.written = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: async items => { written.push(items); throw new Error('clipboard denied'); },
    } });
  });
  await input('deleteByCut', null, original);
  await settled();
  equal(await evaluate(() => written), [], 'the core refuses before the clipboard is asked');
  equal(await text('#call'), 'state_cut → READ_ONLY');
  await evaluate(() => { delete navigator.clipboard; });
  await tap('#state-title');
  await checkState('paragraph', '1 · command');
  await tap('#load-title');
  await field('#source', note('from host'));
  await tap('#host');
  await refused();
  equal(await text('#problem'), 'READ_ONLY. The current document is unchanged.');
  equal(await text('#save-status'), 'CONFIRMED');
  await tap('#policy-title');
  await tap('#read-only');
  equal(await states(), [true, false]);
  await focusView();
  await key('End', ctrl);
  await chrome.send('Input.imeSetComposition', { text: '候補', selectionStart: 2, selectionEnd: 2 });
  await invariant(original, true);
  await tap('#read-only');
  equal(await evaluate(() => readState().composing), false);
  await invariant(original);
  // The page ends a refused composition itself, and Chrome then sends no compositionend.
  const compose = async () => {
    await chrome.send('Input.imeSetComposition', { text: '漢', selectionStart: 1, selectionEnd: 1 });
    equal(await text('#call'), 'state_begin_composition → READ_ONLY');
    equal(await text('#view'), 'a', 'a refused composition leaves no provisional DOM');
    await refused();
  };
  await focusView();
  await compose();
  equal((await key('ArrowLeft', 0, original)).head, ['p0', 0], 'the caret moves after a refused composition');
  await compose();
  equal((await click('#view p')).head, ['p0', 1], 'a click selects after a refused composition');
  await compose();
  equal((await insert('q', original)).call, 'state_run(insert_text, "q") → READ_ONLY');
  await compose();
  await tap('#read-only');
  await focusView();
  await insert('q', note('aq'));
  await tap('#read-only');
  await pickSample('Release checklist');
  equal(await evaluate(() => [...document.querySelectorAll('#view input')].every(e => e.disabled)), true);
  await tap('#read-only');
  equal(await evaluate(() => document.getElementById('bold').disabled), true);
  await changeFeature('Bold', 'Enabled');
  await focusView();
  await insert('yes');
  await loadSource(original);
  await tap('#read-only');
  await focusView();
  await evaluate(() => { window.fault = WebAssembly.RuntimeError; });
  await insert('lost', original);
  await evaluate(() => { window.fault = undefined; });
  equal((await text('#call')).startsWith('WebAssembly trapped. Restored'), true);
  equal(await evaluate(() => document.getElementById('read-only').checked), true, 'a new instance stays read-only');
  await select([0, 0]);
  equal((await insert('x', original)).call, 'state_run(insert_text, "x") → READ_ONLY');
  await tap('#read-only');
  await loadSource(empty);
  await clean(2);
}

async function scenarios() {
  await tabs();
  await menuAndLists();
  await links();
  await tasks();
  await callsAndLoad();
  await permissions();
  await clean();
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
  equal(await evaluate(() => document.activeElement.id), 'keys');
  await key('Tab');
  equal(await evaluate(() => document.activeElement.id), 'saved-title');
  await key('Tab');
  equal(await evaluate(() => document.activeElement.id), 'copy');
  await formatting();
  await blocksAndLists();
  await movement();
  await pointer();
  await clipboard();
  await interchange();
  await loadTab();
  await hostDuringComposition();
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
  await keydown('b', mod);
  equal(await pressed('bold'), 'true');
  await input('formatBold', null, empty);
  equal(await pressed('bold'), 'false', 'a shortcut without a keyup does not swallow a later menu action');
}

async function blocksAndLists() {
  await loadSource(empty);
  await insert('-', note('-'));
  const bullet = documentOf(block('bullet', undefined, undefined, 'p0'));
  equal((await insert(' ', bullet)).head, ['p0', 0], 'dash and space start an empty bullet');
  equal(await pressed('bullet'), 'true');
  await key('z', mod, note('- '));
  await key('z', mod | shift, bullet);
  await insert('Tea', documentOf(block('bullet', 'Tea', undefined, 'p0')));
  await key('Enter');
  equal(await pressed('bullet'), 'true');
  await key('Enter');
  equal(await chosen(), 'paragraph');
  await loadSource(empty);
  await input('insertFromPaste', '- ', note('- '));
  await loadSource(empty);
  await insert('x-');
  await insert(' ', note('x- '));
  await loadSource(doc('code'));
  await insert('-');
  await insert(' ', doc('code', '- '));
  await loadSource(empty);
  await tap('#policy-title');
  await changeFeature('Bullet list', 'Enabled');
  await focusView();
  await insert('- ');
  await invariant(note('- '));
  await changeFeature('Bullet list', 'Enabled');
  await tap('#saved-title');
  await focusView();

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
  await evaluate(() => { document.querySelector('details').open = true; });
  for (const ends of [[['h1 span', 0, 'text'], [0, 0]], [[0, 2], ['#hint', 4, 'text']]]) {
    await evaluate(ends => selected(...ends), ends);
    equal((await invariant(undefined, false, true)).anchor, ['p2', 0]);
  }
  await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 6, 'text']));
  equal(await evaluate(() => getSelection().toString()), 'Bloody');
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
  await evaluate(() => document.getElementById('saved-title').click());
  await evaluate(() => document.getElementById('copy').focus());
  await evaluate(() => selected(['h1 span', 0, 'text'], ['h1 span', 6, 'text']));
  await loadSource(documentOf());
  equal(await evaluate(() => getSelection().toString()), 'Bloody', 'no core selection leaves an outside range intact');
  await loadSource(note('One'));
  equal(await evaluate(() => document.activeElement.id), 'copy');
  await click('#load');
  await evaluate(() => document.getElementById('saved-title').click());
}

const fragmentType = 'application/x-bloodyrichtext-fragment';

// A key press that raises no editing command and whose keyup never arrives.
async function keydown(key, modifiers) {
  await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, modifiers });
  await settled();
}

// Dispatch real editing commands. Observe the event after the target has handled it.
// A menu action has no key, so `menu` keeps both key events from the page.
async function clipboardKey(command, editor = true, modifiers = mod, menu = false) {
  const type = command === 'pasteAndMatchStyle' ? 'paste' : command;
  const key = { copy: 'c', cut: 'x', paste: 'v' }[type];
  await evaluate((type, menu) => {
    window.transfer = null;
    if (menu) for (const name of ['keydown', 'keyup']) {
      window.addEventListener(name, event => event.stopImmediatePropagation(), { capture: true, once: true });
    }
    document.addEventListener(type, event => {
      const data = event.clipboardData;
      window.transfer = {
        trusted: event.isTrusted, prevented: event.defaultPrevented,
        types: Object.fromEntries(Array.from(data.types, name => [name, data.getData(name)])),
      };
    }, { once: true });
  }, type, menu);
  await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, modifiers, commands: [command] });
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key, modifiers });
  const result = await evaluate(() => transfer);
  equal([result?.trusted, result?.prevented], [true, editor], command);
  return result.types;
}

async function readClipboard() {
  await evaluate(() => {
    const target = document.createElement('textarea');
    target.id = 'receiver';
    document.body.append(target);
    target.focus();
  });
  const parts = await clipboardKey('paste', false);
  equal(await value('#receiver'), parts['text/plain']);
  await evaluate(() => document.getElementById('receiver').remove());
  return parts;
}

function selectPage() {
  const make = (tag, ...children) => {
    const node = document.createElement(tag);
    node.append(...children);
    return node;
  };
  const link = make('a', 'guide');
  link.href = 'https://example.org/kyoto';
  const rtl = make('p', make('strong', 'صباح'), ' ', link);
  rtl.dir = 'rtl';
  const check = make('input');
  check.type = 'checkbox';
  check.setAttribute('checked', '');
  const table = make('table', make('tbody', make('tr', make('td', 'Osaka'), make('td', 'Kyoto'))));
  const page = make('div', make('h2', 'Journey'), rtl, make('ul', make('li', check, 'Pack')),
    make('pre', 'a\n  b'), table, make('img'));
  page.id = 'article';
  document.body.append(page);
  getSelection().selectAllChildren(page);
}

async function richClipboard() {
  await loadSource(empty);
  await evaluate(selectPage);
  await clipboardKey('copy', false);
  await evaluate(() => document.getElementById('article').remove());
  await click('#view p');
  const losses = 'Pasted HTML. Skipped 1 embedded object. Flattened 1 table.';
  equal(await heard(() => clipboardKey('paste')), [['refusal', losses]]);
  equal(await text('#call'), 'state_paste → OK · ' + losses);
  const link = { kind: 'link', attrs: { href: 'https://example.org/kyoto' } };
  const blocks = () => invariant().then(({ saved }) => JSON.parse(saved).blocks.map(({ id, ...block }) => block));
  equal(await blocks(), [
    { kind: 'heading', attrs: { level: 2 }, content: [marked('Journey', 'bold')] },
    { kind: 'paragraph', attrs: { dir: 'rtl' }, content: [marked('صباح', 'bold'), { text: ' ' }, marked('guide', link)] },
    { kind: 'task', attrs: { checked: true }, content: [{ text: 'Pack' }] },
    { kind: 'code', content: [{ text: 'a\n  b' }] },
    { kind: 'paragraph', content: [{ text: 'Osaka' }] },
    { kind: 'paragraph', content: [{ text: 'Kyoto' }] },
  ]);
  await key('z', mod, empty);
  await keydown('v', mod + shift);
  equal(Object.keys(await clipboardKey('paste', true, 0, true)).sort(), ['text/html', 'text/plain']);
  equal(await text('#call'), 'state_paste → OK · ' + losses, 'an unused plain paste key does not reach the next paste');
  await key('z', mod, empty);
  await tap('#calls-title');
  const log = await text('#log');
  equal(/state_paste\(mask=6, flavour=HTML, html=\d+ bytes, text=\d+ bytes, embed=1, table=1\)/.test(log), true, log);
  equal(/Journey|example|صباح|Pack|Kyoto|<h2/.test(log), false);
  await tap('#saved-title');

  const runs = [marked('Café', 'bold'), marked('guide', link)];
  const original = documentOf(editable('a', runs), block('quote', 'Notes', undefined, 'b'));
  await loadSource(original);
  await focusView();
  await key('a', mod);
  await evaluate(() => { window.parts = {}; });
  await evaluate(() => { window.originalRow = document.querySelector('#view > *'); });
  equal(await heard(() => clipboardKey('copy')), []);
  equal(await evaluate(() => originalRow === document.querySelector('#view > *')), true, 'copy preserves the view');
  const copied = await readClipboard();
  equal(Object.keys(copied).sort(), [fragmentType, 'text/html', 'text/plain']);
  for (const [type, flavour] of [[fragmentType, codes.FLAVOUR_FRAGMENT], ['text/html', codes.FLAVOUR_HTML],
    ['text/plain', codes.FLAVOUR_TEXT]]) {
    equal([...Buffer.from(copied[type])], await evaluate(f => parts[f], flavour), type);
  }
  await evaluate(() => { delete window.parts; });
  equal(copied['text/plain'], 'Caféguide\nNotes');
  await focusView();
  await select([0, 0]);
  await clipboardKey('copy');
  equal(await readClipboard(), copied, 'copy at a caret preserves the clipboard');
  await focusView();
  await key('a', mod);
  await clipboardKey('cut');
  equal(await text('#call'), 'state_cut → OK');
  await invariant(documentOf(editable('a')));
  equal(await readClipboard(), copied);
  await loadSource(empty);
  equal(await heard(() => clipboardKey('paste')), []);
  equal(await text('#call'), 'state_paste → OK · Pasted editor fragment.');
  equal(await blocks(), [{ kind: 'paragraph', content: runs }, { kind: 'quote', content: [{ text: 'Notes' }] }]);
  await key('z', mod, empty);
  for (const command of ['pasteAndMatchStyle', 'paste']) {
    const offered = await clipboardKey(command, true, mod + shift);
    equal(Object.keys(offered).length, command === 'paste' ? 3 : 1);
    await tap('#calls-title');
    equal((await text('#log li')).startsWith('state_paste(mask=4, flavour=plain text, text='), true);
    await tap('#saved-title');
    await focusView();
    equal(await text('#call'), 'state_paste → OK · Pasted plain text.');
    equal(await blocks(), ['Caféguide', 'Notes'].map(text => ({ kind: 'paragraph', content: [{ text }] })));
    for (const menu of [true, false]) {
      await clipboardKey('paste', true, mod, menu);
      equal(await text('#call'), 'state_paste → OK · Pasted editor fragment.', 'rich straight after plain');
      await key('z', mod);
      await clipboardKey(command, true, mod + shift);
    }
    await loadSource(empty);
  }
  // Option is 1. The last is the other one of Control and Command.
  for (const extra of [1, 6 - mod]) {
    await clipboardKey('paste', true, mod + shift + extra);
    equal(await text('#call'), 'state_paste → OK · Pasted editor fragment.', 'another shortcut');
    await key('z', mod, empty);
  }

  // Fields outside the editor keep the browser's native paste.
  await tap('#link');
  await clipboardKey('paste', false);
  equal((await value('#destination')).replace(/\s/g, ''), 'CaféguideNotes');
  await tap('#cancel-link');
  await tap('#load-title');
  for (const id of ['source', 'html']) {
    await evaluate(id => document.getElementById(id).select(), id);
    await clipboardKey('paste', false);
    equal(await value('#' + id), copied['text/plain']);
  }
  await evaluate(() => document.getElementById('html').select());
  await clipboardKey('cut', false);
  equal(await value('#html'), '', 'cut in Load edits the native field');
  await invariant(empty, false, true);
  await tap('#saved-title');
  await focusView();

  // A transfer can claim an empty flavour and return bytes for an unadvertised one.
  equal(await evaluate(fragmentType => {
    const data = new DataTransfer();
    data.setData(fragmentType, 'unadvertised');
    data.setData('text/plain', 'private fallback');
    Object.defineProperty(data, 'types', { value: ['text/plain', 'text/html'] });
    const event = new ClipboardEvent('paste', { clipboardData: data, cancelable: true });
    return !document.getElementById('view').dispatchEvent(event);
  }, fragmentType), true);
  await invariant(note('private fallback'));
  await tap('#calls-title');
  equal((await text('#log')).includes('state_paste(mask=6, flavour=plain text, html=0 bytes, text=16 bytes)'), true);
  equal((await text('#log')).includes('private fallback'), false);
  await tap('#saved-title');

  await evaluate(() => {
    const article = document.createElement('div');
    const heading = document.createElement('h1');
    const link = document.createElement('a');
    link.href = 'https://example.org/kyoto';
    const strong = document.createElement('strong');
    strong.textContent = 'Café';
    link.append(strong);
    heading.append(link);
    article.append(heading);
    article.id = 'article';
    document.body.append(article);
    getSelection().selectAllChildren(article);
  });
  await clipboardKey('copy', false);
  await evaluate(() => document.getElementById('article').remove());
  await loadSource(empty);
  await tap('#policy-title');
  const toggle = async () => {
    for (const label of ['Bold', 'Link', 'Heading']) await changeFeature(label, 'Enabled');
  };
  await toggle();
  await focusView();
  const disabled = 'Pasted HTML. Removed 1 disabled mark. Removed 1 disabled link. Flattened 1 disabled block.';
  equal(await heard(() => clipboardKey('paste')), [['refusal', disabled]]);
  equal(await blocks(), [{ kind: 'paragraph', content: [{ text: 'Café' }] }]);
  await toggle();
  await tap('#saved-title');
  await focusView();
}

// Every element that can take the focus keeps a deferred cut from deleting. Only the editor and what
// is around it do not. Needs the deferred clipboard of clipboard().
async function deferredFocus() {
  const link = { kind: 'link', attrs: { href: 'https://example.org/kyoto' } };
  const every = documentOf(
    editable('p', [{ text: 'abcd' }, marked('guide', link), { kind: 'break' }, { kind: 'app.user', label: '@Zoë' }, marked('x', 'code')]),
    block('heading', 'Kyoto', { level: 2 }, 'h'), block('quote', 'Rain', undefined, 'q'), block('code', 'a', undefined, 'c'),
    block('bullet', 'Tea', undefined, 'b'), block('numbered', 'Train', undefined, 'n'),
    block('task', [marked('Pack', link)], undefined, 't'), block('task', 'Book', { checked: true }, 'u'),
    { id: 'd', kind: 'divider' }, { ...box('w', 'Map'), children: [{ ...box('w2', 'Inset'), content: [marked('Key', link)] }] });
  await evaluate(() => document.getElementById('load-title').click());
  await focusView();
  await loadSource(every);
  const visit = () => evaluate(async source => {
    const $ = id => document.getElementById(id);
    const view = $('view'), dialog = $('link-dialog');
    const turn = () => new Promise(resolve => setTimeout(resolve));
    // The page focuses the editor on the close event, which can come after a zero timer.
    const shut = () => new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(), { once: true });
      dialog.close();
    });
    const place = e => e === view ? 'editor' : e.contains(view) ? 'around' : view.contains(e) ? 'inside' : dialog.contains(e) ? 'dialog' : 'outside';
    // Show and enable a control of a closed panel, so that no state of the page hides it from this check.
    function focus(element) {
      const hidden = [];
      for (let e = element; e; e = e.parentElement) if (e.hidden) hidden.push(e);
      const disabled = element.disabled;
      for (const e of hidden) e.hidden = false;
      if (disabled) element.disabled = false;
      element.focus();
      return () => {
        for (const e of hidden) e.hidden = true;
        if (disabled) element.disabled = true;
      };
    }
    async function start() {
      $('source').value = source;
      $('load').click();
      view.focus();
      await selected([0, 1], [0, 3]);
      view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteByCut', cancelable: true }));
    }
    await start();
    const found = [];
    const inside = [...view.querySelectorAll('*')];
    for (const element of document.querySelectorAll('body *')) {
      const where = place(element);
      if (where === 'dialog') $('link').click();
      const undo = focus(element);
      if (document.activeElement === element) found.push([element, where]);
      undo();
      if (where === 'dialog') {
        await shut();
      } else document.activeElement.blur();
    }
    const kinds = new Set(), wrong = [], stays = $('view').textContent;
    for (const [original, where] of found) {
      await start();
      if (where === 'dialog') $('link').click();
      // Loading replaced the blocks. Find the same place in the new ones.
      const element = where === 'inside' ? view.querySelectorAll('*')[inside.indexOf(original)] : original;
      const undo = focus(element);
      const type = element.localName + (element.localName === 'input' ? ':' + element.type : '');
      const name = where + ' ' + type;
      const held = document.activeElement === element;
      cut.resolve();
      await turn();
      const deletes = where === 'editor' || where === 'around';
      const text = deletes ? stays.replace('bc', '') : stays;
      const call = deletes ? 'state_run(delete_selection) → OK' : 'state_copy → OK';
      if (!held || view.textContent !== text || $('call').textContent !== call || (!deletes && document.activeElement !== element)) {
        wrong.push([name, element.id, held, view.textContent, $('call').textContent, document.activeElement?.id]);
      }
      kinds.add(name);
      undo();
      if (where === 'dialog') {
        await shut();
      }
    }
    return { kinds: [...kinds].sort(), wrong, count: found.length };
  }, every);
  let result;
  equal(await heard(async () => { result = await visit(); }), [], 'no focus is announced');
  equal(result.wrong, [], 'focus on any control keeps the text');
  // The scrolling frame around the editor takes focus from a script only. It is no control.
  equal(result.kinds, ['around div', 'dialog button', 'dialog dialog', 'dialog input:text', 'editor div',
    'inside input:checkbox', 'outside a', 'outside button', 'outside div', 'outside input:checkbox', 'outside input:number',
    'outside input:text', 'outside ol', 'outside pre', 'outside select', 'outside summary', 'outside textarea'],
  'what can take the focus');
  atLeast(result.count, 80, 'focusable elements');
  checks += result.count;

  // The same by keyboard. Escape then Tab leaves the editor, Shift+Tab goes the other way.
  const tasks = documentOf(block('task', 'abcd', undefined, 't'), editable('p', 'end'));
  for (const [tab, target, flags = 0] of [
    ['load', '#view input[type=checkbox]'], ['load', '#keys'], ['load', '#load-title'], ['load', '#source'],
    ['load', '#format'], ['saved', '#json'], ['state', '#state'], ['calls', '#log'], ['policy', '#read-only'],
    ['save', '#document-id'], ['save', '#delay'], ['load', '#samples', shift], ['load', 'header a', shift],
  ]) {
    await evaluate(() => document.getElementById('load-title').click());
    await focusView();
    await loadSource(tasks);
    await evaluate(tab => document.getElementById(tab + '-title').click(), tab);
    await focusView();
    await select([0, 1], [0, 3]);
    await input('deleteByCut', null, tasks);
    const press = async (key, modifiers = 0) => {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await chrome.send('Input.dispatchKeyEvent', { type, key, code: key, modifiers, windowsVirtualKeyCode: keys[key] });
      }
    };
    const at = () => evaluate(q => document.activeElement === document.querySelector(q), target);
    await press('Escape');
    for (let i = 0; i < 24 && !await at(); i++) await press('Tab', flags);
    equal(await at(), true, 'keys reach ' + target);
    equal(await heard(() => evaluate(() => cut.resolve())), [], target);
    equal(await at(), true, target + ' keeps the focus');
    equal((await invariant(tasks, false, true)).call, 'state_copy → OK', target);
  }
  // The dialog links to an existing address only for a selected link.
  const linked = note([marked('guide', link)]);
  await loadSource(linked);
  await select([0, 0], [0, 5]);
  await input('deleteByCut', null, linked);
  await key('k', mod);
  const open = () => evaluate(() => document.activeElement.matches('#link-dialog a'));
  for (let i = 0; i < 6 && !await open(); i++) await key('Tab');
  equal(await open(), true, 'keys reach Open');
  await evaluate(() => cut.resolve());
  await settled();
  equal(await open(), true, 'Open keeps the focus');
  await invariant(linked, false, true);
  await tap('#cancel-link');
  // With Load open the repaint exports again. Calls lists the deletion before that export, newest first.
  await evaluate(() => document.getElementById('load-title').click());
  await focusView();
  await loadSource(note('abcd'));
  await select([0, 1], [0, 3]);
  await input('deleteByCut', null, note('abcd'));
  await evaluate(() => cut.resolve());
  await settled();
  equal(await evaluate(() => {
    document.getElementById('calls-title').click();
    return [...document.querySelectorAll('#log li')].slice(0, 2).map(item => item.textContent.split('(')[0]);
  }), ['state_export', 'state_run'], 'calls in the order they were made');
  await evaluate(() => document.getElementById('load-title').click());
  await focusView();
  equal((await invariant(note('ad'))).call, 'state_run(delete_selection) → OK');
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
  await richClipboard();
  const paste = 'a\r\nb\nc\rd\u2028e\u2029f';
  for (const kind of ['paragraph', 'code']) {
    await loadSource(doc(kind));
    const { saved } = await input('insertFromPaste', paste);
    equal(JSON.parse(saved).blocks.map(b => b.content), kind === 'code' ?
      [[{ text: 'a\nb\nc\nd\ne\nf' }]] : [...'abcdef'].map(text => [{ text }]));
  }
  await loadSource(empty);
  equal(await evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/html', '<strong>rich</strong>');
    data.setData('text/plain', 'other');
    const event = new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: data, cancelable: true });
    return !document.getElementById('view').dispatchEvent(event);
  }), true);
  await invariant(note([marked('rich', 'bold')]));
  // A host can send the event and its beforeinput in one task. Only the first may act.
  const twice = (type, inputType) => evaluate((type, inputType) => {
    const data = new DataTransfer();
    if (type === 'paste') data.setData('text/plain', 'x');
    const view = document.getElementById('view');
    view.dispatchEvent(new ClipboardEvent(type, { clipboardData: data, cancelable: true }));
    view.dispatchEvent(new InputEvent('beforeinput', { inputType, dataTransfer: data, cancelable: true }));
    return document.getElementById('call').textContent;
  }, type, inputType);
  await loadSource(note('ab'));
  await select([0, 2]);
  equal(await twice('paste', 'insertFromPaste'), 'state_paste → OK · Pasted plain text.');
  await invariant(note('abx'));
  await select([0, 0], [0, 1]);
  equal(await twice('cut', 'deleteByCut'), 'state_cut → OK', 'one cut');
  await invariant(note('bx'));
  await loadSource(note([...line, { kind: 'app.user', label: '@Zoë' }], 'word'));
  await select([1, 2], [0, 0]);
  equal(await heard(() => clipboardKey('cut')), [['refusal', 'HTML only. Flattened 1 unrecognized inline node.']]);
  await invariant(note('rd'));
  const previous = await readClipboard();
  equal(previous['text/plain'], 'a\nb@Zoë\nwo');
  await focusView();
  await select([0, 0]);
  await clipboardKey('cut');
  equal(await text('#call'), 'state_cut → COMMAND_NOTHING_TO_CHANGE');
  equal(await readClipboard(), previous);
  await focusView();
  await select([0, 0], [0, 1]);
  await evaluate(() => {
    window.refuseDelete = true;
    window.originalRow = document.querySelector('#view > *');
  });
  await clipboardKey('cut');
  equal(await evaluate(() => originalRow === document.querySelector('#view > *')), true, 'a refused cut preserves the view');
  await evaluate(() => { window.refuseDelete = false; });
  equal((await invariant(note('rd'))).call, 'state_cut → COMMAND_REFUSED');
  equal(await readClipboard(), previous);
  await focusView();
  await select([0, 0], [0, 1]);
  equal(await heard(async () => {
    await input('deleteByCut', null, note('rd'));
    await waitFor('#call', 'Cut blocked');
    await pause();
  }), [['refusal', 'Cut blocked. Allow clipboard access and try again.']]);
  await invariant(note('rd'));
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: ([item]) => new Promise((resolve, reject) => { window.cut = { item, resolve, reject }; }),
    } });
  });
  // A synthetic copy can lack the writable transfer that Chrome supplies on real keys.
  equal(await evaluate(() => {
    window.cut = null;
    const event = new ClipboardEvent('copy', { cancelable: true });
    document.getElementById('view').dispatchEvent(event);
    return [event.defaultPrevented, cut === null, document.getElementById('call').textContent];
  }), [true, true, 'state_copy → OK'], 'copy with no transfer never starts an asynchronous cut');
  const readWrite = () => evaluate(async () => Object.fromEntries(await Promise.all(
    cut.item.types.map(async type => [type, await (await cut.item.getType(type)).text()]))));
  await input('deleteByCut', null, note('rd'));
  const write = await readWrite();
  equal(write['text/plain'], 'r');
  equal(write['text/html'], '<p>r</p>');
  equal(JSON.parse(write['web ' + fragmentType]).document.blocks, [editable('p0', 'r')]);
  await evaluate(() => cut.resolve());
  await invariant(note('d'));
  await key('z', mod, note('rd'));
  await select([0, 0], [0, 1]);
  await evaluate(() => { window.supports = ClipboardItem.supports; ClipboardItem.supports = () => false; });
  await input('deleteByCut', null, note('rd'));
  equal(await readWrite(), { 'text/plain': 'r', 'text/html': '<p>r</p>' });
  await evaluate(() => { getSelection().collapseToEnd(); cut.resolve(); });
  await settled();
  await invariant(note('rd'));
  await select([0, 0], [0, 1]);
  await input('deleteByCut', null, note('rd'));
  await select([0, 1], [0, 2]);
  await evaluate(() => cut.resolve());
  await invariant(note('rd'));
  await input('deleteByCut', null, note('rd'));
  await loadSource(note('ab'));
  await select([0, 1], [0, 2]);
  await evaluate(() => cut.resolve());
  await invariant(note('ab'));
  // The write resolves while something else owns the selection.
  await input('deleteByCut', null, note('ab'));
  await chrome.send('Input.imeSetComposition', { text: 'k', selectionStart: 1, selectionEnd: 1 });
  equal(await heard(() => evaluate(() => cut.resolve())), []);
  equal((await invariant(note('ab'), true)).call, 'state_update_composition → OK', 'no cut during a composition');
  await chrome.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  // A refused composition counts too. In a read-only session the core would refuse the deletion as well,
  // so the forced refusal in a writable one shows that the page's note alone stops it. Chrome's own
  // input event would end the attempt, so send the start alone. An accepted start has changed neither
  // the document nor the range yet, so the open composition alone stops it.
  for (const [setting, status] of [['read-only', 'READ_ONLY'], ['refuseStart', 'COMPOSITION_REFUSED'],
    ['acceptStart', 'OK']]) {
    const set = on => evaluate((setting, on) => {
      if (setting === 'read-only') document.getElementById(setting).click();
      else window[setting] = on;
    }, setting, on);
    await loadSource(note('ab'));
    await focusView();
    await select([0, 1], [0, 2]);
    await input('deleteByCut', null, note('ab'));
    await set(true);
    await evaluate(() => document.getElementById('view').dispatchEvent(new CompositionEvent('compositionstart')));
    equal(await text('#call'), 'state_begin_composition → ' + status);
    await pause();
    equal(await heard(() => evaluate(() => cut.resolve())), []);
    equal((await invariant(note('ab'), status === 'OK')).call, 'state_begin_composition → ' + status,
      'no cut once a composition has started: ' + status);
    await evaluate(() => document.getElementById('view').dispatchEvent(new CompositionEvent('compositionend')));
    await set(false);
  }
  await loadSource(note('ab'));
  await select([0, 1], [0, 2]);
  await input('deleteByCut', null, note('ab'));
  await key('k', mod);
  // With its field blurred and the copied range selected again, the open dialog alone has to stop the deletion.
  equal(await evaluate(async () => {
    document.activeElement.blur();
    const run = document.querySelector('#view span').firstChild;
    getSelection().setBaseAndExtent(run, 1, run, 2);
    await new Promise(resolve => setTimeout(resolve));
    return [document.activeElement.localName, document.getElementById('link-dialog').open,
      getSelection().anchorNode === run, getSelection().anchorOffset, getSelection().focusOffset];
  }), ['body', true, true, 1, 2]);
  await evaluate(() => cut.resolve());
  await settled();
  await invariant(note('ab'), false, true);
  await tap('#cancel-link');
  await invariant(note('ab'));
  await input('deleteByCut', null, note('ab'));
  await insert('x', note('ax'));
  const edited = await evaluate(() => readState());
  equal(await heard(() => evaluate(() => cut.reject(new Error('denied')))),
    [['refusal', 'Cut blocked. Allow clipboard access and try again.']], 'a late refusal is said once');
  equal(await evaluate(() => readState()), edited);
  await invariant(note('ax'));
  // Compare each endpoint separately. A replacement with both endpoints moved
  // cannot distinguish one guard from the other.
  await loadSource(note('abcd'));
  for (const [a, b] of [[0, 3], [1, 4]]) {
    await select([0, 1], [0, 3]);
    await input('deleteByCut', null, note('abcd'));
    await select([0, a], [0, b]);
    await evaluate(() => cut.resolve());
    await invariant(note('abcd'));
  }
  // Delete only while the browser's selection is still the copied range and no other control has the
  // focus. Resolve in the task of the move, before selectionchange, and again after it.
  const copiedRange = { anchor: ['p0', 1], head: ['p0', 3] };
  const defer = async () => {
    await evaluate(() => document.getElementById('load-title').click());
    await focusView();
    await loadSource(note('abcd'));
    await select([0, 1], [0, 3]);
    await input('deleteByCut', null, note('abcd'));
  };
  const resolveAfter = (move, wait) => evaluate(`async wait => {
    (${move})();
    if (wait) await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    cut.resolve();
  }`, wait);
  for (const wait of [false, true]) {
    for (const [name, move] of [
      ['another field', () => document.getElementById('source').select()],
      ['a caret in another field', () => document.getElementById('html').focus()],
      // Chrome moves the range with the focus of a field while its window is focused. Report the two apart,
      // as another browser can. A button or a menu parts them in Chrome too.
      ['focus in another field with the range still in the editor', () =>
        Object.defineProperty(document, 'activeElement', { configurable: true, value: document.getElementById('html') })],
      ['focus on a button', () => document.getElementById('load').focus()],
      ['focus on a menu', () => document.getElementById('format').focus()],
      ['a number field', () => { document.getElementById('save-title').click(); document.getElementById('delay').focus(); }],
      ['text before the editor', () => getSelection().selectAllChildren(document.querySelector('h1'))],
      ['text after the editor', () => getSelection().selectAllChildren(document.getElementById('position'))],
      ['from the editor outward', () => select([0, 1], ['#position', 1])],
      ['from outside into the editor', () => select(['h1', 0], [0, 3])],
      ['no selection', () => getSelection().removeAllRanges()],
    ]) {
      await defer();
      if (wait) await resolveAfter(move, wait);
      else equal(await heard(() => resolveAfter(move, wait)), [], name);
      await evaluate(() => { delete document.activeElement; });
      const { anchor, head, call } = await invariant(note('abcd'), false, true);
      equal({ anchor, head, call }, { ...copiedRange, call: 'state_copy → OK' }, name);
    }
    // A permission prompt takes the window's focus and leaves the selection.
    for (const [name, move] of [
      ['untouched', () => {}],
      ['the window without focus', () => {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
        window.dispatchEvent(new Event('blur'));
      }],
      ['the editor without focus', () => document.getElementById('view').blur()],
      ['no active element', () => Object.defineProperty(document, 'activeElement', { configurable: true, value: null })],
      ['away and back', () => {
        const { anchorNode, focusNode } = getSelection();
        getSelection().removeAllRanges();
        getSelection().setBaseAndExtent(anchorNode, 1, focusNode, 3);
      }],
    ]) {
      await defer();
      await resolveAfter(move, wait);
      await evaluate(() => { delete document.hasFocus; delete document.activeElement; });
      equal((await invariant(note('ad'))).call, 'state_run(delete_selection) → OK', name);
    }
  }
  // The end of one run and the start of the next are one position. The browser can move between them.
  const runs = note([{ text: 'ab' }, marked('cd', 'bold')]);
  await loadSource(runs);
  await select([0, 2], [0, 4]);
  await input('deleteByCut', null, runs);
  equal(await evaluate(() => {
    const [first, second] = [...document.querySelectorAll('#view p > span')].map(run => run.firstChild);
    const before = getSelection().anchorNode === first;
    getSelection().setBaseAndExtent(second, 0, second, 2);
    cut.resolve();
    return before && getSelection().anchorNode === second;
  }), true);
  equal((await invariant(note('ab'))).call, 'state_run(delete_selection) → OK', 'an equal range at another boundary');
  await deferredFocus();
  // The page itself places the ends of a box and of a range past the preview.
  const beside = [{ id: 'd', kind: 'divider' }, editable('p', 'ab')];
  await loadSource(documentOf(...beside));
  await select(['#view', 0], ['#view', 1]);
  await input('deleteByCut', null, documentOf(...beside));
  await evaluate(() => cut.resolve());
  await invariant(documentOf(beside[1]));
  await loadSource(note('A'.repeat(300000)));
  await key('a', mod);
  equal((await text('#position')).endsWith('Outside preview'), true);
  await input('deleteByCut');
  await evaluate(() => cut.resolve());
  await invariant(empty);
  await defer();
  await tap('#saved-title');
  await focusView();
  await evaluate(() => { window.noRange = true; cut.resolve(); });
  await invariant(note('abcd'));
  equal(await evaluate(() => instances), 1, 'a vanished selection cancels without recovery');
  await select([0, 1]);
  await evaluate(() => { window.cut = null; });
  await input('deleteByCut', null, note('abcd'));
  await settled();
  equal(await evaluate(() => cut), null, 'a caret has no clip to write');
  equal(await text('#call'), 'state_copy → OK', 'no denial without a write');
  const opaque = note([{ text: 'X', marks: ['app.pin', { kind: 'link', attrs: { href: 'javascript:x' } }] }]);
  await loadSource(opaque);
  await select([0, 0], [0, 1]);
  await input('deleteByCut', null, opaque);
  equal(await text('#call'), 'state_copy → OK');
  const loss = 'Removed 1 unsafe link. HTML only. Removed 1 unrecognized mark.';
  equal(await heard(() => evaluate(() => cut.resolve())), [['refusal', loss]]);
  equal((await invariant(empty)).call, 'state_run(delete_selection) → OK · ' + loss);
  equal(await evaluate(() => lastCommand), codes.COMMAND_DELETE_SELECTION);
  await tap('#calls-title');
  const copied = await text('#log');
  equal(/state_copy\(fragment=\d+ bytes, html=\d+ bytes, text=1 bytes, unsafe_url=1, html\.unknown_mark=1\)/.test(copied),
    true, copied);
  equal(copied.includes('javascript:'), false);
  await tap('#saved-title');
  await focusView();
  await loadSource(opaque);
  await select([0, 0], [0, 1]);
  equal(await heard(() => clipboardKey('copy')), [['refusal', loss]]);
  await tap('#calls-title');
  equal((await text('#log')).includes('state_copy(fragment='), true);
  await tap('#saved-title');
  await focusView();
  // A refusal must bring the selection back into view even if no bytes changed.
  const tall = note(...Array(40).fill('A line'));
  await loadSource(tall);
  await select([0, 0], [0, 1]);
  const away = async () => equal(await evaluate(() => {
    const sheet = document.querySelector('.sheet');
    sheet.scrollTop = sheet.scrollHeight;
    return sheet.scrollTop > 100;
  }), true);
  await away();
  await input('insertFromPaste', '', tall);
  equal(await evaluate(() => document.querySelector('.sheet').scrollTop < 50), true, 'refused paste reveals the selection');
  await input('deleteByCut', null, tall);
  await away();
  await evaluate(() => { window.refuseDelete = true; cut.resolve(); });
  equal((await invariant(tall)).call, 'state_run(delete_selection) → COMMAND_REFUSED');
  equal(await evaluate(() => document.querySelector('.sheet').scrollTop < 50), true, 'refused delete reveals the selection');
  await evaluate(() => { window.refuseDelete = false; });
  await evaluate(() => { ClipboardItem.supports = supports; delete navigator.clipboard; });
  await loadSource(note('rd'));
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

async function interchange() {
  await tap('#load-title');
  await loadSource(note('A'.repeat(5000)));
  equal(await evaluate(() => {
    const box = document.getElementById('source');
    box.scrollTop = 80;
    const scrolled = box.scrollTop > 0;
    document.getElementById('load').click();
    return [scrolled, box.scrollTop];
  }), [true, 0], 'Replace scrolls the JSON box to its start');
  const source = note('aZb');
  await loadSource(source);
  await select([0, 1], [0, 2]);
  await tap('#load-title');
  await tabThrough(['load', 'host', 'source', 'open-html', 'paste-html', 'html', 'format', 'copy-export', 'export']);
  equal(await evaluate(() => document.getElementById('export').readOnly), true);
  equal(await value('#export'), '<p>aZb</p>');
  const typed = '{ my notes';
  await field('#source', typed);
  await field('#html', '<b>X</b><img>');
  const pasted = note([{ text: 'a' }, marked('X', 'bold'), { text: 'b' }]);
  for (let i = 0; i < 2; i++) {
    equal(await heard(() => tap('#paste-html')), [['refusal', 'Pasted HTML. Skipped 1 embedded object.']]);
    equal(await value('#export'), '<p>a<strong>X</strong>b</p>');
    equal(await value('#source'), typed, 'Paste at the selection leaves the JSON box alone');
    await invariant(pasted);
    if (!i) await key('z', mod, source);
  }
  await tap('#calls-title');
  const log = await text('#log');
  equal(log.includes('state_paste(mask=2, flavour=HTML, html=13 bytes, embed=1)'), true, log);
  equal(log.includes('<b>'), false);
  const before = await evaluate(() => readState());
  equal(await evaluate(() => [...document.querySelectorAll('#samples optgroup[label="HTML"] option')].map(o => o.text)),
    ['Travel page', 'Packing tasks', 'Right-to-left paragraph']);
  for (const sample of htmlSamples) {
    await evaluate(name => {
      const menu = document.getElementById('samples');
      menu.value = [...menu.options].find(option => option.text === name).value;
      menu.dispatchEvent(new Event('change'));
    }, sample.name);
    equal(await value('#html'), sample.html);
    equal(await value('#source'), typed, 'an HTML sample leaves the JSON box alone');
    equal(await active(), 'html');
    equal(await visible('#loader'), true);
    await invariant(pasted, false, true);
  }
  equal(await evaluate(() => readState()), before);
  await tap('#open-html');
  await invariant(documentOf(editable('f1', 'صباح الخير يا مونتريال!', { dir: 'rtl', lang: 'ar' })));
  equal(await value('#export'), htmlSamples[2].html);
  equal(await text('#call'), 'state_import_html → OK · Opened HTML.');
  equal(await active(), 'view');
  equal(await value('#source'), typed, 'Open as document leaves the JSON box alone');
  // Observe the delayed refusal before measuring the next import's announcement.
  equal(await heard(() => tap('#load')), [['refusal', 'state_replace(10 bytes) → DECODE_MALFORMED_JSON']]);
  equal(await problemLines(), ['DECODE_MALFORMED_JSON at byte 2. The current document is unchanged. !', '']);
  const priorBase = await text('#base');
  await field('#html', htmlSamples[0].html);
  const losses = 'Opened HTML. Skipped 1 script or style. Skipped 1 embedded object. Flattened 1 table. Removed 1 unsafe link.';
  equal(await heard(() => tap('#open-html')), [['refusal', losses]]);
  equal(await text('#call'), 'state_import_html → OK · ' + losses);
  equal(await text('#call span.report'), losses);
  const opened = documentOf(block('heading', 'Train to Kyoto', { level: 2 }, 'f1'), editable('f2', 'Timetable'),
    editable('f3', 'Osaka'), editable('f4', '08:30'));
  equal((await invariant(opened)).head, ['f1', 0]);
  equal(await value('#source'), typed);
  equal(await problemLines(), ['', ''], 'the refused Replace no longer speaks of this document');
  equal(await states(), [false, false]);
  equal(await text('#save-status'), 'CONFIRMED');
  equal(await text('#revision'), 'Revision 0 · none');
  const base = await text('#base');
  equal(base === priorBase, false);
  equal((await text('#server')).endsWith('revision ' + base), true);
  const exported = '<h2>Train to Kyoto</h2><p>Timetable</p><p>Osaka</p><p>08:30</p>';
  equal(await value('#export'), exported);
  await tap('#calls-title');
  const cleared = await text('#log');
  equal(cleared.includes('state_paste'), false);
  equal(cleared.includes('state_import_html(html=' + Buffer.byteLength(htmlSamples[0].html) +
    ' bytes, script=1, embed=1, table=1, unsafe_url=1)'), true, cleared);
  equal(/Kyoto|javascript:|showMap|<p>/.test(cleared), false);
  await tap('#load-title');
  const format = name => evaluate(name => {
    const field = document.getElementById('format');
    field.value = name;
    field.dispatchEvent(new Event('change'));
  }, name);
  const state = await evaluate(() => readState());
  await format('text');
  const plain = 'Train to Kyoto\nTimetable\nOsaka\n08:30';
  equal(await value('#export'), plain);
  equal(await evaluate(async () => {
    let output;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { output = text; } } });
    await document.getElementById('copy-export').onclick();
    delete navigator.clipboard;
    return output;
  }), plain);
  equal(await text('#export-copied'), 'Copied');
  await format('html');
  equal(await value('#export'), exported);
  equal(await text('#export-copied'), '');
  equal(await evaluate(() => readState()), state);
  await invariant(opened, false, true);
  // A write for an old export cannot label the current one.
  for (const [reject, change] of [[true, false], [true, true], [false, true]]) {
    await format('text');
    equal(await evaluate(async (reject, change) => {
      const $ = id => document.getElementById(id);
      let finish;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: () => new Promise((ok, fail) => { finish = reject ? fail : ok; }),
      } });
      try {
        const pending = $('copy-export').onclick();
        if (change) {
          $('format').value = 'html';
          $('format').dispatchEvent(new Event('change'));
        }
        finish();
        await pending;
        return $('export-copied').textContent;
      } finally {
        delete navigator.clipboard;
      }
    }, reject, change), change ? '' : 'Copy blocked. Select the export and copy manually.');
  }
  await tap('#calls-title');
  equal((await text('#log')).includes('state_export(flavour=plain text, text=' + Buffer.byteLength(plain) + ' bytes)'), true);
  await tap('#load-title');
  await field('#html', '<div>'.repeat(257));
  const error = 'HTML is nested too deeply.';
  equal(await heard(() => tap('#open-html')), [['refusal', 'state_import_html → HTML_TOO_DEEP · ' + error]]);
  equal(await text('#html-problem'), error + ' The current document is unchanged.');
  equal(await active(), 'html');
  equal(await evaluate(() => readState()), state);
  await invariant(opened, false, true);
  // Refusals normally unreachable from a UTF-8 text field or a valid format.
  for (const [status, message] of [[codes.HTML_NOT_UTF8, 'HTML is not valid UTF-8.'],
    [codes.INVALID_HANDLE, 'Could not open HTML.']]) {
    await evaluate(status => { window.importFailure = status; }, status);
    await tap('#open-html');
    equal(await text('#html-problem'), message + ' The current document is unchanged.');
    equal(await evaluate(() => document.getElementById('html').ariaInvalid), 'true');
    equal([await value('#source'), await value('#html')], [typed, '<div>'.repeat(257)]);
  }
  await evaluate(() => { delete window.importFailure; });
  await evaluate(() => { window.exportFailure = true; });
  await format('text');
  equal(await text('#call'), 'state_export → INVALID_FLAVOUR');
  equal([await value('#export'), await text('#export-report')], ['', '']);
  equal(await evaluate(() => document.getElementById('copy-export').disabled), true);
  await evaluate(() => { delete window.exportFailure; });
  await format('html');
  equal(await value('#export'), exported);
  equal(await evaluate(() => document.getElementById('copy-export').disabled), false);
  for (const [action, line] of [['open-html', 'state_import_html → HTML_TOO_LARGE · HTML is too large to open.'],
    ['paste-html', 'state_paste → PASTE_TOO_LARGE · Too large to paste.']]) {
    equal(await heard(() => evaluate((action, size) => {
      const html = document.getElementById('html');
      html.value = 'x'.repeat(size);
      document.getElementById(action).click();
      html.value = '';
    }, action, LIMIT + 1)), [['refusal', line]]);
    equal(await text('#call'), line);
    await invariant(opened, false, true);
  }
  await field('#html', htmlSamples[1].html);
  equal(await text('#html-problem'), '');
  await tap('#open-html');
  equal(await evaluate(() => [...document.querySelectorAll('#view input')].map(el => el.checked)), [true, false]);
  equal(await evaluate(() => [...document.querySelectorAll('#view [data-block]')].map(el => el.textContent)),
    ['Pack a bag', 'Find the tickets']);

  for (const [target, source, line] of [
    [note('a'), '<details>b</details>', 'Flattened 1 unsupported element.'],
    [doc('code', 'a'), '<p>b</p><p>c</p>', 'Flattened 2 blocks for code.'],
  ]) {
    await loadSource(target);
    await field('#html', source);
    equal(await heard(() => tap('#paste-html')), [['refusal', 'Pasted HTML. ' + line]]);
    equal(await text('#call'), 'state_paste → OK · Pasted HTML. ' + line);
  }
  const draft = '<b>my draft</b>';
  await field('#html', draft);
  await field('#source', note('abc'));
  for (const id of ['load', 'host']) {
    await tap('#' + id);
    equal(await value('#html'), draft, id + ' leaves the HTML box alone');
    await field('#source', note('abcd'));
  }
  await pickSample('Plain text');
  equal(await value('#html'), draft, 'a document sample leaves the HTML box alone');

  await loadSource(empty);
  await format('text');
  equal(await value('#export'), '');
  // Empty text is a valid export. A failed refresh has no export, even though its field looks the same.
  equal(await evaluate(async () => {
    const $ = id => document.getElementById(id);
    let finish;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: () => new Promise(ok => { finish = ok; }),
    } });
    try {
      const writing = $('copy-export').onclick();
      window.exportFailure = true;
      $('format').dispatchEvent(new Event('change'));
      finish();
      await writing;
      return $('export-copied').textContent;
    } finally {
      delete window.exportFailure;
      delete navigator.clipboard;
    }
  }), '', 'a failed export cannot be marked as copied');
  await loadSource(note('\ufeffstart'));
  await format('text');
  equal(await value('#export'), '\ufeffstart');
  await format('html');
  await tap('#saved-title');
  const opaque = documentOf(editable('p', [marked('A', 'app.pin'), { kind: 'app.user', label: 'Zoë' }]),
    { id: 'card', kind: 'app.card', label: 'Map' });
  await loadSource(opaque);
  const report = 'Removed 1 unrecognized mark. Flattened 1 unrecognized inline node. Flattened 1 unrecognized block.';
  equal(await heard(() => tap('#load-title')), [['refusal', 'Exported HTML. ' + report]]);
  equal(await value('#export'), '<p>AZoë</p><p>Map</p>');
  equal(await text('#export-report'), report);
  equal(await heard(() => tap('#load-title')), [], 'the same export is not announced twice');
  await fitsPanel();
  equal(await heard(() => format('text')), [], 'no announcement for an empty export report');
  equal(await text('#export-report'), '');
  equal(await value('#export'), 'AZoë\nMap');
  await invariant(opaque, false, true);
  equal(await heard(() => format('html')), [['refusal', 'Exported HTML. ' + report]]);
  await loadSource(note('A'));
  equal(await heard(() => loadSource(opaque)), [], 'automatic refresh keeps writer losses silent');
  await tap('#saved-title');
  // A refused load shows Load, refreshing a previously hidden export with different losses.
  const markedOnly = note([marked('A', 'app.pin')]);
  await loadSource(markedOnly);
  equal(await heard(() => loadSource('?')), [['refusal', 'state_replace(1 bytes) → DECODE_MALFORMED_JSON']]);
  equal(await text('#export-report'), 'Removed 1 unrecognized mark.');
  await invariant(markedOnly, false, true);
  await tap('#saved-title');
  await focusView();
}

// A refusal says that the current document is unchanged. That stands until the document is another one.
async function loadTab() {
  const text = '<p>b</p>';
  await loadSource(note('a'));
  await tap('#load-title');
  equal(await evaluate(() => ['problem', 'html-problem'].map(id =>
    document.getElementById(id).closest('[role=status], [role=alert], [aria-live]'))), [null, null]);
  const act = (id, field, value) => evaluate((id, field, value) => {
    if (field) document.getElementById(field).value = value;
    document.getElementById(id).click();
  }, id, field, value);
  const sample = name => evaluate(name => {
    const menu = document.getElementById('samples');
    menu.value = [...menu.options].find(option => option.text === name).value;
    menu.dispatchEvent(new Event('change'));
  }, name);
  for (const [name, action, left = ['', '']] of [
    ['Replace', () => act('load', 'source', note('a'))],
    ['Update as host', () => act('host', 'source', note('ab'))],
    ['Update as host, unchanged', () => act('host', 'source', note('ab')), ['', htmlProblem]],
    ['Open as document', () => act('open-html', 'html', text)],
    ['Paste at the selection', () => act('paste-html', 'html', text)],
    ['typing', () => chrome.send('Input.insertText', { text: 'c' })],
    ['an HTML sample', () => sample(htmlSamples[0].name), [jsonProblem, '']],
    ['a document sample', () => sample('Plain text')],
  ]) {
    await refuseBoth();
    if (name === 'typing') await focusView();
    equal(await heard(action), [], name + ' announces nothing');
    equal(await problemLines(), left, name);
  }

  // Toggling a pending mark repaints without committing new bytes.
  await focusView();
  await loadSource(note('unchanged'));
  await refuseBoth();
  await focusView();
  await key('b', mod, note('unchanged'));
  equal(await problemLines(), [jsonProblem, htmlProblem], 'a repaint alone preserves both refusals');

  // The server has to know the imported document, not the one before it.
  const long = '{ "note": ' + '\n'.repeat(60);
  await evaluate(long => {
    const source = document.getElementById('source');
    source.value = long;
    source.scrollTop = 200;
  }, long);
  equal(await evaluate(() => document.getElementById('source').scrollTop), 200);
  await act('open-html', 'html', text);
  equal(await evaluate(() => document.getElementById('source').scrollTop), 200, 'Open as document keeps the scroll position');
  equal(await value('#source'), long);
  await tap('#save-title');
  await tap('#another');
  await field('#delay', '0');
  await focusView();
  await key('End', ctrl);
  await insert('c', documentOf(editable('f1', 'bc')));
  await tap('#save-now');
  await waitFor('#save-status', 'CONFLICTED');
  await refuseBoth();
  await tap('#reload');
  await invariant(documentOf(editable('f1', 'b'), editable('server-1', 'Edited elsewhere.')), false, true);
  equal(await problemLines(), ['', ''], 'Reload the server’s version');
  await field('#delay', '800');
  await tap('#saved-title');
  await focusView();
}

async function keyWhileComposing() {
  for (const type of ['copy', 'cut', 'paste']) await clipboardKey(type);
  equal(await evaluate(() => {
    const view = document.getElementById('view');
    const original = view.firstChild;
    const allowed = view.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    document.getElementById('bold').click();
    view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'no', cancelable: true }));
    return [allowed, original === view.firstChild, document.getElementById('call').textContent];
  }), [true, true, 'state_update_composition → OK']);
}

async function hostDuringComposition() {
  await loadSource(note('abc'));
  await focusView();
  await select([0, 2]);
  // Keep focus in the view. A real click in Load would first end the IME session.
  await evaluate(() => {
    document.getElementById('state-title').click();
    document.getElementById('view').dispatchEvent(new CompositionEvent('compositionstart'));
  });
  const composing = () => evaluate(() => [...document.querySelectorAll('#state dt')]
    .find(e => e.textContent === 'Composing').nextElementSibling.textContent);
  const update = source => evaluate(data => {
    document.getElementById('source').value = data;
    document.getElementById('host').click();
  }, source);
  await update(note('abcd'));
  equal(await evaluate(() => readState().composing), true);
  equal(await composing(), 'true');
  await evaluate(() => document.getElementById('view')
    .dispatchEvent(new CompositionEvent('compositionupdate', { data: 'x' })));
  equal(await text('#call'), 'state_update_composition → OK');
  await update(note('a'));
  equal(await evaluate(() => readState().composing), false);
  equal(await composing(), 'false', 'the host update removed the composition place');
  await select([0, 1]);
  await insert('b', note('ab'));
  await evaluate(() => document.getElementById('saved-title').click());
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
  await evaluate(() => document.getElementById('saved-title').click());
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
      if (type === 'compositionupdate') {
        // Even after a refused start, provisional input must not become a command.
        view.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', cancelable: true }));
      }
    }
  });
  equal((await invariant(documentOf())).call, 'state_begin_composition → COMPOSITION_NO_SELECTION');
  // Without an explicit end either, no refused start may keep the editor composing.
  await focusView();
  await chrome.send('Input.imeSetComposition', { text: '漢', selectionStart: 1, selectionEnd: 1 });
  equal(await text('#view'), '');
  equal((await insert('q', documentOf())).call, 'state_run(insert_text, "q") → COMMAND_NO_SELECTION');

  // A host update repaints the view, so Chrome starts again while the core still composes.
  await loadSource(note('abc'));
  await focusView();
  await ime('漢', note('abc'));
  await evaluate(data => {
    document.getElementById('source').value = data;
    document.getElementById('host').click();
  }, note('abcd'));
  await ime('漢字', note('abcd'));
  await insert('漢字', note('漢字abcd'));
  equal(await text('#call'), 'state_commit_composition → OK');
  await insert('q', note('漢字qabcd'));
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
  equal(await evaluate(() => document.querySelector('#view input[type=checkbox]').checked), false);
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
    equal(await evaluate(() => [...document.querySelectorAll('#view > [data-block]')].map(e =>
      [e.querySelector('input') ? e.querySelector('input').checked : getComputedStyle(e, '::after').content, getComputedStyle(e).getPropertyValue('--indent')])),
    [['"1."', '0'], ['"•"', '1'], [true, '2'], [false, '2'], ['"•"', '1'], ['"2."', '0']]);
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
    equal(await text('#problem'), status + ' at byte ' + [117, 195, 149, 146, 318][i] + '. The current document is unchanged.');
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
    await loadSource(JSON.stringify({ format: 'bloodyrichtext', version: 1, blocks: [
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
    equal(await text('#call'), `state_replace(64 bytes) → ${status}`);
    equal(await text('#problem'), `${status} at byte 45. The current document is unchanged.`);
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
  await tap('#policy-title');
  await changeFeature('Heading', 'Enabled');
  await changeFeature('Task list', 'Shown');
  await tap('#saved-title');
  await focusView();
  await evaluate(() => { window.trap = true; });
  await insert('lost');
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance. Selection and undo history lost.');
  equal(await text('#json'), saved);
  equal(await evaluate(() => readState().policy), [codes.FEATURE_HEADING, codes.FEATURE_TASK_LIST]);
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
  // The deferred deletion can trap too, and its write can finish after the page has given up.
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: () => new Promise(resolve => { window.cut = { resolve }; }),
    } });
  });
  const uncut = await text('#json');
  await evaluate(() => selected([0, 0], [0, 3]));
  await input('deleteByCut');
  await evaluate(() => { window.fault = WebAssembly.RuntimeError; cut.resolve(); });
  await settled();
  await evaluate(() => { window.fault = undefined; });
  equal(await text('#call'), 'WebAssembly trapped. Restored the last saved document in a new instance. Selection and undo history lost.');
  equal(await text('#json'), uncut);
  await clean(5);
  await evaluate(() => selected([0, 0], [0, 3]));
  await input('deleteByCut');

  await evaluate(() => { window.trap = window.broken = true; });
  await chrome.send('Input.insertText', { text: 'lost' });
  equal(await evaluate(() => {
    const { role, className, hidden, firstElementChild } = document.getElementById('startup');
    return [role, className, hidden, firstElementChild.textContent];
  }), ['alert', 'error', false, 'WebAssembly trapped. Recovery failed. Copy the saved JSON before retrying.']);
  equal(await evaluate(() => [document.getElementById('toolbar').inert, document.getElementById('load').disabled,
    document.getElementById('samples').disabled, document.getElementById('copy').disabled]), [true, true, true, false],
  'only copying is left');
  equal(await evaluate(() => ['open-html', 'paste-html', 'format', 'copy-export'].map(id => document.getElementById(id).disabled)),
    [true, true, true, true], 'interchange controls after failed recovery');
  await evaluate(() => { window.offsets = []; return selected([0, 1]); });
  equal(await evaluate(() => window.offsets), [], 'no reads from a discarded instance');
  await evaluate(() => document.getElementById('view').dispatchEvent(new KeyboardEvent('keydown', { key: 'x' })));
  await evaluate(() => cut.resolve());
  await settled();
  await clean(6);
}

// The targets are 300 ms and 1 s. The ceilings and the better of two runs allow for a busy machine.
async function largeInputs() {
  const measure = size => evaluate(async size => {
    const close = '"}]}]}';
    const open = '{"format":"bloodyrichtext","version":1,"blocks":[{"id":"a","kind":"paragraph","content":[{"text":"';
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
  equal(await text('#call'), 'state_replace(16,777,216 bytes) → OK');
  equal([refused < 800, valid < 2000], [true, true], `load times ${refused} ms and ${valid} ms`);

  await evaluate(() => document.getElementById('another').click());
  await evaluate(() => document.getElementById('reload').click());
  equal(await text('#call'), 'state_replace(128 bytes) → OK', 'the server holds a version the core can load');
  equal(await text('#view'), 'Edited elsewhere.');
  await load(LIMIT);

  await evaluate(() => { window.shown = document.querySelector('#view > p'); });
  equal((await insert('x')).call, 'state_run(insert_text, "x") → COMMAND_REFUSED');
  await select([0, 0], [0, 3]);
  equal((await button('bold')).call, 'state_run(toggle_mark, bold) → COMMAND_REFUSED');
  equal(await evaluate(() => shown === document.querySelector('#view > p')), true, 'refusal preserves the view');

  await evaluate(() => document.getElementById('saved-title').click());
  const { view, json, copied, last } = await evaluate(async () => {
    const element = id => document.getElementById(id);
    // Keeps the check away from the real clipboard.
    let copied;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied = text; } } });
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
  await chrome.send('Runtime.addBinding', { name: 'usedStorage' });
  await chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument})(${JSON.stringify(codes)})` });
  await width(1280);
  await startup();
  await navigate('');
  await started();
  for (const pixels of [360, 1280]) {
    await width(pixels);
    equal(await evaluate(() => [
      document.querySelector('#inspector, #samples, .strip') === null,
      document.activeElement !== document.getElementById('view'),
      Math.abs(document.getElementById('undo').getBoundingClientRect().left + 10 -
        document.querySelector('#view p').getBoundingClientRect().left) < 4,
      document.querySelector('.features').getBoundingClientRect().top >= document.querySelector('.editor').getBoundingClientRect().bottom,
      document.documentElement.scrollWidth <= innerWidth,
    ]), [true, true, true, true, true], 'public editor at ' + pixels);
  }
  await evaluate(() => {
    const view = document.getElementById('view');
    view.focus();
    getSelection().selectAllChildren(view.firstElementChild);
  });
  await settled();
  await tap('#bold');
  equal(await text('#view .bold'), 'Postcard from Kyoto', 'format the live demo');
  equal(await value('#output-format'), 'json', 'default output format');
  equal(JSON.parse(await text('#output')).blocks[0].content[0].marks, ['bold'], 'JSON follows edits');
  equal(await evaluate(() => {
    const output = document.getElementById('output');
    return output.clientHeight >= 14 * parseFloat(getComputedStyle(output).lineHeight) - 1;
  }), true, 'room for a larger output preview');
  await evaluate(() => {
    const format = document.getElementById('output-format');
    format.value = 'html';
    format.dispatchEvent(new Event('change'));
  });
  const heading = '<h1><strong>Postcard from Kyoto</strong></h1>';
  equal((await text('#output')).startsWith(heading), true, 'HTML follows edits');
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { window.copiedSource = text; },
    } });
    // Inspect the file in memory without writing to the developer's Downloads folder.
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = file => {
      window.fileText = file.text();
      return create(file);
    };
    HTMLAnchorElement.prototype.click = function () { window.filename = this.download; };
  });
  await tap('#copy-output');
  equal(await evaluate(() => copiedSource.startsWith('<h1><strong>')), true, 'copy HTML');
  await evaluate(() => {
    const format = document.getElementById('output-format');
    format.value = 'json';
    format.dispatchEvent(new Event('change'));
  });
  equal(JSON.parse(await text('#output')).blocks[0].content[0].marks, ['bold'], 'switch back to JSON');
  await tap('#toggle-output');
  equal(await evaluate(() => document.getElementById('output').hidden), true, 'collapse output');
  await tap('#download-html');
  equal(await evaluate(async () => [filename, (await fileText).endsWith(copiedSource)]),
    ['document.html', true], 'download uses HTML even with JSON selected and output closed');
  await evaluate(() => {
    const view = document.getElementById('view');
    view.focus();
    getSelection().selectAllChildren(view);
  });
  await settled();
  await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await settled();
  equal(await evaluate(() => {
    const line = document.querySelector('#view p');
    return [line.textContent, getComputedStyle(line, '::after').content];
  }), ['', 'none'], 'empty line shows no paragraph symbol');
  await clean();
  await navigate();
  await started();
  const mac = await evaluate(() => navigator.platform.startsWith('Mac'));
  mod = mac ? 4 : ctrl;
  word = mac ? 1 : ctrl;
  const fetched = requests.length;
  atLeast(fetched, 1, 'observed the playground requests');
  await drafts();
  await readOnlySession();
  await navigate();
  await started();
  const beforeSaving = requests.length;
  await saving();
  equal(requests.slice(beforeSaving), [], 'the simulated host sends no requests');
  // Synthetic pagehide events cannot carry a trusted event's disposal flag.
  // Exercise the registered handlers at the end of this page's lifetime.
  equal(await evaluate(() => {
    const leave = persisted => {
      for (const listener of onHide) listener({ isTrusted: true, persisted });
      return live;
    };
    return [leave(true), leave(false), leave(false)];
  }), [1, 0, 0], 'cached, unloaded, already disposed');
  await navigate();
  await started();
  await announcements();
  await navigate();
  await started();
  const timing = await scenarios();
  await evaluate(() => document.getElementById('saved-title').click());
  await layout();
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
  equal(requests.filter(url => !url.startsWith(page)), [], 'only playground assets requested');
  await policy();
  equal(storage, [], 'only the session draft key is used');
  return timing + ', ' + times;
}

let timeout;
const expired = new Promise((_, reject) => {
  timeout = setTimeout(() => reject(new Error('no result within 180 s')), 180000);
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
