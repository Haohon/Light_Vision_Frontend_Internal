const normalizeToken = (value) => String(value ?? '').trim().toUpperCase();

const finiteNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const malaysiaHour = (value) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return null;
  const local = new Date(timestamp + 8 * 60 * 60 * 1000);
  return local.getUTCHours() + local.getUTCMinutes() / 60 + local.getUTCSeconds() / 3600;
};

const hasDayBurnerEvidence = (record = {}, evidence = {}) => {
  const value = (keys) => {
    for (const key of keys) {
      if (record[key] !== null && record[key] !== undefined && record[key] !== '') return record[key];
      if (evidence[key] !== null && evidence[key] !== undefined && evidence[key] !== '') return evidence[key];
    }
    return null;
  };
  const vrms = finiteNumber(value(['vrms', 'voltage', 'line_voltage', 'mains_voltage']));
  const power = finiteNumber(value(['pwr', 'power', 'active_power', 'powerW', 'power_consumption', 'power_w']));
  const irms = finiteNumber(value(['irms', 'current', 'current_a', 'load_current']));
  const zcd = finiteNumber(value(['zcd']));
  const offCtrl = finiteNumber(value(['off_ctrl']));
  // "Commanded OFF" has two equally valid witnesses and a record may carry
  // only one of them. `effective_command` is the engine's derived field and is
  // absent from a raw 22-field SELMOS telemetry row; `lamp_ctrl = 0` is the
  // workbook's own DAY_BURNER column and is present on exactly those rows.
  // Requiring only the derived field is what let a raw reading -- commanded
  // off, drawing 173 W at 11am -- fall through to a plain ON.
  const command = normalizeToken(value(['effective_command']));
  const lampCtrl = finiteNumber(value(['lamp_ctrl', 'lampCtrl', 'lamp_control']));
  const isCommandedOff = command === 'OFF' || lampCtrl === 0;
  const observedAt = value([
    'source_timestamp', 'reported_time', 'raw_reported_at', 'refresh_time',
    'generate_time', 'evaluated_at', 'latest_update_at', 'time_stamp', 'last_seen', 'created_at', 'timestamp',
  ]);
  const hour = malaysiaHour(observedAt ?? new Date());

  // Off_Ctrl is not a column of the workbook's R04 row at all, and the engine
  // records it as evidence without ever gating on it. An ASSERTED off_ctrl
  // still disqualifies here -- a row that actively contradicts the symptom
  // must fail closed -- but an ABSENT one no longer does, which is the
  // distinction that matters: a SELMOS bulk row reports neither this register
  // nor ZCD, and requiring them to be PRESENT made node 94D6 -- commanded OFF
  // and drawing 171.9 W at 10:13 on 2026-09-17 -- project as a healthy ON.
  //
  // ZCD is deliberately NOT given the same treatment, even though the engine's
  // trigger accepts a null one (its 2026-09-03 deviation) and this projection
  // is therefore stricter than the authority it mirrors. Loosening it here
  // flips `lamp_ctrl=0 with real load classifies as R17` in
  // test/streetlight-rule-presentation.test.js: that record resolves DAY_BURNER
  // where it expects R17, which means some path is satisfying the 9am-6pm term
  // for an 08:02 reading. Until that is understood, the browser keeps the
  // tighter ZCD term -- a projection that under-claims is recoverable, one that
  // invents a fault on a lantern the engine never classified is not. The
  // backend's own re-check (hasR04DayBurnerEvidence in analyticsController) is
  // aligned with the trigger, so the area counts and the map are correct
  // regardless; only the drawer's raw-row fallback is affected, and only when
  // that raw row is newer than the classified snapshot.
  return hour !== null && hour >= 9 && hour < 18
    && vrms !== null && vrms >= 206 && vrms <= 260
    && power !== null && power > 10
    && irms !== null && irms > 0.100
    && isCommandedOff
    && zcd === 1
    && (offCtrl === 0 || offCtrl === null);
};

// Mirrors SELMOS_LAMP_ON_POWER_WATTS in the API (services/selmosService.js).
// Keep the two in step: it is the boundary above which measured load is treated
// as real lamp output rather than controller/driver standby draw.
// Exported because the drawer's Active Timetable derives LIT/UNLIT from the
// same watts and used to carry its own, far lower boundary -- see
// isLitByMeasuredPower in features/map/timetableActualSeries.
export const SELMOS_LAMP_ON_POWER_WATTS = 30;

export const STREETLIGHT_RULES = Object.freeze({
  R01: { label: 'Normal off', state: 'OFF', category: 'Normal', priority: 100, color: '#94a3b8' },
  R02: { label: 'Normal on', state: 'ON', category: 'Normal', priority: 100, color: '#22c55e' },
  R03: { label: 'Normal dim', state: 'DIM', category: 'Normal', priority: 100, color: '#eab308' },
  R04: { label: 'Day burner', state: 'DAY_BURNER', category: 'Schedule', priority: 30, color: '#fb923c' },
  R05: { label: 'AC voltage sensor fault', state: 'SENSOR_FAULT', category: 'Sensor', priority: 10, color: '#fde047' },
  R06: { label: 'GPS time failed', state: 'NODE_FAULT', category: 'Controller', priority: 40, color: '#c084fc' },
  R07: { label: 'ZCD sensor fault', state: 'SENSOR_FAULT', category: 'Sensor', priority: 10, color: '#fde047' },
  R08: { label: 'Lantern fault while on', state: 'LANTERN_FAULT', category: 'Lantern', priority: 20, color: '#ff4d61' },
  R09: { label: 'Lantern fault while dimmed', state: 'LANTERN_FAULT', category: 'Lantern', priority: 20, color: '#ff4d61' },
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
  R11: { label: 'High voltage', state: 'SUPPLY_FAULT', category: 'Supply', priority: 10, color: '#60a5fa' },
  R12: { label: 'Power loss', state: 'CRITICAL', category: 'Supply', priority: 5, color: '#ff334e' },
  R13: { label: 'Blackout', state: 'BLACKOUT', category: 'Supply', priority: 1, color: '#a78bfa' },
  R14: { label: 'Asset event', state: 'ASSET_FAULT', category: 'Asset', priority: 20, color: '#f472b6' },
  R15: { label: 'AC unstable / flicker', state: 'SUPPLY_FAULT', category: 'Power quality', priority: 20, color: '#60a5fa' },
  R16: { label: 'Incomplete telemetry', state: 'INCOMPLETE_TELEMETRY', category: 'Telemetry', priority: 40, color: '#9ca3af' },
  R17: { label: 'Relay stuck closed', state: 'LANTERN_FAULT', category: 'Lantern', priority: 20, color: '#ff4d61' },
  // Commanded ON and dark, with the node reporting its OFF output held and
  // neither ON nor DIM driven: the controller never switched the lamp, so it
  // is a node fault, not a lantern one. Kept in step with RULE_CATALOG.R18.
  R18: { label: 'Controller not switching on', state: 'NODE_FAULT', category: 'Controller', priority: 20, color: '#c084fc' },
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
    upper.includes('FAILED TO TURN OFF')
    || upper.includes('FAILED_TO_TURN_OFF')
    || upper.includes('DAY BURNER')
    || upper.includes('DAY_BURNER')
    || upper.includes('DAYBURN')
  ) {
    return { ruleId: 'R04', ...STREETLIGHT_RULES.R04 };
  }

  if (
    upper.includes('HIGH VOLTAGE')
    || upper.includes('HIGH_VOLTAGE')
    || upper.includes('OVER VOLTAGE')
    || upper.includes('OVER_VOLTAGE')
  ) {
    return { ruleId: 'R11', ...STREETLIGHT_RULES.R11 };
  }

  if (
    upper.includes('LOW VOLTAGE')
    || upper.includes('LOW_VOLTAGE')
    || upper.includes('UNDER VOLTAGE')
    || upper.includes('UNDER_VOLTAGE')
  ) {
    return { ruleId: 'R10', ...STREETLIGHT_RULES.R10 };
  }

  if (
    upper.includes('ZCD')
    || upper.includes('ZERO CROSSING')
    || upper.includes('ZERO_CROSSING')
  ) {
    return { ruleId: 'R07', ...STREETLIGHT_RULES.R07 };
  }

  if (
    upper.includes('VOLTAGE SENSOR')
    || upper.includes('AC VOLTAGE SENSOR')
  ) {
    return { ruleId: 'R05', ...STREETLIGHT_RULES.R05 };
  }

  if (
    upper.includes('GPS')
    || upper.includes('TIME_FIX')
    || upper.includes('TIME FIX')
    || upper.includes('NODE FAULT')
    || upper.includes('NODE_FAULT')
    || upper.includes('CONTROLLER')
  ) {
    return { ruleId: 'R06', ...STREETLIGHT_RULES.R06 };
  }


  if (
    upper.includes('LANTERN FAULT')
    || upper.includes('LANTERN_FAULT')
    || upper.includes('LAMP FAULT')
    || upper.includes('LAMP_FAULT')
    || upper.includes('LIGHT FAULT')
    || upper.includes('LIGHT_FAULT')
    || upper.includes('FAILED TO TURN ON')
    || upper.includes('FAILED_TO_TURN_ON')
    || upper.includes('OPEN CIRCUIT')
  ) {
    return { ruleId: 'R08', ...STREETLIGHT_RULES.R08 };
  }

  if (upper.includes('BLACKOUT')) {
    return { ruleId: 'R13', ...STREETLIGHT_RULES.R13 };
  }

  if (
    upper.includes('POWER LOSS')
    || upper.includes('POWER_LOSS')
    || upper.includes('POWER CUT')
    || upper.includes('POWER_CUT')
    || upper.includes('FEEDER')
    || upper === 'E2'
    || /\bE2\b/.test(upper)
    || upper.includes('AC_LOSS')
    || upper.includes('AC_MISSING')
  ) {
    return { ruleId: 'R12', ...STREETLIGHT_RULES.R12 };
  }

  if (
    upper.includes('FLICKER')
    || upper.includes('AC UNSTABLE')
  ) {
    return { ruleId: 'R15', ...STREETLIGHT_RULES.R15 };
  }

  return null;
};

export const parseAndFormatV2Rules = (warningText) => {
  if (!warningText) return { ruleIds: [], formatted: 'Operational warning', primaryRule: null };
  const parts = String(warningText).split(/·|,|\/|\+/).map((p) => p.trim()).filter(Boolean);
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
    label: rule?.label || String(record.fault_code || '').trim() || 'No classified rule',
    category: rule?.category || String(record.rule_category || '').trim() || 'Unknown',
    color: rule?.color || '#94a3b8',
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
 * lifecycle_status UNKNOWN + active_rule_id R17, last seen 7h ago). The popup
 * printed that retained "R17 · Relay stuck closed" and read as a live fault;
 * the drawer collapsed everything that was not ACTIVE/CANDIDATE into "NORMAL"
 * and claimed the opposite. Both were wrong in the same way: a lantern the
 * engine cannot evaluate has not been cleared, and its last rule is history
 * rather than a current finding. `isRetained` is what says so.
 */
export const getRuleStatePresentation = (record = {}, stateInfo = null) => {
  const rule = getStreetlightRulePresentation(record);
  const displayState = String(stateInfo?.state || '');

  if (rule.isCandidate) {
    return { ...rule, ruleState: 'PENDING CONFIRMATION', isCurrent: true, isRetained: false, tone: 'pending' };
  }
  if (rule.isActive) {
    return { ...rule, ruleState: 'ACTIVE', isCurrent: true, isRetained: false, tone: 'active' };
  }
  // A NORMAL decision is a real clearance and outranks staleness: the engine
  // did evaluate this lantern and found nothing to report.
  if (rule.isNormal) {
    return { ...rule, ruleState: 'NORMAL', isCurrent: true, isRetained: false, tone: 'normal' };
  }

  const isUnevaluatable = record?.__mapStale === true
    || ['OFFLINE', 'UNKNOWN'].includes(displayState)
    || ['', 'UNKNOWN'].includes(rule.lifecycle);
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

export const hasStreetlightV2Authority = (record = {}) => (
  String(record.classification_authority || '').trim().toLowerCase() === 'streetlight_rule_engine_v2'
  || Boolean(
    normalizeStreetlightRuleId(record.active_rule_id)
    || normalizeStreetlightRuleId(record.candidate_rule_id)
    || normalizeStreetlightRuleId(record.rule_id)
  )
);

export const hasExplicitStreetlightV2Authority = (record = {}) => (
  String(record.classification_authority || '').trim().toLowerCase() === 'streetlight_rule_engine_v2'
);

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
  return OVERVIEW_STATUS_DISPLAY_STATES[
    String(record.status || '').trim().toLowerCase()
  ] || null;
};

// Mirrors DEFAULT_V2_CONFIG in the API (services/streetlightRuleEngineV2.js).
// The workbook rules table gates every normal lamp row on a supply that is
// inside the band: R01 Lamp OFF, R02 Lamp ON and R03 Lamp DIM each read
// "Vrms > 206 V" and "Vrms < 260 V", and the engine applies the same window
// (its `healthyVoltage` term) to R04 and R17 before it will call a measured
// load normal. Keep these in step with the API config.
const V2_VOLTAGE_LOSS_MAX_EXCLUSIVE = 120;
const V2_VOLTAGE_LOW_MAX_EXCLUSIVE = 206;
const V2_VOLTAGE_HIGH_MAX_INCLUSIVE = 260;
const V2_CURRENT_OFF_MAX_INCLUSIVE = 0.010;
const V2_POWER_OFF_MAX_INCLUSIVE = 10;

const readRecordNumber = (record, keys) => {
  for (const key of keys) {
    const value = record?.[key];
    if (value === null || value === undefined || value === '') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

export const isExplicitPowerCutRecord = (record = {}) => {
  const rawAckCode = normalizeToken(
    record.ack_code || record.ack_code_label || record.status_code || record.status
  );
  const rawHeartbeatStatus = normalizeToken(record.heartbeat_status);
  return rawAckCode === 'E2'
    || rawHeartbeatStatus === 'E2'
    || normalizeToken(record.supply_status) === 'POWER_LOSS'
    || normalizeToken(record.power_loss_status) === 'ACTIVE'
    || ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(normalizeToken(record.mains_status))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeToken(record.current_state))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeToken(record.final_status))
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING', 'CUT'].includes(normalizeToken(record.secondary_status));
};

/**
 * The workbook's supply rows, read off the record's own live Vrms field.
 *
 * Until this existed the browser projected R01/R02/R03 from measured power
 * alone, so node 87B2 reporting 22.07 V with 42.70 W displayed as a healthy
 * "ON / RULE STATE NORMAL" — a supply voltage that cannot light a lantern and
 * that the backend engine refuses to call normal. Vrms is the first term of
 * every normal row, so it is checked first here too.
 *
 * Returns null when the record carries no Vrms, when Vrms is inside the normal
 * 206-260 V band (the existing power/command logic then decides ON/DIM/OFF),
 * or when an out-of-band reading matches no workbook row and the lantern is
 * drawing no load — a dark lantern still reports OFF, which is what the backend
 * overview builder reports for it.
 *
 * Only the record's own telemetry fields are read, never
 * `classification_evidence`: this is the live-reading contradiction check, and
 * a persisted evidence snapshot is exactly the stale input it has to beat.
 */
/**
 * The warning a lantern is carrying, if any, independent of its state.
 *
 * Warnings and faults are different things: a fault is a dispatchable
 * condition and paints the lantern red, a warning is worth knowing about a
 * lantern that is otherwise doing its job. Reading the rule catalog rather
 * than a hardcoded id, so adding a second warning rule needs no changes here.
 */
export const getStreetlightRuleWarning = (record = {}) => {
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
export const isScheduledSupplyOff = (record = {}) => {
  for (const key of ['expected_lantern_on', 'expected_on']) {
    const value = record?.[key];
    if (value === false) return true;
    if (value === true) return false;
  }
  return false;
};

export const getSupplyVoltageProjection = (record = {}) => {
  const vrms = readRecordNumber(record, ['vrms', 'voltage', 'line_voltage', 'mains_voltage']);
  if (vrms === null) return null;
  if (vrms >= V2_VOLTAGE_LOW_MAX_EXCLUSIVE && vrms <= V2_VOLTAGE_HIGH_MAX_INCLUSIVE) return null;

  const supplyRule = (ruleId) => ({
    state: STREETLIGHT_RULES[ruleId].state,
    displayLabel: STREETLIGHT_RULES[ruleId].state.replaceAll('_', ' '),
    ruleId,
    label: STREETLIGHT_RULES[ruleId].label,
    lifecycle: 'ACTIVE',
    isConfirmed: true,
    isTelemetryContradiction: true,
    evidence: { vrms },
  });

  // Spec section 4: Vrms > 260 is R11, 120 <= Vrms < 206 is R10. Neither row
  // has a power term, so a dark lantern on a bad supply is still a supply
  // fault rather than a normal OFF.
  if (vrms > V2_VOLTAGE_HIGH_MAX_INCLUSIVE) return supplyRule('R11');
  // R10 is the exception: under-voltage is a warning, so it must NOT displace
  // the lantern's own ON/OFF projection. Returning null hands the record back
  // to the normal path, and the warning is reported separately -- see
  // getStreetlightRuleWarning.
  if (vrms >= V2_VOLTAGE_LOSS_MAX_EXCLUSIVE) return null;

  // Below 120 V the row depends on ZCD: ZCD = 0 (or an explicit controller E2)
  // is R12 power loss, while ZCD = 1 with the lamp commanded OFF and no
  // current is the R05 AC voltage sensor fault.
  const zcd = readRecordNumber(record, ['zcd']);
  const irms = readRecordNumber(record, ['irms', 'current', 'current_a', 'load_current']);
  const power = readRecordNumber(record, ['pwr', 'power', 'active_power', 'powerW', 'power_consumption']);

  // Outside the lit window the feeder is de-energised on schedule, so no
  // volts and no zero-cross is the switch-off rather than an outage. Mirrors
  // the engine's own R12 gate (streetlightRuleEngineV2): the lantern's
  // timetable decides, and only an explicit `expected OFF` suppresses -- a
  // record that cannot say still reports the power loss, because failing
  // closed on a possible outage is the safer default.
  if (isScheduledSupplyOff(record)) return null;

  // The legacy power-cut tokens are evidence, not classification: a record the
  // engine has already cleared keeps its cleared decision, exactly as in the
  // hasV2Decision guard below. A ZCD of 0 is a live measurement, so it stands
  // on its own.
  if (zcd === 0
    || (isExplicitPowerCutRecord(record) && !hasExplicitStreetlightV2Authority(record))) {
    return supplyRule('R12');
  }
  if (zcd === 1
    && normalizeToken(record.effective_command) === 'OFF'
    && irms !== null
    && irms < V2_CURRENT_OFF_MAX_INCLUSIVE) {
    return supplyRule('R05');
  }

  // Sub-120 V that matches no row is deliberately left unclassified by the
  // engine (see its R12 note on node 6426) rather than promoted to CRITICAL.
  // A dark reading keeps reporting OFF so the browser still agrees with the
  // backend overview builder; a reading that claims real lamp load on an
  // impossible supply is the 87B2 contradiction and must not read as normal.
  if (power === null || power <= V2_POWER_OFF_MAX_INCLUSIVE) return null;
  return {
    state: 'UNKNOWN',
    displayLabel: 'UNKNOWN',
    ruleId: null,
    label: `Vrms ${vrms} V outside the ${V2_VOLTAGE_LOW_MAX_EXCLUSIVE}-${V2_VOLTAGE_HIGH_MAX_INCLUSIVE} V band`,
    lifecycle: 'HELD',
    isConfirmed: false,
    isTelemetryContradiction: true,
    evidence: { vrms, power_w: power, irms },
  };
};

export const getStreetlightV2LiveStatus = (record = {}) => {
  const presentation = getStreetlightRulePresentation(record);
  const normalRuleId = normalizeStreetlightRuleId(
    record.rule_id || record.primary_rule_id || record.active_rule_id
  );
  const directRawPower = record.pwr ?? record.power ?? record.active_power
    ?? record.powerW ?? record.power_consumption;
  const directPower = directRawPower === null || directRawPower === undefined || directRawPower === ''
    ? null
    : Number(directRawPower);

  // Vrms is the first term of every normal workbook row, so it is tested
  // before the power/command projections below: none of them may report a
  // lantern as normally ON, DIM or OFF while its own live reading puts the
  // supply outside 206-260 V. A latched ACTIVE backend fault still wins — the
  // engine is the fault authority and this only resolves live contradictions
  // that would otherwise be presented as normal.
  const supplyProjection = getSupplyVoltageProjection(record);
  if (supplyProjection && !(presentation.lifecycle === 'ACTIVE' && presentation.activeRuleId)) {
    return supplyProjection;
  }

  // A fresh SELMOS reading that is below the documented 10 W boundary cannot
  // be R02/R03, even while the overview still carries its previous ON label.
  // This makes a newer per-node telemetry record win over a stale snapshot.
  if (
    presentation.lifecycle === 'NORMAL'
    && ['R02', 'R03'].includes(normalRuleId)
    && Number.isFinite(directPower)
    && directPower <= 10
  ) {
    return {
      state: 'OFF', displayLabel: 'OFF', ruleId: 'R01', lifecycle: 'NORMAL', isConfirmed: true,
    };
  }

  // R02 also requires the lamp control to be ON. If SELMOS reports the lamp
  // control as OFF while a real lamp load is still measured, this is the R17
  // relay-stuck-closed condition, never a normal ON result. Evaluate it before
  // accepting an older overview status label.
  const lampControl = record.lamp_ctrl ?? record.lampCtrl ?? record.lamp_control;
  const lampControlIsOff = lampControl === 0 || lampControl === '0';
  if (
    presentation.lifecycle === 'NORMAL'
    && normalRuleId === 'R02'
    && lampControlIsOff
    && Number.isFinite(directPower)
    && directPower > 10
  ) {
    if (hasDayBurnerEvidence(record)) {
      return {
        state: 'DAY_BURNER',
        displayLabel: 'DAY BURNER',
        ruleId: 'R04',
        lifecycle: 'ACTIVE',
        isConfirmed: true,
      };
    }
    return {
      state: 'LANTERN_FAULT',
      displayLabel: 'LANTERN FAULT',
      ruleId: 'R17',
      lifecycle: 'ACTIVE',
      isConfirmed: true,
    };
  }

  const authoritativeState = getAuthoritativeOverviewState(record);
  if (authoritativeState) {
    return {
      state: authoritativeState,
      displayLabel: authoritativeState.replaceAll('_', ' '),
      ruleId: presentation.lifecycle === 'ACTIVE'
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

  // Rule Engine V2 is the fault authority. Legacy heartbeat status codes
  // (E2 / mains_status / power_loss_status) are evidence, not classification:
  // the realtime `/devices/latest-heartbeats` feed keeps reporting a resolved
  // feeder event for every node in the group, so honouring it here painted
  // lanterns the engine had already cleared as CRITICAL on the map while the
  // backend status counters — built from the same V2 decision — reported them
  // as OFF. Only records with no V2 decision may fall back to that evidence.
  const hasV2Decision = hasExplicitStreetlightV2Authority(record);

  // Unconditional E2 / Power cut check: regardless of other parameters (0W, 0V, dim 0%, etc.)
  const isExplicitPowerCut = isExplicitPowerCutRecord(record);

  if (isExplicitPowerCut && !hasV2Decision) {
    return {
      state: 'CRITICAL',
      displayLabel: 'CRITICAL',
      ruleId: 'R12',
      lifecycle: presentation.lifecycle || 'ACTIVE',
      isConfirmed: true,
    };
  }

  // CANDIDATE is retained only for persisted records created under an older
  // configuration. The current V2 engine activates faults on the first valid
  // heartbeat, so new live observations do not wait in this lifecycle.

  const directEffectiveCommand = normalizeToken(record.effective_command);

  // A parliament latest-status row can be newer than its persisted normal V2
  // decision. Resolve a direct electrical contradiction with the same V2
  // 10 W boundary instead of showing R02/R03 until opening the node forces a
  // re-evaluation. ACTIVE fault decisions remain authoritative above.
  if (
    presentation.lifecycle === 'NORMAL'
    && normalRuleId === 'R01'
    && Number.isFinite(directPower)
    && directPower > 10
  ) {
    if (directEffectiveCommand === 'OFF' && hasDayBurnerEvidence(record)) {
      return {
        state: 'DAY_BURNER', displayLabel: 'DAY BURNER', ruleId: 'R04', lifecycle: 'ACTIVE', isConfirmed: true,
      };
    }
    if (directEffectiveCommand === 'DIM') {
      return {
        state: 'DIM', displayLabel: 'DIM', ruleId: 'R03', lifecycle: 'NORMAL', isConfirmed: true,
      };
    }
    // Commanded OFF but still drawing lamp load outside R04's 9am-6pm day-burner
    // window is the same relay-stuck-closed symptom (R17), not a normal ON.
    if (directEffectiveCommand === 'OFF') {
      return {
        state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT', ruleId: 'R17', lifecycle: 'ACTIVE', isConfirmed: true,
      };
    }
    return {
      state: 'ON', displayLabel: 'ON', ruleId: 'R02', lifecycle: 'NORMAL', isConfirmed: true,
    };
  }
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

  if (hasV2Decision) {
    const evidence = record.classification_evidence || {};
    // Map point telemetry is refreshed from SELMOS status-history more often
    // than a persisted rule decision. Prefer the latest documented telemetry
    // 22 value and use classification evidence only when no live power field
    // is present. Otherwise an old evidence snapshot can keep a lantern ON
    // until opening its drawer triggers a node-level refresh.
    const rawPower = record.pwr ?? record.power ?? record.active_power
      ?? record.powerW ?? record.power_consumption ?? evidence.power_w;
    const power = rawPower === null || rawPower === undefined || rawPower === ''
      ? null
      : Number(rawPower);
    const effectiveCommand = normalizeToken(record.effective_command || evidence.effective_command);

    // The backend rule state is authoritative. This deterministic projection
    // only covers the short cache interval before a newly persisted rule row
    // reaches the map snapshot; it uses the same documented 10 W boundary.
    if (Number.isFinite(power) && power <= 10) {
      return {
        state: 'OFF', displayLabel: 'OFF', ruleId: 'R01', lifecycle: 'NORMAL', isConfirmed: true,
      };
    }
    if (Number.isFinite(power) && power > 10 && effectiveCommand === 'OFF'
      && hasDayBurnerEvidence(record, evidence)) {
      return {
        state: 'DAY_BURNER', displayLabel: 'DAY BURNER', ruleId: 'R04', lifecycle: 'ACTIVE', isConfirmed: true,
      };
    }
    if (Number.isFinite(power) && power > 10 && effectiveCommand === 'DIM') {
      return {
        state: 'DIM', displayLabel: 'DIM', ruleId: 'R03', lifecycle: 'NORMAL', isConfirmed: true,
      };
    }
    // Commanded OFF but still drawing lamp load outside R04's day-burner window
    // is the same relay-stuck-closed symptom (R17), not a normal ON.
    if (Number.isFinite(power) && power > 10 && effectiveCommand === 'OFF') {
      return {
        state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT', ruleId: 'R17', lifecycle: 'ACTIVE', isConfirmed: true,
      };
    }
    if (Number.isFinite(power) && power > 10) {
      return {
        state: 'ON', displayLabel: 'ON', ruleId: 'R02', lifecycle: 'NORMAL', isConfirmed: true,
      };
    }
    return {
      state: 'INCOMPLETE_TELEMETRY',
      displayLabel: 'INCOMPLETE TELEMETRY',
      ruleId: 'R16',
      lifecycle: presentation.lifecycle || 'ACTIVE',
      isConfirmed: true,
    };
  }

  const rawState = String(
    record.lantern_actual_state || record.lamp_state || record.actual_state
    || record.current_state || record.status || ''
  ).trim().toUpperCase();
  const rawPower = record.pwr ?? record.power ?? record.active_power ?? record.powerW ?? record.power_consumption;
  const power = rawPower === null || rawPower === undefined || rawPower === ''
    ? null
    : Number(rawPower);
  const rawVoltage = record.vrms ?? record.voltage ?? record.line_voltage ?? record.mains_voltage;
  const voltage = rawVoltage === null || rawVoltage === undefined || rawVoltage === ''
    ? null
    : Number(rawVoltage);
  const rawCurrent = record.irms ?? record.current ?? record.current_a ?? record.load_current;
  const current = rawCurrent === null || rawCurrent === undefined || rawCurrent === ''
    ? null
    : Number(rawCurrent);
  const brightness = Number(record.brightness ?? record.dim_level ?? record.dim ?? record.dim_ctrl);
  const hasExplicitZeroDim = Number.isFinite(brightness) && brightness === 0;
  const hasMeasuredOnPower = Number.isFinite(power) && power > 10;
  // The API's SELMOS normalizer resolves lamp state against a 30 W lamp-load
  // threshold corroborated by measured current, which is stronger evidence than
  // the 10 W parasitic-draw boundary used below. A standby reading landing
  // between the two thresholds was projected as ON here while the backend
  // status, the map and the point's own actual_state all reported OFF. Trust a
  // definite reported OFF only below the lamp-load threshold, so a genuinely
  // lit lantern (a real day burner draws well over it) can never be masked.
  const reportedOff = rawState === 'OFF'
    && Number.isFinite(power)
    && power < SELMOS_LAMP_ON_POWER_WATTS;

  const rawLampCtrl = record.lamp_ctrl ?? record.lampCtrl ?? record.lamp_state;
  const isExplicitLampOff = rawLampCtrl === 0 || rawLampCtrl === '0' || String(rawLampCtrl).toUpperCase() === 'OFF'
    || (Number(record.off_ctrl) === 1 && (Number(record.on_ctrl) === 0 || record.on_ctrl === null || record.on_ctrl === undefined));

  // Distinct from isExplicitLampOff above: only the hard numeric control fields
  // (lamp_ctrl / off_ctrl+on_ctrl), never the soft/possibly-stale `lamp_state`
  // text label, are trustworthy enough to override a measured active load with
  // a fault instead of ON. `lamp_state` text is exactly the "conflicting
  // provider text state" that raw power is meant to win over elsewhere below.
  const hasExplicitControlOffSignal = record.lamp_ctrl === 0 || record.lamp_ctrl === '0'
    || record.lampCtrl === 0 || record.lampCtrl === '0'
    || (Number(record.off_ctrl) === 1 && (Number(record.on_ctrl) === 0 || record.on_ctrl === null || record.on_ctrl === undefined));

  // Commanded OFF but still drawing measured lamp load is a relay-stuck-closed
  // fault (R17), never a normal ON, regardless of the SELMOS 10 W boundary.
  //
  // Inside 09:00-18:00 that same evidence is R04 -- a day burner IS a relay
  // holding load while commanded off; the window is the only thing that tells
  // the two rules apart. Every sibling branch above tests the day-burner row
  // before falling through to R17, and this one did not, so a daytime burner
  // reaching here was dispatched as a lantern fault under the wrong rule id.
  if (hasExplicitControlOffSignal && hasMeasuredOnPower) {
    if (hasDayBurnerEvidence(record, record.classification_evidence || {})) {
      return {
        state: 'DAY_BURNER', displayLabel: 'DAY BURNER', ruleId: 'R04', lifecycle: 'ACTIVE', isConfirmed: true,
      };
    }
    return {
      state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT', ruleId: 'R17', lifecycle: 'ACTIVE', isConfirmed: true,
    };
  }

  // This whole tail runs only for a record with no V2 decision to read -- in
  // practice a raw 22-field SELMOS row that is NEWER than the classified
  // snapshot, which the details drawer deliberately prefers so its electrical
  // values are current. Re-deriving from it is fine; doing so with no
  // day-burner row is not. A lantern commanded off and drawing 173 W at 11am
  // was reported as a plain "ON" here, with "RULE STATE UNKNOWN" beside it,
  // while the engine's own persisted verdict on the previous reading was
  // R04 / DAY_BURNER / ACTIVE.
  //
  // Tested before the generic power branch below, and on the same workbook
  // terms the engine uses, so the browser can only ever agree with it.
  if (hasDayBurnerEvidence(record, record.classification_evidence || {})) {
    return {
      state: 'DAY_BURNER', displayLabel: 'DAY BURNER', ruleId: 'R04', lifecycle: 'ACTIVE', isConfirmed: true,
    };
  }

  let state = '';
  // An explicit lamp_ctrl=0 / off_ctrl=1 or measured standby load <= 10 W means OFF unless measured active load > 10 W
  if (
    (Number.isFinite(power) && power <= 10)
    || (isExplicitLampOff && !hasMeasuredOnPower)
    || (Number.isFinite(voltage) && voltage < 50)
    || (Number.isFinite(current) && current < 0.05 && !hasMeasuredOnPower)
    || (hasExplicitZeroDim && !hasMeasuredOnPower)
    || record.actual_lantern_on === false
    || (record.expected_lantern_on === false && !presentation.isActive && !hasMeasuredOnPower)
    || reportedOff
  ) {
    state = 'OFF';
  } else if (Number.isFinite(power)) {
    state = power <= 10
      ? 'OFF'
      : String(record.effective_command || '').toUpperCase() === 'DIM' || rawState === 'DIM'
        ? 'DIM'
        : 'ON';
  }
  if (!state && ['ON', 'DIM', 'OFF'].includes(rawState)) state = rawState;
  if (!state && Number.isFinite(brightness)) {
    state = brightness <= 0 ? 'OFF' : isExplicitLampOff ? 'OFF' : brightness < 100 ? 'DIM' : 'ON';
  }
  if (!state) state = 'OFF';
  return {
    state,
    displayLabel: state,
    ruleId: presentation.ruleId,
    lifecycle: presentation.lifecycle || (hasExplicitStreetlightV2Authority(record) ? 'NORMAL' : 'RAW_OPERATIONAL'),
    isConfirmed: presentation.lifecycle === 'NORMAL',
  };
};

export const getStreetlightRuleLabel = (ruleId) => (
  STREETLIGHT_RULES[normalizeStreetlightRuleId(ruleId)]?.label || 'Unknown rule'
);
