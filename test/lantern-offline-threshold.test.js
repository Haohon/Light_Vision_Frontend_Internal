import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isHeartbeatRecent,
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
  selectNewerHeartbeatSnapshot,
} from '../src/utils/lanternStatus.js';

test('frontend connectivity threshold is inclusive through one hour', () => {
  const originalNow = Date.now;
  Date.now = () => Date.parse('2026-08-20T00:00:00.000Z');
  try {
    assert.equal(LIGHT_VISION_OFFLINE_THRESHOLD_MS, 60 * 60 * 1000);
    assert.equal(isHeartbeatRecent({ last_seen: '2026-08-19T23:00:00.000Z' }), true);
    assert.equal(isHeartbeatRecent({ last_seen: '2026-08-19T22:59:59.000Z' }), false);
    assert.equal(
      isHeartbeatRecent({
        controller_status: 'online',
        last_seen: '2026-08-19T22:59:59.000Z',
      }),
      false,
    );
  } finally {
    Date.now = originalNow;
  }
});

test('an older indexed heartbeat cannot replace a fresher critical overview row', () => {
  const overview = {
    last_seen: '2026-08-20T01:00:01.873Z',
    active_rule_id: 'R12',
    lifecycle_status: 'ACTIVE',
    current_state: 'power_loss',
  };
  const staleIndexedHeartbeat = {
    ts_ms: Date.parse('2026-08-19T18:30:05.796Z'),
    availability_status: 'ONLINE',
  };
  const newerIndexedHeartbeat = {
    ts_ms: Date.parse('2026-08-20T01:00:02.000Z'),
    availability_status: 'ONLINE',
  };

  assert.equal(selectNewerHeartbeatSnapshot(overview, staleIndexedHeartbeat), null);
  assert.equal(
    selectNewerHeartbeatSnapshot(overview, newerIndexedHeartbeat),
    newerIndexedHeartbeat,
  );
});
