import { ISSUE_AREA_TYPE_FILTERS, LIVE_HEX_COLUMN_STATES } from '../mapConstants';
import { isCountedInScopeCell } from '../lanternHexScope';
import { POSITION_INDEX_REWRITE_MS, emptyFeatureCollection } from '../mapViewSettings';
import {
  buildIssueAreaBaselineBins,
  buildIssueAreaGeoJson,
  buildIssueFocusGeoJson,
  buildLanternPointsGeoJson,
  getHexBin,
  selectLiveLanternCollection,
  unpackIssueAreaBaselineBins,
} from '../mapGeoJson';
import { buildLanternStructureParts, buildLanternStructures } from '../lanternStructures';
import {
  buildProvisionalLanternGeoJson,
  buildProvisionalPoleLanterns,
  lanternPositionKey,
  readLanternPositions,
  rememberLanternPositions,
} from '../lanternPositionCache';
import { buildRoadSegments, getLanternPosition } from '../geometry/index.js';
import { getArmSlot } from '../lanternIdentity';
import { getDeviceBounds, normalizeName } from '../lanternAreas';
import { isFaultIssueState } from '../lanternStateInfo';
import { useEffect, useMemo, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useLiveLanternLayers({
  activeIssueColorFilter,
  activeIssueFilter,
  detailStatus,
  detailedMapLanterns,
  detailedViewportBounds,
  displayedMapLanterns,
  focusedIssueArea,
  getGroundLanternPosition,
  getMapLanternIssueState,
  getMapLanternOperatingState,
  getPositionIndexAxes,
  getPresentedLanternStatus,
  getRawMapLanternState,
  getVisibleMapLanternState,
  hasDetailOverview,
  hasMapFilters,
  highlightFallbackIssueState,
  isAreaNetworkPartial,
  isHighlightedLantern,
  isHistoricalMode,
  isIncidentMode,
  isMapReady,
  isResetSourceHold,
  isSharedPoleMark,
  isShowingIssueOnlyFallback,
  lanternHexScope,
  lanternPresentation,
  lanternSelectionFeatureIds,
  lanternStructures,
  lanterns,
  mapRef,
  mapVisibleLanterns,
  overview,
  overviewSummary,
  parliamentSummaryByKey,
  parliamentVisualTarget,
  roadsGeoJson,
  selectedMapStatuses,
  selectedParliament,
  selectedParliamentData,
  shouldBuildDetailedLanterns,
  shouldLoadDetailPoints,
  showFullMapIssueBars,
  showFullMapLanterns,
  showLiveIssueColumns,
  usesHistoricalSnapshot,
  visualSelectedParliament,
}) {
  // { key, at } of the position index's last write; throttles it to once per
  // POSITION_INDEX_REWRITE_MS per area regardless of how often the effect's
  // own (deliberately unstable) dependencies re-fire.
  const positionIndexWriteRef = useRef({ key: null, at: 0 });

  const lanternsGeoJson = useMemo(() => {
    // At the city overview zoom the lantern layer is not rendered. Avoid
    // serializing all 38k points into GeoJSON until the user zooms in or
    // selects a parliament. `visualSelectedParliament` is set at press time,
    // so a selection paints its available lantern glow before the flight ends.
    if (!visualSelectedParliament && !showFullMapLanterns && !isResetSourceHold) {
      return emptyFeatureCollection;
    }
    return buildLanternPointsGeoJson({
      devices: displayedMapLanterns,
      getLanternPosition: getGroundLanternPosition,
      getLanternState: getVisibleMapLanternState,
      getLanternIssueState: getMapLanternIssueState,
      getLanternOperatingState: getMapLanternOperatingState,
      presentation: lanternPresentation,
      isHighlighted: isHighlightedLantern,
      highlightFallbackIssueState,
      isSharedPoleMark,
    });
  }, [
    displayedMapLanterns,
    highlightFallbackIssueState,
    getGroundLanternPosition,
    getMapLanternIssueState,
    getMapLanternOperatingState,
    getVisibleMapLanternState,
    isHighlightedLantern,
    isResetSourceHold,
    isSharedPoleMark,
    lanternPresentation,
    showFullMapLanterns,
    visualSelectedParliament,
  ]);

  const issueAreaLanternsGeoJson = useMemo(() => {
    if (isResetSourceHold) {
      return emptyFeatureCollection;
    }
    // Everything downstream of this is scoped to the city overview: the hex
    // issue columns (showLiveIssueColumns) and the context menu's issue-filter
    // counts (showFullMapIssueBars) are both switched off the moment a
    // parliament is selected, and liveLanternsGeoJson only falls back to this
    // collection when the scoped points are empty. Building a second full
    // point GeoJSON over every visible lantern on each parliament commit was
    // pure waste -- and it landed right on the camera animation.
    if (
      !isHistoricalMode &&
      !showLiveIssueColumns &&
      !showFullMapIssueBars &&
      lanternsGeoJson.features.length
    ) {
      return emptyFeatureCollection;
    }
    if (!isHistoricalMode) {
      // Reads the cached classification instead of re-deriving it for every
      // one of the ~38k city-wide lanterns on each commit.
      const liveIssueLanterns = mapVisibleLanterns.filter((device) =>
        isFaultIssueState(getMapLanternIssueState(device)),
      );
      // Inside an area this only stands in while the area's own points are
      // missing, and is drawn as that area's first layer would be.
      return buildLanternPointsGeoJson({
        devices: liveIssueLanterns,
        getLanternPosition,
        getLanternState: getRawMapLanternState,
        getLanternIssueState: getMapLanternIssueState,
        getLanternOperatingState: getMapLanternOperatingState,
        presentation: lanternPresentation,
        isHighlighted: isHighlightedLantern,
        highlightFallbackIssueState,
      });
    }
    if (!selectedMapStatuses.length) return lanternsGeoJson;
    return buildLanternPointsGeoJson({
      devices: mapVisibleLanterns,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
    });
  }, [
    getMapLanternIssueState,
    getMapLanternOperatingState,
    getRawMapLanternState,
    getVisibleMapLanternState,
    highlightFallbackIssueState,
    isHighlightedLantern,
    isHistoricalMode,
    isResetSourceHold,
    lanternPresentation,
    lanternsGeoJson,
    mapVisibleLanterns,
    selectedMapStatuses.length,
    showFullMapIssueBars,
    showLiveIssueColumns,
  ]);

  // Once a parliament's real snapshot has been classified, keep its
  // coordinates for next time. Written from the real device rows only --
  // provisional features never reach displayedMapLanterns -- so the index can
  // never feed itself its own placeholders.
  //
  // `hasDetailOverview` is the important guard. Until the scoped snapshot
  // lands the rendered set is the issue-only bootstrap: a few hundred faults
  // out of several thousand poles. Writing that overwrote the parliament's
  // whole network with just its faults, so the index kept getting smaller and
  // every later visit painted only the red markers the visit before had left
  // behind -- the index could never fill the gap it exists for.
  useEffect(() => {
    // The DESTINATION wins, exactly as it does for `detailParliament` and
    // `visualSelectedParliament`. This was the only place in the file with the
    // operands the other way round, and it was writing the wrong area's index:
    // `displayedMapLanterns` follows `visualSelectedParliament`, so during the
    // deferred commit it already holds the area being flown TO while
    // `selectedParliament` still names the one being left. Area B's
    // coordinates were therefore stored under area A's key, and the next click
    // on A painted a provisional network of B's poles -- points standing
    // outside A's own boundary.
    const parliamentKey = parliamentVisualTarget || selectedParliament;
    if (!parliamentKey || isHistoricalMode || !hasDetailOverview || !displayedMapLanterns.length)
      return;

    /*
     * Throttled to once per area per POSITION_INDEX_REWRITE_MS, not once per
     * commit of this effect.
     *
     * This effect's own dependencies are unstable ON PURPOSE elsewhere in the
     * file: `getPositionIndexAxes` (like every classification callback here)
     * is rebuilt whenever `mapLanternStates` is, which the live map does on
     * every heartbeat commit -- as often as every
     * MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s) while a parliament is
     * selected, by design, so the GL layers stay current. That refresh rate
     * is right for what's ON SCREEN. It is not right for THIS effect: the
     * index exists purely so a FUTURE visit paints instantly (see the module
     * doc in lanternPositionCache.js -- "positions are static... worth
     * keeping across sessions"), and an operator who is already looking at
     * the live, fully-loaded network gets nothing from this effect re-running
     * every 1.5s for as long as they keep the tab open on a large area.
     *
     * What it DOES cost: `displayedMapLanterns.forEach` plus a
     * JSON-flat-string build plus a synchronous `localStorage.setItem`, sized
     * to the area's own lantern count (measured ~5ms of pure JS for 6,690
     * entries, before the localStorage write itself) -- on a live system,
     * every 1.5s, for the entire time any parliament stays open. Before the
     * key and axis fixes earlier this session, this effect usually failed one
     * of its guards (wrong key, or the display-state axis returning nothing
     * useful) and rarely reached this cost in practice; now that it correctly
     * fires on every qualifying render, the pre-existing 1.5s heartbeat
     * cadence drives it far more often than its own purpose ever needed.
     */
    const now = Date.now();
    const lastWrite = positionIndexWriteRef.current;
    if (lastWrite.key === parliamentKey && now - lastWrite.at < POSITION_INDEX_REWRITE_MS) {
      return;
    }
    positionIndexWriteRef.current = { key: parliamentKey, at: now };

    const entries = [];
    displayedMapLanterns.forEach((device) => {
      const position = getLanternPosition(device);
      if (!position) return;
      entries.push({
        lon: position[0],
        lat: position[1],
        ...getPositionIndexAxes(device),
      });
    });
    rememberLanternPositions(parliamentKey, entries);
  }, [
    displayedMapLanterns,
    getPositionIndexAxes,
    hasDetailOverview,
    isHistoricalMode,
    parliamentVisualTarget,
    selectedParliament,
  ]);

  // The whole point of the index: an area opened before paints its entire
  // network on the frame the operator clicks, with no request in between. Read
  // synchronously during render rather than in an effect, so the very first
  // frame after the click already has it -- an effect would cost a frame and
  // reintroduce the flash of empty boundary this exists to remove.
  //
  // The gap it fills is NOT "no points at all". Clicking a parliament paints
  // the issue-only bootstrap immediately, so the collection is already
  // non-empty -- a few hundred red fault markers -- while every OFF lantern in
  // the area is still missing. Keying this off an empty collection meant the
  // index never ran in the one case it was built for: the operator saw faults
  // floating on bare ground and nothing else.
  //
  // Nor is the test "the scoped snapshot is in hand" (`hasDetailOverview`),
  // which is what this used to ask. Those two came apart, and the badge is
  // what showed it: "scoped data held (5,152 pts) but not drawn". The snapshot
  // can be fully downloaded and parsed while the map is still painting the
  // city bootstrap's issue points for the area -- `visibleLanternScope` falls
  // back to them whenever the applied `lanterns` do not yet resolve to the
  // selection, which is every frame between the response landing and the
  // commit reaching rendered state. `hasDetailOverview` flips true at the
  // START of that window, so the index paint was switched off for exactly the
  // stretch it exists to cover, and the operator watched 815 faults hang on
  // bare ground with all 5,152 positions sitting unused in localStorage.
  //
  // So the test is whether this area's network is actually ON SCREEN.
  // `isShowingIssueOnlyFallback` is that signal, and it is already computed
  // above from the same scope selector the map draws from.
  //
  // Gated on `shouldLoadDetailPoints` as well: if no scoped request is coming,
  // there is no gap to fill and neither flag would ever clear -- which would
  // leave placeholders standing permanently on the Incidents tab, where detail
  // points are deliberately never loaded.
  // What the area is known to hold, from the city breakdown -- available
  // before its own points are, which is the whole point of showing it here.
  const selectedParliamentExpectedTotal = Number(
    parliamentSummaryByKey.get(normalizeName(visualSelectedParliament || ''))?.total_lanterns ||
      selectedParliamentData?.nodeCount ||
      0,
  );

  /*
   * ...and `isShowingIssueOnlyFallback` alone is not that test either.
   *
   * It is false whenever `visibleLanternScope`'s FILTER branch found any rows
   * at all for this area, and on the common path it finds some: before a
   * parliament is opened, `lanterns` holds the city-wide issue-only bootstrap,
   * and every area has issue points inside it. Measured against the live API,
   * the bootstrap carries 660 issue points for BUKIT BINTANG out of its 6,690
   * lanterns -- so the scope memo returns 660 real rows, reports
   * `isIssueOnlyFallback: false`, and this gate concluded the network was
   * drawn while 90% of it was missing. That is the "showing 660 of 6,690
   * lanterns" screenshot: a few hundred fault sprites on bare ground, with all
   * 6,690 positions sitting unused in localStorage.
   *
   * So ask for coverage, not for a flag: the area's network is drawn when
   * roughly as many features are on screen as the area is known to hold. The
   * 0.9 threshold is the same one `isParliamentNetworkUnderRendered` uses
   * below -- this is the same question, asked early enough to act on.
   *
   * Deliberately measured WITHOUT the provisional collection. The badge's
   * version counts `liveLanternsGeoJson`, which already includes the
   * placeholders; reusing it here would be circular -- the index paint would
   * satisfy its own gate and then switch itself off.
   */
  const drawnScopedLanternCount = Math.max(
    lanternsGeoJson.features.length,
    issueAreaLanternsGeoJson.features.length,
  );
  // A picked hexagon draws its own cell only, on purpose: that is not a network
  // still loading, and the position index must not fill the area back in
  // (10 Nov, with the badge below).
  const hasScopedNetworkCoverage =
    selectedParliamentExpectedTotal <= 0 ||
    Boolean(lanternHexScope?.countedCell) ||
    drawnScopedLanternCount >= selectedParliamentExpectedTotal * 0.9;
  const isScopedNetworkDrawn =
    hasDetailOverview && !isShowingIssueOnlyFallback && hasScopedNetworkCoverage;
  const provisionalParliament =
    shouldLoadDetailPoints && !isScopedNetworkDrawn && !isHistoricalMode
      ? visualSelectedParliament || selectedParliament
      : null;
  const provisionalLanternsGeoJson = useMemo(() => {
    if (!provisionalParliament) return emptyFeatureCollection;
    const entries = readLanternPositions(provisionalParliament);
    if (!entries?.length) return emptyFeatureCollection;
    // Whatever the bootstrap has already supplied is the better record: live
    // status, and the selectable hit-test target. The index fills in only the
    // poles it does not cover.
    const drawnPositions = new Set();
    lanternsGeoJson.features.forEach((feature) => {
      const coordinates = feature?.geometry?.coordinates;
      if (!coordinates) return;
      const key = lanternPositionKey(coordinates[0], coordinates[1]);
      if (key) drawnPositions.add(key);
    });
    return buildProvisionalLanternGeoJson(entries, { skipPositions: drawnPositions });
  }, [lanternsGeoJson, provisionalParliament]);

  // Real points always win; the index only ever fills what is missing. The two
  // are merged rather than swapped, with the placeholders first so the real
  // features paint over them and take the clicks.
  // Both stand-ins below are unfiltered by construction, so neither may be
  // shown while a filter is applied -- see selectLiveLanternCollection.
  const liveLanternsGeoJson = useMemo(() => {
    const collection = selectLiveLanternCollection({
      scoped: lanternsGeoJson,
      provisional: provisionalLanternsGeoJson,
      issueFallback: issueAreaLanternsGeoJson,
      hasFilters: hasMapFilters,
      empty: emptyFeatureCollection,
    });
    /*
     * The hex scope has to be applied HERE, not only on displayedMapLanterns.
     *
     * Two of the three sources above never pass through that list. In the city
     * view `lanternsGeoJson` is empty until the handover completes, so the
     * selector falls through to `issueFallback` -- `issueAreaLanternsGeoJson`,
     * built straight off the full issue set -- and those features are already
     * being drawn partway through the crossfade band. Measured: 353 faults on
     * screen at z15.2 with `displayedMapLanterns` correctly scoped to 2. The
     * scope was real and the map was ignoring it.
     *
     * Filtering the assembled collection catches every source at once, which
     * is the only version of this that cannot be bypassed by whichever branch
     * happens to win.
     */
    if (!lanternHexScope || !collection.features.length) return collection;
    // The area's own discs come from displayedMapLanterns, which already keeps
    // only what the picked column counted (by the same issue state the column
    // uses). Their `issueState` cannot be re-tested here: the first layer
    // writes plain ON / OFF into it. Only the stand-ins are tested by it.
    const scopedIds = lanternHexScope.countedCell
      ? new Set(lanternsGeoJson.features.map((feature) => feature?.properties?.identity))
      : null;
    const features = collection.features.filter((feature) => {
      const coordinates = feature?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return false;
      const longitude = Number(coordinates[0]);
      const latitude = Number(coordinates[1]);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
      const key = getHexBin(longitude, latitude, lanternHexScope.radius).key;
      if (!lanternHexScope.keys.has(key)) return false;
      const properties = feature.properties || {};
      if (scopedIds?.has(properties.identity)) return true;
      return isCountedInScopeCell(lanternHexScope, key, properties.issueState || properties.state);
    });
    if (features.length === collection.features.length) return collection;
    return { type: 'FeatureCollection', features };
  }, [
    hasMapFilters,
    issueAreaLanternsGeoJson,
    lanternsGeoJson,
    provisionalLanternsGeoJson,
    lanternHexScope,
  ]);

  /*
   * 3D poles for the placeholders.
   *
   * The pole pipeline (detailedMapLanterns -> lanternStructures) is built from
   * device RECORDS, and a placeholder is not one -- so while an area's snapshot
   * was in flight, pole zoom showed every remembered lantern as a flat disc and
   * stood a pole only on the few faults the city bootstrap carries for the
   * area. Measured on SEGAMBUT with the scoped response held for 5s: 4,123
   * placeholder discs and 3 poles city-wide, none of them on screen, and the
   * full 132 appearing only once the snapshot landed. A slow API, or a request
   * that times out and waits for the next 30s refetch, made that the view the
   * operator was left with.
   *
   * Taken from `liveLanternsGeoJson` rather than the raw index so the hex scope
   * and the filters (under which no placeholder is shown at all) apply exactly
   * as they do to the discs, and kept to the same padded viewport box as the
   * real poles. A position a real record stands on is skipped: that pole is
   * built from the record, with its live state.
   */
  const provisionalLanternPoles = useMemo(() => {
    if (!shouldBuildDetailedLanterns || !provisionalLanternsGeoJson.features.length) {
      return { devices: [], structures: [] };
    }
    const recordPositions = new Set();
    detailedMapLanterns.forEach((device) => {
      const position = getLanternPosition(device);
      const key = position ? lanternPositionKey(position[0], position[1]) : null;
      if (key) recordPositions.add(key);
    });
    const devices = buildProvisionalPoleLanterns(liveLanternsGeoJson.features, {
      bounds: detailedViewportBounds,
      skipPositions: recordPositions,
    });
    if (!devices.length) return { devices: [], structures: [] };
    const segments = roadsGeoJson ? buildRoadSegments(roadsGeoJson, getDeviceBounds(devices)) : [];
    return { devices, structures: buildLanternStructures(devices, segments) };
  }, [
    detailedMapLanterns,
    detailedViewportBounds,
    liveLanternsGeoJson,
    provisionalLanternsGeoJson,
    roadsGeoJson,
    shouldBuildDetailedLanterns,
  ]);

  // While a parliament's scoped snapshot is in flight the map is NOT showing
  // that parliament's network -- it is showing the issue-only bootstrap
  // (points_scope=issues), plus whatever the position index can fill in. On
  // BUKIT BINTANG that is 392 fault markers standing in for 6,688 lanterns,
  // for the ~5s the 3.7 MB response takes.
  //
  // Left unsaid, that reads as a finished map of an area whose lanterns are
  // all faulty and whose OFF majority does not exist. `hasDetailOverview` is
  // exactly "the scoped snapshot is in hand", so its absence under a
  // selection is the honest signal that the view is still partial.
  /*
   * Under-rendering is measured, not inferred.
   *
   * Every previous version of this flag named a CAUSE -- the scoped query has
   * no data; the scope memo fell back to issue points -- and each time the map
   * failed some other way the badge stayed hidden and the view read as
   * finished. So the condition is now the symptom itself: far fewer lantern
   * features on screen than this area is known to hold. That is true for every
   * cause, including ones not yet found.
   */
  const renderedLanternCount = liveLanternsGeoJson.features.length;
  // Not under a status filter: drawing 13 site issues of 4,770 lanterns is the
  // filter working, and the badge said "held but not drawn" over it. The
  // !hasDetailOverview test below still catches a snapshot that has not come.
  // A picked hexagon narrows the map to its one cell on purpose (lanternHexScope),
  // so drawing a few of the area's lanterns is the request, not a load that
  // stalled: the badge said "Loading full network, showing 0 of 4,724" over
  // every picked hexagon (user, 10 Nov: "please disable this").
  const isParliamentNetworkUnderRendered = Boolean(
    !hasMapFilters &&
      !lanternHexScope &&
      selectedParliamentExpectedTotal > 0 &&
      renderedLanternCount < selectedParliamentExpectedTotal * 0.9,
  );

  const isParliamentNetworkPartial = Boolean(
    visualSelectedParliament &&
      !usesHistoricalSnapshot &&
      !isIncidentMode &&
      (isAreaNetworkPartial || isParliamentNetworkUnderRendered),
  );

  /*
   * Why the view is partial, in the badge, so this never again has to be
   * diagnosed by guesswork from a screenshot. Each branch is a different
   * failure with a different fix, and they are indistinguishable on the map.
   */
  const parliamentNetworkPartialReason = (() => {
    if (!detailStatus) return null;
    if (detailStatus.error) return `scoped request failed - ${detailStatus.error}`;
    if (!detailStatus.isEnabled) return 'scoped request not started';
    if (detailStatus.isFetching && !detailStatus.hasData) return 'scoped request in flight';
    if (!detailStatus.hasData) return 'scoped request returned nothing';
    // Data is in hand and still not drawn: the fault is downstream of the
    // fetch, in the commit or the scope filter.
    return `scoped data held (${detailStatus.pointCount.toLocaleString()} pts) but not drawn`;
  })();

  // Two different partial states, and conflating them would mislead in both
  // directions. Either the area's poles are genuinely not on screen yet, or
  // the position index has drawn all of them and it is their live status that
  // is still outstanding -- provisional features carry a placeholder status,
  // not a reading.
  const parliamentNetworkLoadingLabel = useMemo(() => {
    const rendered = renderedLanternCount;
    const expected = selectedParliamentExpectedTotal;
    if (hasMapFilters && isAreaNetworkPartial) {
      return {
        title: 'Loading full network',
        detail: 'the filter shows its lanterns once all of this area’s lanterns are in',
        reason: parliamentNetworkPartialReason,
      };
    }
    if (!lanternHexScope && expected > 0 && rendered < expected * 0.9) {
      return {
        title: 'Loading full network',
        detail: `showing ${rendered.toLocaleString()} of ${expected.toLocaleString()} lanterns`,
        reason: parliamentNetworkPartialReason,
      };
    }
    return {
      title: 'Loading live status',
      detail: 'positions shown are from this area’s last snapshot',
      reason: null,
    };
  }, [
    hasMapFilters,
    isAreaNetworkPartial,
    lanternHexScope,
    parliamentNetworkPartialReason,
    renderedLanternCount,
    selectedParliamentExpectedTotal,
  ]);

  const hasLanternSelection = Boolean(
    lanternSelectionFeatureIds.selected.size || lanternSelectionFeatureIds.affected.size,
  );

  // Indexing every rendered point is only worth it while something is actually
  // highlighted; with no selection the rings are empty anyway.
  const liveLanternFeatureById = useMemo(
    () =>
      hasLanternSelection
        ? new globalThis.Map(liveLanternsGeoJson.features.map((feature) => [feature.id, feature]))
        : null,
    [hasLanternSelection, liveLanternsGeoJson],
  );

  const lanternSelectionGeoJson = useMemo(() => {
    const getFeatures = (featureIds) =>
      liveLanternFeatureById
        ? Array.from(featureIds, (featureId) => liveLanternFeatureById.get(featureId)).filter(
            Boolean,
          )
        : [];
    return {
      selected: {
        type: 'FeatureCollection',
        features: getFeatures(lanternSelectionFeatureIds.selected),
      },
      affected: {
        type: 'FeatureCollection',
        features: getFeatures(lanternSelectionFeatureIds.affected),
      },
    };
  }, [lanternSelectionFeatureIds, liveLanternFeatureById]);

  useEffect(() => {
    if (!isMapReady || usesHistoricalSnapshot) return undefined;
    let animationFrame = 0;
    let cancelled = false;

    const applySelectionSources = () => {
      if (cancelled) return;
      const map = mapRef.current;
      const selectedSource = map?.getSource?.('lantern-selection-source');
      const affectedSource = map?.getSource?.('affected-selection-source');
      if (!selectedSource || !affectedSource) {
        animationFrame = window.requestAnimationFrame(applySelectionSources);
        return;
      }
      try {
        selectedSource.setData(lanternSelectionGeoJson.selected);
        affectedSource.setData(lanternSelectionGeoJson.affected);
      } catch {
        // A style swap can invalidate a source between getSource and setData.
        // Retry on the next frame once Mapbox has mounted the replacement.
        animationFrame = window.requestAnimationFrame(applySelectionSources);
      }
    };

    applySelectionSources();
    return () => {
      cancelled = true;
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [isMapReady, lanternSelectionGeoJson, usesHistoricalSnapshot, mapRef]);

  const activeIssueFilterMeta = useMemo(
    () =>
      ISSUE_AREA_TYPE_FILTERS.find(({ key }) => key === activeIssueFilter) ||
      ISSUE_AREA_TYPE_FILTERS[0],
    [activeIssueFilter],
  );

  const registeredLiveLanternTotal = Number(overviewSummary.total_lanterns || 0);
  const liveIssueAreaBaselineBins = useMemo(() => {
    const packedBins = unpackIssueAreaBaselineBins(overview?.density);
    if (packedBins) return packedBins;
    if (!registeredLiveLanternTotal || lanterns.length < registeredLiveLanternTotal * 0.9)
      return null;
    return buildIssueAreaBaselineBins(lanterns, getLanternPosition, 45);
  }, [lanterns, overview?.density, registeredLiveLanternTotal]);

  const issueAreaGeoJson = useMemo(() => {
    if (!showLiveIssueColumns || !liveIssueAreaBaselineBins) {
      return emptyFeatureCollection;
    }
    const selectedColumnState = activeIssueFilterMeta.state;
    const allowedColumnStates = selectedColumnState
      ? LIVE_HEX_COLUMN_STATES.includes(selectedColumnState)
        ? [selectedColumnState]
        : []
      : LIVE_HEX_COLUMN_STATES;
    if (!allowedColumnStates.length) return emptyFeatureCollection;
    return buildIssueAreaGeoJson(
      issueAreaLanternsGeoJson,
      45,
      allowedColumnStates,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter,
    );
  }, [
    activeIssueColorFilter,
    activeIssueFilterMeta.state,
    issueAreaLanternsGeoJson,
    liveIssueAreaBaselineBins,
    showLiveIssueColumns,
  ]);

  const focusedIssueAreaGeoJson = useMemo(
    () => buildIssueFocusGeoJson(focusedIssueArea),
    [focusedIssueArea],
  );

  const shouldRenderDetailedLanterns = shouldBuildDetailedLanterns;

  const structurePartsCacheRef = useRef(new WeakMap());

  const builtLantern3dPartsGeoJson = useMemo(() => {
    if (
      !shouldRenderDetailedLanterns ||
      (!lanternStructures.length && !provisionalLanternPoles.structures.length)
    ) {
      return emptyFeatureCollection;
    }
    const cache = structurePartsCacheRef.current;
    const features = lanternStructures.flatMap((structure) => {
      const primaryLantern = displayedMapLanterns[structure.primaryIndex];
      const primaryState = getVisibleMapLanternState(primaryLantern);
      // Painted as the discs are (lanternPresentation), so a pole's lamp head
      // is never red while its disc is drawn ON or OFF.
      const primaryStatus = getPresentedLanternStatus(primaryLantern);
      const primaryStale = primaryLantern?.__mapStale === true;
      // Staleness is part of the rendered appearance (LANTERN_3D_HEAD_COLOR and
      // LANTERN_3D_GLASS_COLOR pick a muted variant for it), so it has to be in
      // the cache key too -- otherwise a lantern going quiet keeps its fresh
      // colours until its *state* happens to change, which for a silent lantern
      // is precisely never.
      const armStatesKey = structure.devices
        .map(
          ({ device }) =>
            `${getVisibleMapLanternState(device)}:${getPresentedLanternStatus(device)}:${device?.__mapStale === true ? 1 : 0}`,
        )
        .join('|');
      const cached = cache.get(structure);
      if (
        cached &&
        cached.primaryState === primaryState &&
        cached.primaryStatus === primaryStatus &&
        cached.primaryStale === primaryStale &&
        cached.armStatesKey === armStatesKey
      ) {
        return cached.parts;
      }

      const parts = buildLanternStructureParts(
        structure,
        {
          array_index: structure.primaryIndex,
          state: primaryState,
          status: primaryStatus,
          stale: primaryStale,
          pole_id: structure.poleId,
          structure_type: structure.type,
        },
        ({ device, index }) => {
          const armState = getVisibleMapLanternState(device);
          return {
            array_index: index,
            state: armState,
            status: getPresentedLanternStatus(device),
            // The lamp-head and lamp-glass parts are built from these arm
            // properties, and both colour expressions read `stale`.
            stale: device?.__mapStale === true,
            pole_id: structure.poleId,
            arm_slot: getArmSlot(device),
            structure_type: structure.type,
          };
        },
      );
      cache.set(structure, { primaryState, primaryStatus, primaryStale, armStatesKey, parts });
      return parts;
    });

    // Placeholder poles (see provisionalLanternPoles), faded like their discs.
    // array_index -1 resolves to no record, so nothing can open one as a lantern.
    provisionalLanternPoles.structures.forEach((structure) => {
      const primary = provisionalLanternPoles.devices[structure.primaryIndex];
      features.push(
        ...buildLanternStructureParts(
          structure,
          {
            array_index: -1,
            state: primary?.state || 'OFF',
            status: primary?.status || 'OFF',
            stale: true,
            provisional: true,
            pole_id: '',
            structure_type: structure.type,
          },
          ({ device }) => ({
            array_index: -1,
            state: device?.state || 'OFF',
            status: device?.status || 'OFF',
            stale: true,
            provisional: true,
            pole_id: '',
            arm_slot: null,
            structure_type: structure.type,
          }),
        ),
      );
    });

    return {
      type: 'FeatureCollection',
      features,
    };
  }, [
    displayedMapLanterns,
    getPresentedLanternStatus,
    getVisibleMapLanternState,
    lanternStructures,
    provisionalLanternPoles,
    shouldRenderDetailedLanterns,
  ]);
  const retainedLantern3dPartsGeoJsonRef = useRef(emptyFeatureCollection);
  if (builtLantern3dPartsGeoJson.features.length) {
    retainedLantern3dPartsGeoJsonRef.current = builtLantern3dPartsGeoJson;
  }
  const lantern3dPartsGeoJson = shouldRenderDetailedLanterns
    ? builtLantern3dPartsGeoJson
    : isResetSourceHold
      ? retainedLantern3dPartsGeoJsonRef.current
      : emptyFeatureCollection;

  return {
    focusedIssueAreaGeoJson,
    isParliamentNetworkPartial,
    issueAreaGeoJson,
    lantern3dPartsGeoJson,
    liveIssueAreaBaselineBins,
    liveLanternsGeoJson,
    parliamentNetworkLoadingLabel,
    shouldRenderDetailedLanterns,
  };
}
