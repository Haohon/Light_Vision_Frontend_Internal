import { asArray } from '../../../api/client';
import { buildMapDetailOverviewQueryKey, prefetchMapDetailOverview } from '../liveMapOverviewQuery';
import { buildParliamentSummaryIndex } from '../parliamentSummary';
import {
  calculateBBox,
  getLanternResolvedParliamentKey,
  getParliamentName,
  normalizeName,
} from '../lanternAreas';
import { countOperationalOff, getParliamentColor, isConnectivityOnlyState } from '../mapConstants';
import { getGroupName, normalizeGroupName } from '../lanternIdentity';
import {
  getLanternCountedState,
  getLanternOperatingState,
  getLanternPositionIndexAxes,
  isFaultIssueState,
} from '../lanternStateInfo';
import { getLanternPosition } from '../geometry/index.js';
import { DEVICE_LANTERN, DEVICE_NODE, getDeviceFault, hasReportedFault } from '../stateDimensions';
import { getStreetlightRuleWarning } from '../../../utils/streetlightRulePresentation';
import {
  isBeforeEveningSwitchOn,
  isFreshTelemetry,
  isWithinDayBurnerWindow,
} from '../../../utils/lanternStatus';
import { normalizeLanternOverview } from '../mapData';
import { readOffReasonCounts } from '../offReasons';
import { rememberLanternPositions } from '../lanternPositionCache';
import { resolveHistoricalRequestDate } from '../historicalNight';
import { runWhenIdle } from './useDeferredUntilIdle';
import { useEffect, useMemo, useRef } from 'react';
import useHistoricalAreaState from './useHistoricalAreaState';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useParliamentData({
  bootstrapOverview,
  bootstrapParliamentBreakdown,
  controlClock,
  geoJsonData,
  historicalDate,
  historicalHour,
  historicalLanternView,
  historicalMapStatuses,
  historicalMinute,
  historicalStepMinutes,
  isHistoricalMode,
  isMapReady,
  lanterns,
  overviewSummary,
  overviewZones,
  queryClient,
  selectedHistoricalGroup,
  selectedParliament,
  selectionFetchInFlightRef,
  setHistoricalLanternView,
  setHistoricalMapStatuses,
  usesHistoricalSnapshot,
}) {
  const hasBackgroundPrefetchedParliamentsRef = useRef(false);

  // See parliamentSummary.js: the city breakdown is the sole authority for
  // per-area counts, so an area reports the same ON/OFF/FAULT figures whether
  // it is being read from the full-map list or from its own drilled-in header.
  // The scoped summary only fills areas the city snapshot has not reported.
  const parliamentSummaryByKey = useMemo(
    () =>
      buildParliamentSummaryIndex({
        cityRows: bootstrapParliamentBreakdown,
        scopedRows: overviewSummary?.parliament_breakdown,
        normalizeKey: normalizeName,
      }),
    [bootstrapParliamentBreakdown, overviewSummary?.parliament_breakdown],
  );

  // The same fallback for group cards. Per parliament this is one source or the
  // other and never a mix, so a scoped snapshot can never leave stale groups
  // behind for the parliament it does cover.
  const bootstrapZones = bootstrapOverview?.zones;
  const effectiveOverviewZones = useMemo(() => {
    const zoneParliamentKey = (zone) =>
      normalizeName(zone?.parlimen || zone?.parliament || zone?.region || '');
    const scopedKeys = new Set();
    overviewZones.forEach((zone) => {
      const key = zoneParliamentKey(zone);
      if (key) scopedKeys.add(key);
    });
    const fallbackZones = asArray(bootstrapZones).filter((zone) => {
      const key = zoneParliamentKey(zone);
      return key && !scopedKeys.has(key);
    });
    if (!fallbackZones.length) return overviewZones;
    return [...overviewZones, ...fallbackZones];
  }, [bootstrapZones, overviewZones]);

  const parliaments = useMemo(() => {
    if (!geoJsonData?.features) return [];
    const holdScheduledOn = isWithinDayBurnerWindow() || isBeforeEveningSwitchOn();
    const parliamentFeatures = geoJsonData.features;
    const parliamentKeys = new Set(
      parliamentFeatures.map((feature) => normalizeName(getParliamentName(feature))),
    );
    const nodesByParliament = new globalThis.Map();
    lanterns.forEach((lantern) => {
      let parliamentKey = normalizeName(
        lantern.parlimen || lantern.parliament || lantern.region || '',
      );
      if (!parliamentKey || parliamentKey === 'UNKNOWN' || !parliamentKeys.has(parliamentKey)) {
        parliamentKey = getLanternResolvedParliamentKey(lantern, parliamentFeatures);
      }
      if (parliamentKey && parliamentKey !== 'UNKNOWN') {
        const nodes = nodesByParliament.get(parliamentKey) || [];
        nodes.push(lantern);
        nodesByParliament.set(parliamentKey, nodes);
      }
    });

    const zonesByParliament = new globalThis.Map();
    effectiveOverviewZones.forEach((zone) => {
      const zoneKey = normalizeName(zone.parlimen || zone.parliament || zone.region || '');
      if (!zoneKey) return;
      const existing = zonesByParliament.get(zoneKey);
      if (existing) existing.push(zone);
      else zonesByParliament.set(zoneKey, [zone]);
    });

    return parliamentFeatures
      .map((feature) => {
        const name = getParliamentName(feature);
        const key = normalizeName(name);
        const bbox = feature._bbox || calculateBBox(feature);
        feature._bbox = bbox;
        const nodes = nodesByParliament.get(key) || [];
        const groupsByName = new globalThis.Map();
        const operationalStats = {
          total: nodes.length,
          on: 0,
          off: 0,
          critical: 0,
          lanternFault: 0,
          supplyFault: 0,
          // Warnings are counted apart from issues: a warned lantern is still
          // counted under its own ON/OFF state, so adding this to `issues`
          // would put under-voltage back among the faults it just left.
          underVoltage: 0,
          dayBurner: 0,
          nodeFault: 0,
          sensorFault: 0,
          assetFault: 0,
          // Lanterns whose own state is BLACKOUT. Distinct from `blackout`
          // elsewhere in this file, which counts affected *groups*; mixing the
          // two into the panel's Site issue row would add groups to lanterns.
          blackoutLanterns: 0,
          pendingConfirmation: 0,
          unclassified: 0,
          freshTelemetry: 0,
          noRecentHeartbeat: 0,
          offline: 0,
          unknown: 0,
          issues: 0,
          // Why the OFF lanterns are off (see offReasons.js). Only the canonical
          // breakdown below carries them; without it they stay unknown.
          offScheduled: 0,
          offManualOverride: 0,
          offReasonsKnown: false,
          // Faulty lanterns by their operating state (user rule 2026-10-13: ON
          // and OFF count every lantern, a faulty one by whether it is lit, and
          // Fault counts it again as health). The API's breakdown counts faults
          // in neither ON nor OFF, so these are what turn its figures into
          // operating ones: `onFault` joins its ON, and `offFault` is the OFF
          // breakdown's "Off with a fault". Counted from the faults the browser
          // holds -- every one, since the city bootstrap carries all of them.
          onFault: 0,
          offFault: 0,
        };
        let online = 0;
        let issues = 0;
        nodes.forEach((node) => {
          const state = getLanternCountedState(node);
          const isLit = getLanternOperatingState(node) === 'ON';
          // A fault reported by hand counts as one detected (6 Nov).
          const hasFault = isFaultIssueState(state) || hasReportedFault(node);
          if (isLit) online += 1;
          if (hasFault) issues += 1;

          if (isLit) operationalStats.on += 1;
          else operationalStats.off += 1;
          if (hasFault && isLit) operationalStats.onFault += 1;
          if (hasFault && !isLit) operationalStats.offFault += 1;
          if (state === 'CRITICAL') operationalStats.critical += 1;
          else if (state === 'LANTERN_FAULT') operationalStats.lanternFault += 1;
          else if (state === 'SUPPLY_FAULT') operationalStats.supplyFault += 1;
          else if (state === 'DAY_BURNER') operationalStats.dayBurner += 1;
          else if (state === 'NODE_FAULT') operationalStats.nodeFault += 1;
          else if (state === 'SENSOR_FAULT') operationalStats.sensorFault += 1;
          else if (state === 'ASSET_FAULT') operationalStats.assetFault += 1;
          else if (state === 'BLACKOUT') operationalStats.blackoutLanterns += 1;
          else if (state === 'PENDING_CONFIRMATION') operationalStats.pendingConfirmation += 1;
          else if (state === 'INCOMPLETE_TELEMETRY') operationalStats.unclassified += 1;
          if (getStreetlightRuleWarning(node)?.ruleId === 'R10') operationalStats.underVoltage += 1;
          if (state === 'OFFLINE') operationalStats.offline += 1;
          if (state === 'UNKNOWN') operationalStats.unknown += 1;
          if (hasFault) operationalStats.issues += 1;
          if (isFreshTelemetry(node)) operationalStats.freshTelemetry += 1;

          const groupName = getGroupName(node);
          const groupKey = normalizeGroupName(groupName);
          const group = groupsByName.get(groupKey) || {
            name: groupName,
            parliamentName: name,
            devices: [],
            total: 0,
            on: 0,
            off: 0,
            issues: 0,
            // Lantern fault + Node fault only: the left panel's Fault share
            // (user, 10 Nov: "only include node fault and lantern fault,
            // others not contribute"). Site issues stay in `issues`.
            deviceFaults: 0,
            onFault: 0,
            offline: 0,
          };
          group.devices.push(node);
          group.total += 1;
          // ON or OFF by operating state, so every lantern is in one of the two,
          // and a fault is counted again under issues (see onFault above).
          // `offline` is still counted, as connectivity, because it orders the
          // group list.
          if (isLit) group.on += 1;
          else group.off += 1;
          if (hasFault) group.issues += 1;
          const deviceFault = getDeviceFault(node);
          if (deviceFault === DEVICE_LANTERN || deviceFault === DEVICE_NODE)
            group.deviceFaults += 1;
          if (hasFault && isLit) group.onFault += 1;
          if (isConnectivityOnlyState(state)) group.offline += 1;
          groupsByName.set(groupKey, group);
        });
        let offline = nodes.length - online;
        operationalStats.noRecentHeartbeat = nodes.length - operationalStats.freshTelemetry;

        const matchingZones = zonesByParliament.get(key) || [];
        const canonical = parliamentSummaryByKey.get(key);
        const canonicalTotal = Number(canonical?.total_lanterns || 0);
        // The city overview only transfers issue-scoped points, so `nodes` is a
        // handful of fault markers here -- not the parliament. Any counter
        // derived from that sample undercounts every lantern the payload does
        // not carry, which is how the area badge came to report fewer issues
        // than the same area's drill-in (the drill-in counts the full scoped
        // snapshot). Treat these rows as authoritative only once they actually
        // cover the parliament, using the same 50% coverage test the header
        // applies in `stats`, so the badge and the header can never end up
        // reading from different sources for the same area.
        const hasScopedDeviceRows =
          nodes.length > 0 && (canonicalTotal === 0 || nodes.length >= canonicalTotal * 0.5);

        if (matchingZones.length > 0) {
          matchingZones.forEach((zone) => {
            const groupName =
              zone.zone_name ||
              zone.blackout_group_id ||
              zone.group_id ||
              zone.jalan ||
              'Unassigned group';
            const groupKey = normalizeGroupName(groupName);
            const groupTotal = Number(zone.total || zone.total_lanterns || 0);
            const groupOn = holdScheduledOn
              ? 0
              : Number(zone.on || zone.on_count || 0) + Number(zone.dim || 0);
            const groupOff = Number(zone.off || zone.off_count || 0);
            const groupIssues =
              Number(zone.power_loss || zone.critical || 0) +
              Number(zone.supply_fault || 0) +
              Number(zone.faulty || zone.lantern_fault || 0) +
              Number(zone.day_burner || 0) +
              Number(zone.node_fault || 0) +
              Number(zone.sensor_fault || 0) +
              Number(zone.asset_fault || 0);
            const groupOffline = Number(zone.offline || zone.offline_count || 0);

            const existing = groupsByName.get(groupKey);
            const hasLoadedDevices =
              hasScopedDeviceRows && Boolean(existing?.devices && existing.devices.length > 0);
            // Once the scoped telemetry-22 rows are loaded, every visible count
            // must be derived from that exact V2-classified snapshot. Zone
            // counters are a lightweight bootstrap only; they intentionally do
            // not contain every normal OFF row.
            groupsByName.set(groupKey, {
              name: groupName,
              parliamentName: name,
              devices: existing?.devices || [],
              total: hasLoadedDevices ? existing.total : groupTotal,
              // The zone counts no fault as ON; the group's lit faults are
              // among the fault rows the browser already holds.
              on: hasLoadedDevices ? existing.on : groupOn + Number(existing?.onFault || 0),
              off: hasLoadedDevices ? existing.off : groupOff,
              issues: hasLoadedDevices ? existing.issues : groupIssues,
              // Before the area's lanterns are in: the zone's lantern, node
              // and sensor faults (a sensor fault is the lantern's, 6 Nov).
              deviceFaults: hasLoadedDevices
                ? existing.deviceFaults
                : Number(zone.faulty || zone.lantern_fault || 0) +
                  Number(zone.node_fault || 0) +
                  Number(zone.sensor_fault || 0),
              offline: hasLoadedDevices ? existing.offline : groupOffline,
            });
          });
        }

        // Whether or not this parliament's device rows are loaded, its counters
        // come from the canonical breakdown. The scoped rows the browser holds
        // are re-classified client-side against a heartbeat freshness window, so
        // counting them here produced a second, disagreeing answer that appeared
        // only after drilling in - the `1 ON` that became `0 ON` on click. The
        // rows still drive the markers and the group cards;
        // they no longer redefine how many lanterns are ON.
        if (canonical) {
          const counts = canonical.status_counts || {};
          // Keep the old resilience: if a breakdown row somehow carries no total,
          // loaded device rows are a better answer than zero.
          operationalStats.total = Number(
            canonical.total_lanterns || (hasScopedDeviceRows ? nodes.length : 0),
          );
          operationalStats.on =
            (holdScheduledOn ? 0 : Number(counts.on || 0) + Number(counts.dim || 0)) +
            operationalStats.onFault;
          operationalStats.off = Number(counts.off || 0);
          // The stored operating state (lanternStateService) when the API sends
          // it. Before the switch-on, only lit fault points remain ON.
          if (
            canonical.operating_counts &&
            Number.isFinite(Number(canonical.operating_counts.ON))
          ) {
            operationalStats.on = holdScheduledOn
              ? operationalStats.onFault
              : Number(canonical.operating_counts.ON || 0);
            operationalStats.off = Number(canonical.operating_counts.OFF || 0);
          }
          operationalStats.critical = Number(counts.critical || 0);
          operationalStats.lanternFault = Number(counts.lantern_fault || 0);
          operationalStats.supplyFault = Number(counts.supply_fault || 0);
          operationalStats.dayBurner = Number(counts.day_burner || 0);
          operationalStats.nodeFault = Number(counts.node_fault || 0);
          operationalStats.sensorFault = Number(counts.sensor_fault || 0);
          operationalStats.assetFault = Number(counts.asset_fault || 0);
          operationalStats.pendingConfirmation = Number(counts.pending_confirmation || 0);
          operationalStats.unclassified = Number(counts.unclassified || 0);
          operationalStats.offline = Number(counts.offline || 0);
          // Freshness is its own axis now and cannot be derived from `offline`:
          // a lantern that stopped reporting is counted under the state it last
          // held (ON, OFF or a fault), not under offline, so `total - offline`
          // would report almost the whole fleet as fresh. The snapshot resolves
          // and sends both counts; fall back to the freshness of the loaded
          // rows rather than to arithmetic that no longer holds.
          operationalStats.freshTelemetry = Number.isFinite(Number(canonical.fresh_count))
            ? Number(canonical.fresh_count)
            : nodes.filter((node) => isFreshTelemetry(node)).length;
          operationalStats.noRecentHeartbeat = Math.max(
            0,
            operationalStats.total - operationalStats.freshTelemetry,
          );
          operationalStats.issues = Number(
            canonical.issues ||
              operationalStats.critical +
                operationalStats.lanternFault +
                operationalStats.supplyFault +
                operationalStats.dayBurner +
                operationalStats.nodeFault +
                operationalStats.sensorFault +
                operationalStats.assetFault,
          );
          const offReasons = readOffReasonCounts(canonical.off_reason_counts);
          if (offReasons) Object.assign(operationalStats, offReasons, { offReasonsKnown: true });
          online = operationalStats.on;
          offline = operationalStats.offline;
          issues = operationalStats.issues;
        } else if (!hasScopedDeviceRows && matchingZones.length > 0) {
          operationalStats.total = matchingZones.reduce(
            (sum, zone) => sum + Number(zone.total || 0),
            0,
          );
          operationalStats.on =
            (holdScheduledOn
              ? 0
              : matchingZones.reduce(
                  (sum, zone) => sum + Number(zone.on || 0) + Number(zone.dim || 0),
                  0,
                )) + operationalStats.onFault;
          operationalStats.off = matchingZones.reduce(
            (sum, zone) => sum + Number(zone.off || 0),
            0,
          );
          operationalStats.offline = matchingZones.reduce(
            (sum, zone) => sum + Number(zone.offline || 0),
            0,
          );
          operationalStats.issues = matchingZones.reduce(
            (sum, zone) =>
              sum +
              Number(zone.power_loss || 0) +
              Number(zone.supply_fault || 0) +
              Number(zone.faulty || 0) +
              Number(zone.day_burner || 0) +
              Number(zone.node_fault || 0) +
              Number(zone.sensor_fault || 0),
            0,
          );
          online = operationalStats.on;
          offline = operationalStats.offline;
          issues = operationalStats.issues;
        }

        // Whichever branch above supplied the counts, OFF is the remainder of ON,
        // so ON and OFF always add up to the area's lantern total, with silent
        // and dark faulty lanterns inside OFF rather than beside it.
        operationalStats.off = countOperationalOff(operationalStats);

        // Group rows get the same treatment, and they need it more: until the
        // scoped device rows arrive their counts come from the zone bootstrap,
        // whose `off` deliberately carries only lanterns it saw reported OFF --
        // not the normal unlit majority. Reading it directly is what made every
        // group in a freshly opened area show `0 0 0` under a subtitle saying it
        // has 473 lanterns. Derived, a group is complete from the first paint,
        // with no wait for the scoped snapshot.
        const groups = [...groupsByName.values()]
          .map((group) => ({ ...group, off: countOperationalOff(group) }))
          .sort(
            (a, b) => b.issues - a.issues || b.offline - a.offline || a.name.localeCompare(b.name),
          );

        return {
          key,
          name,
          color: getParliamentColor(key),
          feature,
          bbox,
          nodes,
          groups,
          operationalStats,
          nodeCount: canonical
            ? Number(canonical.total_lanterns || 0)
            : nodes.length || operationalStats.total,
          online,
          off: operationalStats.off,
          offline,
          issues,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    // controlClock is not read here: its tick re-runs the time-dependent
    // operating states (switch-on, schedule) these counts are built from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlClock, effectiveOverviewZones, geoJsonData, lanterns, parliamentSummaryByKey]);

  const selectedParliamentData = useMemo(
    () => parliaments.find((p) => p.key === selectedParliament) || null,
    [parliaments, selectedParliament],
  );

  // The lantern view belongs to one area; the picked rows carry over from the
  // city into an area (as the live map's do) and end with the Historical tab.
  useEffect(() => {
    setHistoricalLanternView(false);
  }, [isHistoricalMode, selectedParliament, setHistoricalLanternView]);
  useEffect(() => {
    if (!isHistoricalMode) setHistoricalMapStatuses([]);
  }, [isHistoricalMode, setHistoricalMapStatuses]);
  const historicalArea = useHistoricalAreaState({
    enabled: isHistoricalMode,
    requestDate: resolveHistoricalRequestDate(historicalDate, historicalHour),
    operationDate: historicalDate,
    hour: historicalHour,
    minute: historicalMinute,
    stepMinutes: historicalStepMinutes,
    parliament: selectedParliamentData?.name || null,
    group: selectedHistoricalGroup,
    lanternView: historicalLanternView && Boolean(selectedParliamentData),
    filters: historicalMapStatuses,
  });
  const showsHistoricalLanterns =
    isHistoricalMode && historicalLanternView && Boolean(selectedParliamentData);
  const showsHistoricalLanternToggle = isHistoricalMode && Boolean(selectedParliamentData);
  const historicalPanelDateLabel = useMemo(() => {
    const parsed = Date.parse(`${historicalDate}T12:00:00+08:00`);
    return Number.isFinite(parsed)
      ? new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kuala_Lumpur',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }).format(parsed)
      : historicalDate;
  }, [historicalDate]);

  // Warm every area's full detail snapshot once per session, in the
  // background, well after the click that would need it. Without this, a
  // parliament that hasn't been hovered/clicked yet has nothing cached, so
  // selecting it blanks the lantern glow layer for the backend detail fetch
  // (see selectParliament / suppressLanternsDuringParliamentTransition
  // below). The history here is worth keeping: this once staggered one request
  // every 600ms, which was wrong -- the backend's per-parliament reads do not
  // meaningfully contend, so 600ms * 11 of pure gap time bought nothing. It
  // then fired all eleven at once, which finished the sweep fastest (~3.7s,
  // bounded by the slowest single response) but optimised the wrong number:
  // sweep completion, not the latency of the one click the operator actually
  // makes. Eleven parallel requests can fill every connection the browser
  // allows, putting that click at the back of the queue. What matters is that
  // a click lands on cached data, so the sweep now starts sooner and runs a
  // few lanes wide, leaving connections free throughout.
  /*
   * The sweep is keyed on the parliament KEY LIST, not on `parliaments`.
   *
   * `parliaments` is rebuilt whenever `lanterns`, the overview zones or the
   * summary index change -- so on every snapshot commit, every 30s poll and
   * every selection. Depending on the array itself meant this effect was torn
   * down and re-run constantly, and its cleanup sets `cancelled = true`, which
   * stops the sweep mid-flight. `hasBackgroundPrefetchedParliamentsRef` then
   * refused to restart it, by design, so the sweep died for the rest of the
   * session at the FIRST overview commit -- typically a second or two in,
   * having warmed at most the three areas its lanes had already started.
   *
   * That is why a first click on an area still waited on the network: the
   * warm cache and the position index that are supposed to make it instant
   * were never filled. The membership of this list is fixed by the boundary
   * file and changes once, from empty to eleven, so this signature is stable
   * across everything above and the sweep now runs to completion.
   */
  const parliamentKeySignature = useMemo(
    () => parliaments.map((parliament) => parliament.key).join('|'),
    [parliaments],
  );

  useEffect(() => {
    if (hasBackgroundPrefetchedParliamentsRef.current) return undefined;
    const keys = parliamentKeySignature ? parliamentKeySignature.split('|') : [];
    if (usesHistoricalSnapshot || !keys.length) return undefined;
    // Nothing before the map itself exists. Both of these settle once, early,
    // so the run-once guard below is still only ever armed a single time --
    // see the KEY LIST note above for why that matters.
    if (!isMapReady) return undefined;
    hasBackgroundPrefetchedParliamentsRef.current = true;
    let cancelled = false;
    // Start immediately rather than waiting for idle. These are network
    // requests; the only CPU in the sweep is normalizeLanternOverview, which
    // prefetchMapDetailOverview already defers to idle itself. Waiting for
    // idle cost up to the 4s timeout on exactly the load where the main
    // thread is busiest -- a cold start -- which is precisely when a click is
    // most likely to land before any area is warm.
    //
    // Bounded to a few at a time, though, and that is a deliberate change
    // from firing all eleven at once. A browser allows about six connections
    // per origin, so a full-width sweep can put the operator's own click
    // behind every one of them. Leaving headroom costs the sweep a couple of
    // seconds and guarantees the click that matters is never queued.
    /*
     * One lane, starting after the operator has had the map to themselves.
     *
     * Measured 2026-09-18 against staging: a scoped parliament snapshot is
     * 0.8-4.5 MB and costs the API **2.8-3.9s** to build, so the sweep is
     * eleven of those. Three lanes meant a click landed behind three of them
     * at the database, not merely on a busy connection pool -- and the numbers
     * are not close. Time from clicking BANDAR TUN RAZAK to its full 5,152
     * lanterns being drawn:
     *
     *   clicked after the sweep had finished .................  2.6s
     *   clicked 1.5s after load, mid-sweep ................... 35.9s
     *
     * The sweep exists to make that click fast, and at three lanes from a
     * standing start it was doing the exact opposite for the first half-minute
     * of every session -- which is precisely when the first click happens.
     * So: yield the opening seconds entirely, then trickle. The sweep takes
     * longer to finish and that is the right trade, for the same reason the
     * note above gives -- what matters is the latency of the one click the
     * operator actually makes, not sweep completion.
     *
     * The comment beside selectParliament's fetch branch rules out the other
     * lever (cancelling a query a mounted observer depends on) and points
     * here instead: "lower SWEEP_CONCURRENCY or delay the sweep's start".
     * This is both.
     */
    const SWEEP_CONCURRENCY = 1;
    const SWEEP_START_DELAY_MS = 4000;
    const POSITION_INDEX_SLICE = 800;
    const queue = [...keys];

    // As each area lands, record its coordinates in the position index. This
    // is what makes the FIRST click on an area instant too, not just a return
    // visit: within a few seconds of load every parliament can paint its own
    // network from local storage. Deferred to idle and done one area at a
    // time, because it walks that area's points and then writes a few hundred
    // KB synchronously -- neither belongs on a frame the camera is using.
    const indexPositions = (key) =>
      runWhenIdle(() => {
        if (cancelled) return;
        const payload = queryClient.getQueryData(buildMapDetailOverviewQueryKey(key));
        if (!payload) return;
        // Memoized per payload object in mapData, so this is the same result the
        // prefetch already computed rather than a second unpack.
        const points = normalizeLanternOverview(payload)?.points;
        if (!points?.length) return;
        const entries = [];
        // A slice per idle callback: one area in one go was a ~400 ms task
        // (26 Oct, headless), and a click landing in it waited that long.
        const indexSlice = (start) => {
          if (cancelled) return;
          const end = Math.min(points.length, start + POSITION_INDEX_SLICE);
          for (let index = start; index < end; index += 1) {
            const point = points[index];
            const position = getLanternPosition(point);
            if (!position) continue;
            entries.push({
              lon: position[0],
              lat: position[1],
              // Both state tokens, not toOperationalStatus's collapse of them: the
              // index has to be able to repaint each fault's own sprite over the
              // disc colour the display axis gives it, not just a red dot. See the
              // format note in lanternPositionCache.
              ...getLanternPositionIndexAxes(point),
            });
          }
          if (end < points.length) runWhenIdle(() => indexSlice(end));
          else rememberLanternPositions(key, entries);
        };
        indexSlice(0);
      });

    // Yield to the operator. SWEEP_CONCURRENCY leaves connections free, but
    // "free" is not the same as "first": a click landing mid-sweep still
    // queues behind lanes already carrying multi-MB responses, and that wait
    // is exactly the window where the area shows its faults and nothing else.
    // A lane about to start a new request stands down instead while the
    // selection's own fetch is outstanding.
    const SWEEP_YIELD_POLL_MS = 200;
    const waitForSelectionIdle = () =>
      !cancelled && selectionFetchInFlightRef.current > 0
        ? new Promise((resolve) => {
            window.setTimeout(() => resolve(waitForSelectionIdle()), SWEEP_YIELD_POLL_MS);
          })
        : Promise.resolve();

    const runNext = () => {
      if (cancelled) return Promise.resolve();
      return waitForSelectionIdle().then(() => {
        if (cancelled) return undefined;
        const key = queue.shift();
        if (!key) return undefined;
        return prefetchMapDetailOverview(queryClient, key)
          .then(() => indexPositions(key))
          .catch(() => {})
          .then(runNext);
      });
    };
    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      for (let lane = 0; lane < SWEEP_CONCURRENCY; lane += 1) void runNext();
    }, SWEEP_START_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [
    isMapReady,
    parliamentKeySignature,
    queryClient,
    usesHistoricalSnapshot,
    selectionFetchInFlightRef,
  ]);

  return {
    historicalArea,
    historicalPanelDateLabel,
    parliamentSummaryByKey,
    parliaments,
    selectedParliamentData,
    showsHistoricalLanternToggle,
    showsHistoricalLanterns,
  };
}
