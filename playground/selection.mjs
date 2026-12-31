import { resolveRange } from './boundary.mjs';
import { toByte } from './offsets.mjs';

// Ranges may end on a span or paragraph boundary as well as inside a text node.
function paragraph(view, node) {
  if (!view.contains(node)) return null;
  return (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest('p');
}

// Browsers may put an end on the view itself or on whatever comes before or after it.
function boundary(view, node, offset) {
  const p = paragraph(view, node);
  if (!p) {
    if (node === view) return { gap: offset };
    const contents = document.createRange();
    contents.selectNodeContents(view);
    return { gap: contents.comparePoint(node, offset) < 0 ? 0 : view.children.length };
  }
  const prefix = document.createRange();
  prefix.setStart(p, 0);
  prefix.setEnd(node, offset);
  return { block: Number(p.dataset.block), index: prefix.toString().length };
}

function point(p, index) {
  for (const run of p.children) {
    if (!run.firstChild) break;
    if (index <= run.textContent.length) return [run.firstChild, index];
    index -= run.textContent.length;
  }
  return [p, 0];
}

export function selectionController(view, caret, changed) {
  const sheet = view.parentElement;
  const selection = window.getSelection();
  let position = null;
  let range;

  function draw() {
    caret.hidden = !range?.collapsed;
    if (caret.hidden) return;
    const p = view.children[position.block];
    const line = range.getClientRects()[0];
    const box = p.getBoundingClientRect();
    const origin = sheet.getBoundingClientRect();
    const x = line?.left ?? (getComputedStyle(p).direction === 'rtl' ? box.right : box.left);
    caret.style.left = x - origin.left + 'px';
    caret.style.top = (line?.top ?? box.top) - origin.top + sheet.scrollTop + 'px';
    caret.style.height = (line?.height || box.height) + 'px';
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
      const text = p.textContent;
      next.from = toByte(text, next.start);
      next.to = next.start === next.end ? next.from : toByte(text, next.end);
      if (next.from === null || next.to === null) {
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
      Array.from(view.children, p => p.textContent.length),
    );
    if (next) update(next);
  }

  document.addEventListener('selectionchange', capture);
  view.addEventListener('click', event => {
    if (event.shiftKey || !selection.isCollapsed) return;
    const p = event.target.closest('p');
    if (!p) return;
    const { clientX: x, clientY: y } = event;
    const hit = document.caretPositionFromPoint?.(x, y);
    const fallback = hit ? null : document.caretRangeFromPoint?.(x, y);
    const node = hit?.offsetNode ?? fallback?.startContainer;
    if (node && p.contains(node)) selection.collapse(node, hit?.offset ?? fallback.startOffset);
    else selection.collapse(p, 0);
    capture();
  });

  view.addEventListener('keydown', event => {
    const direction = {
      ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'backward', ArrowDown: 'forward',
      Home: 'backward', End: 'forward',
    }[event.key];
    if (!direction || !view.children.length) return;
    event.preventDefault();
    if (!paragraph(view, selection.focusNode) || !paragraph(view, selection.anchorNode)) {
      if (!range) update({ block: 0, start: 0, end: 0 });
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
  });

  new ResizeObserver(draw).observe(view);
  return {
    get current() { return position; },
    reset(next) {
      if (view.contains(selection.anchorNode)) selection.removeAllRanges();
      if (!view.children.length) return update(null);
      const { block, start, end } = next ?? { block: 0, start: 0, end: 0 };
      // The text after the caret may be cut from view.
      const shown = view.children[block].textContent.length;
      update({ block, start: Math.min(start, shown), end: Math.min(end, shown) });
      if (range && !range.collapsed) restore();
    },
  };
}
