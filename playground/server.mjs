import c from './status.mjs';
import { originName } from './controls.mjs';

export const changeId = ({ epoch, revision }) => epoch + '.' + revision;
export const statusWord = new Map([
  [c.STATUS_CONFIRMED, 'CONFIRMED'], [c.STATUS_EDITED, 'EDITED'], [c.STATUS_PENDING, 'PENDING'],
  [c.STATUS_LOCAL_DRAFT, 'LOCAL DRAFT'], [c.STATUS_FAILED, 'FAILED'], [c.STATUS_CONFLICTED, 'CONFLICTED'],
]);
export const failureWord = new Map([
  [c.FAILURE_NONE, 'none'], [c.FAILURE_ERROR, 'error'],
  [c.FAILURE_TIMEOUT, 'timeout'], [c.FAILURE_INTERRUPTED, 'interrupted'],
]);
export const closeWarning = new Map([
  [c.WARNING_NONE, 'nothing to lose'], [c.WARNING_DRAFT_ONLY, 'a draft holds the edits'],
  [c.WARNING_UNSAVED, 'edits would be lost'],
]);

export function explanation({ status, attempt, failure }) {
  return {
    [c.STATUS_CONFIRMED]: 'Every committed edit is saved.',
    [c.STATUS_EDITED]: 'Edits are waiting to be saved.',
    [c.STATUS_PENDING]: `Save ${attempt} is in flight.`,
    [c.STATUS_LOCAL_DRAFT]: 'A local draft holds the edits. Server confirmation is missing.',
    [c.STATUS_FAILED]: `The last save failed (${failureWord.get(failure)}). Retry or keep typing.`,
    [c.STATUS_CONFLICTED]: 'The server has a newer version. Your edits are still here.',
  }[status];
}

export function dueSentence({ due, at }, now) {
  if (due) return 'due now';
  if (at === null) return 'not due';
  return 'due in ' + (Math.ceil(Number(at - BigInt(now)) / 100) / 10).toFixed(1) + ' s';
}

export function eventLine({ origin, base, revision, epoch, count }, now) {
  const folded = BigInt(count) > 1n ? ' ×' + count : '';
  return `${originName.get(origin)} · ${base} → ${revision} · epoch ${epoch}${folded} · ${now} ms`;
}

export function newerVersion(json) {
  const doc = JSON.parse(new TextDecoder().decode(json));
  const ids = new Set();
  function visit({ id, children = [] }) {
    ids.add(id);
    children.forEach(visit);
  }
  doc.blocks.forEach(visit);
  let n = 1;
  while (ids.has('server-' + n)) n++;
  doc.blocks.push({ id: 'server-' + n, kind: 'paragraph', content: [{ text: 'Edited elsewhere.' }] });
  return new TextEncoder().encode(JSON.stringify(doc));
}

export function recordLine(record) {
  if (!record) return 'nothing stored';
  const by = record.attempt ? ', by save ' + record.attempt : '';
  const state = record.remote ? 'server edit of state ' : 'state ';
  const token = record.token ? ', revision ' + record.token : '';
  return `${record.id ?? 'none'}, ${state}${changeId(record)}, ${record.data.length} bytes${by}${token}`;
}

export const account = 'demo';
export const draftKey = 'bloodyrichtext.draft';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ADR-102. The comparison and the write happen in one turn. An identical
// delivery gets the original receipt, even if the bytes sent again differ.
export function revisionStore() {
  let record, counter = 0n;
  function put(snapshot) {
    record = { ...snapshot, token: 'r' + ++counter };
    return record.token;
  }
  return {
    get record() { return record; },
    open(snapshot, seed) {
      // Leave a spare digit for the first increment of an imported counter.
      if (!record && /^r[1-9]\d{0,253}$/.test(seed)) counter = BigInt(seed.slice(1)) - 1n;
      return put(snapshot);
    },
    deliver(base, write) {
      if ((record?.token ?? null) === base) return put(write);
      if (!record || record.session !== write.session || record.key !== write.key) return null;
      if (BigInt(record.attempt) < BigInt(write.attempt)) return put(write);
      return record.attempt === write.attempt ? record.token : null;
    },
  };
}

// The clock runs callbacks in the same turn as the page's next read.
// Only the controller decides whether to start a write or accept a report.
export function simulatedHost(bridge, handle, clock, report, storage = () => sessionStorage) {
  const store = revisionStore();
  const session = Symbol();
  let draft, raw = null, offer, answer, timer, key, copies = 0;
  const status = () => bridge.saveStatus(handle).value;
  const id = () => bridge.documentId(handle).value;
  const snapshot = change => ({ ...change, id: id(), data: bridge.save(handle).data });

  function checkDraft(token) {
    if (raw !== null && !draft) offer = bridge.draftCheck(encoder.encode(raw), account, id(), token);
  }

  function refuseStorage() {
    report('Refused · Cannot access the draft in session storage.');
  }

  function drain(append, now) {
    for (let event; (event = bridge.takeChange(handle, now).value);) append(eventLine(event, now));
  }

  function start(data, fromServer, append) {
    clock.clear(answer);
    const change = bridge.change(handle).value;
    let seed;
    if (!store.record) {
      try {
        raw = storage().getItem(draftKey);
      } catch {
        refuseStorage();
      }
      // Only use a counter from a record the core validated for this scope.
      checkDraft(null);
      if (offer?.status === c.OK && offer.value !== c.VERDICT_FOREIGN) seed = JSON.parse(raw).base;
    }
    draft = undefined;
    if (!fromServer) store.open({ ...change, id: id(), data }, seed);
    const { token } = store.record;
    bridge.setDocumentId(handle, store.record.id);
    const now = clock.now();
    drain(append, now);
    const restarted = bridge.saveRestart(handle, true, token, now);
    if (restarted !== c.OK) report('state_save_restart()', restarted);
    checkDraft(token);
    return change.epoch;
  }

  function name(value) {
    const result = bridge.setDocumentId(handle, value);
    const length = encoder.encode(value ?? '').length;
    report(`state_set_document_id(${Number(value !== null)}, ${length} bytes)`, result);
    if (result === c.OK && draft && draft.id !== value) {
      bridge.discardDraft(handle);
      draft = undefined;
    }
    checkDraft(store.record.token);
    return result;
  }

  function discard() {
    if (offer?.value === c.VERDICT_FOREIGN) return;
    try {
      const local = storage();
      if (local.getItem(draftKey) !== raw) return report('Refused · The stored draft changed. Reload the page.');
      local.removeItem(draftKey);
    } catch {
      return refuseStorage();
    }
    raw = null;
    offer = draft = undefined;
    report('state_save_draft_discard()', bridge.discardDraft(handle));
  }

  function finish(write, outcome, token) {
    const { attempt } = write;
    const { status, value } = bridge.saveFinish(handle, attempt, outcome, token);
    const note = value ? '' : ' · stale report ignored';
    report(`state_save_finish(${attempt}, ${outcome})${note}`, status);
    // An earlier confirmation cannot delete a later draft, even in this epoch.
    if (value && outcome === c.OUTCOME_CONFIRMED && draft && BigInt(draft.revision) <= BigInt(write.revision)) discard();
  }

  function anotherDevice() {
    const { epoch, revision, data } = store.record;
    store.open({ epoch, revision, id: id(), remote: true, data: newerVersion(data) });
    checkDraft(store.record.token);
  }

  function begin(plan, delay) {
    const result = bridge.saveBegin(handle);
    report('state_save_begin()', result.status);
    if (result.status !== c.OK) return result.status;
    const write = { ...snapshot(result.value), session };
    key = write.key;
    const base = bridge.saveBase(handle).value;
    if (plan === 'conflicts') anotherDevice();
    answer = clock.set(() => {
      if (plan === 'fails') return finish(write, c.OUTCOME_ERROR);
      const token = store.deliver(base, write);
      if (token === null) return finish(write, c.OUTCOME_CONFLICTED);
      checkDraft(token);
      if (plan === 'times out') {
        finish(write, c.OUTCOME_TIMEOUT);
        clock.set(() => finish(write, c.OUTCOME_CONFIRMED, token), delay);
      } else finish(write, c.OUTCOME_CONFIRMED, token);
    }, delay);
    return result.status;
  }

  function interrupt() {
    const { attempt } = status();
    if (attempt === '0') return;
    clock.clear(answer);
    finish({ attempt }, c.OUTCOME_INTERRUPTED);
  }

  function storeDraft() {
    if (offer) return report('Refused · A draft is already in session storage.');
    const record = bridge.draft(handle, account);
    if (record.status !== c.OK) return report('state_draft()', record.status);
    const text = decoder.decode(record.data);
    try {
      const local = storage();
      if (local.getItem(draftKey) !== raw) return report('Refused · The stored draft changed. Reload the page.');
      local.setItem(draftKey, text);
    } catch {
      return refuseStorage();
    }
    raw = text;
    draft = snapshot(bridge.change(handle).value);
    report(`state_save_draft(${changeId(draft)})`, bridge.saveDraft(handle, draft).status);
  }

  function copy() {
    const write = snapshot(bridge.change(handle).value);
    // Leave room for the suffix even at the UTF-8 limit, without cutting a scalar.
    const prefix = Array.from(write.id ?? 'document');
    const reserved = new Set([write.id, store.record.id]);
    do {
      const suffix = '-copy-' + ++copies;
      while (encoder.encode(prefix.join('')).length + suffix.length > 256) prefix.pop();
      write.id = prefix.join('') + suffix;
    } while (reserved.has(write.id));
    clock.clear(answer);
    const token = store.open(write);
    report(`state_save_copy(${changeId(write)})`, bridge.saveCopy(handle, write, token).status);
    if (draft) discard();
    name(write.id);
  }

  function restore(asCopy) {
    if (offer?.status !== c.OK || offer.value === c.VERDICT_FOREIGN) return;
    const result = bridge.restoreDraft(handle, encoder.encode(raw), clock.now());
    report('state_draft_restore()', result);
    if (result !== c.OK) return;
    clock.clear(answer);
    offer = undefined;
    draft = snapshot(bridge.change(handle).value);
    const { data, epoch } = draft;
    if (asCopy) copy();
    return { data, epoch };
  }

  return {
    status, id, name, begin, interrupt, storeDraft, copy, anotherDevice, discard, restore, replaced: start,
    get server() { return store.record; },
    keep(delay) {
      const result = bridge.saveRebase(handle, store.record.token);
      report('state_save_rebase()', result.status);
      if (result.value) begin('succeeds', delay);
    },
    suspend(leaving) {
      if (status().warning === c.WARNING_UNSAVED) storeDraft();
      if (leaving) interrupt();
    },
    timing(quiet, max) {
      report(`state_save_timing(${quiet}, ${max})`, bridge.saveTiming(handle, quiet, max));
    },
    read(append, autosave) {
      const now = clock.now();
      drain(append, now);
      const state = status();
      const due = bridge.saveDue(handle, now).value;
      clock.clear(timer);
      if (due.at !== null) {
        timer = clock.set(() => {
          if (bridge.saveDue(handle, clock.now()).value.due) autosave();
        }, Math.max(0, Number(due.at - BigInt(now))));
      }
      return { ...state, due: dueSentence(due, now), change: bridge.change(handle).value, id: id(),
        base: bridge.saveBase(handle).value, key: state.attempt === '0' ? null : key, server: store.record, draft, offer };
    },
  };
}
