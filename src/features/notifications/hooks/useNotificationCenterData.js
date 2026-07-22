import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeAlert,
  createIssueFromDerivedBlackout,
  createIssueFromAlert,
  listAlerts,
  listEvents,
  resolveAlert,
} from '../../../api/alerts';
import { asArray } from '../../../api/client';
import { queryKeys } from '../../../query/queryKeys';
import { loadNotifications } from '../../../services/notifications';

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

export default function useNotificationCenterData({ alertFilters, eventFilters }) {
  const queryClient = useQueryClient();

  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts.list(alertFilters),
    queryFn: () => listAlerts({ ...alertFilters, limit: 100 }),
    select: asArray,
  });

  const eventsQuery = useQuery({
    queryKey: queryKeys.events.list(eventFilters),
    queryFn: () => listEvents({ ...eventFilters, limit: 100 }),
    select: asArray,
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
    await Promise.all([
      alertsQuery.refetch(),
      eventsQuery.refetch(),
      loadNotifications({ force: true }),
    ]);
  };

  return {
    actionMutation,
    alerts: alertsQuery.data || [],
    error: alertsQuery.error || eventsQuery.error || actionMutation.error,
    events: eventsQuery.data || [],
    loading: alertsQuery.isFetching || eventsQuery.isFetching,
    refresh,
  };
}
