import { createBridge, statusName } from './bridge.mjs';
import codes from './status.mjs';
import { showFailure } from './boot.mjs';
import { toIndex } from './offsets.mjs';
import { count, excerpt, hasMark, preview, renderDocument, renderJSON, viewModel, viewNotice } from './render.mjs';
import { selectionController } from './selection.mjs';
import { samples, invalid } from './samples.mjs';

const $ = id => document.getElementById(id);
const view = $('view');
const source = $('source');
const input = $('text');
const menu = $('samples');
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const marks = { bold: codes.MARK_BOLD, italic: codes.MARK_ITALIC };

const response = await fetch('./bloodyrichtext.wasm');
if (!response.ok) throw new Error('Could not fetch Wasm');
const module = await WebAssembly.compile(await response.arrayBuffer());
let bridge = createBridge(module);
let handle, saved, blocks, json;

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

const byteOffset = (block, index) => bridge.byteOffset(handle, block, index, codes.UNIT_UTF16).value;
const selection = selectionController(view, $('caret'), run, byteOffset, position => {
  for (const control of $('insert').elements) control.disabled = !position;
  for (const mark of Object.keys(marks)) {
    const pressed = position && !position.error &&
      hasMark(blocks[position.block].runs, position.start, position.end, mark);
    $(mark).setAttribute('aria-pressed', String(Boolean(pressed)));
  }
  const label = $('position');
  if (!position) label.textContent = blocks.length ? 'No paragraph selected' : 'No blocks';
  else if (position.error) label.textContent = position.error;
  else {
    const { block, from, to } = position;
    label.textContent = `Block ${block} · ` + (from === to ? `byte ${from}` : `bytes ${from}–${to}`);
  }
});

function refresh(next) {
  const result = bridge.save(handle);
  if (result.status !== codes.OK) throw new Error(statusName(result.status));
  const text = decoder.decode(result.data);
  blocks = viewModel(text);
  const shown = excerpt(blocks, next);
  renderDocument(view, shown.blocks);
  $('view-notice').textContent = viewNotice(blocks.length, shown);
  selection.reset(next);
  json = preview(text);
  renderJSON($('json'), json.text);
  $('json-notice').textContent = json.complete ? ''
    : `Preview cut after ${count(encoder.encode(json.text).length)} bytes. Copy JSON copies the complete saved document.`;
  $('size').textContent = `${count(result.data.length)} of 16,777,216 bytes`;
  $('copied').textContent = '';
  saved = result.data;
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
      refresh();
      report(reason + ' Restored the last saved document in a new instance.');
    } catch {
      handle = undefined;
      $('insert').inert = true;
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
  report(`load(${count(data.length)} bytes)`, status);
  if (status !== codes.OK) {
    const at = offset === undefined ? '' : ` at byte ${offset}`;
    $('problem').textContent = `${statusName(status)}${at}. The current document is unchanged.`;
    if (offset !== undefined) showOffset(offset);
    return;
  }
  if (handle !== undefined) bridge.free(handle);
  handle = next;
  refresh();
  view.parentElement.scrollTop = 0;
  $('json').scrollTop = 0;
  source.scrollTop = 0;
  if (document.activeElement === $('load')) {
    view.focus({ preventScroll: true });
    view.closest('section').scrollIntoView({ block: 'nearest' });
  }
}

function edit(mark) {
  const position = selection.current;
  if (!position) return;
  if (position.error) return report('No edit made. ' + position.error);
  const { block, start, end, from, to } = position;
  if (mark) {
    if (start === end) return report('Select text in one paragraph first.');
    const remove = hasMark(blocks[block].runs, start, end, mark);
    const change = remove ? bridge.removeMark : bridge.addMark;
    const status = change(handle, block, from, to, marks[mark]);
    report(`${remove ? 'remove' : 'add'}_mark(block ${block}, ${from}, ${to}, ${mark})`, status);
    if (status === codes.OK) refresh(position);
  } else {
    if (start !== end) return report('Place the caret without selecting text to insert.');
    const data = encoder.encode(input.value);
    const status = bridge.insertText(handle, block, from, data);
    const argument = status === codes.OK ? JSON.stringify(input.value) : count(data.length) + ' bytes';
    report(`insert_text(block ${block}, offset ${from}, ${argument})`, status);
    if (status === codes.OK) {
      const after = start + input.value.length;
      refresh({ block, start: after, end: after });
      input.value = '';
      $('caret').scrollIntoView({ block: 'nearest' });
    }
  }
}

for (const mark of Object.keys(marks)) $(mark).onclick = () => run(() => edit(mark));
$('insert').onsubmit = event => {
  event.preventDefault();
  run(() => edit());
};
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
load();
$('startup').hidden = true;
$('workspace').hidden = false;
window.addEventListener('pagehide', event => {
  if (!event.persisted && handle !== undefined) bridge.free(handle);
});
