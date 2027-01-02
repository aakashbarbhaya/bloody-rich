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

const OK = 1, INVALID_HANDLE = 2, INVALID_UTF8 = 3, INVALID_MARK = 4, SHORT = 5;
const MALFORMED = 100, NEWER = 129, OLDER = 130, BAD_BLOCK = 200, INSIDE_SCALAR = 203, UNRECOGNIZED_BLOCK = 206;
const BOLD = 1, ITALIC = 2;

function memory(api) {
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

  return { bytes, view, read64, write64, scratch, input };
}

export async function checkBridge(moduleBytes, documentBytes, expected, clusters, table, editing, script, edited) {
  const { instance, module } = await WebAssembly.instantiate(moduleBytes);
  const api = instance.exports;
  const { bytes, view, read64, write64, scratch, input } = memory(api);
  scratch(16, result => {
    const offset = result + 8;
    equal(api.bloodyrichtext_abi_version(result), OK);
    equal(view().getUint32(result, true), 7);
    const functions = WebAssembly.Module.exports(module)
      .filter(entry => entry.kind === 'function' && entry.name.startsWith('bloodyrichtext_'))
      .map(entry => entry.name);
    equal(functions.length, 71);
    for (const name of ['state_copy', 'state_cut', 'state_clip', 'state_clip_losses', 'state_clip_discard',
      'state_paste', 'state_import_html', 'state_export_length', 'state_export']) {
      if (!functions.includes('bloodyrichtext_' + name)) throw new Error('Missing export bloodyrichtext_' + name);
    }

    function reject(data, status, at) {
      for (const load of [api.bloodyrichtext_load, api.bloodyrichtext_state_new]) {
        write64(result, 71n);
        write64(offset, 72n);
        input(data, (p, n) => equal(load(p, n, result, offset), status));
        equal(read64(result), 71n);
        equal(read64(offset), at);
      }
      input(data, (p, n) => {
        write64(offset, 72n);
        equal(api.bloodyrichtext_state_replace(0n, p, n, offset), status);
        equal(read64(offset), at);
        write64(offset, 72n);
        equal(api.bloodyrichtext_state_update(0n, p, n, offset, result), status);
        equal(read64(offset), at);
        equal(read64(result), 71n);
      });
    }
    reject(utf8.encode('{"é":'), MALFORMED, 6n);
    reject(Uint8Array.of(0xff), MALFORMED, 0n);
    reject(utf8.encode('{"version":2,"format":"bloodyrichtext"}'), NEWER, 11n);
    reject(utf8.encode('{"version":0,"format":"bloodyrichtext"}'), OLDER, 11n);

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

  const record = checkSessions(api, { bytes, view, read64, write64, scratch, input },
    { documentBytes, editing, script, edited });
  const fresh = new WebAssembly.Instance(module);
  equal(fresh.exports.memory === api.memory, false);
  const reader = memory(fresh.exports);
  const restore = expected => checkSessions(fresh.exports, reader, {}, { ...record, expected });
  equal(restore(record.expected), true);
  // The same record must fail comparison if even one expected byte differs.
  const wrong = record.expected.slice();
  wrong[0] ^= 1;
  expectThrow(Error, () => restore(wrong));
}

function checkSessions(api, { bytes, view, read64, write64, scratch, input },
  { documentBytes, editing, script, edited }, recovery) {
  const state = Object.fromEntries(Object.entries(api)
    .filter(([name]) => name.startsWith('bloodyrichtext_state_'))
    .map(([name, call]) => [name.slice('bloodyrichtext_state_'.length), call]));
  const INVALID_ID = 9, INVALID_PLACE = 10, NO_SELECTION = 11, INVALID_MOTION = 12;
  const INVALID_ARGUMENT = 13, INVALID_COMMAND = 14, INVALID_END = 15, INVALID_LINK = 16, INVALID_BLOCK_TYPE = 17;
  const HANDLE_UNAVAILABLE = 6, NO_LINK = 18, INVALID_FEATURE = 19, COMMAND_DISABLED = 408;
  const INVALID_DOCUMENT_ID = 20, INVALID_OUTCOME = 21;
  const read32 = ptr => view().getUint32(ptr, true);
  const decode = data => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  const data = value => typeof value === 'string' ? utf8.encode(value) : value;
  const commands = { insert_text: 1, delete_selection: 2, delete_backward: 3, delete_forward: 4,
    toggle_mark: 5, set_link: 6, remove_link: 7, clear_formatting: 8, split_block: 10, insert_break: 11,
    set_block_type: 12, insert_divider: 13, insert_paragraph: 14,
    indent: 15, outdent: 16, toggle_task: 17, insert_link: 18, start_bullet_list: 19 };

  const outputBytes = 192;
  return scratch(outputBytes, out => {
    const place = out + 8, offset = out + 16, id = out + 24;
    function reject(status, call) {
      bytes(out, outputBytes).fill(0xa5);
      equal(call(), status);
      equal(bytes(out, outputBytes).every(b => b === 0xa5), true);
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

    function revision(h) {
      equal(state.revision(h, out, place), OK);
      return [read64(out), read32(place)];
    }

    function policy(h) {
      equal(state.policy(h, out, place), OK);
      return [read32(out), read32(place)];
    }

    function expectValues(actual, expected) {
      equal(actual.length, expected.length);
      actual.forEach((value, i) => equal(value, expected[i]));
    }

    function change(h) {
      equal(state.change(h, out, place, offset), OK);
      return [read64(out), read64(place), read64(offset)];
    }

    const readEvent = (h, now) => state.take_change(h, now, out, place, offset, id, id + 8, id + 16);
    function takeEvent(h, now) {
      bytes(out, 48).fill(0xa5);
      equal(readEvent(h, now), OK);
      if (read32(out) === 0) {
        equal(bytes(place, 40).every(b => b === 0xa5), true);
        return null;
      }
      equal(read32(out), 1);
      return [read64(place), read64(offset), read64(id), read32(id + 8), read64(id + 16)];
    }

    function saveStatus(h) {
      equal(state.save_status(h, out, place, offset, id), OK);
      return [read32(out), read32(place), read32(offset), read64(id)];
    }

    function expectDocumentId(h, expected, read = state.document_id) {
      const n = expected.length;
      equal(n <= 256, true);
      scratch(256, p => {
        bytes(p, 256).fill(0xa5);
        if (n) {
          reject(SHORT, () => read(h, p, n - 1, out, place));
          equal(bytes(p, 256).every(b => b === 0xa5), true);
        }
        equal(read(h, p, n || 256, out, place), OK);
        equal(read32(place), Number(n > 0));
        equal(read64(out), BigInt(n));
        sameBytes(bytes(p, n), expected);
        equal(bytes(p, 256).subarray(n).every(b => b === 0xa5), true);
      });
    }

    function token(field) {
      equal(typeof field === 'string' && field.length > 0, true);
      return data(field === '-' || field === '""' ? '' : field);
    }

    function optional(field, use) {
      return input(token(field), (p, n) => use(Number(field !== '-'), p, n));
    }

    function draftCheck(record, owner, name, base) {
      return input(record, (p, n) => optional(owner, (...a) => optional(name, (...d) =>
        optional(base, (...r) => api.bloodyrichtext_draft_check(p, n, ...a, ...d, ...r, out)))));
    }

    function draftBytes(h, account) {
      return optional(account, (...args) => {
        equal(state.draft_length(h, ...args, out), OK);
        const n = Number(read64(out));
        equal(n > 0, true);
        return scratch(n, ptr => {
          bytes(ptr, n).fill(0xa5);
          reject(SHORT, () => state.draft(h, ...args, ptr, n - 1, out));
          equal(bytes(ptr, n).every(b => b === 0xa5), true);
          equal(state.draft(h, ...args, ptr, n, out), OK);
          equal(read64(out), BigInt(n));
          return bytes(ptr, n).slice();
        });
      });
    }

    function readName(h, read) {
      return scratch(256, p => {
        equal(read(h, p, 256, out, place), OK);
        const n = Number(read64(out));
        equal(n <= 256, true);
        equal(read32(place), Number(n > 0));
        return bytes(p, n).slice();
      });
    }

    const readLink = h => state.link(h, out, place, offset, id, id + 8);
    function expectLink(h, start, end, destination) {
      bytes(out, 40).fill(0xa5);
      equal(readLink(h), OK);
      equal(read32(out), Number(start !== undefined));
      equal(read64(place), start ?? 0n);
      equal(read64(offset), end ?? 0n);
      equal(read32(id), Number(destination !== undefined));
      const n = destination?.length ?? 0;
      equal(read64(id + 8), BigInt(n));
      if (!destination) {
        reject(NO_LINK, () => state.link_destination(h, id, 64, out));
        return;
      }
      equal(n > 0, true);
      scratch(n, p => {
        bytes(p, n).fill(0xa5);
        reject(SHORT, () => state.link_destination(h, p, n - 1, out));
        equal(bytes(p, n).every(b => b === 0xa5), true);
        equal(state.link_destination(h, p, n, out), OK);
        equal(read64(out), BigInt(n));
        sameBytes(bytes(p, n), destination);
      });
    }

    function unchanged(h, call) {
      const rev = revision(h), masks = policy(h), queue = change(h), status = saveStatus(h);
      const base = readName(h, state.save_base), name = readName(h, state.document_id);
      equal(state.read_only(h, out), OK);
      const locked = read32(out);
      const before = saved(h), anchor = endpoint(h, 1), head = endpoint(h, 2);
      call();
      sameBytes(saved(h), before);
      sameBytes(readName(h, state.save_base), base);
      sameBytes(readName(h, state.document_id), name);
      flag(p => state.read_only(h, p), locked);
      expectEnd(h, 1, anchor);
      expectEnd(h, 2, head);
      expectValues(revision(h), rev);
      expectValues(policy(h), masks);
      expectValues(change(h), queue);
      expectValues(saveStatus(h), status);
    }

    function flag(call, expected) {
      write64(out, 99n);
      equal(call(out), OK);
      equal(read32(out), expected);
    }

    // Reconstruct the only accepted report spelling from the 13 little-endian counts.
    const names = ['script', 'embed', 'element', 'table', 'unsafe_url', 'unknown_mark', 'unknown_node',
      'unknown_block', 'disabled_mark', 'disabled_link', 'disabled_block', 'disabled_extension', 'code_target'];
    const flavours = { fragment: 1, html: 2, text: 4 };
    const losses = out + 88, htmlLosses = losses + 52;
    equal(htmlLosses + 52, out + outputBytes);
    function reportAt(p) {
      return names.flatMap((name, i) => {
        const count = read32(p + i * 4);
        return count ? [name + '=' + count] : [];
      }).join(',') || '-';
    }

    function noClip(h) {
      reject(26, () => state.clip(h, 4, 0, 0, out));
      reject(26, () => state.clip_losses(h, losses, 52, htmlLosses, 52));
    }

    // Use a null slice for zero bytes. A short read may touch neither the
    // separate allocation nor any output in the shared scratch area.
    function readFlavour(n, read) {
      function take(p) {
        if (n) {
          bytes(p, n).fill(0xa5);
          reject(SHORT, () => read(p, n - 1));
          equal(bytes(p, n).every(b => b === 0xa5), true);
        }
        write64(out, 99n);
        equal(read(p, n), OK);
        equal(read64(out), BigInt(n));
        return bytes(p, n).slice();
      }
      return n ? scratch(n, take) : take(0);
    }

    function readClip(h, lengths) {
      const parts = lengths.map((n, i) => readFlavour(n, (p, size) => state.clip(h, 1 << i, p, size, out)));
      equal(state.clip_losses(h, losses, 52, htmlLosses, 52), OK);
      return { parts, reports: [reportAt(losses), reportAt(htmlLosses)] };
    }

    function capture(h, cut, expected) {
      bytes(out, 32).fill(0xa5);
      if (cut) equal(state.cut(h, place, offset, id), OK);
      else {
        equal(state.copy(h, out, place, offset, id), OK);
        equal(read32(out), expected);
      }
      const lengths = [place, offset, id].map(p => Number(read64(p)));
      if (!expected) {
        expectValues(lengths, [0, 0, 0]);
        noClip(h);
        return;
      }
      return readClip(h, lengths);
    }

    function keepsClip(h, clip) {
      const again = readClip(h, clip.parts.map(part => part.length));
      again.parts.forEach((part, i) => sameBytes(part, clip.parts[i]));
      expectValues(again.reports, clip.reports);
    }

    // At least two checks fail in each call here, and the one documented first must answer. An
    // oversized offer must not change the answer for a bad handle or for the session's state.
    function checkRefusalOrder() {
      // The slot's two reports must differ when read back after a refusal.
      const text = data('{"format":"bloodyrichtext","version":1,"blocks":[{"id":"p","kind":"paragraph","content":[{"text":"Hi","marks":["x.m"]}]}]}');
      const freed = open(text);
      equal(state.free(freed), OK);
      input(text, (p, n) => equal(api.bloodyrichtext_load(p, n, out, offset), OK));
      const doc = read64(out), h = open(text);
      const large = new Uint8Array(16_777_217).fill(0x78);
      const deep = data('<div>'.repeat(257) + 'x');
      large[0] = deep[deep.length - 1] = 0xff;
      const pasteText = (target, mask, size) => input(data('x'), (p, n) =>
        state.paste(target, mask, 0, 0, 0, 0, p, n, out, losses, size));
      try {
        // No clip yet. The selector and the record size precede the slot, the capacity follows it.
        reject(25, () => state.clip(h, 0, 0, 0, out));
        reject(SHORT, () => state.clip_losses(h, losses, 51, htmlLosses, 52));
        reject(SHORT, () => state.clip_losses(h, losses, 52, htmlLosses, 51));
        noClip(h);
        equal(state.select_all(h, out), OK);
        const clip = capture(h, false, 1);
        input(large, (p, n) => input(deep, (q, m) => {
          // The first and the last page also fail the reader's next check.
          const pages = [[p, n, 901], [p, 1, 902], [q, m - 1, 903], [q, m, 902]];
          const oversized = [[2, 0, 0, p, n, 0, 0], [4, 0, 0, 0, 0, p, n]];
          for (const bad of [0n, freed, doc]) {
            for (const [at, size, status] of pages) {
              reject(SHORT, () => state.import_html(bad, at, size, losses, 51));
              reject(status, () => state.import_html(bad, at, size, losses, 52));
            }
            for (const offer of oversized) {
              reject(INVALID_HANDLE, () => state.paste(bad, ...offer, out, losses, 52));
            }
            reject(25, () => pasteText(bad, 8, 51));
            reject(INVALID_ARGUMENT, () => pasteText(bad, 3, 51));
            reject(SHORT, () => pasteText(bad, 4, 51));
            reject(25, () => state.clip(bad, 0, 0, 0, out));
            reject(INVALID_HANDLE, () => state.clip(bad, 4, 0, 0, out));
            reject(SHORT, () => state.clip_losses(bad, losses, 51, htmlLosses, 52));
            reject(SHORT, () => state.clip_losses(bad, losses, 52, htmlLosses, 51));
            reject(25, () => state.export_length(bad, 1, out));
            reject(25, () => state.export(bad, 1, 0, 0, out, losses, 51));
            reject(SHORT, () => state.export(bad, 2, 0, 0, out, losses, 51));
            reject(INVALID_HANDLE, () => state.export(bad, 2, 0, 0, out, losses, 52));
          }
          // Each state follows from the one before. The last is read-only without a selection.
          const states = [
            [22, () => equal(state.set_read_only(h, 1), OK)],
            [400, () => {
              equal(state.set_read_only(h, 0), OK);
              equal(state.begin_composition(h), OK);
            }],
            [401, () => {
              equal(state.cancel_composition(h, out), OK);
              equal(state.deselect(h), OK);
            }],
            [22, () => equal(state.set_read_only(h, 1), OK)],
          ];
          for (const [status, enter] of states) {
            enter();
            unchanged(h, () => {
              for (const offer of oversized) reject(status, () => state.paste(h, ...offer, out, losses, 52));
              reject(SHORT, () => pasteText(h, 4, 51));
              reject(status, () => state.cut(h, place, offset, id));
            });
            flag(at => state.composing(h, at), Number(status === 400));
            keepsClip(h, clip);
          }
        }));
      } finally {
        equal(state.free(h), OK);
        equal(api.bloodyrichtext_free(doc), OK);
      }
    }

    function checkInterchange() {
      // Numeric policies cannot disable a named extension. Exercise its record
      // directly, including the high byte of a little-endian count.
      bytes(losses, 52).fill(0);
      bytes(losses + 44, 4).set([1, 2, 3, 4]);
      equal(reportAt(losses), 'disabled_extension=67305985');

      // The real exports accept any pointer for a zero-length slice.
      // Observe the arguments of the host reader before returning zero.
      readFlavour(0, (p, n) => {
        equal(p, 0);
        equal(n, 0);
        equal(read64(out), 99n);
        write64(out, 0n);
        return OK;
      });
      // Check the last byte of each sentinel and a wrong successful length.
      expectThrow(Error, () => reject(SHORT, () => {
        bytes(htmlLosses, 52)[51] = 0;
        return SHORT;
      }));
      expectThrow(Error, () => readFlavour(2, (p, n) => {
        if (n < 2) {
          bytes(p, n)[0] = 0;
          return SHORT;
        }
        write64(out, 2n);
        return OK;
      }));
      expectThrow(Error, () => readFlavour(2, (p, n) => {
        if (n < 2) return SHORT;
        write64(out, 1n);
        return OK;
      }));
      checkRefusalOrder();
      const h = open(data('{"format":"bloodyrichtext","version":1,"blocks":[{"id":"a","kind":"divider"},{"id":"p","kind":"paragraph"},{"id":"b","kind":"divider"}]}'));
      try {
        noClip(h);
        equal(select(h, ['a', 3, 0n], ['b', 2, 0n]), OK);
        equal(capture(h, false, 1).parts[2].length, 0);
        const caret = ['p', 1, 0n];
        equal(select(h, caret, caret), OK);
        capture(h, false, 0);
        equal(state.select_all(h, out), OK);
        const clip = capture(h, false, 1);
        const intact = () => keepsClip(h, clip);
        equal(state.set_read_only(h, 1), OK);
        unchanged(h, () => reject(22, () => state.cut(h, place, offset, id)));
        intact();
        equal(state.set_read_only(h, 0), OK);
        equal(select(h, caret, caret), OK);
        unchanged(h, () => {
          reject(404, () => state.cut(h, place, offset, id));
          for (const f of [0, 1, 3, 8]) {
            if (f !== 1) reject(25, () => state.clip(h, f, id, 64, out));
            reject(25, () => state.export_length(h, f, out));
            reject(25, () => state.export(h, f, id, 64, out, losses, 52));
          }
          reject(SHORT, () => state.clip_losses(h, losses, 51, htmlLosses, 52));
          reject(SHORT, () => state.clip_losses(h, losses, 52, htmlLosses, 51));
          reject(SHORT, () => state.export(h, 4, id, 64, out, losses, 51));
          reject(SHORT, () => state.import_html(h, 0, 0, losses, 51));
          reject(SHORT, () => state.paste(h, 0, 0, 0, 0, 0, 0, 0, out, losses, 51));
          reject(25, () => state.paste(h, 8, 0, 0, 0, 0, 0, 0, out, losses, 52));
          for (const i of [0, 1, 2]) input(data('x'), (p, n) => {
            const args = [0, 0, 0, 0, 0, 0];
            args.splice(2 * i, 2, p, n);
            reject(INVALID_ARGUMENT, () => state.paste(h, 7 ^ (1 << i), ...args, out, losses, 52));
          });
          for (const [n, status] of [[1, 902], [16_777_217, 901]]) {
            const page = new Uint8Array(n);
            // At the limit this collapses to no content. A large text run
            // could fail the document bound and hide a missing input check.
            if (n === 1) page[0] = 255;
            else page.fill(0x20);
            input(page, (p, size) => {
              reject(status, () => state.import_html(h, p, size, losses, 52));
              reject(n === 1 ? 404 : 900, () => state.paste(h, 2, 0, 0, p, size, 0, 0, out, losses, 52));
            });
          }
          input(new Uint8Array(16_778_241), (p, n) =>
            reject(900, () => state.paste(h, 1, p, n, 0, 0, 0, 0, out, losses, 52)));
        });
        intact();
        const prefix = '{"format":"bloodyrichtext","version":1,"blocks":[{"id":"p","kind":"paragraph","content":[{"text":"';
        const suffix = '"}]}]}';
        input(data(prefix + 'x'.repeat(16_777_215 - prefix.length - suffix.length) + suffix),
          (p, n) => equal(state.replace(h, p, n, out), OK));
        equal(select(h, caret, caret), OK);
        unchanged(h, () => input(data('xx'), (p, n) =>
          reject(900, () => state.paste(h, 4, 0, 0, 0, 0, p, n, out, losses, 52))));
        intact();
        equal(state.clip_discard(h), OK);
        noClip(h);
        equal(state.clip_discard(h), OK);
      } finally {
        equal(state.free(h), OK);
      }
    }

    // Run the checks above against a bridge with one mistake at a time. A check that passes on a
    // correct bridge only proves something if it stops here. The message tells which one stopped.
    function checkFaults(runScript) {
      const real = { ...state };
      const limit = 16_777_216;
      scratch(112, spare => {
        const session = h => real.save_length(h, spare) === OK;
        const document = h => api.bloodyrichtext_save_length(h, spare) === OK;
        const holds = h => real.clip_losses(h, spare, 52, spare + 52, 52) === OK;
        const empty = h => session(h) && !holds(h);
        const caret = h => real.available(h, 2, 0, 0, 0, spare) === OK && read32(spare) === 0;
        const unselected = h =>
          real.selection(h, 1, spare, 64, spare + 64, spare + 72, spare + 80) === NO_SELECTION;
        // A refused cut names the state the session is in.
        const standing = h => real.cut(h, spare, spare + 8, spare + 16);

        // [export, the status it answers too early or false, the status the check wants]
        const early = [
          ['clip', (h, f) => h === 0n && f === 0 && 2, 25],
          ['clip', (h, f) => empty(h) && f === 0 && 26, 25],
          ['clip', (h, f, p, n) => !session(h) && f === 4 && n === 0 && 5, 2],
          ['clip_losses', (h, p, n) => !session(h) && !document(h) && h !== 0n && n < 52 && 2, SHORT],
          ['clip_losses', (h, p, n, q, m) => !session(h) && m < 52 && 2, SHORT],
          ['clip_losses', (h, p, n) => empty(h) && n < 52 && 26, SHORT],
          ['clip_losses', (h, p, n, q, m) => empty(h) && m < 52 && 26, SHORT],
          ['clip_losses', (h, p, n) => holds(h) && n < 52 && OK, SHORT],
          ['clip_losses', (h, p, n, q, m) => holds(h) && m < 52 && OK, SHORT],
          ['export_length', (h, f) => document(h) && f === 1 && 2, 25],
          ['export', (h, f, p, n, w, q, m) => f === 1 && m < 52 && 5, 25],
          ['export', (h, f, p, n, w, q, m) => !session(h) && f === 2 && m < 52 && 2, SHORT],
          ['export', (h, f, p, n, w, q, m) => !session(h) && f === 2 && n === 0 && m === 52 && 5, 2],
          ['export', (h, f, p, n, w, q, m) => session(h) && f === 4 && m < 52 && OK, SHORT],
          ['import_html', (h, p, n, q, m) => !session(h) && n > limit && m === 52 && 2, 901],
          ['import_html', (h, p, n, q, m) => !session(h) && n === 1 && m === 52 && 2, 902],
          ['import_html', (h, p, n, q, m) => n === 1 && m < 52 && 902, SHORT],
          ['import_html', (h, p, n, q, m) => session(h) && n === 0 && m < 52 && OK, SHORT],
          ['import_html', (h, p, n) => session(h) && n === 1 && 903, 902],
          ['import_html', (h, p, n) => session(h) && n > limit && 900, 901],
          ['paste', (h, mask, a, i, b, j, c, k, f, q, m) => mask === 8 && m < 52 && 5, 25],
          ['paste', (h, mask, a, i, b, j, c, k, f, q, m) => mask === 3 && m < 52 && 5, INVALID_ARGUMENT],
          ['paste', (h, mask, a, i, b, j, c, k, f, q, m) => !session(h) && mask === 4 && m < 52 && 2, SHORT],
          ['paste', (h, mask, a, i, b, j, c, k, f, q, m) => session(h) && mask === 4 && m < 52 && standing(h), SHORT],
          ['paste', (h, mask, a, i, b, j, c, k, f, q, m) => mask === 0 && m < 52 && 404, SHORT],
          ['paste', (h, mask, a, i, b, j) => !session(h) && j > limit && 900, 2],
          ['paste', (h, mask, a, i, b, j, c, k) => !session(h) && k > limit && 900, 2],
          ['paste', (h, mask, a, i, b, j) => session(h) && j > limit && 900, 22],
          ['paste', (h, mask, a, i, b, j, c, k) => session(h) && k > limit && 900, 22],
          ['paste', (h, mask, a, i) => mask === 6 && i > 0 && OK, INVALID_ARGUMENT],
          ['paste', (h, mask, a, i, b, j) => mask === 5 && j > 0 && OK, INVALID_ARGUMENT],
          ['paste', (h, mask, a, i, b, j, c, k) => session(h) && mask === 3 && k > 0 && OK, INVALID_ARGUMENT],
          ['paste', (h, mask) => session(h) && mask === 8 && 404, 25],
          ['paste', (h, mask, a, i, b, j) => session(h) && mask === 2 && j === 1 && OK, 404],
          ['clip_discard', h => session(h) && OK, 26],
          ['clip_discard', h => empty(h) && 26, OK],
        ];
        for (const bad of [0, 1, 3, 8]) {
          if (bad !== 1) early.push(['clip', (h, f) => session(h) && f === bad && OK, 25]);
          early.push(['export_length', (h, f) => session(h) && f === bad && OK, 25]);
          early.push(['export', (h, f) => session(h) && f === bad && OK, 25]);
        }
        // The real call runs first. Each row then changes its answer, its outputs or the session.
        const late = [
          ['clip', s => s === 26 ? 2 : s, 'expected 26, got 2'],
          ['clip_losses', s => s === 26 ? 2 : s, 'expected 26, got 2'],
          ['paste', (s, h, mask, a, i, b, j) => s === 900 && j ? 404 : s, 'expected 900, got 404'],
          ['paste', (s, h, mask, a, i) => s === 900 && i ? 404 : s, 'expected 900, got 404'],
          ['paste', (s, h, mask, a, i, b, j, c, k) => s === 900 && k === 2 ? 406 : s, 'expected 900, got 406'],
          // Read-only and no selection at once.
          ['cut', (s, h) => s === 22 && unselected(h) ? 401 : s, 'expected 22, got 401'],
          ['cut', s => s === 404 ? 401 : s, 'expected 404, got 401'],
          // A caret copies nothing, writes four zeros and empties the slot.
          ['copy', (s, h, p) => { if (!read32(p)) view().setUint32(p, 1, true); return s; }, 'expected 0, got 1'],
          ['copy', (s, h, p, a, b, c) => { if (!read32(p)) write64(c, 5n); return s; }, 'expected 0, got 5'],
          ['copy', (s, h, p, a, b, c) => { if (read32(p) && !read64(c)) write64(c, 1n); return s; },
            'expected 5, got 1'],
          ['clip', (s, h, f, p, n) => s === SHORT && n ? OK : s, 'expected 5, got 1'],
          ['clip', (s, h, f, p, n) => { if (s === SHORT && n) bytes(p, 1)[0] = 0; return s; },
            'expected true, got false'],
          ['clip', (s, h, f, p, n, w) => { if (s === OK) write64(w, read64(w) + 1n); return s; }, 'expected '],
          // A refusal leaves the session and the slot alone.
          ['cut', (s, h) => { if (s === 400) real.cancel_composition(h, spare); return s; }, 'expected 1, got 0'],
          ['paste', (s, h) => { if (s === 22) real.clip_discard(h); return s; }, 'expected 5, got 26'],
          ['paste', (s, h) => { if (s === 22) real.deselect(h); return s; }, 'expected true, got false'],
          ['paste', (s, h, mask, a, i) => { if (s === 900 && i) real.clip_discard(h); return s; },
            'expected 5, got 26'],
          ['paste', (s, h, mask, a, i) => { if (s === 900 && i) real.deselect(h); return s; },
            'expected true, got false'],
          ['paste', (s, h, mask, a, i, b, j, c, k) => { if (s === 900 && k === 2) real.clip_discard(h); return s; },
            'expected 5, got 26'],
          ['paste', (s, h, mask, a, i, b, j, c, k) => { if (s === 900 && k === 2) real.deselect(h); return s; },
            'expected true, got false'],
        ];
        // Reading the same clip again gives other bytes or another report.
        let reads = 0;
        late.push(['clip', (s, h, f, p, n) => {
          if (s === OK && n && ++reads > 3) bytes(p, n)[n - 1] ^= 1;
          return s;
        }, 'expected -1, got ']);
        let reports = 0;
        late.push(['clip_losses', (s, h, p) => {
          if (s === OK && ++reports > 1) bytes(p, 52)[20] = 7;
          return s;
        }, 'expected -, got unknown_mark=7']);

        function notices(name, broken, message, check) {
          state[name] = broken;
          let error;
          try {
            check();
          } catch (e) {
            error = e;
          } finally {
            state[name] = real[name];
          }
          const text = error?.cause?.message ?? error?.message;
          if (!text?.startsWith(message)) {
            throw new Error(`broken ${name}: wanted "${message}", got ${error}`, { cause: error });
          }
        }
        for (const name of ['copy', 'cut', 'clip', 'clip_losses', 'clip_discard', 'paste', 'import_html',
          'export_length', 'export']) {
          notices(name, (h, ...args) => session(h) ? real[name](h, ...args) : OK, 'expected 2, got 1',
            () => badState(0n));
        }
        for (const [name, answer, wanted] of early) {
          notices(name, (...args) => answer(...args) || real[name](...args), `expected ${wanted}, got `,
            checkInterchange);
        }
        for (const [name, change, message] of late) {
          notices(name, (...args) => change(real[name](...args), ...args), message, checkInterchange);
        }

        const fill = h => real.copy(h, spare, spare + 8, spare + 16, spare + 24);
        // The slot keeps something at a caret.
        notices('copy', (h, ...outputs) => {
          const held = holds(h), status = real.copy(h, ...outputs);
          if (held && caret(h)) {
            real.select_all(h, spare);
            fill(h);
          }
          return status;
        }, 'expected 26, got ', checkInterchange);

        // These need the script: what an offer's mask holds, and a slot that fills again.
        const played = [
          ['paste', (h, mask) => mask === 2 && 404, 'expected 1, got 404', 'paste html script=1'],
          ['paste', (h, mask, a, i, b, j) => (mask & 2) !== 0 && !j && 404, 'expected 1, got 404', 'paste text -'],
          ['cut', (h, ...outputs) => {
            const status = real.cut(h, ...outputs);
            if (status === 22) fill(h);
            return status;
          }, 'expected 26, got ', 'reject 22 cut'],
          ['clip_discard', h => session(h) && OK, 'expected 26, got ', 'copy 1'],
          ['clip_discard', h => empty(h) && fill(h), 'expected 26, got ', 'unclip'],
          ['cut', (h, ...outputs) => {
            const status = real.cut(h, ...outputs);
            if (status === 22) write64(outputs[0], 0n);
            return status;
          }, 'expected true, got false', 'reject 22 cut'],
          ['paste', (...args) => {
            const status = real.paste(...args);
            if (status === 404) view().setUint32(args[8], 0, true);
            return status;
          }, 'expected true, got false', 'reject 404 paste'],
          ['import_html', (...args) => {
            const status = real.import_html(...args);
            if (status === 903) bytes(args[3], 1)[0] = 0;
            return status;
          }, 'expected true, got false', 'reject 903 import'],
          ['export', (h, f, p, n, ...outputs) => {
            const status = real.export(h, f, p, n, ...outputs);
            return status === SHORT && n ? OK : status;
          }, 'expected 5, got 1', 'export text - ing'],
          ['export', (h, ...args) => {
            const status = real.export(h, ...args);
            if (status === OK) real.deselect(h);
            return status;
          }, 'expected true, got false', 'export text - F'],
        ];
        const lines = decode(script).split(/\r?\n/);
        for (const [name, answer, message, step] of played) {
          notices(name, (...args) => answer(...args) || real[name](...args), message, () => {
            try {
              runScript();
            } catch (e) {
              const at = lines[/line (\d+)$/.exec(e.message)?.[1] - 1];
              if (!at?.startsWith(step)) throw new Error(`stopped at ${at}, not at ${step}`);
              throw e;
            }
          });
        }
      });
    }

    function badState(h) {
      const pos = ['title', 1, 0n];
      const calls = [
        () => state.copy(h, out, place, offset, id), () => state.cut(h, place, offset, id),
        () => state.clip(h, 1, id, 64, out), () => state.clip_losses(h, losses, 52, htmlLosses, 52),
        () => state.clip_discard(h), () => state.paste(h, 0, 0, 0, 0, 0, 0, 0, out, losses, 52),
        () => state.import_html(h, 0, 0, losses, 52), () => state.export_length(h, 2, out),
        () => state.export(h, 4, id, 64, out, losses, 52),
        () => input(editing, (p, n) => state.replace(h, p, n, offset)),
        () => input(editing, (p, n) => state.update(h, p, n, offset, out)),
        () => state.revision(h, out, place), () => state.set_policy(h, 1, 2), () => state.policy(h, out, place),
        () => readLink(h), () => state.link_destination(h, id, 64, out),
        () => state.set_document_id(h, 0, 0, 0), () => state.document_id(h, id, 64, out, place),
        () => state.change(h, out, place, offset), () => readEvent(h, 1n),
        () => state.save_status(h, out, place, offset, id), () => state.save_due(h, 1n, out, place, offset),
        () => state.save_timing(h, 1, 1n, 0, 0n), () => state.save_begin(h, out, place, offset, id),
        () => state.save_finish(h, 1n, 2, 0, 0, out), () => state.save_draft(h, 0n, 0n, out),
        () => input(data('r'), (p, n) => state.save_copy(h, 0n, 0n, p, n, out)),
        () => state.save_restart(h, 0, 0, 0, 0, 0n), () => state.save_base(h, id, 64, out, place),
        () => input(data('r'), (p, n) => state.save_rebase(h, p, n, out)),
        () => state.save_draft_discard(h), () => state.draft_length(h, 0, 0, 0, out),
        () => state.draft(h, 0, 0, 0, id, 64, out),
        () => input(validDraft, (p, n) => state.draft_restore(h, p, n, 1n)),
        () => state.set_read_only(h, 1), () => state.read_only(h, out),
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
      expectDocumentId(h, data(''));
      for (const name of [data('x'), data('é'.repeat(128))]) {
        input(name, (p, n) => equal(state.set_document_id(h, 1, p, n), OK));
        expectDocumentId(h, name);
      }
      reject(NO_SELECTION, () => readEnd(h, 1));
      expectLink(h);
      equal(state.set_policy(h, 1, 2), OK);
      for (const masks of [[8192, 0], [0, 8192]]) {
        reject(INVALID_FEATURE, () => state.set_policy(h, ...masks));
        expectValues(policy(h), [1, 2]);
      }
      reject(COMMAND_DISABLED, () => state.run(h, commands.toggle_mark, BOLD, 0, 0));
      flag(p => state.available(h, commands.toggle_mark, BOLD, 0, 0, p), 0);
      equal(state.set_policy(h, 0, 0), OK);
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
          for (const [present, arg, status] of [
            [1, '', INVALID_DOCUMENT_ID], [1, 'x'.repeat(257), INVALID_DOCUMENT_ID],
            [0, 'x', INVALID_ARGUMENT], [2, '', INVALID_ARGUMENT], [1, bad, INVALID_UTF8],
          ]) {
            input(data(arg), (p, n) => reject(status, () => state.set_document_id(handle, present, p, n)));
          }
          reject(INVALID_ARGUMENT, () => state.set_read_only(handle, 2));
          reject(INVALID_ARGUMENT, () => state.save_restart(handle, 1, 0, 0, 0, 1n));
          for (const value of ['', 'é'.repeat(128) + 'x', bad]) {
            input(data(value), (p, n) => {
              const revision = value === bad ? INVALID_UTF8 : 23;
              const account = value === bad ? INVALID_UTF8 : 24;
              reject(revision, () => state.save_restart(handle, 1, 1, p, n, 1n));
              reject(revision, () => state.save_finish(handle, 1n, 1, p, n, out));
              reject(revision, () => state.save_copy(handle, 0n, 0n, p, n, out));
              reject(revision, () => state.save_rebase(handle, p, n, out));
              reject(account, () => state.draft_length(handle, 1, p, n, out));
              reject(account, () => state.draft(handle, 1, p, n, id, 64, out));
              if (n) reject(INVALID_ARGUMENT, () => state.save_finish(handle, 1n, 2, p, n, out));
            });
          }
          for (const outcome of [0, 6]) reject(INVALID_OUTCOME, () => state.save_finish(handle, 1n, outcome, 0, 0, out));
          for (const args of [[2, 0n, 0, 0n], [1, 0n, 2, 0n], [0, 1n, 0, 0n],
            [0, 0n, 1, 0n], [0, 0n, 0, 1n], [1, 1n, 0, 1n]]) {
            reject(INVALID_ARGUMENT, () => state.save_timing(handle, ...args));
          }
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
            [18, 2, bad, INVALID_ARGUMENT], [18, 2, '/é', INVALID_UTF8], [18, 1, bad, INVALID_UTF8],
            [18, 1, Uint8Array.of(120, 255), INVALID_UTF8], [18, 1, 'x', INVALID_LINK],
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
      expectDocumentId(h, data('é'.repeat(128)));
      equal(state.set_document_id(h, 0, 0, 0), OK);
      expectDocumentId(h, data(''));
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

    if (recovery) {
      equal(state.create(out), OK);
      const h = read64(out);
      try {
        equal(draftCheck(recovery.bytes, 'owner', 'notes', 'r1'), OK);
        equal(read32(out), 1);
        input(recovery.bytes, (p, n) => equal(state.draft_restore(h, p, n, 2n), OK));
        expectDocumentId(h, data('notes'));
        expectDocumentId(h, data('r1'), state.save_base);
        expectValues(saveStatus(h), [4, 0, 1, 0n]);
        sameBytes(saved(h), recovery.expected);
      } finally {
        equal(state.free(h), OK);
      }
      return true;
    }

    const h = open(documentBytes);
    const validDraft = draftBytes(h, '-');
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
    // Fill the wasm32 table, then reuse a slot for the script.
    const handles = [];
    try {
      for (let i = 0; i < 1023; i++) {
        equal(state.create(out), OK);
        handles.push(read64(out));
      }
      reject(HANDLE_UNAVAILABLE, () => state.create(out));
      input(editing, (p, n) => reject(HANDLE_UNAVAILABLE, () => state.new(p, n, out, offset)));
    } finally {
      for (const handle of handles) equal(state.free(handle), OK);
    }

    function runScript() {
      const sessions = { a: open(editing), b: undefined };
      try {
        badState(h);
        play(sessions);
        equal(Boolean(sessions.a), true);
        sameBytes(saved(sessions.a), edited);
      } finally {
        for (const handle of Object.values(sessions)) {
          if (handle) equal(state.free(handle), OK);
        }
      }
    }
    runScript();

    checkInterchange();
    checkFaults(runScript);
    console.info('Wasm bytes after interchange bounds', api.memory.buffer.byteLength);

    // Only owned copies of the record and comparison bytes cross instances.
    equal(state.create(out), OK);
    const writer = read64(out);
    try {
      optional('notes', (...name) => equal(state.set_document_id(writer, ...name), OK));
      optional('r1', (...base) => equal(state.save_restart(writer, 1, ...base, 0n), OK));
      input(data('Café'), (p, n) => equal(state.run(writer, 1, 0, p, n), OK));
      expectValues(takeEvent(writer, 1n), [0n, 1n, 0n, 1, 1n]);
      return { bytes: draftBytes(writer, 'owner'), expected: saved(writer) };
    } finally {
      equal(state.free(writer), OK);
    }

    function play(sessions) {
      const slots = new Map();
      function record(slot) {
        if (slot === 'large') return new Uint8Array(16_777_216 + 8192 + 1);
        if (slot === 'plain') return documentBytes;
        if (slot === 'future') return data('{"format":"bloodyrichtext-draft","version":2}');
        if (slot === 'truncated') return validDraft.subarray(0, validDraft.length - 1);
        equal(slots.has(slot), true);
        return slots.get(slot);
      }
      let current = 'a', freed;
      const origins = { none: 0, command: 1, transaction: 2, composition: 3, undo: 4, redo: 5, host: 6 };
      const statuses = { confirmed: 1, edited: 2, pending: 3, draft: 4, failed: 5, conflicted: 6 };
      const failures = { none: 0, error: 1, timeout: 2, interrupted: 3 };
      const warnings = { none: 0, draft: 1, unsaved: 2 };
      const outcomes = { confirmed: 1, error: 2, timeout: 3, interrupted: 4, conflicted: 5 };
      const refusals = { pending: 700, conflicted: 701, notcurrent: 702, nothing: 703 };
      function switchTo(name) {
        equal(name === 'a' || name === 'b', true);
        if (sessions[name] === undefined) {
          equal(state.create(out), OK);
          sessions[name] = read64(out);
        }
        equal(Boolean(sessions[name]), true);
        current = name;
      }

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
      function bit(field) {
        equal(field === '0' || field === '1', true);
        return Number(field);
      }
      let held, offer = new Map();
      function exchange(h, op, f, refusal) {
        const check = call => refusal ? reject(refusal, call) : equal(call(), OK);
        if (op === 'cut' && refusal) {
          equal(f.length, 0);
          check(() => state.cut(h, place, offset, id));
          noClip(h); // Earlier successful captures already discarded the bridge slot.
        } else if (op === 'paste') {
          equal(f.length, refusal ? 0 : 2);
          const mask = [...offer.keys()].reduce((a, b) => a | b, 0);
          const part = bit => offer.get(bit) ?? data('');
          input(part(1), (...a) => input(part(2), (...b) => input(part(4), (...c) =>
            check(() => state.paste(h, mask, ...a, ...b, ...c, out, losses, 52)))));
          offer.clear();
          if (!refusal) {
            equal(read32(out), code(flavours, f[0]));
            equal(reportAt(losses), f[1]);
          }
        } else if (op === 'import') {
          input(argument(refusal ? f : f.slice(1)), (p, n) => check(() => state.import_html(h, p, n, losses, 52)));
          if (!refusal) equal(reportAt(losses), f[0]);
        } else if (op === 'copy' || op === 'cut') {
          equal(f.length, op === 'copy' ? 1 : 0);
          if (op === 'copy') unchanged(h, () => { held = capture(h, false, bit(f[0])); });
          else held = capture(h, true, 1);
          equal(state.clip_discard(h), OK);
          noClip(h);
        } else if (op === 'clip') {
          if (!held) {
            noClip(h);
            throw new Error('NO_CLIP');
          }
          sameBytes(held.parts[Math.log2(code(flavours, f[0]))], argument(f.slice(1)));
        } else if (op === 'cliplosses') {
          expectValues(held.reports, f);
        } else if (op === 'unclip') {
          equal(f.length, 0);
          held = undefined;
          equal(state.clip_discard(h), OK);
          noClip(h);
        } else if (op === 'offer') {
          if (f[0] === 'clip') {
            equal(f.length, 1);
            held.parts.forEach((bytes, i) => offer.set(1 << i, bytes));
          } else offer.set(code(flavours, f[0]), argument(f.slice(1)));
        } else if (op === 'export') {
          unchanged(h, () => {
            const flavour = code(flavours, f[0]);
            write64(out, 99n);
            equal(state.export_length(h, flavour, out), OK);
            const result = readFlavour(Number(read64(out)), (p, n) => state.export(h, flavour, p, n, out, losses, 52));
            equal(reportAt(losses), f[1]);
            sameBytes(result, argument(f.slice(2)));
          });
        }
      }
      function persistence(handle, op, f, refusal) {
        const count = n => equal(f.length, n);
        function check(call) {
          if (refusal) reject(refusal, call);
          else equal(call(), OK);
        }
        function report(call) {
          if (refusal) reject(refusal, () => call(out));
          else flag(call, bit(f.at(-1)));
        }
        if (op === 'restart') {
          count(3);
          equal(f[0] === 'saved' || f[0] === 'unsaved', true);
          optional(f[1], (...base) => check(() => state.save_restart(handle, Number(f[0] === 'saved'), ...base, decimal(f[2]))));
        } else if (op === 'finish') {
          const outcome = code(outcomes, f[1]);
          count(refusal || outcome !== 1 ? 3 : 4);
          const rev = refusal || outcome === 1 ? token(f[2]) : data('');
          input(rev, (p, n) => report(q => state.save_finish(handle, decimal(f[0]), outcome, p, n, q)));
        } else if (op === 'copy') {
          count(refusal ? 3 : 4);
          input(token(f[2]), (p, n) => report(q => state.save_copy(handle, decimal(f[0]), decimal(f[1]), p, n, q)));
        } else if (op === 'rebase') {
          count(refusal ? 1 : 2);
          input(token(f[0]), (p, n) => report(q => state.save_rebase(handle, p, n, q)));
        } else if (op === 'draftwrite') {
          count(2);
          equal(f[0] === 'original' || f[0] === 'local', true);
          if (refusal) optional(f[1], (...a) => {
            check(() => state.draft_length(handle, ...a, out));
            check(() => state.draft(handle, ...a, id, 64, out));
          });
          else slots.set(f[0], draftBytes(handle, f[1]));
        } else if (op === 'draftcheck') {
          count(refusal ? 4 : 5);
          check(() => draftCheck(record(f[0]), f[1], f[2], f[3]));
          if (!refusal) equal(read32(out), code({ current: 1, stale: 2, foreign: 3 }, f[4]));
        } else if (op === 'draftrestore') {
          count(2);
          input(record(f[0]), (p, n) => check(() => state.draft_restore(handle, p, n, decimal(f[1]))));
        } else {
          equal(refusal, 22);
          if (op === 'run') {
            const command = code(commands, f[0]), param = Number(decimal(f[1], 0xffff_ffffn));
            input(argument(f.slice(2)), (p, n) => check(() => state.run(handle, command, param, p, n)));
          } else if (op === 'host') {
            input(argument(f), (p, n) => check(() => state.update(handle, p, n, offset, out)));
          } else {
            count(0);
            check(() => code({ begin: state.begin_composition, undo: state.undo, redo: state.redo }, op)(handle, out));
          }
        }
      }
      for (const [index, line] of decode(script).split(/\r?\n/).entries()) {
        if (!line || line.startsWith('#')) continue;
        const [op, ...f] = line.split(' ');
        try {
          const handle = sessions[current];
          if (op === 'session') {
            equal(f.length, 1);
            switchTo(f[0]);
          } else if (op === 'create') {
            equal(line === 'create b' && sessions.b === null, true);
            freed = undefined;
            sessions.b = undefined;
            switchTo('b');
          } else if (op === 'free') {
            equal(f.length, 0);
            equal(state.free(handle), OK);
            sessions[current] = null;
            freed = handle;
            switchTo(current === 'a' ? 'b' : 'a');
          } else if (op === 'gone') {
            equal(f.length, 0);
            equal(Boolean(freed), true);
            reject(INVALID_HANDLE, () => state.save_length(freed, out));
            reject(INVALID_HANDLE, () => state.run(freed, commands.delete_forward, 0, 0, 0));
          } else if (op === 'saved') {
            sameBytes(saved(handle), argument(f));
          } else if (op === 'host' || op === 'replace') {
            write64(offset, 99n);
            if (op === 'host') {
              equal(f[0] === '0' || f[0] === '1', true);
              input(argument(f.slice(1)), (p, n) => flag(q => state.update(handle, p, n, offset, q), Number(f[0])));
            } else {
              input(argument(f), (p, n) => equal(state.replace(handle, p, n, offset), OK));
            }
            equal(read64(offset), 99n);
          } else if (op === 'rejected') {
            equal(f[0] === 'host' || f[0] === 'replace', true);
            const json = argument(f.slice(1));
            equal(json.length > 0, true);
            unchanged(handle, () => input(json, (p, n) => {
              write64(out, 99n);
              write64(offset, 0xffff_ffff_ffff_ffffn);
              const result = f[0] === 'host' ? state.update(handle, p, n, offset, out) : state.replace(handle, p, n, offset);
              equal(result === OK, false);
              equal(read64(out), 99n);
              equal(read64(offset) <= BigInt(n), true);
            }));
          } else if (op === 'docid' || op === 'docids') {
            const name = argument(f);
            equal(!f.length || name.length > 0, true);
            if (op === 'docids') expectDocumentId(handle, name);
            else input(name, (p, n) => equal(state.set_document_id(handle, Number(n > 0), p, n), OK));
          } else if (op === 'change') {
            equal(f.length, 3);
            expectValues(change(handle), f.map(field => decimal(field)));
          } else if (op === 'event') {
            equal(f.length, 6);
            const event = takeEvent(handle, decimal(f[0]));
            equal(event !== null, true);
            expectValues(event, [decimal(f[1]), decimal(f[2]), decimal(f[3]), code(origins, f[4]), decimal(f[5])]);
          } else if (op === 'drain') {
            equal(f.length, 2);
            const n = decimal(f[0]), now = decimal(f[1]);
            let previous;
            for (let i = 0n; i < n; i++) {
              const event = takeEvent(handle, now);
              equal(event !== null, true);
              if (previous) expectValues([event[0], event[2]], previous);
              previous = event.slice(0, 2);
            }
          } else if (op === 'noevent') {
            equal(f.length, 1);
            equal(takeEvent(handle, decimal(f[0])), null);
          } else if (op === 'status') {
            equal(f.length, 4);
            expectValues(saveStatus(handle), [code(statuses, f[0]), code(failures, f[1]), code(warnings, f[2]), decimal(f[3])]);
          } else if (op === 'timing') {
            if (f.length === 1 && f[0] === 'off') equal(state.save_timing(handle, 0, 0n, 0, 0n), OK);
            else {
              equal(f.length, 2);
              const max = f[1] !== '-';
              equal(state.save_timing(handle, 1, decimal(f[0]), Number(max), max ? decimal(f[1]) : 0n), OK);
            }
          } else if (op === 'due') {
            equal(f.length, 3);
            equal(state.save_due(handle, decimal(f[0]), out, place, offset), OK);
            equal(read32(out), bit(f[1]));
            equal(read32(place), Number(f[2] !== '-'));
            equal(read64(offset), f[2] === '-' ? 0n : decimal(f[2]));
          } else if (op === 'save') {
            equal(f.length, 4);
            equal(state.save_begin(handle, out, place, offset, id), OK);
            expectValues([read64(out), read64(place), read64(offset), read64(id)], f.map(field => decimal(field)));
          } else if (op === 'nosave') {
            equal(f.length, 1);
            unchanged(handle, () => reject(code(refusals, f[0]), () => state.save_begin(handle, out, place, offset, id)));
          } else if (op === 'draft') {
            equal(f.length, 3);
            flag(p => state.save_draft(handle, decimal(f[0]), decimal(f[1]), p), bit(f[2]));
          } else if (op === 'reject') {
            const reason = Number(decimal(f[0], 0x7fff_ffffn));
            equal(reason > OK, true);
            const run = ['cut', 'paste', 'import'].includes(f[1]) ? exchange : persistence;
            unchanged(handle, () => run(handle, f[1], f.slice(2), reason));
          } else if ((op === 'copy' && f.length === 1) ||
              ['cut', 'clip', 'cliplosses', 'unclip', 'offer', 'paste', 'import', 'export'].includes(op)) {
            exchange(handle, op, f);
          } else if (['restart', 'finish', 'copy', 'rebase', 'draftwrite', 'draftcheck', 'draftrestore'].includes(op)) {
            persistence(handle, op, f);
          } else if (op === 'base') {
            equal(f.length, 1);
            equal(f[0] !== '""', true);
            expectDocumentId(handle, token(f[0]), state.save_base);
          } else if (op === 'readonly' || op === 'composing') {
            equal(f.length, 1);
            if (op === 'readonly') equal(state.set_read_only(handle, bit(f[0])), OK);
            flag(p => (op === 'readonly' ? state.read_only : state.composing)(handle, p), bit(f[0]));
          } else if (op === 'undraft') {
            equal(f.length, 0);
            equal(state.save_draft_discard(handle), OK);
          } else if (op === 'revision') {
            equal(f.length, 2);
            expectValues(revision(handle), [decimal(f[0]), code(origins, f[1])]);
          } else if (op === 'policy' || op === 'policies') {
            equal(f.length, 2);
            const masks = f.map(field => Number(decimal(field, 0xffff_ffffn)));
            if (op === 'policy') equal(state.set_policy(handle, ...masks), OK);
            else expectValues(policy(handle), masks);
          } else if (op === 'link') {
            expectLink(handle, decimal(f[0]), decimal(f[1]), f.length > 2 ? argument(f.slice(2)) : undefined);
          } else if (op === 'nolink') {
            equal(f.length, 0);
            expectLink(handle);
          } else if (op === 'select' || op === 'expect') {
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
