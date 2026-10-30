import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeAlert,
  createIssueFromDerivedBlackout,
  createIssueFromAlert,
  listAlerts,
  listEvents,
  resolveAlert,
} from '../../../api/alerts';
import { getLanternOverview } from '../../../api/analytics';
import { asArray } from '../../../api/client';
import { queryKeys } from '../../../query/queryKeys';
import { loadNotifications } from '../../../services/notifications';
import { normalizeLanternOverview } from '../../map/mapData';
import { canCreateIncidentTicket } from '../notificationPolicy';

const INCIDENT_OPERATIONAL_OVERVIEW_KEY = ['incidents', 'operational-overview-detail'];

const actionRequest = async ({ action, alert }) => {
  if (action === 'ack') {
    await acknowledgeAlert(alert.id);
    return {};
  }
  if (action === 'resolve') {
    await resolveAlert(alert.id);
    return {};
  }
  if (action === 'issue') {
    if (!canCreateIncidentTicket(alert)) {
      throw new Error(
        'Maintenance incidents can only be created for a blackout group or an active structural pole alert.',
      );
    }
    if (!alert.id) {
      return createIssueFromDerivedBlackout({
        source: alert.source,
        parlimen: alert.parlimen || alert.target?.parlimen,
        group_id: alert.group_id || alert.target?.group_id,
        affected_count: alert.blackout_affected_count || alert.count,
        required_count: alert.blackout_required_count,
        total: alert.total,
        affected_lantern_ids: alert.latest_payload?.affected_lantern_ids,
      });
    }
    return createIssueFromAlert(alert.id);
  }
  throw new Error(`Unsupported alert action: ${action}`);
};

export default function useNotificationCenterData({
  alertFilters,
  eventFilters,
  loadOperationalOverview = true,
}) {
  const queryClient = useQueryClient();
  const alertQueryParams = useMemo(() => ({ ...alertFilters, limit: 100 }), [alertFilters]);
  const eventQueryParams = useMemo(() => ({ ...eventFilters, limit: 100 }), [eventFilters]);

  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts.list(alertQueryParams),
    queryFn: ({ signal }) => listAlerts(alertQueryParams, { signal }),
    select: asArray,
    staleTime: 30_000,
  });

  const eventsQuery = useQuery({
    queryKey: queryKeys.events.list(eventQueryParams),
    queryFn: ({ signal }) => listEvents(eventQueryParams, { signal }),
    select: asArray,
    staleTime: 30_000,
  });

  // The global notification snapshot intentionally omits the 38k+ map points
  // to keep the header lightweight. Incident Overview needs those records for
  // its affected-lantern drill-down, so fetch the detailed snapshot only while
  // this page is mounted.
  const overviewQuery = useQuery({
    // Keep this large drill-down snapshot separate from the live-map query
    // family. Heartbeat invalidations refresh the lightweight notification
    // summary, but must not re-download tens of megabytes every few seconds.
    queryKey: INCIDENT_OPERATIONAL_OVERVIEW_KEY,
    queryFn: ({ signal }) =>
      getLanternOverview({
        include_points: true,
        include_heatmap: false,
        compact_points: 'packed',
        points_scope: 'issues',
        signal,
      }),
    select: normalizeLanternOverview,
    enabled: loadOperationalOverview,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const actionMutation = useMutation({
    mutationFn: actionRequest,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.events.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all }),
        loadNotifications({ force: true }),
      ]);
    },
  });

  const refresh = async () => {
    const requests = [
      alertsQuery.refetch(),
      eventsQuery.refetch(),
      loadNotifications({ force: true }),
    ];
    if (loadOperationalOverview) requests.push(overviewQuery.refetch());
    await Promise.all(requests);
  };

  return {
    actionMutation,
    alerts: alertsQuery.data || [],
    error:
      alertsQuery.error ||
      eventsQuery.error ||
      (loadOperationalOverview ? overviewQuery.error : null) ||
      actionMutation.error,
    events: eventsQuery.data || [],
    loading:
      alertsQuery.isFetching ||
      eventsQuery.isFetching ||
      (loadOperationalOverview && overviewQuery.isFetching),
    operationalOverview: loadOperationalOverview ? overviewQuery.data : null,
    refresh,
  };
}
