# Learnings

## Blood 0.0.26

- Put the pin in `workspace.blood` and set both `caps` and `test_caps` to `[]` on the core member. A test providing `std.sys.Host` to call `std.sys.Fs.exists` is refused by `blood test`. Caller-supplied services are separate, so also inspect the library signatures for host `needs` rows.
- Keep invariant-bearing fields private. A free helper in the type's home namespace can construct and mutate it across files. Private companion methods are file-local. Check with `blood test` and `blood check`.
- A string slice borrows its source. Use `s[a..b].clone()` for retained fragments. Omitting the copy produces `view_escapes`, and calling `.to_owned()` directly on the slice produced `dot_call`. Run `blood test -k overlapping` to exercise the split and join paths.
- `std.json.Pull` defaults to replacing lone surrogates. Use `.Reject`, compare raw keys with `std.json.key_eq` to catch escaped duplicates, and check `at_end()` after the root. Run `blood test core/codec/decode_tests.blood`.
- `Pull.next_field_key` and `Pull.peek_kind` look at the first byte of the value at most, so `{"extra":` yields a key. `Pull.skip_value` validates the whole value, including UTF-8, escapes, number grammar and the 128-container limit, without recursion or allocation. Run `blood test -k 'malformed values'`.
- `Pull.read_str_raw` validates like `read_str` but borrows the input. Compare its result with `std.json.key_eq`, since the slice keeps its escapes. Both avoid the heap for text up to 23 bytes. Only `read_str` allocates for longer text. Run `blood test -k 'spelled with escapes'`.
- Assertions inside test helpers trap on failure unless wired to the test assertion service. Give helpers `needs { std.r#test.Asserts }` for assertion diagnostics. Check a temporary mismatch with `blood test -k 'duplicate keys'`.
