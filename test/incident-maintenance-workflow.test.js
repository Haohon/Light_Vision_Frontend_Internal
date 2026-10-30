import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VITE_API_BASE = 'http://127.0.0.1:5174/api';

// Set up mock for Node.js test runner to simulate S5/SELMOS backend API responses
const MOCK_ALERTS = [
  {
    id: '1042',
    status: 'acknowledged',
    state: 'active',
    event_code: 'R08',
    event_name: 'LANTERN_FAULT_ON',
    title: 'Lantern Fault While Commanded ON',
    severity: 'HIGH',
    node_id: '1ABC',
    eui64: '00124b0014d21abc',
    pole_id: 'P-BT-0921',
    parlimen: 'Batu',
    group_id: 'BT_03',
    group_name: 'Jalan Ipoh Main Grid',
    created_at: new Date(Date.now() - 2.5 * 3600 * 1000).toISOString(),
    first_seen_at: new Date(Date.now() - 2.5 * 3600 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 2.2 * 3600 * 1000).toISOString(),
    acknowledged_by: 'NOC Operator Azman',
    telemetry: {
      voltage_v: 238.4,
      current_a: 0.02,
      active_power_w: 1.8,
      power_factor: 0.21,
      zcd_status: 'HEALTHY',
      lamp_control: 100,
      dim_control: 100,
      rule_version: 'SL-ENGINE-V2.4',
    },
  },
  {
    id: '1060',
    status: 'active',
    state: 'active',
    event_code: 'R15',
    event_name: 'POLE_LEANING',
    title: 'Structural Pole Leaning / Impact Damage (R15)',
    severity: 'CRITICAL',
    node_id: '1KP88',
    eui64: '00124b0014d21kp88',
    pole_id: 'P-KP-0412',
    parlimen: 'Kepong',
    group_id: 'KP_01',
    group_name: 'Jalan Kepong Main Arterial',
    created_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
    first_seen_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
    telemetry: {
      voltage_v: 241.2,
      current_a: 0.42,
      active_power_w: 101.3,
      power_factor: 0.98,
      zcd_status: 'HEALTHY',
      lamp_control: 100,
      dim_control: 100,
    },
  },
  {
    id: '1999',
    status: 'acknowledged',
    state: 'active',
    event_code: 'R12',
    event_name: 'POWER_LOSS',
    title: 'Old acknowledged power-loss alert',
    severity: 'CRITICAL',
    node_id: 'STALE-01',
    group_id: 'BT_03',
    first_seen_at: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    last_seen_at: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    acknowledged_at: new Date().toISOString(),
  },
];

const MOCK_MAP_OVERVIEW = {
  incidents: [
    {
      id: '1ABC',
      lantern_id: '1ABC',
      node_id: '1ABC',
      type: 'faulty',
      latest_update_at: new Date().toISOString(),
    },
    {
      id: '1KP88',
      lantern_id: '1KP88',
      node_id: '1KP88',
      type: 'supply_fault',
      latest_update_at: new Date().toISOString(),
    },
  ],
};

const MOCK_BLACKOUT_GROUPS = [
  {
    id: '1055',
    scope_key: 'BB_CIRCUIT_02',
    current_status: 'active',
    parliament: 'Bukit Bintang',
    blackout_group: 'BB_02',
    group_name: 'Jalan Bukit Bintang Main Feeder',
    affected_count: 14,
    denominator_count: 18,
    first_started_at: new Date(Date.now() - 1.1 * 3600 * 1000).toISOString(),
    latest_payload: {
      affected_lantern_ids: ['2BB10', '2BB11', '2BB12', '2BB13'],
      coordinates: [101.7115, 3.1466],
    },
  },
];

// A small in-memory stand-in for the maintenance ticket API
// (/api/maintenance/tickets), which owns tickets since they moved off the
// browser.
const fakeTickets = new Map();
let nextFakeTicketId = 1;
const fakeTicketJson = (ticket) => ({
  ...ticket,
  ticket_no: `MT-${String(ticket.id).padStart(5, '0')}`,
});
const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
function fakeMaintenanceApi(urlStr, options) {
  const path = new URL(urlStr).pathname.replace(/^\/api/, '');
  const method = String(options.method || 'GET').toUpperCase();
  const body = typeof options.body === 'string' && options.body ? JSON.parse(options.body) : {};
  const now = new Date().toISOString();
  if (path === '/maintenance/tickets' && method === 'POST') {
    const ticket = {
      id: nextFakeTicketId++,
      status: 'todo',
      source: 'manual',
      title: body.title,
      priority: body.priority,
      parlimen: body.parlimen,
      group_id: body.group_id,
      crew: null,
      members: [],
      incident_ref: body.incident_ref,
      opened_at: now,
    };
    fakeTickets.set(ticket.id, ticket);
    return jsonResponse({ ticket: fakeTicketJson(ticket), events: [] }, 201);
  }
  if (path === '/maintenance/tickets' && method === 'GET') {
    return jsonResponse({ tickets: [...fakeTickets.values()].map(fakeTicketJson), counts: {} });
  }
  const action = path.match(/^\/maintenance\/tickets\/(\d+)\/(start|hold|resume|resolve)$/);
  if (action) {
    const ticket = fakeTickets.get(Number(action[1]));
    if (!ticket) return jsonResponse({ error: 'Ticket not found' }, 404);
    if (action[2] === 'start' || action[2] === 'resume') {
      ticket.status = 'in_progress';
      ticket.started_at ||= now;
    }
    if (action[2] === 'hold') {
      ticket.status = 'on_hold';
      ticket.hold_reason = body.reason;
    }
    if (action[2] === 'resolve') {
      ticket.status = 'resolved';
      ticket.resolution = body.outcome;
      ticket.resolved_at = now;
    }
    return jsonResponse({ ticket: fakeTicketJson(ticket), events: [] });
  }
  return jsonResponse({ error: 'Not found' }, 404);
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const urlStr = String(url);
  if (urlStr.includes('/maintenance/')) return fakeMaintenanceApi(urlStr, options);
  if (urlStr.includes('/analytics/lantern-overview')) {
    return new Response(JSON.stringify(MOCK_MAP_OVERVIEW), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (urlStr.includes('/alerts/blackout-groups')) {
    return new Response(JSON.stringify({ groups: MOCK_BLACKOUT_GROUPS }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (urlStr.includes('/alerts/fault-history')) {
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (urlStr.includes('/alerts')) {
    return new Response(JSON.stringify({ data: MOCK_ALERTS }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (originalFetch) {
    return originalFetch(url, options);
  }
  return new Response(JSON.stringify({}), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

import {
  INCIDENT_STATUS,
  TECHNICAL_STATE,
  MAINTENANCE_STATUS,
  RESOLUTION_SOURCE,
} from '../src/features/incidents/incidentConstants.js';

import { TICKET_STATUS } from '../src/features/maintenance/maintenanceConstants.js';

import {
  listIncidents,
  getIncident,
  acknowledgeIncident,
  requestMaintenanceForIncident,
  verifyAndResolveIncident,
  forceResolveIncident,
} from '../src/api/incidents.js';

import {
  createMaintenanceTicket,
  startMaintenanceTicket,
  holdMaintenanceTicket,
  resumeMaintenanceTicket,
  resolveMaintenanceTicket,
} from '../src/api/maintenance.js';

test('IM11-001 & IM11-002: Incident and member domain structures from real API data', async () => {
  const res = await listIncidents();
  assert.ok(res.items.length >= 1, 'Should list active incidents');

  const inc = res.items[0];
  assert.ok(inc.incident_id, 'Incident must have incident_id');
  assert.ok(Object.values(INCIDENT_STATUS).includes(inc.incident_status), 'Valid incident_status');
  assert.ok(Object.values(TECHNICAL_STATE).includes(inc.technical_state), 'Valid technical_state');
  assert.ok(
    Object.values(MAINTENANCE_STATUS).includes(inc.maintenance_status),
    'Valid maintenance_status',
  );
});

test('IM11 active incidents require confirmation in the current Live Map snapshot', async () => {
  const res = await listIncidents();
  const staleAcknowledged = res.items.find((incident) => incident.incident_id === 'INC-AL-1999');
  assert.ok(staleAcknowledged, 'Historical alert remains available to the incident data layer');
  assert.equal(staleAcknowledged.incident_status, INCIDENT_STATUS.RESOLVED);
  assert.equal(staleAcknowledged.affected_current, 0);

  const liveIncident = res.items.find((incident) => incident.incident_id === 'INC-AL-1042');
  assert.equal(liveIncident.incident_status, INCIDENT_STATUS.ACKNOWLEDGED);
  assert.equal(liveIncident.affected_current, 1);
});

test('IM11-004 & IM11-005: Acknowledge incident changes status to ACKNOWLEDGED with audit', async () => {
  const updated = await acknowledgeIncident('INC-BO-BB_CIRCUIT_02', {
    note: 'Acknowledged by NOC Operator',
    actor: 'NOC Operator Razif',
  });
  assert.equal(updated.incident_status, INCIDENT_STATUS.ACKNOWLEDGED);
  assert.equal(updated.acknowledged_by, 'NOC Operator Razif');
  const ackEvent = updated.timeline.find((e) => e.event === 'Incident acknowledged');
  assert.ok(ackEvent, 'Timeline must record acknowledgement event');
});

test('IM11-006 & MO-001: Request maintenance creates and links ticket (M:N)', async () => {
  const result = await requestMaintenanceForIncident('INC-AL-1042', {
    priority: 'P1',
    note: 'Lantern failure needs physical inspection',
  });
  assert.ok(result.ticket_id, 'Ticket ID must be returned');
  assert.equal(
    result.ticket.incident_ref,
    'INC-AL-1042',
    'The ticket records the incident it came from',
  );
  assert.equal(result.incident.maintenance_required, true);
  assert.ok(result.incident.maintenance.ticket_ids.includes(result.ticket_id));
});

test('IM11-007, MO-005, MO-006, MO-007: Maintenance ticket Kanban lifecycle (TODO -> IN_PROGRESS -> ON_HOLD -> IN_PROGRESS)', async () => {
  const ticket = await createMaintenanceTicket({
    title: 'Test pole repair',
    priority: 'P1',
    parlimen: 'Batu',
    incident_ids: ['INC-TEST-001'],
  });
  assert.equal(ticket.status, TICKET_STATUS.TODO);

  const { ticket: started } = await startMaintenanceTicket(ticket.id, {
    note: 'Technician started inspection',
  });
  assert.equal(started.status, TICKET_STATUS.IN_PROGRESS);
  assert.ok(started.work_started_at);

  const { ticket: held } = await holdMaintenanceTicket(ticket.id, {
    reason: 'ACCESS_RESTRICTED',
    note: 'Security gate locked',
  });
  assert.equal(held.status, TICKET_STATUS.ON_HOLD);
  assert.equal(held.hold_reason, 'ACCESS_RESTRICTED');

  const { ticket: resumed } = await resumeMaintenanceTicket(ticket.id, { note: 'Gate opened' });
  assert.equal(resumed.status, TICKET_STATUS.IN_PROGRESS);
});

test('IM11-008, IM11-009, IM11-010 & MO-009: Maintenance ticket RESOLVED triggers Incident MONITORING, then verified to RESOLVED', async () => {
  // 1. Create and link ticket to INC-AL-1042
  const linkRes = await requestMaintenanceForIncident('INC-AL-1042', { priority: 'P1' });

  // 2. Resolve maintenance ticket
  const { ticket: resolvedTicket } = await resolveMaintenanceTicket(linkRes.ticket.id, {
    outcome: 'repaired',
    note: 'Replaced LED driver and tested light on.',
  });
  assert.equal(resolvedTicket.status, TICKET_STATUS.RESOLVED);

  // 3. Verify linked incident INC-AL-1042 has moved to MONITORING (not immediately RESOLVED)
  const inc = await getIncident('INC-AL-1042');
  assert.equal(
    inc.incident_status,
    INCIDENT_STATUS.MONITORING,
    'Incident must be in MONITORING after maintenance resolved',
  );
  assert.equal(inc.maintenance_status, MAINTENANCE_STATUS.RESOLVED);

  // 4. Complete verification passes -> Incident RESOLVED
  const verifiedInc = await verifyAndResolveIncident('INC-AL-1042', {
    resolution_source: RESOLUTION_SOURCE.MAINTENANCE,
    reason: 'Healthy telemetry verified for 30 minutes.',
  });
  assert.equal(verifiedInc.incident_status, INCIDENT_STATUS.RESOLVED);
  assert.equal(verifiedInc.technical_state, TECHNICAL_STATE.HEALTHY);
  assert.equal(verifiedInc.resolution_source, RESOLUTION_SOURCE.MAINTENANCE);
});

test('IM11-018: Privileged Force-Resolve sets OPERATOR_OVERRIDE with audit reason', async () => {
  const forceResolved = await forceResolveIncident('INC-BO-BB_CIRCUIT_02', {
    reason: 'Site cleared by supervisor override',
    actor: 'NOC Supervisor',
  });
  assert.equal(forceResolved.incident_status, INCIDENT_STATUS.RESOLVED);
  assert.equal(forceResolved.resolution_source, RESOLUTION_SOURCE.OPERATOR_OVERRIDE);
  assert.equal(forceResolved.resolution_note, 'Site cleared by supervisor override');
});

// Maintenance tickets are no longer built in the browser from alerts; the
// server opens them from the rule engine (pole events are R14, P1 there).
test('Pole Leaning (R15 / Structural) is categorized as CRITICAL in Incidents', async () => {
  const incRes = await listIncidents();
  const poleInc = incRes.items.find(
    (i) => i.primary_rule_id === 'R15' || i.fault_code === 'POLE_LEANING',
  );
  assert.ok(poleInc, 'Must have R15 Pole Leaning incident');
  assert.equal(poleInc.severity, 'CRITICAL', 'Pole leaning incident severity must be CRITICAL');
  assert.equal(poleInc.primary_rule_id, 'R15');
});

test('Parliament resolution: Never displays generic "Kuala Lumpur" and accurately maps group prefixes to 11 official parliaments', async () => {
  const { resolveParliament, isRealParliament, OFFICIAL_PARLIAMENTS } = await import(
    '../src/utils/parliamentResolver.js'
  );

  // Test individual group names from user's screenshot
  assert.equal(resolveParliament({ group_name: 'SG_DMR' }).parlimen_name, 'Segambut');
  assert.equal(resolveParliament({ group_name: 'SW_27A/ 2' }).parlimen_name, 'Setiawangsa');
  assert.equal(resolveParliament({ group_name: 'SG_JSH3' }).parlimen_name, 'Segambut');
  assert.equal(resolveParliament({ group_name: 'LBHAMPG' }).parlimen_name, 'Lembah Pantai');
  assert.equal(resolveParliament({ group_name: 'JSI' }).parlimen_name, 'Bukit Bintang');
  assert.equal(resolveParliament({ group_name: 'CH_PNDH' }).parlimen_name, 'Cheras');
  assert.equal(resolveParliament({ group_name: 'KB_33B/ 4' }).parlimen_name, 'Kepong');
  assert.equal(resolveParliament({ group_name: 'RND TEST GROUP' }).parlimen_name, 'Seputeh');

  // Verify all 11 official constituencies
  assert.equal(OFFICIAL_PARLIAMENTS.length, 11);
  assert.equal(isRealParliament('Kuala Lumpur'), false);
  assert.equal(isRealParliament('Federal Territory'), false);
  assert.equal(isRealParliament('Batu'), true);
  assert.equal(isRealParliament('Segambut'), true);

  // Check that all current incidents in the store have valid parliament names and NOT 'Kuala Lumpur'
  const incRes = await listIncidents();
  incRes.items.forEach((inc) => {
    assert.notEqual(
      inc.parlimen_name,
      'Kuala Lumpur',
      `Incident ${inc.incident_id} should not have parlimen_name 'Kuala Lumpur'`,
    );
    assert.notEqual(inc.parlimen_name, 'Federal Territory');
    assert.ok(
      isRealParliament(inc.parlimen_name),
      `Incident ${inc.incident_id} has invalid parliament '${inc.parlimen_name}'`,
    );
  });
});
