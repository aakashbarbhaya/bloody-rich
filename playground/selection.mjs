import { resolveRange } from './boundary.mjs';

// The paragraph or read-only box around a node. Ranges may end on a span or block boundary as
// well as inside a text node.
function topBlock(view, node) {
  if (!view.contains(node)) return null;
  return (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest('[data-block]');
}

// Browsers may put an end on the view itself or on whatever comes before or after it.
function boundary(view, node, offset) {
  const block = topBlock(view, node);
  if (!block) {
    if (node === view) return { gap: offset };
    const contents = document.createRange();
    contents.selectNodeContents(view);
    return { gap: contents.comparePoint(node, offset) < 0 ? 0 : view.children.length };
  }
  const prefix = document.createRange();
  prefix.setStart(block, 0);
  prefix.setEnd(node, offset);
  return { block: Number(block.dataset.block), index: prefix.toString().length };
}

function point(p, index) {
  for (const run of p.children) {
    if (!run.firstChild) break;
    if (index <= run.textContent.length) return [run.firstChild, index];
    index -= run.textContent.length;
  }
  return [p, 0];
}

export function selectionController(view, caret, run, byteOffset, changed) {
  const sheet = view.parentElement;
  const selection = window.getSelection();
  let position = null;
  let range;

  function draw() {
    caret.hidden = !range?.collapsed;
    if (caret.hidden) return;
    const p = view.children[position.block];
    const chip = range.startContainer.parentElement?.closest('.chip');
    const line = chip?.getBoundingClientRect() ?? range.getClientRects()[0];
    const box = p.getBoundingClientRect();
    const origin = sheet.getBoundingClientRect();
    const after = chip && (range.startOffset === 1) !== (getComputedStyle(p).direction === 'rtl');
    const x = after ? line.right : line?.left ?? (getComputedStyle(p).direction === 'rtl' ? box.right : box.left);
    caret.style.left = x - origin.left + 'px';
    caret.style.top = (line?.top ?? box.top) - origin.top + sheet.scrollTop + 'px';
    caret.style.height = (line?.height || box.height) + 'px';
  }

  function firstParagraph() {
    const p = view.querySelector(':scope > p');
    return p ? { block: Number(p.dataset.block), start: 0, end: 0 } : null;
  }

  function update(next) {
    position = next;
    range = null;
    CSS.highlights?.delete('picked');
    if (next && !next.error) {
      const p = view.children[next.block];
      range = document.createRange();
      range.setStart(...point(p, next.start));
      range.setEnd(...point(p, next.end));
      next.from = byteOffset(next.block, next.start);
      next.to = next.start === next.end ? next.from : byteOffset(next.block, next.end);
      if (next.from === undefined || next.to === undefined) {
        position = { error: 'Choose a position between characters.' };
        range = null;
      } else if (!range.collapsed && CSS.highlights) {
        CSS.highlights.set('picked', new Highlight(range));
      }
    }
    draw();
    changed(position);
  }

  function restore() {
    if (!range) return;
    selection.removeAllRanges();
    selection.addRange(range.cloneRange());
  }

  function capture() {
    if (!view.children.length || !selection.rangeCount) return;
    const current = selection.getRangeAt(0);
    if (!current.intersectsNode(view)) return;
    const next = resolveRange(
      boundary(view, current.startContainer, current.startOffset),
      boundary(view, current.endContainer, current.endOffset),
      Array.from(view.children, block => block.matches('p') ? block.textContent.length : null),
    );
    if (next) return update(next);
    // None of a paragraph's text is in the range, though it may end where a paragraph starts. Clear
    // it only if it lies in the view and on a read-only box, not if it began elsewhere on the page.
    if (view.contains(current.commonAncestorContainer) &&
        Array.from(view.children).some(block => block.matches('.readonly') && current.intersectsNode(block))) {
      selection.removeAllRanges();
      update(null);
    }
  }

  // Selection events now read Wasm too. Use the same trap recovery as edits.
  document.addEventListener('selectionchange', () => run(capture));
  view.addEventListener('click', event => run(() => {
    if (event.target.closest('.readonly')) {
      selection.removeAllRanges();
      return update(null);
    }
    if (event.shiftKey || !selection.isCollapsed) return;
    const p = event.target.closest('p');
    if (!p) return;
    const { clientX: x, clientY: y } = event;
    if (event.target.matches('.chip')) {
      const box = event.target.getBoundingClientRect();
      const after = (x > box.left + box.width / 2) !== (getComputedStyle(p).direction === 'rtl');
      selection.collapse(event.target.firstChild, Number(after));
      return capture();
    }
    const hit = document.caretPositionFromPoint?.(x, y);
    const fallback = hit ? null : document.caretRangeFromPoint?.(x, y);
    const node = hit?.offsetNode ?? fallback?.startContainer;
    if (node && p.contains(node)) selection.collapse(node, hit?.offset ?? fallback.startOffset);
    else selection.collapse(p, 0);
    capture();
  }));

  view.addEventListener('keydown', event => run(() => {
    const direction = {
      ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'backward', ArrowDown: 'forward',
      Home: 'backward', End: 'forward',
    }[event.key];
    if (!direction || !view.children.length) return;
    event.preventDefault();
    if (![selection.focusNode, selection.anchorNode].every(node => topBlock(view, node)?.matches('p'))) {
      if (!range) update(firstParagraph());
      if (!range) return;
      restore();
    }
    const unit = ['Home', 'End'].includes(event.key) ? 'lineboundary'
      : ['ArrowUp', 'ArrowDown'].includes(event.key) ? 'line'
      : event.altKey || event.ctrlKey ? 'word' : 'character';
    const oldNode = selection.focusNode;
    const oldOffset = selection.focusOffset;
    selection.modify(event.shiftKey ? 'extend' : 'move', direction, unit);
    if (!view.contains(selection.focusNode)) {
      if (event.shiftKey) selection.extend(oldNode, oldOffset);
      else selection.collapse(oldNode, oldOffset);
    }
    capture();
    if (!caret.hidden) caret.scrollIntoView({ block: 'nearest' });
  }));

  new ResizeObserver(draw).observe(view);
  return {
    get current() { return position; },
    reset(next) {
      // An end left on the replaced content would make the rest of the range select the new document.
      if ([selection.anchorNode, selection.focusNode].some(node => view.contains(node))) selection.removeAllRanges();
      const target = next ?? firstParagraph();
      if (!target) return update(null);
      const { block, start, end } = target;
      // The text after the caret may be cut from view.
      const shown = view.children[block].textContent.length;
      update({ block, start: Math.min(start, shown), end: Math.min(end, shown) });
      if (range && !range.collapsed) restore();
    },
  };
}
