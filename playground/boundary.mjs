// Turns the two ends of a browser selection into one range of text in one paragraph.
//
// An end is { block, index } inside a paragraph's text, or { gap } outside every paragraph,
// where gap i lies just before paragraph i and the last gap follows the last paragraph.
// `lengths` holds the text length of each paragraph. Returns null if no paragraph is reached.
export function resolveRange(start, end, lengths) {
  // The end is exclusive. At the start of a later paragraph it takes in none of its text.
  if (end.index === 0 && end.block !== start.block) end = { gap: end.block };

  const from = start.gap === undefined ? start : { block: start.gap, index: 0 };
  const to = end.gap === undefined ? end : { block: end.gap - 1, index: lengths[end.gap - 1] };
  if (to.block < from.block) return null;
  if (to.block > from.block) return { error: 'Select text within one paragraph. Edits can’t cross blocks.' };
  return { block: from.block, start: from.index, end: to.index };
}
