const encoder = new TextEncoder();
const isHigh = code => (code & 0xfc00) === 0xd800;
const isLow = code => (code & 0xfc00) === 0xdc00;

// A DOM position between surrogate halves has no UTF-8 counterpart.
export function toByte(text, index) {
  if (!Number.isInteger(index) || index < 0 || index > text.length) return null;
  if (index && text.codePointAt(index - 1) > 0xffff) return null;
  return encoder.encode(text.slice(0, index)).length;
}

// Size errors can point inside a scalar. Select the whole offending scalar.
export function toIndex(text, offset) {
  if (!Number.isInteger(offset) || offset < 0) return null;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const pair = isHigh(code) && isLow(text.charCodeAt(index + 1));
    offset -= code <= 0x7f ? 1 : code <= 0x7ff ? 2 : pair ? 4 : 3;
    if (offset < 0) return index;
    if (pair) index++;
  }
  return offset === 0 ? text.length : null;
}

// The start of the text, at most `limit` UTF-16 units long and never half a surrogate pair.
export function cut(text, limit) {
  if (text.length <= limit) return text;
  return text.slice(0, isHigh(text.charCodeAt(limit - 1)) ? limit - 1 : limit);
}
