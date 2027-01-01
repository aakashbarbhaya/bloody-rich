#!/usr/bin/env bash
set -euo pipefail
map=$1/case-map.txt
tests=$1/case_tests.blood
errors=$1/case-errors.txt

base_map='core/model.blood:
  pub struct bloodyrichtext.Document
  impl Eq for bloodyrichtext.Document
  pub fn bloodyrichtext.Document.new() -> Document
  pub fn bloodyrichtext.Document.text(doc: Document) -> str
  pub struct bloodyrichtext.Block
  pub fn bloodyrichtext.Block.text(block: Block) -> view str'
document_call='assert Document.text(doc) == ""'
block_call='for i in 0..Block.text(block).len() {}'
base_tests="$document_call
$block_call"

# Run reads-check.awk on a map and a read test.
check() {
    printf '%s' "$1" > "$map"
    printf '%s' "$2" > "$tests"
    awk -f proof/reads-check.awk "$map" "$tests" 2> "$errors"
}

accept() {
    if ! check "$@" || [[ -s "$errors" ]]; then
        printf 'reads-check.awk refused:\n%s\n%s\n' "$*" "$(cat "$errors")" >&2
        return 1
    fi
}

# The message must be the only one, so that a case cannot fail for another reason.
refuse() {
    local want="reads-check: $1"
    shift
    if check "$@" || [[ "$(cat "$errors")" != "$want" ]]; then
        printf 'reads-check.awk did not refuse with "%s":\n%s\n%s\n' "$want" "$*" "$(cat "$errors")" >&2
        return 1
    fi
}

accept_function() { accept "$base_map"$'\n'"  pub fn bloodyrichtext.$1" "$base_tests"; }
refuse_function() {
    refuse "unsupported public function (see constructs in proof/reads-check.awk): $1" \
        "$base_map"$'\n'"  pub fn bloodyrichtext.$1" "$base_tests"
}
refuse_generic() { refuse "unsupported line:   pub fn $1" "$base_map"$'\n'"  pub fn bloodyrichtext.$1" "$base_tests"; }
accept_line() { accept "$base_map" "$block_call"$'\n'"$1"; }
refuse_line() { refuse "$uncovered" "$base_map" "$block_call"$'\n'"$1"; }
refuse_literal() { refuse "$tests:3: cannot scan a literal: $1" "$base_map" "$base_tests"$'\n'"$1"; }
missing() { echo "public read $1 is not called by its qualified name in $tests"; }
uncovered=$(missing Document.text)

accept "$base_map" "$base_tests"
accept_function 'Document.clear(mut doc: Document, index: u64) fails { EditError }'
accept_function 'Document.copy(doc: Document, mut out: Block)'
refuse "$(missing Document.copy)" "$base_map"$'\n  pub fn bloodyrichtext.Document.copy(doc: Document, out: Block)' "$base_tests"
accept_function 'Step.set_language(move lang: Option<Language>) -> Step'
refuse_function 'Step.set_language(move lang: Option<Document>) -> Step'
refuse_function 'read(move lang: Option<Language>) -> str'
accept_function 'EditorState.new(move document: Document) -> EditorState'
refuse_function 'EditorState.new(move block: Block) -> EditorState'
refuse_function 'read(move document: Document) -> EditorStateView'
accept_function 'Editor.new(move registry: Registry) -> Editor'
accept_function 'Editor.with_document(move document: Document, move registry: Registry) -> Editor'
refuse_function 'read(move registry: Registry) -> EditorState'
refuse_function 'read(move document: Document, registry: Registry) -> Editor'
refuse_function 'read(move document: Document, move registry: Registry) -> EditorView'
accept_function 'Indent.new(level: u8) -> Indent fails { InvalidIndent }'
accept_function 'HeadingLevel.new(level: u8) -> HeadingLevel fails { InvalidHeadingLevel }'
accept_function 'BlockId.from_str(value: str) -> BlockId fails { InvalidBlockId }'
accept_function 'decode(bytes: [u8], strict: bool, depth: u64, base: i64) -> Document'
accept_function 'Value.string(move text: str) -> Value'
accept_function 'Value.list(move items: Vec<Value>) -> Value fails { ValueError }'
accept_function 'Value.map( move entries: Vec<(str, Value)>, ) -> Value fails { ValueError }'
accept_function 'decode( bytes: [u8], strict: bool ) -> Document'
accept "$base_map"$'\n  pub fn bloodyrichtext.Document.size( doc: Document ) -> u64' "$base_tests"$'\nDocument.size(doc)'

refuse_function 'count(docs: [Document]) -> u64'
refuse_function 'is_empty(doc: Option<Document>) -> bool'
refuse_function 'find(text: str, doc: Document) -> u64'
refuse_function 'into_text(move doc: Document) -> str'
refuse_function 'fill(move items: Vec<Value>, doc: Document) -> Value'
refuse_function 'join(move docs: Vec<Document>) -> str'
refuse_function 'dump(move items: Vec<Value>) -> str'
refuse_function 'label(move text: str) -> ValueLabel'
refuse_generic 'show<T>(x: T) -> str'
refuse_generic 'parse<T>(text: str) -> T'
refuse_generic 'pass_through<T>(move x: T) -> T'
refuse_generic 'Document.visit<T>(doc: Document, move seed: T) -> T'

refuse "$(missing encode)" "$base_map"$'\n  pub fn bloodyrichtext.encode(doc: Document) -> str' "$base_tests"$'\nencode(doc)'
refuse "$(missing Document.size)" "$base_map"$'\n  pub fn bloodyrichtext.Document.size( doc: Document ) -> u64' "$base_tests"
refuse "$(missing Table.rows)" "$base_map"$'\n  pub struct bloodyrichtext.Table\n  pub fn bloodyrichtext.Table.rows( table: Table, ) -> u64' "$base_tests"
refuse 'unsupported line:   pub trait Reader' "$base_map"$'\n  pub trait bloodyrichtext.Reader' "$base_tests"
refuse 'no public reads found' '' ''
refuse "$tests calls Document.fake, which is not a public function" "$base_map" "$base_tests"$'\nDocument.fake(doc)'
refuse "$tests calls fake, which is not a public function" "$base_map" "$base_tests"$'\nbloodyrichtext.fake(doc)'

accept_line 'f(Document.new(), bloodyrichtext.Document.text(doc))'
accept_line 'let url = "https://x"; Document.text(doc)'
accept_line 'let x = "\"//"; Document.text(doc)'
accept_line 'let x = r"\"; Document.text(doc) // "'
accept_line 'let x = attr"\"//"; Document.text(doc)'
accept_line 'let x = r##""#//"##; Document.text(doc)'
accept_line "f('\"', '\\'', '\\\\', Document.text(doc), '\"')"
accept_line 'let x = "Document.fake()"; Document.text(doc) // Document.fake()'

refuse_line ''
refuse_line '// Document.text(doc)'
refuse_line 'let x = "Document.text(doc)"'
refuse_line 'let x = "\"Document.text(doc)"'
refuse_line 'let x = r"\"; let y = "Document.text(doc)"'
refuse_line 'let x = r#""Document.text(doc)"#'
refuse_line 'test "Document.text() is pure" {'
refuse_line 'myDocument.text()'
refuse_line 'other.Document.text(doc)'

refuse_literal 'let x = "open'
refuse_literal 'let x = r#"open"'
refuse_literal 'let x = """'
refuse_literal 'let x = "${f("Document.text(doc)")}"'
refuse_literal "let x = 'open"
