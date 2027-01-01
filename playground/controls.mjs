import c from './status.mjs';
import { same } from './selection.mjs';

export const features = new Map([
  ['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strikethrough', 'Strikethrough'],
  ['code', 'Inline code'], ['link', 'Link'], ['heading', 'Heading'], ['quote', 'Quote'],
  ['code_block', 'Code block'], ['divider', 'Divider'], ['bullet_list', 'Bullet list'],
  ['numbered_list', 'Numbered list'], ['task_list', 'Task list'],
]);

const bit = name => c['FEATURE_' + name.toUpperCase()];
export function masks(rows) {
  let disabled = 0, hidden = 0;
  for (const { name, enabled, shown } of rows) {
    if (!enabled) disabled |= bit(name);
    if (!shown) hidden |= bit(name);
  }
  return { disabled, hidden };
}

export function switches({ disabled, hidden }) {
  return Array.from(features.keys(), name => ({
    name, enabled: !(disabled & bit(name)), shown: !(hidden & bit(name)),
  }));
}

export const lists = ['bullet', 'numbered', 'task'];
export const blockNames = new Map([
  ['paragraph', 'Paragraph'],
  ...[1, 2, 3, 4, 5, 6].map(n => ['heading_' + n, 'Heading ' + n]),
  ['quote', 'Quote'], ['code', 'Code block'],
]);
export const blockCode = type => c['BLOCK_' + type.toUpperCase()];
// A future kind can literally be named "heading_1". Keep it distinct
// from the menu value for a recognized heading.
const typeOf = block => block.kind === 'heading' ? 'heading_' + block.attrs.level
  : block.kind.startsWith('heading_') ? 'unknown' : block.kind;

// Use both endpoint blocks, even at byte zero or in a backwards range.
export function blockState(blocks, index, range) {
  if (!range) return { type: 'none', menu: 'mixed', tasks: false };
  const a = index.get(range.anchor.id), b = index.get(range.head.id);
  const selected = blocks.slice(Math.min(a, b), Math.max(a, b) + 1);
  const first = typeOf(selected[0]);
  const type = selected.every(block => typeOf(block) === first) ? first : 'mixed';
  return { type, menu: blockNames.has(type) ? type : 'mixed', tasks: selected.some(block => block.kind === 'task') };
}

export const listTarget = (type, list) => type === list ? 'paragraph' : list;
export const originName = new Map(['none', 'command', 'transaction', 'composition', 'undo', 'redo', 'host']
  .map(name => [c['ORIGIN_' + name.toUpperCase()], name]));

export function linkMode(range, link) {
  if (link) return 'edit';
  return range && same(range.anchor, range.head) ? 'insert' : 'set';
}

const encoder = new TextEncoder();
export function insertLink(destination, label) {
  const url = encoder.encode(destination);
  const text = encoder.encode(label);
  const data = new Uint8Array(url.length + text.length);
  data.set(url);
  data.set(text, url.length);
  return { param: url.length, data };
}
