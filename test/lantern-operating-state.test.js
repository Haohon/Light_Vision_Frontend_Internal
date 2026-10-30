import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  countFaultsByOperatingState,
  getLanternCountedState,
  getLanternOperatingState,
} from '../src/features/map/lanternStateInfo.js';
import { buildLanternPointsGeoJson } from '../src/features/map/mapGeoJson.js';
import { FAULT_ISSUE_STATES } from '../src/features/map/mapConstants.js';

/*
| User rule 2026-10-13: inside an area the live map's first layer shows every
| lantern ON or OFF only. A lantern's operating state is kept apart from its
| health: a faulty lantern is ON or OFF by its own reading -- mostly OFF -- and
| its fault markers are drawn only once Fault is picked.
*/

afterEach(() => mock.timers.reset());
const at = (iso) => mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });

// Map-profile points as the 13 Oct 08:56 snapshot served them.
// R08: switched on (lamp 'on') but drawing 10.2 W -- a lamp that is not lighting.
const lampFault7C79 = () => ({
  lantern_id: '7C79',
  eui64: '7C79',
  node_id: '7C79',
  node_class: 'node-ftd',
  group_id: 'SP_JRIA8',
  status: 'faulty',
  current_state: 'faulty',
  lamp_state: 'on',
  controller_status: 'stale',
  health_status: 'FAULTY',
  fault_code: 'LANTERN_FAULT_ON',
  fault_domain: 'lantern_or_controller',
  severity: 'major',
  rule_id: 'R08',
  active_rule_id: 'R08',
  lifecycle_status: 'ACTIVE',
  rule_category: 'LANTERN_FAULT',
  effective_command: 'ON',
  classification_evidence: {
    zcd: 1,
    irms: 0.156,
    vrms: 247.83,
    power_w: 10.2,
    effective_command: 'ON',
  },
  classification_authority: 'streetlight_rule_engine_v2',
  brightness: 0,
  last_seen: '2026-10-12T22:50:45.066Z',
  pwr: 10.2,
  vrms: 247.83,
  irms: 0.156,
  availability_status: 'STALE',
  power_loss_status: 'NORMAL',
  lantern_fault_status: 'ACTIVE',
});
// R11: over-voltage, and the lamp is drawing 191.9 W -- lit.
const overVoltageE2C9 = () => ({
  lantern_id: 'E2C9',
  eui64: 'E2C9',
  node_id: 'E2C9',
  node_class: 'node-ftd',
  group_id: 'SP_2/ 152',
  status: 'supply_fault',
  current_state: 'supply_fault',
  lamp_state: 'on',
  controller_status: 'stale',
  health_status: 'SUPPLY_FAULT',
  fault_code: 'HIGH_VOLTAGE',
  fault_domain: 'supply',
  severity: 'critical',
  rule_id: 'R11',
  active_rule_id: 'R11',
  lifecycle_status: 'ACTIVE',
  rule_category: 'POWER_FAULT',
  effective_command: 'ON',
  classification_evidence: {
    zcd: 1,
    irms: 0.76,
    vrms: 257.05,
    power_w: 191.9,
    effective_command: 'ON',
  },
  classification_authority: 'streetlight_rule_engine_v2',
  brightness: 0,
  last_seen: '2026-10-12T23:10:59.059Z',
  pwr: 191.9,
  vrms: 257.05,
  irms: 0.76,
  availability_status: 'STALE',
  power_loss_status: 'NORMAL',
  lantern_fault_status: 'NORMAL',
});
// R12: a power cut, so no mains whatever the node was told.
const powerLoss8E9C = () => ({
  lantern_id: '8E9C',
  eui64: '8E9C',
  node_id: '8E9C',
  node_class: 'node-ftd',
  group_id: 'SP_SJRB',
  status: 'power_loss',
  current_state: 'power_loss',
  lamp_state: 'on',
  controller_status: 'stale',
  health_status: 'SUPPLY_FAULT',
  fault_code: 'POWER_LOSS',
  fault_domain: 'supply',
  severity: 'critical',
  rule_id: 'R12',
  active_rule_id: 'R12',
  lifecycle_status: 'ACTIVE',
  rule_category: 'POWER_FAULT',
  effective_command: 'ON',
  classification_authority: 'streetlight_rule_engine_v2',
  brightness: 0,
  last_seen: '2026-10-12T23:00:00.008Z',
  pwr: 0,
  vrms: 0,
  irms: 0.017,
  availability_status: 'STALE',
  power_loss_status: 'ACTIVE',
  lantern_fault_status: 'NORMAL',
});
const healthy = (state, lastSeen) => ({
  ...overVoltageE2C9(),
  lantern_id: 'F606',
  eui64: 'F606',
  node_id: 'F606',
  status: state,
  current_state: state,
  lamp_state: state,
  health_status: 'NORMAL',
  fault_code: null,
  fault_domain: null,
  severity: 'normal',
  rule_id: state === 'on' ? 'R02' : 'R01',
  active_rule_id: null,
  lifecycle_status: 'NORMAL',
  rule_category: 'NORMAL',
  last_seen: lastSeen,
  pwr: state === 'on' ? 120 : 0,
  classification_evidence: undefined,
});

// 07:30 MYT on 13 Oct, before the morning reset.
const DAWN = '2026-10-12T23:30:00.000Z';
// 10:00 MYT, after it.
const MORNING = '2026-10-13T02:00:00.000Z';

test('a faulty lantern is ON or OFF by the power it draws, and keeps its fault', () => {
  at(DAWN);
  const dark = lampFault7C79();
  const lit = overVoltageE2C9();
  assert.equal(getLanternCountedState(dark), 'LANTERN_FAULT');
  assert.equal(getLanternCountedState(lit), 'SUPPLY_FAULT');
  // Switched on, but 10.2 W is not a lamp lighting: the controller's 'on' is
  // not enough.
  assert.equal(getLanternOperatingState(dark), 'OFF');
  assert.equal(getLanternOperatingState(lit), 'ON');
});

test('a power cut is OFF whatever the node reports', () => {
  at(DAWN);
  const cut = powerLoss8E9C();
  assert.equal(getLanternCountedState(cut), 'CRITICAL');
  assert.equal(getLanternOperatingState(cut), 'OFF');
});

test('a lit faulty lantern follows the clock rules every lantern does', () => {
  // Its reading is from before 09:00, so the morning reset puts it OFF -- the
  // fault stands on the health axis.
  at(MORNING);
  const lit = overVoltageE2C9();
  assert.equal(getLanternOperatingState(lit), 'OFF');
  assert.equal(getLanternCountedState(lit), 'SUPPLY_FAULT');

  // Lit at 18:20 and asked at 18:30: nothing is ON before the 19:00
  // switch-on. At 19:05 the same reading is ON.
  mock.timers.reset();
  at('2026-10-13T10:30:00.000Z');
  const evening = { ...overVoltageE2C9(), last_seen: '2026-10-13T10:20:00.000Z' };
  assert.equal(getLanternOperatingState(evening), 'OFF');
  mock.timers.reset();
  at('2026-10-13T11:05:00.000Z');
  assert.equal(getLanternOperatingState({ ...evening }), 'ON');
});

test('with no power reading the controller lamp state decides', () => {
  at(DAWN);
  const unmeasured = { ...overVoltageE2C9(), pwr: null, classification_evidence: { vrms: 257.05 } };
  assert.equal(getLanternOperatingState(unmeasured), 'ON');
  assert.equal(getLanternOperatingState({ ...unmeasured, lamp_state: 'off' }), 'OFF');
});

test('a healthy lantern is ON or OFF as it is presented', () => {
  at(DAWN);
  assert.equal(getLanternOperatingState(healthy('on', '2026-10-12T23:20:00.000Z')), 'ON');
  assert.equal(getLanternOperatingState(healthy('off', '2026-10-12T23:20:00.000Z')), 'OFF');
});

test('faults split by whether they are lit, for the ON figure and the Off with a fault row', () => {
  at(DAWN);
  const devices = [
    lampFault7C79(),
    overVoltageE2C9(),
    powerLoss8E9C(),
    healthy('on', '2026-10-12T23:20:00.000Z'),
  ];
  assert.deepEqual(countFaultsByOperatingState(devices), { onFault: 1, offFault: 2 });
  assert.deepEqual(countFaultsByOperatingState(null), { onFault: 0, offFault: 0 });
});

test('the first layer draws ON or OFF only; a fault filter draws the fault markers', () => {
  at(DAWN);
  const devices = [
    lampFault7C79(),
    overVoltageE2C9(),
    powerLoss8E9C(),
    healthy('on', '2026-10-12T23:20:00.000Z'),
  ];
  const build = (presentation) =>
    buildLanternPointsGeoJson({
      devices,
      getLanternPosition: () => [101.69, 3.07],
      getLanternState: (device) => getLanternCountedState(device),
      getLanternIssueState: (device) => getLanternCountedState(device),
      getLanternOperatingState,
      presentation,
    }).features.map((feature) => feature.properties);

  const firstLayer = build('operating');
  assert.deepEqual(
    firstLayer.map((p) => p.status),
    ['OFF', 'ON', 'OFF', 'ON'],
  );
  // issueState repeats the operating state, so no fault sprite is drawn and no
  // shadow steps aside for one.
  firstLayer.forEach((p) => {
    assert.equal(p.issueState, p.status);
    assert.ok(!FAULT_ISSUE_STATES.includes(p.issueState));
  });

  const faults = build('faults');
  assert.deepEqual(
    faults.map((p) => p.status),
    ['FAULT', 'FAULT', 'FAULT', 'ON'],
  );
  assert.deepEqual(
    faults.map((p) => p.issueState),
    ['LANTERN_FAULT', 'SUPPLY_FAULT', 'CRITICAL', 'ON'],
  );
});

test('a picked Device fault or Site issue row rings its lanterns in red, drawn in their operating colour', () => {
  // User, 2026-10-16: zoomed in they are not red markers but ON / OFF /
  // UNKNOWN with a red ring; zoomed out the fault sprite still marks them.
  at(DAWN);
  const devices = [
    lampFault7C79(),
    overVoltageE2C9(),
    powerLoss8E9C(),
    healthy('on', '2026-10-12T23:20:00.000Z'),
  ];
  const picked = new Set([devices[0], devices[2]]);
  const ringed = buildLanternPointsGeoJson({
    devices,
    getLanternPosition: () => [101.69, 3.07],
    getLanternState: (device) => getLanternCountedState(device),
    getLanternIssueState: (device) => getLanternCountedState(device),
    getLanternOperatingState,
    presentation: 'highlight',
    isHighlighted: (device) => picked.has(device),
  }).features.map((feature) => feature.properties);
  // Never FAULT: every lantern is its operating state.
  assert.deepEqual(
    ringed.map((p) => p.status),
    ['OFF', 'ON', 'OFF', 'ON'],
  );
  // The picked ones carry the ring and keep their fault for the overview sprite.
  assert.deepEqual(
    ringed.map((p) => p.highlighted === true),
    [true, false, true, false],
  );
  assert.deepEqual(
    ringed.map((p) => p.issueState),
    ['LANTERN_FAULT', 'ON', 'CRITICAL', 'ON'],
  );
});

test('a Site issue row marks its lanterns with the site-issue icon zoomed out, even when their issue is not a fault', () => {
  // User, 2026-10-16: Late power ON and Under-voltage highlight like the
  // Device fault rows; their lanterns' own issue state is not a fault.
  at(DAWN);
  const late = healthy('on', '2026-10-12T23:20:00.000Z');
  const devices = [late, powerLoss8E9C(), lampFault7C79()];
  const props = buildLanternPointsGeoJson({
    devices,
    getLanternPosition: () => [101.69, 3.07],
    getLanternState: (device) => getLanternCountedState(device),
    getLanternIssueState: (device) => getLanternCountedState(device),
    getLanternOperatingState,
    presentation: 'highlight',
    isHighlighted: () => true,
    highlightFallbackIssueState: 'SITE_ISSUE',
  }).features.map((feature) => feature.properties);
  // A site issue keeps its own icon; anything else (here a lamp fault on a
  // late lantern) shows the site-issue icon of the row picked.
  assert.deepEqual(
    props.map((p) => p.issueState),
    ['SITE_ISSUE', 'CRITICAL', 'SITE_ISSUE'],
  );
  assert.deepEqual(
    props.map((p) => p.status),
    ['ON', 'OFF', 'OFF'],
    'drawn in their operating colour',
  );
  assert.ok(props.every((p) => p.highlighted === true));
});
