#!/bin/zsh
set -euo pipefail

root=${0:A:h:h}
label=dev.uyepress.vite.local
agent="$HOME/Library/LaunchAgents/$label.plist"
log_dir="$HOME/Library/Logs/Uyepress"
runner="$root/scripts/run-vite.sh"
mise=$(command -v mise || echo /opt/homebrew/bin/mise)

if [[ ! -x "$runner" || ! -x "$mise" || ! -x "$root/client/node_modules/.bin/vite" ]]; then
  echo "Vite prerequisites are missing; run 'mise install' and 'mise exec -- pnpm install --frozen-lockfile' in client." >&2
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents" "$log_dir"
cat > "$agent" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$runner</string></array>
  <key>WorkingDirectory</key><string>$root/client</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$log_dir/vite.log</string>
  <key>StandardErrorPath</key><string>$log_dir/vite-error.log</string>
</dict></plist>
EOF

launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
for attempt in {1..5}; do
  if launchctl bootstrap "gui/$(id -u)" "$agent"; then
    break
  fi
  if (( attempt == 5 )); then
    echo "Could not register $label with launchctl." >&2
    exit 1
  fi
  sleep 1
done
for attempt in {1..30}; do
  if curl --noproxy '*' --fail --silent --show-error --output /dev/null http://127.0.0.1:8011/ 2>/dev/null; then
    echo "Vite is available at http://127.0.0.1:8011/"
    echo "Installed $agent"
    exit 0
  fi
  sleep 1
done
echo "Vite did not respond at http://127.0.0.1:8011/ after 30 seconds." >&2
tail -n 30 "$log_dir/vite-error.log" >&2 || true
exit 1
