import test from 'node:test';
import assert from 'node:assert/strict';

import {
  projectStreetlightRuleState,
  resolveStreetlightIdentity,
} from '../src/features/map/streetlightRuleState.js';
import { getLanternDisplayState } from '../src/utils/lanternStatus.js';

const fresh = () => new Date().toISOString();

// Shape returned by /streetlight-health/:id?state_only=true
const stateResponse = ({ status, activeRuleId, decision, lastSourceTimestamp = fresh() }) => ({
  state: {
    status,
    active_rule_id: activeRuleId,
    candidate_rule_id: null,
    // projectStreetlightRuleState gates the latch on this field: a state whose
    // newest source reading is older than RULE_STATE_OFFLINE_THRESHOLD_MS is
    // not trusted as a live fault. The fixture omitted it, so every case parsed
    // as NaN -> stale -> UNKNOWN, and the two cases that assert a live decision
    // could not pass. The real /streetlight-health state_only response carries
    // it (streetlightRuleEngineV2 writes last_source_timestamp).
    last_source_timestamp: lastSourceTimestamp,
    rule_version: 'SL_ENGINE_V2_REVISED_2026-08_HB7',
    config_version: 'SL_ENGINE_V2_REVISED_2026-08_HB7',
    latest_decision: decision,
  },
});

const POWER_LOSS_RULE = {
  rule_id: 'R12',
  label: 'POWER_LOSS',
  domain: 'supply',
  health: 'SUPPLY_FAULT',
  category: 'POWER_FAULT',
  priority: 5,
  severity: 'critical',
};

test('a latched ACTIVE rule whose newest decision is unclassifiable is not a live fault', () => {
  // RNDTESTING05: state.status has been ACTIVE/R12 since 19 Aug, but the engine
  // could not parse the newest heartbeat, so it HELD the previous decision.
  // The overview builder reports this lantern as OFF; the drawer must agree.
  const device = {
    lantern_id: 'RNDTESTING05',
    classification_authority: 'streetlight_rule_engine_v2',
    last_seen: fresh(),
    pwr: 0,
    vrms: 0.27,
  };
  const projected = projectStreetlightRuleState(device, stateResponse({
    status: 'ACTIVE',
    activeRuleId: 'R12',
    decision: {
      status: 'HELD',
      quality: { reason: 'parse_error', status: 'INVALID', classifiable: false },
      active_rule: POWER_LOSS_RULE,
      active_rule_id: 'R12',
      primary_rule_id: null,
      lifecycle_status: 'ACTIVE',
      lifecycle_action: 'out_of_order_held',
      health_status: 'UNKNOWN',
      fault_code: 'PARSE_ERROR',
      severity: 'warning',
      effective_command: 'OFF',
    },
  }));

  assert.equal(projected.lifecycle_status, 'UNKNOWN');
  assert.equal(projected.health_status, 'UNKNOWN');
  assert.equal(projected.fault_code, null);
  assert.equal(projected.severity, 'normal');
  assert.equal(getLanternDisplayState(projected).state, 'OFF');
});

test('a stale-heartbeat hold is likewise not a live fault', () => {
  const projected = projectStreetlightRuleState(
    { lantern_id: 'RND TESTING 02', classification_authority: 'streetlight_rule_engine_v2', last_seen: fresh(), pwr: 0 },
    stateResponse({
      status: 'ACTIVE',
      activeRuleId: 'R12',
      // Staleness is now measured from the state's own source timestamp, not
      // from latest_decision.quality -- see the module header: the quality flag
      // was dropped as a staleness proxy because a duplicate re-poll of a
      // still-recent reading could momentarily mark it not-VALID and downgrade
      // a genuinely current fault. This case is what "gone silent" now means.
      lastSourceTimestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      decision: {
        status: 'HELD',
        quality: { reason: 'heartbeat_stale', status: 'STALE', classifiable: false },
        active_rule: POWER_LOSS_RULE,
        active_rule_id: 'R12',
        primary_rule_id: null,
        lifecycle_status: 'ACTIVE',
        health_status: 'UNKNOWN',
        effective_command: 'OFF',
      },
    })
  );
  assert.equal(projected.lifecycle_status, 'UNKNOWN');
  assert.equal(getLanternDisplayState(projected).state, 'OFF');
});

test('an ACTIVE rule confirmed by a VALID decision stays CRITICAL', () => {
  const projected = projectStreetlightRuleState(
    { lantern_id: 'RND TESTING 03', classification_authority: 'streetlight_rule_engine_v2', last_seen: fresh(), pwr: 0.6 },
    stateResponse({
      status: 'ACTIVE',
      activeRuleId: 'R12',
      decision: {
        status: 'CANDIDATE',
        quality: { reason: 'valid', status: 'VALID', classifiable: true },
        active_rule: POWER_LOSS_RULE,
        active_rule_id: 'R12',
        primary_rule_id: 'R12',
        lifecycle_status: 'ACTIVE',
        health_status: 'SUPPLY_FAULT',
        fault_code: 'POWER_LOSS',
        severity: 'critical',
        effective_command: 'OFF',
        evidence: { power_w: 0.6, vrms: 13.01, effective_command: 'OFF' },
      },
    })
  );
  assert.equal(projected.lifecycle_status, 'ACTIVE');
  assert.equal(projected.active_rule_id, 'R12');
  assert.equal(projected.health_status, 'SUPPLY_FAULT');
  assert.equal(projected.severity, 'critical');
  assert.equal(getLanternDisplayState(projected).state, 'CRITICAL');
});

test('a NORMAL R01 decision projects to OFF', () => {
  const projected = projectStreetlightRuleState(
    { lantern_id: 'RND TESTING 04', classification_authority: 'streetlight_rule_engine_v2', last_seen: fresh(), pwr: 0 },
    stateResponse({
      status: 'NORMAL',
      activeRuleId: null,
      decision: {
        status: 'CANDIDATE',
        quality: { reason: 'valid', status: 'VALID', classifiable: true },
        active_rule: null,
        active_rule_id: null,
        primary_rule_id: 'R01',
        lifecycle_status: 'NORMAL',
        health_status: 'NORMAL',
        effective_command: 'OFF',
        evidence: { power_w: 0, vrms: 256.48, effective_command: 'OFF' },
      },
    })
  );
  assert.equal(projected.lifecycle_status, 'NORMAL');
  assert.equal(projected.rule_id, 'R01');
  assert.equal(getLanternDisplayState(projected).state, 'OFF');
});

test('rule-state identity resolves in the overview builder order, lantern_id first', () => {
  // A node can own more than one streetlight_health_state row. The overview
  // builder matches [lantern_id, eui64, node_id, identity_key] and takes the
  // first hit, so preferring node_id here fetched a different, stale row and
  // the drawer contradicted the marker beside it.
  assert.equal(resolveStreetlightIdentity({
    lantern_id: 'RND TESTING 01',
    eui64: 'E4B323FFFE876164',
    node_id: 'E4B323FFFE876164',
    identity_key: 'E4B323FFFE876164',
  }), 'RND TESTING 01');

  assert.equal(resolveStreetlightIdentity({ node_id: 'N-1', identity_key: 'IK-1' }), 'N-1');
  assert.equal(resolveStreetlightIdentity({}), null);
});

test('a missing rule-state response leaves an already-authoritative record untouched', () => {
  const device = {
    lantern_id: 'RND TESTING 01',
    classification_authority: 'streetlight_rule_engine_v2',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R12',
    last_seen: fresh(),
  };
  assert.equal(projectStreetlightRuleState(device, { state: null }), device);
  assert.equal(getLanternDisplayState(projectStreetlightRuleState(device, undefined)).state, 'CRITICAL');
});
