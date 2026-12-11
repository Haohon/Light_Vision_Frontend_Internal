# LightVision web (my-react-project)

The LightVision street-lighting dashboard: React 18, Vite 5, TanStack Query,
Zustand, Tailwind, Mapbox GL (react-map-gl). Users open it at `/v2/` on port
5174 (nginx). The `s5-web-v2` container runs `vite preview` on `dist/` (port
4200, host network). README.md and DEVELOPMENT.md are the full guides, but
DEVELOPMENT.md was written for the old server: where container names differ,
this file is right.

## Commands
node_modules exist only inside the container (a docker volume), so run
everything there. If `docker` says permission denied, wrap the command in
`sg docker -c "..."`.
- Format: `docker exec -w /app s5-web-v2 npx prettier --write <files>`
- Lint: `docker exec -w /app s5-web-v2 npx eslint <files>`
- Tests: `docker exec -w /app s5-web-v2 sh -c 'node --test test/*.test.js'`
  (one file: `node --test test/<name>.test.js`). A few timing tests fail when
  the server is busy ("2,414 heartbeat-sized rows", lantern state vs
  freshness); rerun that file alone before treating it as a real failure.
- Deploy (users see it after a reload):
  `docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh`
  It builds beside the live site and swaps it in. Undo with the same
  command plus `rollback`.
- Never run `npm run build` or `npm run verify` on this server. They start
  with `rm -rf dist`, the folder the live site serves, so /v2/ is down for
  the ~26 s the build takes. `scripts/deploy-v2.sh` can't run here either:
  the host has no node_modules and the container has no bash.
- Don't `docker restart s5-web-v2` unless asked: it reinstalls and rebuilds
  at start, so the site is down for a minute or more.

## Where things are
- Live Map (Live / Historical / Incidents): src/components/MapView.jsx, with
  its pieces in src/features/map/ (hooks/, components/) and its side panels in
  src/components/map/
- Lantern drawer: src/components/map/LanternDetailsDrawer.jsx, being split
  bit by bit (since 10 Dec 2026) into src/components/map/lanternDrawer/:
  plain-logic .js files (tab and role rules: drawerTabs.js) and Drawer*.jsx
  pieces. Before/after screenshot kit:
  /home/iotserver01/backups/drawer-split-20261210/kit/README.txt
- Analytic page (the night-operation map): src/components/StatisticMapPage.jsx
  and src/features/statmap/
- Statistic page: src/components/StatisticsPage.jsx and src/features/statistics/
- Incidents data: src/features/incidents/
- API calls: src/api/. React Query setup: src/query/queryClient.js
- Tests: test/ (node:test, no browser). Browser tests: e2e/ (Playwright)

## How we work
- Every user-requested change gets a test in test/. Use a pure-module test, or
  a source-text check for logic inside .jsx files (DEVELOPMENT.md section 9).
- Order: prettier and eslint on the files you touched, then the full test
  suite, then deploy.
- Comments explain why. For behaviour the user asked for, name the request and
  its date, e.g. `// 7 Dec 2026: no border on a picked area.`
- UI text is plain English.
- Check visual work with a screenshot from Playwright: the image
  `mcr.microsoft.com/playwright:v1.49.1-noble` run with `--network host`,
  pointed at http://127.0.0.1:5174/v2/. Fake GET /api/account/session, block
  socket.io, and answer every non-GET request with 403, so a test can never
  change live data.
- Times are Malaysia time (UTC+8). A "night" runs 19:00 to 07:00 and is named
  by its morning date. The API's morning passes (07:05 and 09:20) fill
  night_operation_lantern_daily.

## The API and the server
- The API is a separate repo: /opt/s5/staging/app/s5-api. **Read its CLAUDE.md
  before changing, testing or restarting the API.** Since 10 Dec 2026 that
  repo matches the running API's code (not yet committed).
- Live API: `s5_test-s5-api-6` (as of 10 Dec 2026; the number changes at each
  handover). Find it with
  `docker ps --filter label=com.docker.compose.service=s5-api`.
  Requests go nginx → 127.0.0.1:8181 → `s5_test-s5-api-door-1` → the API.
- Live database: `docker exec s5_test-postgres-1 psql -U postgres -d s5db`.
  Run read-only queries unless asked.
- Never `docker restart`, recreate or `compose up` the API. It has a
  zero-downtime handover, described in the API's CLAUDE.md.
- Never delete, without asking:
  - `s5_staging-postgres-1` (a copy of the old server's database);
  - stopped API containers or images kept for rollback.
- The Light Vision ingestion containers belong to another developer
  (izatdev). Leave them alone.
- Never print secrets: .env files, the JWT secret, database passwords.
- Never commit or push unless asked.
