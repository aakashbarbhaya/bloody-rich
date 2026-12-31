import { createHeadlessEditor } from '@lexical/headless';
import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { HeadingNode, $createHeadingNode } from '@lexical/rich-text';
import { ListNode, ListItemNode, $createListItemNode, $createListNode } from '@lexical/list';
import { LinkNode, $createLinkNode } from '@lexical/link';
import {
  $createParagraphNode, $createTextNode, $getRoot, $getSelection, $selectAll, UNDO_COMMAND,
} from 'lexical';
import { groupList, href, page, run } from '../documents.mjs';

export const name = 'Lexical';

function make() {
  return createHeadlessEditor({
    nodes: [HeadingNode, ListNode, ListItemNode, LinkNode],
    onError(error) { throw error; },
  });
}

function block({ type, runs }) {
  const node = type === 'heading' ? $createHeadingNode('h1')
    : type === 'item' ? $createListItemNode() : $createParagraphNode();
  for (const { text, mark } of runs) {
    const leaf = $createTextNode(text);
    if (mark === 'link') node.append($createLinkNode(href).append(leaf));
    else node.append(mark ? leaf.toggleFormat(mark) : leaf);
  }
  return node;
}

export function prepare({ blocks, index }) {
  const source = make();
  source.update(() => {
    const nodes = groupList(blocks, block, items => $createListNode('bullet').append(...items));
    $getRoot().append(...nodes);
  }, { discrete: true });
  const json = JSON.stringify(source.getEditorState().toJSON());
  function load() {
    const editor = make();
    const close = registerHistory(editor, createEmptyHistoryState(), 500);
    editor.setEditorState(editor.parseEditorState(json));
    const update = fn => editor.update(fn, { discrete: true });

    return {
      save: () => JSON.stringify(editor.getEditorState().toJSON()),
      select: (start, end = start) => update(() => {
        $getRoot().getChildAtIndex(index).getFirstChild().select(start, end);
      }),
      type: char => update(() => $getSelection().insertText(char)),
      // Lexical asks the DOM for character boundaries. The six letters here are ASCII.
      backspace: () => update(() => {
        const selection = $getSelection();
        const { key, offset } = selection.anchor;
        selection.focus.set(key, offset - 1, 'text');
        selection.removeText();
      }),
      bold: on => update(() => $getSelection().formatText('bold', on ? 1 : 0)),
      split: () => update(() => $getSelection().insertParagraph()),
      join: () => update(() => $getSelection().deleteCharacter(true)),
      paste: () => update(() => $getSelection().insertNodes(
        page.map(s => $createParagraphNode().append($createTextNode(s))))),
      clear: () => update(() => $selectAll().removeText()),
      undo: () => update(() => editor.dispatchCommand(UNDO_COMMAND, undefined)),
      close,
    };
  }
  return { expected: blocks, load };
}

export function read(json) {
  function leaf(b) {
    const runs = b.children.map(t => t.type === 'link'
      ? run(t.children[0].text, t.url === href ? 'link' : t.url)
      : run(t.text, [undefined, 'bold', 'italic'][t.format]));
    return { type: b.type === 'listitem' ? 'item' : b.type, runs };
  }
  return JSON.parse(json).root.children.flatMap(b =>
    b.type === 'list' ? b.children.map(leaf) : [leaf(b)]);
}
