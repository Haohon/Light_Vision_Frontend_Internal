import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getLanternOverview } from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';
import { readCachedOverview, writeCachedOverview } from '../overviewCache';

let liveOverviewRequest = null;
let fastOverviewRequest = null;
const LIVE_REFRESH_INTERVAL_MS = 30_000;
const FULL_OVERVIEW_HYDRATION_DELAY_MS = 1_000;
const OVERVIEW_BOOTSTRAP_QUERY_KEY = ['analytics', 'overview', 'bootstrap-cache'];
const FAST_OVERVIEW_PARAMS = {
  include_heatmap: false,
  compact_points: 'packed',
  points_scope: 'issues',
};
const fetchLiveOverview = () => {
  if (!liveOverviewRequest) {
    // Packed points cut the 38k-lantern JSON payload roughly in half. The
    // normalizer expands it once after parsing.
    liveOverviewRequest = getLanternOverview({ include_heatmap: false, compact_points: 'packed' })
      .finally(() => {
        liveOverviewRequest = null;
      });
  }
  return liveOverviewRequest;
};

const fetchFastOverview = () => {
  if (!fastOverviewRequest) {
    fastOverviewRequest = getLanternOverview(FAST_OVERVIEW_PARAMS)
      .finally(() => {
        fastOverviewRequest = null;
      });
  }
  return fastOverviewRequest;
};

export default function useMapData({ loadOverview = true, loadRoads = false } = {}) {
  const overviewQueryKey = queryKeys.analytics.overview();
  const [hydrateFullOverview, setHydrateFullOverview] = useState(false);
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
    queryKey: queryKeys.analytics.overview({ points_scope: 'issues' }),
    queryFn: fetchFastOverview,
    enabled: loadOverview,
    select: normalizeLanternOverview,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    structuralSharing: false,
  });

  const bootstrapOverview = cachedOverviewQuery.data?.payload
    || fastOverviewQuery.data
    || null;

  useEffect(() => {
    if (!loadOverview) {
      setHydrateFullOverview(false);
      return undefined;
    }
    if (!bootstrapOverview || hydrateFullOverview) return undefined;
    const timer = window.setTimeout(
      () => setHydrateFullOverview(true),
      FULL_OVERVIEW_HYDRATION_DELAY_MS
    );
    return () => window.clearTimeout(timer);
  }, [bootstrapOverview, hydrateFullOverview, loadOverview]);

  const overviewQuery = useQuery({
    queryKey: overviewQueryKey,
    queryFn: fetchLiveOverview,
    enabled: loadOverview && hydrateFullOverview,
    select: normalizeLanternOverview,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    structuralSharing: false,
  });
  const liveOverview = overviewQuery.data || null;
  const baseOverview = liveOverview || bootstrapOverview;
  // One API response is one atomic map snapshot. Merging a separately timed
  // provider response made the first paint internally inconsistent.
  const overview = baseOverview;

  useEffect(() => {
    if (!liveOverview) return undefined;
    const save = () => writeCachedOverview(liveOverview);
    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(save, { timeout: 5000 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(save, 500);
    return () => window.clearTimeout(timer);
  }, [liveOverview]);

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

  const error = (!overview && (fastOverviewQuery.error || overviewQuery.error))
    || boundariesQuery.error
    || roadsQuery.error;

  return {
    dataError: error?.message || null,
    geoJsonData: boundariesQuery.data || null,
    isFetching: fastOverviewQuery.isFetching
      || overviewQuery.isFetching,
    isPending: (!overview && loadOverview
      && (fastOverviewQuery.isPending || cachedOverviewQuery.isPending))
      || boundariesQuery.isPending,
    overview,
    refetchOverview: async () => {
      await fastOverviewQuery.refetch();
      if (hydrateFullOverview) await overviewQuery.refetch();
    },
    roadsGeoJson: roadsQuery.data || null,
  };
}
