import codes, { names } from './status.mjs';
import { lossKinds } from './interchange.mjs';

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
    if (!size) return call(0);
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
    if (!data?.length) return call(0, 0);
    return scratch(data.length, ptr => {
      bytes(ptr, data.length).set(data);
      return call(ptr, data.length);
    });
  }

  const version = scratch(4, ptr => {
    if (api.bloodyrichtext_abi_version(ptr) !== codes.OK || view().getUint32(ptr, true) !== 7) {
      throw new Error('Unsupported bridge ABI');
    }
    return view().getUint32(ptr, true);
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

  // Read scalar outputs only on success. Keep change IDs and attempts exact
  // even when they would no longer fit in a JavaScript number.
  const decimal = ptr => String(read(ptr));
  const idDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
  function outputs(size, call, unpack) {
    return scratch(size, out => {
      const status = call(out);
      return status === codes.OK ? { status, value: unpack(out) } : { status };
    });
  }

  function optional(value, use) {
    return input(encoder.encode(value ?? ''), (p, n) => use(Number(value !== null), p, n));
  }

  function readName(call, handle) {
    return outputs(272, p => call(handle, p + 16, 256, p, p + 8),
      p => read32(p + 8) ? idDecoder.decode(bytes(p + 16, Number(read(p)))) : null);
  }

  function readSized(out, copy, ...args) {
    const length = Number(read(out));
    return scratch(length, ptr => {
      const status = copy(...args, ptr, length, out);
      if (status !== codes.OK) return { status };
      return { status, data: bytes(ptr, Number(read(out))).slice() };
    });
  }

  function readBytes(measure, copy, ...args) {
    return scratch(8, out => {
      const status = measure(...args, out);
      return status === codes.OK ? readSized(out, copy, ...args) : { status };
    });
  }

  const size = codes.LOSS_RECORD_BYTES;
  function losses(ptr) {
    const result = {};
    for (const [i, [name]] of lossKinds.entries()) {
      const count = read32(ptr + i * 4);
      if (count) result[name] = count;
    }
    return result;
  }

  function capture(handle, cut) {
    return scratch(32 + 2 * size, out => {
      const lengths = [out, out + 8, out + 16];
      const status = cut ? api.bloodyrichtext_state_cut(handle, ...lengths)
        : api.bloodyrichtext_state_copy(handle, out + 24, ...lengths);
      if (status !== codes.OK) return { status };
      let trapped = false;
      try {
        if (!cut && !read32(out + 24)) return { status, clip: null };
        const clip = {};
        for (const [i, name] of ['fragment', 'html', 'text'].entries()) {
          const flavour = codes['FLAVOUR_' + name.toUpperCase()];
          const part = readSized(lengths[i], api.bloodyrichtext_state_clip, handle, flavour);
          if (part.status !== codes.OK) return part;
          clip[name] = part.data;
        }
        const a = out + 32, b = a + size;
        const reports = api.bloodyrichtext_state_clip_losses(handle, a, size, b, size);
        if (reports !== codes.OK) return { status: reports };
        return { status, clip, losses: losses(a), htmlLosses: losses(b) };
      } catch (error) {
        trapped = error instanceof WebAssembly.RuntimeError;
        throw error;
      } finally {
        // After a trap the entire instance, including its slot, is abandoned (ADR-022).
        if (!trapped) api.bloodyrichtext_state_clip_discard(handle);
      }
    });
  }

  function paste(handle, { fragment = null, html = null, text = null }) {
    const mask = (fragment !== null ? codes.FLAVOUR_FRAGMENT : 0) |
      (html !== null ? codes.FLAVOUR_HTML : 0) | (text !== null ? codes.FLAVOUR_TEXT : 0);
    return scratch(4 + size, out => {
      const status = input(fragment, (...a) => input(html, (...b) => input(text, (...c) =>
        api.bloodyrichtext_state_paste(handle, mask, ...a, ...b, ...c, out, out + 4, size))));
      return status === codes.OK ? { status, mask, flavour: read32(out), losses: losses(out + 4) } : { status, mask };
    });
  }

  function importHTML(handle, html) {
    return scratch(size, out => {
      const status = input(html, (p, n) => api.bloodyrichtext_state_import_html(handle, p, n, out, size));
      return status === codes.OK ? { status, losses: losses(out) } : { status };
    });
  }

  function exportDocument(handle, flavour) {
    return scratch(size, out => {
      const result = readBytes(api.bloodyrichtext_state_export_length,
        (...args) => api.bloodyrichtext_state_export(...args, out, size), handle, flavour);
      if (result.status === codes.OK) result.losses = losses(out);
      return result;
    });
  }

  function withRevision(call, token, ...args) {
    return input(encoder.encode(token), (p, n) => flag(call)(...args, p, n));
  }

  function endpoint(handle, end) {
    return scratch(88, out => {
      const status = api.bloodyrichtext_state_selection(handle, end, out + 24, 64, out, out + 8, out + 16);
      if (status !== codes.OK) return { status };
      const id = decoder.decode(bytes(out + 24, Number(read(out))));
      return { status, value: { id, place: read32(out + 8), offset: Number(read(out + 16)) } };
    });
  }

  function changeDocument(call, handle, data) {
    return scratch(16, out => input(data, (ptr, length) => {
      const status = call(handle, ptr, length, out, out + 8);
      if (statusName(status).startsWith('DECODE_')) return { status, offset: Number(read(out)) };
      if (status !== codes.OK || call === api.bloodyrichtext_state_replace) return { status };
      return { status, changed: Boolean(read32(out + 8)) };
    }));
  }

  return {
    version,
    copy: handle => capture(handle, false),
    cut: handle => capture(handle, true),
    paste, importHTML, exportDocument,
    create: () => scratch(8, out => {
      const status = api.bloodyrichtext_state_create(out);
      return status === codes.OK ? { status, handle: read(out) } : { status };
    }),
    replace: (handle, data) => changeDocument(api.bloodyrichtext_state_replace, handle, data),
    hostUpdate: (handle, data) => changeDocument(api.bloodyrichtext_state_update, handle, data),
    revision: handle => scratch(16, out => {
      const status = api.bloodyrichtext_state_revision(handle, out, out + 8);
      if (status !== codes.OK) return { status };
      return { status, value: { revision: read(out), origin: read32(out + 8) } };
    }),
    setDocumentId: (handle, id) => optional(id, (...args) => api.bloodyrichtext_state_set_document_id(handle, ...args)),
    documentId: handle => readName(api.bloodyrichtext_state_document_id, handle),
    change: handle => outputs(24,
      p => api.bloodyrichtext_state_change(handle, p, p + 8, p + 16),
      p => ({ epoch: decimal(p), revision: decimal(p + 8), queued: Number(read(p + 16)) })),
    takeChange: (handle, now) => outputs(40,
      p => api.bloodyrichtext_state_take_change(handle, BigInt(now), p, p + 8, p + 16, p + 24, p + 4, p + 32),
      p => read32(p) ? {
        epoch: decimal(p + 8), revision: decimal(p + 16), base: decimal(p + 24),
        origin: read32(p + 4), count: decimal(p + 32),
      } : null),
    saveStatus: handle => outputs(24,
      p => api.bloodyrichtext_state_save_status(handle, p, p + 4, p + 8, p + 16),
      p => ({ status: read32(p), failure: read32(p + 4), warning: read32(p + 8), attempt: decimal(p + 16) })),
    saveDue: (handle, now) => outputs(16,
      p => api.bloodyrichtext_state_save_due(handle, BigInt(now), p, p + 4, p + 8),
      p => ({ due: Boolean(read32(p)), at: read32(p + 4) ? read(p + 8) : null })),
    saveTiming: (handle, quiet, max) => api.bloodyrichtext_state_save_timing(handle,
      Number(quiet !== null), BigInt(quiet ?? 0), Number(max !== null), BigInt(max ?? 0)),
    saveRestart: (handle, saved, base, now) => optional(base, (...args) =>
      api.bloodyrichtext_state_save_restart(handle, Number(saved), ...args, BigInt(now))),
    saveBase: handle => readName(api.bloodyrichtext_state_save_base, handle),
    saveBegin: handle => outputs(32,
      p => api.bloodyrichtext_state_save_begin(handle, p, p + 8, p + 16, p + 24),
      p => ({ attempt: decimal(p), key: decimal(p + 8), epoch: decimal(p + 16), revision: decimal(p + 24) })),
    saveFinish: (handle, attempt, outcome, token = '') =>
      withRevision(api.bloodyrichtext_state_save_finish, token, handle, BigInt(attempt), outcome),
    saveDraft: (handle, { epoch, revision }) => flag(api.bloodyrichtext_state_save_draft)(handle, BigInt(epoch), BigInt(revision)),
    saveCopy: (handle, { epoch, revision }, token) =>
      withRevision(api.bloodyrichtext_state_save_copy, token, handle, BigInt(epoch), BigInt(revision)),
    saveRebase: (handle, token) => withRevision(api.bloodyrichtext_state_save_rebase, token, handle),
    discardDraft: handle => api.bloodyrichtext_state_save_draft_discard(handle),
    draft: (handle, account) => optional(account, (...args) =>
      readBytes(api.bloodyrichtext_state_draft_length, api.bloodyrichtext_state_draft, handle, ...args)),
    draftCheck: (data, account, id, token) => input(data, (p, n) => optional(account, (...a) =>
      optional(id, (...d) => optional(token, (...r) => flag(api.bloodyrichtext_draft_check)(p, n, ...a, ...d, ...r))))),
    restoreDraft: (handle, data, now) => input(data, (p, n) =>
      api.bloodyrichtext_state_draft_restore(handle, p, n, BigInt(now))),
    setReadOnly: (handle, value) => api.bloodyrichtext_state_set_read_only(handle, Number(value)),
    readOnly: flag(api.bloodyrichtext_state_read_only),
    setPolicy: (handle, disabled, hidden) => api.bloodyrichtext_state_set_policy(handle, disabled, hidden),
    policy: handle => scratch(8, out => {
      const status = api.bloodyrichtext_state_policy(handle, out, out + 4);
      if (status !== codes.OK) return { status };
      return { status, value: { disabled: read32(out), hidden: read32(out + 4) } };
    }),
    link: handle => scratch(32, out => {
      const status = api.bloodyrichtext_state_link(handle, out, out + 8, out + 16, out + 4, out + 24);
      if (status !== codes.OK) return { status };
      if (!read32(out)) return { status, value: null };
      const value = { start: Number(read(out + 8)), end: Number(read(out + 16)), destination: null };
      if (!read32(out + 4)) return { status, value };
      const length = Number(read(out + 24));
      return scratch(length, ptr => {
        const status = api.bloodyrichtext_state_link_destination(handle, ptr, length, out);
        if (status !== codes.OK) return { status };
        value.destination = decoder.decode(bytes(ptr, Number(read(out))));
        return { status, value };
      });
    }),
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
    save: handle => readBytes(api.bloodyrichtext_state_save_length, api.bloodyrichtext_state_save, handle),
    free: handle => api.bloodyrichtext_state_free(handle),
  };
}
