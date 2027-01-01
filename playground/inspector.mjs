import c from './status.mjs';
import { statusName } from './bridge.mjs';
import { features, masks, switches, originName } from './controls.mjs';
import { describe } from './selection.mjs';
import { count, preview, renderJSON } from './render.mjs';

const $ = id => document.getElementById(id);
const coverageName = new Map([
  [c.COVERAGE_ACTIVE, 'all'], [c.COVERAGE_MIXED, 'mixed'], [c.COVERAGE_INACTIVE, 'none'],
]);

function stateRows({ range, block, coverage, link, revision, origin, change, documentId, history, composing, policy }) {
  const target = link && (link.destination === null ? 'unsafe' : 'safe to open');
  return [
    ['Anchor', range ? describe(range.anchor) : 'none'],
    ['Head', range ? describe(range.head) : 'none'],
    ['Block', block.type],
    ...Array.from(coverage, ([mark, value]) => [features.get(mark), coverageName.get(value)]),
    ['Link', link ? `[${link.start}, ${link.end}) · ${target}` : 'none'],
    ['Revision', revision], ['Origin', originName.get(origin)],
    ['Change ID', change], ['Document ID', documentId],
    ['Undo', history.undo], ['Redo', history.redo], ['Composing', composing],
    ['Disabled', policy.disabled], ['Hidden', policy.hidden],
  ];
}

function policyTable(change) {
  const rows = [];
  const body = $('policy').querySelector('tbody');
  for (const [name, label] of features) {
    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    row.append(heading);
    function checkbox(column) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('aria-label', label + ' ' + column);
      row.insertCell().append(box);
      return box;
    }
    rows.push({ name, enabled: checkbox('Enabled'), shown: checkbox('Shown') });
  }
  body.onchange = () => change(masks(rows.map(({ name, enabled, shown }) =>
    ({ name, enabled: enabled.checked, shown: shown.checked }))));
  return policy => switches(policy).forEach(({ enabled, shown }, i) => {
    rows[i].enabled.checked = enabled;
    rows[i].shown.checked = shown;
  });
}

export function inspector(changePolicy, showExport) {
  const tabs = Array.from(document.querySelectorAll('[role=tab]'));
  const policy = policyTable(changePolicy);
  let active = 'saved', state, saved, json, sequence = 0;
  const entries = [];

  function render() {
    if (active === 'saved' && !json) {
      json = preview(saved);
      renderJSON($('json'), json.text);
      $('json-notice').textContent = json.complete ? ''
        : `Preview cut after ${count(new TextEncoder().encode(json.text).length)} bytes. Copy JSON copies the complete saved document.`;
    }
    if (active === 'state') {
      const list = $('state').querySelector('dl');
      list.replaceChildren();
      for (const [label, value] of stateRows(state)) {
        const name = document.createElement('dt'), field = document.createElement('dd');
        name.textContent = label;
        field.textContent = String(value);
        list.append(name, field);
      }
    }
    if (active === 'calls' && $('log').firstElementChild?.value !== entries[0]?.number) {
      $('log').replaceChildren(...entries.map(({ number, text, status }) => {
        const item = document.createElement('li');
        item.value = number;
        const refused = status !== c.OK;
        item.classList.toggle('error', refused);
        item.textContent = (refused ? 'Refused · ' : '') + text + ' → ' + statusName(status) + ' (' + status + ')';
        return item;
      }));
    }
    if (active === 'policy') policy(state.policy);
  }

  function show(id, explicit = false) {
    active = id;
    for (const tab of tabs) {
      const selected = tab.getAttribute('aria-controls') === id;
      tab.ariaSelected = String(selected);
      tab.tabIndex = selected ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    render();
    if (active === 'loader') showExport(explicit);
  }
  for (const [index, tab] of tabs.entries()) {
    tab.onclick = () => show(tab.getAttribute('aria-controls'), true);
    const next = new Map([['Home', 0], ['End', tabs.length - 1],
      ['ArrowLeft', (index + tabs.length - 1) % tabs.length], ['ArrowRight', (index + 1) % tabs.length]]);
    tab.onkeydown = event => {
      if (!next.has(event.key)) return;
      event.preventDefault();
      const target = tabs[next.get(event.key)];
      target.focus();
      target.click();
    };
  }
  function clear() {
    entries.length = 0;
    $('log').replaceChildren();
  }
  $('clear').onclick = clear;
  return {
    show, clear,
    record(text, status) {
      entries.unshift({ number: ++sequence, text, status });
      if (entries.length > 100) entries.pop();
      if (active === 'calls') render();
    },
    document(text) {
      const changed = text !== saved;
      saved = text;
      json = undefined;
      return changed;
    },
    complete: () => json.complete,
    update(snapshot) {
      state = snapshot;
      render();
    },
  };
}
