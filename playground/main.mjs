import { createBridge, statusName } from './bridge.mjs';
import codes from './status.mjs';
import { showFailure } from './boot.mjs';
import { cut, toIndex } from './offsets.mjs';
import { count, excerpt, marks, preview, renderDocument, renderJSON, viewModel, viewNotice } from './render.mjs';
import { listen, visualMove } from './input.mjs';
import { mapping, display, first, same, clipboardText } from './selection.mjs';
import { samples, invalid } from './samples.mjs';

const $ = id => document.getElementById(id);
const view = $('view');
const source = $('source');
const menu = $('samples');
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const markCode = mark => codes['MARK_' + mark.toUpperCase()];
const pressed = new Map([
  [codes.COVERAGE_ACTIVE, 'true'],
  [codes.COVERAGE_MIXED, 'mixed'],
  [codes.COVERAGE_INACTIVE, 'false'],
]);
const selection = display(view, $('caret'), $('position'));

const response = await fetch('./bloodyrichtext.wasm');
if (!response.ok) throw new Error('Could not fetch Wasm');
const module = await WebAssembly.compile(await response.arrayBuffer());
let bridge = createBridge(module);
let handle, saved, blocks, json, map;
let composition;

function report(text, status) {
  const call = $('call');
  call.classList.toggle('error', status !== codes.OK);
  call.textContent = text;
  if (status === undefined) return;
  call.append(' → ');
  const result = document.createElement(status === codes.OK ? 'strong' : 'span');
  result.textContent = statusName(status);
  call.append(result);
}

function current() {
  const result = bridge.selection(handle);
  if (result.status === codes.NO_SELECTION) return null;
  if (result.status !== codes.OK) throw new Error(statusName(result.status));
  return result.value;
}

function toolbar() {
  for (const mark of marks) {
    const coverage = bridge.coverage(handle, markCode(mark)).value;
    $(mark).setAttribute('aria-pressed', pressed.get(coverage));
  }
  const history = bridge.history(handle).value;
  $('undo').disabled = !history.undo;
  $('redo').disabled = !history.redo;
}

// Selection-only changes reuse the existing nodes, including during a drag.
function sync(scroll = true) {
  selection.show(map, current(), scroll);
  toolbar();
}

function paint() {
  const head = current()?.head;
  const shown = excerpt(blocks, head && map.host(head));
  renderDocument(view, shown.blocks);
  $('view-notice').textContent = viewNotice(blocks.length, shown);
}

function refresh(initial = false) {
  const result = bridge.save(handle);
  if (result.status !== codes.OK) throw new Error(statusName(result.status));
  const text = decoder.decode(result.data);
  blocks = viewModel(text);
  map = mapping(view, blocks, bridge, handle);
  if (initial && blocks.length) bridge.select(handle, first(blocks[0]));
  paint();
  json = preview(text);
  renderJSON($('json'), json.text);
  $('json-notice').textContent = json.complete ? ''
    : `Preview cut after ${count(encoder.encode(json.text).length)} bytes. Copy JSON copies the complete saved document.`;
  $('size').textContent = `${count(result.data.length)} of 16,777,216 bytes`;
  $('copied').textContent = '';
  saved = result.data;
  sync(!initial);
}

// No call, including disposal, is safe on a trapped instance (ADR-022).
function run(action) {
  // A selection event can still arrive after recovery has failed.
  if (handle === undefined) return;
  try {
    action();
  } catch (error) {
    handle = undefined;
    const reason = error instanceof WebAssembly.RuntimeError ? 'WebAssembly trapped.' : 'The operation failed.';
    try {
      bridge = createBridge(module);
      const restored = bridge.load(saved);
      if (restored.status !== codes.OK) throw new Error('Reload failed');
      handle = restored.handle;
      composition = undefined;
      refresh();
      report(reason + ' Restored the last saved document in a new instance. Selection and undo history lost.');
    } catch {
      handle = undefined;
      $('toolbar').inert = view.inert = true;
      $('load').disabled = menu.disabled = true;
      showFailure(reason + ' Recovery failed. Copy the saved JSON before retrying.');
    }
  }
}

function clearError() {
  source.removeAttribute('aria-invalid');
  $('problem').textContent = '';
}

function showOffset(offset) {
  source.setAttribute('aria-invalid', 'true');
  const text = source.value;
  // A size error can point inside a scalar, where the core refuses to map an offset.
  const index = toIndex(text, offset);
  if (index === null) return;
  // A text area scrolls to a caret, not to a selected range: Chrome when it gains focus,
  // Firefox when the caret is set while it has focus.
  source.blur();
  source.setSelectionRange(index, index);
  source.focus();
  source.setSelectionRange(index, index);
  source.setSelectionRange(index, index + (text.codePointAt(index) > 0xffff ? 2 : 1));
}

function load() {
  clearError();
  const data = encoder.encode(source.value);
  const { status, offset, handle: next } = bridge.load(data);
  report(`state_new(${count(data.length)} bytes)`, status);
  if (status !== codes.OK) {
    const at = offset === undefined ? '' : ` at byte ${offset}`;
    $('problem').textContent = `${statusName(status)}${at}. The current document is unchanged.`;
    if (offset !== undefined) showOffset(offset);
    return;
  }
  if (handle !== undefined) bridge.free(handle);
  handle = next;
  composition = undefined;
  const previous = document.activeElement;
  const focus = [$('load'), menu, document.body, source].includes(previous);
  refresh(true);
  if (!focus) previous.focus({ preventScroll: true });
  view.parentElement.scrollTop = 0;
  $('json').scrollTop = 0;
  source.scrollTop = 0;
  if (focus) {
    view.focus({ preventScroll: true });
    view.closest('section').scrollIntoView({ block: 'nearest' });
  }
}

function select({ anchor, head }) {
  const status = bridge.select(handle, anchor, head);
  report('state_select', status);
  sync(false);
}

function capture(extend = false) {
  if (composition || selection.matches()) return;
  const range = map.capture(getSelection());
  if (range) {
    if (extend) range.anchor = current()?.anchor ?? range.anchor;
    select(range);
  }
}

function move(unit, way, extend) {
  const { status } = bridge.move(handle, codes['MOTION_' + unit.toUpperCase()],
    codes['WAY_' + way.toUpperCase()], Number(extend));
  report(`state_move(${unit}, ${way}, ${extend})`, status);
}

function command(action, text) {
  const mark = marks.includes(action);
  const name = mark ? 'toggle_mark' : action;
  const param = mark ? markCode(action) : 0;
  const status = bridge.run(handle, codes['COMMAND_' + name.toUpperCase()], param, encoder.encode(text));
  const argument = mark ? ', ' + action : text ? ', ' + JSON.stringify(cut(text, 80)) + (text.length > 80 ? '…' : '') : '';
  report(`state_run(${name}${argument})`, status);
  if (status === codes.OK) refresh();
  else sync();
}

function act(action, text = '', extend = false, clipboard) {
  const [op, unit, way] = action.split(' ');
  if (op === 'visual') {
    if (!view.classList.contains('clipped') && getSelection().rangeCount) visualMove(view, unit, way, extend);
    capture(extend);
    return sync();
  }
  if (op === 'move') {
    move(unit, way, extend);
    return sync();
  }
  if (op === 'select_all') {
    report('state_select_all', bridge.selectAll(handle).status);
    return sync();
  }
  if (op === 'undo' || op === 'redo') {
    const { status } = bridge[op](handle);
    report('state_' + op, status);
    return refresh();
  }
  if (op === 'word' || op === 'line') {
    let range = current();
    if (range && same(range.anchor, range.head)) {
      move(op, unit, true);
      range = current();
      if (same(range.anchor, range.head)) return sync();
    }
    return command('delete_selection', '');
  }
  if (op === 'cut') {
    const range = current();
    if (!range || same(range.anchor, range.head)) return;
    const plain = clipboardText(blocks, map, range);
    if (clipboard) clipboard.setData('text/plain', plain);
    else {
      const before = saved;
      Promise.resolve().then(() => navigator.clipboard.writeText(plain)).then(() => run(() => {
        const next = current();
        if (before === saved && next && same(next.anchor, range.anchor) && same(next.head, range.head)) {
          command('delete_selection', '');
        }
      }), () => report('Cut blocked. Allow clipboard access and try again.'));
      return;
    }
    return command('delete_selection', '');
  }
  command(action, text);
}

function update(text) {
  if (composition !== codes.OK) return;
  report('state_update_composition', bridge.update(handle, encoder.encode(text)));
}

listen(view, run, {
  act, capture, update,
  composing: () => composition !== undefined,
  unsupported: type => report('Not supported here: ' + type),
  rtl() {
    const index = map.index.get(current()?.head.id);
    const block = view.children[index];
    return block ? getComputedStyle(block).direction === 'rtl' : blocks[index]?.dir === 'rtl';
  },
  edge(object, after, extend) {
    const anchor = extend && current()?.anchor;
    if (object.matches('.chip')) {
      getSelection().collapse(object.firstChild, Number(after));
      const { head } = map.capture(getSelection());
      select({ anchor: anchor || head, head });
    } else {
      const block = blocks[object.closest('[data-block]').dataset.block];
      const head = { id: block.id, place: after ? codes.PLACE_AFTER : codes.PLACE_BEFORE, offset: 0 };
      select({ anchor: anchor || head, head });
    }
  },
  repair() {
    paint();
    sync();
  },
  begin() {
    capture();
    $('caret').hidden = true;
    composition = bridge.begin(handle);
    report('state_begin_composition', composition);
    toolbar();
  },
  end(text) {
    if (composition === codes.OK) {
      if (text) {
        update(text);
        bridge.closeGroup(handle);
        const { status } = bridge.commit(handle);
        bridge.closeGroup(handle);
        if (status === codes.COMPOSITION_REFUSED) bridge.cancel(handle);
        report('state_commit_composition', status);
      } else report('state_cancel_composition', bridge.cancel(handle).status);
    }
    composition = undefined;
    refresh();
  },
});

new ResizeObserver(() => run(() => {
  if (!composition && document.activeElement === view && selection.matches()) sync(false);
})).observe(view);
for (const action of [...marks, 'undo', 'redo']) {
  $(action).onmousedown = event => event.preventDefault();
  $(action).onclick = () => run(() => {
    if (composition) return;
    capture();
    view.focus({ preventScroll: true });
    act(action);
  });
}
$('load').onclick = () => run(load);
source.oninput = clearError;
$('copy').onclick = async () => {
  const data = saved;
  try {
    await navigator.clipboard.writeText(decoder.decode(data));
    if (data === saved) $('copied').textContent = 'Copied';
  } catch {
    $('copied').textContent = json.complete ? 'Copy blocked. Select the JSON and copy manually.'
      : 'Copy blocked. Allow clipboard access for this page and try again.';
  }
};

const options = [...samples, ...invalid];
for (const [label, group] of [['Documents', samples], ['Refused loads', invalid]]) {
  const list = document.createElement('optgroup');
  list.label = label;
  for (const sample of group) list.append(new Option(sample.name, options.indexOf(sample)));
  menu.append(list);
}
menu.onchange = () => {
  source.value = options[menu.value].source;
  menu.value = '';
  run(load);
};

source.value = samples[0].source;
$('workspace').hidden = false;
load();
$('startup').hidden = true;
window.addEventListener('pagehide', event => {
  if (!event.persisted && handle !== undefined) bridge.free(handle);
});
