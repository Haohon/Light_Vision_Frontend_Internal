/**
 * Maintenance tickets and field crews.
 *
 * Tickets live on the server (/api/maintenance/tickets), shared by everyone.
 * The rule engine opens and closes the automatic ones; see
 * maintenanceTicketService.js in s5-api. This replaces the board the browser
 * used to assemble from the newest 100 alerts and keep in localStorage.
 */

import { apiDelete, apiGet, apiPatch, apiPost } from './client.js';
import { onMaintenanceTicketStatusChanged } from './incidents.js';

const notifyMaintenanceChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('maintenance-store-updated'));
  }
};

// The server's ticket, plus the few aliases older callers read.
export const normalizeTicket = (ticket = {}) => ({
  ...ticket,
  ticket_id: ticket.ticket_no || (ticket.id !== undefined ? String(ticket.id) : undefined),
  work_started_at: ticket.started_at || null,
  completed_at: ticket.resolved_at || null,
});

const withTicket = (response = {}) => ({
  ...response,
  ticket: response.ticket ? normalizeTicket(response.ticket) : null,
  events: Array.isArray(response.events) ? response.events : [],
});

// A status change also moves any incident linked to the ticket.
const afterStatusChange = (response) => {
  const result = withTicket(response);
  if (result.ticket?.ticket_no) {
    onMaintenanceTicketStatusChanged(
      result.ticket.ticket_no,
      String(result.ticket.status || '').toUpperCase(),
      {
        resolution: result.ticket.resolution,
      },
    );
  }
  notifyMaintenanceChanged();
  return result;
};

const afterChange = (response) => {
  notifyMaintenanceChanged();
  return response;
};

/* ---------- Tickets ---------- */

export const listMaintenanceTickets = async ({ resolvedDays = 7 } = {}) => {
  const response = await apiGet(
    `/maintenance/tickets?resolved_days=${encodeURIComponent(resolvedDays)}`,
  );
  return {
    tickets: (response?.tickets || []).map(normalizeTicket),
    counts: response?.counts || { todo: 0, in_progress: 0, on_hold: 0, resolved: 0 },
    resolvedDays: response?.resolved_days || resolvedDays,
    generatedAt: response?.generated_at || null,
  };
};

export const getMaintenanceTicket = async (id) =>
  withTicket(await apiGet(`/maintenance/tickets/${encodeURIComponent(id)}`));

/*
 * Raise a ticket by hand. Also accepts the older field names the Incidents
 * screens send (asset_id, asset_ids, incident_id, notes).
 */
export const createMaintenanceTicket = async (data = {}) => {
  const lantern =
    data.lantern ||
    data.node_id ||
    data.asset_id ||
    (Array.isArray(data.asset_ids) ? data.asset_ids[0] : null) ||
    null;
  const response = await apiPost('/maintenance/tickets', {
    title: data.title,
    description: data.description ?? data.notes ?? null,
    priority: ['P1', 'P2', 'P3'].includes(data.priority) ? data.priority : 'P2',
    lantern,
    group_id: data.group_id || null,
    parlimen: data.parlimen || null,
    crew_id:
      Number.isInteger(Number(data.crew_id)) && data.crew_id !== null && data.crew_id !== ''
        ? Number(data.crew_id)
        : null,
    member_ids: Array.isArray(data.member_ids) ? data.member_ids : [],
    incident_ref: data.incident_ref || data.incident_id || null,
  });
  const result = withTicket(response);
  notifyMaintenanceChanged();
  return result.ticket;
};

export const updateMaintenanceTicket = async (id, data = {}) =>
  afterChange(withTicket(await apiPatch(`/maintenance/tickets/${encodeURIComponent(id)}`, data)));

export const assignMaintenanceTicket = async (id, { crew_id = null, member_ids = [] } = {}) =>
  afterChange(
    withTicket(
      await apiPatch(`/maintenance/tickets/${encodeURIComponent(id)}/assign`, {
        crew_id,
        member_ids,
      }),
    ),
  );

export const startMaintenanceTicket = async (id, { note } = {}) =>
  afterStatusChange(
    await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/start`, { note }),
  );

export const returnMaintenanceTicketToTodo = async (id, { note } = {}) =>
  afterStatusChange(await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/todo`, { note }));

export const holdMaintenanceTicket = async (id, { reason, note } = {}) =>
  afterStatusChange(
    await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/hold`, { reason, note }),
  );

export const resumeMaintenanceTicket = async (id, { note } = {}) =>
  afterStatusChange(
    await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/resume`, { note }),
  );

export const resolveMaintenanceTicket = async (id, { outcome, note } = {}) =>
  afterStatusChange(
    await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/resolve`, { outcome, note }),
  );

export const reopenMaintenanceTicket = async (id, { note } = {}) =>
  afterStatusChange(
    await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/reopen`, { note }),
  );

export const addTicketNote = async (id, { note } = {}) =>
  afterChange(
    withTicket(await apiPost(`/maintenance/tickets/${encodeURIComponent(id)}/notes`, { note })),
  );

/* ---------- Crews ---------- */

export const listCrews = async () => (await apiGet('/maintenance/crews'))?.crews || [];

export const createCrew = async (data) => afterChange(await apiPost('/maintenance/crews', data));
export const updateCrew = async (id, data) =>
  afterChange(await apiPatch(`/maintenance/crews/${encodeURIComponent(id)}`, data));
export const removeCrew = async (id) =>
  afterChange(await apiDelete(`/maintenance/crews/${encodeURIComponent(id)}`));
export const addCrewMember = async (crewId, data) =>
  afterChange(await apiPost(`/maintenance/crews/${encodeURIComponent(crewId)}/members`, data));
export const updateCrewMember = async (crewId, memberId, data) =>
  afterChange(
    await apiPatch(
      `/maintenance/crews/${encodeURIComponent(crewId)}/members/${encodeURIComponent(memberId)}`,
      data,
    ),
  );
export const removeCrewMember = async (crewId, memberId) =>
  afterChange(
    await apiDelete(
      `/maintenance/crews/${encodeURIComponent(crewId)}/members/${encodeURIComponent(memberId)}`,
    ),
  );

// The server's own message for a refused change ("That crew does not exist…").
export const maintenanceErrorMessage = (error, fallback) =>
  error?.body?.error || fallback || 'Something went wrong. Please try again.';
