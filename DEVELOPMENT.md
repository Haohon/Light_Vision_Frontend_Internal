# S5 IoT Lighting System — Frontend v2 & Staging

Operations and development reference for the **v2 React frontend**
(`/opt/s5/my-react-project`) and the **staging stack** it runs against
(`/opt/s5/staging`).

> Scope: this document covers the v2 frontend and the parts of staging a
> frontend change touches. The API's internal design lives with the API source
> in `/opt/s5/source/s5_main_server/s5-api`.

---

## 1. System topology

Public entry is **Nginx on port 5174**, which fans out to three backends.

```
                       http://<host>:5174
                              │
              ┌───────────────┼────────────────────┬──────────────────┐
              │               │                    │                  │
          /v2/            /api/             /socket.io/               /
              │               │                    │                  │
              ▼               ▼                    ▼                  ▼
    127.0.0.1:4200    127.0.0.1:8181       127.0.0.1:8181     127.0.0.1:4100
     s5-web-v2          s5-api                s5-api             s5-web
    (this repo)      (Express+Socket.IO)                       (legacy V1)
                              │
                    ┌─────────┴──────────┬────────────────┐
                    ▼                    ▼                ▼
              postgres:16            Kafka 3.9.1     SELMOS vendor feed
           127.0.0.1:5434:5432    192.168.18.253:9092  175.139.231.133:8096
```

### Containers

| Container | Image | Port mapping | Role |
|---|---|---|---|
| `s5-web-v2` | `node:20-alpine` | host network, :4200 | **This repo.** Vite build + preview |
| `s5_staging-s5-api-1` | `s5_staging-s5-api` | `127.0.0.1:8181→8081` | REST API + Socket.IO |
| `s5_staging-s5-web-1` | `s5_staging-s5-web` | `127.0.0.1:4100→4000` | Legacy V1 frontend |
| `s5_staging-postgres-1` | `postgres:16` | `127.0.0.1:5434→5432` | Primary database |
| `s5_staging-kafka-1` | `apache/kafka:3.9.1` | `192.168.18.253:9092` | Event bus |

Compose files:

- `/opt/s5/source/s5_main_server/docker-compose.yml` — base definitions
- `/opt/s5/staging/docker-compose.staging.yml` — staging overrides (ports, SELMOS tuning)
- `/opt/s5/my-react-project/docker-compose-v2.yml` — **v2 frontend, deployed separately**

`/opt/s5/staging/app` is a symlink to `/opt/s5/source/s5_main_server`.

> **Never copy v2 `dist/` output into `app/s5-web`.** That directory is V1.
> The v2 frontend is routed by Nginx under `/v2/` and is deployed on its own.

---

## 2. Deploying the v2 frontend

### The one thing that catches everyone

`s5-web-v2` runs `npm ci && npm run build && npm run preview` **at container
start**. The bundle it serves is the one built at that moment. Editing source
on the host changes nothing that a browser can see.

After any change you want visible at `/v2/`, deploy with the script:

```bash
cd /opt/s5/my-react-project
scripts/deploy-v2.sh            # build into dist-next, swap it in, check the live site
scripts/deploy-v2.sh rollback   # put the previous build back
```

It builds into `dist-next/` and swaps it in only when the build is complete, so
the site never serves half a build, and it ends by checking that
`http://127.0.0.1:4200/v2/` serves the new bundle. Asset files of the builds
from the last 7 days are carried over, so a browser still running an older page
can load its chunks by their old names (a missing chunk crashed it). One
previous build is kept in `/opt/s5/backups/frontend-previous` for a rollback.

Do not use `npm run build` on the server: it begins with `rm -rf dist`, so the
live `/v2/` route is empty while it runs. If the served bundle ever differs from
`dist/index.html`, the preview server is holding an old build:

```bash
docker restart s5-web-v2
```

`vite.config.js` sets `emptyOutDir: false` deliberately so an interrupted or
overlapping build leaves the previous hashed assets in place rather than
turning `/v2/` into a 404.

### Environment

`docker-compose-v2.yml` supplies these to the container:

| Variable | Staging value | Meaning |
|---|---|---|
| `VITE_API_BASE` | `/api` | REST prefix (same-origin via Nginx) |
| `VITE_SOCKET_URL` | `/` | Socket.IO origin |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:8181` | Dev-server proxy target |
| `VITE_DEV_SERVER_PORT` | `4200` | Must match the Nginx `/v2/` upstream |
| `VITE_DISABLE_HMR` | `"true"` | HMR off in the container |
| `VITE_MAPBOX_TOKEN` | *(unset)* | Falls back to a hardcoded token — see §10 |

`.env` is **not** committed (see §10). Copy `.env.example` to start.

---

## 3. Local development

Requires Node 20+ and a reachable `s5-api` on `127.0.0.1:8181`.

```bash
cd /opt/s5/my-react-project
npm install
npm run dev                    # host/port come from VITE_DEV_SERVER_* (default 0.0.0.0:4200)
```

Open **http://localhost:4200/v2/** — the `/v2/` suffix is required, since
`vite.config.js` sets `base: '/v2/'`.

The dev server proxies `/api` and `/socket.io` to `VITE_API_PROXY_TARGET`, so
no CORS configuration is needed locally.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm run build:analyze` | Build with `rollup-plugin-visualizer` |
| `npm run lint` | ESLint, `--max-warnings 0` |
| `npm run format` | Prettier (`npm run format:check` only checks; CI runs it) |
| `npm test` | `node --test test/*.test.js` |
| `npm run e2e` | Browser tests (Playwright) against a build in `.e2e-dist/` |
| `npm run e2e:record` | Re-record the browser tests' API fixtures from staging |
| `npm run verify` | lint → test → build (what CI runs) |
| `npm run preview` | Serve `dist/` as the container does |
| `scripts/deploy-v2.sh` | Deploy on the server (see section 2) |

---

## 4. Repository layout

```
src/
├── api/                    REST clients, one module per domain
│   ├── client.js           apiFetch + ApiError + route circuit breaker
│   ├── index.js            barrel: devicesApi, alertsApi, analyticsApi, ...
│   ├── analytics.js  devices.js  alerts.js  incidents.js  maintenance.js
│   ├── inventory.js  lanterns.js  selmos.js  otbr.js  account.js
│   └── socket.js  timeProfiles.js  streetlightHealth.js
├── query/
│   ├── queryClient.js      TanStack Query defaults (retry, staleTime, gcTime)
│   └── queryKeys.js        every cache key in one place
├── services/
│   ├── realtime.js         Socket.IO → query-cache patching
│   └── notifications.js
├── store/
│   └── index.js            useUiStore — client-only UI state (see §6)
├── features/               feature-sliced domains
│   ├── map/                the largest subsystem (see §8)
│   │   ├── geometry/       coordinates, lanternPosition, roadSegments
│   │   ├── components/     LanternLayers, IncidentMapTooltip
│   │   ├── hooks/          useHistoricalTrend, useIncidentNightMap
│   │   ├── lanternPaint.js mapConstants.js  mapGeoJson.js
│   │   └── historicalNight.js  mapCameraFraming.js  lanternPositionCache.js
│   ├── incidents/  statistics/  maintenance/  inventory/
│   ├── account/            accountPermissions.js, useAccountSession
│   └── notifications/  lanterns/
├── components/             page-level components + shared UI
│   ├── MapView.jsx         Live Map (see §8 and §10)
│   ├── StatisticsPage.jsx  Lanterns.jsx  MaintenancePage.jsx
│   ├── ReportsPage.jsx     NotificationsCenter.jsx  AccountSettingsPage.jsx
│   ├── LoginPage.jsx  Header.jsx  IncidentModule.jsx
│   ├── common/             AppErrorBoundary, GlowingBadge, StatusCard, ...
│   └── map/                map panels, drawers, historical timeline controls
├── utils/                  lanternStatus, streetlightRulePresentation,
│                           incidentSeverity, parliamentUptime, pageRoutes, ...
├── bootstrap/mapboxTelemetry.js
├── App.jsx                 session gate + page switch
└── main.jsx                entry: error boundary, QueryClient, socket init
test/                       node:test suites (see §9)
```

---

## 5. Data layer

**All server data goes through TanStack Query. None of it goes in Zustand.**

`src/api/client.js` provides `apiFetch` and the `apiGet/apiPost/apiPatch/apiDelete`
wrappers, plus:

- **Timeouts** — 10s default, per-call override, via `AbortController`; composes
  with a caller-supplied `signal`.
- **`ApiError`** — carries `status`, `path`, `body`.
- **HTML-response detection** — a proxy returning the SPA index instead of JSON
  is reported as *"API route is unavailable"* rather than a JSON parse crash.
- **`apiGetOptional(path, { fallback })`** — returns `fallback` instead of
  throwing when a route is unavailable. Most `analytics` calls use this.
- **`asArray(value)`** — normalises the several list envelopes the API returns
  (`items` / `data` / `rows` / `devices` / `heartbeats`).

### Route availability

Two separate mechanisms, deliberately not merged:

| | Behaviour |
|---|---|
| `UNIMPLEMENTED_ROUTES` | `/incidents`, `/parlimens`, `/maintenance` — **permanent**. These are synthesised client-side from `/alerts` and `/devices`; the API has never served them. |
| Route cooldown | A **runtime** 404 suppresses that path for `ROUTE_COOLDOWN_MS` (60s), then probes the network again. Shields the API from request storms without going permanently blind after a rolling restart. |

`clearRouteCooldowns()` resets the second for tests or an explicit retry.

### Query defaults (`src/query/queryClient.js`)

```js
staleTime: 30_000        gcTime: 600_000
refetchOnReconnect: true refetchOnWindowFocus: true
retry: ≤2, and only for status 0 or ≥500   // never retry a 4xx
mutations: retry false
```

### Realtime (`src/services/realtime.js`)

Socket.IO events **patch the query cache in place** rather than triggering
refetches. Events handled:

```
connect  disconnect  error
heartbeat
lantern:status-update      lantern:batch-update
selmos:status-update       streetlight:classification-update
analytics:update           command:executed
```

Heartbeats are batched (500ms) and applied through a `WeakMap` identity index,
so a burst patches only changed rows instead of rescanning ~38k records.
Overview invalidation is debounced (500ms) and rate-limited (25s minimum).

---

## 6. Client state — `useUiStore`

There is **exactly one Zustand store**, and it holds no server data.

```
state    currentPage  mapFocus  theme  themePreference
         notifications  toasts  accountUser  accountReady  canManageUsers

actions  setPage  setMapFocus  clearMapFocus  setAccountSession
         setTheme  toggleTheme  syncAutoTheme
         addNotification  removeNotification  addToast  removeToast
```

**Always select individual fields.** A bare `useUiStore()` compares the whole
store by reference, so any write — an `addToast` from a drawer — re-renders the
subscriber and everything under it.

```js
// Good
const currentPage = useUiStore((state) => state.currentPage);
const addToast = useUiStore((state) => state.addToast);   // actions are stable

// Bad: re-renders on every unrelated store write
const { currentPage, addToast } = useUiStore();
```

Theme defaults to `auto`: dark during operational hours (19:00–06:59), light
otherwise, re-evaluated every minute. The session snapshot is cached in
`sessionStorage` for 24h so a reload does not flash the login screen.

---

## 7. Routing, auth and permissions

Routing is a `switch` in `App.jsx` over `useUiStore().currentPage` plus
`history.pushState` — there is no router library. `popstate` is handled.

| Page id | URL (`/v2/…`) | Title | Permission |
|---|---|---|---|
| `map` | `map` *(default)* | Live Map | `map.view` |
| `dashboard` | `statistic` | Statistic | `statistics.view` |
| `lanterns` | `assets` | Assets | `assets.view` |
| `groups` | `maintenance` | Maintenance | `maintenance.view` |
| `schedules` | `schedules` | Schedules | `schedules.view` |
| `alerts` | `incidents` | Incidents | `incidents.view` |
| `reports` | `reports` | Reports | `reports.view` |
| `account` | `account-settings` | Account Settings | `account.view` |

Every page is `React.lazy`, and the current route's chunk begins downloading
before session validation completes.

Session comes from `useAccountSession`; unauthenticated users get `LoginPage`.
Roles: `admin`, `manager`, `operator`, `control_room`, `viewer`.
`hasPermission(user, permission)` requires `status === 'active'` and matches
`effective_permissions` (`*` is a wildcard).

> **Client-side permissions are UX, not security.** They decide what renders.
> Every permission must also be enforced per-endpoint on the API.

---

## 8. The map subsystem

The Live Map is the largest and most performance-sensitive part of the app.
A parliament is 6–7k lanterns; the fleet is ~40k.

- **Status is three-way** — `ON` / `OFF` / `FAULT`, the `status` projection from
  `toOperationalStatus`. Raw `state` stays on the feature for fault-sprite and
  hex-column filters. **DIM is not a separate status** — a dimmed lantern is lit
  and counts as ON.
- **Paint expressions** live in `features/map/lanternPaint.js` so the map and the
  sidebars read the same colours and cannot drift.
- **Lanterns draw as one disc plus a core**, not a bloom stack. The earlier glow
  stack was removed for fill rate: wide blurred layers multiply by lanterns on
  screen. ON gets a *slight* glow by scaling the disc it already draws
  (`ON_GLOW_*` in `LanternLayers.jsx`) — no extra layer.
- **Geometry is extracted and tested** — `features/map/geometry/`:
  `coordinates.js` (metre↔degree, bearings, polygons), `lanternPosition.js`
  (coordinate resolution across the ~12 field names the backends emit, WeakMap
  memoised), `roadSegments.js` (spatial grid index, road-facing bearing).
- **Position is cached in `localStorage`** (`lanternPositionCache.js`) because
  poles do not move. A parliament opened once repaints instantly on later visits
  while the live snapshot revalidates.
- **Mapbox zoom expressions** may only appear as the input to a top-level
  `step`/`interpolate`. A `["zoom"]` inside a filter makes Mapbox reject the
  filter and drop the **whole layer silently** — no error, just nothing drawn.
  Use layer-level `minzoom`/`maxzoom` instead.
- **3D lantern models** require `mapType` `'3d'` or `'sat'`. Camera pitch alone
  does not enable them.
- **Historical map vs trend chart differ by design** — the map shows faults
  *active during* the selected hour; the trend shows *new activations per* hour.

---

## 9. Verification

```bash
npm run verify        # lint → test → build
```

CI (`.github/workflows/ci.yml`) runs the same three steps on Node 20 for every
push to `main` or `2nd-version` and every pull request, plus the browser tests
as a second job. On this server, mind that `npm run build` (and so `verify`)
starts with `rm -rf dist`, the folder the live container serves.

### Browser tests (`e2e/`, Playwright)

```bash
E2E_CHROMIUM=~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome npm run e2e
```

- They build into `.e2e-dist/` (never `dist/`) and open every page as a
  made-up administrator. Each test fails on an uncaught exception, the app's
  error boundary, or a build file that did not load.
- Nothing leaves the browser. API calls are answered from
  `e2e/fixtures/api.json.gz` (`e2e/support/app.js`). The socket, map tiles and
  web fonts are blocked. Writes get a 403.
- `npm run e2e:record` refreshes the fixtures from staging (GET only; the
  session and user list are never recorded). Do it when a page starts calling
  an endpoint the fixtures lack: an unrecorded path answers 404.
- The maintenance, field-report and role routes need a real sign-in cookie, so
  their recordings are 403s. Those pages are tested in their "could not be
  loaded" state.
- A failed CI run keeps a `playwright-report` artifact with a screenshot, a
  video and a trace of each failure (`npx playwright show-trace <zip>`).

Tests are `node:test`, no browser, no framework. Two established idioms:

1. **Pure-module tests** — import the module and assert (`map-geometry`,
   `parliament-uptime`, `incident-severity`, `api-route-cooldown`).
2. **Source-text assertions** — for logic inside `.jsx` that cannot be imported
   (`operational-map-status`, `map-render-order`, `lantern-on-glow`).

`map-render-order.test.js` is a guard against a real outage: a `const` read
before its declaration inside a component body passes lint and passes the
build, then throws on first render.

Several suites pin arithmetic against **captured live API responses** rather
than invented fixtures. Keep that habit.

---

## 10. Known issues

**Committed secrets.** `.env` was tracked until 2026-09-09 and remains in git
history at commit `2ae8d4f`, including `DB_PASS`. **The Postgres credential
still needs rotating** — untracking the file does not remove it from history.
Separately, `Lanterns.jsx` and `mapConstants.js` carry a hardcoded Mapbox token
as a fallback when `VITE_MAPBOX_TOKEN` is unset; it should move to the
environment.

**Four failing tests.** In `live-map-classification-refresh` (polling fallback,
fault-category set), `streetlight-rule-presentation` (power-boundary
precedence) and `streetlight-rule-state-projection` (latched-rule lifecycle).
These are genuine disagreements between the tests and the classification code,
not broken plumbing — they need a domain decision, and CI is red until then.

**`MapView.jsx` is ~7,600 lines**, of which one function is ~5,400 with ~250
hooks. Pure helpers have been extracted to `features/map/geometry/`; the state
machine and the ~1,000-line JSX return have not been split yet.

**`s5_staging-s5-web-1` is in a restart loop** (legacy V1 frontend). It does not
affect `/v2/`, but `/` on port 5174 is down while it is.

**No error reporting.** A production crash leaves only browser-console output.
`AppErrorBoundary` catches render failures and logs a structured message, but
nothing is sent anywhere.

---

## 11. Troubleshooting

**Changes don't appear at `/v2/`** — the container serves the bundle built at
its start. Rebuild and compare the served hash against `dist/`; see §2.

**A whole feature's data is missing** — check whether its route is in a cooldown
(`isRouteKnownUnavailable`) or is one of the three permanently-unimplemented
routes. Incidents and maintenance are *synthesised* from `/alerts`; a change in
alert shape can empty them.

**Blank page after a deploy** — a tab open across a deploy requests an old lazy
chunk. `main.jsx` handles `vite:preloadError` with a one-shot reload guarded to
once per 30s. A persistent blank screen is a different bug; check the console
for the `[AppErrorBoundary]` entry.

**A map layer draws nothing, with no error** — almost always a rejected Mapbox
expression, usually `["zoom"]` somewhere it is not allowed. See §8.

**Realtime not updating** — confirm Socket.IO is reaching `8181` through the
Nginx `/socket.io/` location. The app degrades to polling and logs
*"Real-time updates unavailable"*.

**API returns HTML** — Nginx matched `/` (legacy V1) instead of `/api/`.
`apiFetch` reports this as an unavailable route rather than a parse error.

### Useful commands

```bash
docker logs -f s5-web-v2                    # frontend build/preview output
docker logs -f s5_staging-s5-api-1          # API + Socket.IO
docker restart s5-web-v2                    # after a rebuild

# The API image is baked — /opt/s5/source is NOT mounted into the container.
# Run its tests in a throwaway container, not against the running one.

psql -h 127.0.0.1 -p 5434 -U postgres -d s5db
curl -s http://127.0.0.1:8181/api/health
```

---

**Last updated:** 2026-09-09 · **Frontend:** React 18 · Vite 5 · TanStack Query 5 ·
Zustand 5 · Mapbox GL 3 · Tailwind 3
