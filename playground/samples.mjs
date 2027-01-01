function paragraph(id, text, attrs) {
  const content = typeof text === 'string' ? [{ text }] : text;
  return { id, kind: 'paragraph', attrs, content };
}

function sample(name, blocks, attrs, version = 1) {
  const source = JSON.stringify({ format: 'bloodyrichtext', version, attrs, blocks }, null, 2);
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
  sample('Release checklist', [
    { id: 'release', kind: 'heading', attrs: { level: 1 }, content: [{ text: 'Release checklist' }] },
    paragraph('try', [
      { text: 'Check a task, then use Link to compare ' },
      { text: 'the guide', marks: [{ kind: 'link', attrs: { href: 'https://example.org/guide' } }] },
      { text: ' and ' },
      { text: 'an unsafe address', marks: [{ kind: 'link', attrs: { href: 'javascript:alert(1)' } }] },
      { text: '.' },
    ]),
    { id: 'build', kind: 'numbered', content: [{ text: 'Verify the playground' }] },
    { id: 'tests', kind: 'task', attrs: { checked: true, indent: 1 }, content: [{ text: 'Run the tests' }] },
    { id: 'review', kind: 'task', attrs: { indent: 1 }, content: [{ text: 'Review the saved JSON' }] },
    { id: 'command', kind: 'code', content: [{ text: 'node playground/check.mjs' }] },
  ]),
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
  sample('Poll and reply', [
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
  sample('Five marks', [
    paragraph('draft', [
      { text: 'Please replace ' },
      { text: 'the old title', marks: ['strikethrough'] },
      { text: ' with ' },
      { text: 'Postcards', marks: ['bold', 'italic', 'underline'] },
      { text: '. All five together: ' },
      { text: 'title', marks: ['bold', 'code', 'italic', 'strikethrough', 'underline'] },
    ]),
  ]),
  sample('Stored links', [
    paragraph('links', [
      { text: 'Hover to inspect ' },
      { text: 'the travel guide', marks: [{ kind: 'link', attrs: { href: 'https://example.org/guide' } }] },
      { text: ' or ' },
      { text: 'an unsafe destination', marks: [{ kind: 'link', attrs: { href: 'javascript:alert(1)' } }] },
      { text: '. Use Link to see which can open.' },
    ]),
  ]),
  sample('Headings and quote', [
    ...['Travel journal', 'Japan', 'Kyoto', 'Along the river', 'A café', 'Window seat'].map((text, i) =>
      ({ id: 'h' + (i + 1), kind: 'heading', attrs: { level: i + 1 }, content: [{ text }] })),
    { id: 'rule', kind: 'divider' },
    { id: 'quote', kind: 'quote', content: [{ text: 'We stayed until the rain stopped.' }] },
  ]),
  sample('Code block', [
    { id: 'snippet', kind: 'code', content: [{ text: 'function greet(name) {\n\treturn "Hello, " + name;\n}\n\ngreet("Zoë");\n' }] },
  ]),
  sample('Nested lists', [
    { id: 'pack', kind: 'numbered', content: [{ text: 'Pack for the trip' }] },
    { id: 'bag', kind: 'bullet', attrs: { indent: 1 }, content: [{ text: 'Day bag' }] },
    { id: 'camera', kind: 'task', attrs: { checked: true, indent: 2 }, content: [{ text: 'Charge the camera' }] },
    { id: 'book', kind: 'task', attrs: { indent: 2 }, content: [{ text: 'Find the guidebook' }] },
    { id: 'case', kind: 'bullet', attrs: { indent: 1 }, content: [{ text: 'Suitcase' }] },
    { id: 'train', kind: 'numbered', content: [{ text: 'Catch the morning train' }] },
  ]),
  sample('Empty document', []),
];

let deep = { id: 'leaf', kind: 'note' };
for (let i = 0; i < 32; i++) deep = { id: String(i), kind: 'group', children: [deep] };

export const invalid = [
  { name: 'Malformed JSON', source: '{"format":"bloodyrichtext","version":1,"blocks":[}' },
  sample('Newer version', [], undefined, 2),
  sample('Older version', [], undefined, 0),
  sample('Duplicate ID', [paragraph('note', 'Café 🌍'), paragraph('note', 'A second note.')]),
  sample('Paragraph with children', [{ ...paragraph('parent'), children: [paragraph('child')] }]),
  sample('Blocks too deep', [deep]),
  { name: 'Nesting too deep', source: '['.repeat(129) + ']'.repeat(129) },
  sample('Heading without level', [{ id: 'title', kind: 'heading' }]),
  sample('Bold in code', [{ id: 'code', kind: 'code', content: [{ text: 'x', marks: ['bold'] }] }]),
  sample('Zero indent', [{ id: 'item', kind: 'numbered', attrs: { indent: 0 } }]),
  sample('False check', [{ id: 'item', kind: 'task', attrs: { checked: false } }]),
  sample('Link without href', [paragraph('bad', [{ text: 'here', marks: [{ kind: 'link', attrs: { title: 'Map' } }] }])]),
];

// These fill a field. Only Open as document or Paste at the selection applies them.
export const htmlSamples = [
  { name: 'Travel page', html: `<h2>Train to Kyoto</h2>
<p><a href="javascript:void(0)">Timetable</a></p>
<table><tr><td>Osaka</td><td>08:30</td></tr></table>
<img alt="Station"><script>showMap()</script>` },
  { name: 'Packing tasks', html: `<ul>
  <li><input type="checkbox" checked>Pack a bag</li>
  <li><input type="checkbox">Find the tickets</li>
</ul>` },
  { name: 'Right-to-left paragraph', html: '<p dir="rtl" lang="ar">صباح الخير يا مونتريال!</p>' },
];
