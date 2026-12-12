#!/bin/zsh

root=${0:A:h:h}
cd "$root/client" || exit 1
mise=$(command -v mise || echo /opt/homebrew/bin/mise)

print -r -- "$(date '+%Y-%m-%d %H:%M:%S %z') Vite starting"
"$mise" exec -- pnpm dev
exit_code=$?
print -r -- "$(date '+%Y-%m-%d %H:%M:%S %z') Vite stopped (exit code $exit_code)" >&2
exit "$exit_code"
