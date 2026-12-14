# S5 IoT Lighting — web frontend (LightVision)

The LightVision street-lighting dashboard: the live map, Historical and
Incidents views, Statistics, the Analytic night map, Reports, Maintenance,
Assets and Schedules. React 18, Vite, Tailwind and Mapbox GL, served at
`/v2/` against the `s5-api` backend.

**The project ended in December 2026. Start with [HANDOVER.md](HANDOVER.md)**:
what the system is, how it ran, and the loose ends. The full technical guide
is [DEVELOPMENT.md](DEVELOPMENT.md).

## Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:4200/v2/ (proxies `/api` to the API) |
| `npm run lint` | ESLint, no warnings allowed |
| `npm run format` | Format with Prettier (`format:check` only checks) |
| `npm test` | Unit tests (`test/`) |
| `npm run e2e` | Browser tests (`e2e/`, Playwright) |

On the live server, deploy only with
`docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh`. Never run
`npm run build` there: it starts by deleting `dist/`, the folder the live site
is served from.

## What is where

| Path | Contents |
|---|---|
| `src/` | The app: `components/` (pages and shared UI), `features/` by area, `api/`, `utils/` |
| `public/` | Static files: logo, Kuala Lumpur area boundaries, the tab icon |
| `test/`, `e2e/` | Unit tests and browser tests |
| `scripts/` | `deploy-v2-container.sh`, the live deploy |
| `docker-compose-v2.yml` | The `s5-web-v2` container that serves the site on :4200 |
| `.github/workflows/` | CI: lint, format check, tests, build, browser tests |
| `dist/`, `.e2e-dist/`, `.e2e-record-dist/`, `test-results/` | Generated output (ignored by git) |
