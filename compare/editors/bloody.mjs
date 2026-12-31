import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { paragraph, run, textOf } from '../documents.mjs';

const file = name => pathToFileURL(join(process.env.PLAYGROUND, name));
const { createBridge, statusName } = await import(file('bridge.mjs'));
const { default: codes } = await import(file('status.mjs'));
const bridge = createBridge(await WebAssembly.compile(readFileSync(file('bloodyrichtext.wasm'))));
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });

function check(status) {
  if (status !== codes.OK) throw new Error('Proof bridge returned ' + statusName(status));
}

export const name = 'Bloody Rich Text';

export function prepare({ blocks, index }) {
  const expected = blocks.map(({ runs }) => {
    const block = paragraph('');
    for (const { text, mark } of runs) {
      const prev = block.runs.at(-1);
      const style = mark === 'link' ? undefined : mark;
      if (prev && prev.mark === style) prev.text += text;
      else block.runs.push(run(text, style));
    }
    return block;
  });
  const json = encode.encode(JSON.stringify({
    format: 'bloodyrich', version: 1,
    blocks: expected.map(({ runs }, i) => ({
      id: 'b' + i, kind: 'paragraph',
      content: runs.map(({ text, mark }) => mark ? { text, marks: [mark] } : { text }),
    })),
  }));
  const line = textOf(expected[index]);
  const bytes = pos => Buffer.byteLength(line.slice(0, pos));

  function load() {
    const { status, handle } = bridge.load(json);
    check(status);
    let from, to;
    return {
      save() {
        const result = bridge.save(handle);
        check(result.status);
        return result.data;
      },
      select(start, end = start) { from = bytes(start); to = bytes(end); },
      type(char) {
        const data = encode.encode(char);
        check(bridge.insertText(handle, index, from, data));
        from += data.length;
      },
      bold(on) {
        const change = on ? bridge.addMark : bridge.removeMark;
        check(change(handle, index, from, to, codes.MARK_BOLD));
      },
      close() { check(bridge.free(handle)); },
    };
  }
  return { expected, load };
}

export function read(json) {
  return JSON.parse(decode.decode(json)).blocks.map(b => ({
    type: b.kind, runs: b.content.map(r => run(r.text, r.marks?.join(','))),
  }));
}
