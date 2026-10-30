import { getLanternHeartbeatHistory } from '../../../api/analytics';
import { getLanternIdentityKeys, isSelmosDevice } from '../lanternIdentity';
import { getStreetlightHealthState } from '../../../api/streetlightHealth';
import { normalizeIdentifier } from '../recordFields';
import { buildSelectedLanternOverlay } from '../selectedLanternOverlay';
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
    return buildSelectedLanternOverlay({
      selectedNode,
      selectedNodeWithRuleState,
      heartbeatRows: selectedKafkaHeartbeatQuery.data?.rows,
      heartbeatLoaded: selectedKafkaHeartbeatQuery.isSuccess,
    });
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
