import React from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor } from 'slate';
import { withHistory } from 'slate-history';
import { Slate, Editable, withReact } from 'slate-react';
export function mount(el) {
  const editor = withHistory(withReact(createEditor()));
  createRoot(el).render(React.createElement(Slate, { editor, initialValue: [{ type: 'paragraph', children: [{ text: '' }] }] },
    React.createElement(Editable)));
  return editor;
}
