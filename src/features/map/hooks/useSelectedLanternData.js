import { EMPTY_ARRAY, SELMOS_DRAWER_POLL_MS } from '../mapViewSettings';
import {
  buildCanonicalSelmosTelemetryRow,
  extractSelmosStatusHistoryRows,
} from '../lanternHistoryRows';
import { getDeviceGroupId } from '../lanternIdentity';
import { getHeartbeatActiveProfile, normalizeProfileIndex } from '../lanternProfile';
import { getPopupSummary, resolveActiveProfile } from '../../../api/timeProfiles';
import { getSelmosNodeStatusHistory } from '../../../api/selmos';
import { normalizePopupEui64 } from '../lanternDetailsFormat';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useLanternKafkaHeartbeat from './useLanternKafkaHeartbeat';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useSelectedLanternData({
  mapTimelineMode,
  selectedNode,
  selectedNodeIsSelmos,
  selmosRawTelemetryMapRef,
  setSelectedNodeHistory,
  setSelectedNodeHistoryError,
  setSelectedNodeHistoryLoading,
  setSelectedNodeProfile,
  setSelectedNodeProfileError,
}) {
  const selectedNodeHistoryKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const loadSelectedProfile = async () => {
      if (!selectedNode) {
        setSelectedNodeProfile(null);
        setSelectedNodeProfileError(null);
        return;
      }

      setSelectedNodeProfile(null);
      setSelectedNodeProfileError(null);
      try {
        const eui64 = normalizePopupEui64(selectedNode.eui64);
        const lanternId = selectedNode.lantern_id || selectedNode.lanternId;
        const nodeId = selectedNode.node_id || selectedNode.id;
        const groupId = getDeviceGroupId(selectedNode);
        const popupParams = {
          ...(eui64 ? { eui64 } : {}),
          ...(lanternId ? { lantern_id: lanternId } : {}),
          ...(nodeId ? { node_id: nodeId } : {}),
          ...(groupId ? { group_id: groupId } : {}),
        };
        const popupSummary = await getPopupSummary(popupParams);
        const { activeProfile } = getHeartbeatActiveProfile(selectedNode);
        const resolvedActiveProfile =
          activeProfile ?? normalizeProfileIndex(popupSummary?.active_profile);

        if (resolvedActiveProfile === null) {
          if (!cancelled) setSelectedNodeProfile(popupSummary);
          return;
        }

        try {
          const resolvedSummary = await resolveActiveProfile({
            ...popupParams,
            active_profile: resolvedActiveProfile,
            preferred_scope: groupId ? 'group_id' : 'eui64',
          });

          if (!cancelled) {
            setSelectedNodeProfile({
              ...popupSummary,
              ...resolvedSummary,
              expected_brightness: popupSummary?.expected_brightness,
              expected_on: popupSummary?.expected_on,
              active_stage: popupSummary?.active_stage,
              local_minute: popupSummary?.local_minute,
              updated_at: popupSummary?.updated_at || resolvedSummary?.updated_at,
            });
          }
        } catch (resolveError) {
          if (!cancelled) {
            setSelectedNodeProfile(popupSummary);
            setSelectedNodeProfileError(resolveError.message || 'Unable to resolve active profile');
          }
        }
      } catch (error) {
        if (!cancelled)
          setSelectedNodeProfileError(error.message || 'Unable to load lantern detail profile');
      }
    };

    loadSelectedProfile();
    return () => {
      cancelled = true;
    };
  }, [selectedNode, setSelectedNodeProfile, setSelectedNodeProfileError]);

  // An adopted lantern's timetable reads today's stored heartbeats
  // (loadSelectedHistory below), which the Kafka consumer writes. Each new
  // gateway reading for the open lantern fetches them again, so the drawer's
  // actual-execution line moves in real time (useLanternKafkaHeartbeat).
  const [selectedNodeKafkaTick, setSelectedNodeKafkaTick] = useState(0);
  const selectedNodeKafkaIdentities = useMemo(
    () =>
      selectedNode
        ? [selectedNode.node_id, selectedNode.eui64, selectedNode.lantern_id]
        : EMPTY_ARRAY,
    [selectedNode],
  );
  const onSelectedNodeKafkaHeartbeat = useCallback(() => {
    setSelectedNodeKafkaTick((tick) => tick + 1);
  }, []);
  useLanternKafkaHeartbeat(selectedNodeKafkaIdentities, onSelectedNodeKafkaHeartbeat, {
    enabled: Boolean(selectedNode) && !selectedNodeIsSelmos && mapTimelineMode === 'live',
  });

  useEffect(() => {
    let cancelled = false;
    let refreshTimer = null;
    let requestController = null;

    const loadSelectedHistory = async () => {
      if (!selectedNode) {
        setSelectedNodeHistory([]);
        setSelectedNodeHistoryLoading(false);
        setSelectedNodeHistoryError(null);
        return;
      }

      const nodeId = selectedNode.node_id || selectedNode.id;

      if (selectedNodeIsSelmos) {
        // Each poll makes the API call the SELMOS vendor and broadcast the
        // result to every connected client, so a drawer left open in a hidden
        // tab only keeps the timer alive and fetches again once visible.
        if (refreshTimer && document.hidden) {
          refreshTimer = window.setTimeout(loadSelectedHistory, SELMOS_DRAWER_POLL_MS);
          return;
        }
        requestController = new AbortController();
        setSelectedNodeHistoryLoading(true);
        setSelectedNodeHistoryError(null);
        try {
          const telemetry = nodeId
            ? await getSelmosNodeStatusHistory(nodeId, { signal: requestController.signal })
            : selectedNode;
          if (!cancelled) {
            // The backend's own internal degradation (a lighter live endpoint,
            // missing most of the 22 fields) still resolves this call
            // successfully -- it never reaches the catch block below. Prefer
            // the richer background-synced record when that's all we got, so
            // the drawer doesn't show a wall of nulls with a "fallback"
            // warning when a complete recent reading already exists.
            const backgroundSynced = nodeId
              ? selmosRawTelemetryMapRef.current[String(nodeId).trim().toUpperCase()]
              : null;
            const preferBackgroundSynced =
              backgroundSynced &&
              String(telemetry?.telemetry_source || '').trim() === 'live_status_fallback';
            const selectedTelemetrySource = preferBackgroundSynced
              ? backgroundSynced
              : telemetry || selectedNode;
            const statusHistoryRows = extractSelmosStatusHistoryRows(selectedTelemetrySource);
            setSelectedNodeHistory(
              statusHistoryRows.length
                ? statusHistoryRows
                : [buildCanonicalSelmosTelemetryRow(selectedTelemetrySource)],
            );
          }
        } catch (error) {
          if (!cancelled) {
            const backgroundSynced = nodeId
              ? selmosRawTelemetryMapRef.current[String(nodeId).trim().toUpperCase()]
              : null;
            setSelectedNodeHistory((prev) =>
              prev.length
                ? prev
                : [buildCanonicalSelmosTelemetryRow(backgroundSynced || selectedNode)],
            );
            setSelectedNodeHistoryError(error?.message || 'Live SELMOS telemetry is unavailable.');
          }
        } finally {
          if (!cancelled) {
            setSelectedNodeHistoryLoading(false);
            refreshTimer = window.setTimeout(loadSelectedHistory, SELMOS_DRAWER_POLL_MS);
          }
        }
        return;
      }

      // A native lantern's card reads its own heartbeats from the per-lantern
      // history and Kafka queries. This used to call /devices/heatmap-replay:
      // a city-wide 24 h scan that ignores the lantern (the card kept junk
      // rows from it), 2-4 minutes per call and re-sent on every Kafka
      // heartbeat. On 16 Oct about 30 of them filled the database pool and
      // sign-in timed out.
      setSelectedNodeHistory([]);
      setSelectedNodeHistoryLoading(false);
      setSelectedNodeHistoryError(null);
    };

    const historyNodeKey = selectedNode
      ? `${selectedNodeIsSelmos ? 'selmos' : 'native'}:${String(
          selectedNode.node_id ||
            selectedNode.eui64 ||
            selectedNode.lantern_id ||
            selectedNode.id ||
            '',
        )
          .trim()
          .toUpperCase()}`
      : '';
    if (selectedNodeHistoryKeyRef.current !== historyNodeKey) {
      selectedNodeHistoryKeyRef.current = historyNodeKey;
      const selectedNodeId = selectedNode?.node_id || selectedNode?.id;
      // Seed from the background-synced bulk map first so the drawer opens
      // with real telemetry immediately, instead of the sparse selectedNode
      // summary, while the live per-node fetch below refines it further.
      const backgroundSynced =
        selectedNodeIsSelmos && selectedNodeId
          ? selmosRawTelemetryMapRef.current[String(selectedNodeId).trim().toUpperCase()]
          : null;
      setSelectedNodeHistory(
        selectedNodeIsSelmos && selectedNode
          ? [buildCanonicalSelmosTelemetryRow(backgroundSynced || selectedNode)]
          : [],
      );
    }
    loadSelectedHistory();
    return () => {
      cancelled = true;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      requestController?.abort();
    };
  }, [
    selectedNode,
    selectedNodeIsSelmos,
    selectedNodeKafkaTick,
    selmosRawTelemetryMapRef,
    setSelectedNodeHistory,
    setSelectedNodeHistoryError,
    setSelectedNodeHistoryLoading,
  ]);

  return {};
}
