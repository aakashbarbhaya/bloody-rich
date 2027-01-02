import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { burst, documents, page, paragraph, run, sentence, textOf } from './documents.mjs';

const directory = new URL('./editors/', import.meta.url);
const editors = await Promise.all(readdirSync(directory).sort()
  .filter(file => file.endsWith('.mjs')).map(file => import(new URL(file, directory))));
const samples = 31;
const warmup = 12;

function timed(times, label, action, divisor = 1) {
  const start = performance.now();
  const result = action();
  const us = (performance.now() - start) * 1000 / divisor;
  (times[label] ??= []).push(us);
  return result;
}

function checkSource(doc, blocks) {
  assert.equal(blocks.length, doc.blocks.length);
  const lines = blocks.map(textOf);
  assert.deepEqual(lines, doc.blocks.map(textOf));
  if (doc.words) {
    assert.equal(lines.length, doc.count);
    assert.equal(lines.join(' ').split(/\s+/).length, doc.words);
    assert.equal(lines[doc.index].slice(doc.caret - 6, doc.caret), 'garden');
  }
}

function trial(adapter, doc, prepared, times) {
  const { index, caret, start, end, name } = doc;
  const { load, expected } = prepared;
  const line = textOf(expected[index]);
  const left = line.slice(0, caret);
  const right = line.slice(caret);
  const changed = (...blocks) => expected.toSpliced(index, 1, ...blocks);
  const verify = (editor, want) => assert.deepEqual(adapter.read(editor.save()), want);
  const measure = (label, fn, divisor) => timed(times, label, fn, divisor);
  const stress = !doc.words;
  const typing = stress ? 'a' : sentence;
  const editor = name === 'long' ? load() : measure('Load JSON', load);
  const saved = name === 'long' ? editor.save() : measure('Save JSON', editor.save);
  assert.deepEqual(adapter.read(saved), expected);

  editor.select(caret);
  measure(stress ? 'Insert one character' : 'Type 60 characters, per key', () => {
    for (const c of typing) editor.type(c);
  }, typing.length);
  verify(editor, changed(paragraph(left + typing + right)));
  editor.close?.();
  if (editor.typeAndRead) fresh(e => {
    measure('Type one key, take event and read save status', () => e.typeAndRead('x'));
    verify(e, changed(paragraph(left + 'x' + right)));
  });
  if (name === 'many') return;

  function fresh(action) {
    const e = load();
    e.select(caret);
    action(e);
    e.close?.();
  }

  if (!stress && editor.backspace) fresh(e => {
    measure('Delete a word backwards', () => {
      for (let i = 0; i < 6; i++) e.backspace();
    });
    verify(e, changed(paragraph(left.slice(0, -6) + right)));
  });

  fresh(e => {
    const label = stress ? 'Bold 1,000 characters and clear' : 'Bold a sentence and clear';
    e.select(start, end);
    measure(label, () => e.bold(true));
    verify(e, changed({ type: 'paragraph', runs: [
      run(line.slice(0, start)), run(line.slice(start, end), 'bold'), run(line.slice(end)),
    ] }));
    measure(label, () => e.bold(false));
    verify(e, expected);
  });
  if (stress) return;

  if (editor.split) fresh(e => {
    measure('Split and rejoin', e.split);
    verify(e, changed(paragraph(left), paragraph(right)));
    measure('Split and rejoin', e.join);
    verify(e, expected);
  });
  if (editor.paste) fresh(e => {
    measure('Insert 500 words from memory', e.paste);
    const pasted = [...page];
    pasted[0] = left + pasted[0];
    pasted[pasted.length - 1] += right;
    verify(e, changed(...pasted.map(paragraph)));
  });
  if (editor.clear) fresh(e => {
    measure('Select all and delete', e.clear);
    const empty = adapter.read(e.save());
    assert.ok(empty.length <= 1 && empty.every(b => textOf(b) === ''), 'Delete left content');
    measure('Undo deletion', e.undo);
    verify(e, expected);
  });
  if (editor.undo) fresh(e => {
    for (const c of burst) e.type(c);
    verify(e, changed(paragraph(left + burst + right)));
    measure('Undo 200 typed characters', e.undo);
    verify(e, expected);
  });
}

async function benchmark(adapter, doc) {
  const prepared = adapter.prepare(doc);
  checkSource(doc, prepared.expected);
  const medians = {};
  const times = {};
  for (let i = -warmup; i < samples; i++) {
    trial(adapter, doc, prepared, i < 0 ? {} : times);
    // Allow editor notification microtasks to drain between trials.
    await Promise.resolve();
  }
  for (const [label, values] of Object.entries(times)) {
    // The two halves of each round trip are timed separately to check the intermediate state.
    const paired = values.length === samples * 2;
    const totals = paired ? Array.from({ length: samples }, (_, i) =>
      values[2 * i] + values[2 * i + 1]) : values;
    assert.equal(totals.length, samples);
    medians[label] = totals.sort((a, b) => a - b)[samples >> 1];
  }
  return medians;
}

function format(us) {
  return us >= 1000 ? (us / 1000).toFixed(2) + ' ms' : us.toFixed(us >= 10 ? 1 : 2) + ' µs';
}

function table(title, rows, note) {
  return [
    `### ${title} — engine only, no browser, no drawing`,
    '',
    '| Action | ' + editors.map(e => e.name).join(' | ') + ' |',
    '| --- | ' + editors.map(() => '---:').join(' | ') + ' |',
    ...rows.map(({ action, us }) => `| ${action} | ${editors.map(e => us[e.name] === undefined ? '—' : format(us[e.name])).join(' | ')} |`),
    '',
    note,
  ].join('\n');
}

function makeRows(byEditor) {
  const extra = 'Type one key, take event and read save status';
  const labels = Object.keys(byEditor['Bloody Rich Text']);
  assert.ok(labels.includes(extra));
  for (const [name, data] of Object.entries(byEditor)) {
    assert.deepEqual(Object.keys(data), name === 'Bloody Rich Text' ? labels : labels.filter(key => key !== extra), name);
  }
  return labels.map(action => {
    const us = {};
    for (const [name, data] of Object.entries(byEditor)) us[name] = data[action];
    return { action, us };
  });
}

export async function measure(versions) {
  const tables = [];
  const stress = [];
  const packages = [
    'prosemirror-model', 'prosemirror-state', 'prosemirror-transform', 'prosemirror-history',
    'prosemirror-schema-basic', 'prosemirror-schema-list', 'lexical', '@lexical/headless',
    '@lexical/history', '@lexical/list', '@lexical/link', '@lexical/rich-text', 'slate', 'slate-history',
  ];
  const markdown = [
    'Engine packages include ' + packages.map(pkg => pkg + ' ' + versions[pkg]).join(', ') + '.',
    `Medians of ${samples} samples after ${warmup} warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.`,
    'Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 7. Only its adapter measures taking a change and reading save status after one key. A dash means that trial was omitted.',
    'The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.',
    'Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.',
  ];
  for (const doc of documents()) {
    const byEditor = {};
    for (const adapter of editors) {
      console.error(`Checking ${doc.name} with ${adapter.name}…`);
      try {
        byEditor[adapter.name] = await benchmark(adapter, doc);
      } catch (cause) {
        throw new Error(`${adapter.name} failed on ${doc.name}`, { cause });
      }
    }
    const rows = makeRows(byEditor);
    if (!doc.words) {
      const prefix = doc.name === 'many' ? '10,000 × 100 characters' : '1 × 100,000 characters';
      for (const row of rows) stress.push({ ...row, action: prefix + ' · ' + row.action });
      continue;
    }
    tables.push({ name: doc.name, words: doc.words, paragraphs: doc.count, rows });
    const note = doc.name === 'note'
      ? 'This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.'
      : 'All four engines retain headings, list items and links. The 500-word row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.';
    const scripts = doc.name === 'multilingual' ? ' Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.' : '';
    markdown.push(table(`${doc.name} (${doc.words.toLocaleString('en-US')} words, ${doc.count} paragraphs)`, rows, note + scripts));
  }
  tables.push({ name: 'stress', rows: stress });
  markdown.push(table('Stress test', stress,
    'These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.'));
  markdown.push('CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.');
  return { samples, warmup, tables, markdown: markdown.join('\n\n') };
}
