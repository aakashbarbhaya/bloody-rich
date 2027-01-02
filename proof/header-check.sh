#!/usr/bin/env bash
set -euo pipefail
out=$1

guard_open='#ifndef BLOODYRICHTEXT_H'
guard_close='#endif /* BLOODYRICHTEXT_H */'

# Feed status.blood lines and a generated header (one line per further argument) to header.awk.
header() {
    local constants=$1
    shift
    printf '%s\n' "$@" > "$out/generated.h"
    printf '%s\n' "$constants" | awk -f proof/header.awk - "$out/generated.h"
}

# The define must sit inside the include guard, not just somewhere in the file.
accept_constant() {
    header "$1" "$guard_open" "$guard_close" > "$out/combined.h"
    if ! awk -v want="$2" -v guard="$guard_close" \
        '$0 == want { seen = 1 } $0 == guard { inside = seen } END { exit !inside }' "$out/combined.h"; then
        echo "header.awk did not emit '$2' inside the guard for: $1" >&2
        return 1
    fi
}

refuse() {
    if header "$@" > /dev/null 2> "$out/error.txt"; then
        echo "header.awk accepted: $*" >&2
        return 1
    fi
    if ! [[ -s "$out/error.txt" ]]; then
        echo "header.awk refused without a message: $*" >&2
        return 1
    fi
}

refuse_constant() {
    refuse "$1" "$guard_open" "$guard_close"
}

accept_constant 'priv const OK: i32 = 1' '#define BLOODYRICHTEXT_OK 1'
accept_constant 'pub const OK: i32 = 1' '#define BLOODYRICHTEXT_OK 1'
accept_constant 'const MARK_BOLD: u32 = 0' '#define BLOODYRICHTEXT_MARK_BOLD 0'
accept_constant $'// const OLD: str = "x"\npriv const OK: i32 = 1' '#define BLOODYRICHTEXT_OK 1'
refuse_constant 'priv const OK: i32 = ERROR'
refuse_constant 'priv const OK: i32 = 010'
refuse_constant 'priv const OK: u64 = 1'
refuse_constant 'const OK = 1'
refuse_constant 'pub const OK: i32 = 1 + 1'
refuse_constant $'priv const OK: i32 = 1\nconst\tBAD'
refuse_constant '// no constants at all'
refuse 'priv const OK: i32 = 1' "$guard_open"
refuse 'priv const OK: i32 = 1' "$guard_open" "$guard_close" "$guard_close"

# Check the real table as well, including any newly added declarations.
header "$(cat bridge/status.blood)" "$guard_open" "$guard_close" > "$out/combined.h"
for pair in 'INVALID_UNIT 7' 'INVALID_DIRECTION 8' 'UNIT_UTF16 1' 'UNIT_SCALARS 2' \
    'DIRECTION_FLOOR 1' 'DIRECTION_CEIL 2' 'DIRECTION_PREVIOUS 3' 'DIRECTION_NEXT 4' \
    'DECODE_BLOCK_TOO_DEEP 127' 'DECODE_UNEXPECTED_MEMBER 128' 'DECODE_NEWER_VERSION 129' 'DECODE_OLDER_VERSION 130' 'EDIT_UNRECOGNIZED_BLOCK 206' \
    'INVALID_BLOCK_TYPE 17' 'DECODE_INVALID_ATTRIBUTE 131' 'DECODE_INVALID_CONTENT 132' 'EDIT_NOT_ALLOWED 207' \
    'COMMAND_SET_BLOCK_TYPE 12' 'COMMAND_INSERT_DIVIDER 13' 'COMMAND_INSERT_PARAGRAPH 14' \
    'COMMAND_INDENT 15' 'COMMAND_OUTDENT 16' 'COMMAND_TOGGLE_TASK 17' \
    'NO_LINK 18' 'INVALID_FEATURE 19' 'COMMAND_DISABLED 408' 'COMMAND_INSERT_LINK 18' 'COMMAND_START_BULLET_LIST 19' \
    'INVALID_DOCUMENT_ID 20' 'INVALID_OUTCOME 21' 'READ_ONLY 22' 'INVALID_HOST_REVISION 23' 'INVALID_ACCOUNT_ID 24' \
    'INVALID_FLAVOUR 25' 'NO_CLIP 26' 'PASTE_TOO_LARGE 900' 'HTML_TOO_LARGE 901' 'HTML_NOT_UTF8 902' 'HTML_TOO_DEEP 903' \
    'FLAVOUR_FRAGMENT 1' 'FLAVOUR_HTML 2' 'FLAVOUR_TEXT 4' 'LOSS_RECORD_BYTES 52' \
    'DRAFT_TOO_LARGE 800' 'DRAFT_NOT_A_DRAFT 801' 'DRAFT_UNSUPPORTED_VERSION 802' 'DRAFT_MALFORMED 803' \
    'VERDICT_CURRENT 1' 'VERDICT_STALE 2' 'VERDICT_FOREIGN 3' \
    'SAVE_PENDING 700' 'SAVE_CONFLICTED 701' 'SAVE_NOT_CURRENT 702' \
    'SAVE_NOTHING_TO_SAVE 703' \
    'STATUS_CONFIRMED 1' 'STATUS_EDITED 2' 'STATUS_PENDING 3' \
    'STATUS_LOCAL_DRAFT 4' 'STATUS_FAILED 5' 'STATUS_CONFLICTED 6' \
    'FAILURE_NONE 0' 'FAILURE_ERROR 1' 'FAILURE_TIMEOUT 2' \
    'FAILURE_INTERRUPTED 3' \
    'WARNING_NONE 0' 'WARNING_DRAFT_ONLY 1' 'WARNING_UNSAVED 2' \
    'OUTCOME_CONFIRMED 1' 'OUTCOME_ERROR 2' 'OUTCOME_TIMEOUT 3' \
    'OUTCOME_INTERRUPTED 4' 'OUTCOME_CONFLICTED 5' \
    'ORIGIN_NONE 0' 'ORIGIN_COMMAND 1' 'ORIGIN_TRANSACTION 2' 'ORIGIN_COMPOSITION 3' \
    'ORIGIN_UNDO 4' 'ORIGIN_REDO 5' 'ORIGIN_HOST 6' 'FEATURE_BOLD 1' \
    'FEATURE_ITALIC 2' 'FEATURE_UNDERLINE 4' 'FEATURE_STRIKETHROUGH 8' 'FEATURE_CODE 16' \
    'FEATURE_LINK 32' 'FEATURE_HEADING 64' 'FEATURE_QUOTE 128' 'FEATURE_CODE_BLOCK 256' \
    'FEATURE_DIVIDER 512' 'FEATURE_BULLET_LIST 1024' 'FEATURE_NUMBERED_LIST 2048' 'FEATURE_TASK_LIST 4096' \
    'BLOCK_BULLET 5' 'BLOCK_NUMBERED 6' 'BLOCK_TASK 7' \
    'BLOCK_PARAGRAPH 1' 'BLOCK_QUOTE 2' 'BLOCK_CODE 3' 'BLOCK_DIVIDER 4' 'BLOCK_HEADING_1 11' 'BLOCK_HEADING_6 16'; do
    grep -Fxq "#define BLOODYRICHTEXT_$pair" "$out/combined.h"
done
if grep -E '^#define BLOODYRICHTEXT_([^ ]+ (109|113|119|120)$|DECODE_UNSUPPORTED_VERSION |DECODE_UNKNOWN_(BLOCK|ATTRIBUTE|MARK) )' "$out/combined.h"; then
    echo 'Retired status in generated header' >&2
    exit 1
fi
