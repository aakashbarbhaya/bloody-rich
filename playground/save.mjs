import c from './status.mjs';
import { statusName } from './bridge.mjs';
import { simulatedHost, changeId, statusWord, explanation, failureWord, closeWarning, recordLine } from './server.mjs';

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

export function savePanel(run, toolbar, report, replace) {
  let host;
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
  $('save-copy').onclick = act(() => {
    host.copy();
    reset();
  });
  $('reload').onclick = act(() => {
    const { data, id } = host.server;
    if (replace(data)) name(id);
  });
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

  return {
    bind(bridge, handle) {
      for (const timer of timers) clock.clear(timer);
      host = simulatedHost(bridge, handle, clock, report);
      if ($('autosave').checked) timing();
      reset();
    },
    replaced(data) {
      const epoch = host.replaced(data);
      reset();
      events.querySelectorAll('.replacement')[99]?.remove();
      append(`— document replaced, epoch ${epoch} —`).className = 'replacement';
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
      $('reload').disabled = !server;
      show('server', recordLine(server));
      show('draft', recordLine(draft));
      return { change: changeId(change), documentId: id ?? 'none' };
    },
  };
}
