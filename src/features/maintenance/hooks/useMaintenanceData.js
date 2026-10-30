import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addCrewMember,
  addTicketNote,
  assignMaintenanceTicket,
  createCrew,
  createMaintenanceTicket,
  getMaintenanceTicket,
  holdMaintenanceTicket,
  listCrews,
  listMaintenanceTickets,
  removeCrew,
  removeCrewMember,
  reopenMaintenanceTicket,
  resolveMaintenanceTicket,
  resumeMaintenanceTicket,
  returnMaintenanceTicketToTodo,
  startMaintenanceTicket,
  updateCrew,
  updateCrewMember,
  updateMaintenanceTicket,
} from '../../../api/maintenance';
import { queryKeys } from '../../../query/queryKeys';

const REFRESH_MS = 20_000;

// Every open ticket and the last 7 days of resolved ones. Polled, so a ticket
// the rule engine opens or closes shows up without a reload.
export function useMaintenanceBoard({ resolvedDays = 7 } = {}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    // Another screen (Incidents) raised or changed a ticket.
    const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
    window.addEventListener('maintenance-store-updated', refresh);
    return () => window.removeEventListener('maintenance-store-updated', refresh);
  }, [queryClient]);

  return useQuery({
    queryKey: queryKeys.maintenance.tickets({ resolvedDays }),
    queryFn: () => listMaintenanceTickets({ resolvedDays }),
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: false,
  });
}

export function useMaintenanceTicket(id) {
  return useQuery({
    queryKey: queryKeys.maintenance.ticket(id),
    queryFn: () => getMaintenanceTicket(id),
    enabled: id !== null && id !== undefined,
    refetchInterval: REFRESH_MS,
  });
}

export function useMaintenanceCrews() {
  return useQuery({
    queryKey: queryKeys.maintenance.crews,
    queryFn: listCrews,
    staleTime: 15_000,
  });
}

function useTicketMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (result) => {
      if (result?.ticket?.id !== undefined) {
        queryClient.setQueryData(queryKeys.maintenance.ticket(result.ticket.id), result);
      }
      return queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
    },
  });
}

function useCrewMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (result) => {
      if (Array.isArray(result?.crews))
        queryClient.setQueryData(queryKeys.maintenance.crews, result.crews);
      return queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
    },
  });
}

// All ticket and crew changes. Each refreshes the board, the open ticket and
// the crew list, since a change to one shows in the others.
export function useMaintenanceActions() {
  return {
    create: useTicketMutation((data) =>
      createMaintenanceTicket(data).then((ticket) => ({ ticket })),
    ),
    update: useTicketMutation(({ id, data }) => updateMaintenanceTicket(id, data)),
    assign: useTicketMutation(({ id, crew_id, member_ids }) =>
      assignMaintenanceTicket(id, { crew_id, member_ids }),
    ),
    start: useTicketMutation(({ id, note }) => startMaintenanceTicket(id, { note })),
    toTodo: useTicketMutation(({ id, note }) => returnMaintenanceTicketToTodo(id, { note })),
    hold: useTicketMutation(({ id, reason, note }) => holdMaintenanceTicket(id, { reason, note })),
    resume: useTicketMutation(({ id, note }) => resumeMaintenanceTicket(id, { note })),
    resolve: useTicketMutation(({ id, outcome, note }) =>
      resolveMaintenanceTicket(id, { outcome, note }),
    ),
    reopen: useTicketMutation(({ id, note }) => reopenMaintenanceTicket(id, { note })),
    note: useTicketMutation(({ id, note }) => addTicketNote(id, { note })),
    createCrew: useCrewMutation((data) => createCrew(data)),
    updateCrew: useCrewMutation(({ id, data }) => updateCrew(id, data)),
    removeCrew: useCrewMutation((id) => removeCrew(id)),
    addMember: useCrewMutation(({ crewId, data }) => addCrewMember(crewId, data)),
    updateMember: useCrewMutation(({ crewId, memberId, data }) =>
      updateCrewMember(crewId, memberId, data),
    ),
    removeMember: useCrewMutation(({ crewId, memberId }) => removeCrewMember(crewId, memberId)),
  };
}
