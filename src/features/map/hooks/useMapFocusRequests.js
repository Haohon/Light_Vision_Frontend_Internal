import { asArray } from '../../../api/client';
import { getAveragePosition, getLanternPosition } from '../geometry/index.js';
import {
  getGroupName,
  getLanternIdentityKeys,
  isSameLantern,
  normalizeMatchName,
} from '../lanternIdentity';
import { getLanternCountedState, isFaultIssueState } from '../lanternStateInfo';
import { normalizeName } from '../lanternAreas';
import { useEffect, useMemo, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapFocusRequests({
  clearMapFocus,
  focusDevices,
  isMapReady,
  lanterns,
  mapFocus,
  mapRef,
  overview,
  parliaments,
  setIsLanternDetailExpanded,
  setMapTimelineMode,
  setOpenDataSections,
  setParliamentVisualTarget,
  setSelectedAffectedRoad,
  setSelectedAffectedStatus,
  setSelectedFreshness,
  setSelectedGroup,
  setSelectedMapStatuses,
  setSelectedNode,
  setSelectedParliament,
  setSelectedWarning,
}) {
  const handledMapFocusRequestRef = useRef(null);

  const navigationLanternIndex = useMemo(() => {
    const devices = lanterns.length ? lanterns : overview?.points || [];
    const byIdentity = new globalThis.Map();
    const byGroup = new globalThis.Map();
    devices.forEach((device) => {
      getLanternIdentityKeys(device).forEach((key) => {
        const normalizedKey = normalizeMatchName(key);
        if (normalizedKey && !byIdentity.has(normalizedKey)) {
          byIdentity.set(normalizedKey, device);
        }
      });
      const groupKey = normalizeMatchName(getGroupName(device));
      if (!groupKey) return;
      const groupDevices = byGroup.get(groupKey);
      if (groupDevices) groupDevices.push(device);
      else byGroup.set(groupKey, [device]);
    });
    return { byGroup, byIdentity };
  }, [lanterns, overview]);

  const resolvedMapFocus = useMemo(() => {
    if (!mapFocus) return null;

    if (mapFocus.kind === 'blackout_group') {
      const requestedLanterns = asArray(mapFocus.lanternIds)
        .map((identity) => navigationLanternIndex.byIdentity.get(normalizeMatchName(identity)))
        .filter(Boolean);
      const currentGroupMembers =
        navigationLanternIndex.byGroup.get(normalizeMatchName(mapFocus.groupId)) || [];
      const currentGroupFaults = currentGroupMembers.filter((candidate) =>
        isFaultIssueState(getLanternCountedState(candidate)),
      );
      const liveGroupTargets = currentGroupFaults.length ? currentGroupFaults : currentGroupMembers;
      const groupLanterns = [...requestedLanterns, ...liveGroupTargets].filter(
        (candidate, index, collection) =>
          collection.findIndex((other) => isSameLantern(candidate, other)) === index,
      );
      const center = getAveragePosition(groupLanterns);

      return {
        ...mapFocus,
        latitude: center?.[1],
        longitude: center?.[0],
        lanterns: groupLanterns,
        usesLivePosition: Boolean(center),
      };
    }

    const focusIdentity = {
      lantern_id: mapFocus.lanternId || mapFocus.assetId || mapFocus.label,
      node_id: mapFocus.nodeId,
      eui64: mapFocus.eui64,
    };
    const lantern =
      getLanternIdentityKeys(focusIdentity)
        .map((identity) => navigationLanternIndex.byIdentity.get(normalizeMatchName(identity)))
        .find(Boolean) || null;
    const livePosition = getLanternPosition(lantern);

    return {
      ...mapFocus,
      latitude: livePosition?.[1] ?? Number(mapFocus.latitude),
      longitude: livePosition?.[0] ?? Number(mapFocus.longitude),
      lantern,
      usesLivePosition: Boolean(livePosition),
    };
  }, [mapFocus, navigationLanternIndex]);

  useEffect(() => {
    if (!isMapReady || !resolvedMapFocus) return;
    const focusRequestKey =
      mapFocus?.requestedAt ||
      `${mapFocus?.kind || 'location'}:${mapFocus?.issueId || ''}:${mapFocus?.groupId || mapFocus?.lanternId || mapFocus?.assetId || ''}`;
    if (handledMapFocusRequestRef.current === focusRequestKey) return;

    const isBlackoutGroupFocus = resolvedMapFocus.kind === 'blackout_group';
    const hasLanternIdentity = Boolean(
      isBlackoutGroupFocus ||
        mapFocus?.lanternId ||
        mapFocus?.assetId ||
        mapFocus?.eui64 ||
        mapFocus?.nodeId,
    );
    if (hasLanternIdentity && !overview) return;

    if (isBlackoutGroupFocus) {
      const groupLanterns = resolvedMapFocus.lanterns || [];
      if (!groupLanterns.length) return;

      const requestedParliament = normalizeName(
        resolvedMapFocus.parliament ||
          groupLanterns[0]?.parlimen ||
          groupLanterns[0]?.parliament ||
          '',
      );
      const matchingParliament = parliaments.find(
        (parliament) => parliament.key === requestedParliament,
      );

      setMapTimelineMode('live');
      setParliamentVisualTarget(null);
      setSelectedParliament(matchingParliament?.key || null);
      setSelectedGroup(resolvedMapFocus.groupId);
      setSelectedAffectedRoad(resolvedMapFocus.groupId);
      setSelectedAffectedStatus(null);
      setSelectedMapStatuses([]);
      setSelectedFreshness(null);
      setSelectedWarning(null);
      setSelectedNode(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: true }));
      handledMapFocusRequestRef.current = focusRequestKey;
      focusDevices(groupLanterns, 1100);
      // A blackout focus is a navigation command, not a persistent camera
      // lock. Keep the selected group state, then consume the command so live
      // telemetry refreshes cannot repeatedly fit the map bounds.
      clearMapFocus();
      return;
    }

    const latitude = Number(resolvedMapFocus.latitude);
    const longitude = Number(resolvedMapFocus.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

    setMapTimelineMode('live');
    setParliamentVisualTarget(null);
    setSelectedParliament(null);
    setSelectedGroup(null);
    setSelectedAffectedRoad(null);
    setSelectedAffectedStatus(null);
    if (resolvedMapFocus.lantern) {
      setSelectedNode(resolvedMapFocus.lantern);
      setIsLanternDetailExpanded(true);
    }
    handledMapFocusRequestRef.current = focusRequestKey;
    mapRef.current?.flyTo({
      center: [longitude, latitude],
      zoom: 18,
      pitch: 54,
      bearing: -18,
      duration: 1100,
      essential: true,
    });
  }, [
    clearMapFocus,
    focusDevices,
    isMapReady,
    mapFocus,
    overview,
    parliaments,
    resolvedMapFocus,
    mapRef,
    setIsLanternDetailExpanded,
    setMapTimelineMode,
    setOpenDataSections,
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedFreshness,
    setSelectedGroup,
    setSelectedMapStatuses,
    setSelectedNode,
    setSelectedParliament,
    setSelectedWarning,
  ]);

  return {
    resolvedMapFocus,
  };
}
