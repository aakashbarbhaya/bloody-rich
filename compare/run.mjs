import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const versions = read('package.json').devDependencies;
for (const [name, pinned] of Object.entries(versions)) {
  assert.equal(read(`node_modules/${name}/package.json`).version, pinned, name);
}

const date = new Date().toLocaleDateString('sv-SE');
const metadata = { date, node: process.version, platform: process.platform, arch: process.arch, versions };
const mode = process.argv[2];
const results = [];
for (const name of mode === 'all' ? ['size', 'model', 'clipboard'] : [mode]) {
  const { measure } = await import(`./${name}.mjs`);
  results.push([name, await measure(versions)]);
}

console.log(`Measured ${date} with Node ${process.version} on ${process.platform} ${process.arch}.\n`);
for (const [name, { markdown, ...data }] of results) {
  writeFileSync(name + '.json', JSON.stringify({ ...metadata, ...data }, null, 2) + '\n');
  console.log(markdown + '\n');
}
