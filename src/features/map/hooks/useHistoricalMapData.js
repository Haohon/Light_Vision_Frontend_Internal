import { EMPTY_ARRAY, emptyFeatureCollection } from '../mapViewSettings';
import {
  HISTORICAL_ISSUE_COLORS,
  HISTORICAL_ISSUE_LABELS,
  buildHistoricalGroupHierarchy,
  historicalFeatureGroupId,
  historicalFeatureState,
  historicalRetainedColor,
  isHistoricalFaultState,
  isWithinHistoricalGeometryBounds,
  matchesHistoricalFaultType,
  padHistoricalGeometryBounds,
} from '../historicalHierarchy';
import {
  HISTORICAL_OPERATION_START_HOUR,
  getHistoricalCursorTime,
  getHistoricalCursorWindowEnd,
  isStandingAtHistoricalCursor,
} from '../historicalNight';
import { STATE_FILTER_LABELS } from '../stateDimensions';
import { asArray } from '../../../api/client';
import { buildIssueAreaGeoJson } from '../mapGeoJson';
import {
  buildLanternMarkPositions,
  buildRoadSegments,
  getLanternPosition,
} from '../geometry/index.js';
import { buildLanternStructureParts, buildLanternStructures } from '../lanternStructures';
import { formatHistoricalWindowLabel } from '../historicalMapView';
import { getDeviceBounds, normalizeName } from '../lanternAreas';
import { historicalStateInfoOf } from '../historicalStateDimensions';
import { useCallback, useEffect, useMemo } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useHistoricalMapData({
  activeIssueColorFilter,
  focusedIssueArea,
  historicalArea,
  historicalDate,
  historicalHour,
  historicalLanternQuery,
  historicalMapQuery,
  historicalMapStatuses,
  historicalMinute,
  historicalStepMinutes,
  historicalViewport,
  historicalWindow,
  isHistoricalLanternZoom,
  isHistoricalMode,
  liveIssueAreaBaselineBins,
  roadsGeoJson,
  selectedHistoricalFaultType,
  selectedHistoricalGroup,
  selectedHistoricalLantern,
  selectedParliamentData,
  setIsLanternDetailExpanded,
  setSelectedHistoricalLantern,
}) {
  // The snapshot endpoint returns one row per lantern but truncates at 4000, so
  // the fault-only issue map stays the authority for *which* lanterns had an
  // issue. The snapshot is joined onto it purely to enrich each fault with the
  // full telemetry of its last heartbeat inside the reviewed hour.
  // The hour's dataset is now selection-scoped, so it can hold every fault in
  // the city. The hex bars want all of it (that is what makes their count
  // stable), but the 3D poles are close-up detail: building thousands of them
  // for lanterns nowhere near the camera is pure cost. This padded on-screen
  // box limits the geometry without touching the counts.
  const historicalGeometryBounds = useMemo(
    () => padHistoricalGeometryBounds(historicalViewport),
    [historicalViewport],
  );

  // A selected group is an explicit request for those lanterns, so it lifts the
  // zoom gate the browse view needs: the set is one group, not a city. Keeping
  // this as one flag matters for more than readability -- the records memo
  // depends on it rather than on `isHistoricalLanternZoom`, so the zoom-mode
  // flip that fires when the camera settles at the group cannot invalidate the
  // memo and rebuild every pole exactly as the animation ends.
  const historicalLanternsVisible = isHistoricalLanternZoom || Boolean(selectedHistoricalGroup);

  const historicalSnapshotByIdentity = useMemo(() => {
    const snapshot = historicalLanternQuery.data;
    const index = new globalThis.Map();
    if (
      !snapshot ||
      Number(snapshot.hour) !== Number(historicalHour) ||
      snapshot.date !== historicalDate
    )
      return index;
    asArray(snapshot.data?.features).forEach((feature) => {
      const props = feature.properties || {};
      [props.id, props.lantern_id, props.node_id, props.eui64].forEach((key) => {
        const identity = String(key ?? '').trim();
        if (identity) index.set(identity, props);
      });
    });
    return index;
  }, [historicalDate, historicalHour, historicalLanternQuery.data]);

  // Groups in the selected area that actually had a fault in the reviewed hour.
  // Built from the same response the map draws, so the list and the markers can
  // never disagree about which groups were affected.
  // Sub-hour resolution, done locally. The endpoint only serves whole hours
  // (verified: every sub-hour parameter is ignored), but each record in the
  // hour carries `confirmed_at`, so a 15- or 30-minute position can be
  // resolved from the response already in hand -- no extra request, and the
  // hour stays cached across all four positions inside it.
  //
  // Cumulative, not a bucket: the payload is what was STANDING during the
  // hour, most of it confirmed long before the hour began, so the test is
  // "confirmed at or before the cursor" (see isStandingAtHistoricalCursor).
  const historicalCursorFeatures = useMemo(() => {
    const features = asArray(historicalMapQuery.data?.data?.features);
    // The API cuts the window itself now (23 Oct): narrow only while a wider
    // response -- the hour held on screen as the window loads -- stands in.
    const servedSpan = Number(historicalMapQuery.data?.span) || 60;
    if (!features.length || servedSpan <= historicalStepMinutes) {
      return features;
    }
    const cursorEnd = getHistoricalCursorWindowEnd(
      historicalDate,
      historicalHour,
      historicalMinute,
      historicalStepMinutes,
    );
    if (cursorEnd === null) return features;
    return features.filter((feature) =>
      isStandingAtHistoricalCursor(feature.properties, cursorEnd),
    );
  }, [
    historicalDate,
    historicalHour,
    historicalMapQuery.data,
    historicalMinute,
    historicalStepMinutes,
  ]);

  const historicalGroupHierarchy = useMemo(() => {
    if (!isHistoricalMode || !selectedParliamentData) {
      return { groups: EMPTY_ARRAY, totalIssues: 0, bounds: null };
    }
    if (
      historicalMapQuery.data?.hour !== undefined &&
      Number(historicalMapQuery.data.hour) !== Number(historicalHour)
    ) {
      return { groups: EMPTY_ARRAY, totalIssues: 0, bounds: null };
    }
    if (
      historicalWindow.span &&
      Number(historicalMapQuery.data?.span) === historicalWindow.span &&
      Number(historicalMapQuery.data?.minute) !== historicalWindow.minute
    ) {
      return { groups: EMPTY_ARRAY, totalIssues: 0, bounds: null };
    }
    return buildHistoricalGroupHierarchy(historicalCursorFeatures, {
      parliamentName: selectedParliamentData.name,
      faultType: selectedHistoricalFaultType,
    });
  }, [
    historicalHour,
    historicalWindow,
    historicalCursorFeatures,
    historicalMapQuery.data,
    isHistoricalMode,
    selectedHistoricalFaultType,
    selectedParliamentData,
  ]);

  // The reviewed hour's blackout groups in the selected area, each with the
  // critical faults inside it (s5-api historicalHourBlackoutGroups).
  const historicalBlackoutGroups = useMemo(() => {
    const data = historicalMapQuery.data;
    if (!isHistoricalMode || !Array.isArray(data?.blackout_groups)) return EMPTY_ARRAY;
    if (data.hour !== undefined && Number(data.hour) !== Number(historicalHour)) return EMPTY_ARRAY;
    if (!selectedParliamentData) return data.blackout_groups;
    return data.blackout_groups.filter(
      (group) => normalizeName(group.parlimen || '') === normalizeName(selectedParliamentData.name),
    );
  }, [historicalHour, historicalMapQuery.data, isHistoricalMode, selectedParliamentData]);

  const historicalLanternRecords = useMemo(() => {
    if (!isHistoricalMode || !historicalLanternsVisible) return [];
    if (
      historicalMapQuery.data?.hour !== undefined &&
      Number(historicalMapQuery.data.hour) !== Number(historicalHour)
    )
      return [];

    const lanternFeatures = historicalCursorFeatures;
    if (!lanternFeatures.length) return [];

    const isTypeFiltered = Boolean(
      selectedHistoricalFaultType && selectedHistoricalFaultType !== 'ALL_FAULTS',
    );

    const geometryBounds = historicalGeometryBounds;
    const records = [];
    lanternFeatures.forEach((feature, index) => {
      const props = feature.properties || {};
      if (props.kind === 'aggregate') return;
      if (selectedParliamentData && !focusedIssueArea) {
        const parliamentName = props.parliament || props.parlimen || props.PARLIMEN || props.region;
        if (normalizeName(parliamentName) !== normalizeName(selectedParliamentData.name)) return;
      }
      // Drilled into a group: only that group's faulty lanterns are on the map.
      if (selectedHistoricalGroup && historicalFeatureGroupId(props) !== selectedHistoricalGroup)
        return;

      const center = feature.geometry?.coordinates;
      const lon = Number(Array.isArray(center) ? center[0] : props.lon);
      const lat = Number(Array.isArray(center) ? center[1] : props.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;

      // Off-screen lanterns get no pole geometry. Skipped while a group is
      // selected: that geometry is committed before the camera flies to it
      // (paint-then-fly), so the group is legitimately still off-screen.
      if (!selectedHistoricalGroup && !isWithinHistoricalGeometryBounds(geometryBounds, lon, lat))
        return;

      const status = String(props.status || props.final_status || '').toUpperCase();
      const state = historicalFeatureState(props);
      const isFaultState = isHistoricalFaultState(state);

      // The historical review is a fault investigation surface: only lanterns
      // that actually had an issue during the hour are placed on the map. This
      // also keeps the pole geometry to the handful of records that matter
      // instead of every lantern the snapshot returned.
      if (!isFaultState) return;
      if (isTypeFiltered && !matchesHistoricalFaultType(props, selectedHistoricalFaultType)) return;

      const identity = String(
        props.id || props.lantern_id || props.node_id || props.eui64 || '',
      ).trim();
      const snapshotRow = identity ? historicalSnapshotByIdentity.get(identity) : null;

      records.push({
        // Telemetry first, fault classification last: the issue map is the
        // authority on what went wrong, the snapshot on what was measured.
        ...snapshotRow,
        ...props,
        // Keys the shared pole builder reads to group arms onto one pole and
        // to face each arm along its road.
        lat,
        lon,
        pole_id: props.pole_id && props.pole_id !== 'default' ? props.pole_id : '',
        group_id: props.group_id || props.parlimen || '',
        historical_index: index,
        state,
        status,
        is_fault: true,
        label:
          props.fault_label ||
          props.label ||
          HISTORICAL_ISSUE_LABELS[state] ||
          HISTORICAL_ISSUE_LABELS[status] ||
          status,
        color: props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316',
        // A fault the lantern was latched into while reporting nothing inside
        // the reviewed hour. It stays on the map -- going quiet does not
        // clear a fault -- and is drawn in a muted version of its own fault
        // colour so a carried-over fault is distinguishable from one the hour
        // actually observed.
        telemetry_fresh: props.telemetry_fresh !== false,
        display_color:
          props.telemetry_fresh === false
            ? historicalRetainedColor(props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316')
            : props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316',
        lantern_id: props.lantern_id || props.node_id || props.eui64 || 'Historical lantern',
        power: props.pwr ?? props.power ?? null,
        voltage: props.vrms ?? props.voltage ?? null,
        source: props.source || 'historical',
        sampled_at: props.last_heartbeat_at || props.sampled_at || null,
      });
    });
    return records;
  }, [
    focusedIssueArea,
    historicalHour,
    historicalCursorFeatures,
    historicalMapQuery.data,
    historicalGeometryBounds,
    historicalLanternsVisible,
    historicalSnapshotByIdentity,
    isHistoricalMode,
    selectedHistoricalFaultType,
    selectedHistoricalGroup,
    selectedParliamentData,
  ]);

  const historicalRecordByIdentity = useMemo(() => {
    const index = new globalThis.Map();
    historicalLanternRecords.forEach((record) => {
      [record.id, record.lantern_id, record.node_id, record.eui64].forEach((key) => {
        const identity = String(key ?? '').trim();
        if (identity && !index.has(identity)) index.set(identity, record);
      });
    });
    return index;
  }, [historicalLanternRecords]);

  // The reviewed operational day as absolute bounds. HISTORICAL_OPERATION_START_HOUR
  // is 18:00 and the offset is fixed (+08:00, no DST in Malaysia), so this is
  // the same window the rail spans and the same one the night reports use.
  const historicalNightWindow = useMemo(() => {
    const hour = String(HISTORICAL_OPERATION_START_HOUR).padStart(2, '0');
    const startMs = Date.parse(`${historicalDate}T${hour}:00:00.000+08:00`);
    if (!Number.isFinite(startMs)) return { startMs: null, endMs: null };
    return { startMs, endMs: startMs + 24 * 60 * 60 * 1000 };
  }, [historicalDate]);

  // Everything the shared lantern drawer cannot derive itself when the record
  // describes a past hour rather than the live present.
  const historicalDrawerContext = useMemo(() => {
    if (!selectedHistoricalLantern) return null;
    const state = String(selectedHistoricalLantern.state || 'UNKNOWN').toUpperCase();
    return {
      label: 'Historical Lantern',
      windowLabel: formatHistoricalWindowLabel(
        historicalMapQuery.data?.window || historicalLanternQuery.data?.window,
        historicalDate,
        historicalHour,
      ),
      stateInfo: {
        state,
        displayLabel: HISTORICAL_ISSUE_LABELS[state] || state.replace(/_/g, ' '),
      },
      /*
       * The operational window the status timeline draws: 18:00 on the
       * selected date to 18:00 the next day, MYT. Taken from the operation
       * date rather than from the reviewed hour, so scrubbing the rail moves
       * the amber cursor across one band instead of re-basing the band under
       * it -- the whole point of a 24-hour review is that it does not change
       * when you step through it.
       */
      windowStartMs: historicalNightWindow.startMs,
      windowEndMs: historicalNightWindow.endMs,
      cursorMs: getHistoricalCursorTime(historicalDate, historicalHour, historicalMinute),
      ruleId: selectedHistoricalLantern.rule_id || null,
      // ON / OFF / UNKNOWN / LIFECYCLE as the lantern view classified that
      // hour; absent for a lantern opened from the hex bars' fault poles.
      operatingState: selectedHistoricalLantern.historical_operating_state || null,
      faultLabel: selectedHistoricalLantern.fault_label || selectedHistoricalLantern.label || null,
      // A fault the lantern was still latched into while sending nothing in
      // the reviewed window. It is kept on the map -- silence does not clear
      // a fault -- so the card has to say which of the two it is looking at.
      telemetryLabel:
        selectedHistoricalLantern.telemetry_fresh === false
          ? 'Hour snapshot · fault retained, no heartbeat in the reviewed window'
          : 'Hour snapshot · last heartbeat in the reviewed window',
    };
  }, [
    historicalDate,
    historicalHour,
    historicalMinute,
    historicalNightWindow,
    historicalLanternQuery.data,
    historicalMapQuery.data,
    selectedHistoricalLantern,
  ]);

  // A record describes one hour. When the reviewed hour (or the fault filter)
  // changes, re-resolve the open drawer against the new record set and close it
  // if that lantern no longer had an issue.
  useEffect(() => {
    // An empty index means the poles are simply not built at this zoom, which
    // is not a reason to drop a drawer the operator opened deliberately.
    if (!historicalRecordByIdentity.size) return;
    setSelectedHistoricalLantern((current) => {
      if (!current) return current;
      const identity = String(current.id || current.lantern_id || current.node_id || '');
      const next = historicalRecordByIdentity.get(identity);
      if (!next) return null;
      if (next === current) return current;
      return { ...next, last_heartbeat_at: next.last_heartbeat_at || next.sampled_at || null };
    });
  }, [historicalRecordByIdentity, setSelectedHistoricalLantern]);

  const openHistoricalLanternDetails = useCallback(
    (record) => {
      if (!record) return;
      setSelectedHistoricalLantern({
        ...record,
        // The generic drawer helpers resolve "last seen" from these keys.
        last_heartbeat_at: record.last_heartbeat_at || record.sampled_at || null,
      });
      setIsLanternDetailExpanded(true);
    },
    [setIsLanternDetailExpanded, setSelectedHistoricalLantern],
  );

  // A lantern of the Historical lantern view or list, in the shape the drawer's
  // historical context reads: its state at that hour and the rule behind it.
  const openHistoricalAreaLantern = useCallback(
    (record) => {
      if (!record) return;
      const info = historicalStateInfoOf(record);
      openHistoricalLanternDetails({
        ...record,
        id: record.identity_key,
        lon: record.lng,
        parlimen: selectedParliamentData?.name || null,
        state: info.state,
        fault_label: info.state === record.operating ? null : info.displayLabel,
        telemetry_fresh: Boolean(record.fresh),
        historical_operating_state: record.operating,
      });
    },
    [openHistoricalLanternDetails, selectedParliamentData],
  );

  // Road-facing bearings, exactly as the live 3D lanterns are oriented.
  const historicalRoadSegments = useMemo(() => {
    if (!historicalLanternRecords.length || !roadsGeoJson) return [];
    return buildRoadSegments(roadsGeoJson, getDeviceBounds(historicalLanternRecords));
  }, [historicalLanternRecords, roadsGeoJson]);

  // The historical map draws the same marks as the live one: recorded
  // coordinates, stacks fanned by the same rule, poles built around them.
  const historicalLanternMarks = useMemo(
    () => buildLanternMarkPositions(historicalLanternRecords),
    [historicalLanternRecords],
  );
  const getHistoricalMarkPosition = useCallback(
    (record) => historicalLanternMarks.get(record) || getLanternPosition(record),
    [historicalLanternMarks],
  );

  const historicalIssueLantern3dGeoJson = useMemo(() => {
    // These polygons feed layers with minzoom HISTORICAL_LANTERN_MIN_ZOOM.
    // Avoid generating several polygons per lantern while the user is browsing
    // the hourly overview bars.
    if (!historicalLanternRecords.length) return emptyFeatureCollection;

    const structures = buildLanternStructures(
      historicalLanternRecords,
      historicalRoadSegments,
      {},
      { positionOf: getHistoricalMarkPosition },
    );

    const toProperties = (record) => ({
      id:
        record.id ||
        record.lantern_id ||
        record.node_id ||
        record.eui64 ||
        `historical-${record.historical_index}`,
      array_index: record.historical_index,
      state: record.state,
      status: record.status,
      reported_state: record.reported_state || null,
      is_fault: record.is_fault,
      label: record.label,
      color: record.display_color || record.color,
      fault_color: record.color,
      telemetry_fresh: record.telemetry_fresh !== false,
      lantern_id: record.lantern_id,
      node_id: record.node_id || null,
      eui64: record.eui64 || record.node_id || null,
      group_id: record.group_id || null,
      parlimen: record.parlimen || record.parliament || null,
      lat: record.lat,
      lon: record.lon,
      power: record.power,
      voltage: record.voltage,
      source: record.source,
      sampled_at: record.sampled_at,
      has_heartbeat: record.has_heartbeat ?? null,
    });

    const features = structures.flatMap((structure) =>
      buildLanternStructureParts(
        structure,
        toProperties(structure.devices[0].device),
        ({ device }) => toProperties(device),
      ),
    );

    return { type: 'FeatureCollection', features };
  }, [getHistoricalMarkPosition, historicalLanternRecords, historicalRoadSegments]);

  // A small ground light/shadow footprint makes the historical pole feel
  // anchored to the road surface, matching the live map's close-up treatment.
  // Keep this as a point source rather than adding another polygon per pole so
  // it remains inexpensive for large historical snapshots.
  const historicalIssueLanternShadowGeoJson = useMemo(() => {
    if (!historicalLanternRecords.length) return emptyFeatureCollection;
    const features = historicalLanternRecords.flatMap((record, index) => {
      const position = getHistoricalMarkPosition(record);
      if (!position) return [];
      return [
        {
          type: 'Feature',
          id: record.id || record.lantern_id || record.node_id || `historical-shadow-${index}`,
          geometry: { type: 'Point', coordinates: position },
          properties: {
            id:
              record.id ||
              record.lantern_id ||
              record.node_id ||
              record.eui64 ||
              `historical-${index}`,
            array_index: record.historical_index ?? index,
            lantern_id: record.lantern_id || null,
            node_id: record.node_id || null,
            eui64: record.eui64 || record.node_id || null,
            state: record.state,
            color: record.display_color || record.color || '#f97316',
            telemetry_fresh: record.telemetry_fresh !== false,
          },
        },
      ];
    });
    return { type: 'FeatureCollection', features };
  }, [getHistoricalMarkPosition, historicalLanternRecords]);

  const historicalIssueAreaGeoJson = useMemo(() => {
    if (!isHistoricalMode || !liveIssueAreaBaselineBins || !selectedHistoricalFaultType) {
      return emptyFeatureCollection;
    }
    // Drilled into a group, the camera sits above this layer's maxzoom
    // (HISTORICAL_LANTERN_MIN_ZOOM + 0.5), so the bars cannot be seen. Skipping
    // the hex rebinning entirely takes the largest recompute out of the commit
    // that precedes the flight, and the operator is looking at individual
    // lanterns at that point rather than at density.
    if (selectedHistoricalGroup) return emptyFeatureCollection;
    // A panel row picked: the bars are that row's lanterns at this hour (user,
    // 2026-10-20), from the same classified records the row counts.
    if (historicalMapStatuses.length) {
      if (!historicalArea.matches) return emptyFeatureCollection;
      const label = historicalMapStatuses
        .map((token) => STATE_FILTER_LABELS[token] || token)
        .join(' · ');
      return buildIssueAreaGeoJson(
        {
          type: 'FeatureCollection',
          features: historicalArea.matches
            .filter(
              (record) =>
                Number.isFinite(Number(record.lng)) && Number.isFinite(Number(record.lat)),
            )
            .map((record) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [Number(record.lng), Number(record.lat)] },
              properties: { issueState: historicalStateInfoOf(record).state },
            })),
        },
        45,
        null,
        liveIssueAreaBaselineBins,
        activeIssueColorFilter,
        { acceptAnyState: true, label },
      );
    }
    if (
      historicalMapQuery.data?.hour !== undefined &&
      Number(historicalMapQuery.data.hour) !== Number(historicalHour)
    ) {
      return emptyFeatureCollection;
    }
    const sourceFeatures = historicalCursorFeatures;
    const nonAggregateFeatures = sourceFeatures.filter((feature) => {
      if (feature.properties?.kind === 'aggregate') return false;

      if (selectedParliamentData && !focusedIssueArea) {
        const parliamentName =
          feature.properties?.parliament ||
          feature.properties?.parlimen ||
          feature.properties?.PARLIMEN ||
          feature.properties?.region;
        if (normalizeName(parliamentName) !== normalizeName(selectedParliamentData.name)) {
          return false;
        }
      }

      const state = historicalFeatureState(feature.properties);
      if (selectedHistoricalFaultType === 'ALL_FAULTS') {
        return [
          'CRITICAL',
          'BLACKOUT',
          'SUPPLY_FAULT',
          'LANTERN_FAULT',
          'DAY_BURNER',
          'SENSOR_FAULT',
          'NODE_FAULT',
          'ASSET_FAULT',
        ].includes(state);
      }
      return matchesHistoricalFaultType(feature.properties, selectedHistoricalFaultType);
    });
    // Blackout's lanterns are Critical Faults inside a group; their columns
    // are binned as Blackout.
    const areaFeatures =
      selectedHistoricalFaultType === 'BLACKOUT'
        ? nonAggregateFeatures.map((feature) => ({
            ...feature,
            properties: { ...feature.properties, issueState: 'BLACKOUT' },
          }))
        : nonAggregateFeatures;

    const allowedStates =
      selectedHistoricalFaultType === 'ALL_FAULTS'
        ? [
            'CRITICAL',
            'BLACKOUT',
            'SUPPLY_FAULT',
            'LANTERN_FAULT',
            'DAY_BURNER',
            'SENSOR_FAULT',
            'NODE_FAULT',
            'ASSET_FAULT',
          ]
        : [selectedHistoricalFaultType];

    return buildIssueAreaGeoJson(
      { type: 'FeatureCollection', features: areaFeatures },
      45,
      allowedStates,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter,
    );
  }, [
    historicalArea.matches,
    historicalCursorFeatures,
    historicalMapQuery.data,
    historicalHour,
    historicalMapStatuses,
    isHistoricalMode,
    liveIssueAreaBaselineBins,
    activeIssueColorFilter,
    selectedParliamentData,
    selectedHistoricalFaultType,
    selectedHistoricalGroup,
    focusedIssueArea,
  ]);

  const historicalAffectedLanterns = useMemo(
    () =>
      historicalIssueAreaGeoJson.features.reduce(
        (total, feature) => total + Number(feature.properties?.count || 0),
        0,
      ),
    [historicalIssueAreaGeoJson],
  );

  return {
    historicalAffectedLanterns,
    historicalBlackoutGroups,
    historicalCursorFeatures,
    historicalDrawerContext,
    historicalGroupHierarchy,
    historicalIssueAreaGeoJson,
    historicalIssueLantern3dGeoJson,
    historicalIssueLanternShadowGeoJson,
    historicalRecordByIdentity,
    openHistoricalAreaLantern,
    openHistoricalLanternDetails,
  };
}
