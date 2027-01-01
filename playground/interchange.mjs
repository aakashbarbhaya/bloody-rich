import c from './status.mjs';

// ABI 7, in the order of the core's LOSSES. Give irregular plurals explicitly.
export const lossKinds = [
  ['script', 'Skipped', 'script or style', 'scripts or styles'],
  ['embed', 'Skipped', 'embedded object'],
  ['element', 'Flattened', 'unsupported element'],
  ['table', 'Flattened', 'table'],
  ['unsafe_url', 'Removed', 'unsafe link'],
  ['unknown_mark', 'Removed', 'unrecognized mark'],
  ['unknown_node', 'Flattened', 'unrecognized inline node'],
  ['unknown_block', 'Flattened', 'unrecognized block'],
  ['disabled_mark', 'Removed', 'disabled mark'],
  ['disabled_link', 'Removed', 'disabled link'],
  ['disabled_block', 'Flattened', 'disabled block'],
  ['disabled_extension', 'Skipped', 'disabled extension'],
  ['code_target', 'Flattened', 'block for code', 'blocks for code'],
];

export function describeLosses(losses) {
  return lossKinds.flatMap(([name, verb, noun, plural = noun + 's']) => {
    const n = losses?.[name];
    if (!n) return [];
    return [`${verb} ${n} ${n === 1 ? noun : plural}.`];
  }).join(' ');
}

export const flavourName = new Map([
  [c.FLAVOUR_FRAGMENT, 'editor fragment'], [c.FLAVOUR_HTML, 'HTML'], [c.FLAVOUR_TEXT, 'plain text'],
]);

// Calls gets only metadata. Do not pass strings from clipboard data to the log.
export function exchangeLog(name, { mask, flavour, clip, losses, htmlLosses }, parts = clip) {
  const fields = [];
  if (mask !== undefined) fields.push('mask=' + mask);
  if (flavour !== undefined) fields.push('flavour=' + flavourName.get(flavour));
  for (const key of ['fragment', 'html', 'text']) {
    if (parts?.[key] != null) fields.push(key + '=' + parts[key].length + ' bytes');
  }
  for (const [key] of lossKinds) {
    if (losses?.[key]) fields.push(key + '=' + losses[key]);
    if (htmlLosses?.[key]) fields.push('html.' + key + '=' + htmlLosses[key]);
  }
  return `state_${name}(${fields.join(', ')})`;
}
