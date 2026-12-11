import {
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
  getHeartbeatTimeMs,
} from '../../utils/lanternStatus.js';
import { getControlPathFaultRule } from '../../utils/controlPathEvidence.js';
import {
  getAuthoritativeOverviewState,
  getStreetlightRulePresentation,
} from '../../utils/streetlightRulePresentation.js';

/*
 * What a selected lantern's newest gateway (Kafka) reading adds to its map
 * record: the reading's registers, and a fault the map does not show yet.
 * Kept apart from useSelectedLanternState so it can be tested.
 *
 * The API has already resolved the record's status from the engine's state,
 * its exceptions included: R10 is a warning, not a status, and an R12 latched
 * at the scheduled switch-off is OFF. Restating that status from the raw rule
 * would replace the API's verdict on every click -- on 30 Oct, 7C5A (R10)
 * and 8F52 (R12 at 07:00) would move to Individual supply loss when
 * selected. So the engine's rule is written only onto a record without the
 * API's verdict, and a warning only ever as the warning.
 *
 * Returns null while the reading is still loading, `{ node, patch: null }`
 * when there is nothing to add.
 */
export const buildSelectedLanternOverlay = ({
  selectedNode,
  selectedNodeWithRuleState,
  heartbeatRows,
  heartbeatLoaded = false,
  now = Date.now(),
}) => {
  if (!selectedNode) return null;
  const heartbeat = (Array.isArray(heartbeatRows) ? heartbeatRows : []).find(
    (row) => row?.source === 'CANONICAL_HEARTBEAT_V1',
  );
  const controlRuleId = heartbeat ? getControlPathFaultRule(heartbeat) : null;
  const rulePresentation = getStreetlightRulePresentation(
    selectedNodeWithRuleState || selectedNode,
  );
  const heartbeatAt = heartbeat
    ? getHeartbeatTimeMs({ last_seen: heartbeat.received_at || heartbeat.timestamp })
    : NaN;
  const evidenceIsFresh =
    Number.isFinite(heartbeatAt) &&
    heartbeatAt <= now &&
    now - heartbeatAt < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
  const carriesOpenFault =
    ['CARRIED_OVER', 'UNVERIFIED'].includes(
      String(
        selectedNodeWithRuleState?.fault_freshness || selectedNode?.fault_freshness || '',
      ).toUpperCase(),
    ) && Boolean(selectedNodeWithRuleState?.fault_since || selectedNode?.fault_since);
  const canUseControlEvidence =
    Boolean(controlRuleId) &&
    !rulePresentation.isActive &&
    !rulePresentation.isCandidate &&
    (!rulePresentation.ruleId || rulePresentation.isNormal) &&
    (evidenceIsFresh || carriesOpenFault);
  const ruleId = rulePresentation.isActive
    ? rulePresentation.activeRuleId || rulePresentation.ruleId
    : canUseControlEvidence
      ? controlRuleId
      : null;
  if (!ruleId) {
    return heartbeatLoaded ? { node: selectedNode, patch: null } : null;
  }

  const retainFaultWithoutLiveRegisters = rulePresentation.isActive || carriesOpenFault;
  const apiResolvedEngineRule =
    rulePresentation.isActive && Boolean(getAuthoritativeOverviewState(selectedNode));
  const telemetryPatch = heartbeat
    ? Object.fromEntries(
        [
          ['last_seen', heartbeat.received_at || heartbeat.timestamp],
          ['time_stamp', heartbeat.received_at || heartbeat.timestamp],
          ['pwr', heartbeat.power_w],
          ['irms', heartbeat.irms],
          ['ac_status', heartbeat.ac_status],
          ['vsensor', heartbeat.vsensor],
          ['zcd', heartbeat.zcd],
          ['on_ctrl', heartbeat.on_ctrl],
          ['off_ctrl', heartbeat.off_ctrl],
          ['dim_ctrl', heartbeat.dim_ctrl],
          ['lamp_ctrl', heartbeat.lamp_ctrl],
        ].filter(([, value]) => value !== null && value !== undefined),
      )
    : {};
  const faultPatch =
    !retainFaultWithoutLiveRegisters || apiResolvedEngineRule
      ? {}
      : rulePresentation.isWarning
        ? { warning_rule_id: ruleId }
        : {
            status: String(
              rulePresentation.isActive ? rulePresentation.state || 'NODE_FAULT' : 'NODE_FAULT',
            ).toLowerCase(),
            active_rule_id: ruleId,
            rule_id: ruleId,
            lifecycle_status: 'ACTIVE',
            classification_freshness: evidenceIsFresh ? 'FRESH' : 'STALE',
            health_status: rulePresentation.isActive
              ? rulePresentation.state || 'NODE_FAULT'
              : 'NODE_FAULT',
          };
  return {
    node: selectedNode,
    readingAt: Number.isFinite(heartbeatAt) ? heartbeatAt : getHeartbeatTimeMs(selectedNode),
    patch: {
      ...telemetryPatch,
      ...faultPatch,
      __mapLastKnownState: undefined,
    },
  };
};
