#!/usr/bin/env bash
# Puts the sync server on Fly.io, or updates it. Safe to run again: it creates only what is missing (the app, its
# volume, the server password), then deploys and checks the server answers.
# Usage: scripts/deploy-fly.sh [--private] <app> [region]     app: a free name of your choice (Fly's are global); region: fly.toml's
# The password goes to the Keychain on macOS (service "Annoto sync", account <app>.fly.dev); elsewhere it is printed once.
# --private: no public address; devices reach the server over the organization's WireGuard network (fly.private.toml).
#   Needs ANNOTO_DOMAIN (the name devices use), CADDY_DNS (your DNS provider's module, github.com/caddy-dns/<name>) and
#   the ACME_DNS secret (that provider's block, keys included): the TLS certificate comes from a DNS challenge.
set -euo pipefail
cd "$(dirname "$0")/.."

PRIVATE=false
if [ "${1:-}" = --private ]; then
  PRIVATE=true
  shift
fi

APP="${1:-$(sed -n 's/^app = "\(.*\)"$/\1/p' fly.toml)}"
REGION="${2:-$(sed -n 's/^primary_region = "\(.*\)"$/\1/p' fly.toml)}"
ORG="${FLY_ORG:-personal}"
VOLUME=annoto_data
HOST="$APP.fly.dev"
KEYCHAIN_SERVICE="Annoto sync"
SMOKE_TRIES="${SMOKE_TRIES:-20}"
SMOKE_WAIT="${SMOKE_WAIT:-3}"

say() { printf '%s\n' "$*"; }
# Whether a word is in fly's answer. The answer is read whole first: `fly … | grep -q` lets grep quit early, fly dies of
# SIGPIPE, and with pipefail the found word reads as missing (a new password would replace the one in use).
has_word() { grep -qw -- "$1" <<<"$2"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

[ -n "$APP" ] || fail "no app name. Usage: scripts/deploy-fly.sh [--private] <app> [region] (pick a free name: Fly's are global)"

command -v fly >/dev/null || fail "flyctl is not installed: https://fly.io/docs/flyctl/install/"
if $PRIVATE; then
  [ -n "${ANNOTO_DOMAIN:-}" ] || fail "--private needs ANNOTO_DOMAIN: the name devices reach the server at"
  [ -n "${CADDY_DNS:-}" ] || fail "--private needs CADDY_DNS: your DNS provider's Caddy module (github.com/caddy-dns/<name>)"
fi
fly auth whoami >/dev/null 2>&1 || fail "not signed in to Fly. Run: fly auth login"

# 1. The app. Names are global: one taken by someone else fails here, with Fly's message.
if awk -v app="$APP" 'NR > 1 && $1 == app { found = 1 } END { exit !found }' <<<"$(fly apps list)"; then
  say "✓ app $APP"
else
  fly apps create "$APP" --org "$ORG"
fi

# 2. The volume: the vault is one SQLite file on it.
if has_word "$VOLUME" "$(fly volumes list --app "$APP")"; then
  say "✓ volume $VOLUME"
else
  fly volumes create "$VOLUME" --app "$APP" --region "$REGION" --size 1 --yes
fi

# 3. The server password, set once. Through stdin, so it never shows in the process list.
password=""
if command -v security >/dev/null; then
  password="$(security find-generic-password -s "$KEYCHAIN_SERVICE" -a "$HOST" -w 2>/dev/null || true)"
fi
secrets="$(fly secrets list --app "$APP")"
if has_word ANNOTO_PASSWORD "$secrets"; then
  say "✓ server password"
else
  password="$(openssl rand -base64 24)"
  printf 'ANNOTO_PASSWORD=%s\n' "$password" | fly secrets import --app "$APP" --stage
  if command -v security >/dev/null; then
    # ponytail: -w puts the password on this Mac's process list for an instant; security has no stdin option.
    security add-generic-password -U -s "$KEYCHAIN_SERVICE" -a "$HOST" -w "$password"
    say "✓ server password saved in the Keychain ($KEYCHAIN_SERVICE, $HOST)"
  else
    say "Server password (save it now, it is not shown again): $password"
  fi
fi

# 4. Deploy: one machine, since the vault is one file on one volume.
url="https://$HOST"
hint=""
reach=()
if $PRIVATE; then
  has_word ACME_DNS "$secrets" || fail "set ACME_DNS first: the block for your DNS provider from \
https://github.com/caddy-dns/$CADDY_DNS, keys included, saved in a file:
  fly secrets set --stage --app $APP ACME_DNS=\"\$(cat acme-dns.txt)\""
  fly deploy --app "$APP" --config fly.private.toml --ha=false --build-target with-caddy --build-arg "CADDY_DNS=$CADDY_DNS" \
    --env "ANNOTO_DOMAIN=$ANNOTO_DOMAIN" --flycast --no-public-ips
  # Columns: version │ address │ type │ …
  ips_of() { fly ips list --app "$APP" | awk -F'│' -v type="$1" '$3 ~ type { gsub(/ /, "", $2); print $2 }'; }
  # deploy --flycast allocates the private address only for an app with no address at all: one that had public
  # ones gets it here, before they go.
  [ -n "$(ips_of private)" ] || fly ips allocate-v6 --private --app "$APP" >/dev/null
  for ip in $(ips_of public); do
    fly ips release "$ip" --app "$APP"
  done
  flycast="$(ips_of private)"
  flycast="${flycast%%$'\n'*}"
  url="https://$ANNOTO_DOMAIN"
  hint="Point an AAAA record for $ANNOTO_DOMAIN to $flycast (once)."
  say "✓ no public address. $hint"
  say "  Each device joins the WireGuard network: fly wireguard create <org> <region> <device> <device>.conf, then import the file in the WireGuard app."
  # Checked at the private address itself: a lookup before the AAAA record exists is cached as "no such name" (up to
  # the zone's negative TTL), and the name then fails on this computer after the record is added.
  reach=(--resolve "$ANNOTO_DOMAIN:443:[$flycast]")
  hint="Is this computer on the WireGuard network? The first certificate can take a few minutes: run this again."
else
  fly deploy --app "$APP" --ha=false
fi

# 5. The server answers: 401 without the password, 200 with it.
status=""
for _ in $(seq "$SMOKE_TRIES"); do
  status="$(curl -s "${reach[@]+"${reach[@]}"}" -o /dev/null -w '%{http_code}' "$url/api/rev" || true)"
  [ "$status" = 401 ] && break
  sleep "$SMOKE_WAIT"
done
[ "$status" = 401 ] || fail "$url/api/rev answered '$status', not 401. ${hint:+$hint }Check: fly logs --app $APP"
if [ -n "$password" ]; then
  answer="$(printf 'user = ":%s"\n' "$password" | curl -fsS "${reach[@]+"${reach[@]}"}" --config - "$url/api/rev")" ||
    fail "$url refused the saved password. Check: fly secrets list --app $APP"
  say "✓ $url answers: $answer"
else
  say "✓ $url answers (the password is not on this computer, so only the sign-in was checked)"
fi
say "In Annoto: Settings › Sync, server $url."
