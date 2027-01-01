import { readFileSync } from 'node:fs';
import { checkBridge } from './wasm.mjs';

await checkBridge(...process.argv.slice(2).map(path => readFileSync(path)));
