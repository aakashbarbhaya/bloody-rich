import { createEditor, Editor, Transforms } from 'slate';
import { withHistory } from 'slate-history';
import { groupList, href, page, run } from '../documents.mjs';

export const name = 'Slate';

function block({ type, runs }) {
  const children = runs.map(({ text, mark }) => {
    if (mark === 'link') return { type: 'link', url: href, children: [{ text }] };
    return mark ? { text, [mark]: true } : { text };
  });
  return { type, children };
}

export function prepare({ blocks, index }) {
  const json = JSON.stringify(groupList(blocks, block, children => ({ type: 'list', children })));
  const point = offset => ({ path: [index, 0], offset });
  function load() {
    const editor = withHistory(createEditor());
    editor.isInline = node => node.type === 'link';
    editor.children = JSON.parse(json);
    Editor.normalize(editor, { force: true });
    const backspace = () => editor.deleteBackward('character');
    return {
      save: () => JSON.stringify(editor.children),
      select(start, end = start) {
        Transforms.select(editor, { anchor: point(start), focus: point(end) });
      },
      type: char => editor.insertText(char),
      backspace,
      bold: on => on ? editor.addMark('bold', true) : editor.removeMark('bold'),
      split: () => editor.insertBreak(),
      join: backspace,
      paste: () => editor.insertFragment(page.map(text => ({ type: 'paragraph', children: [{ text }] }))),
      clear() {
        Transforms.select(editor, Editor.range(editor, []));
        editor.deleteFragment();
      },
      undo: () => editor.undo(),
    };
  }
  return { expected: blocks, load };
}

export function read(json) {
  function leaf(b) {
    const runs = b.children.filter(t => t.text !== '').map(t => t.type === 'link'
      ? run(t.children[0].text, t.url === href ? 'link' : t.url)
      : run(t.text, t.bold ? 'bold' : t.italic ? 'italic' : undefined));
    return { type: b.type, runs };
  }
  return JSON.parse(json).flatMap(b => b.type === 'list' ? b.children.map(leaf) : [leaf(b)]);
}
