#!/bin/sh
# Renders the nginx conf and /config.js from the APP_<KEY> variables listed in config-keys.json (set-but-empty counts as set).
# Same output as renderRuntimeConfig in scripts/runtime-config.ts.
set -eu

keys_file=/etc/uyepress/config-keys.json
out=/tmp/nginx
target=$out/config.js

# Everything generated lives under /tmp (tmpfs), so the image runs with a read-only root filesystem.
mkdir -p "$out/conf"
# Only these variables are substituted; nginx's own $variables stay untouched.
envsubst '${API_UPSTREAM} ${NGINX_RESOLVER}' < /etc/uyepress/default.conf.template > "$out/conf/default.conf"

json=$(jq -n -c -S --slurpfile keys "$keys_file" '
  env as $env
  | reduce $keys[0][] as $key ({};
      if $env | has("APP_" + $key) then .[$key] = $env["APP_" + $key] else . end)
')
# Escape `<` so a value cannot close the surrounding script element.
printf 'window.__APP_CONFIG__ = %s;\n' "$(printf '%s' "$json" | sed 's/</\\u003c/g')" > "$target"
