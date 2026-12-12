#!/bin/sh
# Renders /config.js from the APP_<KEY> variables listed in config-keys.json (set-but-empty counts as set).
# Same output as renderRuntimeConfig in scripts/runtime-config.ts.
set -eu

keys_file=/etc/uyepress/config-keys.json
target=/usr/share/nginx/html/config.js

json=$(jq -n -c -S --slurpfile keys "$keys_file" '
  env as $env
  | reduce $keys[0][] as $key ({};
      if $env | has("APP_" + $key) then .[$key] = $env["APP_" + $key] else . end)
')
# Escape `<` so a value cannot close the surrounding script element.
printf 'window.__APP_CONFIG__ = %s;\n' "$(printf '%s' "$json" | sed 's/</\\u003c/g')" > "$target"
