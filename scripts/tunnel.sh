#!/usr/bin/env bash
# The dev site on a public https name, for a phone to open and for the Reown allowlist to name:
# `make serve` runs this beside the server. Off unless NGROK_DOMAIN is set, in the untracked
# .envrc.local, to a static domain of the developer's ngrok account. ngrok is the developer's own
# install, with its auth token added once (`ngrok config add-authtoken`): it is not in devbox,
# because nixpkgs marks it unfree and CI installs devbox's packages.
set -euo pipefail

if [ -z "${NGROK_DOMAIN:-}" ]; then
  echo "tunnel: off (set NGROK_DOMAIN in .envrc.local to serve the dev site on it)"
  exit 0
fi
if ! command -v ngrok >/dev/null; then
  echo "tunnel: ngrok is not on PATH; install it to serve https://$NGROK_DOMAIN"
  exit 0
fi
exec ngrok http --url="$NGROK_DOMAIN" "127.0.0.1:${WC44_PORT:?}" --log stdout
