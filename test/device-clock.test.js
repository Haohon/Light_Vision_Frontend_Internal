import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { DEVICE_CLOCK_AHEAD_TOLERANCE_MS, isAheadOfClock } from '../src/utils/deviceClock.js';
import {
  getLastKnownLanternDisplayState,
  isHeartbeatRecent,
  nextClassificationDeadlineMs,
} from '../src/utils/lanternStatus.js';
import { hasUsableReading } from '../src/features/map/stateDimensions.js';

/*
 * One allowance for "is this reading from the future?", the same as the API's.
 * On 21 Oct a 0 s allowance in the rule engine held 3,470 readings that had
 * just arrived (node clocks run a second or two fast); D1A8's power-up never
 * cleared its "No power". Here a 0 s allowance drew such a lantern OFFLINE.
 */

const API_DEVICE_CLOCK = '/opt/s5/staging/app/s5-api/src/utils/deviceClock.js';

test('the browser and the API allow the same 120 s', (t) => {
  assert.equal(DEVICE_CLOCK_AHEAD_TOLERANCE_MS, 120_000);
  if (!fs.existsSync(API_DEVICE_CLOCK)) {
    t.skip('API source not on this machine');
    return;
  }
  const match = /DEVICE_CLOCK_AHEAD_TOLERANCE_MS\s*=\s*([\d_]+)/.exec(
    fs.readFileSync(API_DEVICE_CLOCK, 'utf8'),
  );
  assert.equal(Number(match?.[1]?.replaceAll('_', '')), DEVICE_CLOCK_AHEAD_TOLERANCE_MS);
});

test('a node clock a second or two fast is a reading of now; one minutes ahead is broken', () => {
  const now = Date.parse('2026-10-21T11:27:28.600Z');
  assert.equal(isAheadOfClock(now + 1_400, now), false);
  assert.equal(isAheadOfClock(now + 120_000, now), false);
  assert.equal(isAheadOfClock(now + 120_001, now), true);
  assert.equal(isAheadOfClock(NaN, now), false);
});

// Judged on freshness, not on the state shown: what a stale lantern shows
// depends on the hour (after 09:00 a stale lit lantern reads OFF).
test('a reading stamped 2 s ahead is fresh, exactly like one 2 s old', () => {
  const now = Date.now();
  const lit = { node_id: 'D1A8', status: 'ON', pwr: 196.1, vrms: 244.66 };
  const ahead = { ...lit, last_seen: new Date(now + 2_000).toISOString() };
  const behind = { ...lit, last_seen: new Date(now - 2_000).toISOString() };
  assert.equal(isHeartbeatRecent(ahead), true);
  assert.equal(hasUsableReading(ahead, now), true);
  assert.equal(getLastKnownLanternDisplayState(ahead).isFresh, true);
  assert.equal(
    getLastKnownLanternDisplayState(ahead).state,
    getLastKnownLanternDisplayState(behind).state,
  );

  const broken = { ...lit, last_seen: new Date(now + 10 * 60_000).toISOString() };
  assert.equal(isHeartbeatRecent(broken), false);
  assert.equal(hasUsableReading(broken, now), false);
  assert.equal(getLastKnownLanternDisplayState(broken).isStale, true);
});

test('a reading from a broken clock is re-checked once it falls inside the allowance', () => {
  const at = Date.parse('2026-10-21T12:00:00.000Z');
  const readingMs = at + 10 * 60_000;
  const deadline = nextClassificationDeadlineMs(
    { last_seen: new Date(readingMs).toISOString() },
    at,
  );
  assert.ok(
    deadline <= readingMs - DEVICE_CLOCK_AHEAD_TOLERANCE_MS,
    `deadline ${new Date(deadline).toISOString()}`,
  );
});
