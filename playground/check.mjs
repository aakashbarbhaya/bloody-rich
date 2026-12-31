import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import codes from '../dist/playground/status.mjs';
import { resolveRange } from '../dist/playground/boundary.mjs';
import { createBridge, statusName } from '../dist/playground/bridge.mjs';
import { cut, toByte, toIndex } from '../dist/playground/offsets.mjs';
import {
  excerpt, hasMark, preview, pretty, viewModel, viewNotice, PREVIEW_LIMIT, VIEW_LIMIT,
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

const mixed = 'aé中🌍𝄞e\u0301';
for (const [index, byte] of [[0, 0], [1, 1], [2, 3], [3, 6], [5, 10], [7, 14], [8, 15], [9, 17]]) {
  equal(toByte(mixed, index), byte);
  equal(toIndex(mixed, byte), index);
}
for (const index of [-1, 4, 6, 10]) equal(toByte(mixed, index), null);
for (const byte of [-1, 18]) equal(toIndex(mixed, byte), null);
equal(toIndex(mixed, 2), 1);
equal(toIndex(mixed, 9), 3);
equal(toIndex('', 0), 0);
equal(toByte('', 0), 0);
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

for (const { source } of samples) {
  const handle = load(source);
  const json = save(handle);
  const document = JSON.parse(source);
  equal(JSON.parse(json), document);
  equal(JSON.parse(pretty(json)), document);
  const blocks = viewModel(json);
  equal(blocks.length, document.blocks.length);
  for (const [i, block] of document.blocks.entries()) {
    equal(blocks[i].runs, block.content ?? []);
    equal(blocks[i].dir, block.attrs?.dir ?? 'auto');
    equal(blocks[i].lang, block.attrs?.lang ?? document.attrs?.lang ?? '');
  }
  equal(bridge.free(handle), OK);
}

const handle = load((await read('../proof/fixture/input.json')).toString());
const before = save(handle);
const refusals = [
  codes.DECODE_MALFORMED_JSON, codes.DECODE_UNSUPPORTED_VERSION, codes.DECODE_DUPLICATE_ID,
  codes.DECODE_UNKNOWN_BLOCK, codes.DECODE_JSON_TOO_DEEP,
];
equal(invalid.length, refusals.length);
for (const [index, { source }] of invalid.entries()) {
  const result = bridge.load(encode(source));
  equal(result.status, refusals[index]);
  equal(Number.isInteger(result.offset), true);
  if (result.status === codes.DECODE_DUPLICATE_ID) {
    equal(toIndex(source, result.offset), source.lastIndexOf('"note"'));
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
equal(bridge.addMark(handle, 3, 0, 0, MARK_BOLD), codes.EDIT_BLOCK_OUT_OF_RANGE);
equal(bridge.removeMark(handle, 0, 0, 500, MARK_BOLD), codes.EDIT_OFFSET_OUT_OF_RANGE);
equal(bridge.removeMark(handle, 0, 0, 1, 99), codes.INVALID_MARK);
equal(save(handle), before);
equal(bridge.insertText(handle, 0, 5, encode('中')), OK);
equal(bridge.addMark(handle, 0, 3, 12, MARK_ITALIC), OK);
equal(bridge.removeMark(handle, 0, 8, 12, MARK_BOLD), OK);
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
for (const [version, status] of [[0, OK], [2, OK], [1, codes.INVALID_HANDLE]]) {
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
// A trapped instance must not be called again, not even to free (ADR-022).
replaced.load = () => { throw new WebAssembly.RuntimeError('unreachable'); };
assert.throws(() => counted.load(encode('{}')), WebAssembly.RuntimeError);
equal(held.size, 2);

console.log(`PASS playground (${checks} checks)`);
