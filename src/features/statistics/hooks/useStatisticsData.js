import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { asArray } from '../../../api/client';
import {
  getDashboardSummary,
  getLanternOperations,
  getLanternOverview,
  getNightOperationSummary,
  getNightOperationTrend,
  getFaultPersistence,
} from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import { areaOverviewFromCity } from '../areaFromCity';

/*
 * How long an area pick has to stand before the slow requests (dashboard
 * summary, lantern operations, fault persistence: 3-6 s of database work
 * each) go out. Clicking through areas used to send them for every area on
 * the way, and the server kept running the abandoned ones; ten quick clicks
 * made the area that was finally picked wait about a minute.
 */
const AREA_SETTLE_MS = 700;

// The parliament part of a statistics query key: ['analytics', 'statistics',
// period, parliament, ...].
const keyParliament = (query) => query?.queryKey?.[3] || '';

/*
 * The night report in two parts (27 Oct). A city night weighed 47.8 MB, 47.7
 * of it one row per lantern (turn_on_analysis.lanterns), and the page waited
 * for all of it -- download, parse and the 38,212-row work -- before it drew
 * anything, then drew the older card layout with zeros meanwhile. The summary
 * (lanterns=0, ~80 KB) paints the overview, switch-on counts and gauges; the
 * rows follow on their own for the tables that list lanterns.
 */
const NIGHT_LANTERNS_EMPTY = Object.freeze([]);
const nightParams = (area, night) => ({
  ...(area ? { parlimen: area } : {}),
  ...(night ? { operation_date: night } : {}),
});
/*
 * The last few summaries, kept in this tab's session storage so a page
 * refresh paints the night at once and checks for a newer answer behind it
 * (user, 27 Oct: "it still loads when I refresh and click Last Night"). The
 * summary is the same for every account (the API serves it by URL alone), so
 * a slot cannot show one audience another's view. ~80 KB each, written when
 * the browser is idle (a 2.4 MB synchronous write once blocked the map).
 */
const NIGHT_SUMMARY_SLOT = 's5.statistics.night-summary.v1';
const NIGHT_SUMMARY_SLOTS_MAX = 4;
const NIGHT_SUMMARY_SLOT_MAX_AGE_MS = 12 * 60 * 60_000;
const nightSlotKey = (area, night) => `${area || ''}|${night || ''}`;
const readNightSlots = () => {
  try {
    const slots = JSON.parse(window.sessionStorage.getItem(NIGHT_SUMMARY_SLOT) || '{}');
    return slots && typeof slots === 'object' ? slots : {};
  } catch {
    return {};
  }
};
const storedNightSummary = (area, night) => {
  const slot = readNightSlots()[nightSlotKey(area, night)];
  return slot?.data && Date.now() - Number(slot.at) < NIGHT_SUMMARY_SLOT_MAX_AGE_MS ? slot : null;
};
const storeNightSummary = (area, night, data) => {
  const write = () => {
    try {
      const slots = readNightSlots();
      slots[nightSlotKey(area, night)] = { at: Date.now(), data };
      const kept = Object.entries(slots)
        .sort((a, b) => Number(b[1]?.at) - Number(a[1]?.at))
        .slice(0, NIGHT_SUMMARY_SLOTS_MAX);
      window.sessionStorage.setItem(NIGHT_SUMMARY_SLOT, JSON.stringify(Object.fromEntries(kept)));
    } catch {
      // Storage full or blocked: the next visit fetches, as before.
    }
  };
  if (typeof window.requestIdleCallback === 'function')
    window.requestIdleCallback(write, { timeout: 2000 });
  else window.setTimeout(write, 0);
};
export const nightSummaryQueryOptions = (area = '', night = null) => ({
  queryKey: [...queryKeys.analytics.statistics('night', area, night), 'summary'],
  // Whose night it is, so an area switch can say it is still loading.
  queryFn: async ({ signal }) => {
    const data = {
      ...(await getNightOperationSummary({ ...nightParams(area, night), lanterns: 0, signal })),
      shown_scope: area,
    };
    if (data.summary) storeNightSummary(area, night, data);
    return data;
  },
  // A stored copy paints at once; being older than staleTime, it is
  // re-fetched straight away behind it.
  initialData: () => storedNightSummary(area, night)?.data,
  initialDataUpdatedAt: () => storedNightSummary(area, night)?.at,
  staleTime: night ? 30 * 60_000 : 2 * 60_000,
  gcTime: 30 * 60_000,
  retry: 1,
});
const nightLanternsQueryOptions = (area = '', night = null) => ({
  queryKey: [...queryKeys.analytics.statistics('night', area, night), 'lanterns'],
  // Only the rows are kept; the rest of this answer is the summary again.
  queryFn: async ({ signal }) => {
    const full = await getNightOperationSummary({ ...nightParams(area, night), signal });
    return asArray(full?.turn_on_analysis?.lanterns);
  },
  staleTime: night ? 30 * 60_000 : 2 * 60_000,
  // Tens of megabytes once parsed: not kept long after the view is left.
  gcTime: 5 * 60_000,
  retry: 1,
  refetchOnWindowFocus: false,
});
// How long the page has to sit before the night is fetched ahead of a click.
// Short: the API answers it from its cache (served stale while rebuilt).
const NIGHT_PREFETCH_IDLE_MS = 400;

/*
 * The 7- and 30-day charts' nights, on their own query (28 Oct, user: "why
 * is this loading so long ... show directly when I click 7 and 30 days").
 * They used to ride the period's main request, which also waited for the
 * city overview, and the API rebuilt every night on each request -- 30 days
 * took 271 s beside the backup and the browser gave up at 60 s. The API now
 * keeps each finished night (nightTrendCache) and answers in milliseconds;
 * here both periods are fetched ahead of the click, and the last answer per
 * area is kept in local storage so a refresh or a new tab draws at once
 * and checks for a newer one behind it. ~25 KB (7 days) / ~90 KB (30 days).
 */
const NIGHT_TREND_SLOT = 's5.statistics.night-trend.v1';
const NIGHT_TREND_SLOTS_MAX = 6;
const NIGHT_TREND_SLOT_MAX_AGE_MS = 24 * 60 * 60_000;
const NIGHT_TREND_STALE_MS = 5 * 60_000;
const trendSlotKey = (area, days) => `${area || ''}|${days}`;
const readTrendSlots = () => {
  try {
    const slots = JSON.parse(window.localStorage.getItem(NIGHT_TREND_SLOT) || '{}');
    return slots && typeof slots === 'object' ? slots : {};
  } catch {
    return {};
  }
};
const storedNightTrend = (area, days) => {
  const slot = readTrendSlots()[trendSlotKey(area, days)];
  return slot?.data && Date.now() - Number(slot.at) < NIGHT_TREND_SLOT_MAX_AGE_MS ? slot : null;
};
const storeNightTrend = (area, days, data) => {
  const write = () => {
    try {
      const slots = readTrendSlots();
      slots[trendSlotKey(area, days)] = { at: Date.now(), data };
      const kept = Object.entries(slots)
        .sort((a, b) => Number(b[1]?.at) - Number(a[1]?.at))
        .slice(0, NIGHT_TREND_SLOTS_MAX);
      window.localStorage.setItem(NIGHT_TREND_SLOT, JSON.stringify(Object.fromEntries(kept)));
    } catch {
      // Storage full or blocked: the next visit fetches, as before.
    }
  };
  if (typeof window.requestIdleCallback === 'function')
    window.requestIdleCallback(write, { timeout: 2000 });
  else window.setTimeout(write, 0);
};
const HISTORICAL_PERIOD_DAYS = Object.freeze({ '7days': 7, '30days': 30 });
// The city overview a night or 7/30-day view fetched for its area list, reused
// by the next such view for a while instead of fetched again.
const CITY_OVERVIEW_REUSE_MS = 5 * 60_000;
let fetchedCityOverview = { at: 0, overview: null };
export const nightTrendQueryOptions = (area = '', days = 7) => ({
  queryKey: [...queryKeys.analytics.statistics(days === 30 ? '30days' : '7days', area), 'trend'],
  queryFn: async ({ signal }) => {
    const data = await getNightOperationTrend({
      ...(area ? { parlimen: area } : {}),
      days,
      signal,
    });
    if (asArray(data?.rows).length) storeNightTrend(area, days, data);
    return data || { rows: [] };
  },
  initialData: () => storedNightTrend(area, days)?.data,
  initialDataUpdatedAt: () => storedNightTrend(area, days)?.at,
  staleTime: NIGHT_TREND_STALE_MS,
  // The saved copy draws at once, but every opening of the chart checks the
  // server behind it, and an open page checks again every few minutes. A night
  // corrected after the copy was saved (13 Nov: 12 Nov restated, its sections
  // recounted) otherwise stayed a gap on screen for as long as the page was
  // open or the copy was under 5 minutes old. Each check is a read of kept
  // rows, tens of milliseconds on the API.
  refetchOnMount: 'always',
  refetchInterval: NIGHT_TREND_STALE_MS,
  gcTime: 30 * 60_000,
  // A slow first build still leaves its nights kept server-side, so a second
  // try mostly reads them back.
  retry: 1,
  refetchOnWindowFocus: false,
});

/**
 * The kWh series, shaped exactly as /night-energy-pattern returns it.
 *
 * `fetched` is honoured when present so a caller that still supplies the
 * endpoint's response keeps its behaviour; otherwise the series is derived from
 * the trend rows, which already carry every field it reports.
 */
const buildNightEnergyPattern = (trend, fetched) => {
  if (fetched?.rows?.length) return fetched;
  const rows = asArray(trend?.rows).map((row) => {
    const totalLanterns = Number(row?.total_lanterns) || 0;
    const missing = Number(row?.missing_kwh_report) || 0;
    return {
      date: row?.date,
      window: row?.window,
      total_night_kwh: row?.total_night_kwh,
      avg_night_kwh: row?.avg_night_kwh,
      reporting_lanterns: totalLanterns - missing,
      missing_kwh_report: missing,
      source: 'night_operation_lantern_daily',
    };
  });
  return { rows, range: trend?.range, filters: trend?.filters };
};

export default function useStatisticsData({
  auditNightFaultCodes,
  buildPeriodParams,
  nightDate = null,
  normalizeOverview,
  period,
  selectedParliament,
}) {
  const queryClient = useQueryClient();
  const isNight = period === 'night';
  const historicalNightDays = period === '7days' ? 7 : period === '30days' ? 30 : 0;
  const isHistoricalNightPeriod = historicalNightDays > 0;
  const isToday = period === 'today';
  // Only the night report takes a date; null asks for the latest stored night.
  const pickedNight = isNight ? nightDate : null;
  const area = selectedParliament || '';
  const [settledArea, setSettledArea] = useState(area);
  useEffect(() => {
    if (settledArea === area) return undefined;
    const timer = window.setTimeout(() => setSettledArea(area), AREA_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [area, settledArea]);
  const areaSettled = settledArea === area;

  /*
   * While an area's own data loads: on Today, the area cut out of the city
   * overview already in hand (areaFromCity), so the numbers are right at once;
   * otherwise the previous answer stays up, and `scope` says whose it is so
   * the page can say it is still loading.
   */
  const primaryPlaceholder = (previousData) => {
    if (isToday && area) {
      const city = queryClient.getQueryData(queryKeys.analytics.statistics(period, ''));
      const overview = city?.overview && areaOverviewFromCity(city.overview, area);
      if (overview) {
        return {
          ...city,
          overview,
          navigationOverview: city.overview,
          scope: area,
          derivedFromCity: true,
        };
      }
    }
    return previousData;
  };

  const primaryQuery = useQuery({
    queryKey: queryKeys.analytics.statistics(period, selectedParliament, pickedNight),
    /*
     * A finished night never changes, so re-deriving a 7- or 30-day history
     * every 30 seconds buys nothing and costs seconds of blank charts each time
     * the period is switched back. Only the most recent night is still being
     * written, and the stored daily rows are rebuilt on a nightly cadence
     * anyway, so five minutes stays well inside the data's real update rate
     * while making a return trip to a period the session has already loaded
     * instant.
     */
    staleTime: isHistoricalNightPeriod || pickedNight ? 5 * 60_000 : 30_000,
    gcTime: isHistoricalNightPeriod || pickedNight ? 30 * 60_000 : undefined,
    placeholderData: primaryPlaceholder,
    retry: 1,
    queryFn: async ({ signal }) => {
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};
      /*
       * The area list's live totals. Night and 7/30-day views load no live
       * overview of their own, so the list fell back to whatever dashboard
       * data was left over -- counted from the devices table alone -- and read
       * "0 lanterns" for ten areas and 679 for Seputeh. The city overview Today
       * already holds is reused; otherwise it is fetched once (cached
       * server-side, ~0.6 s warm).
       */
      const cachedCityOverview =
        queryClient.getQueryData(queryKeys.analytics.statistics('today', ''))?.overview ||
        (Date.now() - fetchedCityOverview.at < CITY_OVERVIEW_REUSE_MS
          ? fetchedCityOverview.overview
          : null);
      const needsCityOverview = (isNight || isHistoricalNightPeriod) && !cachedCityOverview;
      /*
       * Not awaited: under load the city overview took minutes (28 Oct), and
       * nothing else on these views waits for it now -- the area list fills
       * in when it lands.
       */
      if (needsCityOverview) {
        const primaryKey = queryKeys.analytics.statistics(period, selectedParliament, pickedNight);
        getLanternOverview({ include_points: false, signal })
          .then((cityOverview) => {
            if (!cityOverview) return;
            const overview = normalizeOverview(cityOverview);
            fetchedCityOverview = { at: Date.now(), overview };
            queryClient.setQueryData(primaryKey, (current) =>
              current ? { ...current, navigationOverview: overview } : current,
            );
          })
          .catch(() => {});
      }

      const results = await Promise.allSettled([
        isNight || isHistoricalNightPeriod
          ? Promise.resolve({})
          : getLanternOverview({ ...overviewParams, include_points: false, signal }),
        Promise.resolve({}),
        Promise.resolve({}),
        // The night itself is nightSummaryQuery's (below).
        Promise.resolve({}),
        Promise.resolve({ items: [] }),
        // The 7/30-day nights are nightTrendQuery's (below).
        Promise.resolve({ rows: [] }),
        isNight ? Promise.resolve({ rows: [] }) : Promise.resolve({ rows: [] }),
        Promise.resolve({ rows: [] }),
        // Derived from the trend rows below rather than fetched.
        // /night-energy-pattern rebuilds itself from the very same
        // getStoredNightSummary calls /night-operation-trend already made, one
        // sequential round trip per date, and measured ~8.4s on 7 days running
        // in parallel with the trend request. Verified field for field against
        // a live response: every value it returns is already in the trend row.
        Promise.resolve({ rows: [] }),
        Promise.resolve(null),
        // The city overview, when needed, is fetched above without waiting.
        Promise.resolve(null),
      ]);

      const failures = results.filter((result) => result.status === 'rejected');
      if (failures.length >= 3) {
        throw new Error(
          failures
            .map((failure) => failure.reason?.message || 'Analytics request failed')
            .join('; '),
        );
      }

      const [
        overviewResult,
        dashboardResult,
        operationsResult,
        nightSummaryResult,
        nightWarningsResult,
        nightTrendResult,
        warningZonesResult,
        repeatedFaultsResult,
        nightEnergyPatternResult,
        heatmapReplayResult,
        cityOverviewResult,
      ] = results;

      const scopedOverview =
        overviewResult.status === 'fulfilled'
          ? normalizeOverview(overviewResult.value)
          : normalizeOverview();

      let navigationOverview = scopedOverview;
      if (isNight || isHistoricalNightPeriod) {
        navigationOverview =
          cachedCityOverview ||
          (cityOverviewResult.status === 'fulfilled' && cityOverviewResult.value
            ? normalizeOverview(cityOverviewResult.value)
            : scopedOverview);
      } else if (selectedParliament) {
        const unscopedCacheKey = queryKeys.analytics.statistics(period, '');
        const unscopedData = queryClient.getQueryData(unscopedCacheKey);
        if (unscopedData?.overview) {
          navigationOverview = unscopedData.overview;
        } else {
          const defaultCacheKey = queryKeys.analytics.statistics(period, undefined);
          const defaultData = queryClient.getQueryData(defaultCacheKey);
          if (defaultData?.overview) {
            navigationOverview = defaultData.overview;
          }
        }
      }

      let nightFaultAudit = null;
      if (
        (isNight || isHistoricalNightPeriod) &&
        nightSummaryResult.status === 'fulfilled' &&
        nightSummaryResult.value?.window &&
        heatmapReplayResult.status === 'fulfilled' &&
        heatmapReplayResult.value
      ) {
        try {
          nightFaultAudit = auditNightFaultCodes(
            heatmapReplayResult.value,
            nightSummaryResult.value.window,
            [
              ...scopedOverview.points,
              ...asArray(
                operationsResult.status === 'fulfilled' ? operationsResult.value?.rows : [],
              ),
            ],
          );
        } catch {
          nightFaultAudit = null;
        }
      }

      return {
        lastUpdated: new Date().toISOString(),
        // Whose numbers these are; see primaryPlaceholder.
        scope: area,
        overview: scopedOverview,
        navigationOverview,
        dashboard: dashboardResult.status === 'fulfilled' ? dashboardResult.value || {} : {},
        operations: operationsResult.status === 'fulfilled' ? operationsResult.value || {} : {},
        nightSummary:
          nightSummaryResult.status === 'fulfilled' ? nightSummaryResult.value || {} : {},
        nightWarnings:
          nightWarningsResult.status === 'fulfilled'
            ? nightWarningsResult.value || {}
            : { items: [] },
        nightTrend:
          nightTrendResult.status === 'fulfilled' ? nightTrendResult.value || {} : { rows: [] },
        warningZones:
          warningZonesResult.status === 'fulfilled' ? warningZonesResult.value || {} : { rows: [] },
        repeatedFaults:
          repeatedFaultsResult.status === 'fulfilled'
            ? repeatedFaultsResult.value || {}
            : { rows: [] },
        nightEnergyPattern: buildNightEnergyPattern(
          nightTrendResult.status === 'fulfilled' ? nightTrendResult.value : null,
          nightEnergyPatternResult.status === 'fulfilled' ? nightEnergyPatternResult.value : null,
        ),
        nightFaultAudit,
      };
    },
  });

  const extrasQuery = useQuery({
    queryKey: [...queryKeys.analytics.statistics(period, selectedParliament), 'extras'],
    // Same reasoning as the primary query above.
    staleTime: isHistoricalNightPeriod ? 5 * 60_000 : 30_000,
    gcTime: isHistoricalNightPeriod ? 30 * 60_000 : undefined,
    // Another period's answer for the same area may stand in; another area's
    // never does -- its energy and operation figures would read as this one's.
    // Nor in a period that has no extras at all (Last Night): Today's devices
    // dashboard was being carried into the night view this way.
    placeholderData: (previousData, previousQuery) =>
      (isToday || isHistoricalNightPeriod) && keyParliament(previousQuery) === area
        ? previousData
        : undefined,
    // Not until the pick has settled (AREA_SETTLE_MS). An area seen before
    // still shows its cached answer at once.
    enabled: (isToday || isHistoricalNightPeriod) && areaSettled,
    queryFn: async ({ signal }) => {
      const params = buildPeriodParams(period, selectedParliament);
      const operationParams = { ...params, limit: 500 };
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};

      const results = await Promise.allSettled([
        isHistoricalNightPeriod
          ? getLanternOverview({ ...overviewParams, include_points: false, signal })
          : Promise.resolve(null),
        isToday || isHistoricalNightPeriod
          ? getDashboardSummary({ ...params, signal })
          : Promise.resolve(null),
        getLanternOperations({ ...operationParams, signal }),
        // Not fetched (28 Oct): the page lists warnings per lantern of a stored
        // night, and the 7/30-day views have none, so the answer was never
        // shown -- while /night-operation-warnings ran 10+ minutes per call
        // and held the API's heavy-report slots from everything else.
        Promise.resolve({ items: [] }),
        // Not fetched: the audit below needs the night summary's window, which
        // the 7/30-day primary query never loads (only 'night' does), so the
        // city-wide replay (~12s server-side) was only ever audited against a
        // previous period's placeholder window. Kept as a slot so the
        // destructuring below is unchanged.
        Promise.resolve(null),
      ]);

      const [
        overviewResult,
        dashboardResult,
        operationsResult,
        nightWarningsResult,
        heatmapReplayResult,
      ] = results;

      const extraOverview =
        overviewResult.status === 'fulfilled' && overviewResult.value
          ? normalizeOverview(overviewResult.value)
          : null;
      const operations =
        operationsResult.status === 'fulfilled' ? operationsResult.value || {} : {};
      const heatmapReplay =
        heatmapReplayResult.status === 'fulfilled' ? heatmapReplayResult.value : null;
      let nightFaultAudit = null;

      if (isHistoricalNightPeriod && heatmapReplay && primaryQuery.data?.nightSummary?.window) {
        try {
          nightFaultAudit = auditNightFaultCodes(
            heatmapReplay,
            primaryQuery.data.nightSummary.window,
            [
              ...(extraOverview?.points || primaryQuery.data?.overview?.points || []),
              ...asArray(operations?.rows),
            ],
          );
        } catch {
          nightFaultAudit = null;
        }
      }

      return {
        overview: extraOverview,
        dashboard:
          dashboardResult.status === 'fulfilled' && dashboardResult.value
            ? dashboardResult.value
            : null,
        operations,
        nightWarnings:
          nightWarningsResult.status === 'fulfilled'
            ? nightWarningsResult.value || { items: [] }
            : { items: [] },
        nightFaultAudit,
      };
    },
  });

  /*
   * Its own query, not a member of the extras batch: that batch settles only
   * when its slowest request does (the unscoped lantern overview, ~30s cold),
   * and this section's data is ready in ~3s. A failure resolves to null through
   * apiGetOptional, so "failed" is null data after the fetch finished.
   */
  const faultPersistenceQuery = useQuery({
    queryKey: [...queryKeys.analytics.statistics(period, selectedParliament), 'fault-persistence'],
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    enabled: isHistoricalNightPeriod && areaSettled,
    // A slow answer is still an answer: a retry after the client timeout ran a
    // second and third copy beside the first, which the server was still
    // computing. Past nights do not change on a window focus either.
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      getFaultPersistence({
        ...(selectedParliament ? { parlimen: selectedParliament } : {}),
        days: historicalNightDays,
        signal,
      }),
  });

  // The 7/30-day charts' nights (nightTrendQueryOptions). Another area's
  // nights never stand in: the charts say they are loading instead.
  const nightTrendQuery = useQuery({
    ...nightTrendQueryOptions(area, historicalNightDays || 7),
    enabled: isHistoricalNightPeriod,
  });
  // Both periods for the area on show, fetched ahead of the click once the
  // page has been still for a moment. A fresh cached answer costs nothing.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      Object.entries(HISTORICAL_PERIOD_DAYS).forEach(([forPeriod, days]) => {
        if (forPeriod !== period)
          queryClient.prefetchQuery(nightTrendQueryOptions(settledArea, days));
      });
    }, NIGHT_PREFETCH_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [period, queryClient, settledArea]);
  const nightTrend = isHistoricalNightPeriod ? nightTrendQuery.data || { rows: [] } : null;
  const nightTrendLoading =
    isHistoricalNightPeriod && !nightTrendQuery.data && !nightTrendQuery.isError;

  /*
   * Last Night: the summary straight from the cache when it was fetched ahead
   * (below), else on its own small request. An area switch keeps the previous
   * area's night up, said to be loading (`pending`); another period's answer
   * never stands in.
   */
  const nightSummaryQuery = useQuery({
    ...nightSummaryQueryOptions(area, pickedNight),
    enabled: isNight,
    placeholderData: (previousData) => previousData,
  });
  // The rows, once the summary is on screen, so they never hold it up.
  const nightLanternsQuery = useQuery({
    ...nightLanternsQueryOptions(area, pickedNight),
    enabled: isNight && Boolean(nightSummaryQuery.data) && !nightSummaryQuery.isPlaceholderData,
  });

  /*
   * The latest night, fetched ahead of a click while another period is on
   * screen -- for the area on show, once the page has been still for a moment
   * -- and again when the Last Night tab is pointed at. A cached, fresh night
   * costs nothing.
   */
  const prefetchNight = useCallback(
    (forArea = settledArea) => {
      queryClient.prefetchQuery(nightSummaryQueryOptions(forArea || '', null));
    },
    [queryClient, settledArea],
  );
  useEffect(() => {
    if (isNight) return undefined;
    const timer = window.setTimeout(() => prefetchNight(settledArea), NIGHT_PREFETCH_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [isNight, prefetchNight, settledArea]);

  const nightSummaryData = nightSummaryQuery.data;
  const nightLanterns = nightLanternsQuery.data || NIGHT_LANTERNS_EMPTY;
  const nightSummary =
    isNight && nightSummaryData
      ? {
          ...nightSummaryData,
          turn_on_analysis: nightSummaryData.turn_on_analysis
            ? { ...nightSummaryData.turn_on_analysis, lanterns: nightLanterns }
            : nightSummaryData.turn_on_analysis,
        }
      : null;
  // The rows are on their way (they are not while the summary is another
  // area's: those rows wait for this area's summary).
  const nightLanternsLoading = isNight && !nightLanternsQuery.data && !nightLanternsQuery.isError;
  const nightLoading = isNight && !nightSummaryData;

  const primaryData = primaryQuery.data;
  const extrasData = extrasQuery.data;
  const mergedData = primaryData
    ? {
        ...primaryData,
        overview: extrasData?.overview || primaryData.overview,
        // Night and 7/30-day views carry the city overview for the area list
        // (above); the extras overview there is scoped to the picked area.
        navigationOverview:
          isNight || isHistoricalNightPeriod
            ? primaryData.navigationOverview
            : extrasData?.overview || primaryData.navigationOverview,
        dashboard: extrasData?.dashboard || primaryData.dashboard,
        operations:
          extrasData?.operations && Object.keys(extrasData.operations).length
            ? extrasData.operations
            : primaryData.operations,
        nightWarnings: extrasData?.nightWarnings || primaryData.nightWarnings,
        faultPersistence: faultPersistenceQuery.data || null,
        faultPersistenceFailed:
          faultPersistenceQuery.isError ||
          (faultPersistenceQuery.isFetched &&
            !faultPersistenceQuery.isFetching &&
            !faultPersistenceQuery.data),
        faultPersistenceLoading:
          faultPersistenceQuery.isPending ||
          (faultPersistenceQuery.isFetching && !faultPersistenceQuery.data),
        nightFaultAudit: extrasData?.nightFaultAudit || primaryData.nightFaultAudit,
        ...(isNight ? { nightSummary: nightSummary || {} } : {}),
        ...(nightTrend
          ? { nightTrend, nightEnergyPattern: buildNightEnergyPattern(nightTrend, null) }
          : {}),
      }
    : primaryData;

  /*
   * What the page is still waiting for, so it can say so instead of showing
   * one area's numbers under another's name:
   *   'area'    -- the numbers on screen belong to another area (night and
   *                7/30-day views keep the previous answer until theirs lands);
   *   'refresh' -- the numbers are this area's, its own reply is on its way;
   *   'details' -- the energy and operation sections are still loading.
   */
  const shownScope = isNight ? (nightSummaryData?.shown_scope ?? '') : (primaryData?.scope ?? '');
  const extrasExpected = isToday || isHistoricalNightPeriod;
  const pending = isNight
    ? nightSummaryQuery.isPlaceholderData
      ? shownScope === area
        ? 'refresh'
        : 'area'
      : null
    : primaryQuery.isPlaceholderData
      ? shownScope === area
        ? 'refresh'
        : 'area'
      : extrasExpected && !extrasQuery.data && (!areaSettled || extrasQuery.isFetching)
        ? 'details'
        : null;

  return {
    ...primaryQuery,
    pending,
    shownScope,
    data: mergedData,
    nightLoading,
    nightLanternsLoading,
    nightTrendLoading,
    nightTrendError:
      isHistoricalNightPeriod && nightTrendQuery.isError && !nightTrendQuery.data
        ? nightTrendQuery.error
        : null,
    nightError:
      isNight && nightSummaryQuery.isError && !nightSummaryData ? nightSummaryQuery.error : null,
    prefetchNight,
    isFetching:
      primaryQuery.isFetching ||
      extrasQuery.isFetching ||
      (isNight && nightSummaryQuery.isFetching) ||
      (isHistoricalNightPeriod && nightTrendQuery.isFetching),
    refetch: async (...args) => {
      const result = await primaryQuery.refetch(...args);
      extrasQuery.refetch();
      faultPersistenceQuery.refetch();
      if (isHistoricalNightPeriod) nightTrendQuery.refetch();
      if (isNight) {
        nightSummaryQuery.refetch();
        nightLanternsQuery.refetch();
      }
      return result;
    },
  };
}
