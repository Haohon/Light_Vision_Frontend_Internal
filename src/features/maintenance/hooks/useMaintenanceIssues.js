/**
 * S5 Street Light Platform - Maintenance Hook
 * Specification: v1.0
 */

import { useCallback, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listMaintenanceIssues,
  updateMaintenanceIssue,
  createMaintenanceTicket,
  assignMaintenanceTicket,
  startMaintenanceTicket,
  holdMaintenanceTicket,
  resumeMaintenanceTicket,
  resolveMaintenanceTicket,
  addTicketNote,
  recordTicketParts,
  getMaintenanceSummary,
} from '../../../api/maintenance';
import { queryKeys } from '../../../query/queryKeys';
import { normalizeIssue, normalizeIssueList } from '../maintenanceUtils';

export default function useMaintenanceIssues(filters = {}) {
  const queryClient = useQueryClient();

  const invalidateMaintenanceData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.incidents.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
    ]);
  }, [queryClient]);

  useEffect(() => {
    const handleSync = () => {
      invalidateMaintenanceData();
    };
    window.addEventListener('maintenance-store-updated', handleSync);
    window.addEventListener('incident-store-updated', handleSync);
    return () => {
      window.removeEventListener('maintenance-store-updated', handleSync);
      window.removeEventListener('incident-store-updated', handleSync);
    };
  }, [invalidateMaintenanceData]);

  const issuesQuery = useQuery({
    queryKey: queryKeys.maintenance.issues(filters),
    queryFn: () => listMaintenanceIssues(filters),
    select: normalizeIssueList,
    refetchInterval: 20_000,
  });

  const summaryQuery = useQuery({
    queryKey: ['maintenance', 'summary'],
    queryFn: getMaintenanceSummary,
    refetchInterval: 20_000,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => updateMaintenanceIssue(id, data),
    onSuccess: async (result) => {
      const issue = normalizeIssue(result?.issue || result?.data || result);
      if (issue.id) {
        queryClient.setQueryData(queryKeys.maintenance.detail(issue.id), issue);
      }
      await invalidateMaintenanceData();
    },
  });

  const updateManyMutation = useMutation({
    mutationFn: async ({ ids = [], data }) => {
      const uniqueIds = [...new Set(ids.filter((id) => id !== undefined && id !== null))];
      const updated = [];
      for (let index = 0; index < uniqueIds.length; index += 8) {
        const batch = uniqueIds.slice(index, index + 8);
        const results = await Promise.all(
          batch.map((id) => updateMaintenanceIssue(id, data))
        );
        updated.push(...results);
      }
      return updated;
    },
    onSuccess: invalidateMaintenanceData,
  });

  const createTicketMutation = useMutation({
    mutationFn: (data) => createMaintenanceTicket(data),
    onSuccess: invalidateMaintenanceData,
  });

  const assignMutation = useMutation({
    mutationFn: ({ id, data }) => assignMaintenanceTicket(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const startMutation = useMutation({
    mutationFn: ({ id, data }) => startMaintenanceTicket(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const holdMutation = useMutation({
    mutationFn: ({ id, data }) => holdMaintenanceTicket(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const resumeMutation = useMutation({
    mutationFn: ({ id, data }) => resumeMaintenanceTicket(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const resolveMutation = useMutation({
    mutationFn: ({ id, data }) => resolveMaintenanceTicket(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const addNoteMutation = useMutation({
    mutationFn: ({ id, data }) => addTicketNote(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  const recordPartsMutation = useMutation({
    mutationFn: ({ id, data }) => recordTicketParts(id, data),
    onSuccess: invalidateMaintenanceData,
  });

  return {
    error: issuesQuery.error,
    issues: issuesQuery.data || [],
    summary: summaryQuery.data || { open: 0, in_progress: 0, on_hold: 0, resolved: 0 },
    loading: issuesQuery.isPending,
    refreshing: issuesQuery.isFetching,
    refresh: () => {
      issuesQuery.refetch();
      summaryQuery.refetch();
    },
    mutationError: updateMutation.error,
    updateMutation,
    updateManyMutation,
    createTicketMutation,
    assignMutation,
    startMutation,
    holdMutation,
    resumeMutation,
    resolveMutation,
    addNoteMutation,
    recordPartsMutation,
  };
}
