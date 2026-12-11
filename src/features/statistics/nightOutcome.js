/*
 * A night's outcome on the Statistics page: the backend evidence, the V2 outcome and the fault-code audit.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */
import { asArray } from '../../api/client';
import { number } from './statisticsFormatters';
import {
  getStreetlightRulePresentation,
  hasStreetlightV2Authority,
  STREETLIGHT_RULES,
} from '../../utils/streetlightRulePresentation';
import {
  normalizeDomain,
  normalizeName,
  normalizeToken,
  parseBooleanish,
} from './statisticsNormalize';

const ANALYTICS_FAULT_TYPES = new Set([
  'SENSOR_FAULT',
  'LOW_VOLTAGE',
  'ABNORMAL_POWER_FACTOR',
  'GPS_TIME_INVALID',
]);

const SENSOR_EVIDENCE_TYPES = new Set([
  'SENSOR_FAULT',
  'LOW_VOLTAGE',
  'ABNORMAL_POWER_FACTOR',
  'VOLTAGE_SENSOR_INCONSISTENT',
  'METER_INVALID',
  'DATA_INCOMPLETE',
]);

const NODE_FAULT_CODES = new Set([
  'CONTROL_OFF_MISMATCH',
  'DAY_BURNING_OBSERVED',
  'FAILED_TO_TURN_OFF',
  'NODE_CONTROL_OFF_MISMATCH',
]);

const getBackendOutcomeEvidence = (row = {}) => {
  const healthStatus = normalizeToken(row.health_status || row.health || row.lantern_health_status);
  const faultCode = normalizeToken(row.fault_code || row.faultCode || row.lantern_fault_code);
  const faultDomain = normalizeDomain(row.fault_domain || row.domain);
  const lanternFaulty = parseBooleanish(row.lantern_faulty);

  const statusToken = normalizeToken(
    row.status || row.worst_state || row.night_status || row.final_status || row.outcome,
  );

  const isPowerCut =
    ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(
      statusToken,
    ) ||
    ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(
      faultCode,
    ) ||
    healthStatus === 'CRITICAL';

  const isLanternFault =
    lanternFaulty ||
    healthStatus === 'FAULT' ||
    healthStatus === 'FAULTY' ||
    statusToken === 'FAULT' ||
    statusToken === 'FAULTY';

  const isSupplyFault =
    (healthStatus === 'SUPPLY_FAULT' ||
      faultCode === 'SUPPLY_UNDERVOLTAGE' ||
      faultCode === 'SUPPLY_OVERVOLTAGE' ||
      faultDomain === 'supply' ||
      statusToken === 'SUPPLY_FAULT') &&
    !isPowerCut;

  return {
    healthStatus,
    faultCode,
    faultDomain,
    lanternFaulty,
    isCriticalFault: isPowerCut,
    isSupplyFault,
    isSensorFault:
      healthStatus === 'SENSOR_FAULT' ||
      ['sensor', 'meter', 'measurement'].includes(faultDomain) ||
      SENSOR_EVIDENCE_TYPES.has(faultCode) ||
      statusToken === 'SENSOR_FAULT',
    isNodeFault:
      healthStatus === 'NODE_FAULT' ||
      ['node', 'node_controller', 'circuit'].includes(faultDomain) ||
      NODE_FAULT_CODES.has(faultCode) ||
      statusToken === 'NODE_FAULT',
    isLanternFault,
  };
};

/*
| The warning bucket's label is read off the catalogue instead of typed here,
| so adding a second isWarning rule renames the bucket rather than quietly
| filing a new condition under "Under-voltage". Today R10 is the only one.
*/
// Amber like every warning: the lantern is working (Node degraded, 27 Oct).
const NODE_DEGRADED_COLOR = '#f59e0b';
const WARNING_RULE_LABEL =
  Object.values(STREETLIGHT_RULES)
    .filter((rule) => rule?.isWarning)
    .map((rule) => rule.label)
    .join(' / ') || 'Supply warning';
// The night overview's "How these numbers are counted" (NightOverview).
const NIGHT_DIMENSIONS_EXPLANATION =
  "Counted the way the Live Map counts. Operating state: ON = lit (21 W or more) at some reading of the night, OFF = reported but never lit, UNKNOWN = no reading all night. Device faults: every fault the system detects, on the lamp or on its node, is a Lantern fault; Node fault counts only the faults an operator reported by hand from a lantern's Field report tab, and any other row can be reported that way too. Site issues are one per lantern, in this order: group power loss (counted by blackout group), individual supply loss (every lantern that lost power, power cut or E2, including the ones in a group), late power ON (the supply came after the lantern's own timetable switch-on), then voltage outside 206-260 V. A lantern under an open out-of-service field report is counted under Asset conditions and raises no fault.";
const NIGHT_OUTCOME_EXPLANATION = `No Data = zero heartbeat. Incomplete Telemetry = heartbeat received but required V2 fields were missing. ${WARNING_RULE_LABEL} and Node degraded (the node reports a failed command while its lamp did as told) are the warning outcomes. A fault is accepted on its first valid reading and cleared by one normal reading; Lantern Fault is raised from 2 W to under 21 W, whatever the current, and cleared at 50 W or more; from 21 to under 50 W it stays, marked Monitoring. Pending identifies records kept from an earlier confirmation policy.`;

const V2_STATE_TO_NIGHT_OUTCOME = Object.freeze({
  CRITICAL: 'CRITICAL',
  BLACKOUT: 'BLACKOUT',
  SUPPLY_FAULT: 'SUPPLY_FAULT',
  SENSOR_FAULT: 'SENSOR_FAULT',
  NODE_FAULT: 'NODE_FAULT',
  DAY_BURNER: 'DAY_BURNER',
  LANTERN_FAULT: 'FAULT',
  ASSET_FAULT: 'ASSET_FAULT',
});

const getV2NightOutcome = (row = {}) => {
  if (!hasStreetlightV2Authority(row)) return null;
  const persistedOutcome = normalizeToken(row.worst_state || row.outcome);
  const nightOutcomeRuleId = normalizeToken(row.night_outcome_rule_id || row.worst_rule_id);
  const rule = getStreetlightRulePresentation(
    nightOutcomeRuleId
      ? {
          ...row,
          active_rule_id: null,
          candidate_rule_id: null,
          lifecycle_status: 'NIGHT_OUTCOME',
          rule_id: nightOutcomeRuleId,
        }
      : row,
  );
  // A warning rule is ACTIVE in the engine but is not a fault, and its state
  // is its own (R10 -> UNDER_VOLTAGE). That state is deliberately absent from
  // V2_STATE_TO_NIGHT_OUTCOME, which maps faults only -- so before this check
  // an under-voltage night outcome matched no branch at all and fell through
  // to the NO_DATA catch-all at the bottom. Last night that mislabelled 1,214
  // lanterns which each reported heartbeats as "No Data = zero heartbeat",
  // inflating No Data from 14,758 to 15,972 (38.8% -> 42.0% of the fleet) and
  // hiding the same 1,214 from the Warnings count.
  // Node degraded (R21 / R22, user 27 Oct): the node reported a failed
  // command while its lamp obeyed -- a warning with its own line, not the
  // node fault its map state reads as.
  if (nightOutcomeRuleId && STREETLIGHT_RULES[nightOutcomeRuleId]?.nodeDegraded) {
    return { outcome: 'NODE_DEGRADED', rule };
  }
  if (nightOutcomeRuleId && STREETLIGHT_RULES[nightOutcomeRuleId]?.isWarning) {
    return { outcome: 'WARNING', rule };
  }
  const nightState = STREETLIGHT_RULES[nightOutcomeRuleId]?.state;
  if (nightState && V2_STATE_TO_NIGHT_OUTCOME[nightState]) {
    const outcome = V2_STATE_TO_NIGHT_OUTCOME[nightState];
    // User rule 6 Nov 2026 ("all blame to lantern fault"): a fault detected
    // on the node -- the controller or its sensors -- is a Lantern fault, as
    // on the live map. Node fault is only one an operator reported by hand,
    // which the API marks on the row (device_fault NODE).
    if (row.device_fault === 'NODE') return { outcome: 'NODE_FAULT', rule };
    if (outcome === 'NODE_FAULT' || outcome === 'SENSOR_FAULT') return { outcome: 'FAULT', rule };
    return { outcome, rule };
  }
  if (rule.isCandidate) return { outcome: 'PENDING', rule };
  if (persistedOutcome === 'INCOMPLETE_TELEMETRY') return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  // Fault readings that never ran to three in a row. The row's stored rule is
  // its last normal one, so without this it would read as a plain NORMAL night
  // while the summary counted it as pending.
  if (persistedOutcome === 'PENDING_CONFIRMATION') return { outcome: 'PENDING', rule };
  /*
  | Reached only when no warning RULE fired: a stored 'warning' night that is
  | not R10 is one where some reading matched no rule. There is no
  | "Unclassified Telemetry" outcome any more (user, 27 Oct): 879 of 880 such
  | nights were healthy lamps, so the replay files them as normal and so does
  | this. A rule-named fault is mapped above, before this line.
  */
  if (persistedOutcome === 'WARNING') return { outcome: 'NORMAL', rule };
  // A night stored as normal with no rule at all: every reading it sent
  // matched none (dimmed all night, or one dim / power-up reading). Without
  // this it fell to the catch-all below and read as Incomplete Telemetry
  // (19 lanterns on 27 Oct).
  if (persistedOutcome === 'NORMAL') return { outcome: 'NORMAL', rule };
  if (persistedOutcome === 'NO_DATA') return { outcome: 'NO_DATA', rule };
  if (rule.isNormal) return { outcome: 'NORMAL', rule };
  if (rule.isActive && V2_STATE_TO_NIGHT_OUTCOME[rule.state]) {
    return { outcome: V2_STATE_TO_NIGHT_OUTCOME[rule.state], rule };
  }
  // NO_DATA is a factual claim -- the card defines it as "zero heartbeat" --
  // so it must never be the resting place for a row this function simply
  // could not map. A row that reported is, at worst, telemetry we could not
  // classify. The warning branch above covers every such row in the current
  // ruleset; this keeps the next unmapped rule from being reported as silence.
  const reported = number(row.heartbeat_count) > 0 || number(row.observation_count) > 0;
  if (reported) return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  return { outcome: 'NO_DATA', rule };
};

const isConfirmedFailedToTurnOff = (warning = {}) => {
  const type = String(warning.warning_type || warning.type || '').toUpperCase();
  const reading = warning.actual_reading || {};
  const ruleId = normalizeToken(
    warning.active_rule_id || warning.rule_id || reading.active_rule_id || reading.rule_id,
  );
  const faultCode = normalizeToken(
    warning.fault_code || reading.fault_code || warning.warning_type || warning.type,
  );
  return (
    ruleId === 'R04' ||
    faultCode === 'DAY_BURNER' ||
    faultCode === 'DAY_BURNING_OBSERVED' ||
    (type === 'FAILED_TO_TURN_OFF' && reading.confirmed_after_07 === true)
  );
};

const auditNightFaultCodes = (payload = {}, window = {}, overviewPoints = []) => {
  const fromMs = Date.parse(window.from || '');
  const toMs = Date.parse(window.to || '');
  const zcdLanterns = new Set();
  const actionableFaultLanterns = new Set();
  const readingsByLantern = new Map();
  const identityDetails = new Map();
  const zcdMinutesByParliament = {};
  const zcdMinutesByGroup = {};
  const codesByLantern = {};

  asArray(overviewPoints).forEach((point) => {
    const details = {
      lanternId:
        point?.lantern_id || point?.node_id || point?.eui64 || point?.id || 'Unknown lantern',
      eui64: point?.eui64 || point?.node_id || '-',
      parlimen: point?.parlimen || point?.parliament || point?.region || 'Unknown',
      group: point?.group_id || point?.jalan_id || point?.jalan || point?.group_name || 'Unknown',
    };
    [point?.eui64, point?.node_id, point?.lantern_id, point?.id]
      .filter(Boolean)
      .forEach((identity) => {
        identityDetails.set(String(identity).trim().toLowerCase(), details);
      });
  });

  asArray(payload.frames).forEach((frame) => {
    asArray(frame?.data?.features).forEach((feature) => {
      const properties = feature?.properties || {};
      const timestamp = Date.parse(properties.replay_time || '');
      if (Number.isFinite(fromMs) && timestamp < fromMs) return;
      if (Number.isFinite(toMs) && timestamp > toMs) return;

      const lanternId = properties.eui64 || properties.node_id || properties.id;
      if (!lanternId) return;

      const code = String(properties.ack_code || properties.status || '').toUpperCase();
      if (code === 'E1') zcdLanterns.add(String(lanternId));
      if (/^E[3-5]$/.test(code)) actionableFaultLanterns.add(String(lanternId));

      const key = String(lanternId).trim().toLowerCase();
      if (!codesByLantern[key]) codesByLantern[key] = new Set();
      if (code) codesByLantern[key].add(code);
      if (!readingsByLantern.has(key)) readingsByLantern.set(key, []);
      readingsByLantern.get(key).push({
        timestamp,
        code,
        parlimen: properties.parlimen || properties.parliament || 'Unknown',
      });
    });
  });

  let zcdMinutes = 0;
  const offlineLanterns = [];
  readingsByLantern.forEach((readings, lanternKey) => {
    const uniqueReadings = Array.from(
      readings
        .reduce((acc, reading) => {
          acc.set(`${reading.timestamp}-${reading.code}`, reading);
          return acc;
        }, new Map())
        .values(),
    ).sort((a, b) => a.timestamp - b.timestamp);

    uniqueReadings.forEach((reading, index) => {
      if (reading.code !== 'E1') return;

      const nextTimestamp = uniqueReadings[index + 1]?.timestamp ?? toMs;
      // A status is trusted for at most the same 30-minute freshness window
      // used by the live lantern-state logic.
      const durationMs = Math.max(0, Math.min(nextTimestamp - reading.timestamp, 30 * 60 * 1000));
      const durationMinutes = durationMs / 60000;
      if (durationMinutes <= 0) return;

      const details = identityDetails.get(lanternKey) || {};
      const parlimen = details.parlimen || reading.parlimen || 'Unknown';
      const group = details.group || 'Unknown';
      zcdMinutes += durationMinutes;
      zcdMinutesByParliament[normalizeName(parlimen)] =
        number(zcdMinutesByParliament[normalizeName(parlimen)]) + durationMinutes;
      zcdMinutesByGroup[normalizeName(group)] =
        number(zcdMinutesByGroup[normalizeName(group)]) + durationMinutes;
    });

    const gapBoundaries = [
      fromMs,
      ...uniqueReadings.map((reading) => reading.timestamp),
      toMs,
    ].filter(Number.isFinite);
    let offlineMinutes = 0;
    let longestGapMinutes = 0;
    for (let index = 0; index < gapBoundaries.length - 1; index += 1) {
      const gapMinutes = Math.max(0, (gapBoundaries[index + 1] - gapBoundaries[index]) / 60000);
      longestGapMinutes = Math.max(longestGapMinutes, gapMinutes);
      offlineMinutes += Math.max(0, gapMinutes - 30);
    }
    if (offlineMinutes > 0) {
      const details = identityDetails.get(lanternKey) || {};
      offlineLanterns.push({
        lanternId: details.lanternId || lanternKey,
        eui64: details.eui64 || lanternKey,
        parlimen: details.parlimen || uniqueReadings[0]?.parlimen || 'Unknown',
        group: details.group || 'Unknown',
        offlineMinutes,
        longestGapMinutes,
      });
    }
  });

  return {
    zcd: zcdLanterns.size,
    actionableFaults: actionableFaultLanterns.size,
    zcdMinutes,
    zcdMinutesByParliament,
    zcdMinutesByGroup,
    offlineLanterns: offlineLanterns.sort((a, b) => b.offlineMinutes - a.offlineMinutes),
    codesByLantern: Object.fromEntries(
      Object.entries(codesByLantern).map(([key, codes]) => [key, Array.from(codes)]),
    ),
  };
};

export {
  ANALYTICS_FAULT_TYPES,
  auditNightFaultCodes,
  getBackendOutcomeEvidence,
  getV2NightOutcome,
  isConfirmedFailedToTurnOff,
  NIGHT_DIMENSIONS_EXPLANATION,
  NIGHT_OUTCOME_EXPLANATION,
  NODE_DEGRADED_COLOR,
  SENSOR_EVIDENCE_TYPES,
  WARNING_RULE_LABEL,
};
