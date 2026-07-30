import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { getLanternOverview } from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';
import { readCachedOverview, writeCachedOverview } from '../overviewCache';

let liveOverviewRequest = null;

const fetchLiveOverview = () => {
  if (!liveOverviewRequest) {
    liveOverviewRequest = getLanternOverview({ include_heatmap: false, compact_points: true })
      .then((payload) => {
        void writeCachedOverview(payload);
        return payload;
      })
      .finally(() => {
        liveOverviewRequest = null;
      });
  }
  return liveOverviewRequest;
};

export default function useMapData({ loadRoads = false } = {}) {
  const queryClient = useQueryClient();
  const overviewQueryKey = queryKeys.analytics.overview();
  const overviewQuery = useQuery({
    queryKey: overviewQueryKey,
    queryFn: async () => {
      // Refetches should wait for fresh data. Cache restoration is only for a
      // cold browser reload where TanStack Query has no in-memory snapshot.
      if (queryClient.getQueryData(overviewQueryKey)) return fetchLiveOverview();

      const cached = await readCachedOverview();
      if (!cached) return fetchLiveOverview();

      window.setTimeout(() => {
        fetchLiveOverview()
          .then((payload) => queryClient.setQueryData(overviewQueryKey, payload))
          .catch(() => {});
      }, 0);
      return cached.payload;
    },
    select: normalizeLanternOverview,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 25_000,
    placeholderData: keepPreviousData,
    structuralSharing: false,
  });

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

  const error = (!overviewQuery.data && overviewQuery.error)
    || boundariesQuery.error
    || roadsQuery.error;

  return {
    dataError: error?.message || null,
    geoJsonData: boundariesQuery.data || null,
    isPending: overviewQuery.isPending || boundariesQuery.isPending,
    overview: overviewQuery.data || null,
    refetchOverview: overviewQuery.refetch,
    roadsGeoJson: roadsQuery.data || null,
  };
}
