import { getLanternOverview } from '../../api/analytics';
import { queryKeys } from '../../query/queryKeys';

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

let liveMapOverviewRequest = null;

export const MAP_DETAIL_OVERVIEW_STALE_MS = 10 * 60_000;
export const MAP_DETAIL_OVERVIEW_GC_MS = 30 * 60_000;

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

export const prefetchMapDetailOverview = (queryClient, parliament) => {
  if (!queryClient || !parliament) return Promise.resolve();
  const params = buildMapDetailOverviewParams(parliament);
  return queryClient.prefetchQuery({
    queryKey: buildMapDetailOverviewQueryKey(parliament),
    queryFn: ({ signal }) => getLanternOverview({ ...params, signal }),
    staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
    gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
  });
};

export const fetchLiveMapOverview = () => {
  if (!liveMapOverviewRequest) {
    liveMapOverviewRequest = getLanternOverview(LIVE_MAP_OVERVIEW_PARAMS)
      .finally(() => {
        liveMapOverviewRequest = null;
      });
  }
  return liveMapOverviewRequest;
};
