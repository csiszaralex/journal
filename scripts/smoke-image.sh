#!/usr/bin/env bash
# Smoke-test a built journal image: the web container answers /api/health and
# serves no entry data without a session, and the worker container boots and
# is still running ten seconds later.
# Lint, typecheck and `next build` can all pass while the image breaks at
# runtime (a bundled dependency or a native module), so CI runs this before
# it pushes the image.
#
# Usage: scripts/smoke-image.sh <image>
set -euo pipefail

image="${1:?usage: scripts/smoke-image.sh <image>}"
web="journal-smoke-web-$$"
worker="journal-smoke-worker-$$"

# Placeholder values only. Env validation is skipped, and the fresh database
# has no push subscriptions, so the worker never signs a push with the keys.
env_args=(
  -e DATABASE_URL=file:/data/journal.db
  -e AUTH_SECRET=smoke-test-placeholder-not-a-secret
  -e AUTH_URL=http://localhost:3000
  -e ALLOWED_EMAIL=smoke@example.com
  -e VAPID_PUBLIC_KEY=smoke-placeholder
  -e VAPID_PRIVATE_KEY=smoke-placeholder
  -e VAPID_SUBJECT=mailto:smoke@example.com
  -e SKIP_ENV_VALIDATION=1
)

cleanup() { docker rm -f "$web" "$worker" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
  echo "smoke: FAIL: $1" >&2
  for c in "$web" "$worker"; do
    echo "--- logs: $c" >&2
    docker logs "$c" 2>&1 | tail -30 >&2 || true
  done
  exit 1
}

docker run -d --name "$web" "${env_args[@]}" "$image" >/dev/null
docker run -d --name "$worker" "${env_args[@]}" "$image" node dist/worker/index.js >/dev/null

# Web: the same request the compose healthcheck makes, from inside the container.
web_ok=0
for _ in $(seq 1 30); do
  if docker exec "$web" curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    web_ok=1
    break
  fi
  sleep 1
done
[ "$web_ok" = 1 ] || fail "web did not answer /api/health within 30s"
echo "smoke: web answers /api/health"

# Auth: an RSC request without a session must not carry entry data. Seed a
# canary entry and a session (the first page render runs the migrations), then
# ask for the pages that show the entry the way a client-side navigation would:
# without the session cookie the canary must be absent, with it present. The
# second half proves the probe can see the data at all.
canary="SMOKE-CANARY-$$"
token="smoke-session-$$"
docker exec "$web" curl -sS http://127.0.0.1:3000/ >/dev/null
docker exec -e CANARY="$canary" -e TOKEN="$token" "$web" node -e '
  const db = new (require("better-sqlite3"))(process.env.DATABASE_URL.replace("file:", ""));
  db.pragma("foreign_keys = OFF");
  db.prepare("INSERT INTO entries (id, created_at, current_version_id) VALUES (?, ?, ?)").run("smoke-entry", Date.now(), "smoke-version");
  db.prepare("INSERT INTO entry_versions (id, entry_id, version_number, entry_date, text, edited_at, kind) VALUES (?, ?, 1, ?, ?, ?, ?)")
    .run("smoke-version", "smoke-entry", "2026-05-01", process.env.CANARY, Date.now(), "daily");
  db.prepare("INSERT INTO user (id, email) VALUES (?, ?)").run("smoke-user", "smoke@example.com");
  db.prepare("INSERT INTO session (sessionToken, userId, expires) VALUES (?, ?, ?)").run(process.env.TOKEN, "smoke-user", Date.now() + 3600000);
' || fail "could not seed the canary entry"
# AUTH_URL is http, so Auth.js uses the cookie name without the __Secure- prefix.
for path in "/?date=2026-05-01" "/entry/smoke-entry" "/entry/smoke-entry/history"; do
  # -L follows Next's _rsc cache-busting redirect. Bodies are captured first:
  # under pipefail, `curl | grep -q` fails on curl's SIGPIPE exactly when grep
  # finds the canary, which would hide the leak.
  body=$(docker exec "$web" curl -sSL -H "RSC: 1" "http://127.0.0.1:3000$path") || fail "RSC request failed: $path"
  [[ "$body" == *"$canary"* ]] && fail "RSC request without a session returned entry data: $path"
  body=$(docker exec "$web" curl -sSL -H "RSC: 1" -H "Cookie: authjs.session-token=$token" "http://127.0.0.1:3000$path") || fail "RSC request failed: $path"
  [[ "$body" == *"$canary"* ]] || fail "RSC request with a session did not return the entry: $path"
done
echo "smoke: entry data only with a session"

# Worker: it opens no port, so check it booted and did not exit.
sleep 10
[ "$(docker inspect -f '{{.State.Running}}' "$worker")" = true ] || fail "worker exited"
docker logs "$worker" 2>&1 | grep -q '"evt":"worker.boot"' || fail "worker never logged worker.boot"
echo "smoke: worker booted and is running"
