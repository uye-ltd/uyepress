#!/bin/zsh
set -euo pipefail

root=${0:A:h:h}
cd "$root/client"
if command -v pnpm >/dev/null 2>&1; then
  pnpm build
else
  mise exec -- pnpm build
fi

# FastAPI generates /config.js from APP_* variables; the build output holds only static files.
mkdir -p "$root/server/src/app/frontend"
rsync -a --delete "$root/client/dist/" "$root/server/src/app/frontend/"
