# Compare the public reads in `blood map --sig core/` (first file) with the
# qualified calls in the read test (second file). A read is a public function
# whose first parameter is a plain borrow of one of the package's public types.
function complain(text) { print "reads-check: " text > "/dev/stderr"; failed = 1 }

# The parameters that constructors take: plain data to copy, or the content
# that a value stores. Add a shape only for a constructor. Any other function fails the check,
# which cannot see what it reads.
function constructs(params) {
    return params ~ /^((, )?[a-z0-9_]+: (str|bool|i64|u8|u64|\[u8\]))*\)/ ||
        params ~ /^move [a-z0-9_]+: (str|Vec<Value>|Vec<\(str, Value\)>)\) -> Value( |$)/ ||
        params ~ /^move [a-z0-9_]+: Option<Language>\) -> Step$/ ||
        params ~ /^move [a-z0-9_]+: Document\) -> EditorState$/ ||
        params ~ /^move fragment: Fragment\) -> Document$/ ||
        params ~ /^(move document: Document, )?move registry: Registry\) -> Editor$/
}

# Drop the comment and empty the literals of one line. Refuse a literal that
# stays open, a block string, and an interpolation, which can hold code.
function code(line,    out, rest, hashes, size) {
    while (match(line, /\/\/|["']/)) {
        out = out substr(line, 1, RSTART - 1)
        rest = substr(line, RSTART)
        if (rest ~ /^\/\//) return out
        size = 0
        if (rest ~ /^"/ && out ~ /(^|[^A-Za-z0-9_])r#*$/) {
            hashes = out
            sub(/^.*r/, "", hashes)
            size = index(substr(rest, 2), "\"" hashes)
            if (size) size += 1 + length(hashes)
        } else if (match(rest, /^("([^"\\]|\\.)*"|'([^'\\]|\\.[^']*)')/) && substr(rest, 1, RLENGTH) !~ /\$\{/) size = RLENGTH
        if (!size) { complain(FILENAME ":" FNR ": cannot scan a literal: " $0); return out }
        out = out "\"\""
        line = substr(rest, size + 1)
    }
    return out line
}

FILENAME == ARGV[1] {
    gsub(/bloodyrichtext\./, "")
    # A signature that spans source lines keeps its inner spaces and last comma.
    gsub(/\( /, "("); gsub(/,? \)/, ")")
    # Generic types and functions match neither pattern and are refused.
    if ($0 ~ /^  pub (struct|enum) [A-Za-z0-9_.]+$/) types[$3] = 1
    else if ($0 ~ /^  pub fn [A-Za-z0-9_.]+\(/) functions[++count] = substr($0, 10)
    else if ($0 !~ /^$|^core\/.*\.blood:$|^  pub const |^  impl (Eq|Ord|Show) for /) complain("unsupported line: " $0)
    next
}
{
    rest = code($0)
    gsub(/\.\.=?/, " ", rest) # A range may touch the call that bounds it.
    while (match(rest, /(^|[^A-Za-z0-9_.])(bloodyrichtext|[A-Z][A-Za-z0-9_]*)(\.[A-Za-z0-9_]+)*\.[a-z_][a-z0-9_]*\(/)) {
        name = substr(rest, RSTART, RLENGTH - 1)
        rest = substr(rest, RSTART + RLENGTH)
        sub(/^[^A-Za-z]/, "", name)
        sub(/^bloodyrichtext\./, "", name)
        called[name] = 1
    }
}
END {
    for (i = 1; i <= count; i++) {
        name = params = functions[i]
        sub(/\(.*/, "", name)
        sub(/^[^(]*\(/, "", params)
        known[name] = 1
        type = params
        named = sub(/^(mut )?[a-z0-9_]+: /, "", type)
        sub(/[,)].*/, "", type)
        if (params ~ /(^|, )mut [a-z0-9_]+: /) continue
        if (named && type in types) {
            reads++
            if (!(name in called)) complain("public read " name " is not called by its qualified name in " ARGV[2])
        } else if (!constructs(params)) {
            complain("unsupported public function (see constructs in proof/reads-check.awk): " functions[i])
        }
    }
    for (name in called) {
        owner = name
        if (!sub(/\.[^.]*$/, "", owner)) owner = ""
        if (!(name in known) && (owner == "" || owner in types)) complain(ARGV[2] " calls " name ", which is not a public function")
    }
    if (!reads) complain("no public reads found")
    exit failed
}
