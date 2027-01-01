## Bloody Rich Text

Read the [README](README.md) for the editor's goals and current scope. For Blood code, manifests or diagnostics, use the [Blood skill](.agents/skills/blood/SKILL.md). Run `blood test` while editing, then `blood check` and `blood lint` before review.

Keep the skill in sync with the toolchain pinned in [workspace.blood](workspace.blood). It comes from the official Blood release's `share/skill` directory with the release license. Claude uses the same copy through `.claude/skills/blood`.

## What to run

The editor is being built for two targets first: Blood on macOS, and WebAssembly. Run only these for a work item:

- `blood test` and `blood test --release`, once, from the workspace root. A run from any member directory runs the whole workspace, so do not repeat it per package.
- `blood check` and `blood lint`.
- `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check` and `reads-check`, one target per call. Add `native` and `native-asan` only when `bridge/`, `proof/native.c` or `proof/fixture/` changed.
- `playground/build.sh`, then `node playground/check.mjs` and `node playground/browser-check.mjs`.

Do not run `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64` or `linux-x64`, and do not start Docker, a simulator or an emulator. Those platforms are added one at a time after the editor is complete on the first two ([ADR-031](docs/decisions.md)). In a report, list them as not run, never as passed.

Do not rerun a check whose inputs have not changed since it last passed. A property's fuzz result stands until a Blood file that is not a test changes, or the property's own test file or a test helper it names changes; only those properties run again.

## Commits

Commit messages and pull request descriptions carry no AI attribution. Do not add `Co-Authored-By` trailers for Claude or any other assistant, and do not add "Generated with" lines.

<!-- abstack:local -->
## Project guidance

Use the [local abstack index](.abstack/index.md) to select relevant skills and design guidance. Resolve links from the file containing them, following symlinks first. This project's instructions and decisions take precedence. Keep changes and lessons in this project.

Read the relevant [discovery](docs/discovery.md), [product](docs/product.md), [architecture](docs/architecture.md), [design](docs/design.md) and [learnings](docs/learnings.md) notes.

After each work item, bring the [playground](docs/playground.md) up to date and look at it in a browser.

For implementation, verify the outcome and review the diff before local human review. Commit, push or open a PR only when requested.
