#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=dist/playground
mkdir -p "$out"

homebrew_ld=/opt/homebrew/opt/lld/bin/wasm-ld
if [[ -z "${BLOOD_WASM_LD:-}" && -x "$homebrew_ld" ]]; then
    export BLOOD_WASM_LD="$homebrew_ld"
fi
blood build bloodyrichtext_bridge --offline --release --target wasm32-unknown-unknown \
    --emit cdylib -o "$out/bloodyrichtext.wasm"

node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';

// The local browser suite also exercises the engineering controls.
const page = readFileSync('playground/index.html', 'utf8');
writeFileSync('dist/playground/index.html', page.replace(/^ *<!-- tools -->[\s\S]*?<!-- \/tools -->\n/gm, ''));

const constants = {};
const names = [];
const source = readFileSync('bridge/status.blood', 'utf8');
for (const line of source.split('\n')) {
  const code = line.split('//')[0].trim();
  if (!/\bconst\b/.test(code)) continue;
  const match = code.match(/^(?:(?:priv|pub)\s+)?const\s+([A-Z][A-Z0-9_]*):\s*([iu]32)\s*=\s*(\d+)$/);
  if (!match || Object.hasOwn(constants, match[1])) throw new Error('Unsupported constant: ' + line);
  if (match[2] === 'i32') names.push([Number(match[3]), match[1]]);
  constants[match[1]] = Number(match[3]);
}
if (!constants.OK) throw new Error('Missing bridge constants');
writeFileSync('dist/playground/status.mjs', 'export default ' + JSON.stringify(constants, null, 2) +
  ';\nexport const names = new Map(' + JSON.stringify(names, null, 2) + ');\n');
JS

cp playground/{icon.svg,playground.css,boot.mjs,main.mjs,output.mjs,controls.mjs,inspector.mjs,save.mjs,server.mjs,input.mjs,interchange.mjs,bridge.mjs,offsets.mjs,render.mjs,selection.mjs,samples.mjs} "$out/"
echo "Built $out/"
