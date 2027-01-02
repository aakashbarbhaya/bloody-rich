import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The median carries a tag when both nine-digit fields are in microseconds.
function unpack(checksum, name) {
  const field = 1_000_000_000n;
  const high = checksum / field;
  const low = checksum % field;
  if (high < field) return [Number(high), Number(low)];
  assert.ok(high < 2n * field && low >= 1_000_000n, name);
  return [Number(high - field) * 1000, Number(low) * 1000];
}

// The packed pair can exceed Number.MAX_SAFE_INTEGER on long operations.
const result = JSON.parse(readFileSync(process.argv[2], 'utf8'),
  (key, value, context) => key === 'checksum' ? BigInt(context.source) : value);
assert.equal(result.ok, true);
const rows = new Map();
for (const { name, stats, checksum } of result.benchmarks) {
  const raw = name.split('.bench_').at(-1);
  const key = raw.replace(/_batch$/, '');
  const [median, p95] = /^(word_|cluster_|decode_|encode_)/.test(key)
    ? [stats.median_ns_per_iter, stats.p95_ns_per_iter]
    : unpack(checksum, name);
  assert.ok(checksum > 0n && median > 0 && p95 >= median, name);
  const divisor = raw.endsWith('_batch') ? 128 : 1;
  rows.set(key, [median / divisor, p95 / divisor]);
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
    if (unit === 'ns') return pair.map(n => Number.isInteger(n) ? n : n.toFixed(2)).join(' / ');
    return pair.map(ns => (ns / (unit === 'ms' ? 1e6 : 1e3)).toFixed(unit === 'ms' ? 3 : 2)).join(' / ');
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
row('Encode just under 16 MiB', ['encode_near_limit', null, null], 'ms');
group('Formatting and lists', 'Note', 'Article', 'Report');
row('Toggle at a caret and type one key', ['note', 'article', 'report'].map(doc => doc + '_fmt_pending'));
row('Type at the trailing edge of a link', ['note', 'article', 'report'].map(doc => doc + '_fmt_edge'));
row('Toggle bold on a sentence', ['note', 'article', 'report'].map(doc => doc + '_fmt_sentence'));
row('Toggle underline on all text', ['note', 'article', 'report'].map(doc => doc + '_fmt_all'));
row('Clear formatting on a sentence', ['note', 'article', 'report'].map(doc => doc + '_fmt_clearsentence'));
row('Clear formatting on all text', ['note', 'article', 'report'].map(doc => doc + '_fmt_clearall'));
row('Set link on a sentence', ['note', 'article', 'report'].map(doc => doc + '_fmt_link'));
row('Remove link on a sentence', ['note', 'article', 'report'].map(doc => doc + '_fmt_unlink'));
row('One heading and back', ['note', 'article', 'report'].map(doc => doc + '_fmt_heading'));
row('One code block and back', ['note', 'article', 'report'].map(doc => doc + '_fmt_code'));
row('Convert all blocks to numbered items', ['note', 'article', 'report'].map(doc => doc + '_fmt_list'));
row('Enter at end of heading', ['note', 'article', 'report'].map(doc => doc + '_fmt_enterheading'));
row('Indent ten items', ['note', 'article', 'report'].map(doc => doc + '_fmt_indent'));
row('Outdent ten items', ['note', 'article', 'report'].map(doc => doc + '_fmt_outdent'));
row('Check a task', ['note', 'article', 'report'].map(doc => doc + '_fmt_task'));
row('Number the whole list', ['note', 'article', 'report'].map(doc => doc + '_fmt_number'));
group('Selected blocks', '2,500', '5,000', '10,000');
row('Toggle underline', [2500, 5000, 10000].map(n => 'bulk_toggle_' + n), 'ms');
row('Read underline coverage', [2500, 5000, 10000].map(n => 'bulk_coverage_' + n), 'ms');
row('Convert to headings', [2500, 5000, 10000].map(n => 'bulk_heading_' + n), 'ms');
row('Convert to code', [2500, 5000, 10000].map(n => 'bulk_code_' + n), 'ms');
row('Undo conversion to code', [2500, 5000, 10000].map(n => 'bulk_undocode_' + n), 'ms');
row('Indent selected items', [2500, 5000, 10000].map(n => 'bulk_indent_' + n), 'ms');
row('Number all items', [2500, 5000, 10000].map(n => 'bulk_number_' + n), 'ms');
row('Enter in middle item', [2500, 5000, 10000].map(n => 'bulk_enter_' + n));
row('Backspace at start of middle item', [2500, 5000, 10000].map(n => 'bulk_backspace_' + n));
group('One key in 100,000 characters', 'Pending bold', 'Link edge', '—');
row('Type one character', ['hot_pending', 'hot_edge', null]);
group('Toolbar reads', 'Caret', 'Selection', 'Whole report');
row('Five coverages, selected link and 13 permissions', ['hot_caret', 'hot_sentence', 'hot_report']);
group('Instances and policies', 'Note', 'Article', 'Report');
for (const [action, label] of Object.entries({
  key: 'Type one key via EditorState.run', forward: 'Type one key via Editor.run',
  restricted: 'Type with all core features disabled', refused: 'Refuse a disabled bold toggle',
})) row(label, ['note', 'article', 'report'].map(doc => doc + '_' + action));
group('Host insertion in report', 'Empty history', '100 entries', '—');
row('Insert one character via apply_host', ['report_host', 'report_history', null]);
group('Whole value', 'Report', '10,000 paragraphs', '—');
row('Update with an equal value', ['report_equal', 'many_equal', null]);
row('Update with a change in the last paragraph', ['report_changed', 'many_changed', null]);
group('Lifecycle', 'Blank', 'Load report', '—');
row('Create or load an EditorState', ['blank', 'report_load', null]);
group('Change events and saving', 'Note', 'Article', 'Report');
row('Type a key, full queue left undrained', ['note', 'article', 'report'].map(doc => doc + '_save_fold'));
row('Type a key and take its event', ['note', 'article', 'report'].map(doc => doc + '_save_drain'));
row('Run, take, record and check due', ['note', 'article', 'report'].map(doc => doc + '_save_loop'));
row('Take one event from a full queue', ['note', 'article', 'report'].map(doc => doc + '_save_take'), 'ns');
row('Record a local event', ['note', 'article', 'report'].map(doc => doc + '_save_local'), 'ns');
row('Record a host event', ['note', 'article', 'report'].map(doc => doc + '_save_host'), 'ns');
row('Begin and confirm a save', ['note', 'article', 'report'].map(doc => doc + '_save_write'), 'ns');
row('Read status', ['note', 'article', 'report'].map(doc => doc + '_save_status'), 'ns');
row('Read close warning', ['note', 'article', 'report'].map(doc => doc + '_save_warning'), 'ns');
row('Snapshot without a document ID', ['note', 'article', 'report'].map(doc => doc + '_save_snapshot'));
row('Encode the same document', ['note', 'article', 'report'].map(doc => doc + '_save_encode'));
group('Drafts, revisions and read-only', 'Note', 'Article', 'Report');
for (const [action, label, unit] of [
  ['wrap', 'Encode draft from an existing snapshot', 'µs'],
  ['store', 'Take snapshot and encode draft', 'µs'],
  ['load', 'Load the snapshot bytes', 'µs'],
  ['restore', 'Decode draft including document load', 'µs'],
  ['verdict', 'Check matching draft scope', 'ns'],
  ['rebase', 'Rebase to a different revision', 'ns'],
  ['readonly', 'Refuse one key in a read-only session', 'ns'],
]) row(label, ['note', 'article', 'report'].map(doc => doc + '_recovery_' + action), unit);
group('Interchange', 'Note', 'Article', 'Report');
for (const [action, label] of Object.entries({
  import: 'Import exported HTML', export: 'Export HTML',
  encode: 'Encode fragment envelope', decode: 'Decode fragment envelope',
})) row(label, ['note', 'article', 'report'].map(doc => doc + '_fragment_' + action));
row('Read plain text into a fragment', [null, null, 'report_fragment_plain']);
row('Conform with bold disabled', [null, 'article_fragment_conform', null]);
row('Copy all three flavours', [null, null, 'report_fragment_copy']);
row('Copy one word in all three flavours', [null, null, 'report_fragment_word']);
group('Paste one word into the article', 'Envelope', 'HTML', 'Text');
row('Paste one flavour', ['paste_fragment', 'paste_html', 'paste_text']);
group('Other inputs', 'Current', '—', '—');
row('Paste article envelope into a blank editor', ['paste_article', null, null]);
row('Import about 100 KiB of hostile HTML', ['hostile_html', null, null], 'ms');
assert.equal(rows.size, 0);
console.log(table.join('\n'));
