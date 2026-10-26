import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { asArray } from '../../../api/client';
import {
  getDashboardSummary,
  getLanternOperations,
  getLanternOverview,
  getNightOperationSummary,
  getNightOperationTrend,
  getNightOperationWarnings,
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
      const nightParams = selectedParliament ? { parlimen: selectedParliament } : {};
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};
      /*
       * The area list's live totals. Night and 7/30-day views load no live
       * overview of their own, so the list fell back to whatever dashboard
       * data was left over -- counted from the devices table alone -- and read
       * "0 lanterns" for ten areas and 679 for Seputeh. The city overview Today
       * already holds is reused; otherwise it is fetched once (cached
       * server-side, ~0.6 s warm).
       */
      const cachedCityOverview = queryClient.getQueryData(queryKeys.analytics.statistics('today', ''))?.overview;
      const needsCityOverview = (isNight || isHistoricalNightPeriod) && !cachedCityOverview;

      const results = await Promise.allSettled([
        isNight || isHistoricalNightPeriod ? Promise.resolve({}) : getLanternOverview({ ...overviewParams, include_points: false, signal }),
        Promise.resolve({}),
        Promise.resolve({}),
        isNight
          ? getNightOperationSummary({ ...nightParams, ...(pickedNight ? { operation_date: pickedNight } : {}), signal })
          : Promise.resolve({}),
        Promise.resolve({ items: [] }),
        isNight ? Promise.resolve({ rows: [] }) : isHistoricalNightPeriod
          ? getNightOperationTrend({ ...nightParams, days: historicalNightDays, signal })
          : Promise.resolve({ rows: [] }),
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
        needsCityOverview ? getLanternOverview({ include_points: false, signal }) : Promise.resolve(null),
      ]);

      const failures = results.filter((result) => result.status === 'rejected');
      if (failures.length >= 3) {
        throw new Error(
          failures.map((failure) => failure.reason?.message || 'Analytics request failed').join('; ')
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

      const scopedOverview = overviewResult.status === 'fulfilled'
        ? normalizeOverview(overviewResult.value)
        : normalizeOverview();

      let navigationOverview = scopedOverview;
      if (isNight || isHistoricalNightPeriod) {
        navigationOverview = cachedCityOverview || (
          cityOverviewResult.status === 'fulfilled' && cityOverviewResult.value
            ? normalizeOverview(cityOverviewResult.value)
            : scopedOverview
        );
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
        (isNight || isHistoricalNightPeriod)
        && nightSummaryResult.status === 'fulfilled'
        && nightSummaryResult.value?.window
        && heatmapReplayResult.status === 'fulfilled'
        && heatmapReplayResult.value
      ) {
        try {
          nightFaultAudit = auditNightFaultCodes(
            heatmapReplayResult.value,
            nightSummaryResult.value.window,
            [
              ...scopedOverview.points,
              ...asArray(operationsResult.status === 'fulfilled' ? operationsResult.value?.rows : []),
            ]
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
        nightSummary: nightSummaryResult.status === 'fulfilled' ? nightSummaryResult.value || {} : {},
        nightWarnings: nightWarningsResult.status === 'fulfilled' ? nightWarningsResult.value || {} : { items: [] },
        nightTrend: nightTrendResult.status === 'fulfilled' ? nightTrendResult.value || {} : { rows: [] },
        warningZones: warningZonesResult.status === 'fulfilled' ? warningZonesResult.value || {} : { rows: [] },
        repeatedFaults: repeatedFaultsResult.status === 'fulfilled' ? repeatedFaultsResult.value || {} : { rows: [] },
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
    placeholderData: (previousData, previousQuery) => (
      (isToday || isHistoricalNightPeriod) && keyParliament(previousQuery) === area ? previousData : undefined
    ),
    // Not until the pick has settled (AREA_SETTLE_MS). An area seen before
    // still shows its cached answer at once.
    enabled: (isToday || isHistoricalNightPeriod) && areaSettled,
    queryFn: async ({ signal }) => {
      const params = buildPeriodParams(period, selectedParliament);
      const operationParams = { ...params, limit: 500 };
      const nightParams = selectedParliament ? { parlimen: selectedParliament } : {};
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};

      const results = await Promise.allSettled([
        isHistoricalNightPeriod ? getLanternOverview({ ...overviewParams, include_points: false, signal }) : Promise.resolve(null),
        (isToday || isHistoricalNightPeriod) ? getDashboardSummary({ ...params, signal }) : Promise.resolve(null),
        getLanternOperations({ ...operationParams, signal }),
        isHistoricalNightPeriod ? getNightOperationWarnings({ ...nightParams, limit: 500, signal }) : Promise.resolve({ items: [] }),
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

      const extraOverview = overviewResult.status === 'fulfilled' && overviewResult.value
        ? normalizeOverview(overviewResult.value)
        : null;
      const operations = operationsResult.status === 'fulfilled' ? operationsResult.value || {} : {};
      const heatmapReplay = heatmapReplayResult.status === 'fulfilled' ? heatmapReplayResult.value : null;
      let nightFaultAudit = null;

      if (isHistoricalNightPeriod && heatmapReplay && primaryQuery.data?.nightSummary?.window) {
        try {
          nightFaultAudit = auditNightFaultCodes(
            heatmapReplay,
            primaryQuery.data.nightSummary.window,
            [
              ...(extraOverview?.points || primaryQuery.data?.overview?.points || []),
              ...asArray(operations?.rows),
            ]
          );
        } catch {
          nightFaultAudit = null;
        }
      }

      return {
        overview: extraOverview,
        dashboard: dashboardResult.status === 'fulfilled' && dashboardResult.value ? dashboardResult.value : null,
        operations,
        nightWarnings: nightWarningsResult.status === 'fulfilled' ? nightWarningsResult.value || { items: [] } : { items: [] },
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
    queryFn: ({ signal }) => getFaultPersistence({
      ...(selectedParliament ? { parlimen: selectedParliament } : {}),
      days: historicalNightDays,
      signal,
    }),
  });

  const primaryData = primaryQuery.data;
  const extrasData = extrasQuery.data;
  const mergedData = primaryData ? {
    ...primaryData,
    overview: extrasData?.overview || primaryData.overview,
    // Night and 7/30-day views carry the city overview for the area list
    // (above); the extras overview there is scoped to the picked area.
    navigationOverview: isNight || isHistoricalNightPeriod
      ? primaryData.navigationOverview
      : extrasData?.overview || primaryData.navigationOverview,
    dashboard: extrasData?.dashboard || primaryData.dashboard,
    operations: extrasData?.operations && Object.keys(extrasData.operations).length ? extrasData.operations : primaryData.operations,
    nightWarnings: extrasData?.nightWarnings || primaryData.nightWarnings,
    faultPersistence: faultPersistenceQuery.data || null,
    faultPersistenceFailed: faultPersistenceQuery.isError || (faultPersistenceQuery.isFetched && !faultPersistenceQuery.isFetching && !faultPersistenceQuery.data),
    faultPersistenceLoading: faultPersistenceQuery.isPending || (faultPersistenceQuery.isFetching && !faultPersistenceQuery.data),
    nightFaultAudit: extrasData?.nightFaultAudit || primaryData.nightFaultAudit,
  } : primaryData;

  /*
   * What the page is still waiting for, so it can say so instead of showing
   * one area's numbers under another's name:
   *   'area'    -- the numbers on screen belong to another area (night and
   *                7/30-day views keep the previous answer until theirs lands);
   *   'refresh' -- the numbers are this area's, its own reply is on its way;
   *   'details' -- the energy and operation sections are still loading.
   */
  const shownScope = primaryData?.scope ?? '';
  const extrasExpected = isToday || isHistoricalNightPeriod;
  const pending = primaryQuery.isPlaceholderData
    ? (shownScope === area ? 'refresh' : 'area')
    : extrasExpected && !extrasQuery.data && (!areaSettled || extrasQuery.isFetching)
      ? 'details'
      : null;

  return {
    ...primaryQuery,
    pending,
    shownScope,
    data: mergedData,
    isFetching: primaryQuery.isFetching || extrasQuery.isFetching,
    refetch: async (...args) => {
      const result = await primaryQuery.refetch(...args);
      extrasQuery.refetch();
      faultPersistenceQuery.refetch();
      return result;
    },
  };
}
