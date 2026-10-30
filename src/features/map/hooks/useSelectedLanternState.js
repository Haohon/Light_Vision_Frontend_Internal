import {
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
  getHeartbeatTimeMs,
} from '../../../utils/lanternStatus';
import { getControlPathFaultRule } from '../../../utils/controlPathEvidence';
import { getLanternHeartbeatHistory } from '../../../api/analytics';
import { getLanternIdentityKeys, isSelmosDevice } from '../lanternIdentity';
import { getStreetlightHealthState } from '../../../api/streetlightHealth';
import { getStreetlightRulePresentation } from '../../../utils/streetlightRulePresentation';
import { normalizeIdentifier } from '../recordFields';
import { projectStreetlightRuleState, resolveStreetlightIdentity } from '../streetlightRuleState';
import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useSelectedLanternState({
  mapTimelineMode,
  selectedNode,
  setControlPathOverlays,
}) {
  const selectedNodeIsSelmos = isSelmosDevice(selectedNode);
  const selectedNodeIdentity = normalizeIdentifier(resolveStreetlightIdentity(selectedNode));
  const selectedRuleStateQuery = useQuery({
    queryKey: ['streetlight-health-state', selectedNodeIdentity],
    queryFn: ({ signal }) => getStreetlightHealthState(selectedNodeIdentity, { signal }),
    enabled:
      mapTimelineMode === 'live' &&
      Boolean(selectedNodeIdentity) &&
      Boolean(
        selectedNodeIsSelmos ||
          selectedNode?.classification_authority === 'streetlight_rule_engine_v2',
      ),
    staleTime: 15_000,
    retry: false,
    refetchInterval: 30_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  const selectedNodeWithRuleState = useMemo(
    () => projectStreetlightRuleState(selectedNode, selectedRuleStateQuery.data),
    [selectedNode, selectedRuleStateQuery.data],
  );
  // The drawer reads the same query key. Sharing it here lets the selected
  // lantern's Kafka evidence reach the map/sidebar classifier without a
  // second history request or a separate interpretation of the rule.
  const selectedKafkaHeartbeatIdentities = useMemo(() => {
    const candidates = [selectedNode?.node_id, selectedNode?.eui64, selectedNode?.lantern_id]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);
    return [...new Set(candidates.map((value) => value.toUpperCase()))].join(',');
  }, [selectedNode]);
  const selectedKafkaHeartbeatQuery = useQuery({
    queryKey: ['lantern-kafka-heartbeat', selectedKafkaHeartbeatIdentities],
    queryFn: ({ signal }) =>
      getLanternHeartbeatHistory({
        identities: selectedKafkaHeartbeatIdentities,
        days: 90,
        limit: 1,
        source: 'CANONICAL_HEARTBEAT_V1',
        signal,
      }),
    enabled: mapTimelineMode === 'live' && Boolean(selectedKafkaHeartbeatIdentities),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const selectedControlPathOverlay = useMemo(() => {
    if (!selectedNode || mapTimelineMode !== 'live') return null;
    const heartbeat = (
      Array.isArray(selectedKafkaHeartbeatQuery.data?.rows)
        ? selectedKafkaHeartbeatQuery.data.rows
        : []
    ).find((row) => row?.source === 'CANONICAL_HEARTBEAT_V1');
    const controlRuleId = heartbeat ? getControlPathFaultRule(heartbeat) : null;
    const rulePresentation = getStreetlightRulePresentation(
      selectedNodeWithRuleState || selectedNode,
    );
    const heartbeatAt = heartbeat
      ? getHeartbeatTimeMs({ last_seen: heartbeat.received_at || heartbeat.timestamp })
      : NaN;
    const evidenceIsFresh =
      Number.isFinite(heartbeatAt) &&
      heartbeatAt <= Date.now() &&
      Date.now() - heartbeatAt < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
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
      return selectedKafkaHeartbeatQuery.isSuccess ? { node: selectedNode, patch: null } : null;
    }

    const retainFaultWithoutLiveRegisters = rulePresentation.isActive || carriesOpenFault;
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
    const faultPatch = retainFaultWithoutLiveRegisters
      ? {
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
        }
      : {};
    return {
      node: selectedNode,
      readingAt: Number.isFinite(heartbeatAt) ? heartbeatAt : getHeartbeatTimeMs(selectedNode),
      patch: {
        ...telemetryPatch,
        ...faultPatch,
        __mapLastKnownState: undefined,
      },
    };
    // dataUpdatedAt re-runs this on a refetch that returned the same reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mapTimelineMode,
    selectedKafkaHeartbeatQuery.data,
    selectedKafkaHeartbeatQuery.dataUpdatedAt,
    selectedKafkaHeartbeatQuery.isSuccess,
    selectedNode,
    selectedNodeWithRuleState,
  ]);
  useEffect(() => {
    if (!selectedControlPathOverlay?.node) return;
    const overlayKey = getLanternIdentityKeys(selectedControlPathOverlay.node)
      .map((identity) => identity.toUpperCase())
      .find(Boolean);
    if (!overlayKey) return;
    setControlPathOverlays((current) => {
      const existing = current.get(overlayKey);
      if (selectedControlPathOverlay.patch) {
        const signature = JSON.stringify({
          patch: selectedControlPathOverlay.patch,
          readingAt: selectedControlPathOverlay.readingAt,
        });
        if (existing?.signature === signature) return current;
        const next = new globalThis.Map(current);
        next.delete(overlayKey);
        next.set(overlayKey, { ...selectedControlPathOverlay, signature });
        if (next.size > 200) next.delete(next.keys().next().value);
        return next;
      }
      if (!existing) return current;
      const next = new globalThis.Map(current);
      next.delete(overlayKey);
      return next;
    });
  }, [selectedControlPathOverlay, setControlPathOverlays]);

  return {
    selectedNodeIsSelmos,
    selectedNodeWithRuleState,
  };
}
