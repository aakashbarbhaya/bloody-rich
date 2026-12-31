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

export async function checkBridge(moduleBytes, documentBytes, expected, clusters, table) {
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
    equal(view().getUint32(result, true), 2);

    function reject(data, status, at) {
      write64(result, 71n);
      write64(offset, 72n);
      input(data, (p, n) => equal(api.bloodyrichtext_load(p, n, result, offset), status));
      equal(read64(result), 71n);
      equal(read64(offset), at);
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
      equal(api.bloodyrichtext_remove_mark(h, 0n, 0n, 1n, 3), INVALID_MARK);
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
}
