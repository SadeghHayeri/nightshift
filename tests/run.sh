#!/bin/bash
# Runs the Python tests at the same time: each one has its own service and its own home folder.
cd "$(dirname "$0")/.." || exit 1
python3 - <<'P' | xargs -P "${JOBS:-4}" -I{} sh -c 'python3 -m unittest "{}" >"${TMPDIR:-/tmp}/ns-$$.log" 2>&1 && echo "ok    {}" || { echo "FAIL  {}"; cat "${TMPDIR:-/tmp}/ns-$$.log"; rm -f "${TMPDIR:-/tmp}/ns-$$.log"; exit 1; }; rm -f "${TMPDIR:-/tmp}/ns-$$.log"'
import re
for name in ("test_server", "test_move"):
    kind = None
    for line in open("tests/%s.py" % name):
        m = re.match(r"class (\w+)|    def (test_\w+)", line)
        if m:
            kind = m[1] or kind
            if m[2]:
                print("tests.%s.%s.%s" % (name, kind, m[2]))
P
