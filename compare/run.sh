#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  size|model|clipboard|all|engine) ;;
  *) echo 'Usage: compare/run.sh size|model|clipboard|all|engine' >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
root=$(pwd -P)
home=${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}
mkdir -p "$home"
cd "$home"
case "$(pwd -P)/" in
  "$root/"*) echo 'Choose a comparison folder outside the checkout.' >&2; exit 1 ;;
esac

src="$root/compare"
if [[ "$1" == engine ]]; then
  run=$(mktemp -d ./engine.XXXXXXXX)
  trap 'rm -rf "$run"' EXIT
  cp -R "$root/core" "$run/"
  cp "$src/engine/bench.blood" "$run/core/"
  sed 's/members: .*/members: ["core"]/' "$root/workspace.blood" > "$run/workspace.blood"
  if ! (cd "$run" && blood --json bench --samples 21 --min-ms 1 --warmup-ms 5) > "$run/results.json"; then
    cat "$run/results.json" >&2
    exit 1
  fi
  node "$src/engine/table.mjs" "$run/results.json"
  mv "$run/results.json" engine.json
  exit 0
fi

export PLAYGROUND="$root/dist/playground"
for file in bloodyrichtext.wasm bridge.mjs status.mjs interchange.mjs; do
  if [[ ! -s "$PLAYGROUND/$file" ]]; then
    echo "Missing dist/playground/$file. Run playground/build.sh first." >&2
    exit 1
  fi
done

cp "$src/package.json" .
export npm_config_user_agent=npm npm_config_userconfig=/dev/null
options=(--ignore-scripts --include=dev --no-audit --no-fund --no-update-notifier)
if [[ -f "$src/package-lock.json" ]]; then
  cp "$src/package-lock.json" .
  npm ci "${options[@]}" >&2
else
  npm install "${options[@]}" >&2
  cp package-lock.json "$src/"
fi

# ESM resolves imports relative to the script, ignoring NODE_PATH.
run=$(mktemp -d ./scripts.XXXXXXXX)
trap 'rm -rf "$run"' EXIT
cp -R "$src"/*.mjs "$src"/{editors,entries} "$run/"
cp "$root/playground/chrome.mjs" "$run/"
NODE_ENV=production node "$run/run.mjs" "$1"
