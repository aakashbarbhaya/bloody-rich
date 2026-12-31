import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { Schema } from 'prosemirror-model';
import { schema } from 'prosemirror-schema-basic';
import { addListNodes, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { keymap } from 'prosemirror-keymap';
import { history, undo, redo } from 'prosemirror-history';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { inputRules, wrappingInputRule } from 'prosemirror-inputrules';
const s = new Schema({ nodes: addListNodes(schema.spec.nodes, 'paragraph block*', 'block'), marks: schema.spec.marks });
export function mount(el) {
  return new EditorView(el, { state: EditorState.create({ schema: s, plugins: [
    history(), inputRules({ rules: [wrappingInputRule(/^\s*([-+*])\s$/, s.nodes.bullet_list)] }),
    keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Mod-b': toggleMark(s.marks.strong), 'Mod-i': toggleMark(s.marks.em),
      Enter: splitListItem(s.nodes.list_item), Tab: sinkListItem(s.nodes.list_item), 'Shift-Tab': liftListItem(s.nodes.list_item) }),
    keymap(baseKeymap)] }) });
}
