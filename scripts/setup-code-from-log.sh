#!/usr/bin/env bash
# Waits for a fresh Pennyloom server to print its one-time first-run setup code, then prints it.
# The arguments are the command that shows the server log, for example:
#   scripts/setup-code-from-log.sh docker logs pennyloom
#   scripts/setup-code-from-log.sh cat server.log
# Used by CI (the import benchmark, the Docker smoke test); people copy the code by hand.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "usage: setup-code-from-log.sh <command that prints the log>" >&2; exit 2; }
for _ in $(seq 1 90); do
  code="$("$@" 2>&1 | sed -n 's/^.*Pennyloom first-run setup code: \([0-9A-Z-]*\).*$/\1/p' | tail -n 1 || true)"
  if [ -n "$code" ]; then
    echo "$code"
    exit 0
  fi
  sleep 1
done
echo "no first-run setup code in the log after 90 s" >&2
exit 1
