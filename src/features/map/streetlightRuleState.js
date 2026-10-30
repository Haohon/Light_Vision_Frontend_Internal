import { STREETLIGHT_RULES } from '../../utils/streetlightRulePresentation.js';

/**
 * Projection of a `/streetlight-health/:id?state_only=true` response onto the
 * same record shape the Live Map overview returns for a lantern.
 *
 * The endpoint exposes two different things and they routinely disagree:
 *
 *   - `state.status` / `state.active_rule_id` — the LATCHED lifecycle. It stays
 *     ACTIVE for as long as the engine holds a previous decision, including
 *     when it can no longer confirm it (stale heartbeat, parse error) -- a
 *     stale or unparseable reading says nothing about the lantern, so the
 *     rule engine deliberately does not clear a real fault just because
 *     telemetry paused.
 *   - `state.latest_decision` — the newest evaluation, which carries the
 *     quality verdict for the telemetry the decision was made from.
 *
 * SELMOS re-polls the same node repeatedly, and a later poll
 * landing on the SAME still-recent reading can independently mark
 * `latest_decision.quality` as not-VALID (a duplicate/parse quirk) without
 * the reading itself being old at all -- gating the drawer's fault display on
 * that momentary quality flag turned an ordinary re-poll into the drawer
 * downgrading a genuinely still-current fault to OFF/UNKNOWN about a minute
 * after opening, with nothing having actually changed.
 *
 * The fix is to stop using `latest_decision.quality` as a staleness proxy.
 *
 * Silence no longer clears the latch either. The lantern's state changes when
 * a new valid heartbeat is classified, and at no other time: a lantern that
 * has gone quiet keeps the fault it last held and is reported as stale
 * (`classification_freshness`), not rewritten to offline/unknown. This
 * mirrors applyFreshRuleStateOverlay in the API, which retains the same latch
 * for the same reason, so the drawer and the map cannot disagree about
 * whether a silent lantern is still faulted.
 */

// Matches LIGHT_VISION_OFFLINE_THRESHOLD_MS (src/utils/lanternStatus.js) and
// the backend's OFFLINE_THRESHOLD_MS -- one hour, kept in sync deliberately.
// It marks the decision as stale; it does not discard it.
const RULE_STATE_OFFLINE_THRESHOLD_MS = 60 * 60 * 1000;

// Identity order used by the overview builder: first row that resolves wins.
// A node can own more than one streetlight_health_state row, so preferring
// node_id here resolves a different — often stale — row than the one the map
// was classified from.
export const resolveStreetlightIdentity = (device = {}) =>
  device?.lantern_id ||
  device?.eui64 ||
  device?.node_id ||
  device?.identity_key ||
  device?.id ||
  null;

export const projectStreetlightRuleState = (device, stateResponse) => {
  if (!device) return device;

  const state = stateResponse?.state;
  const decision = state?.latest_decision;

  if (!state || !decision) {
    const alreadyAuthoritative =
      String(device.classification_authority || '').toLowerCase() === 'streetlight_rule_engine_v2';
    if (alreadyAuthoritative) return device;
    const pendingPower = device.pwr ?? device.power ?? device.active_power ?? null;
    return {
      ...device,
      classification_authority: 'streetlight_rule_engine_v2',
      lifecycle_status: 'UNKNOWN',
      effective_command: device.effective_command || null,
      classification_evidence: {
        power_w: pendingPower,
        effective_command: device.effective_command || null,
      },
    };
  }

  const activeRuleId = state.active_rule_id || null;
  // The freshest decision only carries `active_rule` details when IT matched
  // that same rule; a later poll that landed on stale/unusable telemetry
  // still leaves the latch ACTIVE but its own decision has no rule details to
  // offer. Fall back to the static rule catalog by id so the drawer keeps
  // showing the fault's real label/category instead of blanking them out.
  const activeRuleCatalog = activeRuleId ? STREETLIGHT_RULES[activeRuleId] : null;
  const activeRule = decision.active_rule || null;
  const lastSourceMs = Date.parse(state.last_source_timestamp || '');
  const isRecentEnough =
    Number.isFinite(lastSourceMs) && Date.now() - lastSourceMs <= RULE_STATE_OFFLINE_THRESHOLD_MS;
  const isActiveFault = state.status === 'ACTIVE' && Boolean(activeRuleId);
  // A decision the engine could not classify -- no new heartbeat, or one it
  // could not parse -- is not a state change. The latch above is retained and
  // the record is marked stale instead, so a lantern that is merely silent
  // does not fall through to UNKNOWN and lose the fault it is carrying.
  const hasUnverifiedEvidence =
    !isRecentEnough ||
    decision.quality?.classifiable !== true ||
    String(decision.quality?.status || '').toUpperCase() !== 'VALID';
  const isUnclassified =
    !isActiveFault &&
    !hasUnverifiedEvidence &&
    decision.status === 'HELD' &&
    !decision.primary_rule_id;
  const lifecycleStatus = isActiveFault
    ? 'ACTIVE'
    : state.status === 'CANDIDATE'
      ? 'NORMAL'
      : isUnclassified
        ? 'UNKNOWN'
        : state.status || decision.lifecycle_status || null;
  const normalRuleId = ['R01', 'R02', 'R03'].includes(decision.primary_rule_id)
    ? decision.primary_rule_id
    : null;

  return {
    ...device,
    rule_id: activeRuleId || (lifecycleStatus === 'NORMAL' ? normalRuleId : null),
    primary_rule_id: decision.primary_rule_id || null,
    active_rule_id: activeRuleId,
    candidate_rule_id: state.candidate_rule_id || null,
    lifecycle_status: lifecycleStatus,
    // FRESH when the newest decision was made from a heartbeat the engine
    // classified; STALE when the decision above is retained evidence. The
    // state itself is unchanged either way -- this is only how current it is.
    classification_freshness: hasUnverifiedEvidence ? 'STALE' : 'FRESH',
    rule_version: state.rule_version || decision.engine_version || null,
    config_version: state.config_version || decision.config_version || null,
    rule_category:
      (isActiveFault ? activeRule?.category || activeRuleCatalog?.category : null) ||
      decision.rule_category ||
      null,
    health_status: isActiveFault
      ? activeRule?.health || decision.health_status || activeRuleCatalog?.state || null
      : isUnclassified
        ? 'UNKNOWN'
        : 'NORMAL',
    fault_code: isActiveFault
      ? activeRule?.label || decision.fault_code || activeRuleCatalog?.label || null
      : null,
    fault_domain: isActiveFault ? activeRule?.domain || decision.fault_domain || null : null,
    severity: isActiveFault ? activeRule?.severity || decision.severity || null : 'normal',
    priority: isActiveFault
      ? (activeRule?.priority ?? decision.priority ?? activeRuleCatalog?.priority ?? null)
      : null,
    lantern_faulty: isActiveFault && ['R08', 'R09'].includes(activeRuleId),
    // The backend already tracks and returns this; it was just never
    // forwarded, so a fault open for 3 days rendered identically to one that
    // started 2 minutes ago. Only meaningful while the fault is genuinely
    // active -- a resolved/stale record shouldn't carry a leftover date.
    fault_active_since: isActiveFault ? state.first_active_at || null : null,
    effective_command: decision.effective_command || null,
    classification_evidence: decision.evidence || null,
    secondary_faults: decision.secondary_faults || [],
    classification_authority: 'streetlight_rule_engine_v2',
  };
};
