import test, { mock } from 'node:test';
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

// Statistics' Live Lantern State (user, 23 Nov 2026: "we dont call sensor
// fault or supply fault already ... please update to use current name and
// data"): the cards add the areas' rows up, as the Live map counts them.
const CUT_AT = Date.parse('2026-10-12T23:30:00.000Z');
const powerCut = (id, extra = {}) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  controller_status: 'stale',
  availability_status: 'STALE',
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-ftd',
  group_id: 'SP_X',
  status: 'power_loss',
  current_state: 'power_loss',
  lamp_state: 'off',
  health_status: 'SUPPLY_FAULT',
  rule_id: 'R12',
  active_rule_id: 'R12',
  rule_category: 'POWER_FAULT',
  effective_command: 'ON',
  last_seen: '2026-10-12T23:10:00.000Z',
  pwr: 0,
  vrms: 0,
  irms: 0.02,
  zcd: 1,
  power_loss_status: 'ACTIVE',
  ...extra,
});

test('a group power loss is counted by group, its lanterns in the site row', (t) => {
  // The point's own staleness is judged on the clock, as on the map.
  mock.timers.enable({ apis: ['Date'], now: CUT_AT });
  t.after(() => mock.timers.reset());
  const row = liveAreaSectionRow(
    'SEPUTEH',
    {
      points: [
        powerCut('A1', { blackout_cluster_id: 'BG-1' }),
        powerCut('A2', { blackout_cluster_id: 'BG-1' }),
        powerCut('A3', { blackout_cluster_id: 'BG-2' }),
        powerCut('A4'),
        // Reported by hand: a group of its own.
        { lantern_id: 'R1', field_issue_type: 'group_power_loss' },
      ],
    },
    CUT_AT,
  );
  assert.equal(row.site_GROUP_POWER_LOSS, 4, 'three detected and one reported lantern');
  assert.equal(row.site_POWER_LOSS, 1);
  assert.equal(row.blackout_groups, 3, 'BG-1, BG-2 and the reported one');
});

test('the areas add up; late power ON counts once any area is judged', async () => {
  const { sumLiveAreaRows } = await import('../src/features/statistics/liveAreaSections.js');
  const sum = sumLiveAreaRows([
    {
      name: 'A',
      total: 10,
      operating_ON: 6,
      operating_UNKNOWN: 4,
      device_LANTERN: 2,
      blackout_groups: 1,
      latePowerOnJudged: false,
    },
    {
      name: 'B',
      total: 5,
      operating_OFF: 5,
      device_LANTERN: 1,
      blackout_groups: 0,
      latePowerOnJudged: true,
    },
  ]);
  assert.equal(sum.total, 15);
  assert.equal(sum.operating_ON, 6);
  assert.equal(sum.operating_OFF, 5);
  assert.equal(sum.operating_UNKNOWN, 4);
  assert.equal(sum.device_LANTERN, 3);
  assert.equal(sum.blackout_groups, 1);
  assert.equal(sum.latePowerOnJudged, true);
  assert.equal(sum.name, undefined, 'names are not added');
  assert.deepEqual(sumLiveAreaRows([]), { total: 0, latePowerOnJudged: false });
});
