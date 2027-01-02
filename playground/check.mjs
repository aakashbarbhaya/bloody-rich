import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';
import codes from '../dist/playground/status.mjs';
import { mapping, first } from '../dist/playground/selection.mjs';
import { keyAction, plainPaste, inputs, writeClipboard, writeClip, listen } from '../dist/playground/input.mjs';
import { describeLosses, exchangeLog, lossKinds } from '../dist/playground/interchange.mjs';
import { createBridge, statusName } from '../dist/playground/bridge.mjs';
import { cut, toIndex } from '../dist/playground/offsets.mjs';
import {
  excerpt, ordinals, preview, pretty, renderDocument, viewModel, viewNotice, PREVIEW_LIMIT, VIEW_LIMIT,
} from '../dist/playground/render.mjs';
import { samples, invalid, htmlSamples } from '../dist/playground/samples.mjs';

import { blockCode, blockState, listTarget, originName, masks, switches, insertLink, linkMode } from '../dist/playground/controls.mjs';

import { revisionStore, draftKey, account, simulatedHost, newerVersion, statusWord, failureWord, closeWarning, changeId, explanation,
  dueSentence, eventLine, recordLine } from '../dist/playground/server.mjs';

let checks = 0;
function equal(actual, expected) {
  assert.deepStrictEqual(actual, expected);
  checks++;
}

const read = path => readFile(new URL(path, import.meta.url));
// No markup from a document or clipboard goes to a browser HTML parser, even in checks.
const sinks = [
  'inner' + 'HTML', 'insertAdjacent' + 'HTML', 'outer' + 'HTML', 'DOM' + 'Parser',
  'createContextual' + 'Fragment', 'set' + 'HTMLUnsafe', 'parse' + 'HTMLUnsafe',
  'src' + 'doc', 'document' + '.write',
];
for (const entry of await readdir(import.meta.dirname, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = entry.parentPath + '/' + entry.name;
  const text = (await readFile(file, 'utf8')).toLowerCase();
  for (const sink of sinks) assert.ok(!text.includes(sink.toLowerCase()), file + ' uses ' + sink);
  checks++;
}

const source = (await read('../bridge/status.blood')).toString();
for (const line of source.split('\n')) {
  if (!/^\s*(?:(?:priv|pub)\s+)?const\b/.test(line)) continue;
  const [, name, type, number] = line.match(/const\s+(\w+):\s*(\w+)\s*=\s*(\d+)/);
  equal(codes[name], Number(number));
  if (type === 'i32') equal(statusName(Number(number)), name);
}
equal(statusName(-99), 'UNKNOWN_STATUS(-99)');
for (const n of [109, 113, 119, 120]) equal(statusName(n), 'UNKNOWN_STATUS(' + n + ')');

const mixed = 'aé中🌍𝄞e\u0301';
for (const [index, byte] of [[0, 0], [1, 1], [2, 3], [3, 6], [5, 10], [7, 14], [8, 15], [9, 17]]) {
  equal(toIndex(mixed, byte), index);
}
for (const byte of [-1, 18, 0.5, NaN, undefined]) equal(toIndex(mixed, byte), null);
equal(toIndex(mixed, 2), 1);
equal(toIndex(mixed, 9), 3);
equal(toIndex('', 0), 0);
for (const text of [mixed, '\ud800a', 'a\udc00', '\ud800\ud800\udc00', '\udc00\ud800']) {
  for (let index = 0, byte = 0; index < text.length;) {
    const character = String.fromCodePoint(text.codePointAt(index));
    const size = Buffer.byteLength(character);
    for (let inside = 0; inside < size; inside++) equal(toIndex(text, byte + inside), index);
    index += character.length;
    byte += size;
  }
}
equal([0, 3, 4, 5, 99].map(limit => cut(mixed, limit)), ['', 'aé中', 'aé中', 'aé中🌍', mixed]);
// A text that fits is whole, even if it ends in half a pair.
equal(cut('a\ud83c', 2), 'a\ud83c');

for (const [kinds, expected] of [
  ['n n n', [1, 2, 3]],
  ['n n1 n1 n', [1, 1, 2, 2]],
  ['n b n', [1, null, 1]],
  ['n b1 n', [1, null, 2]],
  ['n p n', [1, null, 1]],
  ['n2 n n2', [1, 1, 1]],
  ['n n1 n2 n1 n2', [1, 1, 1, 2, 1]],
  ['n t1 n1', [1, null, 1]],
  ['n divider n', [1, null, 1]],
  ['n unknown n', [1, null, 1]],
  ['n1 n3 n1', [1, 1, 2]],
  ['n1 quote n1 n1', [1, null, 1, 2]],
  ['n n8 n8 b8 n8 n', [1, 1, 2, null, 1, 2]],
  ['n n1 t1 n1 n', [1, 1, null, 1, 2]],
  ['n p8 n', [1, null, 1]],
]) {
  const names = { n: 'numbered', b: 'bullet', t: 'task', p: 'paragraph' };
  equal(ordinals(kinds.split(' ').map(token => ({
    kind: names[token[0]] ?? token, attrs: token.length === 2 ? { indent: Number(token[1]) } : undefined,
  }))), expected);
}

for (const mac of [false, true]) {
  const mod = mac ? { metaKey: true } : { ctrlKey: true };
  const word = mac ? { altKey: true } : { ctrlKey: true };
  for (const [key, action] of Object.entries({ b: 'bold', i: 'italic', u: 'underline', e: 'code',
    a: 'select_all', Enter: 'insert_paragraph', z: 'undo', ArrowUp: 'move document backward',
    ArrowDown: 'move document forward' })) equal(keyAction({ ...mod, key }, mac), action);
  for (const [key, action] of [['Z', 'redo'], ['X', 'strikethrough'], ['ArrowDown', 'move document forward']]) {
    equal(keyAction({ ...mod, key, shiftKey: true }, mac), action);
  }
  for (const [key, action] of [['ArrowLeft', 'backward'], ['ArrowRight', 'forward']]) {
    equal(keyAction({ ...word, key }, mac, false), 'move word ' + action);
    equal(keyAction({ key }, mac, true), 'move cluster ' + (action === 'forward' ? 'backward' : 'forward'));
  }
  equal([false, true].map(shiftKey => keyAction({ key: 'Tab', shiftKey }, mac)), ['indent', 'outdent']);
  for (const held of ['ctrlKey', 'altKey', 'metaKey']) {
    for (const shiftKey of [false, true]) equal(keyAction({ key: 'Tab', shiftKey, [held]: true }, mac), undefined);
  }
  for (const shiftKey of [false, true]) {
    const line = (key, rtl) => keyAction({ key, metaKey: true, shiftKey }, mac, rtl);
    const [home, end] = ['Home', 'End'].map(key => keyAction({ key, shiftKey }, mac, false));
    equal([home, end], ['visual lineboundary backward', 'visual lineboundary forward']);
    // Left is the start of a left-to-right line and the end of a right-to-left one.
    const sides = mac ? [home, end] : ['move cluster backward', 'move cluster forward'];
    equal(['ArrowLeft', 'ArrowRight'].map(key => line(key, false)), sides);
    equal(['ArrowRight', 'ArrowLeft'].map(key => line(key, true)), sides);
    equal(['ArrowUp', 'ArrowDown'].map(key => line(key, false)),
      mac ? ['move document backward', 'move document forward'] : ['visual line backward', 'visual line forward']);
  }
  equal(keyAction({ key: 'ArrowLeft', metaKey: true, altKey: true }, mac, false), 'move ' + (mac ? 'word' : 'cluster') + ' backward');
  equal(keyAction({ key: 'c', ...mod }, mac), undefined);
  equal(keyAction({ key: 'e', ...mod, altKey: true }, mac), undefined);
  equal(keyAction({ key: 'a', metaKey: !mac, ctrlKey: mac }, mac), undefined);
  for (let held = 0; held < 16; held++) {
    const [shiftKey, ctrlKey, altKey, metaKey] = [1, 2, 4, 8].map(bit => Boolean(held & bit));
    for (const key of ['v', 'V', 'c']) {
      equal(plainPaste({ key, shiftKey, ctrlKey, altKey, metaKey }, mac), key !== 'c' && held === (mac ? 9 : 3));
    }
  }
  equal(keyAction({ key: 'Delete', ...word }, mac), 'word forward');
  equal(keyAction({ key: 'Backspace', ...word }, mac), 'word backward');
  equal(keyAction({ key: 'Backspace', metaKey: true }, mac), mac ? 'line backward' : 'delete_backward');
}
equal(inputs.size, 20);
for (const type of ['insertFromPaste', 'insertFromPasteAsQuotation']) equal(inputs.get(type), 'paste');

const plain = (...texts) => texts.map(text => ({ runs: text ? [{ text }] : [] }));
const length = ({ blocks }) => blocks.flatMap(block => block.runs).reduce((sum, run) => sum + run.text.length, 0);
equal(excerpt(plain('one', '', 'two')), { blocks: plain('one', '', 'two'), complete: true });
equal(viewNotice(3, excerpt(plain('one', '', 'two'))), '');
equal(excerpt([]), { blocks: [], complete: true });
equal(viewNotice(0, excerpt([])), 'This document has no blocks. Load another document to try edits.');
const long = plain('é'.repeat(VIEW_LIMIT));
const shown = excerpt(long);
const visible = length(shown);
equal([shown.complete, shown.cutParagraph, visible < VIEW_LIMIT, visible > VIEW_LIMIT / 2], [false, true, true, true]);
equal(viewNotice(1, shown),
  'Too large to show in full. Paragraphs shown: 1 of 1, the last one cut at byte 130,944. The saved document is complete.');
equal(excerpt(long, { block: 0, end: 3 }), shown);
equal(length(excerpt(long, { block: 0, end: visible + 9 })), visible + 9);
// One paragraph and one run cost 32 characters each.
equal(length(excerpt(plain('x'.repeat(9 * VIEW_LIMIT)), { block: 0, end: 8 * VIEW_LIMIT })), 2 * VIEW_LIMIT - 64);
equal(length(excerpt(plain('🌍'.repeat(VIEW_LIMIT)))) % 2, 0);
const many = plain(...Array(50000).fill(''));
equal(excerpt(many).blocks.length < 5000, true);
equal(excerpt(plain('x'.repeat(VIEW_LIMIT - 64), 'never shown')).blocks.length, 1);
equal(viewNotice(50000, excerpt(many)),
  'Too large to show in full. Paragraphs shown: 2,048 of 50,000. The saved document is complete.');
// Wherever a visible caret is, inserting there keeps its paragraph and the new text in view.
for (const block of [0, 1, 2]) {
  const blocks = plain('x'.repeat(30000), '', 'y'.repeat(90000));
  const end = excerpt(blocks).blocks[block].runs[0]?.text.length ?? 0;
  const { runs } = blocks[block];
  blocks[block].runs = [{ text: (runs[0]?.text.slice(0, end) ?? '') + 'new' + (runs[0]?.text.slice(end) ?? '') }];
  equal(excerpt(blocks, { block, end: end + 3 }).blocks[block].runs[0].text.slice(end, end + 3), 'new');
}
const marked = (count, text) => Array.from({ length: count }, (_, i) => ({ text, marks: i % 2 ? ['bold'] : undefined }));
const raw = excerpt(plain('a\r\n'.repeat(VIEW_LIMIT)));
equal(raw.complete, false);
equal(raw.blocks[0].runs.length < VIEW_LIMIT / 32, true);
equal(raw.blocks[0].runs.slice(0, 3), [
  { text: 'a', space: false }, { text: '\r', space: true }, { text: '\n', space: true },
]);
equal(excerpt([{ kind: 'code', runs: [{ text: 'a\n\n' }] }]).blocks[0].runs, [{ text: 'a\n\n' }]);
const dense = [{ runs: marked(50000, 'x') }];
equal(length(excerpt(dense)) < 5000, true);
// A caret far into a paragraph of many runs extends the view by the same bound as one long run.
const cost = shown => length(shown) + 32 * (1 + shown.blocks[0].runs.length);
const runsThenLong = [{ runs: [...marked(100, 'x'.repeat(600)), { text: 'y'.repeat(400000) }] }];
equal(cost(excerpt(runsThenLong, { block: 0, end: 262272 })), 2 * VIEW_LIMIT);
equal(cost(excerpt([{ runs: marked(50, 'x'.repeat(10000)) }], { block: 0, end: 400000 })), 2 * VIEW_LIMIT);
// A run that starts past the limit is left out, even with the caret earlier in its paragraph.
equal(excerpt([{ runs: [{ text: 'a'.repeat(VIEW_LIMIT - 64) }, { text: 'b'.repeat(500) }] }], { block: 0, end: 100 }).blocks[0].runs.length, 1);
const reached = excerpt([{ runs: marked(100000, 'x') }], { block: 0, end: 100000 });
equal([cost(reached) <= 2 * VIEW_LIMIT, cost(reached) > 2 * VIEW_LIMIT - 64], [true, true]);

equal(preview('{"a":1}'), { text: '{\n  "a": 1\n}', complete: true });
for (const large of [JSON.stringify('x'.repeat(PREVIEW_LIMIT)), '['.repeat(9000), JSON.stringify('🌍'.repeat(PREVIEW_LIMIT))]) {
  const { text, complete } = preview(large);
  equal([complete, text.length <= PREVIEW_LIMIT, text.isWellFormed()], [false, true, true]);
}

const fits = JSON.stringify('x'.repeat(PREVIEW_LIMIT - 2));
equal(preview(fits), { text: fits, complete: true });

// Within the core's nesting limit, indenting all of a large document would exceed the longest string.
const nested = preview('['.repeat(120) + '[],'.repeat(3000000));
equal([nested.text.length, nested.complete], [PREVIEW_LIMIT, false]);

const ordered = '{"10":[],"2":{}}';
equal(pretty(ordered), '{\n  "10": [],\n  "2": {}\n}');
const escaped = { text: '"{\\}[],:\n', extra: [false, null, {}] };
equal(JSON.parse(pretty(JSON.stringify(escaped))), escaped);
equal(pretty('"' + 'x'.repeat(16777214) + '"').length, 16777216);

// Verify the compare adapter's ABI gate against the very same build.
{
  const previous = process.env.PLAYGROUND;
  try {
    process.env.PLAYGROUND = fileURLToPath(new URL('../dist/playground/', import.meta.url));
    equal((await import('../compare/editors/bloody.mjs')).name, 'Bloody Rich Text');
  } finally {
    if (previous === undefined) delete process.env.PLAYGROUND;
    else process.env.PLAYGROUND = previous;
  }
}


// These parts of the sample are visible in the box but absent from the opened document.
for (const part of ['href="javascript:void(0)"', 'alt="Station"', 'showMap()']) {
  equal(htmlSamples[0].html.includes(part), true);
}

const module = await WebAssembly.compile(await read('../dist/playground/bloodyrichtext.wasm'));
const bridge = createBridge(module);
const encode = text => new TextEncoder().encode(text);
const decode = bytes => new TextDecoder().decode(bytes);
const { OK, MARK_BOLD, MARK_ITALIC } = codes;
function load(text) {
  const result = bridge.load(encode(text));
  equal(result.status, OK);
  return result.handle;
}
function save(handle) {
  const result = bridge.save(handle);
  equal(result.status, OK);
  return decode(result.data);
}

// Check the fixture's hand-written rows and count both host units independently.
const clusters = (await read('../proof/fixture/clusters.json')).toString();
const table = JSON.parse(await read('../proof/fixture/clusters-expected.json'));
const fixture = load(clusters);
const directions = [codes.DIRECTION_FLOOR, codes.DIRECTION_CEIL, codes.DIRECTION_PREVIOUS, codes.DIRECTION_NEXT];
const units = [codes.UNIT_UTF16, codes.UNIT_SCALARS];
const success = value => ({ status: OK, value });
for (const [i, block] of JSON.parse(clusters).blocks.entries()) {
  const text = block.content.map(item => item.text ?? '\ufffc').join('');
  const rows = i === 0 ? table.filter(row => row[7] === OK) : [
    [0, 0, 0, 0, 0, 0, 8, OK], [4, 2, 1, 0, 8, 0, 8, OK], [8, 4, 2, 8, 8, 0, 8, OK],
  ];
  const chars = [...text];
  equal(rows.length, chars.length + 1);
  for (const [n, row] of rows.entries()) {
    const prefix = chars.slice(0, n).join('');
    const byte = Buffer.byteLength(prefix);
    equal(row.slice(0, 3), [byte, prefix.length, n]);
    for (const [j, unit] of units.entries()) {
      equal(bridge.hostOffset(fixture, i, byte, unit), success(row[j + 1]));
      equal(bridge.byteOffset(fixture, i, row[j + 1], unit), success(byte));
    }
    for (const [j, direction] of directions.entries()) {
      equal(bridge.clusterBoundary(fixture, i, byte, direction), success(row[j + 3]));
    }
  }
}
for (const [byte, utf16, , , , , , status] of table.filter(row => row[7] !== OK)) {
  equal(status, codes.EDIT_NOT_SCALAR_BOUNDARY);
  for (const unit of units) equal(bridge.hostOffset(fixture, 0, byte, unit), { status });
  equal(bridge.byteOffset(fixture, 0, utf16, codes.UNIT_UTF16), { status });
  for (const dir of directions) equal(bridge.clusterBoundary(fixture, 0, byte, dir), { status });
}
for (const [call, invalid] of [[bridge.hostOffset, codes.INVALID_UNIT], [bridge.byteOffset, codes.INVALID_UNIT],
  [bridge.clusterBoundary, codes.INVALID_DIRECTION]]) {
  equal(call(fixture, 2, 100, 0), { status: invalid });
  equal(call(fixture, 2, 100, 1), { status: codes.EDIT_BLOCK_OUT_OF_RANGE });
  equal(call(fixture, 0, 100, 1), { status: codes.EDIT_OFFSET_OUT_OF_RANGE });
}
equal(save(fixture), clusters);
equal(bridge.free(fixture), OK);
for (const call of [bridge.hostOffset, bridge.byteOffset, bridge.clusterBoundary]) {
  equal(call(fixture, 2, 100, 0), { status: codes.INVALID_HANDLE });
}

equal(samples.slice(-6).map(sample => sample.name), [
  'Five marks', 'Stored links', 'Headings and quote', 'Code block', 'Nested lists', 'Empty document',
]);
equal(invalid.slice(-5).map(sample => sample.name), [
  'Heading without level', 'Bold in code', 'Zero indent', 'False check', 'Link without href',
]);
for (const { source } of samples) {
  const handle = load(source);
  const json = save(handle);
  const document = JSON.parse(source);
  equal(JSON.parse(json), document);
  equal(JSON.parse(pretty(json)), document);
  const blocks = viewModel(json);
  equal(blocks.length, document.blocks.length);
  for (const [i, block] of document.blocks.entries()) {
    equal(blocks[i].runs, (block.content ?? []).map(item =>
      'kind' in item ? { text: '\ufffc', kind: item.kind, label: item.label } : item));
    equal(blocks[i].dir, block.attrs?.dir ?? 'auto');
    equal(blocks[i].lang, block.attrs?.lang ?? document.attrs?.lang ?? '');
  }
  equal(bridge.free(handle), OK);
}

// Exercise the real renderer with just the DOM operations these unmarked runs use.
{
  const content = [{ kind: 'break' }, { text: 'é' }, { kind: 'break', label: 'ignored' },
    { kind: 'break' }, { text: '中' }, { kind: 'break' }];
  const large = excerpt([{ runs: [{ text: '\ufffc', kind: 'break', label: 'x'.repeat(VIEW_LIMIT) }, { text: 'after' }] }]);
  equal(large.complete, true);
  const handle = load(JSON.stringify({ format: 'bloodyrichtext', version: 1,
    blocks: [{ id: 'p', kind: 'paragraph', content }] }));
  const saved = save(handle);
  equal(JSON.parse(saved).blocks[0].content, content);
  const element = () => ({
    dataset: {}, children: [],
    append(child) { this.children.push(child); },
    setAttribute(name, value) { this[name] = value; },
  });
  let runs;
  globalThis.document = { createElement: element, createDocumentFragment: element };
  try {
    renderDocument({ replaceChildren(fragment) { runs = fragment.children[0].children; } }, excerpt(viewModel(saved)).blocks);
  } finally {
    delete globalThis.document;
  }
  equal(runs.map(run => run.textContent).join(''), '\ufffcé\ufffc\ufffc中\ufffc');
  for (const i of [0, 2, 3, 5]) {
    equal(runs[i].className, 'chip hard-break');
    equal(runs[i].dataset.label, '↵');
    equal(runs[i]['aria-label'], 'Line break');
  }
  for (const [index, byte] of [0, 3, 5, 8, 11, 14, 17].entries()) {
    equal(bridge.byteOffset(handle, 0, index, codes.UNIT_UTF16), success(byte));
    equal(bridge.hostOffset(handle, 0, byte, codes.UNIT_UTF16), success(index));
  }
  equal(bridge.free(handle), OK);
}

const mention = viewModel(samples.find(item => item.name === 'Mention and link').source);
equal(mention[0].runs[1], { text: '\ufffc', kind: 'app.mention', label: '@Zoë' });
equal(excerpt(mention), { blocks: mention, complete: true });
const around = [{ text: 'é', marks: ['bold'] }, mention[0].runs[1], { text: '中', marks: ['bold'] }];
// The marker takes one unit even when its label has no room left.
const chipIn = (room, label) => excerpt([{ runs: [
  { text: 'a'.repeat(VIEW_LIMIT - 97 - room) }, { ...around[1], label },
] }]);
for (const [room, expected] of [[0, ''], [1, ''], [2, '🌍'], [3, '🌍!']]) {
  const chip = chipIn(room, '🌍!');
  equal(chip.blocks[0].runs[1], { ...around[1], label: expected });
  equal(chip.complete, room === 3);
}
equal(viewNotice(1, chipIn(0, '🌍!')),
  'Too large to show in full. Paragraphs shown: 1 of 1. The saved document is complete.');
const longChip = { ...around[1], label: 'L'.repeat(VIEW_LIMIT) };
const clipped = excerpt([{ runs: [around[1], longChip, around[2]] }]);
equal(clipped.complete, false);
equal(clipped.blocks[0].runs.map(run => run.text), ['\ufffc', '\ufffc']);
equal(clipped.blocks[0].runs[1].label.length, VIEW_LIMIT - 3 * 32 - 2 - '@Zoë'.length);
equal(longChip.label.length, VIEW_LIMIT);
// A caret after the chip counts only its marker, even when the label filled the view.
const followed = excerpt([{ runs: [longChip, { text: 'after' }] }], { block: 0, end: 3 });
equal(followed.blocks[0].runs.map(run => run.text), ['\ufffc', 'af']);

const poll = viewModel(samples.find(item => item.name === 'Poll and reply').source);
equal([poll[0].kind, poll[0].label, poll[1].kind], ['app.poll', 'Where should we meet?', 'paragraph']);
equal(poll[0].children.map(child => child.kind), ['paragraph', 'app.map']);
equal(poll[0].children[0].runs, [{ text: 'The café by the bridge.' }]);
equal(poll[0].children[1].label, 'Riverside café');
equal(excerpt(poll), { blocks: poll, complete: true });
const bare = viewModel('{"blocks":[{"id":"x","kind":"note"}]}');
equal(bare[0].label, undefined);
equal(viewModel('{"blocks":[{"id":"x","kind":"note","label":"note"}]}')[0].label, 'note');
equal(viewNotice(1, excerpt(bare)), '');
const cutLabel = excerpt([{ ...bare[0], label: '😀'.repeat(VIEW_LIMIT) }]);
equal(cutLabel.complete, false);
equal(cutLabel.blocks[0].label.length < VIEW_LIMIT, true);
equal(cutLabel.blocks[0].label.endsWith('😀'), true);
// A paragraph leaves `room` in the view for a box, which costs 32 for itself, 32 and its kind for
// the line naming the kind, and 32 and its text for a label it has.
const boxIn = (room, label) => {
  const { blocks, complete } = excerpt([...plain('x'.repeat(VIEW_LIMIT - 64 - room)), { ...bare[0], label }]);
  return [blocks[1].label, complete];
};
for (const room of [1, 67, 68, 69]) equal(boxIn(room), [undefined, true]);
for (const label of ['Lunch', 'note', '🌍🌍']) {
  const whole = 100 + label.length;
  equal(boxIn(whole + 1, label), [label, true]);
  equal(boxIn(whole, label), [label, true]);
  equal(boxIn(whole - 1, label), [cut(label, label.length - 1), false]);
  for (const room of [100, 68, 1]) equal(boxIn(room, label), ['', false]);
}
equal(boxIn(101, '🌍🌍'), ['', false]);
// No room at all is no text, however long the label.
equal(boxIn(1, 'L'.repeat(200)), ['', false]);
const cutChildren = excerpt([{ ...bare[0], children: Array(50000).fill(bare[0]) }]);
equal(cutChildren.complete, false);
equal(cutChildren.blocks[0].children.length < 1000, true);
equal(viewNotice(1, cutChildren),
  'Too large to show in full. Only the start is shown. The saved document is complete.');
// A label takes its length from what follows it.
const afterLabel = excerpt([{ ...bare[0], label: 'L'.repeat(1000) }, ...plain('x'.repeat(VIEW_LIMIT))]);
equal(afterLabel.blocks[1].runs[0].text.length, VIEW_LIMIT - 100 - 1000 - 64);
// Nothing after a cut is shown: not a box's children, not the next block at any level.
const note = (runs, ...children) => ({ ...bare[0], runs, children });
const longRun = [{ text: 'x'.repeat(2 * VIEW_LIMIT) }];
const cutBox = excerpt([note(longRun, ...plain('child')), ...plain('after')]);
equal([cutBox.blocks.length, cutBox.blocks[0].runs[0].text.length, cutBox.blocks[0].children],
  [1, VIEW_LIMIT - 100, []]);
const cutChild = excerpt([note([], { ...plain('')[0], kind: 'paragraph', runs: longRun }, ...plain('next')),
  ...plain('after')]);
equal([cutChild.blocks.length, cutChild.blocks[0].children.length], [1, 1]);
equal(excerpt(plain('x'.repeat(2 * VIEW_LIMIT), 'after')).blocks.length, 1);
// Nor is the rest of a cut paragraph.
const cutRun = excerpt([{ runs: [...longRun, { text: 'b', marks: ['bold'] }] }]);
equal(cutRun.blocks[0].runs, [{ text: 'x'.repeat(VIEW_LIMIT - 64) }]);
// A paragraph cut to nothing is left out. A box is kept, since the line naming its kind is shown.
const nearlyFull = room => plain('x'.repeat(VIEW_LIMIT - 64 - room));
const leftOut = excerpt([...nearlyFull(10), ...plain('never shown')]);
equal(leftOut.blocks.length, 1);
equal(viewNotice(2, leftOut), 'Too large to show in full. Paragraphs shown: 1 of 2. The saved document is complete.');
// The notice counts every run of the last paragraph shown, and no other paragraph.
const rest = [{ text: 'x'.repeat(2 * VIEW_LIMIT), marks: ['bold'] }];
equal(viewNotice(1, excerpt([{ runs: [{ text: 'é'.repeat(1000) }, ...rest] }])),
  'Too large to show in full. Paragraphs shown: 1 of 1, the last one cut at byte 66,440. The saved document is complete.');
equal(viewNotice(2, excerpt([...plain('é'), { runs: rest }])),
  'Too large to show in full. Paragraphs shown: 2 of 2, the last one cut at byte 65,407. The saved document is complete.');
// A box past the end of the view still makes a count of paragraphs wrong.
equal(viewNotice(2, excerpt([{ runs: rest }, note([])])),
  'Too large to show in full. Only the start is shown. The saved document is complete.');
const emptied = excerpt([...nearlyFull(80), note([{ text: 'cut' }])]);
equal([emptied.blocks.length, emptied.blocks[1].runs, emptied.complete], [2, [], false]);
// The view extends to the caret, not to other paragraphs.
equal(excerpt([...nearlyFull(40), ...plain('y'.repeat(500))], { block: 0, end: 500 }).blocks.length, 1);
// The caret's block number counts top-level blocks, so a child with the same number is cut as usual.
const full = VIEW_LIMIT - 64 - 100;
const collide = excerpt([...nearlyFull(100), note([], ...plain('y'.repeat(500)))], { block: 0, end: full });
equal([collide.blocks[0].runs[0].text.length, collide.blocks[1].children, collide.complete], [full, [], false]);

const handle = load((await read('../proof/fixture/input.json')).toString());
const before = save(handle);
const refusals = [
  codes.DECODE_MALFORMED_JSON, codes.DECODE_NEWER_VERSION, codes.DECODE_OLDER_VERSION,
  codes.DECODE_DUPLICATE_ID, codes.DECODE_UNEXPECTED_MEMBER, codes.DECODE_BLOCK_TOO_DEEP, codes.DECODE_JSON_TOO_DEEP,
  codes.DECODE_MISSING_MEMBER, codes.DECODE_INVALID_CONTENT, codes.DECODE_INVALID_ATTRIBUTE,
  codes.DECODE_INVALID_ATTRIBUTE, codes.DECODE_MISSING_MEMBER,
];
equal(invalid.length, refusals.length);
for (const [index, { source }] of invalid.entries()) {
  const result = bridge.load(encode(source));
  equal(result.status, refusals[index]);
  equal(result.offset, [49, 45, 45, 218, 135, 10264, 128, 117, 195, 149, 146, 318][index]);
  if (result.status === codes.DECODE_NEWER_VERSION || result.status === codes.DECODE_OLDER_VERSION) {
    equal(result.offset, 45);
    equal(JSON.parse(source).version, result.status === codes.DECODE_NEWER_VERSION ? 2 : 0);
  }
  if (result.status === codes.DECODE_DUPLICATE_ID) {
    equal(toIndex(source, result.offset), source.lastIndexOf('"note"'));
  }
  if (result.status === codes.DECODE_UNEXPECTED_MEMBER) {
    equal(toIndex(source, result.offset), source.indexOf('[', source.indexOf('"children"')));
  }
  if (result.status === codes.DECODE_BLOCK_TOO_DEEP) {
    equal(toIndex(source, result.offset), source.lastIndexOf('{'));
  }
  // Refused samples must never reach the renderer. The prior view is still current.
  equal(viewModel(save(handle)), viewModel(before));
}
equal(bridge.load(encode('{"é":')), { status: codes.DECODE_MALFORMED_JSON, offset: 6 });
equal(bridge.load(encode('')), { status: codes.DECODE_MALFORMED_JSON, offset: 0 });
equal(bridge.load(new Uint8Array(16777217)), { status: codes.DECODE_DOCUMENT_TOO_LARGE, offset: 16777216 });
const at = (id, offset = 0, place = codes.PLACE_OFFSET) => ({ id, place, offset });
const start = at('title'), end = at('title', 5);
const type = (h, value) => bridge.run(h, codes.COMMAND_INSERT_TEXT, 0, encode(value));
const selection = (anchor, head = anchor) => success({ anchor, head });
equal(bridge.selection(handle), { status: codes.NO_SELECTION });
equal(bridge.run(handle, codes.COMMAND_INSERT_TEXT, 0, Uint8Array.of(0xff)), codes.INVALID_UTF8);
equal(bridge.run(handle, codes.COMMAND_TOGGLE_MARK, 99), codes.INVALID_MARK);
equal(bridge.run(handle, codes.COMMAND_DELETE_FORWARD), codes.COMMAND_NO_SELECTION);
equal(bridge.select(handle, at('title', 4)), codes.POSITION_NOT_SCALAR_BOUNDARY);
equal(bridge.select(handle, start, at('poll')), codes.POSITION_NOT_TEXT);
equal(bridge.select(handle, start, at('answer')), codes.POSITION_INERT_ANCESTOR);
equal(bridge.select(handle, at('missing')), codes.POSITION_UNKNOWN_BLOCK);
equal(bridge.select(handle, at('title', 500)), codes.POSITION_OFFSET_OUT_OF_RANGE);
equal(bridge.select(handle, end, start), OK);
equal(bridge.selection(handle), selection(end, start));
equal(bridge.coverage(handle, MARK_BOLD), success(codes.COVERAGE_ACTIVE));
equal(bridge.coverage(handle, MARK_ITALIC), success(codes.COVERAGE_INACTIVE));
equal(bridge.selectAll(handle), success(1));
equal(bridge.selectAll(handle), success(0));
equal(bridge.selection(handle), selection(start, at('poll', 0, codes.PLACE_AFTER)));
equal(bridge.coverage(handle, MARK_BOLD), success(codes.COVERAGE_MIXED));
equal(bridge.move(handle, codes.MOTION_DOCUMENT, codes.WAY_BACKWARD, 0), success(1));
equal(bridge.selection(handle), selection(start));
equal(save(handle), before);

const model = viewModel(before);
const elements = model.map((block, i) => ({
  dataset: { block: i }, children: block.runs.map(({ text }) => ({ firstChild: {}, textContent: text })),
}));
const view = { children: elements };
const map = mapping(view, model, bridge, handle);
equal(map.point(start), [elements[0].children[0].firstChild, 0]);
equal(map.point(end), [elements[0].children[0].firstChild, 4]);
equal(map.point(at('gap')), [elements[1], 0]);
equal(map.point(first(model[3])), [view, 3]);
equal(map.point(at('poll', 0, codes.PLACE_AFTER)), [view, 4]);
equal(map.point(at('title', 15)), [elements[0].children[1].firstChild, 1]);
equal(map.point(at('title', 16)), [elements[0].children[2].firstChild, 1]);
equal(mapping({ children: [] }, model, bridge, handle).point(end), null);
function copiedText(handle, anchor, head) {
  equal(bridge.select(handle, anchor, head), OK);
  const result = bridge.copy(handle);
  equal(result.status, OK);
  return result.clip ? decode(result.clip.text) : '';
}
equal(copiedText(handle, at('poll', 0, codes.PLACE_AFTER), end), '🌍é@Zoë fin\n\nمرحبا\nCafé\nvote');
equal(copiedText(handle, at('title', 15), end), '🌍é@Zoë');
equal(copiedText(handle, at('title', 15), at('title', 16)), ' ');
equal(copiedText(handle, start, end), 'Café');
const clipboardDoc = JSON.stringify({ format: 'bloodyrichtext', version: 1, blocks: [
  { id: 'first', kind: 'paragraph', content: [{ kind: 'tag' }, { text: 'text' }, { kind: 'break' }] },
  { id: 'rule', kind: 'divider' },
  { id: 'note', kind: 'app.note', label: 'Lunch' },
  { id: 'last', kind: 'code', content: [{ text: 'αβ' }] },
] });
const clip = load(clipboardDoc);
const copy = (anchor, head) => copiedText(clip, anchor, head);
const beforeRule = at('rule', 0, codes.PLACE_BEFORE);
const afterRule = at('rule', 0, codes.PLACE_AFTER);
const beforeNote = at('note', 0, codes.PLACE_BEFORE);
const afterNote = at('note', 0, codes.PLACE_AFTER);
equal(copy(at('first'), at('last', 2)), 'tagtext\n\n---\nLunch\nα');
equal(copy(beforeRule, afterNote), '---\nLunch');
equal(copy(afterNote, beforeRule), '---\nLunch');
equal(copy(beforeNote, afterRule), '');
equal(copy(afterNote, beforeNote), 'Lunch');
equal(copy(afterRule, at('last', 2)), 'Lunch\nα');
equal(copy(at('first', 3), beforeRule), 'text\n');
equal(copy(at('first', 3), at('first', 7)), 'text');
equal(bridge.free(clip), OK);
equal(bridge.select(handle, at('gap')), OK);
equal(bridge.seed(handle, encode('web')), OK);
equal(type(handle, '<b>'), OK);
equal(viewModel(save(handle))[1].runs, [{ text: '<b>' }]);
equal(bridge.closeGroup(handle), OK);
equal(type(handle, '!'), OK);
equal(bridge.undo(handle), success(1));
equal(bridge.history(handle), success({ undo: true, redo: true }));
equal(bridge.redo(handle), success(1));
equal(bridge.run(handle, codes.COMMAND_SPLIT_BLOCK), OK);
equal(bridge.selection(handle), selection(at('web-0')));
equal(bridge.begin(handle), OK);
equal(bridge.composing(handle), success(1));
equal(bridge.update(handle, encode('test')), OK);
equal(bridge.history(handle), success({ undo: false, redo: false }));
equal(bridge.undo(handle), { status: codes.HISTORY_COMPOSING });
equal(bridge.cancel(handle), success(1));
equal(bridge.composing(handle), success(0));
equal(bridge.begin(handle), OK);
equal(bridge.update(handle, encode('中')), OK);
equal(bridge.commit(handle), success(1));
equal(viewModel(save(handle))[2].runs, [{ text: '中' }]);
equal(bridge.free(handle), OK);
for (const method of ['free', 'closeGroup', 'begin']) equal(bridge[method](handle), codes.INVALID_HANDLE);
for (const method of ['selection', 'save', 'history', 'undo', 'redo', 'commit', 'composing', 'cancel', 'selectAll']) {
  equal(bridge[method](handle), { status: codes.INVALID_HANDLE });
}
equal(type(handle, 'x'), codes.INVALID_HANDLE);

// The two byte views and the envelope come from the same selected range.
{
  const { FLAVOUR_FRAGMENT: fragment, FLAVOUR_HTML: html, FLAVOUR_TEXT: text } = codes;
  const content = [{ text: 'Café', marks: ['bold'] }, { text: 'B', marks: [{ kind: 'link', attrs: { href: '/private' } }] }];
  const doc = { format: 'bloodyrichtext', version: 1, blocks: [{ id: 'a', kind: 'paragraph', content }] };
  const h = load(JSON.stringify(doc));
  const before = save(h);
  equal(bridge.cut(h), { status: codes.COMMAND_NO_SELECTION });
  equal(bridge.copy(h), { status: OK, clip: null });
  equal(bridge.select(h, at('a')), OK);
  equal(bridge.cut(h), { status: codes.COMMAND_NOTHING_TO_CHANGE });
  equal(bridge.copy(h), { status: OK, clip: null });
  equal(bridge.select(h, at('a'), at('a', 6)), OK);
  const result = bridge.copy(h);
  const envelope = { format: 'bloodyrichtext-fragment', version: 1, open_start: true, open_end: true, document: doc };
  const clip = { fragment: encode(JSON.stringify(envelope)), html: encode('<p><strong>Café</strong><a href="/private">B</a></p>'),
    text: encode('CaféB') };
  equal(result, { status: OK, clip, losses: {}, htmlLosses: {} });
  equal(save(h), before);
  equal(bridge.begin(h), OK);
  equal(bridge.cut(h), { status: codes.COMMAND_COMPOSING });
  equal(bridge.cancel(h), success(1));
  equal(bridge.setReadOnly(h, true), OK);
  equal(bridge.copy(h), result);
  equal(bridge.cut(h), { status: codes.READ_ONLY });
  equal(bridge.paste(h, clip), { status: codes.READ_ONLY, mask: 7 });
  equal(save(h), before);
  equal(bridge.setReadOnly(h, false), OK);
  equal(bridge.cut(h), result);
  equal(JSON.parse(save(h)).blocks, [{ id: 'a', kind: 'paragraph' }]);
  equal(bridge.undo(h), success(1));
  equal(save(h), before);
  const other = bridge.create().handle;
  for (const [mask, flavour] of [null, fragment, html, fragment, text, fragment, html, fragment].entries()) {
    const parts = { fragment: mask & fragment ? clip.fragment : null, html: mask & html ? clip.html : null,
      text: mask & text ? clip.text : null };
    const paste = bridge.paste(other, parts);
    if (!mask) {
      equal(paste, { status: codes.COMMAND_NOTHING_TO_CHANGE, mask });
      continue;
    }
    equal(paste, { status: OK, mask, flavour, losses: {} });
    equal(JSON.parse(save(other)).blocks[0].content, flavour === text ? [{ text: 'CaféB' }] : content);
    if (mask === 7) {
      equal(exchangeLog('paste', paste, parts),
        `state_paste(mask=7, flavour=editor fragment, fragment=${clip.fragment.length} bytes, html=${clip.html.length} bytes, text=6 bytes)`);
    }
    equal(bridge.undo(other), success(1));
  }
  equal(bridge.paste(other, { fragment: encode('bad'), html: encode(''), text: clip.text }),
    { status: OK, mask: 7, flavour: text, losses: {} });
  for (const [key, mask] of [['fragment', fragment], ['text', text]]) {
    equal(bridge.paste(other, { [key]: encode('') }), { status: codes.COMMAND_NOTHING_TO_CHANGE, mask });
  }
  equal(bridge.paste(other, { html: encode('') }), { status: codes.COMMAND_NOTHING_TO_CHANGE, mask: html });
  const tooLarge = new Uint8Array(16777217);
  equal(bridge.paste(other, { text: tooLarge }), { status: codes.PASTE_TOO_LARGE, mask: text });
  const prior = save(other);
  for (const [data, status] of [[tooLarge, codes.HTML_TOO_LARGE], [Uint8Array.of(255), codes.HTML_NOT_UTF8],
    [encode('<div>'.repeat(257)), codes.HTML_TOO_DEEP]]) {
    equal(bridge.importHTML(other, data), { status });
    equal(save(other), prior);
  }
  const sample = encode('<script>x</script><img><img>' + '<custom></custom>'.repeat(3) +
    '<p>a</p>' + '<table></table>'.repeat(3) + '<table><tr><td>B</td></tr></table>' +
    '<a href="javascript:x"></a>'.repeat(4) + '<a href="javascript:x">C</a>');
  equal(bridge.importHTML(other, sample), { status: OK,
    losses: { script: 1, embed: 2, element: 3, table: 4, unsafe_url: 5 } });
  equal(bridge.exportDocument(other, text), { status: OK, data: encode('a\nB\nC'), losses: {} });
  equal(bridge.exportDocument(other, fragment), { status: codes.INVALID_FLAVOUR });
  const paragraph = { id: 'p', kind: 'paragraph', content: [
    { text: 'A', marks: ['app.mark', { kind: 'link', attrs: { href: 'javascript:x' } }] },
    { kind: 'app.node', label: 'Tag' }, { kind: 'app.node', label: 'Tag' },
  ] };
  const blocks = [paragraph, ...['u', 'v', 'w'].map(id => ({ id, kind: 'app.card', label: 'Card' }))];
  equal(bridge.replace(other, encode(JSON.stringify({ ...doc, blocks }))), { status: OK });
  equal(bridge.selectAll(other), success(1));
  const snapshot = [save(other), bridge.change(other), bridge.selection(other)];
  const copied = bridge.copy(other);
  equal(copied.losses, { unsafe_url: 1 });
  equal(copied.htmlLosses, { unknown_mark: 1, unknown_node: 2, unknown_block: 3 });
  equal(exchangeLog('copy', copied),
    `state_copy(fragment=${copied.clip.fragment.length} bytes, html=${copied.clip.html.length} bytes, ` +
    'text=22 bytes, unsafe_url=1, html.unknown_mark=1, html.unknown_node=2, html.unknown_block=3)');
  equal(exchangeLog('paste', { mask: 0 }), 'state_paste(mask=0)');
  equal(exchangeLog('paste', { mask: html, losses: { embed: 0 }, htmlLosses: { script: 0 } },
    { fragment: null, html: encode(''), text: null }), 'state_paste(mask=2, html=0 bytes)');
  equal(describeLosses({ script: 0, embed: 2, element: 0 }), 'Skipped 2 embedded objects.');

  equal(bridge.exportDocument(other, html), { status: OK, data: encode('<p>ATagTag</p>' + '<p>Card</p>'.repeat(3)),
    losses: { ...copied.losses, ...copied.htmlLosses } });
  equal(bridge.exportDocument(other, text), { status: OK, data: encode('ATagTag' + '\nCard'.repeat(3)), losses: {} });
  equal([save(other), bridge.change(other), bridge.selection(other)], snapshot);
  equal(bridge.setPolicy(h, codes.FEATURE_HEADING | codes.FEATURE_BOLD | codes.FEATURE_LINK, 0), OK);
  equal(bridge.paste(h, { html: encode('<h1><b>A</b></h1><h2><a href="/x">B</a></h2><h3><a href="/y">C</a></h3>') }),
    { status: OK, mask: html, flavour: html, losses: { disabled_mark: 1, disabled_link: 2, disabled_block: 3 } });
  equal(bridge.importHTML(h, encode('<pre>code</pre>')), { status: OK, losses: {} });
  equal(bridge.select(h, at('f1')), OK);
  equal(bridge.paste(h, { html: encode('<p>a</p><p>b</p>') }).losses, { code_target: 2 });
  // The proof feature masks cannot disable extensions.
  equal(lossKinds.map(([key]) => key), ['script', 'embed', 'element', 'table', 'unsafe_url', 'unknown_mark',
    'unknown_node', 'unknown_block', 'disabled_mark', 'disabled_link', 'disabled_block', 'disabled_extension', 'code_target']);
  equal(lossKinds.length * 4, codes.LOSS_RECORD_BYTES);
  // Written out, so a wrong word in the table cannot agree with itself.
  for (const [kind, one, two] of [
    ['script', 'Skipped 1 script or style.', 'Skipped 2 scripts or styles.'],
    ['embed', 'Skipped 1 embedded object.', 'Skipped 2 embedded objects.'],
    ['element', 'Flattened 1 unsupported element.', 'Flattened 2 unsupported elements.'],
    ['table', 'Flattened 1 table.', 'Flattened 2 tables.'],
    ['unsafe_url', 'Removed 1 unsafe link.', 'Removed 2 unsafe links.'],
    ['unknown_mark', 'Removed 1 unrecognized mark.', 'Removed 2 unrecognized marks.'],
    ['unknown_node', 'Flattened 1 unrecognized inline node.', 'Flattened 2 unrecognized inline nodes.'],
    ['unknown_block', 'Flattened 1 unrecognized block.', 'Flattened 2 unrecognized blocks.'],
    ['disabled_mark', 'Removed 1 disabled mark.', 'Removed 2 disabled marks.'],
    ['disabled_link', 'Removed 1 disabled link.', 'Removed 2 disabled links.'],
    ['disabled_block', 'Flattened 1 disabled block.', 'Flattened 2 disabled blocks.'],
    ['disabled_extension', 'Skipped 1 disabled extension.', 'Skipped 2 disabled extensions.'],
    ['code_target', 'Flattened 1 block for code.', 'Flattened 2 blocks for code.'],
  ]) equal([1, 2].map(n => describeLosses({ [kind]: n })), [one, two]);
  equal(describeLosses({ disabled_extension: 2, code_target: 1 }), 'Skipped 2 disabled extensions. Flattened 1 block for code.');
  equal([describeLosses({}), describeLosses(undefined)], ['', '']);
  equal(bridge.free(h), OK);
  equal(bridge.free(other), OK);
}

equal(bridge.version, 7);
for (const [kinds, type, menu, tasks] of [
  [['paragraph'], 'paragraph', 'paragraph', false],
  [['quote', 'quote'], 'quote', 'quote', false],
  [['heading_1', 'heading_1'], 'heading_1', 'heading_1', false],
  [['heading_1', 'heading_6'], 'mixed', 'mixed', false],
  [['code', 'task', 'code'], 'mixed', 'mixed', true],
  [['bullet'], 'bullet', 'mixed', false],
  [['numbered', 'numbered'], 'numbered', 'mixed', false],
  [['task', 'task'], 'task', 'mixed', true],
  [['divider'], 'divider', 'mixed', false],
  [['unknown'], 'unknown', 'mixed', false],
  [[], 'none', 'mixed', false],
]) {
  const blocks = kinds.map(name => ({ kind: name.split('_')[0], attrs: { level: Number(name.at(-1)) } }));
  const index = new Map([['a', 0], ['b', blocks.length - 1]]);
  for (const [anchor, head] of [['a', 'b'], ['b', 'a']]) {
    const range = blocks.length ? { anchor: at(anchor), head: at(head) } : null;
    const state = blockState(blocks, index, range);
    equal(state, { type, menu, tasks });
    for (const list of ['bullet', 'numbered', 'task']) {
      equal(listTarget(state.type, list), list === type ? 'paragraph' : list);
    }
  }
}
for (const [i, type] of ['paragraph', 'quote', 'code', 'divider', 'bullet', 'numbered', 'task'].entries()) {
  equal(blockCode(type), i + 1);
}
for (let n = 1; n <= 6; n++) equal(blockCode('heading_' + n), 10 + n);
equal([...originName], [[0, 'none'], [1, 'command'], [2, 'transaction'], [3, 'composition'], [4, 'undo'], [5, 'redo'], [6, 'host']]);
for (const disabled of [0, 1, 3401, 8191]) {
  for (const hidden of [0, 2, 5602, 8191]) {
    const rows = switches({ disabled, hidden });
    equal(rows.length, 13);
    for (const [i, row] of rows.entries()) equal([row.enabled, row.shown], [!(disabled & (1 << i)), !(hidden & (1 << i))]);
    equal(masks(rows), { disabled, hidden });
  }
}
equal(blockState([{ kind: 'heading_1' }], new Map([['title', 0]]), selection(start).value).menu, 'mixed');
const caret = selection(start).value, range = selection(start, end).value;
for (const [place, link, mode] of [
  [caret, null, 'insert'], [range, null, 'set'], [null, null, 'set'],
  [caret, { destination: '/x' }, 'edit'], [range, { destination: null }, 'edit'],
]) equal(linkMode(place, link), mode);
for (const mac of [true, false]) {
  const mod = mac ? { metaKey: true } : { ctrlKey: true };
  equal(keyAction({ key: 'k', ...mod }, mac), 'link');
  for (const n of ['1', '2', '3', '4', '5', '6']) equal(keyAction({ key: n, ...mod, altKey: true }, mac), 'heading_' + n);
  for (const event of [{ key: '0', ...mod, altKey: true }, { key: '1', altKey: true }, { key: '2', ...mod }]) {
    equal(keyAction(event, mac), undefined);
  }
}

const { handle: session, status: created } = bridge.create();
equal(created, OK);
equal(bridge.selection(session), selection(at('b-0')));
equal(bridge.policy(session), success({ disabled: 0, hidden: 0 }));
equal(bridge.revision(session), success({ revision: 0n, origin: codes.ORIGIN_NONE }));
equal(bridge.link(session), success(null));
for (const [destination, size] of [['/here', 5], ['/café', 6], ['/🌏', 5]]) {
  const { param, data } = insertLink(destination, 'Zoë');
  equal([param, data], [size, encode(destination + 'Zoë')]);
  equal(bridge.run(session, codes.COMMAND_INSERT_LINK, param, data), OK);
  equal(bridge.link(session), success({ start: 0, end: 4, destination }));
  equal(bridge.undo(session), success(1));
}
equal(bridge.setPolicy(session, 2, 5), OK);
equal(bridge.setPolicy(session, 8192, 0), codes.INVALID_FEATURE);
for (const method of ['replace', 'hostUpdate']) {
  equal(bridge[method](session, encode('[')), { status: codes.DECODE_MALFORMED_JSON, offset: 1 });
  equal(bridge[method](0n, encode(samples[0].source)), { status: codes.INVALID_HANDLE });
}
equal(bridge.replace(session, encode(samples[0].source)), { status: OK });
equal(bridge.selection(session), { status: codes.NO_SELECTION });
equal(bridge.hostUpdate(session, encode(samples[0].source)), { status: OK, changed: false });
equal(bridge.hostUpdate(session, encode(samples[1].source)), { status: OK, changed: true });
equal(bridge.policy(session), success({ disabled: 2, hidden: 5 }));
equal(bridge.revision(session), success({ revision: 1n, origin: codes.ORIGIN_HOST }));
equal(bridge.select(session, at('try', 54)), OK);
equal(bridge.link(session), success({ start: 53, end: 70, destination: null }));
equal(bridge.free(session), OK);
for (const method of ['policy', 'revision', 'link']) equal(bridge[method](session), { status: codes.INVALID_HANDLE });

// Render a real task, then round-trip every boundary through the same mapping as a paragraph.
for (const checked of [true, false]) {
  const attrs = checked ? { checked } : undefined;
  const text = 'aé中🌍';
  const json = JSON.stringify({ format: 'bloodyrichtext', version: 1, blocks: [
    { id: 't', kind: 'task', attrs, content: [{ text }] }, { id: 'empty', kind: 'task' },
  ] });
  const task = load(json), blocks = viewModel(json);
  const element = tag => ({
    tag, dataset: {}, children: [], style: { setProperty() {} },
    setAttribute(name, value) { this[name] = value; },
    append(...nodes) {
      for (const node of nodes) {
        node.parentNode = this;
        this.children.push(node);
        this.lastElementChild = node;
      }
    },
    set textContent(value) { this.firstChild = { parentNode: this, text: value }; },
    get textContent() { return this.firstChild?.text ?? this.children.map(node => node.textContent).join(''); },
  });
  const view = element('view');
  view.contains = node => Boolean(node);
  view.replaceChildren = fragment => view.append(...fragment.children);
  globalThis.document = {
    createElement: element, createDocumentFragment: element,
    createRange: () => ({
      setStart() {}, setEnd(node, offset) { this.prefix = node.text.slice(0, offset); },
      toString() { return this.prefix; },
    }),
  };
  try {
    renderDocument(view, blocks);
    const [box, paragraph] = view.children[0].children;
    equal([box.tag, box.type, box.checked, box['aria-label']], ['input', 'checkbox', checked, 'Done: ' + text]);
    equal(view.children[1].children[0]['aria-label'], 'Task');
    equal([paragraph.tag, paragraph.textContent, paragraph.children.length], ['p', text, 1]);
    const map = mapping(view, blocks, bridge, task);
    for (const [index, byte] of [[0, 0], [1, 1], [2, 3], [3, 6], [5, 10]]) {
      const [node, offset] = map.point(at('t', byte));
      equal(node === paragraph.children[0].firstChild, true);
      equal(offset, index);
      equal(map.capture({ anchorNode: node, focusNode: node, anchorOffset: offset, isCollapsed: true }),
        selection(at('t', byte)).value);
    }
    equal(mapping({ children: [] }, blocks, bridge, task).point(at('t')), null);
  } finally {
    delete globalThis.document;
  }
  equal(bridge.free(task), OK);
}

equal([...statusWord.values()], ['CONFIRMED', 'EDITED', 'PENDING', 'LOCAL DRAFT', 'FAILED', 'CONFLICTED']);
equal([...statusWord.keys()], [1, 2, 3, 4, 5, 6]);
equal([...failureWord], [[0, 'none'], [1, 'error'], [2, 'timeout'], [3, 'interrupted']]);
equal([...closeWarning], [[0, 'nothing to lose'], [1, 'a draft holds the edits'], [2, 'edits would be lost']]);
const exact = '9007199254740993';
const largeChange = { epoch: '4', base: '9007199254740990', revision: exact, origin: codes.ORIGIN_UNDO };
equal(changeId(largeChange), '4.' + exact);
equal(explanation({ status: codes.STATUS_PENDING, attempt: exact }), 'Save 9007199254740993 is in flight.');
equal(eventLine({ ...largeChange, count: '3' }, 234), 'undo · 9007199254740990 → 9007199254740993 · epoch 4 ×3 · 234 ms');
equal(eventLine({ ...largeChange, count: '1' }, 0), 'undo · 9007199254740990 → 9007199254740993 · epoch 4 · 0 ms');
for (const [at, due, expected] of [[null, false, 'not due'], [0n, true, 'due now'],
  [1205n, false, 'due in 1.2 s'], [6n, false, 'due in 0.1 s']]) equal(dueSentence({ due, at }, 5), expected);

const blank = encode('{"format":"bloodyrichtext","version":1,"blocks":[]}');
function loads(data) {
  const { status, handle } = bridge.load(data);
  if (status === OK) equal(bridge.free(handle), OK);
  return status === OK;
}
const remote = newerVersion(blank, loads);
const elsewhere = id => ({ id, kind: 'paragraph', content: [{ text: 'Edited elsewhere.' }] });
const nestedServer = encode(JSON.stringify({ ...JSON.parse(decode(blank)), blocks: [
  { id: 'group', kind: 'group', children: [elsewhere('server-1')] },
] }));
for (const [data, id] of [[blank, 'server-1'], [remote, 'server-2'], [nestedServer, 'server-2']]) {
  const result = newerVersion(data, loads);
  const expected = JSON.parse(decode(data));
  expected.blocks.push(elsewhere(id));
  equal(JSON.parse(decode(result)), expected);
  const loaded = load(decode(result));
  equal(save(loaded), decode(result));
  equal(bridge.free(loaded), OK);
}

function localStore() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, text) => values.set(key, text),
    removeItem: key => values.delete(key),
  };
}

function simulation() {
  let now = 10, attempt = '0', id = null;
  const pending = new Map(), reports = [], log = [];
  const clock = {
    now: () => now,
    set(action, delay) { pending.set(action, now + delay); return action; },
    clear: action => pending.delete(action),
  };
  const change = { epoch: '3', revision: '4', queued: 0 };
  const fake = {
    change: () => success(change),
    documentId: () => success(id),
    setDocumentId(h, value) { id = value; return OK; },
    save: () => ({ status: OK, data: remote.slice() }),
    load: bridge.load, free: bridge.free,
    saveBegin() { attempt = exact; return success({ ...change, attempt, key: '1' }); },
    saveRestart: () => OK,
    saveBase: () => success('r1'),
    draft: () => ({ status: OK, data: remote }),
    discardDraft: () => OK,
    draftCheck: () => success(codes.VERDICT_FOREIGN),
    saveStatus: () => success({ attempt }),
    saveFinish(h, number, code) {
      reports.push([now, number, code]);
      const applied = Number(attempt === number);
      attempt = '0';
      return success(applied);
    },
    saveDraft: () => success(1),
    saveCopy: () => success(1),
    takeChange: () => success(null),
    saveDue: () => success({ at: null, due: false }),
  };
  const local = localStore();
  const host = simulatedHost(fake, 1n, clock, (text, status) => log.push([text, status]), () => local);
  host.replaced(blank);
  return {
    host, fake, log, reports, times: () => [...pending.values()],
    fire(time) {
      const action = pending.keys().next().value;
      equal(pending.get(action), time);
      pending.delete(action);
      now = time;
      action();
    },
  };
}

{
  const { host, fake, log } = simulation();
  host.name('café');
  host.name(null);
  fake.setDocumentId = () => codes.INVALID_DOCUMENT_ID;
  host.name('private'.repeat(40));
  equal(log, [
    ['state_set_document_id(1, 5 bytes)', OK],
    ['state_set_document_id(0, 0 bytes)', OK],
    ['state_set_document_id(1, 280 bytes)', codes.INVALID_DOCUMENT_ID],
  ]);
}

for (const [plan, outcome, stored] of [
  ['succeeds', codes.OUTCOME_CONFIRMED, remote], ['fails', codes.OUTCOME_ERROR, blank],
  ['times out', codes.OUTCOME_TIMEOUT, remote], ['conflicts', codes.OUTCOME_CONFLICTED, remote],
]) {
  const { host, times, fire, reports, log } = simulation();
  equal(host.begin(plan, 30), OK);
  equal(times(), [40]);
  equal(reports, []);
  equal(host.server?.data, plan === 'conflicts' ? remote : blank);
  fire(40);
  equal(reports, [[40, exact, outcome]]);
  equal(host.server?.data, stored);
  equal(host.read().draft, undefined);
  equal(log.at(-1), [`state_save_finish(${exact}, ${outcome})`, OK]);
  if (plan === 'times out') {
    fire(70);
    equal(reports[1], [70, exact, codes.OUTCOME_CONFIRMED]);
    equal(log.at(-1), [`state_save_finish(${exact}, 1) · stale report ignored`, OK]);
  }
  equal(times(), []);
}
{
  const { host, times, reports, fake } = simulation();
  host.interrupt();
  equal(reports, []);
  host.begin('succeeds', 0);
  host.interrupt();
  equal(times(), []);
  equal(reports, [[10, exact, codes.OUTCOME_INTERRUPTED]]);
  equal(host.server.data, blank);
  host.storeDraft();
  equal(host.read().draft.data, remote);
  equal(recordLine(host.read().draft), `none, state 3.4, ${remote.length} bytes`);
  host.copy();
  equal([host.id(), host.server.id, host.server.data], ['document-copy-1', 'document-copy-1', remote]);
  host.copy();
  equal(host.id(), 'document-copy-1-copy-2');
  host.name('🌐'.repeat(64));
  host.copy();
  equal(host.id(), '🌐'.repeat(62) + '-copy-3');
  host.begin('conflicts', 5);
  equal(host.server.data, newerVersion(remote, loads));
  equal(recordLine(host.server), `${host.id()}, server edit of state 3.4, ${host.server.data.length} bytes, revision r5`);
  host.interrupt();
  fake.saveBegin = () => ({ status: codes.SAVE_CONFLICTED });
  equal(host.begin('succeeds', 5), codes.SAVE_CONFLICTED);
  equal(times(), []);
}
{
  const { host, fire, fake } = simulation();
  // Trimming a full ID to append a suffix could recreate the original ID.
  host.name('x'.repeat(249) + '-copy-1');
  host.copy();
  equal(host.id(), 'x'.repeat(249) + '-copy-2');
  fake.saveBase = () => success(host.server.token);
  host.name('document-copy-3');
  host.begin('succeeds', 0);
  fire(10);
  host.name(null);
  host.copy();
  equal(host.id(), 'document-copy-4');
}
// Revisions are decimal text, where "10" sorts before "9".
for (const [written, drafted, kept] of [['9', '10', true], ['10', '9', false], ['10', '10', false]]) {
  const { host, fake, fire } = simulation();
  const { saveBegin } = fake;
  fake.saveBegin = () => success({ ...saveBegin().value, revision: written });
  fake.change = () => success({ epoch: '3', revision: drafted, queued: 0 });
  host.begin('succeeds', 0);
  host.storeDraft();
  fire(10);
  equal(Boolean(host.read().draft), kept);
}
{
  const { host, fake, times, fire } = simulation();
  const events = [{ ...largeChange, count: '3' }, { ...largeChange, count: '1' }];
  const lines = [];
  fake.takeChange = () => success(events.shift() ?? null);
  fake.saveDue = (h, now) => success({ at: 40n, due: now >= 40 });
  let began = 0;
  const read = () => host.read(line => lines.push(line), () => began++);
  equal(read().due, 'due in 0.1 s');
  read();
  equal(lines.length, 2);
  equal(times(), [40]);
  fake.saveDue = (h, now) => success({ at: 45n, due: now >= 45 });
  fire(40);
  equal(began, 0);
  read();
  fire(45);
  equal(began, 1);
  fake.saveDue = () => success({ at: 0n, due: true });
  read();
  equal(times(), [45]);
}

// The transport can deliver a write twice, out of order or from a new
// controller whose attempt numbers start over. The server sees all of it.
{
  const session = Symbol();
  const first = { session, key: '1', attempt: '9', data: blank };
  for (const [present, base, changes, expected] of [
    [false, null, {}, 'r1'], [false, 'r1', {}, null],
    [true, 'r1', { session: Symbol() }, 'r2'],
    [true, null, { attempt: '10' }, 'r2'],
    [true, 'stale', { attempt: '10', key: '2' }, null],
    [true, 'stale', { attempt: '10', session: Symbol() }, null],
    [true, 'stale', {}, 'r1'], [true, 'stale', { attempt: '8' }, null],
    [true, 'stale', { key: '2' }, null], [true, 'stale', { session: Symbol() }, null],
  ]) {
    const store = revisionStore();
    if (present) equal(store.deliver(null, first), 'r1');
    const write = { ...first, ...changes, data: remote };
    equal(store.deliver(base, write), expected);
    const accepted = expected && (!present || expected === 'r2');
    equal(store.find()?.data, accepted ? remote : present ? blank : undefined);
    equal(store.find()?.token, expected ?? (present ? 'r1' : undefined));
  }
  const store = revisionStore();
  equal(store.open({}, 'r17'), 'r17');
  equal(store.open({}, 'r17'), 'r18');
  equal(store.deliver('r17', first), null);
  // The next revision after the longest counter still fits the 256 bytes the core accepts.
  for (const [digits, opened, next] of [[254, 'r' + '9'.repeat(254), 'r1' + '0'.repeat(254)], [255, 'r1', 'r2']]) {
    const store = revisionStore();
    equal(store.open({}, 'r' + '9'.repeat(digits)), opened);
    equal(store.open({}), next);
    const h = bridge.create().handle;
    equal(bridge.takeChange(h, 0), success(null));
    equal(bridge.saveRestart(h, true, next, 0), OK);
    equal(bridge.free(h), OK);
  }
}

function demo(local = localStore()) {
  const client = createBridge(module);
  const h = client.load(blank).handle;
  const actions = new Set(), calls = [];
  const clock = {
    now: () => 42, clear: action => actions.delete(action),
    set(action) { actions.add(action); return action; },
  };
  const host = simulatedHost(client, h, clock, (...args) => calls.push(args), () => local);
  host.replaced(blank);
  function edit() {
    equal(client.hostUpdate(h, remote), { status: OK, changed: true });
    host.read(() => {});
    equal(client.select(h, at('server-1')), OK);
    typeHere('café');
  }
  function typeHere(text) {
    equal(client.run(h, codes.COMMAND_INSERT_TEXT, 0, encode(text)), OK);
    host.read(() => {});
  }
  return {
    host, client, h, edit, local, calls, typeHere,
    close: () => equal(client.free(h), OK),
    waiting: () => actions.size,
    fire() {
      const [action] = actions;
      equal(actions.delete(action), true);
      action();
    },
  };
}

for (const more of [false, true]) {
  const { host, edit, fire, typeHere, close, client, h } = demo();
  edit();
  equal(host.begin('times out', 1), OK);
  equal(host.read().key, '1');
  fire();
  equal([host.read().base, host.read().key, host.server.token], ['r1', null, 'r2']);
  if (more) typeHere('!');
  const expected = client.save(h).data;
  equal(decode(expected).includes('café!'), more);
  equal(host.begin('succeeds', 1), OK);
  equal([host.read().key, host.read().attempt], ['1', '2']);
  fire(); // Late confirmation for the first attempt.
  equal(host.status().status, codes.STATUS_PENDING);
  fire();
  equal(host.server.data, expected);
  equal([host.read().base, host.server.token, host.status().status], ['r3', 'r3', codes.STATUS_CONFIRMED]);
  close();
}

// A confirmation covers only a draft of the document that was saved.
for (const name of ['renamed', null]) {
  const { host, edit, fire, local, close } = demo();
  edit();
  host.begin('succeeds', 1);
  if (name) host.name(name);
  host.storeDraft();
  const raw = local.getItem(draftKey);
  equal(JSON.parse(raw).document_id, name);
  fire();
  equal([host.server.id, host.server.token], [null, 'r2']);
  equal(local.getItem(draftKey), name ? raw : null);
  close();
}

// The copy is a new record. The original keeps its ID, revision and bytes, and opens again.
{
  const { host, client, h, edit, fire, close, typeHere } = demo();
  const reload = record => {
    equal(client.replace(h, record.data), { status: OK });
    host.replaced(record.data, record);
  };
  edit();
  host.name('note');
  host.begin('conflicts', 0);
  const original = host.server;
  equal([original.id, original.token, original.data], [null, 'r2', remote]);
  fire();
  equal(host.status().status, codes.STATUS_CONFLICTED);
  const ours = client.save(h).data;
  host.copy();
  const copy = host.server;
  equal([copy.id, copy.token, copy.data], ['note-copy-1', 'r3', ours]);
  equal(host.stored(null), original);

  // A name another record holds is that record. Saving over it is a conflict.
  typeHere('!');
  host.name(null);
  equal(host.server, original);
  host.begin('succeeds', 0);
  fire();
  equal(host.status().status, codes.STATUS_CONFLICTED);
  equal([host.stored(null), host.stored('note-copy-1')], [original, copy]);

  reload(host.server);
  equal(client.save(h).data, original.data);
  equal([host.id(), host.read().base, host.status().status], [null, 'r2', codes.STATUS_CONFIRMED]);
  reload(copy);
  equal(client.save(h).data, ours);
  equal([host.id(), host.read().base, host.status().status], ['note-copy-1', 'r3', codes.STATUS_CONFIRMED]);

  // A free name renames the record on the next save, and another device still knows the old one.
  host.name('moved');
  equal(client.select(h, at('server-1')), OK);
  typeHere('?');
  host.begin('succeeds', 0);
  fire();
  equal([host.server.id, host.server.token, host.stored('note-copy-1')], ['moved', 'r4', undefined]);
  host.name('later');
  host.anotherDevice();
  equal([host.server.id, host.server.token, host.stored('later')], ['moved', 'r5', undefined]);
  host.copy();
  equal(host.server.id, 'later-copy-2');
  equal([host.stored(null).token, host.stored('moved').token], ['r2', 'r5']);
  host.name('copy renamed before its next save');
  equal(host.server.id, 'later-copy-2');
  close();
}

// The other device never stores what the core refuses to load. A full document is replaced.
{
  const limit = 16777216;
  const wrap = blocks => '{"format":"bloodyrichtext","version":1,"blocks":[' + blocks + ']}';
  const text = n => '{"id":"a","kind":"paragraph","content":[{"text":"' + 'x'.repeat(n) + '"}]}';
  const sized = bytes => wrap(text(bytes - wrap(text(0)).length));
  const added = JSON.stringify(elsewhere('server-1'));
  const dense = Array.from({ length: 400000 }, (_, i) => `{"id":"${i}","kind":"divider"}`).join();
  const packed = wrap(dense + ',' + text(limit - wrap(dense + ',' + text(0)).length));
  for (const [source, full] of [[sized(limit), true], [sized(limit - added.length), true],
    [sized(limit - added.length - 1), false], [packed, true]]) {
    const { host, client, h, close } = demo();
    equal(client.replace(h, encode(source)), { status: OK });
    host.replaced(encode(source));
    host.anotherDevice();
    const { server } = host;
    equal(decode(server.data) === (full ? wrap(added) : source.slice(0, -2) + ',' + added + ']}'), true);
    equal(client.replace(h, server.data), { status: OK });
    host.replaced(server.data, server);
    equal([host.read().base, host.status().status], [server.token, codes.STATUS_CONFIRMED]);
    close();
  }
}

for (const exit of ['reload', 'copy', 'keep']) {
  const { host, client, h, edit, fire, close, calls } = demo();
  edit();
  const ours = client.save(h).data;
  host.begin('succeeds', 1);
  host.anotherDevice();
  const starts = calls.filter(([name]) => name === 'state_save_begin()').length;
  host.keep(0); // No rebase over an outstanding write.
  equal(calls.filter(([name]) => name === 'state_save_begin()').length, starts);
  equal(host.read().base, 'r1');
  fire();
  equal(host.status().status, codes.STATUS_CONFLICTED);
  equal(host.server.data, remote);
  equal(client.save(h).data, ours);
  if (exit === 'reload') {
    const { server } = host;
    equal(client.replace(h, server.data), { status: OK });
    host.replaced(server.data, server);
    equal(client.save(h).data, remote);
  } else {
    if (exit === 'copy') host.copy();
    else {
      host.keep(1);
      equal([host.read().base, host.read().key], ['r2', '2']);
      fire();
    }
    equal(host.id(), exit === 'copy' ? 'document-copy-1' : null);
    equal(host.server.data, ours);
  }
  equal(host.read().base, exit === 'reload' ? 'r2' : 'r3');
  equal(host.status().status, codes.STATUS_CONFIRMED);
  close();
}

{
  const { host, edit, local, client, h, close, typeHere, fire } = demo();
  edit();
  host.storeDraft();
  const raw = local.getItem(draftKey);
  equal(raw, decode(client.draft(h, account).data));
  const saved = client.save(h).data;
  equal(JSON.parse(raw), { format: 'bloodyrichtext-draft', version: 1, document_id: null,
    account: 'demo', base: 'r1', document: JSON.parse(decode(saved)) });
  host.begin('succeeds', 0);
  typeHere('newer');
  host.storeDraft();
  fire();
  equal(host.status().status, codes.STATUS_LOCAL_DRAFT);
  equal(JSON.parse(local.getItem(draftKey)).base, 'r1');
  host.begin('succeeds', 0);
  fire();
  equal(local.getItem(draftKey), null);
  close();

  for (const asCopy of [true, false]) {
    local.setItem(draftKey, raw);
    const next = demo(local);
    equal(next.host.read().offer, success(codes.VERDICT_CURRENT));
    next.host.anotherDevice();
    equal(next.host.read().offer, success(codes.VERDICT_STALE));
    equal(next.host.restore(asCopy).data, saved);
    equal(next.host.read().base, asCopy ? 'r3' : 'r1');
    equal(next.host.id(), asCopy ? 'document-copy-1' : null);
    equal(next.host.status().status, asCopy ? codes.STATUS_CONFIRMED : codes.STATUS_LOCAL_DRAFT);
    equal(local.getItem(draftKey), asCopy ? null : raw);
    if (!asCopy) {
      next.host.begin('succeeds', 0);
      next.fire();
      equal(next.host.status().status, codes.STATUS_CONFLICTED);
    }
    next.close();
  }
  {
    // The server's new revision makes an unopened draft stale.
    local.setItem(draftKey, raw);
    const next = demo(local);
    next.edit();
    next.host.begin('succeeds', 0);
    equal(next.host.read().offer, success(codes.VERDICT_CURRENT));
    next.fire();
    equal(next.host.read().offer, success(codes.VERDICT_STALE));
    next.close();
  }
  {
    // Restoring drops the save in flight, which would make the restored draft stale.
    local.setItem(draftKey, raw);
    const next = demo(local);
    next.edit();
    next.host.begin('succeeds', 0);
    equal(next.waiting(), 1);
    equal(next.host.restore(false).data, saved);
    equal([next.waiting(), next.host.server.token], [0, 'r1']);
    next.close();
  }
  for (const other of ['', '{}', raw.replace('demo', 'other'), raw.replace('null', '"other"')]) {
    local.setItem(draftKey, other);
    const next = demo(local);
    const foreign = other.includes('other');
    equal(next.host.read().offer, foreign ? success(codes.VERDICT_FOREIGN) :
      { status: other ? codes.DRAFT_NOT_A_DRAFT : codes.DRAFT_MALFORMED });
    equal(next.host.restore(false), undefined);
    next.host.storeDraft();
    equal(local.getItem(draftKey), other);
    next.host.discard();
    equal(local.getItem(draftKey), foreign ? other : null);
    next.close();
  }
}

{
  const { host, local, edit, close, calls, client } = demo();
  edit();
  const denied = () => { throw new Error('Quota'); };
  const put = local.setItem;
  local.setItem = denied;
  host.storeDraft();
  equal(host.status().warning, codes.WARNING_UNSAVED);
  equal(local.getItem(draftKey), null);
  local.setItem = put;
  host.storeDraft();
  const raw = local.getItem(draftKey);
  local.removeItem = denied;
  host.discard();
  equal(host.status().warning, codes.WARNING_DRAFT_ONLY);
  equal(local.getItem(draftKey), raw);
  local.setItem(draftKey, 'other');
  host.discard();
  host.storeDraft();
  equal(calls.slice(-2).map(([line]) => line), Array(2).fill('Refused · The stored draft changed. Reload the page.'));
  equal(local.getItem(draftKey), 'other');
  client.draft = () => ({ status: codes.INVALID_ACCOUNT_ID });
  host.storeDraft();
  equal(calls.at(-1), ['state_draft()', codes.INVALID_ACCOUNT_ID]);
  host.name('new');
  equal(host.status().warning, codes.WARNING_UNSAVED);
  equal(host.read().offer, success(codes.VERDICT_FOREIGN));
  close();
}

{
  const h = bridge.create().handle;
  equal(bridge.saveBase(h), success(null));
  equal(bridge.takeChange(h, 0), success(null));
  equal(bridge.saveRestart(h, true, null, 0), codes.INVALID_ARGUMENT);
  equal(bridge.takeChange(h, 0), success(null));
  equal(bridge.saveRestart(h, false, null, 5), OK);
  equal(bridge.takeChange(h, 0), success(null));
  equal(bridge.saveRestart(h, true, '', 0), codes.INVALID_HOST_REVISION);
  equal(bridge.takeChange(h, 0), success(null));
  equal(bridge.saveRestart(h, true, '\ufeff🌍', 0), OK);
  equal(bridge.saveBase(h), success('\ufeff🌍'));
  equal(bridge.draft(h, ''), { status: codes.INVALID_ACCOUNT_ID });
  equal(bridge.setDocumentId(h, 'café'), OK);
  equal(bridge.readOnly(h), success(0));
  equal(type(h, 'x'), OK);
  bridge.takeChange(h, 1);
  equal(bridge.begin(h), OK);
  equal(bridge.update(h, encode('candidate')), OK);
  const data = bridge.draft(h, null).data;
  equal(bridge.draftCheck(data, null, 'café', '\ufeff🌍'), success(codes.VERDICT_CURRENT));
  equal(bridge.draftCheck(data, null, 'café', null), success(codes.VERDICT_STALE));
  equal(bridge.draftCheck(data, '', 'café', null), { status: codes.INVALID_ACCOUNT_ID });
  equal(bridge.setReadOnly(h, true), OK);
  equal(bridge.composing(h), success(0));
  equal(bridge.setPolicy(h, 1, 2), OK);
  equal(bridge.readOnly(h), success(1));
  const prior = save(h);
  equal(type(h, 'no'), codes.READ_ONLY);
  equal(bridge.begin(h), codes.READ_ONLY);
  for (const method of ['undo', 'redo']) equal(bridge[method](h), { status: codes.READ_ONLY });
  equal(bridge.hostUpdate(h, blank), { status: codes.READ_ONLY });
  equal(bridge.history(h), success({ undo: false, redo: false }));
  equal(bridge.takeChange(h, 1), success(null));
  equal(bridge.restoreDraft(h, encode('{'), 0), codes.DRAFT_MALFORMED);
  equal(save(h), prior);
  equal(bridge.saveTiming(h, 10, null), OK);
  equal(bridge.restoreDraft(h, data, 5), OK);
  equal(bridge.saveDue(h, 5), success({ due: false, at: 15n }));
  equal(save(h), prior);
  equal(bridge.readOnly(h), success(1));
  equal(bridge.setReadOnly(h, false), OK);
  equal(bridge.policy(h), success({ disabled: 1, hidden: 2 }));
  equal(bridge.free(h), OK);
}

// Exercise failures after binding as well as failure to read on startup.
{
  const local = localStore();
  local.getItem = () => { throw new Error('Storage disabled'); };
  const { calls, host, close } = demo(local);
  equal(calls.at(-1)[0], 'Refused · Cannot access the draft in session storage.');
  equal(host.status().status, codes.STATUS_CONFIRMED);
  close();
}
{
  const { host, edit, fire, local, close } = demo();
  equal(host.restore(false), undefined);
  edit();
  host.storeDraft();
  equal(host.name(''), codes.INVALID_DOCUMENT_ID);
  equal(host.status().warning, codes.WARNING_DRAFT_ONLY);
  host.name(null);
  equal(host.read().offer, undefined);
  host.begin('times out', 0);
  fire();
  fire();
  equal(host.status().warning, codes.WARNING_DRAFT_ONLY);
  const raw = local.getItem(draftKey);
  equal(JSON.parse(raw).base, 'r1');
  close();
  const record = raw.replace('"r1"', '"r27"');
  local.setItem(draftKey, record);
  const next = demo(local);
  equal(next.host.read().base, 'r27');
  next.client.restoreDraft = () => codes.DRAFT_MALFORMED;
  equal(next.host.restore(true), undefined);
  equal(next.host.read().offer, success(codes.VERDICT_CURRENT));
  next.host.copy();
  equal(local.getItem(draftKey), record); // A copy cannot discard an unopened draft.
  next.close();
  local.setItem(draftKey, record.replace('demo', 'foreign'));
  const other = demo(local);
  equal(other.host.read().base, 'r1');
  other.close();
}
{
  const { host, close } = demo();
  host.name('x'.repeat(256));
  host.copy();
  equal(host.id(), 'x'.repeat(249) + '-copy-1');
  close();
}

{
  const { host, fake, log } = simulation();
  const pending = [{ ...largeChange, count: '3' }, null];
  fake.takeChange = () => success(pending.shift());
  fake.saveRestart = () => {
    equal(pending.length, 0);
    return codes.SAVE_NOT_CURRENT;
  };
  const events = [];
  host.replaced(blank, false, line => events.push(line));
  equal(events, ['undo · 9007199254740990 → 9007199254740993 · epoch 4 ×3 · 10 ms']);
  equal(log.at(-1), ['state_save_restart()', codes.SAVE_NOT_CURRENT]);
}

const saving = load(samples[0].source);
for (const id of ['\ufeffa', '界'.repeat(85) + 'x', null]) {
  equal(bridge.setDocumentId(saving, id), OK);
  equal(bridge.documentId(saving), success(id));
}
equal(bridge.saveTiming(saving, 0, null), OK);
equal(bridge.select(saving, start), OK);
equal(type(saving, 'y'), OK);
equal(bridge.change(saving), success({ epoch: '0', revision: '1', queued: 1 }));
equal(bridge.saveBegin(saving), { status: codes.SAVE_NOT_CURRENT });
equal(bridge.takeChange(saving, 0), success({ epoch: '0', revision: '1', base: '0', origin: codes.ORIGIN_COMMAND, count: '1' }));
equal(bridge.takeChange(saving, 0), success(null));
equal(bridge.saveDue(saving, 0), success({ due: true, at: 0n }));
equal(bridge.saveTiming(saving, BigInt(exact), null), OK);
equal(bridge.saveDue(saving, 10), success({ due: false, at: BigInt(exact) }));
equal(bridge.saveTiming(saving, 5, 0), OK);
equal(bridge.saveDue(saving, 0), success({ due: true, at: 0n }));
equal(bridge.saveTiming(saving, null, null), OK);
equal(bridge.saveDue(saving, 10), success({ due: false, at: null }));
equal(bridge.saveBegin(saving), success({ attempt: '1', key: '1', epoch: '0', revision: '1' }));
equal(bridge.saveStatus(saving), success({ status: codes.STATUS_PENDING, failure: codes.FAILURE_NONE,
  warning: codes.WARNING_UNSAVED, attempt: '1' }));
equal(bridge.saveFinish(saving, '1', codes.OUTCOME_ERROR), success(1));
equal(bridge.saveFinish(saving, '1', codes.OUTCOME_CONFIRMED, 'r2'), success(0));
equal(bridge.saveDraft(saving, largeChange), success(0));
equal(bridge.saveCopy(saving, largeChange, 'r3'), success(0));
equal(bridge.free(saving), OK);
for (const method of ['documentId', 'change', 'takeChange', 'saveBegin', 'saveStatus', 'saveDue']) {
  equal(bridge[method](saving, 0), { status: codes.INVALID_HANDLE });
}

// Supply event combinations that Chrome's editing commands do not deliver together.
// A lone beforeinput can carry the paste even when the key raised no clipboard event.
{
  const handlers = new Map();
  const view = { addEventListener(type, handler) { handlers.set(type, handler); } };
  const actions = [];
  const rich = { types: ['text/html', 'text/plain'], getData: type => type === 'text/html' ? 'rich' : 'plain' };
  const event = (type, values = {}) => {
    let cancelled = false;
    handlers.get(type)({ target: { matches: () => false }, preventDefault() { cancelled = true; }, ...values });
    return cancelled;
  };
  const key = { key: 'v', shiftKey: true, ctrlKey: true, metaKey: false, altKey: false };
  const paste = { inputType: 'insertFromPaste', dataTransfer: rich };
  const offered = { fragment: null, html: encode('rich'), text: encode('plain') };
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { platform: 'Linux' } });
    globalThis.document = { addEventListener() {} };
    listen(view, fn => fn(), {
      modal: () => false, composing: () => false, rtl: () => false,
      capture: () => actions.push('capture'), paste: parts => actions.push(parts),
    });
    for (const [reset, values] of [['keyup', key], ['blur', {}], ['keydown', { ...key, shiftKey: false }]]) {
      event('keydown', key);
      event(reset, values);
      actions.length = 0;
      equal(event('beforeinput', paste), true);
      equal(actions.splice(0), ['capture', offered]);
    }
    event('keydown', key);
    actions.length = 0;
    event('beforeinput', paste);
    equal(actions.splice(0), ['capture', { ...offered, html: null }]);
    event('keyup');
    for (const data of [null, '']) {
      event('beforeinput', { inputType: 'insertFromPaste', data });
      equal(actions.splice(0), ['capture', { text: data === null ? null : encode('') }]);
    }
    event('paste', { clipboardData: null });
    equal(actions.splice(0), ['capture', { text: null }]);
  } finally {
    delete globalThis.document;
    if (prior) Object.defineProperty(globalThis, 'navigator', prior);
    else delete globalThis.navigator;
  }
}

// A leading byte order mark is content in a clipboard string.
{
  const data = {};
  writeClip({ setData(type, text) { data[type] = text; } },
    { text: encode('\ufeffplain'), html: encode('rich'), fragment: encode('envelope') });
  equal(data['text/plain'], '\ufeffplain');
}

// Some hosts advertise custom items but refuse them on write.
{
  const clip = { text: encode('words'), html: encode('<p>words</p>'), fragment: encode('envelope') };
  const custom = 'web application/x-bloodyrichtext-fragment';
  const ordinary = { 'text/plain': ['text/plain', 'words'], 'text/html': ['text/html', '<p>words</p>'] };
  const rich = { ...ordinary, [custom]: [custom.slice(4), 'envelope'] };
  const writes = [];
  let failure;
  class Item {
    constructor(parts) { this.parts = parts; }
  }
  const clipboard = {
    async write([{ parts }]) {
      const values = {};
      for (const [key, blob] of Object.entries(parts)) values[key] = [blob.type, await blob.text()];
      writes.push(values);
      if (failure) throw new DOMException('rejected', failure);
    },
  };
  const previousItem = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard } });
    globalThis.ClipboardItem = Item;
    await writeClipboard(clip);
    equal(writes.splice(0), [ordinary]);
    Item.supports = type => type === custom;
    await writeClipboard(clip);
    equal(writes.splice(0), [rich]);
    for (failure of ['DataError', 'TypeError', 'NotSupportedError']) {
      await assert.rejects(writeClipboard(clip), { name: failure });
      equal(writes.splice(0), [rich, ordinary]);
    }
    failure = 'NotAllowedError';
    await assert.rejects(writeClipboard(clip), { name: failure });
    equal(writes, [rich]);
  } finally {
    if (previousItem) Object.defineProperty(globalThis, 'ClipboardItem', previousItem);
    else delete globalThis.ClipboardItem;
    if (prior) Object.defineProperty(globalThis, 'navigator', prior);
    else delete globalThis.navigator;
  }
}

// Count scratch memory across every way out of a call.
const held = new Map();
let allocations = 0;
let replaced = {};
const { Instance } = WebAssembly;
WebAssembly.Instance = class {
  constructor(module) {
    const { exports } = new Instance(module);
    const replace = (name, call) => (...values) => (replaced[name] ?? call)(...values, exports);
    this.exports = {
      ...exports,
      bloodyrichtext_abi_version: replace('version', exports.bloodyrichtext_abi_version),
      bloodyrichtext_state_create: replace('create', exports.bloodyrichtext_state_create),
      bloodyrichtext_state_link_destination: replace('destination', exports.bloodyrichtext_state_link_destination),
      bloodyrichtext_state_new: replace('load', exports.bloodyrichtext_state_new),
      bloodyrichtext_state_selection: replace('selection', exports.bloodyrichtext_state_selection),
      bloodyrichtext_state_save: replace('save', exports.bloodyrichtext_state_save),
      bloodyrichtext_state_save_begin: replace('saveBegin', exports.bloodyrichtext_state_save_begin),
      bloodyrichtext_state_save_finish: replace('saveFinish', exports.bloodyrichtext_state_save_finish),
      bloodyrichtext_state_clip: replace('clip', exports.bloodyrichtext_state_clip),
      bloodyrichtext_state_clip_losses: replace('clipLosses', exports.bloodyrichtext_state_clip_losses),
      bloodyrichtext_state_clip_discard: replace('discard', exports.bloodyrichtext_state_clip_discard),
      bloodyrichtext_state_run: replace('run', exports.bloodyrichtext_state_run),
      blood_alloc(size, align) {
        assert.ok(size > 0);
        const ptr = exports.blood_alloc(size, align);
        // A cut writes no presence flag. Do not let a preceding copy supply one by accident.
        new Uint8Array(exports.memory.buffer, ptr >>> 0, size).fill(0);
        held.set(ptr >>> 0, size);
        allocations++;
        return ptr;
      },
      blood_free(ptr, size) {
        equal(held.get(ptr), size);
        held.delete(ptr);
        exports.blood_free(ptr, size);
      },
    };
  }
};
function balanced(expected, call) {
  allocations = 0;
  const result = call();
  equal([allocations, held.size], [expected, 0]);
  return result;
}
for (const [version, status] of [[0, OK], [1, OK], [2, OK], [3, OK], [4, OK], [5, OK], [6, OK], [8, OK], [7, codes.INVALID_HANDLE]]) {
  replaced.version = (out, exports) => {
    new DataView(exports.memory.buffer).setUint32(out, version, true);
    return status;
  };
  balanced(1, () => assert.throws(() => createBridge(module), { message: 'Unsupported bridge ABI' }));
}
replaced = {};
const counted = balanced(1, () => createBridge(module));
const document = balanced(2, () => counted.load(encode(samples[0].source))).handle;
balanced(2, () => counted.save(document));
{
  const doc = { format: 'bloodyrichtext', version: 1, blocks: [
    { id: 'a', kind: 'divider' }, { id: 'b', kind: 'paragraph' }, { id: 'c', kind: 'divider' },
  ] };
  const h = counted.load(encode(JSON.stringify(doc))).handle;
  let discarded = 0;
  replaced.discard = (handle, api) => {
    const status = api.bloodyrichtext_state_clip_discard(handle);
    const ptr = api.blood_alloc(8, 16);
    equal(api.bloodyrichtext_state_clip(handle, codes.FLAVOUR_TEXT, 0, 0, ptr), codes.NO_CLIP);
    api.blood_free(ptr, 8);
    discarded++;
    return status;
  };
  equal(counted.select(h, at('a', 0, codes.PLACE_AFTER), at('c', 0, codes.PLACE_BEFORE)), OK);
  equal(counted.copy(h).clip.text, encode(''));
  equal(discarded, 1);
  replaced.clip = (handle, flavour, ptr, size, out, api) => {
    if (flavour === codes.FLAVOUR_TEXT) equal([ptr, size], [0, 0]);
    return api.bloodyrichtext_state_clip(handle, flavour, ptr, size, out);
  };
  equal(counted.copy(h).clip.text, encode(''));
  equal(discarded, 2);
  // Both kinds of refused read discard the successful capture and return only the refusal.
  for (const read of ['clip', 'clipLosses']) {
    const before = discarded;
    replaced[read] = () => codes.BUFFER_TOO_SMALL;
    equal(counted.copy(h), { status: codes.BUFFER_TOO_SMALL });
    equal([discarded, held.size], [before + 1, 0]);
    delete replaced[read];
  }

  replaced.clip = () => { throw new Error('read failed'); };
  assert.throws(() => counted.copy(h), /read failed/);
  equal([discarded, held.size], [5, 0]);
  assert.throws(() => counted.cut(h), /read failed/);
  equal([discarded, held.size], [6, 0]);
  delete replaced.clip;
  equal(counted.undo(h), success(1));
  equal(counted.cut(h).clip.text, encode(''));
  equal(discarded, 7);
  equal(counted.importHTML(h, encode('')), { status: OK, losses: {} });
  for (const flavour of [codes.FLAVOUR_TEXT, codes.FLAVOUR_HTML]) {
    equal(counted.exportDocument(h, flavour), { status: OK, data: encode(''), losses: {} });
  }
  equal(counted.free(h), OK);
  delete replaced.discard;
}
// The controller can outlive the range of exact JavaScript integers.
// Detach the old memory view before writing the four distinct outputs.
replaced.saveBegin = (h, attempt, key, epoch, revision, exports) => {
  exports.memory.grow(1);
  const view = new DataView(exports.memory.buffer);
  view.setBigUint64(attempt, 18446744073709551615n, true);
  view.setBigUint64(key, 9007199254740994n, true);
  view.setBigUint64(epoch, 9007199254740993n, true);
  view.setBigUint64(revision, 9007199254740995n, true);
  return OK;
};
const large = balanced(1, () => counted.saveBegin(document));
equal(large, success({ attempt: '18446744073709551615', key: '9007199254740994', epoch: exact, revision: '9007199254740995' }));
replaced.saveFinish = (h, attempt, outcome, p, n, applied, exports) => {
  equal(decode(new Uint8Array(exports.memory.buffer, p, n)), 'r🌍');
  equal([attempt, outcome], [18446744073709551615n, codes.OUTCOME_CONFIRMED]);
  new DataView(exports.memory.buffer).setUint32(applied, 1, true);
  return OK;
};
equal(balanced(2, () => counted.saveFinish(document, large.value.attempt, codes.OUTCOME_CONFIRMED, 'r🌍')), success(1));
replaced.create = () => codes.HANDLE_UNAVAILABLE;
equal(balanced(1, () => counted.create()), { status: codes.HANDLE_UNAVAILABLE });
replaced.destination = () => codes.BUFFER_TOO_SMALL;
const links = load(samples[1].source);
equal(counted.replace(document, encode(save(links))), { status: OK });
equal(counted.select(document, at('try', 40)), OK);
equal(balanced(2, () => counted.link(document)), { status: codes.BUFFER_TOO_SMALL });
equal(counted.replace(document, encode(samples[0].source)), { status: OK });
equal(bridge.free(links), OK);
balanced(2, () => counted.load(encode(invalid[0].source)));
balanced(1, () => counted.save(0n));
balanced(1, () => counted.run(document, codes.COMMAND_INSERT_TEXT, 0, encode('x')));
balanced(1, () => equal(counted.selection(document), { status: codes.NO_SELECTION }));
balanced(2, () => counted.select(document, start));
replaced.selection = (h, end, ...args) => {
  const exports = args.pop();
  if (end === codes.END_HEAD) return codes.BUFFER_TOO_SMALL;
  return exports.bloodyrichtext_state_selection(h, end, ...args);
};
equal(balanced(2, () => counted.selection(document)), { status: codes.BUFFER_TOO_SMALL });
replaced.save = () => codes.BUFFER_TOO_SMALL;
equal(balanced(2, () => counted.save(document)), { status: codes.BUFFER_TOO_SMALL });
replaced.run = (handle, command, param, ptr, length, exports) => {
  equal([param, ptr, length], [0, 0, 0]);
  return exports.bloodyrichtext_state_run(handle, command, param, ptr, length);
};
balanced(2, () => assert.throws(() => counted.select(document, at('title', 0.5)), RangeError));
equal(balanced(0, () => counted.run(document, codes.COMMAND_INSERT_TEXT)), codes.COMMAND_NOTHING_TO_CHANGE);
replaced.load = (ptr, size, out, offset, exports) => {
  equal([ptr, size], [0, 0]);
  return exports.bloodyrichtext_state_new(ptr, size, out, offset);
};
equal(balanced(1, () => counted.load(encode(''))), { status: codes.DECODE_MALFORMED_JSON, offset: 0 });
// A publication failure has neither a handle nor a decode offset.
replaced.load = () => codes.HANDLE_UNAVAILABLE;
equal(balanced(2, () => counted.load(encode(samples[0].source))), { status: codes.HANDLE_UNAVAILABLE });
// A trap while reading the slot abandons both its owner and its scratch allocations.
{
  replaced = {};
  const isolated = createBridge(module);
  const h = isolated.load(encode(samples[0].source)).handle;
  equal(isolated.selectAll(h), success(1));
  let discards = 0;
  replaced.clip = () => { throw new WebAssembly.RuntimeError('clip trap'); };
  replaced.discard = () => { discards++; };
  assert.throws(() => isolated.copy(h), /clip trap/);
  equal(discards, 0);
  held.clear();
  replaced = {};
}

// A trapped instance must not be called again, not even to free (ADR-022).
replaced.load = () => { throw new WebAssembly.RuntimeError('unreachable'); };
assert.throws(() => counted.load(encode('{}')), WebAssembly.RuntimeError);
equal(held.size, 2);

console.log(`PASS playground (${checks} checks)`);
