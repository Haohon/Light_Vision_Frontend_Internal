import { getLanternOverview } from '../../api/analytics.js';
import { queryKeys } from '../../query/queryKeys.js';
import { normalizeLanternOverview } from './mapData.js';
import { areMapDiagnosticsVisible } from '../../utils/mapAudience.js';
import {
  LIVE_MAP_OVERVIEW_SESSION_KEY,
  MAP_DETAIL_SESSION_KEY,
  onFirstPaintCacheCleared,
} from './firstPaintCache.js';

// normalizeLanternOverview unpacks ~3.5k packed rows of 49 fields, filters and
// sorts them -- measured at ~55ms on a server CPU, several times that on a
// laptop. Running it when the selection happens puts all of that on the click.
// Its result is memoized per payload object (a WeakMap in mapData.js), and the
// payload object TanStack caches is the exact one the click later normalizes,
// so doing it here means the click hits the memo instead of the work. Idle
// time is used so warming cannot make the hover itself janky.
const runWhenIdle = (task) => {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(task, { timeout: 500 });
    return;
  }
  window.setTimeout(task, 0);
};

// Keep every Live Map consumer on one exact TanStack Query key. This lets the
// map, notification service, and realtime invalidation share one request and
// one parsed response instead of polling equivalent snapshots independently.
export const LIVE_MAP_OVERVIEW_PARAMS = Object.freeze({
  include_heatmap: false,
  include_density: true,
  compact_points: 'packed',
  point_profile: 'map',
  zone_profile: 'map',
  points_scope: 'issues',
});

// A hard refresh clears TanStack Query's in-memory cache, but not the browser
// session. Keep the compact, issue-only overview for a short window so the map
// can render immediately while the server evaluates a newer snapshot. This is
// intentionally session-scoped: closing the tab clears it, and the normal
// query always revalidates on the next mount.

/*
 * Both first-paint slots belong to the audience that fetched them.
 *
 * They are per browser TAB and outlive a change of account: sign-out cleared
 * the in-memory query cache but not these, so a DBKL account signing in where
 * an administrator had been first painted the administrator's figures --
 * Seputeh 61 issues against its own 26, OFF 40,428 against 40,463 -- until
 * the network answered a few seconds later. A failed write (the slot is
 * ~2.4 MB) could also leave the older audience's copy in place across
 * refreshes. Each slot now records its audience and is only read back by the
 * same one; a slot without one (written before this) is discarded.
 */
const firstPaintAudience = () => (areMapDiagnosticsVisible() ? 'full' : 'without-diagnostics');
const LIVE_MAP_OVERVIEW_SESSION_MAX_AGE_MS = 5 * 60_000;

/*
 * What the slots keep of a point: everything the map reads, packed as the
 * API packs it (field list + rows) so a field name is not repeated per point
 * -- minus the few heavy fields nothing on first paint reads.
 *
 * They used to keep a short list of position fields and the legacy `status`
 * only. The map has classified on `operating_state`, the fault and site
 * fields and `field_report_id` since the 13 Oct right panel, so a slot painted
 * every lantern blue with every count Unknown -- and since the slot was
 * re-written from itself while it was on screen, it renewed its own 5-minute
 * age and outlived reloads (user report, 21 Oct: searching 7304 from the KL
 * view turned the whole area OFF).
 */
const FIRST_PAINT_DROPPED_FIELDS = new Set([
  'classification_evidence',
  'rule_version',
  'config_version',
  'classification_authority',
  'power_factor_source',
  'power_factor_confidence',
  'secondary_faults',
  'unverified_fault_evidence',
]);
// About 2.6 MB: an area this big is not kept, and paints from the network.
const FIRST_PAINT_MAX_CHARS = 2_600_000;

const toFirstPaintOverview = (payload = {}) => {
  const normalized = normalizeLanternOverview(payload);
  const points = normalized.points || [];
  const fields = [];
  const seen = new Set();
  for (const point of points) {
    for (const key of Object.keys(point || {})) {
      if (seen.has(key) || FIRST_PAINT_DROPPED_FIELDS.has(key)) continue;
      seen.add(key);
      fields.push(key);
    }
  }
  return {
    summary: normalized.summary || {},
    zones: normalized.zones || [],
    incidents: (normalized.incidents || []).slice(0, 250),
    lantern_point_fields: fields,
    lantern_light_points: points.map((point) => fields.map((field) => point?.[field] ?? null)),
  };
};

const firstPaintJson = (record) => {
  const json = JSON.stringify(record);
  return json.length > FIRST_PAINT_MAX_CHARS ? null : json;
};

export const readCachedLiveMapOverview = () => {
  if (typeof window === 'undefined') return null;
  try {
    const cached = JSON.parse(
      window.sessionStorage.getItem(LIVE_MAP_OVERVIEW_SESSION_KEY) || 'null',
    );
    const cachedAt = Number(cached?.cached_at);
    if (
      !cached?.payload ||
      cached.audience !== firstPaintAudience() ||
      !Number.isFinite(cachedAt) ||
      Date.now() - cachedAt > LIVE_MAP_OVERVIEW_SESSION_MAX_AGE_MS
    ) {
      window.sessionStorage.removeItem(LIVE_MAP_OVERVIEW_SESSION_KEY);
      return null;
    }
    return { payload: cached.payload, updatedAt: cachedAt };
  } catch {
    // Storage can be full or unavailable; the normal network path remains
    // authoritative in either case.
    return null;
  }
};

/*
|--------------------------------------------------------------------------
| Writing the first-paint slot is idle work, never response-frame work
|--------------------------------------------------------------------------
| Compacting this payload and writing it out is not cheap and it is not
| urgent. Measured against the staging overview (4.27 MB, 5,675 issue points)
| it is ~80-130 ms of JSON work that produces a 2.43 MB string, and
| `sessionStorage.setItem` then writes that string to disk SYNCHRONOUSLY --
| the main thread is blocked for the whole write, and nothing else runs:
| not a click, not a pan, not a paint.
|
| It used to run inline, on the exact frame the overview response was handed
| to React -- which is the frame the operator is most likely to be clicking
| on, right after a reload, and precisely when the map appeared to freeze.
| And it ran TWICE per fetch: once inside fetchLiveMapOverview below, and
| once again from the useMapData effect that exists to catch the HMR /
| already-in-memory case where no fetch happened at all.
|
| So: both call sites stay (each covers a case the other does not), but the
| work is deduped on the payload and deferred to an idle frame. The slot is a
| first-paint fallback for the NEXT load; it has never had a reason to be
| written before this one has finished painting.
*/
let pendingOverviewPersist = null;
let lastPersistedOverview = null;

const writeFirstPaintOverview = (payload, audience) => {
  try {
    const json = firstPaintJson({
      cached_at: Date.now(),
      audience,
      payload: toFirstPaintOverview(payload),
    });
    if (!json) throw new Error('first-paint slot too large');
    window.sessionStorage.setItem(LIVE_MAP_OVERVIEW_SESSION_KEY, json);
  } catch {
    // A large browser storage payload should never block live data rendering.
    // Drop the slot rather than leave an older one standing in for this.
    try {
      window.sessionStorage.removeItem(LIVE_MAP_OVERVIEW_SESSION_KEY);
    } catch {
      // Storage unavailable; first paint falls back to the network.
    }
  }
};

export const persistLiveMapOverview = (payload) => {
  if (typeof window === 'undefined' || !payload || typeof payload !== 'object') return;
  // Same response object as the write already queued or already done: the
  // second caller for this fetch has nothing to add.
  if (payload === lastPersistedOverview || payload === pendingOverviewPersist) return;
  pendingOverviewPersist = payload;
  // Taken now, with the response: by the idle frame the account may differ.
  const audience = firstPaintAudience();
  runWhenIdle(() => {
    // A newer response overtook this one while it waited. Writing the older
    // snapshot now would leave the slot behind the live data on purpose.
    if (pendingOverviewPersist !== payload) return;
    pendingOverviewPersist = null;
    lastPersistedOverview = payload;
    writeFirstPaintOverview(payload, audience);
  });
};

// The bootstrap above carries ONLY issue points (points_scope=issues), so on a
// fleet with few active faults it is close to empty -- which is why a hard
// refresh followed by a parliament click had nothing at all to draw until the
// scoped response landed, however well the bootstrap itself was cached.
//
// One slot, holding the most recently viewed parliament's compacted points, is
// enough to fix the case that actually happens: refresh, then go back to the
// area you were just looking at. It is deliberately a single slot rather than
// all eleven -- a parliament's compacted points run to roughly 1 MB and the
// browser gives the whole origin about 5 MB.
const MAP_DETAIL_SESSION_MAX_AGE_MS = 5 * 60_000;

export const readCachedMapDetailOverview = (parliament) => {
  if (typeof window === 'undefined' || !parliament) return null;
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(MAP_DETAIL_SESSION_KEY) || 'null');
    const cachedAt = Number(cached?.cached_at);
    if (
      !cached?.payload ||
      cached.audience !== firstPaintAudience() ||
      normalizeParliament(cached.parliament) !== normalizeParliament(parliament) ||
      !Number.isFinite(cachedAt) ||
      Date.now() - cachedAt > MAP_DETAIL_SESSION_MAX_AGE_MS
    ) {
      return null;
    }
    return { payload: cached.payload, updatedAt: cachedAt };
  } catch {
    // Storage can be unavailable or hold a payload from an older shape; the
    // network path stays authoritative either way.
    return null;
  }
};

const writeMapDetailOverview = (parliament, payload, audience) => {
  try {
    const json = firstPaintJson({
      cached_at: Date.now(),
      audience,
      parliament: String(parliament),
      payload: toFirstPaintOverview(payload),
    });
    if (!json) throw new Error('first-paint slot too large');
    window.sessionStorage.setItem(MAP_DETAIL_SESSION_KEY, json);
  } catch {
    // Over quota: drop the previous slot and retry once, so the area the
    // operator is looking at now replaces the one they have left.
    try {
      window.sessionStorage.removeItem(MAP_DETAIL_SESSION_KEY);
    } catch {
      // Nothing further to do; first paint falls back to the network.
    }
  }
};

// Same reasoning as persistLiveMapOverview above -- and this slot is the
// bigger of the two, since a parliament's points are the full network rather
// than just its faults. It is written from an effect that fires on every
// scoped response, so before this it put a synchronous multi-hundred-KB
// storage write on the frame that committed the parliament the operator had
// just clicked into.
let pendingDetailPersist = null;

export const persistMapDetailOverview = (parliament, payload) => {
  if (typeof window === 'undefined' || !parliament) return;
  if (!payload || typeof payload !== 'object' || !payload.points?.length) return;
  if (pendingDetailPersist === payload) return;
  pendingDetailPersist = payload;
  const audience = firstPaintAudience();
  runWhenIdle(() => {
    if (pendingDetailPersist !== payload) return;
    pendingDetailPersist = null;
    writeMapDetailOverview(parliament, payload, audience);
  });
};

// A clear (firstPaintCache.js) also cancels writes still waiting for idle.
onFirstPaintCacheCleared(() => {
  pendingOverviewPersist = null;
  pendingDetailPersist = null;
  lastPersistedOverview = null;
});

const normalizeParliament = (value) =>
  String(value || '')
    .trim()
    .toUpperCase();

let liveMapOverviewRequest = null;

export const MAP_DETAIL_OVERVIEW_STALE_MS = 10 * 60_000;
export const MAP_DETAIL_OVERVIEW_GC_MS = 30 * 60_000;
// One minute, the server's own revision cadence (see useMapData.js).
export const MAP_SCOPED_DETAIL_REFRESH_MS = 60_000;
export const MAP_SCOPED_DETAIL_STALE_MS = MAP_SCOPED_DETAIL_REFRESH_MS - 5_000;
// The unscoped (no parliament selected) detail fetch previously had NO
// periodic refresh at all -- it relied entirely on the realtime socket push,
// which itself defers while the tab is hidden/backgrounded (see
// src/services/realtime.js). On a system that must show live fault status,
// a push getting missed (a dropped socket event, a background tab that
// doesn't refocus for a while) meant this data had no way to self-correct;
// it would sit stale indefinitely until something else forced a refetch.
// This is a bounded safety-net poll, not the primary refresh path -- the
// socket push still delivers updates faster when it works.
export const MAP_UNSCOPED_DETAIL_REFRESH_MS = 60_000;

export const getMapDetailOverviewRefreshInterval = (parliament = null) =>
  normalizeParliament(parliament) ? MAP_SCOPED_DETAIL_REFRESH_MS : MAP_UNSCOPED_DETAIL_REFRESH_MS;

export const matchesMapDetailClassificationScope = (queryKey = [], update = {}) => {
  const params = queryKey?.[2];
  if (!params || params.scope !== 'map-detail') return false;
  const updateParliament = normalizeParliament(update.parlimen || update.parliament);
  const queryParliament = normalizeParliament(params.parlimen || params.parliament);
  // An unscoped detail query contains every parliament. If an older producer
  // cannot identify the parliament, invalidate all detail snapshots safely.
  return !updateParliament || !queryParliament || updateParliament === queryParliament;
};

export const buildMapDetailOverviewParams = (parliament = null) => ({
  include_heatmap: false,
  compact_points: 'packed',
  point_profile: 'map',
  zone_profile: 'map',
  ...(parliament ? { parlimen: parliament } : {}),
});

export const buildMapDetailOverviewQueryKey = (parliament = null) =>
  queryKeys.analytics.overview({
    scope: 'map-detail',
    ...buildMapDetailOverviewParams(parliament),
  });

export const fetchMapDetailOverview = async (parliament = null, { signal } = {}) => {
  const payload = await getLanternOverview({
    ...buildMapDetailOverviewParams(parliament),
    signal,
  });
  // getLanternOverview answers `{}` instead of throwing when the route is
  // unavailable (an HTML error page mid API restart, a 404 cooldown). Stored
  // as data, that empty object replaced the area's network: the map fell back
  // to the city's issue-only points and a filter ran on those (2026-10-12).
  // A failure keeps the previous snapshot in the query cache instead.
  const points = payload?.lantern_light_points ?? payload?.points ?? payload?.lanterns;
  if (!Array.isArray(points)) {
    throw new Error('lantern overview unavailable');
  }
  return payload;
};

export const prefetchMapDetailOverview = (queryClient, parliament) => {
  if (!queryClient || !parliament) return Promise.resolve();
  const queryKey = buildMapDetailOverviewQueryKey(parliament);
  return queryClient
    .prefetchQuery({
      queryKey,
      queryFn: ({ signal }) => fetchMapDetailOverview(parliament, { signal }),
      staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
      gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
    })
    .then(() => {
      runWhenIdle(() => {
        const payload = queryClient.getQueryData(queryKey);
        if (payload) normalizeLanternOverview(payload);
      });
    });
};

export const fetchLiveMapOverview = () => {
  if (!liveMapOverviewRequest) {
    liveMapOverviewRequest = getLanternOverview(LIVE_MAP_OVERVIEW_PARAMS)
      .then((payload) => {
        // The same guard as fetchMapDetailOverview: getLanternOverview
        // answers `{}` rather than throwing when the route fails, and stored
        // as data that empty answer drew "0 lanterns" in every area (QA, 20
        // Oct). Thrown, the query keeps any earlier snapshot and the map says
        // the data is unavailable.
        const points = payload?.lantern_light_points ?? payload?.points ?? payload?.lanterns;
        if (!Array.isArray(points) || !payload?.summary) {
          throw new Error('lantern overview unavailable');
        }
        persistLiveMapOverview(payload);
        return payload;
      })
      .finally(() => {
        liveMapOverviewRequest = null;
      });
  }
  return liveMapOverviewRequest;
};
