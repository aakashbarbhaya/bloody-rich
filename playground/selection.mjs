import c from './status.mjs';
import { atomic } from './render.mjs';

export function same(a, b) {
  return a.id === b.id && a.place === b.place && a.offset === b.offset;
}

const edge = (block, after) => ({ id: block.id, place: after ? c.PLACE_AFTER : c.PLACE_BEFORE, offset: 0 });
export function first(block) {
  return atomic(block) ? edge(block, false) : { id: block.id, place: c.PLACE_OFFSET, offset: 0 };
}

export function describe({ id, place, offset }) {
  return id + ' · ' + (place === c.PLACE_OFFSET ? 'byte ' + offset : place === c.PLACE_BEFORE ? 'Before' : 'After');
}

// The offset reads take a top-level index, while the selection always names a stable ID.
export function mapping(view, blocks, bridge, handle) {
  const index = new Map(blocks.map((block, i) => [block.id, i]));
  function host(end) {
    const block = index.get(end.id);
    const units = end.place === c.PLACE_OFFSET
      ? bridge.hostOffset(handle, block, end.offset, c.UNIT_UTF16).value : 0;
    return { block, end: units };
  }

  function textElement(block) {
    const row = view.children[block];
    return blocks[block].kind === 'task' ? row?.lastElementChild : row;
  }

  function point(end) {
    const { block, end: units } = host(end);
    const element = textElement(block);
    if (!element) return null;
    if (end.place !== c.PLACE_OFFSET) return [view, block + Number(end.place === c.PLACE_AFTER)];
    let left = units;
    for (const [child, run] of Array.from(element.children).entries()) {
      if (!run.firstChild) break;
      // A trailing break paints its newline after the U+FFFC. Put the DOM
      // caret on the following line, outside that zero-size character.
      if (left === 1 && run.className === 'chip hard-break') {
        return [element, child + 1];
      }
      if (left <= run.textContent.length) return [run.firstChild, left];
      left -= run.textContent.length;
    }
    return left === 0 ? [element, 0] : null;
  }

  function position(node, offset, start) {
    let element;
    let units, after;
    if (node === view) {
      // A range over a child includes that child. For a caret prefer the next block.
      after = offset === view.children.length || (!start && offset > 0);
      element = view.children[offset - Number(after)];
      units = after ? element.textContent.length : 0;
    } else {
      element = node;
      while (element.parentNode !== view) element = element.parentNode;
      const prefix = document.createRange();
      prefix.setStart(element, 0);
      prefix.setEnd(node, offset);
      units = prefix.toString().length;
    }
    const i = Number(element.dataset.block);
    const block = blocks[i];
    if (atomic(block)) return edge(block, after ?? (units > 0 || (!start && !element.textContent)));
    // A browser can put an end between surrogate halves. Move out by one unit, then
    // let the core widen the scalar boundary to a whole cluster, even across marks.
    let result = bridge.byteOffset(handle, i, units, c.UNIT_UTF16);
    if (result.status === c.EDIT_NOT_SCALAR_BOUNDARY) {
      result = bridge.byteOffset(handle, i, units + (start ? -1 : 1), c.UNIT_UTF16);
    }
    const direction = start ? c.DIRECTION_FLOOR : c.DIRECTION_CEIL;
    const offsetBytes = bridge.clusterBoundary(handle, i, result.value, direction).value;
    return { id: block.id, place: c.PLACE_OFFSET, offset: offsetBytes };
  }

  function capture(selection) {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    if (!view.children.length || !view.contains(anchorNode) || !view.contains(focusNode)) return;
    if (selection.isCollapsed) {
      const gap = anchorNode === view && anchorOffset > 0;
      const previous = gap && atomic(blocks[anchorOffset - 1]);
      const anchor = position(anchorNode, anchorOffset, anchorNode === view && !previous);
      return { anchor, head: anchor };
    }
    const range = selection.getRangeAt(0);
    const forward = range.startContainer === anchorNode && range.startOffset === anchorOffset;
    return {
      anchor: position(anchorNode, anchorOffset, forward),
      head: position(focusNode, focusOffset, !forward),
    };
  }
  return { host, point, capture, index, textElement };
}

const endpoints = s => [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];

export function display(view, caret, label) {
  const selection = getSelection();
  let restored = [];
  function matches() {
    return endpoints(selection).every((value, i) => restored[i] === value);
  }

  function show(map, range, scroll) {
    caret.hidden = true;
    for (const el of view.querySelectorAll('.selected, .before, .after')) el.classList.remove('selected', 'before', 'after');
    const a = range && map.point(range.anchor);
    const b = range && map.point(range.head);
    const collapsed = range && same(range.anchor, range.head);
    label.textContent = range ? describe(range.anchor) + (collapsed ? '' : ' → ' + describe(range.head))
      : view.children.length ? 'No selection' : 'No blocks';

    // A focused editing host silently recreates a removed caret at byte zero.
    // Project a clipped endpoint onto the view boundary and ignore its echo.
    const clipped = range && (!a || !b);
    view.classList.toggle('clipped', Boolean(clipped));
    if (clipped) label.append(' · Outside preview');
    if (range) {
      const boundary = [view, view.children.length];
      const desired = [...(a ?? boundary), ...(b ?? boundary)];
      if (!endpoints(selection).every((value, i) => desired[i] === value)) selection.setBaseAndExtent(...desired);
    } else {
      if (view.contains(selection.anchorNode) || view.contains(selection.focusNode)) selection.removeAllRanges();
    }
    restored = endpoints(selection);
    if (!range) return;

    const limit = end => map.index.get(end.id) + Number(end.place === c.PLACE_AFTER);
    const left = limit(range.anchor), right = limit(range.head);
    for (const el of view.querySelectorAll(':scope > [contenteditable="false"]')) {
      const i = Number(el.dataset.block);
      if (i >= Math.min(left, right) && i < Math.max(left, right)) el.classList.add('selected');
    }
    if (!b) return;
    const element = map.textElement(map.index.get(range.head.id));
    if (range.head.place !== c.PLACE_OFFSET) {
      if (collapsed) element.classList.add(range.head.place === c.PLACE_BEFORE ? 'before' : 'after');
      if (scroll) element.scrollIntoView({ block: 'nearest' });
      return;
    }
    const line = document.createRange();
    line.setStart(...b);
    const chip = b[0].parentElement.closest('.chip');
    const between = b[0] === element;
    const rect = chip?.getBoundingClientRect() ?? line.getClientRects()[0] ??
      element.children[b[1]]?.getBoundingClientRect() ?? element.getBoundingClientRect();
    const sheet = view.parentElement;
    const origin = sheet.getBoundingClientRect();
    const style = getComputedStyle(element);
    const after = Boolean(chip && b[1] === 1) !== (style.direction === 'rtl');
    caret.style.left = (after ? rect.right : rect.left) - origin.left + 'px';
    caret.style.top = rect.top - origin.top + sheet.scrollTop + 'px';
    caret.style.height = (rect.height || parseFloat(style.lineHeight)) + 'px';
    caret.hidden = !collapsed || !(chip || between);
    if (scroll) {
      if (rect.top < origin.top) sheet.scrollTop += rect.top - origin.top;
      if (rect.bottom > origin.bottom) sheet.scrollTop += rect.bottom - origin.bottom;
      sheet.scrollIntoView({ block: 'nearest' });
    }
  }
  return { show, matches };
}

// Clipboard text uses the full committed blocks, including any part beyond the preview.
function plain(block, from = 0, to = Infinity) {
  let at = 0;
  const text = block.runs.map(run => {
    const start = at;
    at += run.text.length;
    if (!run.kind) return run.text.slice(Math.max(0, from - start), Math.max(0, to - start));
    if (start < from || start >= to) return '';
    return run.kind === 'break' ? '\n' : run.label || run.kind;
  }).join('');
  if (block.runs.length || !atomic(block) || block.kind === 'divider') return [text];
  return block.children.length ? [] : [block.label || block.kind];
}

export function clipboardText(blocks, map, { anchor, head }) {
  function lines(block) {
    return plain(block).concat(block.children.flatMap(lines));
  }
  const order = end => map.index.get(end.id) + Number(end.place === c.PLACE_AFTER);
  const ends = [anchor, head].sort((a, b) =>
    map.index.get(a.id) - map.index.get(b.id) || a.offset - b.offset || a.place - b.place);
  const start = map.host(ends[0]), end = map.host(ends[1]);
  const result = [];
  for (let i = start.block; i <= end.block; i++) {
    const block = blocks[i];
    if (atomic(block)) {
      if (i >= order(ends[0]) && i < order(ends[1])) result.push(...lines(block));
    } else result.push(...plain(block, i === start.block ? start.end : 0, i === end.block ? end.end : Infinity));
  }
  return result.join('\n');
}
