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
  return `${record.id ?? 'none'}, ${state}${changeId(record)}, ${record.data.length} bytes${by}`;
}

const outcomes = new Map([
  ['succeeds', c.OUTCOME_CONFIRMED], ['fails', c.OUTCOME_ERROR],
  ['times out', c.OUTCOME_TIMEOUT], ['conflicts', c.OUTCOME_CONFLICTED],
]);

// The clock runs callbacks in the same turn as the page's next read.
// Only the controller decides whether to start a write or accept a report.
export function simulatedHost(bridge, handle, clock, report) {
  let server, draft, original, answer, timer, copies = 0;
  const status = () => bridge.saveStatus(handle).value;
  const id = () => bridge.documentId(handle).value;
  const snapshot = change => ({ ...change, id: id(), data: bridge.save(handle).data });

  function name(value) {
    const result = bridge.setDocumentId(handle, value);
    const length = new TextEncoder().encode(value ?? '').length;
    report(`state_set_document_id(${Number(value !== null)}, ${length} bytes)`, result);
    return result;
  }

  function finish(attempt, outcome) {
    const { status, value } = bridge.saveFinish(handle, attempt, outcome);
    const note = value ? '' : ' · stale report ignored';
    report(`state_save_finish(${attempt}, ${outcome})${note}`, status);
  }

  function begin(plan, delay) {
    const result = bridge.saveBegin(handle);
    report('state_save_begin()', result.status);
    if (result.status !== c.OK) return result.status;
    const write = snapshot(result.value);
    const outcome = outcomes.get(plan);
    if (outcome === c.OUTCOME_CONFLICTED) {
      const base = server ?? { ...original, id: write.id };
      server = { ...base, attempt: undefined, remote: true, data: newerVersion(base.data) };
    }
    answer = clock.set(() => {
      if (outcome === c.OUTCOME_CONFIRMED || outcome === c.OUTCOME_TIMEOUT) server = write;
      finish(write.attempt, outcome);
      // A late confirmation is independent of the next write and its interrupt.
      if (outcome === c.OUTCOME_TIMEOUT) clock.set(() => finish(write.attempt, c.OUTCOME_CONFIRMED), delay);
    }, delay);
    return result.status;
  }

  function interrupt() {
    const { attempt } = status();
    if (attempt === '0') return;
    clock.clear(answer);
    finish(attempt, c.OUTCOME_INTERRUPTED);
  }

  function storeDraft() {
    draft = snapshot(bridge.change(handle).value);
    report(`state_save_draft(${changeId(draft)})`, bridge.saveDraft(handle, draft).status);
  }

  function copy() {
    const write = snapshot(bridge.change(handle).value);
    // Leave room for the suffix even at the UTF-8 limit, without cutting a scalar.
    const prefix = Array.from(write.id ?? 'document');
    const encoder = new TextEncoder();
    const reserved = new Set([write.id, server?.id]);
    do {
      const suffix = '-copy-' + ++copies;
      while (encoder.encode(prefix.join('')).length + suffix.length > 256) prefix.pop();
      write.id = prefix.join('') + suffix;
    } while (reserved.has(write.id));
    clock.clear(answer);
    server = write;
    name(write.id);
    report(`state_save_copy(${changeId(write)})`, bridge.saveCopy(handle, write).status);
  }

  return {
    status, id, name, begin, interrupt, storeDraft, copy,
    get server() { return server; },
    replaced(data) {
      clock.clear(answer);
      original = { ...bridge.change(handle).value, data };
      return original.epoch;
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
      for (let event; (event = bridge.takeChange(handle, now).value);) append(eventLine(event, now));
      const state = status();
      const due = bridge.saveDue(handle, now).value;
      clock.clear(timer);
      if (due.at !== null) {
        timer = clock.set(() => {
          if (bridge.saveDue(handle, clock.now()).value.due) autosave();
        }, Math.max(0, Number(due.at - BigInt(now))));
      }
      return { ...state, due: dueSentence(due, now), change: bridge.change(handle).value, id: id(), server, draft };
    },
  };
}
