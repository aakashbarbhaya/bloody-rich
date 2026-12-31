import { cut, toByte } from './offsets.mjs';

export const count = n => n.toLocaleString('en-US');

export function viewModel(saved) {
  const { blocks, attrs } = JSON.parse(saved);
  return blocks.map(block => ({
    lang: block.attrs?.lang ?? attrs?.lang ?? '',
    dir: block.attrs?.dir ?? 'auto',
    runs: block.content ?? [],
  }));
}

export function hasMark(runs, start, end, mark) {
  let position = 0;
  for (const run of runs) {
    const next = position + run.text.length;
    if (position < end && next > start && !run.marks?.includes(mark)) return false;
    position = next;
  }
  return start < end;
}

// Rendering a document near the size limit would freeze the page, so the view shows its start.
// Every paragraph and run needs a DOM element, which counts as this much text.
export const VIEW_LIMIT = 65536;
const ELEMENT_COST = 32;

// Text inserted where the view is cut would land out of sight, so the view extends to the
// caret, up to twice its usual size in all, elements included.
export function excerpt(blocks, caret) {
  const shown = [];
  let left = VIEW_LIMIT;
  for (const [index, block] of blocks.entries()) {
    if (left <= 0) return { blocks: shown, complete: false };
    left -= ELEMENT_COST;
    const runs = [];
    let position = 0;
    for (const run of block.runs) {
      const room = left - ELEMENT_COST;
      const needed = caret?.block === index ? Math.min(caret.end - position, room + VIEW_LIMIT) : 0;
      const text = cut(run.text, Math.max(room, needed, 0));
      if (text) runs.push({ ...run, text });
      if (text.length < run.text.length) {
        if (runs.length) shown.push({ ...block, runs });
        return { blocks: shown, complete: false, cutParagraph: runs.length > 0 };
      }
      left -= ELEMENT_COST + text.length;
      position += text.length;
    }
    shown.push({ ...block, runs });
  }
  return { blocks: shown, complete: true };
}

export function viewNotice(total, { blocks, complete, cutParagraph }) {
  if (!total) return 'This document has no paragraphs. Load another document to try edits.';
  if (complete) return '';
  const text = cutParagraph && blocks.at(-1).runs.map(run => run.text).join('');
  const end = cutParagraph ? `, the last one cut at byte ${count(toByte(text, text.length))}` : '';
  return `Too large to show in full. Paragraphs shown: ${count(blocks.length)} of ${count(total)}${end}. ` +
    'The saved document is complete.';
}

export function renderDocument(view, blocks) {
  const fragment = document.createDocumentFragment();
  for (const [index, block] of blocks.entries()) {
    const p = document.createElement('p');
    p.dataset.block = index;
    p.dir = block.dir;
    if (block.lang) p.lang = block.lang;
    for (const { text, marks = [] } of block.runs) {
      const run = document.createElement('span');
      run.textContent = text;
      if (marks.includes('bold')) run.classList.add('bold');
      if (marks.includes('italic')) run.classList.add('italic');
      p.append(run);
    }
    if (!block.runs.length) p.append(document.createElement('br'));
    fragment.append(p);
  }
  view.replaceChildren(fragment);
}

// Add whitespace to canonical JSON without reordering integer-like extension keys.
export function pretty(saved) {
  let indent = '';
  let result = '';
  let start = 0;
  for (let i = 0; i < saved.length; i++) {
    const token = saved[i];
    if (token === '"') {
      while (++i < saved.length && saved[i] !== '"') {
        if (saved[i] === '\\') i++;
      }
      continue;
    }
    if (token === '}' || token === ']') {
      indent = indent.slice(2);
      result += saved.slice(start, i) + '\n' + indent;
      start = i;
    } else if (token === '{' || token === '[' || token === ',' || token === ':') {
      if (token === '{' || token === '[') {
        if (saved[i + 1] === '}' || saved[i + 1] === ']') {
          i++;
          continue;
        }
        indent += '  ';
      }
      result += saved.slice(start, i + 1) + (token === ':' ? ' ' : '\n' + indent);
      start = i + 1;
    }
  }
  return result + saved.slice(start);
}

export const PREVIEW_LIMIT = 262144;

// Indentation can multiply the length, so both the input and the result are cut.
export function preview(saved) {
  const whole = pretty(cut(saved, PREVIEW_LIMIT));
  const text = cut(whole, PREVIEW_LIMIT);
  return { text, complete: saved.length <= PREVIEW_LIMIT && text === whole };
}

export function renderJSON(panel, text) {
  panel.textContent = text;
  if (!CSS.highlights) return;
  CSS.highlights.delete('keys');
  if (text.length > 65536) return;
  const keys = new Highlight();
  for (const match of text.matchAll(/^ +("(?:[^"\\]|\\.)*"):/gm)) {
    const end = match.index + match[0].length - 1;
    const range = document.createRange();
    range.setStart(panel.firstChild, end - match[1].length);
    range.setEnd(panel.firstChild, end);
    keys.add(range);
  }
  CSS.highlights.set('keys', keys);
}
