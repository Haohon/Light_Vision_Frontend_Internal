import {
  MAP_LAST_STATUS_RETENTION_MS,
  getMapLastKnownLanternDisplayState,
} from '../lanternStateInfo';
import { OVERVIEW_RECONCILE_DELAY_MS } from '../mapViewSettings';
import { STALE_HEARTBEAT_SECONDS, isLanternHeartbeatStale } from '../lanternDetailsFormat';
import { asArray } from '../../../api/client';
import { deriveFreshBlackoutGroups } from '../confirmedBlackoutZones';
import {
  getGroupName,
  getLanternDisplayId,
  getLanternIdentityKeys,
  isDeviceInGroup,
  isSelmosDevice,
  normalizeMatchName,
} from '../lanternIdentity';
import {
  getHeartbeatTimeMs,
  isRecordFreshForDisplay,
  nextEveningSwitchBoundaryMs,
  nextMorningResetMs,
  selectNewerHeartbeatSnapshot,
} from '../../../utils/lanternStatus';
import { getLanternPosition } from '../geometry/index.js';
import { getLanternResolvedParliamentKey, normalizeName } from '../lanternAreas';
import { isConnectivityOnlyState } from '../mapConstants';
import { useEffect, useMemo, useRef } from 'react';

const CITY_CACHE_SCOPE = '\u0000city';
const EMPTY_VISIBLE_CACHE = Object.freeze({ entries: new globalThis.Map(), devices: [] });
// Kuala Lumpur's 11 areas, the city view and a spare.
const MAX_CACHED_SCOPES = 13;

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useVisibleLanterns({
  appliedOverviewPointsRef,
  applyOverviewSnapshot,
  bootstrapOverview,
  geoJsonData,
  hasDetailOverview,
  lanterns,
  mapHeartbeats,
  mapMovingRef,
  overview,
  overviewIncidents,
  overviewSummary,
  overviewZones,
  parliaments,
  searchQuery,
  selectedGroup,
  selectedParliamentData,
  usesHistoricalSnapshot,
  visualSelectedParliament,
}) {
  const mapHeartbeatIndexCacheRef = useRef({ rows: [], byIdentity: new globalThis.Map() });
  // One cache per area shown (and one for the city view), not one for
  // whatever is on screen now. A single cache was replaced wholesale by every
  // area switch, so going back to an area rebuilt all of its map records, and
  // every per-record cache downstream (state, issue, pole keys, GeoJSON
  // features -- all WeakMaps keyed on these objects) missed with them. Kept per
  // area, a return visit hands back the same objects and those caches hit.
  const mapVisibleLanternCacheRef = useRef(new globalThis.Map());

  const filteredParliaments = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return parliaments;

    return parliaments.filter((p) => {
      // 1. Check if the Parliament name matches
      if (p.name.toLowerCase().includes(query)) return true;

      // 2. Check if any Group (Jalan) or Lantern ID inside this parliament matches
      return p.nodes.some((node) => {
        const lanternId = String(getLanternDisplayId(node)).toLowerCase();
        const groupName = String(getGroupName(node)).toLowerCase();
        return lanternId.includes(query) || groupName.includes(query);
      });
    });
  }, [parliaments, searchQuery]);

  const panelLanterns = useMemo(
    () => selectedParliamentData?.nodes || lanterns,
    [lanterns, selectedParliamentData],
  );
  const selectedGroupLanterns = useMemo(() => {
    if (!selectedGroup) return panelLanterns;
    const selectedGroupData = selectedParliamentData?.groups?.find(
      (group) => group.name === selectedGroup,
    );
    if (selectedGroupData?.devices) return selectedGroupData.devices;
    return panelLanterns.filter((device) => isDeviceInGroup(device, selectedGroup));
  }, [panelLanterns, selectedGroup, selectedParliamentData]);
  /*
   * Returns the devices to render AND whether they are the issue-only
   * fallback. The fallback is a legitimate transient -- it keeps this area's
   * faults on screen while its scoped snapshot loads -- but it is visually
   * identical to the failure this map has now hit several times (fault
   * sprites on bare ground, no glow, no shadows), and nothing downstream
   * could tell the two apart. Reporting it makes the state both visible to
   * the operator and recoverable; see the reconciliation effect.
   */
  const visibleLanternScope = useMemo(() => {
    // The area the map is CURRENTLY showing, which during a switch is the
    // one being flown to, not the one still recorded in `selectedParliament`.
    //
    // `selectedParliamentData` is keyed on `selectedParliament`, and that
    // commit is deferred to camera settle (pendingParliamentSelectionRef), so
    // between pressing area B and the camera settling it still resolves to
    // area A. Returning its nodes unconditionally drew A's whole lantern set
    // underneath B's boundary for the length of the flight -- the previous
    // area visibly "sticking" on screen after switching. Only trust it when
    // it is actually describing the area being shown.
    const isCurrentSelection =
      !visualSelectedParliament || selectedParliamentData?.key === visualSelectedParliament;
    if (isCurrentSelection && selectedParliamentData?.nodes?.length) {
      return { devices: selectedParliamentData.nodes, isIssueOnlyFallback: false };
    }
    // Start using the destination scope as soon as a parliament is pressed,
    // rather than waiting for the camera flight to commit `selectedParliament`.
    // The bootstrap issue points are enough to keep a visible glowing preview
    // on screen while the complete scoped snapshot is loading.
    if (visualSelectedParliament) {
      const targetName = normalizeName(visualSelectedParliament);
      const parliamentFeatures = geoJsonData?.features || [];
      const belongsToSelection = (device) => {
        let key = normalizeName(device.parlimen || device.parliament || device.region || '');
        if (!key || key === 'UNKNOWN') {
          key = getLanternResolvedParliamentKey(device, parliamentFeatures);
        }
        return key === targetName;
      };
      const scopedLanterns = lanterns.filter(belongsToSelection);
      if (scopedLanterns.length) return { devices: scopedLanterns, isIssueOnlyFallback: false };
      // The applied snapshot can be another parliament's scoped one, which
      // contains no rows for this selection at all. Fall back to the city
      // bootstrap's issue points so the map shows this parliament's live
      // problems immediately instead of nothing.
      return {
        devices: asArray(bootstrapOverview?.points).filter(belongsToSelection),
        isIssueOnlyFallback: true,
      };
    }
    return { devices: lanterns, isIssueOnlyFallback: false };
  }, [
    bootstrapOverview?.points,
    geoJsonData?.features,
    lanterns,
    selectedParliamentData,
    visualSelectedParliament,
  ]);

  const visibleLanterns = visibleLanternScope.devices;
  const isShowingIssueOnlyFallback = visibleLanternScope.isIssueOnlyFallback;
  /*
   * Whether the selected area is drawn from less than its full network: its
   * scoped snapshot has not arrived, the selection fell back to the city's
   * issue points, or the applied lantern list IS the city's issue-only
   * bootstrap (the selection's own nodes are then just its faults, so
   * nothing above can tell).
   *
   * A status or freshness filter must not run on such a list as if it were
   * the area. Reported 2026-10-12: "Fresh < 1h" drew 61CC and a test gateway
   * node (B0A604FFFE99B19C, which only the city list carries) instead of
   * Seputeh's 20 fresh lanterns -- the 19 lit-or-off ones are not faults, so
   * the issue-only list has none of them. displayedMapLanterns draws nothing
   * under a filter until the full network is in, and the badge says why.
   */
  const isAppliedIssueOnlyNetwork = Boolean(
    visualSelectedParliament &&
      bootstrapOverview?.points?.length &&
      appliedOverviewPointsRef.current === asArray(bootstrapOverview.points),
  );
  const isAreaNetworkPartial = Boolean(
    visualSelectedParliament &&
      !usesHistoricalSnapshot &&
      (!hasDetailOverview || isShowingIssueOnlyFallback || isAppliedIssueOnlyNetwork),
  );

  /*
  |--------------------------------------------------------------------------
  | Reconciliation guard: the scoped snapshot must end up on screen
  |--------------------------------------------------------------------------
  | Everything above is a state machine with a lot of doors into it -- the
  | click's own fetch, the `overview` effect, two camera-settle paths, a
  | session slot, a warm query, a deferred selection -- and the same bug has
  | now been fixed three times by covering one more of them. Each fix was
  | correct and none of them was complete, because the failure is not really
  | "this path forgot to commit": it is that with a camera flight, a 1.5s
  | heartbeat transition and a selection that can change again mid-flight,
  | there are orderings where the snapshot is handed off (into
  | pendingOverviewRef, or into an interrupted transition) and no remaining
  | path ever picks it back up. Switching areas repeatedly is exactly how you
  | hit them, which is what was reported.
  |
  | So rather than guess at the next missing door, this asserts the invariant
  | the operator actually cares about: if the scoped detail for the area on
  | screen EXISTS, the map has to be showing it. `appliedOverviewPointsRef`
  | already records what was last handed to setLanterns, so the check is a
  | reference comparison, not a diff.
  |
  | It never races the normal paths: it waits, it stands down while the camera
  | is still flying (that hold is deliberate -- committing thousands of points
  | mid-flight is what makes the zoom stutter), and it stops as soon as the
  | snapshot it is watching has landed. In the ordinary case it costs a few
  | timer wake-ups per selection and does nothing at all.
  */
  useEffect(() => {
    // Two stuck cases, while the area's own scoped snapshot is in hand:
    //  - the selection fell back to the city's issue points
    //    (isShowingIssueOnlyFallback), or
    //  - the applied lantern list is another snapshot altogether. The city's
    //    issue-only bootstrap lands first whenever the scoped query has no
    //    data for a moment (a refetch after every analytics query is reset,
    //    as an audience change does), and the scoped commit that follows is a
    //    transition the 1.5s heartbeat can keep pre-empting. Nothing flags
    //    it: the area's lantern list simply IS the issue points, so its rows
    //    and counts look whole. Reported 2026-10-12: "Fresh < 1h" drew two
    //    faults instead of the area's 19 fresh lanterns, and the Under-voltage
    //    row (counted from that list) had vanished.
    // The check is by reference: applyOverviewSnapshot records the points it
    // handed to setLanterns, and `lanterns` changes with them.
    if (!hasDetailOverview || !overview) return undefined;
    const isBehind = () => appliedOverviewPointsRef.current !== asArray(overview.points);
    if (!isShowingIssueOnlyFallback && !isBehind()) return undefined;

    let timer = 0;
    const reconcile = () => {
      // The camera holds commits while it flies; wait for it, then retry
      // rather than relying on another path to re-arm this.
      if (mapMovingRef.current) {
        timer = window.setTimeout(reconcile, OVERVIEW_RECONCILE_DELAY_MS);
        return;
      }
      if (!isShowingIssueOnlyFallback && !isBehind()) return;
      // Normal priority, like every other first reveal. A transition here
      // could be pre-empted by the 1.5s heartbeat exactly as the commit this
      // is recovering from may have been.
      applyOverviewSnapshot(overview);
    };
    timer = window.setTimeout(reconcile, OVERVIEW_RECONCILE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [
    applyOverviewSnapshot,
    hasDetailOverview,
    isShowingIssueOnlyFallback,
    lanterns,
    overview,
    appliedOverviewPointsRef,
    mapMovingRef,
  ]);

  // Group aggregates come from the server's complete canonical snapshot.
  // The fast bootstrap intentionally contains issue-only points, so deriving
  // denominators from browser points would briefly create false blackouts.
  const confirmedBlackoutByScope = useMemo(() => {
    const confirmedGroups = deriveFreshBlackoutGroups({
      incidents: overviewIncidents,
      points: lanterns,
      summary: overviewSummary,
      zones: overviewZones,
    });
    return new globalThis.Map(
      confirmedGroups.map((group) => [
        `${normalizeName(group.parlimen)}:${normalizeMatchName(group.name)}`,
        group,
      ]),
    );
  }, [lanterns, overviewIncidents, overviewSummary, overviewZones]);

  const liveGroupSnapshots = useMemo(() => {
    return overviewZones.map((zone) => {
      const critical = Number(zone.power_loss || zone.critical || 0);
      const faulty = Number(zone.faulty || zone.lantern_fault || 0);
      const supplyFault = Number(zone.supply_fault || 0);
      const dayBurner = Number(zone.day_burner || 0);
      const nodeFault = Number(zone.node_fault || 0);
      const sensorFault = Number(zone.sensor_fault || 0);
      const assetFault = Number(zone.asset_fault || 0);
      const total = Number(zone.total || zone.total_lanterns || 0);
      const name =
        zone.zone_name ||
        zone.blackout_group_id ||
        zone.group_id ||
        zone.jalan ||
        'Unassigned group';
      const parlimen = zone.parlimen || zone.parliament || 'Unknown';
      const confirmedBlackout = confirmedBlackoutByScope.get(
        `${normalizeName(parlimen)}:${normalizeMatchName(name)}`,
      );
      const blackout = confirmedBlackout ? 1 : 0;
      const blackoutAffected = Number(confirmedBlackout?.affected || 0);
      return {
        name,
        parlimen,
        jalan: zone.jalan || null,
        center: zone.center || null,
        severity: confirmedBlackout ? 'critical' : zone.severity || 'watch',
        total,
        fresh: Math.max(0, total - Number(zone.offline || 0)),
        on: Number(zone.on || 0) + Number(zone.dim || 0),
        off: Number(zone.off || 0),
        critical,
        faulty,
        supplyFault,
        dayBurner,
        nodeFault,
        sensorFault,
        assetFault,
        affected:
          critical + faulty + supplyFault + dayBurner + nodeFault + sensorFault + assetFault,
        blackout,
        blackoutAffected,
        blackoutRequired: total,
        blackoutLargestCluster: Number(confirmedBlackout?.largestCluster || 0),
        powerLoss: critical,
        latestUpdate: confirmedBlackout?.latestAt || zone.latest_update || null,
      };
    });
  }, [confirmedBlackoutByScope, overviewZones]);

  // The overview intentionally classifies >1h records as offline for active
  // KPIs. The shared daytime projection also prevents a retained night state
  // from being reused as ON after 09:00.
  const mapVisibleLanterns = useMemo(() => {
    const now = Date.now();
    const heartbeatRows = asArray(mapHeartbeats);
    const previousHeartbeatIndex = mapHeartbeatIndexCacheRef.current;
    let heartbeatByIdentity = previousHeartbeatIndex.byIdentity;
    if (heartbeatRows !== previousHeartbeatIndex.rows) {
      if (heartbeatRows.length === previousHeartbeatIndex.rows.length) {
        const changedIndexes = [];
        heartbeatRows.forEach((heartbeat, index) => {
          if (heartbeat !== previousHeartbeatIndex.rows[index]) changedIndexes.push(index);
        });
        changedIndexes.forEach((index) => {
          const previousHeartbeat = previousHeartbeatIndex.rows[index];
          getLanternIdentityKeys(previousHeartbeat).forEach((key) => {
            if (heartbeatByIdentity.get(key) === previousHeartbeat) {
              heartbeatByIdentity.delete(key);
            }
          });
        });
        changedIndexes.forEach((index) => {
          const heartbeat = heartbeatRows[index];
          getLanternIdentityKeys(heartbeat).forEach((key) => {
            heartbeatByIdentity.set(key, heartbeat);
          });
        });
      } else {
        heartbeatByIdentity = new globalThis.Map();
        heartbeatRows.forEach((heartbeat) => {
          getLanternIdentityKeys(heartbeat).forEach((key) => {
            heartbeatByIdentity.set(key, heartbeat);
          });
        });
      }
      mapHeartbeatIndexCacheRef.current = { rows: heartbeatRows, byIdentity: heartbeatByIdentity };
    }

    const cacheScope = visualSelectedParliament || CITY_CACHE_SCOPE;
    const cachesByScope = mapVisibleLanternCacheRef.current;
    const previousCache = cachesByScope.get(cacheScope) || EMPTY_VISIBLE_CACHE;
    // Entries are added to, never swapped out. During a flight the area shows
    // only its fault points; replacing the area's entries with that partial set
    // threw away the full network's records, and the landing rebuilt all of
    // them (Seputeh: 548 kept, 4,175 rebuilt, 181 ms). A record is still reused
    // only when its own device and heartbeat are unchanged (below).
    const nextEntries =
      previousCache === EMPTY_VISIBLE_CACHE ? new globalThis.Map() : previousCache.entries;
    const nextDevices = visibleLanterns.map((device, index) => {
      const identityKeys = getLanternIdentityKeys(device);
      const cacheKey = identityKeys[0] || `map-index:${index}`;
      const indexedHeartbeat = isSelmosDevice(device)
        ? null
        : identityKeys.map((key) => heartbeatByIdentity.get(key)).find(Boolean) || null;
      const heartbeat = selectNewerHeartbeatSnapshot(device, indexedHeartbeat);
      const previousEntry = previousCache.entries.get(cacheKey);
      if (
        previousEntry?.baseDevice === device &&
        previousEntry.heartbeat === heartbeat &&
        now < previousEntry.recheckAt
      ) {
        nextEntries.set(cacheKey, previousEntry);
        return previousEntry.mapDevice;
      }

      let nextDevice;
      if (isSelmosDevice(device)) {
        const mapStale = isLanternHeartbeatStale(device) || !isRecordFreshForDisplay(device);
        // A stale SELMOS record is resolved exactly like a stale native one:
        // its last-known state is retained. It used to be pinned to OFFLINE
        // outright, which is what made a silent SELMOS lantern read as OFF.
        nextDevice = {
          ...device,
          __mapStale: mapStale,
          __mapLastKnownState: getMapLastKnownLanternDisplayState(device),
        };
      } else if (!heartbeat) {
        const mapStale = isLanternHeartbeatStale(device) || !isRecordFreshForDisplay(device);
        nextDevice = {
          ...device,
          __mapStale: mapStale,
          __mapLastKnownState: mapStale
            ? getMapLastKnownLanternDisplayState({
                ...device,
                controller_status: undefined,
                availability_status: undefined,
              })
            : getMapLastKnownLanternDisplayState(device),
        };
      } else {
        const telemetry = Object.fromEntries(
          Object.entries(heartbeat).filter(([, value]) => value !== null && value !== undefined),
        );
        const mergedDevice = {
          ...device,
          ...telemetry,
          id: device.id ?? telemetry.id,
          lantern_id: device.lantern_id ?? telemetry.lantern_id,
          node_id: device.node_id ?? telemetry.node_id,
          eui64: device.eui64 ?? telemetry.eui64,
          lat: device.lat ?? device.latitude ?? telemetry.lat ?? telemetry.latitude,
          lng:
            device.lng ??
            device.lon ??
            device.longitude ??
            telemetry.lng ??
            telemetry.lon ??
            telemetry.longitude,
          lon:
            device.lon ??
            device.lng ??
            device.longitude ??
            telemetry.lon ??
            telemetry.lng ??
            telemetry.longitude,
          controller_status:
            telemetry.controller_status ||
            (telemetry.online === true ||
            String(telemetry.availability_status || '').toUpperCase() === 'ONLINE'
              ? 'online'
              : device.controller_status),
          // The overview snapshot is the classification authority. Realtime
          // telemetry refreshes the measurements shown next to a lantern, but
          // it must never replace the resolved status with a raw vendor token:
          // that feed keeps reporting states the rule engine has already
          // cleared, and letting it through here is what made the map contradict
          // the backend's own counters.
          status: device.status ?? telemetry.status,
          status_source: device.status_source,
          status_evaluated_at: device.status_evaluated_at,
        };
        const mapStale =
          isLanternHeartbeatStale(mergedDevice) || !isRecordFreshForDisplay(mergedDevice);
        const baseLastKnownState = mapStale
          ? getMapLastKnownLanternDisplayState({
              ...device,
              controller_status: undefined,
              availability_status: undefined,
            })
          : getMapLastKnownLanternDisplayState(device);
        const mergedLastKnownState = getMapLastKnownLanternDisplayState(mergedDevice);
        const mergedStateIsConnectivityOnly = isConnectivityOnlyState(mergedLastKnownState.state);
        nextDevice = {
          ...mergedDevice,
          __mapStale: mapStale,
          __mapLastKnownState:
            mergedStateIsConnectivityOnly && !isConnectivityOnlyState(baseLastKnownState.state)
              ? baseLastKnownState
              : mergedLastKnownState,
        };
      }

      const position = getLanternPosition(nextDevice) || [];
      const visualSignature = [
        nextDevice.__mapStale === true ? 1 : 0,
        nextDevice.__mapLastKnownState?.state || '',
        nextDevice.__mapLastKnownState?.displayLabel || '',
        position[0] ?? '',
        position[1] ?? '',
        nextDevice.visual_bearing ?? nextDevice.lantern_bearing ?? nextDevice.bearing ?? '',
      ].join('|');
      const heartbeatTime = getHeartbeatTimeMs(nextDevice);
      // Plus the morning reset, for the same reason as the classification
      // cache above: 09:00 changes a retained lit state on its own, and so do
      // 18:00 and 19:00 (the evening switch-on hold).
      const futureStateDeadlines = [
        ...(Number.isFinite(heartbeatTime)
          ? [
              heartbeatTime + STALE_HEARTBEAT_SECONDS * 1000,
              heartbeatTime + MAP_LAST_STATUS_RETENTION_MS,
            ]
          : []),
        nextMorningResetMs(now),
        nextEveningSwitchBoundaryMs(now),
      ].filter((deadline) => Number.isFinite(deadline) && deadline > now);
      const recheckAt = futureStateDeadlines.length
        ? Math.min(...futureStateDeadlines) + 50
        : Number.POSITIVE_INFINITY;
      const mapDevice =
        previousEntry?.baseDevice === device && previousEntry.visualSignature === visualSignature
          ? previousEntry.mapDevice
          : nextDevice;
      nextEntries.set(cacheKey, {
        baseDevice: device,
        heartbeat,
        mapDevice,
        recheckAt,
        visualSignature,
      });
      return mapDevice;
    });

    const devicesUnchanged =
      nextDevices.length === previousCache.devices.length &&
      nextDevices.every((device, index) => device === previousCache.devices[index]);
    const stableDevices = devicesUnchanged ? previousCache.devices : nextDevices;
    // Most recently used last; the oldest area is dropped past the cap.
    cachesByScope.delete(cacheScope);
    cachesByScope.set(cacheScope, { entries: nextEntries, devices: stableDevices });
    while (cachesByScope.size > MAX_CACHED_SCOPES) {
      cachesByScope.delete(cachesByScope.keys().next().value);
    }
    return stableDevices;
  }, [mapHeartbeats, visibleLanterns, visualSelectedParliament]);

  return {
    filteredParliaments,
    isAreaNetworkPartial,
    isShowingIssueOnlyFallback,
    liveGroupSnapshots,
    mapVisibleLanterns,
    panelLanterns,
    selectedGroupLanterns,
  };
}
