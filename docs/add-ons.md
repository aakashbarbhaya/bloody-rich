# Choosing editor features

This is the packaging plan for EXT-00. The current proof still includes HTML and draft recovery. Applications will choose features when building the editor. Loading a document never installs code.

## What every editor gets

The base reads and writes the same versioned document on every host. It includes the registry, validation, plain text, selection, commands, undo, change events and save states. Paragraphs, headings, lists and tasks, quotes, links, code, dividers and the core marks travel together. The standard view is a separate dependency for applications with a screen. A headless application can omit it.

Copy and paste use the editor fragment and plain text. A recipient without HTML pastes the fragment when usable, otherwise text. An application that wants rich paste from other programs adds HTML import, export, sanitization and the HTML clipboard flavour together. The base always checks links and validates its own input. Optional draft recovery and autosave use the same change IDs and save states as explicit saving. The host still owns storage and authorization.

Every Phase 5 and 6 feature is opt-in. Markdown is the first new converter to build against these interfaces. Media packages must register their portability checks with the save path before accepting uploads. A base reader must keep unfamiliar stored content intact, with inert labels and no network access. A missing renderer cannot grant an edit permission.

## One application, one editor state

On Blood, an add-on is a package the host depends on alongside the base. It contributes named content specs and command hooks to the application's registry before the editor opens. The existing five spec lists and veto hooks cover validation, labels and restrictions. A veto cannot implement a new command. New commands need their own named handlers that prepare ordinary transactions. The core checks policy and commits once. Keep drawing callbacks and shortcut bindings in the view, and byte converters in the host's interchange configuration. Each refers to registered names. Reject duplicate names and ambiguous chords at setup, and require an explicit replacement to override a default. Reserve text and composition for the platform. An absent binding passes through.

A converter receives bytes or a borrowed fragment and returns a validated fragment or bytes with a loss report, or a typed refusal. A paste chooses a usable representation before running a command. A policy refusal ends that paste. A cut publishes its representations together before deleting. The macOS pasteboard adapter belongs beside the view and knows only the representations that were supplied.

For npm, ship a single selected WebAssembly build per editor with a matching TypeScript wrapper. Start with the four combinations of HTML and recovery. A build manifest names the ABI and supported operations. Check it before creating state and reject unavailable features before any edit. Select a literal module entry point so the bundler can leave out the others. Test packaged imports and transferred bytes at P4-09. Keep UI features in separately imported TypeScript. For later Blood converters generate a build from the chosen list instead of publishing every possible combination. A host-side converter can use the fragment interface without sharing handles. Reimplementing the HTML reader in TypeScript would require maintaining two sanitizers.

## What the choices cost

Release builds from 8316756 on Apple Silicon with Blood 0.0.26. Each row is the same proof bridge built as a native dynamic library and a WebAssembly module. Figures are file bytes before compression. These scratch builds measure reachability by removing entry points and calls. They are neither installable variants nor measurements of a complete application.

| Reachable operations | Mac library | WebAssembly |
| --- | ---: | ---: |
| Full proof | 983,640 | 874,519 |
| Without HTML | 884,344 | 771,046 |
| Without draft encoding, validation and restore | 950,328 | 848,719 |
| Without both | 867,528 | 741,199 |
| Also remove save controller exports | 850,232 | 724,154 |

Removing HTML alone saved 103,473 WebAssembly bytes and 99,296 native bytes. The last row bounds a different change that also drops explicit save operations. It does not measure autosave alone. The proof session still owns a controller. The rows cannot be added because compiled functions and alignment are shared.

A separate HTML module took 406,947 bytes for just two conversions between HTML and fragment bytes. A TypeScript probe copied a 220-byte fragment from that instance into the smallest bridge, pasted it and verified bold text in the saved document. The two modules together took 1,131,101 bytes and needed separate memories. The probe omitted loss reporting. A second module is feasible, but the single selected build is smaller for an application using HTML.

## Migration

1. Separate the base clipboard operations from the HTML adapter. Preserve the full proof's three flavours, byte bounds, report ordering and malformed input tests. Move the HTML reader and writer together. Search at 8316756 found 13 core test files mentioning HTML entry points or errors.
2. Separate draft serialization and recovery, then scheduling, keeping explicit save states and change events in the base. Six core test files mention the controller, draft scope or decoder. Keep mixed session properties in an integration package with access to both adapters.
3. Run the same fixture with features present and absent. Check unknown content across a save and reload, a refused command, a stale save confirmation and clipboard fallback. Seven documentation files mention these APIs, including history. Update current guides and preserve historical results. These counts are search results, not a limit on the files a move may touch.
