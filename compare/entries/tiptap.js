import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
export function mount(el) { return new Editor({ element: el, extensions: [StarterKit] }); }
