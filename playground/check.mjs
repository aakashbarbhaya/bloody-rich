import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import codes from '../dist/playground/status.mjs';
import { resolveRange } from '../dist/playground/boundary.mjs';
import { createBridge, statusName } from '../dist/playground/bridge.mjs';
import { cut, toIndex } from '../dist/playground/offsets.mjs';
import {
  excerpt, hasMark, preview, pretty, renderDocument, viewModel, viewNotice, PREVIEW_LIMIT, VIEW_LIMIT,
} from '../dist/playground/render.mjs';
import { samples, invalid } from '../dist/playground/samples.mjs';

let checks = 0;
function equal(actual, expected) {
  assert.deepStrictEqual(actual, expected);
  checks++;
}

const read = path => readFile(new URL(path, import.meta.url));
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

// Paragraph 1 is empty. A gap is an end outside every paragraph.
const lengths = [5, 0, 7];
const at = (block, index) => ({ block, index });
const gap = index => ({ gap: index });
const crossing = { error: 'Select text within one paragraph. Edits can’t cross blocks.' };
for (const [name, start, end, expected] of [
  ['a caret', at(0, 2), at(0, 2), { block: 0, start: 2, end: 2 }],
  ['a caret at the start of a later paragraph', at(2, 0), at(2, 0), { block: 2, start: 0, end: 0 }],
  ['part of a paragraph', at(2, 1), at(2, 4), { block: 2, start: 1, end: 4 }],
  ['triple-click, ending at the next paragraph', at(0, 0), at(1, 0), { block: 0, start: 0, end: 5 }],
  ['triple-click on an empty paragraph', at(1, 0), at(2, 0), { block: 1, start: 0, end: 0 }],
  ['triple-click on the last paragraph', at(2, 0), gap(3), { block: 2, start: 0, end: 7 }],
  ['ending on the view after its paragraph', at(0, 1), gap(1), { block: 0, start: 1, end: 5 }],
  ['one paragraph selected as a node', gap(2), gap(3), { block: 2, start: 0, end: 7 }],
  ['an empty paragraph selected as a node', gap(1), gap(2), { block: 1, start: 0, end: 0 }],
  ['a node start and a text end', gap(2), at(2, 3), { block: 2, start: 0, end: 3 }],
  ['the paragraph break alone', at(0, 5), at(1, 0), { block: 0, start: 5, end: 5 }],
  ['select all', gap(0), gap(3), crossing],
  ['text in two paragraphs', at(0, 4), at(2, 1), crossing],
  ['all of one paragraph and one character more', at(0, 0), at(2, 1), crossing],
  ['a paragraph and the empty one after it', at(0, 0), at(2, 0), crossing],
  ['ending where the document starts', gap(0), at(0, 0), null],
  ['ending before the document', gap(0), gap(0), null],
  ['starting after the document', gap(3), gap(3), null],
  ['between two paragraphs', gap(1), gap(1), null],
  ['ending where its first paragraph starts', gap(2), at(2, 0), null],
]) {
  assert.deepStrictEqual(resolveRange(start, end, lengths), expected, name);
  checks++;
}
// Blocks 1 and 2 are read-only.
const boxed = [5, null, null, 7];
for (const [name, start, end, expected] of [
  ['triple-click before boxes, ending at the next paragraph', at(0, 0), at(3, 0), { block: 0, start: 0, end: 5 }],
  ['ending inside the first box', at(0, 2), at(1, 4), { block: 0, start: 2, end: 5 }],
  ['ending at the start of the second box', at(0, 2), at(2, 0), { block: 0, start: 2, end: 5 }],
  ['ending between the boxes', at(0, 2), gap(2), { block: 0, start: 2, end: 5 }],
  ['the paragraph break before a box', at(0, 5), at(1, 0), { block: 0, start: 5, end: 5 }],
  ['starting inside a box', at(2, 3), at(3, 4), { block: 3, start: 0, end: 4 }],
  ['starting before the boxes', gap(1), gap(4), { block: 3, start: 0, end: 7 }],
  ['paragraphs on both sides', at(0, 4), at(3, 1), crossing],
  ['all, with boxes in the middle', gap(0), gap(4), crossing],
  ['a caret in a box', at(1, 2), at(1, 2), null],
  ['text in a box', at(1, 0), at(1, 4), null],
  ['text in two boxes', at(1, 1), at(2, 4), null],
  ['from a box to the paragraph after it', at(2, 1), at(3, 0), null],
]) {
  assert.deepStrictEqual(resolveRange(start, end, boxed), expected, name);
  checks++;
}
equal(resolveRange(at(0, 0), gap(2), [5, null]), { block: 0, start: 0, end: 5 });
equal(resolveRange(gap(0), gap(2), [null, null]), null);
equal(resolveRange(gap(0), gap(1), [4]), { block: 0, start: 0, end: 4 });
equal(resolveRange(gap(0), gap(0), []), null);

const plain = (...texts) => texts.map(text => ({ runs: text ? [{ text }] : [] }));
const length = ({ blocks }) => blocks.flatMap(block => block.runs).reduce((sum, run) => sum + run.text.length, 0);
equal(excerpt(plain('one', '', 'two')), { blocks: plain('one', '', 'two'), complete: true });
equal(viewNotice(3, excerpt(plain('one', '', 'two'))), '');
equal(excerpt([]), { blocks: [], complete: true });
equal(viewNotice(0, excerpt([])), 'This document has no paragraphs. Load another document to try edits.');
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
  const handle = load(JSON.stringify({ format: 'bloodyrich', version: 1,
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
equal(hasMark(around, 0, 3, 'bold'), true);
equal(hasMark(around, 1, 2, 'bold'), false);
equal(hasMark(around, 1, 3, 'italic'), false);
equal(hasMark(around, 2, 2, 'bold'), false);
equal(hasMark([{ text: 'ab', marks: ['bold'] }], 1, 1, 'bold'), false);
equal(hasMark([{ text: 'a' }, ...around], 1, 4, 'bold'), true);
equal(hasMark([...around, { text: 'b' }], 0, 3, 'bold'), true);
equal(hasMark(around, 0, 1, 'italic'), false);
equal(hasMark(around, 1, 3, 'bold'), true);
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

const poll = viewModel(samples.find(item => item.name === 'Read-only poll').source);
equal([poll[0].kind, poll[0].label, poll[1].kind], ['app.poll', 'Where should we meet?', 'paragraph']);
equal(poll[0].children.map(child => child.kind), ['paragraph', 'app.map']);
equal(poll[0].children[0].runs, [{ text: 'The café by the bridge.' }]);
equal(poll[0].children[1].label, 'Riverside café');
equal(excerpt(poll), { blocks: poll, complete: true });
const bare = viewModel('{"blocks":[{"id":"x","kind":"note"}]}');
equal(bare[0].label, undefined);
equal(viewModel('{"blocks":[{"id":"x","kind":"note","label":"note"}]}')[0].label, 'note');
equal(viewNotice(1, excerpt(bare)).startsWith('All blocks are read-only.'), true);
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
];
equal(invalid.length, refusals.length);
for (const [index, { source }] of invalid.entries()) {
  const result = bridge.load(encode(source));
  equal(result.status, refusals[index]);
  equal(Number.isInteger(result.offset), true);
  if (result.status === codes.DECODE_NEWER_VERSION || result.status === codes.DECODE_OLDER_VERSION) {
    equal(result.offset, 41);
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
equal(bridge.insertText(handle, 0, 5, Uint8Array.of(0xff)), codes.INVALID_UTF8);
equal(bridge.insertText(handle, 0, 4, encode('x')), codes.EDIT_NOT_SCALAR_BOUNDARY);
equal(bridge.insertText(handle, 0, 5, encode('x'.repeat(16777216))), codes.EDIT_DOCUMENT_TOO_LARGE);
equal(bridge.addMark(handle, 0, 5, 1, MARK_BOLD), codes.EDIT_INVERTED_RANGE);
equal(bridge.addMark(handle, 4, 0, 0, MARK_BOLD), codes.EDIT_BLOCK_OUT_OF_RANGE);
equal(bridge.addMark(handle, 3, 0, 0, MARK_BOLD), codes.EDIT_UNRECOGNIZED_BLOCK);
equal(bridge.removeMark(handle, 3, 0, 0, MARK_BOLD), codes.EDIT_UNRECOGNIZED_BLOCK);
equal(bridge.removeMark(handle, 0, 0, 500, MARK_BOLD), codes.EDIT_OFFSET_OUT_OF_RANGE);
equal(bridge.removeMark(handle, 0, 0, 1, 99), codes.INVALID_MARK);
equal(save(handle), before);
equal(bridge.insertText(handle, 0, 5, encode('中')), OK);
equal(bridge.addMark(handle, 0, 3, 12, MARK_ITALIC), OK);
equal(bridge.removeMark(handle, 0, 8, 12, MARK_BOLD), OK);
equal(bridge.addMark(handle, 0, 15, 20, MARK_BOLD), OK);
equal(bridge.addMark(handle, 0, 16, 20, MARK_ITALIC), codes.EDIT_NOT_SCALAR_BOUNDARY);
equal(bridge.insertText(handle, 3, 0, encode('中')), codes.EDIT_UNRECOGNIZED_BLOCK);
const edited = save(handle);
equal(edited, (await read('../proof/fixture/expected.json')).toString().trimEnd());
const runs = viewModel(edited)[0].runs;
equal(hasMark(runs, 0, 5, 'bold'), true);
equal(hasMark(runs, 3, 7, 'bold'), false);
equal(hasMark(runs, 3, 7, 'italic'), true);
equal(hasMark(runs, 1, 1, 'bold'), false);
equal(bridge.insertText(handle, 1, 0, encode('<b>')), OK);
equal(viewModel(save(handle))[1].runs, [{ text: '<b>' }]);
equal(bridge.free(handle), OK);
equal(bridge.free(handle), codes.INVALID_HANDLE);
equal(bridge.save(handle), { status: codes.INVALID_HANDLE });
equal(bridge.insertText(handle, 0, 0, encode('')), codes.INVALID_HANDLE);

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
      bloodyrichtext_load: replace('load', exports.bloodyrichtext_load),
      blood_alloc(size, align) {
        const ptr = exports.blood_alloc(size, align);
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
for (const [version, status] of [[0, OK], [1, OK], [3, OK], [2, codes.INVALID_HANDLE]]) {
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
balanced(2, () => counted.load(encode(invalid[0].source)));
balanced(1, () => counted.save(0n));
balanced(1, () => counted.insertText(document, 0, 0, encode('x')));
balanced(1, () => counted.insertText(document, 0, 999, encode('x')));
balanced(1, () => assert.throws(() => counted.insertText(document, 0, 0.5, encode('x')), RangeError));
// Empty input takes the null pointer, never a zero-size allocation.
equal(balanced(0, () => counted.insertText(document, 0, 0, encode(''))), OK);
replaced.load = (ptr, size, out, offset, exports) => {
  equal([ptr, size], [0, 0]);
  return exports.bloodyrichtext_load(ptr, size, out, offset);
};
equal(balanced(1, () => counted.load(encode(''))), { status: codes.DECODE_MALFORMED_JSON, offset: 0 });
// A publication failure has neither a handle nor a decode offset.
replaced.load = () => codes.HANDLE_UNAVAILABLE;
equal(balanced(2, () => counted.load(encode(samples[0].source))), { status: codes.HANDLE_UNAVAILABLE });
// A trapped instance must not be called again, not even to free (ADR-022).
replaced.load = () => { throw new WebAssembly.RuntimeError('unreachable'); };
assert.throws(() => counted.load(encode('{}')), WebAssembly.RuntimeError);
equal(held.size, 2);

console.log(`PASS playground (${checks} checks)`);
