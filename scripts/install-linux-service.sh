#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
if [[ ! -f "$root/.next/standalone/public/manifest.json" ]]; then
  echo "Run npm run deploy:build before installing the Saku service." >&2
  exit 1
fi

node_path=$(node -p 'process.execPath')
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit="$unit_dir/saku.service"
systemctl --user show-environment >/dev/null
if [[ -e "$unit" ]] || systemctl --user cat saku.service >/dev/null 2>&1; then
  echo "saku.service already exists. Restart it with systemctl --user restart saku.service." >&2
  exit 1
fi

systemd_argument() {
  local value=$1
  value=${value//\\/\\\\}
  value=${value//\"/\\\"}
  value=${value//%/%%}
  value=${value//\$/\$\$}
  printf '"%s"' "$value"
}

mkdir -p -- "$unit_dir"
cat > "$unit" <<EOF
[Unit]
Description=Saku personal budget

[Service]
ExecStart=$(systemd_argument "$node_path") $(systemd_argument "$root/scripts/start-production.mjs")
Restart=on-failure
RestartSec=5s
UMask=0077

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now saku.service
echo "Saku service installed. Run loginctl enable-linger to start it at boot without logging in."
