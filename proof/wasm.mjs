import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fixture = name => readFileSync(new URL(`fixture/${name}.json`, import.meta.url));
const { instance } = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const api = instance.exports;
api.__wasm_call_ctors?.();

// Offsets survive memory growth. Typed arrays and DataViews may detach.
const bytes = (ptr, size) => new Uint8Array(api.memory.buffer, ptr, size);
const view = () => new DataView(api.memory.buffer);
const read64 = ptr => view().getBigUint64(ptr, true);
const write64 = (ptr, value) => view().setBigUint64(ptr, value, true);

function scratch(size, use) {
  const ptr = api.blood_alloc(size, 16) >>> 0;
  assert.notEqual(ptr, 0, 'blood_alloc failed');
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
const MALFORMED = 100, UNSUPPORTED = 109, BAD_BLOCK = 200, INSIDE_SCALAR = 203;
const BOLD = 1, ITALIC = 2;

scratch(16, result => {
  const offset = result + 8;
  assert.equal(api.bloodyrich_abi_version(result), OK);
  assert.equal(view().getUint32(result, true), 1);

  function reject(data, status, at) {
    write64(result, 71n);
    write64(offset, 72n);
    input(data, (p, n) => assert.equal(api.bloodyrich_load(p, n, result, offset), status));
    assert.equal(read64(result), 71n);
    assert.equal(read64(offset), at);
  }
  reject(Buffer.from('{"é":'), MALFORMED, 6n);
  reject(Buffer.from([0xff]), MALFORMED, 0n);
  reject(Buffer.from('{"version":2,"format":"bloodyrich"}'), UNSUPPORTED, 11n);

  assert.equal(api.bloodyrich_free(0n), INVALID_HANDLE);
  assert.equal(api.bloodyrich_free(0xffff_ffff_ffff_ffffn), INVALID_HANDLE);
  write64(offset, 72n);
  input(fixture('input'), (p, n) => assert.equal(api.bloodyrich_load(p, n, result, offset), OK));
  // A host or another allocation may grow memory between any two calls.
  api.memory.grow(1);
  const h = read64(result);
  assert.notEqual(h, 0n);
  assert.equal(read64(offset), 72n);
  try {
    assert.equal(api.bloodyrich_insert_text(h, 0n, 5n, 0, 0), OK);
    assert.equal(api.bloodyrich_insert_text(h, 0n, 4n, 0, 0), INSIDE_SCALAR);
    assert.equal(api.bloodyrich_add_mark(h, 3n, 0n, 1n, BOLD), BAD_BLOCK);
    assert.equal(api.bloodyrich_remove_mark(h, 0n, 0n, 1n, 3), INVALID_MARK);
    input(Buffer.from([0xff]), (p, n) => {
      assert.equal(api.bloodyrich_insert_text(h, 0n, 0n, p, n), INVALID_UTF8);
    });

    // None of these fail while the document is borrowed, so the handle still
    // works. A Number for a 64-bit argument never reaches Wasm.
    const refuse = (error, call) => {
      assert.throws(call, e => e instanceof error);
      assert.equal(api.bloodyrich_insert_text(h, 0n, 5n, 0, 0), OK);
    };
    const { RuntimeError } = WebAssembly;
    refuse(RuntimeError, () => api.bloodyrich_save_length(h, 0));
    refuse(RuntimeError, () => api.bloodyrich_insert_text(h, 0n, 0n, 0, 1));
    refuse(RuntimeError, () => api.bloodyrich_insert_text(h, 0n, 0n, 0xffff_fff0, 32));
    refuse(RuntimeError, () => api.bloodyrich_load(result, 1, result, result));
    refuse(RuntimeError, () => api.bloodyrich_save_length(h, api.memory.buffer.byteLength));
    refuse(TypeError, () => api.bloodyrich_insert_text(h, 0, 5n, 0, 0));

    input(Buffer.from('中'), (p, n) => assert.equal(api.bloodyrich_insert_text(h, 0n, 5n, p, n), OK));
    assert.equal(api.bloodyrich_add_mark(h, 0n, 3n, 12n, ITALIC), OK);
    assert.equal(api.bloodyrich_remove_mark(h, 0n, 8n, 12n, BOLD), OK);

    const expected = fixture('expected');
    const size = expected.length;
    assert.equal(api.bloodyrich_save_length(h, result), OK);
    assert.equal(read64(result), BigInt(size));
    write64(result, 73n);
    assert.equal(api.bloodyrich_save(h, 0, 0, result), SHORT);
    assert.equal(read64(result), 73n);
    scratch(size, out => {
      bytes(out, size).fill(0xa5);
      write64(result, 73n);
      assert.equal(api.bloodyrich_save(h, out, size - 1, result), SHORT);
      assert.equal(read64(result), 73n);
      assert.ok(bytes(out, size).every(b => b === 0xa5));
      assert.equal(api.bloodyrich_save(h, out, size, result), OK);
      assert.equal(read64(result), BigInt(size));
      assert.deepEqual(Buffer.from(bytes(out, size)), expected);
    });
  } finally {
    assert.equal(api.bloodyrich_free(h), OK);
  }
  write64(result, 74n);
  assert.equal(api.bloodyrich_save_length(h, result), INVALID_HANDLE);
  assert.equal(read64(result), 74n);
  assert.equal(api.bloodyrich_free(h), INVALID_HANDLE);
});
