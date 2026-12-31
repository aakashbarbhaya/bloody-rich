function paragraph(id, text, attrs) {
  const content = typeof text === 'string' ? [{ text }] : text;
  return { id, kind: 'paragraph', attrs, content };
}

function sample(name, blocks, attrs, version = 1) {
  const source = JSON.stringify({ format: 'bloodyrich', version, attrs, blocks }, null, 2);
  return { name, source };
}

export const samples = [
  sample('Bold and italic', [
    paragraph('title', [{ text: 'Postcard from Kyoto', marks: ['bold'] }]),
    paragraph('morning', [
      { text: 'By sunrise the river was ' },
      { text: 'silver', marks: ['italic'] },
      { text: '. We followed the path north to a little café by the bridge.' },
    ]),
    paragraph('order', [
      { text: 'Two coffees', marks: ['bold'] },
      { text: ', one slice of ' },
      { text: 'matcha cake', marks: ['bold', 'italic'] },
      { text: ' and a window seat.' },
    ]),
    paragraph('signoff', [{ text: 'Wish you were here.', marks: ['italic'] }]),
  ], { lang: 'en' }),
  sample('Plain text', [
    paragraph('first', 'The last train leaves at eight.'),
    paragraph('blank'),
    paragraph('last', 'Meet me under the clock.'),
  ]),
  sample('Languages and RTL', [
    paragraph('en', 'Good morning, Montréal!'),
    paragraph('ar', 'صباح الخير يا مونتريال!', { dir: 'rtl', lang: 'ar' }),
    paragraph('ja', 'おはよう、モントリオール！', { dir: 'ltr', lang: 'ja' }),
    paragraph('fr', 'Bonjour, Montréal ! 🌎', { lang: 'fr-ca' }),
  ], { lang: 'en' }),
  sample('Extension attributes', [
    paragraph('caption', 'View of the harbour, 1984.', { 'gallery.frame': { width: 30, unit: 'cm' } }),
  ], { 'gallery.tags': ['archive', 'landscapes'], 'gallery.loan': null }),
  sample('Empty document', []),
];

export const invalid = [
  { name: 'Malformed JSON', source: '{"format":"bloodyrich","version":1,"blocks":[}' },
  sample('Unsupported version', [], undefined, 2),
  sample('Duplicate ID', [paragraph('note', 'Café 🌍'), paragraph('note', 'A second note.')]),
  sample('Unknown block', [{ id: 'title', kind: 'heading' }]),
  { name: 'Nesting too deep', source: '['.repeat(129) + ']'.repeat(129) },
];
