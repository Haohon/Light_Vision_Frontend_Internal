import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEVICE_HEALTH,
  SEVERITY_CRITICAL,
  SEVERITY_MAJOR,
  SEVERITY_WARNING,
  fieldReportIncidentOf,
  primaryIncidentOf,
  summarizeLanternCard,
} from '../src/features/map/lanternCardSummary.js';

/*
 * The Lantern Details card's headline (user spec 2026-10-19): device health,
 * severity and the incident, on the Node Fault Matrix's words.
 */

test('a healthy lantern: Normal, no severity, no incident', () => {
  const summary = summarizeLanternCard({ record: {}, state: 'ON' });
  assert.equal(summary.health, DEVICE_HEALTH.NORMAL);
  assert.equal(summary.severity, null);
  assert.equal(summary.primary, null);
  assert.deepEqual(summary.more, []);
});

// Device fault layer 2 (user, 29 Oct): a node fault, shown as a warning.
test('the lamp failed to turn on (R17): Lantern Faulty since 6 Nov, Warning', () => {
  const summary = summarizeLanternCard({
    record: { active_rule_id: 'R17' },
    state: 'NODE_FAULT',
    ruleId: 'R17',
  });
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
  assert.equal(summary.severity, SEVERITY_WARNING);
  assert.equal(summary.primary.headline, 'Lamp failed to turn on');
  assert.equal(summary.primary.detail, 'Told ON with power, but the lamp drew no current');
});

test('lighting that cannot be verified names the current sensor', () => {
  const summary = summarizeLanternCard({
    record: { active_rule_id: 'R17', lighting_unverified: true },
    state: 'NODE_FAULT',
    ruleId: 'R17',
  });
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
  assert.equal(summary.primary.headline, 'Lighting cannot be verified');
  assert.equal(summary.primary.detail, 'Current measurement unreliable (Isen fault)');
});

test('a lamp the node holds off is the lantern since 6 Nov, in R17 words', () => {
  const record = { active_rule_id: 'R08', node_outputs: '0/0/1' };
  const summary = summarizeLanternCard({ record, state: 'NODE_FAULT', ruleId: 'R08' });
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
  assert.equal(summary.primary.detail, 'Told ON with power, but the lamp drew no current');
});

test('a dark lamp the node switched is the lantern', () => {
  const summary = summarizeLanternCard({
    record: { active_rule_id: 'R08', node_outputs: '1/0/0' },
    state: 'LANTERN_FAULT',
    ruleId: 'R08',
  });
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
  // Rule Matrix: R08 is Major (user, 22 Oct).
  assert.equal(summary.severity, SEVERITY_MAJOR);
  // User mock-up, 20 Oct: the two lines of a lantern fault.
  assert.equal(summary.primary.headline, 'Lantern out of service');
  assert.equal(summary.primary.detail, 'Told ON with power, but the lamp is not lighting');
});

test('a relay stuck closed is the lantern since 6 Nov; the voltage sensor stays Node Degraded', () => {
  const r17 = summarizeLanternCard({
    record: { active_rule_id: 'R18' },
    state: 'NODE_FAULT',
    ruleId: 'R18',
  });
  assert.equal(r17.health, DEVICE_HEALTH.LANTERN_FAULTY);
  assert.equal(r17.severity, SEVERITY_WARNING);
  assert.equal(r17.primary.headline, "Light won't switch off");
  const r05 = summarizeLanternCard({
    record: { active_rule_id: 'R05' },
    state: 'SENSOR_FAULT',
    ruleId: 'R05',
  });
  assert.equal(r05.health, DEVICE_HEALTH.NODE_DEGRADED);
  assert.equal(r05.primary.headline, 'Voltage sensor failed');
  assert.equal(r05.primary.detail, 'Reads 0 V while the supply is on (zero-cross detected)');
  const zcd = summarizeLanternCard({
    record: { active_rule_id: 'R05', classification_evidence: { zcd_degraded: true } },
    state: 'SENSOR_FAULT',
    ruleId: 'R05',
  });
  assert.match(zcd.primary.detail, /zero-cross/);
});

test('a supply problem is the site: Normal health, Critical severity', () => {
  const r12 = summarizeLanternCard({
    record: { active_rule_id: 'R12' },
    state: 'CRITICAL',
    ruleId: 'R12',
  });
  // User, 28 Oct: a power cut leaves device health Normal.
  assert.equal(r12.health, DEVICE_HEALTH.NORMAL);
  assert.equal(r12.severity, SEVERITY_CRITICAL);
  assert.equal(r12.primary.headline, 'No power');
  // A power-cut message with no rule behind it, in a blackout group.
  const grouped = summarizeLanternCard({ record: { blackout_cluster_id: 7 }, state: 'CRITICAL' });
  assert.equal(grouped.primary.headline, 'Group power loss');
  assert.equal(grouped.health, DEVICE_HEALTH.NORMAL);
  // Historical records name their group as blackout_group_id.
  const reviewed = summarizeLanternCard({
    record: { active_rule_id: 'R12', blackout_group_id: 105572 },
    reviewed: true,
    state: 'CRITICAL',
    ruleId: 'R12',
  });
  assert.equal(reviewed.primary.headline, 'Group power loss');
  // A live record's blackout_group_id is the fleet feed's street, not a group
  // (E2D2, 30 Oct): the Site issues rows count it as Individual supply loss.
  const live = summarizeLanternCard({
    record: { active_rule_id: 'R12', blackout_group_id: 'SP_9/ 152', blackout_status: 'RESOLVED' },
    state: 'CRITICAL',
    ruleId: 'R12',
  });
  assert.equal(live.primary.headline, 'No power');
});

test('a device fault with a power loss is still the device fault', () => {
  const record = {
    active_rule_id: 'R08',
    node_outputs: '1/0/0',
    secondary_faults: [{ rule_id: 'R12' }],
  };
  const summary = summarizeLanternCard({ record, state: 'LANTERN_FAULT', ruleId: 'R08' });
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
});

test('the under-voltage warning and late power ON are incidents, not faults', () => {
  const summary = summarizeLanternCard({
    record: {},
    state: 'ON',
    warningRuleId: 'R10',
    latePowerOnMinutes: 24,
  });
  assert.equal(summary.health, DEVICE_HEALTH.NORMAL);
  // Rule Matrix: R10 is Major; it stays a site issue, not a device fault.
  assert.equal(summary.severity, SEVERITY_MAJOR);
  assert.equal(summary.incidents.length, 2);
  assert.equal(summary.primary.headline, 'Power arrived 24 min late');
});

test('the counted fault leads and the rest count as more', () => {
  const record = {
    active_rule_id: 'R08',
    node_outputs: '1/0/0',
    secondary_faults: [{ rule_id: 'R06' }],
  };
  const summary = summarizeLanternCard({
    record,
    state: 'LANTERN_FAULT',
    ruleId: 'R08',
    warningRuleId: 'R10',
  });
  assert.equal(summary.primary.ruleId, 'R08');
  assert.equal(summary.more.length, 2);
  // R06 was the node's; since 6 Nov it is the lantern's too.
  assert.equal(summary.health, DEVICE_HEALTH.LANTERN_FAULTY);
  assert.equal(summary.severity, SEVERITY_MAJOR, 'R08 and R10 Major, R06 Warning');
});

test('a retained rule id that is not the counted state does not name the incident', () => {
  // A stale lantern keeps R18 while it is counted under a power loss.
  const incident = primaryIncidentOf({ active_rule_id: 'R18' }, 'CRITICAL', 'R18');
  assert.equal(incident.ruleId, 'R12');
  assert.equal(primaryIncidentOf({ active_rule_id: 'R18' }, 'OFF', 'R18'), null);
});

test('no reading to judge on, or out of service: Unknown and nothing else', () => {
  const summary = summarizeLanternCard({
    record: { active_rule_id: 'R17' },
    state: 'NODE_FAULT',
    ruleId: 'R17',
    judgeable: false,
  });
  assert.equal(summary.health, DEVICE_HEALTH.UNKNOWN);
  assert.equal(summary.severity, null);
  assert.deepEqual(summary.incidents, []);
});

test('a fault awaiting confirmation is shown but moves neither health nor severity', () => {
  const summary = summarizeLanternCard({ record: {}, state: 'ON', pending: 'R08' });
  assert.equal(summary.health, DEVICE_HEALTH.NORMAL);
  assert.equal(summary.severity, null);
  assert.equal(summary.pending.headline, 'Lantern out of service');
});

// User, 21 Oct: a Project / Construction lantern's Incident box shows its
// field report's note.
test('an open Project / Construction report puts its note in the Incident box', () => {
  const report = {
    status: 'open',
    problem_type: 'project',
    note: ' Converted to Telco pole ',
    found_at: '2025-07-03T19:43:00Z',
  };
  assert.deepEqual(fieldReportIncidentOf(report), {
    headline: 'Converted to Telco pole',
    detail: 'Field report · Project / Construction since 04 Jul 2025',
  });
  assert.equal(
    fieldReportIncidentOf({ ...report, problem_type: 'node_issue' }).headline,
    'Converted to Telco pole',
  );
  assert.equal(fieldReportIncidentOf({ ...report, problem_type: 'accident' }), null);
  assert.equal(fieldReportIncidentOf({ ...report, status: 'restored' }), null);
  assert.equal(fieldReportIncidentOf({ ...report, note: '  ' }), null);
  assert.equal(fieldReportIncidentOf(null), null);
});

// 8F31, 4 Nov 07:15 (user: "power cut outside lit hours, after 7 am and
// before 7 pm, is not an incident"): its latest heartbeat is an E2 after the
// switch-off, the rule engine opens nothing, and the card has no incident.
test('a power cut outside the lit hours is no incident; inside them it is the supply loss', () => {
  const day = summarizeLanternCard({
    record: { ack_code: 'E2', active_rule_id: 'R01' },
    state: 'OFF',
    ruleId: 'R01',
  });
  assert.equal(day.health, DEVICE_HEALTH.NORMAL);
  assert.equal(day.severity, null);
  assert.equal(day.primary, null);
  assert.deepEqual(day.incidents, []);
  // Inside them the engine opens the supply loss (R12): that one incident.
  const night = summarizeLanternCard({
    record: { ack_code: 'E2', active_rule_id: 'R12' },
    state: 'CRITICAL',
    ruleId: 'R12',
  });
  assert.equal(night.incidents.length, 1);
  assert.equal(night.primary.headline, 'No power');
});
