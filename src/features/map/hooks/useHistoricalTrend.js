import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getHistoricalIssueTrend } from '../../../api/analytics.js';
import {
  HISTORICAL_HOURS,
  HISTORICAL_OPERATION_START_HOUR,
  HISTORICAL_OPERATIONAL_WINDOW_END_HOUR,
  resolveHistoricalCalendarDate,
  HISTORICAL_ISSUE_CACHE_VERSION,
  getHistoricalPointFaultCount,
} from '../historicalNight.js';

const shiftIsoDate = (isoDate, days) => {
  const [year, month, day] = String(isoDate || '')
    .split('-')
    .map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
};

export const getPointFaultCount = getHistoricalPointFaultCount;

// A past day's trend is immutable, and today's only gains an hour at a time, so
// these can be held as long as the map snapshots are (30 min / 2 h) instead of
// being refetched every 5 minutes each time the tab is reopened.
const TREND_STALE_MS = 30 * 60_000;
const TREND_GC_MS = 2 * 60 * 60_000;

const trendParams = (date, parliamentName = null, snapshot = null) => {
  if (!date) return null;
  const params = { date };
  if (snapshot) params.snapshot = snapshot;
  if (parliamentName) params.parlimen = parliamentName;
  return params;
};

const trendQueryKey = (params) => [
  'analytics',
  'historical-issue-trend',
  HISTORICAL_ISSUE_CACHE_VERSION,
  params,
];

const trendQueryOptions = (params) => ({
  queryKey: trendQueryKey(params),
  // No abort signal: a finished day never changes, and the server completes an
  // abandoned request anyway, so letting it land in the cache is free while
  // aborting it meant re-running the same query on the next mount.
  queryFn: () => getHistoricalIssueTrend(params),
  staleTime: TREND_STALE_MS,
  gcTime: TREND_GC_MS,
});

/**
 * Warm the trend before the Historical tab is opened.
 *
 * This query lives inside the historical panel, so without a prefetch it cannot
 * even start until that panel's chunk has downloaded and mounted -- the request
 * was serialised behind the code. Measured 1.4s for the day and 2.3s for the
 * previous day against the staging API, which is what the "Loading previous
 * day" placeholder was waiting on.
 */
export const prefetchHistoricalTrend = (
  queryClient,
  { date, parliamentName = null, snapshot = null, sequential = false } = {},
) => {
  if (!queryClient || !date) return Promise.resolve();
  const current = trendParams(date, parliamentName, snapshot);
  const previousDate = shiftIsoDate(date, -1);
  const previous = trendParams(previousDate, parliamentName, snapshot);
  // The next operation day is part of the chart, not a comparison: it supplies
  // the rail's 07:00-18:00 tail.
  const next = trendParams(shiftIsoDate(date, 1), parliamentName, snapshot);
  const days = [next, current, previous].filter(Boolean);
  // Sequential is for background warm-ups: one request at a time leaves the
  // browser's other connections free for whatever the operator does next.
  if (sequential) {
    return days.reduce(
      (chain, params) => chain.then(() => queryClient.prefetchQuery(trendQueryOptions(params))),
      Promise.resolve(),
    );
  }
  return Promise.all(days.map((params) => queryClient.prefetchQuery(trendQueryOptions(params))));
};

/*
| The trend endpoint answers for the BACKEND's operation day, which still runs
| 07:00 -> 06:59. An 18:00-based rail spans two of those:
|
|   18:00-23:00 and 00:00-06:00   ->  operation day D      (its evening + small hours)
|   07:00-17:00                   ->  operation day D + 1  (that day's daytime)
|
| Asking only for D returns D's OWN daytime for hours 7-17 -- a full 24 hours
| before where those hours sit on the rail. It reads as plausible because
| confirmed faults in daylight are usually zero either way, which is exactly
| what makes it dangerous: the chart's daytime tail was silently a different
| day's. Splicing the two responses puts every hour on the day the rail says.
*/
export const spliceOperationalDayTrend = (currentDayRows, nextDayRows) => {
  const byHour = new Map();
  (Array.isArray(currentDayRows) ? currentDayRows : []).forEach((row) => {
    if (row && Number.isFinite(Number(row.hour))) byHour.set(Number(row.hour), row);
  });
  // The daytime tail is the following operation day's, so it overwrites.
  (Array.isArray(nextDayRows) ? nextDayRows : []).forEach((row) => {
    const hour = Number(row?.hour);
    if (!Number.isFinite(hour)) return;
    if (hour >= HISTORICAL_OPERATIONAL_WINDOW_END_HOUR && hour < HISTORICAL_OPERATION_START_HOUR) {
      byHour.set(hour, row);
    }
  });
  return HISTORICAL_HOURS.map((hour) => byHour.get(hour)).filter(Boolean);
};

export const normalize24HourTrendData = (rawTrend, isLoading = false, historicalDate = null) => {
  const rawMap = new Map();
  if (Array.isArray(rawTrend)) {
    rawTrend.forEach((item) => {
      if (item && Number.isFinite(Number(item.hour))) {
        rawMap.set(Number(item.hour), item);
      }
    });
  }

  const now = new Date();

  return HISTORICAL_HOURS.map((hour) => {
    // The operational day starts at 18:00 and crosses midnight, so an hour's
    // calendar date is not derivable from the hour alone. One resolver, shared
    // with the map query, keeps the trend's future-hour test on the same
    // instants the map is showing.
    const hourDate = historicalDate ? resolveHistoricalCalendarDate(historicalDate, hour) : null;
    const hourStart = hourDate
      ? new Date(`${hourDate}T${String(hour).padStart(2, '0')}:00:00.000+08:00`)
      : null;
    const isFuture = hourStart ? hourStart.getTime() > now.getTime() : false;

    if (isFuture) {
      return {
        hour,
        time: `${String(hour).padStart(2, '0')}:00`,
        critical: null,
        blackout: null,
        supply_fault: null,
        lantern_fault: null,
        day_burner: null,
        sensor_fault: null,
        node_fault: null,
        asset_fault: null,
        all_faults: null,
        total: null,
      };
    }

    const existing = rawMap.get(hour);
    if (existing) {
      const all_faults =
        existing.all_faults === null ? null : Number(existing.all_faults ?? existing.total ?? 0);
      return {
        hour,
        time: `${String(hour).padStart(2, '0')}:00`,
        critical: existing.critical === null ? null : Number(existing.critical ?? 0),
        blackout: existing.blackout === null ? null : Number(existing.blackout ?? 0),
        supply_fault: existing.supply_fault === null ? null : Number(existing.supply_fault ?? 0),
        lantern_fault: existing.lantern_fault === null ? null : Number(existing.lantern_fault ?? 0),
        day_burner: existing.day_burner === null ? null : Number(existing.day_burner ?? 0),
        sensor_fault: existing.sensor_fault === null ? null : Number(existing.sensor_fault ?? 0),
        node_fault: existing.node_fault === null ? null : Number(existing.node_fault ?? 0),
        asset_fault: existing.asset_fault === null ? null : Number(existing.asset_fault ?? 0),
        all_faults,
        total: existing.total === null ? all_faults : Number(existing.total ?? all_faults ?? 0),
      };
    }
    return {
      hour,
      time: `${String(hour).padStart(2, '0')}:00`,
      critical: isLoading ? null : 0,
      blackout: 0,
      supply_fault: 0,
      lantern_fault: 0,
      day_burner: 0,
      sensor_fault: 0,
      node_fault: 0,
      asset_fault: 0,
      all_faults: 0,
      total: 0,
    };
  });
};

export function useHistoricalTrend(
  historicalDate,
  baseParams,
  selectedParliamentName = null,
  selectedFaultType = null,
) {
  const params = useMemo(
    () => trendParams(historicalDate, selectedParliamentName, baseParams?.snapshot),
    [baseParams?.snapshot, historicalDate, selectedParliamentName],
  );

  const previousParams = useMemo(
    () =>
      trendParams(shiftIsoDate(historicalDate, -1), selectedParliamentName, baseParams?.snapshot),
    [baseParams?.snapshot, historicalDate, selectedParliamentName],
  );

  // The rail's 07:00-18:00 tail belongs to the next operation day (see
  // spliceOperationalDayTrend), so that day's trend is part of this chart, not
  // a comparison.
  const nextDayParams = useMemo(
    () =>
      trendParams(shiftIsoDate(historicalDate, 1), selectedParliamentName, baseParams?.snapshot),
    [baseParams?.snapshot, historicalDate, selectedParliamentName],
  );

  const { data, isLoading, isFetching } = useQuery({
    ...trendQueryOptions(params),
    enabled: Boolean(params),
    placeholderData: keepPreviousData,
  });

  const { data: nextDayData } = useQuery({
    ...trendQueryOptions(nextDayParams),
    enabled: Boolean(nextDayParams),
    placeholderData: keepPreviousData,
  });

  // The previous day only feeds the "vs previous day" delta. Its loading state
  // is reported separately so a slower second request cannot hold back the
  // headline number for the day actually being reviewed.
  const { data: previousData, isFetching: isPreviousFetching } = useQuery({
    ...trendQueryOptions(previousParams),
    enabled: Boolean(previousParams),
    placeholderData: keepPreviousData,
  });

  const trendData = useMemo(() => {
    const spliced = spliceOperationalDayTrend(
      data?.trendData || data?.trend,
      nextDayData?.trendData || nextDayData?.trend,
    );
    return normalize24HourTrendData(spliced, isLoading && !data, historicalDate);
  }, [data, nextDayData, isLoading, historicalDate]);

  const previousTrendData = useMemo(() => {
    if (!previousData?.trendData && !previousData?.trend && !previousData?.summary) return null;
    return normalize24HourTrendData(
      previousData?.trendData || previousData?.trend,
      isPreviousFetching && !previousData,
      previousParams?.date,
    );
  }, [previousData, isPreviousFetching, previousParams?.date]);

  const maxFaultHour = useMemo(() => {
    if (!trendData || trendData.length === 0) return null;
    return trendData.reduce((max, current) => {
      const currentVal = getPointFaultCount(current, selectedFaultType);
      if (currentVal === null || currentVal === undefined || !Number.isFinite(currentVal)) {
        return max;
      }
      const maxVal = max ? getPointFaultCount(max, selectedFaultType) : -1;
      return currentVal > maxVal ? current : max;
    }, null);
  }, [trendData, selectedFaultType]);

  return {
    trendData,
    previousTrendData,
    summary: data?.summary || null,
    previousSummary: previousData?.summary || null,
    authority: data?.classification_authority || null,
    countSemantics: data?.count_semantics || null,
    window: data?.window || null,
    isLoading,
    // Whether the reviewed day itself is still resolving.
    hasCurrentData: Boolean(data),
    isFetching,
    isPreviousFetching,
    maxCriticalHour: maxFaultHour,
    maxFaultHour,
  };
}
