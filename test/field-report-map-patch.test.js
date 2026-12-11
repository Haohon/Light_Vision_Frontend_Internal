import test from 'node:test';
import assert from 'node:assert/strict';

import {
  reportIdentitySet,
  withFieldReportHidden,
} from '../src/features/map/fieldReportMapPatch.js';
import { normalizeLanternOverview } from '../src/features/map/mapData.js';
import { isHiddenFromMap } from '../src/features/map/stateDimensions.js';

/*
 * Hide from map / Show on map (user, 23 Nov 2026: "not working"): the
 * overview payloads already in the browser take the change at once.
 */

const report = {
  id: 12,
  identity_key: 'E4B323FFFE876164',
  node_id: null,
  eui64: 'E4B323FFFE876164',
};

const packed = () => ({
  lantern_point_fields: [
    'lantern_id',
    'node_id',
    'eui64',
    'field_report_id',
    'field_report_hidden',
  ],
  lantern_light_points: [
    ['RNDTESTING01', null, 'e4b323fffe876164', 12, false],
    ['7304', '7304', null, null, false],
  ],
});

test('a packed area snapshot hides the reported lantern and nothing else', () => {
  const before = packed();
  const after = withFieldReportHidden(before, reportIdentitySet(report), true);
  assert.notEqual(after, before);
  assert.deepEqual(after.lantern_light_points[0], [
    'RNDTESTING01',
    null,
    'e4b323fffe876164',
    12,
    true,
  ]);
  assert.equal(after.lantern_light_points[1], before.lantern_light_points[1]);
  // The original payload is left as it was: the cache gets a new object.
  assert.equal(before.lantern_light_points[0][4], false);
  // And the map reads it as hidden once normalized.
  const point = normalizeLanternOverview(after).points.find((p) => p.lantern_id === 'RNDTESTING01');
  assert.equal(isHiddenFromMap(point), true);
});

test('show on map puts it back; an unchanged payload stays the same object', () => {
  const hidden = withFieldReportHidden(packed(), reportIdentitySet(report), true);
  const shown = withFieldReportHidden(hidden, reportIdentitySet(report), false);
  assert.equal(shown.lantern_light_points[0][4], false);
  assert.equal(withFieldReportHidden(shown, reportIdentitySet(report), false), shown);
});

test('object points work too, and a point without the report is never touched', () => {
  const payload = {
    points: [
      {
        lantern_id: 'A',
        eui64: 'E4B323FFFE876164',
        field_report_id: 12,
        field_report_hidden: true,
      },
      { lantern_id: 'B', eui64: 'E4B323FFFE876164', field_report_id: null },
    ],
  };
  const after = withFieldReportHidden(payload, reportIdentitySet(report), false);
  assert.equal(after.points[0].field_report_hidden, false);
  assert.equal(after.points[1], payload.points[1]);
});

test('placeholder ids never match, and odd payloads pass through', () => {
  assert.deepEqual(
    [...reportIdentitySet({ identity_key: 'DEFAULT', node_id: '-', eui64: ' ab12 ' })],
    ['AB12'],
  );
  assert.equal(withFieldReportHidden(null, reportIdentitySet(report), true), null);
  const noFlag = { lantern_point_fields: ['node_id'], lantern_light_points: [['X']] };
  assert.equal(withFieldReportHidden(noFlag, reportIdentitySet(report), true), noFlag);
});
