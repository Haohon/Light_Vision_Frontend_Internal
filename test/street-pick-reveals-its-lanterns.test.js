import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Live Incidents, Blackout Groups and Affected Zones were removed from the
// right panel (user, 2026-10-16): the street picks they made, and the filter
// clearing that kept a picked street visible, went with them. What remains is
// the panel's own clear, which must still clear every filter axis.
test('the MapView clear clears all four filter axes', () => {
  const mapView = readFileSync(new URL('../src/components/MapView.jsx', import.meta.url), 'utf8');
  const clear = mapView.slice(mapView.indexOf('onClearStatusFilter={() => {'), mapView.indexOf('lanternListRows={lanternListRows}'));
  for (const call of ['setSelectedMapStatuses([])', 'setSelectedOffReason(null)', 'setSelectedFreshness(null)', 'setSelectedWarning(null)']) {
    assert.ok(clear.includes(call), call);
  }
});
