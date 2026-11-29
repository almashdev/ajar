# The public Actions log must never show table data (CarmaCars 411ae7e7). A database error can carry the offending value
# ("literal: ...", "DETAIL: Key (email)=(x) already exists", "Failing row contains (...)"): keep the first words, hide the value.
s/(literal: ).*/\1(value hidden: the public log never shows table data)/
s/^(DETAIL: +).*/\1(value hidden: the public log never shows table data)/
s/(psql:[^ ]*:[0-9]+: DETAIL: +).*/\1(value hidden: the public log never shows table data)/
s/(Failing row contains ).*/\1(value hidden)/
