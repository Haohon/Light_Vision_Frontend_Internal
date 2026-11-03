import { EMPTY_ARRAY } from '../mapViewSettings';
import { OFF_REASON_LABELS } from '../offReasons';
import {
  STATE_FILTER,
  STATE_FILTER_LABELS,
  countStateDimensions,
  lifecycleOfReport,
} from '../stateDimensions';
import {
  blackoutZoneSignature,
  buildBlackoutZones,
  collectMemberPositions,
} from '../blackoutZones';
import { clusterBlackoutRows, clusterStartClock, getBlackoutClusters } from '../blackoutClusters';
import {
  getLatePowerOnGroups,
  latePowerOnGroupsInArea,
  latePowerOnGroupsInGroup,
  latePowerOnZoneInputs,
} from '../latePowerOnGroups';
import { describeDefaultProfile } from '../controlProfile';
import { getGroupName, getLanternDisplayId, isDeviceInGroup } from '../lanternIdentity';
import { getLanternCountedState, matchesAffectedStatus } from '../lanternStateInfo';
import { getLanternFreshness } from '../../../utils/lanternStatus';
import { getLanternPosition } from '../geometry/index.js';
import { listOpenFieldReports } from '../../../api/fieldReports';
import { normalizeName } from '../lanternAreas';
import { queryKeys } from '../../../query/queryKeys';
import { useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapPanelStats({
  activeOffReason,
  bootstrapOverview,
  controlClock,
  historicalBlackoutGroups,
  historicalCursorFeatures,
  isAreaNetworkPartial,
  isHistoricalMode,
  isIncidentMode,
  lanterns,
  liveGroupSnapshots,
  mapVisibleLanterns,
  matchesSelectedMapFilters,
  openDataSections,
  overviewSummary,
  panelLanterns,
  searchQuery,
  selectedAffectedRoad,
  selectedAffectedStatus,
  selectedFreshness,
  selectedGroup,
  selectedGroupLanterns,
  selectedMapStatuses,
  selectedParliamentData,
  selectedWarning,
  showsSiteIssueMarkers,
  stats,
  usesHistoricalSnapshot,
  visibleLanterns,
  visualSelectedParliament,
}) {
  /*
   * The right panel's lanterns: the map's own records for its scope -- the
   * objects the map filters test -- so every count in the panel is the set its
   * row shows (stateDimensions.js). The selected area's network, or in the
   * city view the city's fault points; a picked group narrows it.
   */
  const panelMapLanterns = useMemo(() => {
    if (!selectedGroup) return mapVisibleLanterns;
    return mapVisibleLanterns.filter((device) => isDeviceInGroup(device, selectedGroup));
  }, [mapVisibleLanterns, selectedGroup]);

  // Blackout groups from unexpected power cuts, which can span streets, come
  // first; a street's own blackout follows (blackoutClusters.js).
  const blackoutClusters = useMemo(() => getBlackoutClusters(overviewSummary), [overviewSummary]);
  const blackoutGroups = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    const streetBlackouts = liveGroupSnapshots
      .filter(
        (group) =>
          group.blackout > 0 &&
          (!selectedParlimenName ||
            normalizeName(group.parlimen || '') === normalizeName(selectedParlimenName)),
      )
      .sort(
        (a, b) =>
          b.blackout - a.blackout || b.powerLoss - a.powerLoss || a.name.localeCompare(b.name),
      );
    return [...clusterBlackoutRows(blackoutClusters, selectedParlimenName), ...streetBlackouts];
  }, [blackoutClusters, liveGroupSnapshots, selectedParliamentData]);

  // The outline round each blackout group's lanterns (GroupZoneLayers).
  // Live: the groups the Blackout Groups list shows, placed by the points
  // carrying their id -- the area snapshot and the city bootstrap, since the
  // city view has no area snapshot. Historical: the reviewed hour's groups,
  // placed by the rows the API filed under them at the cursor.
  const blackoutZonesCacheRef = useRef({ signature: null, zones: null });
  const blackoutZones = useMemo(() => {
    let groups = EMPTY_ARRAY;
    let positions = new globalThis.Map();
    let selectedId = null;
    if (isHistoricalMode) {
      groups = historicalBlackoutGroups.map((group) => ({
        id: group.id,
        name: group.name || 'Blackout',
        count: Number(
          group.critical_count ?? group.critical_lanterns?.length ?? group.member_count ?? 0,
        ),
        clock: clusterStartClock({ startedAt: group.started_at }),
        parlimen: group.parlimen || null,
        center: null,
      }));
      positions = collectMemberPositions(
        groups.map((group) => group.id),
        [historicalCursorFeatures],
        {
          groupOf: (feature) => feature.properties?.blackout_group_id,
          positionOf: (feature) => feature.geometry?.coordinates,
          keyOf: (feature) => feature.properties?.identity_key || feature.properties?.lantern_id,
        },
      );
    } else if (!isIncidentMode) {
      groups = blackoutGroups
        .filter((group) => group.kind === 'cluster')
        .map((group) => ({
          id: group.name,
          name: group.label,
          count: group.memberCount,
          clock: clusterStartClock(group),
          parlimen: group.parlimen,
          center: group.center,
        }));
      // Inside an area a blackout outline is a fault marker, so the first
      // layer leaves it out (user rule 2026-10-13: ON/OFF only until a fault
      // filter is picked). It comes back with Fault or Site issue -- a
      // blackout is a site issue -- or OFF's "Off with a fault", and the group
      // picked in the panel is always drawn.
      if (visualSelectedParliament && !showsSiteIssueMarkers) {
        groups = groups.filter((group) => group.id === selectedAffectedRoad);
      }
      // A group picked in the left list: only the blackout lanterns in it,
      // counted by them (user, 3 Nov).
      positions = collectMemberPositions(
        groups.map((group) => group.id),
        selectedGroup ? [panelMapLanterns] : [lanterns, bootstrapOverview?.points],
        {
          groupOf: (point) => point.blackout_cluster_id,
          positionOf: getLanternPosition,
          keyOf: (point) => point.identity_key || point.node_id || point.lantern_id,
        },
      );
      if (selectedGroup) {
        groups = groups
          .filter((group) => positions.get(group.id)?.length)
          .map((group) => ({ ...group, count: positions.get(group.id).length }));
      }
      selectedId = selectedAffectedRoad;
    }
    // A heartbeat that moves nothing keeps the same objects, so the sources
    // are not re-uploaded every refresh.
    const signature = blackoutZoneSignature(groups, positions, selectedId);
    const cached = blackoutZonesCacheRef.current;
    if (cached.zones && cached.signature === signature) return cached.zones;
    const zones = buildBlackoutZones(groups, positions, { selectedId });
    blackoutZonesCacheRef.current = { signature, zones };
    return zones;
  }, [
    blackoutGroups,
    bootstrapOverview?.points,
    historicalBlackoutGroups,
    historicalCursorFeatures,
    isHistoricalMode,
    isIncidentMode,
    lanterns,
    panelMapLanterns,
    selectedAffectedRoad,
    selectedGroup,
    showsSiteIssueMarkers,
    visualSelectedParliament,
  ]);

  // Late power ON groups (latePowerOnGroups.js): city-wide on the bootstrap's
  // summary, so the city view has them too; an area takes the groups any of
  // its lanterns is in.
  const latePowerOnGroups = useMemo(() => {
    const groups =
      getLatePowerOnGroups(bootstrapOverview?.summary) ?? getLatePowerOnGroups(overviewSummary);
    if (!groups) return null;
    const inArea = latePowerOnGroupsInArea(groups, selectedParliamentData?.name || null);
    // A group picked in the left list keeps only its own late lanterns, as
    // the panel's counts do.
    return selectedGroup
      ? latePowerOnGroupsInGroup(inArea, panelMapLanterns, getLanternPosition)
      : inArea;
  }, [
    bootstrapOverview?.summary,
    overviewSummary,
    panelMapLanterns,
    selectedGroup,
    selectedParliamentData,
  ]);

  // Their outline (GroupZoneLayers), only while Late power ON is the filter
  // (user, 2 Nov), and only on the live map: Historical has no groups yet.
  const showsLatePowerOnZones =
    !isHistoricalMode &&
    !isIncidentMode &&
    selectedMapStatuses.includes(STATE_FILTER.SITE_LATE_POWER_ON);
  const latePowerOnZonesCacheRef = useRef({ signature: null, zones: null });
  const latePowerOnZones = useMemo(() => {
    const { zones: groups, positions } = latePowerOnZoneInputs(
      showsLatePowerOnZones ? latePowerOnGroups || EMPTY_ARRAY : EMPTY_ARRAY,
    );
    const signature = blackoutZoneSignature(groups, positions, null);
    const cached = latePowerOnZonesCacheRef.current;
    if (cached.zones && cached.signature === signature) return cached.zones;
    const zones = buildBlackoutZones(groups, positions);
    latePowerOnZonesCacheRef.current = { signature, zones };
    return zones;
  }, [latePowerOnGroups, showsLatePowerOnZones]);

  // Open field reports, for the city view's lifecycle rows: the city view
  // holds only fault points, and a lantern out of service is not one.
  const openFieldReportsQuery = useQuery({
    queryKey: queryKeys.fieldReports.open,
    queryFn: ({ signal }) => listOpenFieldReports({ signal }),
    enabled: !usesHistoricalSnapshot,
    staleTime: 60_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });

  /*
   * The four sections' counts (user rule 2026-10-13).
   *
   * Inside an area every count comes from its full network, the lanterns the
   * filters run on, and the rows show a dash until that network is in.
   *
   * The city view holds only the city's fault points, so the device and site
   * rows are counted from those (all of them: the bootstrap carries every
   * fault), while Registered / UNKNOWN come from the API's city counts.
   * Ordinary ON values are projected through the current timetable; confirmed
   * lit faults remain ON. Under-voltage is a warning, not a fault point, so it
   * is the API's count too, and the lifecycle rows are the open field reports.
   */
  const stateCounts = useMemo(() => {
    if (usesHistoricalSnapshot) return null;
    const counts = countStateDimensions(panelMapLanterns, {
      blackoutGroups,
      at: Math.max(Date.now(), controlClock),
    });
    // The Control Profile line under its title: "P0 · ON 100% since 19:05 ·
    // next: OFF at 07:00".
    counts.controlLine = describeDefaultProfile(Math.max(Date.now(), controlClock));
    // Late power ON is judged by the API per evening; until it has judged the
    // one shown, the row is a dash. Which evening it is goes in the hint.
    const latePowerOn = overviewSummary?.late_power_on || null;
    counts.latePowerOnEvening = latePowerOn?.evening || null;
    // How many groups of them came on together; null on an API without them.
    counts.latePowerOnGroups =
      latePowerOn?.ready && latePowerOnGroups ? latePowerOnGroups.length : null;
    if (!latePowerOn?.ready) {
      counts.site.LATE_POWER_ON = null;
      counts.latePowerOnStreets = null;
    }
    if (selectedParliamentData || visualSelectedParliament) {
      if (isAreaNetworkPartial) return { ...counts, loading: true };
      counts.fresh = panelMapLanterns.filter(
        (device) => getLanternFreshness(device) === 'FRESH',
      ).length;
      return counts;
    }
    // The city view holds no late lantern (they are not fault points), so it
    // takes the API's count of them.
    if (latePowerOn?.ready) {
      counts.site.LATE_POWER_ON = Number(latePowerOn.lanterns || 0);
      counts.latePowerOnStreets = Number(latePowerOn.streets || 0);
    }
    const total = Number(stats.total || 0);
    const on = Number(stats.on || 0);
    const unknown = Number(stats.offline || 0);
    counts.total = total;
    counts.fresh = Number(stats.freshTelemetry || 0);
    // The stored operating state of every lantern (lanternStateService), when
    // the API sends it; the older ON / offline figures otherwise.
    const stored = overviewSummary?.operating_counts;
    if (stored && Number.isFinite(Number(stored.ON))) {
      // The city API count is the stored state, while the live map projects
      // ordinary ON readings to OFF before their 19:00 timetable. Keep the
      // panel on the same projection and move only the suppressed count into
      // OFF; a daytime fault remains ON when the fault reading says it is lit.
      const reportedOn = Number(stored.ON || 0);
      const projectedOn = Math.max(0, Number(stats.on || 0));
      const suppressedOn = reportedOn - projectedOn;
      const inferredOn = Number(stored.inferred_on || 0);
      const displayedInferredOn = Math.min(projectedOn, inferredOn);
      counts.operating = {
        ON: projectedOn,
        OFF: Math.max(0, Number(stored.OFF || 0) + suppressedOn),
        LIFECYCLE: Number(stored.LIFECYCLE || 0),
        UNKNOWN: Number(stored.UNKNOWN || 0),
      };
      counts.inferred = {
        ON: displayedInferredOn,
        OFF: Number(stored.inferred_off || 0) + Math.max(0, inferredOn - displayedInferredOn),
      };
      counts.newlyInstalled = Number.isFinite(Number(stored.newly_installed))
        ? Number(stored.newly_installed)
        : null;
      // Decommissioned lanterns hidden from the map are in no operating row,
      // so not in Registered either: the rows still add up to it.
      counts.hiddenFromMap = Number(stored.hidden_from_map || 0);
      counts.total = Math.max(0, counts.total - counts.hiddenFromMap);
      // The highlight period in force (set under Settings › Asset conditions).
      const highlightDays = Number(overviewSummary?.newly_installed_days);
      counts.newlyInstalledDays =
        Number.isFinite(highlightDays) && highlightDays > 0 ? highlightDays : null;
    } else {
      counts.operating = {
        ON: on,
        OFF: Math.max(0, total - on - unknown),
        LIFECYCLE: 0,
        UNKNOWN: unknown,
      };
    }
    const underVoltage = Number(overviewSummary?.warning_counts?.under_voltage);
    if (Number.isFinite(underVoltage)) counts.site.UNDER_VOLTAGE = underVoltage;
    // The city view holds only fault points: the Control Profile counts are
    // the API's, over every lantern, as of its response (a dash without them).
    const control = overviewSummary?.control_counts;
    counts.control =
      control && Number.isFinite(Number(control.ON))
        ? {
            ON: Number(control.ON || 0),
            DIM: Number(control.DIM || 0),
            OFF: Number(control.OFF || 0),
            TIMETABLE: Number(control.TIMETABLE || 0),
            MANUAL: Number(control.MANUAL || 0),
          }
        : { ON: null, DIM: null, OFF: null, TIMETABLE: null, MANUAL: null };
    // Unread (still loading, or refused for this account) is a dash, never 0.
    const reports = Array.isArray(openFieldReportsQuery.data?.rows)
      ? openFieldReportsQuery.data.rows
      : null;
    Object.keys(counts.lifecycle).forEach((key) => {
      counts.lifecycle[key] = reports ? 0 : null;
    });
    // Project / construction / accident whose lifecycle period has ended:
    // the operator is asked to extend it or decommission the lantern.
    counts.lifecycleReviewDue = reports ? 0 : null;
    (reports || []).forEach((report) => {
      const lifecycle = lifecycleOfReport(report);
      if (lifecycle) counts.lifecycle[lifecycle] += 1;
      if (report.review_due === true) counts.lifecycleReviewDue += 1;
    });
    return counts;
  }, [
    blackoutGroups,
    controlClock,
    isAreaNetworkPartial,
    latePowerOnGroups,
    openFieldReportsQuery.data,
    overviewSummary,
    panelMapLanterns,
    selectedParliamentData,
    stats,
    usesHistoricalSnapshot,
    visualSelectedParliament,
  ]);

  // Names the active sidebar filter for the right panel, so a short lantern
  // list always says why it is short.
  const activeStatusFilterLabel = useMemo(() => {
    const labels = {
      SITE_ISSUE: 'Site issue',
      LANTERN_FAULT: 'Lantern fault',
      DAY_BURNER: 'Day burner',
      ON: 'On',
      OFF: 'Off',
    };
    const parts = selectedMapStatuses.map((status) =>
      status === 'OFF' && activeOffReason
        ? OFF_REASON_LABELS[activeOffReason]
        : STATE_FILTER_LABELS[status] || labels[status] || status.replaceAll('_', ' '),
    );
    // Named too, so a list shortened by the freshness filter says so rather
    // than looking like the status filter alone did it.
    if (selectedFreshness === 'FRESH') parts.push('Reporting < 1h');
    if (selectedFreshness === 'STALE') parts.push('Not reporting > 1h');
    if (selectedWarning === 'R10') parts.push('Under-voltage');
    return parts.join(' · ');
  }, [activeOffReason, selectedFreshness, selectedMapStatuses, selectedWarning]);

  const lanternListRows = useMemo(() => {
    if (!selectedParliamentData || !openDataSections.lanterns) return [];

    // First, apply group filter if a group is selected
    let listToDisplay = selectedGroup ? selectedGroupLanterns : visibleLanterns;

    if (selectedAffectedRoad) {
      listToDisplay = panelLanterns.filter((device) => {
        if (!isDeviceInGroup(device, selectedAffectedRoad)) return false;
        // Counted state, as the highlight above and the incident's count.
        const state = getLanternCountedState(device);
        return matchesAffectedStatus(device, state, selectedAffectedStatus);
      });
    }

    // The left sidebar's status filter narrows this list exactly as it narrows
    // the map: same predicate, same result set, so the rows an operator reads
    // are the lanterns they can still see.
    listToDisplay = listToDisplay.filter(matchesSelectedMapFilters);

    // Second, apply the global search query if it exists
    const query = searchQuery.toLowerCase().trim();
    if (query) {
      listToDisplay = listToDisplay.filter((device) => {
        const lanternId = String(getLanternDisplayId(device)).toLowerCase();
        const groupName = String(getGroupName(device)).toLowerCase();
        return lanternId.includes(query) || groupName.includes(query);
      });
    }

    return [...listToDisplay].sort((a, b) =>
      String(getLanternDisplayId(a)).localeCompare(String(getLanternDisplayId(b))),
    );
  }, [
    matchesSelectedMapFilters,
    openDataSections.lanterns,
    panelLanterns,
    selectedGroup,
    selectedAffectedRoad,
    selectedAffectedStatus,
    searchQuery,
    selectedGroupLanterns,
    selectedParliamentData,
    visibleLanterns,
  ]);

  return {
    activeStatusFilterLabel,
    blackoutZones,
    lanternListRows,
    latePowerOnZones,
    stateCounts,
  };
}
