import codes from './status.mjs';

const names = new Map();
for (const [name, value] of Object.entries(codes)) {
  if (!/^(MARK|UNIT|DIRECTION)_/.test(name)) names.set(value, name);
}

export function statusName(status) {
  return names.get(status) ?? `UNKNOWN_STATUS(${status})`;
}

export function createBridge(module) {
  const api = new WebAssembly.Instance(module).exports;
  api.__wasm_call_ctors?.();

  // Wasm memory growth detaches previous views, including the scalar outputs.
  const view = () => new DataView(api.memory.buffer);
  const read = ptr => view().getBigUint64(ptr, true);
  const bytes = (ptr, length) => new Uint8Array(api.memory.buffer, ptr, length);

  function scratch(size, call) {
    const ptr = api.blood_alloc(size, 16) >>> 0;
    if (!ptr) throw new Error('Wasm allocation failed');
    let result;
    try {
      result = call(ptr);
    } catch (error) {
      // On a trap the entire instance is discarded. Even blood_free must not run (ADR-022).
      if (!(error instanceof WebAssembly.RuntimeError)) api.blood_free(ptr, size);
      throw error;
    }
    api.blood_free(ptr, size);
    return result;
  }

  function input(data, call) {
    if (!data.length) return call(0, 0);
    return scratch(data.length, ptr => {
      bytes(ptr, data.length).set(data);
      return call(ptr, data.length);
    });
  }

  scratch(4, ptr => {
    if (api.bloodyrichtext_abi_version(ptr) !== codes.OK || view().getUint32(ptr, true) !== 2) {
      throw new Error('Unsupported bridge ABI');
    }
  });

  function offset(call, handle, block, at, mode) {
    return scratch(8, out => {
      const status = call(handle, BigInt(block), BigInt(at), mode, out);
      return status === codes.OK ? { status, value: Number(read(out)) } : { status };
    });
  }

  return {
    hostOffset: (...args) => offset(api.bloodyrichtext_host_offset, ...args),
    byteOffset: (...args) => offset(api.bloodyrichtext_byte_offset, ...args),
    clusterBoundary: (...args) => offset(api.bloodyrichtext_cluster_boundary, ...args),
    load(data) {
      return scratch(16, out => input(data, (ptr, length) => {
        const status = api.bloodyrichtext_load(ptr, length, out, out + 8);
        if (status === codes.OK) return { status, handle: read(out) };
        if (statusName(status).startsWith('DECODE_')) return { status, offset: Number(read(out + 8)) };
        return { status };
      }));
    },
    insertText(handle, block, offset, data) {
      return input(data, (ptr, length) =>
        api.bloodyrichtext_insert_text(handle, BigInt(block), BigInt(offset), ptr, length));
    },
    addMark(handle, block, start, end, mark) {
      return api.bloodyrichtext_add_mark(handle, BigInt(block), BigInt(start), BigInt(end), mark);
    },
    removeMark(handle, block, start, end, mark) {
      return api.bloodyrichtext_remove_mark(handle, BigInt(block), BigInt(start), BigInt(end), mark);
    },
    save(handle) {
      return scratch(8, out => {
        const status = api.bloodyrichtext_save_length(handle, out);
        if (status !== codes.OK) return { status };
        const length = Number(read(out));
        return scratch(length, ptr => {
          const status = api.bloodyrichtext_save(handle, ptr, length, out);
          if (status !== codes.OK) return { status };
          return { status, data: bytes(ptr, Number(read(out))).slice() };
        });
      });
    },
    free: handle => api.bloodyrichtext_free(handle),
  };
}
