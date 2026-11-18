import { useMemo } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  buildMapDetailOverviewQueryKey,
  fetchMapDetailOverview,
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_DETAIL_OVERVIEW_STALE_MS,
} from '../../map/liveMapOverviewQuery';
import { normalizeName } from '../../map/lanternAreas';
import { liveAreaSectionRow } from '../liveAreaSections';

/*
 * Each area's Live map sections (liveAreaSections.js), from the area payload
 * the Live map itself loads -- the same query key, so an area the map already
 * holds costs nothing, and one fetched here is ready when the map opens it.
 *
 * One area at a time: each is a few hundred KB built server-side, and a burst
 * of them is what starved the map's own click (live-warmup-starves-scoped-
 * request). Only the first area not yet settled is enabled; when it settles
 * the hook renders again and the next one starts.
 *
 * @returns {{ rows: Array, loading: boolean, failed: string[] }}
 */
export default function useLiveAreaSections(areaNames = [], { enabled = true } = {}) {
  const queryClient = useQueryClient();
  const areas = useMemo(() => {
    const seen = new Set();
    return areaNames
      .map((name) => ({ name, key: normalizeName(name) }))
      .filter(({ key }) => key && !seen.has(key) && seen.add(key));
  }, [areaNames]);

  let open = enabled;
  const queries = areas.map(({ key }) => {
    const queryKey = buildMapDetailOverviewQueryKey(key);
    const query = {
      queryKey,
      queryFn: ({ signal }) => fetchMapDetailOverview(key, { signal }),
      staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
      gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
      refetchOnWindowFocus: false,
      retry: 1,
      enabled: open,
    };
    const state = queryClient.getQueryState(queryKey);
    if (!(state?.data !== undefined || state?.status === 'error')) open = false;
    return query;
  });
  const results = useQueries({ queries });

  const dataStamp = results.map((result) => `${result.status}:${result.dataUpdatedAt}`).join('|');
  return useMemo(() => {
    const at = Date.now();
    const rows = [];
    const failed = [];
    let loading = false;
    areas.forEach(({ name }, index) => {
      const result = results[index];
      if (result?.data) rows.push(liveAreaSectionRow(name, result.data, at));
      else if (result?.isError) failed.push(name);
      else loading = true;
    });
    return { rows, loading, failed };
    // results is a new array each render; dataStamp is what changes the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, dataStamp]);
}
