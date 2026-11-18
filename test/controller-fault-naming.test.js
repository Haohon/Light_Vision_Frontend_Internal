import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { getControllerFaultRuleId } from '../src/utils/controllerFault.js';
import { getLanternDisplayState, getLanternIssueState } from '../src/utils/lanternStatus.js';
import { setMapDiagnosticsVisible } from '../src/utils/mapAudience.js';
import {
  getRuleStatePresentation,
  getStreetlightRuleLabelFor,
} from '../src/utils/streetlightRulePresentation.js';
import { getDeviceFault } from '../src/features/map/stateDimensions.js';
import { faultIncidentLanterns, problemNameFor } from '../src/features/map/liveIncidentLanterns.js';
import {
  problemExplanationOf,
  PROBLEM_EXPLANATIONS,
} from '../src/features/maintenance/maintenanceConstants.js';
import {
  classifyHeartbeatRow,
  normalizeRuleIntervals,
} from '../src/features/map/historicalStatusTimeline.js';

/*
| A lantern fault the node is to blame for is named as the node's everywhere
| (user rule 2026-10-13: "if we judge it as node problem, dont talk lantern
| fault any more, it will misguide the user"). 7CCD on SP_GEMBIRA, night of
| 12-13 Oct: told ON all night at 216-223 V, outputs ON 0 / DIM 1 / OFF 1 on
| all 34 readings, 8.1 W.
*/

afterEach(() => {
  mock.timers.reset();
  setMapDiagnosticsVisible(true);
});
// 23:30 MYT: lit hours, the reading below 10 minutes old.
const night = () =>
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-12T15:30:00.000Z') });

const lampFault = (id, nodeOutputs, extra = {}) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  controller_status: 'online',
  availability_status: 'ONLINE',
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-zigbee',
  group_id: 'SP_GEMBIRA',
  status: 'faulty',
  current_state: 'faulty',
  lamp_state: 'on',
  health_status: 'FAULTY',
  rule_id: 'R08',
  active_rule_id: 'R08',
  rule_category: 'LANTERN_FAULT',
  effective_command: 'ON',
  last_seen: '2026-10-12T15:20:00.000Z',
  pwr: 8.1,
  vrms: 220.93,
  irms: 0.129,
  zcd: 1,
  node_outputs: nodeOutputs,
  ...extra,
});

// One meaning per rule (user, 22 Oct): a past R08 whose controller held the
// lamp off is shown as the R17 it is, never as "R08, the node's".
// User rule 6 Nov 2026: every fault detected on the node is the lantern's; the
// rule keeps its R17 id and words.
test('a dark lamp whose controller holds it off is a lantern fault, still named R17', () => {
  night();
  const held = getLanternDisplayState(lampFault('7CCD', '0/1/1'));
  assert.equal(held.state, 'LANTERN_FAULT');
  assert.equal(held.displayLabel, 'LANTERN FAULT');
  assert.equal(held.ruleId, 'R17');
  assert.equal(getLanternIssueState(lampFault('7CCD', '0/1/1')), 'LANTERN_FAULT', 'the marker');
  assert.equal(getDeviceFault(lampFault('7CCD', '0/1/1')), 'LANTERN');

  // ON output set, or not reported, or no status byte at all: the lamp's.
  for (const outputs of ['1/1/1', '0/0/0', null]) {
    assert.equal(
      getLanternDisplayState(lampFault('7C6B', outputs)).state,
      'LANTERN_FAULT',
      String(outputs),
    );
    assert.equal(getDeviceFault(lampFault('7C6B', outputs)), 'LANTERN');
  }
});

test('the relay that will not open is counted as a lantern fault too (6 Nov)', () => {
  night();
  // R18 is the controller's by its own rule; even a cached record still
  // carrying the old lantern-fault status is shown as the node's.
  const relay = lampFault('61D4', null, {
    rule_id: 'R18',
    active_rule_id: 'R18',
    effective_command: 'OFF',
    pwr: 173.7,
  });
  assert.equal(
    getControllerFaultRuleId(relay),
    null,
    'not a renamed rule: R18 is the node by its own meaning',
  );
  assert.equal(getLanternDisplayState(relay).state, 'LANTERN_FAULT');
  assert.equal(getDeviceFault(relay), 'LANTERN');
});

test('the rule line and the hover popup name the controller, not the lantern', () => {
  night();
  const held = lampFault('7CCD', '0/1/1');
  assert.equal(getStreetlightRuleLabelFor(held, 'R08'), 'Lamp failed to turn on');
  const rule = getRuleStatePresentation(held, getLanternDisplayState(held));
  assert.equal(rule.label, 'Lamp failed to turn on');
  assert.equal(rule.category, 'Controller');
  assert.doesNotMatch(rule.label, /lantern/i);

  const lamp = lampFault('7C6B', '1/1/1');
  assert.equal(getStreetlightRuleLabelFor(lamp, 'R08'), 'Lantern fault while on');
  assert.equal(
    getRuleStatePresentation(lamp, getLanternDisplayState(lamp)).label,
    'Lantern fault while on',
  );
});

test('Live Incidents lists it under Lantern fault (6 Nov), by the problem the crew must fix', () => {
  night();
  const rows = faultIncidentLanterns(
    [
      lampFault('7CCD', '0/1/1'),
      lampFault('7C6B', '1/1/1'),
      lampFault('61D4', null, {
        rule_id: 'R18',
        active_rule_id: 'R18',
        effective_command: 'OFF',
        pwr: 173.7,
      }),
    ],
    {
      describe: (device) => ({
        key: device.node_id,
        id: device.node_id,
        group: device.group_id,
        parlimen: 'SEPUTEH',
      }),
    },
  );
  const row = (id) => rows.find((entry) => entry.id === id);
  assert.deepEqual(
    [row('7CCD').bucketLabel, row('7CCD').problem],
    ['Lantern fault', "Controller won't switch lamp on"],
  );
  assert.deepEqual(
    [row('7C6B').bucketLabel, row('7C6B').problem],
    ['Lantern fault', 'Lamp not lighting'],
  );
  assert.deepEqual(
    [row('61D4').bucketLabel, row('61D4').problem],
    ['Lantern fault', "Light won't switch off"],
  );
  assert.equal(
    problemNameFor(lampFault('7CCD', '0/1/1'), 'NODE_FAULT'),
    "Controller won't switch lamp on",
  );
});

test("DBKL still sees these lanterns as faults -- named as the node's -- while R17 stays hidden", () => {
  night();
  setMapDiagnosticsVisible(false);
  assert.equal(getLanternDisplayState(lampFault('7CCD', '0/1/1')).state, 'LANTERN_FAULT');
  const r18 = lampFault('6B73', '0/0/1', {
    rule_id: 'R17',
    active_rule_id: 'R17',
    status: 'node_fault',
    current_state: 'node_fault',
    health_status: 'NODE_FAULT',
  });
  assert.notEqual(
    getLanternDisplayState(r18).state,
    'NODE_FAULT',
    'R17 is a diagnostic DBKL does not see',
  );
});

test("a maintenance ticket the API titled as the controller's says to check the controller", () => {
  assert.match(
    problemExplanationOf({ rule_id: 'R08', title: "Controller won't switch lamp on" }),
    /controller/i,
  );
  assert.doesNotMatch(
    problemExplanationOf({ rule_id: 'R08', title: "Controller won't switch lamp on" }),
    /lamp or its driver/,
  );
  assert.equal(
    problemExplanationOf({ rule_id: 'R08', title: 'Lamp not lighting' }),
    PROBLEM_EXPLANATIONS.R08,
  );
});

test("history: an R08 interval the API judged with the controller holding the lamp off is named as the node's", () => {
  const start = Date.parse('2026-10-12T10:00:00Z');
  const end = start + 24 * 3_600_000;
  const [held] = normalizeRuleIntervals(
    [
      {
        rule_id: 'R08',
        status: 'NODE_FAULT',
        node_outputs: '0/1/1',
        from: '2026-10-12T11:06:00Z',
        to: null,
      },
    ],
    start,
    end,
  );
  assert.equal(held.nodeOutputs, '0/1/1');
  assert.equal(
    getStreetlightRuleLabelFor({ node_outputs: held.nodeOutputs }, held.ruleId),
    'Lamp failed to turn on',
  );
  const [lamp] = normalizeRuleIntervals(
    [
      {
        rule_id: 'R08',
        status: 'LANTERN_FAULT',
        node_outputs: '1/1/1',
        from: '2026-10-12T11:06:00Z',
        to: null,
      },
    ],
    start,
    end,
  );
  assert.equal(
    getStreetlightRuleLabelFor({ node_outputs: lamp.nodeOutputs }, lamp.ruleId),
    'Lantern fault while on',
  );
  // A reading's own registers name its own projection.
  const reading = classifyHeartbeatRow({
    vrms: 221.9,
    irms: 0.129,
    pwr: 8.1,
    zcd: 1,
    lamp_ctrl: 1,
    on_ctrl: 0,
    dim_ctrl: 1,
    off_ctrl: 1,
    ack_code: 'H1',
  });
  assert.equal(reading.telemetry.nodeOutputs, '0/1/1');
});
