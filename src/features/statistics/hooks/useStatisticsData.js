import { useQuery } from '@tanstack/react-query';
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
  const isNight = period === 'night';
  const historicalNightDays = period === '7days' ? 7 : period === '30days' ? 30 : 0;
  const isHistoricalNightPeriod = historicalNightDays > 0;

  return useQuery({
    queryKey: queryKeys.analytics.statistics(period, selectedParliament),
    staleTime: 30_000,
    queryFn: async () => {
      const params = buildPeriodParams(period, selectedParliament);
      const dashboardParams = isNight
        ? buildPeriodParams('today', selectedParliament)
        : params;
      const operationParams = { ...dashboardParams, limit: 500 };
      const nightParams = selectedParliament ? { parlimen: selectedParliament } : {};
      const overviewParams = selectedParliament ? { parlimen: selectedParliament } : {};

      const results = await Promise.allSettled([
        getLanternOverview(overviewParams),
        selectedParliament ? getLanternOverview() : Promise.resolve(null),
        getDashboardSummary(dashboardParams),
        getLanternOperations(operationParams),
        (isNight || isHistoricalNightPeriod) ? getNightOperationSummary(nightParams) : Promise.resolve({}),
        (isNight || isHistoricalNightPeriod) ? getNightOperationWarnings({ ...nightParams, limit: 500 }) : Promise.resolve({ items: [] }),
        isNight ? Promise.resolve({ rows: [] }) : isHistoricalNightPeriod
          ? getNightOperationTrend({ ...nightParams, days: historicalNightDays })
          : Promise.resolve({ rows: [] }),
        isNight ? getWarningsByZone(nightParams) : Promise.resolve({ rows: [] }),
        isNight ? getRepeatedFaultLocations(nightParams) : Promise.resolve({ rows: [] }),
        isNight ? Promise.resolve({ rows: [] }) : isHistoricalNightPeriod
          ? getNightEnergyPattern({ ...nightParams, days: historicalNightDays })
          : Promise.resolve({ rows: [] }),
        (isNight || isHistoricalNightPeriod)
          ? getHeatmapReplay({ ...nightParams, limit: 1000 })
          : Promise.resolve(null),
      ]);

      const failures = results.filter((result) => result.status === 'rejected');
      if (failures.length >= 3) {
        throw new Error(
          failures.map((failure) => failure.reason?.message || 'Analytics request failed').join('; ')
        );
      }

      const [
        overviewResult,
        navigationOverviewResult,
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
      const navigationOverview = navigationOverviewResult.status === 'fulfilled' && navigationOverviewResult.value
        ? normalizeOverview(navigationOverviewResult.value)
        : scopedOverview;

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
}
