import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getLanternOverview } from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';
import { readCachedOverview, writeCachedOverview } from '../overviewCache';
import {
  buildMapDetailOverviewParams,
  buildMapDetailOverviewQueryKey,
  fetchLiveMapOverview,
  LIVE_MAP_OVERVIEW_PARAMS,
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_DETAIL_OVERVIEW_STALE_MS,
} from '../liveMapOverviewQuery';

const LIVE_REFRESH_INTERVAL_MS = 30_000;
const OVERVIEW_BOOTSTRAP_QUERY_KEY = ['analytics', 'overview', 'bootstrap-cache'];

export default function useMapData({
  detailParliament = null,
  loadDetailPoints = false,
  loadOverview = true,
  loadRoads = false,
} = {}) {
  const detailOverviewParams = useMemo(
    () => buildMapDetailOverviewParams(detailParliament),
    [detailParliament]
  );
  const overviewQueryKey = buildMapDetailOverviewQueryKey(detailParliament);
  const cachedOverviewQuery = useQuery({
    queryKey: OVERVIEW_BOOTSTRAP_QUERY_KEY,
    queryFn: readCachedOverview,
    enabled: loadOverview,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  // The first paint only needs current issue points, zones, and summary
  // counters. This response is a fraction of the full 38k-lantern payload and
  // is also shared with the notification bootstrap on the Live Map route.
  const fastOverviewQuery = useQuery({
    queryKey: queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS),
    queryFn: fetchLiveMapOverview,
    enabled: loadOverview,
    select: normalizeLanternOverview,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    // This response is intentionally small. Preserve equal zones and
    // parliament aggregates so a polling tick cannot retrigger 38k-device
    // grouping work when only evaluated_at changed.
  });

  const bootstrapOverview = fastOverviewQuery.data
    || cachedOverviewQuery.data?.payload
    || null;

  const detailOverviewQuery = useQuery({
    queryKey: overviewQueryKey,
    queryFn: ({ signal }) => getLanternOverview({ ...detailOverviewParams, signal }),
    enabled: loadOverview && loadDetailPoints,
    select: normalizeLanternOverview,
    staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
    gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
    refetchOnWindowFocus: false,
    structuralSharing: false,
  });
  const detailOverview = loadDetailPoints ? detailOverviewQuery.data : null;
  const overview = useMemo(() => {
    const metadata = bootstrapOverview || detailOverview;
    if (!metadata) return null;
    return {
      summary: metadata.summary || {},
      zones: metadata.zones || [],
      incidents: metadata.incidents || [],
      density: metadata.density || detailOverview?.density || null,
      // Detailed points are deliberately scoped/on-demand. The default map
      // uses the issue-only bootstrap and packed density bins, so ordinary
      // camera gestures never hydrate all 38k lanterns.
      points: detailOverview?.points || metadata.points || [],
    };
  }, [bootstrapOverview, detailOverview]);

  useEffect(() => {
    if (!fastOverviewQuery.data) return undefined;
    const save = () => writeCachedOverview(fastOverviewQuery.data);
    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(save, { timeout: 5000 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(save, 500);
    return () => window.clearTimeout(timer);
  }, [fastOverviewQuery.data]);

  const boundariesQuery = useQuery({
    queryKey: queryKeys.staticAssets.parliamentBoundaries,
    queryFn: () => fetchOptionalJsonAsset([
      '/data/kuala-lumpur-parlimen.geojson',
      '/data/Kuala_Lumpur_parlimen.geojson',
    ]),
    staleTime: Infinity,
  });

  const roadsQuery = useQuery({
    queryKey: queryKeys.staticAssets.roadNetwork,
    queryFn: () => fetchOptionalJsonAsset(['/data/kl-roads.geojson']),
    enabled: loadRoads,
    staleTime: Infinity,
  });

  const error = (!overview && (fastOverviewQuery.error || detailOverviewQuery.error))
    || boundariesQuery.error
    || roadsQuery.error;

  return {
    bootstrapOverview,
    dataError: error?.message || null,
    geoJsonData: boundariesQuery.data || null,
    hasDetailOverview: Boolean(detailOverview),
    isFetching: fastOverviewQuery.isFetching
      || (loadDetailPoints && detailOverviewQuery.isFetching),
    isPending: (!overview && loadOverview
      && (fastOverviewQuery.isPending || cachedOverviewQuery.isPending))
      || boundariesQuery.isPending,
    overview,
    refetchOverview: async () => {
      await fastOverviewQuery.refetch();
      if (loadDetailPoints) await detailOverviewQuery.refetch();
    },
    roadsGeoJson: roadsQuery.data || null,
  };
}
