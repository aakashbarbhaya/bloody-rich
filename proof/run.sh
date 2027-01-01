#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
target=${1:-}
os=$(uname -s)
if [[ "$os" == Darwin ]]; then os=macOS; fi
platform="$os/$(uname -m)"
build=release
case "$target" in
    desktop|native) ;;
    native-asan) build=release+asan ;;
    node|bun|chrome|firefox) platform="wasm32-unknown-unknown on $platform" ;;
    desktop-x64|native-x64) platform=macOS/x86_64 ;;
    ios-sim) platform=iOS-simulator/arm64 ;;
    android) platform=Android/arm64 ;;
    linux-arm64) platform=Linux/aarch64 ;;
    linux-x64) platform=Linux/x86_64 ;;
    header-check|reads-check) build=awk ;;
    *) echo "Usage: $0 desktop|desktop-x64|native|native-x64|native-asan|node|bun|chrome|firefox|ios-sim|android|linux-arm64|linux-x64|header-check|reads-check" >&2; exit 2 ;;
esac

finished=
report() {
    local rc=$?
    # A shell killed by a signal can get here with status 0.
    if ((rc == 0)) && [[ -n "$finished" ]]; then
        echo "PASS $target $platform $build"
    else
        echo "FAIL $target $platform $build" >&2
    fi
}
trap report EXIT

# Bash does not pass on a signal sent to it alone. Forward it and wait for the child's cleanup.
forward_signals() {
    local child= received= rc=0
    trap 'received=HUP; [[ -z "$child" ]] || kill -HUP "$child" 2>/dev/null || true' HUP
    trap 'received=INT; [[ -z "$child" ]] || kill -INT "$child" 2>/dev/null || true' INT
    trap 'received=TERM; [[ -z "$child" ]] || kill -TERM "$child" 2>/dev/null || true' TERM
    "$@" &
    child=$!
    if [[ -n "$received" ]]; then kill -"$received" "$child" 2>/dev/null || true; fi
    # A trapped signal ends wait early, so wait until the child is gone.
    wait "$child" || rc=$?
    while kill -0 "$child" 2>/dev/null; do
        rc=0
        wait "$child" || rc=$?
    done
    trap - HUP INT TERM
    if [[ -n "$received" ]] && ((rc == 0)); then rc=$((128 + $(kill -l "$received"))); fi
    return "$rc"
}

# A cross-built binary must have the architecture that the PASS line names.
require_x86_64() {
    local archs
    archs=$(lipo -archs "$1")
    if [[ "$archs" != x86_64 ]]; then
        echo "$1 is $archs, expected x86_64" >&2
        return 1
    fi
}

out="dist/proof/$target"
mkdir -p "$out"
input=proof/fixture/input.json
expected=proof/fixture/expected.json
clusters=proof/fixture/clusters.json
table=proof/fixture/clusters-expected.json
editing=proof/fixture/editing.json
script=proof/fixture/editing.script
edited=proof/fixture/editing-expected.json
fixtures=("$input" "$expected" "$clusters" "$table" "$editing" "$script" "$edited")
case "$target" in
    desktop|desktop-x64)
        flags=(--offline --release)
        run=("$out/desktop")
        if [[ "$target" == desktop-x64 ]]; then
            flags+=(--target macos-x64)
            run=(arch -x86_64 "$out/desktop")
        fi
        blood build bloodyrichtext_desktop.main "${flags[@]}" -o "$out/desktop"
        if [[ "$target" == desktop-x64 ]]; then require_x86_64 "$out/desktop"; fi
        rm -f "$out/saved.json" "$out/edited.json"
        "${run[@]}" "$input" "$out/saved.json" "$clusters" "$table" "$editing" "$script" "$out/edited.json"
        cmp "$edited" "$out/edited.json"
        cmp "$expected" "$out/saved.json"
        rm -f "$out/draft.json"
        "${run[@]}" write-draft "$out/draft.json" > "$out/before.json"
        "${run[@]}" read-draft "$out/draft.json" > "$out/after.json"
        test -s "$out/before.json"
        cmp "$out/before.json" "$out/after.json"
        # A refused input must exit 1 and create nothing.
        printf '{"format":' > "$out/bad.json"
        rm -f "$out/refused.json" "$out/refused-edited.json"
        rc=0
        "${run[@]}" "$out/bad.json" "$out/refused.json" "$clusters" "$table" "$editing" "$script" "$out/refused-edited.json" 2> "$out/refused.txt" || rc=$?
        if ((rc != 1)) || [[ -e "$out/refused.json" || -e "$out/refused-edited.json" ]]; then
            echo "Bad input exited $rc or left an output file" >&2
            exit 1
        fi
        ;;
    node|bun|chrome|firefox)
        # Otherwise blood looks for wasm-ld on PATH.
        homebrew_ld=/opt/homebrew/opt/lld/bin/wasm-ld
        if [[ -z "${BLOOD_WASM_LD:-}" && -x "$homebrew_ld" ]]; then
            export BLOOD_WASM_LD="$homebrew_ld"
        fi
        blood build bloodyrichtext_bridge --offline --release --target wasm32-unknown-unknown \
            --emit cdylib -o "$out/bloodyrichtext.wasm"
        if [[ "$target" == chrome || "$target" == firefox ]]; then
            forward_signals node proof/browser.mjs "$target" "$out/bloodyrichtext.wasm" "${fixtures[@]}"
        else
            "$target" proof/cli.mjs "$out/bloodyrichtext.wasm" "${fixtures[@]}"
        fi
        ;;
    native|native-asan|native-x64|ios-sim|android)
        bash proof/native.sh "$target" "$out" "${fixtures[@]}"
        ;;
    linux-arm64|linux-x64)
        bash proof/linux/run.sh "$target" "$out"
        ;;
    header-check)
        bash proof/header-check.sh "$out"
        ;;
    reads-check)
        bash proof/reads-check.sh "$out"
        if ! blood map --sig core/ > "$out/map.txt"; then
            cat "$out/map.txt" >&2
            echo "blood map --sig core/ failed" >&2
            exit 1
        fi
        awk -f proof/reads-check.awk "$out/map.txt" core/reads_tests.blood
        ;;
esac
# An unknown name is a broken script even on a line expecting a refusal.
# Append it after all the edits so a silent no-op would pass the byte comparison.
if [[ "$target" == node || "$target" == native ]]; then
    if [[ "$target" == node ]]; then
        host=(node proof/cli.mjs "$out/bloodyrichtext.wasm")
        message="Editing script failed at line"
    else
        host=("$out/native")
        message="Unknown editing script name"
    fi
    cp "$script" "$out/unknown.script"
    printf '\nclose\r\nrefused unknown 0\n' >> "$out/unknown.script"
    rc=0
    "${host[@]}" "$input" "$expected" "$clusters" "$table" "$editing" "$out/unknown.script" "$edited" \
        2> "$out/unknown.txt" || rc=$?
    if ((rc != 1)) || ! grep -Fq "$message" "$out/unknown.txt"; then
        echo "Unknown command exited $rc without the expected script error" >&2
        exit 1
    fi
    # The text decoder must leave a leading BOM in the operation name.
    if [[ "$target" == node ]]; then
        printf '\357\273\277# comment\n' > "$out/bom.script"
        cat "$script" >> "$out/bom.script"
        rc=0
        "${host[@]}" "$input" "$expected" "$clusters" "$table" "$editing" "$out/bom.script" "$edited" \
            2> "$out/bom.txt" || rc=$?
        if ((rc != 1)) || ! grep -Fq 'Editing script failed at line 1' "$out/bom.txt"; then
            echo "Expected an invalid operation at the start of the script" >&2
            exit 1
        fi
    fi
fi

if [[ "$target" == desktop || "$target" == node || "$target" == native ]]; then
    # Change one line of the passing script. A host that silently accepts the
    # bad expectation would still produce the expected bytes.
    reject_step() {
        local match=$1 bad=$2 rc=0 message line
        BAD="$bad" awk -v match_text="$match" '
            BEGIN { if (match_text == "") { print ENVIRON["BAD"]; found = 1 } }
            !found && index($0, match_text) == 1 { print ENVIRON["BAD"]; found = 1; next }
            { print }
            END { if (!found) exit 1 }
        ' "$script" > "$out/bad-step.script"
        line=$(awk -v prefix="$match" 'index($0, prefix) == 1 { print NR; exit }' "$script")
        line=$((line + ${3:-0}))
        if [[ "$target" == desktop ]]; then
            "${run[@]}" "$input" "$out/bad-saved.json" "$clusters" "$table" "$editing" "$out/bad-step.script" \
                "$out/bad-edited.json" 2> "$out/bad-step.txt" || rc=$?
            message="Editing fixture failed at line $line"
        else
            "${host[@]}" "$input" "$expected" "$clusters" "$table" "$editing" "$out/bad-step.script" "$edited" \
                2> "$out/bad-step.txt" || rc=$?
            message="Editing script failed at line $line"
        fi
        if ((rc != 1)) || ! grep -Eq "$message([^0-9]|$)" "$out/bad-step.txt"; then
            echo "Expected the host to reject ${bad%% *} at line $line (exit $rc)" >&2
            cat "$out/bad-step.txt" >&2
            exit 1
        fi
    }
    reject_step 'clip fragment ' 'clip fragment wrong'
    reject_step 'clip html ' 'clip html wrong'
    reject_step 'clip text ' 'clip text wrong'
    reject_step 'cliplosses unsafe_url' 'cliplosses unsafe_url=1 unknown_node=1'
    reject_step 'cliplosses - unknown_mark' 'cliplosses - unknown_node=2,unknown_mark=1,unknown_block=3'
    reject_step 'select h o 4 p o 3' $'select h o 4 p o 3\ncopy 0' 1
    reject_step 'cut' 'cut extra'
    reject_step 'unclip' 'unclip extra'
    reject_step 'unclip' $'unclip\nclip text ATag' 1
    reject_step 'offer clip' 'offer clip extra'
    reject_step 'paste fragment -' 'paste html -'
    reject_step 'paste html script' 'paste html -'
    reject_step 'import script' 'import - <script>x</script>'
    reject_step 'export text - F' 'export text - wrong'
    reject_step 'export html unknown_mark' 'export html - <p>A<strong>B</strong> CTag</p><hr><p>Card</p><p>Yes</p><p>No</p>'
    reject_step 'reject 400 paste' 'reject 22 paste'
    reject_step 'reject 404 cut' 'reject 401 cut'
    reject_step 'reject 903 import' "$(sed -n 's/^reject 903 import/reject 902 import/p' "$script")"
    # Require each field independently, including byte mismatches of equal length.
    reject_step 'copy 1' 'copy'
    reject_step 'clip text ing' 'clip text abcdefg'
    reject_step 'cliplosses unsafe_url' 'cliplosses - -'
    reject_step 'cliplosses unsafe_url' 'cliplosses unsafe_url=1 - extra'
    reject_step 'unclip' $'unclip\ncliplosses - -' 1
    reject_step 'unclip' $'unclip\nclip text' 1
    reject_step 'unclip' $'unclip\noffer clip' 1
    reject_step 'offer clip' 'offer other'
    reject_step 'paste fragment -' 'paste fragment - extra'
    reject_step 'export text - F' 'export text - X'
    reject_step 'export html - ' 'export html - wrong'
    reject_step 'reject 404 cut' 'reject 404 cut extra'
    reject_step 'reject 404 paste' 'reject 404 paste extra'
    reject_step '' 'create b'
    reject_step '' "docid $(printf '%0257d' 0)"
    reject_step '' 'docids missing'
    reject_step 'change 0 115 64' 'change 0 115 63'
    reject_step 'event 3 ' 'event 3 0 115 63 composition 51'
    reject_step '' 'drain 1 0'
    reject_step 'event 1 ' 'noevent 1'
    reject_step 'status edited ' 'status edited none none 0'
    reject_step '' 'timing off -'
    reject_step 'due 1600 ' 'due 1600 1 1601'
    reject_step 'save 1 ' 'save 2 1 0 120'
    reject_step 'nosave nothing' 'nosave pending'
    reject_step 'finish 1 ' 'finish 1 confirmed r1 0'
    reject_step 'draft 0 124 ' 'draft 0 124 0'
    reject_step 'copy 0 128 ' 'copy 0 128 c1 0'
    # Keep every other field valid. A host must compare each one, even
    # when dropping that comparison would leave identical final bytes.
    for bad in 'docids ' 'other 0 0 1' 'timing unknown' 'timing off extra' 'timing 1 - extra' \
        'change 0 0 0 extra' 'noevent 1 extra' 'drain 0 1 extra' \
        'status confirmed none none 0 extra' 'due 1 00 -' 'due 1 0 0' 'due 1 0 - extra' \
        'nosave nothing extra' 'finish 9 confirmed r9 0 extra' 'draft 0 0 1 extra' 'copy 0 0 c1 1 extra'; do
        reject_step '' "$bad"
    done
    reject_step 'create b' 'create a'
    reject_step 'docid café' 'gone'
    # Drain must use the supplied clock. Check its deadline before
    # deliberately failing on the next line.
    reject_step 'event 5102 ' $'drain 1 5102\ndue 5102 0 5152\ndue 5152 0 5152' 2
    reject_step 'docids résumé' 'docids'
    reject_step 'docids résumé' 'docids résumé 二'
    for bad in 'change 1 115 64' 'change 0 116 64'; do
        reject_step 'change 0 115 64' "$bad"
    done
    for bad in 'event 1 1 1 0 command 1' 'event 1 0 2 0 command 1' 'event 1 0 1 1 command 1' \
        'event 1 0 1 0 redo 1' 'event 1 0 1 0 command 1 extra'; do
        reject_step 'event 1 ' "$bad"
    done
    for bad in 'status confirmed none unsaved 0' 'status edited error unsaved 0' 'status edited none unsaved 1'; do
        reject_step 'status edited ' "$bad"
    done
    reject_step 'due 1600 ' 'due 1600 0 1600'
    for bad in 'save 1 2 0 120' 'save 1 1 1 120' 'save 1 1 0 121' 'save 1 1 0 120 extra'; do
        reject_step 'save 1 ' "$bad"
    done
    reject_step 'finish 1 ' 'finish 1 confirmed r1 01'
    # An absent token is a dash. A blank field is a malformed script,
    # even when the empty value would give exactly the requested status.
    for bad in 'restart unknown rev 0' 'reject 23 restart saved  0' 'base other' 'base ""' 'base - extra' \
        'reject 1 draftwrite local -' 'draftwrite unknown -' 'reject 803 draftrestore local 1' \
        'readonly 1 extra' 'composing 0 extra' 'reject 22 unknown'; do
        reject_step '' "$bad"
    done
    reject_step 'base v1' 'base -'
    reject_step 'draftcheck local ' 'reject 24 draftcheck local  notes copy1'
    reject_step 'draftcheck local ' 'reject 20 draftcheck local café  copy1'
    reject_step 'draftcheck local ' 'reject 23 draftcheck local café notes '
    reject_step 'reject 22 redo' 'reject 22 unknown'
    reject_step 'reject 22 run insert_text 0' 'reject 22 run insert_text 1 x'
    reject_step 'restart saved v1 ' 'restart saved - 6200'
    reject_step 'restart saved v1 ' $'restart unsaved v1 6200\ndue 7200 1 7201' 1
    reject_step 'base v1' 'base v2'
    reject_step 'rebase v2 ' 'rebase v2 1'
    reject_step 'undraft' 'undraft extra'
    reject_step 'readonly 1' 'readonly 2'
    reject_step 'composing 1' 'composing 0'
    reject_step 'draftwrite local ' 'draftwrite local ""'
    reject_step 'draftrestore local ' 'draftrestore local +6210'
    reject_step 'draftrestore local ' $'draftrestore local 6211\ndue 6259 0 6260' 1
    for bad in 'original café notes copy1 current' 'local other notes copy1 current' 'local café other copy1 current' \
        'local café notes copy2 current' 'local café notes copy1 stale' 'local café notes copy1 current extra'; do
        reject_step 'draftcheck local ' "draftcheck $bad"
    done
    reject_step 'reject 13 restart ' 'reject 23 restart saved - 6200'
    reject_step 'reject 23 finish ' 'reject 13 finish 13 confirmed -'
    reject_step 'reject 23 copy ' 'reject 13 copy 1 0 -'
    reject_step 'reject 23 rebase ' 'reject 13 rebase ""'
    reject_step 'reject 24 draftwrite ' 'reject 23 draftwrite local ""'
    reject_step 'reject 24 draftcheck ' 'reject 23 draftcheck local "" notes copy1'
    reject_step 'reject 801 draftrestore ' 'reject 803 draftrestore plain 6208'
    reject_step 'reject 22 undo' 'reject 22 undo extra'
    # A restart waits for the event that precedes it.
    reject_step 'reject 702 restart ' 'reject 700 restart unsaved v1 6201'
    reject_step 'reject 702 restart ' 'restart unsaved v1 6201'
    # Each call is refused here for another reason than a read-only session.
    reject_step 'refused toggle_mark 1' 'reject 22 run toggle_mark 1'
    for bad in begin undo redo; do
        reject_step 'update k' "reject 22 $bad"
    done
    reject_step 'rejected host ' 'reject 22 host {'
fi
if [[ "$target" == node || "$target" == native ]]; then
    for bad in 'revision 1 none' 'revision 0 command' 'revision 0 transaction' 'revision 0 none extra' \
        'policies 1 0' 'policies 0 1' 'policy 0 0 0' 'policy 4294967296 0' \
        'session a extra' 'session c' 'gone' 'saved {}' 'nolink extra' 'link 0 0' \
        'rejected other {' 'rejected host '; do
        reject_step '' "$bad"
    done
    reject_step 'free' 'free extra'
    reject_step 'gone' 'gone extra'
    # Return to A immediately so that later assertions cannot mask a host
    # that silently recreated the freed B.
    reject_step 'gone' $'session b\nsession a'
    reject_step 'saved ' "$(awk '/^saved / { sub(/format/, "FORMAT"); print; exit }' "$script")"
    for bad in 'nolink' 'link 1 8 /café' 'link 2 7 /café' 'link 2 8 /caffi' 'link 2 8 /x'; do
        reject_step 'link 2 8 /café' "$bad"
    done
    update=$(awk '/^host 0 / { print; exit }' "$script")
    reject_step 'host 0 ' "host 1 ${update#host 0 }"
    reject_step 'host 0 ' "host 00 ${update#host 0 }"
    # A correct script still fails if the expected final document is wrong.
    rc=0
    "${host[@]}" "$input" "$expected" "$clusters" "$table" "$editing" "$script" "$editing" \
        2> "$out/wrong-save.txt" || rc=$?
    if ((rc != 1)) || grep -Fq "Editing script failed at line" "$out/wrong-save.txt"; then
        echo "Expected a final byte mismatch after the script (exit $rc)" >&2
        exit 1
    fi
fi
# A correct bridge passes even if a host has lost a check. Give the native host one mistake of a
# bridge at a time. The Node and browser hosts do the same themselves.
if [[ "$target" == native ]]; then
    cc=${CC:-clang}
    if ! command -v "$cc" >/dev/null; then cc=cc; fi
    "$cc" -std=c11 -O2 -Wall -Wextra -Werror -pthread -DFAULTY_BRIDGE proof/native.c \
        -I"$out" -L"$out" -lbloodyrichtext "-Wl,-rpath,$PWD/$out" -o "$out/faulty"
    "$out/faulty" "${fixtures[@]}" 0
    # Each row names the mistake, then the failed check after "=", or the call, its status, the
    # status wanted and the line of the script it must stop at.
    while read -r number call got wanted step; do
        rc=0
        "$out/faulty" "${fixtures[@]}" "$number" 2> "$out/fault.txt" || rc=$?
        found=$(< "$out/fault.txt")
        if [[ "$call" == = ]]; then
            call="failed: $got${wanted:+ $wanted}${step:+ $step}" got= step=
        else
            call="_$call(" got=" returned $got (expected $wanted)"
        fi
        if [[ -n "$step" ]]; then
            line=${found#*failed at line } line=${line%%[!0-9]*}
            [[ "$(sed -n "${line:-0}p" "$script")" == "$step" ]] || found=
        fi
        if ((rc != 1)) || [[ "$found" != *"$call"*"$got"* ]]; then
            echo "Mistake $number of the bridge exited $rc, not at: $call$got $step" >&2
            cat "$out/fault.txt" >&2
            exit 1
        fi
    done << 'FAULTS'
1 copy 1 2
2 cut 1 2
3 clip 1 2
4 clip_losses 1 2
5 clip_discard 1 2
6 paste 1 2
7 import_html 1 2
8 export_length 1 2
9 export 1 2
10 clip 2 25
11 clip 26 25
12 clip 5 2
14 clip_losses 2 5
15 clip_losses 2 5
16 clip_losses 26 5
17 clip_losses 26 5
18 clip_losses 1 5
19 clip_losses 1 5
20 clip 5 26
21 clip_discard 26 1
22 paste 5 25
23 paste 5 13
24 paste 2 5
25 paste 22 5
26 paste 404 5
27 paste 900 2
28 paste 900 2
29 paste 900 22
30 paste 900 22
31 paste 1 13
32 paste 1 13
33 import_html 2 901
34 import_html 2 902
35 import_html 902 5
36 import_html 1 5
37 export_length 2 25
39 export 5 25
40 export 2 5
41 export 5 2
43 export 1 5
44 paste 1 13
45 paste 404 25
46 import_html 903 902
47 import_html 900 901
48 paste 1 404
51 = present == expected
52 = !lengths[0] && !lengths[1] && !lengths[2]
53 = !empty.part[2].n
54 clip 5 26
55 cut 401 22
56 cut 401 404
57 = composing == (i == 1)
58 clip 2 26
59 clip 1 5
60 = p[i] == 0xa5
61 = out.len == n
62 = actual.n == expected.n && (!actual.n || !memcmp(actual.p, expected.p, actual.n))
63 clip_losses 2 26
64 = !memcmp(again.losses, clip->losses, sizeof again.losses)
65 paste 404 900
66 paste 404 900
67 paste 406 900
68 clip 26 5
69 = memcmp(&before.anchor, &after.anchor, sizeof before.anchor) == 0
70 clip 26 5
71 = memcmp(&before.anchor, &after.anchor, sizeof before.anchor) == 0
72 clip 26 5
73 = memcmp(&before.anchor, &after.anchor, sizeof before.anchor) == 0
74 = present == expected
75 = !lengths[0] && !lengths[1] && !lengths[2]
76 = lengths[0]
77 = out.len == n
78 = bytes[i] == 0xa5
79 = bytes[i] == 0xa5
80 = composing == (i == 1)
100 clip 1 25
103 clip 1 25
108 clip 1 25
110 export_length 1 25
111 export_length 1 25
113 export_length 1 25
118 export_length 1 25
120 export 1 25
121 export 1 25
123 export 1 25
128 export 1 25
200 clip 5 26 reject 22 cut
201 = bytes[i] == 0xa5
202 clip 5 26 copy 1
203 clip 5 26 unclip
204 paste 404 1 paste html script=1
205 paste 404 1 paste text -
206 = bytes[i] == 0xa5
207 = bytes[i] == 0xa5
208 export 1 5 export text - ing\nBL
209 = memcmp(&before.anchor, &after.anchor, sizeof before.anchor) == 0
FAULTS
fi
finished=1
