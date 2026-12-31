## Bloody Rich Text

Read the [README](README.md) for the editor's goals and current scope. For Blood code, manifests or diagnostics, use the [Blood skill](.agents/skills/blood/SKILL.md). Run `blood test` while editing, then `blood check` and `blood lint` before review.

Keep the skill in sync with the toolchain pinned in [workspace.blood](workspace.blood). It comes from the official Blood release's `share/skill` directory with the release license. Claude uses the same copy through `.claude/skills/blood`.

## Commits

Commit messages and pull request descriptions carry no AI attribution. Do not add `Co-Authored-By` trailers for Claude or any other assistant, and do not add "Generated with" lines.

<!-- abstack:local -->
## Project guidance

Use the [local abstack index](.abstack/index.md) to select relevant skills and design guidance. Resolve links from the file containing them, following symlinks first. This project's instructions and decisions take precedence. Keep changes and lessons in this project.

Read the relevant [discovery](docs/discovery.md), [product](docs/product.md), [architecture](docs/architecture.md), [design](docs/design.md) and [learnings](docs/learnings.md) notes.

After each work item, bring the [playground](docs/playground.md) up to date and look at it in a browser.

For implementation, verify the outcome and review the diff before local human review. Commit, push or open a PR only when requested.
