import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getLanternDisplayState,
  getLanternIssueState,
  getLastKnownLanternDisplayState,
  isLanternOutOfService,
} from '../src/utils/lanternStatus.js';
import { OVERVIEW_STATUS_SOURCE } from '../src/utils/streetlightRulePresentation.js';
import { buildLanternPointsGeoJson } from '../src/features/map/mapGeoJson.js';

/*
| A lantern the field team found broken on site, marked out of service by an
| operator (an open field report; the overview stamps field_report_id on the
| point). It is OFF, labelled OUT OF SERVICE, and never shows the fault the
| engine had latched on its last reading.
*/

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

// What the overview sends for a lantern latched on "lamp not lighting", last
// heard three hours ago: the retained last-known state.
const retainedLanternFault = {
  node_id: 'A61C',
  lantern_id: 'A61C',
  status: 'faulty',
  status_source: OVERVIEW_STATUS_SOURCE,
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  active_rule_id: 'R08',
  last_seen: minutesAgo(180),
};

test('only an open report id makes a lantern out of service', () => {
  assert.equal(isLanternOutOfService({ field_report_id: 7 }), true);
  assert.equal(isLanternOutOfService({ field_report_id: null }), false);
  assert.equal(isLanternOutOfService({}), false);
  assert.equal(isLanternOutOfService(null), false);
});

// preserveDaytimeIssue: by day the display axis projects a retained fault to
// OFF anyway, so the comparison is made on the axis that keeps it.
test('an out-of-service lantern is OFF over its retained fault', () => {
  const keepIssue = { preserveDaytimeIssue: true };
  assert.equal(
    getLastKnownLanternDisplayState(retainedLanternFault, keepIssue).state,
    'LANTERN_FAULT',
  );
  const marked = { ...retainedLanternFault, field_report_id: 7 };
  const shown = getLastKnownLanternDisplayState(marked, keepIssue);
  assert.equal(shown.state, 'OFF');
  assert.equal(shown.displayLabel, 'OUT OF SERVICE');
  assert.equal(shown.isOutOfService, true);
  assert.equal(shown.isStale, true);
});

test('the issue axis drops the fault too, so no fault icon is drawn over the X', () => {
  assert.equal(getLanternIssueState(retainedLanternFault), 'LANTERN_FAULT');
  const marked = { ...retainedLanternFault, field_report_id: 7 };
  assert.equal(getLanternIssueState(marked), 'OFF');
  assert.equal(getLanternDisplayState(marked).displayLabel, 'OUT OF SERVICE');
});

test('a fresh reading is not re-classified back into its fault', () => {
  // The browser runs the live classifier on a fresh record, which would
  // otherwise bring back the engine's fault the report replaces.
  const fresh = { ...retainedLanternFault, last_seen: minutesAgo(5), field_report_id: 7 };
  const shown = getLanternDisplayState(fresh);
  assert.equal(shown.state, 'OFF');
  assert.equal(shown.isFresh, true);
});

test('only out-of-service features carry the flag the X layer draws', () => {
  const devices = [
    { node_id: 'A61C', lng: 101.69, lat: 3.13, field_report_id: 7 },
    { node_id: '4FD1', lng: 101.7, lat: 3.14 },
  ];
  const collection = buildLanternPointsGeoJson({
    devices,
    getLanternPosition: (device) => [device.lng, device.lat],
    getLanternState: () => 'OFF',
    getLanternIssueState: () => 'OFF',
  });
  assert.deepEqual(
    collection.features.map((feature) => feature.properties.out_of_service),
    [true, undefined],
  );
});
