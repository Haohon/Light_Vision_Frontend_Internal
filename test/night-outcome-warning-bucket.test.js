import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getStreetlightRulePresentation,
  hasStreetlightV2Authority,
  STREETLIGHT_RULES,
} from '../src/utils/streetlightRulePresentation.js';
import { readSplitSource } from './helpers/splitSource.js';

/*
 * The Night Overview reported 15,972 lanterns as "No Data = zero heartbeat"
 * for the night of 2026-09-10, against the API's own no_data of 14,758. The
 * 1,214 difference was every lantern whose night outcome was R10
 * under-voltage: each one reported heartbeats and each one was shown as
 * silent.
 *
 * R10 is a warning, so its state is UNDER_VOLTAGE. V2_STATE_TO_NIGHT_OUTCOME
 * maps faults only, and deliberately does not carry it -- so the row matched
 * no branch in getV2NightOutcome and fell through to the NO_DATA catch-all at
 * the bottom. It was also missing from the Warnings count for the same reason.
 *
 * This mirrors getV2NightOutcome (nightOutcome.js, split out of
 * StatisticsPage.jsx). It is a copy, so the source is asserted below to keep
 * the two from drifting apart.
 */

const normalizeToken = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();
const number = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const V2_STATE_TO_NIGHT_OUTCOME = Object.freeze({
  CRITICAL: 'CRITICAL',
  BLACKOUT: 'BLACKOUT',
  SUPPLY_FAULT: 'SUPPLY_FAULT',
  SENSOR_FAULT: 'SENSOR_FAULT',
  NODE_FAULT: 'NODE_FAULT',
  DAY_BURNER: 'DAY_BURNER',
  LANTERN_FAULT: 'FAULT',
  ASSET_FAULT: 'ASSET_FAULT',
});

const getV2NightOutcome = (row = {}) => {
  if (!hasStreetlightV2Authority(row)) return null;
  const persistedOutcome = normalizeToken(row.worst_state || row.outcome);
  const nightOutcomeRuleId = normalizeToken(row.night_outcome_rule_id || row.worst_rule_id);
  const rule = getStreetlightRulePresentation(
    nightOutcomeRuleId
      ? {
          ...row,
          active_rule_id: null,
          candidate_rule_id: null,
          lifecycle_status: 'NIGHT_OUTCOME',
          rule_id: nightOutcomeRuleId,
        }
      : row,
  );
  if (nightOutcomeRuleId && STREETLIGHT_RULES[nightOutcomeRuleId]?.isWarning) {
    return { outcome: 'WARNING', rule };
  }
  const nightState = STREETLIGHT_RULES[nightOutcomeRuleId]?.state;
  if (nightState && V2_STATE_TO_NIGHT_OUTCOME[nightState]) {
    return { outcome: V2_STATE_TO_NIGHT_OUTCOME[nightState], rule };
  }
  if (rule.isCandidate) return { outcome: 'PENDING', rule };
  if (persistedOutcome === 'INCOMPLETE_TELEMETRY') return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  if (persistedOutcome === 'WARNING') return { outcome: 'WARNING', rule };
  if (persistedOutcome === 'NO_DATA') return { outcome: 'NO_DATA', rule };
  if (rule.isNormal) return { outcome: 'NORMAL', rule };
  if (rule.isActive && V2_STATE_TO_NIGHT_OUTCOME[rule.state]) {
    return { outcome: V2_STATE_TO_NIGHT_OUTCOME[rule.state], rule };
  }
  const reported = number(row.heartbeat_count) > 0 || number(row.observation_count) > 0;
  if (reported) return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  return { outcome: 'NO_DATA', rule };
};

const v2Row = (extra) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  rule_version: 'SL_ENGINE_V2_REVISED_2026-09_HB9',
  ...extra,
});

test('R10 under-voltage is a Warning, not No Data', () => {
  // The exact shape of the 1,214 rows: a real night outcome with real
  // heartbeats behind it.
  const row = v2Row({
    worst_state: 'supply_fault',
    night_outcome_rule_id: 'R10',
    heartbeat_count: 7,
    observation_count: 7,
  });
  assert.equal(getV2NightOutcome(row).outcome, 'WARNING');
});

test('every warning rule lands in the Warning bucket', () => {
  const warningRuleIds = Object.entries(STREETLIGHT_RULES)
    .filter(([, rule]) => rule.isWarning)
    .map(([id]) => id);
  assert.ok(warningRuleIds.length > 0, 'expected at least one warning rule');
  for (const ruleId of warningRuleIds) {
    const outcome = getV2NightOutcome(
      v2Row({
        night_outcome_rule_id: ruleId,
        worst_state: 'supply_fault',
        heartbeat_count: 3,
      }),
    ).outcome;
    assert.equal(outcome, 'WARNING', `${ruleId} must be reported as a warning`);
  }
});

test('a warning is never counted as a supply fault', () => {
  // R11 high voltage IS a supply fault; R10 under-voltage is not. Collapsing
  // them is what made the API report supply_fault 1257 where the operator
  // should see 43.
  assert.equal(
    getV2NightOutcome(
      v2Row({ night_outcome_rule_id: 'R11', worst_state: 'supply_fault', heartbeat_count: 3 }),
    ).outcome,
    'SUPPLY_FAULT',
  );
  assert.equal(
    getV2NightOutcome(
      v2Row({ night_outcome_rule_id: 'R10', worst_state: 'supply_fault', heartbeat_count: 3 }),
    ).outcome,
    'WARNING',
  );
});

test('No Data is only ever claimed for a lantern that reported nothing', () => {
  // "No Data = zero heartbeat" is printed on the card, so it is a factual
  // claim about telemetry and must not absorb rows this mapping cannot place.
  const unmappable = v2Row({
    worst_state: 'something_the_ui_does_not_know',
    night_outcome_rule_id: 'R99',
    heartbeat_count: 5,
    observation_count: 5,
  });
  assert.notEqual(getV2NightOutcome(unmappable).outcome, 'NO_DATA');

  const silent = v2Row({
    worst_state: 'no_data',
    night_outcome_rule_id: '',
    heartbeat_count: 0,
    observation_count: 0,
  });
  assert.equal(getV2NightOutcome(silent).outcome, 'NO_DATA');
});

test('the copy above still matches StatisticsPage', () => {
  const source = readSplitSource('src/components/StatisticsPage.jsx');
  assert.match(
    source,
    /if \(nightOutcomeRuleId && STREETLIGHT_RULES\[nightOutcomeRuleId\]\?\.isWarning\) \{\s+return \{ outcome: 'WARNING', rule \};/,
  );
  assert.match(
    source,
    /const reported = number\(row\.heartbeat_count\) > 0 \|\| number\(row\.observation_count\) > 0;/,
  );
});
