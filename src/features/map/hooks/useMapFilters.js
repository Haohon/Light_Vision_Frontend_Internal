import { OFF_REASON_FAULT, getLanternOffReason } from '../offReasons';
import {
  SITE_ISSUE_STATE,
  isIssueStatusSelection,
  toLiveMapStatusBucket,
  toOperationalStatus,
} from '../mapConstants';
import {
  STATE_FILTER,
  isControlFilter,
  isDeviceFilter,
  isMarkerFilter,
  isSiteFilter,
  FILTER_AXIS,
  filterAxisOf,
  isStackedFilter,
  isStateFilterToken,
  matchesEveryFilterAxis,
  matchesStateFilter,
} from '../stateDimensions';
import {
  getCachedLanternIssueState,
  getLanternOperatingState,
  getLanternStateInfo,
  getMapDisplayStateInfo,
  isFaultIssueState,
  toVisibleMapLanternState,
} from '../lanternStateInfo';
import { getLanternIssueState, isFreshTelemetry } from '../../../utils/lanternStatus';
import { getLanternLiveStatusSignature, isDeviceInGroup, isSameLantern } from '../lanternIdentity';
import { getStreetlightRuleWarning } from '../../../utils/streetlightRulePresentation';
import { useCallback, useEffect, useMemo } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapFilters({
  controlClock,
  mapVisibleLanterns,
  selectedFreshness,
  selectedGroup,
  selectedMapStatuses,
  selectedNode,
  selectedOffReason,
  selectedWarning,
  setSelectedNode,
  usesHistoricalSnapshot,
  visualSelectedParliament,
}) {
  // Classifying a lantern is not free and the whole visible set is classified
  // on every heartbeat commit, so both projections are produced in a single
  // pass and cached per device. `raw` is the backend state; `visible` applies
  // the non-admin presentation override.
  const mapLanternStates = useMemo(() => {
    const visible = new WeakMap();
    const raw = new WeakMap();
    const issue = new WeakMap();
    const operating = new WeakMap();
    mapVisibleLanterns.forEach((device) => {
      const rawState = getLanternStateInfo(device).state;
      raw.set(device, rawState);
      visible.set(device, toVisibleMapLanternState(rawState));
      issue.set(device, getCachedLanternIssueState(device));
      operating.set(device, getLanternOperatingState(device));
    });
    return { visible, raw, issue, operating };
    // controlClock's tick re-runs the time-dependent operating states.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlClock, mapVisibleLanterns]);

  const getVisibleMapLanternState = useCallback(
    (device) =>
      mapLanternStates.visible.get(device) ||
      toVisibleMapLanternState(getLanternStateInfo(device).state),
    [mapLanternStates],
  );

  const getMapLanternIssueState = useCallback(
    (device) => mapLanternStates.issue.get(device) || getLanternIssueState(device),
    [mapLanternStates],
  );

  // ON or OFF, a faulty lantern by whether it is lit (getLanternOperatingState).
  const getMapLanternOperatingState = useCallback(
    (device) => mapLanternStates.operating.get(device) || getLanternOperatingState(device),
    [mapLanternStates],
  );

  /*
   * What the position index stores, and deliberately NOT the display state.
   *
   * `toOperationalStatus` promises that its FAULT comes from
   * FAULT_ISSUE_STATES -- "the same set `issues` is counted from -- so a red
   * lantern on the map and the ISSUES figure beside it can never disagree".
   * The display state cannot honour that promise: a stale fault is OFF
   * operationally and keeps its fault only on the ISSUE axis, which is the
   * documented contract (see `a stale fault is OFF operationally but keeps its
   * last issue state`). Feeding the display state in meant that during the
   * whole daytime window -- when every lantern is stale by definition -- the
   * index could not record a single FAULT.
   *
   * The visible consequence is the first thing an operator sees: the index is
   * what paints a parliament the instant it is clicked, so every area came up
   * uniformly OFF and its faults only appeared once the scoped snapshot
   * landed. Measured on Bukit Bintang at 11:00, all 6,690 poles resolved to
   * OFF on the display axis while the issue axis held 150 LANTERN_FAULT and 3
   * SUPPLY_FAULT.
   *
   * The issue state answers "is this lantern faulted"; the visible state
   * answers "is it lit". A hint needs the first, and falls back to the second
   * for everything that is not a fault.
   */
  //
  // `state` is the operating state: the index paints an area's first layer,
  // which shows ON or OFF only (user rule 2026-10-13).
  const getPositionIndexAxes = useCallback(
    (device) => {
      const state = getMapLanternOperatingState(device);
      const issueState = getMapLanternIssueState(device);
      return { state, issueState: isFaultIssueState(issueState) ? issueState : state };
    },
    [getMapLanternIssueState, getMapLanternOperatingState],
  );

  // The single rule for "does this lantern belong to the active filter": the
  // map layers run it, so a filter pressed in a panel narrows the map to
  // exactly the lanterns that row counts.
  //
  // ON and OFF run on the operating state the area's first layer paints, a
  // faulty lantern by whether it is lit (user rule 2026-10-13), so a stale or
  // faulty lantern drawn OFF is matched by the OFF filter like any other unlit
  // one. Fault and its rows run on the issue axis.
  //
  // The right panel's rows (stateDimensions.js) carry their own tokens, and
  // the panel counts its rows with the same matchesStateFilter, so a row's
  // number is the set of lanterns it leaves on the map.
  //
  // With a group picked in the left list the panel counts only its lanterns,
  // so a row picked then matches only them too (user, 3 Nov: Late power ON 18
  // on SP_KLS lit up every late lantern in Seputeh).
  /*
   * Stacked rows inside a live area (user, 18 Nov 2026: "when I press OFF it
   * shows OFF, then Lantern fault: it shows the OFF lanterns that have a
   * lantern fault together with the other OFF"): the Operating state row
   * filters the map, and the second row only marks the lanterns of that set
   * that match it (isHighlightedLantern, 'highlight' below). The city view
   * holds fault points only, so there the two rows still narrow together.
   */
  const marksStackedRow = Boolean(
    !usesHistoricalSnapshot && visualSelectedParliament && isStackedFilter(selectedMapStatuses),
  );
  const filterTokens = useMemo(
    () =>
      marksStackedRow
        ? selectedMapStatuses.filter((token) => filterAxisOf(token) === FILTER_AXIS.OPERATING)
        : selectedMapStatuses,
    [marksStackedRow, selectedMapStatuses],
  );
  const matchesSelectedMapStatuses = useCallback(
    (device) => {
      if (!filterTokens.length) return true;
      if (selectedGroup && !isDeviceInGroup(device, selectedGroup)) return false;
      if (filterTokens.every(isStateFilterToken)) {
        // A Control Profile row is judged at its clock, so the map changes at
        // the timetable's switching times with the row's count.
        // Stacked rows in the city view (OFF + Lantern fault) must all hold.
        return matchesEveryFilterAxis(filterTokens, (token) =>
          matchesStateFilter(
            device,
            token,
            isControlFilter(token) ? Math.max(Date.now(), controlClock) : undefined,
          ),
        );
      }
      const state = isIssueStatusSelection(filterTokens)
        ? getMapLanternIssueState(device)
        : getMapLanternOperatingState(device);
      // The sidebar offers one Site issue tile for the four infrastructure
      // states, so match on the bucket rather than the raw state.
      return filterTokens.includes(toLiveMapStatusBucket(state));
    },
    [
      controlClock,
      filterTokens,
      getMapLanternIssueState,
      getMapLanternOperatingState,
      selectedGroup,
    ],
  );

  const matchesSelectedFreshness = useCallback(
    (device) => {
      if (!selectedFreshness) return true;
      // The Fresh telemetry tile's own set: reported in the last 60 minutes
      // (user, 17 Nov 2026). Never reported belongs with not fresh.
      const isFresh = isFreshTelemetry(device);
      return selectedFreshness === 'FRESH' ? isFresh : !isFresh;
    },
    [selectedFreshness],
  );

  // Exactly the test the Under-voltage row counts with (see the stats loops:
  // `getStreetlightRuleWarning(lantern)?.ruleId === 'R10'`). One predicate, so
  // the number on the row and the lanterns the map leaves standing can never
  // be two different populations.
  const matchesSelectedWarning = useCallback(
    (device) => {
      if (!selectedWarning) return true;
      return getStreetlightRuleWarning(device)?.ruleId === selectedWarning;
    },
    [selectedWarning],
  );

  // The same getLanternOffReason the group counts use, for the same reason as
  // the warning filter above: the row's number and the map are one set.
  const activeOffReason =
    selectedMapStatuses.length === 1 && selectedMapStatuses[0] === 'OFF' ? selectedOffReason : null;
  const matchesSelectedOffReason = useCallback(
    (device) => !activeOffReason || getLanternOffReason(device) === activeOffReason,
    [activeOffReason],
  );

  /*
   * How a live area draws its lanterns (user rule 2026-10-13: operating state
   * apart from health). Its first layer shows every lantern ON or OFF only --
   * a faulty one by whether it is lit -- with no red and no fault sprites.
   * Fault markers come in only with a fault filter: Fault, one of its rows,
   * or OFF's "Off with a fault". The city view and Historical keep drawing
   * faults as they always have (presentation undefined).
   */
  // Late power ON is not a fault: its lanterns are lit or not like any other,
  // and a device fault some of them also have would put red markers on a view
  // about the supply's timing. Its row isolates them without markers.
  const isFaultMarkerFilter = (token) =>
    isMarkerFilter(token) && token !== STATE_FILTER.SITE_LATE_POWER_ON;
  const showsFaultMarkers =
    isIssueStatusSelection(selectedMapStatuses) ||
    selectedMapStatuses.some(isFaultMarkerFilter) ||
    activeOffReason === OFF_REASON_FAULT;
  const showsSiteIssueMarkers =
    selectedMapStatuses.includes(SITE_ISSUE_STATE) ||
    selectedMapStatuses.some(
      (token) => isSiteFilter(token) && token !== STATE_FILTER.SITE_LATE_POWER_ON,
    ) ||
    activeOffReason === OFF_REASON_FAULT;
  /*
   * Lantern fault and Node fault highlight rather than filter (user rule
   * 2026-10-13): inside a live area every lantern stays on the map, drawn ON
   * or OFF as on the first layer, and only the lanterns of the row picked get
   * their fault marker.
   */
  // The Site issue rows do the same, except Group power loss / Blackout,
  // which still shows only its lanterns (user, 2026-10-16).
  const highlightsDeviceFaults = Boolean(
    !usesHistoricalSnapshot &&
      visualSelectedParliament &&
      selectedMapStatuses.length &&
      selectedMapStatuses.every(
        (token) =>
          isDeviceFilter(token) ||
          (isSiteFilter(token) && token !== STATE_FILTER.SITE_GROUP_POWER_LOSS),
      ),
  );
  // Only the picked group's lanterns are highlighted; the rest of the area
  // stays on the map as its first layer.
  const isHighlightedLantern = useCallback(
    (device) =>
      (!selectedGroup || isDeviceInGroup(device, selectedGroup)) &&
      matchesEveryFilterAxis(selectedMapStatuses, (token) => matchesStateFilter(device, token)),
    [selectedGroup, selectedMapStatuses],
  );
  // Group power loss / Blackout filters the map to its lanterns, but draws
  // them as the other rows do: operating colour with a red ring, not red
  // (user, 2026-10-16).
  const ringsSiteIssues = Boolean(
    !usesHistoricalSnapshot &&
      visualSelectedParliament &&
      selectedMapStatuses.length &&
      selectedMapStatuses.every(isSiteFilter),
  );
  // A Site issue row's lanterns carry the site-issue icon zoomed out, even
  // when their own issue state is not a fault (late power ON, under-voltage).
  const highlightFallbackIssueState =
    (highlightsDeviceFaults || ringsSiteIssues || marksStackedRow) &&
    selectedMapStatuses.some(isSiteFilter)
      ? SITE_ISSUE_STATE
      : null;
  const lanternPresentation =
    !usesHistoricalSnapshot && visualSelectedParliament
      ? highlightsDeviceFaults || ringsSiteIssues || marksStackedRow
        ? 'highlight'
        : showsFaultMarkers
          ? 'faults'
          : 'operating'
      : undefined;
  const getPresentedLanternStatus = useCallback(
    (device) => {
      // Under 'highlight' every lantern -- the ringed ones too -- is its
      // operating state, so a pole's lamp head matches its disc.
      if (lanternPresentation === 'operating' || lanternPresentation === 'highlight')
        return getMapLanternOperatingState(device);
      if (lanternPresentation === 'faults' && isFaultIssueState(getMapLanternIssueState(device)))
        return 'FAULT';
      return toOperationalStatus(getVisibleMapLanternState(device));
    },
    [
      getMapLanternIssueState,
      getMapLanternOperatingState,
      getVisibleMapLanternState,
      lanternPresentation,
    ],
  );

  // What the search results' lantern rows say a lantern is: exactly what the
  // map draws for it, so a list chip, the dot
  // and the card never disagree (DA20, 16 Oct: ON in the list from its raw
  // reading, UNKNOWN on the map and the card). A fault keeps its own name.
  // Same rule as the card's badge: a fault shows its own name, anything else
  // the lantern's stored operating state -- never the raw reading, which in
  // the city view is all the map would have offered.
  const getListedLanternStateInfo = useCallback((device) => {
    const info = getMapDisplayStateInfo(device);
    if (toOperationalStatus(info.state) === 'FAULT') return info;
    const stored = getLanternOperatingState(device);
    if (stored === 'LIFECYCLE') return { ...info, state: 'OFF', displayLabel: 'OUT OF SERVICE' };
    if (['ON', 'OFF', 'UNKNOWN'].includes(stored))
      return { ...info, state: stored, displayLabel: stored };
    return info;
  }, []);

  // The three axes compose: ON + Fresh + Under-voltage shows lanterns that are
  // all three.
  const hasMapFilters =
    Boolean(selectedMapStatuses.length) || Boolean(selectedFreshness) || Boolean(selectedWarning);
  // What the map leaves standing: a highlighted device fault hides nothing.
  const matchesMapDisplayFilters = useCallback(
    (device) =>
      (highlightsDeviceFaults || matchesSelectedMapStatuses(device)) &&
      matchesSelectedFreshness(device) &&
      matchesSelectedWarning(device) &&
      matchesSelectedOffReason(device),
    [
      highlightsDeviceFaults,
      matchesSelectedFreshness,
      matchesSelectedMapStatuses,
      matchesSelectedOffReason,
      matchesSelectedWarning,
    ],
  );

  const getRawMapLanternState = useCallback(
    (device) => mapLanternStates.raw.get(device) || getLanternStateInfo(device).state,
    [mapLanternStates],
  );

  useEffect(() => {
    if (!selectedNode) return;
    const refreshedNode = mapVisibleLanterns.find((lantern) =>
      isSameLantern(lantern, selectedNode),
    );
    if (!refreshedNode || refreshedNode === selectedNode) return;
    if (
      getLanternLiveStatusSignature(refreshedNode) === getLanternLiveStatusSignature(selectedNode)
    )
      return;
    setSelectedNode((current) =>
      current && isSameLantern(current, refreshedNode) ? refreshedNode : current,
    );
  }, [mapVisibleLanterns, selectedNode, setSelectedNode]);

  return {
    activeOffReason,
    marksStackedRow,
    getListedLanternStateInfo,
    getMapLanternIssueState,
    getMapLanternOperatingState,
    getPositionIndexAxes,
    getPresentedLanternStatus,
    getRawMapLanternState,
    getVisibleMapLanternState,
    hasMapFilters,
    highlightFallbackIssueState,
    isHighlightedLantern,
    lanternPresentation,
    matchesMapDisplayFilters,
    showsSiteIssueMarkers,
  };
}
