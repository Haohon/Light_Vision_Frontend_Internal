/* eslint-disable react/prop-types */
// src/components/MapView.jsx
import { lazy, memo, startTransition, Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  isCancelledError,
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import Map, { Source, Layer, Marker, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { asArray } from '../api/client';
import { getHistoricalIssueMap, getHistoricalLanternSnapshot } from '../api/analytics';
import { getHeartbeatHistory, getLatestHeartbeats } from '../api/devices';
import { getSelmosNodeStatusHistory, getStoredSelmosRawTelemetryBulk } from '../api/selmos';
import { getPopupSummary, resolveActiveProfile } from '../api/timeProfiles';
import { getStreetlightHealthState } from '../api/streetlightHealth';
import { queryKeys } from '../query/queryKeys';
import useMapData from '../features/map/hooks/useMapData';
import {
  buildMapDetailOverviewQueryKey,
  fetchMapDetailOverview,
  prefetchMapDetailOverview,
  MAP_DETAIL_OVERVIEW_GC_MS,
  MAP_SCOPED_DETAIL_STALE_MS,
} from '../features/map/liveMapOverviewQuery';
import { normalizeLanternOverview } from '../features/map/mapData';
import { buildParliamentSummaryIndex } from '../features/map/parliamentSummary';
import {
  MAP_LEVEL,
  getLevelOrientation,
  getMapViewportPadding,
} from '../features/map/mapCameraFraming';
import {
  projectStreetlightRuleState,
  resolveStreetlightIdentity,
} from '../features/map/streetlightRuleState';
import BoundaryLayers from '../features/map/components/BoundaryLayers';
import IssueAreaLayers from '../features/map/components/IssueAreaLayers';
import IssueAreaTooltip from '../features/map/components/IssueAreaTooltip';
import IncidentMapTooltip from '../features/map/components/IncidentMapTooltip';
import LanternLayers from '../features/map/components/LanternLayers';
import {
  ISSUE_AREA_TYPE_FILTERS,
  countOperationalOff,
  isConnectivityOnlyState,
  toLiveMapStatusBucket,
  toOperationalStatus,
  FAULT_ISSUE_STATES,
  KL_CENTER,
  LANTERN_INTERACTION_LAYER_IDS,
  LIVE_3D_LANTERN_MIN_ZOOM,
  LIVE_HEX_COLUMN_STATES,
  MAPBOX_TOKEN,
  MAP_STYLES,
  BASEMAP_PALETTES,
  BASEMAP_GROUND_LAYERS,
  BASEMAP_PAINTED_PROPERTIES,
  BASEMAP_ROAD_WIDTH,
  isElevatedRoadLayer,
  isRailLayer,
  VALID_PARLIAMENTS,
  canonicalizeParliamentName,
  getParliamentColor,
} from '../features/map/mapConstants';
import {
  OFF_REASON_LABELS,
  OFF_REASON_MANUAL_OVERRIDE,
  OFF_REASON_SCHEDULED,
  getLanternOffReason,
  readOffReasonCounts,
  splitOperationalOff,
} from '../features/map/offReasons';
import {
  buildProvisionalLanternGeoJson,
  buildProvisionalPoleLanterns,
  lanternPositionKey,
  readLanternPositions,
  rememberLanternPositions,
} from '../features/map/lanternPositionCache';
import {
  buildIssueAreaBaselineBins,
  buildIssueAreaGeoJson,
  buildIssueFocusGeoJson,
  buildLanternPointsGeoJson,
  getHexBin,
  getLanternPointFeatureId,
  selectLiveLanternCollection,
  unpackIssueAreaBaselineBins,
} from '../features/map/mapGeoJson';
import {
  buildHistoricalGroupHierarchy,
  historicalFeatureGroupId,
  historicalFeatureState,
  historicalRetainedColor,
  isHistoricalFaultState,
  isWithinHistoricalGeometryBounds,
  padHistoricalGeometryBounds,
  HISTORICAL_ISSUE_COLORS,
  HISTORICAL_ISSUE_LABELS,
  historicalStatusToLanternState,
} from '../features/map/historicalHierarchy';
import {
  HISTORICAL_DEFAULT_STEP_MINUTES,
  HISTORICAL_HOURS,
  HISTORICAL_ISSUE_CACHE_VERSION,
  HISTORICAL_OPERATION_START_HOUR,
  HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES,
  buildHistoricalTimeSteps,
  getHistoricalCursorTime,
  getHistoricalCursorWindowEnd,
  isStandingAtHistoricalCursor,
  formatMalaysiaDateInput,
  getHistoricalHourIndex,
  getHistoricalMaxStepIndex,
  resolveHistoricalCalendarDate,
  resolveHistoricalRequestDate,
  shiftIsoDate,
} from '../features/map/historicalNight';
import { useUiStore } from '../store';
import CoverageNavigator from './map/CoverageNavigator';
import HistoricalDateBar from './map/HistoricalDateBar';
import HistoricalStepNav from './map/HistoricalStepNav';
import HistoricalTimelineRail from './map/HistoricalTimelineRail';
import LanternDetailsDrawer from './map/LanternDetailsDrawer';
import LanternInsightPopup from './map/LanternInsightPopup';
import MapDataPanel from './map/MapDataPanel';
import {
  getLanternOrientationKey,
  LANTERN_ORIENTATION_EVENT,
  loadLanternBearings,
} from '../utils/lanternOrientation';
import { getStreetlightRuleWarning } from '../utils/streetlightRulePresentation';
import {
  getHeartbeatTimeMs,
  getLanternDisplayState,
  getLanternIssueState,
  getLastKnownLanternDisplayState,
  isRecordFreshForDisplay,
  getLanternFreshness,
  isWithinDayBurnerWindow,
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
  nextMorningResetMs,
  selectNewerHeartbeatSnapshot,
} from '../utils/lanternStatus';
import { deriveFreshBlackoutGroups } from '../features/notifications/notificationHierarchy';
import { lastCompletedNightDate } from '../features/incidents/incidentMap';
import { prefetchIncidentNightMap, useIncidentNightMap } from '../features/map/hooks/useIncidentNightMap';
import { hasUsableIncidentCoordinates } from '../features/incidents/incidentNightMap';
import { prefetchHistoricalTrend } from '../features/map/hooks/useHistoricalTrend';
import { registerIncidentNightIcons } from '../features/map/incidentNightIcons';
import { registerFaultOverviewIcons } from '../features/map/faultOverviewIcons';
import IncidentNightSummaryPanel from './map/IncidentNightSummaryPanel';
import { MapPanelSkeleton } from './map/MapPanelPrimitives';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './map/mapPanelLayout';
import {
  isBlackoutIncidentText,
  isCriticalIncidentText,
  isSupplyFaultIncidentText,
} from '../utils/incidentSeverity';
import {
  areLanternsOnSamePoleLocation,
  buildRoadSegments,
  circlePolygonMeters,
  getAveragePosition,
  getBearingFromMeters,
  getLanternPosition,
  getLocalMetersFrom,
  getRoadFacingBearing,
  metersToLngLatByBearing,
  buildLanternGroundPositions,
  findCoincidentLanterns,
  LANTERN_ARM_HEAD_REACH_M,
  normalizeBearing,
  rectanglePolygonMeters,
} from '../features/map/geometry/index.js';

const HistoricalCoverageNavigator = lazy(() => import('./map/HistoricalCoverageNavigator'));
const IncidentNightNavigator = lazy(() => import('./map/IncidentNightNavigator'));
const IncidentNightDetailsPanel = lazy(() => import('./map/IncidentNightDetailsPanel'));

// -------------------------------------------------------------
// HELPER FUNCTIONS
// -------------------------------------------------------------
const getParliamentName = (feature) => feature?.properties?.Parliament || feature?.properties?.PARLIMEN || feature?.properties?.parlimen || 'Unknown Zone';
const normalizeName = canonicalizeParliamentName;
const normalizeGroupName = (value = '') => String(value || '')
  .trim()
  .toUpperCase()
  .replace(/\s*\/\s*/g, '/')
  .replace(/\s+/g, ' ');
const getMalaysiaHour = (date = new Date()) => Number(new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  hour12: false,
}).format(date));
// The view always opens on 18:00, the start of an operational day. Before
// 18:00 has struck locally, today's rail has not begun, so the most recent
// operational day is yesterday's -- opening on a rail whose whole span is in
// the future would show an empty map and no way to tell why.
const getInitialHistoricalNightSelection = (date = new Date()) => {
  const hasTonightBegun = getMalaysiaHour(date) >= HISTORICAL_OPERATION_START_HOUR;
  const today = formatMalaysiaDateInput(date);
  return {
    operationDate: hasTonightBegun ? today : shiftIsoDate(today, -1),
    hour: HISTORICAL_OPERATION_START_HOUR,
    minute: 0,
  };
};
const emptyFeatureCollection = { type: 'FeatureCollection', features: [] };

// Background bookkeeping that must never land on a frame the camera is using.
const runWhenIdle = (task) => {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(task, { timeout: 3000 });
    return;
  }
  window.setTimeout(task, 0);
};

/*
| Becomes true one idle frame after `active`, plus `delayMs`.
|
| Returning to the Live Map from another module re-mounts every query this page
| owns, and TanStack revalidates all of them in the same tick. Measured against
| the staging API, that tick carries a 4.4 MB overview, a 330 KB / 38k-row
| heartbeat snapshot and the bulk SELMOS telemetry -- three main-thread JSON
| parses, each followed by a rebuild of the lantern collection -- and they land
| on the very frames the recycled Mapbox instance is re-adding its sources on.
| (react-map-gl's `reuseMaps` keeps the map alive across the navigation, but its
| <Source> children still remove and re-add every layer on unmount/remount, so
| the 40k-feature upload is paid again regardless.)
|
| Within ~25s of leaving, every one of those queries is still fresh and none of
| them refetch, which is why a quick there-and-back felt fine and two minutes on
| Statistics did not.
|
| The overview has to revalidate immediately -- it is what the map draws. The
| two bridges below are enrichment (heartbeat freshness, and drawer telemetry
| that is not on screen yet), so they wait for the first idle frame instead of
| competing for it, and they are staggered so their two parses cannot share one.
*/
const useDeferredUntilIdle = (active, delayMs = 0) => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!active) {
      setReady(false);
      return undefined;
    }
    let cancelled = false;
    let timer = 0;
    runWhenIdle(() => {
      if (cancelled) return;
      if (!delayMs) {
        setReady(true);
        return;
      }
      timer = window.setTimeout(() => {
        if (!cancelled) setReady(true);
      }, delayMs);
    });
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [active, delayMs]);

  return ready;
};

const EMPTY_ARRAY = [];
const HISTORICAL_DETAIL_ZOOM = 14;
const HISTORICAL_LANTERN_MIN_ZOOM = 15.5;
// Where a group drill-down lands.
//
// Two thresholds have to be cleared before a lantern is actually visible, and
// clearing only the first is what made the drill-down land on a red slab:
//   - the issue-area hex columns draw up to HISTORICAL_LANTERN_MIN_ZOOM + 0.5
//     (16.0), so below that the density bar covers the very lantern you opened
//     the group to inspect;
//   - the pole model is 10.1 m tall, which at zoom 16 is about 4 screen pixels.
// At KL's latitude the pole is ~20px at 18.25 (the existing
// AREA_FOCUS_HISTORICAL_ZOOM), ~34px at 19, and its arm only becomes readable
// past ~18.5. So the drill-down targets 19 and refuses to settle below 18.4.
const HISTORICAL_GROUP_FOCUS_ZOOM = 19;
const HISTORICAL_GROUP_MIN_FOCUS_ZOOM = 18.4;
const HISTORICAL_GROUP_MAX_FOCUS_ZOOM = 20;
// Matches the live map's single-lantern camera in `flyToPoint`, so inspecting a
// lantern is framed the same way in all three tabs.
const HISTORICAL_GROUP_FOCUS_PITCH = 54;
const HISTORICAL_GROUP_FOCUS_BEARING = -18;
const HISTORICAL_VIEWPORT_GRID_DEGREES = 0.0025;
const HISTORICAL_VIEWPORT_PADDING_RATIO = 0.18;
const KL_DEFAULT_BOUNDS = {
  north: 3.35,
  south: 2.93,
  east: 101.95,
  west: 101.43,
  zoom: 11.35
};
const normalizeHistoricalSnapshot = (snapshot) => {
  if (!snapshot?.data || !Array.isArray(snapshot.data.features)) return snapshot;

  const features = snapshot.data.features
    .filter((feature) => feature?.properties?.kind !== 'aggregate')
    .map((feature) => {
      const rawStatus = String(feature?.properties?.status || '').trim().toUpperCase();
      const state = historicalStatusToLanternState(rawStatus);
      return {
        ...feature,
        properties: {
          ...feature.properties,
          state,
        },
      };
    });

  return {
    ...snapshot,
    total_features: features.length,
    data: {
      ...snapshot.data,
      features,
    },
  };
};
const HISTORICAL_WINDOW_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const formatHistoricalWindowLabel = (window, date, hour) => {
  const from = window?.from ? new Date(window.from) : null;
  const to = window?.to ? new Date(window.to) : null;
  if (from && to && !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
    return `${date} · ${HISTORICAL_WINDOW_TIME.format(from)}-${HISTORICAL_WINDOW_TIME.format(to)} MYT`;
  }
  const padded = String(Number(hour) || 0).padStart(2, '0');
  return `${date} · ${padded}:00-${padded}:59 MYT`;
};

const quantizeHistoricalViewport = (viewport) => {
  if (!viewport) return null;
  const queryZoom = HISTORICAL_DETAIL_ZOOM;
  const spanLat = Math.max(0.001, Number(viewport.north) - Number(viewport.south));
  const spanLng = Math.max(0.001, Number(viewport.east) - Number(viewport.west));
  const latPad = spanLat * HISTORICAL_VIEWPORT_PADDING_RATIO;
  const lngPad = spanLng * HISTORICAL_VIEWPORT_PADDING_RATIO;
  const grid = HISTORICAL_VIEWPORT_GRID_DEGREES;
  const roundOut = (value, direction) => (
    Number((direction === 'up' ? Math.ceil(value / grid) : Math.floor(value / grid)) * grid).toFixed(6)
  );
  return {
    north: Math.min(90, Number(roundOut(Number(viewport.north) + latPad, 'up'))),
    south: Math.max(-90, Number(roundOut(Number(viewport.south) - latPad, 'down'))),
    east: Math.min(180, Number(roundOut(Number(viewport.east) + lngPad, 'up'))),
    west: Math.max(-180, Number(roundOut(Number(viewport.west) - lngPad, 'down'))),
    zoom: queryZoom,
  };
};

const normalizeIdentifier = (value) => String(value ?? '').trim();

const getPhysicalAsset = (lantern = {}) => (
  lantern.physical_asset
  || lantern.physicalAsset
  || lantern.asset
  || lantern.asset_details
  || lantern.physicalAssetDetails
  || lantern.physical_asset_details
  || lantern.details?.physical_asset
  || lantern.details?.physicalAsset
  || lantern.live?.physical_asset
  || {}
);

const getPoleId = (lantern = {}) => normalizeIdentifier(firstPresent(
  lantern.pole_id,
  lantern.poleId,
  lantern.poleID,
  typeof lantern.pole === 'string' || typeof lantern.pole === 'number' ? lantern.pole : undefined,
  lantern.pole_code,
  lantern.poleCode,
  lantern.pole?.id,
  lantern.pole?.pole_id,
  lantern.pole?.poleId,
  lantern.details?.pole_id,
  lantern.details?.poleId,
  lantern.live?.pole_id,
  lantern.live?.poleId,
  getPhysicalAsset(lantern).pole_id,
  getPhysicalAsset(lantern).poleId,
  getPhysicalAsset(lantern).poleID,
  typeof getPhysicalAsset(lantern).pole === 'string' || typeof getPhysicalAsset(lantern).pole === 'number' ? getPhysicalAsset(lantern).pole : undefined,
  getPhysicalAsset(lantern).pole_code,
  getPhysicalAsset(lantern).poleCode
));

const getArmSlot = (lantern = {}) => {
  const value = firstPresent(
    lantern.arm_slot,
    lantern.armSlot,
    lantern.arm_slot_id,
    lantern.armSlotId,
    lantern.arm_number,
    lantern.armNumber,
    lantern.arm,
    lantern.slot,
    lantern.pole?.arm_slot,
    lantern.pole?.armSlot,
    lantern.details?.arm_slot,
    lantern.details?.armSlot,
    lantern.live?.arm_slot,
    lantern.live?.armSlot,
    getPhysicalAsset(lantern).arm_slot,
    getPhysicalAsset(lantern).armSlot,
    getPhysicalAsset(lantern).arm_slot_id,
    getPhysicalAsset(lantern).armSlotId
  );
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).match(/\d+/)?.[0] ?? value);
  return Number.isFinite(numeric) ? numeric : null;
};




















const getDevicePower = (device) => {
  const power = Number(device?.pwr ?? device?.power ?? device?.power_consumption ?? device?.active_power ?? device?.powerW ?? device?.power_w);
  return Number.isFinite(power) ? power : 0;
};

const getNodeZone = (device) => {
  const raw = device?.parliament || device?.parlimen || device?.region || device?.zone;
  return raw ? canonicalizeParliamentName(raw) : device?.group_id || 'Unassigned';
};
const getLanternDisplayId = (device) => device?.lantern_id || device?.lanternId || device?.node_id || device?.eui64 || device?.id || 'Unknown lantern';
const lanternIdentityKeysCache = new WeakMap();
const lanternIdentitySetCache = new WeakMap();
const deviceGroupNamesCache = new WeakMap();
const normalizedDeviceGroupNamesCache = new WeakMap();
const selmosDeviceCache = new WeakMap();
const groupTargetNormalizationCache = new globalThis.Map();
const getLanternIdentityKeys = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && lanternIdentityKeysCache.has(device)) {
    return lanternIdentityKeysCache.get(device);
  }
  const keys = [
    device.lantern_id,
    device.lanternId,
    device.node_id,
    device.eui64,
    device.device_eui64,
    device.id,
  ].map(normalizeIdentifier).filter(Boolean);
  if (canCache) lanternIdentityKeysCache.set(device, keys);
  return keys;
};
const getLanternIdentitySet = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && lanternIdentitySetCache.has(device)) {
    return lanternIdentitySetCache.get(device);
  }
  const identities = new Set(getLanternIdentityKeys(device));
  if (canCache) lanternIdentitySetCache.set(device, identities);
  return identities;
};
const isSameLantern = (a, b) => {
  const aKeys = getLanternIdentitySet(a);
  return getLanternIdentityKeys(b).some((key) => aKeys.has(key));
};
const getLanternLiveStatusSignature = (device = {}) => [
  device.last_seen,
  device.last_seen_at,
  device.ts_ms,
  device.controller_status,
  device.availability_status,
  device.current_state,
  device.status,
  device.lamp_state,
  device.health_status,
  device.fault_code,
  device.fault_domain,
  device.classification_authority,
  device.rule_id,
  device.active_rule_id,
  device.candidate_rule_id,
  device.lifecycle_status,
  device.rule_version,
  device.priority,
  device.lantern_fault_code,
  device.lantern_fault_status,
  device.brightness,
  device.pwr ?? device.power,
].map((value) => String(value ?? '')).join('|');
const getGroupName = (device) => device?.group_id || device?.zone_name || device?.road_name || device?.road || device?.street || device?.street_name || device?.group_name || device?.jalan_name || device?.jalan || device?.location_name || device?.site_name || 'Unassigned group';
const getDeviceGroupNames = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && deviceGroupNamesCache.has(device)) {
    return deviceGroupNamesCache.get(device);
  }
  const names = [
    device.blackout_group_id,
    device.group_id,
    device.zone_name,
    device.zone,
    device.road_name,
    device.road,
    device.street,
    device.street_name,
    device.group_name,
    device.jalan_name,
    device.jalan,
    device.location_name,
    device.site_name,
  ].filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => String(value).trim());
  if (canCache) deviceGroupNamesCache.set(device, names);
  return names;
};
const normalizeMatchName = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
const getNormalizedDeviceGroupNames = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && normalizedDeviceGroupNamesCache.has(device)) {
    return normalizedDeviceGroupNamesCache.get(device);
  }
  const names = getDeviceGroupNames(device).map(normalizeMatchName).filter(Boolean);
  if (canCache) normalizedDeviceGroupNamesCache.set(device, names);
  return names;
};
const normalizeGroupTarget = (value) => {
  const cacheKey = String(value || '');
  if (groupTargetNormalizationCache.has(cacheKey)) {
    return groupTargetNormalizationCache.get(cacheKey);
  }
  const normalized = normalizeMatchName(cacheKey);
  if (groupTargetNormalizationCache.size >= 512) {
    groupTargetNormalizationCache.clear();
  }
  groupTargetNormalizationCache.set(cacheKey, normalized);
  return normalized;
};
const isDeviceInGroup = (device, groupName) => {
  const target = normalizeGroupTarget(groupName);
  if (!target) return false;
  return getNormalizedDeviceGroupNames(device).includes(target);
};
const getDeviceGroupId = (device) => device?.group_id || device?.zone_name || device?.jalan || device?.road_name || device?.road || device?.group_name || device?.blackout_group_id || '';
const isSelmosDevice = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && selmosDeviceCache.has(device)) return selmosDeviceCache.get(device);
  const result = device?.is_selmos === true || [
    device?.node_class,
    device?.source,
    device?.data_source,
    device?.source_system,
    device?.provider,
    device?.integration,
  ].some((value) => normalizeMatchName(value).includes('selmos'));
  if (canCache) selmosDeviceCache.set(device, result);
  return result;
};
const groupBearingContextCache = new WeakMap();

const getGroupBearingContext = (devices = []) => {
  if (!Array.isArray(devices) || !devices.length) return new globalThis.Map();
  if (groupBearingContextCache.has(devices)) return groupBearingContextCache.get(devices);
  const context = buildGroupBearingContext(devices);
  groupBearingContextCache.set(devices, context);
  return context;
};

const buildGroupBearingContext = (devices = []) => {
  const positionsByGroup = new globalThis.Map();
  const positionKeysByGroup = new globalThis.Map();
  devices.forEach((device) => {
    const position = getLanternPosition(device);
    if (!position) return;
    const keys = getNormalizedDeviceGroupNames(device);
    keys.forEach((key) => {
      const positions = positionsByGroup.get(key) || [];
      const positionKeys = positionKeysByGroup.get(key) || new Set();
      const positionKey = `${position[0].toFixed(7)}:${position[1].toFixed(7)}`;
      if (!positionKeys.has(positionKey)) {
        positionKeys.add(positionKey);
        positions.push(position);
      }
      positionsByGroup.set(key, positions);
      positionKeysByGroup.set(key, positionKeys);
    });
  });

  const context = new globalThis.Map();
  positionsByGroup.forEach((positions, key) => {
    if (positions.length < 2) return;
    const centroid = positions.reduce(
      ([lngTotal, latTotal], [lng, lat]) => [lngTotal + lng, latTotal + lat],
      [0, 0]
    ).map((total) => total / positions.length);
    let covarianceXX = 0;
    let covarianceYY = 0;
    let covarianceXY = 0;
    let maxDistance = 0;
    positions.forEach((position) => {
      const [dx, dy] = getLocalMetersFrom(centroid, position);
      covarianceXX += dx * dx;
      covarianceYY += dy * dy;
      covarianceXY += dx * dy;
      maxDistance = Math.max(maxDistance, Math.hypot(dx, dy));
    });
    if (maxDistance <= 0.25) return;
    const principalAngle = 0.5 * Math.atan2(
      2 * covarianceXY,
      covarianceXX - covarianceYY
    );
    context.set(key, {
      centroid,
      roadAxisBearing: getBearingFromMeters(
        Math.cos(principalAngle),
        Math.sin(principalAngle),
        90
      ),
    });
  });
  return context;
};

const getBearingFromGroupContext = (device, groupContext, fallback = 90) => {
  const position = getLanternPosition(device);
  if (!position) return fallback;
  const keys = getNormalizedDeviceGroupNames(device);
  const alignment = keys.map((key) => groupContext.get(key)).find(Boolean);
  if (!alignment) return fallback;

  const [toCentroidDx, toCentroidDy] = getLocalMetersFrom(position, alignment.centroid);
  const rightBearing = normalizeBearing(alignment.roadAxisBearing + 90);
  const rightAngle = (rightBearing * Math.PI) / 180;
  const rightDot = (toCentroidDx * Math.sin(rightAngle)) + (toCentroidDy * Math.cos(rightAngle));
  if (Math.abs(rightDot) > 0.25) {
    return rightDot > 0 ? rightBearing : normalizeBearing(alignment.roadAxisBearing - 90);
  }
  return rightBearing;
};

const getNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const formatDetailValue = (value, fallback = '--') => {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
};

const firstPresent = (...values) => values.find((value) => value !== null && value !== undefined && value !== '');

const extractHeartbeatHistoryRows = (payload) => {
  const historyKeys = ['items', 'data', 'rows', 'devices', 'heartbeats', 'history', 'records', 'results', 'points', 'timeline'];
  const visit = (value, depth = 0) => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'object' || depth > 4) return [];

    for (const key of historyKeys) {
      if (Array.isArray(value[key])) return value[key];
    }

    for (const key of historyKeys) {
      const nested = visit(value[key], depth + 1);
      if (nested.length) return nested;
    }

    return [];
  };

  const rows = visit(payload);
  return rows.length ? rows : asArray(payload).filter((row) => row && typeof row === 'object');
};

const SELMOS_TELEMETRY_FIELDS = new Set([
  'ack_code',
  'node_id',
  'time_stamp',
  'vrms',
  'irms',
  'pwr',
  'on_ctrl',
  'off_ctrl',
  'dim_ctrl',
  'ctrl_mode',
  'lamp_ctrl',
  'ac_status',
  'dc_status',
  'msg_id',
  'siv',
  'hdop',
  'gps_timefix',
  'zcd',
  'vsensor',
  'auto_profile',
  'queue_msg',
  'pf',
  'raw_vrms',
  'raw_irms',
  'raw_pwr',
  'raw_pf',
]);

const isSelmosTelemetryRow = (value) => (
  Boolean(value)
  && !Array.isArray(value)
  && typeof value === 'object'
  && Object.keys(value).some((key) => SELMOS_TELEMETRY_FIELDS.has(key))
);

const extractSelmosStatusHistoryRows = (payload) => {
  const visit = (value, depth = 0) => {
    if (!value || depth > 4) return [];
    if (Array.isArray(value)) {
      return value.flatMap((item) => visit(item, depth + 1));
    }
    if (typeof value !== 'object') return [];
    if (isSelmosTelemetryRow(value)) return [value];

    const containerKeys = [
      'rows',
      'items',
      'data',
      'history',
      'status_history',
      'records',
      'results',
      'latest_status',
      'latestStatus',
      'telemetry',
      'raw_telemetry',
      'rawTelemetry',
      'raw',
    ];
    for (const key of containerKeys) {
      const rows = visit(value[key], depth + 1);
      if (rows.length) return rows;
    }
    return [];
  };

  return visit(payload);
};

const buildCanonicalSelmosTelemetryRow = (device = {}) => {
  const sources = [
    device?.raw,
    device?.raw_telemetry,
    ...extractSelmosStatusHistoryRows(device),
    device?.selmos_latest_status,
    device?.latest_status,
    device,
  ].filter((value) => value && typeof value === 'object' && !Array.isArray(value));
  const read = (...keys) => {
    for (const source of sources) {
      for (const key of keys) {
        const value = source?.[key];
        if (value !== null && value !== undefined && value !== '') return value;
      }
    }
    return null;
  };
  const powerFactorSource = String(read('power_factor_source') || '');
  const telemetrySource = String(read('telemetry_source') || 'unknown');
  const acknowledgementCode = read('ack_code', 'acknowledgement_code');

  // Keep a single stable field order/schema whether the source is a live raw
  // response, synchronized storage, or the normalized map point.
  return {
    time_stamp: read('time_stamp', 'reported_at', 'raw_reported_at', 'last_seen_at', 'last_seen', 'refresh_time', 'generate_time'),
    dc_status: read('dc_status'),
    vrms: read('vrms', 'voltage', 'raw_vrms', 'raw_voltage'),
    irms: read('irms', 'current', 'raw_irms', 'raw_current'),
    pwr: read('pwr', 'power', 'active_power', 'raw_pwr', 'raw_power'),
    // Do not place a calculated value into the provider's raw `pf` field.
    // Derived power factor remains clearly labelled in the Electrical card.
    pf: powerFactorSource.startsWith('derived_') ? null : read('pf', 'power_factor', 'raw_pf', 'raw_power_factor'),
    node_id: read('node_id', 'node', 'lantern_id'),
    ack_code: acknowledgementCode,
    msg_id: read('msg_id', 'message_id'),
    siv: read('siv', 'satellite_info'),
    hdop: read('hdop'),
    gps_timefix: read('gps_timefix', 'gps_time_fix'),
    ac_status: read('ac_status'),
    zcd: read('zcd', 'zero_cross_detection'),
    vsensor: read('vsensor', 'voltage_sensor'),
    off_ctrl: read('off_ctrl', 'off_control'),
    on_ctrl: read('on_ctrl', 'on_control'),
    dim_ctrl: read('dim_ctrl', 'dim', 'brightness', 'dim_level'),
    auto_profile: read('auto_profile'),
    ctrl_mode: read('ctrl_mode', 'control_mode'),
    lamp_ctrl: read('lamp_ctrl', 'lamp_control'),
    queue_msg: read('queue_msg', 'queue_message'),
    __telemetryMeta: {
      source: telemetrySource,
      liveRefreshOk: device?.live_refresh_ok !== false,
      providerPlaceholder: String(acknowledgementCode || '').trim().toUpperCase() === 'FAKE',
    },
  };
};

const normalizePopupEui64 = (value) => String(value || '').trim().replace(/^0x/i, '').toUpperCase();

const normalizeProfileIndex = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 5 ? number : null;
};

const parseControlProfileAutoProfile = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  const parsed = /^0x/i.test(text)
    ? Number.parseInt(text, 16)
    : (/^[0-9a-fA-F]{2}$/.test(text) ? Number.parseInt(text, 16) : Number(text));
  if (!Number.isFinite(parsed)) return null;
  return normalizeProfileIndex((parsed >> 4) & 0x0f);
};

const getHeartbeatActiveProfile = (heartbeat = {}) => {
  const autoProfile = normalizeProfileIndex(heartbeat.auto_profile);
  if (autoProfile !== null) return { activeProfile: autoProfile, field: 'auto_profile' };

  const activeProfile = normalizeProfileIndex(heartbeat.heartbeat_active_profile ?? heartbeat.active_profile);
  if (activeProfile !== null) return { activeProfile, field: 'active_profile' };

  const controlProfile = parseControlProfileAutoProfile(heartbeat.control_profile ?? heartbeat.ctrl_profile);
  if (controlProfile !== null) return { activeProfile: controlProfile, field: 'control_profile' };

  return { activeProfile: null, field: null };
};

const formatMaybeNumber = (value, digits = 2, unit = '') => {
  // Number(null) and Number('') are both 0, a finite number, so a genuinely
  // MISSING reading (no field on the payload at all) rendered as a confirmed
  // "0.00V" indistinguishable from a real zero measurement -- misleading on a
  // system where operators need to trust every displayed number. Reject the
  // "nothing here" values explicitly before the numeric coercion.
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return `${number.toFixed(digits)}${unit}`;
};

const TIMETABLE_KEYS = [
  { key: 't_on', label: 'ON', aliases: ['on', 'tOn', 'turn_on', 'start'] },
  { key: 't1', label: 'T1', aliases: ['T1'] },
  { key: 't2', label: 'T2', aliases: ['T2'] },
  { key: 't3', label: 'T3', aliases: ['T3'] },
  { key: 't4', label: 'T4', aliases: ['T4'] },
  { key: 't5', label: 'T5', aliases: ['T5'] },
  { key: 't_off', label: 'OFF', aliases: ['off', 'tOff', 'turn_off', 'end'] },
];

const formatProfileStageTime = (stage = {}) => {
  const formattedTime = firstPresent(stage.time, stage.at, stage.label_time);
  if (formattedTime) return String(formattedTime);
  const hour = Number(stage.h ?? stage.hour ?? stage.hours);
  const minute = Number(stage.m ?? stage.minute ?? stage.minutes ?? 0);
  if (!Number.isFinite(hour)) return '--';
  return `${String(hour).padStart(2, '0')}:${String(Number.isFinite(minute) ? minute : 0).padStart(2, '0')}`;
};

const formatProfileStageBrightness = (stage = {}, profile = {}, key = '', label = '') => {
  const profileData = profile && !Array.isArray(profile) ? profile : {};
  const lowerLabel = label.toLowerCase();
  const dim = firstPresent(
    stage.d,
    profileData[`${key}_dim`],
    profileData[`${key}_dimming`],
    profileData[`${key}_dim_level`],
    profileData[`${key}_dim_percent`],
    profileData[`${key}_dim_percentage`],
    profileData[`${key}_brightness`],
    profileData[`${key}_brightness_percent`],
    profileData[`${key}_brightness_pct`],
    profileData[`${key}_pwm`],
    profileData[`${lowerLabel}_dim`],
    profileData[`${lowerLabel}_dimming`],
    profileData[`${lowerLabel}_brightness`],
    profileData[`${lowerLabel}_pwm`],
    stage.dim,
    stage.dimming,
    stage.dimming_percent,
    stage.dimming_percentage,
    stage.dim_level,
    stage.dim_percent,
    stage.dim_percentage,
    stage.brightness,
    stage.brightness_percent,
    stage.brightness_pct,
    stage.display_brightness,
    stage.output_brightness,
    stage.target_brightness,
    stage.percentage,
    stage.percent,
    stage.value,
    stage.level,
    stage.pwm
  );
  const number = Number(typeof dim === 'string' ? dim.replace('%', '') : dim);
  return Number.isFinite(number) ? `${number}%` : '--';
};

const isProfileStageEnabled = (key, stage = {}) => {
  if (!stage) return false;
  if (key === 't_on' || key === 't_off') return true;
  if (stage.en === undefined || stage.en === null) return true;
  return stage.en === true || stage.en === 1 || stage.en === '1' || String(stage.en).trim().toLowerCase() === 'true';
};

const hasTimetableStages = (value) => {
  if (!value) return false;
  if (Array.isArray(value)) return value.length > 0;
  return TIMETABLE_KEYS.some(({ key, aliases = [] }) => (
    Boolean(value[key]) || aliases.some((alias) => Boolean(value[alias]))
  ));
};

const getProfilePayload = (summary = {}) => {
  const summaryData = summary || {};
  const candidates = [
    summaryData.profile,
    summaryData.profile?.stages,
    summaryData.profile?.schedule,
    summaryData.profile?.rows,
    summaryData.profile?.items,
    summaryData.active_timetable,
    summaryData.active_timetable?.stages,
    summaryData.active_timetable?.schedule,
    summaryData.active_schedule,
    summaryData.active_schedule?.stages,
    summaryData.schedule_trace,
    summaryData.schedule_trace?.stages,
    summaryData.timetable_trace,
    summaryData.timetable_trace?.stages,
    summaryData.timetable,
    summaryData.timetable?.stages,
    summaryData.time_profile,
    summaryData.time_profile?.stages,
    summaryData.active_profile_data,
    summaryData.active_profile_data?.stages,
    summaryData,
  ];
  return candidates.find(hasTimetableStages) || null;
};

const normalizeStageKey = (value = '') => String(value).trim().toLowerCase().replace(/[\s-]+/g, '_');

const getProfileStage = (profile, key, aliases = []) => {
  if (!profile) return null;
  const keys = [key, ...aliases];
  if (!Array.isArray(profile)) {
    return keys.map((candidate) => profile[candidate]).find(Boolean) || null;
  }

  const normalizedKeys = new Set(keys.map(normalizeStageKey));
  return profile.find((stage) => {
    const stageKey = normalizeStageKey(firstPresent(
      stage.key,
      stage.stage,
      stage.name,
      stage.label,
      stage.code,
      stage.type
    ));
    return normalizedKeys.has(stageKey);
  }) || null;
};

const getProfileId = (summary = {}, profile = {}, device = {}) => firstPresent(
  profile?.p_id,
  profile?.profile_id,
  summary?.active_profile,
  summary?.active_profile_id,
  summary?.profile_id,
  device?.active_profile,
  device?.auto_profile,
  '-'
);

const getExpectedNow = (summary = {}) => {
  const explicitDisplay = firstPresent(
    summary?.expected_now,
    summary?.expected_now_display,
    summary?.current_expected_now,
    summary?.current_expected_display
  );
  if (explicitDisplay) return String(explicitDisplay);

  const expectedBrightness = firstPresent(
    summary?.expected_brightness,
    summary?.expected_brightness_now,
    summary?.expected_pwm,
    summary?.expected_pwm_now,
    summary?.current_expected_brightness
  );
  const brightnessNumber = Number(expectedBrightness);
  if (Number.isFinite(brightnessNumber)) return `${brightnessNumber}%`;

  const expectedOn = summary?.expected_on;
  if (expectedOn === true || expectedOn === 1 || String(expectedOn).trim().toLowerCase() === 'true') return 'ON';
  if (expectedOn === false || expectedOn === 0 || String(expectedOn).trim().toLowerCase() === 'false') return 'OFF';

  return '--';
};

const parseTimestampMs = (value) => {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') {
    return value > 10_000_000_000 ? value : value * 1000;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return NaN;
  if (/^\d+$/.test(trimmed)) {
    const numeric = Number(trimmed);
    return numeric > 10_000_000_000 ? numeric : numeric * 1000;
  }
  return Date.parse(trimmed);
};

const formatRelativeTime = (value) => {
  /*
   * parseTimestampMs, not Date.parse: the heartbeat feed reports its time as
   * `ts_ms` (epoch milliseconds, a NUMBER) for most nodes, and Date.parse only
   * accepts strings -- it coerced 1789945922064 to "1789945922064", returned
   * NaN, and every one of those lanterns printed "(No heartbeat)" next to a
   * perfectly good timestamp. Same reason the connectivity chip read NO DATA.
   */
  const time = parseTimestampMs(value);
  if (!Number.isFinite(time)) return 'No heartbeat';
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const getIncidentAge = (device) => formatRelativeTime(getLanternLastSeenRaw({}, device));

const getLanternProfileField = (summary = {}, ...keys) => {
  const summaryData = summary || {};
  const heartbeat = summaryData.heartbeat || summaryData.latest_heartbeat || summaryData.latestHeartbeat || {};
  const realtime = summaryData.realtime || summaryData.latest_realtime || summaryData.latestRealtime || {};
  const candidates = [summaryData, heartbeat, realtime];
  for (const source of candidates) {
    for (const key of keys) {
      const value = source?.[key];
      if (value !== null && value !== undefined && value !== '') return value;
    }
  }
  return undefined;
};

const getLanternLastSeenRaw = (summary = {}, device = {}) => {
  const summaryData = summary || {};
  const heartbeat = summaryData.heartbeat || summaryData.latest_heartbeat || summaryData.latestHeartbeat || {};
  const deviceHeartbeat = device.latestHeartbeat || device.heartbeat || {};
  return firstPresent(
    summaryData.last_seen_at,
    summaryData.last_seen,
    summaryData.last_heartbeat,
    summaryData.last_heartbeat_at,
    summaryData.latest_heartbeat_at,
    summaryData.heartbeat_at,
    summaryData.ts,
    summaryData.timestamp,
    summaryData.time_stamp,
    summaryData.reported_at,
    heartbeat.last_seen_at,
    heartbeat.last_seen,
    heartbeat.last_heartbeat,
    heartbeat.last_heartbeat_at,
    heartbeat.heartbeat_at,
    heartbeat.created_at,
    heartbeat.ts,
    heartbeat.timestamp,
    heartbeat.time_stamp,
    heartbeat.reported_at,
    device.last_seen_at,
    device.last_seen,
    device.last_heartbeat,
    device.last_heartbeat_at,
    device.latest_heartbeat_at,
    device.heartbeat_at,
    device.ts,
    device.timestamp,
    device.time_stamp,
    device.reported_at,
    deviceHeartbeat.last_seen_at,
    deviceHeartbeat.last_seen,
    deviceHeartbeat.last_heartbeat,
    deviceHeartbeat.last_heartbeat_at,
    deviceHeartbeat.heartbeat_at,
    deviceHeartbeat.created_at,
    deviceHeartbeat.ts,
    deviceHeartbeat.timestamp,
    deviceHeartbeat.time_stamp,
    deviceHeartbeat.reported_at
  );
};

const STALE_HEARTBEAT_SECONDS = LIGHT_VISION_OFFLINE_THRESHOLD_MS / 1000;

const getLanternLastSeenTime = (summary = {}, device = {}) => {
  const lastSeenRaw = getLanternLastSeenRaw(summary, device);
  const lastSeenTime = parseTimestampMs(lastSeenRaw);
  return Number.isFinite(lastSeenTime) ? lastSeenTime : NaN;
};

const isLanternHeartbeatStale = (device = {}, summary = {}) => {
  const lastSeenTime = getLanternLastSeenTime(summary, device);
  return Number.isFinite(lastSeenTime) && Date.now() - lastSeenTime > STALE_HEARTBEAT_SECONDS * 1000;
};

const getLanternAvailability = (summary = {}, device = {}) => {
  if (isLanternHeartbeatStale(device, summary)) {
    return 'STALE';
  }

  return firstPresent(
    getLanternProfileField(summary, 'availability_status', 'availability', 'lantern_availability', 'node_availability'),
    device.availability_status,
    device.availability,
    '--'
  );
};

const formatLanternTitle = (value) => String(value || 'Lantern').trim().replace(/\s+(?=\d+$)/, '').replace(/^RND\s+TESTING/i, 'RNDTESTING');

const getLanternDossierTitle = (summary = {}, device = {}) => formatLanternTitle(firstPresent(
  getLanternProfileField(summary, 'lantern_id', 'display_name', 'lantern_name', 'device_name', 'name'),
  device.lantern_id,
  device.lanternId,
  getLanternDisplayId(device)
));

const formatLanternDateTime = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return formatDetailValue(value);
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

const formatLanternLastSeen = (value) => {
  if (!value) return '--';
  return `${formatLanternDateTime(value)} (${formatRelativeTime(value)})`;
};

const FAULT_ISSUE_STATE_SET = new Set(FAULT_ISSUE_STATES);
const isFaultIssueState = (state) => FAULT_ISSUE_STATE_SET.has(state);

const MAP_LAST_STATUS_RETENTION_MS = 48 * 60 * 60 * 1000;
const getMapLastKnownLanternDisplayState = (device) => (
  getLastKnownLanternDisplayState(device, { maxAgeMs: MAP_LAST_STATUS_RETENTION_MS })
);

const getMapLanternStateInfo = (device) => {
  if (!device) return { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true };
  // Stale telemetry is connectivity evidence. At night the map can retain the
  // last known state and dim the marker; during daytime the shared projection
  // intentionally resolves every stale/offline result to OFF.
  if (device.__mapStale || !isRecordFreshForDisplay(device)) {
    // A last-known state can have been cached before 09:00. Re-resolve it in
    // the daytime window so stale ON/DIM/fault states cannot survive the
    // morning boundary merely because the map object was reused.
    if (isWithinDayBurnerWindow()) return getMapLastKnownLanternDisplayState(device);
    return device.__mapLastKnownState || getMapLastKnownLanternDisplayState(device);
  }
  return getLanternDisplayState(device);
};

const OFFLINE_STATE_INFO = { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true };

// The same device objects are classified by several independent memos
// (parliament rollups, group snapshots, search, issue points, map states), so a
// city-wide commit used to run five separate 38k-lantern classification passes.
// Classification is pure apart from two time thresholds, so the result is
// cached per device object until the earlier of those thresholds is crossed.
const lanternStateInfoCache = new WeakMap();
const computeLanternStateInfo = (device) => (
  device ? getMapLanternStateInfo(device) : OFFLINE_STATE_INFO
);

const getLanternStateInfo = (device) => {
  if (!device || typeof device !== 'object') return computeLanternStateInfo(device);

  const now = Date.now();
  const cached = lanternStateInfoCache.get(device);
  if (cached && now < cached.expiresAt) return cached.info;

  const info = computeLanternStateInfo(device);
  const heartbeatTime = getHeartbeatTimeMs(device);
  // The morning reset is a deadline like the other two: a retained lit state
  // changes at 09:00 with no new data arriving, so a cache keyed on heartbeat
  // ages alone would show last night's ON all morning in a tab left open.
  const deadlines = [
    ...(Number.isFinite(heartbeatTime)
      ? [
        heartbeatTime + LIGHT_VISION_OFFLINE_THRESHOLD_MS,
        heartbeatTime + MAP_LAST_STATUS_RETENTION_MS,
      ]
      : []),
    nextMorningResetMs(now),
  ].filter((deadline) => Number.isFinite(deadline) && deadline > now);
  lanternStateInfoCache.set(device, {
    info,
    expiresAt: deadlines.length ? Math.min(...deadlines) + 50 : Number.POSITIVE_INFINITY,
  });
  return info;
};

// OFFLINE is not an operational status on this map. A silent lantern -- and a
// lantern the classifier could only call UNKNOWN -- is presented as OFF
// wherever the map and its panels show state, for every role. The real
// connectivity answer is not lost: it is on the lantern's own detail card,
// next to last_seen, which is the one place the question is actually asked.
const toVisibleMapLanternState = (state) => (
  isConnectivityOnlyState(state) ? 'OFF' : state
);

// The state info the map's own panels render: same collapse as the markers, so
// a row's badge can never say OFFLINE next to a lantern the map drew as OFF.
const getMapDisplayStateInfo = (device) => {
  const info = getLanternStateInfo(device);
  if (!isConnectivityOnlyState(info.state)) return info;
  return { ...info, state: 'OFF', displayLabel: 'OFF' };
};

// The sweep's twin of getPositionIndexAxes below. Same rule, stated once per
// scope because the sweep runs over raw payload points, before they are ever
// committed as device rows, so it cannot use the memoized state maps.
const getLanternPositionIndexAxes = (device) => {
  const state = toVisibleMapLanternState(getLanternStateInfo(device).state);
  const issueState = getLanternIssueState(device);
  return { state, issueState: isFaultIssueState(issueState) ? issueState : state };
};

const matchesAffectedStatus = (device, state, selectedStatus) => {
  if (!selectedStatus) return isFaultIssueState(state);
  return state === selectedStatus;
};

// Status swatches for the map's panels. Three colours, matching the markers:
// ON yellow, OFF blue, FAULT red. OFFLINE and UNKNOWN never reach these from
// the panels (getMapDisplayStateInfo has already presented them as OFF); they
// keep their own neutral treatment for the detail card, which is where
// connectivity is deliberately still shown.
const getStateDotClass = (state) => {
  // DIM is not shown separately: a dimmed lantern is ON, and the pair uses
  // DIM's amber (LANTERN_ON_COLORS.ui) so the sidebar matches the 3D model.
  if (['ON', 'DIM'].includes(state)) return 'bg-[#e5a50a] shadow-[0_0_8px_rgba(229,165,10,0.8)]';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-300 shadow-[0_0_8px_rgba(209,213,219,0.8)]';
  // Every dispatch category is one FAULT red on this map. The category itself
  // is still named on the row and on the lantern's card.
  if (toOperationalStatus(state) === 'FAULT') return 'bg-[#ff334e] shadow-[0_0_10px_rgba(255,51,78,0.95)]';
  if (state === 'PENDING_CONFIRMATION') return 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.9)]';

  // OFF, and everything the map presents as OFF.
  return 'bg-[#3b82f6] shadow-[0_0_8px_rgba(59,130,246,0.8)]';
};

const getStateTextClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'text-[#8f6608] dark:text-[#f0c552]';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'text-gray-300';
  if (toOperationalStatus(state) === 'FAULT') return 'text-rose-500 dark:text-rose-300';
  if (state === 'PENDING_CONFIRMATION') return 'text-amber-500';
  return 'text-blue-600 dark:text-blue-300';
};

const getStateBadgeClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'bg-[#e5a50a] text-slate-950';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
  if (toOperationalStatus(state) === 'FAULT') return 'bg-rose-600 text-white dark:bg-rose-500';
  if (state === 'PENDING_CONFIRMATION') return 'bg-amber-400 text-slate-950';
  return 'bg-blue-600 text-white dark:bg-blue-500';
};

const getIncidentTargetName = (incident = {}) => (
  incident.zone_name
  || incident.zone
  || incident.group_id
  || incident.blackout_group_id
  || incident.jalan
  || incident.road_name
  || incident.road
  || incident.group_name
  || ''
);

const getIncidentTone = (type = '') => {
  const normalized = String(type || '').toLowerCase();
  if (isCriticalIncidentText(normalized)) {
    return {
      label: 'Critical',
      accent: 'border-l-red-800',
      card: 'border-red-900/45 bg-red-50/70 hover:border-red-900 hover:bg-red-100/80 dark:border-red-900/40 dark:bg-red-950/25 dark:hover:bg-red-950/40',
      selected: 'ring-2 ring-red-800/50',
      badge: 'bg-red-900/15 text-red-800 ring-1 ring-red-900/35 dark:bg-red-900/15 dark:text-red-300',
    };
  }
  if (isSupplyFaultIncidentText(normalized)) {
    return {
      label: 'Supply fault',
      accent: 'border-l-blue-500',
      card: 'border-blue-500/45 bg-blue-50/70 hover:border-blue-500 hover:bg-blue-100/80 dark:border-blue-500/35 dark:bg-blue-950/20 dark:hover:bg-blue-950/35',
      selected: 'ring-2 ring-blue-400/50',
      badge: 'bg-blue-500/15 text-blue-700 ring-1 ring-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300',
    };
  }
  if (isBlackoutIncidentText(normalized)) {
    return {
      label: 'Blackout',
      accent: 'border-l-violet-600',
      card: 'border-violet-600/45 bg-violet-50/75 hover:border-violet-600 hover:bg-violet-100/80 dark:border-violet-500/40 dark:bg-violet-950/25 dark:hover:bg-violet-950/40',
      selected: 'ring-2 ring-violet-400/50',
      badge: 'bg-violet-600/15 text-violet-700 ring-1 ring-violet-600/35 dark:bg-violet-500/15 dark:text-violet-300',
    };
  }
  if (normalized.includes('fault')) {
    return {
      label: 'Faulty',
      accent: 'border-l-rose-500',
      card: 'border-rose-500/45 bg-rose-50/70 hover:border-rose-500 hover:bg-rose-100/80 dark:border-rose-500/35 dark:bg-rose-950/20 dark:hover:bg-rose-950/35',
      selected: 'ring-2 ring-rose-400/50',
      badge: 'bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300',
    };
  }
  return {
    label: String(type || 'Issue').replace(/_/g, ' '),
    accent: 'border-l-amber-500',
    card: 'border-amber-500/40 bg-amber-50/70 hover:border-amber-500 hover:bg-amber-100/80 dark:border-amber-500/35 dark:bg-amber-950/20 dark:hover:bg-amber-950/35',
    selected: 'ring-2 ring-amber-400/50',
    badge: 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300',
  };
};

const getDeviceBounds = (devices) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;
  const bounds = positions.reduce((acc, [lon, lat]) => [[Math.min(acc[0][0], lon), Math.min(acc[0][1], lat)], [Math.max(acc[1][0], lon), Math.max(acc[1][1], lat)]], [[180, 90], [-180, -90]]);
  return bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1] ? [[bounds[0][0] - 0.001, bounds[0][1] - 0.001], [bounds[1][0] + 0.001, bounds[1][1] + 0.001]] : bounds;
};

const withDisplayPositions = (devices) => {
  // Fast path first: the overwhelmingly common case is that every point has
  // coordinates, and this runs on every snapshot commit. Probing with a plain
  // loop avoids allocating a parallel positions array (one per lantern) just
  // to discover there is nothing to patch.
  let missingIndex = -1;
  for (let index = 0; index < devices.length; index += 1) {
    if (!getLanternPosition(devices[index])) { missingIndex = index; break; }
  }
  if (missingIndex === -1) return devices;
  const positions = devices.map(getLanternPosition);
  const fallbackBounds = positions.filter(Boolean).reduce(
    (bounds, [lon, lat]) => [
      [Math.min(bounds[0][0], lon), Math.min(bounds[0][1], lat)],
      [Math.max(bounds[1][0], lon), Math.max(bounds[1][1], lat)],
    ],
    [[180, 90], [-180, -90]]
  );
  const hasFallbackBounds = fallbackBounds[0][0] <= fallbackBounds[1][0];
  const fallbackLon = hasFallbackBounds
    ? (fallbackBounds[0][0] + fallbackBounds[1][0]) / 2
    : KL_CENTER.longitude;
  const fallbackLat = hasFallbackBounds
    ? (fallbackBounds[0][1] + fallbackBounds[1][1]) / 2
    : KL_CENTER.latitude;
  return devices.map((device, index) => {
    if (positions[index]) return device;
    return { ...device, display_lat: fallbackLat + (index + 1) * 0.000015, display_lon: fallbackLon + (index + 1) * 0.000015, location_estimated: true };
  });
};

// Automatic orientation is derived from nearby road geometry. Keep the first
// resolved world bearing for each physical lantern so viewport cropping,
// camera movement, and refreshed API array order cannot rotate its head.
const automaticLanternBearingCache = new globalThis.Map();
const MAX_AUTOMATIC_LANTERN_BEARINGS = 50_000;

const getAutomaticBearingCacheKey = (device) => {
  const identity = getLanternOrientationKey(device);
  if (identity) return `lantern:${identity.toUpperCase()}`;

  const position = getLanternPosition(device);
  if (!position) return '';
  const poleId = getPoleId(device);
  const armSlot = getArmSlot(device);
  return [
    'physical',
    normalizeMatchName(getGroupName(device)),
    normalizeIdentifier(poleId).toUpperCase(),
    armSlot ?? '',
    position[0].toFixed(6),
    position[1].toFixed(6),
  ].join(':');
};

const resolveFixedLanternBearing = (device, calculatedBearing, explicitBearing) => {
  if (explicitBearing !== undefined && Number.isFinite(Number(explicitBearing))) {
    return normalizeBearing(Number(explicitBearing));
  }

  const cacheKey = getAutomaticBearingCacheKey(device);
  if (!cacheKey) return normalizeBearing(calculatedBearing);
  const cachedBearing = automaticLanternBearingCache.get(cacheKey);
  if (cachedBearing !== undefined) return cachedBearing;

  const bearing = normalizeBearing(calculatedBearing);
  if (automaticLanternBearingCache.size >= MAX_AUTOMATIC_LANTERN_BEARINGS) {
    automaticLanternBearingCache.delete(automaticLanternBearingCache.keys().next().value);
  }
  automaticLanternBearingCache.set(cacheKey, bearing);
  return bearing;
};

const buildLanternStructures = (devices = [], roadSegments = [], bearingOverrides = {}) => {
  if (!devices || !devices.length) return [];
  const structures = [];
  const consumedIndexes = new Set();
  const groupBearingContext = getGroupBearingContext(devices);

  // Step 1: Group devices by pole ID or location proximity
  const allGroups = [];
  const poleGroups = new globalThis.Map();
  const devicesWithoutPole = [];

  devices.forEach((device, index) => {
    const poleId = getPoleId(device);
    if (poleId) {
      const key = `pole:${poleId.toUpperCase()}`;
      if (!poleGroups.has(key)) poleGroups.set(key, []);
      poleGroups.get(key).push({ device, index });
    } else {
      devicesWithoutPole.push({ device, index });
    }
  });

  poleGroups.forEach((group) => allGroups.push(group));

  const streetGroups = new globalThis.Map();
  devicesWithoutPole.forEach((item) => {
    const groupName = String(getGroupName(item.device) || '').trim().toUpperCase();
    if (!streetGroups.has(groupName)) streetGroups.set(groupName, []);
    streetGroups.get(groupName).push(item);
  });

  streetGroups.forEach((streetDevices) => {
    const spatialClusters = [];
    streetDevices.forEach((item) => {
      let foundCluster = null;
      for (const cluster of spatialClusters) {
        // Group lanterns within 8 meters of each other (very strict tolerance)
        if (areLanternsOnSamePoleLocation(cluster[0].device, item.device, 8)) {
          foundCluster = cluster;
          break;
        }
      }
      if (foundCluster) {
        foundCluster.push(item);
      } else {
        spatialClusters.push([item]);
      }
    });
    spatialClusters.forEach((cluster) => allGroups.push(cluster));
  });

  // Step 2: Identify and merge multi-arms (2, 3, 4, etc.)
  allGroups.forEach((group) => {
    if (group.length < 2) return;

    // Sort by explicit arm slots if available to ensure deterministic positioning
    group.sort((a, b) => (getArmSlot(a.device) || 99) - (getArmSlot(b.device) || 99));

    // Ensure all nodes in this group are physically close enough (strictly within 8 meters)
    const allClose = group.every(({ device }) => areLanternsOnSamePoleLocation(group[0].device, device, 8));
    if (!allClose) return;

    const position = getAveragePosition(group.map((g) => g.device));
    if (position) {
      const groupBearing = getBearingFromGroupContext(group[0].device, groupBearingContext, 90);
      const roadBearing = getRoadFacingBearing(position, roadSegments, groupBearing);

      const combinedDevices = group.map((item, i) => {
        consumedIndexes.add(item.index);
        let angleOffset;
        if (group.length === 2) {
          angleOffset = i === 0 ? -90 : 90; // Perpendicular to road
        } else if (group.length === 3) {
          angleOffset = -90 + (i * 120); // 120 degrees apart
        } else if (group.length === 4) {
          angleOffset = -45 + (i * 90); // 90 degrees apart in an X shape
        } else {
          angleOffset = i * (360 / group.length); // Evenly spaced
        }

        return {
          ...item,
          side: 1,
          bearing: resolveFixedLanternBearing(
            item.device,
            roadBearing + angleOffset,
            bearingOverrides[item.index]
          ),
        };
      });

      structures.push({
        type: 'multi-arm',
        poleId: getPoleId(group[0].device),
        position,
        devices: combinedDevices,
        primaryIndex: group[0].index,
      });
    }
  });

  // Step 3: Add the rest as single arms
  devices.forEach((device, index) => {
    if (consumedIndexes.has(index)) return;
    const position = getLanternPosition(device);
    if (!position) return;
    const groupBearing = getBearingFromGroupContext(device, groupBearingContext, 90);
    const baseBearing = getRoadFacingBearing(position, roadSegments, groupBearing);
    const bearing = resolveFixedLanternBearing(device, baseBearing, bearingOverrides[index]);
    structures.push({
      type: 'single-arm',
      poleId: getPoleId(device),
      position,
      devices: [{ device, index, side: 1, bearing }],
      primaryIndex: index,
    });
  });

  return structures;
};

// The physical pole model. Shared by the live map and the historical timeline
// so a lantern looks identical whichever view it is inspected from; only the
// feature properties (and therefore the paint expressions) differ.
const buildLanternStructureParts = (structure, poleProperties, resolveArmProperties) => {
  const pos = structure.position;
  const parts = [
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 1.2, 6) },
      properties: { ...poleProperties, part: 'base', base: 0, height: 0.22 },
    },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 0.45, 6) },
      properties: { ...poleProperties, part: 'pole', base: 0.18, height: 10.1 },
    },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 0.55, 6) },
      properties: { ...poleProperties, part: 'top-collar', base: 9.85, height: 10.4 },
    },
  ];

  structure.devices.forEach((entry) => {
    const { bearing, side } = entry;
    const armProperties = resolveArmProperties(entry);
    const armCenter = metersToLngLatByBearing(pos, 0.85, bearing);
    const headCenter = metersToLngLatByBearing(pos, LANTERN_ARM_HEAD_REACH_M, bearing);
    const glassCenter = structure.type === 'double-arm'
      ? metersToLngLatByBearing(headCenter, 0.08 * side, bearing + 90)
      : headCenter;

    parts.push(
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(armCenter, 1.8, 0.5, bearing) },
        properties: { ...armProperties, part: 'arm', base: 10.05, height: 10.25 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(headCenter, 1.2, 0.8, bearing) },
        properties: { ...armProperties, part: 'lamp-head', base: 9.85, height: 10.18 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(glassCenter, 0.9, 0.6, bearing) },
        properties: { ...armProperties, part: 'lamp-glass', base: 10.18, height: 10.24 },
      }
    );
  });

  return parts;
};

const calculateBBox = (feature) => {
  let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90;
  const coords = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  coords.forEach(polygon => { polygon[0].forEach(coord => { if (coord[0] < minLng) minLng = coord[0]; if (coord[0] > maxLng) maxLng = coord[0]; if (coord[1] < minLat) minLat = coord[1]; if (coord[1] > maxLat) maxLat = coord[1]; }); });
  return [[minLng, minLat], [maxLng, maxLat]];
};

const pointInRing = ([lon, lat], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
};

const pointInPolygon = (point, polygon) => {
  if (!polygon?.length || !pointInRing(point, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRing(point, hole));
};

const isPointInsideFeature = (point, feature) => {
  if (!point || !feature?.geometry) return false;
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(point, coordinates);
  if (type === 'MultiPolygon') return coordinates.some((polygon) => pointInPolygon(point, polygon));
  return false;
};

const lanternParliamentResolutionCache = new WeakMap();

const isLanternInsideFeature = (lantern, feature, precalculatedBBox = null) => {
  const targetParliament = normalizeName(getParliamentName(feature));
  const rawDbLabel = lantern.parliament || lantern.parlimen || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;
  if (dbLabel === targetParliament) return true;
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) return false;
  const position = getLanternPosition(lantern);
  if (!position || !feature?.geometry) return false;

  const bbox = precalculatedBBox || feature._bbox || calculateBBox(feature);
  if (bbox) {
    const [[west, south], [east, north]] = bbox;
    const [lng, lat] = position;
    if (lng < west || lng > east || lat < south || lat > north) return false;
  }

  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(position, coordinates);
  if (type === 'MultiPolygon') return coordinates.some((polygon) => pointInPolygon(position, polygon));
  return false;
};

const getLanternResolvedParliamentKey = (lantern, parliamentFeatures = []) => {
  if (!lantern || typeof lantern !== 'object') return null;
  if (lanternParliamentResolutionCache.has(lantern)) {
    return lanternParliamentResolutionCache.get(lantern);
  }
  const rawDbLabel = lantern.parliament || lantern.parlimen || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) {
    lanternParliamentResolutionCache.set(lantern, dbLabel);
    return dbLabel;
  }
  for (let i = 0; i < parliamentFeatures.length; i += 1) {
    const feature = parliamentFeatures[i];
    if (isLanternInsideFeature(lantern, feature)) {
      const key = normalizeName(getParliamentName(feature));
      lanternParliamentResolutionCache.set(lantern, key);
      return key;
    }
  }
  lanternParliamentResolutionCache.set(lantern, 'UNKNOWN');
  return 'UNKNOWN';
};


// -------------------------------------------------------------
// MAIN COMPONENT
// -------------------------------------------------------------
const FULL_MAP_LANTERN_ZOOM = 15.35;
// Radius of one issue-column hex cell, in metres. The same 45 the columns are
// binned with (see issueAreaGeoJson) and that a clicked column focuses with --
// zooming into a bar has to resolve to the SAME cell the bar was drawn from,
// or the poles that come up are not the ones it was counting.
const CITY_ISSUE_HEX_RADIUS_M = 45;
// Static camera an area lands on when it is opened from inside a parliament
// view. It sits a little past the live 3D threshold so the lantern poles are
// already resolved when the flight ends, and it is a fixed level rather than a
// fitBounds result so every area opens at exactly the same depth.
const AREA_FOCUS_ZOOM = LIVE_3D_LANTERN_MIN_ZOOM + 0.75;
const AREA_FOCUS_HISTORICAL_ZOOM = 18.25;
// True once the camera is deep enough that individual lanterns are drawn as 3D
// poles. At that point a map click is a selection within the view the operator
// has already framed, so the camera must be left alone.
const isAtLanternPoleZoom = (map) => {
  const zoom = Number(map?.getZoom?.());
  return Number.isFinite(zoom) && zoom >= LIVE_3D_LANTERN_MIN_ZOOM - 0.35;
};
// Keep a modest buffer around the viewport for short pans. The former 40%
// padding retained over three times the visible area of 3D extrusions, which
// made drag and zoom frames expensive on dense parliament views.
const DETAILED_VIEWPORT_CACHE_PADDING_RATIO = 0.2;
const DETAILED_VIEWPORT_CACHE_EDGE_RATIO = 0.12;
const LANTERN_SPATIAL_INDEX_CELL_DEGREES = 0.01;
/*
 * How many hours either side of the cursor are warmed.
 *
 * This was 1, so stepping two hours in quick succession outran the prefetch and
 * paid the full request again. A snapshot hour is ~1.2MB and cached for 30
 * minutes, so warming three each way costs one burst of requests and then
 * covers a normal scrub entirely from cache.
 */
const HISTORICAL_PREFETCH_RADIUS_HOURS = 3;
// Longest the idle Historical/Incidents warm-up waits for the live map's own
// data before starting anyway.
const LIVE_WARMUP_MAX_WAIT_MS = 30_000;
// The open drawer's live SELMOS poll. Each poll makes the API call the vendor
// gateway and broadcast the result to every client; SELMOS nodes report every
// ~15 minutes, so 30s bought nothing but load.
const SELMOS_DRAWER_POLL_MS = 60_000;

const HISTORICAL_CACHE_STALE_MS = 30 * 60_000;
const HISTORICAL_CACHE_GC_MS = 2 * 60 * 60_000;
const MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS = 1_500;
const MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS = 10_000;
// The position index's write cadence, deliberately decoupled from
// MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS above. That 1.5s rate is right for
// what's on screen; this index only needs to be current enough for a FUTURE
// visit, and re-running its full-area write every 1.5s while the operator
// is already looking at live data buys nothing. See the effect that reads
// this for the measured cost this was adding on large parliaments.
const POSITION_INDEX_REWRITE_MS = 60_000;
// Let Mapbox finish the visible basemap tile/layout pass before React swaps
// large GeoJSON sources back in. The fallback keeps slow networks responsive.
// Lantern points used to be withheld for the whole parliament camera flight
// so a multi-thousand-point commit could not land mid-animation. On the
// common path the snapshot is already cached when the press happens, so that
// only ever bought dead time: the map sat on the previous scope for
// ~870ms before the effect appeared. Flip this to true to restore the old
// defer-until-settle behaviour.
const MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES = false;
// Upper bound on how long the camera waits for its lantern commit to paint.
const PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS = 200;
const CAMERA_IDLE_FALLBACK_MS = 120;
// How long the map may sit on the issue-only fallback while its own scoped
// snapshot is already available before the reconciliation effect forces it on
// screen. Long enough that it never races a normal commit that is simply a few
// frames behind, short enough that an operator does not read the fallback as
// the finished view.
const OVERVIEW_RECONCILE_DELAY_MS = 900;
const PARLIAMENT_CAMERA_DURATION_MS = 750;
// The right-click ladder's parliament step flies with fitToSelectedParliament's
// 950ms default, so a second press inside this window is the operator asking
// for the *next* rung (the full map) rather than repeating the one in flight.
const PARLIAMENT_STEP_SETTLE_MS = 1100;
// How long before the camera finishes the lantern layers are revealed. Tying
// the reveal to camera-settle always showed them a beat late: that path runs
// at duration + CAMERA_IDLE_FALLBACK_MS and then re-polls isMoving() every
// CAMERA_IDLE_FALLBACK_MS, so the points landed 120-300ms after the map had
// visibly stopped. Revealing slightly early instead means they are already on
// screen as the motion settles -- and by this point the easing has the camera
// nearly at its final zoom, so the glow overdraw is at its resting density
// rather than the city-wide one that made the whole flight stutter.
const PARLIAMENT_LANTERN_REVEAL_LEAD_MS = 160;
const GROUP_CAMERA_DURATION_MS = 600;
const LANTERN_CAMERA_DURATION_MS = 500;
const RESET_CAMERA_DURATION_MS = 700;
const smoothCameraEasing = (progress) => (
  progress * progress * (3 - (2 * progress))
);
const getIssueAreaFeatureKey = (feature) => {
  if (!feature) return '';
  const properties = feature.properties || {};
  const firstCoordinate = feature.geometry?.coordinates?.[0]?.[0] || [];
  const centerLng = properties.centerLng ?? properties.lon ?? properties.lng ?? firstCoordinate[0] ?? '';
  const centerLat = properties.centerLat ?? properties.lat ?? firstCoordinate[1] ?? '';
  return [
    feature.layer?.id || '',
    centerLng,
    centerLat,
    properties.count ?? '',
    properties.dominantState ?? properties.status ?? '',
  ].join(':');
};
const MAP_DRAG_PAN = true;
const MAP_SCROLL_ZOOM = true;
const MAP_STYLE = { width: '100%', height: '100%' };
// Lantern shadows and 3D geometry remain visible throughout camera gestures.
// Performance is controlled by limiting the geometry viewport, rather than
// hiding the layers that communicate the lantern's live state.
const isCameraHeavyLayer = () => false;
const FULL_MAP_CAMERA_OPTIONS = {
  center: [KL_CENTER.longitude, KL_CENTER.latitude],
  zoom: KL_CENTER.zoom,
  pitch: KL_CENTER.pitch,
  bearing: KL_CENTER.bearing,
};



// A tiny, code-native streetlight silhouette keeps close-up incident assets in
// one GPU symbol layer. It avoids a React Marker per lantern and the six
// A code-native streetlight silhouette system with specialized V2 fault glyphs.
// Each fault category receives a distinct icon glyph and color accent.
// A code-native vector symbol system for street-level incident markers.
// Each fault category directly displays its prominent, centered vector glyph.
const createIncidentIconCanvas = (kind) => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  // This canvas is only ever read back with getImageData, which on a
  // GPU-backed 2D context is a pipeline sync. Keep it in software memory.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.clearRect(0, 0, 64, 64);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = 32;
  const cy = 32;

  if (kind === 'day-burner') {
    // ☀️ Direct radiant Sunburst symbol for Day Burners
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const r1 = 16;
      const r2 = 25;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
      ctx.stroke();
    }
    // Outer sun circle
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright sun core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'lantern-fault') {
    // 💡✕ Direct bold Light Bulb with "X" Cross for Lantern Faults
    const bulbY = 28;
    // Bulb body
    ctx.fillStyle = '#ff4d61';
    ctx.beginPath();
    ctx.arc(cx, bulbY - 2, 16, Math.PI * 0.78, Math.PI * 0.22, false);
    ctx.lineTo(cx + 8, bulbY + 18);
    ctx.lineTo(cx - 8, bulbY + 18);
    ctx.closePath();
    ctx.fill();

    // Screw base
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx - 6, bulbY + 19, 12, 4);
    ctx.fillRect(cx - 4, bulbY + 24, 8, 3);

    // Bold "X" cross mark in the bulb center
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 8, bulbY - 8);
    ctx.lineTo(cx + 8, bulbY + 7);
    ctx.moveTo(cx + 8, bulbY - 8);
    ctx.lineTo(cx - 8, bulbY + 7);
    ctx.stroke();
  } else if (kind === 'supply-fault') {
    // ⚡ Direct bold Electric Lightning Bolt for Supply Faults / Power Loss
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(36, 6);
    ctx.lineTo(18, 29);
    ctx.lineTo(31, 29);
    ctx.lineTo(24, 58);
    ctx.lineTo(47, 25);
    ctx.lineTo(34, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'node-fault') {
    // 📡 Direct Wireless Antenna & Broadcast Waves for Node / Controller Faults
    const nodeY = 36;
    // Center antenna mast & base
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, nodeY);
    ctx.lineTo(cx, nodeY + 18);
    ctx.moveTo(cx - 8, nodeY + 18);
    ctx.lineTo(cx + 8, nodeY + 18);
    ctx.stroke();

    // Emitter node dot
    ctx.fillStyle = '#c084fc';
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 5, 0, Math.PI * 2);
    ctx.fill();

    // Top broadcast wave arcs
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 11, -Math.PI * 0.8, -Math.PI * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 19, -Math.PI * 0.8, -Math.PI * 0.2);
    ctx.stroke();

    // Left/Right side waves
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 12, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 12, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  } else if (kind === 'sensor-fault') {
    // ⏱️ Direct Sensor Pulse Dial / Target Ring for Sensor Faults
    // Outer sensor ring
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Inner concentric ring
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.stroke();

    // Center pulse dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    // 4 crosshair sensor ticks
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    const ticks = [
      [cx, cy - 24, cx, cy - 18],
      [cx, cy + 18, cx, cy + 24],
      [cx - 24, cy, cx - 18, cy],
      [cx + 18, cy, cx + 24, cy],
    ];
    ticks.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
  } else if (kind === 'recovered') {
    // ✓ Direct Emerald Badge with Checkmark for Recovered Lanterns
    ctx.fillStyle = '#00e887';
    ctx.beginPath();
    ctx.arc(cx, cy, 21, 0, Math.PI * 2);
    ctx.fill();

    // White checkmark
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx - 3, cy + 7);
    ctx.lineTo(cx + 10, cy - 7);
    ctx.stroke();
  } else {
    // Default clean white streetlight silhouette for healthy inventory
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(24, 55);
    ctx.lineTo(24, 17);
    ctx.quadraticCurveTo(24, 10, 32, 10);
    ctx.lineTo(47, 10);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(17, 56);
    ctx.lineTo(31, 56);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(43, 9);
    ctx.lineTo(55, 14);
    ctx.lineTo(51, 22);
    ctx.lineTo(39, 17);
    ctx.closePath();
    ctx.fill();
  }

  return canvas;
};

const INCIDENT_LANTERN_ICONS = [
  ['incident-lantern', 'default'],
  ['incident-lantern-default', 'default'],
  ['incident-lantern-day-burner', 'day-burner'],
  ['incident-lantern-lantern-fault', 'lantern-fault'],
  ['incident-lantern-supply-fault', 'supply-fault'],
  ['incident-lantern-node-fault', 'node-fault'],
  ['incident-lantern-sensor-fault', 'sensor-fault'],
  ['incident-lantern-recovered', 'recovered'],
];

// Same pixels for the life of the page, so draw and read back once. See
// registerIncidentLanternIcon.
const incidentLanternImageCache = new globalThis.Map();

const incidentLanternImage = (kind) => {
  if (incidentLanternImageCache.has(kind)) return incidentLanternImageCache.get(kind);
  const canvas = createIncidentIconCanvas(kind);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx ? ctx.getImageData(0, 0, 64, 64) : null;
  incidentLanternImageCache.set(kind, image);
  return image;
};

/*
 * Register the incident sprites, and do nothing at all when they are already
 * registered.
 *
 * This runs from applyBasemapStructure, which runs on every style load AND
 * from the `styledata` handler -- an event Mapbox fires for every addSource,
 * addLayer and setPaintProperty. Returning to the Live Map re-adds every
 * source and layer the map owns, so that handler fired ~19 times in one
 * remount. The old body removed and re-added all eight images on each of
 * those, and each getImageData was a ~50ms GPU readback: eleven sprites across
 * the three register* helpers, nineteen times over, was the whole of the
 * multi-second freeze on returning from another module.
 *
 * Only a real style swap (satellite) drops style images, and that path calls
 * this again with hasImage false, so the guard cannot leave a sprite missing.
 */
const registerIncidentLanternIcon = (map) => {
  if (!map) return;
  INCIDENT_LANTERN_ICONS.forEach(([name, kind]) => {
    if (map.hasImage?.(name)) return;
    const image = incidentLanternImage(kind);
    if (image) map.addImage(name, image, { pixelRatio: 2 });
  });
};
// Keep TanStack Query notifications in a tiny child. Live heartbeat messages
// can arrive many times per second; they should not reconcile the 5k-line map
// tree until the parent explicitly accepts a coalesced snapshot.
const LatestHeartbeatBridge = memo(function LatestHeartbeatBridge({ enabled = true, onSnapshot }) {
  const { data } = useQuery({
    queryKey: queryKeys.devices.latestHeartbeats,
    queryFn: getLatestHeartbeats,
    // Cached rows still reach onSnapshot while this is false -- `enabled` only
    // withholds the network call, so gating it costs the map nothing on the
    // first frame and keeps a 38k-row parse off it. See useDeferredUntilIdle.
    enabled,
    // A safety net only: the socket 'heartbeat' push patches this cache as
    // readings arrive (realtime.js). Each poll is a 38k-row response.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
    placeholderData: keepPreviousData,
    // Realtime patches already preserve unchanged row references. Avoid
    // TanStack's additional deep 38k-row structural-sharing traversal.
    structuralSharing: false,
  });

  useEffect(() => {
    if (data) onSnapshot(data);
  }, [data, onSnapshot]);

  return null;
});

// Keeps every SELMOS node's 22-field raw telemetry fresh in the background by
// polling the backend's continuously-synced table (no live SELMOS upstream
// call per request), so opening any lantern's drawer already has real data
// on screen instead of waiting on that lantern's own live fetch.
const SelmosRawTelemetryBridge = memo(function SelmosRawTelemetryBridge({ enabled = true, onSnapshot }) {
  const { data } = useQuery({
    queryKey: queryKeys.selmos.rawTelemetryBulk,
    queryFn: () => getStoredSelmosRawTelemetryBulk(),
    enabled,
    // The whole 40k-node table per call, and nodes report every ~15 minutes
    // (SELMOS_RAW_REFRESH_MINUTES); an open drawer fetches its own lantern
    // live, so this only has to seed first paint.
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000 - 10_000,
    placeholderData: keepPreviousData,
    structuralSharing: false,
  });

  useEffect(() => {
    if (data) onSnapshot(data);
  }, [data, onSnapshot]);

  return null;
});

function MapView() {
  const mapRef = useRef();
  const mapShellRef = useRef();
  const rightClickGestureRef = useRef(null);
  const rightClickMoveCleanupRef = useRef(null);
  // When the right-click ladder last stepped back to the parliament view. A
  // second press arriving while that camera is still flying must not read the
  // not-yet-lowered zoom and repeat the same step.
  const parliamentStepAtRef = useRef(0);
  const mapMovingRef = useRef(false);
  const initialCameraAppliedRef = useRef(false);
  const parliamentSelectionFrameRef = useRef(0);
  const resetCommitFrameRef = useRef(0);
  const resetSourceCleanupRef = useRef(null);
  const pendingParliamentSelectionRef = useRef(null);
  // Holds a parliament camera flight that must not begin until the lantern
  // commit it belongs to has actually painted. Committing thousands of points
  // and flying the camera in the same frame makes the two fight for the main
  // thread, which is what turns the zoom into a stutter.
  const pendingParliamentCameraRef = useRef(null);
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
  const historicalLanternZoomModeRef = useRef(KL_CENTER.zoom >= HISTORICAL_LANTERN_MIN_ZOOM);
  const pendingOverviewRef = useRef(null);
  const appliedOverviewPointsRef = useRef(null);
  const parliamentTransitionLanternsRef = useRef(null);
  // { key, at } of the position index's last write; throttles it to once per
  // POSITION_INDEX_REWRITE_MS per area regardless of how often the effect's
  // own (deliberately unstable) dependencies re-fire.
  const positionIndexWriteRef = useRef({ key: null, at: 0 });
  // layerId -> { paintProperty: publishedValue }, captured on style load.
  const basemapOriginalPaintRef = useRef(new globalThis.Map());
  // Cleared on style.load, set once the pristine style has been read. See the
  // snapshot block in applyBasemapStructure.
  const basemapSnapshotTakenRef = useRef(false);
  // Which theme the labels on screen were actually built under.
  const lastAppliedBasemapThemeRef = useRef(null);
  // Holds the latest style-override callback so the style.load listener can be
  // attached ONCE. Bound directly, it carried `applyBasemapPalette` in its
  // closure and so was torn down and re-attached on every theme change -- and
  // a style.load landing in that window was missed entirely, leaving the
  // basemap on the raw Mapbox style with every label it normally hides.
  const applyBasemapStyleOverridesRef = useRef(null);
  const hasBackgroundPrefetchedParliamentsRef = useRef(false);
  // Non-zero while the area the operator actually clicked is still fetching.
  // The background sweep yields to it -- see the sweep effect below.
  const selectionFetchInFlightRef = useRef(0);
  const pendingHeartbeatsRef = useRef(null);
  const latestHeartbeatSnapshotRef = useRef(null);
  const heartbeatCommitTimerRef = useRef(null);
  const heartbeatCommitDelayRef = useRef(MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS);
  const mapHeartbeatIndexCacheRef = useRef({ rows: [], byIdentity: new globalThis.Map() });
  const mapVisibleLanternCacheRef = useRef({ entries: new globalThis.Map(), devices: [] });
  const hoverFrameRef = useRef(0);
  const cameraLayerVisibilityRef = useRef(new globalThis.Map());
  const cameraLayerRestoreTimerRef = useRef(null);
  const hoveredIssueAreaKeyRef = useRef('');
  const hoveredIncidentFeatureKeyRef = useRef('');
  const lastHoverQueryTimeRef = useRef(0);
  const handledMapFocusRequestRef = useRef(null);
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
    KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM
  );
  const [isLive3dLanternZoom, setIsLive3dLanternZoom] = useState(
    KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM
  );
  // The historical timeline draws the same physical lantern models as the live
  // map. It needs its own zoom gate because `isFullMapLanternZoom` is only
  // maintained for the live camera.
  const [isHistoricalLanternZoom, setIsHistoricalLanternZoom] = useState(
    KL_CENTER.zoom >= HISTORICAL_LANTERN_MIN_ZOOM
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
  const [openDataSections, setOpenDataSections] = useState({
    summary: true,
    issues: true,
    alerts: false,
    blackout: false,
    affected: false,
    lanterns: false,
  });
  // Declared above the useMapData call below, which reads it to decide whether
  // road geometry is needed: a const read before its declaration in a component
  // body is a render-time crash, not a lint warning.
  const [selectedHistoricalGroup, setSelectedHistoricalGroup] = useState(null);
  const pendingHistoricalGroupCameraRef = useRef(null);

  const shouldLoadDetailPoints = mapTimelineMode !== 'incidents' && Boolean(
    selectedParliament
    || parliamentVisualTarget
    || searchQuery.trim()
    || mapFocus
    || openDataSections.lanterns
    || (isFullMapLanternZoom && fullMapLanternDisplayMode === 'all')
  );
  const {
    bootstrapOverview,
    dataError,
    geoJsonData,
    hasDetailOverview,
    detailStatus,
    isFetching: isLiveOverviewFetching,
    isPending: isLiveOverviewPending,
    overview,
    roadsGeoJson,
  } = useMapData({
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
    loadRoads: (mapTimelineMode === 'live' && isFullMapLanternZoom)
      || (mapTimelineMode === 'history' && (isHistoricalLanternZoom || Boolean(selectedHistoricalGroup))),
  });

  // Parliament and full-map detail snapshots are prefetched on hover/pointer
  // intent (sidebar rows, map hover, selectParliament) instead of eagerly for
  // all 11 parliaments here on every mount. Each of those detail queries is an
  // uncached full-scope backend rebuild (~4.5s cold on this dataset), so firing
  // all 12 at once on login competed with the fast bootstrap query for the same
  // 8-slot backend snapshot cache and delayed first paint on every login.

  const [lanterns, setLanterns] = useState([]);
  const [overviewIncidents, setOverviewIncidents] = useState([]);
  const [overviewZones, setOverviewZones] = useState([]);
  const [overviewSummary, setOverviewSummary] = useState({});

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
  const selectedNodeHistoryKeyRef = useRef('');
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
      const key = String(row?.node_id || '').trim().toUpperCase();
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
    HISTORICAL_DEFAULT_STEP_MINUTES
  );
  const [selectedHistoricalFaultType, setSelectedHistoricalFaultType] = useState('ALL_FAULTS');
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
  const selectedNodeIsSelmos = isSelmosDevice(selectedNode);
  const selectedNodeIdentity = normalizeIdentifier(resolveStreetlightIdentity(selectedNode));
  const selectedRuleStateQuery = useQuery({
    queryKey: ['streetlight-health-state', selectedNodeIdentity],
    queryFn: ({ signal }) => getStreetlightHealthState(selectedNodeIdentity, { signal }),
    enabled: mapTimelineMode === 'live'
      && Boolean(selectedNodeIdentity)
      && Boolean(selectedNodeIsSelmos || selectedNode?.classification_authority === 'streetlight_rule_engine_v2'),
    staleTime: 15_000,
    retry: false,
    refetchInterval: 30_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  const selectedNodeWithRuleState = useMemo(
    () => projectStreetlightRuleState(selectedNode, selectedRuleStateQuery.data),
    [selectedNode, selectedRuleStateQuery.data]
  );
  const [mapHeartbeats, setMapHeartbeats] = useState([]);
  const wheelActiveRef = useRef(false);
  const wheelTimeoutRef = useRef(0);

  const handleWheel = useCallback(() => {
    wheelActiveRef.current = true;
    mapMovingRef.current = true;
    if (wheelTimeoutRef.current) window.clearTimeout(wheelTimeoutRef.current);
    wheelTimeoutRef.current = window.setTimeout(() => {
      wheelActiveRef.current = false;
      mapMovingRef.current = false;
    }, 220);
  }, []);

  const queueHeartbeatSnapshot = useCallback((snapshot) => {
    latestHeartbeatSnapshotRef.current = snapshot;
    if (mapMovingRef.current) {
      pendingHeartbeatsRef.current = snapshot;
      return;
    }
    if (heartbeatCommitTimerRef.current) return;

    heartbeatCommitTimerRef.current = window.setTimeout(() => {
      heartbeatCommitTimerRef.current = null;
      const nextSnapshot = latestHeartbeatSnapshotRef.current;
      if (!nextSnapshot) return;
      if (mapMovingRef.current) {
        pendingHeartbeatsRef.current = nextSnapshot;
        return;
      }
      startTransition(() => {
        setMapHeartbeats((current) => current === nextSnapshot ? current : nextSnapshot);
      });
    }, heartbeatCommitDelayRef.current);
  }, []);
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

  const changeIssueFilter = useCallback((filterKey) => {
    setActiveIssueFilter(filterKey);
    clearIssueAreaHover();
  }, [clearIssueAreaHover]);

  const cancelPendingLanternNavigation = useCallback(() => {
    lanternNavigationSequenceRef.current += 1;
    pendingLanternNavigationRef.current = null;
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

  const readHistoricalViewport = useCallback((map = mapRef.current) => {
    if (!map?.getBounds) return null;
    const bounds = map.getBounds();
    return {
      north: Number(bounds.getNorth().toFixed(6)),
      south: Number(bounds.getSouth().toFixed(6)),
      east: Number(bounds.getEast().toFixed(6)),
      west: Number(bounds.getWest().toFixed(6)),
      zoom: Number((map.getZoom?.() ?? KL_CENTER.zoom).toFixed(2)),
    };
  }, []);

  const syncHistoricalViewportTimerRef = useRef(null);
  const syncHistoricalViewport = useCallback((map = mapRef.current) => {
    if (syncHistoricalViewportTimerRef.current) clearTimeout(syncHistoricalViewportTimerRef.current);
    syncHistoricalViewportTimerRef.current = setTimeout(() => {
      const next = readHistoricalViewport(map);
      if (!next) return;
      setHistoricalViewport((current) => {
        const currentKey = current ? JSON.stringify(current) : '';
        const nextKey = JSON.stringify(next);
        return currentKey === nextKey ? current : next;
      });
    }, 400); // Debounce to prevent heavy queries during map movement
  }, [readHistoricalViewport]);

  const syncDetailedViewportBounds = useCallback((map = mapRef.current) => {
    if (!map?.getBounds) return;
    const bounds = map.getBounds();
    const west = Number(bounds.getWest());
    const south = Number(bounds.getSouth());
    const east = Number(bounds.getEast());
    const north = Number(bounds.getNorth());
    setDetailedViewportBounds((current) => {
      if (current) {
        const cachedWidth = Math.max(0, current[2] - current[0]);
        const cachedHeight = Math.max(0, current[3] - current[1]);
        const edgeLng = cachedWidth * DETAILED_VIEWPORT_CACHE_EDGE_RATIO;
        const edgeLat = cachedHeight * DETAILED_VIEWPORT_CACHE_EDGE_RATIO;
        const viewportHasCachedCoverage = (
          west >= current[0] + edgeLng
          && south >= current[1] + edgeLat
          && east <= current[2] - edgeLng
          && north <= current[3] - edgeLat
        );
        if (viewportHasCachedCoverage) return current;
      }

      const lngPadding = Math.max(
        0.002,
        (east - west) * DETAILED_VIEWPORT_CACHE_PADDING_RATIO
      );
      const latPadding = Math.max(
        0.002,
        (north - south) * DETAILED_VIEWPORT_CACHE_PADDING_RATIO
      );
      return [
        west - lngPadding,
        south - latPadding,
        east + lngPadding,
        north + latPadding,
      ].map((value) => Number(value.toFixed(6)));
    });
  }, []);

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
  const showFullMapIssueBars = Boolean(
    !visualSelectedParliament
    && !isFullMapLanternZoom
  );
  const isHistoricalMode = mapTimelineMode === 'history';
  const isIncidentMode = mapTimelineMode === 'incidents';
  const usesHistoricalSnapshot = isHistoricalMode || isIncidentMode;
  // Every mode keeps its WHEN control in its own right-hand panel, so nothing
  // is docked along the bottom and all three reserve the same footprint.
  // The visible map rectangle. Every camera move frames against this rather
  // than the canvas, so a selection is centred on screen instead of under
  // whichever panels are open. Recomputed as the layout changes, which is what
  // lets a panel toggle re-centre the current view.
  const cameraPadding = useMemo(() => getMapViewportPadding({
    leftPanelOpen: showZonesPanel,
    rightPanelOpen: showContextPanel,
    hasTimelineRail: isHistoricalMode,
    hasDateBar: isHistoricalMode,
  }), [isHistoricalMode, showContextPanel, showZonesPanel]);
  const cameraPaddingRef = useRef(cameraPadding);
  cameraPaddingRef.current = cameraPadding;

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
  const sidePanelBottomInset = 56;
  const usesDetailedHeartbeatRate = Boolean(
    !usesHistoricalSnapshot
    && (selectedParliament || isFullMapLanternZoom || selectedNode)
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

  const showLiveOverviewZoomTransition = Boolean(
    !usesHistoricalSnapshot
  );
  // 3D issue columns are a city-overview aggregation. Once a parliament is
  // selected the map shows its individual lanterns, and the columns would be
  // rebuilt from a different point scope (full parliament snapshot instead of
  // the issue-only bootstrap), which reported different counts for the same
  // hexagons. Keep them exclusive to the full-map view.
  const showLiveIssueColumns = Boolean(
    showLiveOverviewZoomTransition && !visualSelectedParliament
  );
  // Bounds of the selected area, read straight off its boundary geometry.
  //
  // This deliberately does not go through `selectedParliamentData`: that memo
  // is declared several hundred lines further down, so reading it here threw
  // "Cannot access 'F' before initialization" at render time and took the whole
  // page down with it. The bbox is a property of the boundary polygon anyway,
  // not of the live-overview aggregate, so it does not need to wait on it.
  const historicalAreaBounds = useMemo(() => {
    if (!selectedParliament || !geoJsonData?.features) return null;
    const feature = geoJsonData.features.find(
      (candidate) => normalizeName(getParliamentName(candidate)) === selectedParliament
    );
    if (!feature) return null;
    const bbox = feature._bbox || calculateBBox(feature);
    feature._bbox = bbox;
    return bbox;
  }, [geoJsonData, selectedParliament]);

  const historicalMapBaseParams = useMemo(() => {
    // The reviewed hour's scope is the SELECTION, never the camera.
    //
    // This request used to carry the live viewport, so the same hour returned a
    // different dataset at every zoom level -- measured 2,056 features across
    // KL, 320 zoomed to a district, 7 zoomed to a street. Every pan refetched,
    // and `keepPreviousData` meant resetting the view kept showing the
    // zoomed-in numbers until a new request landed, so the hex bars and the
    // "faults active at this hour" total changed just from moving the camera.
    //
    // Scoping to the selected area (or to the whole city when nothing is
    // selected) makes the hour one stable dataset: zoom and pan never refetch
    // and never change a count. Pole geometry is still limited to what is on
    // screen, further down, so a city-wide dataset does not mean city-wide
    // 3D geometry.
    const source = historicalAreaBounds
      ? {
        west: historicalAreaBounds[0][0],
        south: historicalAreaBounds[0][1],
        east: historicalAreaBounds[1][0],
        north: historicalAreaBounds[1][1],
      }
      : KL_DEFAULT_BOUNDS;
    const queryViewport = quantizeHistoricalViewport(source);
    if (!queryViewport) return null;
    return {
      date: historicalDate,
      north: queryViewport.north,
      south: queryViewport.south,
      east: queryViewport.east,
      west: queryViewport.west,
      zoom: queryViewport.zoom,
      // Only a lantern with a heartbeat in this hour can contribute an issue.
      // This excludes silent lanterns carrying an older latched fault.
      // Historical faults must come from the persisted V2 rule-engine replay.
      // Do not request the legacy telemetry snapshot: it can infer CRITICAL
      // from raw voltage/status fields without a V2 rule activation.
      aggregate: false,
      issues_only: true,
    };
  }, [historicalAreaBounds, historicalDate]);
  const historicalMapParams = useMemo(() => {
    if (!historicalMapBaseParams) return null;
    return {
      ...historicalMapBaseParams,
      // Not always the selected date: the rail's 07:00-18:00 tail is the
      // following calendar day, and the API does not roll those hours forward
      // on its own (see resolveHistoricalRequestDate).
      date: resolveHistoricalRequestDate(historicalDate, historicalHour),
      hour: historicalHour,
    };
  }, [historicalDate, historicalHour, historicalMapBaseParams]);

  // Per-lantern state + last heartbeat for the reviewed hour. Only worth
  // fetching once the camera is close enough to draw the 3D lanterns.
  //
  // This one stays scoped to the live camera rather than to the selected area.
  // It is pure telemetry enrichment for the lanterns currently on screen, and
  // it is by far the heavier of the two responses -- an area-wide snapshot
  // measured ~3 MB against ~600 KB for the same area's issue map -- so pinning
  // it to the area would trade a small repeat cost for a large one-off.
  const historicalLanternParams = useMemo(() => {
    if (!isHistoricalMode || !isHistoricalLanternZoom) return null;
    const queryViewport = quantizeHistoricalViewport(historicalViewport);
    if (!queryViewport) return null;
    const { north, south, east, west } = queryViewport;
    return {
      date: resolveHistoricalRequestDate(historicalDate, historicalHour),
      hour: historicalHour,
      north,
      south,
      east,
      west,
    };
  }, [historicalDate, historicalHour, historicalViewport, isHistoricalLanternZoom, isHistoricalMode]);

  const historicalLanternQuery = useQuery({
    queryKey: ['analytics', 'historical-lantern-snapshot', historicalLanternParams],
    enabled: Boolean(historicalLanternParams),
    queryFn: ({ signal }) => getHistoricalLanternSnapshot({ ...historicalLanternParams, signal }),
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    structuralSharing: false,
  });

  const historicalMapQuery = useQuery({
    queryKey: ['analytics', 'historical-issue-map', HISTORICAL_ISSUE_CACHE_VERSION, historicalMapParams],
    enabled: isHistoricalMode && Boolean(historicalMapParams),
    // No abort signal. Moving off an hour used to abort its request, the
    // server finished it anyway, and the next step or prefetch asked for the
    // same finished hour again -- on 2026-09-25 four hours were requested 24
    // times in one hour. Completed, it lands in the cache instead.
    queryFn: () => getHistoricalIssueMap(historicalMapParams),
    select: normalizeHistoricalSnapshot,
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    // Keep the last rendered map while a new viewport/hour is loading. Clearing
    // this source during a drag causes the historical bars to blink out and
    // back in once the request completes.
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    // GeoJSON responses are large and change completely between hours.
    // Deep structural comparison costs more than replacing the response.
    structuralSharing: false,
  });

  // The single entry point for moving the historical cursor. Everything --
  // the rail, prev/next, a trend-chart click -- goes through here, so the map,
  // the panels and the stamp can never describe different instants.
  const commitHistoricalPosition = useCallback((hour, minute = 0) => {
    const nextHour = Number(hour);
    if (!HISTORICAL_HOURS.includes(nextHour)) return;
    const nextMinute = Math.max(0, Math.min(59, Number(minute) || 0));

    // A position that has not happened yet has no snapshot to show.
    const calendarDate = resolveHistoricalCalendarDate(historicalDate, nextHour);
    const startsAt = new Date(
      `${calendarDate}T${String(nextHour).padStart(2, '0')}:${String(nextMinute).padStart(2, '0')}:00.000+08:00`
    );
    if (startsAt > new Date()) return;

    startTransition(() => {
      setHistoricalHour(nextHour);
      setHistoricalMinute(nextMinute);
    });
  }, [historicalDate]);

  // Kept for callers that only know an hour, such as a trend-chart click.
  const commitHistoricalHour = useCallback(
    (hour) => commitHistoricalPosition(hour, 0),
    [commitHistoricalPosition]
  );

  // Selecting a date restarts the review at the beginning of that operational
  // day, on hourly steps -- the requirement's default, and the only position
  // guaranteed to exist on every rail.
  const selectHistoricalDate = useCallback((nextDate) => {
    if (!nextDate) return;
    startTransition(() => {
      setHistoricalDate(nextDate);
      setHistoricalHour(HISTORICAL_OPERATION_START_HOUR);
      setHistoricalMinute(0);
      setHistoricalStepMinutes(HISTORICAL_DEFAULT_STEP_MINUTES);
    });
  }, []);

  // Deliberately not gated on the current mode: this is also used to warm the
  // Historical tab from Live, before the operator has switched.
  //
  // One hour at a time, nearest first, and a newer call supersedes an older
  // chain between requests. The site is served over HTTP/1.1: seven parallel
  // hours took every browser connection to the API, and since these requests
  // are no longer aborted, a scrub that started a parallel burst on every step
  // would stack them. A superseded chain only finishes the hour already in
  // flight.
  const historicalPrefetchGenerationRef = useRef(0);
  const prefetchHistoricalHours = useCallback((centerHour = historicalHour) => {
    if (!historicalMapBaseParams) return Promise.resolve();
    const now = new Date();

    const centerIndex = getHistoricalHourIndex(centerHour);
    const hours = HISTORICAL_HOURS
      .filter((hour, index) => {
        const hDate = resolveHistoricalCalendarDate(historicalDate, hour);
        const hStart = new Date(`${hDate}T${String(hour).padStart(2, '0')}:00:00.000+08:00`);
        return hStart <= now
          && Math.abs(index - centerIndex) <= HISTORICAL_PREFETCH_RADIUS_HOURS;
      })
      .sort((hourA, hourB) => (
        Math.abs(getHistoricalHourIndex(hourA) - centerIndex)
        - Math.abs(getHistoricalHourIndex(hourB) - centerIndex)
      ));

    const prefetchHour = (hour) => {
      const params = {
        ...historicalMapBaseParams,
        date: resolveHistoricalRequestDate(historicalDate, hour),
        hour,
      };
      return queryClient.prefetchQuery({
        queryKey: ['analytics', 'historical-issue-map', HISTORICAL_ISSUE_CACHE_VERSION, params],
        queryFn: () => getHistoricalIssueMap(params),
        staleTime: HISTORICAL_CACHE_STALE_MS,
        gcTime: HISTORICAL_CACHE_GC_MS,
        structuralSharing: false,
      });
    };

    const generation = historicalPrefetchGenerationRef.current + 1;
    historicalPrefetchGenerationRef.current = generation;
    return hours.reduce((chain, hour) => chain.then(() => (
      generation === historicalPrefetchGenerationRef.current ? prefetchHour(hour) : undefined
    )), Promise.resolve());
  }, [historicalDate, historicalHour, historicalMapBaseParams, queryClient]);

  // A rail can extend past "now" -- tonight's does, and so does any date whose
  // 24 hours have not fully elapsed. Pull the cursor back to the latest
  // position that actually has a snapshot rather than leaving it in the future.
  useEffect(() => {
    const now = new Date();
    const calendarDate = resolveHistoricalCalendarDate(historicalDate, historicalHour);
    const cursorStart = new Date(
      `${calendarDate}T${String(historicalHour).padStart(2, '0')}:${String(historicalMinute).padStart(2, '0')}:00.000+08:00`
    );
    if (cursorStart <= now) return;

    const steps = buildHistoricalTimeSteps(historicalDate, historicalStepMinutes);
    const latest = steps[getHistoricalMaxStepIndex(steps, now)];
    if (!latest) return;
    startTransition(() => {
      setHistoricalHour(latest.snapshotHour);
      setHistoricalMinute(latest.minute);
    });
  }, [historicalDate, historicalHour, historicalMinute, historicalStepMinutes]);

  /*
   * Warm the neighbouring hours as soon as the cursor lands.
   *
   * This used to wait for the current hour's request to settle
   * (`historicalMapQuery.isFetching` in the guard) and for `data` to exist, so
   * the ~4s fetch and the prefetch ran strictly one after the other: stepping
   * again during that window always paid full price. The requests are
   * independent, so they overlap now. The short delay is still there to let a
   * fast multi-step scrub settle on an hour before spending requests on its
   * neighbours.
   */
  useEffect(() => {
    if (!isHistoricalMode) return undefined;
    const prefetchTimer = window.setTimeout(() => {
      prefetchHistoricalHours(historicalHour);
    }, 120);
    return () => window.clearTimeout(prefetchTimer);
  }, [historicalHour, isHistoricalMode, prefetchHistoricalHours]);

  // The detail card and hover popup show the same status the map painted, so
  // OFFLINE never appears as an operational status anywhere. Both surfaces
  // state the real connectivity separately, beside last_seen.
  const lanternDetailsHelpers = useMemo(() => ({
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
  }), []);

  // First-reveal guards, keyed on the area being revealed rather than set once
  // for the whole session: switching parliament makes the next scoped snapshot
  // a first reveal again, and it has to land at normal priority for the same
  // reason the very first one does. See commitOverviewSnapshotForScope.
  const hasRevealedOverviewRef = useRef(false);
  const revealedDetailScopeRef = useRef(null);

  const applyOverviewSnapshot = useCallback((nextOverview) => {
    if (!nextOverview) return;
    const nextPoints = asArray(nextOverview.points);
    if (appliedOverviewPointsRef.current !== nextPoints) {
      appliedOverviewPointsRef.current = nextPoints;
      setLanterns(withDisplayPositions(nextPoints));
    }
    const nextIncidents = asArray(nextOverview.incidents);
    const nextZones = asArray(nextOverview.zones);
    const nextSummary = nextOverview.summary || {};
    setOverviewIncidents((current) => current === nextIncidents ? current : nextIncidents);
    setOverviewZones((current) => current === nextZones ? current : nextZones);
    setOverviewSummary((current) => current === nextSummary ? current : nextSummary);
  }, []);

  const commitOverviewSnapshot = useCallback((nextOverview) => {
    if (!nextOverview) return;
    startTransition(() => applyOverviewSnapshot(nextOverview));
  }, [applyOverviewSnapshot]);

  /*
  |--------------------------------------------------------------------------
  | Commit an overview, choosing the priority the way the click path does
  |--------------------------------------------------------------------------
  | React 18 transitions are interruptible and LOW priority. From the moment a
  | parliament is selected the heartbeat snapshot commits its own transition as
  | often as every MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s), and rebuilding a
  | large parliament's lantern features takes about that long -- so two
  | transitions can race indefinitely, each heartbeat tick abandoning the
  | in-flight reveal before it finishes. The city-wide issue-only bootstrap is
  | small enough to slip through between ticks, which is why the failure always
  | looks the same: fault sprites on bare ground, no glow, no shadows, no
  | healthy lanterns.
  |
  | `selectParliament` already avoids this for the request it issues itself
  | (see the long note beside its applyOverviewSnapshot call). That was never
  | enough on its own, because it is only reached when the area has no cached
  | detail: with a session slot or a warm query the branch is skipped entirely
  | and the real snapshot arrives through one of the paths below instead. That
  | is why switching between areas -- especially back to one already visited --
  | could still land on the fallback, while a first visit looked fine.
  |
  | So the decision lives here instead of at the call sites: the first scoped
  | snapshot for the area now being revealed is committed at normal priority,
  | where React cannot drop it in favour of a heartbeat transition. Everything
  | after it -- the 30s poll, live patches, the same area re-committing --
  | stays a transition on purpose. Deferring an incremental refresh under load
  | is the right trade once something correct is already on screen.
  */
  const commitOverviewSnapshotForScope = useCallback((nextOverview) => {
    if (!nextOverview) return;
    const scopeKey = visualSelectedParliament || '__city__';
    const isFirstPaint = !hasRevealedOverviewRef.current;
    const isFirstDetailReveal = hasDetailOverview && revealedDetailScopeRef.current !== scopeKey;
    if (!isFirstPaint && !isFirstDetailReveal) {
      commitOverviewSnapshot(nextOverview);
      return;
    }
    hasRevealedOverviewRef.current = true;
    // Only claim the scope once its OWN detail snapshot is what is being
    // committed. Marking it on the bootstrap would spend the area's one
    // high-priority commit on the very fallback this exists to replace.
    if (hasDetailOverview) revealedDetailScopeRef.current = scopeKey;
    applyOverviewSnapshot(nextOverview);
  }, [
    applyOverviewSnapshot,
    commitOverviewSnapshot,
    hasDetailOverview,
    visualSelectedParliament,
  ]);

  useEffect(() => {
    if (!overview) return;
    // `overview` already falls back to the city-wide issue-only bootstrap
    // (see useMapData) while the selected parliament's detail request is in
    // flight, so committing it immediately shows the correctly-scoped subset
    // of THAT parliament's lanterns right away instead of leaving the
    // previous parliament's full lantern set (and its glow) on screen for the
    // ~4.5s detail fetch. The detail response then seamlessly upgrades this
    // to the full lantern set once it lands, via the same effect re-running.
    // Hold the snapshot while Mapbox is animating. Re-rendering thousands of
    // lantern points mid-flight is what makes a parliament zoom stutter; the
    // camera-settle path commits whatever is pending here.
    if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES && mapMovingRef.current) {
      pendingOverviewRef.current = overview;
      return;
    }
    // Priority is decided by scope, not by call site: this effect carries the
    // reveal on a refresh (no click) and on any selection whose detail was
    // already cached (the click path's own fetch branch is skipped then).
    commitOverviewSnapshotForScope(overview);
  }, [commitOverviewSnapshotForScope, overview]);


  useEffect(() => {
    if (!parliamentVisualTarget) {
      parliamentTransitionLanternsRef.current = null;
      return undefined;
    }
    if (
      selectedParliament !== parliamentVisualTarget
      || !hasDetailOverview
      || lanterns === parliamentTransitionLanternsRef.current
    ) return undefined;

    // Keep the neutral transition points until the scoped parliament snapshot
    // has actually reached the rendered lantern state. Clearing on query
    // completion alone can expose one frame of the old issue-only red points.
    const animationFrame = window.requestAnimationFrame(() => {
      setParliamentVisualTarget((current) => (
        current === selectedParliament ? null : current
      ));
    });
    return () => window.cancelAnimationFrame(animationFrame);
  }, [hasDetailOverview, lanterns, parliamentVisualTarget, selectedParliament]);

  useEffect(() => {
    const resizeMap = () => mapRef.current?.resize?.();
    resizeMap();
    const animationFrame = requestAnimationFrame(resizeMap);
    const shortTimer = window.setTimeout(resizeMap, 120);
    const longTimer = window.setTimeout(resizeMap, 320);
    window.addEventListener('resize', resizeMap);
    return () => {
      cancelAnimationFrame(animationFrame);
      window.clearTimeout(shortTimer);
      window.clearTimeout(longTimer);
      window.removeEventListener('resize', resizeMap);
    };
  }, []);

  useEffect(() => {
    if (usesHistoricalSnapshot) syncHistoricalViewport();
  }, [syncHistoricalViewport, usesHistoricalSnapshot]);

  useEffect(() => {
    // The historical view removes both map overlays. Refresh Mapbox after the
    // layout transition so its canvas always fills the newly unobstructed view.
    const resizeMap = () => mapRef.current?.resize?.();
    const animationFrame = window.requestAnimationFrame(resizeMap);
    const transitionTimer = window.setTimeout(resizeMap, 520);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(transitionTimer);
    };
  }, [isHistoricalMode]);

  useEffect(() => {
    if (!isHistoricalMode) {
      return;
    }
    setMapType('3d');
  }, [isHistoricalMode]);

  useEffect(() => {
    // Live and historical selections drive the same drawer, so leaving a mode
    // has to drop that mode's selection instead of leaving a stale record open.
    if (mapTimelineMode !== 'live') setSelectedNode(null);
    if (mapTimelineMode !== 'history') setSelectedHistoricalLantern(null);
    setIsLanternDetailExpanded(false);
  }, [mapTimelineMode]);

  // A historical selection describes one hour, so it cannot outlive a change
  // of hour, date, or map mode.
  useEffect(() => {
    setSelectedHistoricalLantern(null);
  }, [historicalDate, historicalHour, isHistoricalMode]);

  const clearIncidentNightSelection = incidentNight.setSelectedId;

  // Mapbox drops style images whenever the basemap changes, which would leave
  // the incident markers without sprites after a theme switch.
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.on) return undefined;
    const handleStyleData = () => {
      registerIncidentNightIcons(map);
      registerFaultOverviewIcons(map);
    };
    map.on('styledata', handleStyleData);
    return () => map.off('styledata', handleStyleData);
  }, [isMapReady]);


  // Everything the basemap style needs done to it once it has loaded: our own
  // sprites, the fog, and the label/road/building overrides.
  //
  // Re-applied on EVERY style load, not just the first. Switching theme swaps
  // the whole Mapbox style, which takes all of this with it -- and the map
  // used to be forced to remount instead (a `key` on <Map>, keyed on the
  // style), throwing away the WebGL context, every source, and the 40k-point
  // lantern collection just to get this to run again. That remount is what
  // made the theme button lag.
  // Structure: what the basemap IS, independent of theme. Sprites, which
  // layers exist and which are visible. Runs once per style load, because
  // only a real style swap can undo it.
  const applyBasemapStructure = useCallback((map) => {
    if (!map?.getStyle) return;
    registerIncidentLanternIcon(map);
    registerIncidentNightIcons(map);
    registerFaultOverviewIcons(map);

    try {
      const style = map.getStyle();
      style?.layers?.forEach((layer) => {
        // Only road names survive from the base style; everything else the
        // map says is ours to say.
        if (layer.type === 'symbol' && layer.source === 'composite') {
          const isRoadNameLayer = layer.id.includes('road-label');
          map.setLayoutProperty(layer.id, 'visibility', isRoadNameLayer ? 'visible' : 'none');
        }
        // Buildings are drawn flat: the only extrusions on this map are the
        // lanterns. Removing the layer outright would leave nothing for the
        // palette pass to recolour and could not be undone without a style
        // reload, so it is hidden instead.
        if (layer.type === 'fill-extrusion' && layer.id.includes('building')) {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        }
        // Road width is the same in both themes, so it belongs here rather
        // than in a palette that is re-applied on every toggle.
        if (layer.type === 'line' && layer.id.includes('road')) {
          map.setPaintProperty(layer.id, 'line-width', BASEMAP_ROAD_WIDTH);
        }
      });
    } catch (err) {
      console.warn('Could not simplify base map', err);
    }

    // Snapshot every paint property a theme may touch, straight from the
    // freshly-loaded style. Restoring from this before applying a theme is
    // what stops one theme's colours surviving into the other -- and what
    // lets the dark palette name only its handful of overrides instead of
    // transcribing the stylesheet's own greys for bridges, tunnels and rail.
    //
    // Once per style load, and never again: this function is now also run on
    // a theme change (so a missed style.load cannot leave the base style's
    // own labels showing), and re-snapshotting there would capture the
    // CURRENT theme's colours as if they were the stylesheet's. "Restore to
    // published" would then mean "restore to whatever was last painted", and
    // the two themes would bleed into each other -- precisely the failure
    // this snapshot exists to prevent. The flag is cleared on style.load,
    // which is the only event that gives us a pristine style to read.
    if (!basemapSnapshotTakenRef.current) {
      const snapshot = new globalThis.Map();
      try {
        const style = map.getStyle();
        /*
         * BASEMAP layers only. Our own layers are usually already in the
         * style when this runs, and capturing one is not a harmless extra
         * entry -- the restore pass below rewrites every snapshotted layer on
         * EVERY theme change, so a captured layer is pinned forever to
         * whatever it looked like at snapshot time. That is what kept
         * `parliament-labels` at the dark treatment (white fill, black halo)
         * on a white basemap: React set #0f172a on the toggle and the restore
         * immediately put #ffffff back, every time, in both directions.
         *
         * The test is the source type. Mapbox's own styles are backed by
         * vector/raster sources (`composite`, `mapbox`); every layer this app
         * adds is backed by a geojson source. Layers with no source at all
         * are the stylesheet's background layers and must stay in.
         */
        const appSourceIds = new Set(
          Object.entries(style?.sources || {})
            .filter(([, source]) => source?.type === 'geojson')
            .map(([sourceId]) => sourceId)
        );
        style?.layers?.forEach((layer) => {
          const properties = BASEMAP_PAINTED_PROPERTIES[layer.type];
          if (!properties) return;
          if (layer.source && appSourceIds.has(layer.source)) return;
          const original = {};
          for (const property of properties) {
            original[property] = map.getPaintProperty(layer.id, property);
          }
          snapshot.set(layer.id, original);
        });
        basemapOriginalPaintRef.current = snapshot;
        basemapSnapshotTakenRef.current = true;
      } catch (err) {
        console.warn('Could not snapshot base map paint', err);
      }
    }
  }, []);

  // Palette: what the basemap LOOKS LIKE. This is the whole of a theme
  // change -- roughly a dozen setPaintProperty calls against a style that is
  // already loaded, with no fetch, no source re-upload and no tile refetch.
  //
  // Both themes are painted explicitly. The shared style is a dark one, so
  // light mode cannot simply leave the defaults alone the way it used to
  // when it had a light stylesheet of its own.
  const applyBasemapPalette = useCallback((map) => {
    if (!map?.getStyle) return;
    const palette = BASEMAP_PALETTES[isBasemapDark ? 'dark' : 'light'];

    map.setFog({
      color: palette.fog,
      'high-color': palette.fogHigh,
      'horizon-blend': 0.08,
    });

    try {
      // Back to the stylesheet's own colours first, so whatever this theme
      // does not name is the style's value rather than the other theme's.
      for (const [layerId, original] of basemapOriginalPaintRef.current) {
        if (!map.getLayer(layerId)) continue;
        for (const [property, value] of Object.entries(original)) {
          map.setPaintProperty(layerId, property, value);
        }
      }

      // The ground, by the layer ids the style actually has. A palette that
      // leaves one out keeps the published colour, which is what the dark
      // theme wants for land/aeroway and the light theme never wants.
      for (const [layerId, paintProperty, paletteKey] of BASEMAP_GROUND_LAYERS) {
        if (!map.getLayer(layerId)) continue;
        const value = palette[paletteKey];
        if (value === undefined) continue;
        map.setPaintProperty(layerId, paintProperty, value);
      }

      const style = map.getStyle();
      style?.layers?.forEach((layer) => {
        if (layer.type === 'fill' && layer.id.includes('building')) {
          map.setPaintProperty(layer.id, 'fill-color', palette.building);
          map.setPaintProperty(layer.id, 'fill-opacity', palette.buildingOpacity);
        }
        if (layer.type === 'line' && layer.id.includes('road')) {
          map.setPaintProperty(layer.id, 'line-color', palette.road);
          map.setPaintProperty(layer.id, 'line-opacity', palette.roadOpacity);
        }
        // Road furniture the "road" match misses. Only the light theme names
        // these; under dark they keep the greys restored above, exactly as
        // the map has always shown them.
        if (layer.type === 'line' && palette.elevatedRoad && isElevatedRoadLayer(layer.id)) {
          map.setPaintProperty(layer.id, 'line-color', palette.elevatedRoad);
        }
        if (layer.type === 'line' && palette.rail && isRailLayer(layer.id)) {
          map.setPaintProperty(layer.id, 'line-color', palette.rail);
        }
        if (layer.type === 'symbol' && layer.source === 'composite' && layer.id.includes('road-label')) {
          map.setPaintProperty(layer.id, 'text-color', palette.labelText);
          map.setPaintProperty(layer.id, 'text-halo-color', palette.labelHalo);
          map.setPaintProperty(layer.id, 'text-halo-width', palette.labelHaloWidth);
          map.setPaintProperty(layer.id, 'text-opacity', palette.labelOpacity);
        }
      });
    } catch (err) {
      console.warn('Could not apply basemap palette', err);
    }
  }, [isBasemapDark]);

  /*
   * Symbol paint set AFTER a tile's labels were uploaded never reaches the
   * GPU. Mapbox keeps drawing a label with the values that were in force when
   * its symbol bucket was built, so a theme change updates the style and the
   * labels carry on in the old theme's colours. Boot in light, switch to
   * dark, and every road and constituency name keeps the light theme's WHITE
   * halo on the near-black map -- which is what "the dark theme looks like it
   * carried the light theme's memory" is.
   *
   * It is not a stale frame. Measured in the broken state: getPaintProperty
   * already reported the dark values, getFog was correct, the geometry was
   * pixel-identical to a clean dark load, and there was one map instance and
   * one canvas. Forcing setPaintProperty('text-halo-color', '#ff0000') on
   * every symbol layer changed nothing on screen, and neither did
   * triggerRepaint, a layout no-op, or panning away and back. Only re-running
   * symbol LAYOUT rebuilds the buckets and picks the new paint up.
   *
   * Hence the visibility bounce, across a frame so Mapbox cannot diff it
   * away. Only layers that are already visible are touched, so the ones
   * applyBasemapStructure hides (place, POI, settlement labels...) stay
   * hidden -- bouncing every symbol layer un-hides all of those.
   */
  const replaceSymbolBuckets = useCallback((map) => {
    if (!map?.getStyle) return;
    let ids = [];
    try {
      ids = (map.getStyle()?.layers || [])
        .filter((layer) => (
          layer.type === 'symbol'
          && (map.getLayoutProperty(layer.id, 'visibility') || 'visible') !== 'none'
        ))
        .map((layer) => layer.id);
    } catch (err) {
      console.warn('Could not list symbol layers to re-place', err);
      return;
    }
    if (!ids.length) return;

    const setVisibility = (value) => ids.forEach((id) => {
      try {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value);
      } catch { /* layer went away mid-bounce; nothing to restore */ }
    });
    setVisibility('none');
    window.requestAnimationFrame(() => setVisibility('visible'));
  }, []);

  const applyBasemapStyleOverrides = useCallback((map) => {
    applyBasemapStructure(map);
    applyBasemapPalette(map);
  }, [applyBasemapPalette, applyBasemapStructure]);

  applyBasemapStyleOverridesRef.current = applyBasemapStyleOverrides;

  // A real style swap (satellite) still has to re-apply everything.
  //
  // Attached once and kept, reading the callback through a ref. Depending on
  // the callback itself meant this listener was removed and re-added on every
  // theme change, and a style.load arriving in that gap was never handled --
  // the map then sat on the unmodified Mapbox style, showing every settlement
  // and POI label the structure pass hides and painting road labels with the
  // stylesheet's own full-opacity treatment instead of the theme's.
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.on) return undefined;
    const handleStyleLoad = () => {
      // Only a fresh style gives a pristine paint baseline to record.
      basemapSnapshotTakenRef.current = false;
      applyBasemapStyleOverridesRef.current?.(map);
    };
    map.on('style.load', handleStyleLoad);
    return () => map.off('style.load', handleStyleLoad);
  }, [isMapReady]);

  // A theme change repaints the style that is already loaded. This is the
  // whole cost of the toggle now -- no style fetch, no sources dropped and
  // re-added, no tiles re-rendered.
  //
  // Structure runs alongside the palette, not just the palette. Hiding the
  // base style's non-road labels is a layout change that only style.load used
  // to perform, so any style load this component did not catch left them on
  // screen until the next one -- which is what made labels look suddenly loud
  // after toggling the theme and back. Re-running it is a handful of
  // setLayoutProperty calls, the icon registrations are all hasImage-guarded,
  // and the paint snapshot is taken once per style load, so it is safe to
  // repeat and it makes the basemap converge on the correct theme.
  useEffect(() => {
    if (!isMapReady) return undefined;
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.getStyle) return undefined;

    const apply = () => {
      applyBasemapStyleOverrides(map);
      // First application of a style is already correct -- the labels were
      // uploaded under this very theme. Only a CHANGE leaves them behind.
      if (lastAppliedBasemapThemeRef.current !== null
        && lastAppliedBasemapThemeRef.current !== isBasemapDark) {
        replaceSymbolBuckets(map);
      }
      lastAppliedBasemapThemeRef.current = isBasemapDark;
    };
    if (map.isStyleLoaded?.()) {
      apply();
      return undefined;
    }
    // Never drop the change. The old guard returned here and nothing retried,
    // so a toggle made while the style was mid-update was simply lost and the
    // map kept the previous theme's paint.
    map.once?.('idle', apply);
    return () => map.off?.('idle', apply);
  }, [applyBasemapStyleOverrides, isBasemapDark, isMapReady, replaceSymbolBuckets]);

  useEffect(() => {
    if (isIncidentMode) return;
    hoveredIncidentFeatureKeyRef.current = '';
    incidentMapTooltipRef.current?.update(null, null);
  }, [isIncidentMode]);



  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setHoveredNode(null);
      clearIssueAreaHover();
      if (selectedNode) {
        setSelectedNode(null);
        setIsLanternDetailExpanded(false);
      }
      if (isIncidentMode) {
        clearIncidentNightSelection(null);
        clearIncidentMapHover();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    clearIncidentMapHover,
    clearIncidentNightSelection,
    clearIssueAreaHover,
    isIncidentMode,
    selectedNode,
  ]);

  useEffect(() => {
    const syncBearings = (event) => {
      setManualLanternBearings(event?.detail?.bearings || loadLanternBearings());
    };
    const syncStoredBearings = (event) => {
      if (event.key && event.key !== 'lantern-visual-rotation-v1') return;
      setManualLanternBearings(loadLanternBearings());
    };
    window.addEventListener(LANTERN_ORIENTATION_EVENT, syncBearings);
    window.addEventListener('storage', syncStoredBearings);
    return () => {
      window.removeEventListener(LANTERN_ORIENTATION_EVENT, syncBearings);
      window.removeEventListener('storage', syncStoredBearings);
    };
  }, []);

  // A scoped parliament snapshot describes only its own parliament, so once one
  // is applied the city-wide aggregates are gone. Keep the bootstrap breakdown
  // underneath it: selecting another parliament then renders its real counters
  // immediately from data already in memory, instead of an empty panel while
  // that parliament's own snapshot loads.
  const bootstrapParliamentBreakdown = bootstrapOverview?.summary?.parliament_breakdown;
  // See parliamentSummary.js: the city breakdown is the sole authority for
  // per-area counts, so an area reports the same ON/OFF/FAULT figures whether
  // it is being read from the full-map list or from its own drilled-in header.
  // The scoped summary only fills areas the city snapshot has not reported.
  const parliamentSummaryByKey = useMemo(() => buildParliamentSummaryIndex({
    cityRows: bootstrapParliamentBreakdown,
    scopedRows: overviewSummary?.parliament_breakdown,
    normalizeKey: normalizeName,
  }), [bootstrapParliamentBreakdown, overviewSummary?.parliament_breakdown]);

  // The same fallback for group cards. Per parliament this is one source or the
  // other and never a mix, so a scoped snapshot can never leave stale groups
  // behind for the parliament it does cover.
  const bootstrapZones = bootstrapOverview?.zones;
  const effectiveOverviewZones = useMemo(() => {
    const zoneParliamentKey = (zone) => normalizeName(
      zone?.parlimen || zone?.parliament || zone?.region || ''
    );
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
    const parliamentFeatures = geoJsonData.features;
    const parliamentKeys = new Set(
      parliamentFeatures.map((feature) => normalizeName(getParliamentName(feature)))
    );
    const nodesByParliament = new globalThis.Map();
    lanterns.forEach((lantern) => {
      let parliamentKey = normalizeName(lantern.parlimen || lantern.parliament || lantern.region || '');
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

    return parliamentFeatures.map((feature) => {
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
      };
      let online = 0;
      let issues = 0;
      nodes.forEach((node) => {
        const state = getLanternStateInfo(node).state;
        if (['ON', 'DIM'].includes(state)) online += 1;
        if (isFaultIssueState(state)) issues += 1;

        if (['ON', 'DIM'].includes(state)) operationalStats.on += 1;
        else if (state === 'OFF') operationalStats.off += 1;
        else if (state === 'CRITICAL') operationalStats.critical += 1;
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
        if (isFaultIssueState(state)) operationalStats.issues += 1;
        if (isRecordFreshForDisplay(node)) operationalStats.freshTelemetry += 1;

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
          offline: 0,
        };
        group.devices.push(node);
        group.total += 1;
        // Three statuses, no leftover bucket: anything neither lit nor faulty
        // is OFF, which is where the old `offline` else-branch went. `offline`
        // is still counted, as connectivity, because it orders the group list.
        if (['ON', 'DIM'].includes(state)) group.on += 1;
        else if (isFaultIssueState(state)) group.issues += 1;
        else group.off += 1;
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
      const hasScopedDeviceRows = nodes.length > 0
        && (canonicalTotal === 0 || nodes.length >= canonicalTotal * 0.5);

      if (matchingZones.length > 0) {
        matchingZones.forEach((zone) => {
          const groupName = zone.zone_name || zone.blackout_group_id || zone.group_id || zone.jalan || 'Unassigned group';
          const groupKey = normalizeGroupName(groupName);
          const groupTotal = Number(zone.total || zone.total_lanterns || 0);
          const groupOn = isWithinDayBurnerWindow()
            ? 0
            : Number(zone.on || zone.on_count || 0) + Number(zone.dim || 0);
          const groupOff = Number(zone.off || zone.off_count || 0);
          const groupIssues = Number(zone.power_loss || zone.critical || 0)
            + Number(zone.supply_fault || 0)
            + Number(zone.faulty || zone.lantern_fault || 0)
            + Number(zone.day_burner || 0)
            + Number(zone.node_fault || 0)
            + Number(zone.sensor_fault || 0)
            + Number(zone.asset_fault || 0);
          const groupOffline = Number(zone.offline || zone.offline_count || 0);

          const existing = groupsByName.get(groupKey);
          const hasLoadedDevices = hasScopedDeviceRows
            && Boolean(existing?.devices && existing.devices.length > 0);
          // Once the scoped telemetry-22 rows are loaded, every visible count
          // must be derived from that exact V2-classified snapshot. Zone
          // counters are a lightweight bootstrap only; they intentionally do
          // not contain every normal OFF row.
          groupsByName.set(groupKey, {
            name: groupName,
            parliamentName: name,
            devices: existing?.devices || [],
            total: hasLoadedDevices ? existing.total : groupTotal,
            on: hasLoadedDevices ? existing.on : groupOn,
            off: hasLoadedDevices ? existing.off : groupOff,
            issues: hasLoadedDevices ? existing.issues : groupIssues,
            offline: hasLoadedDevices ? existing.offline : groupOffline,
          });
        });
      }

      // Whether or not this parliament's device rows are loaded, its counters
      // come from the canonical breakdown. The scoped rows the browser holds
      // are re-classified client-side against a heartbeat freshness window, so
      // counting them here produced a second, disagreeing answer that appeared
      // only after drilling in - the `1 ON` that became `0 ON` on click. The
      // rows still drive the markers, the group cards and the lantern list;
      // they no longer redefine how many lanterns are ON.
      if (canonical) {
        const counts = canonical.status_counts || {};
        // Keep the old resilience: if a breakdown row somehow carries no total,
        // loaded device rows are a better answer than zero.
        operationalStats.total = Number(
          canonical.total_lanterns || (hasScopedDeviceRows ? nodes.length : 0)
        );
        operationalStats.on = isWithinDayBurnerWindow()
          ? 0
          : Number(counts.on || 0) + Number(counts.dim || 0);
        operationalStats.off = Number(counts.off || 0);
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
          : nodes.filter(isRecordFreshForDisplay).length;
        operationalStats.noRecentHeartbeat = Math.max(
          0,
          operationalStats.total - operationalStats.freshTelemetry,
        );
        operationalStats.issues = Number(canonical.issues || (
          operationalStats.critical
          + operationalStats.lanternFault
          + operationalStats.supplyFault
          + operationalStats.dayBurner
          + operationalStats.nodeFault
          + operationalStats.sensorFault
          + operationalStats.assetFault
        ));
        const offReasons = readOffReasonCounts(canonical.off_reason_counts);
        if (offReasons) Object.assign(operationalStats, offReasons, { offReasonsKnown: true });
        online = operationalStats.on;
        offline = operationalStats.offline;
        issues = operationalStats.issues;
      } else if (!hasScopedDeviceRows && matchingZones.length > 0) {
        operationalStats.total = matchingZones.reduce((sum, zone) => sum + Number(zone.total || 0), 0);
        operationalStats.on = matchingZones.reduce((sum, zone) => sum + Number(zone.on || 0) + Number(zone.dim || 0), 0);
        operationalStats.off = matchingZones.reduce((sum, zone) => sum + Number(zone.off || 0), 0);
        operationalStats.offline = matchingZones.reduce((sum, zone) => sum + Number(zone.offline || 0), 0);
        operationalStats.issues = matchingZones.reduce((sum, zone) => sum
          + Number(zone.power_loss || 0)
          + Number(zone.supply_fault || 0)
          + Number(zone.faulty || 0)
          + Number(zone.day_burner || 0)
          + Number(zone.node_fault || 0)
          + Number(zone.sensor_fault || 0), 0);
        online = operationalStats.on;
        offline = operationalStats.offline;
        issues = operationalStats.issues;
      }

      // Whichever branch above supplied the counts, OFF is the remainder of the
      // partition, so the area row's three figures always add up to its
      // lantern total and silent lanterns are inside OFF rather than beside it.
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
        .sort((a, b) => b.issues - a.issues || b.offline - a.offline || a.name.localeCompare(b.name));

      return {
        key,
        name,
        color: getParliamentColor(key),
        feature,
        bbox,
        nodes,
        groups,
        operationalStats,
        nodeCount: canonical ? Number(canonical.total_lanterns || 0) : (nodes.length || operationalStats.total),
        online,
        off: operationalStats.off,
        offline,
        issues,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [effectiveOverviewZones, geoJsonData, lanterns, parliamentSummaryByKey]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);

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
    [parliaments]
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
    const queue = [...keys];

    // As each area lands, record its coordinates in the position index. This
    // is what makes the FIRST click on an area instant too, not just a return
    // visit: within a few seconds of load every parliament can paint its own
    // network from local storage. Deferred to idle and done one area at a
    // time, because it walks that area's points and then writes a few hundred
    // KB synchronously -- neither belongs on a frame the camera is using.
    const indexPositions = (key) => runWhenIdle(() => {
      if (cancelled) return;
      const payload = queryClient.getQueryData(buildMapDetailOverviewQueryKey(key));
      if (!payload) return;
      // Memoized per payload object in mapData, so this is the same result the
      // prefetch already computed rather than a second unpack.
      const points = normalizeLanternOverview(payload)?.points;
      if (!points?.length) return;
      const entries = [];
      points.forEach((point) => {
        const position = getLanternPosition(point);
        if (!position) return;
        entries.push({
          lon: position[0],
          lat: position[1],
          // Both state tokens, not toOperationalStatus's collapse of them: the
          // index has to be able to repaint each fault's own sprite over the
          // disc colour the display axis gives it, not just a red dot. See the
          // format note in lanternPositionCache.
          ...getLanternPositionIndexAxes(point),
        });
      });
      rememberLanternPositions(key, entries);
    });

    // Yield to the operator. SWEEP_CONCURRENCY leaves connections free, but
    // "free" is not the same as "first": a click landing mid-sweep still
    // queues behind lanes already carrying multi-MB responses, and that wait
    // is exactly the window where the area shows its faults and nothing else.
    // A lane about to start a new request stands down instead while the
    // selection's own fetch is outstanding.
    const SWEEP_YIELD_POLL_MS = 200;
    const waitForSelectionIdle = () => (
      !cancelled && selectionFetchInFlightRef.current > 0
        ? new Promise((resolve) => {
          window.setTimeout(() => resolve(waitForSelectionIdle()), SWEEP_YIELD_POLL_MS);
        })
        : Promise.resolve()
    );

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
  }, [isMapReady, parliamentKeySignature, queryClient, usesHistoricalSnapshot]);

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

  const panelLanterns = useMemo(() => selectedParliamentData?.nodes || lanterns, [lanterns, selectedParliamentData]);
  const selectedGroupLanterns = useMemo(() => {
    if (!selectedGroup) return panelLanterns;
    const selectedGroupData = selectedParliamentData?.groups?.find((group) => (
      group.name === selectedGroup
    ));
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
    const isCurrentSelection = !visualSelectedParliament
      || selectedParliamentData?.key === visualSelectedParliament;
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
    // Only the stuck case: the area on screen is rendering its faults alone
    // while its own scoped snapshot is already in hand.
    if (!isShowingIssueOnlyFallback || !hasDetailOverview || !overview) return undefined;

    const timer = window.setTimeout(() => {
      // The camera-settle path still owns the commit; it will re-arm this
      // effect when it lands, because the fallback flag changes with it.
      if (mapMovingRef.current) return;
      // Normal priority, like every other first reveal. A transition here
      // could be pre-empted by the 1.5s heartbeat exactly as the commit this
      // is recovering from may have been.
      applyOverviewSnapshot(overview);
    }, OVERVIEW_RECONCILE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [applyOverviewSnapshot, hasDetailOverview, isShowingIssueOnlyFallback, overview]);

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
    return new globalThis.Map(confirmedGroups.map((group) => [
      `${normalizeName(group.parlimen)}:${normalizeMatchName(group.name)}`,
      group,
    ]));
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
      const name = zone.zone_name || zone.blackout_group_id || zone.group_id || zone.jalan || 'Unassigned group';
      const parlimen = zone.parlimen || zone.parliament || 'Unknown';
      const confirmedBlackout = confirmedBlackoutByScope.get(
        `${normalizeName(parlimen)}:${normalizeMatchName(name)}`
      );
      const blackout = confirmedBlackout ? 1 : 0;
      const blackoutAffected = Number(confirmedBlackout?.affected || 0);
      return {
        name,
        parlimen,
        jalan: zone.jalan || null,
        center: zone.center || null,
        severity: confirmedBlackout ? 'critical' : (zone.severity || 'watch'),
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
        affected: critical + faulty + supplyFault + dayBurner + nodeFault + sensorFault + assetFault,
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

    const previousCache = mapVisibleLanternCacheRef.current;
    const nextEntries = new globalThis.Map();
    const nextDevices = visibleLanterns.map((device, index) => {
      const identityKeys = getLanternIdentityKeys(device);
      const cacheKey = identityKeys[0] || `map-index:${index}`;
      const indexedHeartbeat = isSelmosDevice(device)
        ? null
        : identityKeys.map((key) => heartbeatByIdentity.get(key)).find(Boolean) || null;
      const heartbeat = selectNewerHeartbeatSnapshot(device, indexedHeartbeat);
      const previousEntry = previousCache.entries.get(cacheKey);
      if (
        previousEntry?.baseDevice === device
        && previousEntry.heartbeat === heartbeat
        && now < previousEntry.recheckAt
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
          Object.entries(heartbeat).filter(([, value]) => value !== null && value !== undefined)
        );
        const mergedDevice = {
          ...device,
          ...telemetry,
          id: device.id ?? telemetry.id,
          lantern_id: device.lantern_id ?? telemetry.lantern_id,
          node_id: device.node_id ?? telemetry.node_id,
          eui64: device.eui64 ?? telemetry.eui64,
          lat: device.lat ?? device.latitude ?? telemetry.lat ?? telemetry.latitude,
          lng: device.lng ?? device.lon ?? device.longitude ?? telemetry.lng ?? telemetry.lon ?? telemetry.longitude,
          lon: device.lon ?? device.lng ?? device.longitude ?? telemetry.lon ?? telemetry.lng ?? telemetry.longitude,
          controller_status: telemetry.controller_status
            || (telemetry.online === true || String(telemetry.availability_status || '').toUpperCase() === 'ONLINE'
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
        const mapStale = isLanternHeartbeatStale(mergedDevice) || !isRecordFreshForDisplay(mergedDevice);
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
          __mapLastKnownState: mergedStateIsConnectivityOnly
            && !isConnectivityOnlyState(baseLastKnownState.state)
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
      // cache above: 09:00 changes a retained lit state on its own.
      const futureStateDeadlines = [
        ...(Number.isFinite(heartbeatTime)
          ? [
            heartbeatTime + STALE_HEARTBEAT_SECONDS * 1000,
            heartbeatTime + MAP_LAST_STATUS_RETENTION_MS,
          ]
          : []),
        nextMorningResetMs(now),
      ].filter((deadline) => Number.isFinite(deadline) && deadline > now);
      const recheckAt = futureStateDeadlines.length
        ? Math.min(...futureStateDeadlines) + 50
        : Number.POSITIVE_INFINITY;
      const mapDevice = (
        previousEntry?.baseDevice === device
        && previousEntry.visualSignature === visualSignature
      ) ? previousEntry.mapDevice : nextDevice;
      nextEntries.set(cacheKey, {
        baseDevice: device,
        heartbeat,
        mapDevice,
        recheckAt,
        visualSignature,
      });
      return mapDevice;
    });

    const devicesUnchanged = nextDevices.length === previousCache.devices.length
      && nextDevices.every((device, index) => device === previousCache.devices[index]);
    const stableDevices = devicesUnchanged ? previousCache.devices : nextDevices;
    mapVisibleLanternCacheRef.current = { entries: nextEntries, devices: stableDevices };
    return stableDevices;
  }, [mapHeartbeats, visibleLanterns]);

  // Classifying a lantern is not free and the whole visible set is classified
  // on every heartbeat commit, so both projections are produced in a single
  // pass and cached per device. `raw` is the backend state; `visible` applies
  // the non-admin presentation override.
  const mapLanternStates = useMemo(() => {
    const visible = new WeakMap();
    const raw = new WeakMap();
    const issue = new WeakMap();
    mapVisibleLanterns.forEach((device) => {
      const rawState = getLanternStateInfo(device).state;
      raw.set(device, rawState);
      visible.set(device, toVisibleMapLanternState(rawState));
      issue.set(device, getLanternIssueState(device));
    });
    return { visible, raw, issue };
  }, [mapVisibleLanterns]);

  const getVisibleMapLanternState = useCallback(
    (device) => (
      mapLanternStates.visible.get(device)
      || toVisibleMapLanternState(getLanternStateInfo(device).state)
    ),
    [mapLanternStates]
  );

  const getMapLanternIssueState = useCallback(
    (device) => mapLanternStates.issue.get(device) || getLanternIssueState(device),
    [mapLanternStates]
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
  const getPositionIndexAxes = useCallback((device) => {
    const state = getVisibleMapLanternState(device);
    const issueState = getMapLanternIssueState(device);
    return { state, issueState: isFaultIssueState(issueState) ? issueState : state };
  }, [getMapLanternIssueState, getVisibleMapLanternState]);

  // The single rule for "does this lantern belong to the active filter".
  // The map layers and the right panel's lantern list both run it, so a filter
  // pressed in the left sidebar narrows the map and the list to exactly the
  // same set — they can never disagree about what is being shown.
  //
  // Filters run on the same presented state the map paints, so a stale
  // lantern is matched by the OFF filter like any other unlit one. There is no
  // Offline filter to route it to any more, and routing it anywhere else would
  // have made every silent lantern unreachable from the sidebar.
  const matchesSelectedMapStatuses = useCallback((device) => {
    if (!selectedMapStatuses.length) return true;
    const state = selectedMapStatuses.some(isFaultIssueState)
      ? getMapLanternIssueState(device)
      : getVisibleMapLanternState(device);
    // The sidebar offers one Site issue tile for the four infrastructure
    // states, so match on the bucket rather than the raw state.
    return selectedMapStatuses.includes(toLiveMapStatusBucket(state));
  }, [getMapLanternIssueState, getVisibleMapLanternState, selectedMapStatuses]);

  const matchesSelectedFreshness = useCallback((device) => {
    if (!selectedFreshness) return true;
    // MISSING (never reported) belongs with STALE here: the question the
    // filter answers is "is this reading current?", and both answer no.
    const isFresh = getLanternFreshness(device) === 'FRESH';
    return selectedFreshness === 'FRESH' ? isFresh : !isFresh;
  }, [selectedFreshness]);

  // Exactly the test the Under-voltage row counts with (see the stats loops:
  // `getStreetlightRuleWarning(lantern)?.ruleId === 'R10'`). One predicate, so
  // the number on the row and the lanterns the map leaves standing can never
  // be two different populations.
  const matchesSelectedWarning = useCallback((device) => {
    if (!selectedWarning) return true;
    return getStreetlightRuleWarning(device)?.ruleId === selectedWarning;
  }, [selectedWarning]);

  // The same getLanternOffReason the group counts use, for the same reason as
  // the warning filter above: the row's number and the map are one set.
  const activeOffReason = selectedMapStatuses.length === 1 && selectedMapStatuses[0] === 'OFF'
    ? selectedOffReason
    : null;
  const matchesSelectedOffReason = useCallback((device) => (
    !activeOffReason || getLanternOffReason(device) === activeOffReason
  ), [activeOffReason]);

  // The three axes compose: ON + Fresh + Under-voltage shows lanterns that are
  // all three.
  const hasMapFilters = Boolean(selectedMapStatuses.length)
    || Boolean(selectedFreshness)
    || Boolean(selectedWarning);
  const matchesSelectedMapFilters = useCallback((device) => (
    matchesSelectedMapStatuses(device)
    && matchesSelectedFreshness(device)
    && matchesSelectedWarning(device)
    && matchesSelectedOffReason(device)
  ), [matchesSelectedFreshness, matchesSelectedMapStatuses, matchesSelectedOffReason, matchesSelectedWarning]);

  const getRawMapLanternState = useCallback(
    (device) => mapLanternStates.raw.get(device) || getLanternStateInfo(device).state,
    [mapLanternStates]
  );

  useEffect(() => {
    if (!selectedNode) return;
    const refreshedNode = mapVisibleLanterns.find((lantern) => isSameLantern(lantern, selectedNode));
    if (!refreshedNode || refreshedNode === selectedNode) return;
    if (getLanternLiveStatusSignature(refreshedNode) === getLanternLiveStatusSignature(selectedNode)) return;
    setSelectedNode((current) => (
      current && isSameLantern(current, refreshedNode) ? refreshedNode : current
    ));
  }, [mapVisibleLanterns, selectedNode]);

  const isFullMapLanternDetailScope = Boolean(
    isFullMapLanternZoom
    && (!selectedParliamentData || focusedIssueArea)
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
    return { key: getHexBin(lng, lat, radius).key, radius };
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
  }, [getMapLanternIssueState, mapVisibleLanterns, usesHistoricalSnapshot, visualSelectedParliament]);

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
  const lanternHexScope = useMemo(() => {
    if (focusedIssueAreaBin) {
      return { keys: new Set([focusedIssueAreaBin.key]), radius: focusedIssueAreaBin.radius };
    }
    if (visualSelectedParliament) return null;
    if (fullMapLanternDisplayMode !== 'issues') return null;
    return { keys: issueColumnHexKeys, radius: CITY_ISSUE_HEX_RADIUS_M };
  }, [
    focusedIssueAreaBin,
    fullMapLanternDisplayMode,
    issueColumnHexKeys,
    visualSelectedParliament,
  ]);

  const displayedMapLanterns = useMemo(() => {
    const baseLanterns = mapVisibleLanterns;
    const statusScopeLanterns = baseLanterns;
    const stateScopedLanterns = (
      isFullMapLanternDetailScope
        && fullMapLanternDisplayMode === 'issues'
        && !selectedMapStatuses.length
        ? statusScopeLanterns.filter((device) => (
          isFaultIssueState(getMapLanternIssueState(device))
        ))
        : statusScopeLanterns
    );
    // Offline lanterns stay in this set on purpose. They are hidden from the
    // overview *glow* (see LanternLayers), not from the map: at pole zoom their
    // 3D models still have to stand there, since lantern3dPartsGeoJson is built
    // from exactly these rows.
    const statusFilteredLanterns = !hasMapFilters
      ? stateScopedLanterns
      : stateScopedLanterns.filter(matchesSelectedMapFilters);
    if (!lanternHexScope) return statusFilteredLanterns;
    return statusFilteredLanterns.filter((device) => {
      const position = getLanternPosition(device);
      if (!position) return false;
      return lanternHexScope.keys.has(
        getHexBin(position[0], position[1], lanternHexScope.radius).key
      );
    });
  }, [
    lanternHexScope,
    fullMapLanternDisplayMode,
    getMapLanternIssueState,
    isFullMapLanternDetailScope,
    hasMapFilters,
    mapVisibleLanterns,
    matchesSelectedMapFilters,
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

    if (selectedAffectedRoad) displayedMapLanterns.forEach((device, index) => {
      if (!selectedAffectedRoad || !isDeviceInGroup(device, selectedAffectedRoad)) return;
      const state = getVisibleMapLanternState(device);
      if (matchesAffectedStatus(device, state, selectedAffectedStatus)) {
        affected.add(getLanternPointFeatureId(device, index));
      }
    });

    return { selected, affected };
  }, [
    displayedMapLanterns,
    displayedMapLanternIndex,
    getVisibleMapLanternState,
    selectedAffectedRoad,
    selectedAffectedStatus,
    selectedGroup,
    selectedGroupLanterns,
    selectedNode,
  ]);

  // Build detailed geometry only at its visible zoom level. Camera gestures
  // commit threshold changes after settling so wheel input never triggers a
  // large geometry build in the middle of an animation frame.
  const shouldBuildDetailedLanterns = isLive3dLanternZoom
    && (mapType === '3d' || mapType === 'sat');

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
  }, [
    detailedViewportBounds,
    detailedLanternSpatialIndex,
    shouldBuildDetailedLanterns,
  ]);

  const detailedMapLanterns = useMemo(
    () => detailedLanternEntries.map(({ device }) => device),
    [detailedLanternEntries]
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
      const assetBearing = Number(device.visual_bearing ?? device.lantern_bearing ?? device.bearing);
      if (storedBearing !== undefined) nextOverrides[index] = storedBearing;
      else if (Number.isFinite(assetBearing)) nextOverrides[index] = normalizeBearing(assetBearing);
    });
    return nextOverrides;
  }, [detailedMapLanterns, manualLanternBearings, shouldBuildDetailedLanterns]);

  const lanternStructures = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return [];
    return buildLanternStructures(
      detailedMapLanterns,
      roadSegments,
      combinedLanternBearingOverrides
    ).map((structure) => ({
      ...structure,
      primaryIndex: detailedLanternEntries[structure.primaryIndex]?.displayIndex
        ?? structure.primaryIndex,
      devices: structure.devices.map((entry) => ({
        ...entry,
        index: detailedLanternEntries[entry.index]?.displayIndex ?? entry.index,
      })),
    }));
  }, [
    combinedLanternBearingOverrides,
    detailedLanternEntries,
    detailedMapLanterns,
    roadSegments,
    shouldBuildDetailedLanterns,
  ]);

  /*
   * Where a lantern's mark sits on the ground.
   *
   * A pole carrying two or more arms gives every lantern on it the same
   * coordinate -- the pole's -- so their marks landed exactly on top of one
   * another: one shadow for two lanterns, and, because `lantern-core` is the
   * hit-test target (LANTERN_INTERACTION_LAYER_IDS), one click target. The
   * lantern underneath could not be reached at all. 28 poles in the city
   * carry 75 lanterns between them this way.
   *
   * The 3D model has always drawn those arms apart. Only the ground did not,
   * so each lantern's mark now moves out under its own head, at the reach and
   * bearing the arm is already drawn with. Nothing is invented: the two marks
   * are exactly as far apart as the two heads above them, which is why they
   * separate as the camera comes down to pole height and merge again on the
   * way out -- at parliament zoom a whole pole is a couple of pixels, and two
   * marks there would be a lie about what can be told apart.
   *
   * Single-arm poles keep their coordinate. Their mark is the pole, which is
   * where it belongs.
   */
  const lanternGroundMarks = useMemo(() => {
    const sharedMarks = new WeakSet();
    const positions = buildLanternGroundPositions(
      lanternStructures,
      LANTERN_ARM_HEAD_REACH_M,
      sharedMarks,
    );
    return { positions, sharedMarks };
  }, [lanternStructures]);

  const getGroundLanternPosition = useCallback((device) => (
    (device && typeof device === 'object' ? lanternGroundMarks.positions.get(device) : null)
    || getLanternPosition(device)
  ), [lanternGroundMarks]);

  /*
   * A mark that shares its spot with another record. The disc layers draw
   * these at a ground-locked size, so several lanterns on one pole stay
   * separable instead of merging into one blob -- see the notes in
   * lanternMarkRadius for why the normal curves cannot.
   *
   * Coincident coordinates, computed at EVERY zoom the points are drawn at,
   * because the radius ramp that makes this transition smooth has to run
   * below the zoom the marks separate at -- and it cannot run at all while
   * the flag itself is still appearing. The structure-derived set is unioned
   * in rather than dropped: it also catches poles the grouper clustered from
   * coordinates that are only near each other, and those keep the behaviour
   * they already had.
   */
  const coincidentLanternMarks = useMemo(
    () => findCoincidentLanterns(displayedMapLanterns, getLanternPosition),
    [displayedMapLanterns]
  );

  const isSharedPoleMark = useCallback((device) => (
    Boolean(device)
    && typeof device === 'object'
    && (coincidentLanternMarks.has(device) || lanternGroundMarks.sharedMarks.has(device))
  ), [coincidentLanternMarks, lanternGroundMarks]);

  const selectedParliamentGroups = useMemo(() => {
    if (!selectedParliamentData) return [];
    const query = searchQuery.toLowerCase().trim();
    const groups = selectedParliamentData.groups || [];
    if (!query) return groups;
    return groups.filter((group) => (
      group.name.toLowerCase().includes(query)
      || group.devices.some((device) => String(getLanternDisplayId(device)).toLowerCase().includes(query))
    ));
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
      if (!groupName.toLowerCase().includes(query) && !lanternId.toLowerCase().includes(query)) return;

      const parliamentName = device.parlimen || device.parliament || getNodeZone(device);
      const key = `${normalizeName(parliamentName)}:${groupName}`;
      const existing = groupMap.get(key) || {
        name: groupName,
        parliamentName,
        devices: [],
        issues: 0,
      };
      existing.devices.push(device);
      if (isFaultIssueState(getLanternStateInfo(device).state)) existing.issues += 1;
      groupMap.set(key, existing);
    });

    const groups = [...groupMap.values()]
      .sort((a, b) => b.issues - a.issues || b.devices.length - a.devices.length || a.name.localeCompare(b.name))
      .slice(0, 5);

    const lanternMatches = lanterns
      .filter((device) => {
        const lanternId = String(getLanternDisplayId(device)).toLowerCase();
        const groupName = String(getGroupName(device)).toLowerCase();
        return lanternId.includes(query) || groupName.includes(query);
      })
      .sort((a, b) => {
        const stateA = getLanternStateInfo(a).state;
        const stateB = getLanternStateInfo(b).state;
        const issueA = isFaultIssueState(stateA) ? 1 : 0;
        const issueB = isFaultIssueState(stateB) ? 1 : 0;
        return issueB - issueA || String(getLanternDisplayId(a)).localeCompare(String(getLanternDisplayId(b)));
      })
      .slice(0, 5);

    return { areas, groups, lanterns: lanternMatches };
  }, [lanterns, parliaments, searchQuery]);

  const rawStats = useMemo(() => {
    const total = selectedGroupLanterns.length;
    const canonical = overviewSummary?.status_counts;

    if (!selectedParliamentData && !selectedGroup && parliaments.length > 0) {
      const agg = parliaments.reduce((acc, p) => {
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
        return acc;
      }, {
        total: 0, on: 0, off: 0, issues: 0, offline: 0,
        critical: 0, lanternFault: 0, supplyFault: 0, underVoltage: 0, dayBurner: 0,
        nodeFault: 0, sensorFault: 0, assetFault: 0, blackoutLanterns: 0,
        pendingConfirmation: 0, unclassified: 0, freshTelemetry: 0,
        offScheduled: 0, offManualOverride: 0,
      });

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
      return {
        total: cityTotal,
        on: Number(canonical.on || 0) + Number(canonical.dim || 0),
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
        issues: Number(canonical.critical || 0)
          + Number(canonical.lantern_fault || 0)
          + Number(canonical.supply_fault || 0)
          + Number(canonical.day_burner || 0)
          + Number(canonical.node_fault || 0)
          + Number(canonical.sensor_fault || 0)
          + Number(canonical.asset_fault || 0),
      };
    }
    const blackout = liveGroupSnapshots
      .filter((group) => {
        if (selectedParliamentData && normalizeName(group.parlimen || '') !== normalizeName(selectedParliamentData.name)) return false;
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
      // The rows carry off_reason only from an API that also sends the
      // counts, and the unpacker drops the nulls, so the rows cannot say.
      offReasonsKnown: Boolean(readOffReasonCounts(overviewSummary?.off_reason_counts)),
    };
    selectedGroupLanterns.forEach((lantern) => {
      const state = getLanternStateInfo(lantern).state;
      if (toOperationalStatus(state) === 'OFF') {
        const offReason = getLanternOffReason(lantern);
        if (offReason === OFF_REASON_SCHEDULED) counts.offScheduled += 1;
        else if (offReason === OFF_REASON_MANUAL_OVERRIDE) counts.offManualOverride += 1;
      }
      if (['ON', 'DIM'].includes(state)) counts.on += 1;
      else if (state === 'OFF') counts.off += 1;
      else if (state === 'CRITICAL') counts.critical += 1;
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
      if (isFaultIssueState(state)) counts.issues += 1;
      if (isRecordFreshForDisplay(lantern)) counts.freshTelemetry += 1;
    });
    counts.noRecentHeartbeat = total - counts.freshTelemetry;
    return counts;
  }, [liveGroupSnapshots, overviewSummary, parliaments, selectedGroup, selectedGroupLanterns, selectedParliamentData]);

  // Every branch above reports `off` from a different source (a parliament
  // rollup, the city status_counts, or a pass over the scoped device rows).
  // Project daytime ON/DIM away first, then derive OFF so the displayed
  // operating buckets still partition the registered total.
  const stats = useMemo(
    () => {
      // Daytime is a separate operating question. Any ON/DIM left in a stale
      // or cached night snapshot is not a current ON at 09:00-17:59; the only
      // daytime exception is a DAY_BURNER count.
      const projected = isWithinDayBurnerWindow()
        ? { ...rawStats, on: 0 }
        : rawStats;
      const off = countOperationalOff(projected);
      return {
        ...projected,
        off,
        // Split after the projection, because the lanterns it just moved into
        // OFF need a reason too. Null leaves the OFF rows showing a dash.
        offBreakdown: projected.offReasonsKnown
          ? splitOperationalOff({ ...projected, off })
          : null,
      };
    },
    [rawStats]
  );

  const fitToAllLanterns = useCallback((duration = 1200) => {
    cancelPendingLanternNavigation();
    if (mapRef.current) {
      zoomModeRef.current = false;
      startTransition(() => setIsFullMapLanternZoom(false));
      if (isHistoricalMode) {
        startTransition(() => setHistoricalViewport(KL_DEFAULT_BOUNDS));
      }
      // Fit the city's actual coverage rather than jumping to a fixed zoom.
      // A fixed level cannot be "as close as practical" at every layout: with
      // one panel closed there is a third more map to use, and KL sat smaller
      // than it needed to. fitBounds against the live padding gets the whole
      // coverage on screen at the tightest zoom that still holds it.
      mapRef.current.fitBounds(
        [
          [KL_DEFAULT_BOUNDS.west, KL_DEFAULT_BOUNDS.south],
          [KL_DEFAULT_BOUNDS.east, KL_DEFAULT_BOUNDS.north],
        ],
        {
          padding: cameraPaddingRef.current,
          duration,
          ...getLevelOrientation(MAP_LEVEL.CITY),
          easing: smoothCameraEasing,
          essential: true,
        }
      );
    }
  }, [cancelPendingLanternNavigation, isHistoricalMode]);

  /*
   * The live map's own default camera.
   *
   * FULL_MAP_CAMERA_OPTIONS is what first load jumps to and what
   * resetSelection returns to, so Historical and Incidents entering through
   * here open at exactly the framing an operator already knows from Live --
   * rather than the wider KL_DEFAULT_BOUNDS fit they used to borrow.
   *
   * Padding is deliberately not passed: the padding effect keeps
   * transform.padding in step with the open panels, and Mapbox only falls back
   * to it when a call omits its own. Passing one here would frame differently
   * from the initial jumpTo, which passes none.
   */
  const resetToDefaultCamera = useCallback((duration = RESET_CAMERA_DURATION_MS) => {
    cancelPendingLanternNavigation();
    const map = mapRef.current;
    if (!map?.easeTo) return;
    zoomModeRef.current = false;
    startTransition(() => setIsFullMapLanternZoom(false));
    map.easeTo({
      ...FULL_MAP_CAMERA_OPTIONS,
      duration,
      easing: smoothCameraEasing,
      essential: true,
    });
  }, [cancelPendingLanternNavigation]);



  const focusDevices = useCallback((devices, duration = 900) => {
    cancelPendingLanternNavigation();
    const bounds = getDeviceBounds(devices);
    if (!mapRef.current || !bounds) return;
    zoomModeRef.current = false;
    mapRef.current.fitBounds(bounds, {
      padding: cameraPaddingRef.current,
      duration,
      maxZoom: 18,
      pitch: 54,
      bearing: -18,
      easing: smoothCameraEasing,
      essential: true,
    });
    startTransition(() => setIsFullMapLanternZoom(false));
  }, [cancelPendingLanternNavigation]);

  // Parliament is the one level that defaults to 2D. A parliament is a
  // boundary being read as a shape -- which parts of the city it covers, where
  // its faults cluster -- and a pitched camera foreshortens the far half of
  // that polygon so its two ends cannot be compared. Deeper levels are working
  // views of physical hardware and keep their tilt (see getLevelOrientation).
  const fitParliamentBounds = useCallback((
    parliament,
    duration = PARLIAMENT_CAMERA_DURATION_MS,
    padding = null
  ) => {
    cancelPendingLanternNavigation();
    if (!mapRef.current || !parliament?.bbox) return;
    mapRef.current.fitBounds(parliament.bbox, {
      padding: padding || cameraPaddingRef.current,
      duration,
      ...getLevelOrientation(MAP_LEVEL.PARLIAMENT),
      easing: smoothCameraEasing,
      essential: true,
    });
  }, [cancelPendingLanternNavigation]);

  const fitToSelectedParliament = useCallback((duration = 950) => {
    // No override: frame against the panels that are actually open.
    fitParliamentBounds(selectedParliamentData, duration);
  }, [fitParliamentBounds, selectedParliamentData]);

  const flyToPoint = useCallback((lng, lat, duration = 900) => {
    cancelPendingLanternNavigation();
    mapRef.current?.flyTo({ center: [Number(lng), Number(lat)], zoom: 17, duration, pitch: 54, bearing: -18, essential: true });
  }, [cancelPendingLanternNavigation]);

  const navigationLanternIndex = useMemo(() => {
    const devices = lanterns.length ? lanterns : (overview?.points || []);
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
      const currentGroupMembers = navigationLanternIndex.byGroup.get(
        normalizeMatchName(mapFocus.groupId)
      ) || [];
      const currentGroupFaults = currentGroupMembers.filter((candidate) =>
        isFaultIssueState(getLanternStateInfo(candidate).state)
      );
      const liveGroupTargets = currentGroupFaults.length
        ? currentGroupFaults
        : currentGroupMembers;
      const groupLanterns = [...requestedLanterns, ...liveGroupTargets].filter(
        (candidate, index, collection) =>
          collection.findIndex((other) => isSameLantern(candidate, other)) === index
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
    const lantern = getLanternIdentityKeys(focusIdentity)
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
      mapFocus?.nodeId
    );
    if (hasLanternIdentity && !overview) return;

    if (isBlackoutGroupFocus) {
      const groupLanterns = resolvedMapFocus.lanterns || [];
      if (!groupLanterns.length) return;

      const requestedParliament = normalizeName(
        resolvedMapFocus.parliament ||
        groupLanterns[0]?.parlimen ||
        groupLanterns[0]?.parliament ||
        ''
      );
      const matchingParliament = parliaments.find(
        (parliament) => parliament.key === requestedParliament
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
  }, [clearMapFocus, focusDevices, isMapReady, mapFocus, overview, parliaments, resolvedMapFocus]);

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
      isSharedPoleMark,
    });
  }, [
    displayedMapLanterns,
    getGroundLanternPosition,
    getMapLanternIssueState,
    getVisibleMapLanternState,
    isResetSourceHold,
    isSharedPoleMark,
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
      !isHistoricalMode
      && !showLiveIssueColumns
      && !showFullMapIssueBars
      && lanternsGeoJson.features.length
    ) {
      return emptyFeatureCollection;
    }
    if (!isHistoricalMode) {
      // Reads the cached classification instead of re-deriving it for every
      // one of the ~38k city-wide lanterns on each commit.
      const liveIssueLanterns = mapVisibleLanterns.filter((device) => (
        isFaultIssueState(getMapLanternIssueState(device))
      ));
      return buildLanternPointsGeoJson({
        devices: liveIssueLanterns,
        getLanternPosition,
        getLanternState: getRawMapLanternState,
        getLanternIssueState: getMapLanternIssueState,
      });
    }
    if (!selectedMapStatuses.length) return lanternsGeoJson;
    return buildLanternPointsGeoJson({
      devices: mapVisibleLanterns,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
    });
  }, [getMapLanternIssueState, getRawMapLanternState, getVisibleMapLanternState, isHistoricalMode, isResetSourceHold, lanternsGeoJson, mapVisibleLanterns, selectedMapStatuses.length, showFullMapIssueBars, showLiveIssueColumns]);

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
    if (
      !parliamentKey
      || isHistoricalMode
      || !hasDetailOverview
      || !displayedMapLanterns.length
    ) return;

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
    parliamentSummaryByKey.get(normalizeName(visualSelectedParliament || ''))?.total_lanterns
    || selectedParliamentData?.nodeCount
    || 0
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
    issueAreaLanternsGeoJson.features.length
  );
  const hasScopedNetworkCoverage = selectedParliamentExpectedTotal <= 0
    || drawnScopedLanternCount >= selectedParliamentExpectedTotal * 0.9;
  const isScopedNetworkDrawn = hasDetailOverview
    && !isShowingIssueOnlyFallback
    && hasScopedNetworkCoverage;
  const provisionalParliament = (shouldLoadDetailPoints && !isScopedNetworkDrawn && !isHistoricalMode)
    ? (visualSelectedParliament || selectedParliament)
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
    const features = collection.features.filter((feature) => {
      const coordinates = feature?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return false;
      const longitude = Number(coordinates[0]);
      const latitude = Number(coordinates[1]);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
      return lanternHexScope.keys.has(
        getHexBin(longitude, latitude, lanternHexScope.radius).key
      );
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
    const segments = roadsGeoJson
      ? buildRoadSegments(roadsGeoJson, getDeviceBounds(devices))
      : [];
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
  const isParliamentNetworkUnderRendered = Boolean(
    selectedParliamentExpectedTotal > 0
    && renderedLanternCount < selectedParliamentExpectedTotal * 0.9
  );

  const isParliamentNetworkPartial = Boolean(
    visualSelectedParliament
    && !usesHistoricalSnapshot
    && !isIncidentMode
    && (!hasDetailOverview || isShowingIssueOnlyFallback || isParliamentNetworkUnderRendered)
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
    if (expected > 0 && rendered < expected * 0.9) {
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
  }, [parliamentNetworkPartialReason, renderedLanternCount, selectedParliamentExpectedTotal]);

  const hasLanternSelection = Boolean(
    lanternSelectionFeatureIds.selected.size || lanternSelectionFeatureIds.affected.size
  );

  // Indexing every rendered point is only worth it while something is actually
  // highlighted; with no selection the rings are empty anyway.
  const liveLanternFeatureById = useMemo(() => (
    hasLanternSelection
      ? new globalThis.Map(liveLanternsGeoJson.features.map((feature) => [feature.id, feature]))
      : null
  ), [hasLanternSelection, liveLanternsGeoJson]);

  const lanternSelectionGeoJson = useMemo(() => {
    const getFeatures = (featureIds) => (liveLanternFeatureById
      ? Array.from(featureIds, (featureId) => liveLanternFeatureById.get(featureId)).filter(Boolean)
      : []);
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
  }, [isMapReady, lanternSelectionGeoJson, usesHistoricalSnapshot]);

  const activeIssueFilterMeta = useMemo(
    () => ISSUE_AREA_TYPE_FILTERS.find(({ key }) => key === activeIssueFilter) || ISSUE_AREA_TYPE_FILTERS[0],
    [activeIssueFilter]
  );

  const registeredLiveLanternTotal = Number(overviewSummary.total_lanterns || 0);
  const liveIssueAreaBaselineBins = useMemo(() => {
    const packedBins = unpackIssueAreaBaselineBins(overview?.density);
    if (packedBins) return packedBins;
    if (
      !registeredLiveLanternTotal
      || lanterns.length < registeredLiveLanternTotal * 0.9
    ) return null;
    return buildIssueAreaBaselineBins(lanterns, getLanternPosition, 45);
  }, [
    lanterns,
    overview?.density,
    registeredLiveLanternTotal,
  ]);

  const issueAreaGeoJson = useMemo(() => {
    if (!showLiveIssueColumns || !liveIssueAreaBaselineBins) {
      return emptyFeatureCollection;
    }
    const selectedColumnState = activeIssueFilterMeta.state;
    const allowedColumnStates = selectedColumnState
      ? (LIVE_HEX_COLUMN_STATES.includes(selectedColumnState) ? [selectedColumnState] : [])
      : LIVE_HEX_COLUMN_STATES;
    if (!allowedColumnStates.length) return emptyFeatureCollection;
    return buildIssueAreaGeoJson(
      issueAreaLanternsGeoJson,
      45,
      allowedColumnStates,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter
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
    [focusedIssueArea]
  );

  const shouldRenderDetailedLanterns = shouldBuildDetailedLanterns;

  const structurePartsCacheRef = useRef(new WeakMap());

  const builtLantern3dPartsGeoJson = useMemo(() => {
    if (
      !shouldRenderDetailedLanterns
      || (!lanternStructures.length && !provisionalLanternPoles.structures.length)
    ) {
      return emptyFeatureCollection;
    }
    const cache = structurePartsCacheRef.current;
    const features = lanternStructures.flatMap((structure) => {
      const primaryLantern = displayedMapLanterns[structure.primaryIndex];
      const primaryState = getVisibleMapLanternState(primaryLantern);
      const primaryStale = primaryLantern?.__mapStale === true;
      // Staleness is part of the rendered appearance (LANTERN_3D_HEAD_COLOR and
      // LANTERN_3D_GLASS_COLOR pick a muted variant for it), so it has to be in
      // the cache key too -- otherwise a lantern going quiet keeps its fresh
      // colours until its *state* happens to change, which for a silent lantern
      // is precisely never.
      const armStatesKey = structure.devices
        .map(({ device }) => `${getVisibleMapLanternState(device)}:${device?.__mapStale === true ? 1 : 0}`)
        .join('|');
      const cached = cache.get(structure);
      if (
        cached
        && cached.primaryState === primaryState
        && cached.primaryStale === primaryStale
        && cached.armStatesKey === armStatesKey
      ) {
        return cached.parts;
      }

      const parts = buildLanternStructureParts(
        structure,
        {
          array_index: structure.primaryIndex,
          state: primaryState,
          status: toOperationalStatus(primaryState),
          stale: primaryStale,
          pole_id: structure.poleId,
          structure_type: structure.type,
        },
        ({ device, index }) => {
          const armState = getVisibleMapLanternState(device);
          return {
            array_index: index,
            state: armState,
            status: toOperationalStatus(armState),
            // The lamp-head and lamp-glass parts are built from these arm
            // properties, and both colour expressions read `stale`.
            stale: device?.__mapStale === true,
            pole_id: structure.poleId,
            arm_slot: getArmSlot(device),
            structure_type: structure.type,
          };
        }
      );
      cache.set(structure, { primaryState, primaryStale, armStatesKey, parts });
      return parts;
    });

    // Placeholder poles (see provisionalLanternPoles), faded like their discs.
    // array_index -1 resolves to no record, so nothing can open one as a lantern.
    provisionalLanternPoles.structures.forEach((structure) => {
      const primary = provisionalLanternPoles.devices[structure.primaryIndex];
      features.push(...buildLanternStructureParts(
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
        })
      ));
    });

    return {
      type: 'FeatureCollection',
      features,
    };
  }, [
    displayedMapLanterns,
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
    : (isResetSourceHold
      ? retainedLantern3dPartsGeoJsonRef.current
      : emptyFeatureCollection);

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
    [historicalViewport]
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
      !snapshot
      || Number(snapshot.hour) !== Number(historicalHour)
      || snapshot.date !== historicalDate
    ) return index;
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
    // On hourly steps the whole hour IS the position; nothing to narrow.
    if (!features.length || historicalStepMinutes >= HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES) {
      return features;
    }
    const cursorEnd = getHistoricalCursorWindowEnd(
      historicalDate,
      historicalHour,
      historicalMinute,
      historicalStepMinutes
    );
    if (cursorEnd === null) return features;
    return features.filter((feature) => (
      isStandingAtHistoricalCursor(feature.properties, cursorEnd)
    ));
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
      historicalMapQuery.data?.hour !== undefined
      && Number(historicalMapQuery.data.hour) !== Number(historicalHour)
    ) {
      return { groups: EMPTY_ARRAY, totalIssues: 0, bounds: null };
    }
    return buildHistoricalGroupHierarchy(historicalCursorFeatures, {
      parliamentName: selectedParliamentData.name,
      faultType: selectedHistoricalFaultType,
    });
  }, [
    historicalHour,
    historicalCursorFeatures,
    historicalMapQuery.data,
    isHistoricalMode,
    selectedHistoricalFaultType,
    selectedParliamentData,
  ]);

  const historicalLanternRecords = useMemo(() => {
    if (!isHistoricalMode || !historicalLanternsVisible) return [];
    if (
      historicalMapQuery.data?.hour !== undefined
      && Number(historicalMapQuery.data.hour) !== Number(historicalHour)
    ) return [];

    const lanternFeatures = historicalCursorFeatures;
    if (!lanternFeatures.length) return [];

    const isTypeFiltered = Boolean(
      selectedHistoricalFaultType && selectedHistoricalFaultType !== 'ALL_FAULTS'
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
      if (selectedHistoricalGroup && historicalFeatureGroupId(props) !== selectedHistoricalGroup) return;

      const center = feature.geometry?.coordinates;
      const lon = Number(Array.isArray(center) ? center[0] : props.lon);
      const lat = Number(Array.isArray(center) ? center[1] : props.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;

      // Off-screen lanterns get no pole geometry. Skipped while a group is
      // selected: that geometry is committed before the camera flies to it
      // (paint-then-fly), so the group is legitimately still off-screen.
      if (!selectedHistoricalGroup
        && !isWithinHistoricalGeometryBounds(geometryBounds, lon, lat)) return;

      const status = String(props.status || props.final_status || '').toUpperCase();
      const state = historicalFeatureState(props);
      const isFaultState = isHistoricalFaultState(state);

      // The historical review is a fault investigation surface: only lanterns
      // that actually had an issue during the hour are placed on the map. This
      // also keeps the pole geometry to the handful of records that matter
      // instead of every lantern the snapshot returned.
      if (!isFaultState) return;
      if (isTypeFiltered && state !== selectedHistoricalFaultType) return;

      const identity = String(
        props.id || props.lantern_id || props.node_id || props.eui64 || ''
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
        label: props.fault_label
          || props.label
          || HISTORICAL_ISSUE_LABELS[state]
          || HISTORICAL_ISSUE_LABELS[status]
          || status,
        color: props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316',
        // A fault the lantern was latched into while reporting nothing inside
        // the reviewed hour. It stays on the map -- going quiet does not
        // clear a fault -- and is drawn in a muted version of its own fault
        // colour so a carried-over fault is distinguishable from one the hour
        // actually observed.
        telemetry_fresh: props.telemetry_fresh !== false,
        display_color: props.telemetry_fresh === false
          ? historicalRetainedColor(props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316')
          : (props.color || HISTORICAL_ISSUE_COLORS[state] || '#f97316'),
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
        historicalHour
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
      faultLabel: selectedHistoricalLantern.fault_label
        || selectedHistoricalLantern.label
        || null,
      // A fault the lantern was still latched into while sending nothing in
      // the reviewed window. It is kept on the map -- silence does not clear
      // a fault -- so the card has to say which of the two it is looking at.
      telemetryLabel: selectedHistoricalLantern.telemetry_fresh === false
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
  }, [historicalRecordByIdentity]);

  const openHistoricalLanternDetails = useCallback((record) => {
    if (!record) return;
    setSelectedHistoricalLantern({
      ...record,
      // The generic drawer helpers resolve "last seen" from these keys.
      last_heartbeat_at: record.last_heartbeat_at || record.sampled_at || null,
    });
    setIsLanternDetailExpanded(true);
  }, []);

  // Road-facing bearings, exactly as the live 3D lanterns are oriented.
  const historicalRoadSegments = useMemo(() => {
    if (!historicalLanternRecords.length || !roadsGeoJson) return [];
    return buildRoadSegments(roadsGeoJson, getDeviceBounds(historicalLanternRecords));
  }, [historicalLanternRecords, roadsGeoJson]);

  const historicalIssueLantern3dGeoJson = useMemo(() => {
    // These polygons feed layers with minzoom HISTORICAL_LANTERN_MIN_ZOOM.
    // Avoid generating several polygons per lantern while the user is browsing
    // the hourly overview bars.
    if (!historicalLanternRecords.length) return emptyFeatureCollection;

    const structures = buildLanternStructures(historicalLanternRecords, historicalRoadSegments);

    const toProperties = (record) => ({
      id: record.id || record.lantern_id || record.node_id || record.eui64 || `historical-${record.historical_index}`,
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

    const features = structures.flatMap((structure) => buildLanternStructureParts(
      structure,
      toProperties(structure.devices[0].device),
      ({ device }) => toProperties(device)
    ));

    return { type: 'FeatureCollection', features };
  }, [historicalLanternRecords, historicalRoadSegments]);

  // A small ground light/shadow footprint makes the historical pole feel
  // anchored to the road surface, matching the live map's close-up treatment.
  // Keep this as a point source rather than adding another polygon per pole so
  // it remains inexpensive for large historical snapshots.
  const historicalIssueLanternShadowGeoJson = useMemo(() => {
    if (!historicalLanternRecords.length) return emptyFeatureCollection;
    const features = historicalLanternRecords.flatMap((record, index) => {
      const position = getLanternPosition(record);
      if (!position) return [];
      return [{
        type: 'Feature',
        id: record.id || record.lantern_id || record.node_id || `historical-shadow-${index}`,
        geometry: { type: 'Point', coordinates: position },
        properties: {
          id: record.id || record.lantern_id || record.node_id || record.eui64 || `historical-${index}`,
          array_index: record.historical_index ?? index,
          lantern_id: record.lantern_id || null,
          node_id: record.node_id || null,
          eui64: record.eui64 || record.node_id || null,
          state: record.state,
          color: record.display_color || record.color || '#f97316',
          telemetry_fresh: record.telemetry_fresh !== false,
        },
      }];
    });
    return { type: 'FeatureCollection', features };
  }, [historicalLanternRecords]);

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
    if (historicalMapQuery.data?.hour !== undefined && Number(historicalMapQuery.data.hour) !== Number(historicalHour)) {
      return emptyFeatureCollection;
    }
    const sourceFeatures = historicalCursorFeatures;
    const nonAggregateFeatures = sourceFeatures.filter((feature) => {
      if (feature.properties?.kind === 'aggregate') return false;

      if (selectedParliamentData && !focusedIssueArea) {
        const parliamentName = feature.properties?.parliament || feature.properties?.parlimen || feature.properties?.PARLIMEN || feature.properties?.region;
        if (normalizeName(parliamentName) !== normalizeName(selectedParliamentData.name)) {
          return false;
        }
      }

      const state = historicalFeatureState(feature.properties);
      if (selectedHistoricalFaultType === 'ALL_FAULTS') {
        return ['CRITICAL', 'BLACKOUT', 'SUPPLY_FAULT', 'LANTERN_FAULT', 'DAY_BURNER', 'SENSOR_FAULT', 'NODE_FAULT', 'ASSET_FAULT'].includes(state);
      }
      return state === selectedHistoricalFaultType;
    });

    const allowedStates = selectedHistoricalFaultType === 'ALL_FAULTS'
      ? ['CRITICAL', 'BLACKOUT', 'SUPPLY_FAULT', 'LANTERN_FAULT', 'DAY_BURNER', 'SENSOR_FAULT', 'NODE_FAULT', 'ASSET_FAULT']
      : [selectedHistoricalFaultType];

    return buildIssueAreaGeoJson(
      { type: 'FeatureCollection', features: nonAggregateFeatures },
      45,
      allowedStates,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter
    );
  }, [historicalCursorFeatures, historicalMapQuery.data, historicalHour, isHistoricalMode, liveIssueAreaBaselineBins, activeIssueColorFilter, selectedParliamentData, selectedHistoricalFaultType, selectedHistoricalGroup, focusedIssueArea]);

  const historicalAffectedLanterns = useMemo(() => (
    historicalIssueAreaGeoJson.features.reduce(
      (total, feature) => total + Number(feature.properties?.count || 0),
      0
    )
  ), [historicalIssueAreaGeoJson]);


  // Frame a historical group's faulty lanterns close enough to actually read
  // the 3D model. A plain fitBounds on a group spread along a road resolves to
  // a zoom where the hex density bars still cover the poles, so the camera is
  // clamped into the range where a lantern is legible instead: seeing the fault
  // is the whole point of opening the group. A group wider than that zoom can
  // show is deliberately not fully framed -- the operator can pull back out.
  const focusHistoricalGroup = useCallback((bounds) => {
    const map = mapRef.current;
    if (!map || !bounds) return;
    const [[west, south], [east, north]] = bounds;
    if (![west, south, east, north].every(Number.isFinite)) return;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isSinglePoint = west === east && south === north;

    if (isSinglePoint) {
      map.flyTo({
        center: [west, south],
        zoom: HISTORICAL_GROUP_FOCUS_ZOOM,
        pitch: HISTORICAL_GROUP_FOCUS_PITCH,
        bearing: HISTORICAL_GROUP_FOCUS_BEARING,
        duration: reduceMotion ? 0 : 900,
        essential: true,
      });
      return;
    }

    let camera = null;
    try {
      camera = map.cameraForBounds([[west, south], [east, north]], {
        padding: cameraPaddingRef.current,
      });
    } catch {
      camera = null;
    }

    map.easeTo({
      center: camera?.center || [(west + east) / 2, (south + north) / 2],
      zoom: Math.min(HISTORICAL_GROUP_MAX_FOCUS_ZOOM, Math.max(
        HISTORICAL_GROUP_MIN_FOCUS_ZOOM,
        Number(camera?.zoom) || HISTORICAL_GROUP_FOCUS_ZOOM
      )),
      pitch: HISTORICAL_GROUP_FOCUS_PITCH,
      bearing: HISTORICAL_GROUP_FOCUS_BEARING,
      duration: reduceMotion ? 0 : 800,
      easing: smoothCameraEasing,
      essential: true,
    });
  }, []);

  // Frame either one incident lantern or a whole selection (parliament,
  // group, or the filtered set) inside the two side panels.
  const focusIncidentNight = useCallback((records = []) => {
    const map = mapRef.current;
    // The markers and the camera have to agree on what counts as a position,
    // so both ask incidentNightMap's own test. The weaker one that used to be
    // here -- finite lon/lat -- let the night's (0, 0) rows through: DEFAULT,
    // NULL and RND TESTING 01, all filed under the Unknown area that the
    // navigator lists like any other. Their bounds ran from null island to
    // Kuala Lumpur, so selecting that area pulled the camera back to most of
    // the globe. A selection with no mapped position now leaves the camera
    // where it is, which is the honest answer to "show me this".
    const points = (Array.isArray(records) ? records : [records])
      .filter(hasUsableIncidentCoordinates);
    if (!map || !points.length) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (points.length === 1) {
      map.flyTo({
        center: [points[0].lon, points[0].lat],
        zoom: Math.max(16.4, Number(map.getZoom?.()) || 0),
        pitch: 45,
        duration: reduceMotion ? 0 : 620,
        essential: true,
      });
      return;
    }

    const bounds = points.reduce((result, record) => ([
      [Math.min(result[0][0], record.lon), Math.min(result[0][1], record.lat)],
      [Math.max(result[1][0], record.lon), Math.max(result[1][1], record.lat)],
    ]), [[180, 90], [-180, -90]]);
    map.fitBounds(bounds, {
      padding: cameraPaddingRef.current,
      maxZoom: 16.4,
      pitch: 45,
      duration: reduceMotion ? 0 : 680,
      essential: true,
    });
  }, []);

  const roadImpacts = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    return liveGroupSnapshots
      .filter((group) => !selectedParlimenName || normalizeName(group.parlimen || '') === normalizeName(selectedParlimenName))
      .map((group) => ({
        name: group.name,
        affected: group.affected,
        total: group.total,
        blackout: group.blackout,
        powerLoss: group.powerLoss,
        fault: group.faulty,
        center: group.center,
        parlimen: group.parlimen,
      }))
      .filter((road) => road.affected > 0)
      .sort((a, b) => b.affected - a.affected || a.name.localeCompare(b.name));
  }, [liveGroupSnapshots, selectedParliamentData]);

  const blackoutGroups = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    return liveGroupSnapshots
      .filter((group) => (
        group.blackout > 0
        && (!selectedParlimenName || normalizeName(group.parlimen || '') === normalizeName(selectedParlimenName))
      ))
      .sort((a, b) => b.blackout - a.blackout || b.powerLoss - a.powerLoss || a.name.localeCompare(b.name));
  }, [liveGroupSnapshots, selectedParliamentData]);

  const criticalAlerts = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    const statusTypes = [
      ['critical', 'Critical fault', 'critical'],
      ['faulty', 'Lantern fault', 'lantern_fault'],
      ['supplyFault', 'Supply fault', 'supply_fault'],
      ['dayBurner', 'Day burner', 'day_burner'],
      ['nodeFault', 'Node fault', 'node_fault'],
      ['sensorFault', 'Sensor fault', 'sensor_fault'],
      ['assetFault', 'Asset event', 'asset_fault'],
    ];
    const filtered = liveGroupSnapshots.flatMap((group) => statusTypes
      .filter(([field]) => group[field] > 0)
      .map(([field, label, type]) => ({
        id: `live:${normalizeName(group.parlimen)}:${normalizeMatchName(group.name)}:${type}`,
        title: `${label} · ${group.name}`,
        zone: group.name,
        jalan: group.jalan || group.name,
        parlimen: group.parlimen,
        severity: field === 'critical' ? 'critical' : 'warning',
        type,
        count: group[field],
        duration_minutes: 0,
        lat: group.center?.lat ?? null,
        lng: group.center?.lng ?? group.center?.lon ?? null,
      })))
      .filter((incident) => !selectedParlimenName || normalizeName(incident.parlimen || '') === normalizeName(selectedParlimenName))
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
    // The list panel scrolls internally (see MapDataPanel), so there is no
    // need to truncate the full-map view down to a fixed count here.
    return filtered;
  }, [liveGroupSnapshots, selectedParliamentData]);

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
    const parts = selectedMapStatuses.map((status) => (
      status === 'OFF' && activeOffReason
        ? OFF_REASON_LABELS[activeOffReason]
        : labels[status] || status.replaceAll('_', ' ')
    ));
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
    let listToDisplay = selectedGroup
      ? selectedGroupLanterns
      : visibleLanterns;

    if (selectedAffectedRoad) {
      listToDisplay = panelLanterns.filter((device) => {
        if (!isDeviceInGroup(device, selectedAffectedRoad)) return false;
        const state = getLanternStateInfo(device).state;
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

    return [...listToDisplay]
      .sort((a, b) => String(getLanternDisplayId(a)).localeCompare(String(getLanternDisplayId(b))));
  }, [matchesSelectedMapFilters, openDataSections.lanterns, panelLanterns, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, searchQuery, selectedGroupLanterns, selectedParliamentData, visibleLanterns]);

  useEffect(() => {
    let cancelled = false;
    const loadSelectedProfile = async () => {
      if (!selectedNode) {
        setSelectedNodeProfile(null);
        setSelectedNodeProfileError(null);
        return;
      }

      setSelectedNodeProfile(null);
      setSelectedNodeProfileError(null);
      try {
        const eui64 = normalizePopupEui64(selectedNode.eui64);
        const lanternId = selectedNode.lantern_id || selectedNode.lanternId;
        const nodeId = selectedNode.node_id || selectedNode.id;
        const groupId = getDeviceGroupId(selectedNode);
        const popupParams = {
          ...(eui64 ? { eui64 } : {}),
          ...(lanternId ? { lantern_id: lanternId } : {}),
          ...(nodeId ? { node_id: nodeId } : {}),
          ...(groupId ? { group_id: groupId } : {}),
        };
        const popupSummary = await getPopupSummary(popupParams);
        const { activeProfile } = getHeartbeatActiveProfile(selectedNode);
        const resolvedActiveProfile = activeProfile ?? normalizeProfileIndex(popupSummary?.active_profile);

        if (resolvedActiveProfile === null) {
          if (!cancelled) setSelectedNodeProfile(popupSummary);
          return;
        }

        try {
          const resolvedSummary = await resolveActiveProfile({
            ...popupParams,
            active_profile: resolvedActiveProfile,
            preferred_scope: groupId ? 'group_id' : 'eui64',
          });

          if (!cancelled) {
            setSelectedNodeProfile({
              ...popupSummary,
              ...resolvedSummary,
              expected_brightness: popupSummary?.expected_brightness,
              expected_on: popupSummary?.expected_on,
              active_stage: popupSummary?.active_stage,
              local_minute: popupSummary?.local_minute,
              updated_at: popupSummary?.updated_at || resolvedSummary?.updated_at,
            });
          }
        } catch (resolveError) {
          if (!cancelled) {
            setSelectedNodeProfile(popupSummary);
            setSelectedNodeProfileError(resolveError.message || 'Unable to resolve active profile');
          }
        }
      } catch (error) {
        if (!cancelled) setSelectedNodeProfileError(error.message || 'Unable to load lantern detail profile');
      }
    };

    loadSelectedProfile();
    return () => {
      cancelled = true;
    };
  }, [selectedNode]);

  useEffect(() => {
    let cancelled = false;
    let refreshTimer = null;
    let requestController = null;

    const loadSelectedHistory = async () => {
      if (!selectedNode) {
        setSelectedNodeHistory([]);
        setSelectedNodeHistoryLoading(false);
        setSelectedNodeHistoryError(null);
        return;
      }

      const eui64 = normalizePopupEui64(selectedNode.eui64);
      const lanternId = selectedNode.lantern_id || selectedNode.lanternId;
      const nodeId = selectedNode.node_id || selectedNode.id;
      const groupId = getDeviceGroupId(selectedNode);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(todayStart);
      todayEnd.setDate(todayEnd.getDate() + 1);
      const historyParams = {
        ...(eui64 ? { eui64 } : {}),
        ...(lanternId ? { lantern_id: lanternId } : {}),
        ...(nodeId ? { node_id: nodeId } : {}),
        ...(groupId ? { group_id: groupId } : {}),
        start: todayStart.toISOString(),
        end: todayEnd.toISOString(),
        from: todayStart.toISOString(),
        to: todayEnd.toISOString(),
        limit: 288,
      };

      if (selectedNodeIsSelmos) {
        // Each poll makes the API call the SELMOS vendor and broadcast the
        // result to every connected client, so a drawer left open in a hidden
        // tab only keeps the timer alive and fetches again once visible.
        if (refreshTimer && document.hidden) {
          refreshTimer = window.setTimeout(loadSelectedHistory, SELMOS_DRAWER_POLL_MS);
          return;
        }
        requestController = new AbortController();
        setSelectedNodeHistoryLoading(true);
        setSelectedNodeHistoryError(null);
        try {
          const telemetry = nodeId
            ? await getSelmosNodeStatusHistory(nodeId, { signal: requestController.signal })
            : selectedNode;
          if (!cancelled) {
            // The backend's own internal degradation (a lighter live endpoint,
            // missing most of the 22 fields) still resolves this call
            // successfully -- it never reaches the catch block below. Prefer
            // the richer background-synced record when that's all we got, so
            // the drawer doesn't show a wall of nulls with a "fallback"
            // warning when a complete recent reading already exists.
            const backgroundSynced = nodeId
              ? selmosRawTelemetryMapRef.current[String(nodeId).trim().toUpperCase()]
              : null;
            const preferBackgroundSynced = backgroundSynced
              && String(telemetry?.telemetry_source || '').trim() === 'live_status_fallback';
            const selectedTelemetrySource = preferBackgroundSynced
              ? backgroundSynced
              : (telemetry || selectedNode);
            const statusHistoryRows = extractSelmosStatusHistoryRows(selectedTelemetrySource);
            setSelectedNodeHistory(
              statusHistoryRows.length
                ? statusHistoryRows
                : [buildCanonicalSelmosTelemetryRow(selectedTelemetrySource)]
            );
          }
        } catch (error) {
          if (!cancelled) {
            const backgroundSynced = nodeId
              ? selmosRawTelemetryMapRef.current[String(nodeId).trim().toUpperCase()]
              : null;
            setSelectedNodeHistory((prev) => (
              prev.length ? prev : [buildCanonicalSelmosTelemetryRow(backgroundSynced || selectedNode)]
            ));
            setSelectedNodeHistoryError(error?.message || 'Live SELMOS telemetry is unavailable.');
          }
        } finally {
          if (!cancelled) {
            setSelectedNodeHistoryLoading(false);
            refreshTimer = window.setTimeout(loadSelectedHistory, SELMOS_DRAWER_POLL_MS);
          }
        }
        return;
      }

      requestController = new AbortController();
      setSelectedNodeHistoryLoading(true);
      setSelectedNodeHistoryError(null);
      try {
        const historyPayload = await getHeartbeatHistory({ ...historyParams, signal: requestController.signal });
        if (cancelled) return;
        setSelectedNodeHistory(extractHeartbeatHistoryRows(historyPayload));
      } catch (error) {
        if (cancelled) return;
        setSelectedNodeHistoryError(null);
      } finally {
        if (!cancelled) {
          setSelectedNodeHistoryLoading(false);
        }
      }
    };

    const historyNodeKey = selectedNode
      ? `${selectedNodeIsSelmos ? 'selmos' : 'native'}:${String(
        selectedNode.node_id || selectedNode.eui64 || selectedNode.lantern_id || selectedNode.id || ''
      ).trim().toUpperCase()}`
      : '';
    if (selectedNodeHistoryKeyRef.current !== historyNodeKey) {
      selectedNodeHistoryKeyRef.current = historyNodeKey;
      const selectedNodeId = selectedNode?.node_id || selectedNode?.id;
      // Seed from the background-synced bulk map first so the drawer opens
      // with real telemetry immediately, instead of the sparse selectedNode
      // summary, while the live per-node fetch below refines it further.
      const backgroundSynced = selectedNodeIsSelmos && selectedNodeId
        ? selmosRawTelemetryMapRef.current[String(selectedNodeId).trim().toUpperCase()]
        : null;
      setSelectedNodeHistory(
        selectedNodeIsSelmos && selectedNode
          ? [buildCanonicalSelmosTelemetryRow(backgroundSynced || selectedNode)]
          : []
      );
    }
    loadSelectedHistory();
    return () => {
      cancelled = true;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      requestController?.abort();
    };
  }, [selectedNode, selectedNodeIsSelmos]);

  const parliamentLabelsGeoJson = useMemo(() => {
    if (!parliaments.length) return null;
    return {
      type: 'FeatureCollection',
      features: parliaments.map((p) => {
        const centerLng = (p.bbox[0][0] + p.bbox[1][0]) / 2;
        const centerLat = (p.bbox[0][1] + p.bbox[1][1]) / 2;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [centerLng, centerLat] },
          properties: {
            key: p.key,
            label: p.name,
          }
        };
      })
    };
  }, [parliaments]);

  const prefetchParliament = useCallback((parliamentKey) => {
    if (!parliamentKey) return;
    void prefetchMapDetailOverview(queryClient, parliamentKey);
  }, [queryClient]);

  const selectParliament = useCallback((parliament) => {
    cancelCameraSettle();
    cancelPendingGroupSelectionCommit();
    const isDeselecting = !parliament || !parliament.key || selectedParliament === parliament.key;

    zoomModeRef.current = false;
    mapMovingRef.current = true;
    mapShellRef.current?.classList.add('map-camera-moving');
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    pendingParliamentSelectionRef.current = null;
    setParliamentFlightActive(false);
    if (parliamentLanternRevealTimerRef.current) {
      window.clearTimeout(parliamentLanternRevealTimerRef.current);
      parliamentLanternRevealTimerRef.current = 0;
    }
    if (pendingParliamentCameraFallbackRef.current) {
      window.clearTimeout(pendingParliamentCameraFallbackRef.current);
      pendingParliamentCameraFallbackRef.current = 0;
    }
    pendingParliamentCameraRef.current = null;
    setParliamentVisualTarget(null);

    const scheduleCameraMovingCleanup = (duration) => {
      const finishCamera = () => {
        if (mapRef.current?.isMoving?.()) {
          parliamentSelectionFrameRef.current = window.setTimeout(
            finishCamera,
            CAMERA_IDLE_FALLBACK_MS
          );
          return;
        }
        mapMovingRef.current = false;
        mapShellRef.current?.classList.remove('map-camera-moving');
        setParliamentFlightActive(false);
        parliamentSelectionFrameRef.current = 0;
        // Fallback path when Mapbox never emits `moveend`/`idle`: the deferred
        // selection commit must still run or the click would appear ignored.
        const pendingSelection = pendingParliamentSelectionRef.current;
        if (pendingSelection) {
          pendingParliamentSelectionRef.current = null;
          pendingSelection.apply();
        }
        const pendingOverview = pendingOverviewRef.current;
        if (pendingOverview) {
          pendingOverviewRef.current = null;
          commitOverviewSnapshotForScope(pendingOverview);
        }
      };
      parliamentSelectionFrameRef.current = window.setTimeout(
        finishCamera,
        duration + CAMERA_IDLE_FALLBACK_MS
      );
    };

    if (isDeselecting) {
      // Deselecting: Zoom back out to the full map
      const duration = RESET_CAMERA_DURATION_MS;
      startTransition(() => {
        if (!usesHistoricalSnapshot && bootstrapOverview) {
          applyOverviewSnapshot(bootstrapOverview);
        }
        setIsFullMapLanternZoom(false);
        setSelectedParliament(null);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setOpenDataSections((current) => ({ ...current, lanterns: false }));
      });
      mapRef.current?.easeTo({
        ...FULL_MAP_CAMERA_OPTIONS,
        duration,
        easing: smoothCameraEasing,
        essential: true,
      });
      scheduleCameraMovingCleanup(duration);
    } else {
      // Selecting: Zoom into the specific parliament bounding box.
      //
      // Everything expensive about a selection — parsing the scoped snapshot
      // and re-rendering thousands of lantern points — is deferred until the
      // camera has stopped. Doing it here would land a multi-thousand-point
      // React commit in the middle of the zoom animation, which is exactly
      // what makes the flight stutter. Only the cheap visual scope switch
      // happens now, so Mapbox owns the main thread for the whole flight.
      const duration = PARLIAMENT_CAMERA_DURATION_MS;

      let cachedDetail = null;
      if (!usesHistoricalSnapshot) {
        cachedDetail = queryClient.getQueryData(
          buildMapDetailOverviewQueryKey(parliament.key)
        );
        if (!cachedDetail) {
          const fullDetail = queryClient.getQueryData(buildMapDetailOverviewQueryKey());
          if (fullDetail) cachedDetail = fullDetail;
        }
        /*
         * Name the destination on EVERY selection, cached snapshot or not.
         *
         * `parliamentVisualTarget` is what `visibleLanterns` reads to decide
         * which area the map is currently showing. Skipping it for a cached
         * snapshot assumed "the committed snapshot and selectedParliament move
         * together inside one transition, so there is no wrong-parliament
         * frame to mask" -- but `applySelection` runs inside startTransition,
         * and a transition carrying a multi-thousand-point commit is
         * interruptible and low priority. For as long as React defers it,
         * `selectedParliament` still holds the PREVIOUS area and this target
         * is null, so `visualSelectedParliament` resolves to the old area,
         * `isCurrentSelection` is true for it, and the map keeps painting the
         * area the operator just navigated away from. Under load that window
         * is long enough to see, which is exactly the "it still shows the old
         * parliament, and it is laggy" report.
         *
         * The frame this was avoiding is covered now: the position index
         * repaints the destination's own network immediately. It could not do
         * that before -- it was storing an operational status derived from the
         * display state, which is OFF for every stale fault, so the index held
         * no faults at all and a provisional paint really was worse than
         * leaving the old points up. See getPositionIndexAxes.
         */
        setParliamentVisualTarget(parliament.key);
        parliamentTransitionLanternsRef.current = lanterns;
        if (!cachedDetail) {
          /*
           * NOT cancelling the background sweep's in-flight fetches here.
           *
           * A previous revision did, to free a connection for this click on
           * an HTTP/1.1 origin (~6 per origin, no h2 without TLS). The
           * premise did not survive checking: the API access log showed a
           * steady ~30s cadence with no burst, i.e. no saturation to relieve,
           * while the risk was real -- `query.cancel({ silent: true })` on a
           * query that a mounted observer still depends on aborts its fetch
           * AND, being silent, records no error state. The scoped detail
           * query then sits with `data === undefined` forever, `useMapData`
           * falls back to the city-wide issue-only bootstrap, and the map
           * shows a parliament's ~400 faults on bare ground with no way to
           * tell anything failed. If connection pressure ever needs solving,
           * lower SWEEP_CONCURRENCY or delay the sweep's start -- do not
           * cancel a query something is observing.
           */
          // Join whatever the hover prefetch already started instead of
          // issuing a second identical request: fetchQuery reuses an in-flight
          // promise and writes the exact cache entry the detail query mounted
          // by this selection reads, so the snapshot is downloaded, parsed and
          // applied to the map once.
          // Held for the length of this request so the background sweep stops
          // issuing its own. A browser allows ~6 connections per origin and a
          // sweep lane can be carrying several MB; without this the area the
          // operator is waiting on can sit behind them.
          selectionFetchInFlightRef.current += 1;
          void queryClient.fetchQuery({
            queryKey: buildMapDetailOverviewQueryKey(parliament.key),
            queryFn: ({ signal }) => fetchMapDetailOverview(parliament.key, { signal }),
            staleTime: MAP_SCOPED_DETAIL_STALE_MS,
            gcTime: MAP_DETAIL_OVERVIEW_GC_MS,
          }).finally(() => {
            selectionFetchInFlightRef.current = Math.max(
              0,
              selectionFetchInFlightRef.current - 1
            );
          }).then((res) => {
            if (!res) return;
            if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES && mapMovingRef.current) {
              // Still flying: hand it to the camera-settle path instead of
              // committing mid-animation.
              pendingOverviewRef.current = normalizeLanternOverview(res);
              return;
            }
            // Clicking a parliament on the map itself only starts the prefetch
            // on pointerdown, so the snapshot usually lands mid-flight rather
            // than before the press. Releasing the deferred selection here
            // means the lanterns appear the moment their data exists instead
            // of waiting out the rest of the camera animation -- and it clears
            // parliamentVisualTarget, which is what unhides them.
            const pendingSelection = pendingParliamentSelectionRef.current;
            if (pendingSelection) {
              pendingParliamentSelectionRef.current = null;
              pendingSelection.apply();
            }
            /*
             * Deliberately NOT commitOverviewSnapshot (startTransition) here.
             *
             * This is the FIRST time the newly-clicked area's real network
             * exists to paint, and it now has to compete with the live map's
             * own OTHER startTransition: `mapHeartbeats` commits via
             * queueHeartbeatSnapshot as often as every
             * MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s) the moment a
             * parliament is selected (usesDetailedHeartbeatRate). React 18
             * treats every transition as interruptible and LOW priority --
             * a newer one is free to abandon an older one mid-render. For a
             * large parliament, rebuilding and committing thousands of
             * lantern features can itself take close to that same 1.5s, so
             * this transition and the next heartbeat tick's transition can
             * end up racing indefinitely: whichever one is still rendering
             * gets pre-empted by the next, and the very network the operator
             * just asked to see never finishes committing at all -- reported
             * as "only the fault icons show, the rest doesn't appear for a
             * while", for as long as it takes a gap in live heartbeat traffic
             * to let ONE commit finish uncontested.
             *
             * Calling applyOverviewSnapshot directly (no startTransition) is
             * a normal-priority update: React cannot drop it in favour of a
             * lower-priority heartbeat transition, so the first paint of a
             * newly selected area is guaranteed to land. Every REFRESH after
             * that (the `overview`-watching effect below, and the periodic
             * poll) stays on commitOverviewSnapshot deliberately -- once
             * something is already on screen, deferring an incremental
             * refresh under load is the right trade, and is not what was
             * reported here.
             */
            applyOverviewSnapshot(normalizeLanternOverview(res));
          }).catch((error) => {
            // A scoped request is cancelled when the operator changes areas
            // before it finishes: its observer is removed and TanStack aborts
            // the old request. That is expected navigation, not a failed
            // fetch, and must not produce a console error or refetch the area
            // the operator just left. The newly selected query owns the next
            // request and remains mounted.
            if (isCancelledError(error)) return;

            /*
             * Never swallow this silently, and never leave the map on the
             * fallback for good.
             *
             * The mounted detail query normally owns retries, but this
             * selection-side fetch can reject before that observer has mounted
             * or after the current query has changed. Refetching the exact
             * scoped key lets the active observer recover without confusing a
             * real request failure with normal navigation cancellation above.
             *
             * The log makes the next occurrence diagnosable instead of
             * invisible.
             */
            console.error(
              `[map] scoped lantern fetch for ${parliament.key} did not complete; `
              + 'the map is showing the issue-only fallback until a refetch lands.',
              error
            );
            void queryClient.refetchQueries({
              queryKey: buildMapDetailOverviewQueryKey(parliament.key),
              exact: true,
            });
          });
        }
      }

      const applySelection = () => {
        /*
         * The cached snapshot is committed at NORMAL priority, outside the
         * transition below -- for exactly the reason spelled out beside the
         * fetch path's applyOverviewSnapshot call, which this branch is the
         * mirror image of.
         *
         * That note fixed the case where the click had to issue its own
         * request. This is the other one, and it is now the COMMON one: the
         * background sweep prefetches all 11 areas within a few seconds of
         * load, so by the time an operator clicks anything `cachedDetail` is
         * populated and the fetch branch is skipped entirely. Committing
         * thousands of points inside startTransition makes the reveal a low
         * priority, interruptible render that has to compete with the
         * heartbeat's own transition every
         * MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s) -- so the area the
         * operator just asked for loses to a background refresh, repeatedly.
         *
         * Measured on BUKIT BINTANG (6,690 lanterns), warm cache, no request
         * on the click at all: the real network's geojson loadData did not
         * reach the map source until +1,661ms, with the main thread 77% IDLE
         * throughout. The delay was pure scheduling, not work.
         *
         * Only the snapshot moves. The selection bookkeeping below stays a
         * transition: it is cheap, and keeping it deferred is what lets the
         * click feel responsive while the points commit.
         */
        if (cachedDetail) applyOverviewSnapshot(normalizeLanternOverview(cachedDetail));
        startTransition(() => {
          setIsFullMapLanternZoom(false);
          setSelectedParliament(parliament.key);
          setSelectedGroup(null);
          setSelectedAffectedRoad(null);
          setSelectedAffectedStatus(null);
          setSelectedNode(null);
          setFocusedIssueArea(null);
          setIsLanternDetailExpanded(false);
        });
      };
      if (cachedDetail) {
        // The snapshot is already in the cache (the row's pointerenter/focus
        // prefetch, or a recent visit), so there is nothing to wait for: the
        // lanterns are painted at press time and the camera flies in over an
        // already-correct map. Deferring this to camera settle cost a flat
        // PARLIAMENT_CAMERA_DURATION_MS + CAMERA_IDLE_FALLBACK_MS of dead time
        // on the common path -- the selection was ready the whole time.
        //
        // The commit is not overlapped with the flight either: the camera is
        // handed to the post-commit effect below, so the points land first and
        // the animation then runs against a settled tree. Set
        // MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES to true to restore the old
        // wait-for-camera-settle behaviour.
        if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES) {
          pendingParliamentSelectionRef.current = { apply: applySelection };
        } else {
          applySelection();
        }
      } else {
        pendingParliamentSelectionRef.current = { apply: applySelection };
      }

      if (cachedDetail && !MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES) {
        // Paint first, then fly. The commit above and the camera animation are
        // both main-thread work; overlapping them drops frames for the whole
        // flight, which is what makes the zoom feel like it stutters. Handing
        // the flight to the post-commit effect below costs a frame or two
        // before the camera starts and leaves the animation itself clean.
        const startCamera = () => {
          if (pendingParliamentCameraFallbackRef.current) {
            window.clearTimeout(pendingParliamentCameraFallbackRef.current);
            pendingParliamentCameraFallbackRef.current = 0;
          }
          pendingParliamentCameraRef.current = null;
          setParliamentFlightActive(true);
          if (parliamentLanternRevealTimerRef.current) {
            window.clearTimeout(parliamentLanternRevealTimerRef.current);
          }
          parliamentLanternRevealTimerRef.current = window.setTimeout(() => {
            parliamentLanternRevealTimerRef.current = 0;
            setParliamentFlightActive(false);
          }, Math.max(0, duration - PARLIAMENT_LANTERN_REVEAL_LEAD_MS));
          fitParliamentBounds(parliament, duration);
          scheduleCameraMovingCleanup(duration);
        };
        pendingParliamentCameraRef.current = { key: parliament.key, start: startCamera };
        // Safety net: if that commit is interrupted and the effect never sees
        // this selection, the flight must still happen rather than leaving the
        // camera parked on the previous parliament.
        pendingParliamentCameraFallbackRef.current = window.setTimeout(
          startCamera,
          PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS
        );
      } else {
        // No cached snapshot to paint before flying (the common case for a
        // cold click): parliamentFlightActive still needs to be true for the
        // flight's duration so the lantern layer suppresses for exactly that
        // window -- see suppressLanternsDuringParliamentTransition below.
        // scheduleCameraMovingCleanup's finishCamera clears it once the
        // camera actually settles.
        setParliamentFlightActive(true);
        fitParliamentBounds(parliament, duration);
        scheduleCameraMovingCleanup(duration);
      }
    }
  }, [
    applyOverviewSnapshot,
    bootstrapOverview,
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    commitOverviewSnapshotForScope,
    fitParliamentBounds,
    lanterns,
    queryClient,
    selectedParliament,
    usesHistoricalSnapshot,
  ]);

  // Starts the parliament flight only once the lantern commit that triggered
  // it has been painted. useEffect runs after the browser has had the chance
  // to paint that commit, and the extra rAF guarantees the camera does not
  // begin inside the same frame as the paint. Keyed on selectedParliament so
  // a rapid second selection replaces the first rather than flying twice.
  useEffect(() => {
    const pendingCamera = pendingParliamentCameraRef.current;
    if (!pendingCamera || pendingCamera.key !== selectedParliament) return undefined;
    const frame = window.requestAnimationFrame(() => pendingCamera.start());
    return () => window.cancelAnimationFrame(frame);
  }, [selectedParliament, lanterns]);

  const selectIssueArea = useCallback((issueArea) => {
    const lng = Number(issueArea?.centerLng ?? issueArea?.lon ?? issueArea?.lng);
    const lat = Number(issueArea?.centerLat ?? issueArea?.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    const parliament = parliaments.find((item) => isPointInsideFeature([lng, lat], item.feature));
    clearIssueAreaHover();
    // The camera always pitches into a 3D angle below, but the detailed
    // lantern pole geometry only builds when mapType is '3d'/'sat'. Without
    // this, a hex bar clicked while in 2D mode flies to a tilted camera that
    // never actually renders the pole model, leaving just the flat highlight.
    setMapType('3d');
    mapRef.current?.flyTo({
      center: [lng, lat],
      // Live hex bars are an overview of individual lanterns. Enter the live
      // 3D threshold directly so the selected cell resolves to pole models
      // without requiring a second manual zoom from the operator. This is a
      // fixed level: an area is a working view, so it always opens at the same
      // depth instead of varying with the cell's extent.
      zoom: isHistoricalMode ? AREA_FOCUS_HISTORICAL_ZOOM : AREA_FOCUS_ZOOM,
      // An area keeps its tilt: the 2D default is Parliament's alone. Read
      // from getLevelOrientation so that rule has one source, with the
      // historical review's slightly steeper angle as the only override.
      ...getLevelOrientation(MAP_LEVEL.AREA),
      ...(isHistoricalMode ? { pitch: 62 } : {}),
      duration: 900,
      easing: smoothCameraEasing,
      essential: true,
    });
    startTransition(() => {
      setParliamentVisualTarget(null);
      if (parliament) setSelectedParliament(parliament.key);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setFocusedIssueArea(issueArea);
      setIsLanternDetailExpanded(false);
    });
  }, [cancelPendingGroupSelectionCommit, cancelPendingLanternNavigation, clearIssueAreaHover, isHistoricalMode, parliaments]);

  // Dive straight to working depth on a single click, on the exact spot that
  // was clicked. Same static camera selectIssueArea uses for a hex cell — the
  // point of both is "put me among the poles here" — including its mapType
  // switch: the detailed pole geometry only builds for '3d'/'sat', so a fly-to
  // without it lands on a tilted camera that still shows flat dots.
  const flyToLanternLevel = useCallback((lng, lat) => {
    const longitude = Number(lng);
    const latitude = Number(lat);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;

    cancelPendingLanternNavigation();
    setMapType('3d');
    mapRef.current?.flyTo({
      center: [longitude, latitude],
      zoom: isHistoricalMode ? AREA_FOCUS_HISTORICAL_ZOOM : AREA_FOCUS_ZOOM,
      // An area keeps its tilt: the 2D default is Parliament's alone. Read
      // from getLevelOrientation so that rule has one source, with the
      // historical review's slightly steeper angle as the only override.
      ...getLevelOrientation(MAP_LEVEL.AREA),
      ...(isHistoricalMode ? { pitch: 62 } : {}),
      duration: 900,
      easing: smoothCameraEasing,
      essential: true,
    });
  }, [cancelPendingLanternNavigation, isHistoricalMode]);

  const selectGroup = useCallback((group) => {
    const parliamentKey = normalizeName(group.parliamentName || group.devices?.[0]?.parlimen || group.devices?.[0]?.parliament || '');
    const isSelected = selectedGroup === group.name && (!parliamentKey || selectedParliament === parliamentKey);
    const groupDevices = asArray(group.devices).length
      ? asArray(group.devices)
      : panelLanterns.filter((device) => isDeviceInGroup(device, group.name));

    cancelPendingLanternNavigation();
    cancelCameraSettle();
    const map = mapRef.current;
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    cancelPendingGroupSelectionCommit();
    pendingParliamentSelectionRef.current = null;
    setParliamentVisualTarget(null);
    if (map?.isMoving?.()) map.stop();

    const runGroupCameraTransition = (commit, navigate, duration) => {
      const commitSequence = groupSelectionCommitSequenceRef.current;
      const apply = () => {
        if (groupSelectionCommitSequenceRef.current !== commitSequence) return;
        startTransition(commit);
      };
      if (!map) {
        apply();
        return;
      }

      // Clear only the hover payload. Visible map layers and their sources stay
      // mounted for the entire transition so movement never blanks the map.
      ['issue-area-hover-source']
        .forEach((sourceId) => {
          try {
            map.getSource(sourceId)?.setData(emptyFeatureCollection);
          } catch (_) {
            // A source may be replaced while a previous selection settles.
          }
        });

      mapMovingRef.current = true;
      mapShellRef.current?.classList.add('map-camera-moving');
      pendingParliamentSelectionRef.current = { apply };
      navigate(map);

      const commitWhenCameraStops = () => {
        if (pendingParliamentSelectionRef.current?.apply !== apply) return;
        if (map.isMoving?.()) {
          parliamentSelectionFrameRef.current = window.setTimeout(
            commitWhenCameraStops,
            CAMERA_IDLE_FALLBACK_MS
          );
          return;
        }
        pendingParliamentSelectionRef.current = null;
        apply();
        mapMovingRef.current = false;
        mapShellRef.current?.classList.remove('map-camera-moving');
        setParliamentFlightActive(false);
        parliamentSelectionFrameRef.current = 0;
      };
      parliamentSelectionFrameRef.current = window.setTimeout(
        commitWhenCameraStops,
        duration + CAMERA_IDLE_FALLBACK_MS + 100
      );
    };

    if (isSelected) {
      const duration = GROUP_CAMERA_DURATION_MS;
      runGroupCameraTransition(() => {
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setOpenDataSections((current) => ({ ...current, lanterns: false }));
      }, (activeMap) => {
        if (!selectedParliamentData?.bbox) return;
        // Deselecting a group steps back up to the parliament, so it takes
        // the parliament's own 2D framing.
        activeMap.fitBounds(selectedParliamentData.bbox, {
          padding: cameraPaddingRef.current,
          duration,
          ...getLevelOrientation(MAP_LEVEL.PARLIAMENT),
          easing: smoothCameraEasing,
          essential: true,
        });
      }, duration);
      return;
    }

    const bounds = getDeviceBounds(groupDevices);
    const duration = GROUP_CAMERA_DURATION_MS;
    runGroupCameraTransition(() => {
      if (parliamentKey && selectedParliament !== parliamentKey && parliaments.some((parliament) => parliament.key === parliamentKey)) {
        setSelectedParliament(parliamentKey);
      }
      setSelectedGroup(group.name);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      // A group selection represents every registered member. Do not carry a
      // previous map filter into the group view and silently hide part of the
      // selected set -- freshness included, for the same reason.
      setSelectedMapStatuses([]);
      setSelectedFreshness(null);
      setSelectedWarning(null);
      setSelectedNode(null);
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setShowContextPanel(true);
      setOpenDataSections((current) => ({ ...current, lanterns: true }));
    }, (activeMap) => {
      if (!bounds) return;
      zoomModeRef.current = false;
      activeMap.fitBounds(bounds, {
        padding: cameraPaddingRef.current,
        duration,
        // Match the static depth an area reaches when it is opened from the
        // map, so a small area picked from the list frames identically.
        maxZoom: AREA_FOCUS_ZOOM,
        ...getLevelOrientation(MAP_LEVEL.GROUP),
        easing: smoothCameraEasing,
        essential: true,
      });
    }, duration);
  }, [
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    panelLanterns,
    parliaments,
    selectedGroup,
    selectedParliament,
    selectedParliamentData,
  ]);

  const selectParliamentForAffectedDevices = useCallback(() => {
    // Intentionally do not auto-select parliament when focusing an affected zone or incident cluster.
  }, []);

  const commitPendingLanternNavigation = useCallback((navigationId = null) => {
    const pending = pendingLanternNavigationRef.current;
    if (!pending || (navigationId !== null && pending.id !== navigationId)) return;
    pendingLanternNavigationRef.current = null;
    if (lanternNavigationTimerRef.current) {
      window.clearTimeout(lanternNavigationTimerRef.current);
      lanternNavigationTimerRef.current = null;
    }
    startTransition(() => {
      setSelectedNode(pending.node);
      setIsLanternDetailExpanded(true);
      // Keep selectedGroup so the list stays scoped and does not expand to
      // every lantern in the parliament during an individual fly-to.
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setHoveredNode(null);
    });
  }, []);

  // `keepCamera` opens the detail panel without touching the camera. Clicking a
  // pole that is already on screen is a selection, not a navigation: flying to
  // it would recentre, reset the pitch/bearing the operator had dragged to, and
  // — because the fly-to clamps to LIVE_3D_LANTERN_MIN_ZOOM + 0.5 — pull the
  // view back out whenever they were already closer than that.
  const openLanternDetails = useCallback((node, options = {}) => {
    const position = getLanternPosition(node);
    const map = mapRef.current;
    const keepCamera = options?.keepCamera === true;

    cancelPendingLanternNavigation();
    if (map?.isMoving?.() && !keepCamera) map.stop();

    const navigationId = lanternNavigationSequenceRef.current + 1;
    lanternNavigationSequenceRef.current = navigationId;
    pendingLanternNavigationRef.current = { id: navigationId, node };
    setHoveredNode(null);

    if (position && map && !keepCamera) {
      const currentZoom = Number(map.getZoom?.() ?? LIVE_3D_LANTERN_MIN_ZOOM);
      const targetZoom = Math.min(
        LIVE_3D_LANTERN_MIN_ZOOM + 0.5,
        Math.max(currentZoom, LIVE_3D_LANTERN_MIN_ZOOM)
      );
      const duration = LANTERN_CAMERA_DURATION_MS;
      map.flyTo({
        center: position,
        zoom: targetZoom,
        pitch: 60,
        bearing: -17.6,
        duration,
        curve: 1.35,
        easing: smoothCameraEasing,
        essential: true,
      });
      const finishWhenSettled = () => {
        if (pendingLanternNavigationRef.current?.id !== navigationId) return;
        if (map.isMoving?.()) {
          lanternNavigationTimerRef.current = window.setTimeout(finishWhenSettled, 120);
          return;
        }
        commitPendingLanternNavigation(navigationId);
      };
      lanternNavigationTimerRef.current = window.setTimeout(finishWhenSettled, duration + 220);
      return;
    }

    commitPendingLanternNavigation(navigationId);
  }, [cancelPendingLanternNavigation, commitPendingLanternNavigation]);

  const clearLanternSelection = useCallback(() => {
    cancelPendingLanternNavigation();
    setSelectedNode(null);
    setIsLanternDetailExpanded(false);
    setHoveredNode(null);
  }, [cancelPendingLanternNavigation]);

  const clearBlackoutSelection = useCallback(() => {
    if (selectedParliamentData) {
      selectParliament(selectedParliamentData);
      return;
    }
    startTransition(() => {
      setParliamentVisualTarget(null);
      setSelectedParliament(null);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setHoveredNode(null);
    });
    fitToAllLanterns(800);
  }, [fitToAllLanterns, selectParliament, selectedParliamentData]);

  // Switching tab used to mean waiting on a code-split chunk AND a first
  // request before either sidebar could render -- the Suspense boundaries had
  // nothing to show, so the operator got a bare map. Warming both on intent
  // (hover/focus of the mode tab, and once after the live map settles) moves
  // that work off the click.
  const warmedTimelineModesRef = useRef(new Set());
  // `sequential` is the background (idle) warm-up: one request at a time, so
  // it never holds more than one of the browser's connections. Intent (hover,
  // focus) stays parallel -- the operator is about to open that tab.
  const warmTimelineMode = useCallback((mode, { sequential = false } = {}) => {
    if (mode === 'history') {
      import('./map/HistoricalCoverageNavigator');
      import('./map/HistoricalTrendChart');
      // The trend lives inside the panel, so without this it cannot start
      // until that panel's chunk has mounted -- two ~1.5s requests serialised
      // behind a download.
      const warmTrend = () => prefetchHistoricalTrend(queryClient, {
        date: historicalDate,
        parliamentName: selectedParliamentData?.name || null,
        sequential,
      });
      // Switching tab clears the parliament, so hours and trend warmed for a
      // selected parliament are keys the Historical tab will never ask for.
      if (selectedParliamentData) return Promise.resolve();
      if (sequential) return prefetchHistoricalHours(historicalHour).then(warmTrend);
      prefetchHistoricalHours(historicalHour);
      warmTrend();
      return Promise.resolve();
    }
    if (mode === 'incidents') {
      import('./map/IncidentNightNavigator');
      import('./map/IncidentNightDetailsPanel');
      const incidents = prefetchIncidentNightMap(queryClient, incidentDate);
      return sequential ? incidents : Promise.resolve();
    }
    return Promise.resolve();
  }, [
    historicalDate,
    historicalHour,
    incidentDate,
    prefetchHistoricalHours,
    queryClient,
    selectedParliamentData,
  ]);

  const warmTimelineModeOnce = useCallback((mode, options) => {
    if (warmedTimelineModesRef.current.has(mode)) return Promise.resolve();
    warmedTimelineModesRef.current.add(mode);
    return warmTimelineMode(mode, options);
  }, [warmTimelineMode]);

  // A cold click with no hover (touch, keyboard) should still be fast, so warm
  // both other modes once the browser is idle rather than only on intent.
  //
  // But not before the live map has its own data. The warm-up is ~10
  // historical and incident requests that each cost the API seconds on a cold
  // cache; started on first idle they ran beside the live bootstrap and the
  // area request, and the operator watched "scoped request in flight" for 20s+
  // (2026-09-23). The ceiling keeps a live fetch that never resolves from
  // suppressing the warm-up for good.
  const isLiveMapReadyForWarmup = !isLiveOverviewPending
    && (!detailStatus?.isEnabled || detailStatus.hasData || Boolean(detailStatus.error));
  const warmupWaitStartedAtRef = useRef(null);
  const idleWarmupStartedRef = useRef(false);
  useEffect(() => {
    if (mapTimelineMode !== 'live') return undefined;
    if (warmupWaitStartedAtRef.current === null) warmupWaitStartedAtRef.current = Date.now();
    const warm = () => {
      // The effect re-runs as its deps change; a second pass must not start
      // incidents beside a history chain that is still running.
      if (idleWarmupStartedRef.current) return;
      idleWarmupStartedRef.current = true;
      warmTimelineModeOnce('history', { sequential: true })
        .then(() => warmTimelineModeOnce('incidents', { sequential: true }));
    };
    const waitMs = isLiveMapReadyForWarmup
      ? 0
      : Math.max(0, warmupWaitStartedAtRef.current + LIVE_WARMUP_MAX_WAIT_MS - Date.now());
    let idleHandle = null;
    let idleTimer = null;
    const gateTimer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(warm, { timeout: 4000 });
      } else {
        idleTimer = window.setTimeout(warm, 2500);
      }
    }, waitMs);
    return () => {
      window.clearTimeout(gateTimer);
      if (idleHandle !== null) window.cancelIdleCallback(idleHandle);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
    };
  }, [isLiveMapReadyForWarmup, mapTimelineMode, warmTimelineModeOnce]);

  // Leaving an area, or the mode, drops the group drill-down with it. Stepping
  // the hour deliberately does not: reviewing one group across the night is
  // the reason the drill-down exists.
  useEffect(() => {
    setSelectedHistoricalGroup(null);
  }, [isHistoricalMode, selectedParliament]);

  const selectHistoricalGroup = useCallback((groupId) => {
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
    // Paint first, then fly -- the same ordering the parliament path uses.
    // Committing this group's pole geometry and animating a five-zoom-level
    // climb are both main-thread work, and overlapping them drops frames for
    // the whole flight, which is what made the drill-down feel like it
    // stuttered. The commit is deliberately NOT wrapped in startTransition:
    // deferring it is what would push the geometry work into the animation.
    // The effect below hands the camera the flight once the tree has settled.
    pendingHistoricalGroupCameraRef.current = group?.bounds || null;
    setSelectedHistoricalGroup(groupId);
  }, [fitToSelectedParliament, historicalGroupHierarchy]);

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

  const returnToAllAreas = useCallback(() => {
    if (selectedParliamentData) {
      // Reuse the deferred deselection path. Clearing the 3k+ scoped point
      // source before starting the camera was the main back-navigation hitch.
      selectParliament(selectedParliamentData);
      return;
    }
    startTransition(() => {
      setParliamentVisualTarget(null);
      setSelectedParliament(null);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: false }));
    });
    fitToAllLanterns(800);
  }, [fitToAllLanterns, selectParliament, selectedParliamentData]);

  // First rung of the right-click ladder: drop whatever is selected inside the
  // parliament and refit its bounds, keeping the parliament itself selected.
  // Deliberately not resetSelection's deferred/source-hold path -- the scoped
  // lantern source stays mounted here, so there is nothing to tear down and
  // re-tile; only the camera moves.
  const returnToParliamentView = useCallback(() => {
    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    cancelCameraSettle();
    setHoveredNode(null);
    startTransition(() => {
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: false }));
    });
    fitToSelectedParliament();
  }, [
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    fitToSelectedParliament,
  ]);

  const resetSelection = () => {
    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    setHoveredNode(null);
    cancelCameraSettle();
    if (resetSourceCleanupRef.current) {
      const pendingCleanup = resetSourceCleanupRef.current;
      if (pendingCleanup.type === 'idle') window.cancelIdleCallback(pendingCleanup.id);
      else window.clearTimeout(pendingCleanup.id);
      resetSourceCleanupRef.current = null;
    }
    const map = mapRef.current;

    const commitResetState = () => {
      resetCommitFrameRef.current = 0;
      startTransition(() => {
        // At the full-map camera these detailed sources are already outside
        // their visible zoom range. Retain their current data for this UI
        // commit so Mapbox does not remove/re-tile thousands of features on
        // the same frame that resets both panels.
        setIsResetSourceHold(true);
        setParliamentVisualTarget(null);
        setIsFullMapLanternZoom(false);
        setIsLive3dLanternZoom(false);
        setSelectedParliament(null);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setSearchQuery('');
        setOpenDataSections((current) => ({
          ...current,
          summary: true,
          alerts: false,
          blackout: false,
          affected: false,
          lanterns: false,
        }));
        if (isHistoricalMode) setHistoricalViewport(KL_DEFAULT_BOUNDS);
      });

      const releaseResetSources = () => {
        resetSourceCleanupRef.current = null;
        startTransition(() => {
          if (!usesHistoricalSnapshot && bootstrapOverview) {
            applyOverviewSnapshot(bootstrapOverview);
          }
          setIsResetSourceHold(false);
        });
      };
      if ('requestIdleCallback' in window) {
        resetSourceCleanupRef.current = {
          type: 'idle',
          id: window.requestIdleCallback(releaseResetSources, { timeout: 700 }),
        };
      } else {
        resetSourceCleanupRef.current = {
          type: 'timer',
          id: window.setTimeout(releaseResetSources, 80),
        };
      }
    };

    const applyReset = () => {
      // A detail refresh queued while the camera was moving belongs to the old
      // scope and must not overwrite the city snapshot after reset.
      pendingOverviewRef.current = null;
      if (!map) {
        commitResetState();
        return;
      }
      if (resetCommitFrameRef.current) {
        window.cancelAnimationFrame(resetCommitFrameRef.current);
      }
      // Let Mapbox present its final camera frame before React replaces the
      // detailed sources and both side-panel trees.
      resetCommitFrameRef.current = window.requestAnimationFrame(() => {
        resetCommitFrameRef.current = window.requestAnimationFrame(commitResetState);
      });
    };

    if (!map) {
      applyReset();
      return;
    }

    // Clear only the hover payload. Keep every visible point/extrusion source
    // intact so zooming out never makes lanterns or bars disappear.
    ['issue-area-hover-source']
      .forEach((sourceId) => {
        try {
          map.getSource(sourceId)?.setData(emptyFeatureCollection);
        } catch (_) {
          // A source can be replaced while a previous interaction settles.
        }
      });

    mapMovingRef.current = true;
    zoomModeRef.current = false;
    live3dZoomModeRef.current = false;
    mapShellRef.current?.classList.add('map-camera-moving');
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    pendingParliamentSelectionRef.current = { apply: applyReset };

    const duration = RESET_CAMERA_DURATION_MS;
    map.easeTo({
      ...FULL_MAP_CAMERA_OPTIONS,
      duration,
      easing: smoothCameraEasing,
      essential: true,
    });

    const commitWhenCameraStops = () => {
      if (pendingParliamentSelectionRef.current?.apply !== applyReset) return;
      if (map.isMoving?.()) {
        parliamentSelectionFrameRef.current = window.setTimeout(
          commitWhenCameraStops,
          CAMERA_IDLE_FALLBACK_MS
        );
        return;
      }
      pendingParliamentSelectionRef.current = null;
      applyReset();
      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
      setParliamentFlightActive(false);
      parliamentSelectionFrameRef.current = 0;
    };
    parliamentSelectionFrameRef.current = window.setTimeout(
      commitWhenCameraStops,
      duration + CAMERA_IDLE_FALLBACK_MS + 500
    );
  };

  // Right-drag is Mapbox's rotate gesture, so a right press only counts as a
  // click when it neither moved nor was held: without this, finishing a rotate
  // would throw the operator back to the full map.
  const trackRightClickStart = useCallback((event) => {
    if (event.button !== 2) return;
    rightClickMoveCleanupRef.current?.();
    rightClickGestureRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      moved: false,
    };

    const handleRightPointerMove = (moveEvent) => {
      const gesture = rightClickGestureRef.current;
      if (!gesture || !(moveEvent.buttons & 2)) return;
      const distance = Math.hypot(
        moveEvent.clientX - gesture.startX,
        moveEvent.clientY - gesture.startY
      );
      if (distance > 8) gesture.moved = true;
    };
    const stopTracking = () => {
      window.removeEventListener('pointermove', handleRightPointerMove);
      window.removeEventListener('pointerup', stopTracking);
      window.removeEventListener('pointercancel', stopTracking);
      if (rightClickMoveCleanupRef.current === stopTracking) {
        rightClickMoveCleanupRef.current = null;
      }
    };
    rightClickMoveCleanupRef.current = stopTracking;
    window.addEventListener('pointermove', handleRightPointerMove, { passive: true });
    window.addEventListener('pointerup', stopTracking, { once: true });
    window.addEventListener('pointercancel', stopTracking, { once: true });
  }, []);

  // Right-click steps the view out one level at a time: from inside a
  // parliament it returns to that parliament's own view, and from the
  // parliament view it leaves for the full map — so getting back out to the
  // city is two presses, not one. The browser menu is suppressed either way,
  // including after a rotate, so the OS menu never lands on top of the map.
  // Plain function, like resetSelection itself: it is a DOM prop on the shell,
  // never a hook dependency, so memoising it would only force resetSelection
  // into a useCallback it does not otherwise need.
  const handleMapContextMenu = (event) => {
    event.preventDefault();
    rightClickMoveCleanupRef.current?.();
    const gesture = rightClickGestureRef.current;
    const pressDuration = gesture ? performance.now() - gesture.startedAt : 0;
    const isQuickRightClick = gesture && !gesture.moved && pressDuration <= 420;
    rightClickGestureRef.current = null;
    if (!isQuickRightClick) return;

    // Which rung to step off is read from the map itself rather than from a
    // press counter, so the ladder always starts where the operator actually
    // is: a selection inside the parliament, or a camera pushed down to
    // lantern zoom, both still count as "deeper than the parliament view".
    const currentZoom = mapRef.current?.getZoom?.();
    const isDeeperThanParliamentView = Boolean(
      selectedGroup
      || selectedNode
      || focusedIssueArea
      || selectedAffectedRoad
      || selectedAffectedStatus
      || (Number.isFinite(currentZoom) && currentZoom >= FULL_MAP_LANTERN_ZOOM)
    );
    const parliamentStepStillFlying = (
      performance.now() - parliamentStepAtRef.current
    ) < PARLIAMENT_STEP_SETTLE_MS;
    if (
      selectedParliament
      && selectedParliamentData
      && isDeeperThanParliamentView
      && !parliamentStepStillFlying
    ) {
      parliamentStepAtRef.current = performance.now();
      returnToParliamentView();
      return;
    }
    parliamentStepAtRef.current = 0;
    resetSelection();
  };

  const changeMapType = (type) => {
    setMapType(type);
    if (mapRef.current) {
      if (type === '3d') { mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 }); }
      else { mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 }); }
    }
  };

  const interactiveLayerIds = useMemo(() => {
    if (isIncidentMode) {
      return ['incident-night-hit-area', 'incident-night-marker'];
    }
    const layers = ['parliament-fill'];
    if (showFullMapIssueBars) {
      layers.push('issue-area-column');
    }
    if (isHistoricalMode) {
      layers.push('historical-issue-area-column');
      if (isHistoricalLanternZoom) {
        layers.push(
          'historical-issue-lantern-shadow',
          'historical-issue-lantern-base',
          'historical-issue-lantern-pole',
          'historical-issue-lantern-collar',
          'historical-issue-lantern-arm',
          'historical-issue-lantern-head',
          'historical-issue-lantern-glass'
        );
      }
    }
    if (focusedIssueAreaGeoJson.features.length > 0) {
      layers.push('focused-issue-area-fill');
    }
    if (!usesHistoricalSnapshot && isFullMapLanternZoom) {
      layers.push(...LANTERN_INTERACTION_LAYER_IDS);
    }
    return layers;
  }, [focusedIssueAreaGeoJson, isHistoricalLanternZoom, isHistoricalMode, isIncidentMode, isFullMapLanternZoom, showFullMapIssueBars, usesHistoricalSnapshot]);

  const queryInteractiveFeatures = useCallback((event, forHover = false) => {
    const map = event.target;
    if (!map || !event.point) return [];

    // For hover, skip the expensive 3D fill-extrusion layers to maintain 60FPS
    const layersToQuery = forHover
      ? interactiveLayerIds.filter(id => !id.startsWith('lantern-3d-'))
      : interactiveLayerIds;

    const availableLayers = layersToQuery.filter((layerId) => map.getLayer(layerId));
    if (!availableLayers.length) return [];
    const radius = isHistoricalMode || isIncidentMode ? 8 : 3;
    const box = [
      [event.point.x - radius, event.point.y - radius],
      [event.point.x + radius, event.point.y + radius],
    ];
    return map.queryRenderedFeatures(box, { layers: availableLayers });
  }, [interactiveLayerIds, isHistoricalMode, isIncidentMode]);

  // A pointer press lands before the click, and on touch there is no hover
  // pass at all. Warming the parliament under the pointer here means the
  // selection usually finds its snapshot already cached instead of opening on
  // an empty map.
  const prefetchParliamentAtPointer = useCallback((event) => {
    if (isIncidentMode) return;
    const parliamentFeature = queryInteractiveFeatures(event, true)
      .find((feature) => feature.layer?.id === 'parliament-fill');
    if (!parliamentFeature) return;
    const parliamentKey = normalizeName(getParliamentName(parliamentFeature));
    if (!parliaments.some((parliament) => parliament.key === parliamentKey)) return;
    void prefetchMapDetailOverview(queryClient, parliamentKey);
  }, [isIncidentMode, parliaments, queryClient, queryInteractiveFeatures]);

  const onMouseMove = useCallback((e) => {
    if (
      wheelActiveRef.current
      || mapMovingRef.current
      || e.target?.isMoving?.()
      || e.target?.isZooming?.()
      || e.target?.isRotating?.()
    ) return;
    const canvas = e.target?.getCanvas?.();
    if (!canvas) return;
    if (hoverFrameRef.current) return;
    const pointerPoint = e.point ? { x: e.point.x, y: e.point.y } : null;
    hoverFrameRef.current = requestAnimationFrame(() => {
      hoverFrameRef.current = 0;

      // Instantly move an already-visible tooltip without reconciling React on
      // every pointer frame. Feature hit-testing remains throttled below.
      if (
        (hoveredIssueAreaKeyRef.current || hoveredIncidentFeatureKeyRef.current)
        && pointerPoint
      ) {
        mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
        mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
      }

      // Pointer hit-testing does not need display-frame frequency. Keeping it
      // near 12fps preserves a responsive cursor while leaving more main-thread
      // time for Mapbox camera rendering.
      const now = performance.now();
      if (now - lastHoverQueryTimeRef.current < 80) return;
      lastHoverQueryTimeRef.current = now;

      const features = queryInteractiveFeatures(e, true);
      const nextCursor = features.length ? 'pointer' : '';
      if (canvas.style.cursor !== nextCursor) canvas.style.cursor = nextCursor;

      // A direct map click does not pass through the sidebar's hover handler.
      // Start loading a parliament as soon as its boundary is under the
      // pointer, so the complete node set is commonly ready by the click.
      if (!isIncidentMode) {
        const parliamentFeature = features.find((feature) => feature.layer?.id === 'parliament-fill');
        if (parliamentFeature) {
          const parliamentKey = normalizeName(getParliamentName(parliamentFeature));
          if (parliaments.some((parliament) => parliament.key === parliamentKey)) {
            void prefetchMapDetailOverview(queryClient, parliamentKey);
          }
        }
      }

      const incidentFeature = isIncidentMode ? features.find((feature) => (
        feature.properties?.cluster
        || feature.properties?.marker_kind === 'incident_group'
        || feature.properties?.marker_kind === 'incident_lantern'
        || feature.properties?.kind === 'incident_group'
        || feature.properties?.kind === 'incident_lantern'
        || feature.properties?.asset_id
      )) : null;
      const issueAreaFeature = !incidentFeature && features.find((feature) => (
        feature.layer.id === 'issue-area-column'
        || feature.layer.id === 'historical-issue-area-column'
        || feature.layer.id === 'focused-issue-area-fill'
      ));

      if (
        pointerPoint
        && (
          (!hoveredIssueAreaKeyRef.current && issueAreaFeature)
          || (!hoveredIncidentFeatureKeyRef.current && incidentFeature)
        )
      ) {
        mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
        mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
      }

      const incidentProperties = incidentFeature?.properties || {};
      const nextIncidentHoverKey = incidentFeature ? [
        incidentProperties.cluster ? 'cluster' : (incidentProperties.marker_kind || incidentProperties.kind),
        incidentProperties.cluster_id ?? incidentProperties.incident_id ?? '',
        incidentProperties.asset_id ?? '',
      ].join(':') : '';
      if (hoveredIncidentFeatureKeyRef.current !== nextIncidentHoverKey) {
        hoveredIncidentFeatureKeyRef.current = nextIncidentHoverKey;
        incidentMapTooltipRef.current?.update(
          incidentFeature ? {
            type: 'Feature',
            geometry: incidentFeature.geometry,
            properties: {
              ...incidentProperties,
              kind: incidentProperties.cluster
                ? 'cluster'
                : (incidentProperties.marker_kind || incidentProperties.kind),
            },
          } : null,
          incidentFeature && pointerPoint ? pointerPoint : null
        );
      }

      const nextHoverKey = getIssueAreaFeatureKey(issueAreaFeature);
      if (hoveredIssueAreaKeyRef.current !== nextHoverKey) {
        hoveredIssueAreaKeyRef.current = nextHoverKey;
        const feature = issueAreaFeature ? {
          type: 'Feature',
          geometry: issueAreaFeature.geometry,
          properties: issueAreaFeature.properties,
        } : null;

        issueAreaTooltipRef.current?.update(feature, issueAreaFeature && pointerPoint ? pointerPoint : null);
        if (mapRef.current) {
          const source = mapRef.current.getSource('issue-area-hover-source');
          if (source) source.setData(feature ? { type: 'FeatureCollection', features: [feature] } : emptyFeatureCollection);
        }
      }
    });
  }, [isIncidentMode, parliaments, queryClient, queryInteractiveFeatures]);

  const suspendCameraHeavyLayers = useCallback((map) => {
    if (!map?.getStyle) return;
    if (cameraLayerRestoreTimerRef.current) {
      window.clearTimeout(cameraLayerRestoreTimerRef.current);
      cameraLayerRestoreTimerRef.current = null;
    }
    const savedVisibility = cameraLayerVisibilityRef.current;
    map.getStyle()?.layers?.forEach((layer) => {
      if (!isCameraHeavyLayer(layer.id) || savedVisibility.has(layer.id)) return;
      try {
        savedVisibility.set(
          layer.id,
          map.getLayoutProperty(layer.id, 'visibility') || 'visible'
        );
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } catch (_) {
        savedVisibility.delete(layer.id);
      }
    });
  }, []);

  const resumeCameraHeavyLayers = useCallback((map) => {
    if (cameraLayerRestoreTimerRef.current) {
      window.clearTimeout(cameraLayerRestoreTimerRef.current);
    }
    cameraLayerRestoreTimerRef.current = window.setTimeout(() => {
      cameraLayerRestoreTimerRef.current = null;
      if (map?.isMoving?.()) return;
      cameraLayerVisibilityRef.current.forEach((visibility, layerId) => {
        try {
          if (map.getLayer(layerId)) {
            map.setLayoutProperty(layerId, 'visibility', visibility);
          }
        } catch (_) {
          // A style switch may replace a saved layer before restoration.
        }
      });
      cameraLayerVisibilityRef.current.clear();
    }, 80);
  }, []);

  const syncFullMapZoomMode = useCallback((map) => {
    if (usesHistoricalSnapshot) return;
    const camera = map?.getZoom ? map : map?.target;
    const zoom = Number(camera?.getZoom?.() ?? KL_CENTER.zoom);
    const nextIsLanternZoom = zoom >= FULL_MAP_LANTERN_ZOOM - 0.35;
    const shouldEnter = zoom >= FULL_MAP_LANTERN_ZOOM;
    const shouldStay = zoomModeRef.current && nextIsLanternZoom;
    const next = shouldEnter || shouldStay;
    if (zoomModeRef.current !== next) {
      zoomModeRef.current = next;
      startTransition(() => {
        setIsFullMapLanternZoom(next);
      });
    }
  }, [usesHistoricalSnapshot]);

  const syncLive3dZoomMode = useCallback((map) => {
    if (usesHistoricalSnapshot) return;
    const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
    const shouldEnter = zoom >= LIVE_3D_LANTERN_MIN_ZOOM;
    const shouldStay = (
      live3dZoomModeRef.current
      && zoom >= LIVE_3D_LANTERN_MIN_ZOOM - 0.35
    );
    const next = shouldEnter || shouldStay;
    if (live3dZoomModeRef.current !== next) {
      live3dZoomModeRef.current = next;
      startTransition(() => {
        setIsLive3dLanternZoom(next);
      });
    }
  }, [usesHistoricalSnapshot]);

  // Historical mode keeps its own threshold: below it the map shows aggregate
  // issue columns, above it every lantern is drawn as a 3D pole.
  const syncHistoricalLanternZoomMode = useCallback((map) => {
    if (!isHistoricalMode) return;
    const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
    const shouldEnter = zoom >= HISTORICAL_LANTERN_MIN_ZOOM;
    const shouldStay = (
      historicalLanternZoomModeRef.current
      && zoom >= HISTORICAL_LANTERN_MIN_ZOOM - 0.35
    );
    const next = shouldEnter || shouldStay;
    if (historicalLanternZoomModeRef.current !== next) {
      historicalLanternZoomModeRef.current = next;
      startTransition(() => {
        setIsHistoricalLanternZoom(next);
      });
    }
  }, [isHistoricalMode]);

  // Entering/leaving the historical timeline does not move the camera, so the
  // gate has to be evaluated against the zoom the map already sits at.
  useEffect(() => {
    if (!isHistoricalMode) return;
    syncHistoricalLanternZoomMode(mapRef.current);
  }, [isHistoricalMode, syncHistoricalLanternZoomMode]);

  const handleMoveStart = useCallback((event) => {
    mapMovingRef.current = true;
    suspendCameraHeavyLayers(event?.target);
    const canvas = event?.target?.getCanvas?.();
    if (canvas?.style.cursor) canvas.style.cursor = '';
    if (heartbeatCommitTimerRef.current) {
      window.clearTimeout(heartbeatCommitTimerRef.current);
      heartbeatCommitTimerRef.current = null;
      pendingHeartbeatsRef.current = latestHeartbeatSnapshotRef.current;
    }
    clearIssueAreaHover();
    clearIncidentMapHover();
    cancelCameraSettle();
    mapShellRef.current?.classList.add('map-camera-moving');
  }, [cancelCameraSettle, clearIncidentMapHover, clearIssueAreaHover, suspendCameraHeavyLayers]);

  const handleMove = useCallback(() => {
    // Keep handleMove completely free of React state updates during active dragging/zooming
    // All viewport synchronizations run cleanly on camera settle (handleMoveEnd)
  }, []);

  const handleMoveEnd = useCallback((event) => {
    cancelCameraSettle();
    const map = event.target;
    let settled = false;
    const hasDeferredCameraCommit = Boolean(
      pendingParliamentSelectionRef.current
      || pendingLanternNavigationRef.current
    );
    if (!hasDeferredCameraCommit) {
      // Ordinary drags should look responsive as soon as the pointer is
      // released; data/viewport work can still wait for Mapbox idle below.
      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
      setParliamentFlightActive(false);
    }

    const finishCameraSettle = () => {
      if (settled) return;
      settled = true;
      cancelCameraSettle();

      syncFullMapZoomMode(event.target);
      syncLive3dZoomMode(event.target);
      syncHistoricalLanternZoomMode(event.target);
      if (live3dZoomModeRef.current) {
        syncDetailedViewportBounds(event.target);
      }

      const pendingSelection = pendingParliamentSelectionRef.current;
      if (pendingSelection) {
        pendingParliamentSelectionRef.current = null;
        if (parliamentSelectionFrameRef.current) {
          window.clearTimeout(parliamentSelectionFrameRef.current);
          parliamentSelectionFrameRef.current = 0;
        }
        pendingSelection.apply();
      }

      commitPendingLanternNavigation();
      const pendingHeartbeats = pendingHeartbeatsRef.current;
      pendingHeartbeatsRef.current = null;
      const pendingOverview = pendingOverviewRef.current;
      if (pendingOverview) {
        pendingOverviewRef.current = null;
        commitOverviewSnapshotForScope(pendingOverview);
      }

      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
      setParliamentFlightActive(false);
      resumeCameraHeavyLayers(map);
      if (pendingHeartbeats) queueHeartbeatSnapshot(pendingHeartbeats);
    };

    if (isHistoricalMode) syncHistoricalViewport(map);
    // `idle` means visible tiles and label placement are complete. A bounded
    // fallback prevents a slow/missing tile from delaying interaction.
    const idleHandler = () => finishCameraSettle();
    cameraIdleListenerRef.current = { map, handler: idleHandler };
    map.once('idle', idleHandler);
    cameraSettleTimerRef.current = window.setTimeout(
      finishCameraSettle,
      CAMERA_IDLE_FALLBACK_MS
    );
  }, [
    cancelCameraSettle,
    commitOverviewSnapshotForScope,
    commitPendingLanternNavigation,
    isHistoricalMode,
    queueHeartbeatSnapshot,
    resumeCameraHeavyLayers,
    syncDetailedViewportBounds,
    syncFullMapZoomMode,
    syncHistoricalLanternZoomMode,
    syncHistoricalViewport,
    syncLive3dZoomMode,
  ]);

  useEffect(() => () => {
    if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
    if (parliamentSelectionFrameRef.current) window.clearTimeout(parliamentSelectionFrameRef.current);
    if (pendingParliamentCameraFallbackRef.current) window.clearTimeout(pendingParliamentCameraFallbackRef.current);
    if (parliamentLanternRevealTimerRef.current) window.clearTimeout(parliamentLanternRevealTimerRef.current);
    if (resetCommitFrameRef.current) window.cancelAnimationFrame(resetCommitFrameRef.current);
    if (resetSourceCleanupRef.current) {
      const pendingCleanup = resetSourceCleanupRef.current;
      if (pendingCleanup.type === 'idle') window.cancelIdleCallback(pendingCleanup.id);
      else window.clearTimeout(pendingCleanup.id);
    }
    if (lanternNavigationTimerRef.current) window.clearTimeout(lanternNavigationTimerRef.current);
    if (heartbeatCommitTimerRef.current) window.clearTimeout(heartbeatCommitTimerRef.current);
    if (wheelTimeoutRef.current) window.clearTimeout(wheelTimeoutRef.current);
    if (cameraLayerRestoreTimerRef.current) window.clearTimeout(cameraLayerRestoreTimerRef.current);
    cancelPendingGroupSelectionCommit();
    rightClickMoveCleanupRef.current?.();
    cancelCameraSettle();
    pendingParliamentSelectionRef.current = null;
    pendingLanternNavigationRef.current = null;
    pendingHeartbeatsRef.current = null;
    cameraLayerVisibilityRef.current.clear();
  }, [cancelCameraSettle, cancelPendingGroupSelectionCommit]);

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

      <div className="absolute inset-0 z-0 bg-[#15191f]">
        {/* No `key` here on purpose. Keying this on the style made a theme
            change unmount and rebuild the entire Mapbox instance -- new WebGL
            context, every source re-uploaded, the whole lantern collection
            re-serialized -- when all that was needed was setStyle, which
            react-map-gl does for a changed `mapStyle` prop. Its <Source> and
            <Layer> children re-add themselves on styledata, and
            applyBasemapStyleOverrides re-runs on style.load. */}
        <Map
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          reuseMaps
          precompilePrograms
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
          onMove={handleMove}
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
            if (!initialCameraAppliedRef.current) {
              initialCameraAppliedRef.current = true;
              const center = map.getCenter();
              const needsDefaultCamera = (
                Math.abs(center.lng - KL_CENTER.longitude) > 0.0001
                || Math.abs(center.lat - KL_CENTER.latitude) > 0.0001
                || Math.abs(map.getZoom() - KL_CENTER.zoom) > 0.01
                || Math.abs(map.getPitch() - KL_CENTER.pitch) > 0.1
                || Math.abs(map.getBearing() - KL_CENTER.bearing) > 0.1
              );
              if (needsDefaultCamera) map.jumpTo(FULL_MAP_CAMERA_OPTIONS);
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
            if (!features.length) {
              if (isIncidentMode) {
                incidentNight.setSelectedId(null);
                clearIncidentMapHover();
              }
              return;
            }

            const incidentNightFeature = isIncidentMode ? features.find((feature) => (
              feature.properties?.marker_kind === 'incident_lantern'
            )) : null;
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
                      16
                    ),
                    duration: 700,
                    essential: true,
                  });
                });
              }
              return;
            }

            if (isIncidentMode) {
              incidentNight.setSelectedId(null);
              clearIncidentMapHover();
              return;
            }

            const historicalLanternFeature = features.find(f => String(f.layer.id || '').startsWith('historical-issue-lantern-'));
            if (historicalLanternFeature) {
              const props = historicalLanternFeature.properties || {};
              // The clicked polygon only carries the map-facing subset; the
              // record already merges the hour snapshot's full telemetry.
              const identity = String(props.id || props.lantern_id || props.node_id || '');
              openHistoricalLanternDetails(
                historicalRecordByIdentity.get(identity) || props
              );
              return;
            }

            const historicalFeature = features.find(f => f.layer.id === 'historical-issue-area-column');
            if (historicalFeature) {
              selectIssueArea(historicalFeature.properties);
              return;
            }

            const issueAreaFeature = features.find(f => f.layer.id === 'issue-area-column');
            if (issueAreaFeature) {
              selectIssueArea(issueAreaFeature.properties);
              return;
            }

            const allowLanternSelection = Boolean(isFullMapLanternZoom);
            const lanternFeature = allowLanternSelection
              ? features.find(f => LANTERN_INTERACTION_LAYER_IDS.includes(f.layer.id))
              : null;

            if (lanternFeature) {
              const featureIdentity = String(lanternFeature.properties?.identity || '');
              const nodeIndex = lanternFeature.properties.array_index;
              const node = displayedMapLanternByFeatureId.get(featureIdentity)
                || displayedMapLanterns[nodeIndex];
              // Already down at pole level, so the clicked lantern is on screen:
              // select it in place and leave the camera exactly where the
              // operator put it. Higher up the poles are still points/clusters,
              // where the fly-to is a genuine navigation and stays enabled.
              if (node) openLanternDetails(node, { keepCamera: isAtLanternPoleZoom(e.target) });
              return;
            }

            const parliamentFeature = features.find(f => f.layer.id === 'parliament-fill');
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
              const p = parliaments.find(item => item.key === key);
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

          {isSatelliteBasemap && (
            <Layer
              id="flat-buildings-2d"
              source="composite"
              source-layer="building"
              type="fill"
              minzoom={15}
              paint={{
                'fill-color': isBasemapDark ? '#111622' : '#e2e8f0',
                'fill-opacity': isBasemapDark ? 0.85 : 0.75,
                'fill-outline-color': isBasemapDark ? '#1e293b' : '#cbd5e1'
              }}
            />
          )}

          {/* The source stays mounted in both themes and the LAYER is what
              the theme hides. Gating the <Source> on the theme unmounted it
              on every toggle, which re-uploaded the whole road network -- the
              kind of work this change exists to stop. The glow itself is a
              dark-map device and is still dark-only. */}
          {roadsGeoJson && (
            <Source id="road-network" type="geojson" data={roadsGeoJson}>
              <Layer
                id="road-glow"
                type="line"
                maxzoom={17}
                layout={{ visibility: isBasemapDark ? 'visible' : 'none' }}
                paint={{
                  'line-color': '#0ea5e9',
                  'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 1],
                  'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 2, 15, 0.5],
                  'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 0.15]
                }}
              />
            </Source>
          )}

          <BoundaryLayers
            geoJsonData={geoJsonData}
            isDarkMode={isBasemapDark}
            parliamentLabelsGeoJson={parliamentLabelsGeoJson}
            selectedParliament={visualSelectedParliament}
          />

          {focusedIssueAreaGeoJson.features.length > 0 && (
            <Source id="focused-issue-area" type="geojson" data={focusedIssueAreaGeoJson}>
              <Layer
                id="focused-issue-area-fill"
                type="fill"
                paint={{
                  'fill-color': '#2dd4bf',
                  'fill-opacity': isBasemapDark ? 0.24 : 0.18,
                }}
              />
              <Layer
                id="focused-issue-area-outline"
                type="line"
                paint={{
                  'line-color': '#67e8f9',
                  'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 16, 4],
                  'line-opacity': 0.9,
                }}
              />
            </Source>
          )}

          {resolvedMapFocus &&
            resolvedMapFocus.kind !== 'blackout_group' &&
            isFullMapLanternZoom &&
            Number.isFinite(Number(resolvedMapFocus.latitude)) &&
            Number.isFinite(Number(resolvedMapFocus.longitude)) && (
              <Marker
                longitude={Number(resolvedMapFocus.longitude)}
                latitude={Number(resolvedMapFocus.latitude)}
                anchor="bottom"
              >
                <div className="group flex -translate-y-1 flex-col items-center">
                  <div className="mb-1 max-w-[220px] rounded-xl border border-cyan-300/40 bg-slate-950/95 px-3 py-2 text-center text-[10px] font-black text-white shadow-xl backdrop-blur">
                    <div className="truncate">{resolvedMapFocus.label || resolvedMapFocus.title || 'Maintenance location'}</div>
                    <div className="mt-0.5 font-mono text-[9px] font-semibold text-cyan-300">
                      {Number(resolvedMapFocus.latitude).toFixed(6)}, {Number(resolvedMapFocus.longitude).toFixed(6)}
                    </div>
                    <div className="mt-1 text-[8px] font-black uppercase tracking-wide text-emerald-300">
                      {resolvedMapFocus.usesLivePosition ? 'Live lantern position' : 'Inventory position'}
                    </div>
                  </div>
                  <div className="relative grid h-10 w-10 place-items-center rounded-full border-4 border-white bg-cyan-500 shadow-xl shadow-cyan-500/40">
                    <span className="absolute h-10 w-10 animate-ping rounded-full bg-cyan-400/40" />
                    <MapPin className="relative h-5 w-5 text-slate-950" />
                  </div>
                </div>
              </Marker>
            )}

          {showLiveIssueColumns && (
            <IssueAreaLayers
              data={issueAreaGeoJson}
              isDarkMode={isBasemapDark}
              // The cap is also the fade: IssueAreaLayers ramps opacity to 0
              // over the 0.3 below this zoom, so the columns dissolve exactly
              // as the lanterns inside them come up.
              maxZoom={FULL_MAP_LANTERN_ZOOM}
            />
          )}

          {isIncidentMode && (
            <Source
              id="incident-night-source"
              type="geojson"
              data={incidentNight.geoJson}
              buffer={32}
            >
              {/* Invisible hit area keeps small pins easy to click. */}
              <Layer
                id="incident-night-hit-area"
                type="circle"
                paint={{
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 7, 16, 13, 19, 17],
                  'circle-color': '#000000',
                  'circle-opacity': 0.01,
                }}
              />
              {/* One marker per lantern — never clustered. */}
              <Layer
                id="incident-night-marker"
                type="symbol"
                layout={{
                  'icon-image': ['get', 'pin'],
                  // The selected marker grows instead of gaining a ring. The
                  // zoom curve has to stay top-level, so the selection branch
                  // lives in each interpolate output rather than wrapping it.
                  'icon-size': [
                    'interpolate', ['linear'], ['zoom'],
                    10, ['case', ['boolean', ['get', 'selected'], false], 0.57, 0.42],
                    13, ['case', ['boolean', ['get', 'selected'], false], 0.78, 0.58],
                    15.5, ['case', ['boolean', ['get', 'selected'], false], 1.08, 0.8],
                    18, ['case', ['boolean', ['get', 'selected'], false], 1.35, 1],
                  ],
                  'icon-anchor': 'bottom',
                  'icon-allow-overlap': true,
                  'icon-ignore-placement': true,
                  'symbol-sort-key': [
                    'case',
                    ['boolean', ['get', 'selected'], false], 0,
                    ['boolean', ['get', 'repeated'], false], 1,
                    ['==', ['get', 'status'], 'affected'], 2,
                    3,
                  ],
                }}
              />
              <Layer
                id="incident-night-label"
                type="symbol"
                minzoom={17.2}
                layout={{
                  'text-field': ['get', 'lantern_id'],
                  'text-size': 9,
                  'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'],
                  'text-offset': [0, 0.7],
                  'text-anchor': 'top',
                  'text-optional': true,
                  'text-padding': 8,
                }}
                paint={{
                  'text-color': '#e2e8f0',
                  'text-halo-color': '#0f172a',
                  'text-halo-width': 1.5,
                }}
              />
            </Source>
          )}

          {isHistoricalMode && (
            <Source id="historical-issue-area-source" type="geojson" data={historicalIssueAreaGeoJson}>
              <Layer
                id="historical-issue-area-column"
                type="fill-extrusion"
                minzoom={1}
                // Overlap the lantern range slightly so a zoom settle never
                // leaves a one-frame gap between aggregate bars and 3D models.
                maxzoom={HISTORICAL_LANTERN_MIN_ZOOM + 0.5}
                paint={{
                  'fill-extrusion-color': ['coalesce', ['get', 'color'], '#f97316'],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': isBasemapDark ? 0.78 : 0.68,
                  'fill-extrusion-vertical-gradient': true,
                }}
              />
            </Source>
          )}

          {isHistoricalMode && historicalIssueLantern3dGeoJson.features.length > 0 && (
            <Source
              id="historical-issue-lantern-shadow-source"
              type="geojson"
              data={historicalIssueLanternShadowGeoJson}
              buffer={0}
            >
              <Layer
                id="historical-issue-lantern-shadow"
                type="circle"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                paint={{
                  'circle-color': ['coalesce', ['get', 'color'], '#f97316'],
                  'circle-radius': [
                    'interpolate', ['linear'], ['zoom'],
                    15, 8,
                    17, 14,
                    18.5, 22,
                    20, 30,
                  ],
                  'circle-blur': 0.38,
                  'circle-opacity': [
                    'interpolate', ['linear'], ['zoom'],
                    15, 0.28,
                    17, 0.38,
                    18.5, 0.46,
                    20, 0.38,
                  ],
                  'circle-stroke-color': '#020617',
                  'circle-stroke-width': 1.5,
                  'circle-stroke-opacity': 0.5,
                  'circle-pitch-alignment': 'map',
                  'circle-pitch-scale': 'map',
                }}
              />
            </Source>
          )}

          {isHistoricalMode && historicalIssueLantern3dGeoJson.features.length > 0 && (
            <Source id="historical-issue-lantern-3d-source" type="geojson" data={historicalIssueLantern3dGeoJson} buffer={0}>
              <Layer
                id="historical-issue-lantern-base"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'base']}
                paint={{
                  'fill-extrusion-color': isBasemapDark ? '#a3a3a3' : '#737373',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-pole"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'pole']}
                paint={{
                  // Only faults reach this layer, so the pole is the one
                  // neutral the live model paints a fault's pole. It is a
                  // literal rather than the shared expression because these
                  // features carry the historical taxonomy's raw `status`,
                  // not the live map's ON/OFF/FAULT projection.
                  'fill-extrusion-color': '#94a3b8',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-collar"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'top-collar']}
                paint={{
                  'fill-extrusion-color': isBasemapDark ? '#94a3b8' : '#64748b',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-arm"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'arm']}
                paint={{
                  'fill-extrusion-color': isBasemapDark ? '#94a3b8' : '#64748b',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-head"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'lamp-head']}
                paint={{
                  // Only faults reach this layer, so the head carries the
                  // fault category colour; the pole itself stays identical to
                  // the live model.
                  'fill-extrusion-color': ['coalesce', ['get', 'color'], '#e11d48'],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-glass"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
                filter={['==', ['get', 'part'], 'lamp-glass']}
                paint={{
                  'fill-extrusion-color': ['coalesce', ['get', 'color'], '#ff4d61'],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 0.9,
                }}
              />
            </Source>
          )}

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
            />
          )}

        </Map>
      </div>

      <div className="map-camera-vignette pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {/* The scoped snapshot is several MB and takes seconds; until it lands
          the only points on screen are this area's faults. Say so, with both
          numbers, so a partial map is never mistaken for a finished one. */}
      {isParliamentNetworkPartial && (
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
        <IssueAreaTooltip
          ref={issueAreaTooltipRef}
          variant={focusedIssueArea ? 'focus' : 'bar'}
        />
      )}

      {isIncidentMode && <IncidentMapTooltip ref={incidentMapTooltipRef} />}


      {/* ---------------------------------------------------------------
          LEFT = WHERE. One geographic navigator per mode, same shell.
          --------------------------------------------------------------- */}
      {!usesHistoricalSnapshot && (
        <CoverageNavigator
          activeIssueColorFilter={activeIssueColorFilter}
          bottomInset={sidePanelBottomInset}
          isLiveDataLoading={isLiveOverviewPending}
          changeMapType={changeMapType}
          fullMapLanternDisplayMode={fullMapLanternDisplayMode}
          fullMapLanternModeVisible={!usesHistoricalSnapshot && isFullMapLanternDetailScope}
          onFullMapLanternModeToggle={() => {
            startTransition(() => {
              setFullMapLanternDisplayMode((current) => (
                current === 'issues' ? 'all' : 'issues'
              ));
              setSelectedMapStatuses([]);
              setSelectedFreshness(null);
              setSelectedWarning(null);
            });
          }}
          resetSelection={resetSelection}
          setActiveIssueColorFilter={setActiveIssueColorFilter}
          mapType={mapType}
          filteredParliaments={filteredParliaments}
          getGroupName={getGroupName}
          getLanternDisplayId={getLanternDisplayId}
          getLanternStateInfo={getMapDisplayStateInfo}
          getStateBadgeClass={getStateBadgeClass}
          onBackToAreas={returnToAllAreas}
          onOpenLanternDetails={openLanternDetails}
          parliaments={parliaments}
          prefetchParliament={prefetchParliament}
          isLiveDataRefreshing={isLiveOverviewFetching && !isLiveOverviewPending}
          liveSnapshotAt={overviewSummary.evaluated_at || null}
          searchQuery={searchQuery}
          searchResults={searchResults}
          selectedGroup={selectedGroup}
          selectedParliament={selectedParliament}
          selectedParliamentData={selectedParliamentData}
          selectedParliamentGroups={selectedParliamentGroups}
          selectGroup={selectGroup}
          selectParliament={selectParliament}
          setSearchQuery={setSearchQuery}
          setShowZonesPanel={setShowZonesPanel}
          showZonesPanel={showZonesPanel}
        />
      )}

      {/* ---------------------------------------------------------------
          RIGHT = WHAT'S HAPPENING. Summary, legend and filters.
          --------------------------------------------------------------- */}
      {!usesHistoricalSnapshot && (
        <MapDataPanel
          blackoutGroups={blackoutGroups}
          bottomInset={sidePanelBottomInset}
          criticalAlerts={criticalAlerts}
          flyToPoint={flyToPoint}
          focusDevices={focusDevices}
          formatRelativeTime={formatRelativeTime}
          getGroupName={getGroupName}
          getIncidentAge={getIncidentAge}
          getIncidentTargetName={getIncidentTargetName}
          getIncidentTone={getIncidentTone}
          isDeviceInGroup={isDeviceInGroup}
          getLanternDisplayId={getLanternDisplayId}
          getLanternStateInfo={getMapDisplayStateInfo}
          getStateBadgeClass={getStateBadgeClass}
          getStateDotClass={getStateDotClass}
          activeStatusFilterLabel={activeStatusFilterLabel}
          onClearStatusFilter={() => {
            setSelectedMapStatuses([]);
            setSelectedOffReason(null);
            setSelectedFreshness(null);
            setSelectedWarning(null);
          }}
          lanternListRows={lanternListRows}
          onClearBlackoutSelection={clearBlackoutSelection}
          onClearLanternSelection={clearLanternSelection}
          onSelectAffectedParliament={selectParliamentForAffectedDevices}
          onShowLanternList={fitToSelectedParliament}
          onOpenLanternDetails={openLanternDetails}
          onHoverLantern={setHoveredNode}
          openDataSections={openDataSections}
          overviewSummary={overviewSummary}
          roadImpacts={roadImpacts}
          selectedAffectedRoad={selectedAffectedRoad}
          selectedAffectedStatus={selectedAffectedStatus}
          selectedGroup={selectedGroup}
          selectedParliamentData={selectedParliamentData}
          setOpenDataSections={setOpenDataSections}
          setSelectedAffectedRoad={setSelectedAffectedRoad}
          setSelectedAffectedStatus={setSelectedAffectedStatus}
          setSelectedGroup={setSelectedGroup}
          selectedMapStatuses={selectedMapStatuses}
          setSelectedMapStatuses={setSelectedMapStatuses}
          selectedOffReason={activeOffReason}
          setSelectedOffReason={setSelectedOffReason}
          selectedFreshness={selectedFreshness}
          selectedWarning={selectedWarning}
          setSelectedWarning={setSelectedWarning}
          setSelectedFreshness={setSelectedFreshness}
          onIssueFilterChange={changeIssueFilter}
          isLiveDataLoading={isLiveOverviewPending}
          isOpen={showContextPanel}
          onOpen={() => setShowContextPanel(true)}
          onClose={() => setShowContextPanel(false)}
          stats={stats}
          visibleLanterns={panelLanterns}
        />
      )}

      {isHistoricalMode && (
        <Suspense fallback={(
          <>
            <MapPanelSkeleton side="left" title="Select Area" bottomInset={sidePanelBottomInset} />
            <MapPanelSkeleton side="right" title="Historical Filters" bottomInset={sidePanelBottomInset} rows={7} />
          </>
        )}>
          <HistoricalCoverageNavigator
            historicalDate={historicalDate}
            historicalHour={historicalHour}
            historicalMinute={historicalMinute}
            commitHistoricalHour={commitHistoricalHour}
            historicalMapBaseParams={historicalMapBaseParams}
            isSnapshotPending={historicalMapQuery.isPending}
            isSnapshotFetching={historicalMapQuery.isFetching}
            affectedLanterns={historicalAffectedLanterns}
            areaBars={historicalIssueAreaGeoJson.features.length}
            snapshotMode={historicalMapQuery.data?.mode}
            parliaments={parliaments}
            selectedParliament={selectedParliament}
            selectParliament={selectParliament}
            groupHierarchy={historicalGroupHierarchy}
            selectedGroup={selectedHistoricalGroup}
            selectGroup={selectHistoricalGroup}
            showZonesPanel={showZonesPanel}
            setShowZonesPanel={setShowZonesPanel}
            showContextPanel={showContextPanel}
            setShowContextPanel={setShowContextPanel}
            bottomInset={sidePanelBottomInset}
            selectedFaultType={selectedHistoricalFaultType}
            setSelectedFaultType={setSelectedHistoricalFaultType}
          />
        </Suspense>
      )}

      {isIncidentMode && (
        <>
          <Suspense fallback={<MapPanelSkeleton side="left" title="Select Area" bottomInset={sidePanelBottomInset} />}>
            <IncidentNightNavigator
              date={incidentDate}
              hierarchy={incidentNight.hierarchy}
              filters={incidentNight.filters}
              onFilterChange={(nextFilters) => {
                startTransition(() => incidentNight.setFilters(nextFilters));
                clearIncidentMapHover();
              }}
              selection={incidentNight.selection}
              onSelectParliament={(parliament) => {
                startTransition(() => incidentNight.selectParliament(parliament));
                clearIncidentMapHover();
                if (!parliament) {
                  // The same default camera every mode switch lands on, and
                  // the one the live map's own deselect uses. fitToAllLanterns
                  // fits KL_DEFAULT_BOUNDS instead -- about z11.35 against
                  // z12.18 -- and it fits against the live padding, so with
                  // both side panels open it pulled back further still. That
                  // is why leaving an area here dropped the city to a speck
                  // while leaving one in Live did not.
                  resetToDefaultCamera(650);
                  return;
                }
                focusIncidentNight(incidentNight.night.records.filter(
                  (record) => record.parliament === parliament
                ));
              }}
              onSelectGroup={(groupId) => {
                startTransition(() => incidentNight.selectGroup(groupId));
                clearIncidentMapHover();
                if (!groupId) return;
                focusIncidentNight(incidentNight.night.records.filter((record) => (
                  record.group_id === groupId
                  && record.parliament === incidentNight.selection.parliament
                )));
              }}
              isLoading={incidentNight.isLoading}
              isOpen={showZonesPanel}
              onOpen={() => setShowZonesPanel(true)}
              onClose={() => setShowZonesPanel(false)}
              bottomInset={sidePanelBottomInset}
            />
          </Suspense>

          <IncidentNightSummaryPanel
            date={incidentDate}
            setDate={(date) => {
              setIncidentDate(date);
              incidentNight.reset();
            }}
            maxDate={formatMalaysiaDateInput(new Date())}
            lens={incidentNight.lens}
            onLensChange={(nextLens) => {
              if (nextLens === incidentNight.lens) return;
              startTransition(() => incidentNight.changeLens(nextLens));
              clearIncidentMapHover();
            }}
            summary={incidentNight.summary}
            typeTotals={incidentNight.typeTotals}
            stateTotals={incidentNight.stateTotals}
            filters={incidentNight.filters}
            onFilterChange={(nextFilters) => {
              startTransition(() => incidentNight.setFilters(nextFilters));
              clearIncidentMapHover();
            }}
            isFetching={incidentNight.isFetching}
            hasSelection={Boolean(incidentNight.selectedIncident)}
            isOpen={showContextPanel}
            onOpen={() => setShowContextPanel(true)}
            onClose={() => setShowContextPanel(false)}
            bottomInset={sidePanelBottomInset}
          />
        </>
      )}

      {/* ---------------------------------------------------------------
          BOTTOM = WHEN. The temporal scope for whichever mode has one.
          --------------------------------------------------------------- */}
      {/* ---------------------------------------------------------------
          BOTTOM = the selected object. No mode has a bottom control bar now:
          each one's WHEN lives in its right-hand panel, under that panel's
          filters, so the bottom of the map is reserved for the thing the
          operator selected.
          --------------------------------------------------------------- */}
      {mapTimelineMode === 'live' && selectedNode && (
        <LanternDetailsDrawer
          selectedNode={selectedNodeWithRuleState}
          selectedNodeProfile={selectedNodeProfile}
          selectedNodeProfileError={selectedNodeProfileError}
          selectedNodeHistory={selectedNodeHistory}
          selectedNodeHistoryLoading={selectedNodeHistoryLoading}
          selectedNodeHistoryError={selectedNodeHistoryError}
          isSelmosNode={selectedNodeIsSelmos}
          isExpanded={isLanternDetailExpanded}
          leftPanelOpen={showZonesPanel}
          rightPanelOpen={showContextPanel}
          bottomOffset={bottomDrawerOffset}
          helpers={lanternDetailsHelpers}
          onClose={() => {
            setSelectedNode(null);
            setIsLanternDetailExpanded(false);
          }}
        />
      )}

      {isHistoricalMode && selectedHistoricalLantern && (
        <LanternDetailsDrawer
          selectedNode={selectedHistoricalLantern}
          selectedNodeProfile={null}
          selectedNodeProfileError={null}
          selectedNodeHistory={EMPTY_ARRAY}
          historyContext={historicalDrawerContext}
          isExpanded={isLanternDetailExpanded}
          leftPanelOpen={showZonesPanel}
          rightPanelOpen={showContextPanel}
          bottomOffset={bottomDrawerOffset}
          helpers={lanternDetailsHelpers}
          onClose={() => {
            setSelectedHistoricalLantern(null);
            setIsLanternDetailExpanded(false);
          }}
        />
      )}

      {isIncidentMode && incidentNight.selectedIncident && (
        <Suspense fallback={null}>
          <IncidentNightDetailsPanel
            incident={incidentNight.selectedIncident}
            date={incidentDate}
            onClose={() => incidentNight.setSelectedId(null)}
            onFocusIncident={(incident) => focusIncidentNight([incident])}
            leftPanelOpen={showZonesPanel}
            rightPanelOpen={showContextPanel}
            bottomOffset={bottomDrawerOffset}
          />
        </Suspense>
      )}

      {/* ---------------------------------------------------------------
          HISTORICAL = the WHEN controls. The rail spans the bottom of the map
          and the stepper docks against the right edge, immediately before the
          information panel, so the timeline never competes with the left-hand
          geography or the right-hand counts for space.
          --------------------------------------------------------------- */}
      {isHistoricalMode && (
        <>
          <div
            className={`pointer-events-none absolute z-20 ${mapPanelInsetClass(showZonesPanel, showContextPanel)}`}
            style={{ bottom: MAP_BOTTOM_GUTTER }}
          >
            <div className="pointer-events-auto">
              <HistoricalTimelineRail
                historicalDate={historicalDate}
                historicalHour={historicalHour}
                historicalMinute={historicalMinute}
                stepMinutes={historicalStepMinutes}
                onCommit={commitHistoricalPosition}
                onPrefetch={prefetchHistoricalHours}
                isFetching={historicalMapQuery.isFetching}
              />
            </div>
          </div>

          <div
            className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 ${showContextPanel
              ? 'lg:right-[348px] xl:right-[360px] right-3 sm:right-4'
              : 'lg:right-[68px] xl:right-[72px] right-3 sm:right-4'}`}
          >
            <div className="pointer-events-auto">
              <HistoricalStepNav
                historicalDate={historicalDate}
                historicalHour={historicalHour}
                historicalMinute={historicalMinute}
                stepMinutes={historicalStepMinutes}
                onStepMinutesChange={setHistoricalStepMinutes}
                onCommit={commitHistoricalPosition}
                onPrefetch={prefetchHistoricalHours}
              />
            </div>
          </div>
        </>
      )}

      {/* ---------------------------------------------------------------
          TOP = mode bar. Identical in all three modes.
          --------------------------------------------------------------- */}
      <div className={`pointer-events-none absolute top-3 z-20 flex justify-center text-white ${mapPanelInsetClass(showZonesPanel, showContextPanel)}`}>
        {/*
            A centred column, not just a shrink-wrapped box.

            `w-auto` sizes this to its WIDEST child, which in Historical is the
            date bar. The mode bar is an inline-flex with no alignment of its
            own, so it sat against the left edge of that wider box while the
            date bar centred itself -- two different centre axes, which is what
            read as the date being off-centre. items-center puts both on the
            same one whatever their widths.
        */}
        <div className="pointer-events-auto flex min-w-0 w-auto flex-col items-center">
          <div className="inline-flex h-10 shrink-0 rounded-xl border border-slate-700 bg-slate-900 p-1">
            {[
              ['live', 'Live'],
              ['history', 'Historical'],
              ['incidents', 'Incidents'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onPointerEnter={() => warmTimelineMode(key)}
                onFocus={() => warmTimelineMode(key)}
                onClick={() => {
                  if (mapTimelineMode !== key) {
                    setSelectedNode(null);
                    setIsLanternDetailExpanded(false);
                    if (key === 'incidents') incidentNight.reset();
                    setMapTimelineMode(key);
                    setParliamentVisualTarget(null);
                    setSelectedParliament(null);
                    setSelectedGroup(null);
                    setSelectedAffectedRoad(null);
                    /*
                     * EVERY mode switch lands on the same default full-map
                     * camera: FULL_MAP_CAMERA_OPTIONS, the KL_CENTER framing
                     * first load jumps to and resetSelection returns to. Live,
                     * Historical and Incidents are three views of one city, so
                     * switching between them must not move the ground.
                     *
                     * Two earlier attempts got this wrong and are worth not
                     * repeating. fitToAllLanterns fits the KL_DEFAULT_BOUNDS
                     * box, which is effectively ~z11.35 against z12.18 here --
                     * whichever modes used it opened visibly wider than the
                     * others. Fitting the incident records instead was worse:
                     * two of 4,470 carry (0, 0), so the bounds ran from null
                     * island to Kuala Lumpur and the camera pulled back to the
                     * whole globe.
                     */
                    resetToDefaultCamera(750);
                    if (key === 'history' || key === 'incidents') {
                      syncHistoricalViewport();
                    }
                    // Hourly steps on entry: the granularity the snapshot
                    // itself has, so a press always changes the map.
                    if (key === 'history') {
                      setHistoricalStepMinutes(HISTORICAL_DEFAULT_STEP_MINUTES);
                    }
                  }
                }}
                // Active mode carries the same amber the header's active nav
                // item uses, so "where am I" reads the same in both bars.
                className={`rounded-lg px-4 text-[10px] font-black uppercase tracking-wide transition-all duration-200 ${mapTimelineMode === key
                  ? 'bg-amber-400 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.32)]'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Directly below the Historical tab, as the date is the first
              choice made in this mode. */}
          {isHistoricalMode && (
            <div className="mt-2">
              <HistoricalDateBar
                historicalDate={historicalDate}
                onSelectDate={selectHistoricalDate}
              />
            </div>
          )}
        </div>
      </div>
      {dataError && (
        <div className="absolute left-4 top-[360px] z-30 max-w-[300px] rounded-lg border border-rose-400/50 bg-rose-50/90 backdrop-blur-md p-3 text-xs text-rose-900 shadow-xl dark:border-rose-500/50 dark:bg-rose-950/90 dark:text-rose-200 transition-colors">
          Node API failed: {dataError}
        </div>
      )}

    </div>
  );
}

export default memo(MapView);
