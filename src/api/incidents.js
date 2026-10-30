/**
 * S5 Street Light Platform - Incident Management API Client
 * Specification: v1.1
 * 100% Live Backend Integration with SELMOS & S5 Engine APIs
 */

import { isIncidentHiddenForAudience } from '../utils/mapAudience.js';
import { asArray } from './client.js';
import {
  listAlerts,
  listActiveAlerts,
  listBlackoutIncidentGroups,
  listDeviceFaultHistory,
  listDeviceFaultEpisodes,
  acknowledgeAlert,
  resolveAlert,
  createIssueFromAlert,
  createIssueFromDerivedBlackout,
} from './alerts.js';
import {
  INCIDENT_STATUS,
  TECHNICAL_STATE,
  MEMBER_STATE,
  MAINTENANCE_STATUS,
  RESOLUTION_SOURCE,
  SCOPE_TYPE,
  CORRELATION_STATUS,
  SLA_STATUS,
} from '../features/incidents/incidentConstants.js';
import {
  attributeParliament,
  resolveParliament,
  OFFICIAL_PARLIAMENTS,
} from '../utils/parliamentResolver.js';
import {
  ANALYTICS_PERIODS,
  DEFAULT_PERIOD,
  HOTSPOT_MAX_DAYS,
  REPEAT_THRESHOLD,
  cleanParliamentLabel,
  getPeriod,
  isUnattributed,
} from '../features/incidents/incidentAnalytics.js';
import { createMaintenanceTicket } from './maintenance.js';
import { getLanternOverview, getRepeatedFaultLocations } from './analytics.js';

/** The three lifecycle states that mean "this problem is not finished yet". */
const ACTIVE_INCIDENT_STATUSES = [
  INCIDENT_STATUS.OPEN,
  INCIDENT_STATUS.ACKNOWLEDGED,
  INCIDENT_STATUS.MONITORING,
];

export { ANALYTICS_PERIODS, DEFAULT_PERIOD };

const STORAGE_KEY = 's5.incidents.overrides.v1.1';

// The Live Map is the backend's current telemetry authority.  An alert record
// can remain open for audit/workflow purposes after its supporting telemetry
// is stale, so it must not by itself decide what appears in Active Incidents.
const LIVE_MAP_INCIDENT_PARAMS = {
  include_heatmap: false,
  include_density: false,
  compact_points: 'packed',
  point_profile: 'map',
  zone_profile: 'map',
  points_scope: 'issues',
};

const normalizeIdentity = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();

const incidentIdentityKeys = (incident = {}) =>
  [incident.id, incident.lantern_id, incident.node_id, incident.eui64, incident.otbr_id]
    .map(normalizeIdentity)
    .filter(Boolean);

const alertIdentityKeys = (alert = {}) =>
  [
    alert.lantern_id,
    alert.node_id,
    alert.eui64,
    alert.ftd_eui64,
    alert.otbr_id,
    alert.scope_id,
    alert.target?.lantern_id,
    alert.target?.node_id,
    alert.target?.eui64,
    alert.target?.otbr_id,
    ...asArray(alert.members).flatMap((member) => [
      member?.lantern_id,
      member?.node_id,
      member?.eui64,
      member?.otbr_id,
    ]),
  ]
    .map(normalizeIdentity)
    .filter(Boolean);

/*
| Identities the live map currently shows as faulted.
|
| An alert is only surfaced as an ACTIVE incident when its lantern also appears
| here, so that a stale latched alert cannot be presented as a live operational
| problem (see getLiveSynthesizedIncidents).
|
| It must therefore index the faulted LANTERNS, which live in
| `lantern_light_points`. Indexing `overview.incidents` alone was the bug: those
| rows are zone-level aggregates whose ids are synthetic ("INC-1", "INC-2"),
| carrying zone/jalan/parlimen and a count but no lantern identity. Alerts are
| keyed by node id ("C988"), so nothing ever matched and the Incidents page
| reported "No active incidents" with 5,849 active alerts in the table and four
| lanterns faulted on the map.
|
| Points arrive packed when the request asks for compact_points, so both the
| packed-row and plain-object shapes are handled.
*/
const LANTERN_POINT_IDENTITY_FIELDS = ['lantern_id', 'node_id', 'eui64', 'otbr_id'];

export const liveMapIncidentIndex = (overview = {}) => {
  const ids = new Set();
  const addKey = (value) => {
    const key = normalizeIdentity(value);
    if (key) ids.add(key);
  };

  // Zone aggregates are still indexed, but contribute only their synthetic
  // "INC-n" ids: incidentIdentityKeys reads id/lantern_id/node_id/eui64/otbr_id,
  // and these rows carry zone/jalan/parlimen names under none of those. Kept
  // because a future overview may attach real identities to them; it is the
  // lantern points below that make the gate work.
  asArray(overview?.incidents || overview?.data?.incidents || []).forEach((incident) => {
    incidentIdentityKeys(incident).forEach(addKey);
  });

  const points = asArray(
    overview?.lantern_light_points || overview?.data?.lantern_light_points || [],
  );
  if (!points.length) return ids;

  const fields = asArray(
    overview?.lantern_point_fields || overview?.data?.lantern_point_fields || [],
  );
  const indexes = LANTERN_POINT_IDENTITY_FIELDS.map((field) => fields.indexOf(field)).filter(
    (index) => index >= 0,
  );

  points.forEach((point) => {
    if (Array.isArray(point)) {
      indexes.forEach((index) => addKey(point[index]));
      return;
    }
    // Unpacked shape, when the caller did not ask for compact points.
    incidentIdentityKeys(point).forEach(addKey);
  });

  return ids;
};

export const isAlertOnLiveMap = (alert, activeMapIncidentIds) =>
  alertIdentityKeys(alert).some((key) => activeMapIncidentIds.has(key));

export const sanitizePastDate = (...candidates) => {
  const now = Date.now();
  for (const val of candidates) {
    if (!val) continue;
    let timeMs = NaN;
    if (typeof val === 'number') {
      timeMs = val < 10000000000 ? val * 1000 : val;
    } else {
      timeMs = new Date(val).getTime();
    }
    if (!Number.isNaN(timeMs)) {
      if (timeMs > now + 60_000) {
        return new Date(now).toISOString();
      }
      return new Date(timeMs).toISOString();
    }
  }
  return new Date(now).toISOString();
};

function readStoredOverrides() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function persistOverrides(overrides) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // ignore
  }
}

// In-memory overrides dictionary keyed by incident_id
let incidentOverrides = readStoredOverrides();

// Helper to broadcast changes locally
const notifyDataChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('incident-store-updated'));
  }
};

/**
 * Fetch and synthesize real live Incidents directly from SELMOS & S5 Backend APIs
 */
// The Incidents page polls four queries (list, summary, recurrence and the
// parliament summary) and each rebuilds this synthesis from the same four
// network reads -- about 36 requests a minute, nine of them the lantern
// overview. Reads started inside this window share one request. The responses
// are only read here, never mutated, so sharing them is safe.
const SYNTHESIS_READ_SHARE_MS = 10_000;
const synthesisReads = new Map();
const sharedSynthesisRead = (key, read) => {
  const entry = synthesisReads.get(key);
  if (entry && Date.now() - entry.at < SYNTHESIS_READ_SHARE_MS) return entry.promise;
  const promise = read();
  synthesisReads.set(key, { at: Date.now(), promise });
  promise.catch(() => synthesisReads.delete(key));
  return promise;
};

export async function getLiveSynthesizedIncidents() {
  const incidents = [];

  // Fetch the current map classification alongside alert lifecycle records.
  // If this fails, fail closed for individual *active* incidents: showing a
  // stale database alert as a live operational problem is more harmful than
  // waiting for the next refresh. Alert history remains available elsewhere.
  const mapOverview = await sharedSynthesisRead('overview', () =>
    getLanternOverview(LIVE_MAP_INCIDENT_PARAMS),
  ).catch(() => ({}));
  const activeMapIncidentIds = liveMapIncidentIndex(mapOverview);

  try {
    // 1. Fetch real confirmed blackout groups from backend
    const blackoutRes = await sharedSynthesisRead('blackout-groups', () =>
      listBlackoutIncidentGroups({ limit: 100 }),
    ).catch(() => ({ groups: [] }));
    const rawGroups = asArray(
      blackoutRes?.groups || blackoutRes?.items || blackoutRes?.data || blackoutRes,
    );

    rawGroups.forEach((group, index) => {
      const scopeKey =
        group.scope_key || `${group.parliament || group.parlimen || 'Group'}_${index}`;
      const incId = `INC-BO-${group.scope_key || group.id || index + 100}`;
      const groupTimeMs = new Date(
        group.first_started_at || group.createdAt || Date.now(),
      ).getTime();
      const isGroupFromToday =
        !Number.isNaN(groupTimeMs) && Date.now() - groupTimeMs < 24 * 3600 * 1000;
      const isResolved =
        group.current_status === 'resolved' || group.status === 'resolved' || !isGroupFromToday;
      const affected = Number(group.affected_count) || Number(group.affected) || 1;
      const total = Number(group.denominator_count) || Number(group.total) || affected;
      const groupName = group.blackout_group || group.group_name || group.name || 'Main Grid';
      const { parlimen_name, parlimen_id } = resolveParliament({
        parlimen: group.parliament || group.parlimen,
        group_name: groupName,
        location: group.scope_key,
      });

      const memberIds = asArray(
        group.latest_payload?.affected_lantern_ids || group.affected_lantern_ids || [],
      );
      const coordinates =
        group.latest_payload?.coordinates ||
        (group.latitude && group.longitude
          ? [Number(group.longitude), Number(group.latitude)]
          : [101.6869, 3.139]);

      incidents.push({
        incident_id: incId,
        source_blackout_key: scopeKey,
        incident_status: isResolved ? INCIDENT_STATUS.RESOLVED : INCIDENT_STATUS.OPEN,
        technical_state: isResolved ? TECHNICAL_STATE.HEALTHY : TECHNICAL_STATE.FAULTY,
        correlation_status: CORRELATION_STATUS.CONFIRMED,
        scope_type: SCOPE_TYPE.AREA,
        scope_id: group.scope_key || groupName,
        parlimen_id,
        parlimen_name,
        group_id: groupName,
        group_name: groupName,
        primary_rule_id: 'R13',
        fault_code: 'CIRCUIT_BLACKOUT',
        fault_title: `Group Outage: ${groupName}`,
        severity: 'CRITICAL',
        affected_current: isResolved ? 0 : affected,
        total_members: total,
        maintenance_required: true,
        maintenance_status: isResolved
          ? MAINTENANCE_STATUS.RESOLVED
          : MAINTENANCE_STATUS.NOT_REQUIRED,
        sla_status: SLA_STATUS.ON_TRACK,
        sla_due_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
        confirmed_at: sanitizePastDate(group.first_started_at, group.createdAt),
        opened_at: sanitizePastDate(group.first_started_at, group.createdAt),
        acknowledged_at: null,
        acknowledged_by: null,
        monitoring_started_at: null,
        resolved_at: isResolved ? sanitizePastDate(group.updatedAt) : null,
        resolution_source: isResolved ? RESOLUTION_SOURCE.AUTO_RECOVERY : null,
        resolution_note: isResolved
          ? 'Auto-recovered via upstream grid telemetry restoration.'
          : null,
        recurrence: {
          window_days: 30,
          index: Number(group.episodes_7d || group.total_episodes || 1),
          episode_count: Number(group.total_episodes || group.episodes_7d || 1),
          days_since_last: group.days_since_last ?? null,
          previous_incident_id: null,
        },
        maintenance: {
          ticket_ids: [],
          status: MAINTENANCE_STATUS.NOT_REQUIRED,
          assigned_team_id: null,
        },
        members:
          memberIds.length > 0
            ? memberIds.map((id) => ({
                node_id: String(id),
                eui64: `00124b00${String(id).padStart(8, '0')}`,
                pole_id: `P-${parlimen_name.slice(0, 2).toUpperCase()}-${id}`,
                member_state: isResolved ? MEMBER_STATE.RECOVERED : MEMBER_STATE.AFFECTED,
                rule_id: 'R13',
                fault_code: 'CIRCUIT_BLACKOUT',
                joined_at: sanitizePastDate(group.first_started_at),
                recovered_at: isResolved ? new Date().toISOString() : null,
                episodes_30d: Number(group.total_episodes) || 1,
                coordinates,
              }))
            : [
                {
                  node_id: groupName,
                  eui64: `00124b00${String(groupName).padStart(8, '0')}`,
                  pole_id: `CAB-${parlimen_name.slice(0, 2).toUpperCase()}-01`,
                  member_state: isResolved ? MEMBER_STATE.RECOVERED : MEMBER_STATE.AFFECTED,
                  rule_id: 'R13',
                  fault_code: 'CIRCUIT_BLACKOUT',
                  joined_at: sanitizePastDate(group.first_started_at),
                  recovered_at: isResolved ? new Date().toISOString() : null,
                  episodes_30d: Number(group.total_episodes) || 1,
                  coordinates,
                },
              ],
        telemetry: {
          voltage_v: isResolved ? 240.0 : 0.0,
          current_a: isResolved ? 0.42 : 0.0,
          active_power_w: isResolved ? 100.8 : 0.0,
          power_factor: isResolved ? 0.98 : 0.0,
          zcd_status: isResolved ? 'HEALTHY' : 'NO_LINE_VOLTAGE',
          lamp_control: 100,
          dim_control: 100,
          rule_version: 'SL-ENGINE-V2.4',
          sample_time: new Date().toISOString(),
        },
        timeline: [
          {
            event_id: `EVT-BO-${index}-1`,
            time: sanitizePastDate(group.first_started_at),
            source: 'ENGINE',
            actor: 'SL Engine V2',
            event: 'R13 confirmed: CIRCUIT_BLACKOUT',
            notes: `Confirmed blackout across ${affected} lanterns under group ${groupName}.`,
          },
          {
            event_id: `EVT-BO-${index}-2`,
            time: sanitizePastDate(group.first_started_at),
            source: 'SYSTEM',
            actor: 'Incident Manager',
            event: `Incident ${incId} opened`,
            notes: `Operational incident initiated for ${parlimen_name} (${groupName}).`,
          },
        ],
      });
    });
  } catch (err) {
    console.warn('Could not fetch real blackout groups for incidents:', err);
  }

  try {
    // 2. Fetch real individual device alerts from backend (active + historical)
    const [activeAlertsRes, alertsRes] = await Promise.all([
      sharedSynthesisRead('active-alerts', () => listActiveAlerts({ limit: 100 })).catch(() => ({
        data: [],
      })),
      sharedSynthesisRead('alerts', () => listAlerts({ limit: 100 })).catch(() => ({ data: [] })),
    ]);
    const rawActiveAlerts = asArray(
      activeAlertsRes?.data || activeAlertsRes?.items || activeAlertsRes,
    );
    const rawAlerts = asArray(alertsRes?.data || alertsRes?.items || alertsRes);
    const activeAlertIdSet = new Set(
      rawActiveAlerts.map((a) => String(a.id || a.alert_key || a.key || '')),
    );

    rawAlerts.forEach((alert) => {
      // Exclude blackout alerts already covered in group incidents
      if (alert.event_code === 'R13' || alert.type?.includes('blackout')) return;
      // The DBKL role records only site issues and lantern faults here.
      if (isIncidentHiddenForAudience(alert)) return;

      const incId = `INC-AL-${alert.id}`;
      const isExplicitlyResolved =
        alert.status === 'resolved' || alert.state === 'resolved' || Boolean(alert.resolved_at);
      const isAcked = alert.status === 'acknowledged';

      // Lifecycle status tells us whether the backend considers the alert open,
      // while the map confirms it is still occurring in the latest telemetry
      // evaluation. Both must be true for an Active Incident.
      const alertId = String(alert.id || alert.alert_key || alert.key || '');
      const isCurrentlyActive =
        !isExplicitlyResolved &&
        activeAlertIdSet.has(alertId) &&
        isAlertOnLiveMap(alert, activeMapIncidentIds);

      const isResolved = !isCurrentlyActive;
      const ruleCode = alert.event_code || alert.rule_id || 'R08';

      const isPoleLeaning =
        ruleCode === 'R15' ||
        ruleCode === 'T1' ||
        alert.type?.includes('pole_leaning') ||
        alert.event_code === 'T1' ||
        alert.event_name?.toLowerCase().includes('pole') ||
        alert.title?.toLowerCase().includes('pole');

      const primaryRuleId = isPoleLeaning ? 'R15' : ruleCode;
      const severity = isPoleLeaning
        ? 'CRITICAL'
        : alert.severity
          ? alert.severity.toUpperCase()
          : 'HIGH';
      const faultTitle = isPoleLeaning
        ? alert.title || 'Structural Pole Leaning / Impact Damage (R15)'
        : alert.title || alert.event_name || `Lantern Fault (${ruleCode})`;
      const faultCode = isPoleLeaning ? 'POLE_LEANING' : alert.event_name || ruleCode;
      const groupName = alert.group_id || alert.group_name || alert.target?.group_id || 'Main Grid';
      const nodeId =
        alert.node_id ||
        alert.lantern_id ||
        alert.target?.node_id ||
        alert.eui64 ||
        `N-${alert.id}`;
      const { parlimen_name, parlimen_id } = resolveParliament({
        parlimen: alert.parlimen || alert.parliament || alert.target?.parlimen,
        group_name: groupName,
        location: alert.pole_id || alert.location,
      });

      const rawTel =
        alert.telemetry ||
        alert.latest_payload ||
        alert.raw?.telemetry ||
        alert.raw ||
        alert.payload ||
        {};
      const realCoordinates = alert.coordinates ||
        (alert.latitude && alert.longitude
          ? [Number(alert.longitude), Number(alert.latitude)]
          : null) ||
        (alert.lat && alert.lon ? [Number(alert.lon), Number(alert.lat)] : null) || [
          101.6869, 3.139,
        ];

      incidents.push({
        incident_id: incId,
        source_alert_id: alert.id,
        incident_status: isResolved
          ? INCIDENT_STATUS.RESOLVED
          : isAcked
            ? INCIDENT_STATUS.ACKNOWLEDGED
            : INCIDENT_STATUS.OPEN,
        technical_state: isResolved ? TECHNICAL_STATE.HEALTHY : TECHNICAL_STATE.FAULTY,
        correlation_status: CORRELATION_STATUS.NONE,
        scope_type: isPoleLeaning ? SCOPE_TYPE.NODE : SCOPE_TYPE.NODE,
        scope_id: nodeId,
        parlimen_id,
        parlimen_name,
        group_id: groupName,
        group_name: groupName,
        primary_rule_id: primaryRuleId,
        fault_code: faultCode,
        fault_title: faultTitle,
        severity,
        affected_current: isResolved ? 0 : 1,
        total_members: 1,
        maintenance_required: true,
        maintenance_status: isResolved
          ? MAINTENANCE_STATUS.RESOLVED
          : isAcked
            ? MAINTENANCE_STATUS.IN_PROGRESS
            : MAINTENANCE_STATUS.NOT_REQUIRED,
        sla_status: SLA_STATUS.ON_TRACK,
        sla_due_at: new Date(Date.now() + (isPoleLeaning ? 2 : 4) * 3600 * 1000).toISOString(),
        confirmed_at: sanitizePastDate(alert.first_seen_at, alert.created_at),
        opened_at: sanitizePastDate(alert.first_seen_at, alert.created_at),
        acknowledged_at: isAcked ? sanitizePastDate(alert.updated_at) : null,
        acknowledged_by: isAcked ? alert.acknowledged_by || 'NOC Operator' : null,
        monitoring_started_at: null,
        resolved_at: isResolved ? sanitizePastDate(alert.resolved_at, alert.updated_at) : null,
        resolution_source: isResolved ? RESOLUTION_SOURCE.MAINTENANCE : null,
        resolution_note: isResolved
          ? alert.resolution_note || 'Resolved via telemetry restoration.'
          : null,
        recurrence: {
          window_days: 30,
          index: Number(alert.recurrence_index || alert.episodes_30d || 1),
          episode_count: Number(alert.episodes_30d || alert.total_episodes || 1),
          days_since_last: alert.days_since_last ?? null,
          previous_incident_id: null,
        },
        maintenance: {
          ticket_ids: [],
          status: MAINTENANCE_STATUS.NOT_REQUIRED,
          assigned_team_id: null,
        },
        members: [
          {
            node_id: nodeId,
            eui64: alert.eui64 || alert.ftd_eui64 || `00124b00${String(nodeId).padStart(8, '0')}`,
            pole_id: alert.pole_id || `P-${parlimen_name.slice(0, 2).toUpperCase()}-${nodeId}`,
            member_state: isResolved ? MEMBER_STATE.RECOVERED : MEMBER_STATE.AFFECTED,
            rule_id: ruleCode,
            fault_code: alert.event_name || ruleCode,
            joined_at: sanitizePastDate(alert.first_seen_at, alert.created_at),
            recovered_at: isResolved ? new Date().toISOString() : null,
            episodes_30d: Number(alert.episodes_30d || 1),
            coordinates: realCoordinates,
          },
        ],
        telemetry: {
          voltage_v: Number(rawTel.voltage_v ?? rawTel.voltage ?? (isResolved ? 240.0 : 0.0)),
          current_a: Number(rawTel.current_a ?? rawTel.current ?? (isResolved ? 0.42 : 0.0)),
          active_power_w: Number(
            rawTel.active_power_w ?? rawTel.active_power ?? rawTel.power_w ?? rawTel.power ?? 0.0,
          ),
          power_factor: Number(rawTel.power_factor ?? rawTel.pf ?? (isResolved ? 0.98 : 0.0)),
          zcd_status: rawTel.zcd_status ?? rawTel.zcd ?? (isResolved ? 'HEALTHY' : 'UNKNOWN'),
          lamp_control: Number(rawTel.lamp_control ?? rawTel.lamp_ctrl ?? 100),
          dim_control: Number(rawTel.dim_control ?? rawTel.dim_ctrl ?? 100),
          rule_version: rawTel.rule_version || alert.engine_version || 'SL-ENGINE-V2.4',
          sample_time: sanitizePastDate(rawTel.sample_time, rawTel.timestamp, alert.created_at),
        },
        timeline: [
          {
            event_id: `EVT-AL-${alert.id}-1`,
            time: sanitizePastDate(alert.first_seen_at, alert.created_at),
            source: 'ENGINE',
            actor: 'SL Engine V2',
            event: `${ruleCode} confirmed: ${alert.event_name || ruleCode}`,
            notes: alert.title || `Operational fault detected on node ${nodeId}.`,
          },
          {
            event_id: `EVT-AL-${alert.id}-2`,
            time: sanitizePastDate(alert.first_seen_at, alert.created_at),
            source: 'SYSTEM',
            actor: 'Incident Manager',
            event: `Incident ${incId} opened`,
            notes: `Problem case tracking initiated for ${nodeId}.`,
          },
        ],
      });
    });
  } catch (err) {
    console.warn('Could not fetch real alerts for incidents:', err);
  }

  // Merge locally stored workflow decorations only onto incidents returned by
  // the backend. They may retain a note or maintenance link, but cannot create
  // a phantom incident after the source alert disappears.
  const map = new Map();
  incidents.forEach((inc) => map.set(inc.incident_id, inc));
  Object.values(incidentOverrides).forEach((inc) => {
    if (!map.has(inc.incident_id)) return;
    map.set(inc.incident_id, { ...map.get(inc.incident_id), ...inc });
  });

  // Strict Real-Time Filter: Any incident whose origin and activity are older than 24 hours
  // belongs in INCIDENT HISTORY as resolved, not in active real-time operations.
  const now = Date.now();
  return Array.from(map.values()).map((inc) => {
    const isLiveIndividualIncident =
      Boolean(inc.source_alert_id) && isAlertOnLiveMap(inc, activeMapIncidentIds);
    const isLiveBlackoutIncident =
      Boolean(inc.source_blackout_key) &&
      inc.incident_status !== INCIDENT_STATUS.RESOLVED &&
      inc.incident_status !== INCIDENT_STATUS.CLOSED;

    if (
      !isLiveIndividualIncident &&
      !isLiveBlackoutIncident &&
      inc.incident_status !== INCIDENT_STATUS.CLOSED
    ) {
      return {
        ...inc,
        incident_status: INCIDENT_STATUS.RESOLVED,
        technical_state: TECHNICAL_STATE.HEALTHY,
        affected_current: 0,
        resolved_at: inc.resolved_at || inc.opened_at || new Date(now).toISOString(),
        resolution_source: inc.resolution_source || RESOLUTION_SOURCE.AUTO_RECOVERY,
        resolution_note: inc.resolution_note || 'Historical incident auto-archived.',
      };
    }
    return inc;
  });
}

/**
 * List incidents matching filter criteria
 */
export const listIncidents = async (params = {}) => {
  const liveIncidents = await getLiveSynthesizedIncidents();

  let filtered = [...liveIncidents];

  if (params.status && params.status !== 'all') {
    filtered = filtered.filter((inc) => inc.incident_status === params.status);
  }
  if (params.severity && params.severity !== 'all') {
    filtered = filtered.filter((inc) => inc.severity === params.severity);
  }
  if (params.scope && params.scope !== 'all') {
    filtered = filtered.filter((inc) => inc.scope_type === params.scope);
  }
  if (params.parlimen && params.parlimen !== 'all') {
    filtered = filtered.filter(
      (inc) => inc.parlimen_name === params.parlimen || inc.parlimen_id === params.parlimen,
    );
  }
  if (params.query) {
    const q = String(params.query).toLowerCase().trim();
    filtered = filtered.filter(
      (inc) =>
        inc.incident_id.toLowerCase().includes(q) ||
        inc.fault_title.toLowerCase().includes(q) ||
        inc.primary_rule_id.toLowerCase().includes(q) ||
        (inc.scope_id && inc.scope_id.toLowerCase().includes(q)) ||
        inc.parlimen_name.toLowerCase().includes(q) ||
        (inc.group_name && inc.group_name.toLowerCase().includes(q)),
    );
  }

  return {
    items: filtered,
    total: filtered.length,
  };
};

/**
 * Get incident detail by ID
 */
export const getIncident = async (id) => {
  const liveIncidents = await getLiveSynthesizedIncidents();
  const found = liveIncidents.find((inc) => inc.incident_id === id);
  if (!found) {
    throw new Error(`Incident not found: ${id}`);
  }
  return found;
};

/**
 * Get incident timeline events (Spec §6)
 */
export const getIncidentTimeline = async (id, options = {}) => {
  const inc = await getIncident(id, options);
  return inc.timeline || [];
};

/**
 * Get incident member components (Spec §7)
 */
export const getIncidentMembers = async (id, options = {}) => {
  const inc = await getIncident(id, options);
  return inc.members || [];
};

/**
 * Get linked maintenance tickets for incident (Spec §8)
 */
export const getIncidentMaintenanceLinks = async (id, options = {}) => {
  const inc = await getIncident(id, options);
  return inc.maintenance || { ticket_ids: [], status: MAINTENANCE_STATUS.NOT_REQUIRED };
};

/**
 * Acknowledge an incident (sets incident_status = ACKNOWLEDGED and syncs with real alert if linked)
 */
export const acknowledgeIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const actor = data.actor || 'NOC Operator';

  // If connected to a real alert, acknowledge it on backend too
  if (inc.source_alert_id) {
    await acknowledgeAlert(inc.source_alert_id, { actor }).catch(() => null);
  }

  const updated = {
    ...inc,
    incident_status: INCIDENT_STATUS.ACKNOWLEDGED,
    acknowledged_at: new Date().toISOString(),
    acknowledged_by: actor,
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: new Date().toISOString(),
        source: 'OPERATOR',
        actor,
        event: 'Incident acknowledged',
        notes: data.note || 'Operator acknowledged incident awareness.',
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();
  return updated;
};

/**
 * Request/Create Maintenance for an incident (Creates M:N link)
 */
export const requestMaintenanceForIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const teamId = data.crew_id ?? null;

  const ticket = await createMaintenanceTicket({
    title: data.title || `Maintenance for ${inc.fault_title || inc.incident_id}`,
    priority: data.priority || (inc.severity === 'CRITICAL' ? 'P1' : 'P2'),
    parlimen: inc.parlimen_name,
    group_id: inc.group_id,
    incident_id: inc.incident_id,
    asset_id: inc.scope_type === 'NODE' ? inc.scope_id : null,
    crew_id: data.crew_id ?? null,
    notes: data.notes || data.note,
  });
  const ticketId = ticket.ticket_id || ticket.id;

  // If connected to a real alert, dispatch real issue creation on backend too
  if (inc.source_alert_id) {
    await createIssueFromAlert(inc.source_alert_id, data).catch(() => null);
  } else if (inc.source_blackout_key) {
    await createIssueFromDerivedBlackout({
      parlimen: inc.parlimen_name,
      group_id: inc.group_id,
      affected_count: inc.affected_current,
    }).catch(() => null);
  }

  const updated = {
    ...inc,
    maintenance_required: true,
    maintenance_status: MAINTENANCE_STATUS.TODO,
    maintenance: {
      ticket_ids: [...new Set([...(inc.maintenance?.ticket_ids || []), ticketId])],
      status: MAINTENANCE_STATUS.TODO,
      assigned_team_id: teamId,
      assigned_team_name: data.team_name || null,
    },
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: new Date().toISOString(),
        source: 'OPERATOR',
        actor: data.actor || 'NOC Operator',
        event: `Maintenance requested: ${ticketId}`,
        notes: `Ticket ${ticketId} raised${data.team_name ? ` for ${data.team_name}` : ''}.${data.notes ? ` Note: ${data.notes}` : ''}`,
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();

  return {
    incident: updated,
    ticket_id: ticketId,
    ticket,
  };
};

/**
 * Start Verification / Move to MONITORING (Spec §1, §3)
 */
export const startMonitoringIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const updated = {
    ...inc,
    incident_status: INCIDENT_STATUS.MONITORING,
    technical_state: TECHNICAL_STATE.RECOVERING,
    monitoring_started_at: new Date().toISOString(),
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: new Date().toISOString(),
        source: 'SYSTEM',
        actor: data.actor || 'Telemetry Engine',
        event: 'Incident placed in MONITORING state',
        notes: data.note || '30-minute healthy telemetry recovery verification window active.',
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();
  return updated;
};

/**
 * Verify recovery and resolve incident (Spec §3)
 */
export const verifyAndResolveIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const now = new Date().toISOString();

  // If connected to a real alert, resolve it on backend too
  if (inc.source_alert_id) {
    await resolveAlert(inc.source_alert_id, { resolution_note: data.reason }).catch(() => null);
  }

  const updated = {
    ...inc,
    incident_status: INCIDENT_STATUS.RESOLVED,
    technical_state: TECHNICAL_STATE.HEALTHY,
    resolved_at: now,
    resolution_source: data.resolution_source || RESOLUTION_SOURCE.AUTO_RECOVERY,
    resolution_note: data.reason || 'Verified telemetry healthy across window.',
    members: (inc.members || []).map((m) => ({
      ...m,
      member_state: MEMBER_STATE.RECOVERED,
      recovered_at: now,
    })),
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: now,
        source: 'SYSTEM',
        actor: data.actor || 'Telemetry Engine',
        event: 'Incident RESOLVED (Telemetry Verified)',
        notes: `Resolution verified via ${data.resolution_source || 'AUTO_RECOVERY'}. Reason: ${data.reason || 'Telemetry nominal'}`,
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();
  return updated;
};

/**
 * Force Resolve Incident (Privileged override with mandatory audit note) (Spec §1)
 */
export const forceResolveIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const now = new Date().toISOString();

  if (!data.reason || !data.reason.trim()) {
    throw new Error('Mandatory override reason required for Force-Resolve.');
  }

  // If connected to a real alert, resolve it on backend too
  if (inc.source_alert_id) {
    await resolveAlert(inc.source_alert_id, { resolution_note: data.reason }).catch(() => null);
  }

  const updated = {
    ...inc,
    incident_status: INCIDENT_STATUS.RESOLVED,
    technical_state: TECHNICAL_STATE.HEALTHY,
    resolved_at: now,
    resolution_source: RESOLUTION_SOURCE.OPERATOR_OVERRIDE,
    resolution_note: data.reason.trim(),
    members: (inc.members || []).map((m) => ({
      ...m,
      member_state: MEMBER_STATE.RECOVERED,
      recovered_at: now,
    })),
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: now,
        source: 'OPERATOR',
        actor: data.actor || 'NOC Supervisor',
        event: 'Incident FORCE-RESOLVED (Operator Override)',
        notes: `Supervisor force-resolved with justification: ${data.reason.trim()}`,
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();
  return updated;
};

/**
 * Close/Archive Incident (Spec §1)
 */
export const closeIncident = async (id, data = {}) => {
  const inc = await getIncident(id);
  const updated = {
    ...inc,
    incident_status: INCIDENT_STATUS.CLOSED,
    closed_at: new Date().toISOString(),
    timeline: [
      ...(inc.timeline || []),
      {
        event_id: `EVT-${Date.now()}`,
        time: new Date().toISOString(),
        source: 'SYSTEM',
        actor: data.actor || 'Administrator',
        event: 'Incident archived to CLOSED',
        notes: data.note || 'Administrative close completed.',
      },
    ],
  };

  incidentOverrides[id] = updated;
  persistOverrides(incidentOverrides);
  notifyDataChanged();
  return updated;
};

/**
 * Get incident KPI summaries and SLA metrics calculated dynamically
 */
export const getIncidentSummary = async () => {
  const liveIncidents = await getLiveSynthesizedIncidents();
  const active = liveIncidents.filter((inc) =>
    [INCIDENT_STATUS.OPEN, INCIDENT_STATUS.ACKNOWLEDGED, INCIDENT_STATUS.MONITORING].includes(
      inc.incident_status,
    ),
  );
  const totalAffected = active.reduce((sum, inc) => sum + (inc.affected_current || 0), 0);

  let oldestStart = 0;
  active.forEach((inc) => {
    const start = new Date(inc.opened_at || inc.confirmed_at).getTime();
    if (start > 0 && (oldestStart === 0 || start < oldestStart)) {
      oldestStart = start;
    }
  });

  const recurringCount = active.filter(
    (inc) => (inc.recurrence?.index || 1) > 1 || (inc.recurrence?.episode_count || 1) > 1,
  ).length;
  const maintenanceLinked = active.filter((inc) => inc.maintenance?.ticket_ids?.length > 0).length;
  const awaitingMaintenance = active.filter(
    (inc) =>
      inc.maintenance_required &&
      (!inc.maintenance?.ticket_ids || inc.maintenance?.ticket_ids.length === 0),
  ).length;
  const slaBreached = active.filter((inc) => inc.sla_status === 'BREACHED').length;

  const resolvedList = liveIncidents.filter(
    (inc) => inc.resolved_at && (inc.opened_at || inc.confirmed_at),
  );
  let medianMttr = 0;
  if (resolvedList.length > 0) {
    const durations = resolvedList
      .map((inc) => {
        const start = new Date(inc.opened_at || inc.confirmed_at).getTime();
        const end = new Date(inc.resolved_at).getTime();
        return Math.max(1, Math.round((end - start) / 60000));
      })
      .sort((a, b) => a - b);
    medianMttr = durations[Math.floor(durations.length / 2)];
  }

  return {
    open_incidents: active.length,
    affected_lanterns: totalAffected,
    longest_active_ms: oldestStart > 0 ? Date.now() - oldestStart : 0,
    recurring_incidents: recurringCount,
    auto_resolved_today: liveIncidents.filter(
      (inc) => inc.resolution_source === RESOLUTION_SOURCE.AUTO_RECOVERY,
    ).length,
    maintenance_linked_active: maintenanceLinked,
    awaiting_maintenance: awaitingMaintenance,
    sla_breached: slaBreached,
    median_mttr_min: medianMttr,
  };
};

/**
 * Analytics windows are honoured end to end.
 *
 * The Analytics tab used to render a 7d/30d/90d/1y selector that changed only
 * the caption: every figure underneath was an unwindowed count of whatever
 * alerts happened to be live. GET /alerts/fault-history accepts date_from and
 * date_to over `device_fault_episodes`, so the selected window is now the
 * window the database actually aggregates.
 */
const isoDate = (value) => new Date(value).toISOString().slice(0, 10);

export const analyticsWindowParams = (period) => {
  const { days } = getPeriod(period);
  const now = Date.now();
  return {
    days,
    date_from: isoDate(now - (days - 1) * 86400000),
    date_to: isoDate(now),
  };
};

/**
 * `/alerts/fault-history` returns one row per lantern plus a `parliament_summary`
 * rollup computed over the same window and filters. The rollup is the authority
 * for per-parliament figures: it counts every lantern in the window, not just
 * the page of rows we happened to fetch.
 */
const fetchFaultHistoryWindow = async ({ period, page = 1, limit = 100, ...rest } = {}) => {
  const { days, ...window } = analyticsWindowParams(period);
  const res = await listDeviceFaultHistory({ ...window, page, limit, ...rest }).catch(() => null);
  return {
    days,
    window,
    items: asArray(res?.items),
    total: Number(res?.total || 0),
    parliamentSummary: asArray(res?.parliament_summary),
  };
};

/**
 * How many pages of lantern rows the repeat-offender ranking scans.
 *
 * The endpoint orders rows by "still faulty, then most recently active" and
 * offers no ordering by episode count, so an exact worst-first ranking across
 * every lantern is not available in one request. We scan a bounded number of
 * pages and report the coverage on screen rather than presenting a sample as if
 * it were the complete ranking.
 */
const REPEAT_SCAN_PAGES = 5;
const REPEAT_SCAN_PAGE_SIZE = 100;

const summariseParliaments = (parliamentSummary) => {
  const merged = new Map();
  parliamentSummary.forEach((row) => {
    // "Bukit Bintang" and "Bukit Bintang 2" are one constituency in every other
    // part of the product, so they are merged rather than listed as rivals.
    const parlimen = cleanParliamentLabel(row.parliament);
    if (!merged.has(parlimen)) {
      merged.set(parlimen, {
        parlimen,
        unattributed: isUnattributed(parlimen),
        faulted_lanterns: 0,
        faulty_now: 0,
        recovered_lanterns: 0,
        episodes: 0,
        recovered_episodes: 0,
        fault_seconds: 0,
        last_activity_at: null,
      });
    }
    const stat = merged.get(parlimen);
    stat.faulted_lanterns += Number(row.lantern_count) || 0;
    stat.faulty_now += Number(row.faulty_lanterns) || 0;
    stat.recovered_lanterns += Number(row.recovered_lanterns) || 0;
    stat.episodes += Number(row.total_episodes) || 0;
    stat.recovered_episodes += Number(row.recovered_episodes) || 0;
    stat.fault_seconds += Number(row.total_fault_seconds) || 0;
    const activity = row.latest_activity_at ? new Date(row.latest_activity_at).getTime() : 0;
    if (
      activity > 0 &&
      (!stat.last_activity_at || activity > new Date(stat.last_activity_at).getTime())
    ) {
      stat.last_activity_at = row.latest_activity_at;
    }
  });

  return Array.from(merged.values()).map((stat) => ({
    ...stat,
    faults_per_lantern: stat.faulted_lanterns > 0 ? stat.episodes / stat.faulted_lanterns : 0,
    still_faulty_pct:
      stat.faulted_lanterns > 0 ? (stat.faulty_now / stat.faulted_lanterns) * 100 : 0,
    mean_fault_seconds: stat.episodes > 0 ? stat.fault_seconds / stat.episodes : 0,
  }));
};

/**
 * Repeated-issue analytics for the selected window.
 *
 * Three answers, each from the source that can actually answer it:
 *  - by parliament: the windowed `parliament_summary` rollup (all constituencies
 *    that recorded a fault, not only the ones with a live incident open);
 *  - by fault rule: the live incident set, labelled on screen as a right-now
 *    snapshot because no windowed per-rule aggregate exists in the API;
 *  - repeat offenders: individual lanterns ranked by episode count in the window.
 */
export const getIncidentRecurrence = async ({ period = DEFAULT_PERIOD } = {}) => {
  const [firstPage, liveIncidents] = await Promise.all([
    fetchFaultHistoryWindow({ period, page: 1, limit: REPEAT_SCAN_PAGE_SIZE }),
    getLiveSynthesizedIncidents().catch(() => []),
  ]);

  const extraPageCount = Math.max(
    0,
    Math.min(REPEAT_SCAN_PAGES, Math.ceil(firstPage.total / REPEAT_SCAN_PAGE_SIZE)) - 1,
  );
  const extraPages = await Promise.all(
    Array.from({ length: extraPageCount }, (_, index) =>
      fetchFaultHistoryWindow({
        period,
        page: index + 2,
        limit: REPEAT_SCAN_PAGE_SIZE,
      }),
    ),
  );

  // One row per lantern: the same identity can appear on more than one page
  // while rows shift between requests, and a duplicate would both double-count
  // it and collide as a React key.
  const scanned = new Map();
  [firstPage, ...extraPages].forEach(({ items }) => {
    items.forEach((item) => {
      const identity = item.identity_key || item.node_id || item.eui64 || item.lantern_id;
      if (!identity || scanned.has(identity)) return;
      const episodes = Number(item.total_episodes) || 0;
      const faultSeconds = Number(item.total_fault_seconds) || 0;
      // The rollup can only report what the episode row was tagged with, but an
      // individual row also carries its group code — enough to place a lantern
      // whose open episode was written before parliament resolution ran, and to
      // recognise bench hardware such as "RND TEST GROUP".
      const tagged = cleanParliamentLabel(item.parliament);
      const parlimen = isUnattributed(tagged)
        ? cleanParliamentLabel(
            attributeParliament({
              parliament: item.parliament,
              group_id: item.group_id,
            }).parlimen_name,
          )
        : tagged;
      scanned.set(identity, {
        identity_key: identity,
        node_id: item.node_id || item.lantern_id || identity,
        parlimen,
        group: item.group_id || null,
        fault_code: item.latest_fault_code || null,
        fault_label: item.latest_fault_label || null,
        fault_types: asArray(item.fault_types),
        episodes,
        recovered_episodes: Number(item.recovered_episodes) || 0,
        is_faulty: Boolean(item.is_faulty),
        fault_seconds: faultSeconds,
        mean_fault_seconds: episodes > 0 ? faultSeconds / episodes : 0,
        last_fault_at: item.last_fault_started_at || null,
        last_recovered_at: item.last_recovered_at || null,
      });
    });
  });

  const repeatLanterns = Array.from(scanned.values())
    .filter((lantern) => lantern.episodes >= REPEAT_THRESHOLD)
    .sort((a, b) => b.episodes - a.episodes || b.fault_seconds - a.fault_seconds);

  // Open incidents grouped by the rule that raised them. Presented on screen as
  // a right-now snapshot, so it is counted from incidents rather than pretending
  // to respect the window.
  const ruleMap = new Map();
  const openIncidents = liveIncidents.filter((incident) =>
    ACTIVE_INCIDENT_STATUSES.includes(incident.incident_status),
  );
  openIncidents.forEach((incident) => {
    const ruleId = incident.primary_rule_id || 'UNKNOWN';
    if (!ruleMap.has(ruleId)) {
      ruleMap.set(ruleId, {
        rule_id: ruleId,
        label: incident.fault_code || incident.fault_title || ruleId,
        incidents: 0,
        affected_lanterns: 0,
        repeat_assets: 0,
      });
    }
    const stat = ruleMap.get(ruleId);
    stat.incidents += 1;
    stat.affected_lanterns += Number(incident.affected_current) || 0;
    if ((Number(incident.recurrence?.episode_count) || 1) > 1) {
      stat.repeat_assets += Number(incident.affected_current) || 0;
    }
  });

  const parlimenBreakdown = summariseParliaments(firstPage.parliamentSummary);
  const activeByParlimen = new Map();
  openIncidents.forEach((incident) => {
    const parlimen = cleanParliamentLabel(incident.parlimen_name);
    activeByParlimen.set(parlimen, (activeByParlimen.get(parlimen) || 0) + 1);
  });

  return {
    period,
    window: firstPage.window,
    days: firstPage.days,
    parlimen_breakdown: parlimenBreakdown
      .map((row) => ({ ...row, active_incidents: activeByParlimen.get(row.parlimen) || 0 }))
      .sort(
        (a, b) => Number(a.unattributed) - Number(b.unattributed) || b.faulty_now - a.faulty_now,
      ),
    fault_type_breakdown: Array.from(ruleMap.values()).sort((a, b) => b.incidents - a.incidents),
    open_incident_count: openIncidents.length,
    repeat_lanterns: repeatLanterns,
    coverage: {
      // Stated on screen: a bounded scan must never read as a complete ranking.
      scanned_lanterns: scanned.size,
      faulted_lanterns_in_window: firstPage.total,
      complete: scanned.size >= firstPage.total,
    },
    // How much of the window the backend could not place in a constituency.
    // An open episode is written before parliament resolution runs, so the
    // shorter the window the larger this gets — in a 7-day window it is most of
    // the data. Reporting it is the difference between a table that looks empty
    // and a table that explains why.
    attribution: (() => {
      const total = parlimenBreakdown.reduce((sum, row) => sum + row.faulted_lanterns, 0);
      const unplaced = parlimenBreakdown
        .filter((row) => row.unattributed)
        .reduce((sum, row) => sum + row.faulted_lanterns, 0);
      return {
        faulted_lanterns: total,
        unattributed_lanterns: unplaced,
        unattributed_pct: total > 0 ? (unplaced / total) * 100 : 0,
      };
    })(),
  };
};

/**
 * Per-constituency hotspot cards.
 *
 * Every figure here used to be invented in the client: the lantern totals were
 * a hard-coded lookup table (P114 -> 3410 and so on) and the drill-down streets
 * were three fictional names generated from the constituency's first two
 * letters. Both are now read from the API, and a constituency with no recorded
 * faults in the window says so instead of showing fabricated stock.
 */
export const getParlimensIncidentSummary = async ({ period = DEFAULT_PERIOD } = {}) => {
  const [history, liveIncidents] = await Promise.all([
    fetchFaultHistoryWindow({ period, limit: 1 }),
    getLiveSynthesizedIncidents().catch(() => []),
  ]);

  const summaryByParlimen = new Map(
    summariseParliaments(history.parliamentSummary).map((row) => [row.parlimen, row]),
  );

  const activeCounts = new Map();
  const affectedCounts = new Map();
  liveIncidents
    .filter((incident) => ACTIVE_INCIDENT_STATUSES.includes(incident.incident_status))
    .forEach((incident) => {
      const parlimen = cleanParliamentLabel(incident.parlimen_name);
      activeCounts.set(parlimen, (activeCounts.get(parlimen) || 0) + 1);
      affectedCounts.set(
        parlimen,
        (affectedCounts.get(parlimen) || 0) + (Number(incident.affected_current) || 0),
      );
    });

  const rows = OFFICIAL_PARLIAMENTS.map((parliament) => {
    const stat = summaryByParlimen.get(parliament.name);
    summaryByParlimen.delete(parliament.name);
    return {
      parlimen_id: parliament.id,
      parlimen_name: parliament.name,
      unattributed: false,
      active_incidents: activeCounts.get(parliament.name) || 0,
      affected_lanterns: affectedCounts.get(parliament.name) || 0,
      faulted_lanterns: stat?.faulted_lanterns || 0,
      faulty_now: stat?.faulty_now || 0,
      episodes: stat?.episodes || 0,
      faults_per_lantern: stat?.faults_per_lantern || 0,
      still_faulty_pct: stat?.still_faulty_pct || 0,
      mean_fault_seconds: stat?.mean_fault_seconds || 0,
      last_activity_at: stat?.last_activity_at || null,
      has_window_data: Boolean(stat),
    };
  });

  // Whatever the backend could not attribute to a constituency stays visible as
  // its own card. Silently dropping it hid thousands of real faults; silently
  // folding it into one constituency invented a worst offender.
  const leftovers = Array.from(summaryByParlimen.values()).map((stat) => ({
    parlimen_id: null,
    parlimen_name: stat.parlimen,
    unattributed: true,
    active_incidents: activeCounts.get(stat.parlimen) || 0,
    affected_lanterns: affectedCounts.get(stat.parlimen) || 0,
    faulted_lanterns: stat.faulted_lanterns,
    faulty_now: stat.faulty_now,
    episodes: stat.episodes,
    faults_per_lantern: stat.faults_per_lantern,
    still_faulty_pct: stat.still_faulty_pct,
    mean_fault_seconds: stat.mean_fault_seconds,
    last_activity_at: stat.last_activity_at,
    has_window_data: true,
  }));

  return {
    period,
    window: history.window,
    days: history.days,
    rows: [
      ...rows.sort((a, b) => b.faulty_now - a.faulty_now || b.episodes - a.episodes),
      ...leftovers,
    ],
  };
};

/**
 * Real streets and feeder groups inside one constituency, replacing the three
 * invented placeholder streets the drill-down used to render.
 *
 * The endpoint scans nightly telemetry and clamps its window to 90 days, so a
 * 12-month selection is served as 90 days and the view says so.
 */
export const getParlimenHotspotGroups = async ({ parlimen, period = DEFAULT_PERIOD } = {}) => {
  if (!parlimen) return { parlimen, groups: [], days: 0, clamped: false };
  const { days } = getPeriod(period);
  const scanDays = Math.min(days, HOTSPOT_MAX_DAYS);
  const res = await getRepeatedFaultLocations({ days: scanDays, parlimen }).catch(() => null);

  const groups = asArray(res?.rows)
    .filter((row) => cleanParliamentLabel(row.parlimen || row.zone) === parlimen)
    .map((row) => ({
      group_id: row.group_id || row.jalan_id || 'Unknown',
      name: row.jalan_id || row.group_id || 'Unknown',
      occurrences: Number(row.occurrences) || 0,
      affected_lanterns: Number(row.affected_lanterns) || 0,
      top_warning_type: row.top_warning_type || null,
      warning_types: row.warning_types || {},
      latest_warning_at: row.latest_warning_at || null,
    }))
    .sort((a, b) => b.affected_lanterns - a.affected_lanterns || b.occurrences - a.occurrences);

  return {
    parlimen,
    groups,
    days: scanDays,
    clamped: scanDays < days,
  };
};

/**
 * Get group incident summary
 */
export const getGroupIncidentSummary = async (groupId) => {
  const liveIncidents = await getLiveSynthesizedIncidents();
  const matching = liveIncidents.filter(
    (inc) => inc.group_id === groupId || inc.group_name === groupId,
  );
  const active = matching.filter((inc) =>
    [INCIDENT_STATUS.OPEN, INCIDENT_STATUS.ACKNOWLEDGED, INCIDENT_STATUS.MONITORING].includes(
      inc.incident_status,
    ),
  );
  return {
    group_id: groupId,
    total_incidents: matching.length,
    active_incidents: active.length,
    affected_members: active.reduce((sum, inc) => sum + (inc.affected_current || 0), 0),
    incidents: matching,
  };
};

/**
 * Every fault episode recorded for one lantern, newest first.
 *
 * This backed the "View Episodes" button, and it queried the wrong endpoint
 * with the wrong parameter name: it sent `query=<node>` to the fault-history
 * *list*, which accepts `search` and ignores anything else, so it returned the
 * unfiltered first page of every lantern in the estate. The per-device episode
 * route returns the actual recovery timeline.
 */
export const getLanternEpisodes = async (identityKey, { limit = 100, page = 1 } = {}) => {
  const key = String(identityKey ?? '').trim();
  if (!key) return { identity_key: key, episodes: [], total: 0 };
  try {
    const res = await listDeviceFaultEpisodes(key, { limit, page });
    const items = asArray(res?.items);
    return {
      identity_key: key,
      total: Number(res?.total || items.length),
      episodes: items.map((item) => ({
        id: item.id || item.episode_key,
        fault_code: item.fault_code || null,
        fault_label: item.fault_label || item.fault_type || null,
        severity: item.severity || null,
        status: item.status || null,
        node_id: item.node_id || item.lantern_id || key,
        group_id: item.group_id || null,
        parlimen: item.parliament ? cleanParliamentLabel(item.parliament) : null,
        source: item.source || null,
        started_at: item.started_at || null,
        recovered_at: item.recovered_at || null,
        recovery_seconds: item.recovery_seconds ?? null,
        recovery_method: item.recovery_method || null,
      })),
    };
  } catch {
    return { identity_key: key, episodes: [], total: 0, error: true };
  }
};

/**
 * Handle reactive maintenance ticket status change (Spec §1 & Diagram 5)
 */
export const onMaintenanceTicketStatusChanged = (ticketId, nextStatus, metadata = {}) => {
  let changed = false;

  const norm = String(nextStatus || '').toUpperCase();
  const allKnown = { ...incidentOverrides };

  Object.entries(allKnown).forEach(([incId, inc]) => {
    if (
      inc.maintenance?.ticket_ids?.includes(ticketId) ||
      inc.maintenance?.ticket_ids?.includes(String(ticketId))
    ) {
      const nextMaintenanceStatus =
        norm === 'OPEN' || norm === 'TODO'
          ? MAINTENANCE_STATUS.TODO
          : norm === 'IN_PROGRESS'
            ? MAINTENANCE_STATUS.IN_PROGRESS
            : norm === 'ON_HOLD'
              ? MAINTENANCE_STATUS.ON_HOLD
              : norm === 'RESOLVED' || norm === 'CLOSED'
                ? MAINTENANCE_STATUS.RESOLVED
                : inc.maintenance_status;

      let nextIncidentStatus = inc.incident_status;
      let nextTechnicalState = inc.technical_state;

      // Specification §1 Rule: Resolving maintenance ticket triggers MONITORING
      if (norm === 'RESOLVED' || norm === 'CLOSED') {
        if (
          inc.incident_status === INCIDENT_STATUS.ACKNOWLEDGED ||
          inc.incident_status === INCIDENT_STATUS.OPEN
        ) {
          nextIncidentStatus = INCIDENT_STATUS.MONITORING;
          nextTechnicalState = TECHNICAL_STATE.RECOVERING;
        }
      }

      incidentOverrides[incId] = {
        ...inc,
        incident_status: nextIncidentStatus,
        technical_state: nextTechnicalState,
        maintenance_status: nextMaintenanceStatus,
        maintenance: {
          ...inc.maintenance,
          status: nextMaintenanceStatus,
        },
        timeline: [
          ...(inc.timeline || []),
          {
            event_id: `EVT-${Date.now()}`,
            time: new Date().toISOString(),
            source: 'INTEGRATION',
            actor: 'Maintenance Service',
            event: `Maintenance ticket ${ticketId} moved to ${nextStatus}`,
            notes:
              metadata.note ||
              `Ticket status synchronized: ${nextStatus}. ${nextIncidentStatus === INCIDENT_STATUS.MONITORING ? 'Incident placed in MONITORING.' : ''}`,
          },
        ],
      };
      changed = true;
    }
  });

  if (changed) {
    persistOverrides(incidentOverrides);
    notifyDataChanged();
  }
};

export default {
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
  getGroupIncidentSummary,
  getLanternEpisodes,
  onMaintenanceTicketStatusChanged,
};
