#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
revision="${CF_PAGES_COMMIT_SHA:-$(git rev-parse HEAD)}"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Expected a Git commit SHA for the Pages deployment." >&2
  exit 1
fi

test_site_key=1x00000000000000000000AA
if [[ "${CF_PAGES:-}" == 1 ]]; then
  if [[ ! "${VITE_TURNSTILE_SITE_KEY:-}" =~ ^0x[[:alnum:]_-]+$ ]]; then
    echo "Set the project's Turnstile site key before deploying to Pages." >&2
    exit 1
  fi
else
  export VITE_TURNSTILE_SITE_KEY="${VITE_TURNSTILE_SITE_KEY:-$test_site_key}"
fi

npm ci --prefix api --no-audit --no-fund
npm ci --prefix frontend --no-audit --no-fund
npm --prefix api run type-check
npm --prefix frontend run lint
npm --prefix frontend run build
cp cloudflare/dev/_routes.json cloudflare/dev/_headers frontend/dist/
node cloudflare/dev/build-worker.mjs "$revision"
node --test cloudflare/dev/worker.test.mjs
