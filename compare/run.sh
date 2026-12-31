#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  size|model|all) ;;
  *) echo 'Usage: compare/run.sh size|model|all' >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
root=$(pwd -P)
export PLAYGROUND="$root/dist/playground"
for file in bloodyrichtext.wasm bridge.mjs status.mjs; do
  if [[ ! -s "$PLAYGROUND/$file" ]]; then
    echo "Missing dist/playground/$file. Run playground/build.sh first." >&2
    exit 1
  fi
done

home=${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}
mkdir -p "$home"
cd "$home"
case "$(pwd -P)/" in
  "$root/"*) echo 'Choose a comparison folder outside the checkout.' >&2; exit 1 ;;
esac

src="$root/compare"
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
NODE_ENV=production node "$run/run.mjs" "$1"
