import c from './status.mjs';
import { statusName } from './bridge.mjs';
import { account, simulatedHost, changeId, statusWord, explanation, failureWord, closeWarning, recordLine } from './server.mjs';

const $ = id => document.getElementById(id);
const refusal = status => status === c.OK ? '' : `Refused · ${statusName(status)} (${status})`;
const events = $('events');
let sequence = 0;

function append(line) {
  const entry = document.createElement('li');
  entry.textContent = line;
  events.prepend(entry);
  return entry;
}

function logChange(line) {
  $('save-error').textContent = '';
  append(++sequence + '. ' + line);
  // Separators do not count against the 100 committed changes.
  const older = events.querySelectorAll('li:not(.replacement)');
  older[100]?.remove();
}

function show(id, text) {
  const field = $(id);
  if (field.textContent !== text) field.textContent = text;
}

function milliseconds(field) {
  if (!field.validity.valid) field.value = field.defaultValue;
  return field.value === '' ? null : field.valueAsNumber;
}

export function savePanel(run, toolbar, report, replace, restored, announce) {
  let host;
  show('account', account);

  function recovery(offer) {
    const panel = $('recovery');
    const opening = panel.hidden;
    panel.hidden = !offer;
    $('store-draft').disabled = Boolean(offer);
    if (!offer) return;
    const message = {
      [c.VERDICT_CURRENT]: 'A draft of this document from before the reload.',
      [c.VERDICT_STALE]: 'A draft of this document. The server has a newer version.',
      [c.VERDICT_FOREIGN]: 'A draft of another document or account. Left alone.',
    }[offer.value] ?? 'Refused · ' + statusName(offer.status);
    show('found', message);
    const foreign = offer.value === c.VERDICT_FOREIGN;
    $('restore').hidden = $('draft-copy').hidden = foreign || offer.status !== c.OK;
    $('discard').hidden = foreign;
    if (opening) announce('Save tab · ' + message);
  }

  const timers = new Set();
  const act = action => () => run(() => {
    $('save-error').textContent = '';
    action();
    toolbar();
  });
  const clock = {
    now: () => Math.floor(performance.now()),
    set(action, delay) {
      const timer = setTimeout(act(() => {
        timers.delete(timer);
        action();
      }), delay);
      timers.add(timer);
      return timer;
    },
    clear(timer) {
      clearTimeout(timer);
      timers.delete(timer);
    },
  };

  function name(id) {
    const result = host.name(id);
    $('id-error').textContent = refusal(result);
    $('document-id').setAttribute('aria-invalid', String(result !== c.OK));
    readName();
  }
  function readName() {
    $('document-id').value = host.id() ?? '';
  }
  function begin() {
    $('save-error').textContent = refusal(host.begin($('plan').value, milliseconds($('delay'))));
  }
  function timing() {
    if ($('autosave').checked) host.timing(milliseconds($('quiet')), milliseconds($('max')));
    else host.timing(null, null);
  }

  $('set-id').onclick = act(() => name($('document-id').value));
  $('clear-id').onclick = act(() => name(null));
  $('save-now').onclick = act(begin);
  $('interrupt').onclick = act(() => host.interrupt());
  $('store-draft').onclick = act(() => host.storeDraft());
  $('another').onclick = act(() => host.anotherDevice());
  $('keep').onclick = act(() => host.keep(milliseconds($('delay'))));
  $('discard').onclick = act(() => host.discard());
  for (const id of ['restore', 'draft-copy']) $(id).onclick = act(() => {
    const opened = host.restore(id === 'draft-copy');
    if (opened) {
      recordReplacement(opened.epoch);
      restored(opened.data);
    }
  });
  $('save-copy').onclick = act(() => {
    host.copy();
    reset();
  });
  $('reload').onclick = act(() => replace(host.server.data));
  for (const id of ['autosave', 'quiet', 'max']) $(id).onchange = act(timing);
  $('clear-events').onclick = () => events.replaceChildren();

  window.addEventListener('beforeunload', event => run(() => {
    if (host.status().warning === c.WARNING_NONE) return;
    event.preventDefault();
    event.returnValue = true;
  }));
  window.addEventListener('pagehide', act(() => host.suspend(true)));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) act(() => host.suspend(false))();
  });

  function reset() {
    $('id-error').textContent = $('save-error').textContent = '';
    $('document-id').removeAttribute('aria-invalid');
    readName();
  }

  function recordReplacement(epoch) {
    reset();
    events.querySelectorAll('.replacement')[99]?.remove();
    append(`— document replaced, epoch ${epoch} —`).className = 'replacement';
  }

  return {
    bind(bridge, handle) {
      for (const timer of timers) clock.clear(timer);
      host = simulatedHost(bridge, handle, clock, report);
      if ($('autosave').checked) timing();
      reset();
    },
    replaced(data, fromServer) {
      recordReplacement(host.replaced(data, fromServer, logChange));
    },
    update() {
      const facts = host.read(logChange, begin);
      const { status, failure, warning, due, change, id, server, draft } = facts;
      show('save-status', statusWord.get(status));
      show('save-meaning', explanation(facts));
      show('failure', failureWord.get(failure));
      show('warning', closeWarning.get(warning));
      show('due', due);
      show('change-id', changeId(change));
      show('queued', String(change.queued));
      show('save-now', status === c.STATUS_FAILED ? 'Retry' : 'Save now');
      $('interrupt').disabled = status !== c.STATUS_PENDING;
      recovery(facts.offer);
      $('conflict').hidden = status !== c.STATUS_CONFLICTED;
      show('base', facts.base ?? 'none');
      $('retry-key').hidden = $('retry-key').previousElementSibling.hidden = facts.key === null;
      show('retry-key', facts.key ?? '');
      show('server', recordLine(server));
      show('draft', facts.offer ? 'see stored draft above' : recordLine(draft));
      return { change: changeId(change), documentId: id ?? 'none' };
    },
  };
}
