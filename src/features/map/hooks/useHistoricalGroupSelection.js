import { useCallback, useEffect, useRef } from 'react';
import { groupMemberPositions, robustGroupBounds } from '../historicalGroupFocus';

const recordPosition = (record) => {
  const lng = Number(record?.lng ?? record?.lon);
  const lat = Number(record?.lat);
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
};

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useHistoricalGroupSelection({
  fitToSelectedParliament,
  focusHistoricalGroup,
  historicalAreaRecords,
  historicalGroupHierarchy,
  isHistoricalMode,
  selectedHistoricalGroup,
  selectedParliament,
  setIsLanternDetailExpanded,
  setSelectedHistoricalGroup,
  setSelectedHistoricalLantern,
}) {
  const pendingHistoricalGroupCameraRef = useRef(null);

  // Leaving an area, or the mode, drops the group drill-down with it. Stepping
  // the hour deliberately does not: reviewing one group across the night is
  // the reason the drill-down exists.
  useEffect(() => {
    setSelectedHistoricalGroup(null);
  }, [isHistoricalMode, selectedParliament, setSelectedHistoricalGroup]);

  const selectHistoricalGroup = useCallback(
    (groupId) => {
      setSelectedHistoricalLantern(null);
      setIsLanternDetailExpanded(false);

      if (!groupId) {
        setSelectedHistoricalGroup(null);
        // Back out to the whole area. This deliberately does not reuse
        // focusHistoricalGroup: that camera is clamped to lantern-inspection
        // zoom, which on an area's bounds would zoom *in* on its centre instead
        // of pulling back out.
        fitToSelectedParliament(850);
        return;
      }

      const group = historicalGroupHierarchy.groups.find((entry) => entry.groupId === groupId);
      // Frame EVERY lantern of the group, not only its faults, and never at
      // the empty middle of a long road (user, 10 Nov; historicalGroupFocus).
      const memberBounds = robustGroupBounds(
        groupMemberPositions(historicalAreaRecords, groupId, recordPosition),
      );
      // Paint first, then fly -- the same ordering the parliament path uses.
      // Committing this group's pole geometry and animating a five-zoom-level
      // climb are both main-thread work, and overlapping them drops frames for
      // the whole flight, which is what made the drill-down feel like it
      // stuttered. The commit is deliberately NOT wrapped in startTransition:
      // deferring it is what would push the geometry work into the animation.
      // The effect below hands the camera the flight once the tree has settled.
      pendingHistoricalGroupCameraRef.current = memberBounds || group?.bounds || null;
      setSelectedHistoricalGroup(groupId);
    },
    [
      fitToSelectedParliament,
      historicalAreaRecords,
      historicalGroupHierarchy,
      setIsLanternDetailExpanded,
      setSelectedHistoricalGroup,
      setSelectedHistoricalLantern,
    ],
  );

  // Runs after the commit above, so the group's lanterns are already in the
  // map sources when the camera starts moving. One frame of latency buys a
  // clean animation.
  useEffect(() => {
    const bounds = pendingHistoricalGroupCameraRef.current;
    if (!bounds || !selectedHistoricalGroup) return undefined;
    pendingHistoricalGroupCameraRef.current = null;
    const frame = window.requestAnimationFrame(() => focusHistoricalGroup(bounds));
    return () => window.cancelAnimationFrame(frame);
  }, [focusHistoricalGroup, selectedHistoricalGroup]);

  return {
    selectHistoricalGroup,
  };
}
