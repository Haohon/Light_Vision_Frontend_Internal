import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getLanternIncidents } from '../../../api/analytics';
import { buildFieldReportTimeline, faultWindowFor } from '../fieldReportTimeline';

/*
 * The data behind one report's timeline: the report, the last reading, and the
 * system's faults around the found date (one indexed request, only while the
 * timeline is shown; the window's end moves on the hour, not every render).
 */
export function useFieldReportTimeline({ report, identities, lastReadingMs, enabled = true }) {
  const nowMinute = Math.floor(Date.now() / 60_000) * 60_000;
  const faultWindow = report ? faultWindowFor(report, nowMinute) : null;
  const fromMs = faultWindow?.fromMs ?? null;
  const toMs = faultWindow?.toMs ?? null;
  const fetchFaults = enabled && Boolean(identities) && fromMs !== null;
  const query = useQuery({
    queryKey: ['analytics', 'lantern-incidents', identities, fromMs, toMs],
    queryFn: ({ signal }) =>
      getLanternIncidents({
        identities,
        from: new Date(fromMs).toISOString(),
        to: new Date(toMs).toISOString(),
        signal,
      }),
    enabled: fetchFaults,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: 1,
    placeholderData: keepPreviousData,
  });
  const faultState = !fetchFaults
    ? 'off'
    : query.isError
      ? 'error'
      : query.data
        ? 'ready'
        : 'loading';
  const faultData = query.data;
  return useMemo(
    () =>
      buildFieldReportTimeline({
        report,
        lastReadingMs,
        faults: {
          state: faultState,
          data: faultData,
          window: fromMs === null ? null : { fromMs, toMs },
        },
        nowMs: nowMinute,
      }),
    [report, lastReadingMs, faultState, faultData, fromMs, toMs, nowMinute],
  );
}
