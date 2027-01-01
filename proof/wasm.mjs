const utf8 = new TextEncoder();

function equal(actual, expected) {
  if (actual !== expected) throw new Error(`expected ${expected}, got ${actual}`);
}

function expectThrow(error, call) {
  try {
    call();
  } catch (e) {
    if (e instanceof error) return;
    throw e;
  }
  throw new Error(`expected ${error.name}`);
}

export async function checkBridge(moduleBytes, documentBytes, expected, clusters, table, editing, script, edited) {
  const { instance } = await WebAssembly.instantiate(moduleBytes);
  const api = instance.exports;
  api.__wasm_call_ctors?.();

  // Offsets survive memory growth. Typed arrays and DataViews may detach.
  const bytes = (ptr, size) => new Uint8Array(api.memory.buffer, ptr, size);
  const view = () => new DataView(api.memory.buffer);
  const read64 = ptr => view().getBigUint64(ptr, true);
  const write64 = (ptr, value) => view().setBigUint64(ptr, value, true);

  function scratch(size, use) {
    const ptr = api.blood_alloc(size, 16) >>> 0;
    if (!ptr) throw new Error('blood_alloc failed');
    try {
      return use(ptr);
    } finally {
      api.blood_free(ptr, size);
    }
  }

  function input(data, use) {
    if (!data.length) return use(0, 0);
    return scratch(data.length, ptr => {
      bytes(ptr, data.length).set(data);
      return use(ptr, data.length);
    });
  }

  const OK = 1, INVALID_HANDLE = 2, INVALID_UTF8 = 3, INVALID_MARK = 4, SHORT = 5;
  const MALFORMED = 100, NEWER = 129, OLDER = 130, BAD_BLOCK = 200, INSIDE_SCALAR = 203, UNRECOGNIZED_BLOCK = 206;
  const BOLD = 1, ITALIC = 2;

  scratch(16, result => {
    const offset = result + 8;
    equal(api.bloodyrichtext_abi_version(result), OK);
    equal(view().getUint32(result, true), 3);

    function reject(data, status, at) {
      for (const load of [api.bloodyrichtext_load, api.bloodyrichtext_state_new]) {
        write64(result, 71n);
        write64(offset, 72n);
        input(data, (p, n) => equal(load(p, n, result, offset), status));
        equal(read64(result), 71n);
        equal(read64(offset), at);
      }
    }
    reject(utf8.encode('{"é":'), MALFORMED, 6n);
    reject(Uint8Array.of(0xff), MALFORMED, 0n);
    reject(utf8.encode('{"version":2,"format":"bloodyrich"}'), NEWER, 11n);
    reject(utf8.encode('{"version":0,"format":"bloodyrich"}'), OLDER, 11n);

    equal(api.bloodyrichtext_free(0n), INVALID_HANDLE);
    equal(api.bloodyrichtext_free(0xffff_ffff_ffff_ffffn), INVALID_HANDLE);
    write64(offset, 72n);
    input(documentBytes, (p, n) => equal(api.bloodyrichtext_load(p, n, result, offset), OK));
    // A host or another allocation may grow memory between any two calls.
    api.memory.grow(1);
    const h = read64(result);
    if (!h) throw new Error('load returned a null handle');
    equal(read64(offset), 72n);
    try {
      equal(api.bloodyrichtext_insert_text(h, 0n, 5n, 0, 0), OK);
      equal(api.bloodyrichtext_insert_text(h, 0n, 4n, 0, 0), INSIDE_SCALAR);
      equal(api.bloodyrichtext_add_mark(h, 4n, 0n, 1n, BOLD), BAD_BLOCK);
      equal(api.bloodyrichtext_remove_mark(h, 0n, 0n, 1n, 6), INVALID_MARK);
      input(Uint8Array.of(0xff), (p, n) => {
        equal(api.bloodyrichtext_insert_text(h, 0n, 0n, p, n), INVALID_UTF8);
      });

      // None of these fail while the document is borrowed, so the handle still
      // works. A Number for a 64-bit argument never reaches Wasm.
      const refuse = (error, call) => {
        expectThrow(error, call);
        equal(api.bloodyrichtext_insert_text(h, 0n, 5n, 0, 0), OK);
      };
      const { RuntimeError } = WebAssembly;
      refuse(RuntimeError, () => api.bloodyrichtext_save_length(h, 0));
      refuse(RuntimeError, () => api.bloodyrichtext_insert_text(h, 0n, 0n, 0, 1));
      refuse(RuntimeError, () => api.bloodyrichtext_insert_text(h, 0n, 0n, 0xffff_fff0, 32));
      refuse(RuntimeError, () => api.bloodyrichtext_load(result, 1, result, result));
      refuse(RuntimeError, () => api.bloodyrichtext_save_length(h, api.memory.buffer.byteLength));
      refuse(TypeError, () => api.bloodyrichtext_insert_text(h, 0, 5n, 0, 0));

      input(utf8.encode('中'), (p, n) => equal(api.bloodyrichtext_insert_text(h, 0n, 5n, p, n), OK));
      equal(api.bloodyrichtext_add_mark(h, 0n, 3n, 12n, ITALIC), OK);
      equal(api.bloodyrichtext_remove_mark(h, 0n, 8n, 12n, BOLD), OK);
      equal(api.bloodyrichtext_add_mark(h, 0n, 15n, 20n, BOLD), OK);
      equal(api.bloodyrichtext_add_mark(h, 0n, 16n, 20n, ITALIC), INSIDE_SCALAR);

      input(utf8.encode('中'), (p, n) => equal(api.bloodyrichtext_insert_text(h, 3n, 0n, p, n), UNRECOGNIZED_BLOCK));

      const size = expected.length;
      equal(api.bloodyrichtext_save_length(h, result), OK);
      equal(read64(result), BigInt(size));
      write64(result, 73n);
      equal(api.bloodyrichtext_save(h, 0, 0, result), SHORT);
      equal(read64(result), 73n);
      scratch(size, out => {
        bytes(out, size).fill(0xa5);
        write64(result, 73n);
        equal(api.bloodyrichtext_save(h, out, size - 1, result), SHORT);
        equal(read64(result), 73n);
        if (!bytes(out, size).every(b => b === 0xa5)) throw new Error('short save wrote bytes');
        equal(api.bloodyrichtext_save(h, out, size, result), OK);
        equal(read64(result), BigInt(size));
        const mismatch = bytes(out, size).findIndex((byte, i) => byte !== expected[i]);
        if (mismatch !== -1) throw new Error(`saved bytes differ at offset ${mismatch}`);
      });
    } finally {
      equal(api.bloodyrichtext_free(h), OK);
    }
    write64(result, 74n);
    equal(api.bloodyrichtext_save_length(h, result), INVALID_HANDLE);
    equal(read64(result), 74n);
    equal(api.bloodyrichtext_free(h), INVALID_HANDLE);
  });

  scratch(16, result => {
    const decode = data => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    const text = decode(clusters).blocks[0].content.map(item => item.text ?? '\ufffc').join('');
    const rows = decode(table);
    equal(rows.length, 37);
    input(clusters, (p, n) => equal(api.bloodyrichtext_load(p, n, result, result + 8), OK));
    const h = read64(result);
    function check(call, block, at, code, status, answer) {
      write64(result, 99n);
      equal(call(h, block, BigInt(at), code, result), status);
      equal(read64(result), status === OK ? BigInt(answer) : 99n);
    }
    const host = api.bloodyrichtext_host_offset;
    const byte = api.bloodyrichtext_byte_offset;
    const boundary = api.bloodyrichtext_cluster_boundary;
    try {
      // JavaScript indexes strings in UTF-16. Advance one scalar per valid row.
      let index = 0;
      for (const row of rows) {
        equal(row.length, 8);
        const [at, utf16, scalars, , , , , status] = row;
        if (status === OK) {
          equal(utf16, index);
          equal(at, utf8.encode(text.slice(0, index)).length);
          if (index < text.length) index += text.codePointAt(index) > 0xffff ? 2 : 1;
          check(byte, 0n, scalars, 2, OK, at);
        } else {
          equal(status, INSIDE_SCALAR);
          equal(text.slice(0, utf16).isWellFormed(), false);
        }
        check(host, 0n, at, 1, status, utf16);
        check(host, 0n, at, 2, status, scalars);
        check(byte, 0n, utf16, 1, status, at);
        for (let dir = 1; dir <= 4; dir++) check(boundary, 0n, at, dir, status, row[dir + 2]);
      }
      equal(index, text.length);
      check(host, 1n, 8, 1, OK, 4);
      check(byte, 1n, 2, 2, OK, 8);
      check(boundary, 1n, 4, 2, OK, 8);
      scratch(clusters.length, out => {
        equal(api.bloodyrichtext_save(h, out, clusters.length, result), OK);
        equal(read64(result), BigInt(clusters.length));
        equal(bytes(out, clusters.length).findIndex((b, i) => b !== clusters[i]), -1);
      });
    } finally {
      equal(api.bloodyrichtext_free(h), OK);
    }
  });

  const state = Object.fromEntries(Object.entries(api)
    .filter(([name]) => name.startsWith('bloodyrichtext_state_'))
    .map(([name, call]) => [name.slice('bloodyrichtext_state_'.length), call]));
  const INVALID_ID = 9, INVALID_PLACE = 10, NO_SELECTION = 11, INVALID_MOTION = 12;
  const INVALID_ARGUMENT = 13, INVALID_COMMAND = 14, INVALID_END = 15, INVALID_LINK = 16, INVALID_BLOCK_TYPE = 17;
  const read32 = ptr => view().getUint32(ptr, true);
  const decode = data => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  const data = value => typeof value === 'string' ? utf8.encode(value) : value;
  const commands = { insert_text: 1, delete_selection: 2, delete_backward: 3, delete_forward: 4,
    toggle_mark: 5, set_link: 6, remove_link: 7, clear_formatting: 8, split_block: 10, insert_break: 11,
    set_block_type: 12, insert_divider: 13, insert_paragraph: 14,
    indent: 15, outdent: 16, toggle_task: 17 };

  scratch(88, out => {
    const place = out + 8, offset = out + 16, id = out + 24;
    function reject(status, call) {
      bytes(out, 88).fill(0xa5);
      equal(call(), status);
      equal(bytes(out, 88).every(b => b === 0xa5), true);
    }

    function open(json) {
      write64(offset, 72n);
      input(json, (p, n) => equal(state.new(p, n, out, offset), OK));
      equal(read64(offset), 72n);
      const h = read64(out);
      equal(h !== 0n, true);
      return h;
    }

    function saved(h) {
      equal(state.save_length(h, out), OK);
      const n = Number(read64(out));
      return scratch(n + 1, p => {
        bytes(p, n + 1).fill(0xa5);
        write64(out, 0n);
        equal(state.save(h, p, n + 1, out), OK);
        equal(read64(out), BigInt(n));
        equal(bytes(p, n + 1)[n], 0xa5);
        return bytes(p, n).slice();
      });
    }

    function sameBytes(a, b) {
      equal(a.length, b.length);
      equal(a.findIndex((value, i) => value !== b[i]), -1);
    }

    function select(h, [a, ap, ao], [b, bp, bo]) {
      return input(data(a), (p, n) => input(data(b), (q, m) =>
        state.select(h, p, n, ap, ao, q, m, bp, bo)));
    }

    const readEnd = (h, end, size = 64) => state.selection(h, end, id, size, out, place, offset);
    function endpoint(h, end) {
      bytes(id, 64).fill(0xa5);
      const status = readEnd(h, end);
      if (status === NO_SELECTION) return null;
      equal(status, OK);
      const n = Number(read64(out));
      equal(n > 0 && n <= 64, true);
      equal(bytes(id, 64).subarray(n).every(b => b === 0xa5), true);
      return [decode(bytes(id, n)), read32(place), read64(offset)];
    }

    function expectEnd(h, end, expected) {
      const actual = endpoint(h, end);
      if (expected === null) return equal(actual === null, true);
      equal(actual !== null && actual.every((value, i) => value === expected[i]), true);
    }

    function unchanged(h, call) {
      const before = saved(h), anchor = endpoint(h, 1), head = endpoint(h, 2);
      call();
      sameBytes(saved(h), before);
      expectEnd(h, 1, anchor);
      expectEnd(h, 2, head);
    }

    function flag(call, expected) {
      write64(out, 99n);
      equal(call(out), OK);
      equal(read32(out), expected);
    }

    function badState(h) {
      const pos = ['title', 1, 0n];
      const calls = [
        () => state.free(h), () => state.save_length(h, out), () => state.save(h, id, 64, out),
        () => select(h, pos, pos), () => state.deselect(h), () => readEnd(h, 1),
        () => state.move(h, 1, 1, 0, out), () => state.select_all(h, out),
        () => state.run(h, 2, 0, 0, 0), () => state.available(h, 2, 0, 0, 0, out),
        () => state.coverage(h, BOLD, out), () => state.begin_composition(h),
        () => state.update_composition(h, 0, 0), () => state.commit_composition(h, out),
        () => state.cancel_composition(h, out), () => state.composing(h, out),
        () => state.undo(h, out), () => state.redo(h, out), () => state.history(h, out, place),
        () => state.close_history_group(h), () => input(data('web'), (p, n) => state.seed_block_ids(h, p, n)),
      ];
      for (const call of calls) reject(INVALID_HANDLE, call);
    }

    function badDocument(h) {
      reject(INVALID_HANDLE, () => api.bloodyrichtext_free(h));
      reject(INVALID_HANDLE, () => api.bloodyrichtext_insert_text(h, 0n, 0n, 0, 0));
      reject(INVALID_HANDLE, () => api.bloodyrichtext_add_mark(h, 0n, 0n, 1n, BOLD));
      reject(INVALID_HANDLE, () => api.bloodyrichtext_remove_mark(h, 0n, 0n, 1n, BOLD));
      reject(INVALID_HANDLE, () => api.bloodyrichtext_save_length(h, out));
      reject(INVALID_HANDLE, () => api.bloodyrichtext_save(h, id, 64, out));
    }

    function checkState(h) {
      const bad = Uint8Array.of(0xff), pos = ['title', 1, 0n], end = ['title', 1, 5n];
      reject(NO_SELECTION, () => readEnd(h, 1));
      reject(501, () => state.begin_composition(h));
      reject(502, () => state.update_composition(h, 0, 0));
      reject(502, () => state.commit_composition(h, out));
      reject(401, () => state.run(h, 3, 0, 0, 0));
      for (const call of [state.cancel_composition, state.undo, state.redo, state.composing]) {
        flag(p => call(h, p), 0);
      }
      flag(p => state.move(h, 1, 1, 0, p), 0);
      equal(select(h, pos, end), OK);
      flag(p => state.coverage(h, BOLD, p), 3);
      flag(p => state.coverage(h, ITALIC, p), 1);
      flag(p => state.available(h, 2, 0, 0, 0, p), 1);
      unchanged(h, () => {
        reject(SHORT, () => readEnd(h, 1, 4));
        reject(SHORT, () => state.save(h, id, 64, out));
        for (const handle of [0n, h]) {
          reject(INVALID_ID, () => select(handle, [bad, 0, 0n], ['', 0, 0n]));
          reject(INVALID_PLACE, () => select(handle, ['title', 0, 0n], ['', 0, 0n]));
          reject(INVALID_ID, () => select(handle, pos, [' ', 0, 0n]));
          reject(INVALID_PLACE, () => select(handle, pos, ['title', 4, 0n]));
          reject(INVALID_END, () => readEnd(handle, 3));
          reject(INVALID_MARK, () => state.coverage(handle, 99, out));
          for (const args of [[6, 1, 0], [1, 3, 0], [1, 1, 2]]) {
            reject(INVALID_MOTION, () => state.move(handle, ...args, out));
          }
          for (const [code, param, arg, status] of [
            [99, 1, bad, INVALID_COMMAND], [5, 0, bad, INVALID_MARK], [1, 1, bad, INVALID_ARGUMENT],
            [12, 8, bad, INVALID_BLOCK_TYPE], [12, 11, bad, INVALID_UTF8], [12, 11, 'x', INVALID_ARGUMENT],
            [6, 0, bad, INVALID_UTF8], [6, 0, 'x', INVALID_LINK], [7, 0, 'x', INVALID_ARGUMENT],
            [1, 0, bad, INVALID_UTF8], [2, 0, bad, INVALID_UTF8], [2, 0, 'x', INVALID_ARGUMENT],
          ]) {
            input(data(arg), (p, n) => {
              reject(status, () => state.run(handle, code, param, p, n));
              reject(status, () => state.available(handle, code, param, p, n, out));
            });
          }
          input(bad, (p, n) => reject(INVALID_UTF8, () => state.update_composition(handle, p, n)));
          for (const prefix of [bad, ' ', 'x'.repeat(44)]) {
            input(data(prefix), (p, n) => reject(INVALID_ID, () => state.seed_block_ids(handle, p, n)));
          }
        }
        for (const [i, invalid] of [['missing', 1, 0n], ['answer', 1, 0n], ['poll', 1, 0n],
          ['title', 2, 0n], ['title', 1, 999n], ['title', 1, 4n]].entries()) {
          reject(300 + i, () => select(h, invalid, ['missing', 1, 0n]));
          reject(300 + i, () => select(h, pos, invalid));
        }
      });
      equal(select(h, ['poll', 3, 8n], ['poll', 2, 7n]), OK);
      expectEnd(h, 1, ['poll', 3, 0n]);
      expectEnd(h, 2, ['poll', 2, 0n]);
      equal(select(h, pos, ['title', 1, 16n]), OK);
      flag(p => state.coverage(h, BOLD, p), 2);
      equal(state.run(h, 2, 0, 0, 0), OK);
      function history(undo, redo) {
        bytes(out, 16).fill(0xa5);
        equal(state.history(h, out, place), OK);
        equal(read32(out), undo);
        equal(read32(place), redo);
      }
      history(1, 0);
      unchanged(h, () => {
        equal(state.begin_composition(h), OK);
        flag(p => state.composing(h, p), 1);
        input(data('仮'), (p, n) => equal(state.update_composition(h, p, n), OK));
        reject(500, () => state.begin_composition(h));
        reject(400, () => state.run(h, 3, 0, 0, 0));
        flag(p => state.available(h, 3, 0, 0, 0, p), 0);
        history(0, 0);
        reject(600, () => state.undo(h, out));
        reject(600, () => state.redo(h, out));
      });
      flag(p => state.cancel_composition(h, p), 1);
      equal(state.begin_composition(h), OK);
      flag(p => state.commit_composition(h, p), 0);
      flag(p => state.undo(h, p), 1);
      history(0, 1);
      flag(p => state.move(h, 3, 1, 0, p), 1);
      flag(p => state.move(h, 4, 2, 0, p), 1);
      flag(p => state.select_all(h, p), 1);
      flag(p => state.select_all(h, p), 0);
      equal(state.begin_composition(h), OK);
      flag(p => state.commit_composition(h, p), 1);
      expectEnd(h, 2, pos);
    }

    const h = open(documentBytes);
    input(documentBytes, (p, n) => equal(api.bloodyrichtext_load(p, n, out, offset), OK));
    const doc = read64(out);
    try {
      badState(0n);
      badState(doc);
      badDocument(h);
      for (const [call, at, code] of [[api.bloodyrichtext_host_offset, 9n, 1],
        [api.bloodyrichtext_byte_offset, 6n, 1], [api.bloodyrichtext_cluster_boundary, 9n, 4]]) {
        equal(call(doc, 0n, at, code, out), OK);
        const expected = read64(out);
        write64(out, 99n);
        equal(call(h, 0n, at, code, out), OK);
        equal(read64(out), expected);
        reject(INSIDE_SCALAR, () => call(h, 0n, call === api.bloodyrichtext_byte_offset ? 5n : 4n, code, out));
      }
      checkState(h);
    } finally {
      equal(state.free(h), OK);
      equal(api.bloodyrichtext_free(doc), OK);
    }
    const session = open(editing);
    try {
      badState(h);
      play(session);
      sameBytes(saved(session), edited);
    } finally {
      equal(state.free(session), OK);
    }

    function play(handle) {
      const places = { o: 1, b: 2, a: 3 };
      const units = { cluster: 1, word: 2, line: 3, block: 4, document: 5 };
      const ways = { backward: 1, forward: 2 };
      const argument = fields => utf8.encode(fields.join(' ').replace(/\\([\\n])/g, (_, c) => c === 'n' ? '\n' : c));
      function code(table, key) {
        equal(Object.hasOwn(table, key), true);
        return table[key];
      }
      function decimal(field, max = 0xffff_ffff_ffff_ffffn) {
        equal(/^[0-9]+$/.test(field), true);
        const value = BigInt(field);
        equal(value <= max, true);
        return value;
      }
      for (const [index, line] of decode(script).split(/\r?\n/).entries()) {
        if (!line || line.startsWith('#')) continue;
        const [op, ...f] = line.split(' ');
        try {
          if (op === 'select' || op === 'expect') {
            equal(f.length, 6);
            const pos = i => [f[i], code(places, f[i + 1]), decimal(f[i + 2])];
            if (op === 'select') equal(select(handle, pos(0), pos(3)), OK);
            else {
              expectEnd(handle, 1, pos(0));
              expectEnd(handle, 2, pos(3));
            }
          } else if (op === 'seed') {
            equal(f.length, 1);
            input(data(f[0]), (p, n) => equal(state.seed_block_ids(handle, p, n), OK));
          } else if (op === 'move') {
            equal(f.length, 3);
            equal(f[2] === '0' || f[2] === '1', true);
            equal(state.move(handle, code(units, f[0]), code(ways, f[1]), Number(f[2]), out), OK);
          } else if (op === 'run' || op === 'refused') {
            const command = code(commands, f[0]), param = Number(decimal(f[1], 0xffff_ffffn));
            const run = () => input(argument(f.slice(2)), (p, n) => state.run(handle, command, param, p, n));
            if (op === 'run') equal(run(), OK);
            else unchanged(handle, () => {
              const status = run();
              equal(status === OK, false);
            });
          } else if (op === 'update') {
            input(argument(f), (p, n) => equal(state.update_composition(handle, p, n), OK));
          } else {
            equal(f.length, 0);
            const calls = {
              deselect: state.deselect, all: state.select_all, begin: state.begin_composition,
              commit: state.commit_composition, cancel: state.cancel_composition, undo: state.undo,
              redo: state.redo, close: state.close_history_group,
            };
            equal(code(calls, op)(handle, out), OK);
          }
        } catch (cause) {
          throw new Error('Editing script failed at line ' + (index + 1), { cause });
        }
      }
    }
  });
}
