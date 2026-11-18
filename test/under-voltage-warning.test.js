import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
  getStreetlightV2LiveStatus,
  STREETLIGHT_RULES,
} from '../src/utils/streetlightRulePresentation.js';
import { getLanternDisplayState } from '../src/utils/lanternStatus.js';
import {
  FAULT_ISSUE_STATES,
  SITE_ISSUE_STATES,
  toOperationalStatus,
} from '../src/features/map/mapConstants.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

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

/*
| The supply is the rule engine's to judge (user, 23 Oct: no copies of the
| rules outside the engine). Until then the browser kept its own 120 / 206 /
| 260 V rows and raised a power loss, a supply fault or a sensor fault from the
| raw voltage on a record, ahead of the engine's verdict -- and gated the
| scheduled daytime switch-off with its own copy of the engine's test. The
| engine applies its thresholds and the timetable; the browser shows the
| verdict.
*/
test('the browser holds no supply thresholds of its own', () => {
  const presentation = read('src/utils/streetlightRulePresentation.js');
  assert.doesNotMatch(presentation, /V2_VOLTAGE_(LOW|HIGH|LOSS)/);
  assert.doesNotMatch(presentation, /getSupplyVoltageProjection|isScheduledSupplyOff/);
});

test("a de-energised reading is a power loss only on the engine's word", () => {
  const deEnergised = (extra = {}) => ({
    classification_authority: 'streetlight_rule_engine_v2',
    vrms: 0,
    irms: 0.016,
    pwr: 0,
    zcd: 0,
    ack_code_label: 'E2',
    ...extra,
  });
  // Expected ON or OFF, with no verdict: a dark lamp, not CRITICAL.
  for (const expected of [true, false, undefined]) {
    assert.equal(
      getStreetlightV2LiveStatus(deEnergised({ expected_lantern_on: expected })).state,
      'OFF',
    );
  }
  // The engine's R12 is shown as a power loss.
  const outage = getStreetlightV2LiveStatus(
    deEnergised({ lifecycle_status: 'ACTIVE', active_rule_id: 'R12' }),
  );
  assert.equal(outage.state, 'CRITICAL');
  assert.equal(outage.ruleId, 'R12');
});

test('the panel counts the warning under Site issues, never as a device fault', () => {
  // User rule 2026-10-13: under- and over-voltage are one Site issues row.
  // Under-voltage is still a warning on a lit lantern: it is counted under ON
  // and no device fault, and it stays out of Live Incidents.
  const panel = read('src/components/map/MapDataPanel.jsx');
  assert.match(panel, /label="Under-voltage \/ Over-voltage"/);
  assert.match(panel, /const underVoltage = Number\(counts\?\.site\?\.UNDER_VOLTAGE \|\| 0\)/);
  const dimensions = read('src/features/map/stateDimensions.js');
  assert.match(
    dimensions,
    /getStreetlightRuleWarning\(device\)\?\.ruleId === 'R10'\) return SITE_UNDER_VOLTAGE/,
  );
  const incidents = read('src/features/map/liveIncidentLanterns.js');
  assert.ok(!incidents.includes('SITE_UNDER_VOLTAGE,'), 'not an incident');

  // The city view, which has no warning points, takes the API's count.
  const mapView = readMapViewSource();
  assert.match(mapView, /overviewSummary\?\.warning_counts\?\.under_voltage/);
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

test('the voltage row filters through the same classification it counts with', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  assert.match(panel, /rowFilterProps\(STATE_FILTER\.SITE_VOLTAGE/);
  const dimensions = read('src/features/map/stateDimensions.js');
  const filter = dimensions.slice(
    dimensions.indexOf('case STATE_FILTER.SITE_VOLTAGE'),
    dimensions.indexOf('case STATE_FILTER.LIFECYCLE_PROJECT'),
  );
  assert.match(filter, /SITE_OVER_VOLTAGE \|\| condition === SITE_UNDER_VOLTAGE/);
});

test('the filter asks the same question the count does', () => {
  // The Site issue bug was a panel number and a map that disagreed about what
  // the filter meant. Both sides go through getStreetlightRuleWarning here.
  const mapView = readMapViewSource();
  assert.match(mapView, /getStreetlightRuleWarning\(lantern\)\?\.ruleId === 'R10'/);
  const predicate = mapView.slice(
    mapView.indexOf('const matchesSelectedWarning'),
    mapView.indexOf('const hasMapFilters'),
  );
  assert.match(predicate, /getStreetlightRuleWarning\(device\)\?\.ruleId === selectedWarning/);
});

test('the warning axis composes with status and freshness instead of replacing them', () => {
  const mapView = readMapViewSource();
  const compose = mapView.slice(
    mapView.indexOf('const hasMapFilters'),
    mapView.indexOf('const getRawMapLanternState'),
  );
  assert.match(
    compose,
    /matchesSelectedMapStatuses\(device\)\)\s*&&\s*matchesSelectedFreshness\(device\)\s*&&\s*matchesSelectedWarning\(device\)/,
  );
  // hasMapFilters has to know about it too, or a warning-only filter that
  // matches nothing falls back to painting every fault in the area
  // (selectLiveLanternCollection).
  assert.match(compose, /Boolean\(selectedWarning\)/);
});

test('clearing the map filters clears the warning with them', () => {
  const mapView = readMapViewSource();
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
