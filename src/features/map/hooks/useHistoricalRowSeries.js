import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getHistoricalAreaSeries } from '../../../api/analytics';
import { countForTokens } from '../historicalStateDimensions';

const STALE_MS = 5 * 60 * 1000;
const GC_MS = 30 * 60 * 1000;
const addDays = (date, days) => {
  const parsed = Date.parse(`${date}T12:00:00+08:00`);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed + days * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
};

const seriesQuery = (date, parliament, group, enabled) => ({
  queryKey: [
    'analytics',
    'historical-area-series',
    date,
    parliament || null,
    (parliament && group) || null,
  ],
  queryFn: ({ signal }) =>
    getHistoricalAreaSeries({
      date,
      ...(parliament ? { parlimen: parliament } : {}),
      ...(parliament && group ? { group } : {}),
      signal,
    }),
  enabled: Boolean(enabled && date),
  staleTime: STALE_MS,
  gcTime: GC_MS,
  refetchOnWindowFocus: false,
});

/*
 * A picked panel row's figure for every hour of the night, and of the night
 * before for the "vs yesterday" comparison (user, 2026-10-20: the chart
 * follows the row). Points are { hour, time, value } in night order, the
 * shape the trend chart draws; an hour not reached yet is null.
 */
export default function useHistoricalRowSeries({
  enabled = false,
  date = null,
  parliament = null,
  group = null,
  tokens = [],
}) {
  const active = enabled && tokens.length > 0;
  const current = useQuery(seriesQuery(date, parliament, group, active));
  const previous = useQuery(
    seriesQuery(date ? addDays(date, -1) : null, parliament, group, active),
  );
  const toPoints = (data) =>
    Array.isArray(data?.hours)
      ? data.hours.map(({ hour, counts }) => ({
          hour,
          time: `${String(hour).padStart(2, '0')}:00`,
          value: counts ? countForTokens(counts, tokens) : null,
        }))
      : [];
  const tokenKey = tokens.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trendData = useMemo(() => toPoints(current.data), [current.data, tokenKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const previousTrendData = useMemo(() => toPoints(previous.data), [previous.data, tokenKey]);
  return {
    active,
    trendData,
    previousTrendData,
    isFetching: current.isFetching,
    isPreviousFetching: previous.isFetching,
    isLoading: active && current.isPending,
  };
}
