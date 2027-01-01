import { cut } from './offsets.mjs';

export const count = n => n.toLocaleString('en-US');

export function viewModel(saved) {
  const { blocks, attrs } = JSON.parse(saved);
  const read = block => ({
    id: block.id,
    kind: block.kind,
    attrs: block.attrs,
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

export const marks = ['bold', 'italic', 'underline', 'strikethrough', 'code'];
const list = new Set(['numbered', 'bullet', 'task']);
const text = new Set(['paragraph', 'heading', 'quote', 'code', ...list]);
export const atomic = block => !text.has(block.kind);

// ADR-079. A sibling replaces the deeper lists, preserving the counts of its ancestors.
export function ordinals(blocks) {
  const counts = Array(9).fill(0);
  return blocks.map(({ kind, attrs }) => {
    const level = list.has(kind) ? attrs?.indent ?? 0 : 0;
    if (kind === 'numbered') {
      counts.fill(0, level + 1);
      return ++counts[level];
    }
    counts.fill(0, level);
    return null;
  });
}

// Rendering a document near the size limit would freeze the page, so the view shows its start.
// Every paragraph and run needs a DOM element, which counts as this much text.
export const VIEW_LIMIT = 65536;
const ELEMENT_COST = 32;

// Count every DOM span against the view limit, including raw line terminators
// painted as spaces. Split lazily so a huge run never creates a huge array.
function* pieces(block) {
  for (const run of block.runs) {
    if (block.kind === 'code' || !/[\r\n\u2028\u2029]/.test(run.text)) {
      yield run;
    } else {
      for (const [text] of run.text.matchAll(/[^\r\n\u2028\u2029]+|[\r\n\u2028\u2029]/g)) {
        yield { ...run, text, space: /^[\r\n\u2028\u2029]$/.test(text) };
      }
    }
  }
}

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
      const box = block.kind && atomic(block) && block.kind !== 'divider';
      if (block.children) copy.children = [];
      if (box) {
        left -= ELEMENT_COST + block.kind.length;
        if (block.label) {
          left -= ELEMENT_COST;
          copy.label = takeLabel(block.label);
        }
      }
      let position = 0;
      for (const run of pieces(block)) {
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
  if (!total) return 'This document has no blocks. Load another document to try edits.';
  if (complete) return '';
  if (mixed) return 'Too large to show in full. Only the start is shown. The saved document is complete.';
  const text = cutParagraph && blocks.at(-1).runs.map(run => run.text).join('');
  const end = cutParagraph ? `, the last one cut at byte ${count(new TextEncoder().encode(text).length)}` : '';
  return `Too large to show in full. Paragraphs shown: ${count(blocks.length)} of ${count(total)}${end}. ` +
    'The saved document is complete.';
}

function renderRun(element, { text, marks: styles = [], kind, label, space }) {
  const run = document.createElement('span');
  if (kind) {
    run.className = kind === 'break' ? 'chip hard-break' : 'chip';
    run.dataset.label = kind === 'break' ? '↵' : label || kind;
    run.setAttribute('aria-label', kind === 'break' ? 'Line break' : run.dataset.label);
  }
  for (const mark of styles) {
    if (marks.includes(mark)) run.classList.add(mark);
    if (mark.kind === 'link') {
      run.classList.add('link');
      run.title = mark.attrs.href;
    }
  }
  if (space) run.classList.add('space');
  run.textContent = text;
  element.append(run);
}

export function renderDocument(view, blocks) {
  const fragment = document.createDocumentFragment();
  const numbers = ordinals(blocks);
  function render(block, index) {
    const { kind, attrs } = block;
    const top = index !== undefined;
    const element = document.createElement(top && !atomic(block) ? 'p' : 'div');
    if (top) element.dataset.block = index;
    element.dir = block.dir;
    if (block.lang) element.lang = block.lang;
    if (atomic(block)) {
      element.contentEditable = 'false';
      if (kind === 'divider') {
        element.className = 'divider';
        element.setAttribute('role', 'separator');
        return element;
      }
      element.className = 'readonly';
      const info = document.createElement('code');
      info.textContent = kind + ' · Select as a whole';
      info.dir = 'ltr';
      element.append(info);
      if (block.label) {
        const label = document.createElement('strong');
        label.textContent = block.label;
        element.append(label);
      }
    } else {
      element.dataset.kind = kind;
      if (kind === 'heading') {
        element.setAttribute('role', 'heading');
        element.setAttribute('aria-level', attrs.level);
      }
      if (top && list.has(kind)) {
        element.style.setProperty('--indent', attrs?.indent ?? 0);
        element.dataset.marker = kind === 'numbered' ? numbers[index] + '.'
          : kind === 'bullet' ? '•' : attrs?.checked ? '☑' : '☐';
      }
    }
    for (const run of block.runs) renderRun(element, run);
    const last = block.runs.at(-1);
    if (!atomic(block) && (!last || last.kind === 'break' || (kind === 'code' && last.text.endsWith('\n')))) {
      element.append(document.createElement('br'));
    }
    for (const child of block.children) element.append(render(child));
    // Only the text paragraph participates in point(). The input contributes
    // no text to a range measured from the start of the row.
    if (top && kind === 'task') {
      const row = document.createElement('div');
      row.dataset.block = index;
      row.dataset.kind = kind;
      row.dataset.marker = element.dataset.marker;
      row.dir = element.dir;
      row.style.setProperty('--indent', attrs?.indent ?? 0);
      delete element.dataset.block;
      delete element.dataset.marker;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.contentEditable = 'false';
      box.checked = Boolean(attrs?.checked);
      const label = cut(element.textContent, 64);
      box.setAttribute('aria-label', label ? 'Done: ' + label : 'Task');
      row.append(box, element);
      return row;
    }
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
