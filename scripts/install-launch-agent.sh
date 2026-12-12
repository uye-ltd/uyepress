#!/bin/zsh
set -euo pipefail

root=${0:A:h:h}
label=dev.uyepress.local
port=8010
agent="$HOME/Library/LaunchAgents/$label.plist"
log_dir="$HOME/Library/Logs/Uyepress"
server="$root/server/.venv/bin/uvicorn"
if [[ ! -x "$server" ]]; then
  echo "Missing $server; run 'uv sync --all-groups --locked' in server first." >&2
  exit 1
fi
mkdir -p "$HOME/Library/LaunchAgents" "$log_dir"

# The server runs in server/ and reads secrets (bot token, deadwax keys) from server/.env.
# Non-secret settings exported while installing are persisted in the agent environment,
# e.g. UYEPRESS_SCHEDULER__INTERVAL_SECONDS=10 ./scripts/install-launch-agent.sh
xml_escape() {
  local value=$1
  value=${value//&/&amp;}
  value=${value//</&lt;}
  value=${value//>/&gt;}
  print -r -- "$value"
}
optional_env=""
for name in ${(ko)parameters[(I)UYEPRESS_*]} ${(ko)parameters[(I)APP_*]}; do
  [[ ${(tP)name} == *export* && -n "${(P)name}" ]] || continue
  if [[ $name == *(TOKEN|KEY|SECRET|PASSWORD)* ]]; then
    echo "Skipping $name: put secrets in $root/server/.env instead." >&2
    continue
  fi
  optional_env+="
    <key>$name</key><string>$(xml_escape "${(P)name}")</string>"
done

cat > "$agent" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array>
    <string>$server</string>
    <string>app.main:create_app</string>
    <string>--factory</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>$port</string>
  </array>
  <key>WorkingDirectory</key><string>$root/server</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>$optional_env
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$log_dir/server.log</string>
  <key>StandardErrorPath</key><string>$log_dir/server-error.log</string>
</dict></plist>
PLIST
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
launchctl kickstart "gui/$(id -u)/$label"
for attempt in {1..30}; do
  if curl --noproxy '*' --fail --silent --show-error --output /dev/null "http://127.0.0.1:$port/live" 2>/dev/null; then
    echo "uyepress is available at http://127.0.0.1:$port/"
    echo "Installed $agent"
    exit 0
  fi
  sleep 1
done
echo "uyepress did not respond at http://127.0.0.1:$port/live after 30 seconds." >&2
tail -n 30 "$log_dir/server-error.log" >&2 || true
exit 1
