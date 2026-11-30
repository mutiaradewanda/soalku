#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# 1. Ensure PostgreSQL container is running
if ! docker info >/dev/null 2>&1; then
  echo "Starting Docker Desktop..."
  open -a Docker
  for _ in $(seq 1 30); do
    if docker info >/dev/null 2>&1; then
      break
    fi
    sleep 2
  done
fi

if ! docker ps --format '{{.Names}}' | grep -qx 'soalku-postgres'; then
  echo "Starting soalku-postgres container..."
  docker start soalku-postgres >/dev/null
fi

for _ in $(seq 1 20); do
  if docker exec soalku-postgres pg_isready -U soalku -d soalku >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

# 2. Load backend environment variables
if [[ ! -f "$ROOT_DIR/backend/.env" ]]; then
  echo "Missing backend/.env. Copy backend/.env.example to backend/.env first."
  exit 1
fi

set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/backend/.env"
set +a

# 3. Start backend & frontend together
BACKEND_PID=""
cleanup() {
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo ""
    echo "Stopping backend (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "Starting SoalKu Backend on http://localhost:8080 ..."
(
  cd "$ROOT_DIR/backend"
  exec java -jar "$ROOT_DIR/backend/web-api/target/web-api-0.0.1-SNAPSHOT.jar"
) &
BACKEND_PID=$!

echo "Waiting for backend healthcheck..."
for _ in $(seq 1 30); do
  if curl -fsS http://localhost:8080/actuator/health >/dev/null 2>&1; then
    echo "Backend is healthy!"
    break
  fi
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "Backend exited unexpectedly."
    exit 1
  fi
  sleep 1
done

echo "Starting SoalKu Frontend on http://localhost:5173 ..."
cd "$ROOT_DIR/frontend"
npm run dev
