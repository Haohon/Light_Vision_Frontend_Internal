import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_SECTIONS,
  liveAreaSectionRow,
  sectionTotal,
} from '../src/features/statistics/liveAreaSections.js';
import { countStateDimensions } from '../src/features/map/stateDimensions.js';

test('Parliament Health uses the Live map panel sections and labels', () => {
  assert.deepEqual(
    LIVE_SECTIONS.map((section) => section.title),
    ['Operating state', 'Device faults', 'Site issues', 'Asset conditions'],
  );
  const labels = LIVE_SECTIONS.flatMap((section) => section.rows.map((row) => row.label));
  for (const old of ['Critical', 'Supply Fault', 'Sensor Fault', 'Day Burner', 'Asset Event']) {
    assert.ok(!labels.includes(old), `${old} is not a Live map row`);
  }
});

test('every chart key is flat (Recharts reads a dot as a nested path) and filled by a row', () => {
  const row = liveAreaSectionRow('SEPUTEH', { points: [] });
  for (const section of LIVE_SECTIONS) {
    for (const item of section.rows) {
      assert.ok(!item.key.includes('.'), item.key);
      assert.equal(row[item.key], 0, item.key);
    }
    assert.equal(sectionTotal(row, section), 0);
  }
});

test('the row carries every count the panel has, under the same names', () => {
  const counts = countStateDimensions([]);
  const keys = new Set(LIVE_SECTIONS.flatMap((section) => section.rows.map((row) => row.key)));
  for (const state of Object.keys(counts.operating)) assert.ok(keys.has(`operating_${state}`));
  for (const fault of Object.keys(counts.device)) assert.ok(keys.has(`device_${fault}`));
  for (const issue of Object.keys(counts.site)) assert.ok(keys.has(`site_${issue}`));
  for (const lifecycle of Object.keys(counts.lifecycle)) assert.ok(keys.has(`asset_${lifecycle}`));
});

test('a stored night maps onto the same keys; rows a night does not count stay null', async () => {
  const { nightSectionValues } = await import('../src/features/statistics/liveAreaSections.js');
  const values = nightSectionValues({
    operating: { ON: 3857, OFF: 631, UNKNOWN: 33894 },
    device: { LANTERN: 602, NODE: 0, NODE_DEGRADED: 13 },
    site: {
      GROUP_POWER_LOSS: 54,
      POWER_LOSS: 32,
      LATE_POWER_ON: 423,
      OVER_VOLTAGE: 34,
      UNDER_VOLTAGE: 189,
    },
    lifecycle: { PROJECT: 15, ACCIDENT: 0, DECOMMISSIONED: 10 },
  });
  assert.equal(values.operating_ON, 3857);
  assert.equal(values.device_LANTERN, 602);
  assert.equal(values.site_LATE_POWER_ON, 423);
  assert.equal(values.asset_DECOMMISSIONED, 10);
  assert.equal(values.operating_LIFECYCLE, null);
  assert.equal(values.asset_NEWLY_INSTALLED, null);
  assert.ok(Object.values(nightSectionValues(null)).every((value) => value === null));
});
