import { createEditor, Transforms, Editor } from 'slate';
import { withHistory } from 'slate-history';
export function make() { return withHistory(createEditor()); }
export { Transforms, Editor };
