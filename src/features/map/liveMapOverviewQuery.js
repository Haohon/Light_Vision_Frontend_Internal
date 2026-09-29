import { getLanternOverview } from '../../api/analytics.js';
import { queryKeys } from '../../query/queryKeys.js';
import { normalizeLanternOverview } from './mapData.js';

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
const LIVE_MAP_OVERVIEW_SESSION_KEY = 's5.live-map-overview.v2';
const LIVE_MAP_OVERVIEW_SESSION_MAX_AGE_MS = 5 * 60_000;

// The full raw overview can contain thousands of point rows and exceed the
// browser's roughly 5 MB session-storage limit. Retain only the fields the
// overview glow/3D preview needs, so selecting a parliament after refresh has
// visible lanterns before the full live response returns.
const FIRST_PAINT_POINT_FIELDS = [
  'id', 'lantern_id', 'node_id', 'eui64',
  'display_lat', 'display_lon', 'location_lat', 'location_lon', 'location_lng',
  'latitude', 'longitude', 'lat', 'lng', 'lon', 'gps_latitude', 'gps_longitude',
  'gps_lat', 'gps_lng', 'parlimen', 'parliament', 'region', 'zone',
  'status', 'status_source', 'status_evaluated_at', 'controller_status',
  'availability_status', 'last_heartbeat_at', 'last_seen_at', 'sampled_at',
  'group_id', 'group_name', 'group', 'jalan', 'road_name', 'pole_id',
  'visual_bearing', 'lantern_bearing', 'bearing', 'arm_slot',
];

const toFirstPaintPoint = (point = {}) => FIRST_PAINT_POINT_FIELDS.reduce((compact, field) => {
  if (point[field] !== undefined && point[field] !== null) compact[field] = point[field];
  return compact;
}, {});

const toFirstPaintOverview = (payload = {}) => {
  const normalized = normalizeLanternOverview(payload);
  return {
    summary: normalized.summary || {},
    zones: normalized.zones || [],
    incidents: (normalized.incidents || []).slice(0, 250),
    points: (normalized.points || []).map(toFirstPaintPoint),
  };
};

export const readCachedLiveMapOverview = () => {
  if (typeof window === 'undefined') return null;
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(LIVE_MAP_OVERVIEW_SESSION_KEY) || 'null');
    const cachedAt = Number(cached?.cached_at);
    if (
      !cached?.payload
      || !Number.isFinite(cachedAt)
      || Date.now() - cachedAt > LIVE_MAP_OVERVIEW_SESSION_MAX_AGE_MS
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

const writeFirstPaintOverview = (payload) => {
  try {
    window.sessionStorage.setItem(LIVE_MAP_OVERVIEW_SESSION_KEY, JSON.stringify({
      cached_at: Date.now(),
      payload: toFirstPaintOverview(payload),
    }));
  } catch {
    // A large browser storage payload should never block live data rendering.
  }
};

export const persistLiveMapOverview = (payload) => {
  if (typeof window === 'undefined' || !payload || typeof payload !== 'object') return;
  // Same response object as the write already queued or already done: the
  // second caller for this fetch has nothing to add.
  if (payload === lastPersistedOverview || payload === pendingOverviewPersist) return;
  pendingOverviewPersist = payload;
  runWhenIdle(() => {
    // A newer response overtook this one while it waited. Writing the older
    // snapshot now would leave the slot behind the live data on purpose.
    if (pendingOverviewPersist !== payload) return;
    pendingOverviewPersist = null;
    lastPersistedOverview = payload;
    writeFirstPaintOverview(payload);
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
const MAP_DETAIL_SESSION_KEY = 's5.live-map-detail.v1';
const MAP_DETAIL_SESSION_MAX_AGE_MS = 5 * 60_000;

export const readCachedMapDetailOverview = (parliament) => {
  if (typeof window === 'undefined' || !parliament) return null;
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(MAP_DETAIL_SESSION_KEY) || 'null');
    const cachedAt = Number(cached?.cached_at);
    if (
      !cached?.payload
      || normalizeParliament(cached.parliament) !== normalizeParliament(parliament)
      || !Number.isFinite(cachedAt)
      || Date.now() - cachedAt > MAP_DETAIL_SESSION_MAX_AGE_MS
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

const writeMapDetailOverview = (parliament, payload) => {
  try {
    window.sessionStorage.setItem(MAP_DETAIL_SESSION_KEY, JSON.stringify({
      cached_at: Date.now(),
      parliament: String(parliament),
      payload: toFirstPaintOverview(payload),
    }));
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
  runWhenIdle(() => {
    if (pendingDetailPersist !== payload) return;
    pendingDetailPersist = null;
    writeMapDetailOverview(parliament, payload);
  });
};

const normalizeParliament = (value) => String(value || '').trim().toUpperCase();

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

export const getMapDetailOverviewRefreshInterval = (parliament = null) => (
  normalizeParliament(parliament) ? MAP_SCOPED_DETAIL_REFRESH_MS : MAP_UNSCOPED_DETAIL_REFRESH_MS
);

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

export const buildMapDetailOverviewQueryKey = (parliament = null) => (
  queryKeys.analytics.overview({
    scope: 'map-detail',
    ...buildMapDetailOverviewParams(parliament),
  })
);

export const fetchMapDetailOverview = async (parliament = null, { signal } = {}) => {
  return getLanternOverview({
    ...buildMapDetailOverviewParams(parliament),
    signal,
  });
};

export const prefetchMapDetailOverview = (queryClient, parliament) => {
  if (!queryClient || !parliament) return Promise.resolve();
  const queryKey = buildMapDetailOverviewQueryKey(parliament);
  return queryClient.prefetchQuery({
    queryKey,
    queryFn: ({ signal }) => fetchMapDetailOverview(parliament, { signal }),
    staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
    gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
  }).then(() => {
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
        persistLiveMapOverview(payload);
        return payload;
      })
      .finally(() => {
        liveMapOverviewRequest = null;
      });
  }
  return liveMapOverviewRequest;
};
