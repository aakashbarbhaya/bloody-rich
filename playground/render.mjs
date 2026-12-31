import { cut } from './offsets.mjs';

export const count = n => n.toLocaleString('en-US');

export function viewModel(saved) {
  const { blocks, attrs } = JSON.parse(saved);
  const read = block => ({
    kind: block.kind,
    label: block.label,
    children: block.children?.map(read) ?? [],
    lang: block.attrs?.lang ?? attrs?.lang ?? '',
    dir: block.attrs?.dir ?? 'auto',
    // Keep the DOM offset space identical to Block.to_text(). The chip's
    // label is generated content, outside the selectable string.
    runs: (block.content ?? []).map(item => item.text === undefined
      ? { text: '\ufffc', kind: item.kind, label: item.label }
      : item),
  });
  return blocks.map(read);
}

export function hasMark(runs, start, end, mark) {
  let position = 0;
  let found = false;
  for (const run of runs) {
    const next = position + run.text.length;
    if (!run.kind && position < end && next > start) {
      if (!run.marks?.includes(mark)) return false;
      found = true;
    }
    position = next;
  }
  return start < end && found;
}

// Rendering a document near the size limit would freeze the page, so the view shows its start.
// Every paragraph and run needs a DOM element, which counts as this much text.
export const VIEW_LIMIT = 65536;
const ELEMENT_COST = 32;

// Text inserted where the view is cut would land out of sight, so the view extends to the
// caret, up to twice its usual size in all, elements included.
export function excerpt(blocks, caret) {
  let left = VIEW_LIMIT;
  let complete = true;
  let cutParagraph = false;

  function takeLabel(label) {
    const shown = cut(label, Math.max(left, 0));
    left -= shown.length;
    if (shown.length < label.length) complete = false;
    return shown;
  }

  function take(items, top) {
    const shown = [];
    for (const [index, block] of items.entries()) {
      if (left <= 0) {
        complete = false;
        break;
      }
      left -= ELEMENT_COST;
      const copy = { ...block, runs: [] };
      const box = block.kind && block.kind !== 'paragraph';
      if (block.children) copy.children = [];
      if (box) {
        left -= ELEMENT_COST + block.kind.length;
        if (block.label) {
          left -= ELEMENT_COST;
          copy.label = takeLabel(block.label);
        }
      }
      let position = 0;
      for (const run of block.runs) {
        const room = left - ELEMENT_COST;
        const follow = top && caret?.block === index;
        const needed = follow ? Math.min(caret.end - position, room + VIEW_LIMIT) : 0;
        const text = cut(run.text, Math.max(room, needed, 0));
        if (text) {
          left -= ELEMENT_COST + text.length;
          const shownRun = { ...run, text };
          // Charge the label after the chip’s single U+FFFC. Only the marker counts toward the caret.
          if (run.kind !== 'break' && run.label) shownRun.label = takeLabel(run.label);
          copy.runs.push(shownRun);
        }
        if (text.length < run.text.length) {
          complete = false;
          cutParagraph = copy.runs.length > 0;
          break;
        }
        position += text.length;
      }
      if (complete && block.children?.length) copy.children = take(block.children, false);
      if (box || !block.runs.length || copy.runs.length) shown.push(copy);
      if (!complete) break;
    }
    return shown;
  }

  const shown = take(blocks, true);
  if (complete) return { blocks: shown, complete };
  return { blocks: shown, complete, cutParagraph, mixed: blocks.some(b => b.kind && b.kind !== 'paragraph') };
}

export function viewNotice(total, { blocks, complete, cutParagraph, mixed }) {
  if (!total) return 'This document has no paragraphs. Load another document to try edits.';
  if (complete) return blocks.some(b => !b.kind || b.kind === 'paragraph') ? ''
    : 'All blocks are read-only. Load a document with a top-level paragraph to try edits.';
  if (mixed) return 'Too large to show in full. Only the start is shown. The saved document is complete.';
  const text = cutParagraph && blocks.at(-1).runs.map(run => run.text).join('');
  const end = cutParagraph ? `, the last one cut at byte ${count(new TextEncoder().encode(text).length)}` : '';
  return `Too large to show in full. Paragraphs shown: ${count(blocks.length)} of ${count(total)}${end}. ` +
    'The saved document is complete.';
}

export function renderDocument(view, blocks) {
  const fragment = document.createDocumentFragment();
  function render(block, index) {
    const paragraph = block.kind === 'paragraph';
    const editable = paragraph && index !== undefined;
    const element = document.createElement(editable ? 'p' : 'div');
    if (index !== undefined) element.dataset.block = index;
    element.dir = block.dir;
    if (block.lang) element.lang = block.lang;
    if (!paragraph) {
      element.className = 'readonly';
      const info = document.createElement('code');
      info.textContent = block.kind + ' · Read-only';
      info.dir = 'ltr';
      element.append(info);
      // The line above already shows the fallback for a block without a label.
      if (block.label) {
        const label = document.createElement('strong');
        label.textContent = block.label;
        element.append(label);
      }
    }
    for (const { text, marks = [], kind, label } of block.runs) {
      const run = document.createElement('span');
      // One space per raw terminator preserves the browser's UTF-16 indexes.
      run.textContent = paragraph ? text.replace(/[\r\n\u2028\u2029]/g, ' ') : text;
      if (kind === 'break') {
        run.className = 'chip hard-break';
        run.dataset.label = '↵';
        run.setAttribute('aria-label', 'Line break');
      } else if (kind) {
        run.className = 'chip';
        run.dataset.label = label || kind;
        run.setAttribute('aria-label', run.dataset.label);
      }
      if (marks.includes('bold')) run.classList.add('bold');
      if (marks.includes('italic')) run.classList.add('italic');
      element.append(run);
    }
    if (paragraph && !block.runs.length) element.append(document.createElement('br'));
    for (const child of block.children) element.append(render(child));
    return element;
  }
  for (const [index, block] of blocks.entries()) fragment.append(render(block, index));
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
