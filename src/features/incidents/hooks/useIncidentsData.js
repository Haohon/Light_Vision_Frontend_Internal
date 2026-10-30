/**
 * S5 Street Light Platform - Incidents Data Hook
 * Specification: v1.1
 */

import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listIncidents,
  getIncident,
  getIncidentTimeline,
  getIncidentMembers,
  getIncidentMaintenanceLinks,
  acknowledgeIncident,
  requestMaintenanceForIncident,
  startMonitoringIncident,
  verifyAndResolveIncident,
  forceResolveIncident,
  closeIncident,
  getIncidentSummary,
  getIncidentRecurrence,
  getParlimensIncidentSummary,
  getParlimenHotspotGroups,
  getGroupIncidentSummary,
  getLanternEpisodes,
} from '../../../api/incidents';
import { queryKeys } from '../../../query/queryKeys';
import { DEFAULT_PERIOD } from '../incidentAnalytics';

/**
 * @param filters  Active-list filters (query, status, severity, scope).
 * @param period   Analytics window id. It is part of the query key and is sent
 *                 to the API as a real date range, so changing it refetches
 *                 rather than just relabelling what is already on screen.
 */
export default function useIncidentsData(filters = {}, period = DEFAULT_PERIOD) {
  const queryClient = useQueryClient();

  const invalidateIncidentData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.incidents.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
    ]);
  }, [queryClient]);

  // Listen to cross-module local store synchronization events
  useEffect(() => {
    const handleSync = () => {
      invalidateIncidentData();
    };
    window.addEventListener('incident-store-updated', handleSync);
    window.addEventListener('maintenance-store-updated', handleSync);
    return () => {
      window.removeEventListener('incident-store-updated', handleSync);
      window.removeEventListener('maintenance-store-updated', handleSync);
    };
  }, [invalidateIncidentData]);

  const incidentsQuery = useQuery({
    queryKey: queryKeys.incidents.list(filters),
    queryFn: () => listIncidents(filters),
    // Socket classification events already invalidate incidents sooner
    // (realtime.js); this poll is the fallback.
    refetchInterval: 30_000,
  });

  const summaryQuery = useQuery({
    queryKey: queryKeys.incidents.summary(),
    queryFn: getIncidentSummary,
    refetchInterval: 30_000,
  });

  // Analytics reads a window of history rather than live state, so it is keyed
  // on the period alone — not on the active-list filters, which would otherwise
  // refetch the whole window on every keystroke in the incident search box.
  const recurrenceQuery = useQuery({
    queryKey: queryKeys.incidents.recurrence({ period }),
    queryFn: () => getIncidentRecurrence({ period }),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });

  const parlimensQuery = useQuery({
    queryKey: queryKeys.incidents.parlimenSummary({ period }),
    queryFn: () => getParlimensIncidentSummary({ period }),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });

  const acknowledgeMutation = useMutation({
    mutationFn: ({ id, data }) => acknowledgeIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  const requestMaintenanceMutation = useMutation({
    mutationFn: ({ id, data }) => requestMaintenanceForIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  const startMonitoringMutation = useMutation({
    mutationFn: ({ id, data }) => startMonitoringIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  const resolveMutation = useMutation({
    mutationFn: ({ id, data }) => verifyAndResolveIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  const forceResolveMutation = useMutation({
    mutationFn: ({ id, data }) => forceResolveIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  const closeMutation = useMutation({
    mutationFn: ({ id, data }) => closeIncident(id, data),
    onSuccess: invalidateIncidentData,
  });

  return {
    incidents:
      incidentsQuery.data?.items || (Array.isArray(incidentsQuery.data) ? incidentsQuery.data : []),
    total: incidentsQuery.data?.total || 0,
    loading: incidentsQuery.isPending,
    refreshing: incidentsQuery.isFetching,
    error: incidentsQuery.error,
    refresh: () => {
      incidentsQuery.refetch();
      summaryQuery.refetch();
      recurrenceQuery.refetch();
      parlimensQuery.refetch();
    },
    summary: summaryQuery.data || {
      open_incidents: 0,
      affected_lanterns: 0,
      longest_active_ms: 0,
      recurring_incidents: 0,
      auto_resolved_today: 0,
      maintenance_linked_active: 0,
      awaiting_maintenance: 0,
      sla_breached: 0,
      average_mttr_min: 0,
      median_mttr_min: 0,
    },
    recurrence: recurrenceQuery.data || {},
    recurrenceLoading: recurrenceQuery.isFetching,
    parlimenData: parlimensQuery.data || {},
    parlimenLoading: parlimensQuery.isFetching,
    acknowledgeMutation,
    requestMaintenanceMutation,
    startMonitoringMutation,
    resolveMutation,
    forceResolveMutation,
    closeMutation,
  };
}

export {
  getIncident,
  getIncidentTimeline,
  getIncidentMembers,
  getIncidentMaintenanceLinks,
  getGroupIncidentSummary,
  getParlimenHotspotGroups,
  getLanternEpisodes,
};
