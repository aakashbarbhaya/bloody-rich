import { createBridge, statusName } from './bridge.mjs';
import codes from './status.mjs';
import { output } from './output.mjs';
import { showFailure } from './boot.mjs';
import { cut, toIndex } from './offsets.mjs';
import { count, excerpt, marks, renderDocument, viewModel, viewNotice } from './render.mjs';
import { listen, visualMove, writeClip, writeClipboard } from './input.mjs';
import { mapping, display, first, same } from './selection.mjs';
import { blockNames, blockCode, blockState, lists, listTarget, switches, originName, linkMode, insertLink } from './controls.mjs';
import { describeLosses, exchangeLog, flavourName } from './interchange.mjs';

const $ = id => document.getElementById(id);
const view = $('view');
const source = $('source');
const menu = $('samples');
const html = $('html');
const exportField = $('export');
let exported;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const markCode = mark => codes['MARK_' + mark.toUpperCase()];
const pressed = new Map([
  [codes.COVERAGE_ACTIVE, 'true'],
  [codes.COVERAGE_MIXED, 'mixed'],
  [codes.COVERAGE_INACTIVE, 'false'],
]);
const selection = display(view, $('caret'), $('position'));

const response = await fetch('./bloodyrichtext.wasm');
if (!response.ok) throw new Error('Could not fetch Wasm');
const bytes = await response.arrayBuffer();
const module = await WebAssembly.compile(bytes);
let bridge = createBridge(module);
const dialog = $('link-dialog');
const blockMenu = $('block');
for (const [type, label] of blockNames) blockMenu.append(new Option(label, type));
let handle, saved, blocks, map, policy, block;
let announcement;
// The browser owns text whose composition the core refused to start. An open composition is
// always read from the core, and a refused one never counts as open.
let refused = false;
const composing = () => handle !== undefined && Boolean(bridge.composing(handle).value);
const provisional = () => refused || composing();
const updateOutput = menu ? null : output(() => bridge.exportDocument(handle, codes.FLAVOUR_HTML), run);
$('output-area').hidden = Boolean(menu);
let panel, saves;
if (menu) {
  const { inspector } = await import('./inspector.mjs');
  const { savePanel } = await import('./save.mjs');
  $('abi').textContent = 'proof ABI ' + bridge.version;
  $('wasm').textContent = 'wasm ' + count(bytes.byteLength) + ' B';
  panel = inspector(({ disabled, hidden }) => run(() => {
    report(`state_set_policy(${disabled}, ${hidden})`, bridge.setPolicy(handle, disabled, hidden));
    readPolicy();
    toolbar();
  }), explicit => run(() => showExport(explicit)));
  saves = savePanel(run, toolbar, report, record => {
    source.value = decoder.decode(record.data);
    load(false, record.data, record);
  }, data => {
    source.value = decoder.decode(data);
    source.scrollTop = 0;
    showDocument();
  }, announce);
}

function report(text, status, { log = text, message = '', speak = false } = {}) {
  if (!panel) {
    const feedback = $('feedback');
    feedback.textContent = status === undefined ? text : status !== codes.OK ? message || statusName(status) : speak ? message : '';
    feedback.classList.toggle('error', status !== codes.OK);
    announce(feedback.textContent);
    return;
  }
  const call = $('call');
  call.classList.toggle('error', status !== codes.OK);
  call.textContent = text;
  if (status !== undefined) {
    panel.record(log, status);
    call.append(' → ');
    const result = document.createElement(status === codes.OK ? 'strong' : 'span');
    result.textContent = statusName(status);
    call.append(result);
  }
  if (message) {
    const words = document.createElement('span');
    words.className = 'report';
    words.textContent = message;
    call.append(' · ', words);
  }
  announce(status !== codes.OK ? call.textContent : speak ? message : '');
}

// The one announcement of a refusal or a loss report. A screen reader may repeat the same line only if it finds the
// region empty in between. An open dialog makes the region inert and announces its own error.
function announce(line) {
  clearTimeout(announcement);
  $('refusal').textContent = '';
  if (line && !dialog.open) announcement = setTimeout(() => { $('refusal').textContent = line; }, 100);
}

function current() {
  const result = bridge.selection(handle);
  if (result.status === codes.NO_SELECTION) return null;
  if (result.status !== codes.OK) throw new Error(statusName(result.status));
  return result.value;
}

function readPolicy() {
  policy = bridge.policy(handle).value;
  policy.readOnly = Boolean(bridge.readOnly(handle).value);
  if (panel) $('read-only').checked = policy.readOnly;
  view.setAttribute('aria-readonly', String(policy.readOnly));
  $('indent').disabled = $('outdent').disabled = policy.readOnly;
  const controls = new Map(switches(policy).map(row => [row.name, row]));
  function apply(element, name) {
    const { enabled, shown } = controls.get(name);
    element.hidden = !shown;
    element.disabled = policy.readOnly || !enabled;
    element.dataset.title ??= element.title;
    element.title = element.dataset.title + (element.disabled ? ' · Disabled by policy' : '');
  }
  for (const id of [...marks, 'link', 'divider']) apply($(id), id);
  for (const id of lists) apply($(id), id + '_list');
  for (const option of blockMenu.querySelectorAll('option:not([value=mixed], [value=paragraph])')) {
    const type = option.value.split('_')[0];
    apply(option, type === 'code' ? 'code_block' : type);
  }
  for (const box of view.querySelectorAll('input')) apply(box, 'task_list');
}

function toolbar(range = current()) {
  const coverage = new Map();
  for (const mark of marks) {
    const value = bridge.coverage(handle, markCode(mark)).value;
    coverage.set(mark, value);
    $(mark).setAttribute('aria-pressed', pressed.get(value));
  }
  block = blockState(blocks, map.index, range);
  blockMenu.disabled = policy.readOnly || !range;
  blockMenu.title = range ? 'Block type (Ctrl/Cmd+Alt+1–6 for headings)' : 'Select a block to change its type';
  blockMenu.value = block.menu;
  for (const list of lists) $(list).setAttribute('aria-pressed', String(block.type === list));
  const history = bridge.history(handle).value;
  for (const action of ['undo', 'redo']) {
    const button = $(action);
    button.disabled = !history[action];
    button.dataset.title ??= button.title;
    button.title = button.dataset.title + (button.disabled ? ' · No history available' : '');
  }
  const link = bridge.link(handle).value;
  $('link').setAttribute('aria-pressed', String(Boolean(link)));
  if (!panel) return;
  const { revision, origin } = bridge.revision(handle).value;
  $('revision').textContent = `Revision ${revision} · ${originName.get(origin)}`;
  panel.update({ ...saves.update(), range, block, coverage, link, revision, origin, history,
    composing: composing(), policy });
}

// Selection-only changes reuse the existing nodes, including during a drag.
function sync(scroll = true) {
  const range = current();
  selection.show(map, range, scroll);
  toolbar(range);
}

function paint() {
  // Replacing the nodes ends the browser's composition, without a compositionend in Chrome.
  refused = false;
  const head = current()?.head;
  const shown = excerpt(blocks, head && map.host(head));
  renderDocument(view, shown.blocks);
  readPolicy();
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
  if (panel) {
    const changed = panel.document(text);
    // Both lines can say that the current document is unchanged.
    if (initial || changed) {
      clearError();
      clearHTMLProblem();
    }
    if (changed && !$('loader').hidden) showExport(false);
    $('size').textContent = `${count(result.data.length)} of 16,777,216 bytes`;
    $('copied').textContent = '';
  }
  saved = result.data;
  updateOutput?.(text);
  // Let the visitor choose where to start without opening a mobile keyboard on load.
  if (initial && !panel) toolbar();
  else sync(!initial);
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
      saves?.bind(bridge, handle);
      saves?.replaced(saved);
      dialog.close();
      bridge.setPolicy(handle, policy.disabled, policy.hidden);
      bridge.setReadOnly(handle, policy.readOnly);
      refresh();
      report(reason + ' Restored the last saved document in a new instance. Selection and undo history lost.');
    } catch {
      handle = undefined;
      $('toolbar').inert = view.inert = true;
      dialog.close();
      if (panel) {
        $('save').inert = $('policy').inert = true;
        $('load').disabled = $('host').disabled = menu.disabled = true;
        $('open-html').disabled = $('paste-html').disabled = $('format').disabled = $('copy-export').disabled = true;
      }
      showFailure(reason + ' Recovery failed.' + (panel ? ' Copy the saved JSON before retrying.' : ''));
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

function load(host = false, data = encoder.encode(source.value), stored) {
  clearError();
  const { status, offset, changed } = host ? bridge.hostUpdate(handle, data) : bridge.replace(handle, data);
  const name = host ? 'state_update' : 'state_replace';
  report(`${name}(${count(data.length)} bytes)` + (changed === false ? ' unchanged' : ''), status);
  if (status !== codes.OK) {
    panel.show('loader');
    const at = offset === undefined ? '' : ` at byte ${offset}`;
    $('problem').textContent = `${statusName(status)}${at}. The current document is unchanged.`;
    if (offset !== undefined) showOffset(offset);
    toolbar();
    return;
  }
  if (host) {
    if (changed) refresh();
    else sync(false);
    return;
  }
  panel.clear();
  saves.replaced(data, stored);
  source.scrollTop = 0;
  showDocument();
}

function showDocument() {
  const previous = document.activeElement;
  const focus = [$('load'), $('open-html'), menu, document.body, source].includes(previous);
  refresh(true);
  if (!focus) previous.focus({ preventScroll: true });
  view.parentElement.scrollTop = 0;
  $('json').scrollTop = 0;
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
  if (dialog.open || provisional() || selection.matches()) return;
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

function command(action, text = '', parameter = 0, data = encoder.encode(text)) {
  const mark = marks.includes(action);
  const name = mark ? 'toggle_mark' : action;
  const param = mark ? markCode(action) : parameter;
  const status = bridge.run(handle, codes['COMMAND_' + name.toUpperCase()], param, data);
  const argument = [];
  if (mark) argument.push(action);
  if (parameter) argument.push(parameter);
  if (text) argument.push(JSON.stringify(cut(text, 80)) + (text.length > 80 ? '…' : ''));
  report(`state_run(${[name, ...argument].join(', ')})`, status);
  if (status === codes.OK) refresh();
  else sync();
  return status;
}

function openLink() {
  const link = bridge.link(handle).value;
  const mode = linkMode(current(), link);
  $('link-title').textContent = { edit: 'Edit link', insert: 'Insert link', set: 'Link selection' }[mode];
  $('label-field').hidden = mode !== 'insert';
  $('label').value = '';
  $('destination').value = link?.destination ?? '';
  $('destination').removeAttribute('aria-invalid');
  $('label').removeAttribute('aria-invalid');
  $('link-error').textContent = '';
  $('remove-link').hidden = mode !== 'edit';
  $('unsafe').hidden = link?.destination !== null;
  $('open-link').replaceChildren();
  if (link?.destination) {
    const open = document.createElement('a');
    open.textContent = 'Open';
    open.setAttribute('href', link.destination);
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    $('open-link').append(open);
  }
  dialog.showModal();
}

function saveLink(remove) {
  const destination = $('destination').value;
  const label = $('label').value;
  let status;
  if (remove) status = command('remove_link');
  else if ($('label-field').hidden) status = command('set_link', destination);
  else {
    const { param, data } = insertLink(destination, label);
    status = command('insert_link', destination + label, param, data);
  }
  if (status === codes.OK) return dialog.close();
  const field = status === codes.COMMAND_NOTHING_TO_CHANGE && !$('label-field').hidden ? $('label') : $('destination');
  $('destination').removeAttribute('aria-invalid');
  $('label').removeAttribute('aria-invalid');
  $('link-error').textContent = statusName(status);
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

$('link-form').onsubmit = event => {
  event.preventDefault();
  run(() => saveLink(false));
};
$('remove-link').onclick = () => run(() => saveLink(true));
$('cancel-link').onclick = () => dialog.close();
dialog.onclose = () => run(() => {
  view.focus({ preventScroll: true });
  sync();
});

function act(action, text = '', extend = false) {
  if (action === 'link') return policy.readOnly ? command('remove_link') : openLink();
  if (action.startsWith('heading_')) return command('set_block_type', '', blockCode(action));
  if (lists.includes(action)) return command('set_block_type', '', blockCode(listTarget(block.type, action)));
  if (action === 'insert_paragraph' && block.tasks) return command('toggle_task');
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
    return status === codes.OK ? refresh() : sync();
  }
  if (op === 'word' || op === 'line') {
    if (policy.readOnly) return command('delete_selection');
    let range = current();
    if (range && same(range.anchor, range.head)) {
      move(op, unit, true);
      range = current();
      if (same(range.anchor, range.head)) return sync();
    }
    return command('delete_selection', '');
  }
  const status = command(action, text);
  // Commit the literal input first so Undo can restore it. Paste and IME commits have separate paths.
  if (status === codes.OK && action === 'insert_text' && (text === ' ' || text === '- ') &&
      !(policy.disabled & codes.FEATURE_BULLET_LIST)) {
    const caret = current()?.head;
    if (caret?.offset !== 2) return;
    const line = blocks[map.index.get(caret.id)];
    const first = line?.runs[0];
    if ((line?.kind === 'paragraph' || line?.kind === 'heading') &&
        first?.text.startsWith('- ') && !first.marks?.length) command('start_bullet_list');
  }
}

function copy(cut, data) {
  if (cut && !data && !policy.readOnly) return cutAfterWrite();
  const name = cut ? 'cut' : 'copy';
  const result = bridge[name](handle);
  if (data && result.clip) writeClip(data, result.clip);
  const message = clipReport(result);
  report('state_' + name, result.status, { log: exchangeLog(name, result), message, speak: Boolean(message) });
  if (cut && result.status === codes.OK) refresh();
}

function clipReport(result) {
  const common = describeLosses(result.losses);
  const html = describeLosses(result.htmlLosses);
  return [common, html && 'HTML only. ' + html].filter(Boolean).join(' ');
}

// A cut from beforeinput alone has no writable clipboard event. Never undo a failed write.
function cutAfterWrite() {
  const before = saved, range = current();
  const result = bridge.copy(handle);
  report('state_copy', result.status, { log: exchangeLog('copy', result) });
  if (!result.clip) return;
  writeClipboard(result.clip).then(() => run(() => {
    if (before !== saved || provisional() || dialog.open) return;
    // A permission prompt leaves the page's focus on the editor or drops it to the body. Any other control
    // has taken over, a task's checkbox inside the editor included.
    const focus = document.activeElement;
    if (focus && !focus.contains(view)) return;
    // The browser may have moved the selection before delivering selectionchange. Capture follows it
    // inside the editor. Outside, or with none, the core keeps the old range and the browser does not.
    capture();
    if (!selection.matches()) return;
    const next = current();
    if (!next || !same(next.anchor, range.anchor) || !same(next.head, range.head)) return;
    const message = clipReport(result);
    const status = bridge.run(handle, codes.COMMAND_DELETE_SELECTION);
    report('state_run(delete_selection)', status, { message, speak: Boolean(message) });
    if (status === codes.OK) refresh();
    else sync();
  }), () => report('Cut blocked. Allow clipboard access and try again.'));
}

function paste(parts) {
  const result = bridge.paste(handle, parts);
  const losses = describeLosses(result.losses);
  const message = result.status === codes.OK ? [`Pasted ${flavourName.get(result.flavour)}.`, losses].filter(Boolean).join(' ')
    : result.status === codes.PASTE_TOO_LARGE ? 'Too large to paste.' : '';
  report('state_paste', result.status, { log: exchangeLog('paste', result, parts), message, speak: Boolean(losses) });
  if (result.status === codes.OK) refresh();
  else sync();
}

function clearHTMLProblem() {
  html.removeAttribute('aria-invalid');
  $('html-problem').textContent = '';
}

function openHTML() {
  const bytes = encoder.encode(html.value);
  const result = bridge.importHTML(handle, bytes);
  const log = exchangeLog('import_html', result, { html: bytes });
  if (result.status !== codes.OK) {
    const message = {
      [codes.HTML_TOO_DEEP]: 'HTML is nested too deeply.',
      [codes.HTML_TOO_LARGE]: 'HTML is too large to open.',
      [codes.HTML_NOT_UTF8]: 'HTML is not valid UTF-8.',
    }[result.status] ?? 'Could not open HTML.';
    report('state_import_html', result.status, { log, message });
    html.setAttribute('aria-invalid', 'true');
    $('html-problem').textContent = message + ' The current document is unchanged.';
    html.focus();
    return;
  }
  panel.clear();
  const losses = describeLosses(result.losses);
  report('state_import_html', result.status, { log, message: ('Opened HTML. ' + losses).trim(), speak: Boolean(losses) });
  saves.replaced(bridge.save(handle).data);
  showDocument();
}

function showExport(explicit = true) {
  const key = $('format').value;
  const flavour = key === 'html' ? codes.FLAVOUR_HTML : codes.FLAVOUR_TEXT;
  const result = bridge.exportDocument(handle, flavour);
  const log = exchangeLog('export', { ...result, flavour }, { [key]: result.data });
  $('export-copied').textContent = '';
  $('copy-export').disabled = result.status !== codes.OK;
  if (result.status !== codes.OK) {
    exported = undefined;
    exportField.value = $('export-report').textContent = '';
    return report('state_export', result.status, { log });
  }
  panel.record(log, result.status);
  exported = decoder.decode(result.data);
  exportField.value = exported;
  const losses = describeLosses(result.losses);
  const field = $('export-report');
  // An automatic refresh must never replace the edit's own announcement.
  if (explicit && losses && losses !== field.textContent) announce('Exported HTML. ' + losses);
  field.textContent = losses;
}

function update(text) {
  if (!composing()) return;
  report('state_update_composition', bridge.update(handle, encoder.encode(text)));
}

listen(view, run, {
  act, capture, update, copy, paste,
  modal: () => dialog.open,
  composing: provisional,
  refused: () => refused,
  unsupported: type => policy.readOnly ? command('insert_text') : report('Not supported here: ' + type),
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
    // A repaint can end the browser's last composition and leave the core's open.
    if (composing()) report('state_cancel_composition', bridge.cancel(handle).status);
    capture();
    const status = bridge.begin(handle);
    refused = status !== codes.OK;
    if (!refused) $('caret').hidden = true;
    report('state_begin_composition', status);
    toolbar();
  },
  end(text) {
    if (composing()) {
      if (text) {
        update(text);
        bridge.closeGroup(handle);
        const { status } = bridge.commit(handle);
        bridge.closeGroup(handle);
        if (status === codes.COMPOSITION_REFUSED) bridge.cancel(handle);
        report('state_commit_composition', status);
      } else report('state_cancel_composition', bridge.cancel(handle).status);
    }
    refresh();
  },
});

if (panel) {
  // Keep focus in the editing host until the switch has revoked any open
  // composition. Otherwise the browser commits it on blur before change.
  $('read-only').closest('label').onmousedown = event => event.preventDefault();
  $('read-only').onchange = () => run(() => {
    const value = $('read-only').checked;
    const open = provisional();
    report(`state_set_read_only(${Number(value)})`, bridge.setReadOnly(handle, value));
    if (open) refresh();
    else {
      readPolicy();
      toolbar();
    }
  });
}

// Disabled controls do not fire click. A pointer attempt still reaches the
// same core command as a shortcut, so the strip can show the refusal.
$('toolbar').onpointerdown = event => {
  const button = event.target.closest('button, select');
  if (!policy.readOnly || !button?.disabled) return;
  run(() => {
    if (button === blockMenu) return command('set_block_type', '', codes.BLOCK_PARAGRAPH);
    act(button.id === 'divider' ? 'insert_divider' : button.id);
  });
};

new ResizeObserver(() => run(() => {
  if (!provisional() && document.activeElement === view && selection.matches()) sync(false);
})).observe(view);
for (const action of [...marks, ...lists, 'indent', 'outdent', 'link', 'divider', 'undo', 'redo']) {
  $(action).onmousedown = event => event.preventDefault();
  $(action).onclick = () => run(() => {
    if (provisional()) return;
    capture();
    view.focus({ preventScroll: true });
    act(action === 'divider' ? 'insert_divider' : action);
  });
}
blockMenu.onchange = () => run(() => {
  const type = blockMenu.value;
  view.focus({ preventScroll: true });
  command('set_block_type', '', blockCode(type));
});
view.addEventListener('click', event => {
  if (!event.target.matches('input')) return;
  run(() => {
    const index = Number(event.target.parentElement.dataset.block);
    const status = bridge.select(handle, first(blocks[index]));
    report('state_select', status);
    if (status === codes.OK) command('toggle_task');
    else sync(false);
    const box = view.children[index].querySelector('input');
    box.checked = Boolean(blocks[index].attrs?.checked);
    box.focus({ preventScroll: true });
  });
});
if (panel) {
  $('load').onclick = () => run(load);
  $('host').onclick = () => run(() => load(true));
  source.oninput = clearError;
  html.oninput = clearHTMLProblem;
  $('open-html').onclick = () => run(openHTML);
  $('paste-html').onclick = () => run(() => paste({ html: encoder.encode(html.value) }));
  $('format').onchange = () => run(showExport);
  $('copy-export').onclick = async () => {
    const text = exported;
    try {
      await navigator.clipboard.writeText(text);
      if (text === exported) $('export-copied').textContent = 'Copied';
    } catch {
      if (text === exported) $('export-copied').textContent = 'Copy blocked. Select the export and copy manually.';
    }
  };
  $('copy').onclick = async () => {
    const data = saved;
    try {
      await navigator.clipboard.writeText(decoder.decode(data));
      if (data === saved) $('copied').textContent = 'Copied';
    } catch {
      if (data !== saved) return;
      $('copied').textContent = panel.complete() ? 'Copy blocked. Select the JSON and copy manually.'
        : 'Copy blocked. Allow clipboard access for this page and try again.';
    }
  };

  const { samples, invalid, htmlSamples } = await import('./samples.mjs');
  source.value = samples[0].source;
  const options = [...samples, ...invalid, ...htmlSamples];
  for (const [label, group] of [['Documents', samples], ['Refused loads', invalid], ['HTML', htmlSamples]]) {
    const list = document.createElement('optgroup');
    list.label = label;
    for (const sample of group) list.append(new Option(sample.name, options.indexOf(sample)));
    menu.append(list);
  }
  menu.onchange = () => {
    const sample = options[menu.value];
    menu.value = '';
    if (sample.html !== undefined) {
      html.value = sample.html;
      clearHTMLProblem();
      panel.show('loader');
      html.focus();
      return;
    }
    source.value = sample.source;
    run(load);
  };
}

const created = bridge.create();
if (created.status !== codes.OK) throw new Error(statusName(created.status));
handle = created.handle;
$('workspace').hidden = false;
if (panel) {
  saves.bind(bridge, handle);
  load();
} else {
  const postcard = { format: 'bloodyrichtext', version: 1, blocks: [
    { id: 'title', kind: 'heading', attrs: { level: 1 }, content: [{ text: 'Postcard from Kyoto' }] },
    { id: 'morning', kind: 'paragraph', content: [
      { text: 'By sunrise the ' },
      { text: 'Kamo River', marks: [{ kind: 'link', attrs: { href: 'https://en.wikipedia.org/wiki/Kamo_River' } }] },
      { text: ' was ' }, { text: 'silver', marks: ['italic'] },
      { text: '. We followed the path north to a little café by the bridge.' },
    ] },
    { id: 'order', kind: 'paragraph', content: [
      { text: 'Two coffees', marks: ['bold'] }, { text: ', one slice of matcha cake and a window seat.' },
    ] },
    { id: 'signoff', kind: 'quote', content: [{ text: 'Wish you were here.' }] },
  ] };
  const { status } = bridge.replace(handle, encoder.encode(JSON.stringify(postcard)));
  if (status !== codes.OK) throw new Error(statusName(status));
  refresh(true);
}
$('startup').hidden = true;
window.addEventListener('pagehide', event => {
  if (event.isTrusted && !event.persisted && handle !== undefined) {
    bridge.free(handle);
    handle = undefined;
  }
});
