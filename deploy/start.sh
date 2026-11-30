#!/bin/bash
# The container's start. Without ANNOTO_DOMAIN: the server alone on $HOST:$PORT, behind the host's TLS. With it: the
# server on loopback behind Caddy, which holds the certificate for that domain (Caddyfile; the image's with-caddy
# target). Either process stopping stops the container, so the host restarts it. Both run as the node user.
set -euo pipefail
# A Fly volume mounts owned by root: hand /data to the node user before dropping root.
mkdir -p /data && chown node:node /data
as_node=(setpriv --reuid=node --regid=node --init-groups)

if [ -z "${ANNOTO_DOMAIN:-}" ]; then exec "${as_node[@]}" node dist-server/serve.js; fi

fail() { echo "Error: $*" >&2; exit 1; }
command -v caddy >/dev/null || fail "ANNOTO_DOMAIN is set, but this image has no Caddy. Build the with-caddy target (see the Dockerfile)."
[ -n "${ACME_DNS:-}" ] || fail "ANNOTO_DOMAIN is set, but ACME_DNS is not: the DNS provider block that gets the certificate (deploy/Caddyfile)."

trap 'kill $(jobs -p) 2>/dev/null; wait; exit 0' TERM INT
HOST=127.0.0.1 "${as_node[@]}" node dist-server/serve.js &
# HOME is still root's after setpriv: Caddy keeps its own files on the volume instead.
XDG_DATA_HOME=/data XDG_CONFIG_HOME=/data "${as_node[@]}" caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
wait -n
# shellcheck disable=SC2046 # one word per child pid
kill $(jobs -p) 2>/dev/null || true
exit 1
