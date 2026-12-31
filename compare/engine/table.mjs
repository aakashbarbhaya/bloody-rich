import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The packed pair can exceed Number.MAX_SAFE_INTEGER on long operations.
const result = JSON.parse(readFileSync(process.argv[2], 'utf8'),
  (key, value, context) => key === 'checksum' ? BigInt(context.source) : value);
assert.equal(result.ok, true);
const rows = new Map();
for (const { name, stats, checksum } of result.benchmarks) {
  const key = name.split('.bench_').at(-1);
  const [median, p95] = /^(word_|cluster_|decode_)/.test(key)
    ? [stats.median_ns_per_iter, stats.p95_ns_per_iter]
    : [Number(checksum / 1000000000n), Number(checksum % 1000000000n)];
  assert.ok(checksum > 0n && median > 0 && p95 >= median, name);
  rows.set(key, [median, p95]);
}

const table = ['| Action | Unit | A | B | C |', '| --- | --- | ---: | ---: | ---: |'];
function group(title, ...sizes) {
  table.push(`| **${title}** | | ${sizes.join(' | ')} |`);
}
function row(label, keys, unit = 'µs') {
  const cells = keys.map(key => {
    if (!key) return '—';
    assert.ok(rows.has(key), key);
    const pair = rows.get(key);
    rows.delete(key);
    return pair.map(ns => (ns / (unit === 'ms' ? 1e6 : 1e3)).toFixed(2)).join(' / ');
  });
  table.push(`| ${label} | ${unit} | ${cells.join(' | ')} |`);
}
group('Median / p95', 'Note', 'Article', 'Report');
for (const [action, label] of Object.entries({
  type: 'Type a sentence, per key', backspace: 'Delete “garden” with six Backspaces',
  bold: 'Bold a sentence and clear', enter: 'Enter then Backspace', page: 'Insert 500 words in eight paragraphs',
  clear: 'Select all and delete', undo: 'Undo deletion', burst: 'Undo 200 typed characters',
  words: 'Move by word through one paragraph', cross: 'Move by cluster into the next block',
})) row(label, ['note', 'article', 'report'].map(doc => doc + '_' + action));

group('Paragraphs', '2,500', '5,000', '10,000');
for (const [action, label] of Object.entries({
  new: 'Create state with consecutive IDs', delete: 'Select all and delete', undo: 'Undo', redo: 'Redo',
  split: 'Split 1,000 blocks', join: 'Join 1,000 pairs',
})) row(label, [2500, 5000, 10000].map(n => action + '_' + n), 'ms');

group('Keys in a 20,000-character paragraph', '1,000', '4,000', '16,000');
for (const key of ['typing', 'backspace', 'delete']) {
  for (const op of ['undo', 'redo']) {
    row(`${op === 'undo' ? 'Undo' : 'Redo'} ${key}`, [1000, 4000, 16000].map(n => `${op}_${key}_${n}`), 'ms');
  }
}
group('Family emoji deleted', '1,000', '2,000', '4,000');
for (const key of ['backspace', 'delete']) {
  row('Undo ' + key, [1000, 2000, 4000].map(n => 'emoji_' + key + '_' + n), 'ms');
}
group('Characters', '25,000', '50,000', '100,000');
for (const [action, label] of Object.entries({
  word_next_1: 'Next word end, one run', word_prev_1: 'Previous word start, one run',
  word_next_1000: 'Next word end, 1,000 runs', word_prev_1000: 'Previous word start, 1,000 runs',
  cut: 'Split one paragraph', merge: 'Rejoin it', type_long: 'Type one word, whole group', undo_long: 'Undo that group',
})) row(label, [25000, 50000, 100000].map(n => action + '_' + n), action.endsWith('_long') ? 'ms' : 'µs');
group('Isolated edits', '5,000', '10,000', '20,000');
row('Record at depth 10,000', [5000, 10000, 20000].map(n => 'evict_' + n), 'ms');
group('One key in 100,000 characters', 'History on', 'Limits zero', '—');
row('Type one character', ['history_on', 'history_off', null]);
group('Middle of 10,000 paragraphs', 'Enter', 'Backspace', '—');
row('One command', ['enter_10000', 'backspace_10000', null]);
group('Read and load', 'Current', '—', '—');
row('Previous cluster at 100,000 bytes in 1,000 runs', ['cluster_end', null, null]);
row('Decode just under 16 MiB', ['decode_near_limit', null, null], 'ms');
assert.equal(rows.size, 0);
console.log(table.join('\n'));
