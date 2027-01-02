import codes from './status.mjs';
import { statusName } from './bridge.mjs';
import { describeLosses } from './interchange.mjs';
import { cut } from './offsets.mjs';
import { PREVIEW_LIMIT, preview, renderJSON } from './render.mjs';

const $ = id => document.getElementById(id);

// Display source as text. Spacing and highlighting are only for the preview.
function renderHTML(field, html) {
  field.textContent = cut(html, PREVIEW_LIMIT).replace(/<\/(p|h[1-6]|blockquote|ul|ol|pre)>(?=<[a-z])/g, '$&\n');
  if (!CSS.highlights) return;
  CSS.highlights.delete('keys');
  if (field.textContent.length > 65536) return;
  const tags = new Highlight();
  for (const match of field.textContent.matchAll(/<\/?[a-z][^>]*>/gi)) {
    const range = new Range();
    range.setStart(field.firstChild, match.index);
    range.setEnd(field.firstChild, match.index + match[0].length);
    tags.add(range);
  }
  CSS.highlights.set('keys', tags);
}

export function output(exportHTML, run) {
  const toggle = $('toggle-output'), field = $('output'), copy = $('copy-output');
  const format = $('output-format'), note = $('output-note'), status = $('output-status');
  let json, html, result;
  function readHTML() {
    if (!result) {
      result = exportHTML();
      if (result.status === codes.OK) html = new TextDecoder().decode(result.data);
    }
    return result.status === codes.OK;
  }
  function render() {
    status.textContent = note.textContent = '';
    copy.disabled = false;
    if (field.hidden) return;
    const messages = [];
    if (format.value === 'json') {
      const { text, complete } = preview(json);
      renderJSON(field, text);
      if (!complete) messages.push('Preview shortened. Copy includes the full document.');
    } else if (readHTML()) {
      renderHTML(field, html);
      messages.push(describeLosses(result.losses));
      if (html.length > PREVIEW_LIMIT) messages.push('Preview shortened. Copy and export include the full document.');
    } else {
      field.textContent = '';
      copy.disabled = true;
      messages.push(statusName(result.status));
    }
    note.textContent = messages.filter(Boolean).join(' ');
  }
  toggle.onclick = () => run(() => {
    field.hidden = format.hidden = copy.hidden = !field.hidden;
    toggle.ariaExpanded = String(!field.hidden);
    render();
  });
  format.onchange = () => run(() => {
    field.scrollTop = 0;
    render();
  });
  copy.onclick = async () => {
    const current = () => format.value === 'json' ? json : html;
    const source = current();
    try {
      await navigator.clipboard.writeText(source);
      if (source === current()) status.textContent = 'Copied';
    } catch {
      if (source === current()) status.textContent = 'Clipboard access blocked.';
    }
  };
  $('download-html').onclick = () => run(() => {
    if (!readHTML()) {
      status.textContent = statusName(result.status);
      return;
    }
    const file = new Blob(['<!doctype html>\n<meta charset="utf-8">\n<title>Document</title>\n', html],
      { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'document.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    status.textContent = describeLosses(result.losses);
  });
  return text => {
    if (json === text) return;
    json = text;
    html = result = undefined;
    render();
  };
}
