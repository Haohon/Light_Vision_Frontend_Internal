import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  getLanternDisplayState,
  getLanternIssueState,
  isBeforeEveningSwitchOn,
  nextEveningSwitchBoundaryMs,
} from '../src/utils/lanternStatus.js';
import { getLanternOffReason, splitOperationalOff } from '../src/features/map/offReasons.js';

/*
| The evening switch-on hold (user rule, 2026-10-07): no lantern is shown lit
| before the 19:00 switch-on. S3 feeders are energised from about 18:43 and
| some lamps light as soon as mains arrives, so on 6 Oct 8F1B (Jalan Radin)
| showed ON from 18:53. From 19:00 the latest reading decides as before.
*/

const MYT = (hour, minute = 0, second = 0) => Date.UTC(2026, 9, 6, hour - 8, minute, second);
const at = (ms) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: ms });
};

// 8F1B's 18:53 reading as the overview serves it.
const lit8F1B = (overrides = {}) => ({
  lantern_id: '8F1B',
  node_id: '8F1B',
  classification_authority: 'streetlight_rule_engine_v2',
  status_source: 'analytics_overview_v2',
  status: 'on',
  lifecycle_status: 'NORMAL',
  rule_id: 'R02',
  lamp_state: 'on',
  last_seen: new Date(MYT(18, 53, 22)).toISOString(),
  vrms: 245.08,
  irms: 0.736,
  pwr: 172.5,
  ...overrides,
});

test.afterEach(() => mock.timers.reset());

test('the hold runs from 18:00 to 19:00 Malaysia time', () => {
  assert.equal(isBeforeEveningSwitchOn(MYT(17, 59, 59)), false);
  assert.equal(isBeforeEveningSwitchOn(MYT(18, 0)), true);
  assert.equal(isBeforeEveningSwitchOn(MYT(18, 59, 59)), true);
  assert.equal(isBeforeEveningSwitchOn(MYT(19, 0)), false);
});

test('a lantern lit at 18:53 reads OFF before 19:00 and ON from 19:00', () => {
  at(MYT(18, 58));
  const held = getLanternDisplayState(lit8F1B());
  assert.equal(held.state, 'OFF');
  assert.equal(held.isSwitchOnHold, true);

  at(MYT(19, 0));
  assert.equal(getLanternDisplayState(lit8F1B()).state, 'ON');
});

test('DIM is held like ON', () => {
  at(MYT(18, 30));
  assert.equal(
    getLanternDisplayState(
      lit8F1B({ status: 'dim', rule_id: 'R03', last_seen: new Date(MYT(18, 25)).toISOString() }),
    ).state,
    'OFF',
  );
});

test('at 19:00 a lantern the API held shows ON before the next snapshot arrives', () => {
  // The snapshot was built at 18:59: the API served it OFF with the state it
  // takes at switch-on. At 19:00 the browser shows that state itself.
  const heldByApi = lit8F1B({ status: 'off', switch_on_state: 'on' });
  at(MYT(18, 59, 30));
  assert.equal(getLanternDisplayState(heldByApi).state, 'OFF');
  at(MYT(19, 0, 1));
  assert.equal(getLanternDisplayState(heldByApi).state, 'ON');
  // Not when a newer reading merged into the record shows the lamp dark.
  assert.equal(getLanternDisplayState({ ...heldByApi, pwr: 3.9 }).state, 'OFF');
  // Only as a bridge in the first hour; by then the next snapshot has landed.
  at(MYT(20, 5));
  assert.equal(getLanternDisplayState(heldByApi).state, 'OFF');
});

test('a fault before 19:00 still shows as a fault', () => {
  // 982A: lit at full mains at 18:43 with the node holding the lamp off.
  at(MYT(18, 50));
  const r17 = lit8F1B({
    status: 'faulty',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R18',
    rule_id: 'R18',
    last_seen: new Date(MYT(18, 43, 42)).toISOString(),
  });
  // R18 is the node's relay, so it is named a node fault (utils/controllerFault.js).
  assert.equal(getLanternDisplayState(r17).state, 'NODE_FAULT');
  assert.equal(getLanternIssueState(r17), 'NODE_FAULT');
});

test('the switch-on carry-over is not held', () => {
  at(MYT(18, 40));
  assert.equal(
    getLanternDisplayState(
      lit8F1B({
        power_up_carry: new Date(MYT(18, 35)).toISOString(),
        last_seen: new Date(MYT(18, 35)).toISOString(),
      }),
    ).state,
    'ON',
  );
});

test('a held lantern is counted as Scheduled OFF', () => {
  assert.equal(getLanternOffReason({ off_reason: null }, MYT(18, 30)), 'scheduled');
  assert.equal(getLanternOffReason({ off_reason: null }, MYT(19, 30)), 'lit_hours');
  assert.equal(splitOperationalOff({ off: 5 }, MYT(18, 30)).scheduled, 5);
});

test('the classification caches expire at 18:00 and at 19:00', () => {
  assert.equal(nextEveningSwitchBoundaryMs(MYT(12, 0)), MYT(18, 0));
  assert.equal(nextEveningSwitchBoundaryMs(MYT(18, 30)), MYT(19, 0));
  assert.equal(nextEveningSwitchBoundaryMs(MYT(19, 0)), MYT(18, 0) + 24 * 60 * 60 * 1000);
});
