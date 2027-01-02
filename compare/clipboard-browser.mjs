import { createBridge } from 'playground-bridge';
import Quill from 'quill';
import { DOMParser as SchemaParser, DOMSerializer, Schema } from 'prosemirror-model';
import { schema as basic } from 'prosemirror-schema-basic';
import { addListNodes } from 'prosemirror-schema-list';
import { AllSelection, EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { history } from 'prosemirror-history';
import { $createParagraphNode, $getRoot, $getSelection, $selectAll, createEditor } from 'lexical';
import { $getClipboardDataFromSelection, $insertDataTransferForRichText } from '@lexical/clipboard';
import { $generateHtmlFromNodes, $generateNodesFromDOM } from '@lexical/html';
import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { HeadingNode, registerRichText } from '@lexical/rich-text';
import { ListItemNode, ListNode } from '@lexical/list';
import { LinkNode } from '@lexical/link';
import { createEditor as createSlate, Editor, Transforms } from 'slate';
import { withHistory } from 'slate-history';
import { Editable, ReactEditor, Slate, withReact } from 'slate-react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const body = html => new DOMParser().parseFromString(html, 'text/html').body;
const mount = () => document.body.appendChild(document.createElement('div'));

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function success(result) {
  check(result.status === 1, 'Bridge status ' + result.status);
  return result;
}

export function run({ wasm, article, report, slate, samples, warmup }) {
  const bridge = createBridge(new WebAssembly.Module(Uint8Array.fromBase64(wasm)));
  function source(doc) {
    const { handle } = success(bridge.load(encode.encode(doc.json)));
    const { data } = success(bridge.exportDocument(handle, 2));
    check(bridge.free(handle) === 1, 'free');
    return data;
  }
  const bytes = source(article);
  const reportHTML = source(report);
  const html = decode.decode(bytes);
  function trial(setup, action, verify, batch = 1) {
    const ms = [];
    for (let i = -warmup; i < samples; i++) {
      const inputs = Array.from({ length: batch }, () => setup());
      const start = performance.now();
      const results = inputs.map(action);
      const elapsed = performance.now() - start;
      results.forEach((result, j) => verify(result, inputs[j]));
      if (i >= 0) ms.push(elapsed / batch);
    }
    return { batch, ms, median: ms.toSorted((a, b) => a - b)[Math.floor(samples / 2)] };
  }
  // Block separators and non-breaking spaces differ across serializers.
  const compact = text => text.replace(/\s/gu, '');
  function verifyText(text, expected = article.text) {
    check(compact(text) === compact(expected), 'Article text changed');
  }
  function verifyHTML(output) {
    const doc = body(output);
    verifyText(doc.textContent);
    check(doc.querySelector('a[href]') && doc.querySelector('h1') && doc.querySelector('li'),
      'Missing rich blocks or link');
  }
  function verifyCopy({ html, text }) {
    verifyText(text);
    verifyHTML(html);
  }
  const inputs = { trial, html, verifyCopy, verifyText, verifyHTML };
  const rows = [
    bloody(inputs, bridge, bytes, article, reportHTML, report),
    quill(inputs), proseMirror(inputs), lexical(inputs), slateReact(inputs, slate),
  ];
  return { samples, warmup, articleBytes: bytes.length, reportBytes: reportHTML.length, rows };
}

function bloody({ trial, html, verifyCopy, verifyText, verifyHTML }, bridge, bytes, article, reportHTML, report) {
  const blank = () => success(bridge.create()).handle;
  const free = handle => check(bridge.free(handle) === 1, 'free');
  function paste(input, expected) {
    const offer = { html: input };
    // Average independent pastes to resolve sub-millisecond times on Chrome's coarse clock.
    return trial(blank, h => bridge.paste(h, offer), (result, h) => {
      check(success(result).flavour === 2 && result.mask === 2, 'Expected HTML alone');
      verifyText(decode.decode(success(bridge.exportDocument(h, 4)).data), expected);
      free(h);
    }, 8);
  }
  function selected() {
    const { handle } = success(bridge.load(encode.encode(article.json)));
    check(success(bridge.selectAll(handle)).value, 'Select all');
    return handle;
  }
  return {
    editor: 'Bloody Rich Text',
    paste: paste(bytes, article.text),
    copy: trial(selected, h => bridge.copy(h), (result, h) => {
      const clip = success(result).clip;
      check(clip.fragment.length, 'Missing fragment');
      verifyCopy({ text: decode.decode(clip.text), html: decode.decode(clip.html) });
      free(h);
    }),
    roundTrip: trial(blank, h => {
      success(bridge.importHTML(h, bytes));
      return bridge.exportDocument(h, 2);
    }, (result, h) => {
      verifyHTML(decode.decode(success(result).data));
      free(h);
    }),
    paste4: paste(encode.encode(html.repeat(4)), article.text.repeat(4)),
    paste16: paste(encode.encode(html.repeat(16)), article.text.repeat(16)),
    report: paste(reportHTML, report.text),
  };
}

function quill({ trial, html, verifyText, verifyCopy, verifyHTML }) {
  const container = mount();
  const editor = new Quill(container, { modules: { toolbar: false } });
  function blank() {
    editor.setText('', 'silent');
    editor.history.clear();
  }
  const paste = trial(blank,
    () => editor.clipboard.onPaste({ index: 0, length: 0 }, { html, text: '' }),
    () => verifyText(editor.getText()));
  const copy = trial(() => ({ index: 0, length: editor.getLength() - 1 }),
    range => editor.clipboard.onCopy(range), verifyCopy);
  const roundTrip = trial(blank, () => {
    editor.clipboard.dangerouslyPasteHTML(html);
    return editor.getSemanticHTML();
  }, verifyHTML);
  container.remove();
  return { editor: 'Quill', paste, copy, roundTrip };
}

function proseMirror({ trial, html, verifyText, verifyCopy, verifyHTML }) {
  const schema = new Schema({
    nodes: addListNodes(basic.spec.nodes, 'paragraph block*', 'block'), marks: basic.spec.marks,
  });
  const state = EditorState.create({ schema, plugins: [history()] });
  const view = new EditorView(mount(), { state });
  const paste = trial(() => view.updateState(state), () => view.pasteHTML(html), ok => {
    check(ok, 'ProseMirror paste');
    verifyText(view.state.doc.textContent);
  });
  const copy = trial(() => new AllSelection(view.state.doc), selection => {
    const { dom, text } = view.serializeForClipboard(selection.content());
    return { html: dom.innerHTML, text };
  }, verifyCopy);
  view.destroy();
  const parser = SchemaParser.fromSchema(schema);
  const serializer = DOMSerializer.fromSchema(schema);
  const roundTrip = trial(() => document.createElement('div'), container => {
    const doc = parser.parse(body(html));
    container.append(serializer.serializeFragment(doc.content));
    return container.innerHTML;
  }, verifyHTML);
  return { editor: 'ProseMirror', paste, copy, roundTrip };
}

function lexical({ trial, html, verifyText, verifyCopy, verifyHTML }) {
  function blank() {
    const editor = createEditor({
      namespace: 'article', nodes: [HeadingNode, ListNode, ListItemNode, LinkNode],
      onError(error) { throw error; },
    });
    registerHistory(editor, createEmptyHistoryState(), 300);
    registerRichText(editor);
    editor.update(() => {
      $getRoot().append($createParagraphNode());
      $getRoot().selectStart();
    }, { discrete: true });
    return editor;
  }
  const data = new DataTransfer();
  data.setData('text/html', html);
  let article;
  const paste = trial(blank, editor => editor.update(() => {
    $insertDataTransferForRichText(data, $getSelection(), editor);
  }, { discrete: true }), (_, editor) => {
    article = editor;
    verifyText(editor.read(() => $getRoot().getTextContent()));
  });
  article.update(() => $selectAll(), { discrete: true });
  const copy = trial(() => article, editor => editor.read(() => $getClipboardDataFromSelection()), result => {
    check(result['application/x-lexical-editor'], 'Missing Lexical JSON');
    verifyCopy({ text: result['text/plain'], html: result['text/html'] });
  });
  const roundTrip = trial(blank, editor => {
    editor.update(() => {
      const nodes = $generateNodesFromDOM(editor, body(html).ownerDocument);
      $getRoot().clear().append(...nodes);
    }, { discrete: true });
    return editor.read(() => $generateHtmlFromNodes(editor, null));
  }, verifyHTML);
  return { editor: 'Lexical', paste, copy, roundTrip };
}

// Slate's built-in paste reads its own fragment or text. A general HTML reader belongs to the app.
function slateReact({ trial, verifyCopy }, initialValue) {
  const editor = withReact(withHistory(createSlate()));
  editor.isInline = node => node.type === 'link';
  const tags = { heading: 'h1', list: 'ul', item: 'li', link: 'a', paragraph: 'p' };
  const root = createRoot(mount());
  flushSync(() => root.render(createElement(Slate, { editor, initialValue }, createElement(Editable, {
    renderElement: ({ attributes, children, element }) =>
      createElement(tags[element.type], { ...attributes, href: element.url }, children),
    renderLeaf: ({ attributes, children, leaf }) =>
      createElement(leaf.bold ? 'strong' : leaf.italic ? 'em' : 'span', attributes, children),
  }))));
  Transforms.select(editor, Editor.range(editor, []));
  const copy = trial(() => new DataTransfer(),
    data => ReactEditor.setFragmentData(editor, data, 'copy'), (_, data) => {
      check(data.getData('application/x-slate-fragment'), 'Missing Slate fragment');
      verifyCopy({ html: data.getData('text/html'), text: data.getData('text/plain') });
    });
  root.unmount();
  return { editor: 'Slate', copy };
}
