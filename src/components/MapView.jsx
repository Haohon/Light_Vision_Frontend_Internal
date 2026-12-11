/* eslint-disable react/prop-types */
// src/components/MapView.jsx
import { lazy, memo, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Map, { NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import useMapData from '../features/map/hooks/useMapData';
import { canPrecompileShaders } from '../features/map/gpuSupport';
import { getMapViewportPadding } from '../features/map/mapCameraFraming';
import IssueAreaTooltip from '../features/map/components/IssueAreaTooltip';
import IncidentMapTooltip from '../features/map/components/IncidentMapTooltip';
import LanternLayers from '../features/map/components/LanternLayers';
import {
  KL_CENTER,
  LANTERN_INTERACTION_LAYER_IDS,
  LIVE_3D_LANTERN_MIN_ZOOM,
  MAP_STYLES,
  MAPBOX_TOKEN,
} from '../features/map/mapConstants';
import { isLifecycleFilter } from '../features/map/stateDimensions';
import { HISTORICAL_DEFAULT_STEP_MINUTES } from '../features/map/historicalNight';
import { useUiStore } from '../store';
import LanternInsightPopup from './map/LanternInsightPopup';
import { loadLanternBearings } from '../utils/lanternOrientation';
import { lastCompletedNightDate } from '../features/incidents/incidentMap';
import { useIncidentNightMap } from '../features/map/hooks/useIncidentNightMap';
import { registerIncidentNightIcons } from '../features/map/incidentNightIcons';
import { registerFaultOverviewIcons } from '../features/map/faultOverviewIcons';
import { registerOutOfServiceIcon } from '../features/map/outOfServiceIcon';
import { MAP_BOTTOM_GUTTER, MAP_PANEL_WIDTH } from './map/mapPanelLayout';
import { getLanternPosition } from '../features/map/geometry/index.js';
import { getGroupName, getLanternDisplayId, getNodeZone } from '../features/map/lanternIdentity';
import {
  formatProfileStageBrightness,
  formatProfileStageTime,
  getExpectedNow,
  getProfileId,
  getProfilePayload,
  getProfileStage,
  isProfileStageEnabled,
  TIMETABLE_KEYS,
} from '../features/map/lanternProfile';
import {
  formatDetailValue,
  formatLanternLastSeen,
  formatMaybeNumber,
  formatRelativeTime,
  getDevicePower,
  getIncidentAge,
  getLanternAvailability,
  getLanternDossierTitle,
  getLanternLastSeenRaw,
  getNumber,
} from '../features/map/lanternDetailsFormat';
import {
  getMapDisplayStateInfo,
  getStateBadgeClass,
  getStateDotClass,
  getStateTextClass,
} from '../features/map/lanternStateInfo';
import { getParliamentName, normalizeName } from '../features/map/lanternAreas';
import {
  getInitialHistoricalNightSelection,
  HISTORICAL_LANTERN_MIN_ZOOM,
} from '../features/map/historicalMapView';
import {
  emptyFeatureCollection,
  FULL_MAP_CAMERA_OPTIONS,
  getFullMapCameraOptions,
  FULL_MAP_LANTERN_ZOOM,
  isAtLanternPoleZoom,
  isLanternPickZoom,
  MAP_DRAG_PAN,
  MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS,
  MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS,
  MAP_SCROLL_ZOOM,
  MAP_STYLE,
  AREA_COMPLETE_WAIT_MS,
} from '../features/map/mapViewSettings';
import { useDeferredUntilIdle } from '../features/map/hooks/useDeferredUntilIdle';
import useControlClock from '../features/map/hooks/useControlClock';
import { setControlProfiles } from '../features/map/controlProfile';
import {
  LatestHeartbeatBridge,
  SelmosRawTelemetryBridge,
} from '../features/map/components/LiveDataBridges';
import useBasemapTheme from '../features/map/hooks/useBasemapTheme';
import useMapControlClearance from '../features/map/hooks/useMapControlClearance';
import useHistoricalMode from '../features/map/hooks/useHistoricalMode';
import useOverviewData from '../features/map/hooks/useOverviewData';
import useHistoricalMapData from '../features/map/hooks/useHistoricalMapData';
import useParliamentData from '../features/map/hooks/useParliamentData';
import useVisibleLanterns from '../features/map/hooks/useVisibleLanterns';
import useMapFilters from '../features/map/hooks/useMapFilters';
import useLanternScope from '../features/map/hooks/useLanternScope';
import useCameraFits from '../features/map/hooks/useCameraFits';
import useMapFocusRequests from '../features/map/hooks/useMapFocusRequests';
import useLiveLanternLayers from '../features/map/hooks/useLiveLanternLayers';
import useModeCameraFocus from '../features/map/hooks/useModeCameraFocus';
import useMapPanelStats from '../features/map/hooks/useMapPanelStats';
import useSelectedLanternData from '../features/map/hooks/useSelectedLanternData';
import useParliamentSelection from '../features/map/hooks/useParliamentSelection';
import useLanternSelection from '../features/map/hooks/useLanternSelection';
import useTimelineWarmup from '../features/map/hooks/useTimelineWarmup';
import useHistoricalGroupSelection from '../features/map/hooks/useHistoricalGroupSelection';
import useHistoricalSearchPick from '../features/map/hooks/useHistoricalSearchPick';
import useLiveHistoricalCarry from '../features/map/hooks/useLiveHistoricalCarry';
import useSelectionReset from '../features/map/hooks/useSelectionReset';
import useMapPointer from '../features/map/hooks/useMapPointer';
import useIncidentMapSteps from '../features/map/hooks/useIncidentMapSteps';
import useMapCamera from '../features/map/hooks/useMapCamera';
import MapSidePanels from '../features/map/components/MapSidePanels';
import HistoricalMapLayers from '../features/map/components/HistoricalMapLayers';
import IncidentMapLayers from '../features/map/components/IncidentMapLayers';
import MapBaseLayers from '../features/map/components/MapBaseLayers';
import useSelectedLanternState from '../features/map/hooks/useSelectedLanternState';
import useLiveUpdates from '../features/map/hooks/useLiveUpdates';
import useMapViewportSync from '../features/map/hooks/useMapViewportSync';
import useModeTransitions from '../features/map/hooks/useModeTransitions';
import useMapWindowEvents from '../features/map/hooks/useMapWindowEvents';
import MapStatusNotices from '../features/map/components/MapStatusNotices';
import MapModeBar from '../features/map/components/MapModeBar';
import HistoricalTimeControls from '../features/map/components/HistoricalTimeControls';
import MapDrawers from '../features/map/components/MapDrawers';

const HistoricalCoverageNavigator = lazy(() => import('./map/HistoricalCoverageNavigator'));
const HistoricalTrendSection = lazy(() =>
  import('./map/HistoricalCoverageNavigator').then((module) => ({
    default: module.HistoricalTrendSection,
  })),
);
const IncidentNightNavigator = lazy(() => import('./map/IncidentNightNavigator'));
const IncidentNightDetailsPanel = lazy(() => import('./map/IncidentNightDetailsPanel'));

// How many frames a new map is retried for the fitted city before onLoad.
const INITIAL_FIT_FRAMES = 30;
// Read once, when the map's page first loads (gpuSupport.js).
const PRECOMPILE_SHADERS = canPrecompileShaders();

function MapView() {
  const mapRef = useRef();
  const mapShellRef = useRef();
  const rightClickMoveCleanupRef = useRef(null);
  const mapMovingRef = useRef(false);
  const initialCameraAppliedRef = useRef(false);
  // Where a new map was stood while it could not be fitted (applyInitialCamera).
  const startCameraRef = useRef(null);
  const parliamentSelectionFrameRef = useRef(0);
  const resetCommitFrameRef = useRef(0);
  const resetSourceCleanupRef = useRef(null);
  const pendingParliamentSelectionRef = useRef(null);
  const pendingParliamentCameraFallbackRef = useRef(0);
  const parliamentLanternRevealTimerRef = useRef(0);
  const cameraSettleTimerRef = useRef(null);
  const cameraIdleListenerRef = useRef(null);
  const groupSelectionCommitFrameRef = useRef(0);
  const groupSelectionCommitSequenceRef = useRef(0);
  const pendingLanternNavigationRef = useRef(null);
  const lanternNavigationTimerRef = useRef(null);
  const lanternNavigationSequenceRef = useRef(0);
  const zoomModeRef = useRef(KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM);
  const live3dZoomModeRef = useRef(KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM);
  const pendingOverviewRef = useRef(null);
  const appliedOverviewPointsRef = useRef(null);
  const parliamentTransitionLanternsRef = useRef(null);
  // Non-zero while the area the operator actually clicked is still fetching.
  // The background sweep yields to it -- see the sweep effect below.
  const selectionFetchInFlightRef = useRef(0);
  const pendingHeartbeatsRef = useRef(null);
  const latestHeartbeatSnapshotRef = useRef(null);
  const heartbeatCommitTimerRef = useRef(null);
  const heartbeatCommitDelayRef = useRef(MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS);
  const hoverFrameRef = useRef(0);
  const cameraLayerVisibilityRef = useRef(new globalThis.Map());
  const cameraLayerRestoreTimerRef = useRef(null);
  const hoveredIssueAreaKeyRef = useRef('');
  const hoveredIncidentFeatureKeyRef = useRef('');
  const [isMapReady, setIsMapReady] = useState(false);
  // Background enrichment only starts once the map has actually painted, and
  // the two feeds are held a second apart so their parses cannot share a frame.
  // The fallback keeps a map that never reports ready -- a style that failed to
  // load, a lost WebGL context -- from silently starving the drawer of
  // telemetry it used to receive unconditionally.
  const [bridgeStartFallbackElapsed, setBridgeStartFallbackElapsed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setBridgeStartFallbackElapsed(true), 8_000);
    return () => window.clearTimeout(timer);
  }, []);
  const backgroundFeedsActive = isMapReady || bridgeStartFallbackElapsed;
  const heartbeatBridgeReady = useDeferredUntilIdle(backgroundFeedsActive);
  const selmosBridgeReady = useDeferredUntilIdle(backgroundFeedsActive, 1_000);
  const [isFullMapLanternZoom, setIsFullMapLanternZoom] = useState(
    KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM,
  );
  const [isLive3dLanternZoom, setIsLive3dLanternZoom] = useState(
    KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM,
  );
  // The historical timeline draws the same physical lantern models as the live
  // map. It needs its own zoom gate because `isFullMapLanternZoom` is only
  // maintained for the live camera.
  const [isHistoricalLanternZoom, setIsHistoricalLanternZoom] = useState(
    KL_CENTER.zoom >= HISTORICAL_LANTERN_MIN_ZOOM,
  );
  const [isResetSourceHold, setIsResetSourceHold] = useState(false);
  const queryClient = useQueryClient();
  const clearMapFocus = useUiStore((state) => state.clearMapFocus);
  const mapFocus = useUiStore((state) => state.mapFocus);
  const theme = useUiStore((state) => state.theme);
  const isDarkMode = theme === 'dark';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [mapTimelineMode, setMapTimelineMode] = useState('live');
  const [parliamentVisualTarget, setParliamentVisualTarget] = useState(null);
  // True only while a parliament camera flight is in the air. The lantern point
  // layers stack four large-radius glow circles per lantern; drawing a whole
  // parliament's worth of them from the city-wide starting zoom -- where they
  // are packed into a few hundred pixels -- is heavy overdraw on every frame of
  // the flight, and they are unreadable specks at that distance anyway. The
  // snapshot is already committed before the flight starts, so revealing them
  // at settle is a pure layer-visibility flip with no work behind it.
  const [parliamentFlightActive, setParliamentFlightActive] = useState(false);
  const [fullMapLanternDisplayMode, setFullMapLanternDisplayMode] = useState('issues');
  // Only Operating state opens by default; the other sections open on a click
  // (Control profile closed too, user 21 Oct -- Live and Historical share this).
  const [openDataSections, setOpenDataSections] = useState({
    summary: true,
    control: false,
    trend: true,
    device: false,
    site: false,
    lifecycle: false,
    alerts: false,
    blackout: false,
    affected: false,
  });
  // Declared above the useMapData call below, which reads it to decide whether
  // road geometry is needed: a const read before its declaration in a component
  // body is a render-time crash, not a lint warning.
  const [selectedHistoricalGroup, setSelectedHistoricalGroup] = useState(null);

  // Live only (performance pass, user 21 Oct): Historical draws its own data
  // -- hex bars, panel, lantern view, list and drawer all come from the
  // historical endpoints -- yet an area click there still pulled the area's
  // ~3.5 MB live snapshot and spent ~300 ms building live lanterns nobody saw.
  const shouldLoadDetailPoints =
    mapTimelineMode === 'live' &&
    Boolean(
      selectedParliament ||
        parliamentVisualTarget ||
        searchQuery.trim() ||
        mapFocus ||
        (isFullMapLanternZoom && fullMapLanternDisplayMode === 'all'),
    );
  const {
    bootstrapOverview,
    geoJsonData,
    hasDetailOverview,
    isDetailFromSessionSlot,
    detailStatus,
    isFetching: isLiveOverviewFetching,
    isPending: isLiveOverviewPending,
    layerError,
    liveDataStatus,
    overview,
    refetchOverview,
    roadsGeoJson,
  } = useMapData({
    // Hold the area's refresh while the camera flies to it (useMapData).
    holdRefresh: parliamentFlightActive,
    // Observe the destination query as soon as navigation begins. The
    // response is held while Mapbox is moving and committed at camera settle,
    // so the first stationary parliament frame already has its lanterns.
    //
    // The destination is `parliamentVisualTarget` -- it is set at press time
    // and cleared once the selection commits -- so it has to win, exactly as
    // it does in `visualSelectedParliament` below. Written the other way round
    // these operands named the area being LEFT: `selectedParliament` still
    // holds the previous area for the whole deferred window, so `||` returned
    // it, and switching areas kept this hook pointed at the old one. Three
    // things followed, all of them looking like "the previous area is stuck":
    // the new area's scoped query never mounted until the selection committed;
    // `hasDetailOverview` stayed true on the OLD snapshot, which suppressed
    // the provisional position-index paint that exists to cover this gap; and
    // `overview` kept re-committing the old area's points, so `lanterns` --
    // and every parliament rollup built from it -- still described the area
    // the operator had just navigated away from.
    detailParliament: parliamentVisualTarget || selectedParliament,
    loadDetailPoints: shouldLoadDetailPoints,
    loadOverview: true,
    loadRoads:
      (mapTimelineMode === 'live' && isFullMapLanternZoom) ||
      (mapTimelineMode === 'history' &&
        (isHistoricalLanternZoom || Boolean(selectedHistoricalGroup))),
  });

  // Parliament and full-map detail snapshots are prefetched on hover/pointer
  // intent (sidebar rows, map hover, selectParliament) instead of eagerly for
  // all 11 parliaments here on every mount. Each of those detail queries is an
  // uncached full-scope backend rebuild (~4.5s cold on this dataset), so firing
  // all 12 at once on login competed with the fast bootstrap query for the same
  // 8-slot backend snapshot cache and delayed first paint on every login.

  const [overviewLanterns, setOverviewLanterns] = useState([]);
  const [controlPathOverlays, setControlPathOverlays] = useState(() => new globalThis.Map());
  const [overviewIncidents, setOverviewIncidents] = useState([]);
  const [overviewZones, setOverviewZones] = useState([]);
  const [overviewSummary, setOverviewSummary] = useState({});
  // The Control Profile section reads the profiles the latest overview sent
  // (controlProfile.js); its clock moves only when a timetable changes target.
  const controlProfilesKey = useMemo(() => {
    setControlProfiles(overviewSummary?.control_profiles);
    return JSON.stringify(overviewSummary?.control_profiles || null);
  }, [overviewSummary?.control_profiles]);
  const controlClock = useControlClock(controlProfilesKey);

  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedAffectedRoad, setSelectedAffectedRoad] = useState(null);
  const [selectedAffectedStatus, setSelectedAffectedStatus] = useState(null);
  const [selectedMapStatuses, setSelectedMapStatuses] = useState([]);
  // Data freshness is its own filter axis, independent of the ON/OFF/FAULT
  // one: a lantern is in some state AND its reading is either current or
  // not, so the two compose rather than replacing each other. Null means no
  // freshness filter; 'FRESH' / 'STALE' narrow to one side of the boundary.
  const [selectedFreshness, setSelectedFreshness] = useState(null);
  // Warnings are a third axis, not a status. An under-voltage lantern is lit
  // and counted under ON -- the warning says its supply is out of band, not
  // that it has stopped working -- so it cannot live in selectedMapStatuses
  // without being taken out of the state it actually holds. Holds the rule id
  // (R10 today) so a second warning needs no new plumbing.
  const [selectedWarning, setSelectedWarning] = useState(null);
  // Why an OFF lantern is off. A refinement of the OFF status rather than an
  // axis of its own: it applies only while OFF is the one status selected
  // (see activeOffReason), and the panel clears it on any other status row.
  const [selectedOffReason, setSelectedOffReason] = useState(null);

  const [activeIssueFilter, setActiveIssueFilter] = useState('all');
  const [activeIssueColorFilter, setActiveIssueColorFilter] = useState(null);
  // One state per standardized slot, shared by all three modes:
  // LEFT = showZonesPanel, RIGHT = showContextPanel.
  const [showZonesPanel, setShowZonesPanel] = useState(true);
  const [showContextPanel, setShowContextPanel] = useState(true);

  const [selectedNode, setSelectedNode] = useState(null);
  const [isLanternDetailExpanded, setIsLanternDetailExpanded] = useState(false);
  const [selectedNodeProfile, setSelectedNodeProfile] = useState(null);
  const [selectedNodeProfileError, setSelectedNodeProfileError] = useState(null);
  const [selectedNodeHistory, setSelectedNodeHistory] = useState([]);
  const [selectedNodeHistoryLoading, setSelectedNodeHistoryLoading] = useState(false);
  const [selectedNodeHistoryError, setSelectedNodeHistoryError] = useState(null);
  // Background-synced 22-field SELMOS telemetry for every node, keyed by
  // uppercased node_id. Populated by SelmosRawTelemetryBridge every 60s; read
  // (not subscribed to) when a lantern is selected so updates never trigger a
  // re-render of the whole map tree on their own.
  // A plain object, not `new Map()`: this file's default `Map` import is the
  // react-map-gl component, which shadows the global Map constructor here.
  const selmosRawTelemetryMapRef = useRef(Object.create(null));
  const queueSelmosRawTelemetrySnapshot = useCallback((rows) => {
    const next = Object.create(null);
    for (const row of Array.isArray(rows?.telemetry) ? rows.telemetry : []) {
      const key = String(row?.node_id || '')
        .trim()
        .toUpperCase();
      if (key) next[key] = row;
    }
    selmosRawTelemetryMapRef.current = next;
  }, []);
  const [hoveredNode, setHoveredNode] = useState(null);
  const issueAreaTooltipRef = useRef(null);
  const incidentMapTooltipRef = useRef(null);
  const [focusedIssueArea, setFocusedIssueArea] = useState(null);
  const [mapType, setMapType] = useState('3d');
  const [initialHistoricalSelection] = useState(() => getInitialHistoricalNightSelection());
  const [historicalDate, setHistoricalDate] = useState(initialHistoricalSelection.operationDate);
  const [historicalHour, setHistoricalHour] = useState(initialHistoricalSelection.hour);
  // The sub-hour cursor. It drives the rail, the stamp and the prev/next
  // stepping, but NOT the query: the snapshot endpoint's window is a fixed
  // :00:00-:59:59 hour and ignores minutes, so every position resolves to
  // `historicalHour`. Keeping it as separate state rather than folding it into
  // the hour is what lets the UI offer 15-minute stepping while staying honest
  // about which snapshot is actually on the map.
  const [historicalMinute, setHistoricalMinute] = useState(initialHistoricalSelection.minute);
  const [historicalStepMinutes, setHistoricalStepMinutes] = useState(
    HISTORICAL_DEFAULT_STEP_MINUTES,
  );
  const [selectedHistoricalFaultType, setSelectedHistoricalFaultType] = useState('ALL_FAULTS');
  // Inside an area the reviewed hour can be drawn as lanterns, the live map's
  // glow, instead of the hex bars (user spec 2026-10-20); only then do the
  // right panel's rows filter, with their own tokens.
  const [historicalLanternView, setHistoricalLanternView] = useState(false);
  const [historicalMapStatuses, setHistoricalMapStatuses] = useState([]);
  const [incidentDate, setIncidentDate] = useState(lastCompletedNightDate());
  const [selectedHistoricalLantern, setSelectedHistoricalLantern] = useState(null);
  // Historical per-lantern incident view: one unclustered marker per lantern.
  const incidentNight = useIncidentNightMap({
    enabled: mapTimelineMode === 'incidents',
    date: incidentDate,
  });
  const [historicalViewport, setHistoricalViewport] = useState(null);
  const [detailedViewportBounds, setDetailedViewportBounds] = useState(null);
  const [manualLanternBearings, setManualLanternBearings] = useState(loadLanternBearings);
  const { selectedNodeIsSelmos, selectedNodeWithRuleState } = useSelectedLanternState({
    mapTimelineMode,
    selectedNode,
    setControlPathOverlays,
  });
  const {
    handleWheel,
    lanterns,
    mapHeartbeats,
    queueHeartbeatSnapshot,
    wheelActiveRef,
    wheelTimeoutRef,
  } = useLiveUpdates({
    controlPathOverlays,
    heartbeatCommitDelayRef,
    heartbeatCommitTimerRef,
    latestHeartbeatSnapshotRef,
    mapMovingRef,
    overviewLanterns,
    pendingHeartbeatsRef,
  });
  const clearIssueAreaHover = useCallback(() => {
    const hadHoveredIssueArea = Boolean(hoveredIssueAreaKeyRef.current);
    hoveredIssueAreaKeyRef.current = '';
    if (!hadHoveredIssueArea) return;
    issueAreaTooltipRef.current?.update(null, null);
    if (mapRef.current) {
      const source = mapRef.current.getSource('issue-area-hover-source');
      if (source) source.setData(emptyFeatureCollection);
    }
  }, []);

  const clearIncidentMapHover = useCallback(() => {
    if (!hoveredIncidentFeatureKeyRef.current) return;
    hoveredIncidentFeatureKeyRef.current = '';
    incidentMapTooltipRef.current?.update(null, null);
  }, []);

  const cancelCameraSettle = useCallback(() => {
    if (cameraSettleTimerRef.current) {
      window.clearTimeout(cameraSettleTimerRef.current);
      cameraSettleTimerRef.current = null;
    }
    const idleListener = cameraIdleListenerRef.current;
    if (idleListener) {
      try {
        idleListener.map.off('idle', idleListener.handler);
      } catch (_) {
        // The map can be replaced while changing the basemap theme.
      }
      cameraIdleListenerRef.current = null;
    }
  }, []);

  const changeIssueFilter = useCallback(
    (filterKey) => {
      setActiveIssueFilter(filterKey);
      clearIssueAreaHover();
    },
    [clearIssueAreaHover],
  );

  const cancelPendingLanternNavigation = useCallback(() => {
    const abandonedArea = pendingLanternNavigationRef.current?.parliamentKey;
    lanternNavigationSequenceRef.current += 1;
    pendingLanternNavigationRef.current = null;
    // A fly-to that was opening the lantern's area named it as the visual
    // target up front; release it so an interrupted navigation does not leave
    // the map painting an area the navigator never selected.
    if (abandonedArea) {
      setParliamentVisualTarget((current) => (current === abandonedArea ? null : current));
    }
    if (lanternNavigationTimerRef.current) {
      window.clearTimeout(lanternNavigationTimerRef.current);
      lanternNavigationTimerRef.current = null;
    }
  }, []);

  const cancelPendingGroupSelectionCommit = useCallback(() => {
    groupSelectionCommitSequenceRef.current += 1;
    if (!groupSelectionCommitFrameRef.current) return;
    window.cancelAnimationFrame(groupSelectionCommitFrameRef.current);
    groupSelectionCommitFrameRef.current = 0;
  }, []);

  const isSatelliteBasemap = mapType === 'sat';
  const isBasemapDark = isDarkMode || isSatelliteBasemap;
  // One style for both themes: the theme is paint, not a different stylesheet
  // (see MAP_STYLES). This is what keeps a theme change from reloading the
  // basemap. Satellite is a genuinely different style and still swaps.
  const currentMapStyle = isSatelliteBasemap ? MAP_STYLES.satellite : MAP_STYLES.base;

  const { syncDetailedViewportBounds, syncHistoricalViewport } = useMapViewportSync({
    mapRef,
    setDetailedViewportBounds,
    setHistoricalViewport,
  });

  const visualSelectedParliament = parliamentVisualTarget || selectedParliament;
  /*
   * The city view hands over from the 3D issue columns to the individual
   * faulty lanterns underneath them at FULL_MAP_LANTERN_ZOOM.
   *
   * Zooming in IS the gesture that means "show me what is inside this bar":
   * the column fades out over the 0.3 below the threshold (see the maxZoom
   * passed to IssueAreaLayers) while the poles fade in, so the aggregation
   * resolves into its members rather than being swapped for something
   * unrelated. Which poles those are is `fullMapLanternDisplayMode`, which
   * defaults to 'issues' -- so the handover reveals the FAULT lanterns, not
   * the healthy majority, unless the Map settings toggle is set to 'all'.
   *
   * This was briefly removed (columns kept at every zoom, poles only on an
   * explicit request) and restored on 2026-09-21: with
   * LIVE_HEX_COLUMN_STATES = ['CRITICAL'] there are only ~3 columns in the
   * whole city, so keeping them as the only city-view layer left the map
   * empty almost everywhere and hid ~4,900 lantern faults at every zoom.
   * Do not remove it again without widening the column states first.
   */
  const showFullMapLanterns = Boolean(!visualSelectedParliament && isFullMapLanternZoom);
  // The columns are only interactive while they are the layer on screen --
  // above the handover the poles underneath own the clicks and the hover.
  const showFullMapIssueBars = Boolean(!visualSelectedParliament && !isFullMapLanternZoom);
  const isHistoricalMode = mapTimelineMode === 'history';
  const isIncidentMode = mapTimelineMode === 'incidents';
  const usesHistoricalSnapshot = isHistoricalMode || isIncidentMode;
  // Every mode keeps its WHEN control in its own right-hand panel, so nothing
  // is docked along the bottom and all three reserve the same footprint.
  // The visible map rectangle. Every camera move frames against this rather
  // than the canvas, so a selection is centred on screen instead of under
  // whichever panels are open. Recomputed as the layout changes, which is what
  // lets a panel toggle re-centre the current view.
  const cameraPadding = useMemo(
    () =>
      getMapViewportPadding({
        leftPanelOpen: showZonesPanel,
        rightPanelOpen: showContextPanel,
        hasTimelineRail: isHistoricalMode,
        hasDateBar: isHistoricalMode,
      }),
    [isHistoricalMode, showContextPanel, showZonesPanel],
  );
  const cameraPaddingRef = useRef(cameraPadding);
  cameraPaddingRef.current = cameraPadding;

  // The fitted city, applied as soon as the map has a size -- before its
  // style or a single tile has loaded. Waiting for `load`, as this used to,
  // drew the whole city at the fixed KL_CENTER first and then jumped, so every
  // refresh showed two cities (2026-11-02). The jumps are tagged so the camera
  // handlers ignore them: they are the starting view, not a move.
  //
  // A new map usually has no size yet when its instance appears, so it is
  // first stood on the fixed city view -- never Mapbox's own (0, 0) globe,
  // which a refresh showed when the fit was skipped (2026-11-03) -- and fitted
  // a frame or two later (handleMapRef), or at load. If anything takes the camera off that
  // starting view first (a search fly-to, a drag while loading) it is left
  // where it was taken. A resize or a padding change does not move it, so
  // neither counts, as both did when any `move` event before load did.
  const applyInitialCamera = useCallback((map, { force = false } = {}) => {
    if (initialCameraAppliedRef.current) return;
    const start = startCameraRef.current;
    if (start) {
      const center = map.getCenter();
      const moved =
        Math.abs(center.lng - start.lng) > 1e-6 ||
        Math.abs(center.lat - start.lat) > 1e-6 ||
        Math.abs(map.getZoom() - start.zoom) > 1e-4 ||
        Math.abs(map.getPitch() - start.pitch) > 1e-3 ||
        Math.abs(map.getBearing() - start.bearing) > 1e-3;
      if (moved) {
        initialCameraAppliedRef.current = true;
        return;
      }
    }
    // A map just created, still on its zoom-0 start, cannot be fitted yet: the
    // outline projects to NaN until a frame has run at city zoom. Stand it on
    // the fixed view first; the next frame fits it.
    const camera =
      start || force || map.isStyleLoaded?.()
        ? getFullMapCameraOptions(map, cameraPaddingRef.current)
        : FULL_MAP_CAMERA_OPTIONS;
    if (camera === FULL_MAP_CAMERA_OPTIONS && !force) {
      if (!start) {
        map.jumpTo(FULL_MAP_CAMERA_OPTIONS, { initialCameraFit: true });
        const center = map.getCenter();
        startCameraRef.current = {
          lng: center.lng,
          lat: center.lat,
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        };
      }
      return;
    }
    initialCameraAppliedRef.current = true;
    map.jumpTo(camera, { initialCameraFit: true });
  }, []);
  const handleMapRef = useCallback(
    (instance) => {
      mapRef.current = instance;
      if (!instance) return;
      const map = instance.getMap?.() || instance;
      applyInitialCamera(map);
      // Retried on the next frames: a new map is still on Mapbox's zoom-0
      // globe projection here, which only turns to mercator once a frame has
      // run at the city zoom, and until then the fit's projection gives NaN.
      // onLoad is the last chance if it still cannot be fitted by then.
      let frames = 0;
      const fitOnNextFrame = () => {
        if (initialCameraAppliedRef.current || mapRef.current !== instance) return;
        applyInitialCamera(map);
        frames += 1;
        if (frames < INITIAL_FIT_FRAMES) window.requestAnimationFrame(fitOnNextFrame);
      };
      if (!initialCameraAppliedRef.current) window.requestAnimationFrame(fitOnNextFrame);
    },
    [applyInitialCamera],
  );

  // Opening or closing a panel changes where the middle of the visible map is,
  // which would otherwise leave the selection sitting off to one side. Handing
  // Mapbox the new padding shifts the view so the same ground stays centred --
  // it changes neither zoom nor bearing, so a manual pan the operator has made
  // is preserved rather than snapped back to a re-fit.
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.easeTo) return;
    map.easeTo({ padding: cameraPadding, duration: 320, essential: true });
  }, [cameraPadding]);

  const bottomDrawerOffset = MAP_BOTTOM_GUTTER;
  // The side panels run to the bottom of the window. Mapbox's corner controls
  // (zoom, logo, credit) would sit under them, so `mapDockStyle` moves those
  // out beside whichever panel is open (App.css, .map-docked-panels).
  const sidePanelBottomInset = 0;
  const mapDockLeft = showZonesPanel ? MAP_PANEL_WIDTH : 0;
  const mapDockRight = showContextPanel ? MAP_PANEL_WIDTH : 0;
  const mapDockStyle = useMemo(
    () => ({ '--map-dock-left': `${mapDockLeft}px`, '--map-dock-right': `${mapDockRight}px` }),
    [mapDockLeft, mapDockRight],
  );
  // ...and lifts them above an open bottom bar (rail or drawer) that would cover them.
  useMapControlClearance(mapShellRef, mapDockLeft, mapDockRight);
  const usesDetailedHeartbeatRate = Boolean(
    !usesHistoricalSnapshot && (selectedParliament || isFullMapLanternZoom || selectedNode),
  );
  const heartbeatCommitDelay = usesDetailedHeartbeatRate
    ? MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS
    : MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS;
  heartbeatCommitDelayRef.current = heartbeatCommitDelay;

  useEffect(() => {
    if (!latestHeartbeatSnapshotRef.current) return;
    if (heartbeatCommitTimerRef.current) {
      window.clearTimeout(heartbeatCommitTimerRef.current);
      heartbeatCommitTimerRef.current = null;
    }
    queueHeartbeatSnapshot(latestHeartbeatSnapshotRef.current);
  }, [heartbeatCommitDelay, queueHeartbeatSnapshot]);

  const showLiveOverviewZoomTransition = Boolean(!usesHistoricalSnapshot);
  // 3D issue columns are a city-overview aggregation. Once a parliament is
  // selected the map shows its individual lanterns, and the columns would be
  // rebuilt from a different point scope (full parliament snapshot instead of
  // the issue-only bootstrap), which reported different counts for the same
  // hexagons. Keep them exclusive to the full-map view.
  const showLiveIssueColumns = Boolean(showLiveOverviewZoomTransition && !visualSelectedParliament);
  const {
    alignHistoricalTimeToNow,
    commitHistoricalHour,
    commitHistoricalPosition,
    historicalLanternQuery,
    historicalMapBaseParams,
    historicalMapQuery,
    historicalWindow,
    prefetchHistoricalHours,
    scrubHistoricalPosition,
    selectHistoricalDate,
  } = useHistoricalMode({
    geoJsonData,
    historicalDate,
    historicalHour,
    historicalMinute,
    historicalStepMinutes,
    historicalViewport,
    isHistoricalLanternZoom,
    isHistoricalMode,
    queryClient,
    selectedParliament,
    setHistoricalDate,
    setHistoricalHour,
    setHistoricalMinute,
    setHistoricalStepMinutes,
  });

  // The detail card and hover popup show the same status the map painted, so
  // OFFLINE never appears as an operational status anywhere. Both surfaces
  // state the real connectivity separately, beside last_seen.
  const lanternDetailsHelpers = useMemo(
    () => ({
      formatDetailValue,
      formatLanternLastSeen,
      formatMaybeNumber,
      formatProfileStageBrightness,
      formatProfileStageTime,
      formatRelativeTime,
      getDevicePower,
      getExpectedNow,
      getGroupName,
      getIncidentAge,
      getLanternAvailability,
      getLanternDossierTitle,
      getLanternDisplayId,
      getLanternLastSeenRaw,
      getLanternPosition,
      getLanternStateInfo: getMapDisplayStateInfo,
      getNodeZone,
      getNumber,
      getProfileId,
      getProfilePayload,
      getProfileStage,
      getStateBadgeClass,
      getStateDotClass,
      getStateTextClass,
      isProfileStageEnabled,
      TIMETABLE_KEYS,
    }),
    [],
  );

  const { applyOverviewSnapshot, commitOverviewSnapshotForScope } = useOverviewData({
    appliedOverviewPointsRef,
    hasDetailOverview,
    isDetailFromSessionSlot,
    lanterns,
    mapMovingRef,
    overview,
    parliamentTransitionLanternsRef,
    parliamentVisualTarget,
    pendingOverviewRef,
    selectedParliament,
    setOverviewIncidents,
    setOverviewLanterns,
    setOverviewSummary,
    setOverviewZones,
    setParliamentVisualTarget,
    visualSelectedParliament,
  });

  useModeTransitions({
    historicalDate,
    historicalHour,
    isHistoricalMode,
    mapRef,
    mapTimelineMode,
    setIsLanternDetailExpanded,
    setMapType,
    setSelectedHistoricalLantern,
    setSelectedNode,
    syncHistoricalViewport,
    usesHistoricalSnapshot,
  });

  const clearIncidentNightSelection = incidentNight.setSelectedId;

  // Mapbox drops style images whenever the basemap changes, which would leave
  // the incident markers without sprites after a theme switch.
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.on) return undefined;
    const handleStyleData = () => {
      registerIncidentNightIcons(map);
      registerFaultOverviewIcons(map);
      registerOutOfServiceIcon(map);
    };
    map.on('styledata', handleStyleData);
    return () => map.off('styledata', handleStyleData);
  }, [isMapReady]);

  const { applyBasemapStyleOverrides } = useBasemapTheme({
    isBasemapDark,
    isMapReady,
    mapRef,
  });

  useEffect(() => {
    if (isIncidentMode) return;
    hoveredIncidentFeatureKeyRef.current = '';
    incidentMapTooltipRef.current?.update(null, null);
  }, [isIncidentMode]);

  useMapWindowEvents({
    clearIncidentMapHover,
    clearIncidentNightSelection,
    clearIssueAreaHover,
    isIncidentMode,
    selectedNode,
    setHoveredNode,
    setIsLanternDetailExpanded,
    setManualLanternBearings,
    setSelectedNode,
  });

  // A scoped parliament snapshot describes only its own parliament, so once one
  // is applied the city-wide aggregates are gone. Keep the bootstrap breakdown
  // underneath it: selecting another parliament then renders its real counters
  // immediately from data already in memory, instead of an empty panel while
  // that parliament's own snapshot loads.
  const bootstrapParliamentBreakdown = bootstrapOverview?.summary?.parliament_breakdown;
  const {
    historicalArea,
    historicalPanelDateLabel,
    parliamentSummaryByKey,
    parliaments,
    selectedParliamentData,
    showsHistoricalLanternToggle,
    showsHistoricalLanterns,
  } = useParliamentData({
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
  });

  const {
    filteredParliaments,
    isAreaNetworkPartial,
    isShowingIssueOnlyFallback,
    liveGroupSnapshots,
    mapVisibleLanterns,
    panelLanterns,
    selectedGroupLanterns,
  } = useVisibleLanterns({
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
  });

  const {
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
  } = useMapFilters({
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
  });

  const {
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
  } = useLanternScope({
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
  });
  // Stacked panel rows in an area: how many of the lanterns shown carry the
  // second row's mark (OFF lanterns with a Lantern fault), for the panel's
  // "Map shows" line.
  const stackedMarkedCount = useMemo(
    () => (marksStackedRow ? displayedMapLanterns.filter(isHighlightedLantern).length : null),
    [displayedMapLanterns, isHighlightedLantern, marksStackedRow],
  );

  const {
    fitParliamentBounds,
    fitToAllLanterns,
    fitToSelectedParliament,
    focusDevices,
    resetToDefaultCamera,
  } = useCameraFits({
    cameraPaddingRef,
    cancelPendingLanternNavigation,
    isHistoricalMode,
    mapRef,
    selectedParliamentData,
    setHistoricalViewport,
    setIsFullMapLanternZoom,
    zoomModeRef,
  });

  const { resolvedMapFocus } = useMapFocusRequests({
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
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedFreshness,
    setSelectedGroup,
    setSelectedMapStatuses,
    setSelectedNode,
    setSelectedParliament,
    setSelectedWarning,
  });

  const {
    focusedIssueAreaGeoJson,
    isParliamentNetworkPartial,
    issueAreaGeoJson,
    lantern3dPartsGeoJson,
    liveIssueAreaBaselineBins,
    liveLanternsGeoJson,
    parliamentNetworkLoadingLabel,
    shouldRenderDetailedLanterns,
  } = useLiveLanternLayers({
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
  });

  /*
   * A parliament click shows the area's lanterns once, complete (user, 16 Nov
   * 2026: "the transition between click to done, dont show any leftover
   * lantern status ... show all directly with correct effect"). Nothing is
   * drawn while the camera flies in -- the in-flight points were placeholders
   * and fault points, read as wrong statuses -- and after landing the area
   * stays bare, under the "Loading" badge, until its network is complete. A
   * load that takes longer than AREA_COMPLETE_WAIT_MS shows what it has.
   */
  const [areaWaitExpired, setAreaWaitExpired] = useState(false);
  useEffect(() => {
    setAreaWaitExpired(false);
    if (parliamentFlightActive || !isParliamentNetworkPartial) return undefined;
    const timer = window.setTimeout(() => setAreaWaitExpired(true), AREA_COMPLETE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [parliamentFlightActive, isParliamentNetworkPartial, visualSelectedParliament]);
  const holdAreaLanterns = Boolean(
    visualSelectedParliament &&
      !usesHistoricalSnapshot &&
      (parliamentFlightActive || (isParliamentNetworkPartial && !areaWaitExpired)),
  );

  const {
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
  } = useHistoricalMapData({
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
  });

  const { focusHistoricalGroup, focusIncidentNight } = useModeCameraFocus({
    cameraPaddingRef,
    mapRef,
  });

  const { blackoutZones, latePowerOnZones, stateCounts } = useMapPanelStats({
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
    overviewSummary,
    parliamentFlightActive,
    selectedAffectedRoad,
    selectedGroup,
    selectedMapStatuses,
    selectedParliamentData,
    showsSiteIssueMarkers,
    stats,
    usesHistoricalSnapshot,
    visualSelectedParliament,
  });

  useSelectedLanternData({
    mapTimelineMode,
    selectedNode,
    selectedNodeIsSelmos,
    selmosRawTelemetryMapRef,
    setSelectedNodeHistory,
    setSelectedNodeHistoryError,
    setSelectedNodeHistoryLoading,
    setSelectedNodeProfile,
    setSelectedNodeProfileError,
  });

  const {
    flyToLanternLevel,
    parliamentLabelsGeoJson,
    prefetchParliament,
    selectIssueArea,
    selectParliament,
  } = useParliamentSelection({
    applyOverviewSnapshot,
    bootstrapOverview,
    cameraPaddingRef,
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    clearIssueAreaHover,
    commitOverviewSnapshotForScope,
    fitParliamentBounds,
    getMapLanternIssueState,
    isHistoricalMode,
    lanterns,
    mapMovingRef,
    mapRef,
    mapShellRef,
    mapVisibleLanterns,
    parliamentLanternRevealTimerRef,
    parliamentSelectionFrameRef,
    parliamentTransitionLanternsRef,
    parliaments,
    pendingOverviewRef,
    pendingParliamentCameraFallbackRef,
    pendingParliamentSelectionRef,
    queryClient,
    selectedParliament,
    selectionFetchInFlightRef,
    setFocusedIssueArea,
    setIsFullMapLanternZoom,
    setIsLanternDetailExpanded,
    setMapType,
    setParliamentFlightActive,
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedGroup,
    setSelectedNode,
    setSelectedParliament,
    usesHistoricalSnapshot,
    zoomModeRef,
  });

  const {
    commitPendingLanternNavigation,
    focusBlackoutZone,
    focusLatePowerOnZone,
    openLanternDetails,
    selectGroup,
  } = useLanternSelection({
    cameraPaddingRef,
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    fitToAllLanterns,
    groupSelectionCommitSequenceRef,
    isHistoricalMode,
    lanternNavigationSequenceRef,
    lanternNavigationTimerRef,
    lanterns,
    mapMovingRef,
    mapRef,
    mapShellRef,
    panelLanterns,
    parliamentSelectionFrameRef,
    parliamentTransitionLanternsRef,
    parliaments,
    pendingLanternNavigationRef,
    pendingParliamentSelectionRef,
    selectParliament,
    selectedAffectedRoad,
    selectedGroup,
    selectedParliament,
    selectedParliamentData,
    setFocusedIssueArea,
    setHoveredNode,
    setIsFullMapLanternZoom,
    setIsLanternDetailExpanded,
    setOpenDataSections,
    setParliamentFlightActive,
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedFreshness,
    setSelectedGroup,
    setSelectedMapStatuses,
    setSelectedNode,
    setSelectedParliament,
    setSelectedWarning,
    setShowContextPanel,
    zoomModeRef,
  });

  const { warmTimelineMode } = useTimelineWarmup({
    detailStatus,
    historicalDate,
    historicalHour,
    incidentDate,
    isLiveOverviewPending,
    mapTimelineMode,
    prefetchHistoricalHours,
    queryClient,
    selectedParliamentData,
  });

  const { selectHistoricalGroup } = useHistoricalGroupSelection({
    fitToSelectedParliament,
    focusHistoricalGroup,
    historicalAreaRecords: historicalArea?.allRecords,
    historicalGroupHierarchy,
    isHistoricalMode,
    selectedHistoricalGroup,
    selectedParliament,
    setIsLanternDetailExpanded,
    setSelectedHistoricalGroup,
    setSelectedHistoricalLantern,
  });

  // A group or lantern picked from Historical's search box (user, 10 Nov).
  const { pickSearchGroup, pickSearchLantern } = useHistoricalSearchPick({
    isHistoricalMode,
    mapRef,
    parliaments,
    selectedParliament,
    selectParliament,
    historicalGroupHierarchy,
    selectHistoricalGroup,
    setHistoricalLanternView,
    historicalArea,
    openHistoricalAreaLantern,
  });

  // Live -> Historical keeps the place, the area, its lanterns and the open
  // lantern (user, 27 Nov 2026), and Historical -> Live the same (30 Nov).
  // After useParliamentData: it switches the lantern view on after that
  // hook's mode-switch reset has switched it off.
  const {
    carryHistoricalIntoLive,
    carryLiveIntoHistorical,
    parkForIncidents,
    restoreFromIncidents,
  } = useLiveHistoricalCarry({
    cancelPendingLanternNavigation,
    historicalArea,
    historicalLanternView,
    isHistoricalMode,
    isLiveMode: mapTimelineMode === 'live',
    lanterns,
    mapRef,
    openHistoricalAreaLantern,
    openLanternDetails,
    parliamentVisualTarget,
    parliaments,
    selectedHistoricalLantern,
    selectedNode,
    selectedParliament,
    setHistoricalLanternView,
    setSelectedParliament,
  });

  const { resetSelection, returnToAllAreas, returnToParliamentView } = useSelectionReset({
    applyOverviewSnapshot,
    bootstrapOverview,
    cameraPaddingRef,
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    fitToAllLanterns,
    fitToSelectedParliament,
    isHistoricalMode,
    live3dZoomModeRef,
    mapMovingRef,
    mapRef,
    mapShellRef,
    parliamentSelectionFrameRef,
    pendingOverviewRef,
    pendingParliamentSelectionRef,
    resetCommitFrameRef,
    resetSourceCleanupRef,
    selectParliament,
    selectedParliamentData,
    setActiveIssueColorFilter,
    setActiveIssueFilter,
    setFocusedIssueArea,
    setHistoricalMapStatuses,
    setHistoricalViewport,
    setHoveredNode,
    setIsFullMapLanternZoom,
    setIsLanternDetailExpanded,
    setIsLive3dLanternZoom,
    setIsResetSourceHold,
    setOpenDataSections,
    setParliamentFlightActive,
    setParliamentVisualTarget,
    setSearchQuery,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedFreshness,
    setSelectedGroup,
    setSelectedMapStatuses,
    setSelectedNode,
    setSelectedOffReason,
    setSelectedParliament,
    setSelectedWarning,
    usesHistoricalSnapshot,
    zoomModeRef,
  });

  // Incidents: the Live map's click steps (area -> lanterns, right click back).
  const { clickIncidentGround, selectIncidentArea, stepBackIncidentMap } = useIncidentMapSteps({
    cameraPaddingRef,
    clearIncidentMapHover,
    flyToLanternLevel,
    incidentNight,
    mapRef,
    parliaments,
    resetToDefaultCamera,
  });

  const {
    changeMapType,
    handleMapContextMenu,
    onMouseMove,
    prefetchParliamentAtPointer,
    queryInteractiveFeatures,
    trackRightClickStart,
  } = useMapPointer({
    focusedIssueArea,
    focusedIssueAreaGeoJson,
    hoverFrameRef,
    hoveredIncidentFeatureKeyRef,
    hoveredIssueAreaKeyRef,
    incidentMapTooltipRef,
    isHistoricalLanternZoom,
    isHistoricalMode,
    isIncidentMode,
    issueAreaTooltipRef,
    mapMovingRef,
    mapRef,
    mapShellRef,
    parliaments,
    queryClient,
    resetSelection,
    returnToParliamentView,
    rightClickMoveCleanupRef,
    selectedAffectedRoad,
    selectedAffectedStatus,
    selectedGroup,
    selectedNode,
    selectedParliament,
    selectedParliamentData,
    setMapType,
    showFullMapIssueBars,
    showsHistoricalLanterns,
    stepBackIncidentMap,
    usesHistoricalSnapshot,
    visualSelectedParliament,
    wheelActiveRef,
  });

  const { handleMoveEnd, handleMoveStart, syncFullMapZoomMode, syncLive3dZoomMode } = useMapCamera({
    cameraIdleListenerRef,
    cameraLayerRestoreTimerRef,
    cameraLayerVisibilityRef,
    cameraSettleTimerRef,
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    clearIncidentMapHover,
    clearIssueAreaHover,
    commitOverviewSnapshotForScope,
    commitPendingLanternNavigation,
    heartbeatCommitTimerRef,
    hoverFrameRef,
    isHistoricalMode,
    lanternNavigationTimerRef,
    latestHeartbeatSnapshotRef,
    live3dZoomModeRef,
    mapMovingRef,
    mapRef,
    mapShellRef,
    parliamentLanternRevealTimerRef,
    parliamentSelectionFrameRef,
    pendingHeartbeatsRef,
    pendingLanternNavigationRef,
    pendingOverviewRef,
    pendingParliamentCameraFallbackRef,
    pendingParliamentSelectionRef,
    queueHeartbeatSnapshot,
    resetCommitFrameRef,
    resetSourceCleanupRef,
    rightClickMoveCleanupRef,
    setIsFullMapLanternZoom,
    setIsHistoricalLanternZoom,
    setIsLive3dLanternZoom,
    setParliamentFlightActive,
    syncDetailedViewportBounds,
    syncHistoricalViewport,
    usesHistoricalSnapshot,
    wheelTimeoutRef,
    zoomModeRef,
  });

  return (
    <div
      ref={mapShellRef}
      className="map-performance-shell relative flex h-full w-full overflow-hidden rounded-none bg-slate-100 dark:bg-[#000000] text-slate-900 dark:text-white transition-colors duration-300"
      onPointerDown={trackRightClickStart}
      onContextMenu={handleMapContextMenu}
    >
      {/* Live data only: Historical and Incidents never read either feed, and a
          disabled query still hands its cached rows to onSnapshot. */}
      <LatestHeartbeatBridge
        enabled={heartbeatBridgeReady && mapTimelineMode === 'live'}
        onSnapshot={queueHeartbeatSnapshot}
      />
      <SelmosRawTelemetryBridge
        enabled={selmosBridgeReady && mapTimelineMode === 'live'}
        onSnapshot={queueSelmosRawTelemetrySnapshot}
      />

      <div className="map-docked-panels absolute inset-0 z-0 bg-[#15191f]" style={mapDockStyle}>
        {/* No `key` here on purpose. Keying this on the style made a theme
            change unmount and rebuild the entire Mapbox instance -- new WebGL
            context, every source re-uploaded, the whole lantern collection
            re-serialized -- when all that was needed was setStyle, which
            react-map-gl does for a changed `mapStyle` prop. Its <Source> and
            <Layer> children re-add themselves on styledata, and
            applyBasemapStyleOverrides re-runs on style.load. */}
        {/* No initialViewState on purpose: the fitted city is the starting
            camera (handleMapRef, onLoad). On a recycled map (reuseMaps)
            react-map-gl 8.1's reuse() installs initialViewState as a
            CONTROLLED view state until the next prop update, so the fit
            jumped to in the synthetic load was overwritten by it -- every
            return to the Live Map from another module landed on the old
            fixed KL_CENTER instead of the default view (2026-11-03). */}
        <Map
          ref={handleMapRef}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          reuseMaps
          // Shaders compile ahead of use only on a real GPU (gpuSupport.js).
          // On a software GPU compiling every program up front froze the page
          // right after a reload; measured 8 Oct, on demand cut the start-up
          // freezes by a quarter (7.0 s -> 5.2 s) and opening an area was no
          // slower there.
          precompilePrograms={PRECOMPILE_SHADERS}
          antialias={false}
          performanceMetricsCollection={false}
          refreshExpiredTiles={false}
          fadeDuration={0}
          crossSourceCollisions={false}
          renderWorldCopies={false}
          minZoom={1}
          maxZoom={22}
          onMouseMove={onMouseMove}
          onMouseDown={prefetchParliamentAtPointer}
          onTouchStart={prefetchParliamentAtPointer}
          onWheel={handleWheel}
          onMouseLeave={(event) => {
            const canvas = event.target?.getCanvas?.();
            if (canvas) canvas.style.cursor = '';
            clearIssueAreaHover();
            clearIncidentMapHover();
          }}
          onMoveStart={handleMoveStart}
          onMoveEnd={handleMoveEnd}
          attributionControl
          dragPan={MAP_DRAG_PAN}
          scrollZoom={MAP_SCROLL_ZOOM}
          doubleClickZoom
          touchZoomRotate
          maxPitch={85}
          style={MAP_STYLE}
          // ==============================================================
          // STRICT LA-STYLE MAP OVERRIDES
          // ==============================================================
          onLoad={(e) => {
            const map = e.target;
            if (cameraLayerRestoreTimerRef.current) {
              window.clearTimeout(cameraLayerRestoreTimerRef.current);
              cameraLayerRestoreTimerRef.current = null;
            }
            cameraLayerVisibilityRef.current.clear();
            // Sprites are registered by applyBasemapStyleOverrides at the end
            // of this handler, along with everything else the style needs.
            // Normally handleMapRef has fitted the city long before this;
            // this covers a map that had no size when it was created. Never a
            // camera someone has already moved: the load event can land
            // seconds after the sidebar is usable (measured 9.9 s headless),
            // and resetting then threw away a lantern the operator had already
            // flown to from search (2026-10-12).
            if (!initialCameraAppliedRef.current) {
              map.resize();
              applyInitialCamera(map, { force: true });
              initialCameraAppliedRef.current = true;
            }
            setIsMapReady(true);
            mapRef.current?.resize?.();
            syncFullMapZoomMode(map);
            syncLive3dZoomMode(map);
            if (live3dZoomModeRef.current) {
              syncDetailedViewportBounds(map);
            }
            syncHistoricalViewport(map);

            applyBasemapStyleOverrides(map);
          }}
          onClick={(e) => {
            const features = queryInteractiveFeatures(e);
            /*
             * Inside one area of the live map, a click on the ground never
             * changes area (user rule 2026-10-12). An area's lanterns stand
             * well beyond its own boundary -- Seputeh's run into Lembah Pantai,
             * Bandar Tun Razak and past the KL line along Jalan Puchong -- and
             * a click there used to select the neighbouring area, or do
             * nothing at all outside KL, so those assets could not be reached.
             * It goes in to working depth at the spot instead, exactly as a
             * click inside the area does. Areas are chosen on the map only from
             * the KL view; inside one, the sidebar and Back change area.
             */
            const isInsideLiveArea = !usesHistoricalSnapshot && Boolean(visualSelectedParliament);
            const diveIntoArea = () => {
              // Down at pole level, or inside a focused cell, bare ground is a
              // miss: nothing moves.
              if (isAtLanternPoleZoom(e.target) || focusedIssueArea) return;
              flyToLanternLevel(e.lngLat?.lng, e.lngLat?.lat);
            };
            if (!features.length) {
              // Incidents: outside every area -- still the lanterns once an
              // area is picked, as on the Live map.
              if (isIncidentMode) clickIncidentGround(e, null);
              if (isInsideLiveArea) diveIntoArea();
              return;
            }

            const incidentNightFeature = isIncidentMode
              ? features.find((feature) => feature.properties?.marker_kind === 'incident_lantern')
              : null;
            if (incidentNightFeature) {
              const incidentId = incidentNightFeature.properties?.incident_id;
              const record = incidentNight.filteredRecords.find((item) => item.id === incidentId);
              if (record) {
                incidentNight.setSelectedId(record.id);
                focusIncidentNight(record);
              }
              return;
            }

            const clusterFeature = features.find((feature) => feature.properties?.cluster);
            if (clusterFeature) {
              const source = mapRef.current?.getSource(clusterFeature.source);
              const clusterId = clusterFeature.properties?.cluster_id;
              if (source && clusterId != null) {
                source.getClusterExpansionZoom(clusterId, (error, zoom) => {
                  if (error || !mapRef.current) return;
                  mapRef.current.flyTo({
                    center: clusterFeature.geometry.coordinates,
                    zoom: Math.min(
                      Math.max(Number(zoom), Number(mapRef.current.getZoom()) + 1),
                      16,
                    ),
                    duration: 700,
                    essential: true,
                  });
                });
              }
              return;
            }

            if (isIncidentMode) {
              // No fault light hit: an area picks it, or, with one picked,
              // the lanterns at the spot (user, 7 Dec 2026).
              const areaFeature = features.find((f) => f.layer?.id === 'parliament-fill');
              clickIncidentGround(e, areaFeature ? getParliamentName(areaFeature) : null);
              return;
            }

            if (showsHistoricalLanterns) {
              const lantern = features.find((f) =>
                LANTERN_INTERACTION_LAYER_IDS.includes(f.layer.id),
              );
              const record = lantern
                ? historicalArea.recordByIdentity.get(String(lantern.properties?.identity || ''))
                : null;
              if (record) openHistoricalAreaLantern(record);
              return;
            }

            const historicalLanternFeature = features.find((f) =>
              String(f.layer.id || '').startsWith('historical-issue-lantern-'),
            );
            if (historicalLanternFeature) {
              const props = historicalLanternFeature.properties || {};
              // The clicked polygon only carries the map-facing subset; the
              // record already merges the hour snapshot's full telemetry.
              const identity = String(props.id || props.lantern_id || props.node_id || '');
              openHistoricalLanternDetails(historicalRecordByIdentity.get(identity) || props);
              return;
            }

            const historicalFeature = features.find(
              (f) => f.layer.id === 'historical-issue-area-column',
            );
            if (historicalFeature) {
              selectIssueArea(historicalFeature.properties);
              return;
            }

            const issueAreaFeature = features.find((f) => f.layer.id === 'issue-area-column');
            if (issueAreaFeature) {
              selectIssueArea(issueAreaFeature.properties);
              return;
            }

            const allowLanternSelection = isLanternPickZoom(e.target);
            const lanternFeature = allowLanternSelection
              ? features.find((f) => LANTERN_INTERACTION_LAYER_IDS.includes(f.layer.id))
              : null;

            if (lanternFeature) {
              const featureIdentity = String(lanternFeature.properties?.identity || '');
              const nodeIndex = lanternFeature.properties.array_index;
              const node =
                displayedMapLanternByFeatureId.get(featureIdentity) ||
                displayedMapLanterns[nodeIndex];
              // Already down at pole level, so the clicked lantern is on screen:
              // select it in place and leave the camera exactly where the
              // operator put it. Higher up the poles are still points/clusters,
              // where the fly-to is a genuine navigation and stays enabled.
              if (node) openLanternDetails(node, { keepCamera: isAtLanternPoleZoom(e.target) });
              return;
            }

            const parliamentFeature = features.find((f) => f.layer.id === 'parliament-fill');
            if (isInsideLiveArea) {
              diveIntoArea();
              return;
            }
            if (parliamentFeature) {
              const key = normalizeName(getParliamentName(parliamentFeature));
              // Inside a focused area, or anywhere down at pole level, a click on
              // bare ground is a miss - not a request to leave. Swallow it so the
              // view never snaps back to the full map; panning and zooming stay
              // untouched because nothing here moves the camera.
              if (isAtLanternPoleZoom(e.target) || focusedIssueArea) return;
              // Re-clicking the parliament already in view used to toggle it
              // off and fly all the way out. Selection now only ever goes
              // inward; leaving is the explicit back/reset control. Inward
              // means all the way to working depth in one click: the operator
              // has already chosen this parliament, so a click inside it names
              // the spot they want to stand on, not a request to re-frame the
              // whole constituency they are already looking at.
              if (key && key === normalizeName(selectedParliament || '')) {
                flyToLanternLevel(e.lngLat?.lng, e.lngLat?.lat);
                return;
              }
              const p = parliaments.find((item) => item.key === key);
              if (p) selectParliament(p);
            }
          }}
        >
          <NavigationControl position="bottom-left" />

          <LanternInsightPopup
            hoveredNode={hoveredNode}
            helpers={lanternDetailsHelpers}
            onOpenDetails={(node) => {
              // The popup is anchored to a pole the operator is already looking
              // at, so opening it must not disturb the camera either.
              openLanternDetails(node, { keepCamera: isAtLanternPoleZoom(mapRef.current) });
              setHoveredNode(null);
            }}
          />

          <MapBaseLayers
            blackoutZones={blackoutZones}
            focusBlackoutZone={focusBlackoutZone}
            focusLatePowerOnZone={focusLatePowerOnZone}
            latePowerOnZones={latePowerOnZones}
            focusedIssueAreaGeoJson={focusedIssueAreaGeoJson}
            geoJsonData={geoJsonData}
            isBasemapDark={isBasemapDark}
            isFullMapLanternZoom={isFullMapLanternZoom}
            isSatelliteBasemap={isSatelliteBasemap}
            issueAreaGeoJson={issueAreaGeoJson}
            parliamentLabelsGeoJson={parliamentLabelsGeoJson}
            resolvedMapFocus={resolvedMapFocus}
            roadsGeoJson={roadsGeoJson}
            showLiveIssueColumns={showLiveIssueColumns}
            // Incidents keeps its own area pick; borders go once one is
            // picked, as on the Live map (user, 7 Dec 2026).
            visualSelectedParliament={
              isIncidentMode ? incidentNight.selection.parliament : visualSelectedParliament
            }
          />

          <IncidentMapLayers incidentNight={incidentNight} isIncidentMode={isIncidentMode} />

          <HistoricalMapLayers
            showOutOfServiceMarks={historicalMapStatuses.some(isLifecycleFilter)}
            historicalArea={historicalArea}
            historicalIssueAreaGeoJson={historicalIssueAreaGeoJson}
            historicalIssueLantern3dGeoJson={historicalIssueLantern3dGeoJson}
            historicalIssueLanternShadowGeoJson={historicalIssueLanternShadowGeoJson}
            isBasemapDark={isBasemapDark}
            isHistoricalMode={isHistoricalMode}
            selectedHistoricalGroup={selectedHistoricalGroup}
            selectedHistoricalLantern={selectedHistoricalLantern}
            showsHistoricalLanterns={showsHistoricalLanterns}
          />

          {!usesHistoricalSnapshot && (
            <LanternLayers
              isDarkMode={isBasemapDark}
              lantern3dPartsGeoJson={lantern3dPartsGeoJson}
              lanternsGeoJson={liveLanternsGeoJson}
              pointMinZoom={visualSelectedParliament ? undefined : FULL_MAP_LANTERN_ZOOM}
              // Keep the shadows visible throughout the camera movement so
              // the selected area never presents as an empty boundary.
              showLanternShadows={!parliamentFlightActive || Boolean(visualSelectedParliament)}
              showDetailedLanterns={shouldRenderDetailedLanterns}
              showOutOfServiceMarks={selectedMapStatuses.some(isLifecycleFilter)}
              suppressLanternsDuringParliamentTransition={holdAreaLanterns}
            />
          )}
        </Map>
      </div>

      <div className="map-camera-vignette pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {/* The scoped snapshot is several MB and takes seconds; until it lands
          the only points on screen are this area's faults. Say so, with both
          numbers, so a partial map is never mistaken for a finished one. */}
      {/* Not while the camera is still flying in: the area is applied when it
          stops, so the badge would only ever announce that wait (13 Nov). */}
      {isParliamentNetworkPartial && !parliamentFlightActive && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute left-1/2 top-14 z-[60] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-amber-400/30 bg-slate-950/90 px-3.5 py-2 shadow-xl shadow-slate-950/40 backdrop-blur-md"
        >
          <span
            className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-slate-700 border-t-amber-400"
            aria-hidden="true"
          />
          <span className="text-[11px] font-black leading-none text-slate-100">
            {parliamentNetworkLoadingLabel.title}
            <span className="ml-1.5 font-bold text-slate-400">
              {parliamentNetworkLoadingLabel.detail}
            </span>
            {parliamentNetworkLoadingLabel.reason && (
              <span className="ml-1.5 font-bold text-amber-300/80">
                · {parliamentNetworkLoadingLabel.reason}
              </span>
            )}
          </span>
        </div>
      )}

      {(showFullMapIssueBars || isHistoricalMode || focusedIssueArea) && (
        <IssueAreaTooltip ref={issueAreaTooltipRef} variant={focusedIssueArea ? 'focus' : 'bar'} />
      )}

      {isIncidentMode && <IncidentMapTooltip ref={incidentMapTooltipRef} />}

      <MapSidePanels
        pickSearchGroup={pickSearchGroup}
        pickSearchLantern={pickSearchLantern}
        HistoricalCoverageNavigator={HistoricalCoverageNavigator}
        HistoricalTrendSection={HistoricalTrendSection}
        IncidentNightNavigator={IncidentNightNavigator}
        activeIssueColorFilter={activeIssueColorFilter}
        activeOffReason={activeOffReason}
        changeIssueFilter={changeIssueFilter}
        changeMapType={changeMapType}
        clearIncidentMapHover={clearIncidentMapHover}
        commitHistoricalHour={commitHistoricalHour}
        filteredParliaments={filteredParliaments}
        focusIncidentNight={focusIncidentNight}
        selectIncidentArea={selectIncidentArea}
        fullMapLanternDisplayMode={fullMapLanternDisplayMode}
        getListedLanternStateInfo={getListedLanternStateInfo}
        historicalArea={historicalArea}
        historicalDate={historicalDate}
        historicalGroupHierarchy={historicalGroupHierarchy}
        historicalHour={historicalHour}
        historicalLanternView={historicalLanternView}
        historicalMapBaseParams={historicalMapBaseParams}
        historicalMapQuery={historicalMapQuery}
        historicalMapStatuses={historicalMapStatuses}
        historicalPanelDateLabel={historicalPanelDateLabel}
        historicalWindow={historicalWindow}
        incidentDate={incidentDate}
        incidentNight={incidentNight}
        isFullMapLanternDetailScope={isFullMapLanternDetailScope}
        isHistoricalMode={isHistoricalMode}
        isIncidentMode={isIncidentMode}
        isLiveOverviewFetching={isLiveOverviewFetching}
        isLiveOverviewPending={isLiveOverviewPending}
        liveDataStatus={liveDataStatus}
        mapType={mapType}
        openDataSections={openDataSections}
        openLanternDetails={openLanternDetails}
        overviewSummary={overviewSummary}
        parliaments={parliaments}
        prefetchParliament={prefetchParliament}
        resetSelection={resetSelection}
        resetToDefaultCamera={resetToDefaultCamera}
        returnToAllAreas={returnToAllAreas}
        searchQuery={searchQuery}
        searchResults={searchResults}
        selectGroup={selectGroup}
        selectHistoricalGroup={selectHistoricalGroup}
        selectParliament={selectParliament}
        selectedFreshness={selectedFreshness}
        selectedGroup={selectedGroup}
        selectedHistoricalFaultType={selectedHistoricalFaultType}
        selectedHistoricalGroup={selectedHistoricalGroup}
        selectedMapStatuses={selectedMapStatuses}
        selectedParliament={selectedParliament}
        selectedParliamentData={selectedParliamentData}
        selectedParliamentGroups={selectedParliamentGroups}
        setActiveIssueColorFilter={setActiveIssueColorFilter}
        setFullMapLanternDisplayMode={setFullMapLanternDisplayMode}
        setHistoricalLanternView={setHistoricalLanternView}
        setHistoricalMapStatuses={setHistoricalMapStatuses}
        setOpenDataSections={setOpenDataSections}
        setSearchQuery={setSearchQuery}
        setSelectedFreshness={setSelectedFreshness}
        setSelectedHistoricalFaultType={setSelectedHistoricalFaultType}
        setSelectedMapStatuses={setSelectedMapStatuses}
        setSelectedOffReason={setSelectedOffReason}
        setSelectedWarning={setSelectedWarning}
        setShowContextPanel={setShowContextPanel}
        setShowZonesPanel={setShowZonesPanel}
        showContextPanel={showContextPanel}
        showZonesPanel={showZonesPanel}
        showsHistoricalLanternToggle={showsHistoricalLanternToggle}
        showsHistoricalLanterns={showsHistoricalLanterns}
        sidePanelBottomInset={sidePanelBottomInset}
        // Stacked panel rows: the lanterns the area's map shows for them. The
        // city view carries fault points only, so it shows no number.
        stackedFilterCount={visualSelectedParliament ? displayedMapLanterns.length : null}
        stackedMarkedCount={stackedMarkedCount}
        stateCounts={stateCounts}
        usesHistoricalSnapshot={usesHistoricalSnapshot}
      />

      <MapDrawers
        IncidentNightDetailsPanel={IncidentNightDetailsPanel}
        bottomDrawerOffset={bottomDrawerOffset}
        focusIncidentNight={focusIncidentNight}
        historicalDrawerContext={historicalDrawerContext}
        incidentDate={incidentDate}
        incidentNight={incidentNight}
        isHistoricalMode={isHistoricalMode}
        isIncidentMode={isIncidentMode}
        isLanternDetailExpanded={isLanternDetailExpanded}
        lanternDetailsHelpers={lanternDetailsHelpers}
        mapTimelineMode={mapTimelineMode}
        selectedHistoricalLantern={selectedHistoricalLantern}
        selectedNode={selectedNode}
        selectedNodeHistory={selectedNodeHistory}
        selectedNodeHistoryError={selectedNodeHistoryError}
        selectedNodeHistoryLoading={selectedNodeHistoryLoading}
        selectedNodeIsSelmos={selectedNodeIsSelmos}
        selectedNodeProfile={selectedNodeProfile}
        selectedNodeProfileError={selectedNodeProfileError}
        selectedNodeWithRuleState={selectedNodeWithRuleState}
        setIsLanternDetailExpanded={setIsLanternDetailExpanded}
        setSelectedHistoricalLantern={setSelectedHistoricalLantern}
        setSelectedNode={setSelectedNode}
        showContextPanel={showContextPanel}
        showZonesPanel={showZonesPanel}
      />

      <HistoricalTimeControls
        commitHistoricalPosition={commitHistoricalPosition}
        historicalDate={historicalDate}
        historicalHour={historicalHour}
        historicalMapQuery={historicalMapQuery}
        historicalMinute={historicalMinute}
        historicalStepMinutes={historicalStepMinutes}
        isHistoricalMode={isHistoricalMode}
        prefetchHistoricalHours={prefetchHistoricalHours}
        scrubHistoricalPosition={scrubHistoricalPosition}
        setHistoricalStepMinutes={setHistoricalStepMinutes}
        showContextPanel={showContextPanel}
        showZonesPanel={showZonesPanel}
      />

      <MapModeBar
        alignHistoricalTimeToNow={alignHistoricalTimeToNow}
        carryHistoricalIntoLive={carryHistoricalIntoLive}
        carryLiveIntoHistorical={carryLiveIntoHistorical}
        historicalDate={historicalDate}
        incidentDate={incidentDate}
        incidentNight={incidentNight}
        isHistoricalMode={isHistoricalMode}
        isIncidentMode={isIncidentMode}
        mapTimelineMode={mapTimelineMode}
        parkForIncidents={parkForIncidents}
        restoreFromIncidents={restoreFromIncidents}
        resetToDefaultCamera={resetToDefaultCamera}
        selectHistoricalDate={selectHistoricalDate}
        selectIncidentDate={(date) => {
          setIncidentDate(date);
          incidentNight.reset();
        }}
        setHistoricalStepMinutes={setHistoricalStepMinutes}
        setIsLanternDetailExpanded={setIsLanternDetailExpanded}
        setMapTimelineMode={setMapTimelineMode}
        setParliamentVisualTarget={setParliamentVisualTarget}
        setSelectedAffectedRoad={setSelectedAffectedRoad}
        setSelectedGroup={setSelectedGroup}
        setSelectedNode={setSelectedNode}
        setSelectedParliament={setSelectedParliament}
        showContextPanel={showContextPanel}
        showZonesPanel={showZonesPanel}
        syncHistoricalViewport={syncHistoricalViewport}
        warmTimelineMode={warmTimelineMode}
      />
      <MapStatusNotices
        layerError={layerError}
        liveDataStatus={liveDataStatus}
        refetchOverview={refetchOverview}
        usesHistoricalSnapshot={usesHistoricalSnapshot}
      />
    </div>
  );
}

export default memo(MapView);
