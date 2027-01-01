# Extension registry

An application builds a `Registry` and passes it to reads, transactions and commands that need its rules. A document never holds a registry. The [format](format.md), `decode`, `load` and `encode` work the same on devices with and without the extension. Even content that fails a registered rule can be opened and saved unchanged.

## Register a poll

This [desktop example](../proof/desktop/main_tests.blood) requires a vote count from 0 through 100. A poll may have content, children and a label.

```blood
priv fn poll_registry() -> bloodyrichtext.Registry
    fails { bloodyrichtext.InvalidExtensionName, bloodyrichtext.RegistryError } {
    let registry = bloodyrichtext.Registry.new()
    let votes = bloodyrichtext.AttributeSpec {
        name: bloodyrichtext.ExtensionName.from_str("app.votes")?,
        shape: .Integer(0, 100), required: true
    }
    let poll = bloodyrichtext.BlockSpec {
        kind: bloodyrichtext.ExtensionName.from_str("app.poll")?,
        fallback_label: .Some("Poll"), attributes: [move votes]
    }
    registry.register_block(move poll)?
    registry
}
```

Use a stable dotted [name](format.md#names) for each registration. The same name can appear in different categories.

| Register | Pass | Look up by `Name` | List in name order |
| --- | --- | --- | --- |
| `register_block` | `BlockSpec` | `block` | `blocks` |
| `register_inline` | `InlineSpec` | `inline` | `inlines` |
| `register_mark` | `MarkSpec` | `mark` | `marks` |
| `register_document_attribute` | `AttributeSpec` | `document_attribute` | `document_attributes` |
| `register_block_attribute` | `AttributeSpec` | `block_attribute` | `block_attributes` |
| `register_hook` | `CommandHook` | `hook` | `hooks` |

A `MarkSpec` has two independent options. Both default to `true` and affect editing only.

- `inclusive` lets typing continue the mark at an edge. Set it to `false` to require the same name and equal attributes on both sides. Pass the registry to `state.extension_mark_coverage(name, registry)` so caret coverage follows the [typing rule](editing.md#what-typed-text-takes).
- `clearable` lets `clear_formatting` remove the mark from selected text or pending marks. Set it to `false` to protect a mark such as a comment anchor. The named `clear_mark` command can still remove it. Clear formatting keeps unregistered marks, including `link`.

A kind or mark can declare its own attributes. Registration checks for a repeated kind or mark first, then an empty fallback label, an inverted integer range and repeated attributes. A block kind and the rules for every block cannot both declare the same attribute. A refusal returns a `RegistryError` and leaves the registry unchanged.

## Validate a document

Call `registry.validate(doc)` after loading. It ignores unregistered names. An absent required attribute gives `MissingAttribute`. A present value of the wrong shape gives `InvalidValue`. Attributes default to optional and `Any`. Other shapes are `Null`, `Boolean`, `Integer(low, high)` with inclusive bounds, `String`, `List` and `Map`. A stored null counts as present. Lists and maps are checked only for their outer type.

Validation reports the first failure. It checks document attributes first, then visits each top-level block in order. Each block follows the same sequence.

1. Content forbidden by `allows_content` (`UnexpectedContent`), then children forbidden by `allows_children` (`UnexpectedChildren`).
2. The kind’s attributes, then attributes registered for every block, including dividers and unregistered kinds.
3. Each content element in order. Check node attributes first, then the marks on the node or text run.
4. Each child block by the same rules.

Validation checks attributes within each group and marks on each element in ascending name order. A `Registry.Violation` holds the kind, a zero-based block index path (empty for the document), the element index if applicable and the registered mark and attribute names when applicable. It carries no document text or values.

## Read fallback text

`registry.block_fallback_label(block)` and `registry.inline_fallback_label(node)` prefer the stored label, then the registered label, then the kind name. `registry.plain_text(doc)` uses those labels for inline nodes and empty unrecognized leaves. Registration leaves the [block line rules](format.md#blocks-and-ids) unchanged. An empty registry gives the same text as `doc.to_plain_text()`.

## Create and edit registered content

Pass the same registry to [transactions and commands](editing.md#steps-and-transactions) that you used for validation. A step names a block by ID and uses exact UTF-8 byte offsets. A command reads the selection and widens text ranges to whole grapheme clusters.

| Step | Command | What changes |
| --- | --- | --- |
| `insert_block` | `insert_block` | Create a registered leaf with a fresh ID, optional label and attributes. The step inserts before a named top-level block or appends. The command inserts after the selected block, even an atomic one, and keeps the selection. |
| `insert_node` | `insert_node` | Insert an unmarked node with an optional label and attributes in a text block. The command replaces selected content and puts the caret three bytes past the insertion point. |
| `set_mark` | `set_mark` | Set the mark on text runs, replacing all its attributes. Leave nodes, their marks and other marks alone. |
| `clear_mark` | `clear_mark` | Remove this mark from text only. Both mark commands skip code and atomic blocks and preserve the direction of the widened selection. |
| `set_node_extension` | | Set or clear an attribute of the registered node starting at the offset. |
| `set_block_direction`, `set_block_language`, `set_block_extension` | | Change a top-level core block, including a divider, or a registered top-level block. |
| `set_extension` | | Change an attribute of the document itself. |

Pass attributes as pairs of `ExtensionName` and `Value` in any order. For a setter, `None` removes a value and `Some(Value.null())` stores a null. A name outside the owner's rules is free. A setter checks only the rule for the name it changes, on that owner. For example, a poll loaded with two invalid attributes accepts a valid value for either one, a new direction or an unrelated attribute. You can therefore repair it one attribute at a time. A new leaf, node or mark must satisfy all its rules at once. For a leaf the kind’s rules come first, then the rules for every block. A core block made by `insert_core_block` or `insert_paragraph` starts without extension attributes. The rules for every block apply after all steps run, including to dividers and any surviving halves split from a new block. Set required attributes with later steps of that transaction. A removed block needs no check. Changing a block's type leaves its creation status unchanged. A command that needs a bare paragraph beside an atomic block or after deleting every block cannot supply those attributes and gives `Refused(Step(i, MissingAttribute))`. Splitting an existing text block copies its attributes and preserves any violation it had on load. A document that passes `registry.validate` still passes after any transaction built from the public steps.

After resolving the target or insertion anchor, a step checks registration (`Unregistered`), a supplied label (`EmptyLabel`), repeated attributes (`DuplicateAttribute`) and attributes (`MissingAttribute` or `InvalidValue`), in registered name order for a new owner. For a node setter the offset must first identify a node. A valid offset anywhere else gives `NotANode`. See [step errors](editing.md#steps-and-transactions) for the full order. A command reports a failing step as `Refused(TransactionError.Step(index, cause))` and is unavailable.

A block outside both the core and registry still refuses attribute edits with `UnrecognizedBlock`. Text inside atomic blocks and all their descendants stay inaccessible to edits even with a registry. Unregistered marks and nodes survive editing around them. You can delete a whole node or block. The inverse restores the exact old content with any registry, including an empty one.

## Disabling a registered name

Call `policy.disable(.Extension(name))` and install the [policy](editing.md#feature-policies) on the editor. The same `ExtensionName` covers `set_mark`, `insert_node` and `insert_block` across all three registration categories. Other names remain independent. A name can be disabled before registration. A command naming it then gives `Disabled` before any hook or registration check.

The policy still permits `clear_mark(name)`. Existing marks, nodes, blocks and fallback labels remain readable and survive saving. Use `policy.hide(.Extension(name))` to hide a control while leaving editing unchanged.

## Allow or veto a command

A Blood application registers a function that captures nothing. It receives read-only borrows of the original state and command. It can return `Allow` or `Veto`. It cannot edit the state, add steps or change the transaction. Each hook watches one command ID. Register separate names to watch several IDs. Reusing a hook name gives `RegistryError.DuplicateHook` and leaves every registration unchanged.

Preparation, availability and execution consult matching hooks in ascending name order after the command has a meaningful selection and action, before checking its steps. The first veto gives `CommandError.Vetoed(name)`. Use `SplitBlock` for Enter and `InsertBreak` for Shift+Enter. Typing text with line terminators still calls only `InsertText` hooks. A delete key that only selects a block also calls its matching hooks. Direct transactions do not call command hooks. A host across the bridge cannot register a Blood hook yet (AR1-08).

The [desktop test](../proof/desktop/main_tests.blood) extends `poll_registry` above. In this example the first block is a greeting. The hook permits a single additional block.

```blood
priv fn protect_poll(state: bloodyrichtext.EditorState, command: bloodyrichtext.Command)
    -> bloodyrichtext.CommandHook.Verdict {
    if command.id() == .InsertBlock && state.document().block_count() > 1 { return .Veto }
    .Allow
}

priv fn application_registry() -> bloodyrichtext.Registry
    fails { bloodyrichtext.InvalidExtensionName, bloodyrichtext.RegistryError } {
    let registry = poll_registry()?
    registry.register_inline(bloodyrichtext.InlineSpec { kind: bloodyrichtext.ExtensionName.from_str("app.user")? })?
    registry.register_mark(bloodyrichtext.MarkSpec { name: bloodyrichtext.ExtensionName.from_str("app.link")? })?
    registry.register_hook(bloodyrichtext.CommandHook {
        name: bloodyrichtext.ExtensionName.from_str("app.one-poll")?, command: .InsertBlock, check: protect_poll
    })?
    registry
}
```

The following test creates a link, a mention and a poll. A second attempt is vetoed before the duplicate ID check.

```blood
test "registered content and a vetoing application hook work across packages" {
    let registry = application_registry()?
    let p = bloodyrichtext.BlockId.from_str("p")?
    let doc = bloodyrichtext.Document.new()
    doc.insert_paragraph(0, p)?
    doc.insert_text(0, 0, "Hi")?
    let state = bloodyrichtext.EditorState.new(move doc)
    state.select(.Some(bloodyrichtext.Selection {
        anchor: bloodyrichtext.Position.text(p, 0), head: bloodyrichtext.Position.text(p, 2)
    }))?
    let link = bloodyrichtext.ExtensionName.from_str("app.link")?
    let url = bloodyrichtext.ExtensionName.from_str("app.url")?
    let _ = state.run(bloodyrichtext.Command.set_mark(link, [(url.clone(), bloodyrichtext.Value.string("/"))]), registry)?
    assert state.extension_mark_coverage(link.as_name(), registry) == .Active
    state.select(.Some(bloodyrichtext.Selection.caret(bloodyrichtext.Position.text(p, 2))))?
    let user = bloodyrichtext.ExtensionName.from_str("app.user")?
    let _ = state.run(bloodyrichtext.Command.insert_node(user, .Some("@Sam"), []), registry)?
    let votes = bloodyrichtext.ExtensionName.from_str("app.votes")?
    let poll = bloodyrichtext.Command.insert_block(bloodyrichtext.BlockId.from_str("b")?,
        bloodyrichtext.ExtensionName.from_str("app.poll")?, .None, [(votes.clone(), bloodyrichtext.Value.integer(0)?)])
    let _ = state.run(poll, registry)?
    registry.validate(state.document())?
    assert registry.plain_text(state.document()) == "Hi@Sam\nPoll"
    let guard = bloodyrichtext.ExtensionName.from_str("app.one-poll")?
    assert (try state.run(poll, registry)).err() == .Some(.Vetoed(guard.clone()))
}
```
