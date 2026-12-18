#!/usr/bin/env bash
# The dev site on a public https name, for a phone to open and for the Reown allowlist to name:
# `make serve` runs this beside the server. Off unless NGROK_DOMAIN is set, in the untracked
# .envrc.local, to a static domain of the developer's ngrok account. ngrok comes from devbox, with
# the developer's auth token added once (`ngrok config add-authtoken`).
set -euo pipefail

if [ -z "${NGROK_DOMAIN:-}" ]; then
  echo "tunnel: off (set NGROK_DOMAIN in .envrc.local to serve the dev site on it)"
  exit 0
fi
# Anyone who has the domain reaches the site, and static domains are listed in the certificate
# logs: NGROK_AUTH, `user:password` (a password of 8 to 128 characters), puts a login in front of it.
# ngrok 3 takes it as a traffic policy, written where only this user can read it.
policy=()
if [ -n "${NGROK_AUTH:-}" ]; then
  file="$(mktemp)"; chmod 600 "$file"; trap 'rm -f "$file"' EXIT
  printf 'on_http_request:\n  - actions:\n      - type: basic-auth\n        config:\n          credentials:\n            - %s\n' "$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$NGROK_AUTH")" > "$file"
  policy=(--traffic-policy-file "$file")
else
  echo "tunnel: open to anyone with the domain (set NGROK_AUTH=user:password to require a login)"
fi
ngrok http --url="$NGROK_DOMAIN" "${policy[@]}" "127.0.0.1:${WC44_PORT:?}" --log stdout
