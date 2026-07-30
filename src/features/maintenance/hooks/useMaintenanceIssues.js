import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listMaintenanceIssues,
  updateMaintenanceIssue,
} from '../../../api/maintenance';
import { queryKeys } from '../../../query/queryKeys';
import { normalizeIssue, normalizeIssueList } from '../maintenanceUtils';

export default function useMaintenanceIssues() {
  const queryClient = useQueryClient();
  const invalidateMaintenanceData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
    ]);
  };

  const issuesQuery = useQuery({
    queryKey: queryKeys.maintenance.issues(),
    queryFn: listMaintenanceIssues,
    select: normalizeIssueList,
    refetchInterval: 30_000,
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

      // Keep request pressure bounded when a long-running group accumulated
      // many duplicate reports.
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

  return {
    // A failed card update must not replace the entire board with a
    // misleading "Unable to load data" banner.
    error: issuesQuery.error,
    issues: issuesQuery.data || [],
    loading: issuesQuery.isPending,
    refreshing: issuesQuery.isFetching,
    refresh: issuesQuery.refetch,
    mutationError: updateMutation.error,
    updateMutation,
    updateManyMutation,
  };
}
