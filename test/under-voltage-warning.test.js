import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
  getStreetlightV2LiveStatus,
  getSupplyVoltageProjection,
  isScheduledSupplyOff,
  STREETLIGHT_RULES,
} from '../src/utils/streetlightRulePresentation.js';
import { getLanternDisplayState } from '../src/utils/lanternStatus.js';
import {
  FAULT_ISSUE_STATES,
  SITE_ISSUE_STATES,
  toOperationalStatus,
} from '../src/features/map/mapConstants.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Pin the state-projection assertions inside the requested 09:00-17:59
// Malaysia daytime window.
const DAYTIME_MYT = Date.UTC(2026, 8, 17, 3, 25, 0);
test.beforeEach(() => mock.timers.enable({ apis: ['Date'], now: DAYTIME_MYT }));
test.afterEach(() => mock.timers.reset());

/*
| R10 under-voltage is a warning, not a fault.
|
| A lantern on a sagging supply is still lit and still lighting the street, so
| it keeps its own ON/OFF state, stays out of the red on the map and out of
| Active Issues, and is reported as a warning beside its state. Detection is
| untouched: same 206 V boundary, same hysteresis, same latch and clear.
|
| Measured before the change: 894 lanterns, 17% of every active issue on the
| map, and essentially the entire Supply fault bucket (893 of 893).
|
| Over-voltage (R11) is deliberately NOT a warning -- it damages hardware.
*/

const underVoltage = (extra = {}) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  status_source: 'analytics_overview_v2',
  lifecycle_status: 'ACTIVE',
  active_rule_id: 'R10',
  rule_id: 'R10',
  warning_rule_id: 'R10',
  effective_command: 'ON',
  expected_lantern_on: true,
  last_seen: new Date().toISOString(),
  vrms: 173.71,
  irms: 0.999,
  pwr: 172.1,
  ...extra,
});

test('the rule catalog marks R10 a warning and nothing else', () => {
  assert.equal(STREETLIGHT_RULES.R10.isWarning, true);
  assert.notEqual(STREETLIGHT_RULES.R10.state, 'SUPPLY_FAULT');
  const warningRules = Object.entries(STREETLIGHT_RULES)
    .filter(([, rule]) => rule.isWarning)
    .map(([ruleId]) => ruleId);
  assert.deepEqual(warningRules, ['R10']);
});

test('the warning state is not a fault and not a site issue', () => {
  const { state } = STREETLIGHT_RULES.R10;
  assert.ok(!FAULT_ISSUE_STATES.includes(state), `${state} must not be a fault`);
  assert.ok(!SITE_ISSUE_STATES.includes(state), `${state} must not be a site issue`);
});

test('a lit under-voltage lantern is not shown as ON during daytime', () => {
  const record = underVoltage({ status: 'on' });
  assert.equal(getStreetlightV2LiveStatus(record).state, 'ON');
  assert.equal(getLanternDisplayState(record).state, 'OFF');
  assert.equal(toOperationalStatus(getLanternDisplayState(record).state), 'OFF');
});

test('an unlit under-voltage lantern reads OFF, not a fault', () => {
  const record = underVoltage({ status: 'off', pwr: 0, irms: 0, expected_lantern_on: false });
  const state = getLanternDisplayState(record).state;
  assert.equal(state, 'OFF');
  assert.equal(toOperationalStatus(state), 'OFF');
});

test('the warning is reported beside the state, not instead of it', () => {
  const record = underVoltage({ status: 'on' });
  const presentation = getStreetlightRulePresentation(record);
  assert.equal(presentation.isWarning, true);
  assert.equal(presentation.warningRuleId, 'R10');

  const warning = getStreetlightRuleWarning(record);
  assert.equal(warning.ruleId, 'R10');
  assert.equal(warning.label, 'Under-voltage');
});

test('over-voltage is untouched and stays a supply fault', () => {
  const overVoltage = {
    ...underVoltage(),
    active_rule_id: 'R11',
    rule_id: 'R11',
    warning_rule_id: null,
    status: 'supply_fault',
    vrms: 275,
  };
  assert.equal(getStreetlightRuleWarning(overVoltage), null);
  assert.equal(getStreetlightV2LiveStatus(overVoltage).state, 'SUPPLY_FAULT');
  assert.ok(FAULT_ISSUE_STATES.includes('SUPPLY_FAULT'));
});

test('the detection threshold is unchanged', () => {
  const presentation = read('src/utils/streetlightRulePresentation.js');
  // The workbook band is still 206-260 V; only the verdict's name moved.
  assert.match(presentation, /V2_VOLTAGE_LOW_MAX_EXCLUSIVE = 206/);
  assert.match(presentation, /V2_VOLTAGE_HIGH_MAX_INCLUSIVE = 260/);
  assert.match(presentation, /V2_VOLTAGE_LOSS_MAX_EXCLUSIVE = 120/);
});

/*
| A scheduled daytime switch-off is not a power cut.
|
| Outside the lit window the feeder is de-energised, so no volts and no
| zero-cross (often with an explicit E2 ack) is the switch-off rather than an
| outage. The lantern's own timetable decides, never the clock, and only an
| explicit "expected off" suppresses -- a record that cannot say what was
| expected still reports the power loss, so a real outage is never hidden by
| missing schedule data.
*/
test('a de-energised lantern expected OFF is not projected as a power loss', () => {
  const deEnergised = (extra = {}) => ({
    classification_authority: 'streetlight_rule_engine_v2',
    vrms: 0,
    irms: 0.016,
    pwr: 0,
    zcd: 0,
    ack_code_label: 'E2',
    ...extra,
  });

  // Expected OFF: no supply projection at all, so the record keeps its own
  // state instead of being called CRITICAL.
  assert.equal(getSupplyVoltageProjection(deEnergised({ expected_lantern_on: false })), null);
  assert.equal(isScheduledSupplyOff(deEnergised({ expected_lantern_on: false })), true);

  // Expected ON: the same reading is a real power loss.
  const outage = getSupplyVoltageProjection(deEnergised({ expected_lantern_on: true }));
  assert.equal(outage.ruleId, 'R12');
  assert.equal(outage.state, 'CRITICAL');

  // No expectation fails closed.
  assert.equal(isScheduledSupplyOff(deEnergised()), false);
  assert.equal(getSupplyVoltageProjection(deEnergised()).ruleId, 'R12');
});

test('the engine and the browser gate the scheduled switch-off the same way', () => {
  const presentation = read('src/utils/streetlightRulePresentation.js');
  assert.match(presentation, /if \(isScheduledSupplyOff\(record\)\) return null;/);
  // Only an explicit expectation counts, on both sides.
  assert.match(presentation, /if \(value === false\) return true;/);
  assert.match(presentation, /if \(value === true\) return false;/);
});

test('the panel counts the warning apart from issues', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  assert.match(panel, /const underVoltageCount = Number\(stats\.underVoltage \|\| 0\)/);
  assert.match(panel, /Under-voltage/);
  // Not folded into the issue total, or it would be back among the faults.
  const issueTotal = panel.slice(
    panel.indexOf('const visibleIssueTotal'),
    panel.indexOf('const applyStatusFilter')
  );
  assert.ok(!issueTotal.includes('underVoltage'));

  const mapView = read('src/components/MapView.jsx');
  assert.match(mapView, /underVoltage: Number\(overviewSummary\.warning_counts\?\.under_voltage \|\| 0\)/);
});

test('the drawer does not present a warning as a fault', () => {
  const drawer = read('src/components/map/LanternDetailsDrawer.jsx');
  // The fault presentation is gated on the rule not being a warning.
  assert.match(drawer, /rule\.isActive && !rule\.isNormal && !rule\.isWarning/);
  assert.match(drawer, /getStreetlightRuleWarning/);
});

/*
| Filtering by the warning.
|
| The row carries a real number (30 in SETIAWANGSA) and operators want the
| lanterns behind it. It cannot join selectedMapStatuses: an under-voltage
| lantern is lit and counted under ON, so filing it as a status would take it
| out of the state it actually holds. It gets its own axis instead, beside
| freshness, and the three compose.
*/

test('the warning row filters, on its own axis rather than as a status', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  const row = panel.slice(
    panel.indexOf('{underVoltageCount > 0 && ('),
    panel.indexOf('{!selectedGroup && !selectedAffectedRoad && ('),
  );
  assert.ok(row.length, 'the under-voltage row should be found');
  assert.match(row, /<FilterRow/);
  assert.match(row, /applyWarningFilter\(UNDER_VOLTAGE_RULE_ID\)/);
  assert.match(row, /isActive=\{isUnderVoltageActive\}/);
  // Pressing it again clears it, like every other filter in the panel.
  assert.match(panel, /setSelectedWarning\(selectedWarning === ruleId \? null : ruleId\)/);
  // One rule id for the row, its count and the map.
  assert.match(panel, /const UNDER_VOLTAGE_RULE_ID = 'R10'/);
});

test('the filter asks the same question the count does', () => {
  // The Site issue bug was a panel number and a map that disagreed about what
  // the filter meant. Both sides go through getStreetlightRuleWarning here.
  const mapView = read('src/components/MapView.jsx');
  assert.match(mapView, /getStreetlightRuleWarning\(lantern\)\?\.ruleId === 'R10'/);
  const predicate = mapView.slice(
    mapView.indexOf('const matchesSelectedWarning'),
    mapView.indexOf('const hasMapFilters'),
  );
  assert.match(predicate, /getStreetlightRuleWarning\(device\)\?\.ruleId === selectedWarning/);
});

test('the warning axis composes with status and freshness instead of replacing them', () => {
  const mapView = read('src/components/MapView.jsx');
  const compose = mapView.slice(
    mapView.indexOf('const hasMapFilters'),
    mapView.indexOf('const getRawMapLanternState'),
  );
  assert.match(compose, /matchesSelectedMapStatuses\(device\)\s*&&\s*matchesSelectedFreshness\(device\)\s*&&\s*matchesSelectedWarning\(device\)/);
  // hasMapFilters has to know about it too, or a warning-only filter that
  // matches nothing falls back to painting every fault in the area
  // (selectLiveLanternCollection).
  assert.match(compose, /Boolean\(selectedWarning\)/);
});

test('clearing the map filters clears the warning with them', () => {
  const mapView = read('src/components/MapView.jsx');
  const clears = mapView.split('setSelectedFreshness(null);');
  assert.ok(clears.length > 1, 'there should be filter-clearing sites');
  clears.slice(1).forEach((tail, index) => {
    assert.match(
      tail.slice(0, 120),
      /setSelectedWarning\(null\);/,
      `clear site ${index + 1} should drop the warning filter too`,
    );
  });
});
