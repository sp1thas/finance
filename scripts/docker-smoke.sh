#!/usr/bin/env bash
# Smoke test for a built Pennyloom image, run in CI on amd64 and arm64 and usable locally:
#   scripts/docker-smoke.sh pennyloom:local
# Starts the container with the hardening from docker-compose.yml (read-only root, tmpfs, no
# capabilities, no-new-privileges), then checks: healthy, non-root, the health endpoint says
# only {"ok":true}, first-run setup works with the setup code printed to the log (and not
# without it), and the data survives a container replacement.
set -euo pipefail

IMAGE="${1:?usage: docker-smoke.sh <image>}"
PORT="${SMOKE_PORT:-3999}"
NAME="pennyloom-smoke-$$"
VOLUME="pennyloom-smoke-$$"
BASE="http://127.0.0.1:${PORT}"
JAR="$(mktemp)"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
  rm -f "$JAR"
}
trap cleanup EXIT

fail() {
  echo "::error::$*"
  docker logs "$NAME" 2>&1 | tail -n 50 || true
  exit 1
}

start() {
  docker run -d --name "$NAME" \
    --read-only \
    --tmpfs /tmp:size=64m,mode=1777 \
    --tmpfs /app/.next/cache:size=64m,uid=1000,gid=1000,mode=0700 \
    --cap-drop ALL \
    --security-opt no-new-privileges:true \
    -v "$VOLUME:/data" \
    -p "127.0.0.1:${PORT}:3000" \
    "$IMAGE" >/dev/null
}

wait_healthy() {
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$NAME" 2>/dev/null || echo missing)"
    [ "$status" = "healthy" ] && return 0
    [ "$status" = "unhealthy" ] && fail "container reported unhealthy"
    sleep 2
  done
  fail "container did not become healthy in time"
}

start
wait_healthy
echo "healthy"

uid="$(docker exec "$NAME" id -u)"
[ "$uid" != "0" ] || fail "container runs as root"
echo "runs as uid $uid"

docker exec "$NAME" sh -c 'touch /app/write-test' 2>/dev/null && fail "root filesystem is writable"
echo "root filesystem is read-only"

body="$(curl -fsS "$BASE/api/health")"
[ "$body" = '{"ok":true}' ] || fail "unexpected health body: $body"
echo "health: $body"

code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")"
[ "$code" = "307" ] || fail "expected a redirect to /setup before setup, got $code"

# A fresh install prints its one-time setup code to the log (#115); setup without it is refused.
setup_code="$("$(dirname "$0")/setup-code-from-log.sh" docker logs "$NAME")" || fail "no first-run setup code in the container log"
echo "setup code printed to the log"

password="smoke-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: $BASE" -H 'content-type: application/json' \
  -d "{\"password\":\"$password\"}" "$BASE/api/auth/setup")"
[ "$code" = "403" ] || fail "setup without the setup code answered $code, expected 403"
curl -fsS -c "$JAR" -H "Origin: $BASE" -H 'content-type: application/json' \
  -d "{\"password\":\"$password\",\"code\":\"$setup_code\"}" "$BASE/api/auth/setup" >/dev/null || fail "first-run setup failed"
curl -fsS -b "$JAR" -H "Origin: $BASE" -H 'content-type: application/json' \
  -d '{"org":"Demo Bank","person":"Alex","type":"checking"}' "$BASE/api/accounts" >/dev/null || fail "creating an account failed"
echo "setup done, account created"

# Replace the container, keep the volume: the password and the account must still be there.
docker rm -f "$NAME" >/dev/null
start
wait_healthy
docker logs "$NAME" 2>&1 | grep -q "first-run setup code" && fail "a configured install printed a setup code"
location="$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/setup")"
case "$location" in */login*) ;; *) fail "setup state was lost after restart (redirect: $location)" ;; esac
created="$(curl -fsS -b "$JAR" -H "Origin: $BASE" -H 'content-type: application/json' \
  -d '{"org":"Demo Bank","person":"Alex","type":"checking"}' "$BASE/api/accounts")"
case "$created" in *'"created":false'*) ;; *) fail "account was lost after restart: $created" ;; esac
echo "data persisted across container replacement"
echo "smoke test passed"
