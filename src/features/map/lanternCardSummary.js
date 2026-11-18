/*
 * The Lantern Details card's headline (user spec 2026-10-19, after the Node
 * Fault Matrix):
 *
 *   Device health  Normal / Node Degraded / Node Faulty / Lantern Faulty /
 *                  Multiple Faults / Unknown
 *   Severity       none / Warning / Critical -- the highest open incident
 *   Incident       the primary incident in words, and how many more
 *
 * Node Faulty is a node that keeps the lantern dark (control failed OFF, or
 * lighting it can no longer verify); Node Degraded is a node fault the lantern
 * keeps working through (a sensor, its clock, or a lamp it will not switch
 * off). Supply problems are the site's, not the device's: they raise an
 * incident and a severity but leave device health Normal -- the same split as
 * the right panel's Device faults and Site issues (stateDimensions.js).
 */
import { getControllerFaultRuleId } from '../../utils/controllerFault.js';
import {
  normalizeStreetlightRuleId,
  STREETLIGHT_RULES,
} from '../../utils/streetlightRulePresentation.js';
import { isFaultIssueState } from './lanternStateInfo.js';

export const DEVICE_HEALTH = Object.freeze({
  NORMAL: 'Normal',
  NODE_DEGRADED: 'Node Degraded',
  NODE_FAULTY: 'Node Faulty',
  LANTERN_FAULTY: 'Lantern Faulty',
  ASSET_FAULT: 'Asset Fault',
  MULTIPLE: 'Multiple Faults',
  UNKNOWN: 'Unknown',
});

// The Rule Matrix's severities (user, 22 Oct: one name, category and
// severity per rule).
export const SEVERITY_WARNING = 'Warning';
export const SEVERITY_MAJOR = 'Major';
export const SEVERITY_CRITICAL = 'Critical';

// The part of the installation an incident is about.
const NODE_FAULTY = 'node_faulty';
const NODE_DEGRADED = 'node_degraded';
const LANTERN = 'lantern';
const ASSET = 'asset';
const SITE = 'site';

/*
 * Two lines on the card (user mock-ups, 20 Oct): what it means for the
 * lantern, then the evidence behind it -- "Lantern out of service / No load
 * detected while expected ON". `text` joins them for lists and tooltips.
 */
const incident = (key, part, severity, headline, detail, extra = {}) => ({
  key,
  part,
  severity,
  headline,
  detail,
  text: `${headline} — ${detail}`,
  ...extra,
});

// Plain words (user, 22 Oct): the workbook's "Control failed OFF / ON" reads
// backwards -- it names the position the control is stuck in.
const CONTROL_FAILED_OFF = 'Told ON with power, but the lamp drew no current';

/*
 * User rule 6 Nov 2026 ("all blame to lantern fault"): every fault the system
 * detects on the node is the lantern's -- the card says Lantern Faulty, as the
 * panel counts it under Lantern fault. The rule's own words stay. Only the
 * voltage sensor (R05) and the failed-result-bit rules (R21, R22) keep Node
 * Degraded; Node Faulty comes from a fault reported by hand
 * (reportedIssueIncident).
 */
const DETECTED_ON_NODE = LANTERN;

const RULE_INCIDENTS = Object.freeze({
  R04: [DETECTED_ON_NODE, SEVERITY_WARNING, 'Day burner', 'Lit during the day while told OFF'],
  R05: [
    NODE_DEGRADED,
    SEVERITY_WARNING,
    'Voltage sensor failed',
    'Reads 0 V while the supply is on (zero-cross detected)',
  ],
  R06: [
    DETECTED_ON_NODE,
    SEVERITY_WARNING,
    'Controller clock failed',
    'No GPS time fix; the timetable may drift',
  ],
  R07: [
    DETECTED_ON_NODE,
    SEVERITY_WARNING,
    'Node sensor degraded',
    'Zero-cross detection unreliable (ZCD fault)',
  ],
  R08: [
    LANTERN,
    SEVERITY_MAJOR,
    'Lantern out of service',
    'Told ON with power, but the lamp is not lighting',
  ],
  R09: [
    LANTERN,
    SEVERITY_MAJOR,
    'Lantern out of service',
    'Told DIM with power, but the lamp is not lighting',
  ],
  R10: [
    SITE,
    SEVERITY_MAJOR,
    'Voltage too low',
    'Supply under the normal band; the lantern is still lit',
  ],
  R11: [
    SITE,
    SEVERITY_CRITICAL,
    'Voltage too high',
    'Supply over the normal band; the lantern is at risk of damage',
  ],
  R12: [SITE, SEVERITY_CRITICAL, 'No power', 'Supply lost at this lantern'],
  R13: [SITE, SEVERITY_CRITICAL, 'Area blackout', 'Supply lost across the area'],
  R14: [ASSET, SEVERITY_MAJOR, 'Pole or equipment problem', 'Inspect on site'],
  R15: [SITE, SEVERITY_MAJOR, 'Unstable power', 'Supply flickering; the lantern is still lit'],
  R18: [
    DETECTED_ON_NODE,
    SEVERITY_WARNING,
    "Light won't switch off",
    'Told OFF, but the controller will not switch the lamp off',
  ],
  // A warning since 29 Oct (user: the node fault "shows warning state").
  R17: [DETECTED_ON_NODE, SEVERITY_WARNING, 'Lamp failed to turn on', CONTROL_FAILED_OFF],
  R16: [
    DETECTED_ON_NODE,
    SEVERITY_CRITICAL,
    'Lighting cannot be verified',
    'Current sensor failed: whether the lamp lights cannot be read',
  ],
  R19: [
    DETECTED_ON_NODE,
    SEVERITY_WARNING,
    'Node sensor degraded',
    'Voltage and zero-cross sensors failed; on/off read from the current',
  ],
  R20: [
    DETECTED_ON_NODE,
    SEVERITY_CRITICAL,
    'Lantern out of service',
    'Control and current sensor both failed: lamp state unknown',
  ],
  // Node degraded (user, 27 Oct): the lamp works; only the node's own
  // result bit reports the command failed.
  R21: [
    NODE_DEGRADED,
    SEVERITY_WARNING,
    'Node degraded',
    'Told ON and lit, but the controller reports the switch-on failed',
  ],
  R22: [
    NODE_DEGRADED,
    SEVERITY_WARNING,
    'Node degraded',
    'Told OFF and off, but the controller reports the switch-off failed',
  ],
});

// A lantern counted under a fault state no current rule explains (a
// power-cut message, a stale lantern's retained fault).
const STATE_FALLBACK_RULES = Object.freeze({
  CRITICAL: 'R12',
  BLACKOUT: 'R13',
  ASSET_FAULT: 'R14',
  LANTERN_FAULT: 'R08',
  DAY_BURNER: 'R04',
});

const evidenceOf = (record) =>
  record?.classification_evidence && typeof record.classification_evidence === 'object'
    ? record.classification_evidence
    : {};

const isLightingUnverified = (record) =>
  record?.lighting_unverified === true ||
  String(record?.display_state || '').toUpperCase() === 'UNVERIFIED';

// One rule's incident on this lantern, or null for a rule that is not one.
export function incidentForRule(ruleId, record = {}) {
  const id = normalizeStreetlightRuleId(ruleId);
  const row = RULE_INCIDENTS[id];
  if (!row) return null;
  const evidence = evidenceOf(record);
  if (id === 'R17' && isLightingUnverified(record)) {
    return incident(
      id,
      DETECTED_ON_NODE,
      SEVERITY_CRITICAL,
      'Lighting cannot be verified',
      'Current measurement unreliable (Isen fault)',
      { ruleId: id },
    );
  }
  // A past night's R08 whose controller held the lamp off is the R17 it is
  // (utils/controllerFault.js): R17's incident, id and severity.
  if (id === 'R08' && getControllerFaultRuleId(record, id)) return incidentForRule('R17', record);
  if (id === 'R05' && evidence.zcd_degraded === true) {
    return incident(
      id,
      NODE_DEGRADED,
      SEVERITY_WARNING,
      'Node sensors degraded',
      'Voltage and zero-cross readings unreliable (Vsen and ZCD fault)',
      { ruleId: id },
    );
  }
  // The group the Site issues rows read (stateDimensions getSiteCondition).
  // Not blackout_group_id: the fleet feed fills that with the lantern's street
  // on every live record (E2D2, 30 Oct); a reviewed hour's is mapped here by
  // summarizeLanternCard.
  if (id === 'R12' && record?.blackout_cluster_id) {
    return incident(
      id,
      SITE,
      SEVERITY_CRITICAL,
      'Group power loss',
      'Supply lost with nearby lanterns',
      { ruleId: id },
    );
  }
  if (id === 'R14' && evidence.critical_combination === true) {
    return incident(
      id,
      ASSET,
      SEVERITY_CRITICAL,
      'Pole or equipment problem',
      'Pole struck and leaning',
      { ruleId: id },
    );
  }
  return incident(id, ...row, { ruleId: id });
}

/*
 * The incident the lantern is counted for. The rule names it only when it is
 * the rule behind that state: a stale lantern keeps its last rule id, so the
 * id alone is not proof of the current fault (liveIncidentLanterns.js does
 * the same).
 */
export function primaryIncidentOf(record = {}, state = '', ruleId = null) {
  if (!isFaultIssueState(state)) return null;
  const id = normalizeStreetlightRuleId(ruleId || record?.active_rule_id || record?.rule_id);
  const controllerRule = id ? getControllerFaultRuleId(record, id) : null;
  const ruleState = STREETLIGHT_RULES[id]?.state;
  if (
    id &&
    (ruleState === state ||
      (['NODE_FAULT', 'LANTERN_FAULT'].includes(state) && controllerRule) ||
      // A node rule shown as the lantern fault it is counted as (6 Nov).
      (state === 'LANTERN_FAULT' && ['NODE_FAULT', 'SENSOR_FAULT'].includes(ruleState)))
  ) {
    return incidentForRule(controllerRule || id, record);
  }
  if (STATE_FALLBACK_RULES[state]) return incidentForRule(STATE_FALLBACK_RULES[state], record);
  if (state === 'NODE_FAULT') {
    return incident(
      state,
      DETECTED_ON_NODE,
      SEVERITY_CRITICAL,
      'Controller fault',
      'The node may not switch the lamp',
    );
  }
  if (state === 'SENSOR_FAULT') {
    return incident(
      state,
      NODE_DEGRADED,
      SEVERITY_WARNING,
      'Node sensor degraded',
      'A sensor reading is unreliable',
    );
  }
  if (state === 'SUPPLY_FAULT') {
    return incident(
      state,
      SITE,
      SEVERITY_WARNING,
      'Supply voltage out of range',
      'Check the supply',
    );
  }
  return null;
}

const SEVERITY_RANK = { [SEVERITY_CRITICAL]: 3, [SEVERITY_MAJOR]: 2, [SEVERITY_WARNING]: 1 };

const secondaryRuleIdsOf = (record) =>
  (Array.isArray(record?.secondary_faults) ? record.secondary_faults : [])
    .map((fault) => normalizeStreetlightRuleId(fault?.rule_id || fault))
    .filter(Boolean);

/*
 * `state` is the lantern's counted state (the live map's, or the reviewed
 * hour's); `judgeable` is false for a lantern with no reading the map can
 * stand on, or out of service -- neither raises a fault (stateDimensions.js).
 * `pending` is a fault still waiting for its confirming reading: shown, but
 * not yet an active incident, so it moves neither health nor severity.
 * `reviewed` is a Historical hour, whose record names its blackout group
 * blackout_group_id (s5-api markHistoricalBlackoutRows).
 */
export function summarizeLanternCard({
  record: input = {},
  reviewed = false,
  state = '',
  ruleId = null,
  judgeable = true,
  pending = null,
  warningRuleId = null,
  latePowerOnMinutes = null,
  latePowerOnDetail = null,
  reportedIssue = null,
} = {}) {
  if (!judgeable) {
    return {
      health: DEVICE_HEALTH.UNKNOWN,
      severity: null,
      incidents: [],
      primary: null,
      more: [],
      pending: null,
    };
  }
  const record =
    reviewed && input?.blackout_group_id && !input.blackout_cluster_id
      ? { ...input, blackout_cluster_id: input.blackout_group_id }
      : input;
  const incidents = [];
  const add = (entry) => {
    if (entry && !incidents.some((existing) => existing.key === entry.key)) incidents.push(entry);
  };
  add(primaryIncidentOf(record, state, ruleId));
  secondaryRuleIdsOf(record).forEach((id) => add(incidentForRule(id, record)));
  if (Number.isFinite(latePowerOnMinutes)) {
    add(
      incident(
        'LATE_POWER_ON',
        SITE,
        SEVERITY_WARNING,
        `Power arrived ${latePowerOnMinutes} min late`,
        'The supply came after the timetable switch-on',
        { title: latePowerOnDetail },
      ),
    );
  }
  if (warningRuleId) add(incidentForRule(warningRuleId, record));
  add(reportedIssueIncident(reportedIssue));
  // A power cut (E2) is an incident only as the supply loss the rule engine
  // opens for it inside the lit hours (R12 / R13). From 07:00 to 19:00 it is
  // the feeder's switch-off: no incident, so the box reads "No active
  // incident" (user, 4 Nov; on 29 Oct the card still said "Power cut").

  // The counted fault leads; the rest follow by severity.
  const [first, ...rest] = incidents;
  rest.sort((a, b) => (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0));
  const ordered = first ? [first, ...rest] : [];

  const parts = new Set(ordered.map((entry) => entry.part));
  const nodePart = parts.has(NODE_FAULTY) || parts.has(NODE_DEGRADED);
  let health = DEVICE_HEALTH.NORMAL;
  if (parts.has(LANTERN) && nodePart) health = DEVICE_HEALTH.MULTIPLE;
  else if (parts.has(NODE_FAULTY)) health = DEVICE_HEALTH.NODE_FAULTY;
  else if (parts.has(NODE_DEGRADED)) health = DEVICE_HEALTH.NODE_DEGRADED;
  else if (parts.has(LANTERN)) health = DEVICE_HEALTH.LANTERN_FAULTY;
  else if (parts.has(ASSET)) health = DEVICE_HEALTH.ASSET_FAULT;

  const severity = ordered.reduce(
    (highest, entry) =>
      (SEVERITY_RANK[entry.severity] || 0) > (SEVERITY_RANK[highest] || 0)
        ? entry.severity
        : highest,
    null,
  );

  const pendingIncident = !ordered.length && pending ? incidentForRule(pending, record) : null;
  return {
    health,
    severity,
    incidents: ordered,
    primary: ordered[0] || null,
    more: ordered.slice(1),
    pending: pendingIncident,
  };
}

/*
 * A lantern out of service under a Project / Construction field report: the
 * Incident box leads with the report's note -- why it is out (user, 21 Oct:
 * "Converted to Telco pole") -- rather than "Cannot be judged". Node issue
 * reports are listed under Project / Construction too. Null for any other
 * report, a closed one, or one with no note.
 */
const PROJECT_REPORT_TYPES = new Set(['project', 'node_issue']);
const reportDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});
export function fieldReportIncidentOf(report) {
  if (
    !report ||
    report.status !== 'open' ||
    !PROJECT_REPORT_TYPES.has(String(report.problem_type || ''))
  )
    return null;
  const note = String(report.note || '').trim();
  if (!note) return null;
  const foundMs = Date.parse(report.found_at || report.created_at || '');
  return {
    headline: note,
    detail: `Field report · Project / Construction${Number.isFinite(foundMs) ? ` since ${reportDate.format(foundMs)}` : ''}`,
  };
}

/*
 * An issue an operator reported by hand from the Field report tab (user rule
 * 6 Nov 2026): the card names it as the panel counts it. Node fault is only
 * ever this.
 */
const REPORTED_ISSUES = Object.freeze({
  lantern_fault: [LANTERN, SEVERITY_MAJOR, 'Lantern fault'],
  node_fault: [NODE_FAULTY, SEVERITY_MAJOR, 'Node fault'],
  node_degraded: [NODE_DEGRADED, SEVERITY_WARNING, 'Node degraded'],
  group_power_loss: [SITE, SEVERITY_CRITICAL, 'Group power loss'],
  supply_loss: [SITE, SEVERITY_CRITICAL, 'No power'],
  late_power_on: [SITE, SEVERITY_WARNING, 'Power arrives late'],
  under_voltage: [SITE, SEVERITY_MAJOR, 'Voltage too low'],
  over_voltage: [SITE, SEVERITY_CRITICAL, 'Voltage too high'],
});
export function reportedIssueIncident(type) {
  const entry = REPORTED_ISSUES[String(type || '')];
  if (!entry) return null;
  const [part, severity, headline] = entry;
  return incident(`REPORTED:${type}`, part, severity, headline, 'Reported from the field');
}
