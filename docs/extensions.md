# Extension registry

An application builds a `Registry` and passes it to reads that need its rules. A document never holds a registry. The [format](format.md), `decode`, `load` and `encode` work the same on devices with and without the extension. Even content that fails a registered rule can be opened and saved unchanged.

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

A kind or mark can declare its own attributes. Registration checks for a repeated kind or mark first, then an empty fallback label, an inverted integer range and repeated attributes. A block kind and the rules for every block cannot both declare the same attribute. A refusal returns a `RegistryError` and leaves the registry unchanged.

## Validate a document

Call `registry.validate(doc)` after loading. It ignores unregistered names. An absent required attribute gives `MissingAttribute`. A present value of the wrong shape gives `InvalidValue`. Attributes default to optional and `Any`. Other shapes are `Null`, `Boolean`, `Integer(low, high)` with inclusive bounds, `String`, `List` and `Map`. A stored null counts as present. Lists and maps are checked only for their outer type.

Validation reports the first failure. It checks document attributes first, then visits each top-level block in order. Each block follows the same sequence.

1. Content forbidden by `allows_content` (`UnexpectedContent`), then children forbidden by `allows_children` (`UnexpectedChildren`).
2. The kind’s attributes, then attributes registered for every block, including paragraphs and unregistered kinds.
3. Each content element in order. Check node attributes first, then the marks on the node or text run.
4. Each child block by the same rules.

Validation checks attributes within each group and marks on each element in ascending name order. A `Registry.Violation` holds the kind, a zero-based block index path (empty for the document), the element index if applicable and the registered mark and attribute names when applicable. It carries no document text or values.

## Read fallback text

`registry.block_fallback_label(block)` and `registry.inline_fallback_label(node)` prefer the stored label, then the registered label, then the kind name. `registry.plain_text(doc)` uses those labels for inline nodes and empty unrecognized leaves. Registration leaves the [block line rules](format.md#blocks-and-ids) unchanged. An empty registry gives the same text as `doc.to_plain_text()`.

Command hooks and creating or editing registered content arrive with commands in P2-02. Proof ABI 1 has no registry call.
