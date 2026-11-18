// ============================================================
// LANTERN LOGIC - State Decision & Priority
// Per: Lantern Logic Handover Guide v1.2
// ============================================================

import { controllerRuleOf } from './controllerFault.js';
import { DEVICE_CLOCK_AHEAD_TOLERANCE_MS, isAheadOfClock } from './deviceClock.js';
import { isLitByPower } from './engineLampBand.js';
import { areMapDiagnosticsVisible, MAP_DIAGNOSTIC_STATES } from './mapAudience.js';
import {
  getAuthoritativeOverviewState,
  getStreetlightRulePresentation,
  getStreetlightV2LiveStatus,
  hasStreetlightV2Authority,
} from './streetlightRulePresentation.js';

export const LIGHT_VISION_OFFLINE_THRESHOLD_MS = 60 * 60 * 1000;

// Workbook DAY_BURNER row: detected from 9AM (inclusive) until 6PM (exclusive)
// Malaysia time.
const MALAYSIA_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_BURNER_WINDOW_START_HOUR = 9;
const DAY_BURNER_WINDOW_END_HOUR = 18;
const LAST_STATUS_RETENTION_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

// The lamp timetable -- when a lantern carrying no expectation of its own is
// taken to be commanded on -- and the morning at which a retained lit state
// stops being reported. Mirrors the API's ANALYTICS_EXPECTED_ON_START_HOUR
// / _END_HOUR / _POST_WINDOW_RESET_HOUR defaults (19:00-07:00, reset 09:00) so
// the browser reproduces resolveOverviewLanternStatus's decision rather than
// forming a second opinion about the same record.
//
// This is not the same thing as the detection windows, which are wider and
// sit either side of the reset: 18:00-08:59 is read for ON/OFF/fault,
// 09:00-17:59 for day burners (DAY_BURNER_WINDOW_*, isPastOperatingWindowReset).
// The timetable answers "should this lamp be lit now"; the detection windows
// answer "which question are we asking of it".
const OPERATION_WINDOW_START_HOUR = 19;
const OPERATION_WINDOW_END_HOUR = 7;
const POST_WINDOW_RESET_HOUR = 9;

const malaysiaHourFraction = (at = Date.now()) => {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return null;
  const malaysiaTime = new Date(ms + MALAYSIA_UTC_OFFSET_MS);
  return (
    malaysiaTime.getUTCHours() +
    malaysiaTime.getUTCMinutes() / 60 +
    malaysiaTime.getUTCSeconds() / 3600
  );
};

const isWithinHourWindow = (hour, startHour, endHour) => {
  if (startHour === endHour) return true;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
};

const normalizeStatusToken = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

const normalizeDomainToken = (value) =>
  String(value ?? '')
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

// Tokens that carry no statement about the lamp. A field set to one of these
// must not shadow a later field in a fallback chain that does say something.
const MEANINGLESS_STATUS_TOKENS = new Set([
  '',
  'UNKNOWN',
  'OFFLINE',
  'STALE',
  'NO_DATA',
  'N_A',
  'NULL',
  'NONE',
  '-',
]);

const firstMeaningfulStatusToken = (values) => {
  for (const value of values) {
    const token = normalizeStatusToken(value);
    if (token && !MEANINGLESS_STATUS_TOKENS.has(token)) return token;
  }
  return '';
};

const getAckCodeLabel = (heartbeat) =>
  normalizeStatusToken(
    heartbeat?.ack_code_label || heartbeat?.ack_code || heartbeat?.status_code || '',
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

const getBackendHealthStatus = (heartbeat) =>
  String(
    normalizeHealthStatus(
      heartbeat?.health_status || heartbeat?.health || heartbeat?.lantern_health_status || '',
    ),
  );

const getBackendFaultDomain = (heartbeat) =>
  String(normalizeDomainToken(heartbeat?.fault_domain || heartbeat?.domain || ''));

const hasActiveSupplyLoss = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply) return authoritativeSupply === 'POWER_LOSS';
  const powerLossStatus = normalizeStatusToken(heartbeat?.power_loss_status);
  const mainsStatus = normalizeStatusToken(heartbeat?.mains_status);
  const powerLossReason = normalizeStatusToken(heartbeat?.power_loss_reason);
  const currentState = normalizeStatusToken(heartbeat?.current_state ?? heartbeat?.state);
  const ackCode = getAckCodeLabel(heartbeat);
  const heartbeatStatus = normalizeStatusToken(heartbeat?.heartbeat_status);
  const rawCode = normalizeStatusToken(
    heartbeat?.ack_code || heartbeat?.status_code || heartbeat?.status,
  );

  return (
    powerLossStatus === 'ACTIVE' ||
    ackCode === 'E2' ||
    rawCode === 'E2' ||
    heartbeatStatus === 'E2' ||
    ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(mainsStatus) ||
    ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'E2'].includes(currentState) ||
    ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'E2'].includes(powerLossReason) ||
    ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(ackCode) ||
    ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(rawCode) ||
    ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(heartbeatStatus)
  );
};

const hasSupplyVoltageFault = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply)
    return ['UNDER_VOLTAGE', 'OVER_VOLTAGE', 'SUPPLY_FAULT'].includes(authoritativeSupply);
  return normalizeStatusToken(heartbeat?.health_status) === 'SUPPLY_FAULT';
};

const hasBackendHealthAuthority = (heartbeat) =>
  Boolean(
    heartbeat?.health_status ||
      heartbeat?.health ||
      heartbeat?.fault_domain ||
      heartbeat?.fault_code ||
      heartbeat?.mains_status ||
      heartbeat?.power_loss_status ||
      heartbeat?.lantern_faulty !== undefined ||
      heartbeat?.confirmed !== undefined,
  );

const getBackendSeverity = (heartbeat) =>
  normalizeStatusToken(heartbeat?.severity || heartbeat?.priority || heartbeat?.level || '');

const getBackendFaultCode = (heartbeat, activeAlert) =>
  normalizeStatusToken(
    heartbeat?.fault_code ||
      heartbeat?.faultCode ||
      heartbeat?.lantern_fault_code ||
      activeAlert?.fault_code ||
      activeAlert?.type ||
      '',
  );

const getBackendHealthLabel = (heartbeat) =>
  normalizeHealthStatus(
    heartbeat?.health_status ||
      heartbeat?.health ||
      heartbeat?.lantern_health_status ||
      heartbeat?.lantern_status ||
      '',
  );

const getBackendFaultDomainLabel = (heartbeat) =>
  normalizeDomainToken(heartbeat?.fault_domain || heartbeat?.domain || '');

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
  const severity =
    getBackendSeverity(heartbeat) || normalizeStatusToken(activeAlert?.severity) || 'UNKNOWN';
  const lanternFaulty =
    heartbeat?.lantern_faulty === true ||
    String(heartbeat?.lantern_faulty ?? '')
      .trim()
      .toLowerCase() === 'true';
  const effectiveCommand = normalizeStatusToken(
    heartbeat?.effective_command ||
      heartbeat?.command ||
      heartbeat?.lantern_expected_state ||
      heartbeat?.current_state ||
      heartbeat?.status ||
      '',
  );

  const backendPriority = Number(
    heartbeat?.priority ?? heartbeat?.rule_priority ?? activeAlert?.priority,
  );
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
    priorityTone:
      PRIORITY_STYLES[priorityRank] || 'bg-slate-500/15 text-slate-200 border-slate-400/20',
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

  return String(left.displayName || left.node_id || left.eui64 || '').localeCompare(
    String(right.displayName || right.node_id || right.eui64 || ''),
  );
};

export const isBackendLanternFaulty = (heartbeat) => {
  // Once the backend classifier has supplied a health decision, it is the
  // authority.  Do not let the old browser heuristic (reported dim 100 with
  // low measured power) turn a backend-normal OFF lantern into a fault.
  // SELMOS dim is a command/reporting value and is not proof of light output.
  if (hasBackendHealthAuthority(heartbeat)) {
    const explicitFault =
      heartbeat?.lantern_faulty === true ||
      String(heartbeat?.lantern_faulty ?? '')
        .trim()
        .toLowerCase() === 'true';
    return explicitFault;
  }
  return false;
};

const getBackendLampState = (heartbeat) => {
  const authoritativeLampState = normalizeStatusToken(
    heartbeat?.lantern_actual_state || heartbeat?.lamp_state,
  );
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';

  const raw = String(
    heartbeat?.lantern_state ||
      heartbeat?.lantern_actual_state ||
      heartbeat?.current_state ||
      heartbeat?.status ||
      '',
  )
    .trim()
    .toLowerCase();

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
  if (
    health === 'NODE_FAULT' ||
    ['node', 'node_controller', 'controller', 'circuit'].includes(domain)
  )
    return ['NODE_FAULT', 'NODE FAULT'];
  if (health === 'INCOMPLETE_TELEMETRY' || domain === 'telemetry')
    return ['INCOMPLETE_TELEMETRY', 'INCOMPLETE TELEMETRY'];
  if (health === 'SENSOR_FAULT' || domain === 'sensor') return ['SENSOR_FAULT', 'SENSOR FAULT'];
  if (health === 'UNKNOWN' || ['communication', 'meter', 'measurement'].includes(domain))
    return ['UNKNOWN', 'UNKNOWN'];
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
  const hour =
    malaysiaTime.getUTCHours() +
    malaysiaTime.getUTCMinutes() / 60 +
    malaysiaTime.getUTCSeconds() / 3600;
  return hour >= DAY_BURNER_WINDOW_START_HOUR && hour < DAY_BURNER_WINDOW_END_HOUR;
};

export const isDayBurnerCondition = (device = {}) => {
  if (!device || typeof device !== 'object') return false;
  const faultCode = getBackendFaultCode(device, null);
  const ruleId = normalizeStatusToken(
    device?.active_rule_id || device?.rule_id || device?.worst_rule_id,
  );
  if (ruleId === 'R04' || faultCode === 'DAY_BURNING_OBSERVED' || faultCode === 'DAY_BURNER')
    return true;
  if (device?.is_day_burning === true || device?.is_daylight_burner === true) return true;
  const statusToken = normalizeStatusToken(
    device?.issue_status ||
      device?.status ||
      device?.health_status ||
      device?.final_status ||
      device?.current_state,
  );
  // A day burner is the rule engine's R04, stated by the backend above, and
  // nothing else. Until 23 Oct the browser also judged one from the raw reading
  // on a copy of the R04 row (over 10 W and 0.1 A while told OFF in the day),
  // so a 13 W standby reading could show DAY BURNER where the engine, needing
  // 21 W or more, raised nothing.
  return statusToken === 'DAY_BURNING' || statusToken === 'DAY_BURNER';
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
// clock so the browser reproduces the backend's decision exactly.
//
// This answers "is this reading current?" and nothing else. It does NOT
// decide the lantern's state: a record that fails this test keeps the state
// its last reading carried and is marked stale instead (see
// getLanternDisplayState / getLanternFreshness).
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

/**
 * Data freshness, resolved separately from lantern state.
 *
 *   FRESH   a heartbeat arrived inside the one-hour window
 *   STALE   silent past that window, but a previous reading is retained
 *   MISSING nothing has ever been reported, so there is no state to keep
 *
 * The backend resolves the same three (`data_freshness`); its answer is used
 * when present so the browser and the snapshot cannot disagree at the
 * boundary, and is recomputed locally otherwise.
 */
export const getLanternFreshness = (device = {}) => {
  const declared = normalizeStatusToken(device?.data_freshness);
  if (['FRESH', 'STALE', 'MISSING'].includes(declared)) return declared;
  if (!device) return 'MISSING';
  if (isRecordFreshForDisplay(device)) return 'FRESH';
  return Number.isFinite(getHeartbeatTimeMs(device)) ? 'STALE' : 'MISSING';
};

export const isLanternDataStale = (device = {}) => getLanternFreshness(device) !== 'FRESH';

/*
 * "Fresh telemetry" (user, 17 Nov 2026, replacing the 12 Nov "since 18:30"
 * rule): a lantern counts when its last reading is less than 60 minutes old,
 * at any time of day. Judged at the snapshot's own clock like
 * isRecordFreshForDisplay, so the area counts match the city count. Mirrors
 * the API's isFreshTelemetryTime (controllers/analytics/shared.js).
 */
export const FRESH_TELEMETRY_WINDOW_MS = 60 * 60 * 1000;

export const freshTelemetrySinceMs = (nowMs = Date.now()) => nowMs - FRESH_TELEMETRY_WINDOW_MS;

export const isFreshTelemetry = (device, nowMs = null) => {
  const heardMs = getHeartbeatTimeMs(device);
  if (!Number.isFinite(heardMs)) return false;
  const evaluatedAtMs = Date.parse(device?.status_evaluated_at || '');
  const referenceMs = Number.isFinite(nowMs)
    ? nowMs
    : Number.isFinite(evaluatedAtMs)
      ? evaluatedAtMs
      : Date.now();
  return !isAheadOfClock(heardMs, referenceMs) && heardMs > freshTelemetrySinceMs(referenceMs);
};

/**
 * Whether this lantern's own timetable says it should be lit right now.
 *
 * Mirrors the API's isExpectedLanternOn: an explicit expectation on the record
 * wins, so a group on a later profile is judged by its own schedule; a record
 * that carries none falls back to the default operating window.
 */
export const isLanternExpectedOn = (device = {}, at = Date.now()) => {
  for (const key of ['expected_lantern_on', 'expected_on', 'should_be_on']) {
    const value = device?.[key];
    if (value === true) return true;
    if (value === false) return false;
  }
  const expectedState = normalizeStatusToken(device?.lantern_expected_state);
  if (expectedState === 'ON') return true;
  if (expectedState === 'OFF') return false;
  const expectedPwm = device?.lantern_expected_pwm;
  if (expectedPwm !== null && expectedPwm !== undefined && String(expectedPwm).trim() !== '') {
    const parsed = Number(expectedPwm);
    if (Number.isFinite(parsed)) return parsed > 0;
  }
  const hour = malaysiaHourFraction(at);
  if (hour === null) return true;
  return isWithinHourWindow(hour, OPERATION_WINDOW_START_HOUR, OPERATION_WINDOW_END_HOUR);
};

/**
 * Whether the clock is inside the daytime detection window: past the morning
 * reset and before the night window opens -- i.e. it is daylight, nothing is
 * commanded on, and the only lit lantern worth reporting is a day burner.
 *
 * The end bound is the day-burner window's own 18:00, not the timetable's
 * 19:00. 18:00-18:59 belongs to the night: a lantern that lights early and
 * then goes quiet keeps its ON through that hour instead of being zeroed for
 * an hour and lit again at 19:00. So the two detection windows tile the day
 * with no gap and no overlap -- 18:00-08:59 reads ON/OFF/fault, 09:00-17:59
 * reads day burners.
 */
export const isPastOperatingWindowReset = (at = Date.now()) => {
  const hour = malaysiaHourFraction(at);
  if (hour === null) return false;
  return isWithinHourWindow(hour, POST_WINDOW_RESET_HOUR, DAY_BURNER_WINDOW_END_HOUR);
};

/**
 * The most recent morning reset as a timestamp: today's 09:00 Malaysia once
 * the clock is past it, yesterday's before that. Malaysia keeps no DST, so
 * this is arithmetic on the hour-of-day and needs no calendar.
 */
const lastMorningResetMs = (at = Date.now()) => {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  const hour = malaysiaHourFraction(ms);
  if (hour === null) return null;
  const hoursSinceReset = (hour - POST_WINDOW_RESET_HOUR + 24) % 24;
  return ms - hoursSinceReset * 60 * 60 * 1000;
};

/**
 * Whether a morning reset has passed since this reading was taken -- i.e. the
 * reading belongs to an operating window that has since been closed out.
 *
 * This is the latch, and it is what makes the reset a reset. Gated on the
 * clock alone, the morning reset was a state the day passed through rather
 * than an event: node 0148, silent since 06:10, read OFF all through the
 * daylight hours and then came back ON at 19:00 when the next window opened,
 * still standing on the same 18-hour-old heartbeat. Once a 09:00 has gone by
 * with nothing reported, only a new heartbeat can light that lantern again.
 *
 * A reading with no usable timestamp counts as crossed: there is no window it
 * can be shown to belong to. (In practice retention has already answered
 * OFFLINE for those before this is reached.)
 */
export const hasCrossedMorningReset = (readingMs, at = Date.now()) => {
  if (!Number.isFinite(readingMs)) return true;
  const boundary = lastMorningResetMs(at);
  return boundary === null ? false : readingMs < boundary;
};

/**
 * When the next morning reset falls, for callers that cache a classification
 * and need to know when it can go stale. A retained lit state is one of the
 * few answers here that changes without any new data arriving, so a cache
 * keyed only on heartbeat deadlines would hold last night's ON straight
 * through 09:00 in a tab left open.
 */
export const nextMorningResetMs = (at = Date.now()) => {
  const boundary = lastMorningResetMs(at);
  return boundary === null ? null : boundary + 24 * 60 * 60 * 1000;
};

const POST_WINDOW_RESET_LIT_STATES = new Set(['ON', 'DIM']);

/**
 * The evening switch-on hold (user rule, 2026-10-07): no lantern is shown lit
 * before the 19:00 switch-on. From 19:00 its latest reading decides as before,
 * so a lantern that lit at 18:53 shows ON at 19:00 with no new heartbeat.
 *
 * S3 feeders are energised from about 18:43 and some lamps light as soon as
 * mains arrives (8F17/8F1B lit themselves at 18:53 on 6 Oct with no GPS time
 * fix; 9917 drew lamp load at 121 V). Mirrors the API's
 * isBeforeEveningSwitchOn: 18:00 (where the daytime window ends) to 19:00.
 */
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Hours since Malaysia midnight, by arithmetic rather than a Date: this runs
// for every lantern of every classification pass.
const malaysiaHourOfDay = (ms) =>
  ((((ms + MALAYSIA_UTC_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS) / HOUR_MS;

export const isBeforeEveningSwitchOn = (at = Date.now()) => {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return false;
  const hour = malaysiaHourOfDay(ms);
  return hour >= DAY_BURNER_WINDOW_END_HOUR && hour < OPERATION_WINDOW_START_HOUR;
};

/**
 * When the hold next starts or ends. Both change a lantern's state with no new
 * data arriving, so the classification caches carry it as a deadline, as they
 * do the morning reset.
 */
export const nextEveningSwitchBoundaryMs = (at = Date.now()) => {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return null;
  const malaysiaMidnight = ms - malaysiaHourOfDay(ms) * HOUR_MS;
  return [0, 24]
    .flatMap((day) =>
      [DAY_BURNER_WINDOW_END_HOUR, OPERATION_WINDOW_START_HOUR].map(
        (hour) => malaysiaMidnight + (day + hour) * HOUR_MS,
      ),
    )
    .filter((boundary) => boundary > ms)
    .reduce((earliest, boundary) => Math.min(earliest, boundary), Infinity);
};

const SWITCH_ON_HELD_STATES = { on: 'ON', dim: 'DIM', ON: 'ON', DIM: 'DIM' };

/**
 * Applied last, to every display state this module hands out.
 *
 * Before 19:00 a lit result reads OFF. The switch-on carry-over is exempt: the
 * API only sets it once the node's own switch-on has passed.
 *
 * From 19:00, a lantern the API held when this snapshot was built (it sends
 * the held state as `switch_on_state`) is shown with that state straight away,
 * instead of OFF until the next refetch. Only in the first hour, only while the
 * record's own reading still shows lamp load, and the next snapshot replaces it.
 */
// Which part of the evening a moment falls in: 'hold' (18:00-18:59),
// 'switch_on' (19:00-19:59) or null. Cached for the span it holds over, since
// the hold runs for every lantern of every classification pass and the answer
// only changes at 18:00, 19:00 and 20:00.
let eveningSpan = { from: 0, until: 0, phase: null };
const eveningPhase = (ms) => {
  if (ms >= eveningSpan.from && ms < eveningSpan.until) return eveningSpan.phase;
  const midnight = ms - malaysiaHourOfDay(ms) * HOUR_MS;
  const holdStart = midnight + DAY_BURNER_WINDOW_END_HOUR * HOUR_MS;
  const switchOn = midnight + OPERATION_WINDOW_START_HOUR * HOUR_MS;
  const switchOnHourEnd = switchOn + HOUR_MS;
  if (ms < holdStart) eveningSpan = { from: midnight, until: holdStart, phase: null };
  else if (ms < switchOn) eveningSpan = { from: holdStart, until: switchOn, phase: 'hold' };
  else if (ms < switchOnHourEnd)
    eveningSpan = { from: switchOn, until: switchOnHourEnd, phase: 'switch_on' };
  else eveningSpan = { from: switchOnHourEnd, until: midnight + 24 * HOUR_MS, phase: null };
  return eveningSpan.phase;
};

export const applyEveningSwitchOnHold = (device = {}, result, at) => {
  // Display states here are already upper-case tokens. Most lanterns are OFF
  // with nothing held, and leave on the first two checks.
  const state = result?.state;
  const lit = state === 'ON' || state === 'DIM';
  const held = !lit && state === 'OFF' ? SWITCH_ON_HELD_STATES[device?.switch_on_state] : null;
  if ((!lit && !held) || device?.field_report_id) return result;
  const ms = at === undefined ? Date.now() : at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return result;
  const phase = eveningPhase(ms);
  if (lit) {
    if (phase !== 'hold' || device?.power_up_carry) return result;
    return { ...result, state: 'OFF', displayLabel: 'OFF', isSwitchOnHold: true };
  }
  if (phase !== 'switch_on') return result;
  // Lit by the engine's lamp band (engineLampBand.js), not a line of its own.
  if (!isLitByPower(device?.pwr ?? device?.power ?? device?.active_power)) return result;
  return { ...result, state: held, displayLabel: held, isPostWindowReset: false };
};

const RETAINED_ISSUE_STATES = new Set([
  'CRITICAL',
  'LANTERN_FAULT',
  'SUPPLY_FAULT',
  'DAY_BURNER',
  'NODE_FAULT',
  'SENSOR_FAULT',
  'BLACKOUT',
  'ASSET_FAULT',
]);

/**
 * The morning reset -- the second bound on retention, beside the age cap.
 *
 * Retention keeps a silent lantern's last state, which is right while the
 * window that state was observed in is still open: a lamp lit at 05:19 is
 * still lit at 05:30 whether or not its radio spoke. It stops being right once
 * that window has closed. Lanterns are commanded off during the day, so a
 * retained ON at 11:00 is not a state we still believe -- it is last night
 * reprinted, and it left lit lanterns all over the daytime map with
 * 17-hour-old heartbeats behind them.
 *
 * Three terms:
 *
 *   * nothing fresh has arrived to say otherwise -- a lantern genuinely
 *     reporting ON at 11:00 is a day burner, not a leftover, and is
 *     classified as one;
 *   * a 09:00 has passed since the reading was taken, so the window it
 *     belongs to has been closed out (hasCrossedMorningReset). This is what
 *     keeps the answer stable once given: the state does not come back at
 *     19:00 on the strength of a heartbeat from before the reset;
 * There is deliberately no exception for a lantern whose own timetable still
 * expects it lit. There used to be, for a group on a later profile -- but the
 * expectation columns are written with the row, not evaluated per instant, so
 * a lantern that went quiet at 07:10 carries last night's `expected_on: true,
 * expected_pwm: 100` into the morning with it. Measured at 09:15 on
 * 2026-09-15: 128 of the 145 lit-state records claimed expected-on, against
 * 215 in the whole 40,490-lantern fleet. The field meant to prove the
 * lantern's window was still open was the same leftover as the state it was
 * protecting, and it held 117 stale lanterns lit across the morning map.
 *
 * During the daytime window all stale/offline states reset to OFF. Outside
 * that window, the original retention rule still applies: only retained lit
 * states reset after the morning boundary, while night-time fault states are
 * preserved until fresh telemetry or the retention cap changes them.
 */
export const applyPostWindowLitStateReset = (device = {}, result, at = Date.now()) => {
  if (!result) return result;
  const daytime = isPastOperatingWindowReset(at);
  // Once the daytime window opens, no stale/offline node may carry any
  // night-time state into the view. This applies to retained ON, DIM and
  // fault states alike; daytime detection is reserved for current readings.
  if (
    daytime &&
    (result.isStale ||
      !isRecordFreshForDisplay(device) ||
      ['OFFLINE', 'UNKNOWN'].includes(normalizeStatusToken(result.state)))
  ) {
    return { ...result, state: 'OFF', displayLabel: 'OFF', isPostWindowReset: true };
  }
  if (!POST_WINDOW_RESET_LIT_STATES.has(normalizeStatusToken(result.state))) return result;
  if (!hasCrossedMorningReset(getHeartbeatTimeMs(device), at)) return result;
  return { ...result, state: 'OFF', displayLabel: 'OFF', isPostWindowReset: true };
};

// Apply the daytime rule after the live result is resolved. A normal R02/R03
// result from a current or cached path must never render as ON between 09:00
// and 17:59. A current reading is shown as DAY_BURNER only when it satisfies
// the documented R04 evidence; otherwise it is OFF for this window.
const applyDaytimeStatusWindow = (device, result, at = Date.now()) => {
  if (!result || !isPastOperatingWindowReset(at)) return result;
  if (!isRecordFreshForDisplay(device) || !isHeartbeatRecent(device) || result.isStale) {
    return { ...result, state: 'OFF', displayLabel: 'OFF', isPostWindowReset: true };
  }

  const state = normalizeStatusToken(result.state);
  if (!POST_WINDOW_RESET_LIT_STATES.has(state)) return result;
  if (isDayBurnerCondition(device)) {
    return {
      ...result,
      state: 'DAY_BURNER',
      displayLabel: 'DAY BURNER',
      ruleId: result.ruleId || 'R04',
    };
  }
  return { ...result, state: 'OFF', displayLabel: 'OFF', isPostWindowReset: true };
};

/**
 * The lantern's state, which is a statement about the lamp and never about
 * the radio.
 *
 * A silent controller normally retains the state its last valid heartbeat
 * produced and is tagged `isStale`. During the daytime window the display
 * projection intentionally overrides that retained state to OFF so a stale
 * night-time result cannot appear as current operation.
 */
/*
 * Out of service: the field team found this lantern broken on site and an
 * operator marked it (an open field report; the overview stamps its id on the
 * point). The API already resolves it to OFF with the out_of_service reason,
 * but the browser re-classifies a fresh record from its rule fields, which
 * would bring back the fault the report replaces. So both entry points below
 * answer it first, before any live or retained classification.
 */
export const isLanternOutOfService = (device) => Boolean(device?.field_report_id);

const outOfServiceDisplayState = (device) => {
  const isFresh = isRecordFreshForDisplay(device);
  return {
    state: 'OFF',
    displayLabel: 'OUT OF SERVICE',
    isOutOfService: true,
    isStale: !isFresh,
    isFresh,
  };
};

/*
 * For an audience that does not see controller/sensor diagnostics (the DBKL
 * role, see utils/mapAudience.js), a lantern whose state is one of those is
 * shown by its own reading instead -- ON, DIM or OFF, under the same daytime
 * and morning-reset rules as any healthy lantern. Every state this module
 * hands out passes through here, so the markers, the panels' counts and the
 * drawer all agree.
 */
const withoutHiddenDiagnostic = (device, result) => {
  if (!result || areMapDiagnosticsVisible() || !MAP_DIAGNOSTIC_STATES.has(result.state))
    return result;
  const reported = getBackendLampState(device);
  const lampState = ['ON', 'DIM', 'OFF'].includes(reported)
    ? reported
    : ['ON', 'DIM', 'OFF'].includes(getLampState(device))
      ? getLampState(device)
      : 'OFF';
  const plain = { ...result, state: lampState, displayLabel: lampState, ruleId: '' };
  return result.isStale
    ? applyPostWindowLitStateReset(device, plain)
    : applyDaytimeStatusWindow(device, plain);
};

/*
 * A past night's R08 whose controller held the lamp off is the R17 it is
 * (utils/controllerFault.js): a NODE_FAULT shown with R17's id, so the
 * marker, the card's badge, the lists and the panel's Node fault row all name
 * the controller (user, 22 Oct: one meaning per rule). Live lanterns carry the
 * engine's own R17; R18 is a node fault by its own rule. Applied after the
 * audience filter on purpose: renaming a record must not hide it.
 */
const namedForController = (device, result) => {
  if (!result || result.state !== 'LANTERN_FAULT') return result;
  const ruleId = controllerRuleOf(device, result.ruleId);
  return ruleId
    ? {
        ...result,
        ruleId,
        isControllerFault: true,
      }
    : result;
};

/*
 * User rule 6 Nov 2026: every fault the system detects on a node is blamed
 * on the lantern ("all blame to lantern fault"). A controller or sensor fault
 * (R17, R18, R06, R07, R16, R19, R20 and a past night's R08 held off) is
 * shown, drawn and counted as a LANTERN FAULT -- its own rule id and name
 * stay, so the card still says what was seen. Node degraded (R05, R21, R22)
 * keeps its own row, and a day burner its own look. Node fault is only what
 * an operator reports by hand from the Field report tab (stateDimensions.js).
 */
const NODE_DEGRADED_RULES = new Set(['R05', 'R21', 'R22']);
const DETECTED_NODE_STATES = new Set(['NODE_FAULT', 'SENSOR_FAULT']);
export const isNodeDegradedRuleId = (ruleId) =>
  NODE_DEGRADED_RULES.has(
    String(ruleId || '')
      .trim()
      .toUpperCase(),
  );
const blamedOnLantern = (device, result) => {
  if (!result || !DETECTED_NODE_STATES.has(result.state)) return result;
  const ruleId = result.ruleId || device?.active_rule_id || device?.rule_id || '';
  if (isNodeDegradedRuleId(ruleId)) return result;
  return {
    ...result,
    state: 'LANTERN_FAULT',
    displayLabel: 'LANTERN FAULT',
    detectedOnNode: true,
  };
};

/*
 * Whether a lantern with a fault is lit -- its operating state, kept apart
 * from its health (user rule 2026-10-13). The live map's first layer inside an
 * area shows every lantern ON or OFF, a faulty one included, and draws fault
 * markers only once Fault is picked; so a fault needs its own ON/OFF, judged
 * from the reading behind it rather than from the rule that fired.
 *
 *   * A power cut (CRITICAL, BLACKOUT) has no mains, so the lamp is OFF.
 *   * Otherwise the measured lamp power decides, on the engine's lamp band
 *     (engineLampBand.js: lit from 15 W) -- the line the lamp-fault rule draws
 *     (a lamp switched on below 15 W is not lighting) and the night switch-on
 *     evidence uses. The
 *     controller's lamp state is not enough on its own: 24 R08 lanterns read
 *     lamp 'on' at under 15 W on 13 Oct, switched on and dark.
 *   * With no power reading, the controller's reported lamp state is all
 *     there is.
 *
 * Then the same clock rules as any lantern's reading: a retained lit state
 * resets at 09:00, in daytime only a current reading that is a day burner is
 * lit, and nothing is lit 18:00-18:59 (the evening switch-on hold). So a
 * faulty lantern can never be ON where a healthy one with the same reading
 * would be OFF.
 */
const NO_MAINS_ISSUE_STATES = new Set(['CRITICAL', 'BLACKOUT']);

const readingPowerW = (device) => {
  for (const value of [
    device?.pwr,
    device?.power,
    device?.active_power,
    device?.classification_evidence?.power_w,
  ]) {
    if (value === null || value === undefined || value === '') continue;
    const power = Number(value);
    if (Number.isFinite(power)) return power;
  }
  return NaN;
};

export const getFaultLanternOperatingState = (
  device = {},
  { issueState = '', isStale = false } = {},
) => {
  if (!device || NO_MAINS_ISSUE_STATES.has(issueState)) return 'OFF';
  const power = readingPowerW(device);
  let lit;
  if (Number.isFinite(power)) {
    lit = isLitByPower(power);
  } else {
    const lampState = getBackendLampState(device);
    lit = lampState === 'ON' || lampState === 'DIM';
  }
  if (!lit) return 'OFF';
  const reading = { state: 'ON', displayLabel: 'ON', isStale };
  const projected = applyEveningSwitchOnHold(
    device,
    isStale
      ? applyPostWindowLitStateReset(device, reading)
      : applyDaytimeStatusWindow(device, reading),
  );
  return ['ON', 'DIM', 'DAY_BURNER'].includes(projected?.state) ? 'ON' : 'OFF';
};

export const getLanternDisplayState = (device = {}) => {
  if (!device) {
    return isPastOperatingWindowReset()
      ? {
          state: 'OFF',
          displayLabel: 'OFF',
          isStale: true,
          isFresh: false,
          isPostWindowReset: true,
        }
      : { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true, isFresh: false };
  }
  if (isLanternOutOfService(device)) return outOfServiceDisplayState(device);

  if (isRecordFreshForDisplay(device)) {
    return applyEveningSwitchOnHold(
      device,
      blamedOnLantern(
        device,
        namedForController(
          device,
          withoutHiddenDiagnostic(
            device,
            applyDaytimeStatusWindow(device, {
              ...getStreetlightV2LiveStatus(device),
              isStale: false,
              isFresh: true,
            }),
          ),
        ),
      ),
    );
  }

  return getLastKnownLanternDisplayState(device);
};

/**
 * The retained last-known state, which is what every view now shows for a
 * lantern that has stopped reporting.
 *
 * Connectivity is reported separately (getLanternFreshness): a silent radio
 * does not change the lamp, so the ON/DIM/OFF/fault the last heartbeat
 * produced is preserved rather than rewritten to OFFLINE. The retention cap
 * is the one limit on that -- past `maxAgeMs` (2 days by default) a reading
 * is too old to be worth presenting as "last known" at all, and timestamp-less
 * telemetry never was.
 *
 * Every result is tagged `isStale: true`; callers de-emphasise those markers
 * rather than recolouring them.
 */
export const getLastKnownLanternDisplayState = (device = {}, options = {}) =>
  applyEveningSwitchOnHold(
    device,
    blamedOnLantern(
      device,
      namedForController(
        device,
        withoutHiddenDiagnostic(device, lastKnownLanternDisplayState(device, options)),
      ),
    ),
  );

const lastKnownLanternDisplayState = (
  device = {},
  { maxAgeMs = LAST_STATUS_RETENTION_MS, preserveDaytimeIssue = false } = {},
) => {
  // Every retained answer below leaves through here, so the morning reset is
  // applied once, in one place, rather than at each of the dozen returns.
  const stale = (result) => {
    const decorated = { ...result, isStale: true, isFresh: false };
    return preserveDaytimeIssue ? decorated : applyPostWindowLitStateReset(device, decorated);
  };
  if (!device) return stale({ state: 'OFFLINE', displayLabel: 'OFFLINE' });
  if (isLanternOutOfService(device)) return outOfServiceDisplayState(device);

  const timestamp = getHeartbeatTimeMs(device);
  // A reading stamped further ahead than a clock runs fast is a broken clock,
  // not a newer observation, and there is nothing trustworthy to retain from
  // it. The API rejects these the same way (isUsableObservationTime); without
  // the same test here the browser kept a fault the backend had already
  // dropped. One a second or two ahead is a node clock running fast.
  if (isAheadOfClock(timestamp)) {
    return stale({ state: 'OFFLINE', displayLabel: 'OFFLINE' });
  }
  const age = Number.isFinite(timestamp) ? Math.max(0, Date.now() - timestamp) : Infinity;
  if (Number.isFinite(maxAgeMs) && age >= maxAgeMs) {
    return stale({ state: 'OFFLINE', displayLabel: 'OFFLINE' });
  }

  // Called directly (not only via getLanternDisplayState) by the map, so a
  // record that is in fact current still resolves through the live path.
  // Calling getLanternDisplayState here would recurse.
  if (isHeartbeatRecent(device)) {
    const live = getStreetlightV2LiveStatus(device);
    return live
      ? { ...live, isStale: false, isFresh: true }
      : { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true, isFresh: false };
  }

  // The overview normalizer already resolved this record's last-known state,
  // under the same retention bound this function applies, and stamped it
  // `status_source`. Everything below reconstructs that answer from raw
  // provider fields, which is both slower and a second opinion nobody wants:
  // when the two drifted apart the city counters and the group drill-down
  // reported different ON figures for the same lanterns. Read the resolved
  // label instead -- one lookup rather than the whole chain, which is what
  // takes a city-wide classification pass from ~166ms to ~25ms.
  const authoritativeState = getAuthoritativeOverviewState(device);
  if (authoritativeState) {
    return stale({
      state: authoritativeState,
      displayLabel: authoritativeState.replaceAll('_', ' '),
      ruleId:
        String(device.active_rule_id || device.rule_id || '')
          .trim()
          .toUpperCase() || '',
    });
  }

  const health = getBackendHealthLabel(device);
  const faultCode = getBackendFaultCode(device, null);
  const domain = getBackendFaultDomain(device);
  const explicitPowerLoss =
    normalizeStatusToken(device?.supply_status) === 'POWER_LOSS' ||
    normalizeStatusToken(device?.power_loss_status) === 'ACTIVE' ||
    ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(
      normalizeStatusToken(device?.mains_status),
    ) ||
    ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(
      getAckCodeLabel(device),
    ) ||
    ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(
      normalizeStatusToken(device?.ack_code),
    ) ||
    ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(
      normalizeStatusToken(device?.status),
    ) ||
    ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(
      normalizeStatusToken(device?.final_status),
    ) ||
    ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(
      normalizeStatusToken(device?.secondary_status),
    );

  // Same authority rule for the retained last-known state as
  // stateFromBackendHealth: once V2 has judged a lantern, legacy power-cut
  // evidence never overrides it, whatever rule it holds. V2's own power loss
  // is R12 / R13, read below. The fleet heartbeat feed marks every E2
  // power_loss_status ACTIVE, the 07:00 scheduled supply-off included, and
  // merged over an R10 / R11 / R08 lantern it moved that lantern to
  // Individual supply loss on the map (30 Oct: 386 of Seputeh's).
  const v2LastKnown = getStreetlightRulePresentation(device);
  const hasV2Decision = hasStreetlightV2Authority(device);
  const hasClearedV2Decision = hasV2Decision && !(v2LastKnown.isActive && v2LastKnown.state);

  if (!hasV2Decision && (health === 'CRITICAL' || explicitPowerLoss)) {
    return stale({ state: 'CRITICAL', displayLabel: 'CRITICAL' });
  }
  if (v2LastKnown.isActive && v2LastKnown.state) {
    return stale({
      state: v2LastKnown.state,
      displayLabel: v2LastKnown.state.replaceAll('_', ' '),
      ruleId: v2LastKnown.ruleId || '',
    });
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
      return stale({
        state: clearedLampState,
        displayLabel: clearedLampState,
        ruleId: v2LastKnown.ruleId || '',
      });
    }
  }
  if (health === 'SUPPLY_FAULT') {
    return stale({ state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' });
  }
  if (health === 'FAULTY') {
    return stale({ state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' });
  }
  if (faultCode === 'DAY_BURNING_OBSERVED' || isDayBurnerCondition(device)) {
    return stale({ state: 'DAY_BURNER', displayLabel: 'DAY BURNER' });
  }
  if (
    health === 'NODE_FAULT' ||
    ['node', 'node_controller', 'controller', 'circuit'].includes(domain)
  ) {
    return stale({ state: 'NODE_FAULT', displayLabel: 'NODE FAULT' });
  }
  if (health === 'INCOMPLETE_TELEMETRY' || domain === 'telemetry') {
    return stale({ state: 'INCOMPLETE_TELEMETRY', displayLabel: 'INCOMPLETE TELEMETRY' });
  }
  if (health === 'SENSOR_FAULT' || domain === 'sensor') {
    return stale({ state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' });
  }

  // First MEANINGFUL token, not first truthy one. A provider that cannot say
  // what the lamp was doing reports the literal string 'unknown', and taking
  // the first truthy value let that shadow the resolved state sitting further
  // down the chain: the packed map points carry lamp_state 'unknown' next to
  // current_state 'on', so every retained-ON lantern in a group drill-down
  // resolved to OFFLINE (and then to a blue OFF marker) while the same
  // lantern counted as ON in the city and parliament rollups the backend
  // supplied. A record where every token is meaningless still falls through
  // to the lamp-state and OFFLINE branches below, which is the honest answer
  // for a lantern the engine has never been able to classify.
  const rawLastState = firstMeaningfulStatusToken([
    device?.last_status,
    device?.last_state,
    device?.selmos_reported_state,
    device?.selmos_latest_status?.final_status,
    device?.selmos_latest_status?.status,
    device?.latest_status?.final_status,
    device?.latest_status?.status,
    device?.latestStatus?.final_status,
    device?.latestStatus?.status,
    device?.latestHeartbeat?.lamp_state,
    device?.latestHeartbeat?.status,
    device?.heartbeat?.lamp_state,
    device?.heartbeat?.status,
    device?.derived_status,
    device?.lantern_actual_state,
    device?.actual_state,
    device?.lamp_state,
    device?.current_state,
    device?.status,
  ]);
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
  if (rawFaultState) return stale(rawFaultState);
  if (['ON', 'ACTIVE', 'NORMAL', '1'].includes(rawLastState)) {
    return stale({ state: 'ON', displayLabel: 'ON' });
  }
  if (['DIM', 'DIMMING'].includes(rawLastState)) {
    return stale({ state: 'DIM', displayLabel: 'DIM' });
  }
  if (['OFF', 'STANDBY', 'NORMAL_STANDBY', '0'].includes(rawLastState)) {
    return stale({ state: 'OFF', displayLabel: 'OFF' });
  }

  const lampState = getLampState(device);
  if (['ON', 'DIM', 'OFF'].includes(lampState)) {
    return stale({ state: lampState, displayLabel: lampState });
  }

  return stale({ state: 'OFFLINE', displayLabel: 'OFFLINE' });
};

// Issue icons use the last detected fault independently from the daytime
// operating-state projection. A stale fault is therefore still actionable on
// the map, while a stale ordinary ON/DIM result remains OFF after 09:00.
export const getLanternIssueState = (device = {}) => {
  const displayed = getLanternDisplayState(device);
  if (!displayed?.isStale) return displayed.state;

  const retained = getLastKnownLanternDisplayState(device, { preserveDaytimeIssue: true });
  return RETAINED_ISSUE_STATES.has(retained?.state) ? retained.state : displayed.state;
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

// Resolving a heartbeat time walks ~50 candidate field names and then parses
// a date, and the classifier asks for the same record's time three times over
// (freshness, retention, staleness). Records are treated as immutable here --
// a new reading arrives as a new object -- so the answer is memoized against
// the record itself. This is most of what a city-wide classification pass
// spends its time on.
const heartbeatTimeCache = new WeakMap();

const resolveHeartbeatTimeMs = (heartbeat) => {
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

export const getHeartbeatTimeMs = (heartbeat) => {
  if (!heartbeat) return NaN;
  if (typeof heartbeat !== 'object') return resolveHeartbeatTimeMs(heartbeat);

  const cached = heartbeatTimeCache.get(heartbeat);
  if (cached !== undefined) return cached;

  const resolved = resolveHeartbeatTimeMs(heartbeat);
  heartbeatTimeCache.set(heartbeat, resolved);
  return resolved;
};

/**
 * The next moment a lantern's classification can change with no new data, for
 * anything that caches one: the clock boundaries (09:00 morning reset, 18:00
 * and 19:00 evening hold) and its reading's own deadlines -- going stale, the
 * latest that can happen once the snapshot clock grace runs out
 * (isRecordFreshForDisplay), its retained state expiring, and a reading
 * stamped in the future becoming usable. Infinity when nothing is due.
 */
export const nextClassificationDeadlineMs = (device, at = Date.now()) => {
  let earliest = Math.min(
    nextMorningResetMs(at) ?? Infinity,
    nextEveningSwitchBoundaryMs(at) ?? Infinity,
  );
  const readingMs = getHeartbeatTimeMs(device);
  if (!Number.isFinite(readingMs)) return earliest;
  for (const deadline of [
    readingMs - DEVICE_CLOCK_AHEAD_TOLERANCE_MS,
    readingMs + LIGHT_VISION_OFFLINE_THRESHOLD_MS,
    readingMs + LIGHT_VISION_OFFLINE_THRESHOLD_MS + MAX_SNAPSHOT_CLOCK_GRACE_MS,
    readingMs + LAST_STATUS_RETENTION_MS,
  ]) {
    if (deadline > at && deadline < earliest) earliest = deadline;
  }
  return earliest;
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
  if (
    Number.isFinite(overviewTime) &&
    (!Number.isFinite(indexedTime) || indexedTime < overviewTime)
  ) {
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

  // A node clock a second or two fast is a reading of now (deviceClock.js).
  const age = Date.now() - timestamp;
  return !isAheadOfClock(timestamp) && age <= thresholdMs;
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
    heartbeat?.lantern_actual_state || heartbeat?.lamp_state,
  );
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';
  const explicit = normalizeStatusToken(heartbeat?.lantern_state || heartbeat?.current_state);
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
  switch (
    String(status || '')
      .trim()
      .toUpperCase()
  ) {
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
export const formatStatusLabel = (status = '') =>
  String(status || 'UNKNOWN')
    .toUpperCase()
    .replace(/_/g, ' ');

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
