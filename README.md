# My Portfolio Website

My personal portfolio uses React, TypeScript, Tailwind CSS and React Router. It supports French and English, light and dark modes, and a contact form.

## Run locally

```bash
nvm install
nvm use
make dev-setup
npm run dev # Or make dev
```

Open `http://localhost:5173`. Vite forwards `/api/*` to Fastify on `127.0.0.1:4000`. You can also start each process separately with `make dev-frontend` and `make dev-api`.

Contact uses Cloudflare's development test widget when `VITE_TURNSTILE_SITE_KEY` is unset. Export `RESEND_API_KEY` in the API process to send a real test email. The API returns `503` until an email provider is configured. The automated contact tests use local Turnstile and Resend fixtures.

## Cloudflare deployment

| Environment | Git branch | Pages project | URL |
| --- | --- | --- | --- |
| Production | `main` | `mywebsite-prod` | <https://marinbecker.me> |
| Development | `dev` | `mywebsite-dev` | <https://dev.marinbecker.me> |

Both projects build from the repository root with `bash cloudflare/dev/build.sh` and publish `frontend/dist`. The build installs from the npm lockfiles, checks the code and bundles `_worker.js`. `_routes.json` sends `/api` and `/api/*` to the Worker. Pages serves the HTML, JavaScript, CSS and images directly. The browser loads Geologica, Nunito and JetBrains Mono from Google Fonts. React Router handles page navigation. The production aliases `www` and `v2` use the same project.

Squarespace is the domain registrar. Cloudflare hosts the authoritative DNS, signs its records with DNSSEC and manages the public HTTPS certificates. The historical `v1.marinbecker.me` site still runs on Scaleway. Its static files are in `frontend/dist_v1`.

### Contact API

- `GET /api/health` reports the environment and deployed Git revision.
- `POST /api/contact` uses the request schema shared with Fastify. The Worker limits each visitor to three attempts per 15 minutes using its `CONTACT_LIMITS` D1 binding and checks each Turnstile token against the requesting hostname. Resend sends a notification to `contact@marinbecker.me` and a confirmation in the visitor's language. Squarespace Email Forwarding routes incoming mail to the configured mailbox.

Each Pages project has its own Turnstile widget, D1 database and rate-limit secret. Use `cloudflare/dev/contact-rate-limit.sql` to initialize a new database. Set `VITE_TURNSTILE_SITE_KEY` for the frontend build and store `TURNSTILE_SECRET_KEY`, `CONTACT_RATE_LIMIT_KEY` and `RESEND_API_KEY` as runtime secrets in Cloudflare. Production uses `SITE_ENVIRONMENT=production`. The development hostname is the default when `CONTACT_HOSTNAME` is unset. The public apex is indexable and the Pages fallback and development URLs carry `noindex`.

## Tests

```bash
bash cloudflare/dev/build.sh
npm --prefix api run test:coverage
npm --prefix api run build
npm ci --prefix e2e --no-audit --no-fund
npm --prefix e2e exec -- playwright install chromium
npm --prefix e2e test
```

GitHub Actions runs the API, Pages build, Worker and browser tests. `Deployment checks` waits for Pages to serve the pushed commit and checks the home and contact pages on that environment's `DEPLOYMENT_URL`. Cloudflare's Git integration publishes the deployment.

`Production health` checks the public pages, the Worker health endpoint and Turnstile rejection twice an hour on GitHub Actions' best-effort schedule. It can also be run manually from `main`. To check the delivery status of existing contact emails, configure `RESEND_MONITOR_API_KEY` in the GitHub `main` environment with a separate Resend key that can list sent emails.

### Image assets

Homepage illustrations use checked-in WebP variants at 768px and 1536px. Keep the preload's `imagesizes` and `imagesrcset` consistent with `Home.tsx` to avoid duplicate downloads. The browser tests enforce a 260 KB budget for both homepage images on a 390px, 2x screen.
