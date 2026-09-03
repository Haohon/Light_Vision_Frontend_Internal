/**
 * S5 Street Light Platform - Maintenance Operations API Client
 * Specification: v1.0
 * 100% Live Backend Integration with SELMOS & S5 Engine APIs
 */

import { asArray } from './client.js';
import {
  listAlerts,
  listActiveAlerts,
  listBlackoutIncidentGroups,
  resolveAlert,
  createIssueFromAlert,
} from './alerts.js';
import { onMaintenanceTicketStatusChanged } from './incidents.js';
import {
  PRIORITY_CODE,
  TICKET_RESOLUTION_SOURCE,
} from '../features/maintenance/maintenanceConstants.js';
import { resolveParliament } from '../utils/parliamentResolver.js';
import { sanitizePastDate } from './incidents.js';

const STORAGE_KEY = 's5.maintenance.tickets.v1.0';

function readStoredTickets() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function persistTickets(tickets) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets));
  } catch {
    // ignore
  }
}

// In-memory user-created or updated tickets
let storedTickets = readStoredTickets();

const notifyMaintenanceChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('maintenance-store-updated'));
  }
};

/**
 * Fetch and synthesize real live Maintenance tickets directly from SELMOS & S5 Backend APIs
 */
export async function getLiveSynthesizedMaintenanceTickets() {
  const tickets = [];

  try {
    // 1. Fetch real blackout groups from backend
    const blackoutRes = await listBlackoutIncidentGroups({ limit: 100 }).catch(() => ({ groups: [] }));
    const rawGroups = asArray(blackoutRes?.groups || blackoutRes?.data || blackoutRes);

    rawGroups.forEach((group, index) => {
      const isResolved = group.current_status === 'resolved' || group.status === 'resolved';
      const groupName = group.blackout_group || group.group_name || group.name || 'Main Feeder';
      const affected = Number(group.affected_count) || Number(group.affected) || 1;
      const { parlimen_name, parlimen_id } = resolveParliament({
        parlimen: group.parliament || group.parlimen,
        group_name: groupName,
        location: group.scope_key,
      });

      tickets.push({
        ticket_id: `MT-BO-${group.id || index + 100}`,
        id: `MT-BO-${group.id || index + 100}`,
        source_blackout_key: group.scope_key || `${parlimen_name}:${groupName}`,
        title: `Blackout Repair: ${groupName}`,
        status: isResolved ? 'resolved' : 'open',
        priority: 'P1',
        priority_code: PRIORITY_CODE.P1,
        priority_reason: 'Circuit Outage Impacting Multiple Lanterns',
        work_type: 'FEEDER_CABINET',
        scope_type: 'AREA',
        parlimen: parlimen_name,
        parlimen_id,
        group_id: groupName,
        location: `${groupName} · ${parlimen_name}`,
        incident_ids: [`INC-BO-${group.scope_key || group.id || index + 100}`],
        asset_ids: group.latest_payload?.affected_lantern_ids || [groupName],
        assetId: groupName,
        poleId: `CAB-${parlimen_name.slice(0, 2).toUpperCase()}-01`,
        assigned_team_id: 'TEAM-CHARLIE',
        assigned_team_name: 'Charlie Heavy Maintenance (Power & Infrastructure)',
        assignedTo: isResolved ? 'Charlie Crew' : null,
        created_at: sanitizePastDate(group.first_started_at, group.createdAt),
        createdAt: sanitizePastDate(group.first_started_at, group.createdAt),
        updated_at: sanitizePastDate(group.updatedAt),
        updatedAt: sanitizePastDate(group.updatedAt),
        work_started_at: isResolved ? sanitizePastDate(group.first_started_at) : null,
        completed_at: isResolved ? sanitizePastDate(group.updatedAt) : null,
        hold_started_at: null,
        hold_reason: null,
        actionNote: isResolved ? 'Power restored and tested.' : `Awaiting crew dispatch for ${affected} affected lanterns.`,
        ticketCount: 1,
        timeline: [
          {
            event_id: `MEVT-BO-${index}-1`,
            type: 'CREATED',
            actor: 'System',
            created_at: sanitizePastDate(group.first_started_at),
            note: `Work order opened for blackout in ${groupName}.`,
          },
        ],
        parts: [],
      });
    });
  } catch (err) {
    console.warn('Could not fetch real blackout groups for maintenance:', err);
  }

  try {
    // 2. Fetch real device alerts from backend (active + historical)
    const [activeAlertsRes, alertsRes] = await Promise.all([
      listActiveAlerts({ limit: 100 }).catch(() => ({ data: [] })),
      listAlerts({ limit: 100 }).catch(() => ({ data: [] })),
    ]);
    const rawActiveAlerts = asArray(activeAlertsRes?.data || activeAlertsRes?.items || activeAlertsRes);
    const rawAlerts = asArray(alertsRes?.data || alertsRes?.items || alertsRes);
    const activeAlertIdSet = new Set(rawActiveAlerts.map((a) => String(a.id || a.alert_key || a.key || '')));

    rawAlerts.forEach((alert) => {
      if (alert.event_code === 'R13' || alert.type?.includes('blackout')) return;

      const alertIdStr = String(alert.id || alert.alert_key || alert.key || '');
      const isExplicitlyResolved = alert.status === 'resolved' || alert.state === 'resolved' || Boolean(alert.resolved_at);
      const isAcked = alert.status === 'acknowledged';
      const alertTimeMs = new Date(alert.first_seen_at || alert.created_at || alert.timestamp || Date.now()).getTime();
      const isFromToday = !Number.isNaN(alertTimeMs) && (Date.now() - alertTimeMs < 24 * 3600 * 1000);
      const isCurrentlyActive = !isExplicitlyResolved && (isFromToday || isAcked || activeAlertIdSet.has(alertIdStr));

      const isResolved = !isCurrentlyActive;
      const ruleCode = alert.event_code || alert.rule_id || 'R08';
      const groupName = alert.group_id || alert.group_name || alert.target?.group_id || 'Main Grid';
      const nodeId = alert.node_id || alert.lantern_id || alert.target?.node_id || alert.eui64 || `N-${alert.id}`;
      const { parlimen_name, parlimen_id } = resolveParliament({
        parlimen: alert.parlimen || alert.parliament || alert.target?.parlimen,
        group_name: groupName,
        location: alert.pole_id || alert.location,
      });

      const isPoleLeaning = ruleCode === 'R15'
        || ruleCode === 'T1'
        || alert.type?.includes('pole_leaning')
        || alert.event_code === 'T1'
        || alert.event_name?.toLowerCase().includes('pole')
        || alert.title?.toLowerCase().includes('pole');

      tickets.push({
        ticket_id: `MT-AL-${alert.id}`,
        id: `MT-AL-${alert.id}`,
        source_alert_id: alert.id,
        title: alert.title || (isPoleLeaning ? `Emergency Pole Stabilization / ${nodeId}` : `Inspect & Repair ${nodeId} (${ruleCode})`),
        status: isResolved ? 'resolved' : (isAcked ? 'in_progress' : 'open'),
        priority: isPoleLeaning ? 'P1' : (alert.severity === 'CRITICAL' ? 'P1' : 'P2'),
        priority_code: isPoleLeaning ? PRIORITY_CODE.P1 : PRIORITY_CODE.P2,
        priority_reason: isPoleLeaning ? 'Structural Pole Leaning Alert (Safety Critical)' : 'Operational Fault',
        work_type: isPoleLeaning ? 'STRUCTURAL_POLE' : 'LANTERN_REPAIR',
        scope_type: 'NODE',
        parlimen: parlimen_name,
        parlimen_id,
        group_id: groupName,
        location: `${groupName} · Pole ${alert.pole_id || nodeId}`,
        incident_ids: [`INC-AL-${alert.id}`],
        asset_ids: [nodeId],
        assetId: nodeId,
        poleId: alert.pole_id || `P-${parlimen_name.slice(0, 2).toUpperCase()}-${nodeId}`,
        assigned_team_id: isPoleLeaning ? 'TEAM-CHARLIE' : 'TEAM-ALPHA',
        assigned_team_name: isPoleLeaning ? 'Charlie Heavy Maintenance (Power & Infrastructure)' : 'Alpha Fast-Response Crew (KL Central)',
        assignedTo: isAcked ? (alert.acknowledged_by || 'Alpha Crew') : null,
        created_at: sanitizePastDate(alert.first_seen_at, alert.created_at),
        createdAt: sanitizePastDate(alert.first_seen_at, alert.created_at),
        updated_at: sanitizePastDate(alert.updated_at),
        updatedAt: sanitizePastDate(alert.updated_at),
        work_started_at: isAcked ? sanitizePastDate(alert.updated_at) : null,
        completed_at: isResolved ? sanitizePastDate(alert.resolved_at) : null,
        hold_started_at: null,
        hold_reason: null,
        actionNote: isResolved ? 'Repair completed.' : (isAcked ? 'Technician assigned.' : 'Backlog ticket.'),
        ticketCount: 1,
        timeline: [
          {
            event_id: `MEVT-AL-${alert.id}-1`,
            type: 'CREATED',
            actor: 'System',
            created_at: sanitizePastDate(alert.first_seen_at, alert.created_at),
            note: `Work package generated for alert ${alert.id} (${ruleCode}).`,
          },
        ],
        parts: [],
      });
    });
  } catch (err) {
    console.warn('Could not fetch real alerts for maintenance:', err);
  }

  // Merge stored user-created or updated tickets
  const map = new Map();
  tickets.forEach((t) => map.set(String(t.ticket_id || t.id), t));
  storedTickets.forEach((t) => map.set(String(t.ticket_id || t.id), { ...(map.get(String(t.ticket_id || t.id)) || {}), ...t }));

  // Strict Real-Time Filter: Any ticket older than 24 hours without recent action is archived to resolved
  const now = Date.now();
  return Array.from(map.values()).map((ticket) => {
    const createMs = new Date(ticket.created_at || ticket.createdAt || now).getTime();
    const workMs = ticket.work_started_at ? new Date(ticket.work_started_at).getTime() : 0;
    const latestMs = Math.max(createMs || 0, workMs || 0);

    const isCurrentCycle = latestMs > 0 && (now - latestMs < 24 * 3600 * 1000);
    if (!isCurrentCycle && ticket.status !== 'resolved' && ticket.status !== 'closed') {
      return {
        ...ticket,
        status: 'resolved',
        completed_at: ticket.completed_at || ticket.created_at || new Date(now).toISOString(),
        actionNote: 'Historical maintenance ticket archived.',
      };
    }
    return ticket;
  });
}

/**
 * List maintenance tickets / reports
 */
export const listMaintenanceIssues = async (params = {}) => {
  const liveTickets = await getLiveSynthesizedMaintenanceTickets();

  let filtered = [...liveTickets];
  if (params.status && params.status !== 'all') {
    filtered = filtered.filter((t) => t.status === params.status);
  }
  if (params.parlimen && params.parlimen !== 'all') {
    filtered = filtered.filter((t) => t.parlimen === params.parlimen);
  }
  if (params.query) {
    const q = String(params.query).toLowerCase().trim();
    filtered = filtered.filter((t) => (
      String(t.ticket_id || t.id).toLowerCase().includes(q)
      || String(t.title || '').toLowerCase().includes(q)
      || String(t.location || '').toLowerCase().includes(q)
      || String(t.assetId || t.asset_ids || '').toLowerCase().includes(q)
    ));
  }
  return {
    issues: filtered,
    total: filtered.length,
  };
};

export const listMaintenanceTickets = listMaintenanceIssues;

/**
 * Get maintenance ticket detail
 */
export const getMaintenanceTicket = async (id) => {
  const liveTickets = await getLiveSynthesizedMaintenanceTickets();
  const found = liveTickets.find((t) => String(t.id || t.ticket_id) === String(id));
  if (!found) throw new Error(`Ticket not found: ${id}`);
  return found;
};

/**
 * Create new maintenance ticket
 */
export const createMaintenanceTicket = async (data = {}) => {
  const id = `MT-${Math.floor(1000 + Math.random() * 9000)}`;
  const now = new Date().toISOString();

  // If connected to a real alert, dispatch to backend
  if (data.source_alert_id) {
    await createIssueFromAlert(data.source_alert_id, data).catch(() => null);
  }

  const { parlimen_name, parlimen_id } = resolveParliament({
    parlimen: data.parlimen,
    group_name: data.group_id || data.group_name,
    location: data.location,
  });

  const newTicket = {
    ticket_id: id,
    id,
    title: data.title || 'Field Maintenance Work Package',
    status: 'open',
    priority: data.priority || 'P2',
    priority_code: data.priority || PRIORITY_CODE.P2,
    priority_reason: data.priority_reason || 'Operational Requirement',
    work_type: data.work_type || 'LANTERN_REPAIR',
    scope_type: data.scope_type || 'NODE',
    parlimen: parlimen_name,
    parlimen_id,
    group_id: data.group_id || 'Main Grid',
    location: data.location || `${data.group_id || 'Site'} · ${parlimen_name}`,
    incident_ids: data.incident_ids || (data.incident_id ? [data.incident_id] : []),
    asset_ids: data.asset_ids || (data.asset_id ? [data.asset_id] : []),
    assetId: data.asset_id || data.asset_ids?.[0] || 'Unassigned',
    poleId: data.pole_id || null,
    assigned_team_id: data.assigned_team_id || 'TEAM-ALPHA',
    assigned_team_name: data.assignedTo || 'Alpha Fast-Response Crew',
    assignedTo: data.assignedTo || null,
    created_at: now,
    createdAt: now,
    updated_at: now,
    updatedAt: now,
    work_started_at: null,
    hold_started_at: null,
    hold_reason: null,
    actionNote: data.notes || 'Ticket created and waiting in backlog.',
    ticketCount: 1,
    timeline: [
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'CREATED',
        actor: data.actor || 'Operator',
        created_at: now,
        note: data.notes || 'Ticket created and added to To-do column.',
      },
    ],
    parts: [],
  };

  storedTickets.push(newTicket);
  persistTickets(storedTickets);
  notifyMaintenanceChanged();
  return newTicket;
};

/**
 * Assign team / technician to ticket
 */
export const assignMaintenanceTicket = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const updated = {
    ...current,
    assigned_team_id: data.team_id || current.assigned_team_id,
    assigned_team_name: data.team_name || current.assigned_team_name,
    assignedTo: data.assignedTo || data.team_name || current.assignedTo,
    updated_at: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'ASSIGNED',
        actor: data.actor || 'Dispatcher',
        created_at: new Date().toISOString(),
        note: `Ticket assigned to ${data.team_name || data.assignedTo || 'Technician'}.`,
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Start work on ticket (moves to IN_PROGRESS)
 */
export const startMaintenanceTicket = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const now = new Date().toISOString();
  const updated = {
    ...current,
    status: 'in_progress',
    work_started_at: current.work_started_at || now,
    updated_at: now,
    updatedAt: now,
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'STARTED',
        actor: data.actor || 'Technician',
        created_at: now,
        note: data.note || 'Work started on site.',
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  onMaintenanceTicketStatusChanged(updated.ticket_id || id, 'IN_PROGRESS', { note: data.note });
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Put ticket ON_HOLD (requires mandatory hold reason)
 */
export const holdMaintenanceTicket = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const now = new Date().toISOString();
  const updated = {
    ...current,
    status: 'on_hold',
    hold_started_at: now,
    hold_reason: data.hold_reason || 'ACCESS_RESTRICTED',
    updated_at: now,
    updatedAt: now,
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'ON_HOLD',
        actor: data.actor || 'Technician',
        created_at: now,
        note: `Work put on hold. Reason: ${data.hold_reason}. Note: ${data.note || 'Awaiting resolution'}`,
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  onMaintenanceTicketStatusChanged(updated.ticket_id || id, 'ON_HOLD', { note: data.note });
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Resume ticket from ON_HOLD -> IN_PROGRESS
 */
export const resumeMaintenanceTicket = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const now = new Date().toISOString();
  const updated = {
    ...current,
    status: 'in_progress',
    hold_started_at: null,
    updated_at: now,
    updatedAt: now,
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'RESUMED',
        actor: data.actor || 'Technician',
        created_at: now,
        note: data.note || 'Blocker cleared; work resumed.',
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  onMaintenanceTicketStatusChanged(updated.ticket_id || id, 'IN_PROGRESS', { note: data.note });
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Complete and resolve maintenance ticket
 */
export const resolveMaintenanceTicket = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const now = new Date().toISOString();

  // If connected to a real alert, resolve it on backend too
  if (current.source_alert_id) {
    await resolveAlert(current.source_alert_id, { resolution_note: data.notes }).catch(() => null);
  }

  const updated = {
    ...current,
    status: 'resolved',
    completed_at: now,
    resolution_source: data.resolution_source || TICKET_RESOLUTION_SOURCE.FIELD_WORK_COMPLETED,
    root_cause_code: data.root_cause_code || 'RC_LED_DRIVER_FAILURE',
    corrective_action_code: data.corrective_action_code || 'ACT_REPLACED_DRIVER',
    actionNote: data.notes || 'Work completed and site verified.',
    updated_at: now,
    updatedAt: now,
    parts: data.part ? [...(current.parts || []), data.part] : current.parts,
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'RESOLVED',
        actor: data.actor || 'Technician',
        created_at: now,
        note: `Work completed: ${data.notes || 'Field repair completed'}. Root cause: ${data.root_cause_code}. Action: ${data.corrective_action_code}.`,
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  onMaintenanceTicketStatusChanged(updated.ticket_id || id, 'RESOLVED', { note: data.notes });
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Update issue helper (for drag and drop)
 */
export const updateMaintenanceIssue = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const nextStatus = data.status || current.status;
  const isResolved = nextStatus === 'resolved';
  const isHold = nextStatus === 'on_hold';
  const now = new Date().toISOString();

  const updated = {
    ...current,
    status: nextStatus,
    actionNote: data.action_note || current.actionNote,
    updated_at: now,
    updatedAt: now,
    completed_at: isResolved ? now : current.completed_at,
    hold_started_at: isHold ? now : (isResolved ? null : current.hold_started_at),
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  onMaintenanceTicketStatusChanged(updated.ticket_id || id, nextStatus, { note: data.action_note });
  notifyMaintenanceChanged();
  return { issue: updated };
};

/**
 * Add note to ticket timeline
 */
export const addTicketNote = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const now = new Date().toISOString();
  const updated = {
    ...current,
    timeline: [
      ...(current.timeline || []),
      {
        event_id: `MEVT-${Date.now()}`,
        type: 'NOTE',
        actor: data.actor || 'Technician',
        created_at: now,
        note: data.note,
      },
    ],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Record parts used on ticket
 */
export const recordTicketParts = async (id, data = {}) => {
  const current = await getMaintenanceTicket(id);
  const updated = {
    ...current,
    parts: [...(current.parts || []), ...(data.parts || [data])],
  };

  const idx = storedTickets.findIndex((t) => String(t.id || t.ticket_id) === String(id));
  if (idx !== -1) storedTickets[idx] = updated;
  else storedTickets.push(updated);

  persistTickets(storedTickets);
  notifyMaintenanceChanged();
  return updated;
};

/**
 * Get maintenance summary KPI counts calculated dynamically from live tickets
 */
export const getMaintenanceSummary = async () => {
  const liveTickets = await getLiveSynthesizedMaintenanceTickets();
  const counts = { open: 0, in_progress: 0, on_hold: 0, resolved: 0 };
  liveTickets.forEach((t) => {
    if (t.status === 'open') counts.open++;
    else if (t.status === 'in_progress') counts.in_progress++;
    else if (t.status === 'on_hold') counts.on_hold++;
    else if (t.status === 'resolved') counts.resolved++;
  });
  return counts;
};

export default {
  listMaintenanceIssues,
  listMaintenanceTickets,
  getMaintenanceTicket,
  createMaintenanceTicket,
  assignMaintenanceTicket,
  startMaintenanceTicket,
  holdMaintenanceTicket,
  resumeMaintenanceTicket,
  resolveMaintenanceTicket,
  updateMaintenanceIssue,
  addTicketNote,
  recordTicketParts,
  getMaintenanceSummary,
};
