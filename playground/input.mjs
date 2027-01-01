// Keys and beforeinput share actions. A cancelled keydown normally suppresses
// beforeinput, but some hosts deliver both before the matching keyup.
export const inputs = new Map(Object.entries({
  insertText: 'insert_text',
  insertFromPaste: 'insert_text',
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

export function listen(view, run, editor) {
  const mac = navigator.platform.startsWith('Mac');
  let escape = false;
  let handled;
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
    run(() => {
      editor.capture();
      const action = keyAction(event, mac, editor.rtl());
      if (!action) return;
      event.preventDefault();
      handled = action;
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
      const data = event.dataTransfer?.getData('text/plain') ?? event.data ?? '';
      editor.act(action, data, false, event.dataTransfer);
    });
  });
  on('drop', event => {
    event.preventDefault();
    run(() => editor.unsupported('insertFromDrop'));
  });
  on('paste', event => {
    event.preventDefault();
    if (editor.composing()) return;
    run(() => {
      editor.capture();
      editor.act('insert_text', event.clipboardData.getData('text/plain'));
    });
  });
  on('cut', event => {
    event.preventDefault();
    if (editor.composing()) return;
    run(() => {
      editor.capture();
      editor.act('cut', '', false, event.clipboardData);
    });
  });
  // On a non-cancellable edit the browser may have changed the DOM after beforeinput.
  on('input', () => {
    if (!editor.composing() || editor.readOnly()) run(editor.repair);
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
