// Keys and beforeinput share actions. A cancelled keydown normally suppresses
// beforeinput, but some hosts deliver both in one task.
export const inputs = new Map(Object.entries({
  insertText: 'insert_text',
  insertFromPaste: 'paste',
  insertFromPasteAsQuotation: 'paste',
  insertParagraph: 'split_block',
  insertLineBreak: 'insert_break',
  deleteContentBackward: 'delete_backward',
  deleteContentForward: 'delete_forward',
  deleteWordBackward: 'word backward',
  deleteWordForward: 'word forward',
  deleteSoftLineBackward: 'line backward',
  deleteSoftLineForward: 'line forward',
  deleteHardLineBackward: 'line backward',
  deleteHardLineForward: 'line forward',
  deleteByCut: 'cut',
  formatBold: 'bold',
  formatItalic: 'italic',
  formatUnderline: 'underline',
  formatStrikeThrough: 'strikethrough',
  historyUndo: 'undo',
  historyRedo: 'redo',
}));

const shortcuts = new Map(Object.entries({
  k: 'link',
  b: 'bold',
  i: 'italic',
  u: 'underline',
  'shift+x': 'strikethrough',
  e: 'code',
  z: 'undo',
  'shift+z': 'redo',
  a: 'select_all',
  enter: 'insert_paragraph',
  arrowup: 'move document backward',
  arrowdown: 'move document forward',
}));

const visual = new Map(Object.entries({
  arrowup: 'visual line backward',
  arrowdown: 'visual line forward',
  home: 'visual lineboundary backward',
  end: 'visual lineboundary forward',
  pageup: 'visual page backward',
  pagedown: 'visual page forward',
}));

export function keyAction(event, mac, rtl) {
  const { shiftKey: shift, ctrlKey: ctrl, altKey: alt, metaKey: meta } = event;
  const key = event.key.toLowerCase();
  const mod = mac ? meta : ctrl;
  const word = mac ? alt : ctrl;
  if (key === 'tab' && !ctrl && !alt && !meta) return shift ? 'outdent' : 'indent';
  if (ctrl && key === 'y') return 'redo';
  if (ctrl && key === 'home') return 'move document backward';
  if (ctrl && key === 'end') return 'move document forward';
  if (key === 'arrowleft' || key === 'arrowright') {
    const way = (key === 'arrowright') !== rtl ? 'forward' : 'backward';
    if (mac && meta && !alt) return 'visual lineboundary ' + way;
    return 'move ' + (word ? 'word ' : 'cluster ') + way;
  }
  if (key === 'backspace' || key === 'delete') {
    const way = key === 'delete' ? 'forward' : 'backward';
    return (word ? 'word ' : mac && meta ? 'line ' : 'delete_') + way;
  }
  if (mod && alt && /^[1-6]$/.test(key)) return 'heading_' + key;
  if (mod && !alt) {
    const action = shortcuts.get(shift && !key.startsWith('arrow') ? 'shift+' + key : key);
    if (action) return action;
  }
  if (key === 'enter') return shift ? 'insert_break' : 'split_block';
  return visual.get(key);
}

// Exactly Shift with the platform's paste shortcut.
export function plainPaste({ key, shiftKey, ctrlKey, altKey, metaKey }, mac) {
  return key.toLowerCase() === 'v' && shiftKey && !altKey && metaKey === mac && ctrlKey === !mac;
}

export function visualMove(view, unit, way, extend) {
  const selection = getSelection();
  const change = extend ? 'extend' : 'move';
  if (unit !== 'page') return selection.modify(change, way, unit);
  // Selection.modify has no page unit. Ask layout for successive visual lines.
  const height = view.parentElement.clientHeight;
  const top = () => {
    const range = document.createRange();
    range.setStart(selection.focusNode, selection.focusOffset);
    // Chrome extends to the paragraph itself at column zero. A collapsed
    // range there has no rectangles, but the paragraph has a line box.
    const rect = range.getClientRects()[0] ?? selection.focusNode.getBoundingClientRect();
    return rect.top + view.parentElement.scrollTop + window.scrollY;
  };
  const start = top();
  for (let i = 0; i < height && Math.abs(top() - start) < height; i++) {
    const before = top();
    selection.modify(change, way, 'line');
    if (before === top()) break;
  }
}

const fragmentType = 'application/x-bloodyrichtext-fragment';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

function offer(data, plain, fallback) {
  const read = type => data.types.includes(type) ? encoder.encode(data.getData(type)) : null;
  if (!data) return { text: fallback == null ? null : encoder.encode(fallback) };
  return {
    fragment: plain ? null : read(fragmentType),
    html: plain ? null : read('text/html'),
    text: read('text/plain'),
  };
}

export function writeClip(data, clip) {
  data.setData('text/plain', decoder.decode(clip.text));
  data.setData('text/html', decoder.decode(clip.html));
  data.setData(fragmentType, decoder.decode(clip.fragment));
}

export async function writeClipboard(clip) {
  const parts = {
    'text/plain': new Blob([clip.text], { type: 'text/plain' }),
    'text/html': new Blob([clip.html], { type: 'text/html' }),
  };
  const custom = 'web ' + fragmentType;
  if (ClipboardItem.supports?.(custom)) {
    parts[custom] = new Blob([clip.fragment], { type: fragmentType });
    try {
      return await navigator.clipboard.write([new ClipboardItem(parts)]);
    } catch (error) {
      if (error.name !== 'NotSupportedError' && error.name !== 'DataError' && error.name !== 'TypeError') throw error;
      delete parts[custom];
    }
  }
  await navigator.clipboard.write([new ClipboardItem(parts)]);
}

export function listen(view, run, editor) {
  const mac = navigator.platform.startsWith('Mac');
  let escape = false;
  let handled;
  // What one event tells the next one holds only for the rest of its task. No keyup can be relied on:
  // macOS withholds the one of a letter while Command is held, and a menu action has none.
  function remember(action) {
    handled = action;
    // An older timer cannot run inside a later event's task, so it needs no cancelling.
    setTimeout(() => { handled = undefined; });
  }
  // A native checkbox owns its Space key and input events. A modal
  // dialog owns all editing until it returns focus to the document.
  function on(type, handler) {
    view.addEventListener(type, event => {
      if (editor.modal() || event.target.matches('input')) return;
      handler(event);
    });
  }
  on('keydown', event => {
    if (event.isComposing || editor.composing()) return;
    handled = undefined;
    if (escape && event.key === 'Tab') {
      escape = false;
      return;
    }
    escape = event.key === 'Escape';
    // Let the browser raise paste. Chrome's pasteAndMatchStyle already offers only text. A paste with
    // every flavour counts as this key's only in the same task.
    if (plainPaste(event, mac)) remember('plain paste');
    run(() => {
      editor.capture();
      const action = keyAction(event, mac, editor.rtl());
      if (!action) return;
      event.preventDefault();
      remember(action);
      editor.act(action, '', event.shiftKey);
    });
  });
  on('keyup', () => { handled = undefined; });
  on('blur', () => { escape = false; handled = undefined; });

  on('beforeinput', event => {
    event.preventDefault();
    if (editor.composing()) return;
    const action = inputs.get(event.inputType);
    if (!action) return run(() => editor.unsupported(event.inputType));
    if (action === handled) return;
    run(() => {
      editor.capture();
      if (action === 'paste') return editor.paste(offer(event.dataTransfer, handled === 'plain paste', event.data));
      if (action === 'cut') return editor.copy(true);
      editor.act(action, event.data ?? '');
    });
  });
  on('drop', event => {
    event.preventDefault();
    run(() => editor.unsupported('insertFromDrop'));
  });
  for (const type of ['paste', 'copy', 'cut']) on(type, event => {
    event.preventDefault();
    if (editor.composing()) return;
    run(() => {
      editor.capture();
      if (type === 'paste') editor.paste(offer(event.clipboardData, handled === 'plain paste'));
      else editor.copy(type === 'cut', event.clipboardData);
      remember(type);
    });
  });
  // On a non-cancellable edit the browser may have changed the DOM after beforeinput.
  on('input', () => {
    if (!editor.composing() || editor.refused()) run(editor.repair);
  });
  on('compositionstart', () => run(editor.begin));
  on('compositionupdate', event => run(() => editor.update(event.data)));
  on('compositionend', event => run(() => editor.end(event.data)));
  document.addEventListener('selectionchange', () => run(editor.capture));
  on('click', event => run(() => {
    if (editor.composing()) return;
    const atom = event.target.closest('#view > [contenteditable="false"]');
    const object = atom ?? event.target.closest('.chip');
    if (object && event.detail === 1 && (atom || event.shiftKey || getSelection().isCollapsed)) {
      const box = object.getBoundingClientRect();
      const rtl = getComputedStyle(object).direction === 'rtl';
      const after = (event.clientX > box.left + box.width / 2) !== rtl;
      editor.edge(object, after, event.shiftKey);
    } else editor.capture();
  }));
}
