import codes, { names } from './status.mjs';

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
    if (api.bloodyrichtext_abi_version(ptr) !== codes.OK || view().getUint32(ptr, true) !== 3) {
      throw new Error('Unsupported bridge ABI');
    }
  });

  function offset(call, handle, block, at, mode) {
    return scratch(8, out => {
      const status = call(handle, BigInt(block), BigInt(at), mode, out);
      return status === codes.OK ? { status, value: Number(read(out)) } : { status };
    });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const read32 = ptr => view().getUint32(ptr, true);
  const flag = call => (...args) => scratch(4, out => {
    const status = call(...args, out);
    return status === codes.OK ? { status, value: read32(out) } : { status };
  });

  function endpoint(handle, end) {
    return scratch(88, out => {
      const status = api.bloodyrichtext_state_selection(handle, end, out + 24, 64, out, out + 8, out + 16);
      if (status !== codes.OK) return { status };
      const id = decoder.decode(bytes(out + 24, Number(read(out))));
      return { status, value: { id, place: read32(out + 8), offset: Number(read(out + 16)) } };
    });
  }

  return {
    hostOffset: (...args) => offset(api.bloodyrichtext_host_offset, ...args),
    byteOffset: (...args) => offset(api.bloodyrichtext_byte_offset, ...args),
    clusterBoundary: (...args) => offset(api.bloodyrichtext_cluster_boundary, ...args),
    load(data) {
      return scratch(16, out => input(data, (ptr, length) => {
        const status = api.bloodyrichtext_state_new(ptr, length, out, out + 8);
        if (status === codes.OK) return { status, handle: read(out) };
        if (statusName(status).startsWith('DECODE_')) return { status, offset: Number(read(out + 8)) };
        return { status };
      }));
    },
    select(handle, anchor, head = anchor) {
      return input(encoder.encode(anchor.id), (p, n) => input(encoder.encode(head.id), (q, m) =>
        api.bloodyrichtext_state_select(handle, p, n, anchor.place, BigInt(anchor.offset),
          q, m, head.place, BigInt(head.offset))));
    },
    selection(handle) {
      const anchor = endpoint(handle, codes.END_ANCHOR);
      if (anchor.status !== codes.OK) return anchor;
      const head = endpoint(handle, codes.END_HEAD);
      if (head.status !== codes.OK) return head;
      return { status: codes.OK, value: { anchor: anchor.value, head: head.value } };
    },
    move: flag(api.bloodyrichtext_state_move),
    selectAll: flag(api.bloodyrichtext_state_select_all),
    run(handle, command, param = 0, data = new Uint8Array()) {
      return input(data, (p, n) => api.bloodyrichtext_state_run(handle, command, param, p, n));
    },
    coverage: flag(api.bloodyrichtext_state_coverage),
    begin: handle => api.bloodyrichtext_state_begin_composition(handle),
    update: (handle, data) => input(data, (p, n) => api.bloodyrichtext_state_update_composition(handle, p, n)),
    commit: flag(api.bloodyrichtext_state_commit_composition),
    cancel: flag(api.bloodyrichtext_state_cancel_composition),
    composing: flag(api.bloodyrichtext_state_composing),
    undo: flag(api.bloodyrichtext_state_undo),
    redo: flag(api.bloodyrichtext_state_redo),
    history(handle) {
      return scratch(8, out => {
        const status = api.bloodyrichtext_state_history(handle, out, out + 4);
        if (status !== codes.OK) return { status };
        return { status, value: { undo: Boolean(read32(out)), redo: Boolean(read32(out + 4)) } };
      });
    },
    closeGroup: handle => api.bloodyrichtext_state_close_history_group(handle),
    seed: (handle, data) => input(data, (p, n) => api.bloodyrichtext_state_seed_block_ids(handle, p, n)),
    save(handle) {
      return scratch(8, out => {
        const status = api.bloodyrichtext_state_save_length(handle, out);
        if (status !== codes.OK) return { status };
        const length = Number(read(out));
        return scratch(length, ptr => {
          const status = api.bloodyrichtext_state_save(handle, ptr, length, out);
          if (status !== codes.OK) return { status };
          return { status, data: bytes(ptr, Number(read(out))).slice() };
        });
      });
    },
    free: handle => api.bloodyrichtext_state_free(handle),
  };
}
