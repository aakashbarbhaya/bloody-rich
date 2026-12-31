import { readFileSync } from 'node:fs';
import { checkBridge } from './wasm.mjs';

const fixture = name => readFileSync(new URL(`fixture/${name}.json`, import.meta.url));
await checkBridge(readFileSync(process.argv[2]), fixture('input'), fixture('expected'),
  fixture('clusters'), fixture('clusters-expected'));
