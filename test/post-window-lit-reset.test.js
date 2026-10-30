import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyPostWindowLitStateReset,
  getLanternDisplayState,
  getLanternFreshness,
  getLanternIssueState,
  hasCrossedMorningReset,
  isLanternExpectedOn,
  isPastOperatingWindowReset,
} from '../src/utils/lanternStatus.js';
import { toOperationalStatus } from '../src/features/map/mapConstants.js';

/*
| The morning reset.
|
| Retention (state-vs-freshness, 2026-09-10) keeps a silent lantern's last
| state so a lit lantern that misses an hour of heartbeats is not rewritten to
| OFF. That is right while the operating window the reading belongs to is still
| open. It is wrong once daylight has arrived: lanterns are commanded off
| during the day, so node 9833 reading "ON, last seen 05:19 (17h ago)" at 11:00
| is not a state anyone still believes -- it is last night reprinted.
|
| So a second bound on retention beside the 2-day age cap: past 09:00 Malaysia,
| a lantern has not reported since the reset, it reads OFF. This applies to
| stale ON/DIM, fault and offline states alike.
*/

const MYT = (hour, minute = 0, day = 11) => Date.UTC(2026, 8, day, hour - 8, minute, 0);
// Re-enabling throws, so a test that walks the clock across two hours resets
// first rather than needing two tests to say one thing.
const at = (ms) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: ms });
};

// Node 9833 from the report: last heartbeat inside last night's window, the
// backend's resolved label still saying ON.
const retainedOn = (overrides = {}) => ({
  lantern_id: '9833',
  node_id: '9833',
  classification_authority: 'streetlight_rule_engine_v2',
  status_source: 'analytics_overview_v2',
  status: 'on',
  lifecycle_status: 'NORMAL',
  rule_id: 'R02',
  lamp_state: 'on',
  last_seen: new Date(MYT(5, 19)).toISOString(),
  vrms: 245.5,
  irms: 0.744,
  pwr: 173.1,
  ...overrides,
});

test.afterEach(() => mock.timers.reset());

test('a retained ON from last night reads OFF once the morning reset has passed', () => {
  at(MYT(11, 14));
  const device = retainedOn();

  assert.equal(getLanternFreshness(device), 'STALE');
  const display = getLanternDisplayState(device);
  assert.equal(display.state, 'OFF');
  assert.equal(display.displayLabel, 'OFF');
  assert.equal(display.isPostWindowReset, true);
  // Still a statement about the lamp, not about the radio: the record is
  // reported stale exactly as before.
  assert.equal(display.isStale, true);
  assert.equal(display.isFresh, false);
});

test('the map projection follows it into the OFF bucket', () => {
  at(MYT(11, 14));
  assert.equal(toOperationalStatus(getLanternDisplayState(retainedOn()).state), 'OFF');
});

test('inside the operating window the retained ON is kept', () => {
  at(MYT(23, 5));
  const display = getLanternDisplayState(
    retainedOn({
      last_seen: new Date(MYT(21, 30)).toISOString(),
    }),
  );
  assert.equal(display.state, 'ON');
  assert.equal(display.isPostWindowReset, undefined);
});

test('the 07:00-09:00 grace still lets a node report its own switch-off', () => {
  at(MYT(8, 30));
  assert.equal(isPastOperatingWindowReset(MYT(8, 30)), false);
  assert.equal(getLanternDisplayState(retainedOn()).state, 'ON');
});

test('the two detection windows tile the day: 09:00-17:59 day, 18:00-08:59 night', () => {
  assert.equal(isPastOperatingWindowReset(MYT(9, 0)), true);
  assert.equal(isPastOperatingWindowReset(MYT(17, 59)), true);
  // 18:00 is the night window opening, not an extra hour of daylight: a
  // lantern that lights early keeps its ON rather than being zeroed until 19.
  assert.equal(isPastOperatingWindowReset(MYT(18, 0)), false);
  assert.equal(isPastOperatingWindowReset(MYT(19, 0)), false);
  assert.equal(isPastOperatingWindowReset(MYT(2, 0)), false);
  assert.equal(isPastOperatingWindowReset(MYT(8, 59)), false);
});

/*
| The latch. The reset used to be gated on the clock alone, so it un-did
| itself: node 0148, last heartbeat 14 Sept 06:10, read OFF through the
| daylight hours of the 14th and then came back ON at 19:00 that evening --
| still on the same heartbeat, by then 13 hours old, and shown ON in the
| details drawer at 00:15 on the 15th. A reset that expires is not a reset.
*/

test('node 0148: an ON from before the reset does not come back when the night window opens', () => {
  const lastSeen = new Date(MYT(6, 10, 14)).toISOString();

  // 19:05 on the 14th -- the next operating window has opened.
  at(MYT(19, 5, 14));
  let display = getLanternDisplayState(retainedOn({ last_seen: lastSeen }));
  assert.equal(display.state, 'OFF');
  assert.equal(display.isPostWindowReset, true);

  // 00:15 on the 15th -- the hour in the report, 18h after the heartbeat.
  at(MYT(0, 15, 15));
  display = getLanternDisplayState(retainedOn({ last_seen: lastSeen }));
  assert.equal(display.state, 'OFF');
  assert.equal(display.isPostWindowReset, true);
  // Still stale, still a statement about the lamp and not the radio.
  assert.equal(display.isStale, true);
});

test('a reading from the night now in progress is kept -- no reset has passed since', () => {
  at(MYT(1, 30, 15));
  const display = getLanternDisplayState(
    retainedOn({
      last_seen: new Date(MYT(23, 40, 14)).toISOString(),
    }),
  );
  assert.equal(display.state, 'ON');
  assert.equal(display.isPostWindowReset, undefined);
});

test('the night holds its states right up to the reset, and drops them after it', () => {
  const lastSeen = new Date(MYT(23, 40, 14)).toISOString();
  at(MYT(8, 59, 15));
  assert.equal(getLanternDisplayState(retainedOn({ last_seen: lastSeen })).state, 'ON');
  at(MYT(9, 1, 15));
  assert.equal(getLanternDisplayState(retainedOn({ last_seen: lastSeen })).state, 'OFF');
});

test('hasCrossedMorningReset is asked of the reading, not of the hour', () => {
  // Same clock, two readings either side of this morning's 09:00.
  assert.equal(hasCrossedMorningReset(MYT(8, 59, 15), MYT(23, 0, 15)), true);
  assert.equal(hasCrossedMorningReset(MYT(9, 1, 15), MYT(23, 0, 15)), false);
  // Before today's reset the boundary is yesterday's.
  assert.equal(hasCrossedMorningReset(MYT(10, 0, 14), MYT(8, 0, 15)), false);
  assert.equal(hasCrossedMorningReset(MYT(8, 0, 14), MYT(8, 0, 15)), true);
  // Nothing to place in a window at all.
  assert.equal(hasCrossedMorningReset(NaN, MYT(23, 0, 15)), true);
});

test('a fresh normal ON reading at 11:00 is not shown as ON', () => {
  at(MYT(11, 14));
  const device = retainedOn({ last_seen: new Date(MYT(11, 5)).toISOString() });
  assert.equal(getLanternFreshness(device), 'FRESH');
  assert.equal(getLanternDisplayState(device).state, 'OFF');
});

test('a stale lantern claiming its timetable still expects it lit resets anyway', () => {
  // This exception was removed on 2026-09-15. The expectation columns are
  // written with the row, not evaluated per instant, so a lantern that went
  // quiet at 07:10 carries last night's expectation into the morning with it:
  // at 09:15 that day, 128 of the 145 lit-state records claimed expected-on
  // against 215 in the whole 40,490-lantern fleet, and 117 stale lanterns
  // stayed lit on the map because of it. The claim is the same leftover as
  // the state it was protecting, so it no longer protects it.
  at(MYT(9, 30));
  const device = retainedOn({ expected_lantern_on: true });
  assert.equal(isLanternExpectedOn(device, MYT(9, 30)), true);
  const display = getLanternDisplayState(device);
  assert.equal(display.state, 'OFF');
  assert.equal(display.isPostWindowReset, true);
});

// A day burner is the rule engine's R04 alone (23 Oct). Lit while told OFF
// after 09:00 is shown DAY BURNER when the engine raised it, and OFF -- the
// daytime reset -- when it did not; the browser no longer judges the R04 row
// from the reading itself.
test('a fresh lit reading after 09:00 is a day burner only when the engine says so', () => {
  at(MYT(9, 30));
  const reading = {
    expected_lantern_on: true,
    effective_command: 'OFF',
    lamp_ctrl: 0,
    zcd: 1,
    last_seen: new Date(MYT(9, 25)).toISOString(),
  };
  const device = retainedOn(reading);
  assert.equal(getLanternFreshness(device), 'FRESH');
  assert.equal(getLanternDisplayState(device).state, 'OFF');
  const raised = retainedOn({
    ...reading,
    status: 'day_burning',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R04',
    rule_id: 'R04',
  });
  assert.equal(getLanternDisplayState(raised).state, 'DAY_BURNER');
});

test('any stale state is OFF during the daytime window', () => {
  at(MYT(11, 14));
  for (const status of ['faulty', 'supply_fault', 'power_loss', 'day_burning']) {
    const device = retainedOn({
      status,
      lifecycle_status: 'ACTIVE',
      active_rule_id: 'R18',
      rule_id: 'R18',
    });
    const display = getLanternDisplayState(device);
    assert.equal(display.state, 'OFF', `${status} must be OFF when stale during daytime`);
    assert.equal(display.isPostWindowReset, true);
  }
});

test('a stale fault is OFF operationally but keeps its last issue state', () => {
  at(MYT(11, 25));
  const device = retainedOn({
    status: 'faulty',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R18',
    rule_id: 'R18',
  });

  assert.equal(getLanternDisplayState(device).state, 'OFF');
  // R18 is the node's relay, so its retained fault is a node fault
  // (utils/controllerFault.js).
  assert.equal(getLanternIssueState(device), 'NODE_FAULT');
});

test('a stale ordinary ON has no retained issue state', () => {
  at(MYT(11, 25));
  const device = retainedOn();

  assert.equal(getLanternDisplayState(device).state, 'OFF');
  assert.equal(getLanternIssueState(device), 'OFF');
});

test('a stale DIM resets too -- it is a lit state like any other', () => {
  at(MYT(11, 14));
  const device = retainedOn({ status: 'dim', rule_id: 'R03' });
  assert.equal(getLanternDisplayState(device).state, 'OFF');
});

test('a lantern with no reading at all is OFF during the daytime window', () => {
  at(MYT(11, 14));
  const display = getLanternDisplayState({ lantern_id: 'NEVER', node_id: 'NEVER' });
  assert.equal(display.state, 'OFF');
});

test('the reset reaches the raw derivation path, not only the resolved label', () => {
  at(MYT(11, 14));
  // No status_source, so getLastKnownLanternDisplayState reconstructs the
  // state from provider tokens. Both routes must agree.
  const device = retainedOn({ status_source: undefined, status: undefined, last_status: 'on' });
  assert.equal(getLanternDisplayState(device).state, 'OFF');
});

test('applyPostWindowLitStateReset converts an offline result to daytime OFF', () => {
  const offline = { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  assert.equal(applyPostWindowLitStateReset(retainedOn(), offline, MYT(11, 14)).state, 'OFF');
});
