#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
# Compose uses our explicit env file, never backend/.env or frontend/.env.
unset SOALKU_DEMO_DB_PASSWORD SOALKU_DEMO_JWT_SECRET COMPOSE_PROJECT_NAME COMPOSE_FILE
if [ ! -f .env.local ]; then
  node -e 'const { randomBytes } = require("node:crypto"); console.log("SOALKU_DEMO_DB_PASSWORD="+randomBytes(24).toString("hex")+"\nSOALKU_DEMO_JWT_SECRET="+randomBytes(32).toString("base64"))' > .env.local
fi
compose=(docker compose --project-name soalku-demo-local --env-file .env.local -f compose.yaml)
"${compose[@]}" up -d --build --wait
"${compose[@]}" exec -T frontend node /demo/seed.mjs
printf '\nDemo lokal: http://127.0.0.1:15173/\n'
