import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { openChrome } from './chrome.mjs';
import { documents, textOf } from './documents.mjs';
import * as bloody from './editors/bloody.mjs';
import * as slate from './editors/slate.mjs';

function story(doc) {
  const editor = bloody.prepare(doc).load();
  const json = Buffer.from(editor.save()).toString();
  editor.close();
  return { json, text: doc.blocks.map(textOf).join('') };
}

export async function measure() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./clipboard-browser.mjs', import.meta.url))],
    alias: { 'playground-bridge': join(process.env.PLAYGROUND, 'bridge.mjs') },
    bundle: true, write: false, format: 'iife', globalName: 'ClipboardTrials',
    platform: 'browser', conditions: ['production'], define: { 'process.env.NODE_ENV': '"production"' },
  });
  const wasm = readFileSync(join(process.env.PLAYGROUND, 'bloodyrichtext.wasm'), 'base64');
  const [, article, report] = documents();
  const chrome = await openChrome();
  try {
    const { product } = await chrome.send('Browser.getVersion');
    const { exceptionDetails } = await chrome.send('Runtime.evaluate', { expression: outputFiles[0].text });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    const data = await chrome.evaluate(inputs => ClipboardTrials.run(inputs), {
      wasm, article: story(article), report: story(report),
      slate: JSON.parse(slate.prepare(article).load().save()), samples: 31, warmup: 12,
    });
    return { product, ...data, markdown: table(product, data) };
  } finally {
    await chrome.close();
  }
}

function table(product, { samples, warmup, rows, articleBytes, reportBytes }) {
  const time = trial => trial ? trial.median.toFixed(2) + ' ms' : '—';
  const [bloody] = rows;
  return [
    '### Clipboard and HTML in headless Chrome',
    '',
    `Medians of ${samples} samples after ${warmup} warm-ups in ${product}. All HTML inputs use the article exported by Bloody Rich Text (${articleBytes.toLocaleString('en-US')} UTF-8 bytes, 2,000 words, 30 blocks).`,
    '',
    '| Editor | Paste HTML into a blank editor | Copy the whole article | Import then export HTML |',
    '| --- | ---: | ---: | ---: |',
    ...rows.map(r => `| ${r.editor} | ${time(r.paste)} | ${time(r.copy)} | ${time(r.roundTrip)} |`),
    '',
    'Paste supplies HTML alone. Each Bloody Rich Text paste sample averages eight independent sessions for timer resolution. Other samples time one operation. Copy produces all the editor’s formats from an existing selection. Import and export read a whole document and return HTML. Timers exclude setup, checks, system clipboard access and painting. These are different amounts of synchronous work, so the table cannot predict time to the next frame.',
    '',
    'Bloody Rich Text uses its WebAssembly reader and the page bridge, including buffer copies, loss reports and slot disposal. Copy returns a fragment, HTML and text. The peers use the browser’s HTML parser. Quill runs its clipboard handlers and HTML replacement with semantic export. ProseMirror uses view paste and slice serialization, then schema parsing and serialization for whole documents. Both update the view synchronously on paste. Both copy HTML and text.',
    '',
    'Lexical uses discrete updates without a mounted view, its rich clipboard helpers and its HTML converters. Copy includes HTML, text and namespace JSON. Slate React copies the same article from a mounted selection as a fragment, HTML and text. It recognizes its own encoded fragment in HTML but supplies no general HTML importer or round trip. A dash marks those missing paths.',
    '',
    `Bloody Rich Text pasted four copies of the same article in ${time(bloody.paste4)} and sixteen in ${time(bloody.paste16)}. The report (25,000 words, 400 blocks, ${reportBytes.toLocaleString('en-US')} HTML bytes) took ${time(bloody.report)}. These are whole pastes, separate from the 500-word insertion and key timings below.`,
  ].join('\n');
}
