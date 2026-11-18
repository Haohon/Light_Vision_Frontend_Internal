import test from 'node:test';
import assert from 'node:assert/strict';
import { freshTelemetrySinceMs, isFreshTelemetry } from '../src/utils/lanternStatus.js';

// User, 17 Nov 2026: Fresh telemetry = a reading less than 60 minutes old,
// at any time of day. Same rule as the API's isFreshTelemetryTime.
const myt = (value) => Date.parse(`${value}+08:00`);
const heardAt = (value) => ({ last_seen: new Date(myt(value)).toISOString() });

test('fresh telemetry: the window is the last 60 minutes', () => {
  assert.equal(freshTelemetrySinceMs(myt('2026-11-17T10:00:00')), myt('2026-11-17T09:00:00'));
});

test('fresh telemetry: under 60 minutes old is fresh, at any hour', () => {
  const now = myt('2026-11-17T10:00:00');
  assert.equal(isFreshTelemetry(heardAt('2026-11-17T09:59:00'), now), true);
  assert.equal(isFreshTelemetry(heardAt('2026-11-17T09:00:01'), now), true);
  assert.equal(isFreshTelemetry(heardAt('2026-11-17T09:00:00'), now), false);
  assert.equal(isFreshTelemetry(heardAt('2026-11-16T23:00:00'), now), false);
  assert.equal(isFreshTelemetry(heardAt('2026-11-17T18:10:00'), myt('2026-11-17T18:40:00')), true);
  assert.equal(isFreshTelemetry({}, now), false);
  assert.equal(isFreshTelemetry(heardAt('2026-11-17T13:00:00'), now), false);
  // Judged at the snapshot's own clock when no time is given.
  const lantern = heardAt('2026-11-17T09:30:00');
  assert.equal(isFreshTelemetry({ ...lantern, status_evaluated_at: '2026-11-17T02:00:00Z' }), true);
  assert.equal(
    isFreshTelemetry({ ...lantern, status_evaluated_at: '2026-11-17T02:31:00Z' }),
    false,
  );
});
