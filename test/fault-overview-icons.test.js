import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  FAULT_OVERVIEW_ICON_IDS,
  FAULT_OVERVIEW_ICON_IMAGE,
  FAULT_OVERVIEW_STATES,
} from '../src/features/map/faultOverviewIcons.js';
import { FAULT_ISSUE_STATES, toOperationalStatus } from '../src/features/map/mapConstants.js';
import { buildLanternPointsGeoJson } from '../src/features/map/mapGeoJson.js';

/*
| At parliament zoom some red lanterns had no icon. The icon layer drew only
| the three dispatch buckets, but toOperationalStatus paints every
| FAULT_ISSUE_STATES member red -- so NODE_FAULT and SENSOR_FAULT (R05 AC
| voltage sensor, R07 ZCD sensor) were bare red dots: 71 in SEPUTEH on
| 2026-09-25.
*/

// ['match', input, label1, out1, label2, out2, ..., fallback]
const matchBranches = (expression) => {
  const branches = new Map();
  for (let index = 2; index < expression.length - 1; index += 2) {
    branches.set(expression[index], expression[index + 1]);
  }
  return branches;
};

const redStates = FAULT_ISSUE_STATES.filter((state) => toOperationalStatus(state) === 'FAULT');

test('every state painted red draws a fault icon', () => {
  assert.ok(redStates.includes('SENSOR_FAULT') && redStates.includes('NODE_FAULT'));
  redStates.forEach((state) => {
    assert.ok(
      FAULT_OVERVIEW_STATES.includes(state),
      `${state} is red but the icon layer filters it out`,
    );
  });
});

test('every red state names its sprite instead of falling through to Site issue', () => {
  const branches = matchBranches(FAULT_OVERVIEW_ICON_IMAGE);
  const iconIds = new Set(Object.values(FAULT_OVERVIEW_ICON_IDS));
  redStates.forEach((state) => {
    assert.ok(branches.has(state), `${state} has no icon-image branch`);
    assert.ok(iconIds.has(branches.get(state)), `${state} points at an unregistered sprite`);
  });
  assert.equal(branches.get('SENSOR_FAULT'), FAULT_OVERVIEW_ICON_IDS.sensorFault);
  assert.equal(branches.get('NODE_FAULT'), FAULT_OVERVIEW_ICON_IDS.sensorFault);
});

test('every icon id is drawn into a sprite', () => {
  const source = readFileSync(
    new URL('../src/features/map/faultOverviewIcons.js', import.meta.url),
    'utf8',
  );
  Object.keys(FAULT_OVERVIEW_ICON_IDS).forEach((key) => {
    assert.match(
      source,
      new RegExp(`\\[FAULT_OVERVIEW_ICON_IDS\\.${key}, drawSolidDisc\\(`),
      `${key} has an id but no sprite, so Mapbox would draw nothing for it`,
    );
  });
});

test('a sensor-fault lantern is a red feature the icon layer picks up', () => {
  const {
    features: [feature],
  } = buildLanternPointsGeoJson({
    devices: [{ eui64: '61E7', latitude: 3.065, longitude: 101.6507 }],
    getLanternPosition: (device) => [device.longitude, device.latitude],
    getLanternState: () => 'SENSOR_FAULT',
  });
  assert.equal(feature.properties.status, 'FAULT');
  assert.ok(FAULT_OVERVIEW_STATES.includes(feature.properties.issueState));
});
