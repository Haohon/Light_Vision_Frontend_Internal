import { useQuery, useQueryClient } from '@tanstack/react-query';
import { asArray } from '../../../api/client';
import {
  getDashboardSummary,
  getLanternOperations,
  getLanternOverview,
  getNightEnergyPattern,
  getNightOperationSummary,
  getNightOperationTrend,
  getNightOperationWarnings,
  getRepeatedFaultLocations,
  getWarningsByZone,
} from '../../../api/analytics';
import { getHeatmapReplay } from '../../../api/devices';
import { queryKeys } from '../../../query/queryKeys';

export default function useStatisticsData({
  auditNightFaultCodes,
  buildPeriodParams,
  normalizeOverview,
  period,
  selectedParliament,
}) {
  const queryClient = useQueryClient();
  const isNight = period === 'night';
  const historicalNightDays = period === '7days' ? 7 : period === '30days' ? 30 : 0;
  const isHistoricalNightPeriod = historicalNightDays > 0;
  const isToday = period === 'today';

  const primaryQuery = useQuery({
    queryKey: queryKeys.analytics.statistics(period, selectedParliament),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const params = buildPeriodParams(period, selectedParliament);
      const dashboardParams = isNight
        ? buildPeriodParams('today', selectedParliament)
        : params;
      const operationParams = { ...dashboardParams, limit: 500 };
      const nightParams = selectedParliament ? { parlimen: selectedParliament } : {};
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};

      const results = await Promise.allSettled([
        isNight || isHistoricalNightPeriod ? Promise.resolve({}) : getLanternOverview({ ...overviewParams, include_points: false, signal }),
        Promise.resolve({}),
        Promise.resolve({}),
        isNight ? getNightOperationSummary({ ...nightParams, signal }) : Promise.resolve({}),
        Promise.resolve({ items: [] }),
        isNight ? Promise.resolve({ rows: [] }) : isHistoricalNightPeriod
          ? getNightOperationTrend({ ...nightParams, days: historicalNightDays, signal })
          : Promise.resolve({ rows: [] }),
        isNight ? Promise.resolve({ rows: [] }) : Promise.resolve({ rows: [] }),
        Promise.resolve({ rows: [] }),
        isNight ? Promise.resolve({ rows: [] }) : isHistoricalNightPeriod
          ? getNightEnergyPattern({ ...nightParams, days: historicalNightDays, signal })
          : Promise.resolve({ rows: [] }),
        Promise.resolve(null),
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
      ] = results;

      const scopedOverview = overviewResult.status === 'fulfilled'
        ? normalizeOverview(overviewResult.value)
        : normalizeOverview();

      let navigationOverview = scopedOverview;
      if (selectedParliament) {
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
        overview: scopedOverview,
        navigationOverview,
        dashboard: dashboardResult.status === 'fulfilled' ? dashboardResult.value || {} : {},
        operations: operationsResult.status === 'fulfilled' ? operationsResult.value || {} : {},
        nightSummary: nightSummaryResult.status === 'fulfilled' ? nightSummaryResult.value || {} : {},
        nightWarnings: nightWarningsResult.status === 'fulfilled' ? nightWarningsResult.value || {} : { items: [] },
        nightTrend: nightTrendResult.status === 'fulfilled' ? nightTrendResult.value || {} : { rows: [] },
        warningZones: warningZonesResult.status === 'fulfilled' ? warningZonesResult.value || {} : { rows: [] },
        repeatedFaults: repeatedFaultsResult.status === 'fulfilled' ? repeatedFaultsResult.value || {} : { rows: [] },
        nightEnergyPattern: nightEnergyPatternResult.status === 'fulfilled' ? nightEnergyPatternResult.value || {} : { rows: [] },
        nightFaultAudit,
      };
    },
  });

  const extrasQuery = useQuery({
    queryKey: [...queryKeys.analytics.statistics(period, selectedParliament), 'extras'],
    staleTime: 30_000,
    enabled: isToday || isHistoricalNightPeriod,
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
        isHistoricalNightPeriod ? getRepeatedFaultLocations({ ...nightParams, days: historicalNightDays || undefined, include_selmos: true, signal }) : Promise.resolve({ rows: [] }),
        isHistoricalNightPeriod ? getHeatmapReplay({ ...nightParams, limit: 1000, signal }) : Promise.resolve(null),
      ]);

      const [
        overviewResult,
        dashboardResult,
        operationsResult,
        nightWarningsResult,
        repeatedFaultsResult,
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
        repeatedFaults: repeatedFaultsResult.status === 'fulfilled' ? repeatedFaultsResult.value || { rows: [] } : { rows: [] },
        nightFaultAudit,
      };
    },
  });

  const primaryData = primaryQuery.data;
  const extrasData = extrasQuery.data;
  const mergedData = primaryData ? {
    ...primaryData,
    overview: extrasData?.overview || primaryData.overview,
    navigationOverview: extrasData?.overview || primaryData.navigationOverview,
    dashboard: extrasData?.dashboard || primaryData.dashboard,
    operations: extrasData?.operations && Object.keys(extrasData.operations).length ? extrasData.operations : primaryData.operations,
    nightWarnings: extrasData?.nightWarnings || primaryData.nightWarnings,
    repeatedFaults: extrasData?.repeatedFaults || primaryData.repeatedFaults,
    nightFaultAudit: extrasData?.nightFaultAudit || primaryData.nightFaultAudit,
  } : primaryData;

  return {
    ...primaryQuery,
    data: mergedData,
    isFetching: primaryQuery.isFetching || extrasQuery.isFetching,
    refetch: async (...args) => {
      const result = await primaryQuery.refetch(...args);
      extrasQuery.refetch();
      return result;
    },
  };
}
