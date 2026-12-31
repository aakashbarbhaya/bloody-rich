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
  sample('Read-only poll', [
    {
      id: 'poll', kind: 'app.poll', label: 'Where should we meet?',
      attrs: { closed: false, 'poll.votes': 3 },
      content: [{ text: 'Choose a spot by Friday.' }],
      children: [
        paragraph('option', 'The café by the bridge.'),
        { id: 'map', kind: 'app.map', label: 'Riverside café' },
      ],
    },
    paragraph('reply', 'I’ll bring the postcards.', { align: 'start' }),
  ], { color: 'red' }),
  sample('Mention and link', [
    paragraph('meet', [
      { text: 'Meet ' },
      { kind: 'app.mention', label: '@Zoë', attrs: { 'app.user': 42 }, marks: ['app.pin'] },
      { text: ' at the ' },
      { text: 'riverside café', marks: [{ kind: 'link', attrs: { href: 'https://example.org/café' } }, 'underline'] },
      { text: ' at noon.' },
    ]),
  ]),
  sample('Line breaks', [
    paragraph('cafe', [{ text: 'Café du Pont' }, { kind: 'break' }, { text: '12 rue des Lilas' }]),
    paragraph('city', [
      { text: '75019 Paris' }, { kind: 'break' }, { kind: 'break' }, { text: 'France' }, { kind: 'break' },
    ]),
  ]),
  sample('Hard clusters', [
    paragraph('family', 'Family 👨‍👩‍👧‍👦'),
    paragraph('flags', 'Flags 🇮🇳🇯🇵🇺'),
    paragraph('marks', 'Cafe\u0301\u0323 · क्षि'),
    paragraph('chip', [{ kind: 'app.user', label: '@Zoë' }, { text: '\u0301 beside a chip' }]),
  ]),
  sample('Empty document', []),
];

let deep = { id: 'leaf', kind: 'note' };
for (let i = 0; i < 32; i++) deep = { id: String(i), kind: 'group', children: [deep] };

export const invalid = [
  { name: 'Malformed JSON', source: '{"format":"bloodyrich","version":1,"blocks":[}' },
  sample('Newer version', [], undefined, 2),
  sample('Older version', [], undefined, 0),
  sample('Duplicate ID', [paragraph('note', 'Café 🌍'), paragraph('note', 'A second note.')]),
  sample('Paragraph with children', [{ ...paragraph('parent'), children: [paragraph('child')] }]),
  sample('Blocks too deep', [deep]),
  { name: 'Nesting too deep', source: '['.repeat(129) + ']'.repeat(129) },
];
