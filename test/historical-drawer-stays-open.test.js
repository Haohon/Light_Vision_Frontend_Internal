import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HISTORICAL_SOURCE_AREA,
  reresolveHistoricalSelection,
} from '../src/features/map/historicalSelection.js';

// User, 6 Nov 2026: a healthy lantern opened from the area's lantern view
// (7C8F, Seputeh, Normal) closed itself a moment later, every time the hour's
// fault records were rebuilt -- it was never one of them.
test('a lantern opened from the area view stays open when the fault records change', () => {
  const opened = { id: '7C8F', historical_source: HISTORICAL_SOURCE_AREA, operating: 'OFF' };
  const faults = new Map([['ADAB', { id: 'ADAB' }]]);
  assert.equal(reresolveHistoricalSelection(opened, faults), opened);
  // Even when it does have a fault record: the area view's own reading of the
  // hour is kept.
  const withFault = new Map([['7C8F', { id: '7C8F', state: 'LANTERN_FAULT' }]]);
  assert.equal(reresolveHistoricalSelection(opened, withFault), opened);
});

test('a lantern opened from a fault pole follows its record', () => {
  const opened = { id: 'ADAB', state: 'LANTERN_FAULT' };
  const refreshed = { id: 'ADAB', state: 'LANTERN_FAULT', sampled_at: '2026-11-05T11:00:00Z' };
  const next = reresolveHistoricalSelection(opened, new Map([['ADAB', refreshed]]));
  assert.equal(next.sampled_at, refreshed.sampled_at);
  assert.equal(next.last_heartbeat_at, refreshed.sampled_at);
  // No longer an issue under the new records: closed.
  assert.equal(reresolveHistoricalSelection(opened, new Map([['X', { id: 'X' }]])), null);
  // Poles not built at this zoom: kept.
  assert.equal(reresolveHistoricalSelection(opened, new Map()), opened);
});
