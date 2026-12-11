import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  buildMapDetailOverviewQueryKey,
  fetchMapDetailOverview,
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_DETAIL_OVERVIEW_STALE_MS,
} from '../../map/liveMapOverviewQuery';
import { normalizeName } from '../../map/lanternAreas';
import { liveAreaSectionRow } from '../liveAreaSections';
import { readCachedAreaRows, writeCachedAreaRows } from '../liveAreaRowsCache';

/*
 * Each area's Live map sections (liveAreaSections.js), from the area payload
 * the Live map itself loads -- the same query key, so an area the map already
 * holds costs nothing, and one fetched here is ready when the map opens it.
 *
 * A few areas at a time: each is a few hundred KB built server-side, and a
 * burst of them is what starved the map's own click (live-warmup-starves-
 * scoped-request). Only the first `concurrency` areas not yet settled are
 * enabled; as each settles the hook renders again and the next one starts.
 * One at a time by default; the Statistic page, which has no map click to
 * starve, asks for three (26 Nov 2026: one at a time took ~7 s for 11 areas).
 *
 * `firstPaint`: until every area has its own answer, an area not yet fetched
 * is counted from its last visit's row (liveAreaRowsCache.js) when every such
 * area has one, so the figures show at once; `provisionalAt` is then the
 * oldest of those rows' times, and null once the figures are all this visit's.
 *
 * @returns {{ rows: Array, loading: boolean, failed: string[], provisionalAt: number|null }}
 */
export default function useLiveAreaSections(
  areaNames = [],
  { enabled = true, concurrency = 1, firstPaint = false } = {},
) {
  const queryClient = useQueryClient();
  const areas = useMemo(() => {
    const seen = new Set();
    return areaNames
      .map((name) => ({ name, key: normalizeName(name) }))
      .filter(({ key }) => key && !seen.has(key) && seen.add(key));
  }, [areaNames]);

  let budget = enabled ? Math.max(1, Number(concurrency) || 1) : 0;
  const queries = areas.map(({ key }) => {
    const queryKey = buildMapDetailOverviewQueryKey(key);
    const query = {
      queryKey,
      queryFn: ({ signal }) => fetchMapDetailOverview(key, { signal }),
      staleTime: MAP_DETAIL_OVERVIEW_STALE_MS,
      gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
      refetchOnWindowFocus: false,
      retry: 1,
      enabled: budget > 0,
    };
    const state = queryClient.getQueryState(queryKey);
    if (!(state?.data !== undefined || state?.status === 'error')) budget -= 1;
    return query;
  });
  const results = useQueries({ queries });

  // Read once per mount: rows this visit counts are written below, and must
  // not stand in for themselves.
  const [cached] = useState(() => (firstPaint ? readCachedAreaRows() : {}));

  const dataStamp = results.map((result) => `${result.status}:${result.dataUpdatedAt}`).join('|');
  // Each area is counted once per payload (3 Dec 2026). Recounting every area
  // whenever one more arrived counted 1 + 2 + ... + 11 = 66 areas for 11, and
  // the counting is the slow part (~1.6 s of the main thread against ~0.14 s).
  const rowsByArea = useRef(new Map());
  const counted = useMemo(() => {
    const at = Date.now();
    return areas.map(({ name, key }, index) => {
      const result = results[index];
      if (!result?.data) return null;
      const known = rowsByArea.current.get(key);
      if (known && known.data === result.data && known.name === name) return known.row;
      const row = liveAreaSectionRow(name, result.data, at);
      rowsByArea.current.set(key, { data: result.data, name, row });
      return row;
    });
    // results is a new array each render; dataStamp is what changes the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, dataStamp]);

  useEffect(() => {
    if (!firstPaint) return;
    const entries = {};
    areas.forEach(({ key }, index) => {
      if (counted[index]) {
        entries[key] = { at: results[index]?.dataUpdatedAt || Date.now(), row: counted[index] };
      }
    });
    writeCachedAreaRows(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstPaint, counted]);

  return useMemo(() => {
    const rows = [];
    const failed = [];
    const waiting = [];
    areas.forEach((area, index) => {
      if (counted[index]) rows.push(counted[index]);
      else if (results[index]?.isError) failed.push(area.name);
      else waiting.push(area);
    });
    let provisionalAt = null;
    if (waiting.length && waiting.every(({ key }) => cached[key])) {
      for (const { name, key } of waiting) {
        rows.push({ ...cached[key].row, name });
        provisionalAt = Math.min(provisionalAt ?? Infinity, cached[key].at);
      }
    }
    return { rows, loading: waiting.length > 0, failed, provisionalAt };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, counted, cached]);
}
