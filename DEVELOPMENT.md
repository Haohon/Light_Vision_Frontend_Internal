# S5 IoT Lighting — LightVision web frontend: developer guide

How the LightVision web frontend (this repo, `/opt/s5/my-react-project`) is
built, tested and deployed, and the parts of the server a frontend change
touches. For what the system is, how it ran at handover and the loose ends,
read [HANDOVER.md](HANDOVER.md) first.

> Scope: the frontend. The API (`s5-api`) is a separate repo, checked out at
> `/opt/s5/staging`, with the API code in `app/s5-api`. Read that repo's
> HANDOVER.md before changing, testing or restarting the API.

---

## 1. System topology

Users open **`http://<server>:5174/v2/`**. Nginx on port 5174 routes by path:

```
                          http://<server>:5174   (nginx)
                                   │
        ┌──────────────────┬───────┴─────────┬────────────────────┐
      /v2/               /api/          /socket.io/                /
        │                  │                 │                     │
        ▼                  ▼                 ▼                     ▼
  127.0.0.1:4200     127.0.0.1:8181 ◄────────┘              127.0.0.1:4100
    s5-web-v2        s5-5174-to-test-relay                  s5-v1-redirect
   (this repo:       (TCP relay)                            (302 → /v2/)
    vite preview           │
    of dist/)              ▼
                     127.0.0.1:8182  s5_test-s5-api-door-1
                     (the API's front door: passes each connection to the
                      API copy holding the lead; holds requests up to 30 s
                      while one copy hands over to the next)
                           │
                           ▼
                     s5-api, the copy holding the lead (s5_test-s5-api-<n>)
                           │
          Postgres s5db, Kafka (heartbeats), MQTT (lantern commands),
          SELMOS vendor feed
```

### Containers

| Container | Image | Network / port | Role |
|---|---|---|---|
| `s5-web-v2` | `node:20-alpine` | host network, :4200 | **This repo.** `vite preview` of `dist/` |
| `s5-5174-to-test-relay` | `node:20-alpine` | host network, 127.0.0.1:8181 | Relays 8181 → 8182. Nginx (port 5174) and this container's proxy setting use 8181 |
| `s5_test-s5-api-door-1` | `s5-api-door-node:20-alpine` | 127.0.0.1:8182 | The API's front door (`door/door.mjs` in the API repo) |
| `s5_test-s5-api-<n>` | `s5_staging-s5-api:<tag>` | internal :8081 | REST API + Socket.IO. `<n>` changes at each handover; find the live copy with `docker ps --filter label=com.docker.compose.service=s5-api` |
| `s5_test-postgres-1` | `postgres:16` | 127.0.0.1:5435 | Live database `s5db` |
| `s5-v1-redirect` | `node:20-alpine` | host network, 127.0.0.1:4100 and :4101 | The old V1 site is retired; this answers every request with a redirect to `/v2/` |

- `s5-web-v2` comes from `docker-compose-v2.yml` in this repo. The API stack
  is compose project `s5_test`, built from the compose files in
  `/opt/s5/staging` (its `docker-compose.test.yml` exists only on the server,
  not in git).
- The relay and the redirect are standalone containers, in no compose file.
  If the server is rebuilt they must be recreated by hand.
- Nginx also listens on port 5180 with the same routes, except that `/api/`
  and `/socket.io/` go straight to the door on 127.0.0.1:8182.
- Other containers on the host are not part of this frontend:
  `s5_staging-postgres-1` (127.0.0.1:5434) is a copy of the previous
  server's database, **not** the live one; stopped `s5_test-s5-api-*` copies
  and older API images are kept for rollback; the Kafka, MQTT relay and
  `lightvision-*` ingestion containers belong to the API side or to a separate
  ingestion team (see the API repo's HANDOVER.md). Leave them alone unless you
  are taking over that part too.

---

## 2. Deploying the frontend

### How the live site is served

`s5-web-v2` mounts this repo at `/app` and keeps `node_modules` in a docker
volume (`my-react-project_s5-web-v2-node-modules`). The host has no
`node_modules`, so run every npm/npx command inside the container:
`docker exec -w /app s5-web-v2 <command>`.

At container start it runs
`npm ci --include=dev && npm run build && npm run preview -- --host 0.0.0.0 --port 4200`.
After that, `vite preview` serves whatever is in `dist/`. Editing source
changes nothing users see until you deploy.

### Deploy

```bash
docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh            # build, swap in, check
docker exec -w /app s5-web-v2 sh scripts/deploy-v2-container.sh rollback   # put the previous build back
```

`scripts/deploy-v2-container.sh` is plain `sh` (the container has no bash or
curl). It:

- builds into `dist-next/` at low priority and swaps it in for `dist/` only
  when the build is complete (two renames), so the site never serves half a
  build;
- copies over asset files younger than 7 days, so a tab opened before the
  deploy still finds its lazy chunks by their old names;
- keeps the build it replaced in `node_modules/.cache/v2-previous` for
  `rollback`. The container's `npm ci` at start clears that folder, so after a
  container restart there is nothing to roll back to;
- ends by checking that `http://127.0.0.1:4200/v2/` serves the new bundle. It
  prints `built` and `served` and exits with an error if they differ.

Users get the new version on their next page reload.

Before a deploy, in this order: Prettier and ESLint on the files you touched,
then the full unit test suite (section 9).

```bash
docker exec -w /app s5-web-v2 npx prettier --write <files>
docker exec -w /app s5-web-v2 npx eslint <files>
docker exec -w /app s5-web-v2 sh -c 'node --test test/*.test.js'
```

### Never on the live server

- **`npm run build` or `npm run verify`.** The build script starts with
  `rm -rf dist`, the folder the live site serves, so `/v2/` is down for the
  half-minute the build takes.
- **`npm run build:analyze`.** It builds straight into the live `dist/`,
  skipping the swap.
- **`docker restart s5-web-v2`** (or recreating it). It reinstalls and
  rebuilds at start, so the site is down for a minute or more, and the
  rollback copy is lost.

`vite.config.js` sets `base: '/v2/'` and `emptyOutDir: false`, so a plain
`vite build` into `dist/` keeps the older hashed assets. The deploy script
builds into its own folder instead.

### Environment

`docker-compose-v2.yml` gives the container these settings. The app code
reads only `VITE_API_BASE`, `VITE_SOCKET_URL` and `VITE_MAPBOX_TOKEN`; they
are fixed into the bundle when the deploy script builds inside the container.
The rest configure the dev and preview servers.

| Variable | Value in compose | Meaning |
|---|---|---|
| `VITE_API_BASE` | `/api` | REST prefix (same origin, through nginx) |
| `VITE_SOCKET_URL` | `/` | Socket.IO origin |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:8181` | Where the dev and preview servers proxy `/api` and `/socket.io`. Unset, `vite.config.js` falls back to `http://localhost:8282` |
| `VITE_DEV_SERVER_HOST` | `0.0.0.0` | Dev server host |
| `VITE_DEV_SERVER_PORT` | `4200` | Dev server port |
| `VITE_DEV_SERVER_HMR_CLIENT_PORT` | `5174` | HMR port seen by the browser |
| `VITE_DISABLE_HMR` | `"true"` | HMR off in the container |
| `VITE_MAPBOX_TOKEN` | *(not set)* | Mapbox key. Unset, the code falls back to a key written in it (section 10) |

`.env` is not committed. `.env.example` lists the variables; its `DB_*`
variables are for local scripts only, and the app never reads them. Vite reads
`.env` at build time if it exists; variables already set in the environment
win.

---

## 3. Local development

Do this on your own machine, not on the live server (port 4200 there is the
live site). Needs Node 20 (CI and the container use 20) and an `s5-api` to
talk to.

```bash
npm ci
cp .env.example .env          # set VITE_API_PROXY_TARGET to a reachable API
npm run dev                   # host/port from VITE_DEV_SERVER_* (default 0.0.0.0:4200)
```

Open **http://localhost:4200/v2/**. The `/v2/` suffix is required, since
`vite.config.js` sets `base: '/v2/'`.

The dev server proxies `/api` and `/socket.io` to `VITE_API_PROXY_TARGET`, so
no CORS setup is needed. The API you point at is real: sign-in is real, and
anything you save changes its data.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build into `dist/` (deletes `dist/` first; not on the live server) |
| `npm run build:analyze` | `vite build --mode analyze`; today a plain build into `dist/` (section 10) |
| `npm run lint` | ESLint, `--max-warnings 0` |
| `npm run format` | Prettier on `src/`, `test/`, `e2e/` (`npm run format:check` only checks; CI runs it) |
| `npm test` | `node --test test/*.test.js` |
| `npm run e2e` | Browser tests (Playwright) against a build in `.e2e-dist/` |
| `npm run e2e:record` | Re-record the browser tests' API fixtures (section 9) |
| `npm run verify` | lint → test → build |
| `npm run preview` | Serve `dist/` as the container does |
| `scripts/deploy-v2-container.sh` | Deploy on the server, inside the container (section 2) |

---

## 4. Repository layout

```
src/
├── api/                    REST clients, one module per domain
│   ├── client.js           apiFetch + ApiError + route cooldown (section 5)
│   ├── account.js  alerts.js  analytics.js  devices.js  fieldReports.js
│   ├── incidents.js  inventory.js  lanterns.js  maintenance.js  selmos.js
│   ├── settings.js  simulation.js  streetlightHealth.js  timeProfiles.js
│   └── socket.js           Socket.IO connection
├── query/
│   ├── queryClient.js      TanStack Query defaults (retry, staleTime, gcTime)
│   └── queryKeys.js        shared cache keys
├── services/
│   └── realtime.js         Socket.IO events → query-cache patching
├── store/
│   └── index.js            useUiStore, client-side UI state (section 6)
├── features/               code grouped by domain
│   ├── map/                Live Map: the largest part (section 8)
│   │   ├── geometry/       coordinates, lanternPosition, roadSegments
│   │   ├── components/     map layers, mode bar, side panels, drawers
│   │   ├── hooks/          map state, data and camera hooks
│   │   └── *.js            paint, constants, GeoJSON, historical logic, ...
│   ├── statistics/         Statistic page pieces
│   ├── statmap/            Analytic page pieces
│   ├── incidents/  maintenance/  inventory/  lanterns/  reports/
│   ├── account/            accountPermissions.js, session cache, useAccountSession
│   ├── settings/           Settings page tabs
│   └── simulation/         heartbeat simulator (section 7)
├── components/             pages and shared UI
│   ├── MapView.jsx         Live Map
│   ├── StatisticsPage.jsx  StatisticMapPage.jsx (Analytic)  Lanterns.jsx (Assets)
│   ├── MaintenancePage.jsx  ReportsPage.jsx  IncidentModule.jsx
│   ├── AccountSettingsPage.jsx  PlaceholderPages.jsx (Schedules)
│   ├── LoginPage.jsx  Header.jsx
│   ├── common/             AppErrorBoundary, GlowingBadge, StatusCard, ...
│   └── map/                map panels, historical timeline controls,
│       │                   LanternDetailsDrawer.jsx (the lantern drawer)
│       └── lanternDrawer/  pieces split out of the drawer; tab and role
│                           rules in drawerTabs.js
├── utils/                  lanternStatus, streetlightRulePresentation,
│                           parliamentUptime, pageRoutes, pageModules,
│                           chunkRecovery, mapAudience, ...
├── bootstrap/mapboxTelemetry.js
├── App.jsx                 session gate + page switch
└── main.jsx                entry: error boundary, QueryClient, socket start
test/                       node:test suites; test/helpers/ (section 9)
e2e/                        Playwright browser tests (section 9)
scripts/                    deploy-v2-container.sh
public/                     favicon, brand logo, parliament boundaries GeoJSON
```

Large files are being split bit by bit. Code moved out of `MapView.jsx`,
`LanternDetailsDrawer.jsx` or `StatisticsPage.jsx` carries the comment
`Moved verbatim out of <file>.` in its new file. Keep that comment when you
move code: the source-text tests use it to find the code (section 9).

---

## 5. Data layer

**All server data goes through TanStack Query.** The one exception is the
signed-in account, which the Zustand store keeps so the app can paint before
the session check returns (section 6).

`src/api/client.js` provides `apiFetch` and the
`apiGet/apiPost/apiPatch/apiPut/apiDelete` wrappers, plus:

- **Timeouts** — 10 s default, per-call override, via `AbortController`;
  works together with a caller's own `signal`. A timed-out request gets
  `code: 'TIMEOUT'` (`'ABORTED'` if the caller cancelled) and is never retried.
- **`ApiError`** — carries `status`, `path`, `body`.
- **HTML-response detection** — a proxy answering with an HTML page instead
  of JSON is reported as *"API route is unavailable"* rather than a JSON
  parse crash.
- **Session expiry** — a 403 `Authentication required` fires the window event
  `s5:session-expired`; `useAccountSession` then re-checks the session and
  the sign-in screen appears.
- **`apiGetOptional(path, { fallback })`** — returns `fallback` instead of
  throwing when a route is unavailable. Most `analytics` calls use this.
- **`asArray(value)`** — normalises the list envelopes the API returns
  (`items` / `data` / `rows` / `devices` / `heartbeats`).

### Route availability

Two separate mechanisms, deliberately not merged:

| | Behaviour |
|---|---|
| `UNIMPLEMENTED_ROUTES` | `/incidents`, `/parlimens` — **permanent**. The API has never served them; the app builds incidents and parliament summaries itself. |
| Route cooldown | A **runtime** 404 blocks that path for `ROUTE_COOLDOWN_MS` (60 s), then the next call tries the network again. This shields the API from request storms without going blind for good after an API restart. |

`clearRouteCooldowns()` resets the cooldowns (tests, or an explicit retry).

### Query defaults (`src/query/queryClient.js`)

```js
staleTime: 30_000        gcTime: 600_000
refetchOnReconnect: true refetchOnWindowFocus: true
retry: at most 2, only for status 0 or ≥500,   // never a 4xx
       and never after a timeout
mutations: retry false
```

Shared cache keys live in `src/query/queryKeys.js`; some feature hooks still
define their own keys inline.

### Realtime (`src/services/realtime.js`)

Socket.IO events **patch the query cache in place** rather than triggering
refetches. Events handled:

```
connect  disconnect  error
heartbeat
lantern:status-update        lantern:batch-update
lantern-state:cycle-update   streetlight:classification-update
selmos:status-update         analytics:update
command:executed
```

Heartbeats are batched (500 ms) and applied through a `WeakMap` identity
index, so a burst patches only the changed rows instead of rescanning tens of
thousands of records. Overview refreshes are debounced (500 ms) and held to at
most one a minute, matching the API's own throttle. Queries also poll on
their own intervals, so data keeps refreshing if the socket is down.

### Time and nights

Times are Malaysia time (UTC+8). A "night" runs 19:00 to 07:00 and is named
by its morning date. Night figures (Statistic's nights, the Analytic page,
the Live Map's Incidents mode) are read from the API table
`night_operation_lantern_daily`, which the API's morning passes (07:05 and
09:20) fill for the night just ended.

---

## 6. Client state — `useUiStore`

There is **exactly one Zustand store** (`src/store/index.js`).

```
state    currentPage  mapFocus  theme  themePreference  toasts
         accountUser  accountReady  accountVerified  canManageUsers

actions  setPage  setMapFocus  clearMapFocus  setAccountSession
         setTheme  toggleTheme  syncAutoTheme  addToast  removeToast
```

**Always select individual fields.** A bare `useUiStore()` compares the whole
store by reference, so any write (an `addToast` from a drawer) re-renders the
subscriber and everything under it.

```js
// Good
const currentPage = useUiStore((state) => state.currentPage);
const addToast = useUiStore((state) => state.addToast);   // actions are stable

// Bad: re-renders on every unrelated store write
const { currentPage, addToast } = useUiStore();
```

Theme defaults to `auto`: dark from 19:00 to 06:59, light otherwise, checked
every minute. The Live Map always keeps dark menus and panels; only its
basemap follows the theme.

The session is cached in `sessionStorage` for 24 h, so a reload does not
flash the sign-in screen (`accountReady`). `accountVerified` turns true only
once the server has confirmed the session on this page load. The last
signed-in account is also kept in `localStorage`, so when another tab signs
in as someone else, this tab drops its cached session and checks again.

---

## 7. Routing, auth and permissions

Routing is a `switch` in `App.jsx` over `currentPage` plus
`history.pushState` (`src/utils/pageRoutes.js`). There is no router library.
`popstate` is handled.

| Page id | URL (`/v2/…`) | Title | Permission |
|---|---|---|---|
| `map` | `map` *(default)* | Live Map | `map.view` |
| `dashboard` | `statistic` | Statistic | `statistics.view` |
| `statmap` | `analytic` | Analytic | `statistics.view` |
| `lanterns` | `assets` | Assets | `assets.view` |
| `groups` | `maintenance` | Maintenance | `maintenance.view` |
| `schedules` | `schedules` | Schedules | `schedules.view` |
| `alerts` | `incidents` | Incidents *(hidden)* | `incidents.view` |
| `reports` | `reports` | Reports | `reports.view` |
| `account` | `settings` | Settings | `account.view` |

- Old addresses still work: `zone` → Maintenance, `account-settings` →
  Settings, `test` → Analytic. Signed out, every address becomes `/v2/login`.
- **Incidents is hidden from every role** (`HIDDEN_PAGES` in
  `pageRoutes.js`): it is not in the menu and its address opens the Live Map.
  The code is still there; take `'alerts'` out of `HIDDEN_PAGES` (and add it
  back to the preload order in `pageModules.js`) to bring it back.
- **Statistic**'s period buttons are Now, 7 Nights, 30 Nights and Last Night
  (`PERIODS` in `features/statistics/statisticsConstants.js`). Now is the live
  state at this moment; the others count nights.
- **Analytic** is the night-operation map (`StatisticMapPage.jsx`,
  `features/statmap/`).
- **Schedules** is a "Coming Soon" placeholder.

Every page is `React.lazy`, loaded through `src/utils/pageModules.js`. The
current page's chunk starts downloading before the session check finishes;
the other pages preload in idle time a few seconds later.

The session comes from `useAccountSession` (checked every 5 minutes, every
6 hours for the control-room role); signed-out users get `LoginPage`.
Roles: `admin`, `manager`, `operator`, `control_room`, `dbkl`, `viewer`.
`hasPermission(user, permission)` requires `status === 'active'` and matches
`effective_permissions` (`*` is a wildcard). The `dbkl` role sees no
controller/sensor diagnostics (unless given `map.diagnostics`), no "not yet
confirmed" ring and no panel hints (`src/utils/mapAudience.js`, set in
`App.jsx`).

With the `simulation.run` permission, pressing **F** opens the heartbeat
simulator (`src/features/simulation/`). Its "send" runs a made-up heartbeat
through the API and **changes the live lantern**; "undo" puts it back.

> **Client-side permissions are UX, not security.** They decide what renders.
> Every permission must also be enforced per endpoint on the API.

---

## 8. The map subsystem

The Live Map (`src/components/MapView.jsx`, with its hooks and components in
`src/features/map/`) is the largest and most performance-sensitive part of
the app. It has three modes: Live, Historical and Incidents. A parliament
holds several thousand lanterns; the whole network about 40,000.

- **Status is three-way** — `ON` / `OFF` / `FAULT`, the `status` projection
  from `toOperationalStatus` (`features/map/mapConstants.js`). Raw `state`
  stays on the feature for the fault-sprite and hex-column filters. **DIM is
  not a separate status**: a dimmed lantern is lit and counts as ON. A silent
  lantern shows as OFF; its online/offline state is on its detail card.
- **Paint expressions** live in `features/map/lanternPaint.js` so the map and
  the side panels read the same colours and cannot drift.
- **Lanterns draw as one disc plus a core**, not a stack of glow layers: wide
  blurred layers multiply by the lanterns on screen. ON gets a *slight* glow
  by scaling the disc it already draws (`ON_GLOW_*` in
  `features/map/components/LanternLayers.jsx`), with no extra layer.
- **Geometry is pulled out and tested** — `features/map/geometry/`:
  `coordinates.js` (metre↔degree, bearings, polygons), `lanternPosition.js`
  (finds the coordinates among the dozen field names the API paths use,
  memoised in a `WeakMap`), `roadSegments.js` (spatial grid index,
  road-facing bearing).
- **Positions are cached in `localStorage`** (`lanternPositionCache.js`)
  because poles do not move. A parliament opened once repaints at once on
  later visits while the live data reloads.
- **Mapbox zoom expressions** may only appear as the input to a top-level
  `step`/`interpolate`. A `["zoom"]` inside a filter makes Mapbox reject the
  filter and drop the **whole layer silently**: no error, nothing drawn. Use
  layer-level `minzoom`/`maxzoom` instead. `lantern-layer-expressions.test.js`
  guards this.
- **3D lantern models** need `mapType` `'3d'` or `'sat'` and a close zoom.
  Camera pitch alone does not turn them on.
- **Historical map and trend chart show the same measure**: faults standing
  at each hour. Faults that *started* in the window are a separate, much
  smaller count; don't show it as the headline above the map
  (`historical-standing-vs-started.test.js`).
- **The lantern drawer** is `src/components/map/LanternDetailsDrawer.jsx`,
  with pieces in `src/components/map/lanternDrawer/`. Which tabs each role
  sees is in `drawerTabs.js`.

---

## 9. Verification

On the live server, run tests, lint and format checks inside the container
(section 2). Never `npm run verify` there: it ends with `npm run build`,
which starts with `rm -rf dist`.

```bash
docker exec -w /app s5-web-v2 sh -c 'node --test test/*.test.js'   # one file: node --test test/<name>.test.js
docker exec -w /app s5-web-v2 npm run lint
docker exec -w /app s5-web-v2 npm run format:check
```

The unit suite has about 920 tests and takes about 20 s. A few skip
themselves (section 10).

CI (`.github/workflows/ci.yml`) runs on Node 20 for every push to `main` or
`2nd-version` and every pull request: lint, format check, unit tests and
build in one job, the browser tests in a second.

### Unit tests (`test/`)

Tests are `node:test`: no browser, no framework. Every change should come with
a test. Two established styles:

1. **Pure-module tests** — import the module and assert (`map-geometry`,
   `parliament-uptime`, `api-route-cooldown`, `drawer-tabs`).
2. **Source-text tests** — for logic inside `.jsx` that cannot be imported,
   read the source as text and assert on it (`operational-map-status`,
   `lantern-on-glow`, `statistic-now-tab`).

Helpers for code that has been split out of a big file (section 4):

- `test/helpers/mapViewSource.js` — `readMapViewSource()` returns
  `MapView.jsx` plus every file in `src/features/map/hooks/` and
  `src/features/map/components/` that contains
  `Moved verbatim out of MapView.jsx`, as one text. `mapViewFiles()` returns
  them as separate `{ path, source }` entries.
- `test/helpers/splitSource.js` — `readSplitSource(path)` returns the file
  plus every `.js`/`.jsx` file under `src/` that contains
  `Moved verbatim out of <file name>.` The Statistic page tests use it; the
  lantern drawer tests read the split-out files by name.

Two guards against a real outage: a `const` read before its declaration
inside a component body passes lint and the build, then throws on first
render and blanks the page. `map-render-order.test.js` runs ESLint's
`no-use-before-define` over the component bodies of `MapView.jsx`, the map
panels and the lantern drawer; `mapview-declaration-order.test.js` pins the
names most at risk across MapView's split-out files.

Several suites pin arithmetic against **captured real API responses**
rather than invented fixtures. Keep that habit.

### Browser tests (`e2e/`, Playwright)

```bash
npm run e2e
E2E_CHROMIUM=~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome npm run e2e   # use a Chromium already installed
```

- They build into `.e2e-dist/` (never `dist/`), serve it on port 4310
  (`E2E_PORT`), and open the pages as a made-up administrator.
  `smoke.spec.js` opens every page in `e2e/support/pages.js`; `map.spec.js`
  covers the Live Map, the lantern drawer, Historical, Incidents mode and a
  drawing fingerprint (`map.spec.js-snapshots/`). Each test fails on an
  uncaught exception, the app's error boundary, or a build file that did not
  load.
- Nothing leaves the browser. API calls are answered from
  `e2e/fixtures/api.json.gz` (`e2e/support/app.js`). The socket, map tiles and
  web fonts are blocked, every non-GET request gets a 403, and an unrecorded
  API path gets a 404.
- `npm run e2e:record` refreshes the fixtures from the API at
  `E2E_API_TARGET` (default `http://127.0.0.1:8181`, which on the live server
  is the live API). Only GET requests are sent; the session and user list are
  never recorded. Do it when a page starts calling an endpoint the fixtures
  lack. The current fixtures hold October 2026 data.
- The recorder has no sign-in, so the maintenance, field-report, role and
  stored-raw-telemetry routes are recorded as 403s. In the tests those parts
  show their error state (Maintenance: "The tickets could not be loaded.").
- A failed CI run keeps a `playwright-report` artifact with a screenshot, a
  video and a trace of each failure (`npx playwright show-trace <zip>`).
- The `s5-web-v2` container (Alpine) has no browser. For screenshots of the
  live site, the server has the image
  `mcr.microsoft.com/playwright:v1.49.1-noble` (its own Playwright, older
  than the repo's 1.63.0). Run it with `--network host` against
  `http://127.0.0.1:5174/v2/`, and do what `e2e/support/app.js` does: fake
  `GET /api/account/session`, block socket.io, and answer every non-GET
  request with 403, so the script can never change live data.

---

## 10. Known issues

[HANDOVER.md](HANDOVER.md) lists further loose ends (rules described two
ways, test names that still carry old notes). The ones below matter when you
work on the code.

**A password in git history.** `.env` was committed in `8b6007d` and
`2ae8d4f` (on GitHub) with the database settings, including `DB_PASS`. It is
no longer tracked, but history still holds it. It is not the password the
live API or its databases use; if it is used anywhere else, change it there
(see [HANDOVER.md](HANDOVER.md)).

**Mapbox key in the code.** `features/map/mapConstants.js` and `Lanterns.jsx`
fall back to a Mapbox key written in the file when `VITE_MAPBOX_TOKEN` is
unset. Compose does not set it, so the live site uses that key. It is a
public (`pk.`) browser key, not a secret, but it belongs to the original
account: set `VITE_MAPBOX_TOKEN` to your own.

**Restarting `s5-web-v2` takes the site down** (section 2): its start command
runs `npm ci` and `npm run build`. A zero-downtime start would need the
command changed.

**Large files.** `MapView.jsx` (~2,000 lines), `LanternDetailsDrawer.jsx`
(~1,900), `Lanterns.jsx` (~1,800) and `StatisticMapPage.jsx` (~1,700) are
still big. Much of MapView is already split into hooks and components;
about half of the drawer has moved to `lanternDrawer/` (section 4).

**`npm run build:analyze` does no analysis.** `rollup-plugin-visualizer` is
installed but not used in `vite.config.js`, so the script is a plain build.

**Incidents page hidden.** The module is hidden from every role (section 7)
but its code, tests and API calls remain.

**Browser tests may be out of date.** `e2e/support/pages.js` still lists the
Incidents page at `/v2/incidents`, which now opens the Live Map, so that smoke
test is expected to fail until the entry is removed. The fixtures may also
need re-recording for newer endpoints.

**Tests that skip or flake.**
- `device-clock` and `historical-trend-standing` compare against the API
  source and skip when it is not at its expected path
  (`/opt/s5/staging/app/s5-api/...`, and `/opt/s5/source/s5_main_server/s5-api/...`
  or `S5_API_CONTROLLER`). Inside the container they always skip.
- `day-burner-raw-telemetry` runs only between 10:00 and 17:59 Malaysia time.
- `share-unchanged-rows` and `lantern-state-vs-freshness` time themselves and
  can fail on a busy machine. Rerun the file alone before treating it as a
  real failure.

**No error reporting.** A crash in a user's browser leaves only console
output. `AppErrorBoundary` catches render failures and logs a structured
`[AppErrorBoundary]` message, but nothing is sent anywhere.

---

## 11. Troubleshooting

**Changes don't appear at `/v2/`** — the site serves `dist/`, which changes
only when you deploy (section 2). The deploy prints the `built` and `served`
bundle names; when they match, users get the change on reload. If the build
itself fails, the live site is untouched: fix the cause and run it again. If
only the final check fails, the new build is already in place: look at what
`/v2/` serves, and run the script with `rollback` if needed. Don't restart
the container.

**A whole feature's data is missing** — check whether its route is in a
cooldown (`isRouteKnownUnavailable` in `src/api/client.js`) or is one of the
two never-served routes. Incidents are built from `/alerts` and the Live Map
overview; a change in alert shape can empty them. A 403 means the signed-in
role lacks the permission.

**Blank page after a deploy** — a tab open across a deploy can ask for an old
lazy chunk. The deploy keeps 7 days of old assets, and `main.jsx` handles
`vite:preloadError` with one reload at most every 30 s
(`src/utils/chunkRecovery.js`). A page that still cannot load its chunk shows
*"This page could not be downloaded from the server…"*. A lasting blank screen
is a different bug; check the console for the `[AppErrorBoundary]` entry.

**A map layer draws nothing, with no error** — almost always a rejected
Mapbox expression, usually `["zoom"]` somewhere it is not allowed. See
section 8.

**Realtime not updating** — check that Socket.IO reaches 8181 through the
nginx `/socket.io/` location. The console logs
*"Disconnected from real-time updates"* while the socket is down; queries keep
polling meanwhile.

**API returns HTML** — usually an nginx error page because nothing answered
on 127.0.0.1:8181 (relay → door → API). `apiFetch` reports it as
*"API route is unavailable"* rather than a parse error. Check the health
endpoint below.

### Useful commands

```bash
docker logs -f s5-web-v2                                      # preview server output
docker ps --filter label=com.docker.compose.service=s5-api    # find the live API copy
docker logs -f <live API container>                           # API + Socket.IO
curl -s http://127.0.0.1:8181/api/health                      # API health through the door; shows the lead

# Live database: read-only queries unless you mean to change data.
docker exec s5_test-postgres-1 psql -U postgres -d s5db
```

Never `docker restart`, recreate or `docker compose up` the API: use its
zero-downtime handover, `bin/s5-api-deploy.sh` in the API repo, run through
`overrides/deploy-s5-test.sh` (the script's own defaults name an older
compose project). The API's code is built into its image, not mounted, so
run its tests in a throwaway container from the live image with
`--network none`, never in the running copy. The API repo's HANDOVER.md has
the details.

---

**Checked against the code and the server:** December 2026 ·
**Frontend:** React 18 · Vite 5 · TanStack Query 5 · Zustand 5 ·
Mapbox GL 3 (react-map-gl 8) · Tailwind 3
