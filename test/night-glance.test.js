import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areaNameOf,
  blackoutBars,
  crewRoads,
  earlyOffQuarters,
  issueBars,
  lateOnHours,
  litWhenSeenPct,
  nightSla,
  nightTiles,
  outcomeRings,
  silentBlocks,
  squarify,
  switchOnHours,
  switchOnOutcome,
} from '../src/features/statistics/nightGlance.js';

// The night summary of 16 Nov 19:00 -> 17 Nov 07:00, all Kuala Lumpur, as the
// API stores it (night_operation_lantern_daily worst states).
const SUMMARY_16_NOV = {
  total_lanterns: 38318,
  normal: 3453,
  warning: 205,
  under_voltage: 191,
  node_degraded: 14,
  unclassified: 0,
  critical: 144,
  supply_fault: 27,
  sensor_fault: 19,
  node_fault: 1,
  day_burner: 0,
  asset_fault: 0,
  lantern_faults: 562,
  no_data: 33907,
};

test('night glance: the SLA counts the lantern’s own faults, excuses the supply', () => {
  const sla = nightSla(SUMMARY_16_NOV);
  assert.equal(sla.worked, 3453);
  // R08 501 + R09 61, and the node's R07 19 + R06 1 (user rule 6 Nov)
  assert.equal(sla.lantern, 582);
  assert.equal(sla.node, 14); // R05, Node degraded
  assert.equal(sla.supply, 362); // R10 191 + R12 144 + R11 27
  assert.equal(sla.noSignal, 33907);
  assert.equal(sla.counted, 4049);
  assert.equal(sla.pct.toFixed(1), '85.3');
  assert.equal(sla.target, 95);
  assert.equal(nightSla({}).pct, null);
  // As the browser receives it, already folded (blameNodeOnLantern.js):
  // the same slices and the same SLA.
  const folded = nightSla({
    ...SUMMARY_16_NOV,
    lantern_faults: 582,
    sensor_fault: 0,
    node_fault: 0,
  });
  assert.deepEqual([folded.lantern, folded.node, folded.pct.toFixed(1)], [582, 14, '85.3']);
});

test('night glance: tiles, and lit when seen weighted by observed time', () => {
  const tiles = nightTiles(
    SUMMARY_16_NOV,
    { total: 38318, operating: { ON: 3832, OFF: 579, UNKNOWN: 33907 } },
    [
      { total_lanterns: 1000, observation_coverage_pct: 50, lit_uptime_pct: 90 },
      { total_lanterns: 1000, observation_coverage_pct: 10, lit_uptime_pct: 60 },
      { total_lanterns: 500, observation_coverage_pct: 0, lit_uptime_pct: null },
    ],
  );
  assert.equal(tiles.total, 38318);
  assert.equal(tiles.on, 3832);
  assert.equal(tiles.off, 579);
  assert.equal(tiles.noSignal, 33907);
  assert.equal(tiles.reportedPct.toFixed(1), '11.5');
  // (500 x 90% + 100 x 60%) / 600 observed
  assert.equal(tiles.litPct.toFixed(1), '85.0');
  assert.equal(litWhenSeenPct([]), null);
});

test('night glance: switch-on hours as classified, and the outcome', () => {
  const turnOn = {
    on_time: 3798,
    late_on: 34,
    never_on: 579,
    early_off: 94,
    on_by_cutoff_pct: 10,
    timeline: [
      { label: '19:00', classification: 'on_time', lanterns: 3606 },
      { label: '20:00', classification: 'on_time', lanterns: 192 },
      { label: '23:00', classification: 'late_on', lanterns: 11 },
      { label: '04:00', classification: 'late_on', lanterns: 3 },
      { label: '12:00', classification: 'late_on', lanterns: 9 }, // outside the night
    ],
  };
  const hours = switchOnHours(turnOn);
  assert.equal(hours.length, 12);
  assert.deepEqual(hours[0], { hour: 19, onTime: 3606, late: 0 });
  assert.deepEqual(hours[4], { hour: 23, onTime: 0, late: 11 });
  assert.deepEqual(hours[9], { hour: 4, onTime: 0, late: 3 });
  assert.equal(
    hours.reduce((sum, h) => sum + h.onTime + h.late, 0),
    3606 + 192 + 11 + 3,
  );
  assert.deepEqual(switchOnOutcome(turnOn), {
    onTime: 3798,
    late: 34,
    neverOn: 579,
    earlyOff: 94,
    onByPct: 10,
  });
});

test('night glance: early OFF quarters and how late, from the rows', () => {
  const rows = [
    { early_off_status: 'early_off', early_off_at: '2026-11-16T22:31:00Z' }, // 06:31 MYT
    { early_off_status: 'early_off', early_off_at: '2026-11-16T22:44:59Z' }, // 06:44
    { early_off_status: 'early_off', early_off_at: '2026-11-16T22:50:00Z' }, // 06:50
    { early_off_status: 'early_off', early_off_at: '2026-11-16T20:00:00Z' }, // 04:00, outside
    { turn_on_status: 'late_on', turn_on_delay_minutes: 126 },
    { turn_on_status: 'late_on', turn_on_delay_minutes: 179 },
    { turn_on_status: 'late_on', turn_on_delay_minutes: 603 },
    { turn_on_status: 'on_time', turn_on_delay_minutes: 5 },
  ];
  const quarters = earlyOffQuarters(rows);
  assert.equal(quarters.length, 8);
  assert.equal(quarters[0].label, '05:00');
  assert.equal(quarters[6].label, '06:30');
  assert.equal(quarters[6].lanterns, 2);
  assert.equal(quarters[7].lanterns, 1);
  assert.equal(
    quarters.reduce((sum, q) => sum + q.lanterns, 0),
    3,
  );
  assert.deepEqual(lateOnHours(rows), [
    { hours: 2, lanterns: 2 },
    { hours: 10, lanterns: 1 },
  ]);
});

test('night glance: blackout groups on the night timeline', () => {
  const bars = blackoutBars([
    {
      id: 2,
      name: 'SP_JAWB + SP_GEMBIRA',
      parlimen: 'Parlimen Seputeh',
      started_at: '2026-11-16T22:39:00Z', // 06:39
      ended_at: '2026-11-16T22:58:00Z', // 06:58
      critical_count: 40,
    },
    {
      id: 1,
      name: 'SP_INDRA',
      parlimen: 'Parlimen Seputeh',
      started_at: '2026-11-16T16:07:00Z', // 00:07
      ended_at: '2026-11-16T23:00:00Z', // 07:00
      critical_count: 5,
    },
    {
      id: 3,
      name: 'Still out',
      parlimen: 'Batu',
      started_at: '2026-11-16T12:00:00Z',
      status: 'active',
    },
  ]);
  assert.deepEqual(
    bars.map((bar) => [bar.name, bar.area, bar.lanterns, bar.start, bar.end]),
    [
      ['Still out', 'Batu', 0, 60, 720],
      ['SP_INDRA', 'Seputeh', 5, 307, 720],
      ['SP_JAWB + SP_GEMBIRA', 'Seputeh', 40, 699, 718],
    ],
  );
});

test('night glance: faults & issues from the night’s sections', () => {
  const rows = issueBars({
    device: { LANTERN: 582, NODE: 0, NODE_DEGRADED: 14 },
    site: {
      GROUP_POWER_LOSS: 94,
      POWER_LOSS: 50,
      LATE_POWER_ON: 377,
      UNDER_VOLTAGE: 185,
      OVER_VOLTAGE: 23,
    },
    lifecycle: { PROJECT: 21, ACCIDENT: 0, DECOMMISSIONED: 11 },
  });
  assert.deepEqual(
    rows.map((row) => [row.title, row.total]),
    [
      ['Device faults', 596],
      ['Site issues', 729],
      ['Asset conditions', 32],
    ],
  );
  assert.equal(rows[1].parts.find((part) => part.key === 'voltage').value, 208);
});

// Rows as the night report sends them (classifyNightLantern fields added).
const row = (road, parlimen, worst, extra = {}) => ({
  group_id: road,
  parlimen,
  worst_state: worst,
  ...extra,
});

test('night glance: rings by area, or by road inside one area', () => {
  const rows = [
    row('A1', 'Parlimen Seputeh', 'normal'),
    row('A1', 'Parlimen Seputeh', 'normal'),
    row('A1', 'Parlimen Seputeh', 'lantern_fault', { device_fault: 'LANTERN' }),
    row('A2', 'Parlimen Seputeh', 'warning'),
    row('A2', 'Seputeh', 'no_data'),
    row('B1', 'Parlimen Batu', 'no_data'),
    row('B1', 'Parlimen Batu', 'no_data'),
  ];
  assert.equal(areaNameOf('Parlimen Bandar Tun Razak'), 'Bandar Tun Razak');
  const areas = outcomeRings(rows);
  assert.deepEqual(
    areas.map((a) => [a.name, a.total, a.worked, a.warning, a.faulty, a.silent]),
    [
      ['Seputeh', 5, 2, 1, 1, 1],
      ['Batu', 2, 0, 0, 0, 2],
    ],
  );
  const roads = outcomeRings(rows, { byRoad: true, limit: 2 });
  assert.deepEqual(
    roads.map((r) => r.name),
    ['A1', 'A2'],
  );
});

test('night glance: crew list and silent roads', () => {
  const rows = [
    row('A1', 'Parlimen Seputeh', 'lantern_fault', { device_fault: 'LANTERN' }),
    row('A1', 'Parlimen Seputeh', 'critical', { site_condition: 'POWER_LOSS' }),
    row('A1', 'Parlimen Seputeh', 'normal', { site_condition: 'LATE_POWER_ON' }),
    row('A2', 'Parlimen Seputeh', 'critical', { site_condition: 'GROUP_POWER_LOSS' }),
    row('S1', 'Parlimen Seputeh', 'no_data'),
    row('S1', 'Parlimen Seputeh', 'no_data'),
    row('S2', 'Parlimen Seputeh', 'no_data'),
    row('S3', 'Parlimen Batu', 'no_data'),
  ];
  assert.deepEqual(
    crewRoads(rows).map((r) => [r.name, r.broken, r.total, r.area]),
    [
      ['A1', 2, 3, 'Seputeh'],
      ['A2', 1, 1, 'Seputeh'],
    ],
  );
  const city = silentBlocks(rows);
  assert.equal(city.roads, 3);
  assert.equal(city.lanterns, 4);
  assert.deepEqual(city.blocks, [
    { name: 'Seputeh', value: 3 },
    { name: 'Batu', value: 1 },
  ]);
  const area = silentBlocks(rows, { byRoad: true, limit: 1 });
  assert.deepEqual(area.blocks, [
    { name: 'S1', value: 2 },
    { name: '2 more roads', value: 2, more: true },
  ]);
});

test('night glance: the treemap fills its box', () => {
  const cells = squarify(
    [
      { name: 'a', value: 6 },
      { name: 'b', value: 3 },
      { name: 'c', value: 1 },
    ],
    100,
    50,
  );
  assert.equal(cells.length, 3);
  const area = cells.reduce((sum, c) => sum + c.w * c.h, 0);
  assert.ok(Math.abs(area - 5000) < 1e-6);
  for (const c of cells) {
    assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 100 + 1e-6 && c.y + c.h <= 50 + 1e-6);
  }
  assert.deepEqual(squarify([], 10, 10), []);
});
