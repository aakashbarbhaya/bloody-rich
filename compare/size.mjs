import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

async function bundle(path) {
  const result = await build({
    entryPoints: [path], bundle: true, minify: true, format: 'esm', platform: 'browser',
    conditions: ['production'], define: { 'process.env.NODE_ENV': '"production"' },
    write: false, metafile: true,
  });
  assert.equal(result.outputFiles.length, 1);
  const [output] = Object.values(result.metafile.outputs);
  assert.equal(output.imports.length, 0, `Unbundled imports in ${path}`);
  assert.ok(output.exports.length, `No API in ${path}`);
  return result.outputFiles[0].contents;
}

export async function measure(versions) {
  const rows = [];
  function add(editor, contents, bytes) {
    assert.ok(bytes.length > 0);
    rows.push({ editor, contents, bytes: bytes.length,
      gzip: gzipSync(bytes, { level: 9 }).length, brotli: brotliCompressSync(bytes).length });
  }
  const packages = {
    Quill: ['quill'],
    ProseMirror: Object.keys(versions).filter(name => name.startsWith('prosemirror-')),
    Lexical: ['lexical', '@lexical/rich-text', '@lexical/history', '@lexical/list', '@lexical/link'],
    TipTap: ['@tiptap/core', '@tiptap/starter-kit'],
    Slate: ['slate', 'slate-history', 'slate-react', 'react', 'react-dom'],
    'Slate-core': ['slate', 'slate-history'],
  };
  for (const [editor, names] of Object.entries(packages)) {
    const path = new URL(`./entries/${editor.toLowerCase()}.js`, import.meta.url);
    const contents = names.map(name => name.replace('prosemirror-', '') + ' ' + versions[name]);
    add(editor, contents.join(', '), await bundle(fileURLToPath(path)));
  }

  const wasm = readFileSync(join(process.env.PLAYGROUND, 'bloodyrichtext.wasm'));
  assert.ok(WebAssembly.validate(wasm), 'Invalid playground WebAssembly');
  add('Bloody Rich Text (Wasm)', 'Model, codec, Unicode, commands, history, HTML, clipboard and proof bridge', wasm);
  add('Bloody Rich Text (JS)', 'bridge.mjs, interchange.mjs and status.mjs',
    await bundle(join(process.env.PLAYGROUND, 'bridge.mjs')));

  const kb = bytes => (bytes / 1000).toFixed(1) + ' KB';
  const markdown = [
    '### Download size of production builds',
    '',
    `esbuild ${versions.esbuild}, minified browser modules, production conditions and NODE_ENV, gzip -9 and Node’s default Brotli quality. 1 KB = 1,000 bytes.`,
    '',
    '| Editor | Packages and versions or contents | Minified or compiled | gzip | Brotli |',
    '| --- | --- | ---: | ---: | ---: |',
    ...rows.map(r => `| ${r.editor} | ${r.contents} | ${kb(r.bytes)} | ${kb(r.gzip)} | ${kb(r.brotli)} |`),
    '',
    'A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.',
    '',
    'The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.',
  ].join('\n');
  return { rows, markdown };
}
