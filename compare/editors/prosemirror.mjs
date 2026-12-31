import { Fragment, Schema, Slice } from 'prosemirror-model';
import { AllSelection, EditorState, TextSelection } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';
import { schema as basic } from 'prosemirror-schema-basic';
import { addListNodes } from 'prosemirror-schema-list';
import { groupList, href, page, run } from '../documents.mjs';

export const name = 'ProseMirror';
const schema = new Schema({
  nodes: addListNodes(basic.spec.nodes, 'paragraph block*', 'block'), marks: basic.spec.marks,
});
const marks = { bold: 'strong', italic: 'em', link: 'link' };
const strong = schema.marks.strong.create();

function block({ type, runs }) {
  const content = runs.map(({ text, mark }) => ({
    type: 'text', text,
    marks: mark && [{ type: marks[mark], attrs: mark === 'link' ? { href } : undefined }],
  }));
  if (type === 'item') return { type: 'list_item', content: [{ type: 'paragraph', content }] };
  return { type, content };
}

export function prepare({ blocks, index }) {
  const content = groupList(blocks, block, items => ({ type: 'bullet_list', content: items }));
  const json = JSON.stringify({ type: 'doc', content });
  const pos = schema.nodeFromJSON(JSON.parse(json)).resolve(0).posAtIndex(index) + 1;
  function load() {
    const doc = schema.nodeFromJSON(JSON.parse(json));
    doc.check();
    let state = EditorState.create({ doc, plugins: [history()] });
    const apply = tr => { state = state.apply(tr); };
    return {
      save: () => JSON.stringify(state.doc.toJSON()),
      select(start, end = start) {
        apply(state.tr.setSelection(TextSelection.create(state.doc, pos + start, pos + end)));
      },
      type: char => apply(state.tr.insertText(char)),
      backspace: () => apply(state.tr.delete(state.selection.from - 1, state.selection.from)),
      bold(on) {
        const { from, to } = state.selection;
        apply(on ? state.tr.addMark(from, to, strong) : state.tr.removeMark(from, to, strong));
      },
      split: () => apply(state.tr.split(state.selection.from)),
      join: () => apply(state.tr.join(state.selection.from - 1)),
      paste() {
        const nodes = page.map(s => schema.node('paragraph', null, schema.text(s)));
        apply(state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 1, 1)));
      },
      clear: () => apply(state.tr.setSelection(new AllSelection(state.doc)).deleteSelection()),
      undo: () => undo(state, apply),
    };
  }
  return { expected: blocks, load };
}

export function read(json) {
  function leaf(b, type = b.type) {
    const runs = (b.content ?? []).map(t => {
      const mark = t.marks?.[0];
      if (mark?.type === 'link') return run(t.text, mark.attrs.href === href ? 'link' : mark.attrs.href);
      return run(t.text, ({ strong: 'bold', em: 'italic' })[mark?.type] ?? mark?.type);
    });
    return { type, runs };
  }
  return JSON.parse(json).content.flatMap(b => b.type === 'bullet_list'
    ? b.content.map(item => leaf(item.content[0], 'item')) : [leaf(b)]);
}
