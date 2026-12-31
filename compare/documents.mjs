import assert from 'node:assert/strict';

const latin = 'garden river hill lantern apple sunrise valley window oak coast village path garden bird lake sky boat leaves spring flowers blue fresh near between green beside over morning forest rain'.split(' ');
const mixed = [...latin.slice(0, 8), ...'बगीचा नदी फूल كتاب نهر طريق 河流 花园 清晨 สวน แม่น้ำ ดอกไม้ 👨‍👩‍👧‍👦 👩🏽‍🚀 🏳️‍🌈'.split(' ')];
export const href = 'https://example.org/garden';
export const sentence = 'The garden team will map the trails before the next meeting.';
export const burst = 'spring rain '.repeat(17).slice(0, 200);
assert.equal(sentence.length, 60);

export const run = (text, mark) => mark ? { text, mark } : { text };
export const paragraph = text => ({ type: 'paragraph', runs: text ? [run(text)] : [] });
export const textOf = block => block.runs.map(r => r.text).join('');

function generate(name, words, count) {
  let seed = 12345;
  const dictionary = name === 'multilingual' ? mixed : latin;
  function word() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return dictionary[Math.floor(seed * dictionary.length / 2 ** 32)];
  }
  const index = Math.floor(count / 2);
  const rich = count >= 30;
  const blocks = [];
  let start, end, caret;
  for (let i = 0; i < count; i++) {
    const length = Math.floor(words / count) + Number(i < words % count);
    const tokens = Array.from({ length }, word);
    // The editing target is a plain sentence inside a plain paragraph.
    const first = Math.floor(length / 20) * 10;
    if (i === index) tokens[first + 4] = 'garden';
    for (let j = 0; j < length; j += 10) {
      tokens[j] = tokens[j][0].toUpperCase() + tokens[j].slice(1);
      tokens[Math.min(j + 9, length - 1)] += '.';
    }
    const line = tokens.join(' ');
    const block = paragraph(line);
    if (i === index) {
      start = tokens.slice(0, first).join(' ').length + 1;
      end = line.indexOf('.', start) + 1;
      caret = tokens.slice(0, first + 5).join(' ').length;
    } else if (name !== 'page') {
      if (rich && i % 20 === 0) block.type = 'heading';
      if (rich && i >= count - 5 && i < count - 2) block.type = 'item';
      block.runs = [run(tokens[0], 'bold'), run(' ' + tokens[1] + ' '), run(tokens[2], 'italic')];
      const linked = rich && i % 4 === 1;
      if (linked) block.runs.push(run(' '), run(tokens[3], 'link'));
      block.runs.push(run(' ' + tokens.slice(linked ? 4 : 3).join(' ')));
    }
    blocks.push(block);
  }
  return { name, words, count, blocks, index, start, end, caret };
}

export const page = generate('page', 500, 8).blocks.map(textOf);
assert.equal(page.join(' ').split(' ').length, 500);

export function* documents() {
  yield generate('note', 150, 3);
  yield generate('article', 2000, 30);
  yield generate('report', 25000, 400);
  yield generate('multilingual', 2000, 30);
  const filler = n => 'lorem ipsum dolor sit amet '.repeat(Math.ceil(n / 27)).slice(0, n);
  yield { name: 'many', blocks: Array(10000).fill(paragraph(filler(100))), index: 5000, caret: 50 };
  yield { name: 'long', blocks: [paragraph(filler(100000))], index: 0, caret: 50000, start: 49500, end: 50500 };
}

// Only one list, after the target. Each item counts as one text paragraph.
export function groupList(blocks, block, list) {
  const items = blocks.filter(b => b.type === 'item');
  return blocks.flatMap(b => {
    if (b.type !== 'item') return [block(b)];
    return b === items[0] ? [list(items.map(block))] : [];
  });
}
