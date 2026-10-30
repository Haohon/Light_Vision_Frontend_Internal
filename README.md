# S5 IoT Lighting — web frontend (v2)

The LightVision street-lighting dashboard: the live map, Historical and
Incidents views, Statistics, Reports, Maintenance, Assets and Schedules. React 18,
Vite, Tailwind and Mapbox GL, served at `/v2/` against the `s5-api` backend.

**Full guide: [DEVELOPMENT.md](DEVELOPMENT.md)** — topology, deploying, the data
layer, the map subsystem, known issues and troubleshooting.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:4200/v2/ (proxies `/api` to the API) |
| `npm run lint` | ESLint, no warnings allowed |
| `npm run format` | Format with Prettier (`format:check` only checks) |
| `npm test` | Unit tests (`test/`) |
| `npm run e2e` | Browser tests (`e2e/`, Playwright) |
| `scripts/deploy-v2.sh` | **Deploy on the server**: build, swap in, check the live site |

On the server, deploy only with `scripts/deploy-v2.sh`. `npm run build` starts
by deleting `dist/`, which is the folder the live site is served from.

## What is where

| Path | Contents |
|---|---|
| `src/` | The app: `components/` (pages and shared UI), `features/` by area, `api/`, `utils/` |
| `public/` | Static files: logo, Kuala Lumpur area boundaries, the tab icon |
| `test/`, `e2e/` | Unit tests and browser tests |
| `scripts/` | `deploy-v2.sh` |
| `docker-compose-v2.yml` | The `s5-web-v2` container that serves the site on :4200 |
| `.github/workflows/` | CI: lint, format check, tests, build, browser tests |
| `dist/`, `.e2e-dist/`, `.e2e-record-dist/`, `test-results/` | Generated output (hidden in VS Code, ignored by git) |
