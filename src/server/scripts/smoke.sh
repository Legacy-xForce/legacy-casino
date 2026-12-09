#!/bin/sh
# Builds the image and boots it against an empty database: migrations, /health and a refused request.
set -eu
cd "$(dirname "$0")/../../.."
name=casino-smoke
cleanup() {
  docker rm -f "$name-api" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup
docker build -q -f src/server/Dockerfile -t "$name" . >/dev/null
docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=casino postgres:17-alpine >/dev/null
until docker exec "$name-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done
docker run -d --name "$name-api" --network "$name" -p 127.0.0.1::3000 \
  -e DATABASE_URL="postgresql://postgres:smoke@$name-db:5432/casino?schema=public" "$name" >/dev/null
base="http://$(docker port "$name-api" 3000/tcp | head -n 1)"
if ! curl -sf --retry 30 --retry-delay 1 --retry-all-errors "$base/health"; then
  docker logs "$name-api"
  exit 1
fi
echo
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/api/v1/me")" = 401
docker exec "$name-api" node dist/reconcile.js
docker exec "$name-api" node dist/flows.js >/dev/null
echo 'image ok'
