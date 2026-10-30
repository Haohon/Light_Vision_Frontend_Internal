import assert from 'node:assert/strict';
import test from 'node:test';

import { areaOverviewFromCity, isSameArea } from '../src/features/statistics/areaFromCity.js';

// Shaped like the city overview's summary.parliament_breakdown, zones and incidents.
const city = {
  summary: {
    total_lanterns: 7643,
    parliament_breakdown: [
      {
        parlimen: 'Parlimen Setiawangsa',
        total_lanterns: 2511,
        status_counts: { offline: 2511 },
        fresh_count: 0,
        stale_count: 2511,
      },
      {
        parlimen: 'Parlimen Seputeh',
        total_lanterns: 4770,
        status_counts: { lantern_fault: 14, offline: 4731 },
        fresh_count: 5,
        stale_count: 4765,
      },
    ],
  },
  zones: [
    { parlimen: 'Parlimen Seputeh', zone_name: 'SP_3 /14E', total: 30 },
    { parlimen: 'Parlimen Setiawangsa', zone_name: 'ST_1', total: 12 },
  ],
  incidents: [{ parlimen: 'Parlimen Seputeh', title: 'SP_JMSILU node fault cluster' }],
  points: [],
};

test('an area is cut out of the city overview: its own totals, zones and incidents only', () => {
  const area = areaOverviewFromCity(city, 'SETIAWANGSA');
  assert.equal(area.summary.total_lanterns, 2511);
  assert.deepEqual(area.summary.status_counts, { offline: 2511 });
  assert.equal(area.summary.recent_heartbeats, 0);
  assert.deepEqual(
    area.zones.map((zone) => zone.zone_name),
    ['ST_1'],
  );
  assert.deepEqual(area.incidents, [], "Seputeh's incidents are not Setiawangsa's");
});

test('names match however the area is written', () => {
  assert.ok(isSameArea('Parlimen Seputeh', 'SEPUTEH'));
  assert.ok(isSameArea('P.121 Lembah Pantai', 'LEMBAH PANTAI'));
  assert.ok(!isSameArea('', ''));
});

test('no breakdown row for the area: nothing is made up', () => {
  assert.equal(areaOverviewFromCity(city, 'BATU'), null);
  assert.equal(areaOverviewFromCity({}, 'SEPUTEH'), null);
});
