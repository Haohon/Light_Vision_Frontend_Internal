import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getLanternOverview } from '../../../api/analytics';
import { getSelmosOverviewPoints } from '../../../api/selmos';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';
import { readCachedOverview, writeCachedOverview } from '../overviewCache';

let liveOverviewRequest = null;
const LIVE_REFRESH_INTERVAL_MS = 30_000;
const OVERVIEW_BOOTSTRAP_QUERY_KEY = ['analytics', 'overview', 'bootstrap-cache'];
const pointIdentity = (point = {}) => String(
  point.node_id || point.lantern_id || point.eui64 || ''
).trim().toUpperCase();

const unpackSelmosOverview = (payload = {}) => {
  const fields = Array.isArray(payload.point_fields) ? payload.point_fields : null;
  const rows = Array.isArray(payload.points) ? payload.points : [];
  if (!fields?.length || !rows.some(Array.isArray)) return payload;

  return {
    ...payload,
    points: rows.map((row) => {
      if (!Array.isArray(row)) {
        return {
          ...row,
          source: 'selmos',
          data_source: 'selmos',
          is_selmos: true,
        };
      }
      const point = {};
      fields.forEach((field, index) => {
        const value = row[index];
        if (value !== null && value !== undefined) point[field] = value;
      });
      return {
        ...point,
        source: 'selmos',
        data_source: 'selmos',
        is_selmos: true,
      };
    }),
  };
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

export default function useMapData({ loadOverview = true, loadRoads = false } = {}) {
  const overviewQueryKey = queryKeys.analytics.overview();
  const cachedOverviewQuery = useQuery({
    queryKey: OVERVIEW_BOOTSTRAP_QUERY_KEY,
    queryFn: readCachedOverview,
    enabled: loadOverview,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const overviewQuery = useQuery({
    queryKey: overviewQueryKey,
    queryFn: fetchLiveOverview,
    enabled: loadOverview,
    select: normalizeLanternOverview,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    structuralSharing: false,
  });
  const liveOverview = overviewQuery.data || null;
  const baseOverview = liveOverview || cachedOverviewQuery.data?.payload || null;
  const selmosQuery = useQuery({
    queryKey: ['selmos', 'live-overview-points'],
    queryFn: () => getSelmosOverviewPoints({ compact: 'packed' }),
    enabled: loadOverview,
    select: unpackSelmosOverview,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    staleTime: LIVE_REFRESH_INTERVAL_MS - 5_000,
    placeholderData: (previousData) => previousData,
    retry: false,
  });
  const overview = useMemo(() => {
    if (!baseOverview) return null;
    const selmosPoints = Array.isArray(selmosQuery.data?.points)
      ? selmosQuery.data.points
      : (Array.isArray(selmosQuery.data) ? selmosQuery.data : []);
    if (!selmosPoints.length) return baseOverview;

    // Keep this merge local to the map overview. SELMOS points carry their
    // own normalized last state (including stale/offline nodes) and are not
    // fed into the statistics or right-sidebar queries.
    const selmosByIdentity = new Map(
      selmosPoints
        .map((point) => [pointIdentity(point), point])
        .filter(([identity]) => Boolean(identity))
    );
    const consumedSelmosIds = new Set();
    let replacedCount = 0;
    const mergedBasePoints = (baseOverview.points || []).map((point) => {
      const identity = pointIdentity(point);
      const liveSelmosPoint = selmosByIdentity.get(identity);
      if (!liveSelmosPoint) return point;
      consumedSelmosIds.add(identity);
      replacedCount += 1;
      // The dedicated SELMOS endpoint is authoritative for current SELMOS
      // state; preserve only non-live inventory fields from the base overview.
      return { ...point, ...liveSelmosPoint };
    });
    const additionalSelmosPoints = selmosPoints.filter((point) => {
      const identity = pointIdentity(point);
      if (!identity || consumedSelmosIds.has(identity)) return false;
      consumedSelmosIds.add(identity);
      return Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lng));
    });
    if (!replacedCount && !additionalSelmosPoints.length) return baseOverview;
    return {
      ...baseOverview,
      points: [...mergedBasePoints, ...additionalSelmosPoints],
    };
  }, [baseOverview, selmosQuery.data]);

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

  const error = (!overview && overviewQuery.error)
    || boundariesQuery.error
    || roadsQuery.error;

  return {
    dataError: error?.message || null,
    geoJsonData: boundariesQuery.data || null,
    isFetching: overviewQuery.isFetching || selmosQuery.isFetching,
    isPending: (!overview && loadOverview && overviewQuery.isPending)
      || boundariesQuery.isPending,
    overview,
    refetchOverview: overviewQuery.refetch,
    roadsGeoJson: roadsQuery.data || null,
  };
}
