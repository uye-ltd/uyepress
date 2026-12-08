#!/bin/zsh
set -euo pipefail

root=${0:A:h:h}
"$root/scripts/sync-frontend.sh"
cd "$root/server"
uv build
