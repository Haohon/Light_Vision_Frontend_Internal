import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  STORED_LANTERN_STATE_FIELDS,
  withoutStoredLanternState,
} from '../src/features/map/storedLanternState.js';
import { getOperatingState } from '../src/features/map/stateDimensions.js';

/*
| One operating state: the API's stored one (user rules: the command decides,
| an open fault overrides, nothing ON before the switch-on). On 22 Oct at 18:59
| the right panel counted 24 Seputeh lanterns ON while the API held every
| lantern in the city OFF: each live heartbeat carried the rule engine's own
| operating_state ('ON' for a lamp flickering at power-up), and the browser
| spread it onto its rows over the stored OFF.
*/

afterEach(() => mock.timers.reset());

// 8ECA as the overview served it at 18:58, and its 18:56 power-up heartbeat
// as the socket pushed it before the fix.
const stored8ECA = () => ({
  identity_key: '8ECA',
  node_id: '8ECA',
  lantern_id: '8ECA',
  group_id: 'SP_SJRANUM',
  operating_state: 'OFF',
  display_state: 'OFF',
  state_source: 'telemetry',
  state_confirmed: true,
  state_reason: 'held_until_switch_on',
  state_since: '2026-10-22T10:46:46.000Z',
  health_state: 'FAULTY',
  active_rule_id: 'R18',
  last_seen: '2026-10-22T10:56:38.000Z',
  pwr: 56.4,
});
const heartbeat8ECA = () => ({
  id: '8ECA',
  node_id: '8ECA',
  ack_code: 'E1',
  vrms: 71.02,
  irms: 0.379,
  pwr: 56.4,
  lamp_ctrl: 0,
  operating_state: 'ON',
  state_reason: 'switched_on',
  health_state: 'GOOD',
  engine_operating_state: 'ON',
});

test("a live update cannot change a lantern's stored ON / OFF", () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-22T10:58:00Z') });
  const merged = { ...stored8ECA(), ...withoutStoredLanternState(heartbeat8ECA()) };
  assert.equal(getOperatingState(merged), 'OFF', 'held until its 19:00 switch-on');
  assert.equal(merged.state_reason, 'held_until_switch_on');
  assert.equal(merged.health_state, 'FAULTY');
  // The reading itself still arrives.
  assert.equal(merged.ack_code, 'E1');
  assert.equal(merged.engine_operating_state, 'ON');
  // Before the fix the heartbeat's own field replaced the stored one.
  assert.equal({ ...stored8ECA(), ...heartbeat8ECA() }.operating_state, 'ON');
});

test('every stored-state field is kept out, and a clean record is passed through as is', () => {
  const dirty = Object.fromEntries(STORED_LANTERN_STATE_FIELDS.map((field) => [field, 'x']));
  assert.deepEqual(withoutStoredLanternState({ ...dirty, pwr: 1 }), { pwr: 1 });
  const clean = { id: '8ECA', pwr: 1 };
  assert.equal(withoutStoredLanternState(clean), clean);
  assert.equal(withoutStoredLanternState(null), null);
});

test('every socket update into the lantern rows goes through the guard', () => {
  const source = readFileSync(new URL('../src/services/realtime.js', import.meta.url), 'utf8');
  const merge = source.slice(
    source.indexOf('const updateRowsBatch'),
    source.indexOf('const updateRows ='),
  );
  assert.match(merge, /withoutStoredLanternState\(update\)/, 'updateRowsBatch strips each update');
  const normalize = source.slice(
    source.indexOf('const normalizeRealtimeHeartbeat'),
    source.indexOf('const updateHeartbeatRowsBatch'),
  );
  assert.match(
    normalize,
    /\.\.\.withoutStoredLanternState\(heartbeat\)/,
    'the latest-heartbeat cache too',
  );
});
