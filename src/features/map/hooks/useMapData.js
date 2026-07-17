import { useEffect } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getLanternOverview } from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import { fetchOptionalJsonAsset, normalizeLanternOverview } from '../mapData';

export default function useMapData() {
  const overviewQuery = useQuery({
    queryKey: queryKeys.analytics.overview(),
    queryFn: () => getLanternOverview(),
    select: normalizeLanternOverview,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 25_000,
    placeholderData: keepPreviousData,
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
    staleTime: Infinity,
  });

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) overviewQuery.refetch();
    };
    window.addEventListener('dashboard:refresh', refresh);
    return () => window.removeEventListener('dashboard:refresh', refresh);
  }, [overviewQuery]);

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
