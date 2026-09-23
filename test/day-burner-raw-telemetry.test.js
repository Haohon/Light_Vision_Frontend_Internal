import test from 'node:test';
import assert from 'node:assert/strict';

import { getLanternDisplayState } from '../src/utils/lanternStatus.js';

/*
 * Node 94D6 (BATU) was drawing 173.5 W at 11am while commanded off, and the
 * details drawer showed "ON" with "RULE STATE UNKNOWN" beside it. The backend
 * had it right the whole time -- status day_burning, fault_code DAY_BURNER,
 * active_rule_id R04, lifecycle ACTIVE.
 *
 * The drawer deliberately prefers a raw 22-field SELMOS row when it is newer
 * than the classified snapshot, so its electrical values are current. That row
 * carries no lifecycle_status, no active_rule_id and no effective_command, so
 * the browser re-derived the state -- and its fallback had no day-burner row at
 * all, settling on ON from measured power.
 *
 * These lock the derivation to the workbook DAY_BURNER terms:
 *   206 <= Vrms <= 260, Pwr > 10 W, Irms > 0.100 A,
 *   commanded OFF, ZCD = 1, after 9AM and before 6PM Malaysia time.
 */

// Recent enough to count as a live reading; the day-burner window is read from
// this timestamp, so the suite must run inside 09:00-18:00 MYT for the window
// term to hold. Skipped rather than silently inverted outside those hours.
const observedAt = new Date(Date.now() - 5 * 60_000).toISOString();
const malaysiaHour = () => {
  const local = new Date(Date.parse(observedAt) + 8 * 60 * 60 * 1000);
  return local.getUTCHours() + local.getUTCMinutes() / 60;
};
const insideDayBurnerWindow = malaysiaHour() > 9 && malaysiaHour() < 18;

// The raw SELMOS row as the drawer receives it: registers only, no engine
// verdict of any kind.
const rawRow = {
  node_id: '94D6',
  time_stamp: observedAt,
  vrms: 244.6,
  irms: 0.731,
  pwr: 173.5,
  zcd: 1,
  off_ctrl: 0,
  on_ctrl: 0,
  lamp_ctrl: 0,
  dim_ctrl: 0,
};

test('a raw SELMOS row with no engine verdict is a day burner, not ON', { skip: !insideDayBurnerWindow }, () => {
  const state = getLanternDisplayState(rawRow);
  assert.equal(state.state, 'DAY_BURNER');
  assert.equal(state.ruleId, 'R04');
});

test('lamp_ctrl=0 alone establishes commanded OFF when effective_command is absent', { skip: !insideDayBurnerWindow }, () => {
  // effective_command is the engine's derived field and never appears on a raw
  // row; lamp_ctrl is the workbook's own column for the same fact.
  assert.equal(getLanternDisplayState({ ...rawRow }).state, 'DAY_BURNER');
  assert.equal(
    getLanternDisplayState({ ...rawRow, effective_command: 'OFF' }).state,
    'DAY_BURNER'
  );
});

test('a classified record keeps the engine verdict it already carries', () => {
  const classified = {
    ...rawRow,
    status: 'day_burning',
    current_state: 'day_burning',
    lamp_state: 'on',
    fault_code: 'DAY_BURNER',
    active_rule_id: 'R04',
    lifecycle_status: 'ACTIVE',
    effective_command: 'OFF',
    classification_authority: 'streetlight_rule_engine_v2',
    last_seen: observedAt,
  };
  const state = getLanternDisplayState(classified);
  assert.equal(state.state, 'DAY_BURNER');
  assert.equal(state.ruleId, 'R04');
});

/*
 * The other half of the contract: the browser may only ever AGREE with the
 * engine on this row. A missing term is not a satisfied term, so every one of
 * these must fail closed -- to R17 relay-stuck-closed or OFF, never to a
 * fabricated R04.
 */
const mustNotBeDayBurner = [
  ['voltage outside the 206-260 V band', { vrms: 120 }],
  ['current at or below 0.100 A', { irms: 0.05 }],
  ['no zero-cross detection', { zcd: 0 }],
  ['standby draw at or below 10 W', { pwr: 6, irms: 0.02 }],
  ['off_ctrl asserted rather than clear', { off_ctrl: 1 }],
];

mustNotBeDayBurner.forEach(([name, patch]) => {
  test(`not a day burner: ${name}`, () => {
    const state = getLanternDisplayState({ ...rawRow, ...patch });
    assert.notEqual(
      state.state,
      'DAY_BURNER',
      `${name} must not satisfy the DAY_BURNER row`
    );
    assert.notEqual(state.ruleId, 'R04');
  });
});

test('commanded ON while drawing load stays lit rather than becoming R04', { skip: !insideDayBurnerWindow }, () => {
  const state = getLanternDisplayState({
    ...rawRow,
    lamp_ctrl: 1,
    off_ctrl: 0,
    on_ctrl: 1,
    effective_command: 'ON',
  });
  assert.notEqual(state.state, 'DAY_BURNER');
});
