import {
  CITY_ISSUE_HEX_RADIUS_M,
  EMPTY_ARRAY,
  LANTERN_SPATIAL_INDEX_CELL_DEGREES,
} from '../mapViewSettings';
import { LIVE_HEX_COLUMN_STATES, countOperationalOff } from '../mapConstants';
import {
  OFF_REASON_FAULT,
  OFF_REASON_MANUAL_OVERRIDE,
  OFF_REASON_OUT_OF_SERVICE,
  OFF_REASON_SCHEDULED,
  getLanternOffReason,
  readOffReasonCounts,
  splitOperationalOff,
} from '../offReasons';
import { STATE_FILTER, hasReportedFault, isHiddenFromMap } from '../stateDimensions';
import { buildLanternMarkLayout, buildLanternStructures } from '../lanternStructures';
import { buildRoadSegments, getLanternPosition, normalizeBearing } from '../geometry/index.js';
import {
  countFaultsByOperatingState,
  getLanternCountedState,
  getLanternOperatingState,
  isFaultIssueState,
  matchesAffectedStatus,
} from '../lanternStateInfo';
import { getDeviceBounds, normalizeName } from '../lanternAreas';
import {
  getGroupName,
  getLanternDisplayId,
  getNodeZone,
  isDeviceInGroup,
  isSameLantern,
  normalizeMatchName,
} from '../lanternIdentity';
import { getHexBin, getLanternPointFeatureId } from '../mapGeoJson';
import { getLanternOrientationKey } from '../../../utils/lanternOrientation';
import { getStreetlightRuleWarning } from '../../../utils/streetlightRulePresentation';
import {
  isBeforeEveningSwitchOn,
  isFreshTelemetry,
  isWithinDayBurnerWindow,
} from '../../../utils/lanternStatus';
import { isCountedInScopeCell, lanternHexScopeFor } from '../lanternHexScope';
import { useCallback, useMemo, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useLanternScope({
  controlClock,
  detailedViewportBounds,
  focusedIssueArea,
  fullMapLanternDisplayMode,
  getMapLanternIssueState,
  hasMapFilters,
  isAreaNetworkPartial,
  isFullMapLanternZoom,
  isLive3dLanternZoom,
  isResetSourceHold,
  lanterns,
  liveGroupSnapshots,
  manualLanternBearings,
  mapType,
  mapVisibleLanterns,
  matchesMapDisplayFilters,
  overviewSummary,
  parliaments,
  roadsGeoJson,
  searchQuery,
  selectedAffectedRoad,
  selectedAffectedStatus,
  selectedGroup,
  selectedGroupLanterns,
  selectedMapStatuses,
  selectedNode,
  selectedParliamentData,
  showFullMapLanterns,
  usesHistoricalSnapshot,
  visualSelectedParliament,
}) {
  const lanternMarkLayoutRef = useRef(null);

  const isFullMapLanternDetailScope = Boolean(
    isFullMapLanternZoom && (!selectedParliamentData || focusedIssueArea),
  );

  // A selected issue column represents one deterministic hex-grid cell. Keep
  // the detailed map scoped to that same cell so the close-up shows the actual
  // lanterns behind the bar, instead of trying to construct every pole in its
  // parent parliament.
  const focusedIssueAreaBin = useMemo(() => {
    const lng = Number(focusedIssueArea?.centerLng);
    const lat = Number(focusedIssueArea?.centerLat);
    const radius = Number(focusedIssueArea?.radius || 45);
    if (![lng, lat, radius].every(Number.isFinite) || radius <= 0) return null;
    // Only the lanterns the column counted (user, 10 Nov: "shows four inside,
    // but only 3 are power cut"). The column is built from
    // LIVE_HEX_COLUMN_STATES alone, so another fault standing in the same 45 m
    // cell was drawn inside the hexagon without being in its count.
    return { key: getHexBin(lng, lat, radius).key, radius, states: LIVE_HEX_COLUMN_STATES };
  }, [focusedIssueArea]);

  /*
   * Every hex cell that has an issue column standing on it.
   *
   * Mirrors the rule buildIssueAreaGeoJson materialises clusters with -- one
   * cell per bin holding at least one lantern in LIVE_HEX_COLUMN_STATES -- run
   * over `mapVisibleLanterns`, which is exactly what issueAreaLanternsGeoJson
   * feeds the column builder in live mode. Computed from that list rather than
   * from the built columns because the columns are assembled several hundred
   * lines below this, and a const used above its declaration takes the whole
   * page down (see test/mapview-declaration-order.test.js).
   */
  const issueColumnHexKeys = useMemo(() => {
    const keys = new Set();
    if (visualSelectedParliament || usesHistoricalSnapshot) return keys;
    mapVisibleLanterns.forEach((device) => {
      const state = getMapLanternIssueState(device);
      if (!LIVE_HEX_COLUMN_STATES.includes(state)) return;
      const position = getLanternPosition(device);
      if (!position) return;
      keys.add(getHexBin(position[0], position[1], CITY_ISSUE_HEX_RADIUS_M).key);
    });
    return keys;
  }, [
    getMapLanternIssueState,
    mapVisibleLanterns,
    usesHistoricalSnapshot,
    visualSelectedParliament,
  ]);

  /*
   * The cells the map is scoped to, whether one was clicked or zoomed into.
   *
   * A clicked column still wins -- that is an explicit choice of one cell and
   * it survives panning. Otherwise the scope is EVERY cell that has a column
   * on it.
   *
   * Deliberately NOT gated on zoom, even though the poles it scopes are only
   * drawn above FULL_MAP_LANTERN_ZOOM. It was, and that is what produced the
   * ~1s flash of every city-wide fault on the way in: Mapbox applies a layer's
   * minzoom per frame on the GPU, so the whole unscoped feed paints the instant
   * the camera crosses the threshold, while the React state saying "we are now
   * zoomed in" is set at camera SETTLE and inside a startTransition -- two
   * deferrals behind the frame that already drew. There is no zoom flag that
   * can win that race. Keeping the collection scoped at every zoom means there
   * is never an unscoped feed for that first frame to find; below the
   * threshold nothing draws from it anyway, so the narrowing costs nothing.
   *
   * It deliberately is not "the cell under the camera", which is what this
   * did first and what broke: zooming in by hand does not centre the bar, and
   * a hex cell is only 45m across. Measured against a real column, the camera
   * 60m off its centre resolved to the neighbouring cell and drew that cell's
   * lanterns instead; further out it drew nothing at all, so the bar vanished
   * and nothing replaced it. Scoping to the column cells themselves has no
   * such dependency on where the camera happens to land -- whichever bar is on
   * screen shows its own faults, and cells with no bar stay empty.
   *
   * Only ever the CITY view: with a parliament selected the operator asked for
   * that whole network and must keep seeing it. And only in 'issues' mode --
   * switching the Map settings toggle to 'all' is a request for the full
   * picture, so narrowing it to the column cells would contradict it.
   */
  /*
   * The cells of the street picked from Live Incidents (or Affected zones).
   *
   * Columns exist only for CRITICAL lanterns (LIVE_HEX_COLUMN_STATES), so a
   * city-view scope of column cells alone hid every other fault: clicking
   * "Lantern fault · SP_SJ149B, 4 affected" flew the camera to a street the
   * map was not drawing, 11 lanterns city-wide and none of them its 4. The
   * picked street's cells join the scope for as long as it is picked, so its
   * faults draw and carry the affected ring, without opening the area (which
   * the incident click deliberately does not do).
   */
  const affectedRoadHexKeys = useMemo(() => {
    if (!selectedAffectedRoad) return null;
    const keys = new Set();
    mapVisibleLanterns.forEach((device) => {
      if (!isDeviceInGroup(device, selectedAffectedRoad)) return;
      const position = getLanternPosition(device);
      if (position) keys.add(getHexBin(position[0], position[1], CITY_ISSUE_HEX_RADIUS_M).key);
    });
    return keys.size ? keys : null;
  }, [mapVisibleLanterns, selectedAffectedRoad]);

  const lanternHexScope = useMemo(
    () =>
      lanternHexScopeFor({
        focusedBin: focusedIssueAreaBin,
        affectedRoadKeys: affectedRoadHexKeys,
        columnKeys: issueColumnHexKeys,
        parliamentSelected: Boolean(visualSelectedParliament),
        displayMode: fullMapLanternDisplayMode,
        cityRadius: CITY_ISSUE_HEX_RADIUS_M,
      }),
    [
      affectedRoadHexKeys,
      focusedIssueAreaBin,
      fullMapLanternDisplayMode,
      issueColumnHexKeys,
      visualSelectedParliament,
    ],
  );

  const displayedMapLanterns = useMemo(() => {
    // Filtered results come from the area's full network only; see
    // isAreaNetworkPartial.
    if (hasMapFilters && isAreaNetworkPartial) return EMPTY_ARRAY;
    const baseLanterns = mapVisibleLanterns;
    const statusScopeLanterns = baseLanterns;
    const stateScopedLanterns =
      isFullMapLanternDetailScope &&
      fullMapLanternDisplayMode === 'issues' &&
      !selectedMapStatuses.length
        ? statusScopeLanterns.filter((device) => isFaultIssueState(getMapLanternIssueState(device)))
        : statusScopeLanterns;
    // Offline lanterns stay in this set on purpose. They are hidden from the
    // overview *glow* (see LanternLayers), not from the map: at pole zoom their
    // 3D models still have to stand there, since lantern3dPartsGeoJson is built
    // from exactly these rows.
    // A decommissioned lantern hidden from the map is drawn only while the
    // Decommissioned row is picked, so it can be found and shown again.
    const visibleScopedLanterns = selectedMapStatuses.includes(
      STATE_FILTER.LIFECYCLE_DECOMMISSIONED,
    )
      ? stateScopedLanterns
      : stateScopedLanterns.filter((device) => !isHiddenFromMap(device));
    const statusFilteredLanterns = !hasMapFilters
      ? visibleScopedLanterns
      : visibleScopedLanterns.filter(matchesMapDisplayFilters);
    if (!lanternHexScope) return statusFilteredLanterns;
    return statusFilteredLanterns.filter((device) => {
      const position = getLanternPosition(device);
      if (!position) return false;
      const key = getHexBin(position[0], position[1], lanternHexScope.radius).key;
      if (!lanternHexScope.keys.has(key)) return false;
      return isCountedInScopeCell(lanternHexScope, key, getMapLanternIssueState(device));
    });
  }, [
    lanternHexScope,
    fullMapLanternDisplayMode,
    getMapLanternIssueState,
    isAreaNetworkPartial,
    isFullMapLanternDetailScope,
    hasMapFilters,
    mapVisibleLanterns,
    matchesMapDisplayFilters,
    selectedMapStatuses,
  ]);

  const displayedMapLanternIndex = useMemo(() => {
    const byFeatureId = new globalThis.Map();
    const featureIdByDevice = new WeakMap();
    displayedMapLanterns.forEach((device, index) => {
      const featureId = getLanternPointFeatureId(device, index);
      byFeatureId.set(featureId, device);
      if (device && typeof device === 'object') {
        featureIdByDevice.set(device, featureId);
      }
    });
    return { byFeatureId, featureIdByDevice };
  }, [displayedMapLanterns]);
  const displayedMapLanternByFeatureId = displayedMapLanternIndex.byFeatureId;

  const lanternSelectionFeatureIds = useMemo(() => {
    const selected = new Set();
    const affected = new Set();
    if (!selectedNode && !selectedGroup && !selectedAffectedRoad) {
      return { selected, affected };
    }

    if (selectedNode) {
      const directFeatureId = displayedMapLanternIndex.featureIdByDevice.get(selectedNode);
      if (directFeatureId) selected.add(directFeatureId);
      else {
        displayedMapLanterns.some((device, index) => {
          if (!isSameLantern(device, selectedNode)) return false;
          selected.add(getLanternPointFeatureId(device, index));
          return true;
        });
      }
    } else if (selectedGroup) {
      let needsGroupFallbackScan = false;
      selectedGroupLanterns.forEach((device) => {
        const directFeatureId = displayedMapLanternIndex.featureIdByDevice.get(device);
        const stableFeatureId = directFeatureId || getLanternPointFeatureId(device, -1);
        if (displayedMapLanternIndex.byFeatureId.has(stableFeatureId)) {
          selected.add(stableFeatureId);
        } else {
          needsGroupFallbackScan = true;
        }
      });
      // Identity-less legacy records are rare, but retain their historical
      // group highlight behavior without penalizing normal indexed devices.
      if (needsGroupFallbackScan) {
        displayedMapLanterns.forEach((device, index) => {
          if (isDeviceInGroup(device, selectedGroup)) {
            selected.add(getLanternPointFeatureId(device, index));
          }
        });
      }
    }

    // Matched on the state the lantern is COUNTED under (its fault, if it has
    // one), as the incident's "N affected" is. The visible operating state is
    // OFF for every stale lantern from 09:00, faults included, so matching on
    // it highlighted nothing all day: SP_JRB's "Critical fault, 5 affected"
    // zoomed to an empty street.
    if (selectedAffectedRoad)
      displayedMapLanterns.forEach((device, index) => {
        if (!selectedAffectedRoad || !isDeviceInGroup(device, selectedAffectedRoad)) return;
        const state = getLanternCountedState(device);
        if (matchesAffectedStatus(device, state, selectedAffectedStatus)) {
          affected.add(getLanternPointFeatureId(device, index));
        }
      });

    return { selected, affected };
  }, [
    displayedMapLanterns,
    displayedMapLanternIndex,
    selectedAffectedRoad,
    selectedAffectedStatus,
    selectedGroup,
    selectedGroupLanterns,
    selectedNode,
  ]);

  // Build detailed geometry only at its visible zoom level. Camera gestures
  // commit threshold changes after settling so wheel input never triggers a
  // large geometry build in the middle of an animation frame.
  const shouldBuildDetailedLanterns =
    isLive3dLanternZoom && (mapType === '3d' || mapType === 'sat');

  const detailedLanternSpatialIndex = useMemo(() => {
    const cells = new globalThis.Map();
    const allEntries = [];
    // Building this index for thousands of parliament points is wasted work
    // below the zoom at which detailed lantern geometry can be rendered.
    if (!shouldBuildDetailedLanterns) return { allEntries, cells };
    displayedMapLanterns.forEach((device, displayIndex) => {
      const position = getLanternPosition(device);
      if (!position) return;
      const [lng, lat] = position;
      const cellX = Math.floor(lng / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
      const cellY = Math.floor(lat / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
      const cellKey = `${cellX}:${cellY}`;
      const entry = { device, displayIndex, lng, lat };
      const entries = cells.get(cellKey);
      if (entries) entries.push(entry);
      else cells.set(cellKey, [entry]);
      allEntries.push(entry);
    });
    return { allEntries, cells };
  }, [displayedMapLanterns, shouldBuildDetailedLanterns]);

  const detailedLanternEntries = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return [];
    if (!detailedViewportBounds) {
      return detailedLanternSpatialIndex.allEntries;
    }
    const [west, south, east, north] = detailedViewportBounds;
    const entries = [];
    const minCellX = Math.floor(west / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
    const maxCellX = Math.floor(east / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
    const minCellY = Math.floor(south / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
    const maxCellY = Math.floor(north / LANTERN_SPATIAL_INDEX_CELL_DEGREES);
    for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
      for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
        const candidates = detailedLanternSpatialIndex.cells.get(`${cellX}:${cellY}`) || [];
        candidates.forEach((entry) => {
          if (entry.lng >= west && entry.lng <= east && entry.lat >= south && entry.lat <= north) {
            entries.push(entry);
          }
        });
      }
    }
    return entries;
  }, [detailedViewportBounds, detailedLanternSpatialIndex, shouldBuildDetailedLanterns]);

  const detailedMapLanterns = useMemo(
    () => detailedLanternEntries.map(({ device }) => device),
    [detailedLanternEntries],
  );

  const roadSegments = useMemo(() => {
    if (!shouldBuildDetailedLanterns || !detailedMapLanterns.length || !roadsGeoJson) return [];
    return buildRoadSegments(roadsGeoJson, getDeviceBounds(detailedMapLanterns));
  }, [detailedMapLanterns, roadsGeoJson, shouldBuildDetailedLanterns]);

  const combinedLanternBearingOverrides = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return {};
    const nextOverrides = {};
    detailedMapLanterns.forEach((device, index) => {
      const key = getLanternOrientationKey(device);
      const storedBearing = key ? manualLanternBearings[key] : undefined;
      const assetBearing = Number(
        device.visual_bearing ?? device.lantern_bearing ?? device.bearing,
      );
      if (storedBearing !== undefined) nextOverrides[index] = storedBearing;
      else if (Number.isFinite(assetBearing)) nextOverrides[index] = normalizeBearing(assetBearing);
    });
    return nextOverrides;
  }, [detailedMapLanterns, manualLanternBearings, shouldBuildDetailedLanterns]);

  /*
   * Where each drawn lantern's mark stands, and which marks share a pole --
   * from the coordinates alone, never from the zoom (user report 2026-10-12:
   * "the shadow spot moves when the 3D lantern level shows, and stays moved
   * when I zoom out"). A mark is its lantern's recorded coordinate; only
   * records within LANTERN_STACK_RADIUS_M of one another are fanned apart, by
   * a fixed rule (buildLanternMarkPositions). The 3D poles below are built
   * around these marks, so the lamp heads sit over them, and nothing here can
   * change between a zoom in and a zoom out.
   *
   * `shared` drives the shared-pole mark size (lanternMarkRadius), which must
   * be known at every zoom the points are drawn at: a radius that switches
   * branch mid-gesture cannot be smoothed. No zoom gate either -- a gate flips
   * at camera settle, one whole gesture late.
   */
  const lanternMarkLayout = useMemo(() => {
    const drawsLanterns = visualSelectedParliament || showFullMapLanterns || isResetSourceHold;
    if (!drawsLanterns || !displayedMapLanterns.length)
      return { marks: new WeakMap(), shared: new WeakSet() };
    // Reused across live refreshes while no lantern moves (buildLanternMarkLayout).
    const layout = buildLanternMarkLayout(displayedMapLanterns, lanternMarkLayoutRef.current);
    lanternMarkLayoutRef.current = layout;
    return layout;
  }, [displayedMapLanterns, isResetSourceHold, showFullMapLanterns, visualSelectedParliament]);

  const getGroundLanternPosition = useCallback(
    (device) =>
      (device && typeof device === 'object' ? lanternMarkLayout.marks.get(device) : null) ||
      getLanternPosition(device),
    [lanternMarkLayout],
  );

  const isSharedPoleMark = useCallback(
    (device) =>
      Boolean(device) && typeof device === 'object' && lanternMarkLayout.shared.has(device),
    [lanternMarkLayout],
  );

  const lanternStructures = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return [];
    return buildLanternStructures(
      detailedMapLanterns,
      roadSegments,
      combinedLanternBearingOverrides,
      { positionOf: getGroundLanternPosition },
    ).map((structure) => ({
      ...structure,
      primaryIndex:
        detailedLanternEntries[structure.primaryIndex]?.displayIndex ?? structure.primaryIndex,
      devices: structure.devices.map((entry) => ({
        ...entry,
        index: detailedLanternEntries[entry.index]?.displayIndex ?? entry.index,
      })),
    }));
  }, [
    combinedLanternBearingOverrides,
    detailedLanternEntries,
    detailedMapLanterns,
    getGroundLanternPosition,
    roadSegments,
    shouldBuildDetailedLanterns,
  ]);

  const selectedParliamentGroups = useMemo(() => {
    if (!selectedParliamentData) return [];
    const query = searchQuery.toLowerCase().trim();
    const groups = selectedParliamentData.groups || [];
    if (!query) return groups;
    return groups.filter(
      (group) =>
        group.name.toLowerCase().includes(query) ||
        group.devices.some((device) =>
          String(getLanternDisplayId(device)).toLowerCase().includes(query),
        ),
    );
  }, [selectedParliamentData, searchQuery]);

  const searchResults = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return { areas: [], groups: [], lanterns: [] };

    const areas = parliaments
      .filter((parliament) => parliament.name.toLowerCase().includes(query))
      .slice(0, 4);

    const groupMap = new globalThis.Map();
    lanterns.forEach((device) => {
      const groupName = getGroupName(device);
      const lanternId = String(getLanternDisplayId(device));
      if (!groupName.toLowerCase().includes(query) && !lanternId.toLowerCase().includes(query))
        return;

      const parliamentName = device.parlimen || device.parliament || getNodeZone(device);
      const key = `${normalizeName(parliamentName)}:${groupName}`;
      const existing = groupMap.get(key) || {
        name: groupName,
        parliamentName,
        devices: [],
        issues: 0,
      };
      existing.devices.push(device);
      if (isFaultIssueState(getLanternCountedState(device)) || hasReportedFault(device))
        existing.issues += 1;
      groupMap.set(key, existing);
    });

    const groups = [...groupMap.values()]
      .sort(
        (a, b) =>
          b.issues - a.issues ||
          b.devices.length - a.devices.length ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 5);

    const lanternMatches = lanterns
      .filter((device) => {
        const lanternId = String(getLanternDisplayId(device)).toLowerCase();
        const groupName = String(getGroupName(device)).toLowerCase();
        return lanternId.includes(query) || groupName.includes(query);
      })
      .sort((a, b) => {
        const stateA = getLanternCountedState(a);
        const stateB = getLanternCountedState(b);
        const issueA = isFaultIssueState(stateA) ? 1 : 0;
        const issueB = isFaultIssueState(stateB) ? 1 : 0;
        return (
          issueB - issueA ||
          String(getLanternDisplayId(a)).localeCompare(String(getLanternDisplayId(b)))
        );
      })
      .slice(0, 5);

    return { areas, groups, lanterns: lanternMatches };
  }, [lanterns, parliaments, searchQuery]);

  const rawStats = useMemo(() => {
    const total = selectedGroupLanterns.length;
    const canonical = overviewSummary?.status_counts;

    if (!selectedParliamentData && !selectedGroup && parliaments.length > 0) {
      const agg = parliaments.reduce(
        (acc, p) => {
          acc.total += Number(p.nodeCount || p.operationalStats?.total || 0);
          acc.on += Number(p.online || p.operationalStats?.on || 0);
          acc.off += Number(p.operationalStats?.off || 0);
          acc.issues += Number(p.issues || p.operationalStats?.issues || 0);
          acc.offline += Number(p.offline || p.operationalStats?.offline || 0);
          acc.critical += Number(p.operationalStats?.critical || 0);
          acc.lanternFault += Number(p.operationalStats?.lanternFault || 0);
          acc.supplyFault += Number(p.operationalStats?.supplyFault || 0);
          acc.dayBurner += Number(p.operationalStats?.dayBurner || 0);
          acc.nodeFault += Number(p.operationalStats?.nodeFault || 0);
          acc.sensorFault += Number(p.operationalStats?.sensorFault || 0);
          acc.assetFault += Number(p.operationalStats?.assetFault || 0);
          acc.blackoutLanterns += Number(p.operationalStats?.blackoutLanterns || 0);
          acc.pendingConfirmation += Number(p.operationalStats?.pendingConfirmation || 0);
          acc.unclassified += Number(p.operationalStats?.unclassified || 0);
          acc.freshTelemetry += Number(p.operationalStats?.freshTelemetry || 0);
          acc.offScheduled += Number(p.operationalStats?.offScheduled || 0);
          acc.offManualOverride += Number(p.operationalStats?.offManualOverride || 0);
          acc.onFault += Number(p.operationalStats?.onFault || 0);
          acc.offFault += Number(p.operationalStats?.offFault || 0);
          return acc;
        },
        {
          total: 0,
          on: 0,
          off: 0,
          issues: 0,
          offline: 0,
          critical: 0,
          lanternFault: 0,
          supplyFault: 0,
          underVoltage: 0,
          dayBurner: 0,
          nodeFault: 0,
          sensorFault: 0,
          assetFault: 0,
          blackoutLanterns: 0,
          pendingConfirmation: 0,
          unclassified: 0,
          freshTelemetry: 0,
          offScheduled: 0,
          offManualOverride: 0,
          onFault: 0,
          offFault: 0,
        },
      );

      const blackout = liveGroupSnapshots.filter((group) => group.blackout > 0).length;
      return {
        ...agg,
        // A city sum missing one area's reasons would be a wrong number, not
        // a partial one, so every area holding lanterns has to report them.
        offReasonsKnown: parliaments
          .filter((p) => Number(p.operationalStats?.total || 0) > 0)
          .every((p) => p.operationalStats.offReasonsKnown),
        blackout,
        noRecentHeartbeat: agg.offline,
        unknown: 0,
      };
    }

    if (!selectedParliamentData && !selectedGroup && canonical && typeof canonical === 'object') {
      const offline = Number(canonical.offline || 0);
      // See the note in the parliament branch: freshness no longer follows
      // from `offline`. `recent_heartbeats` is the snapshot's own count of
      // lanterns that reported inside the window.
      const cityTotal = Number(overviewSummary.total_lanterns || total);
      const freshTelemetry = Number.isFinite(Number(overviewSummary.recent_heartbeats))
        ? Number(overviewSummary.recent_heartbeats)
        : Math.max(0, cityTotal - offline);
      // The city's faults by operating state, as the area rollup counts them.
      const { onFault, offFault } = countFaultsByOperatingState(lanterns);
      return {
        total: cityTotal,
        on: Number(canonical.on || 0) + Number(canonical.dim || 0) + onFault,
        onFault,
        offFault,
        off: Number(canonical.off || 0),
        critical: Number(canonical.critical || 0),
        lanternFault: Number(canonical.lantern_fault || 0),
        supplyFault: Number(canonical.supply_fault || 0),
        underVoltage: Number(overviewSummary.warning_counts?.under_voltage || 0),
        dayBurner: Number(canonical.day_burner || 0),
        nodeFault: Number(canonical.node_fault || 0),
        sensorFault: Number(canonical.sensor_fault || 0),
        assetFault: Number(canonical.asset_fault || 0),
        blackoutLanterns: Number(canonical.blackout || 0),
        pendingConfirmation: Number(canonical.pending_confirmation || 0),
        unclassified: Number(canonical.unclassified || 0),
        ...(readOffReasonCounts(overviewSummary.off_reason_counts) || {}),
        offReasonsKnown: Boolean(readOffReasonCounts(overviewSummary.off_reason_counts)),
        blackout: liveGroupSnapshots.filter((group) => group.blackout > 0).length,
        freshTelemetry,
        noRecentHeartbeat: Math.max(0, cityTotal - freshTelemetry),
        offline,
        unknown: 0,
        issues:
          Number(canonical.critical || 0) +
          Number(canonical.lantern_fault || 0) +
          Number(canonical.supply_fault || 0) +
          Number(canonical.day_burner || 0) +
          Number(canonical.node_fault || 0) +
          Number(canonical.sensor_fault || 0) +
          Number(canonical.asset_fault || 0),
      };
    }
    const blackout = liveGroupSnapshots
      .filter((group) => {
        if (
          selectedParliamentData &&
          normalizeName(group.parlimen || '') !== normalizeName(selectedParliamentData.name)
        )
          return false;
        if (!selectedGroup) return true;
        return normalizeMatchName(group.name) === normalizeMatchName(selectedGroup);
      })
      .reduce((sum, group) => sum + Number(group.blackout || 0), 0);

    // The selected area's header is the same aggregate its full-map row shows.
    // `operationalStats` is built from the canonical breakdown for both scopes
    // (see the parliaments memo), so this is one number read twice rather than
    // two numbers that have to be reconciled. Group views still calculate from
    // their explicitly scoped device rows below.
    if (selectedParliamentData && !selectedGroup) {
      const parliamentStats = selectedParliamentData.operationalStats;
      if (parliamentStats?.total || selectedParliamentData.nodeCount) {
        return { ...parliamentStats, blackout };
      }
    }

    // For a selected parliament, calculate the header from the same scoped
    // device rows used by its group cards and map.
    const counts = {
      total,
      on: 0,
      off: 0,
      critical: 0,
      lanternFault: 0,
      supplyFault: 0,
      underVoltage: 0,
      dayBurner: 0,
      nodeFault: 0,
      sensorFault: 0,
      assetFault: 0,
      blackoutLanterns: 0,
      pendingConfirmation: 0,
      unclassified: 0,
      blackout,
      freshTelemetry: 0,
      noRecentHeartbeat: 0,
      offline: 0,
      unknown: 0,
      issues: 0,
      offScheduled: 0,
      offManualOverride: 0,
      offOutOfService: 0,
      onFault: 0,
      offFault: 0,
      // The rows carry off_reason only from an API that also sends the
      // counts, and the unpacker drops the nulls, so the rows cannot say.
      offReasonsKnown: Boolean(readOffReasonCounts(overviewSummary?.off_reason_counts)),
    };
    selectedGroupLanterns.forEach((lantern) => {
      const state = getLanternCountedState(lantern);
      // ON or OFF by operating state, a faulty lantern by whether it is lit;
      // its fault is counted again below.
      const isLit = getLanternOperatingState(lantern) === 'ON';
      if (!isLit) {
        const offReason = getLanternOffReason(lantern);
        if (offReason === OFF_REASON_SCHEDULED) counts.offScheduled += 1;
        else if (offReason === OFF_REASON_MANUAL_OVERRIDE) counts.offManualOverride += 1;
        else if (offReason === OFF_REASON_OUT_OF_SERVICE) counts.offOutOfService += 1;
        else if (offReason === OFF_REASON_FAULT) counts.offFault += 1;
      }
      if (isLit) counts.on += 1;
      else counts.off += 1;
      // A fault reported by hand counts as one detected (6 Nov).
      const hasFault = isFaultIssueState(state) || hasReportedFault(lantern);
      if (isLit && hasFault) counts.onFault += 1;
      if (state === 'CRITICAL') counts.critical += 1;
      else if (state === 'LANTERN_FAULT') counts.lanternFault += 1;
      else if (state === 'SUPPLY_FAULT') counts.supplyFault += 1;
      else if (state === 'DAY_BURNER') counts.dayBurner += 1;
      else if (state === 'NODE_FAULT') counts.nodeFault += 1;
      else if (state === 'SENSOR_FAULT') counts.sensorFault += 1;
      else if (state === 'ASSET_FAULT') counts.assetFault += 1;
      else if (state === 'BLACKOUT') counts.blackoutLanterns += 1;
      else if (state === 'PENDING_CONFIRMATION') counts.pendingConfirmation += 1;
      else if (state === 'INCOMPLETE_TELEMETRY') counts.unclassified += 1;
      if (getStreetlightRuleWarning(lantern)?.ruleId === 'R10') counts.underVoltage += 1;
      if (state === 'OFFLINE') counts.offline += 1;
      if (state === 'UNKNOWN') counts.unknown += 1;
      if (hasFault) counts.issues += 1;
      if (isFreshTelemetry(lantern)) counts.freshTelemetry += 1;
    });
    counts.noRecentHeartbeat = total - counts.freshTelemetry;
    return counts;
  }, [
    lanterns,
    liveGroupSnapshots,
    overviewSummary,
    parliaments,
    selectedGroup,
    selectedGroupLanterns,
    selectedParliamentData,
  ]);

  // Every branch above reports `off` from a different source (a parliament
  // rollup, the city status_counts, or a pass over the scoped device rows).
  // Project scheduled ON/DIM away before 19:00, then derive OFF so the
  // displayed operating buckets still partition the registered total.
  const stats = useMemo(
    () => {
      // Before the timetable starts, any ordinary ON/DIM is projected to OFF.
      // The only exceptions are faults the current reading says are lit.
      const projected =
        isWithinDayBurnerWindow() || isBeforeEveningSwitchOn()
          ? { ...rawStats, on: Number(rawStats.onFault || 0) }
          : rawStats;
      const off = countOperationalOff(projected);
      return {
        ...projected,
        off,
        // Split after the projection, because the lanterns it just moved into
        // OFF need a reason too. Null leaves the OFF rows showing a dash.
        offBreakdown: projected.offReasonsKnown ? splitOperationalOff({ ...projected, off }) : null,
      };
    },
    // controlClock's tick re-runs the time-dependent operating projection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controlClock, rawStats],
  );

  return {
    detailedMapLanterns,
    displayedMapLanternByFeatureId,
    displayedMapLanterns,
    getGroundLanternPosition,
    isFullMapLanternDetailScope,
    isSharedPoleMark,
    lanternHexScope,
    lanternSelectionFeatureIds,
    lanternStructures,
    searchResults,
    selectedParliamentGroups,
    shouldBuildDetailedLanterns,
    stats,
  };
}
