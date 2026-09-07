// ============================================================
// LANTERN LOGIC - State Decision & Priority
// Per: Lantern Logic Handover Guide v1.2
// ============================================================

import {
  getAuthoritativeOverviewState,
  getStreetlightRulePresentation,
  getStreetlightV2LiveStatus,
  hasStreetlightV2Authority,
} from './streetlightRulePresentation.js';

export const LIGHT_VISION_OFFLINE_THRESHOLD_MS = 60 * 60 * 1000;

// Workbook DAY_BURNER row: detected strictly after 9AM and strictly before 6PM
// Malaysia time, matching the rule engine's own R04 detection window.
const MALAYSIA_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_BURNER_WINDOW_START_HOUR = 9;
const DAY_BURNER_WINDOW_END_HOUR = 18;
const LAST_STATUS_RETENTION_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

const normalizeStatusToken = (value) => String(value ?? '')
  .trim()
  .toUpperCase()
  .replace(/[\s-]+/g, '_');

const normalizeDomainToken = (value) => String(value ?? '')
  .trim()
  .toLowerCase()
  .replace(/[\s-]+/g, '_');

const HEALTH_STATUSES = new Set([
  'NORMAL',
  'FAULTY',
  'CRITICAL',
  'SUPPLY_FAULT',
  'NODE_FAULT',
  'SENSOR_FAULT',
  'INCOMPLETE_TELEMETRY',
  'UNKNOWN',
  'SUSPECT',
]);

const HEALTH_STATUS_ALIASES = {
  HEALTHY: 'NORMAL',
  OK: 'NORMAL',
  POWER_CUT: 'CRITICAL',
  POWER_LOSS: 'CRITICAL',
  OFFLINE: 'UNKNOWN',
  NO_HEARTBEAT: 'UNKNOWN',
  STALE: 'UNKNOWN',
  FAULT: 'FAULTY',
};

const normalizeHealthStatus = (value) => {
  const token = normalizeStatusToken(value);
  const normalized = HEALTH_STATUS_ALIASES[token] || token;
  return HEALTH_STATUSES.has(normalized) ? normalized : '';
};

const getAckCodeLabel = (heartbeat) => normalizeStatusToken(
  heartbeat?.ack_code_label
  || heartbeat?.ack_code
  || heartbeat?.status_code
  || ''
);

const PRIORITY_STYLES = {
  1: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  5: 'bg-blue-500/15 text-blue-200 border-blue-400/30',
  10: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
  20: 'bg-orange-500/15 text-orange-200 border-orange-400/30',
  30: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
  40: 'bg-violet-500/15 text-violet-200 border-violet-400/30',
  100: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
};

const getBackendHealthStatus = (heartbeat) => String(
  normalizeHealthStatus(
    heartbeat?.health_status
    || heartbeat?.health
    || heartbeat?.lantern_health_status
    || ''
  )
);

const getBackendFaultDomain = (heartbeat) => String(
  normalizeDomainToken(
    heartbeat?.fault_domain
    || heartbeat?.domain
    || ''
  )
);

const hasActiveSupplyLoss = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply) return authoritativeSupply === 'POWER_LOSS';
  const powerLossStatus = normalizeStatusToken(heartbeat?.power_loss_status);
  const mainsStatus = normalizeStatusToken(heartbeat?.mains_status);
  const powerLossReason = normalizeStatusToken(heartbeat?.power_loss_reason);
  const currentState = normalizeStatusToken(heartbeat?.current_state ?? heartbeat?.state);
  const ackCode = getAckCodeLabel(heartbeat);
  const heartbeatStatus = normalizeStatusToken(heartbeat?.heartbeat_status);
  const rawCode = normalizeStatusToken(heartbeat?.ack_code || heartbeat?.status_code || heartbeat?.status);

  return powerLossStatus === 'ACTIVE'
    || ackCode === 'E2'
    || rawCode === 'E2'
    || heartbeatStatus === 'E2'
    || ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(mainsStatus)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'E2'].includes(currentState)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'E2'].includes(powerLossReason)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(ackCode)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(rawCode)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(heartbeatStatus);
};

const hasSupplyVoltageFault = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply) return ['UNDER_VOLTAGE', 'OVER_VOLTAGE', 'SUPPLY_FAULT'].includes(authoritativeSupply);
  return normalizeStatusToken(heartbeat?.health_status) === 'SUPPLY_FAULT';
};

const hasBackendHealthAuthority = (heartbeat) => Boolean(
  heartbeat?.health_status
  || heartbeat?.health
  || heartbeat?.fault_domain
  || heartbeat?.fault_code
  || heartbeat?.mains_status
  || heartbeat?.power_loss_status
  || heartbeat?.lantern_faulty !== undefined
  || heartbeat?.confirmed !== undefined
);

const getBackendSeverity = (heartbeat) => normalizeStatusToken(
  heartbeat?.severity
  || heartbeat?.priority
  || heartbeat?.level
  || ''
);

const getBackendFaultCode = (heartbeat, activeAlert) => normalizeStatusToken(
  heartbeat?.fault_code
  || heartbeat?.faultCode
  || heartbeat?.lantern_fault_code
  || activeAlert?.fault_code
  || activeAlert?.type
  || ''
);

const getBackendHealthLabel = (heartbeat) => normalizeHealthStatus(
  heartbeat?.health_status
  || heartbeat?.health
  || heartbeat?.lantern_health_status
  || heartbeat?.lantern_status
  || ''
);

const getBackendFaultDomainLabel = (heartbeat) => normalizeDomainToken(
  heartbeat?.fault_domain
  || heartbeat?.domain
  || ''
);

export const getLanternClassification = (heartbeat = {}, activeAlert = null) => {
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return {
      healthStatus: 'UNKNOWN',
      faultCode: 'HEARTBEAT_STALE',
      faultDomain: 'communication',
      severity: 'UNKNOWN',
      lanternFaulty: false,
      effectiveCommand: '-',
      priorityRank: 1,
      priorityLabel: 'Priority 1',
      priorityTone: PRIORITY_STYLES[1],
      isPriorityFault: true,
    };
  }

  const healthStatus = getBackendHealthLabel(heartbeat) || 'UNKNOWN';
  const faultCode = getBackendFaultCode(heartbeat, activeAlert);
  const faultDomain = getBackendFaultDomainLabel(heartbeat);
  const severity = getBackendSeverity(heartbeat) || normalizeStatusToken(activeAlert?.severity) || 'UNKNOWN';
  const lanternFaulty = heartbeat?.lantern_faulty === true
    || String(heartbeat?.lantern_faulty ?? '').trim().toLowerCase() === 'true';
  const effectiveCommand = normalizeStatusToken(
    heartbeat?.effective_command
    || heartbeat?.command
    || heartbeat?.lantern_expected_state
    || heartbeat?.current_state
    || heartbeat?.status
    || ''
  );

  const backendPriority = Number(heartbeat?.priority ?? heartbeat?.rule_priority ?? activeAlert?.priority);
  const priorityRank = Number.isFinite(backendPriority) ? backendPriority : null;

  const priorityLabel = priorityRank ? `Priority ${priorityRank}` : 'Priority -';

  return {
    healthStatus,
    faultCode: faultCode || '-',
    faultDomain: faultDomain || '-',
    severity: severity || '-',
    lanternFaulty,
    effectiveCommand: effectiveCommand || '-',
    priorityRank,
    priorityLabel,
    priorityTone: PRIORITY_STYLES[priorityRank] || 'bg-slate-500/15 text-slate-200 border-slate-400/20',
    isPriorityFault: Boolean(priorityRank && priorityRank < 100),
  };
};

export const compareLanternPriority = (left = {}, right = {}) => {
  const rankA = left.priorityRank ?? Number.POSITIVE_INFINITY;
  const rankB = right.priorityRank ?? Number.POSITIVE_INFINITY;
  if (rankA !== rankB) return rankA - rankB;

  const lastSeenA = getHeartbeatTimeMs(left.heartbeat || left);
  const lastSeenB = getHeartbeatTimeMs(right.heartbeat || right);
  if (Number.isFinite(lastSeenA) && Number.isFinite(lastSeenB) && lastSeenA !== lastSeenB) {
    return lastSeenB - lastSeenA;
  }

  return String(left.displayName || left.node_id || left.eui64 || '').localeCompare(String(right.displayName || right.node_id || right.eui64 || ''));
};

export const isBackendLanternFaulty = (heartbeat) => {
  // Once the backend classifier has supplied a health decision, it is the
  // authority.  Do not let the old browser heuristic (reported dim 100 with
  // low measured power) turn a backend-normal OFF lantern into a fault.
  // SELMOS dim is a command/reporting value and is not proof of light output.
  if (hasBackendHealthAuthority(heartbeat)) {
    const explicitFault = heartbeat?.lantern_faulty === true
      || String(heartbeat?.lantern_faulty ?? '').trim().toLowerCase() === 'true';
    return explicitFault;
  }
  return false;
};

const getBackendLampState = (heartbeat) => {
  const authoritativeLampState = normalizeStatusToken(
    heartbeat?.lantern_actual_state || heartbeat?.lamp_state
  );
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';

  const raw = String(
    heartbeat?.lantern_state
    || heartbeat?.lantern_actual_state
    || heartbeat?.current_state
    || heartbeat?.status
    || ''
  ).trim().toLowerCase();

  if (['on', 'active', 'healthy'].includes(raw)) return 'ON';
  if (['dim', 'dimming'].includes(raw)) return 'DIM';
  if (['off', 'standby', 'normal_standby'].includes(raw)) return 'OFF';
  if (['offline', 'no_heartbeat', 'unknown', 'stale'].includes(raw)) return 'UNKNOWN';

  return 'UNKNOWN';
};

const stateFromBackendHealth = (heartbeat) => {
  // Rule Engine V2 outranks legacy supply/E2 evidence. The realtime heartbeat
  // feed can still carry a stale power_loss_status/mains_status for a feeder
  // event the engine has already cleared; trusting it here made the asset list
  // disagree with the backend's own status counters.
  const v2 = getStreetlightRulePresentation(heartbeat);
  if (hasStreetlightV2Authority(heartbeat)) {
    if (v2.isActive && v2.state) {
      const label = v2.state.replaceAll('_', ' ');
      return [v2.state, label];
    }
    const lampState = getBackendLampState(heartbeat);
    return [lampState, lampState];
  }
  if (hasActiveSupplyLoss(heartbeat) || getStatusCode(heartbeat) === 'E2') {
    return ['CRITICAL', 'CRITICAL'];
  }
  const health = getBackendHealthStatus(heartbeat);
  const domain = getBackendFaultDomain(heartbeat);

  if (hasSupplyVoltageFault(heartbeat)) return ['SUPPLY_FAULT', 'SUPPLY FAULT'];
  if (isBackendLanternFaulty(heartbeat)) return ['LANTERN_FAULT', 'LANTERN FAULT'];
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) return ['NODE_FAULT', 'NODE FAULT'];
  if (health === 'INCOMPLETE_TELEMETRY' || domain === 'telemetry') return ['INCOMPLETE_TELEMETRY', 'INCOMPLETE TELEMETRY'];
  if (health === 'SENSOR_FAULT' || domain === 'sensor') return ['SENSOR_FAULT', 'SENSOR FAULT'];
  if (health === 'UNKNOWN' || ['communication', 'meter', 'measurement'].includes(domain)) return ['UNKNOWN', 'UNKNOWN'];
  if (hasBackendHealthAuthority(heartbeat)) {
    const lampState = getBackendLampState(heartbeat);
    return [lampState, lampState];
  }
  return null;
};

// The workbook's R04 detection window, 9AM-6PM Malaysia time, asked of the
// clock rather than of a reading. The day-burner count is only meaningful
// inside it: outside those hours a lantern drawing load is simply lit, so the
// live map hides the category instead of showing a permanent zero.
export const isWithinDayBurnerWindow = (at = Date.now()) => {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return false;
  const malaysiaTime = new Date(ms + MALAYSIA_UTC_OFFSET_MS);
  const hour = malaysiaTime.getUTCHours()
    + malaysiaTime.getUTCMinutes() / 60
    + malaysiaTime.getUTCSeconds() / 3600;
  return hour > DAY_BURNER_WINDOW_START_HOUR && hour < DAY_BURNER_WINDOW_END_HOUR;
};

export const isDayBurnerCondition = (device = {}) => {
  if (!device || typeof device !== 'object') return false;
  const faultCode = getBackendFaultCode(device, null);
  const ruleId = normalizeStatusToken(device?.active_rule_id || device?.rule_id || device?.worst_rule_id);
  if (ruleId === 'R04' || faultCode === 'DAY_BURNING_OBSERVED' || faultCode === 'DAY_BURNER') return true;
  if (device?.is_day_burning === true || device?.is_daylight_burner === true) return true;
  const statusToken = normalizeStatusToken(device?.issue_status || device?.status || device?.health_status || device?.final_status || device?.current_state);
  if (statusToken === 'DAY_BURNING' || statusToken === 'DAY_BURNER') return true;

  // Everything above is the backend stating its own R04 decision, which the
  // browser may repeat. Below is the workbook DAY_BURNER row itself, and the
  // browser may only ever *agree* with the engine on it -- so the whole row has
  // to hold on reported telemetry:
  //   206 <= Vrms <= 260, Pwr > 10 W, Irms > 0.100 A,
  //   lamp_ctrl = 0 (commanded OFF), ZCD = 1,
  //   asserted after 9AM and cleared before 6PM Malaysia time.
  // The table has no Off_Ctrl column, so off_ctrl is not a term here. Its
  // GPS Fix = 0 column is deliberately not required -- see the R04 trigger in
  // the API's services/streetlightRuleEngineV2.js for why.
  //
  // A missing term is not a satisfied term. The previous version asserted a day
  // burner from power > 10 W (or even a bare 'on' token) inside a 07:00-19:00
  // window, so it flagged lanterns the engine never classified as R04.
  const numberOrNull = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const vrms = numberOrNull(device?.vrms ?? device?.voltage);
  const power = numberOrNull(device?.pwr ?? device?.power ?? device?.active_power ?? device?.powerW);
  const irms = numberOrNull(device?.irms ?? device?.current);
  const zcd = numberOrNull(device?.zcd);
  const command = String(device?.effective_command || '').trim().toUpperCase();
  if (command !== 'OFF') return false;
  if ([vrms, power, irms, zcd].some((value) => value === null)) return false;

  // The row is evaluated at the instant the reading was taken, never against
  // the viewer's clock: a lantern observed at noon stays a noon observation.
  const observedMs = Date.parse(
    device?.source_timestamp || device?.raw_reported_at || device?.reported_time
    || device?.latest_update_at || device?.last_seen || ''
  );
  if (!Number.isFinite(observedMs)) return false;
  const malaysiaTime = new Date(observedMs + MALAYSIA_UTC_OFFSET_MS);
  const hour = malaysiaTime.getUTCHours()
    + malaysiaTime.getUTCMinutes() / 60
    + malaysiaTime.getUTCSeconds() / 3600;

  return hour > DAY_BURNER_WINDOW_START_HOUR
    && hour < DAY_BURNER_WINDOW_END_HOUR
    && vrms >= 206
    && vrms <= 260
    && power > 10
    && irms > 0.100
    && zcd === 1;
};

// How stale a snapshot's own clock may be before the browser stops trusting the
// freshness decision recorded in it. Comfortably above the scoped map's 30s
// refresh, and bounded so a tab that has stopped receiving snapshots still ages
// its lanterns out instead of showing a frozen state indefinitely.
const MAX_SNAPSHOT_CLOCK_GRACE_MS = 15 * 60 * 1000;

// A record carrying an authoritative overview label was already tested for
// freshness by the backend, against this same one-hour window, at the instant
// the snapshot was built. Re-testing it against a later browser clock flips
// lanterns sitting near the boundary to OFFLINE for the few seconds before the
// next snapshot lands, which is how the map's area cards came to disagree with
// the Map Data panel by one or two lanterns. Measure against the snapshot's own
// clock so the browser reproduces the backend's decision exactly. Staleness
// always wins here on purpose: a lantern silent past this window displays as
// OFFLINE regardless of what fault its last reading carried.
export const isRecordFreshForDisplay = (device) => {
  const evaluatedAtMs = Date.parse(device?.status_evaluated_at || '');
  if (Number.isFinite(evaluatedAtMs) && getAuthoritativeOverviewState(device)) {
    const snapshotAgeMs = Math.min(
      Math.max(0, Date.now() - evaluatedAtMs),
      MAX_SNAPSHOT_CLOCK_GRACE_MS,
    );
    return isHeartbeatRecent(device, LIGHT_VISION_OFFLINE_THRESHOLD_MS + snapshotAgeMs);
  }
  return isHeartbeatRecent(device);
};

export const getLanternDisplayState = (device = {}) => {
  if (!device || !isRecordFreshForDisplay(device)) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  return getStreetlightV2LiveStatus(device);
};

/**
 * Live-map state is intentionally different from connectivity state.
 *
 * A lantern becomes offline in the details UI after one hour, but the map
 * keeps showing the state reported by its latest heartbeat for up to 2 days.
 * This preserves useful last-known ON/DIM/OFF/fault information without
 * presenting extremely old or timestamp-less telemetry as meaningful.
 */
export const getLastKnownLanternDisplayState = (
  device = {},
  { maxAgeMs = LAST_STATUS_RETENTION_MS } = {}
) => {
  if (!device) return { state: 'OFFLINE', displayLabel: 'OFFLINE' };

  const timestamp = getHeartbeatTimeMs(device);
  const age = Number.isFinite(timestamp) ? Math.max(0, Date.now() - timestamp) : Infinity;
  if (Number.isFinite(maxAgeMs) && age >= maxAgeMs) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  if (isHeartbeatRecent(device)) {
    return getLanternDisplayState(device)
      || { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  const health = getBackendHealthLabel(device);
  const faultCode = getBackendFaultCode(device, null);
  const domain = getBackendFaultDomain(device);
  const explicitPowerLoss = normalizeStatusToken(device?.supply_status) === 'POWER_LOSS'
    || normalizeStatusToken(device?.power_loss_status) === 'ACTIVE'
    || ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(
      normalizeStatusToken(device?.mains_status)
    )
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(getAckCodeLabel(device))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeStatusToken(device?.ack_code))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeStatusToken(device?.status))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeStatusToken(device?.final_status))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeStatusToken(device?.secondary_status));

  // Same authority rule for the retained last-known state: a V2 decision that
  // is not an ACTIVE fault must not be overridden by legacy power-cut evidence.
  const v2LastKnown = getStreetlightRulePresentation(device);
  const hasClearedV2Decision = hasStreetlightV2Authority(device)
    && !(v2LastKnown.isActive && v2LastKnown.state);

  if (!hasClearedV2Decision && (health === 'CRITICAL' || explicitPowerLoss)) {
    return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  }
  if (v2LastKnown.isActive && v2LastKnown.state) {
    return {
      state: v2LastKnown.state,
      displayLabel: v2LastKnown.state.replaceAll('_', ' '),
      ruleId: v2LastKnown.ruleId || '',
    };
  }
  // V2 has evaluated this lantern and raised no ACTIVE fault, so its decision
  // is the authority and the browser must not reclassify from raw provider
  // fields. SELMOS can report a different status for the very same report
  // timestamp (see selectCanonicalSelmosLatestRows in the API), and nodes
  // currently carry a raw status of 'faulty' that V2 has cleared. Falling
  // through to the legacy health/token mapping below made the details card
  // contradict both the API projection and streetlight_rule_states, e.g.
  // rendering "R08 - Lantern fault while on / ACTIVE" for a lantern the engine
  // had recorded as NORMAL on the identical heartbeat.
  if (hasClearedV2Decision) {
    const clearedLampState = getBackendLampState(device);
    if (['ON', 'DIM', 'OFF'].includes(clearedLampState)) {
      return {
        state: clearedLampState,
        displayLabel: clearedLampState,
        ruleId: v2LastKnown.ruleId || '',
      };
    }
  }
  if (health === 'SUPPLY_FAULT') {
    return { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' };
  }
  if (health === 'FAULTY') {
    return { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' };
  }
  if (faultCode === 'DAY_BURNING_OBSERVED' || isDayBurnerCondition(device)) {
    return { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' };
  }
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) {
    return { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' };
  }
  if (health === 'INCOMPLETE_TELEMETRY' || domain === 'telemetry') {
    return { state: 'INCOMPLETE_TELEMETRY', displayLabel: 'INCOMPLETE TELEMETRY' };
  }
  if (health === 'SENSOR_FAULT' || domain === 'sensor') {
    return { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' };
  }

  const rawLastState = normalizeStatusToken(
    device?.last_status
    || device?.last_state
    || device?.selmos_reported_state
    || device?.selmos_latest_status?.final_status
    || device?.selmos_latest_status?.status
    || device?.latest_status?.final_status
    || device?.latest_status?.status
    || device?.latestStatus?.final_status
    || device?.latestStatus?.status
    || device?.latestHeartbeat?.lamp_state
    || device?.latestHeartbeat?.status
    || device?.heartbeat?.lamp_state
    || device?.heartbeat?.status
    || device?.derived_status
    || device?.lantern_actual_state
    || device?.actual_state
    || device?.lamp_state
    || device?.current_state
    || device?.status
  );
  const rawFaultState = {
    CRITICAL: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    POWER_CUT: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    POWER_LOSS: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    FAULT: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    FAULTY: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    LANTERN_FAULT: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    SUPPLY_FAULT: { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' },
    NODE_FAULT: { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' },
    INCOMPLETE_TELEMETRY: { state: 'INCOMPLETE_TELEMETRY', displayLabel: 'INCOMPLETE TELEMETRY' },
    SENSOR_FAULT: { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' },
    DAY_BURNER: { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' },
    DAY_BURNING: { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' },
  }[rawLastState];
  if (rawFaultState) return rawFaultState;
  if (['ON', 'ACTIVE', 'NORMAL', '1'].includes(rawLastState)) {
    return { state: 'ON', displayLabel: 'ON' };
  }
  if (['DIM', 'DIMMING'].includes(rawLastState)) {
    return { state: 'DIM', displayLabel: 'DIM' };
  }
  if (['OFF', 'STANDBY', 'NORMAL_STANDBY', '0'].includes(rawLastState)) {
    return { state: 'OFF', displayLabel: 'OFF' };
  }

  const lampState = getLampState(device);
  if (['ON', 'DIM', 'OFF'].includes(lampState)) {
    return { state: lampState, displayLabel: lampState };
  }

  return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
};

/**
 * Extract heartbeat timestamp from various field names
 * Supports multiple backend implementations
 */
export const getHeartbeatTimestamp = (heartbeat) => {
  if (!heartbeat || typeof heartbeat !== 'object') return null;

  const target = heartbeat.heartbeat || heartbeat.latestHeartbeat || heartbeat.live || heartbeat;
  return (
    target?.ts_ms ||
    target?.timestamp_ms ||
    target?.timestamp ||
    target?.ts ||
    target?.time ||
    target?.time_stamp ||
    target?.reported_at ||
    target?.updated_at ||
    target?.updatedAt ||
    target?.created_at ||
    target?.createdAt ||
    target?.heartbeat_at ||
    target?.heartbeatAt ||
    target?.last_seen_at ||
    target?.last_seen ||
    target?.lastSeen ||
    target?.last_heartbeat_at ||
    target?.last_heartbeat ||
    target?.lastHeartbeat ||
    target?.latest_heartbeat_at ||
    target?.latestHeartbeatAt ||
    target?.latest_update_at ||
    target?.latestUpdateAt ||
    target?.refresh_time ||
    target?.generate_time ||
    target?.reported_time ||
    heartbeat?.ts_ms ||
    heartbeat?.timestamp_ms ||
    heartbeat?.timestamp ||
    heartbeat?.ts ||
    heartbeat?.time ||
    heartbeat?.time_stamp ||
    heartbeat?.reported_at ||
    heartbeat?.updated_at ||
    heartbeat?.updatedAt ||
    heartbeat?.created_at ||
    heartbeat?.createdAt ||
    heartbeat?.heartbeat_at ||
    heartbeat?.heartbeatAt ||
    heartbeat?.last_seen_at ||
    heartbeat?.last_seen ||
    heartbeat?.lastSeen ||
    heartbeat?.last_heartbeat_at ||
    heartbeat?.last_heartbeat ||
    heartbeat?.lastHeartbeat ||
    heartbeat?.latest_heartbeat_at ||
    heartbeat?.latestHeartbeatAt ||
    heartbeat?.latest_update_at ||
    heartbeat?.latestUpdateAt ||
    heartbeat?.refresh_time ||
    heartbeat?.generate_time ||
    heartbeat?.reported_time
  );
};

export const getHeartbeatTimeMs = (heartbeat) => {
  if (!heartbeat) return NaN;
  const rawTimestamp = getHeartbeatTimestamp(heartbeat);
  if (rawTimestamp == null || rawTimestamp === '') return NaN;

  if (typeof rawTimestamp === 'number') {
    return rawTimestamp < 1000000000000 ? rawTimestamp * 1000 : rawTimestamp;
  }

  const numericTimestamp = Number(rawTimestamp);
  if (Number.isFinite(numericTimestamp) && String(rawTimestamp).trim() !== '') {
    return numericTimestamp < 1000000000000 ? numericTimestamp * 1000 : numericTimestamp;
  }

  return Date.parse(rawTimestamp);
};

/**
 * Use an indexed/realtime heartbeat only when it is at least as recent as the
 * canonical overview row. This prevents an older endpoint snapshot from
 * replacing a fresh overview classification for the same lantern.
 */
export const selectNewerHeartbeatSnapshot = (overviewRecord, indexedHeartbeat) => {
  if (!indexedHeartbeat) return null;

  const overviewTime = getHeartbeatTimeMs(overviewRecord);
  const indexedTime = getHeartbeatTimeMs(indexedHeartbeat);
  if (Number.isFinite(overviewTime) && (
    !Number.isFinite(indexedTime) || indexedTime < overviewTime
  )) {
    return null;
  }

  return indexedHeartbeat;
};

export const formatHeartbeatAge = (heartbeat) => {
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return 'No data';

  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60000) return 'Just now';

  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;

  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${String(mins % 60).padStart(2, '0')}m ago`;

  return `${Math.floor(hours / 24)}d ${String(hours % 24).padStart(2, '0')}h ago`;
};

/**
 * Check if heartbeat data is fresh enough to trust (up to 1 hour old)
 */
export const isHeartbeatRecent = (heartbeat, thresholdMs = LIGHT_VISION_OFFLINE_THRESHOLD_MS) => {
  if (!heartbeat) return false;
  // An explicit stale/offline status is authoritative. An online label is not:
  // connectivity still expires from the actual heartbeat timestamp so a cached
  // status cannot keep a lantern online beyond the one-hour boundary.
  const controllerStatus = normalizeStatusToken(heartbeat?.controller_status);
  if (['STALE', 'OFFLINE'].includes(controllerStatus)) return false;
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return false;

  const age = Date.now() - timestamp;
  return age >= 0 && age <= thresholdMs;
};

/**
 * Get seconds since last heartbeat
 */
export const getHeartbeatAgeSeconds = (heartbeat) => {
  if (!heartbeat) return Infinity;
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return Infinity;
  return Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
};

/**
 * Determine if lantern is currently DIM or ON based on brightness or power
 * Returns one of: 'ON', 'DIM', 'OFF'
 * Only call this when heartbeat is fresh!
 */
export const getLampState = (heartbeat) => {
  if (!heartbeat) return 'UNKNOWN';

  const authoritativeLampState = normalizeStatusToken(
    heartbeat?.lantern_actual_state || heartbeat?.lamp_state
  );
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';
  const explicit = normalizeStatusToken(
    heartbeat?.lantern_state || heartbeat?.current_state
  );
  if (['ON', 'ACTIVE', 'HEALTHY'].includes(explicit)) return 'ON';
  if (['DIM', 'DIMMING'].includes(explicit)) return 'DIM';
  if (['OFF', 'STANDBY', 'NORMAL_STANDBY'].includes(explicit)) return 'OFF';
  return 'UNKNOWN';
};

/**
 * Extract status code for fault detection
 * Supports: H1-H4 (health), E1-E5 (error), or status field
 */
export const getStatusCode = (heartbeat) => {
  const code = heartbeat?.ack_code ?? heartbeat?.status ?? heartbeat?.status_code ?? 'unknown';
  return String(code).toUpperCase();
};

/**
 * E1 is the device's ZCD diagnostic. It is intentionally non-blocking:
 * the lantern continues to be classified from its measured lamp state.
 */
export const isZcdDiagnosticStatus = (heartbeat) => getStatusCode(heartbeat) === 'E1';

/**
 * Check if status code indicates an actionable lantern fault.
 * E1/ZCD is informational, E2 is handled separately as a power cut,
 * and E3-E5 remain fault states.
 */
export const isFaultStatus = (heartbeat) => {
  const code = getStatusCode(heartbeat);
  return /^E[3-5]$/i.test(code);
};

/**
 * Get DIM level percentage (0-100)
 */
export const getDimLevel = (heartbeat) => {
  const brightness = Number(heartbeat?.brightness ?? heartbeat?.dim_level ?? 0);
  return Math.max(0, Math.min(100, brightness));
};

/**
 * CORE STATE PRIORITY LOGIC
 * 
 * Priority order (highest to lowest):
 * 1. No heartbeat or stale heartbeat (>1 hour) → UNKNOWN
 * 2. Fresh heartbeat + E2 power cut or actionable fault code → FAULT
 * 3. Fresh heartbeat + ON state → ON
 * 4. Fresh heartbeat + DIM state → DIM (with brightness %)
 * 5. Fresh heartbeat + OFF state → OFF
 * 
 * DO NOT DISPLAY STALE DATA AS ACTIVE
 * A stale lantern_state=ON does NOT mean the lamp is currently ON
 */
export const calculateLanternState = (heartbeat) => {
  // Priority 1: No heartbeat or stale heartbeat
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return {
      state: 'UNKNOWN',
      displayLabel: 'UNKNOWN',
      isTrusted: false,
      reason: 'No fresh heartbeat',
    };
  }

  if (hasActiveSupplyLoss(heartbeat) || getStatusCode(heartbeat) === 'E2') {
    return {
      state: 'CRITICAL',
      displayLabel: 'CRITICAL',
      isTrusted: true,
      statusCode: getStatusCode(heartbeat) || 'E2',
      reason: heartbeat?.reason || 'E2 power cut / active supply loss',
    };
  }

  const backendState = stateFromBackendHealth(heartbeat);
  if (backendState) {
    return {
      state: backendState[0],
      displayLabel: backendState[1],
      isTrusted: true,
      statusCode: getStatusCode(heartbeat),
      reason: heartbeat?.reason || 'Backend health classification',
    };
  }

  if (isFaultStatus(heartbeat)) {
    return {
      state: 'UNKNOWN',
      displayLabel: `NODE REPORTED ${getStatusCode(heartbeat)}`,
      isTrusted: false,
      statusCode: getStatusCode(heartbeat),
      reason: 'Raw error code is context only; backend health classification is required',
    };
  }

  // Priority 3-5: Fresh heartbeat, check lamp state
  const lampState = getLampState(heartbeat);

  if (lampState === 'ON') {
    return {
      state: 'ON',
      displayLabel: 'ON',
      isTrusted: true,
      reason: 'Confirmed ON by fresh heartbeat',
    };
  }

  if (lampState === 'DIM') {
    const brightness = getDimLevel(heartbeat);
    return {
      state: 'DIM',
      displayLabel: `DIM ${brightness}%`,
      brightness,
      isTrusted: true,
      reason: 'Confirmed DIM by fresh heartbeat',
    };
  }

  if (lampState === 'OFF') {
    return {
      state: 'OFF',
      displayLabel: 'OFF',
      isTrusted: true,
      reason: 'Confirmed OFF by fresh heartbeat',
    };
  }

  // Fallback (should not reach here)
  return {
    state: 'UNKNOWN',
    displayLabel: 'UNKNOWN',
    isTrusted: false,
    reason: 'Unable to determine state',
  };
};

/**
 * Legacy function for backward compatibility
 * Use calculateLanternState() for new code
 */
export const deriveLanternStatus = (heartbeat, activeAlert) => {
  // Priority 1: Check if heartbeat is fresh
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return 'OFFLINE';
  }

  const backendState = stateFromBackendHealth(heartbeat);
  if (backendState) return backendState[0];

  // Priority 2: Check for alerts (backward compat)
  if (activeAlert?.type === 'tilt_alarm' || activeAlert?.alert_type === 'tilt_alarm') {
    return 'ALERT';
  }

  if (isFaultStatus(heartbeat)) {
    return 'UNKNOWN';
  }

  // Without a backend health decision, only render an explicit backend lamp
  // state. Raw electrical values and protocol codes are evidence, not rules.
  const lampState = getLampState(heartbeat);
  if (lampState === 'ON' || lampState === 'DIM') {
    return lampState;
  }

  return 'OFF';
};

/**
 * Get color tone for status badge UI
 */
export const getStatusTone = (status) => {
  switch (String(status || '').trim().toUpperCase()) {
    case 'ON':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border-emerald-400/30';
    case 'DIM':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-400/30';
    case 'OFF':
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-200 border-slate-400/20';
    case 'CRITICAL':
      return 'bg-red-500/15 text-red-700 dark:bg-red-950/45 dark:text-red-100 border-red-700/50';
    case 'FAULTY':
    case 'FAULT':
    case 'LANTERN_FAULT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-400/30';
    case 'SUPPLY_FAULT':
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-200 border-blue-400/30';
    case 'NODE_FAULT':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-200 border-orange-400/30';
    case 'INCOMPLETE_TELEMETRY':
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-400/30';
    case 'DAY_BURNER':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-200 border-orange-400/30';
    case 'SENSOR_FAULT':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-400/30';
    case 'ALERT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-400/30';
    case 'POWER_CUT':
    case 'VOLTAGE_WARNING':
    case 'POWER_LOSS':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-100 border-amber-400/30';
    case 'UNKNOWN':
    case 'OFFLINE':
    default:
      return 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-200 border-zinc-400/20';
  }
};

/**
 * Format status label for display
 */
export const formatStatusLabel = (status = '') => String(status || 'UNKNOWN').toUpperCase().replace(/_/g, ' ');

/**
 * Get color for map glow (operator-facing)
 * ONLY use for fresh, trusted data
 * For stale/offline: return grey
 */
export const getMapGlowColor = (state) => {
  switch (state) {
    case 'ON':
      return '#fde047'; // Amber - Lantern is ON
    case 'DIM':
      return '#fbbf24'; // Orange-amber - Lantern is DIM
    case 'OFF':
      return '#ef4444'; // Red - Lantern is OFF (confirmed)
    case 'FAULT':
      return '#dc2626'; // Dark red - Lantern has fault
    case 'UNKNOWN':
    case 'OFFLINE':
    default:
      return '#a1a5ab'; // Grey - Unknown/offline (no trust)
  }
};
