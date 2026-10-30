import { getControllerFaultRuleId, shownRuleId } from './controllerFault.js';
import { areMapDiagnosticsVisible } from './mapAudience.js';
import { isLitByPower } from './engineLampBand.js';
import { getControlPathFaultRule } from './controlPathEvidence.js';
const normalizeToken = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();

export const STREETLIGHT_RULES = Object.freeze({
  R01: { label: 'Normal off', state: 'OFF', category: 'Normal', priority: 100, color: '#94a3b8' },
  R02: { label: 'Normal on', state: 'ON', category: 'Normal', priority: 100, color: '#22c55e' },
  R03: { label: 'Normal dim', state: 'DIM', category: 'Normal', priority: 100, color: '#eab308' },
  R04: {
    label: 'Day burner',
    state: 'DAY_BURNER',
    category: 'Schedule',
    priority: 30,
    color: '#fb923c',
  },
  // R05/R07 rank below the lamp and relay faults (35), as RULE_CATALOG does in
  // the API: a sensor fault no longer hides one (Node Fault Matrix, 19 Oct).
  // Node degraded since 29 Oct (device fault layer 3): 0 V with the zero-cross on.
  R05: {
    label: 'Voltage sensor failed',
    state: 'SENSOR_FAULT',
    category: 'Sensor',
    priority: 35,
    color: '#fde047',
    nodeDegraded: true,
  },
  R06: {
    label: 'GPS time failed',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 40,
    color: '#c084fc',
  },
  R07: {
    label: 'ZCD sensor fault',
    state: 'SENSOR_FAULT',
    category: 'Sensor',
    priority: 35,
    color: '#fde047',
  },
  R08: {
    label: 'Lantern fault while on',
    state: 'LANTERN_FAULT',
    category: 'Lantern',
    priority: 20,
    color: '#ff4d61',
  },
  R09: {
    label: 'Lantern fault while dimmed',
    state: 'LANTERN_FAULT',
    category: 'Lantern',
    priority: 20,
    color: '#ff4d61',
  },
  // Under-voltage is a warning, not a fault. `state` is what the map paints
  // and what FAULT_ISSUE_STATES matches, so it must not name a fault state --
  // a lantern on a sagging supply keeps whatever ON/OFF state its own reading
  // gives it and carries this as a warning beside it. Kept in step with
  // RULE_CATALOG.R10 in the API.
  R10: {
    label: 'Under-voltage',
    state: 'UNDER_VOLTAGE',
    category: 'Supply warning',
    priority: 60,
    color: '#f59e0b',
    isWarning: true,
  },
  R11: {
    label: 'High voltage',
    state: 'SUPPLY_FAULT',
    category: 'Supply',
    priority: 10,
    color: '#60a5fa',
  },
  R12: {
    label: 'Power loss',
    state: 'CRITICAL',
    category: 'Supply',
    priority: 5,
    color: '#ff334e',
  },
  R13: { label: 'Blackout', state: 'BLACKOUT', category: 'Supply', priority: 1, color: '#a78bfa' },
  R14: {
    label: 'Asset event',
    state: 'ASSET_FAULT',
    category: 'Asset',
    priority: 20,
    color: '#f472b6',
  },
  R15: {
    label: 'AC unstable / flicker',
    state: 'SUPPLY_FAULT',
    category: 'Power quality',
    priority: 20,
    color: '#60a5fa',
  },
  // Workbook R16: the current sensor itself failed, so whether the lamp
  // lights cannot be read -- drawn as the unknown state it leaves.
  R16: {
    label: 'Current sensor fault',
    state: 'INCOMPLETE_TELEMETRY',
    category: 'Sensor',
    priority: 40,
    color: '#9ca3af',
  },
  // Workbook R18, control stuck ON: the controller's (Node Degraded), not the
  // lamp's -- one meaning per rule (user, 22 Oct).
  R18: {
    label: 'Control stuck ON',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 20,
    color: '#c084fc',
  },
  // Commanded ON and dark, with the node reporting its OFF output held and
  // neither ON nor DIM driven: the controller never switched the lamp, so it
  // is a node fault, not a lantern one. Kept in step with RULE_CATALOG.R17.
  R17: {
    label: 'Lamp failed to turn on',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 20,
    color: '#c084fc',
  },
  // Workbook R19: voltage and zero-cross sensors both failed; the lamp still
  // works and its state is read from the current. R20: the control and the
  // current sensor both failed, so the lamp's state is unknown.
  R19: {
    label: 'Voltage and zero-cross sensors fault',
    state: 'SENSOR_FAULT',
    category: 'Sensor',
    priority: 35,
    color: '#fde047',
  },
  R20: {
    label: 'Controller and current sensor fault',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 20,
    color: '#c084fc',
  },
  // Node Degraded (user, 27 Oct): the node reports its command failed, but
  // the lamp did what it was told. Drawn as the node problem (NODE_FAULT);
  // a warning in severity, counted on its own panel row and night line.
  // Kept in step with RULE_CATALOG.R21 / R22 in the API.
  R21: {
    label: 'Node degraded (ON reported failed)',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 45,
    color: '#c084fc',
    nodeDegraded: true,
  },
  R22: {
    label: 'Node degraded (OFF reported failed)',
    state: 'NODE_FAULT',
    category: 'Controller',
    priority: 45,
    color: '#c084fc',
    nodeDegraded: true,
  },
});

export const normalizeStreetlightRuleId = (value) => {
  const token = normalizeToken(value);
  return Object.hasOwn(STREETLIGHT_RULES, token) ? token : '';
};

export const mapLegacyWarningToV2Rule = (warningText) => {
  if (!warningText) return null;
  const upper = String(warningText).trim().toUpperCase();

  // Direct rule token match
  const ruleMatch = upper.match(/\b(R0[1-9]|R1[0-7])\b/);
  if (ruleMatch && STREETLIGHT_RULES[ruleMatch[1]]) {
    return { ruleId: ruleMatch[1], ...STREETLIGHT_RULES[ruleMatch[1]] };
  }

  if (
    upper.includes('FAILED TO TURN OFF') ||
    upper.includes('FAILED_TO_TURN_OFF') ||
    upper.includes('DAY BURNER') ||
    upper.includes('DAY_BURNER') ||
    upper.includes('DAYBURN')
  ) {
    return { ruleId: 'R04', ...STREETLIGHT_RULES.R04 };
  }

  if (
    upper.includes('HIGH VOLTAGE') ||
    upper.includes('HIGH_VOLTAGE') ||
    upper.includes('OVER VOLTAGE') ||
    upper.includes('OVER_VOLTAGE')
  ) {
    return { ruleId: 'R11', ...STREETLIGHT_RULES.R11 };
  }

  if (
    upper.includes('LOW VOLTAGE') ||
    upper.includes('LOW_VOLTAGE') ||
    upper.includes('UNDER VOLTAGE') ||
    upper.includes('UNDER_VOLTAGE')
  ) {
    return { ruleId: 'R10', ...STREETLIGHT_RULES.R10 };
  }

  if (upper.includes('ZCD') || upper.includes('ZERO CROSSING') || upper.includes('ZERO_CROSSING')) {
    return { ruleId: 'R07', ...STREETLIGHT_RULES.R07 };
  }

  if (upper.includes('VOLTAGE SENSOR') || upper.includes('AC VOLTAGE SENSOR')) {
    return { ruleId: 'R05', ...STREETLIGHT_RULES.R05 };
  }

  if (
    upper.includes('GPS') ||
    upper.includes('TIME_FIX') ||
    upper.includes('TIME FIX') ||
    upper.includes('NODE FAULT') ||
    upper.includes('NODE_FAULT') ||
    upper.includes('CONTROLLER')
  ) {
    return { ruleId: 'R06', ...STREETLIGHT_RULES.R06 };
  }

  if (
    upper.includes('LANTERN FAULT') ||
    upper.includes('LANTERN_FAULT') ||
    upper.includes('LAMP FAULT') ||
    upper.includes('LAMP_FAULT') ||
    upper.includes('LIGHT FAULT') ||
    upper.includes('LIGHT_FAULT') ||
    upper.includes('FAILED TO TURN ON') ||
    upper.includes('FAILED_TO_TURN_ON') ||
    upper.includes('OPEN CIRCUIT')
  ) {
    return { ruleId: 'R08', ...STREETLIGHT_RULES.R08 };
  }

  if (upper.includes('BLACKOUT')) {
    return { ruleId: 'R13', ...STREETLIGHT_RULES.R13 };
  }

  if (
    upper.includes('POWER LOSS') ||
    upper.includes('POWER_LOSS') ||
    upper.includes('POWER CUT') ||
    upper.includes('POWER_CUT') ||
    upper.includes('FEEDER') ||
    upper === 'E2' ||
    /\bE2\b/.test(upper) ||
    upper.includes('AC_LOSS') ||
    upper.includes('AC_MISSING')
  ) {
    return { ruleId: 'R12', ...STREETLIGHT_RULES.R12 };
  }

  if (upper.includes('FLICKER') || upper.includes('AC UNSTABLE')) {
    return { ruleId: 'R15', ...STREETLIGHT_RULES.R15 };
  }

  return null;
};

export const parseAndFormatV2Rules = (warningText) => {
  if (!warningText) return { ruleIds: [], formatted: 'Operational warning', primaryRule: null };
  const parts = String(warningText)
    .split(/·|,|\/|\+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const foundRules = [];
  const seenRuleIds = new Set();

  parts.forEach((part) => {
    const matched = mapLegacyWarningToV2Rule(part);
    if (matched && !seenRuleIds.has(matched.ruleId)) {
      seenRuleIds.add(matched.ruleId);
      foundRules.push(matched);
    }
  });

  if (!foundRules.length) {
    const wholeMatched = mapLegacyWarningToV2Rule(warningText);
    if (wholeMatched) {
      foundRules.push(wholeMatched);
      seenRuleIds.add(wholeMatched.ruleId);
    }
  }

  if (!foundRules.length) {
    return {
      ruleIds: [],
      formatted: String(warningText).trim(),
      primaryRule: null,
    };
  }

  foundRules.sort((a, b) => (a.priority || 100) - (b.priority || 100));

  const ruleIds = foundRules.map((r) => r.ruleId);
  const formatted = foundRules.map((r) => `${r.ruleId} · ${r.label}`).join(' · ');

  return {
    ruleIds,
    formatted,
    primaryRule: foundRules[0],
  };
};

export const getStreetlightRulePresentation = (record = {}) => {
  const lifecycle = normalizeToken(record.lifecycle_status || record.rule_status || record.status);
  const activeRuleId = normalizeStreetlightRuleId(record.active_rule_id);
  const candidateRuleId = normalizeStreetlightRuleId(record.candidate_rule_id);
  const reportedRuleId = normalizeStreetlightRuleId(record.rule_id || record.primary_rule_id);
  const isActive = lifecycle === 'ACTIVE' && Boolean(activeRuleId);
  const isCandidate = lifecycle === 'CANDIDATE' && Boolean(candidateRuleId || reportedRuleId);
  const ruleId = isActive
    ? activeRuleId
    : isCandidate
      ? candidateRuleId || reportedRuleId
      : reportedRuleId;
  const rule = ruleId ? STREETLIGHT_RULES[ruleId] : null;
  // A past night's R08 whose controller held the lamp off is shown as the R17
  // it is (utils/controllerFault.js): R17's name, category and colour. `state`
  // stays the engine's: the lantern state pipeline renames it after the
  // audience filter (lanternStatus.js).
  const controllerRuleId = rule ? getControllerFaultRuleId(record, ruleId) : null;
  const controller = controllerRuleId
    ? {
        label: STREETLIGHT_RULES.R17.label,
        category: STREETLIGHT_RULES.R17.category,
        color: STREETLIGHT_RULES.R17.color,
      }
    : null;

  return {
    ruleId,
    activeRuleId,
    candidateRuleId,
    lifecycle,
    isActive,
    isCandidate,
    isNormal: lifecycle === 'NORMAL' || ['R01', 'R02', 'R03'].includes(ruleId),
    // A warning rule is ACTIVE in the engine but is not a fault: the lantern
    // keeps its own ON/OFF state and this is reported beside it. Only R10
    // under-voltage today; see STREETLIGHT_RULES.
    isWarning: Boolean(isActive && rule?.isWarning),
    warningRuleId: isActive && rule?.isWarning ? activeRuleId : null,
    warningLabel: isActive && rule?.isWarning ? rule.label : null,
    state: isActive ? rule?.state || null : null,
    label:
      controller?.label ||
      rule?.label ||
      String(record.fault_code || '').trim() ||
      'No classified rule',
    category:
      controller?.category ||
      rule?.category ||
      String(record.rule_category || '').trim() ||
      'Unknown',
    color: controller?.color || rule?.color || '#94a3b8',
    isControllerFault: Boolean(controller),
    authority: String(record.classification_authority || '').trim(),
  };
};

/**
 * The single presentation contract for "what does the rule engine currently
 * say about this lantern". The hover popup and the details drawer both read
 * it, so the two can never disagree about the same record.
 *
 * The case that made them disagree: when a lantern goes stale the engine can
 * no longer evaluate it, so it downgrades the lifecycle from ACTIVE to UNKNOWN
 * while still shipping the rule it last held (node 7D13 arrives as
 * lifecycle_status UNKNOWN + active_rule_id R18, last seen 7h ago). The popup
 * printed that retained "R18 · Relay stuck closed" and read as a live fault;
 * the drawer collapsed everything that was not ACTIVE/CANDIDATE into "NORMAL"
 * and claimed the opposite. Both were wrong in the same way: a lantern the
 * engine cannot evaluate has not been cleared, and its last rule is history
 * rather than a current finding. `isRetained` is what says so.
 */
export const getRuleStatePresentation = (record = {}, stateInfo = null) => {
  const rule = getStreetlightRulePresentation(record);
  const displayState = String(stateInfo?.state || '');

  if (rule.isCandidate) {
    return {
      ...rule,
      ruleState: 'PENDING CONFIRMATION',
      isCurrent: true,
      isRetained: false,
      tone: 'pending',
    };
  }
  if (rule.isActive) {
    return { ...rule, ruleState: 'ACTIVE', isCurrent: true, isRetained: false, tone: 'active' };
  }
  // A NORMAL decision is a real clearance and outranks staleness: the engine
  // did evaluate this lantern and found nothing to report.
  if (rule.isNormal) {
    return { ...rule, ruleState: 'NORMAL', isCurrent: true, isRetained: false, tone: 'normal' };
  }

  const isUnevaluatable =
    record?.__mapStale === true ||
    ['OFFLINE', 'UNKNOWN'].includes(displayState) ||
    ['', 'UNKNOWN'].includes(rule.lifecycle);
  if (isUnevaluatable) {
    return {
      ...rule,
      ruleState: rule.lifecycle || 'UNKNOWN',
      isCurrent: false,
      isRetained: Boolean(rule.ruleId),
      tone: 'unknown',
    };
  }
  return { ...rule, ruleState: 'NORMAL', isCurrent: true, isRetained: false, tone: 'normal' };
};

export const hasStreetlightV2Authority = (record = {}) =>
  String(record.classification_authority || '')
    .trim()
    .toLowerCase() === 'streetlight_rule_engine_v2' ||
  Boolean(
    normalizeStreetlightRuleId(record.active_rule_id) ||
      normalizeStreetlightRuleId(record.candidate_rule_id) ||
      normalizeStreetlightRuleId(record.rule_id),
  );

export const hasExplicitStreetlightV2Authority = (record = {}) =>
  String(record.classification_authority || '')
    .trim()
    .toLowerCase() === 'streetlight_rule_engine_v2';

/**
 * The only status contract the live map may render for fresh telemetry.
 * Faults require an ACTIVE V2 rule, candidates remain visibly pending, and
 * normal electrical states require a NORMAL V2 R01/R02/R03 decision. Raw
 * power, dim values and legacy fault labels are evidence, not classification.
 */
// The analytics overview endpoint resolves one authoritative live status per
// lantern and ships it as `status`. Draft5 Lantern Faulty Classification §1.1
// makes that the single classification authority: "the frontend must not
// duplicate fault-classification logic". Re-deriving a state here from the same
// telemetry is what let the full-map counters (which read the backend summary)
// and the parliament counters (which classified in the browser) disagree about
// the same lantern. When the authoritative label is present, display it.
export const OVERVIEW_STATUS_SOURCE = 'analytics_overview_v2';

const OVERVIEW_STATUS_DISPLAY_STATES = {
  on: 'ON',
  dim: 'DIM',
  off: 'OFF',
  offline: 'OFFLINE',
  unknown: 'UNKNOWN',
  day_burning: 'DAY_BURNER',
  day_burner: 'DAY_BURNER',
  faulty: 'LANTERN_FAULT',
  lantern_fault: 'LANTERN_FAULT',
  supply_fault: 'SUPPLY_FAULT',
  power_loss: 'CRITICAL',
  blackout: 'CRITICAL',
  critical: 'CRITICAL',
  node_fault: 'NODE_FAULT',
  sensor_fault: 'SENSOR_FAULT',
  asset_fault: 'ASSET_FAULT',
  incomplete_telemetry: 'INCOMPLETE_TELEMETRY',
};

// Only a record stamped by the overview normalizer carries an authoritative
// label. Other feeds (device lists, realtime heartbeats) also have a `status`
// field, but theirs is a raw vendor token that must still be classified.
export const getAuthoritativeOverviewState = (record = {}) => {
  if (!record || record.status_source !== OVERVIEW_STATUS_SOURCE) return null;
  return (
    OVERVIEW_STATUS_DISPLAY_STATES[
      String(record.status || '')
        .trim()
        .toLowerCase()
    ] || null
  );
};

const readRecordNumber = (record, keys) => {
  for (const key of keys) {
    const value = record?.[key];
    if (value === null || value === undefined || value === '') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

/**
 * The warning a lantern is carrying, if any, independent of its state.
 *
 * Warnings and faults are different things: a fault is a dispatchable
 * condition and paints the lantern red, a warning is worth knowing about a
 * lantern that is otherwise doing its job. Reading the rule catalog rather
 * than a hardcoded id, so adding a second warning rule needs no changes here.
 */
export const getStreetlightRuleWarning = (record = {}) => {
  // The DBKL role sees no warnings (utils/mapAudience.js).
  if (!areMapDiagnosticsVisible()) return null;
  const declared = normalizeStreetlightRuleId(record?.warning_rule_id);
  const ruleId = declared || getStreetlightRulePresentation(record).warningRuleId;
  if (!ruleId) return null;
  const rule = STREETLIGHT_RULES[ruleId];
  if (!rule?.isWarning) return null;
  return { ruleId, label: rule.label, color: rule.color, category: rule.category };
};

/**
 * Whether this record's supply is de-energised on schedule rather than cut.
 *
 * Reads the lantern's own expectation, never the clock, so a group on a
 * different profile is handled correctly. Deliberately requires an explicit
 * "expected off": a record that carries no expectation is treated as one that
 * should be lit, so a real outage is never hidden by missing schedule data.
 */
/*
 * What the live map shows for a lantern record: the rule engine's verdict,
 * never one of the browser's own.
 *
 *   1. The overview's resolved status, the API's.
 *   2. An ACTIVE fault rule (a warning travels beside the state instead).
 *   3. A NORMAL R01 / R02 / R03 verdict.
 *   4. A record no verdict covers (a heartbeat history row, a reading newer
 *      than its rule row): the lamp lit or dark by its own reading, on the
 *      engine's lamp band (engineLampBand.js). Never a fault.
 *
 * Until 23 Oct this re-judged readings itself, ahead of the engine's verdict:
 * a supply fault, a power loss or a voltage-sensor fault from the raw voltage
 * (its own 120 / 206 / 260 V rows), a day burner and a "won't switch off" from
 * copies of the R04 and R18 rows, and ON / OFF on the retired V2 engine's
 * 10 W line -- so the map could show a fault the engine never raised, or call
 * a lamp the engine read as dark lit.
 */
const POWER_KEYS = ['pwr', 'power', 'active_power', 'powerW', 'power_consumption'];

const lampFromReading = (record, presentation) => {
  const power = readRecordNumber(record, POWER_KEYS);
  const reported = normalizeToken(
    record.lantern_actual_state || record.lamp_state || record.actual_state,
  );
  const dimmed = normalizeToken(record.effective_command) === 'DIM' || reported === 'DIM';
  let state;
  if (power !== null) state = isLitByPower(power) ? (dimmed ? 'DIM' : 'ON') : 'OFF';
  else if (['ON', 'DIM', 'OFF'].includes(reported)) state = reported;
  else state = 'OFF';
  return {
    state,
    displayLabel: state,
    ruleId: presentation.ruleId || null,
    lifecycle:
      presentation.lifecycle ||
      (hasExplicitStreetlightV2Authority(record) ? 'NORMAL' : 'RAW_OPERATIONAL'),
    isConfirmed: presentation.lifecycle === 'NORMAL',
  };
};

export const getStreetlightV2LiveStatus = (record = {}) => {
  const presentation = getStreetlightRulePresentation(record);

  // A confirmed NORMAL overview can miss a control-path failure when its
  // latest heartbeat already contains the matrix evidence. Surface R17 from
  // that fresh reading so the map, device-fault filters, and drawer agree.
  // Other active engine faults remain authoritative.
  const controlPathRule = getControlPathFaultRule(record);
  if (
    controlPathRule &&
    !presentation.isActive &&
    !presentation.isCandidate &&
    (!presentation.ruleId || presentation.isNormal)
  ) {
    return {
      state: STREETLIGHT_RULES[controlPathRule].state,
      displayLabel: STREETLIGHT_RULES[controlPathRule].state.replaceAll('_', ' '),
      ruleId: controlPathRule,
      lifecycle: 'ACTIVE',
      isConfirmed: true,
      isTelemetryContradiction: true,
    };
  }

  const authoritativeState = getAuthoritativeOverviewState(record);
  if (authoritativeState) {
    return {
      state: authoritativeState,
      displayLabel: authoritativeState.replaceAll('_', ' '),
      ruleId:
        presentation.lifecycle === 'ACTIVE'
          ? presentation.activeRuleId || presentation.ruleId
          : presentation.ruleId,
      lifecycle: presentation.lifecycle || 'NORMAL',
      isConfirmed: true,
      isAuthoritative: true,
    };
  }
  // A warning is skipped here on purpose. Its rule is ACTIVE, but returning
  // its state would make it the lantern's displayed state -- and since
  // UNDER_VOLTAGE is neither lit nor a counted fault, the map's three-status
  // projection would render a lit lantern as a blue OFF one. Fall through to
  // the normal projection below and let the warning travel separately.
  if (presentation.lifecycle === 'ACTIVE' && presentation.activeRuleId && !presentation.isWarning) {
    const state = STREETLIGHT_RULES[presentation.activeRuleId]?.state;
    if (state) {
      return {
        state,
        displayLabel: state.replaceAll('_', ' '),
        ruleId: presentation.activeRuleId,
        lifecycle: 'ACTIVE',
        isConfirmed: true,
      };
    }
  }
  const normalRuleId = normalizeStreetlightRuleId(
    record.rule_id || record.primary_rule_id || record.active_rule_id,
  );
  if (presentation.lifecycle === 'NORMAL' && ['R01', 'R02', 'R03'].includes(normalRuleId)) {
    const state = STREETLIGHT_RULES[normalRuleId].state;
    return {
      state,
      displayLabel: state,
      ruleId: normalRuleId,
      lifecycle: 'NORMAL',
      isConfirmed: true,
    };
  }
  return lampFromReading(record, presentation);
};

export const getStreetlightRuleLabel = (ruleId) =>
  STREETLIGHT_RULES[normalizeStreetlightRuleId(ruleId)]?.label || 'Unknown rule';

// The rule's name for this lantern: a past R08 whose controller held the lamp
// off is named as the R17 it is (utils/controllerFault.js).
export const getStreetlightRuleLabelFor = (record, ruleId) =>
  getStreetlightRuleLabel(shownRuleId(record, normalizeStreetlightRuleId(ruleId)));
