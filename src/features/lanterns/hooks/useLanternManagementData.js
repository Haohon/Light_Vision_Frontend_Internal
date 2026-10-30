import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { asArray } from '../../../api/client';
import { listActiveAlerts } from '../../../api/alerts';
import { getLanternOverview } from '../../../api/analytics';
import { getLatestHeartbeats, listDevices } from '../../../api/devices';
import { listLanterns } from '../../../api/lanterns';
import { queryKeys } from '../../../query/queryKeys';

export default function useLanternManagementData(buildRows) {
  return useQuery({
    queryKey: queryKeys.devices.management,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    structuralSharing: false,
    queryFn: async () => {
      const [devicesResult, heartbeatsResult, alertsResult, lanternsResult, overviewResult] =
        await Promise.allSettled([
          listDevices(),
          getLatestHeartbeats(),
          listActiveAlerts(),
          listLanterns(),
          getLanternOverview({
            include_selmos: false,
            include_heatmap: false,
            compact_points: true,
          }),
        ]);

      if (devicesResult.status === 'rejected') {
        throw devicesResult.reason;
      }

      const overviewPayload =
        overviewResult.status === 'fulfilled' ? overviewResult.value || {} : {};

      return {
        rows: buildRows(
          devicesResult.value,
          heartbeatsResult.status === 'fulfilled' ? heartbeatsResult.value : [],
          alertsResult.status === 'fulfilled' ? alertsResult.value : [],
          lanternsResult.status === 'fulfilled' ? lanternsResult.value : [],
          asArray(
            overviewPayload.lantern_light_points ||
              overviewPayload.points ||
              overviewPayload.lanterns,
          ),
        ),
        overviewSummary: overviewPayload.summary || {},
        lastUpdated: new Date().toISOString(),
      };
    },
  });
}
