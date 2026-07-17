import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listMaintenanceIssues,
  updateMaintenanceIssue,
} from '../../../api/maintenance';
import { queryKeys } from '../../../query/queryKeys';
import { normalizeIssue, normalizeIssueList } from '../maintenanceUtils';

export default function useMaintenanceIssues() {
  const queryClient = useQueryClient();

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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
      ]);
    },
  });

  return {
    error: issuesQuery.error || updateMutation.error,
    issues: issuesQuery.data || [],
    loading: issuesQuery.isPending,
    refreshing: issuesQuery.isFetching,
    refresh: issuesQuery.refetch,
    updateMutation,
  };
}
