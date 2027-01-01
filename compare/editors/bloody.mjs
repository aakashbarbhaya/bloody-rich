import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { href, page, run, textOf } from '../documents.mjs';

const file = name => pathToFileURL(join(process.env.PLAYGROUND, name));
const { createBridge, statusName } = await import(file('bridge.mjs'));
const { default: codes } = await import(file('status.mjs'));
const bridge = createBridge(await WebAssembly.compile(readFileSync(file('bloodyrichtext.wasm'))));
if (bridge.version !== 6) throw new Error('Expected proof ABI 6');
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });

function check(status) {
  if (status !== codes.OK) throw new Error('Proof bridge returned ' + statusName(status));
}

function value(result) {
  check(result.status);
  return result.value;
}

export const name = 'Bloody Rich Text';

export function prepare({ blocks, index }) {
  const json = encode.encode(JSON.stringify({
    format: 'bloodyrichtext', version: 1,
    blocks: blocks.map(({ type, runs }, i) => ({
      id: 'b' + i, kind: type === 'item' ? 'bullet' : type,
      attrs: type === 'heading' ? { level: 1 } : undefined,
      content: runs.map(({ text, mark }) => ({
        text, marks: mark && [mark === 'link' ? { kind: 'link', attrs: { href } } : mark],
      })),
    })),
  }));
  const line = textOf(blocks[index]);
  const position = pos => ({
    id: 'b' + index, place: codes.PLACE_OFFSET, offset: Buffer.byteLength(line.slice(0, pos)),
  });

  function load() {
    const { status, handle } = bridge.load(json);
    check(status);
    const command = (code, param, bytes) => check(bridge.run(handle, code, param, bytes));
    const type = text => command(codes.COMMAND_INSERT_TEXT, 0, encode.encode(text));
    const split = () => command(codes.COMMAND_SPLIT_BLOCK);
    const backspace = () => command(codes.COMMAND_DELETE_BACKWARD);
    return {
      save() {
        const result = bridge.save(handle);
        check(result.status);
        return result.data;
      },
      select(start, end = start) { check(bridge.select(handle, position(start), position(end))); },
      type, backspace, split, join: backspace,
      typeAndRead(key) {
        type(key);
        const event = value(bridge.takeChange(handle, 1));
        const state = value(bridge.saveStatus(handle));
        if (event?.origin !== codes.ORIGIN_COMMAND || event.count !== '1' || state.status !== codes.STATUS_EDITED) {
          throw new Error('Expected a committed key awaiting save');
        }
      },
      bold: () => command(codes.COMMAND_TOGGLE_MARK, codes.MARK_BOLD),
      paste() {
        // A newline within insert_text creates a hard break, not a paragraph.
        for (const [i, text] of page.entries()) {
          if (i) split();
          type(text);
        }
      },
      clear() {
        value(bridge.selectAll(handle));
        command(codes.COMMAND_DELETE_SELECTION);
      },
      undo() {
        // Each undo trial starts from a fresh state. Typing can span many groups.
        do {
          if (!value(bridge.undo(handle))) throw new Error('Expected a retained edit');
        } while (value(bridge.history(handle)).undo);
      },
      close() { check(bridge.free(handle)); },
    };
  }
  return { expected: blocks, load };
}

export function read(json) {
  return JSON.parse(decode.decode(json)).blocks.map(b => ({
    type: b.kind === 'bullet' ? 'item' : b.kind,
    runs: (b.content ?? []).map(r => run(r.text, r.marks?.map(mark =>
      mark.kind === 'link' && mark.attrs.href === href ? 'link' : mark).join(','))),
  }));
}
