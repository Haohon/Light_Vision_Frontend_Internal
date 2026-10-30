import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getStreetlightV2LiveStatus,
  OVERVIEW_STATUS_SOURCE,
} from '../src/utils/streetlightRulePresentation.js';

// The 19:00 carry-over is decided by the API (powerUpCarryOverService): an S3
// lantern that powered up before 19:00 and was lit at the end of last night is
// served as status 'on' while its latest reading is still the dark power-up.
// The browser must show that status, not re-derive OFF from the 2 W reading.
test('a carried lantern is shown ON although its latest reading is the dark power-up', () => {
  const now = Date.now();
  const point = {
    classification_authority: 'streetlight_rule_engine_v2',
    status_source: OVERVIEW_STATUS_SOURCE,
    status: 'on',
    current_state: 'on',
    lifecycle_status: 'NORMAL',
    rule_id: 'R01',
    pwr: 2.1,
    vrms: 236,
    lamp_ctrl: 0,
    power_up_carry: new Date(now - 19 * 60_000).toISOString(),
    last_seen: new Date(now - 19 * 60_000).toISOString(),
    heartbeat_age_seconds: 19 * 60,
    controller_status: 'online',
    availability_status: 'ONLINE',
  };
  // The live status, before the 09:00-17:59 daytime window (which this carry,
  // running from 19:00, never meets) is applied on top.
  assert.equal(getStreetlightV2LiveStatus(point).state, 'ON');
  // Without the API's carry the same reading is the dark power-up.
  assert.equal(
    getStreetlightV2LiveStatus({ ...point, status: 'off', current_state: 'off' }).state,
    'OFF',
  );
});
