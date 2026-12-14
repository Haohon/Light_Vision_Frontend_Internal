# Handover: LightVision website

The project ended in December 2026. This repository is handed over as a
reference. It is complete and working, but nobody is developing it any more.

Read this first, then [DEVELOPMENT.md](DEVELOPMENT.md) for the full technical
guide. The API that this website talks to is a separate repository (see
[The API](#the-api)).

## What it is

LightVision is the dashboard for about 40,000 street lanterns in Kuala Lumpur.
It is a single-page React app served at `/v2/`. Its pages:

| Page | What it shows | Where the code is |
|---|---|---|
| Live Map | Every lantern on a map, live. Also a Historical mode (replay any night) and an Incidents mode | `src/components/MapView.jsx`, `src/features/map/`, side panels in `src/components/map/` |
| Statistic | Counts and charts: Now, 7 Nights, 30 Nights, Last Night | `src/components/StatisticsPage.jsx`, `src/features/statistics/` |
| Analytic | A map of how each night went (switch-on, faults, blackouts) | `src/components/StatisticMapPage.jsx`, `src/features/statmap/` |
| Incidents | Faults grouped into incidents | `src/components/IncidentModule.jsx`, `src/features/incidents/` |
| Maintenance, Assets, Schedules, Reports, Settings | Tickets, the lantern register, timetables, reports, accounts | `src/components/`, `src/features/` |

Stack: React 18, Vite 5, TanStack Query (server data), Zustand (screen
state), Tailwind, Mapbox GL through react-map-gl. API calls are in `src/api/`;
the query setup is `src/query/queryClient.js`.

Two conventions run through the whole code:

- All times are Malaysia time (UTC+8).
- A "night" runs from 19:00 to 07:00 and is named by its morning date. The
  API judges each night twice in the morning (07:05 and 09:20) and stores
  the result per lantern.

## How it ran at handover

- Users opened `http://<server>:5174/v2/`. nginx on port 5174 passes `/v2/`
  to the website container (port 4200), and `/api` and `/socket.io` to the
  API (through `127.0.0.1:8181`). `/` redirects to `/v2/`.
- The `s5-web-v2` container (`docker-compose-v2.yml`, image node:20-alpine)
  runs `vite preview` on `dist/` at port 4200 on the host network. Its
  `node_modules` live in a docker volume inside the container, not on the
  host.
- The live site was built from commit **61e083d** ("State as running on the
  live server"). The commits after it only tidy the code and docs and were
  not deployed. Tests and a test build pass on them, and they should behave
  the same.

## Checking a change

Run these inside the container (`docker exec -w /app s5-web-v2 ...`), or
on any machine after `npm ci`:

| Command | What it does |
|---|---|
| `npm run lint` | ESLint, no warnings allowed |
| `npm run format:check` | Prettier check (`npm run format` fixes) |
| `node --test test/*.test.js` | About 920 unit tests, no browser needed |
| `npm run e2e` | Playwright browser tests (`e2e/`) |

Many tests read source files as text and check for exact code. Some of them
find code that was split out of a big file by the comment
`Moved verbatim out of <file>.` (see `test/helpers/splitSource.js`). Keep
those comment lines when you edit the files that carry them.

Two timing tests can fail when the machine is busy (the "heartbeat-sized
rows" test and the lantern state vs freshness test). Run that file again
on its own before treating it as a real failure.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, the format check,
the unit tests, a build and the browser tests on every push.

## Deploying (only if you run the same server)

- Deploy with `docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh`.
  It builds beside the live site and swaps the new build in. Add `rollback`
  to put the previous build back.
- Never run `npm run build`, `npm run verify` or `npm run build:analyze` on
  the live server. They all rebuild `dist/`, the folder the live site is
  served from, so the site is down for the ~30 s the build takes.
- Don't `docker restart s5-web-v2`. It reinstalls and rebuilds when it
  starts, so the site is down for a minute or more.

## What the handover tidy changed

| Commit | What |
|---|---|
| 61e083d | The code exactly as it ran live (the starting point) |
| 2bcd1e7 | Stage 1: removed files nothing used (old pages, an old deploy script) |
| 0fc07ef | Stage 2: removed functions, components and constants nothing used |
| b376678 | Stage 3: comments describe the code as it is now. Dates of changes, names and "used to" history were taken out; the reasons and the field evidence behind rules were kept |
| 985f1a0 | Stage 2 follow-up: more unused code the first pass missed |

Anything removed is still in git history at 61e083d.

## Known issues and loose ends

- **Mapbox key.** `src/features/map/mapConstants.js` reads `VITE_MAPBOX_TOKEN`
  and falls back to a key written in the file; `src/components/Lanterns.jsx`
  has its own copy. These are public (`pk.`) browser keys, so they are not
  secret, but they belong to the original account. Use your own.
- **Lantern drawer split, half done.** `src/components/map/LanternDetailsDrawer.jsx`
  was being split into `src/components/map/lanternDrawer/`. About half has
  moved; the rest is still in the big file.
- **R17 is described two ways.** `src/features/map/stateDimensions.js` says the
  rule is disabled, but `src/features/map/lanternCardSummary.js` still lists it
  as a warning.
- **A controller holding the lamp off (R08)** is shown as a lantern fault in
  Historical, but as a node fault in some night counts. The cause is in the
  API (see its HANDOVER.md).
- **A browser test visits a hidden page.** The Incidents page is hidden
  (`HIDDEN_PAGES` in `src/utils/pageRoutes.js`), but the smoke test in
  `e2e/support/pages.js` still opens `/v2/incidents`, so that test is likely
  to fail.
- **Test names.** About 27 test names (strings, not comments) still contain
  dates or "user" notes from when they were written. They were left as they
  are, to avoid changing test code.

## Secrets

`.env` files are not in git. `.env.example` lists the variables
(`VITE_API_BASE`, `VITE_SOCKET_URL`, `VITE_API_PROXY_TARGET`). The website
holds no passwords; sign-in is handled by the API.

**An old `.env` is still in git history.** It was committed in 8b6007d and
2ae8d4f and removed from tracking in 4a8bab6; those commits are on GitHub.
It holds a database password (`DB_PASS`) for local scripts. That password is
not the one the live API or its databases use (checked in December 2026). If
it is still used anywhere else, for example on the previous server, change it
there.

## The API

The backend is the `staging` repository (on the server: `/opt/s5/staging`,
with the API in `app/s5-api`). It has its own HANDOVER.md, covering the data
sources, the rule engine that judges each lantern, the morning night passes
and its zero-downtime deploys.
