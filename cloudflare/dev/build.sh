#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
revision="${CF_PAGES_COMMIT_SHA:-$(git rev-parse HEAD)}"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Expected a Git commit SHA for the dev deployment." >&2
  exit 1
fi

export VITE_CONTACT_TEST_MODE=true
export VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA

npm ci --prefix frontend --no-audit --no-fund
npm --prefix frontend run lint
npm --prefix frontend run build
cp cloudflare/dev/_routes.json cloudflare/dev/_headers frontend/dist/
sed "s/__DEV_COMMIT_SHA__/$revision/" cloudflare/dev/worker.mjs > frontend/dist/_worker.js
node --test cloudflare/dev/worker.test.mjs
