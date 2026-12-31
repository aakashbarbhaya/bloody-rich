# Add the bridge constants inside the guard of Blood's generated header.
# Read status.blood first. Refuse to silently lose a constant or the guard.
NR == FNR {
    if ($0 ~ /^[ \t]*\/\// || $0 !~ /(^|[^A-Za-z0-9_])const([^A-Za-z0-9_]|$)/) next
    if ($0 !~ /^[ \t]*((priv|pub)[ \t]+)?const[ \t]+[A-Z][A-Z0-9_]*:[ \t]*(i32|u32)[ \t]*=[ \t]*(0|[1-9][0-9]*)[ \t]*$/) {
        print FILENAME ":" FNR ": unsupported constant: " $0 > "/dev/stderr"
        failed = 1
        exit 1
    }
    sub(/^.*const[ \t]+/, "")
    name = value = $0
    sub(/:.*/, "", name)
    sub(/.*=[ \t]*/, "", value)
    sub(/[ \t]+$/, "", value)
    constants[++count] = "#define BLOODYRICHTEXT_" name " " value
    next
}
/^#endif .*BLOODYRICHTEXT_H/ {
    for (i = 1; i <= count; i++) print constants[i]
    print ""
    emitted++
}
{ print }
END {
    if (failed) exit 1
    if (!count || emitted != 1) {
        print "header.awk: expected constants and one BLOODYRICHTEXT_H guard" > "/dev/stderr"
        exit 1
    }
}
