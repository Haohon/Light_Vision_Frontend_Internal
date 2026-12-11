import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACKOUT_BOARD_SIZE,
  METRICS,
  METRIC_BY_KEY,
  NIGHT_SECTIONS,
  areaAt,
  areaBounds,
  areaChartRows,
  areaKeyOf,
  areaShapesGeoJson,
  buildAreaIndex,
  compactBlackoutGroups,
  compactNightReport,
  eveningOfNight,
  groupBounds,
  groupLanterns,
  groupLanternsGeoJson,
  hexCellsGeoJson,
  matchingPointsGeoJson,
  metricTotal,
  nightRangeText,
  nightSpan,
  operatingPointsGeoJson,
  placeNightLanterns,
  placedKeyIndex,
  positionIndex,
  positionRequestParams,
  rankBlackoutGroups,
  compactRoadBoard,
  faultBreakdown,
  faultReason,
  roadLanterns,
  roadLanternsGeoJson,
  sharesOfTop,
} from '../src/features/statmap/statMapData.js';
import { buildRoadNightOutcomes } from '../src/utils/parliamentUptime.js';

// Two square "parliaments" side by side, as the boundary file shapes them.
const square = (name, west) => ({
  type: 'Feature',
  properties: { Parliament: name },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [west, 3.1],
        [west + 0.05, 3.1],
        [west + 0.05, 3.15],
        [west, 3.15],
        [west, 3.1],
      ],
    ],
  },
});
const BOUNDARIES = {
  type: 'FeatureCollection',
  features: [square('SEPUTEH', 101.65), square('Cheras', 101.7)],
};
const AREAS = buildAreaIndex(BOUNDARIES);

// One night report row as the API sends it (classifyNightLantern's fields).
const nightRow = (id, fields = {}) => ({
  identity_key: `ID-${id}`,
  lantern_id: `L-${id}`,
  node_id: null,
  eui64: null,
  parlimen: null,
  operating_state: 'OFF',
  device_fault: null,
  site_condition: null,
  lifecycle: null,
  worst_state: 'normal',
  avg_vrms: 230,
  ...fields,
});
// operation_date is the MORNING the night ends, as the API stores it
// (night_operation_lantern_daily: 2026-11-17 = 16 Nov 19:00 -> 17 Nov 07:00).
const report = (rows) => ({
  operation_date: '2026-11-17',
  state_dimensions: { total: rows.length },
  blackout_groups: [{ id: 'g1' }],
  turn_on_analysis: { lanterns: rows },
});

test('statmap: the night is the report’s, its lanterns placed for the whole night', () => {
  // The report's date is the morning; the Historical store's the evening.
  assert.equal(nightRangeText('2026-11-17'), '16 Nov 19:00 → 17 Nov 07:00');
  assert.equal(nightRangeText(null), '');
  assert.equal(eveningOfNight('2026-11-01'), '2026-10-31');
  assert.deepEqual(positionRequestParams('2026-11-17'), {
    date: '2026-11-16',
    hour: 6,
    points: 1,
  });
});

test('statmap: the night report is cut to the fields the map needs', () => {
  const night = compactNightReport(
    report([
      nightRow('a', {
        parlimen: 'Parlimen Seputeh',
        device_fault: 'LANTERN',
        operating_state: 'ON',
      }),
      nightRow('b', { node_id: 'n-b', site_condition: 'LATE_POWER_ON' }),
    ]),
  );
  assert.equal(night.operationDate, '2026-11-17');
  assert.equal(night.blackoutGroups, 1);
  assert.deepEqual(night.rows[0], {
    keys: ['ID-A', 'L-A'],
    id: 'L-a',
    area: 'SEPUTEH',
    operating: 'ON',
    device: 'LANTERN',
    site: null,
    lifecycle: null,
    road: 'Unknown',
    fault: 'Lantern fault',
  });
  assert.deepEqual(night.rows[1].keys, ['ID-B', 'N-B', 'L-B']);
  assert.equal(night.rows[1].site, 'LATE_POWER_ON');
  // The report's area names, as stored, meet the boundary file's.
  assert.equal(areaKeyOf('Parlimen Bandar Tun Razak'), 'BANDAR TUN RAZAK');
  assert.equal(areaKeyOf('Seputeh'), 'SEPUTEH');
  assert.equal(areaKeyOf(null), null);
  // A report without rows is an empty night, not an error.
  assert.deepEqual(compactNightReport({}).rows, []);
});

test('statmap: the night counts only what Statistic counts for a night', () => {
  const keys = METRICS.map((metric) => metric.key);
  assert.ok(!keys.includes('operating_LIFECYCLE'));
  assert.ok(!keys.includes('asset_NEWLY_INSTALLED'));
  assert.deepEqual(
    NIGHT_SECTIONS[0].rows.map((row) => row.label),
    ['ON', 'OFF', 'UNKNOWN / OFFLINE'],
  );
  assert.deepEqual(
    NIGHT_SECTIONS.map((section) => section.title),
    ['Operating state', 'Device faults', 'Site issues', 'Asset conditions'],
  );
});

test('statmap: the site rows are the Statistic Night Overview’s', () => {
  // Statistic, night of 16 Nov: Group power loss 8 groups · 94 lanterns,
  // Individual supply loss 144 (= 94 in a group + 50 alone), Under-voltage /
  // Over-voltage one row 208 (185 low · 23 high), Site issues 729 lanterns.
  const site = NIGHT_SECTIONS.find((section) => section.key === 'site');
  assert.deepEqual(
    site.rows.map((row) => row.label),
    [
      'Group power loss / Blackout',
      'Individual supply loss',
      'Late power ON',
      'Under-voltage / Over-voltage',
    ],
  );
  const rows = [
    ...Array.from({ length: 94 }, (_, i) =>
      nightRow(`g${i}`, { site_condition: 'GROUP_POWER_LOSS' }),
    ),
    ...Array.from({ length: 50 }, (_, i) => nightRow(`p${i}`, { site_condition: 'POWER_LOSS' })),
    ...Array.from({ length: 377 }, (_, i) =>
      nightRow(`l${i}`, { site_condition: 'LATE_POWER_ON' }),
    ),
    ...Array.from({ length: 185 }, (_, i) =>
      nightRow(`u${i}`, { site_condition: 'UNDER_VOLTAGE' }),
    ),
    ...Array.from({ length: 23 }, (_, i) => nightRow(`o${i}`, { site_condition: 'OVER_VOLTAGE' })),
  ].map((row) => ({ ...row, parlimen: 'Parlimen Seputeh' }));
  const night = compactNightReport({
    ...report(rows),
    state_dimensions: { total: rows.length, blackout_groups: 8 },
  });
  assert.equal(night.blackoutGroups, 8);
  const placed = placeNightLanterns(night.rows, new Map(), AREAS);
  const [chart] = areaChartRows(placed, ['SEPUTEH']);
  assert.equal(chart.site_GROUP_POWER_LOSS, 94);
  assert.equal(chart.site_SUPPLY_LOSS, 144);
  assert.equal(chart.site_LATE_POWER_ON, 377);
  assert.equal(chart.site_VOLTAGE, 208);
  assert.equal(chart.site_UNDER_VOLTAGE, 185);
  assert.equal(chart.site_OVER_VOLTAGE, 23);
  assert.equal(metricTotal(placed, METRIC_BY_KEY.site_SUPPLY_LOSS), 144);
  // The bars' pieces never overlap: they add up to the section's 729.
  const stacked = site.segments.reduce((sum, segment) => sum + chart[segment.key], 0);
  assert.equal(stacked, 729);
  // Picking Individual supply loss lights both power-loss pieces.
  assert.deepEqual(
    site.segments.filter((segment) => segment.partOf.includes('site_SUPPLY_LOSS')).length,
    2,
  );
});

test('statmap: rows find their position by any identity, and their area', () => {
  const positions = positionIndex([
    { identity_key: 'id-a', lng: 101.67, lat: 3.12 },
    { identity_key: 'other', lantern_id: 'l-b', lng: 101.72, lat: 3.12 },
    { identity_key: 'zero', lng: 0, lat: 0 },
  ]);
  assert.deepEqual(positions.get('ID-A'), [101.67, 3.12]);
  assert.deepEqual(positions.get('L-B'), [101.72, 3.12]);
  assert.equal(positions.has('ZERO'), false);

  const { rows } = compactNightReport(
    report([
      // Filed under Seputeh by the night report: counted there.
      nightRow('a', { parlimen: 'Parlimen Seputeh' }),
      // No parliament on the row: the boundary it stands in.
      nightRow('b'),
      // No position anywhere: still counted, under its parliament.
      nightRow('c', { parlimen: 'Parlimen Cheras', device_fault: 'LANTERN' }),
    ]),
  );
  const placed = placeNightLanterns(rows, positions, AREAS);
  assert.deepEqual(
    placed.map((item) => [item.record.id, item.area, item.position]),
    [
      ['L-a', 'SEPUTEH', [101.67, 3.12]],
      ['L-b', 'CHERAS', [101.72, 3.12]],
      ['L-c', 'CHERAS', null],
    ],
  );
  assert.equal(areaAt(AREAS, 101.9, 3.12), null);
  assert.deepEqual(areaBounds(AREAS, 'CHERAS'), [
    [101.7, 3.1],
    [101.75, 3.15],
  ]);

  // The panels count every lantern; the map draws only the placed ones.
  const metric = METRIC_BY_KEY.device_LANTERN;
  const chart = areaChartRows(placed, ['SEPUTEH', 'CHERAS']);
  assert.equal(chart.find((row) => row.name === 'CHERAS').device_LANTERN, 1);
  assert.equal(chart.find((row) => row.name === 'CHERAS').total, 2);
  assert.equal(metricTotal(placed, metric), 1);
  assert.equal(matchingPointsGeoJson(placed, metric).features.length, 0);
});

test('statmap: hexagons carry count, total and share; areas their share', () => {
  const positions = positionIndex([
    { identity_key: 'ID-A', lng: 101.67, lat: 3.12 },
    { identity_key: 'ID-B', lng: 101.6701, lat: 3.1201 },
    { identity_key: 'ID-C', lng: 101.6702, lat: 3.1199 },
    { identity_key: 'ID-D', lng: 101.6699, lat: 3.1202 },
    { identity_key: 'ID-FAR', lng: 101.73, lat: 3.14 },
  ]);
  const { rows } = compactNightReport(
    report([
      nightRow('a', { device_fault: 'LANTERN' }),
      nightRow('b'),
      nightRow('c'),
      nightRow('d'),
      nightRow('far'),
    ]),
  );
  const placed = placeNightLanterns(rows, positions, AREAS);
  const metric = METRIC_BY_KEY.device_LANTERN;
  const hex = hexCellsGeoJson(placed, metric, 250);
  const busy = hex.features.find((feature) => feature.properties.total === 4);
  assert.ok(busy, 'the four close lanterns share one cell');
  assert.equal(busy.properties.count, 1);
  assert.equal(busy.properties.share, 0.25);
  assert.equal(busy.properties.weight, 1);
  assert.equal(busy.geometry.coordinates[0].length, 7);
  assert.equal(hex.features.find((feature) => feature.properties.total === 1).properties.count, 0);

  const shapes = areaShapesGeoJson(
    BOUNDARIES,
    areaChartRows(placed, ['SEPUTEH', 'CHERAS']),
    metric.key,
  );
  assert.deepEqual(
    shapes.features.map((feature) => [feature.properties.name, feature.properties.share]),
    [
      ['SEPUTEH', 0.25],
      ['CHERAS', 0],
    ],
  );
  assert.equal(matchingPointsGeoJson(placed, metric).features.length, 1);
});

// --- Last night's blackout groups (the leaderboard) ------------------------
// Shapes from the night of 17 Nov (device_alerts payloads, night report).
const NIGHT_GROUPS = [
  {
    id: 'blackout:cluster:s3-gw-46:1763377284000',
    name: 'SP_JRIA',
    parlimen: 'Parlimen Seputeh',
    gateways: ['s3-gw-46'],
    status: 'resolved',
    started_at: '2026-11-17T11:01:24.000Z',
    ended_at: '2026-11-17T23:00:00.000Z',
    ended_reason: 'scheduled_switch_off',
    dark_minutes: 719,
    center: { lat: 3.0824733798, lon: 101.68785098 },
    member_ids: ['7C69', '7C6B', '7C6C', '7C6D', '7C6A'],
    critical_lanterns: [
      { lantern_id: '7C6C', cut_at: '2026-11-17T11:01:30.000Z' },
      { lantern_id: '7C69', cut_at: '2026-11-17T11:01:24.000Z' },
      { lantern_id: '7C6D', cut_at: '2026-11-17T11:01:31.000Z' },
      { lantern_id: '7C6A', cut_at: '2026-11-17T11:01:33.000Z' },
    ],
  },
  {
    id: 'blackout:cluster:s3-gw-32:1763377215000',
    name: 'S_JKL',
    parlimen: 'Parlimen Seputeh',
    gateway: 's3-gw-32',
    status: 'resolved',
    started_at: '2026-11-17T11:00:15.000Z',
    ended_at: '2026-11-17T11:01:00.000Z',
    ended_reason: 'power_restored',
    dark_minutes: 1,
    center: { lat: 3.108976562071568, lon: 101.67841285349925 },
    member_ids: ['9FEE', '9FF4', '9FF3'],
    critical_lanterns: [
      { lantern_id: '9FEE', cut_at: '2026-11-17T11:00:15.000Z' },
      { lantern_id: '9FF4', cut_at: '2026-11-17T11:00:16.000Z' },
      { lantern_id: '9FF3', cut_at: '2026-11-17T11:00:18.000Z' },
    ],
  },
  {
    id: 'blackout:cluster:s3-gw-5100:1763378155000',
    name: 'JSBESI',
    parlimen: 'Parlimen Cheras',
    gateways: ['s3-gw-5100'],
    status: 'resolved',
    started_at: '2026-11-17T11:15:55.000Z',
    ended_at: '2026-11-17T18:23:00.000Z',
    ended_reason: 'power_restored',
    dark_minutes: 427,
    member_ids: ['5182', '5146', '5184', '517B', '517D', '51B3'],
    critical_lanterns: ['5182', '5184', '517B', '517D', '51B3'].map((id) => ({
      lantern_id: id,
      cut_at: '2026-11-17T11:15:55.000Z',
    })),
  },
];

test('blackout board: the night report groups, kept small', () => {
  const report = compactNightReport({
    operation_date: '2026-11-18',
    blackout_groups: NIGHT_GROUPS,
  });
  assert.equal(report.groups.length, 3);
  const [jria, jkl] = report.groups;
  assert.equal(jria.area, 'SEPUTEH');
  assert.deepEqual(jria.center, { lat: 3.0824733798, lng: 101.68785098 });
  assert.equal(jria.members.length, 5);
  assert.equal(jria.critical.length, 4);
  assert.deepEqual(jkl.gateways, ['s3-gw-32']);
  assert.deepEqual(compactNightReport({}).groups, []);
});

test('blackout board: earliest first, or most lanterns, or longest dark; ten at most', () => {
  const groups = compactBlackoutGroups(NIGHT_GROUPS);
  const names = (sort) => rankBlackoutGroups(groups, sort).map((group) => group.name);
  assert.deepEqual(names('earliest'), ['S_JKL', 'SP_JRIA', 'JSBESI']);
  assert.deepEqual(names('largest'), ['JSBESI', 'SP_JRIA', 'S_JKL']);
  assert.deepEqual(names('longest'), ['SP_JRIA', 'JSBESI', 'S_JKL']);
  const many = Array.from({ length: 14 }, (_, index) => ({
    ...groups[1],
    id: `g${index}`,
    started_at: new Date(Date.UTC(2026, 10, 17, 11, 59 - index)).toISOString(),
  }));
  const top = rankBlackoutGroups(many, 'earliest');
  assert.equal(top.length, BLACKOUT_BOARD_SIZE);
  assert.equal(top[0].id, 'g13');
});

test('blackout board: a group placed by the night positions, lost-power lanterns first', () => {
  const [jria] = compactBlackoutGroups(NIGHT_GROUPS);
  const placed = placeNightLanterns(
    ['7C69', '7C6A', '7C6B', '7C6C'].map((id) => ({ keys: [id], id, operating: 'OFF' })),
    new Map([
      ['7C69', [101.6876, 3.0824]],
      ['7C6A', [101.6878, 3.0825]],
      ['7C6B', [101.6879, 3.0826]],
      ['7C6C', [101.6877, 3.0823]],
    ]),
    [],
  );
  const lanterns = groupLanterns(jria, placedKeyIndex(placed));
  assert.deepEqual(
    lanterns.map((lantern) => [lantern.id, lantern.critical]),
    [
      ['7C69', true],
      ['7C6C', true],
      ['7C6D', true],
      ['7C6A', true],
      ['7C6B', false],
    ],
  );
  // 7C6D has no position that night: listed, not drawn.
  assert.equal(lanterns[2].position, null);
  const points = groupLanternsGeoJson(lanterns);
  assert.equal(points.features.length, 4);
  assert.equal(points.features[0].properties.cut, '19:01');
  assert.deepEqual(groupBounds(lanterns), [
    [101.6876, 3.0823],
    [101.6879, 3.0826],
  ]);
  // Nothing placed: the group's centre.
  assert.deepEqual(groupBounds([], jria.center), [
    [101.68785098, 3.0824733798],
    [101.68785098, 3.0824733798],
  ]);
  assert.equal(operatingPointsGeoJson(placed).features[0].properties.state, 'OFF');
});

test('blackout board: the dark spell on the 19:00 -> 07:00 night', () => {
  const [jria, jkl] = compactBlackoutGroups(NIGHT_GROUPS);
  const whole = nightSpan(jria, '2026-11-18');
  assert.ok(Math.abs(whole.start - 1.4 / 720) < 1e-6);
  assert.equal(whole.end, 1);
  const short = nightSpan(jkl, '2026-11-18');
  assert.ok(short.end > short.start && short.end < 0.01);
  assert.equal(nightSpan(jkl, null), null);
});

// --- Where to send a crew first ------------------------------------------------

// Night rows as the night report carries them (classified), on three roads.
const crewRow = (id, group, extra = {}) => ({
  lantern_id: id,
  group_id: group,
  parlimen: 'Parlimen Seputeh',
  operating_state: 'ON',
  worst_state: 'normal',
  ...extra,
});
const CREW_ROWS = [
  crewRow('A1', 'SP_JKM', { device_fault: 'LANTERN' }),
  crewRow('A2', 'SP_JKM', { site_condition: 'POWER_LOSS' }),
  crewRow('A3', 'SP_JKM', { site_condition: 'GROUP_POWER_LOSS', device_fault: 'LANTERN' }),
  crewRow('A4', 'SP_JKM'),
  crewRow('B1', 'S_JKL', { device_fault: 'NODE_DEGRADED', parlimen: 'Parlimen Lembah Pantai' }),
  crewRow('B2', 'S_JKL', { site_condition: 'UNDER_VOLTAGE', parlimen: 'Parlimen Lembah Pantai' }),
  // Out of service under a field report: not counted as faulty.
  crewRow('B3', 'S_JKL', { device_fault: 'LANTERN', lifecycle: 'PROJECT' }),
  crewRow('C1', 'SP_KLS', { operating_state: 'UNKNOWN' }),
  crewRow('D1', '', { site_condition: 'OVER_VOLTAGE' }),
];

test('crew board: the same road groups and numbers as the Statistic list', () => {
  const statistic = buildRoadNightOutcomes(CREW_ROWS);
  const board = compactRoadBoard(CREW_ROWS);
  assert.equal(board.groupCount, statistic.groupCount);
  assert.equal(board.faultyTotal, statistic.faultyTotal);
  assert.deepEqual(
    board.top.map((road) => [road.key, road.faulted, road.total]),
    statistic.faulty.map((road) => [road.key, road.faulted, road.total]),
  );
  assert.deepEqual(
    board.top.map((road) => [road.key, road.faulted, road.total, road.area]),
    [
      ['SP_JKM', 3, 4, 'SEPUTEH'],
      ['S_JKL', 1, 3, 'LEMBAH PANTAI'],
      ['Unknown', 1, 1, 'SEPUTEH'],
    ],
  );
  assert.equal(
    compactNightReport({ turn_on_analysis: { lanterns: CREW_ROWS } }).roads.faultyTotal,
    5,
  );
});

test('crew board: why a lantern counts as faulty, device first', () => {
  assert.deepEqual(CREW_ROWS.map(faultReason), [
    'Lantern fault',
    'Lost power, not in a group',
    'Lantern fault',
    null,
    'Node degraded',
    null,
    null,
    null,
    'Over-voltage',
  ]);
});

test('crew board: a road picked, faulty lanterns first, what is wrong on it', () => {
  const report = compactNightReport({ turn_on_analysis: { lanterns: CREW_ROWS } });
  const positions = new Map([
    ['A1', [101.7, 3.1]],
    ['A2', [101.71, 3.11]],
    ['A4', [101.72, 3.12]],
  ]);
  const placed = placeNightLanterns(report.rows, positions, []);
  const lanterns = roadLanterns(placed, 'SP_JKM');
  assert.deepEqual(
    lanterns.map((lantern) => [lantern.id, lantern.fault, Boolean(lantern.position)]),
    [
      ['A1', 'Lantern fault', true],
      ['A2', 'Lost power, not in a group', true],
      ['A3', 'Lantern fault', false],
      ['A4', null, true],
    ],
  );
  assert.deepEqual(faultBreakdown(lanterns), [
    { label: 'Lantern fault', count: 2 },
    { label: 'Lost power, not in a group', count: 1 },
  ]);
  const features = roadLanternsGeoJson(lanterns).features;
  assert.equal(features.length, 3);
  assert.deepEqual(
    features.map((feature) => [feature.properties.id, feature.properties.faulty]),
    [
      ['A1', true],
      ['A2', true],
      ['A4', false],
    ],
  );
  assert.deepEqual(roadLanterns(placed, null), []);
});

test('boards: each bar against the top figure', () => {
  assert.deepEqual(sharesOfTop([85, 59, 17]), [1, 59 / 85, 17 / 85]);
  assert.deepEqual(sharesOfTop([266, NaN, 0]), [1, 0, 0]);
  assert.deepEqual(sharesOfTop([]), []);
  assert.deepEqual(sharesOfTop([0, 0]), [0, 0]);
});
