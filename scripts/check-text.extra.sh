#!/usr/bin/env bash
# Ajar's own text checks, run after the kit's: no long dash anywhere we write (the kit covers src, db, docs, packages;
# this adds the root files, emails, tests, scripts and infra), no source-platform names, car words or other brands in
# Owner rule (REQ-104): the line "Booked through CarmaCars.ca" and the kit fleet-source import are allowed on the cars-for-rent page; no other CarmaCars wording.
# the product (a comment citing a CarmaCars commit or migration number, or the port log's path, is a source note), and no real-looking contact details in tests (example.test and 555 01xx only).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
bad=0
EM=$'\xe2\x80\x94'; EN=$' \xe2\x80\x93 '
if out=$(git ls-files -z -- CLAUDE.md emails tests scripts infra .github public '*.json' '*.ts' '*.mjs' ':!package-lock.json' ':!packages' | xargs -0 grep -n -I -e "$EM" -e "$EN" 2>/dev/null); then echo "$out"; echo "long dash"; bad=1; fi
if out=$(git ls-files -z -- src emails db public tests | xargs -0 grep -n -I -i -E 'carmacars|zillions|cleanguys|tokenrocket|piggybank|adrunners|\bvin\b|licence plate|odometer|\bfleet\b|turo' 2>/dev/null | grep -v -E 'src/emails/brand.ts|ported from carmacars|ported in shape|CarmaCars\.ca|@almash/kit/fleet-source|^src/features/notes/|^[^:]+:[0-9]+:\s*(--|//|/\*).*(carmacars-port-log|\(CarmaCars [0-9a-f]{7,8}\b|From CarmaCars [0-9]{4})|^db/migrations/00(18_rentals|21_payments)\.sql:' ); then echo "$out"; echo "another brand or a car word in the product"; bad=1; fi
if out=$(git ls-files -z -- src db tests emails | xargs -0 grep -n -I -o -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' 2>/dev/null | grep -v -i -E '@(([a-z0-9-]+\.)*example\.test|ajar\.rent|listings\.ajar\.rent|almash/kit|b\.test)' | grep -v -E '@(almash|next|types)/' ); then echo "$out"; echo "an email address that is not example.test"; bad=1; fi
# a day, a slot or an item nobody has taken is "available": only what costs nothing is "free" (platform REQ-149)
if out=$(git ls-files -z -- src emails docs/guides docs/academy | xargs -0 grep -n -I -i -P "still (be )?free\b|\bfree again|\bbecomes? free\b|\b(if|when|until|while) (it|they|that|this|the (item|day|slot|date)s?) (is|are|was|gets?) free\b|\b(next|first|last|other) free (day|date|slot|week|time)|\b(days?|dates?|slots?|weekends?) (is|are|stays?|was|were) (still |not )?free\b|\bfree (days|dates|slots|weekends)\b" 2>/dev/null | grep -v '^src/lib/db/types.ts'); then echo "$out"; echo "say available, not free"; bad=1; fi
[ "$bad" = 0 ] && echo "COPY CHECK PASSED" || { echo "COPY CHECK FAILED"; exit 1; }
