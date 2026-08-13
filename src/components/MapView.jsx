// src/components/MapView.jsx
import { lazy, memo, startTransition, Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import Map, { Source, Layer, Marker, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { asArray } from '../api/client';
import { getHistoricalIssueMap, getNightOperationWarnings } from '../api/analytics';
import { listBlackoutIncidentGroups, listDeviceFaultHistory } from '../api/alerts';
import { getHeartbeatHistory, getLatestHeartbeats, getNodeLocations } from '../api/devices';
import { listMaintenanceIssues } from '../api/maintenance';
import { getSelmosNodeStatusHistory, getSelmosOverviewPoints } from '../api/selmos';
import { getPopupSummary, resolveActiveProfile } from '../api/timeProfiles';
import { queryKeys } from '../query/queryKeys';
import useMapData from '../features/map/hooks/useMapData';
import { prefetchMapDetailOverview } from '../features/map/liveMapOverviewQuery';
import BoundaryLayers from '../features/map/components/BoundaryLayers';
import IssueAreaLayers from '../features/map/components/IssueAreaLayers';
import IssueAreaTooltip from '../features/map/components/IssueAreaTooltip';
import IncidentMapTooltip from '../features/map/components/IncidentMapTooltip';
import LanternLayers from '../features/map/components/LanternLayers';
import {
  ISSUE_AREA_TYPE_FILTERS,
  FAULT_ISSUE_STATES,
  KL_CENTER,
  LANTERN_INTERACTION_LAYER_IDS,
  LIVE_3D_LANTERN_MIN_ZOOM,
  MAPBOX_TOKEN,
  MAP_STYLES,
  VALID_PARLIAMENTS,
  canonicalizeParliamentName,
  getParliamentColor,
} from '../features/map/mapConstants';
import {
  buildIssueAreaBaselineBins,
  buildIssueAreaGeoJson,
  buildIssueFocusGeoJson,
  buildLanternPointsGeoJson,
  getLanternPointFeatureId,
  unpackIssueAreaBaselineBins,
} from '../features/map/mapGeoJson';
import { useUiStore } from '../store';
import CoverageNavigator from './map/CoverageNavigator';
import LanternDetailsDrawer from './map/LanternDetailsDrawer';
import LanternInsightPopup from './map/LanternInsightPopup';
import MapDataPanel from './map/MapDataPanel';
import MapContextMenu from './map/MapContextMenu';
import {
  getLanternOrientationKey,
  LANTERN_ORIENTATION_EVENT,
  loadLanternBearings,
} from '../utils/lanternOrientation';
import { getHeartbeatTimeMs, getLastKnownLanternDisplayState, isHeartbeatRecent } from '../utils/lanternStatus';
import { deriveFreshBlackoutGroups } from '../features/notifications/notificationHierarchy';
import {
  buildDailyIncidentMapSnapshot,
  buildRecurringIncidentMapSnapshot,
  consolidateIncidentGroups,
  incidentAssetMapGeoJson,
  incidentGroupAreaGeoJson,
  incidentMapGeoJson,
  lastCompletedNightDate,
} from '../features/incidents/incidentMap';
import { normalizeIssueList } from '../features/maintenance/maintenanceUtils';

const HistoricalCoverageNavigator = lazy(() => import('./map/HistoricalCoverageNavigator'));
const IncidentMapNavigator = lazy(() => import('./map/IncidentMapNavigator'));

// -------------------------------------------------------------
// HELPER FUNCTIONS
// -------------------------------------------------------------
const getParliamentName = (feature) => feature?.properties?.Parliament || feature?.properties?.PARLIMEN || feature?.properties?.parlimen || 'Unknown Zone';
const normalizeName = canonicalizeParliamentName;
const formatMalaysiaDateInput = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const getMalaysiaHour = (date = new Date()) => Number(new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  hour12: false,
}).format(date));
const emptyFeatureCollection = { type: 'FeatureCollection', features: [] };
const HISTORICAL_ISSUE_COLORS = {
  CRITICAL: '#7f1d1d',
  POWER_CUT: '#7f1d1d',
  LANTERN_FAULT: '#ef4444',
  SUPPLY_FAULT: '#3b82f6',
  OFFLINE: '#64748b',
};
const HISTORICAL_ISSUE_LABELS = {
  CRITICAL: 'Critical',
  POWER_CUT: 'Critical',
  LANTERN_FAULT: 'Lantern fault',
  SUPPLY_FAULT: 'Supply fault',
  OFFLINE: 'Offline',
};
const HISTORICAL_DETAIL_ZOOM = 14;
const HISTORICAL_LANTERN_MIN_ZOOM = 15.5;
const HISTORICAL_VIEWPORT_GRID_DEGREES = 0.0025;
const HISTORICAL_VIEWPORT_PADDING_RATIO = 0.18;
const KL_DEFAULT_BOUNDS = {
  north: 3.35,
  south: 2.93,
  east: 101.95,
  west: 101.43,
  zoom: 11.35
};
const historicalStatusToLanternState = (status) => {
  const token = String(status || '').toUpperCase();
  if (token === 'CRITICAL' || token === 'POWER_CUT') return 'CRITICAL';
  if (token === 'LANTERN_FAULT' || token === 'FAULT') return 'LANTERN_FAULT';
  if (token === 'SUPPLY_FAULT') return 'SUPPLY_FAULT';
  if (token === 'DAY_BURNER' || token === 'DAY_BURNING') return 'DAY_BURNER';
  if (token === 'NODE_FAULT') return 'NODE_FAULT';
  if (token === 'SENSOR_FAULT') return 'SENSOR_FAULT';
  if (token === 'OFFLINE') return 'OFFLINE';
  if (token === 'ON' || token === 'DIM') return 'ON';
  if (token === 'OFF') return 'OFF';
  return token || 'UNKNOWN';
};
const keepOnlyHistoricalCriticalFaults = (snapshot) => {
  if (!snapshot?.data || !Array.isArray(snapshot.data.features)) return snapshot;

  // Server aggregates can contain several issue classes in one bar. Rebuild
  // overview bars from device-level CRITICAL records below instead of allowing
  // DAY_BURNER, LANTERN_FAULT, or SUPPLY_FAULT counts to leak into History.
  const features = snapshot.data.features.filter((feature) => (
    feature?.properties?.kind !== 'aggregate'
    && String(feature?.properties?.status || '').trim().toUpperCase() === 'CRITICAL'
  ));

  return {
    ...snapshot,
    total_features: features.length,
    data: {
      ...snapshot.data,
      features,
    },
  };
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
const lanternPositionCache = new WeakMap();
const getLanternPosition = (lantern) => {
  if (!lantern) return null;
  const canCache = typeof lantern === 'object';
  if (canCache && lanternPositionCache.has(lantern)) {
    return lanternPositionCache.get(lantern);
  }
  let lat = lantern.display_lat ?? lantern.location_lat ?? lantern.latitude ?? lantern.lat ?? lantern.gps_latitude ?? lantern.gps_lat;
  let lon = lantern.display_lon ?? lantern.location_lon ?? lantern.location_lng ?? lantern.longitude ?? lantern.lng ?? lantern.lon ?? lantern.gps_longitude ?? lantern.gps_lng;
  if (lat == null || lon == null) {
    if (lantern.location) { lat = lantern.location.lat; lon = lantern.location.lng || lantern.location.lon; }
    else if (lantern.gps) { lat = lantern.gps.lat || lantern.gps.latitude; lon = lantern.gps.lng || lantern.gps.longitude; }
    else if (lantern.details) { lat = lantern.details.lat; lon = lantern.details.lon || lantern.details.lng; }
  }
  lat = Number(lat); lon = Number(lon);
  const position = (
    Number.isFinite(lat)
    && Number.isFinite(lon)
    && lat !== 0
    && lon !== 0
  ) ? [lon, lat] : null;
  if (canCache) lanternPositionCache.set(lantern, position);
  return position;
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

const distanceMeters = ([lngA, latA], [lngB, latB]) => {
  const avgLat = ((latA + latB) / 2) * (Math.PI / 180);
  const dx = (lngB - lngA) * 111320 * Math.cos(avgLat);
  const dy = (latB - latA) * 111320;
  return Math.hypot(dx, dy);
};

const areLanternsOnSamePoleLocation = (a, b, toleranceMeters = 3) => {
  const posA = getLanternPosition(a);
  const posB = getLanternPosition(b);
  if (!posA || !posB) return true;
  // Fast float rejection: 8 meters is ~0.0001 degrees
  const degTol = (toleranceMeters * 0.000015);
  if (Math.abs(posA[0] - posB[0]) > degTol || Math.abs(posA[1] - posB[1]) > degTol) {
    return false;
  }
  return distanceMeters(posA, posB) <= toleranceMeters;
};

const getAveragePosition = (devices = []) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;
  const [lngTotal, latTotal] = positions.reduce(([lngAcc, latAcc], [lng, lat]) => [lngAcc + lng, latAcc + lat], [0, 0]);
  return [lngTotal / positions.length, latTotal / positions.length];
};

const metersToLngLat = ([lng, lat], dxMeters = 0, dyMeters = 0) => {
  const latOffset = dyMeters / 111320;
  const lngOffset = dxMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lng + lngOffset, lat + latOffset];
};

const metersToLngLatByBearing = (center, distanceMetersValue = 0, bearingDeg = 90) => {
  const angle = (bearingDeg * Math.PI) / 180;
  return metersToLngLat(
    center,
    Math.sin(angle) * distanceMetersValue,
    Math.cos(angle) * distanceMetersValue
  );
};

const circlePolygonMeters = (center, radiusMeters = 0.25, points = 12) => {
  const coords = [];

  for (let i = 0; i <= points; i += 1) {
    const angle = (i / points) * Math.PI * 2;
    const dx = Math.cos(angle) * radiusMeters;
    const dy = Math.sin(angle) * radiusMeters;
    coords.push(metersToLngLat(center, dx, dy));
  }

  return [coords];
};

const rectanglePolygonMeters = (center, lengthMeters = 1, widthMeters = 0.25, bearingDeg = 90) => {
  const angle = (bearingDeg * Math.PI) / 180;
  const ux = Math.sin(angle);
  const uy = Math.cos(angle);
  const vx = Math.sin(angle + Math.PI / 2);
  const vy = Math.cos(angle + Math.PI / 2);

  const halfLength = lengthMeters / 2;
  const halfWidth = widthMeters / 2;

  const corners = [
    [-halfLength, -halfWidth],
    [halfLength, -halfWidth],
    [halfLength, halfWidth],
    [-halfLength, halfWidth],
    [-halfLength, -halfWidth],
  ];

  return [
    corners.map(([l, w]) => {
      const dx = ux * l + vx * w;
      const dy = uy * l + vy * w;
      return metersToLngLat(center, dx, dy);
    }),
  ];
};

const normalizeBearing = (bearing) => ((bearing % 360) + 360) % 360;

const getBearingFromMeters = (dxMeters = 0, dyMeters = 0, fallback = 90) => {
  if (Math.hypot(dxMeters, dyMeters) < 0.001) return fallback;
  return normalizeBearing((Math.atan2(dxMeters, dyMeters) * 180) / Math.PI);
};

const getLocalMetersFrom = ([originLng, originLat], [lng, lat]) => {
  const avgLat = ((originLat + lat) / 2) * (Math.PI / 180);
  return [
    (lng - originLng) * 111320 * Math.cos(avgLat),
    (lat - originLat) * 111320,
  ];
};

const roadLineStringsCache = new WeakMap();
const roadSegmentsByBoundsCache = new WeakMap();
const roadSegmentSpatialIndexCache = new WeakMap();
const ROAD_INDEX_CELL_SIZE = 0.0025;
const ROAD_SEGMENT_SEARCH_PADDING = 0.0012;
const MAX_ROAD_BOUNDS_CACHE_ENTRIES = 24;

const getRoadLineStrings = (geoJson = {}) => {
  if (geoJson && typeof geoJson === 'object' && roadLineStringsCache.has(geoJson)) {
    return roadLineStringsCache.get(geoJson);
  }
  const features = asArray(geoJson.features || geoJson);
  const lines = features.flatMap((feature) => {
    const geometry = feature?.geometry || feature;
    if (geometry?.type === 'LineString') return [geometry.coordinates || []];
    if (geometry?.type === 'MultiLineString') return geometry.coordinates || [];
    return [];
  }).filter((line) => line.length >= 2);
  if (geoJson && typeof geoJson === 'object') {
    roadLineStringsCache.set(geoJson, lines);
  }
  return lines;
};

const coordinateTouchesBounds = ([lng, lat] = [], bounds = null, padding = 0.01) => {
  if (!bounds) return true;
  const lon = Number(lng);
  const latitude = Number(lat);
  if (!Number.isFinite(lon) || !Number.isFinite(latitude)) return false;
  return (
    lon >= bounds[0][0] - padding &&
    lon <= bounds[1][0] + padding &&
    latitude >= bounds[0][1] - padding &&
    latitude <= bounds[1][1] + padding
  );
};

const MAX_ROAD_SEGMENTS = 6000;

const getRoadBoundsCacheKey = (bounds) => (
  bounds
    ? bounds.flat().map((value) => Number(value).toFixed(5)).join(':')
    : 'all'
);

const indexRoadSegments = (segments) => {
  const cells = new Map();
  const overflow = [];
  segments.forEach((segment, segmentIndex) => {
    const [minLng, minLat, maxLng, maxLat] = segment.bbox;
    const minX = Math.floor((minLng - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const maxX = Math.floor((maxLng + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const minY = Math.floor((minLat - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const maxY = Math.floor((maxLat + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    if ((maxX - minX + 1) * (maxY - minY + 1) > 64) {
      overflow.push(segmentIndex);
      return;
    }
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        const key = `${x}:${y}`;
        const indexes = cells.get(key) || [];
        indexes.push(segmentIndex);
        cells.set(key, indexes);
      }
    }
  });
  roadSegmentSpatialIndexCache.set(segments, { cells, overflow });
};

const buildRoadSegments = (geoJson = {}, bounds = null) => {
  let boundsCache = roadSegmentsByBoundsCache.get(geoJson);
  if (!boundsCache) {
    boundsCache = new Map();
    roadSegmentsByBoundsCache.set(geoJson, boundsCache);
  }
  const boundsKey = getRoadBoundsCacheKey(bounds);
  const cachedSegments = boundsCache.get(boundsKey);
  if (cachedSegments) return cachedSegments;

  const segments = [];
  const finish = () => {
    indexRoadSegments(segments);
    boundsCache.set(boundsKey, segments);
    if (boundsCache.size > MAX_ROAD_BOUNDS_CACHE_ENTRIES) {
      boundsCache.delete(boundsCache.keys().next().value);
    }
    return segments;
  };
  for (const line of getRoadLineStrings(geoJson)) {
    for (let index = 0; index < line.length - 1; index += 1) {
      const start = line[index];
      const end = line[index + 1];
      if (!coordinateTouchesBounds(start, bounds) && !coordinateTouchesBounds(end, bounds)) continue;
      const minLng = Math.min(start[0], end[0]);
      const maxLng = Math.max(start[0], end[0]);
      const minLat = Math.min(start[1], end[1]);
      const maxLat = Math.max(start[1], end[1]);
      segments.push({ start, end, bbox: [minLng, minLat, maxLng, maxLat] });
      if (segments.length >= MAX_ROAD_SEGMENTS) return finish();
    }
  }
  return finish();
};

const getRoadFacingBearing = (position, roadSegments = [], fallback = 90) => {
  if (!position || !roadSegments.length) return fallback;
  const [pLng, pLat] = position;
  const spatialIndex = roadSegmentSpatialIndexCache.get(roadSegments);
  const cellKey = `${Math.floor(pLng / ROAD_INDEX_CELL_SIZE)}:${Math.floor(pLat / ROAD_INDEX_CELL_SIZE)}`;
  const candidateIndexes = spatialIndex
    ? [...(spatialIndex.cells.get(cellKey) || []), ...spatialIndex.overflow]
    : roadSegments.map((_, index) => index);

  let nearest = null;
  for (let i = 0; i < candidateIndexes.length; i += 1) {
    const seg = roadSegments[candidateIndexes[i]];
    const bbox = seg.bbox;
    if (bbox && (
      pLng < bbox[0] - ROAD_SEGMENT_SEARCH_PADDING
      || pLng > bbox[2] + ROAD_SEGMENT_SEARCH_PADDING
      || pLat < bbox[1] - ROAD_SEGMENT_SEARCH_PADDING
      || pLat > bbox[3] + ROAD_SEGMENT_SEARCH_PADDING
    )) {
      continue; // Skip distant road segments in O(1) time
    }
    const { start, end } = seg;
    if (!start || !end) continue;
    const [ax, ay] = getLocalMetersFrom(position, start);
    const [bx, by] = getLocalMetersFrom(position, end);
    const vx = bx - ax;
    const vy = by - ay;
    const lengthSquared = vx * vx + vy * vy;
    if (lengthSquared <= 0.0001) continue;

    const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / lengthSquared));
    const cx = ax + vx * t;
    const cy = ay + vy * t;
    const distance = Math.hypot(cx, cy);
    if (!nearest || distance < nearest.distance) {
      nearest = {
        distance,
        closestDx: cx,
        closestDy: cy,
        segmentBearing: getBearingFromMeters(vx, vy, fallback),
      };
    }
  }

  if (!nearest) return fallback;
  if (nearest.distance > 0.4) {
    return getBearingFromMeters(nearest.closestDx, nearest.closestDy, fallback);
  }
  return normalizeBearing(nearest.segmentBearing + 90);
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
    vrms: read('vrms', 'voltage'),
    irms: read('irms', 'current'),
    pwr: read('pwr', 'power', 'active_power'),
    // Do not place a calculated value into the provider's raw `pf` field.
    // Derived power factor remains clearly labelled in the Electrical card.
    pf: powerFactorSource.startsWith('derived_') ? null : read('pf', 'power_factor'),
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

const formatRelativeTime = (value) => {
  const time = Date.parse(value || '');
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

const STALE_HEARTBEAT_SECONDS = 60 * 60;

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

const BACKEND_STATE_MAP = {
  on: { state: 'ON', displayLabel: 'ON' },
  dim: { state: 'DIM', displayLabel: 'DIM' },
  off: { state: 'OFF', displayLabel: 'OFF' },
  critical: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
  faulty: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
  fault: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
  blackout: { state: 'OFFLINE', displayLabel: 'OFFLINE' },
  power_loss: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
  power_cut: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
  supply_fault: { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' },
  offline: { state: 'OFFLINE', displayLabel: 'OFFLINE' },
  no_heartbeat: { state: 'OFFLINE', displayLabel: 'NO HEARTBEAT' },
  unknown: { state: 'OFFLINE', displayLabel: 'OFFLINE' },
};

const MAP_LAST_STATUS_RETENTION_MS = 48 * 60 * 60 * 1000;
const STALE_SELMOS_DISPLAY_STATE = { state: 'OFF', displayLabel: 'OFF' };

// The map keeps the last visual state during the stale window, but after 48
// hours without a heartbeat it becomes fully offline. This does not alter the
// <1h freshness policy used by KPIs and sidebars.
const getMapLastKnownLanternDisplayState = (device) => (
  getLastKnownLanternDisplayState(device, { maxAgeMs: MAP_LAST_STATUS_RETENTION_MS })
);

const getMapLanternStateInfo = (device) => {
  if (!device) return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  // Map-only override retained before the latest-heartbeat overlay is merged.
  // The overview/sidebar may classify a >1h device as offline, while the map
  // still needs to render its last reported lamp state.
  if (device.__mapLastKnownState?.state) return device.__mapLastKnownState;
  const lastKnownState = device.__mapStale
    ? getMapLastKnownLanternDisplayState({
      ...device,
      controller_status: undefined,
      availability_status: undefined,
    })
    : getMapLastKnownLanternDisplayState(device);
  if (lastKnownState) return lastKnownState;
  const rawState = String(device?.current_state || device?.status || 'unknown').trim().toLowerCase();
  return BACKEND_STATE_MAP[rawState] || { state: 'OFFLINE', displayLabel: 'OFFLINE' };
};

const getLanternStateInfo = (device) => (
  device && isHeartbeatRecent(device)
    ? getMapLanternStateInfo(device)
    : { state: 'OFFLINE', displayLabel: 'OFFLINE' }
);

const matchesAffectedStatus = (device, state, selectedStatus) => {
  if (!selectedStatus) return isFaultIssueState(state);
  return state === selectedStatus;
};

const getStateDotClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]';
  if (state === 'BLACKOUT') return 'bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,0.8)]';
  if (state === 'CRITICAL') return 'bg-red-950 shadow-[0_0_9px_rgba(127,29,29,0.9)]';
  if (state === 'LANTERN_FAULT') return 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]';
  if (state === 'SUPPLY_FAULT') return 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]';
  if (state === 'DAY_BURNER') return 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)]';

  // Neutral silver for OFFLINE
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-300 shadow-[0_0_8px_rgba(209,213,219,0.8)]';

  // Medium dark silver for OFF
  return 'bg-gray-400 shadow-[0_0_8px_rgba(156,163,175,0.8)]';
};

const getStateTextClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'text-emerald-500';
  if (state === 'BLACKOUT') return 'text-violet-500';
  if (state === 'CRITICAL') return 'text-red-900 dark:text-red-300';
  if (state === 'LANTERN_FAULT') return 'text-rose-500';
  if (state === 'SUPPLY_FAULT') return 'text-blue-500';
  if (state === 'DAY_BURNER') return 'text-orange-500';
  if (state === 'NODE_FAULT') return 'text-orange-500';
  if (state === 'SENSOR_FAULT') return 'text-amber-500';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'text-gray-300';
  return 'text-gray-400';
};

const getStateBadgeClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'bg-emerald-600 text-white';
  if (state === 'BLACKOUT') return 'bg-violet-600 text-white dark:bg-violet-500';
  if (state === 'CRITICAL') return 'bg-red-950 text-white dark:bg-red-900';
  if (state === 'LANTERN_FAULT') return 'bg-red-600 text-white dark:bg-red-500';
  if (state === 'SUPPLY_FAULT') return 'bg-blue-600 text-white dark:bg-blue-500';
  if (state === 'DAY_BURNER') return 'bg-orange-500 text-slate-950';
  if (state === 'NODE_FAULT') return 'bg-orange-500 text-slate-950';
  if (state === 'SENSOR_FAULT') return 'bg-amber-500 text-slate-950';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
  return 'bg-gray-400 text-white dark:bg-gray-800 dark:text-gray-400';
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
  if (['power_loss', 'power loss', 'power_cut', 'power cut', 'ac_loss', 'ac loss', 'critical'].some((token) => normalized.includes(token))) {
    return {
      label: 'Critical',
      accent: 'border-l-red-800',
      card: 'border-red-900/45 bg-red-50/70 hover:border-red-900 hover:bg-red-100/80 dark:border-red-900/40 dark:bg-red-950/25 dark:hover:bg-red-950/40',
      selected: 'ring-2 ring-red-800/50',
      badge: 'bg-red-900/15 text-red-800 ring-1 ring-red-900/35 dark:bg-red-900/15 dark:text-red-300',
    };
  }
  if (normalized.includes('supply') || normalized.includes('undervoltage') || normalized.includes('overvoltage')) {
    return {
      label: 'Supply fault',
      accent: 'border-l-blue-500',
      card: 'border-blue-500/45 bg-blue-50/70 hover:border-blue-500 hover:bg-blue-100/80 dark:border-blue-500/35 dark:bg-blue-950/20 dark:hover:bg-blue-950/35',
      selected: 'ring-2 ring-blue-400/50',
      badge: 'bg-blue-500/15 text-blue-700 ring-1 ring-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300',
    };
  }
  if (normalized.includes('blackout')) {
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
  const positions = devices.map(getLanternPosition);
  if (positions.every(Boolean)) return devices;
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
  const structures = [];
  const consumedIndexes = new Set();
  const groupBearingContext = buildGroupBearingContext(devices);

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

// -------------------------------------------------------------
// HISTORICAL TIMELINE CONTROLS SUB-COMPONENT (HIGH-PERFORMANCE)
// -------------------------------------------------------------
const HistoricalTimelineControls = ({
  historicalDate,
  setHistoricalDate,
  historicalHour,
  commitHistoricalHour,
  prefetchHistoricalHours,
  isPending,
  isFetching,
  affectedLanterns,
  areaBars,
  mode,
}) => {
  const [draftHour, setDraftHour] = useState(historicalHour);
  const isDraggingRef = useRef(false);
  const commitTimerRef = useRef(null);

  const clearScheduledCommit = () => {
    if (!commitTimerRef.current) return;
    window.clearTimeout(commitTimerRef.current);
    commitTimerRef.current = null;
  };

  const commitImmediately = (hour) => {
    clearScheduledCommit();
    commitHistoricalHour(hour);
  };

  const scheduleCommit = (hour) => {
    clearScheduledCommit();
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      commitHistoricalHour(hour);
    }, HISTORICAL_HOUR_COMMIT_DELAY_MS);
  };

  useEffect(() => {
    if (!isDraggingRef.current) {
      setDraftHour(historicalHour);
    }
  }, [historicalHour]);

  useEffect(() => () => {
    if (commitTimerRef.current) {
      window.clearTimeout(commitTimerRef.current);
    }
  }, []);

  const sliderProgressValue = (Number(draftHour || 0) / 23) * 100;
  const sliderProgress = `${sliderProgressValue}%`;
  const sliderLabelPosition = `${Math.max(4, Math.min(96, sliderProgressValue))}%`;

  return (
    <div className="grid min-w-0 flex-1 items-center gap-2 md:grid-cols-[142px_minmax(280px,1fr)_178px]">
      <label className="group relative flex h-12 items-center rounded-xl border border-slate-400/20 bg-slate-950/25 px-3 transition hover:border-sky-300/35 hover:bg-slate-950/35">
        <span className="pointer-events-none absolute left-3 top-1.5 text-[8px] font-bold uppercase tracking-[0.16em] text-slate-400">
          Date
        </span>
        <input
          type="date"
          value={historicalDate}
          onChange={(event) => {
            setHistoricalDate(event.target.value);
          }}
          className="mt-3 h-7 w-full bg-transparent text-[11px] font-black text-white [color-scheme:dark] outline-none"
        />
      </label>

      <div className="min-w-0 px-2">
        <div className="relative h-[54px] pt-[23px]">
          <span
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-sky-300/25 bg-slate-800/95 px-2 py-0.5 text-[9px] font-black text-sky-100 shadow-lg shadow-black/25"
            style={{ left: sliderLabelPosition }}
          >
            {String(draftHour).padStart(2, '0')}:00
          </span>
          <input
            type="range"
            min="0"
            max="23"
            value={draftHour}
            style={{ '--historical-progress': sliderProgress }}
            onPointerDown={() => {
              isDraggingRef.current = true;
              prefetchHistoricalHours(historicalHour);
            }}
            onPointerUp={(event) => {
              isDraggingRef.current = false;
              const value = Number(event.currentTarget.value);
              commitImmediately(value);
              prefetchHistoricalHours(value);
            }}
            onKeyUp={(event) => {
              isDraggingRef.current = false;
              const value = Number(event.currentTarget.value);
              commitImmediately(value);
              prefetchHistoricalHours(value);
            }}
            onBlur={(event) => {
              isDraggingRef.current = false;
              commitImmediately(Number(event.currentTarget.value));
            }}
            onChange={(event) => {
              const nextHour = Number(event.target.value);
              setDraftHour(nextHour);
              // Keep the thumb and hour label instant, but collapse rapid
              // intermediate changes into one data request.
              scheduleCommit(nextHour);
            }}
            className="historical-hour-slider w-full"
            aria-label="Historical hour"
          />
          <div className="mt-2 flex justify-between px-px text-[8px] font-semibold text-slate-400">
            {[0, 6, 12, 18, 23].map((hour) => (
              <span
                key={hour}
                className={Number(draftHour) === hour ? 'font-black text-sky-300' : ''}
              >
                {String(hour).padStart(2, '0')}:00
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="relative min-w-[170px] overflow-hidden rounded-xl border border-slate-300/25 bg-gradient-to-br from-slate-700/80 to-slate-900/85 px-3 py-2.5 text-right shadow-lg shadow-black/20">
        <span className="absolute inset-y-3 right-0 w-0.5 rounded-l-full bg-sky-400" aria-hidden="true" />
        <div className="text-[9px] font-black uppercase tracking-[0.18em] text-sky-200/80">
          {mode || 'History'}{isFetching && !isPending ? ' · Updating' : ''}
        </div>
        <div className="mt-0.5 text-[14px] font-black leading-tight text-white">
          {isPending
            ? 'Loading...'
            : `${Number(affectedLanterns || 0).toLocaleString()} critical lanterns`}
        </div>
        {!isPending && (
          <div className="mt-1 text-[9px] font-medium leading-tight text-slate-400">
            {Number(areaBars || 0).toLocaleString()} critical area bars · critical faults only
          </div>
        )}
      </div>
    </div>
  );
};

const IncidentDayControls = ({
  date,
  setDate,
  isPending,
  isFetching,
  incidents,
  lens,
  mappedGroups,
}) => {
  const isRecurring = lens === 'recurring';
  const affectedAssetIds = new Set(incidents.flatMap((incident) => (
    (incident.assets || []).filter((asset) => !asset.recovered).map((asset) => asset.id)
  )));
  const recoveredAssetIds = new Set(incidents.flatMap((incident) => (
    (incident.assets || []).filter((asset) => asset.recovered).map((asset) => asset.id)
  )));
  const remaining = Math.max(
    affectedAssetIds.size,
    incidents.reduce(
      (total, incident) => total + Number(incident.remainingCount ?? incident.affectedCount ?? 0),
      0
    )
  );
  const recovered = Math.max(
    recoveredAssetIds.size,
    incidents.reduce(
      (total, incident) => total + Number(incident.recoveredCount || 0),
      0
    )
  );
  const activeRecurringGroups = incidents.filter((incident) => (
    incident.state !== 'recovered'
  )).length;
  const recoveredRecurringGroups = Math.max(0, incidents.length - activeRecurringGroups);
  const recurringCycles = incidents.reduce((total, incident) => (
    total + Number(incident.recurrenceCount || incident.episodeCount || 0)
  ), 0);

  return (
    <div className="grid min-w-0 flex-1 items-center gap-2 md:grid-cols-[160px_minmax(260px,1fr)]">
      <label className="group relative flex h-12 items-center rounded-xl border border-slate-400/20 bg-slate-950/25 px-3 transition hover:border-sky-300/35 hover:bg-slate-950/35">
        <span className="pointer-events-none absolute left-3 top-1.5 text-[8px] font-bold uppercase tracking-[0.16em] text-slate-400">
          Operation date
        </span>
        <input
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          className="mt-3 h-7 w-full bg-transparent text-[11px] font-black text-white [color-scheme:dark] outline-none"
        />
      </label>
      <div className="relative flex h-12 min-w-0 items-center justify-between gap-4 overflow-hidden rounded-xl border border-slate-300/25 bg-gradient-to-br from-slate-700/80 to-slate-900/85 px-4 shadow-lg shadow-black/20">
        <div className="min-w-0">
          <div className="text-[9px] font-black uppercase tracking-[0.18em] text-sky-200/80">
            {isRecurring ? 'Recurring hotspot summary · 7-day window' : 'Whole night incident summary'}{isFetching && !isPending ? ' · Updating' : ''}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9px] font-bold text-slate-300">
            <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />{isRecurring ? 'Active again' : 'Still affected'}</span>
            <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />Recovered</span>
            <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-violet-400" />Repeated fault cycles</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4 text-right">
          <div>
            <strong className="block text-sm text-rose-300">{isPending ? '—' : (isRecurring ? activeRecurringGroups : remaining).toLocaleString()}</strong>
            <span className="block text-[8px] font-black uppercase text-slate-500">{isRecurring ? 'Active groups' : 'Still affected'}</span>
          </div>
          <div>
            <strong className="block text-sm text-emerald-300">{isPending ? '—' : (isRecurring ? recoveredRecurringGroups : recovered).toLocaleString()}</strong>
            <span className="block text-[8px] font-black uppercase text-slate-500">{isRecurring ? 'Healthy now' : 'Recovered'}</span>
          </div>
          <div>
            <strong className="block text-sm text-white">
              {isPending
                ? 'Loading'
                : isRecurring
                  ? recurringCycles.toLocaleString()
                  : `${Number(mappedGroups || 0).toLocaleString()}/${incidents.length.toLocaleString()}`}
            </strong>
            <span className="block text-[8px] font-black uppercase text-slate-500">{isRecurring ? 'Fault cycles' : 'Mapped groups'}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

// -------------------------------------------------------------
// MAIN COMPONENT
// -------------------------------------------------------------
const FULL_MAP_LANTERN_ZOOM = 15.35;
// Keep enough off-screen 3D geometry for smooth short pans without retaining
// several viewports of invisible extrusion polygons in the WebGL source.
const DETAILED_VIEWPORT_CACHE_PADDING_RATIO = 0.4;
const DETAILED_VIEWPORT_CACHE_EDGE_RATIO = 0.12;
const LANTERN_SPATIAL_INDEX_CELL_DEGREES = 0.01;
const HISTORICAL_HOUR_COMMIT_DELAY_MS = 100;
const HISTORICAL_CACHE_STALE_MS = 30 * 60_000;
const HISTORICAL_CACHE_GC_MS = 2 * 60 * 60_000;
const MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS = 1_500;
const MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS = 10_000;
const INCIDENT_LOCATION_QUERY_KEY = ['analytics', 'incident-map-location-index', 3];
const INCIDENT_RECURRING_WINDOW_DAYS = 7;
const INCIDENT_ASSET_MIN_ZOOM = 15;
const INCIDENT_ASSET_ICON_MIN_ZOOM = 16.15;
const INCIDENT_GROUP_MAX_ZOOM = 16.35;
const INCIDENT_SCOPE_OPACITY = [
  'case',
  [
    'all',
    ['boolean', ['get', 'scope_active'], false],
    ['!', ['boolean', ['get', 'scope_match'], false]],
  ],
  // Keep out-of-scope markers subdued without making green recovered markers
  // disappear into the dark basemap.
  0.42,
  1,
];
const INCIDENT_CLUSTER_SCOPE_OPACITY = [
  'case',
  [
    'all',
    ['>', ['coalesce', ['get', 'scope_active_total'], 0], 0],
    ['==', ['coalesce', ['get', 'scope_match_total'], 0], 0],
  ],
  0.42,
  1,
];
const INCIDENT_STATUS_COLOR = [
  'match', ['get', 'map_status'],
  'affected', '#ff304f',
  'recovered', '#00e887',
  '#f59e0b',
];
const INCIDENT_AFFECTED_OPACITY = [
  'max',
  0.72,
  INCIDENT_SCOPE_OPACITY,
];
const INCIDENT_RECOVERED_OPACITY = [
  'max',
  0.72,
  INCIDENT_SCOPE_OPACITY,
];
// Let Mapbox finish the visible basemap tile/layout pass before React swaps
// large GeoJSON sources back in. The fallback keeps slow networks responsive.
const CAMERA_IDLE_FALLBACK_MS = 180;
const PARLIAMENT_CAMERA_DURATION_MS = 500;
const GROUP_CAMERA_DURATION_MS = 520;
const LANTERN_CAMERA_DURATION_MS = 480;
const RESET_CAMERA_DURATION_MS = 650;
const PARLIAMENT_CAMERA_PADDING = { top: 104, bottom: 132, left: 340, right: 300 };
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
const MAP_DRAG_PAN = { linearity: 0.18, maxSpeed: 1100, deceleration: 2600 };
const MAP_SCROLL_ZOOM = { smooth: true };
const MAP_STYLE = { width: '100%', height: '100%' };
const FULL_MAP_CAMERA_OPTIONS = {
  center: [KL_CENTER.longitude, KL_CENTER.latitude],
  zoom: KL_CENTER.zoom,
  pitch: KL_CENTER.pitch,
  bearing: KL_CENTER.bearing,
};

const shiftIsoDate = (value, days) => {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return value;
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
};

// A tiny, code-native streetlight silhouette keeps close-up incident assets in
// one GPU symbol layer. It avoids a React Marker per lantern and the six
// extrusion polygons used by the full live-map 3D model.
const registerIncidentLanternIcon = (map) => {
  if (!map || map.hasImage?.('incident-lantern')) return;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, 64, 64);
  context.strokeStyle = '#ffffff';
  context.fillStyle = '#ffffff';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = 5;
  context.beginPath();
  context.moveTo(24, 55);
  context.lineTo(24, 17);
  context.quadraticCurveTo(24, 10, 32, 10);
  context.lineTo(47, 10);
  context.stroke();
  context.beginPath();
  context.moveTo(17, 56);
  context.lineTo(31, 56);
  context.stroke();
  context.beginPath();
  context.moveTo(43, 9);
  context.lineTo(55, 14);
  context.lineTo(51, 22);
  context.lineTo(39, 17);
  context.closePath();
  context.fill();
  map.addImage('incident-lantern', context.getImageData(0, 0, 64, 64), {
    pixelRatio: 2,
  });
};
// Keep TanStack Query notifications in a tiny child. Live heartbeat messages
// can arrive many times per second; they should not reconcile the 5k-line map
// tree until the parent explicitly accepts a coalesced snapshot.
// eslint-disable-next-line react/prop-types
const LatestHeartbeatBridge = memo(function LatestHeartbeatBridge({ onSnapshot }) {
  const { data } = useQuery({
    queryKey: queryKeys.devices.latestHeartbeats,
    queryFn: getLatestHeartbeats,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 25_000,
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

function MapView() {
  const mapRef = useRef();
  const mapShellRef = useRef();
  const mapMovingRef = useRef(false);
  const initialCameraAppliedRef = useRef(false);
  const parliamentSelectionFrameRef = useRef(0);
  const resetCommitFrameRef = useRef(0);
  const resetSourceCleanupRef = useRef(null);
  const pendingParliamentSelectionRef = useRef(null);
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
  const pendingHeartbeatsRef = useRef(null);
  const latestHeartbeatSnapshotRef = useRef(null);
  const heartbeatCommitTimerRef = useRef(null);
  const heartbeatCommitDelayRef = useRef(MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS);
  const mapHeartbeatIndexCacheRef = useRef({ rows: [], byIdentity: new globalThis.Map() });
  const mapVisibleLanternCacheRef = useRef({ entries: new globalThis.Map(), devices: [] });
  const hoverFrameRef = useRef(0);
  const hoveredIssueAreaKeyRef = useRef('');
  const hoveredIncidentFeatureKeyRef = useRef('');
  const lastHoverQueryTimeRef = useRef(0);
  const rightClickGestureRef = useRef(null);
  const rightClickMoveCleanupRef = useRef(null);
  const handledMapFocusRequestRef = useRef(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [isFullMapLanternZoom, setIsFullMapLanternZoom] = useState(
    KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM
  );
  const [isLive3dLanternZoom, setIsLive3dLanternZoom] = useState(
    KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM
  );
  const [isResetSourceHold, setIsResetSourceHold] = useState(false);
  const queryClient = useQueryClient();
  const clearMapFocus = useUiStore((state) => state.clearMapFocus);
  const mapFocus = useUiStore((state) => state.mapFocus);
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const isDarkMode = theme === 'dark';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [mapTimelineMode, setMapTimelineMode] = useState('live');
  const [parliamentVisualTarget, setParliamentVisualTarget] = useState(null);
  const [fullMapLanternDisplayMode, setFullMapLanternDisplayMode] = useState('issues');
  const [openDataSections, setOpenDataSections] = useState({
    summary: true,
    alerts: false,
    blackout: false,
    affected: false,
    lanterns: false,
  });
  const shouldLoadDetailPoints = mapTimelineMode !== 'incidents' && Boolean(
    selectedParliament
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
    isFetching: isLiveOverviewFetching,
    isPending: isLiveOverviewPending,
    overview,
    roadsGeoJson,
  } = useMapData({
    detailParliament: selectedParliament,
    loadDetailPoints: shouldLoadDetailPoints,
    loadOverview: true,
    loadRoads: isFullMapLanternZoom,
  });
  const incidentLocationQuery = useQuery({
    queryKey: INCIDENT_LOCATION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const [s5Result, selmosResult] = await Promise.allSettled([
        getNodeLocations({ signal }),
        getSelmosOverviewPoints({ compact: 'packed' }, { signal }),
      ]);
      const s5Points = s5Result.status === 'fulfilled'
        ? asArray(s5Result.value).map((point) => ({
            ...point,
            group_id: point.group_id || point.group,
            lng: point.lng ?? point.lon ?? point.longitude,
          }))
        : [];
      if (selmosResult.status === 'rejected') throw selmosResult.reason;
      const selmosPayload = selmosResult.status === 'fulfilled' ? selmosResult.value : {};
      const selmosFields = asArray(selmosPayload?.point_fields);
      const selmosFieldIndex = new globalThis.Map(
        selmosFields.map((field, index) => [field, index])
      );
      const packedValue = (row, field) => row[selmosFieldIndex.get(field)];
      const selmosPoints = asArray(selmosPayload?.points).map((row) => {
        if (!Array.isArray(row)) return row;
        return {
          lantern_id: packedValue(row, 'lantern_id'),
          eui64: packedValue(row, 'eui64'),
          node_id: packedValue(row, 'node_id'),
          group_id: packedValue(row, 'group_id'),
          lat: packedValue(row, 'lat'),
          lng: packedValue(row, 'lng'),
          parlimen: packedValue(row, 'parlimen'),
          jalan: packedValue(row, 'jalan'),
        };
      });
      const locationPoints = [...s5Points, ...selmosPoints].filter((point) => (
        getLanternIdentityKeys(point).length > 0
        && Boolean(getLanternPosition(point))
      ));
      if (!locationPoints.length) throw new Error('Incident location index returned no usable points');
      return locationPoints;
    },
    enabled: mapTimelineMode === 'incidents',
    // Device coordinates change rarely and this is the largest incident-mode
    // bootstrap request. Retain it while operators switch modes/dates so the
    // map can return immediately instead of rebuilding the city index.
    staleTime: 6 * 60 * 60_000,
    gcTime: 6 * 60 * 60_000,
    refetchOnWindowFocus: false,
    structuralSharing: false,
  });

  const [lanterns, setLanterns] = useState([]);
  const [overviewIncidents, setOverviewIncidents] = useState([]);
  const [overviewZones, setOverviewZones] = useState([]);
  const [overviewSummary, setOverviewSummary] = useState({});

  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedAffectedRoad, setSelectedAffectedRoad] = useState(null);
  const [selectedAffectedStatus, setSelectedAffectedStatus] = useState(null);
  const [selectedMapStatuses, setSelectedMapStatuses] = useState([]);


  const [activeIssueFilter, setActiveIssueFilter] = useState('all');
  const [activeIssueColorFilter, setActiveIssueColorFilter] = useState(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [mapContextMenu, setMapContextMenu] = useState(null);
  const [showZonesPanel, setShowZonesPanel] = useState(true);
  const [showIncidentsPanel, setShowIncidentsPanel] = useState(true);

  const [selectedNode, setSelectedNode] = useState(null);
  const [isLanternDetailExpanded, setIsLanternDetailExpanded] = useState(false);
  const [selectedNodeProfile, setSelectedNodeProfile] = useState(null);
  const [selectedNodeProfileError, setSelectedNodeProfileError] = useState(null);
  const [selectedNodeHistory, setSelectedNodeHistory] = useState([]);
  const [selectedNodeHistoryLoading, setSelectedNodeHistoryLoading] = useState(false);
  const [selectedNodeHistoryError, setSelectedNodeHistoryError] = useState(null);
  const selectedNodeHistoryKeyRef = useRef('');
  const [hoveredNode, setHoveredNode] = useState(null);
  const issueAreaTooltipRef = useRef(null);
  const incidentMapTooltipRef = useRef(null);
  const [focusedIssueArea, setFocusedIssueArea] = useState(null);
  const [mapType, setMapType] = useState('3d');
  const [historicalDate, setHistoricalDate] = useState(formatMalaysiaDateInput());
  const [historicalHour, setHistoricalHour] = useState(getMalaysiaHour());
  const [incidentDate, setIncidentDate] = useState(lastCompletedNightDate());
  const [incidentMapLens, setIncidentMapLens] = useState('night');
  const [incidentMapFilters, setIncidentMapFilters] = useState({
    query: '',
    state: 'all',
    type: 'all',
  });
  const [selectedMapIncidentId, setSelectedMapIncidentId] = useState(null);
  const [selectedMapAssetId, setSelectedMapAssetId] = useState(null);
  const [incidentMapScope, setIncidentMapScope] = useState(null);
  const [historicalViewport, setHistoricalViewport] = useState(null);
  const [detailedViewportBounds, setDetailedViewportBounds] = useState(null);
  const [manualLanternBearings, setManualLanternBearings] = useState(loadLanternBearings);
  const selectedNodeIsSelmos = isSelmosDevice(selectedNode);
  const [mapHeartbeats, setMapHeartbeats] = useState([]);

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
  const currentMapStyle = isSatelliteBasemap
    ? MAP_STYLES.satellite
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);
  const currentMapStyleKey = isSatelliteBasemap
    ? 'satellite'
    : (isDarkMode ? 'dark' : 'light');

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
  const isParliamentVisualTransition = Boolean(parliamentVisualTarget);
  const showFullMapLanterns = Boolean(!visualSelectedParliament && isFullMapLanternZoom);
  const showFullMapIssueBars = Boolean(
    !visualSelectedParliament
    && !isFullMapLanternZoom
  );
  const isHistoricalMode = mapTimelineMode === 'history';
  const isIncidentMode = mapTimelineMode === 'incidents';
  const usesHistoricalSnapshot = isHistoricalMode || isIncidentMode;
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
    && !visualSelectedParliament
  );
  const historicalMapBaseParams = useMemo(() => {
    const queryViewport = quantizeHistoricalViewport(historicalViewport);
    if (!queryViewport) return null;
    return {
      date: historicalDate,
      north: queryViewport.north,
      south: queryViewport.south,
      east: queryViewport.east,
      west: queryViewport.west,
      zoom: queryViewport.zoom,
      // Historical bars are rebuilt locally from critical devices so mixed
      // server aggregates can never include day burners or other fault types.
      aggregate: false,
      issues_only: true,
      critical_only: true,
    };
  }, [historicalDate, historicalViewport]);
  const historicalMapParams = useMemo(() => {
    if (!historicalMapBaseParams) return null;
    return { ...historicalMapBaseParams, hour: historicalHour };
  }, [historicalHour, historicalMapBaseParams]);

  const historicalMapQuery = useQuery({
    queryKey: ['analytics', 'historical-issue-map', historicalMapParams],
    enabled: isHistoricalMode && Boolean(historicalMapParams),
    queryFn: ({ signal }) => getHistoricalIssueMap({ ...historicalMapParams, signal }),
    select: keepOnlyHistoricalCriticalFaults,
    placeholderData: (previousData) => previousData,
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    refetchOnWindowFocus: false,
    // GeoJSON responses are large and change completely between hours.
    // Deep structural comparison costs more than replacing the response.
    structuralSharing: false,
  });
  const incidentDayQuery = useQuery({
    queryKey: ['analytics', 'incident-day-map', incidentDate],
    queryFn: async ({ signal }) => {
      const loadAllPages = async (request, params) => {
        const items = [];
        let page = 1;
        let total = 0;
        do {
          const response = await request({ ...params, page, limit: 100 }, { signal });
          const pageItems = asArray(response?.items || response);
          items.push(...pageItems);
          total = Number(response?.total || items.length);
          page += 1;
        } while (items.length < total && page <= 50);
        return items;
      };
      const [warningsResult, faultHistoryResult, blackoutResult] = await Promise.allSettled([
        getNightOperationWarnings({
          operation_date: incidentDate,
          limit: 5000,
          signal,
        }),
        loadAllPages(listDeviceFaultHistory, {
          date_from: incidentDate,
          date_to: incidentDate,
          status: 'all',
        }),
        loadAllPages(listBlackoutIncidentGroups, {
          date_from: incidentDate,
          date_to: incidentDate,
          view: 'all',
        }),
      ]);
      const warnings = warningsResult.status === 'fulfilled'
        ? asArray(warningsResult.value?.items || warningsResult.value)
        : [];
      const faultHistory = faultHistoryResult.status === 'fulfilled' ? faultHistoryResult.value : [];
      const blackouts = blackoutResult.status === 'fulfilled' ? blackoutResult.value : [];

      return {
        items: [
          ...warnings,
          ...faultHistory.map((fault) => ({
            time: fault.current_fault_started_at
              || fault.last_recovered_at
              || fault.last_fault_started_at,
            lantern_id: String(fault.source || '').toLowerCase().includes('selmos')
              ? (fault.node_id || fault.identity_key || fault.lantern_id)
              : (fault.lantern_id || fault.node_id || fault.eui64 || fault.identity_key),
            eui64: fault.eui64,
            node_id: fault.node_id,
            group_id: fault.group_id,
            zone: fault.parliament,
            warning_type: fault.latest_fault_code || fault.latest_fault_label || 'DEVICE_FAULT',
            warning_label: fault.latest_fault_label,
            severity: fault.severity || 'high',
            status: fault.is_faulty ? 'active' : 'resolved',
            source: fault.source || 'device_fault_history',
            identity_key: fault.identity_key,
            total_episodes: fault.total_episodes,
            recovery_seconds: fault.total_fault_seconds,
            recovered_episodes: fault.recovered_episodes,
            current_fault_started_at: fault.current_fault_started_at,
            last_fault_started_at: fault.last_fault_started_at,
            last_recovered_at: fault.last_recovered_at,
            fault_types: fault.fault_types,
            location_precision: 'asset',
          })),
          ...blackouts.map((blackout) => ({
            time: blackout.current_started_at
              || blackout.last_resolved_at
              || blackout.last_activity_at,
            lantern_id: `Blackout group ${blackout.blackout_group}`,
            group_id: blackout.blackout_group,
            zone: blackout.parliament,
            warning_type: 'BLACKOUT',
            severity: 'critical',
            status: blackout.current_status || (blackout.is_active ? 'active' : 'resolved'),
            source: blackout.source || 'blackout_incident',
            scope_key: blackout.scope_key,
            affected_count: blackout.affected_count,
            denominator_count: blackout.denominator_count,
            total_episodes: blackout.total_episodes,
            episodes_7d: blackout.episodes_7d,
            last_recovered_at: blackout.last_resolved_at,
            current_fault_started_at: blackout.current_started_at,
            location_precision: 'group_centroid',
          })),
        ],
        sources: {
          warnings: warnings.length,
          fault_history: faultHistory.length,
          blackouts: blackouts.length,
        },
      };
    },
    enabled: isIncidentMode && incidentMapLens === 'night' && Boolean(incidentDate),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    refetchOnWindowFocus: false,
  });
  const recurringIncidentQuery = useQuery({
    queryKey: [
      'alerts',
      'incident-map-recurring',
      incidentDate,
      INCIDENT_RECURRING_WINDOW_DAYS,
    ],
    queryFn: async ({ signal }) => {
      const items = [];
      const params = {
        date_from: shiftIsoDate(incidentDate, -(INCIDENT_RECURRING_WINDOW_DAYS - 1)),
        date_to: incidentDate,
        view: 'all',
      };
      let page = 1;
      let total = 0;
      do {
        const response = await listBlackoutIncidentGroups(
          { ...params, page, limit: 100 },
          { signal }
        );
        const pageItems = asArray(response?.items || response);
        items.push(...pageItems);
        total = Number(response?.total || items.length);
        page += 1;
      } while (items.length < total && page <= 50);

      return items
        .map((item) => ({
          ...item,
          recurrence_window_days: INCIDENT_RECURRING_WINDOW_DAYS,
          window_episode_count: Number(item.total_episodes || 0),
        }))
        .filter((item) => item.window_episode_count >= 2);
    },
    enabled: isIncidentMode && incidentMapLens === 'recurring' && Boolean(incidentDate),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
  const incidentMaintenanceQuery = useQuery({
    queryKey: queryKeys.maintenance.issues({ context: 'incident-map' }),
    queryFn: listMaintenanceIssues,
    select: normalizeIssueList,
    enabled: isIncidentMode,
    staleTime: 30_000,
  });

  const commitHistoricalHour = useCallback((hour) => {
    const nextHour = Math.max(0, Math.min(23, Number(hour)));
    if (!Number.isFinite(nextHour)) return;
    startTransition(() => {
      setHistoricalHour(nextHour);
    });
  }, []);

  const prefetchHistoricalHours = useCallback((centerHour = historicalHour) => {
    if (!isHistoricalMode || !historicalMapBaseParams) return;

    const hours = Array.from({ length: 24 }, (_, hour) => hour)
      .filter((hour) => Math.abs(hour - centerHour) <= 1)
      .sort((hourA, hourB) => Math.abs(hourA - centerHour) - Math.abs(hourB - centerHour));

    hours.forEach((hour) => {
      const params = { ...historicalMapBaseParams, hour };
      queryClient.prefetchQuery({
        queryKey: ['analytics', 'historical-issue-map', params],
        queryFn: ({ signal }) => getHistoricalIssueMap({ ...params, signal }),
        staleTime: HISTORICAL_CACHE_STALE_MS,
        gcTime: HISTORICAL_CACHE_GC_MS,
        structuralSharing: false,
      });
    });
  }, [historicalHour, historicalMapBaseParams, isHistoricalMode, queryClient]);

  useEffect(() => {
    if (!isHistoricalMode || historicalMapQuery.isFetching || !historicalMapQuery.data) return undefined;
    const prefetchTimer = window.setTimeout(() => {
      prefetchHistoricalHours(historicalHour);
    }, 120);
    return () => window.clearTimeout(prefetchTimer);
  }, [
    historicalHour,
    historicalMapQuery.data,
    historicalMapQuery.isFetching,
    isHistoricalMode,
    prefetchHistoricalHours,
  ]);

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
    getLanternStateInfo,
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

  useEffect(() => {
    if (!overview) return;
    if (mapMovingRef.current) {
      pendingOverviewRef.current = overview;
      return;
    }
    commitOverviewSnapshot(overview);
  }, [commitOverviewSnapshot, overview]);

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
    if (isIncidentMode) return;
    hoveredIncidentFeatureKeyRef.current = '';
    incidentMapTooltipRef.current?.update(null, null);
  }, [isIncidentMode]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setIsSettingsOpen(false);
      setHoveredNode(null);
      clearIssueAreaHover();
      if (selectedNode) {
        setSelectedNode(null);
        setIsLanternDetailExpanded(false);
      }
      if (isIncidentMode) {
        setSelectedMapIncidentId(null);
        setSelectedMapAssetId(null);
        setIncidentMapScope(null);
        clearIncidentMapHover();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearIncidentMapHover, clearIssueAreaHover, isIncidentMode, selectedNode]);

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

  const parliamentSummaryByKey = useMemo(() => new globalThis.Map(
    asArray(overviewSummary?.parliament_breakdown)
      .map((row) => [normalizeName(row.parlimen || row.parliament || ''), row])
      .filter(([key]) => Boolean(key))
  ), [overviewSummary?.parliament_breakdown]);

  const parliaments = useMemo(() => {
    if (!geoJsonData?.features) return [];
    const parliamentKeys = new Set(
      geoJsonData.features.map((feature) => normalizeName(getParliamentName(feature)))
    );
    const nodesByParliament = new globalThis.Map();
    const nodesWithoutParliament = [];
    lanterns.forEach((lantern) => {
      const parliamentKey = normalizeName(lantern.parlimen || lantern.parliament || lantern.region || '');
      if (!parliamentKey || parliamentKey === 'UNKNOWN' || !parliamentKeys.has(parliamentKey)) {
        nodesWithoutParliament.push(lantern);
        return;
      }
      const nodes = nodesByParliament.get(parliamentKey) || [];
      nodes.push(lantern);
      nodesByParliament.set(parliamentKey, nodes);
    });

    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      const bbox = calculateBBox(feature);
      const nodes = [
        ...(nodesByParliament.get(key) || []),
        ...nodesWithoutParliament.filter((lantern) => isLanternInsideFeature(lantern, feature, bbox)),
      ];
      const groupsByName = new globalThis.Map();
      const operationalStats = {
        total: nodes.length,
        on: 0,
        off: 0,
        critical: 0,
        lanternFault: 0,
        supplyFault: 0,
        dayBurner: 0,
        nodeFault: 0,
        sensorFault: 0,
        freshTelemetry: 0,
        noRecentHeartbeat: 0,
        offline: 0,
        unknown: 0,
        issues: 0,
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
        if (state === 'OFFLINE') operationalStats.offline += 1;
        if (state === 'UNKNOWN') operationalStats.unknown += 1;
        if (isFaultIssueState(state)) operationalStats.issues += 1;
        if (isHeartbeatRecent(node)) operationalStats.freshTelemetry += 1;

        const groupName = getGroupName(node);
        const group = groupsByName.get(groupName) || {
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
        if (['ON', 'DIM'].includes(state)) group.on += 1;
        else if (state === 'OFF') group.off += 1;
        else if (isFaultIssueState(state)) group.issues += 1;
        else group.offline += 1;
        groupsByName.set(groupName, group);
      });
      let offline = nodes.length - online;
      operationalStats.noRecentHeartbeat = nodes.length - operationalStats.freshTelemetry;

      const matchingZones = overviewZones.filter(
        (zone) => normalizeName(zone.parlimen || zone.parliament || zone.region || '') === key
      );

      if (matchingZones.length > 0) {
        matchingZones.forEach((zone) => {
          const groupName = zone.zone_name || zone.blackout_group_id || zone.group_id || zone.jalan || 'Unassigned group';
          const groupTotal = Number(zone.total || zone.total_lanterns || 0);
          const groupOn = Number(zone.on || zone.on_count || 0) + Number(zone.dim || 0);
          const groupOff = Number(zone.off || zone.off_count || 0);
          const groupIssues = Number(zone.power_loss || zone.critical || 0)
            + Number(zone.supply_fault || 0)
            + Number(zone.faulty || zone.lantern_fault || 0)
            + Number(zone.day_burner || 0)
            + Number(zone.node_fault || 0)
            + Number(zone.sensor_fault || 0);
          const groupOffline = Number(zone.offline || zone.offline_count || 0);

          const existing = groupsByName.get(groupName);
          groupsByName.set(groupName, {
            name: groupName,
            parliamentName: name,
            devices: existing?.devices || [],
            total: groupTotal,
            on: groupOn,
            off: groupOff,
            issues: groupIssues,
            offline: groupOffline,
          });
        });
      }

      const canonical = parliamentSummaryByKey.get(key);
      if (canonical) {
        const counts = canonical.status_counts || {};
        operationalStats.total = Number(canonical.total_lanterns || 0);
        operationalStats.on = Number(counts.on || 0) + Number(counts.dim || 0);
        operationalStats.off = Number(counts.off || 0);
        operationalStats.critical = Number(counts.critical || 0);
        operationalStats.lanternFault = Number(counts.lantern_fault || 0);
        operationalStats.supplyFault = Number(counts.supply_fault || 0);
        operationalStats.dayBurner = Number(counts.day_burner || 0);
        operationalStats.nodeFault = Number(counts.node_fault || 0);
        operationalStats.sensorFault = Number(counts.sensor_fault || 0);
        operationalStats.offline = Number(counts.offline || 0);
        operationalStats.freshTelemetry = Math.max(0, operationalStats.total - operationalStats.offline);
        operationalStats.noRecentHeartbeat = operationalStats.offline;
        operationalStats.issues = Number(canonical.issues || (
          operationalStats.critical
          + operationalStats.lanternFault
          + operationalStats.supplyFault
          + operationalStats.dayBurner
          + operationalStats.nodeFault
          + operationalStats.sensorFault
        ));
        online = operationalStats.on;
        offline = operationalStats.offline;
        issues = operationalStats.issues;
      } else if (nodes.length === 0 && matchingZones.length > 0) {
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

      const groups = [...groupsByName.values()]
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
        offline,
        issues,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns, overviewZones, parliamentSummaryByKey]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);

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
  const visibleLanterns = useMemo(
    () => selectedParliamentData?.nodes || lanterns,
    [lanterns, selectedParliamentData]
  );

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
        affected: critical + faulty + supplyFault + dayBurner + nodeFault + sensorFault,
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
  // KPIs. Native lanterns retain their last reported map state, while stale
  // SELMOS lanterns use one assumed visual state: OFF.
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
      const heartbeat = isSelmosDevice(device)
        ? null
        : identityKeys.map((key) => heartbeatByIdentity.get(key)).find(Boolean) || null;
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
        const mapStale = isLanternHeartbeatStale(device) || !isHeartbeatRecent(device);
        nextDevice = {
          ...device,
          __mapStale: mapStale,
          __mapLastKnownState: mapStale
            ? STALE_SELMOS_DISPLAY_STATE
            : getMapLastKnownLanternDisplayState(device),
        };
      } else if (!heartbeat) {
        const mapStale = isLanternHeartbeatStale(device) || !isHeartbeatRecent(device);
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
        };
        const mapStale = isLanternHeartbeatStale(mergedDevice) || !isHeartbeatRecent(mergedDevice);
        const baseLastKnownState = mapStale
          ? getMapLastKnownLanternDisplayState({
            ...device,
            controller_status: undefined,
            availability_status: undefined,
          })
          : getMapLastKnownLanternDisplayState(device);
        const mergedLastKnownState = getMapLastKnownLanternDisplayState(mergedDevice);
        const mergedStateIsConnectivityOnly = ['OFFLINE', 'UNKNOWN'].includes(mergedLastKnownState.state);
        nextDevice = {
          ...mergedDevice,
          __mapStale: mapStale,
          __mapLastKnownState: mergedStateIsConnectivityOnly
            && !['OFFLINE', 'UNKNOWN'].includes(baseLastKnownState.state)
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
      const futureStateDeadlines = Number.isFinite(heartbeatTime)
        ? [
          heartbeatTime + STALE_HEARTBEAT_SECONDS * 1000,
          heartbeatTime + MAP_LAST_STATUS_RETENTION_MS,
        ].filter((deadline) => deadline > now)
        : [];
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

  const mapLanternStates = useMemo(() => {
    const states = new WeakMap();
    mapVisibleLanterns.forEach((device) => {
      states.set(device, getMapLanternStateInfo(device).state);
    });
    return states;
  }, [mapVisibleLanterns]);

  const getVisibleMapLanternState = useCallback(
    (device) => mapLanternStates.get(device) || getMapLanternStateInfo(device).state,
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

  const displayedMapLanterns = useMemo(() => {
    const scopedLanterns = (
      isFullMapLanternDetailScope
        && fullMapLanternDisplayMode === 'issues'
        && !selectedMapStatuses.length
        ? mapVisibleLanterns.filter((device) => (
          isFaultIssueState(getVisibleMapLanternState(device))
        ))
        : mapVisibleLanterns
    );
    if (!selectedMapStatuses.length) return scopedLanterns;
    return scopedLanterns.filter((device) => {
      // Status filters represent live connectivity, not the map's retained
      // last-known visual state. Every >1h lantern belongs exclusively to the
      // Offline filter; the other filters only contain fresh telemetry.
      if (device.__mapStale === true) {
        return selectedMapStatuses.includes('OFFLINE');
      }
      const state = getVisibleMapLanternState(device);
      if (['OFFLINE', 'UNKNOWN'].includes(state)) return selectedMapStatuses.includes('OFFLINE');
      return selectedMapStatuses.includes(state);
    });
  }, [
    fullMapLanternDisplayMode,
    getVisibleMapLanternState,
    isFullMapLanternDetailScope,
    mapVisibleLanterns,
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
  }, [displayedMapLanterns]);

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

  const stats = useMemo(() => {
    const total = selectedGroupLanterns.length;
    const canonical = overviewSummary?.status_counts;
    if (!selectedParliamentData && !selectedGroup && canonical && typeof canonical === 'object') {
      const offline = Number(canonical.offline || 0);
      return {
        total: Number(overviewSummary.total_lanterns || total),
        on: Number(canonical.on || 0) + Number(canonical.dim || 0),
        off: Number(canonical.off || 0),
        critical: Number(canonical.critical || 0),
        lanternFault: Number(canonical.lantern_fault || 0),
        supplyFault: Number(canonical.supply_fault || 0),
        dayBurner: Number(canonical.day_burner || 0),
        nodeFault: Number(canonical.node_fault || 0),
        sensorFault: Number(canonical.sensor_fault || 0),
        blackout: liveGroupSnapshots.filter((group) => group.blackout > 0).length,
        freshTelemetry: Math.max(0, Number(overviewSummary.total_lanterns || total) - offline),
        noRecentHeartbeat: offline,
        offline,
        unknown: 0,
        issues: Number(canonical.critical || 0)
          + Number(canonical.lantern_fault || 0)
          + Number(canonical.supply_fault || 0)
          + Number(canonical.day_burner || 0)
          + Number(canonical.node_fault || 0)
          + Number(canonical.sensor_fault || 0),
      };
    }
    const blackout = liveGroupSnapshots
      .filter((group) => {
        if (selectedParliamentData && normalizeName(group.parlimen || '') !== normalizeName(selectedParliamentData.name)) return false;
        if (!selectedGroup) return true;
        return normalizeMatchName(group.name) === normalizeMatchName(selectedGroup);
      })
      .reduce((sum, group) => sum + Number(group.blackout || 0), 0);

    if (selectedParliamentData && !selectedGroup) {
      return {
        ...selectedParliamentData.operationalStats,
        blackout,
      };
    }

    const counts = {
      total,
      on: 0,
      off: 0,
      critical: 0,
      lanternFault: 0,
      supplyFault: 0,
      dayBurner: 0,
      nodeFault: 0,
      sensorFault: 0,
      blackout,
      freshTelemetry: 0,
      noRecentHeartbeat: 0,
      offline: 0,
      unknown: 0,
      issues: 0,
    };
    selectedGroupLanterns.forEach((lantern) => {
      const state = getLanternStateInfo(lantern).state;
      if (['ON', 'DIM'].includes(state)) counts.on += 1;
      else if (state === 'OFF') counts.off += 1;
      else if (state === 'CRITICAL') counts.critical += 1;
      else if (state === 'LANTERN_FAULT') counts.lanternFault += 1;
      else if (state === 'SUPPLY_FAULT') counts.supplyFault += 1;
      else if (state === 'DAY_BURNER') counts.dayBurner += 1;
      else if (state === 'NODE_FAULT') counts.nodeFault += 1;
      else if (state === 'SENSOR_FAULT') counts.sensorFault += 1;
      if (state === 'OFFLINE') counts.offline += 1;
      if (state === 'UNKNOWN') counts.unknown += 1;
      if (isFaultIssueState(state)) counts.issues += 1;
      if (isHeartbeatRecent(lantern)) counts.freshTelemetry += 1;
    });
    counts.noRecentHeartbeat = total - counts.freshTelemetry;
    return counts;
  }, [liveGroupSnapshots, overviewSummary, selectedGroup, selectedGroupLanterns, selectedParliamentData]);

  const fitToAllLanterns = useCallback((duration = 1200) => {
    cancelPendingLanternNavigation();
    if (mapRef.current) {
      zoomModeRef.current = false;
      startTransition(() => setIsFullMapLanternZoom(false));
      if (isHistoricalMode) {
        startTransition(() => setHistoricalViewport(KL_DEFAULT_BOUNDS));
      }
      mapRef.current.easeTo({
        ...FULL_MAP_CAMERA_OPTIONS,
        duration,
        easing: smoothCameraEasing,
        essential: true
      });
    }
  }, [cancelPendingLanternNavigation, isHistoricalMode]);

  const focusDevices = useCallback((devices, duration = 900) => {
    cancelPendingLanternNavigation();
    const bounds = getDeviceBounds(devices);
    if (!mapRef.current || !bounds) return;
    zoomModeRef.current = false;
    mapRef.current.fitBounds(bounds, {
      padding: { top: 104, bottom: 132, left: 340, right: 300 },
      duration,
      maxZoom: 18,
      pitch: 54,
      bearing: -18,
      easing: smoothCameraEasing,
      essential: true,
    });
    startTransition(() => setIsFullMapLanternZoom(false));
  }, [cancelPendingLanternNavigation]);

  const fitParliamentBounds = useCallback((
    parliament,
    duration = 1050,
    padding = PARLIAMENT_CAMERA_PADDING
  ) => {
    cancelPendingLanternNavigation();
    if (!mapRef.current || !parliament?.bbox) return;
    mapRef.current.fitBounds(parliament.bbox, {
      padding,
      duration,
      pitch: 54,
      bearing: -18,
      easing: smoothCameraEasing,
      essential: true,
    });
  }, [cancelPendingLanternNavigation]);

  const fitToSelectedParliament = useCallback((duration = 950) => {
    fitParliamentBounds(
      selectedParliamentData,
      duration,
      { top: 72, bottom: 84, left: 96, right: 120 }
    );
  }, [fitParliamentBounds, selectedParliamentData]);

  const flyToPoint = useCallback((lng, lat, duration = 900) => {
    cancelPendingLanternNavigation();
    mapRef.current?.flyTo({ center: [Number(lng), Number(lat)], zoom: 17, duration, pitch: 54, bearing: -18, essential: true });
  }, [cancelPendingLanternNavigation]);

  const navigationLanternIndex = useMemo(() => {
    const incidentLocationPoints = asArray(incidentLocationQuery.data);
    const devices = mapTimelineMode === 'incidents' && incidentLocationPoints.length
      ? incidentLocationPoints
      : lanterns.length ? lanterns : (overview?.points || []);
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
  }, [incidentLocationQuery.data, lanterns, mapTimelineMode, overview]);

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
    // selects a parliament.
    if (!selectedParliamentData && !showFullMapLanterns && !isResetSourceHold) {
      return emptyFeatureCollection;
    }
    return buildLanternPointsGeoJson({
      devices: displayedMapLanterns,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
    });
  }, [displayedMapLanterns, getVisibleMapLanternState, isResetSourceHold, selectedParliamentData, showFullMapLanterns]);

  const issueAreaLanternsGeoJson = useMemo(() => {
    // Do not briefly publish parliament-only issue bars after the full-map UI
    // has reset but before the cached city snapshot is installed at idle.
    if (isResetSourceHold) return emptyFeatureCollection;
    if (!isHistoricalMode) {
      if (selectedParliamentData) return emptyFeatureCollection;
      const liveIssueLanterns = mapVisibleLanterns.filter((device) => (
        isFaultIssueState(getLanternStateInfo(device).state)
      ));
      return buildLanternPointsGeoJson({
        devices: liveIssueLanterns,
        getLanternPosition,
        getLanternState: (device) => getLanternStateInfo(device).state,
      });
    }
    if (!selectedParliamentData && !selectedMapStatuses.length) return lanternsGeoJson;
    return buildLanternPointsGeoJson({
      devices: mapVisibleLanterns,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
    });
  }, [getVisibleMapLanternState, isHistoricalMode, isResetSourceHold, lanternsGeoJson, mapVisibleLanterns, selectedMapStatuses.length, selectedParliamentData]);

  const liveLanternsGeoJson = lanternsGeoJson.features.length
    ? lanternsGeoJson
    : issueAreaLanternsGeoJson;

  const liveLanternFeatureById = useMemo(() => new globalThis.Map(
    liveLanternsGeoJson.features.map((feature) => [feature.id, feature])
  ), [liveLanternsGeoJson]);

  const lanternSelectionGeoJson = useMemo(() => {
    const getFeatures = (featureIds) => Array.from(featureIds, (featureId) => (
      liveLanternFeatureById.get(featureId)
    )).filter(Boolean);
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

  const issueAreaFilterCounts = useMemo(() => {
    const counts = Object.fromEntries(ISSUE_AREA_TYPE_FILTERS.map(({ key }) => [key, 0]));
    issueAreaLanternsGeoJson.features.forEach((feature) => {
      const state = feature.properties?.state;
      const meta = ISSUE_AREA_TYPE_FILTERS.find((filter) => filter.state === state);
      if (!meta) return;
      counts[meta.key] += 1;
      counts.all += 1;
    });
    return counts;
  }, [issueAreaLanternsGeoJson]);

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
    if (!showLiveOverviewZoomTransition || !liveIssueAreaBaselineBins) {
      return emptyFeatureCollection;
    }
    return buildIssueAreaGeoJson(
      issueAreaLanternsGeoJson,
      45,
      activeIssueFilterMeta.state ? [activeIssueFilterMeta.state] : null,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter
    );
  }, [
    activeIssueColorFilter,
    activeIssueFilterMeta.state,
    issueAreaLanternsGeoJson,
    liveIssueAreaBaselineBins,
    showLiveOverviewZoomTransition,
  ]);

  const focusedIssueAreaGeoJson = useMemo(
    () => buildIssueFocusGeoJson(focusedIssueArea),
    [focusedIssueArea]
  );

  const shouldRenderDetailedLanterns = shouldBuildDetailedLanterns;

  const builtLantern3dPartsGeoJson = useMemo(() => ({
    type: 'FeatureCollection',
    features: shouldRenderDetailedLanterns ? lanternStructures.flatMap((structure) => {
      const pos = structure.position;
      const primaryLantern = displayedMapLanterns[structure.primaryIndex];
      const primaryState = getVisibleMapLanternState(primaryLantern);
      const poleCommon = {
        array_index: structure.primaryIndex,
        state: primaryState,
        pole_id: structure.poleId,
        structure_type: structure.type,
      };

      const sharedParts = [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: circlePolygonMeters(pos, 1.2, 6),
          },
          properties: {
            ...poleCommon,
            part: 'base',
            base: 0,
            height: 0.22,
          },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: circlePolygonMeters(pos, 0.45, 6),
          },
          properties: {
            ...poleCommon,
            part: 'pole',
            base: 0.18,
            height: 10.1,
          },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: circlePolygonMeters(pos, 0.55, 6),
          },
          properties: {
            ...poleCommon,
            part: 'top-collar',
            base: 9.85,
            height: 10.4,
          },
        },
      ];

      const armParts = structure.devices.flatMap(({ device, index, bearing, side }) => {
        const state = getVisibleMapLanternState(device);
        const common = {
          array_index: index,
          state,
          pole_id: structure.poleId,
          arm_slot: getArmSlot(device),
          structure_type: structure.type,
        };
        const armCenter = metersToLngLatByBearing(pos, 0.85, bearing);
        const headCenter = metersToLngLatByBearing(pos, 1.75, bearing);
        const glassCenter = structure.type === 'double-arm'
          ? metersToLngLatByBearing(headCenter, 0.08 * side, bearing + 90)
          : headCenter;

        return [
          {
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: rectanglePolygonMeters(armCenter, 1.8, 0.5, bearing),
            },
            properties: {
              ...common,
              part: 'arm',
              base: 10.05,
              height: 10.25,
            },
          },
          {
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: rectanglePolygonMeters(headCenter, 1.2, 0.8, bearing),
            },
            properties: {
              ...common,
              part: 'lamp-head',
              base: 9.85,
              height: 10.18,
            },
          },
          {
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: rectanglePolygonMeters(glassCenter, 0.9, 0.6, bearing),
            },
            properties: {
              ...common,
              part: 'lamp-glass',
              base: 10.18,
              height: 10.24,
            },
          },
        ];
      });

      return [...sharedParts, ...armParts];
    }) : [],
  }), [displayedMapLanterns, getVisibleMapLanternState, lanternStructures, shouldRenderDetailedLanterns]);
  const retainedLantern3dPartsGeoJsonRef = useRef(emptyFeatureCollection);
  if (builtLantern3dPartsGeoJson.features.length) {
    retainedLantern3dPartsGeoJsonRef.current = builtLantern3dPartsGeoJson;
  }
  const lantern3dPartsGeoJson = shouldRenderDetailedLanterns
    ? builtLantern3dPartsGeoJson
    : (isResetSourceHold
      ? retainedLantern3dPartsGeoJsonRef.current
      : emptyFeatureCollection);

  const historicalIssueLantern3dGeoJson = useMemo(() => {
    // These polygons feed layers with minzoom 15.5. Avoid generating several
    // polygons per lantern while the user is browsing hourly overview bars.
    if (!isHistoricalMode || !isFullMapLanternZoom) return emptyFeatureCollection;
    const sourceFeatures = asArray(historicalMapQuery.data?.data?.features);
    const issueFeatures = sourceFeatures.filter((feature) => {
      const props = feature.properties || {};
      const status = String(props.status || '').toUpperCase();
      return props.kind !== 'aggregate' && historicalStatusToLanternState(status) === 'CRITICAL';
    });

    return {
      type: 'FeatureCollection',
      features: issueFeatures.flatMap((feature, index) => {
        const props = feature.properties || {};
        const center = feature.geometry?.coordinates;
        if (!Array.isArray(center) || center.length < 2) return [];
        const status = String(props.status || '').toUpperCase();
        const state = historicalStatusToLanternState(status);
        const bearing = -18;
        const armCenter = metersToLngLatByBearing(center, 0.85, bearing);
        const headCenter = metersToLngLatByBearing(center, 1.75, bearing);
        const common = {
          id: props.id || props.lantern_id || props.node_id || props.eui64 || `historical-${index}`,
          array_index: index,
          state,
          status,
          label: props.label || HISTORICAL_ISSUE_LABELS[status] || status,
          color: props.color || HISTORICAL_ISSUE_COLORS[status] || '#916b00',
          lantern_id: props.lantern_id || props.node_id || props.eui64 || 'Historical issue',
          node_id: props.node_id || null,
          eui64: props.eui64 || props.node_id || null,
          lat: Number(center[1]),
          lon: Number(center[0]),
          power: props.power ?? null,
          voltage: props.voltage ?? null,
          source: props.source || 'historical',
          sampled_at: props.sampled_at || null,
        };

        return [
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 1.25, 8) },
            properties: { ...common, part: 'base', base: 0, height: 0.24 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 0.48, 8) },
            properties: { ...common, part: 'pole', base: 0.18, height: 10.2 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: circlePolygonMeters(center, 0.58, 8) },
            properties: { ...common, part: 'top-collar', base: 9.86, height: 10.42 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(armCenter, 1.85, 0.52, bearing) },
            properties: { ...common, part: 'arm', base: 10.05, height: 10.27 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(headCenter, 1.28, 0.86, bearing) },
            properties: { ...common, part: 'lamp-head', base: 9.84, height: 10.2 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(headCenter, 0.94, 0.64, bearing) },
            properties: { ...common, part: 'lamp-glass', base: 10.2, height: 10.28 },
          },
        ];
      })
    };
  }, [historicalMapQuery.data, isFullMapLanternZoom, isHistoricalMode]);

  const historicalIssueAreaGeoJson = useMemo(() => {
    if (!isHistoricalMode || !liveIssueAreaBaselineBins) return emptyFeatureCollection;
    const sourceFeatures = asArray(historicalMapQuery.data?.data?.features);
    const nonAggregateFeatures = sourceFeatures.filter((feature) => {
      if (feature.properties?.kind === 'aggregate') return false;

      if (selectedParliamentData) {
        const parliamentName = feature.properties?.parliament || feature.properties?.parlimen || feature.properties?.PARLIMEN || feature.properties?.region;
        if (normalizeName(parliamentName) !== normalizeName(selectedParliamentData.name)) {
          return false;
        }
      }

      const status = String(feature.properties?.status || '').toUpperCase();
      return historicalStatusToLanternState(status) === 'CRITICAL';
    });

    const mappedFeatures = nonAggregateFeatures.map(feature => {
      return {
        ...feature,
        properties: {
          ...feature.properties,
          state: 'CRITICAL',
        }
      };
    });

    return buildIssueAreaGeoJson(
      { type: 'FeatureCollection', features: mappedFeatures },
      45,
      null,
      liveIssueAreaBaselineBins,
      activeIssueColorFilter
    );
  }, [historicalMapQuery.data, isHistoricalMode, liveIssueAreaBaselineBins, activeIssueColorFilter, selectedParliamentData]);

  const historicalAffectedLanterns = useMemo(() => (
    historicalIssueAreaGeoJson.features.reduce(
      (total, feature) => total + Number(feature.properties?.count || 0),
      0
    )
  ), [historicalIssueAreaGeoJson]);

  // Do not publish a partially located incident snapshot. On first entering
  // incident mode, `lanterns` only contains the lightweight live overview.
  // Building against that fallback briefly draws just the incidents whose
  // coordinates happen to be in the overview, then adds the rest when the
  // dedicated location index arrives. Waiting for both queries makes the
  // first visible incident frame the complete one.
  const activeIncidentLensQuery = incidentMapLens === 'recurring'
    ? recurringIncidentQuery
    : incidentDayQuery;
  const isIncidentMapReady = Boolean(
    activeIncidentLensQuery.data !== undefined
    && incidentLocationQuery.data !== undefined
  );
  const incidentMapRecords = useMemo(() => {
    if (!isIncidentMode || !isIncidentMapReady) return [];
    const resolveIncidentPosition = (record) => {
        const device = [
          record.lantern_id,
          record.node_id,
          record.eui64,
          record.otbr_id,
          record.identity_key,
        ]
          .map((value) => navigationLanternIndex.byIdentity.get(normalizeMatchName(value)))
          .find(Boolean);
        const devicePosition = getLanternPosition(device);
        if (devicePosition) {
          return { coordinates: devicePosition, positionPrecision: 'asset' };
        }
        const groupDevices = navigationLanternIndex.byGroup.get(
          normalizeMatchName(
            record.group_id
            || record.jalan_id
            || record.blackout_group
            || record.groupId
          )
        ) || [];
        const groupPositions = groupDevices.map(getLanternPosition).filter(Boolean);
        if (!groupPositions.length) return null;
        return {
          coordinates: [
            groupPositions.reduce((sum, position) => sum + position[0], 0) / groupPositions.length,
            groupPositions.reduce((sum, position) => sum + position[1], 0) / groupPositions.length,
          ],
          positionPrecision: 'group_centroid',
        };
    };
    if (incidentMapLens === 'recurring') {
      return buildRecurringIncidentMapSnapshot(
        recurringIncidentQuery.data,
        resolveIncidentPosition,
        incidentMaintenanceQuery.data || []
      );
    }
    return consolidateIncidentGroups(buildDailyIncidentMapSnapshot(
      incidentDayQuery.data,
      resolveIncidentPosition,
      incidentMaintenanceQuery.data || []
    ));
  }, [
    incidentDayQuery.data,
    incidentMapLens,
    incidentMaintenanceQuery.data,
    isIncidentMapReady,
    isIncidentMode,
    navigationLanternIndex,
    recurringIncidentQuery.data,
  ]);
  const filteredIncidentMapRecords = useMemo(() => {
    const search = String(incidentMapFilters.query || '').trim().toLowerCase();
    return incidentMapRecords.filter((incident) => {
      const incidentTypes = new Set([
        incident.type,
        ...asArray(incident.types),
      ].map((value) => String(value || '').toLowerCase()).filter(Boolean));
      const matchesType = incidentMapFilters.type === 'all'
        || incidentTypes.has(incidentMapFilters.type);
      const matchesState = incidentMapFilters.state === 'all'
        || incident.state === incidentMapFilters.state
        || (
          incidentMapFilters.state === 'continuing'
          && ['new', 'active', 'acknowledged', 'fault'].includes(incident.state)
        )
        || (
          incidentMapFilters.state === 'recovered'
          && ['resolved', 'closed'].includes(incident.state)
        );
      if (!matchesType || !matchesState) return false;
      if (!search) return true;
      const searchable = [
        incident.parliament,
        incident.groupId,
        incident.typeLabel,
        ...asArray(incident.typeLabels),
        ...asArray(incident.warningTypes),
        ...asArray(incident.assets).flatMap((asset) => [asset.id, asset.warningType]),
      ].join(' ').toLowerCase();
      return searchable.includes(search);
    });
  }, [incidentMapFilters, incidentMapRecords]);
  const selectedMapIncident = useMemo(
    () => incidentMapRecords.find((incident) => incident.id === selectedMapIncidentId) || null,
    [incidentMapRecords, selectedMapIncidentId]
  );
  const incidentMapData = useMemo(
    () => incidentMapGeoJson(filteredIncidentMapRecords, selectedMapIncidentId, incidentMapScope),
    [filteredIncidentMapRecords, incidentMapScope, selectedMapIncidentId]
  );
  const incidentMapAssetData = useMemo(
    () => incidentAssetMapGeoJson(
      filteredIncidentMapRecords,
      selectedMapAssetId,
      incidentMapScope
    ),
    [filteredIncidentMapRecords, incidentMapScope, selectedMapAssetId]
  );
  const incidentMapGroupAreaData = useMemo(
    () => incidentGroupAreaGeoJson(
      filteredIncidentMapRecords,
      selectedMapIncidentId,
      incidentMapScope
    ),
    [filteredIncidentMapRecords, incidentMapScope, selectedMapIncidentId]
  );

  useEffect(() => {
    if (!isIncidentMode || !selectedMapIncidentId || selectedMapIncident) return;
    setSelectedMapIncidentId(null);
    setSelectedMapAssetId(null);
  }, [isIncidentMode, selectedMapIncident, selectedMapIncidentId]);

  useEffect(() => {
    if (!selectedMapAssetId || selectedMapIncident?.assets?.some((asset) => (
      normalizeMatchName(asset.id) === normalizeMatchName(selectedMapAssetId)
    ))) return;
    setSelectedMapAssetId(null);
  }, [selectedMapAssetId, selectedMapIncident]);

  const focusMapIncident = useCallback((incident) => {
    const map = mapRef.current;
    if (!map || !incident) return;
    const assetPositions = asArray(incident.assets)
      .map((asset) => getLanternPosition(asset))
      .filter(Boolean);
    const incidentPosition = getLanternPosition(incident)
      || (Number.isFinite(Number(incident.longitude)) && Number.isFinite(Number(incident.latitude))
        ? [Number(incident.longitude), Number(incident.latitude)]
        : null);
    const positions = assetPositions.length
      ? assetPositions
      : (incidentPosition ? [incidentPosition] : []);
    if (!positions.length) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (positions.length === 1) {
      const targetZoom = assetPositions.length ? 16.2 : 15.1;
      map.flyTo({
        center: positions[0],
        zoom: assetPositions.length
          ? Math.max(targetZoom, Number(map.getZoom?.()) || 0)
          : targetZoom,
        pitch: 48,
        duration: reduceMotion ? 0 : 620,
        essential: true,
      });
      return;
    }
    const bounds = positions.reduce((result, [longitude, latitude]) => ([
      [Math.min(result[0][0], longitude), Math.min(result[0][1], latitude)],
      [Math.max(result[1][0], longitude), Math.max(result[1][1], latitude)],
    ]), [[180, 90], [-180, -90]]);
    map.fitBounds(bounds, {
      padding: { top: 118, bottom: 96, left: 380, right: 400 },
      maxZoom: 16.7,
      pitch: 48,
      bearing: -12,
      duration: reduceMotion ? 0 : 680,
      essential: true,
    });
  }, []);

  const focusIncidentScope = useCallback((scopeIncidents = []) => {
    const located = asArray(scopeIncidents).flatMap((incident) => {
      const assetPositions = asArray(incident.assets)
        .map((asset) => getLanternPosition(asset))
        .filter(Boolean);
      if (assetPositions.length) return assetPositions;
      const position = getLanternPosition(incident);
      return position ? [position] : [];
    });
    if (!located.length) return;
    if (located.length === 1) {
      focusMapIncident({
        longitude: located[0][0],
        latitude: located[0][1],
      });
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    const bounds = located.reduce((result, [longitude, latitude]) => ([
      [Math.min(result[0][0], longitude), Math.min(result[0][1], latitude)],
      [Math.max(result[1][0], longitude), Math.max(result[1][1], latitude)],
    ]), [[180, 90], [-180, -90]]);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(bounds, {
      padding: { top: 118, bottom: 96, left: 370, right: 390 },
      maxZoom: 16.2,
      pitch: 48,
      bearing: -12,
      duration: reduceMotion ? 0 : 650,
      essential: true,
    });
  }, [focusMapIncident]);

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
    if (!selectedParlimenName) {
      return filtered.slice(0, 20);
    }
    return filtered;
  }, [liveGroupSnapshots, selectedParliamentData]);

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
  }, [openDataSections.lanterns, panelLanterns, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, searchQuery, selectedGroupLanterns, selectedParliamentData, visibleLanterns]);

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
        requestController = new AbortController();
        setSelectedNodeHistoryLoading(true);
        setSelectedNodeHistoryError(null);
        try {
          const telemetry = nodeId
            ? await getSelmosNodeStatusHistory(nodeId, { signal: requestController.signal })
            : selectedNode;
          if (!cancelled) {
            setSelectedNodeHistory([buildCanonicalSelmosTelemetryRow(telemetry)]);
          }
        } catch (error) {
          if (!cancelled) {
            setSelectedNodeHistoryError(error?.message || 'Live SELMOS telemetry is unavailable.');
          }
        } finally {
          if (!cancelled) {
            setSelectedNodeHistoryLoading(false);
            refreshTimer = window.setTimeout(loadSelectedHistory, 30_000);
          }
        }
        return;
      }

      requestController = new AbortController();
      setSelectedNodeHistoryLoading(true);
      setSelectedNodeHistoryError(null);
      try {
        const historyPayload = await getHeartbeatHistory(historyParams);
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
      setSelectedNodeHistory([]);
    }
    loadSelectedHistory();
    return () => {
      cancelled = true;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      requestController?.abort();
    };
  }, [selectedNode, selectedNodeIsSelmos]);

  const styledGeoJsonData = useMemo(() => {
    if (!geoJsonData) return null;
    return {
      ...geoJsonData,
      features: geoJsonData.features.map(f => {
        const key = normalizeName(getParliamentName(f));
        const isSelected = visualSelectedParliament === key;
        const isDimmed = visualSelectedParliament && !isSelected;
        return {
          ...f,
          properties: {
            ...f.properties,
            color: getParliamentColor(key),
            fillOpacity: 0,
            isSelected,
            lineOpacity: isSelected ? 1 : (isDimmed ? 0.15 : 0.8),
            weight: isSelected ? 4 : 2
          }
        }
      })
    };
  }, [geoJsonData, visualSelectedParliament]);

  const parliamentLabelsGeoJson = useMemo(() => {
    if (!parliaments.length) return null;
    return {
      type: 'FeatureCollection',
      features: parliaments.map((p) => {
        const isSelected = visualSelectedParliament === p.key;
        const isDimmed = visualSelectedParliament && !isSelected;
        const centerLng = (p.bbox[0][0] + p.bbox[1][0]) / 2;
        const centerLat = (p.bbox[0][1] + p.bbox[1][1]) / 2;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [centerLng, centerLat] },
          properties: {
            label: p.name,
            opacity: isDimmed ? 0.3 : 1
          }
        };
      })
    };
  }, [parliaments, visualSelectedParliament]);

  const selectParliament = useCallback((parliament) => {
    // Keep the camera animation lightweight. Selection state is committed by
    // the post-camera settle path, after detailed basemap tiles are ready.
    cancelCameraSettle();
    cancelPendingGroupSelectionCommit();
    const isDeselecting = selectedParliament === parliament.key;
    if (!isDeselecting) {
      // Switch the lightweight visual scope before moving the camera. The
      // existing points stay mounted but use the neutral lantern treatment,
      // while overview issue columns are removed immediately.
      parliamentTransitionLanternsRef.current = lanterns;
      setParliamentVisualTarget(parliament.key);
      // Warm the scoped snapshot while Mapbox animates. The query has no
      // observer yet, so parsing it cannot reconcile the map component during
      // the camera transition.
      void prefetchMapDetailOverview(queryClient, parliament.key);
    } else {
      setParliamentVisualTarget(null);
    }
    zoomModeRef.current = false;
    mapMovingRef.current = true;
    mapShellRef.current?.classList.add('map-camera-moving');
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    const scheduleSelectionFallback = (applySelection, duration) => {
      const commitWhenCameraStops = () => {
        if (pendingParliamentSelectionRef.current?.apply !== applySelection) return;
        if (mapRef.current?.isMoving?.()) {
          parliamentSelectionFrameRef.current = window.setTimeout(
            commitWhenCameraStops,
            CAMERA_IDLE_FALLBACK_MS
          );
          return;
        }
        pendingParliamentSelectionRef.current = null;
        applySelection();
        mapMovingRef.current = false;
        mapShellRef.current?.classList.remove('map-camera-moving');
        parliamentSelectionFrameRef.current = 0;
      };
      parliamentSelectionFrameRef.current = window.setTimeout(
        commitWhenCameraStops,
        duration + CAMERA_IDLE_FALLBACK_MS + 500
      );
    };

    if (isDeselecting) {
      // Deselecting: Zoom back out to the full map
      const duration = PARLIAMENT_CAMERA_DURATION_MS;
      const applySelection = () => {
        setIsFullMapLanternZoom(false);
        setSelectedParliament(null);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setOpenDataSections((current) => ({ ...current, lanterns: false }));
      };
      pendingParliamentSelectionRef.current = { apply: applySelection };
      mapRef.current?.easeTo({
        ...FULL_MAP_CAMERA_OPTIONS,
        duration,
        easing: smoothCameraEasing,
        essential: true,
      });
      scheduleSelectionFallback(applySelection, duration);
    } else {
      // Selecting: Zoom into the specific parliament bounding box
      const duration = selectedParliament ? 420 : PARLIAMENT_CAMERA_DURATION_MS;
      const applySelection = () => {
        setIsFullMapLanternZoom(false);
        setSelectedParliament(parliament.key);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
      };
      pendingParliamentSelectionRef.current = { apply: applySelection };
      fitParliamentBounds(parliament, duration);
      scheduleSelectionFallback(applySelection, duration);
    }
  }, [cancelCameraSettle, cancelPendingGroupSelectionCommit, fitParliamentBounds, lanterns, queryClient, selectedParliament]);

  const selectIssueArea = useCallback((issueArea) => {
    const lng = Number(issueArea?.centerLng ?? issueArea?.lon ?? issueArea?.lng);
    const lat = Number(issueArea?.centerLat ?? issueArea?.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    const parliament = parliaments.find((item) => isPointInsideFeature([lng, lat], item.feature));
    clearIssueAreaHover();
    mapRef.current?.flyTo({
      center: [lng, lat],
      zoom: isHistoricalMode ? 17.5 : 16.35,
      pitch: isHistoricalMode ? 62 : 0,
      bearing: isHistoricalMode ? -18 : 0,
      duration: 800,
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
        // Allow Mapbox's final camera frame to reach the screen before React
        // updates the selected card, stats, highlight source, and lantern list.
        // Two presentation frames remove the small settle hitch without
        // changing the final state or any interaction semantics.
        groupSelectionCommitFrameRef.current = window.requestAnimationFrame(() => {
          groupSelectionCommitFrameRef.current = window.requestAnimationFrame(() => {
            groupSelectionCommitFrameRef.current = 0;
            if (groupSelectionCommitSequenceRef.current !== commitSequence) return;
            startTransition(commit);
          });
        });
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
        parliamentSelectionFrameRef.current = 0;
      };
      parliamentSelectionFrameRef.current = window.setTimeout(
        commitWhenCameraStops,
        duration + CAMERA_IDLE_FALLBACK_MS + 400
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
        activeMap.fitBounds(selectedParliamentData.bbox, {
          padding: { top: 104, bottom: 132, left: 340, right: 300 },
          duration,
          pitch: 54,
          bearing: -18,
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
      // previous map-status filter into the group view and silently hide part
      // of the selected set.
      setSelectedMapStatuses([]);
      setSelectedNode(null);
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setShowIncidentsPanel(true);
      setOpenDataSections((current) => ({ ...current, lanterns: true }));
    }, (activeMap) => {
      if (!bounds) return;
      zoomModeRef.current = false;
      activeMap.fitBounds(bounds, {
        padding: { top: 104, bottom: 132, left: 340, right: 300 },
        duration,
        maxZoom: 18,
        pitch: 54,
        bearing: -18,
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

  const openLanternDetails = useCallback((node) => {
    const position = getLanternPosition(node);
    const map = mapRef.current;

    cancelPendingLanternNavigation();
    if (map?.isMoving?.()) map.stop();

    const navigationId = lanternNavigationSequenceRef.current + 1;
    lanternNavigationSequenceRef.current = navigationId;
    pendingLanternNavigationRef.current = { id: navigationId, node };
    setHoveredNode(null);

    if (position && map) {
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
      parliamentSelectionFrameRef.current = 0;
    };
    parliamentSelectionFrameRef.current = window.setTimeout(
      commitWhenCameraStops,
      duration + CAMERA_IDLE_FALLBACK_MS + 500
    );
  };

  const changeMapType = (type) => {
    setMapType(type);
    if (mapRef.current) {
      if (type === '3d') { mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 }); }
      else { mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 }); }
    }
  };

  const closeMapContextMenu = useCallback(() => {
    setMapContextMenu(null);
    setIsSettingsOpen(false);
  }, []);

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

  const openMapContextMenu = useCallback((event) => {
    event.preventDefault();
    rightClickMoveCleanupRef.current?.();
    const gesture = rightClickGestureRef.current;
    const pressDuration = gesture ? performance.now() - gesture.startedAt : 0;
    const isQuickRightClick = gesture && !gesture.moved && pressDuration <= 420;
    rightClickGestureRef.current = null;

    if (!isQuickRightClick) {
      closeMapContextMenu();
      return;
    }

    const rect = mapShellRef.current?.getBoundingClientRect();
    if (!rect) return;

    const menuWidth = 318;
    const menuHeight = 320;
    const padding = 12;
    const rawX = event.clientX - rect.left;
    const rawY = event.clientY - rect.top;
    const maxX = Math.max(padding, rect.width - menuWidth - padding);
    const maxY = Math.max(padding, rect.height - menuHeight - padding);

    setMapContextMenu({
      x: Math.min(Math.max(rawX, padding), maxX),
      y: Math.min(Math.max(rawY, padding), maxY),
    });
    setIsSettingsOpen(false);
  }, [closeMapContextMenu]);

  useEffect(() => {
    if (!mapContextMenu) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeMapContextMenu();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeMapContextMenu, mapContextMenu]);

  const interactiveLayerIds = useMemo(() => {
    const layers = ['parliament-fill'];
    if (showFullMapIssueBars) {
      layers.push('issue-area-column');
    }
    if (isHistoricalMode) {
      layers.push('historical-issue-area-column');
      if (isFullMapLanternZoom) {
        layers.push(
          'historical-issue-lantern-base',
          'historical-issue-lantern-pole',
          'historical-issue-lantern-collar',
          'historical-issue-lantern-arm',
          'historical-issue-lantern-head',
          'historical-issue-lantern-glass'
        );
      }
    }
    if (isIncidentMode) {
      layers.push(
        'incident-map-asset-hit-area',
        'incident-map-asset-point',
        'incident-map-asset-icon',
        'incident-map-group-hit-area',
        'incident-map-group-point',
        'incident-map-cluster-halo',
        'incident-map-cluster-badge'
      );
    }
    if (focusedIssueAreaGeoJson.features.length > 0) {
      layers.push('focused-issue-area-fill');
    }
    if (isFullMapLanternZoom) {
      layers.push(...LANTERN_INTERACTION_LAYER_IDS);
    }
    return layers;
  }, [focusedIssueAreaGeoJson, isHistoricalMode, isIncidentMode, isFullMapLanternZoom, showFullMapIssueBars]);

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

  const onMouseMove = useCallback((e) => {
    if (mapMovingRef.current || e.target?.isMoving?.()) return;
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
  }, [isIncidentMode, queryInteractiveFeatures]);

  const syncFullMapZoomMode = useCallback((map) => {
    const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
    const nextIsLanternZoom = zoom >= FULL_MAP_LANTERN_ZOOM - 0.35;
    const shouldEnter = zoom >= FULL_MAP_LANTERN_ZOOM;
    const shouldStay = zoomModeRef.current && nextIsLanternZoom;
    const next = shouldEnter || shouldStay;
    if (zoomModeRef.current !== next) {
      zoomModeRef.current = next;
      setIsFullMapLanternZoom(next);
    }
  }, []);

  const syncLive3dZoomMode = useCallback((map) => {
    const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
    const shouldEnter = zoom >= LIVE_3D_LANTERN_MIN_ZOOM;
    const shouldStay = (
      live3dZoomModeRef.current
      && zoom >= LIVE_3D_LANTERN_MIN_ZOOM - 0.35
    );
    const next = shouldEnter || shouldStay;
    if (live3dZoomModeRef.current !== next) {
      live3dZoomModeRef.current = next;
      setIsLive3dLanternZoom(next);
    }
  }, []);

  const handleMoveStart = useCallback((event) => {
    mapMovingRef.current = true;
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
  }, [cancelCameraSettle, clearIncidentMapHover, clearIssueAreaHover]);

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
    }

    const finishCameraSettle = () => {
      if (settled) return;
      settled = true;
      cancelCameraSettle();

      syncFullMapZoomMode(event.target);
      syncLive3dZoomMode(event.target);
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
        commitOverviewSnapshot(pendingOverview);
      }

      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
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
    commitOverviewSnapshot,
    commitPendingLanternNavigation,
    isHistoricalMode,
    queueHeartbeatSnapshot,
    syncDetailedViewportBounds,
    syncFullMapZoomMode,
    syncHistoricalViewport,
    syncLive3dZoomMode,
  ]);

  useEffect(() => () => {
    if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
    if (parliamentSelectionFrameRef.current) window.clearTimeout(parliamentSelectionFrameRef.current);
    if (resetCommitFrameRef.current) window.cancelAnimationFrame(resetCommitFrameRef.current);
    if (resetSourceCleanupRef.current) {
      const pendingCleanup = resetSourceCleanupRef.current;
      if (pendingCleanup.type === 'idle') window.cancelIdleCallback(pendingCleanup.id);
      else window.clearTimeout(pendingCleanup.id);
    }
    if (lanternNavigationTimerRef.current) window.clearTimeout(lanternNavigationTimerRef.current);
    if (heartbeatCommitTimerRef.current) window.clearTimeout(heartbeatCommitTimerRef.current);
    cancelPendingGroupSelectionCommit();
    rightClickMoveCleanupRef.current?.();
    cancelCameraSettle();
    pendingParliamentSelectionRef.current = null;
    pendingLanternNavigationRef.current = null;
    pendingHeartbeatsRef.current = null;
  }, [cancelCameraSettle, cancelPendingGroupSelectionCommit]);

  return (
    <div
      ref={mapShellRef}
      className="map-performance-shell relative flex h-full w-full overflow-hidden rounded-none bg-slate-100 dark:bg-[#000000] text-slate-900 dark:text-white transition-colors duration-300"
      onPointerDown={trackRightClickStart}
      onContextMenu={openMapContextMenu}
    >
      <LatestHeartbeatBridge onSnapshot={queueHeartbeatSnapshot} />

      <div className="absolute inset-0 z-0 bg-[#15191f]">
        <Map
          key={currentMapStyleKey}
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          reuseMaps
          precompilePrograms
          performanceMetricsCollection={false}
          refreshExpiredTiles={false}
          fadeDuration={0}
          crossSourceCollisions={false}
          renderWorldCopies={false}

          minZoom={1}
          maxZoom={22}

          onMouseMove={onMouseMove}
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
            registerIncidentLanternIcon(map);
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

            map.setFog({
              color: isBasemapDark ? '#000000' : 'rgb(240, 245, 250)',
              'high-color': isBasemapDark ? '#000000' : 'rgb(180, 200, 230)',
              'horizon-blend': 0.08,
            });

            try {
              const style = map.getStyle();
              style?.layers?.forEach((layer) => {
                if (layer.type !== 'symbol' || layer.source !== 'composite') return;
                const isRoadNameLayer = layer.id.includes('road-label');
                map.setLayoutProperty(layer.id, 'visibility', isRoadNameLayer ? 'visible' : 'none');
              });
            } catch (err) {
              console.warn('Could not simplify base map labels', err);
            }

            if (isBasemapDark) {
              try {
                // Keep the dark map readable even when optional local road GeoJSON is unavailable.
                const darkLayers = ['background', 'water', 'landuse', 'national-park'];
                darkLayers.forEach(l => {
                  if (map.getLayer(l)) {
                    map.setPaintProperty(l, l === 'background' ? 'background-color' : 'fill-color', l === 'water' ? '#0d1720' : '#15191f');
                  }
                });

                const style = map.getStyle();
                if (style && style.layers) {
                  style.layers.forEach((layer) => {

                    // 2. Flatten 3D building extrusions to flat 2D buildings
                    if (layer.id.includes('building')) {
                      if (layer.type === 'fill') {
                        map.setPaintProperty(layer.id, 'fill-color', '#111622');
                        map.setPaintProperty(layer.id, 'fill-opacity', 0.85);
                      } else if (layer.type === 'fill-extrusion') {
                        map.removeLayer(layer.id);
                      }
                    }

                    // 3. Keep native Mapbox roads visible as the primary map context.
                    if (layer.type === 'line' && layer.id.includes('road')) {
                      map.setPaintProperty(layer.id, 'line-color', '#9ca3af');
                      map.setPaintProperty(layer.id, 'line-width', ['interpolate', ['linear'], ['zoom'], 10, 0.45, 14, 0.9, 18, 1.5]);
                      map.setPaintProperty(layer.id, 'line-opacity', ['interpolate', ['linear'], ['zoom'], 10, 0.28, 14, 0.42, 18, 0.62]);
                    }

                    // 4. Keep only road/Jalan names from the Mapbox base style.
                    if (layer.type === 'symbol' && layer.source === 'composite' && layer.id.includes('road-label')) {
                      try {
                        map.setPaintProperty(layer.id, 'text-color', '#ffffff');
                        map.setPaintProperty(layer.id, 'text-halo-color', '#000000');
                        map.setPaintProperty(layer.id, 'text-halo-width', 1);
                        map.setPaintProperty(layer.id, 'text-opacity', 0.5);
                      } catch (err) {
                        console.debug('Unable to style road label layer', err);
                      }
                    }
                  });
                }
              } catch (err) {
                console.warn('Could not override mapbox style', err);
              }
            }
          }}
          onClick={(e) => {
            const features = queryInteractiveFeatures(e);
            if (!features.length) {
              if (isIncidentMode) {
                setSelectedMapIncidentId(null);
                setSelectedMapAssetId(null);
                setIncidentMapScope(null);
                clearIncidentMapHover();
              }
              return;
            }

            const incidentAssetFeature = features.find((feature) => (
              feature.properties?.asset_id
              || feature.properties?.marker_kind === 'incident_lantern'
            ));
            if (incidentAssetFeature) {
              const properties = incidentAssetFeature.properties || {};
              const incident = incidentMapRecords.find((item) => item.id === properties.incident_id)
                || incidentMapRecords.find((item) => asArray(item.assets).some((candidate) => (
                  normalizeMatchName(candidate.id) === normalizeMatchName(properties.asset_id)
                )));
              const asset = incident?.assets?.find((item) => (
                normalizeMatchName(item.id) === normalizeMatchName(properties.asset_id)
              ));
              if (incident && asset) {
                setSelectedMapIncidentId(incident.id);
                setSelectedMapAssetId(asset.id);
                setIncidentMapScope({
                  parliament: incident.parliament,
                  groupId: incident.groupId,
                  assetId: asset.id,
                });
                focusMapIncident({ ...incident, ...asset, assets: [asset] });
              }
              return;
            }

            const incidentFeature = features.find((feature) => (
              feature.properties?.incident_id
              && feature.properties?.marker_kind !== 'incident_lantern'
            ));
            if (incidentFeature) {
              const incidentId = incidentFeature.properties?.incident_id;
              const incident = incidentMapRecords.find((item) => item.id === incidentId);
              if (incident) {
                setSelectedMapIncidentId(incident.id);
                setSelectedMapAssetId(null);
                setIncidentMapScope({
                  parliament: incident.parliament,
                  groupId: incident.groupId,
                });
                focusMapIncident(incident);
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
              setSelectedMapIncidentId(null);
              setSelectedMapAssetId(null);
              setIncidentMapScope(null);
              clearIncidentMapHover();
              return;
            }

            const historicalLanternFeature = features.find(f => String(f.layer.id || '').startsWith('historical-issue-lantern-'));
            if (historicalLanternFeature) {
              const props = historicalLanternFeature.properties || {};
              const coordinates = historicalLanternFeature.geometry?.coordinates?.[0]?.[0]
                ? historicalLanternFeature.geometry.coordinates[0].reduce((acc, item) => [acc[0] + item[0], acc[1] + item[1]], [0, 0]).map((value) => value / historicalLanternFeature.geometry.coordinates[0].length)
                : [Number(props.lon), Number(props.lat)];
              openLanternDetails({
                id: props.id || props.lantern_id || props.node_id,
                source: props.source,
                lantern_id: props.lantern_id,
                eui64: props.eui64,
                node_id: props.node_id,
                current_state: props.state || props.status,
                derived_status: props.state || props.status,
                health_status: props.state || props.status,
                last_seen_at: props.sampled_at,
                historical_sample_at: props.sampled_at,
                lat: Number(coordinates[1]),
                lon: Number(coordinates[0]),
              });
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
              if (node) openLanternDetails(node);
              return;
            }

            const parliamentFeature = features.find(f => f.layer.id === 'parliament-fill');
            if (parliamentFeature) {
              const key = normalizeName(getParliamentName(parliamentFeature));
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
              openLanternDetails(node);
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

          {roadsGeoJson && isBasemapDark && (
            <Source id="road-network" type="geojson" data={roadsGeoJson}>
              <Layer
                id="road-glow"
                type="line"
                maxzoom={17}
                paint={{
                  'line-color': '#0ea5e9',
                  'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 15, 1],
                  'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 8, 15, 2],
                  'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 0.2]
                }}
              />
            </Source>
          )}

          <BoundaryLayers
            isDarkMode={isBasemapDark}
            parliamentLabelsGeoJson={parliamentLabelsGeoJson}
            styledGeoJsonData={styledGeoJsonData}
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

          {showLiveOverviewZoomTransition && (
            <IssueAreaLayers
              data={issueAreaGeoJson}
              isDarkMode={isBasemapDark}
              maxZoom={FULL_MAP_LANTERN_ZOOM}
            />
          )}

          {isIncidentMode && incidentMapGroupAreaData.features.length > 0 && (
            <Source
              id="incident-map-group-area-source"
              type="geojson"
              data={incidentMapGroupAreaData}
              buffer={32}
            >
              <Layer
                id="incident-map-group-area-fill"
                type="fill"
                minzoom={13.25}
                paint={{
                  'fill-color': '#facc15',
                  'fill-opacity': [
                    'interpolate', ['linear'], ['zoom'],
                    13.25, 0.1,
                    15, 0.17,
                    18, 0.12,
                  ],
                }}
              />
              <Layer
                id="incident-map-group-area-glow"
                type="line"
                minzoom={13.25}
                paint={{
                  'line-color': '#fbbf24',
                  'line-width': [
                    'interpolate', ['linear'], ['zoom'],
                    13.25, 6,
                    17, 10,
                  ],
                  'line-opacity': 0.24,
                  'line-blur': 3,
                }}
              />
              <Layer
                id="incident-map-group-area-outline"
                type="line"
                minzoom={13.25}
                paint={{
                  'line-color': '#fde047',
                  'line-width': [
                    'interpolate', ['linear'], ['zoom'],
                    13.25, 2.25,
                    17, 3.5,
                  ],
                  'line-opacity': 0.98,
                }}
              />
            </Source>
          )}

          {isIncidentMode && (
            <Source
              id="incident-map-groups-source"
              type="geojson"
              data={incidentMapData}
              cluster
              clusterMaxZoom={14}
              clusterRadius={42}
              clusterProperties={{
                affected_total: ['+', ['coalesce', ['get', 'remaining_count'], 0]],
                recovered_total: ['+', ['coalesce', ['get', 'recovered_count'], 0]],
                open_group_total: ['+', ['coalesce', ['get', 'open_group'], 0]],
                group_total: ['+', 1],
                recurrence_total: ['+', ['coalesce', ['get', 'recurrence_count'], 0]],
                scope_active_total: [
                  '+',
                  ['case', ['boolean', ['get', 'scope_active'], false], 1, 0],
                ],
                scope_match_total: [
                  '+',
                  ['case', ['boolean', ['get', 'scope_match'], false], 1, 0],
                ],
              }}
            >
              <Layer
                id="incident-map-cluster-halo"
                type="circle"
                filter={['has', 'point_count']}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'group_total'], ['get', 'point_count']],
                    1, 19,
                    10, 27,
                    50, 36,
                  ],
                  'circle-color': [
                    'case',
                    ['>', ['coalesce', ['get', 'open_group_total'], 0], 0],
                    '#ff304f',
                    '#00e887',
                  ],
                  'circle-opacity': ['*', 0.2, INCIDENT_CLUSTER_SCOPE_OPACITY],
                }}
              />
              <Layer
                id="incident-map-cluster-badge"
                type="circle"
                filter={['has', 'point_count']}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'group_total'], ['get', 'point_count']],
                    1, 12,
                    10, 17,
                    50, 23,
                  ],
                  'circle-color': [
                    'case',
                    ['>', ['coalesce', ['get', 'open_group_total'], 0], 0],
                    '#ff304f',
                    '#00e887',
                  ],
                  'circle-opacity': ['*', 0.96, INCIDENT_CLUSTER_SCOPE_OPACITY],
                  'circle-stroke-color': '#ffffff',
                  'circle-stroke-width': 2.5,
                  'circle-stroke-opacity': 0.92,
                }}
              />
              <Layer
                id="incident-map-cluster-count"
                type="symbol"
                filter={['has', 'point_count']}
                layout={{
                  'text-field': incidentMapLens === 'recurring'
                    ? ['concat', ['to-string', ['coalesce', ['get', 'recurrence_total'], 0]], '×']
                    : [
                      'case',
                      ['>', ['coalesce', ['get', 'open_group_total'], 0], 0],
                      ['to-string', ['get', 'open_group_total']],
                      ['concat', '✓ ', ['to-string', ['get', 'group_total']]],
                    ],
                  'text-size': 10,
                  'text-font': ['DIN Offc Pro Bold', 'Arial Unicode MS Bold'],
                  'text-allow-overlap': true,
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-opacity': INCIDENT_CLUSTER_SCOPE_OPACITY,
                  'text-halo-color': 'rgba(15,23,42,0.35)',
                  'text-halo-width': 1,
                }}
              />
              <Layer
                id="incident-map-group-hit-area"
                type="circle"
                minzoom={14}
                filter={['!', ['has', 'point_count']]}
                paint={{
                  'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 20, 15],
                  'circle-color': INCIDENT_STATUS_COLOR,
                  'circle-opacity': 0.02,
                }}
              />
              <Layer
                id="incident-map-group-recurring-ring"
                type="circle"
                minzoom={14}
                filter={[
                  'all',
                  ['!', ['has', 'point_count']],
                  ['boolean', ['get', 'recurrent'], false],
                ]}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'status_count'], 1],
                    1, 11,
                    20, 16,
                    100, 21,
                  ],
                  'circle-color': 'transparent',
                  'circle-stroke-color': '#a78bfa',
                  'circle-stroke-width': 3,
                  'circle-stroke-opacity': [
                    '*', INCIDENT_SCOPE_OPACITY,
                    ['max',
                      ['interpolate', ['linear'], ['zoom'], 14, 0.95, 15.8, 0.55, INCIDENT_GROUP_MAX_ZOOM, 0],
                      ['case', ['==', ['get', 'has_mapped_assets'], false], 0.85, 0]
                    ]
                  ],
                }}
              />
              <Layer
                id="incident-map-group-affected-halo"
                type="circle"
                minzoom={14}
                filter={[
                  'all',
                  ['!', ['has', 'point_count']],
                  ['==', ['get', 'map_status'], 'affected'],
                ]}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'status_count'], 1],
                    1, 15,
                    20, 20,
                    100, 25,
                  ],
                  'circle-color': '#ff3b58',
                  'circle-opacity': ['*', 0.3, INCIDENT_AFFECTED_OPACITY],
                  'circle-blur': 0.35,
                }}
              />
              <Layer
                id="incident-map-group-recovered-halo"
                type="circle"
                minzoom={14}
                filter={[
                  'all',
                  ['!', ['has', 'point_count']],
                  ['==', ['get', 'map_status'], 'recovered'],
                ]}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'status_count'], 1],
                    1, 15,
                    20, 20,
                    100, 25,
                  ],
                  'circle-color': '#00ff99',
                  'circle-opacity': ['*', 0.28, INCIDENT_RECOVERED_OPACITY],
                  'circle-blur': 0.35,
                }}
              />
              <Layer
                id="incident-map-group-point"
                type="circle"
                minzoom={14}
                filter={['!', ['has', 'point_count']]}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['coalesce', ['get', 'status_count'], 1],
                    1, ['case', ['boolean', ['get', 'selected'], false], 10, 8],
                    20, ['case', ['boolean', ['get', 'selected'], false], 15, 12],
                    100, ['case', ['boolean', ['get', 'selected'], false], 19, 16],
                  ],
                  'circle-color': INCIDENT_STATUS_COLOR,
                  'circle-opacity': [
                    '*',
                    ['case',
                      ['==', ['get', 'map_status'], 'affected'],
                      INCIDENT_AFFECTED_OPACITY,
                      ['==', ['get', 'map_status'], 'recovered'],
                      INCIDENT_RECOVERED_OPACITY,
                      INCIDENT_SCOPE_OPACITY
                    ],
                    ['max',
                      ['interpolate', ['linear'], ['zoom'], 14, 0.97, 15.75, 0.58, INCIDENT_GROUP_MAX_ZOOM, 0],
                      ['case', ['==', ['get', 'has_mapped_assets'], false], 0.85, 0]
                    ]
                  ],
                  'circle-stroke-color': [
                    'case',
                    ['boolean', ['get', 'selected'], false], '#67e8f9',
                    ['==', ['get', 'map_status'], 'affected'], '#ffe4e8',
                    ['==', ['get', 'map_status'], 'recovered'], '#d1fae5',
                    '#ffffff',
                  ],
                  'circle-stroke-width': [
                    'case',
                    ['boolean', ['get', 'selected'], false], 4,
                    ['==', ['get', 'map_status'], 'affected'], 3,
                    ['==', ['get', 'map_status'], 'recovered'], 3,
                    2,
                  ],
                  'circle-stroke-opacity': [
                    'case',
                    ['==', ['get', 'map_status'], 'affected'], INCIDENT_AFFECTED_OPACITY,
                    ['==', ['get', 'map_status'], 'recovered'], INCIDENT_RECOVERED_OPACITY,
                    INCIDENT_SCOPE_OPACITY,
                  ],
                }}
              />
              <Layer
                id="incident-map-group-count"
                type="symbol"
                minzoom={14}
                filter={['!', ['has', 'point_count']]}
                layout={{
                  'text-field': incidentMapLens === 'recurring'
                    ? ['coalesce', ['get', 'marker_label'], ['to-string', ['get', 'recurrence_count']]]
                    : [
                      'case',
                      ['==', ['get', 'map_status'], 'recovered'],
                      ['case',
                        ['>', ['get', 'status_count'], 0],
                        ['concat', '✓ ', ['to-string', ['get', 'status_count']]],
                        '✓'
                      ],
                      ['to-string', ['get', 'status_count']],
                    ],
                  'text-size': 10,
                  'text-font': ['DIN Offc Pro Bold', 'Arial Unicode MS Bold'],
                  'text-allow-overlap': true,
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-opacity': [
                    '*', INCIDENT_SCOPE_OPACITY,
                    ['max',
                      ['interpolate', ['linear'], ['zoom'], 14, 1, 15.75, 0.55, INCIDENT_GROUP_MAX_ZOOM, 0],
                      ['case', ['==', ['get', 'has_mapped_assets'], false], 0.85, 0]
                    ]
                  ],
                  'text-halo-color': 'rgba(15,23,42,0.35)',
                  'text-halo-width': 1,
                }}
              />
            </Source>
          )}

          {isIncidentMode && (
            <Source
              id="incident-map-assets-source"
              type="geojson"
              data={incidentMapAssetData}
              buffer={24}
            >
              <Layer
                id="incident-map-asset-hit-area"
                type="circle"
                minzoom={INCIDENT_ASSET_MIN_ZOOM}
                paint={{
                  'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 18, 13],
                  'circle-color': INCIDENT_STATUS_COLOR,
                  'circle-opacity': 0.02,
                }}
              />
              <Layer
                id="incident-map-asset-recurring-ring"
                type="circle"
                minzoom={INCIDENT_ASSET_MIN_ZOOM}
                filter={['boolean', ['get', 'recurrent'], false]}
                paint={{
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 8, 17, 13],
                  'circle-color': 'transparent',
                  'circle-stroke-color': '#a78bfa',
                  'circle-stroke-width': 2.5,
                  'circle-stroke-opacity': INCIDENT_SCOPE_OPACITY,
                }}
              />
              <Layer
                id="incident-map-asset-affected-halo"
                type="circle"
                minzoom={INCIDENT_ASSET_MIN_ZOOM}
                filter={['==', ['get', 'map_status'], 'affected']}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['zoom'],
                    INCIDENT_ASSET_MIN_ZOOM, 8,
                    INCIDENT_ASSET_ICON_MIN_ZOOM, 13,
                    18, 15,
                  ],
                  'circle-color': '#ff3b58',
                  'circle-opacity': [
                    '*', 0.28, INCIDENT_AFFECTED_OPACITY,
                    ['interpolate', ['linear'], ['zoom'], INCIDENT_ASSET_MIN_ZOOM, 0.35, 15.35, 1],
                  ],
                  'circle-blur': 0.35,
                }}
              />
              <Layer
                id="incident-map-asset-recovered-halo"
                type="circle"
                minzoom={INCIDENT_ASSET_MIN_ZOOM}
                filter={['==', ['get', 'map_status'], 'recovered']}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['zoom'],
                    INCIDENT_ASSET_MIN_ZOOM, 8,
                    INCIDENT_ASSET_ICON_MIN_ZOOM, 13,
                    18, 15,
                  ],
                  'circle-color': '#00ff99',
                  'circle-opacity': [
                    '*', 0.26, INCIDENT_RECOVERED_OPACITY,
                    ['interpolate', ['linear'], ['zoom'], INCIDENT_ASSET_MIN_ZOOM, 0.35, 15.35, 1],
                  ],
                  'circle-blur': 0.35,
                }}
              />
              <Layer
                id="incident-map-asset-point"
                type="circle"
                minzoom={INCIDENT_ASSET_MIN_ZOOM}
                paint={{
                  'circle-radius': [
                    'interpolate', ['linear'], ['zoom'],
                    INCIDENT_ASSET_MIN_ZOOM, 4,
                    INCIDENT_ASSET_ICON_MIN_ZOOM, 9,
                    18, 11,
                  ],
                  'circle-color': INCIDENT_STATUS_COLOR,
                  'circle-opacity': [
                    '*',
                    ['case',
                      ['==', ['get', 'map_status'], 'affected'],
                      INCIDENT_AFFECTED_OPACITY,
                      ['==', ['get', 'map_status'], 'recovered'],
                      INCIDENT_RECOVERED_OPACITY,
                      INCIDENT_SCOPE_OPACITY
                    ],
                    ['interpolate', ['linear'], ['zoom'], INCIDENT_ASSET_MIN_ZOOM, 0, 15.35, 0.96],
                  ],
                  'circle-stroke-color': [
                    'case',
                    ['boolean', ['get', 'selected'], false], '#67e8f9',
                    ['==', ['get', 'map_status'], 'affected'], '#ffe4e8',
                    ['==', ['get', 'map_status'], 'recovered'], '#d1fae5',
                    '#ffffff',
                  ],
                  'circle-stroke-width': [
                    'case',
                    ['boolean', ['get', 'selected'], false], 4,
                    ['==', ['get', 'map_status'], 'affected'], 2.5,
                    ['==', ['get', 'map_status'], 'recovered'], 2.5,
                    1.75,
                  ],
                  'circle-stroke-opacity': [
                    'case',
                    ['==', ['get', 'map_status'], 'affected'], INCIDENT_AFFECTED_OPACITY,
                    ['==', ['get', 'map_status'], 'recovered'], INCIDENT_RECOVERED_OPACITY,
                    INCIDENT_SCOPE_OPACITY,
                  ],
                }}
              />
              <Layer
                id="incident-map-asset-icon"
                type="symbol"
                minzoom={INCIDENT_ASSET_ICON_MIN_ZOOM}
                layout={{
                  'icon-image': 'incident-lantern',
                  'icon-size': ['interpolate', ['linear'], ['zoom'], INCIDENT_ASSET_ICON_MIN_ZOOM, 0.58, 19, 0.82],
                  'icon-allow-overlap': true,
                  'icon-ignore-placement': true,
                }}
                paint={{
                  'icon-opacity': INCIDENT_SCOPE_OPACITY,
                }}
              />
              <Layer
                id="incident-map-asset-label"
                type="symbol"
                minzoom={17.2}
                layout={{
                  'text-field': ['get', 'asset_id'],
                  'text-size': 9,
                  'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'],
                  'text-offset': [0, 2.1],
                  'text-anchor': 'top',
                  'text-optional': true,
                  'text-padding': 8,
                }}
                paint={{
                  'text-color': '#e2e8f0',
                  'text-opacity': INCIDENT_SCOPE_OPACITY,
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
                maxzoom={HISTORICAL_LANTERN_MIN_ZOOM}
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
            <Source id="historical-issue-lantern-3d-source" type="geojson" data={historicalIssueLantern3dGeoJson} buffer={0}>
              <Layer
                id="historical-issue-lantern-base"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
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
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'pole']}
                paint={{
                  'fill-extrusion-color': '#94a3b8',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-collar"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'top-collar']}
                paint={{
                  'fill-extrusion-color': '#cbd5e1',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-arm"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'arm']}
                paint={{
                  'fill-extrusion-color': '#94a3b8',
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-head"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'lamp-head']}
                paint={{
                  'fill-extrusion-color': ['coalesce', ['get', 'color'], '#916b00'],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 1,
                }}
              />
              <Layer
                id="historical-issue-lantern-glass"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'lamp-glass']}
                paint={{
                  'fill-extrusion-color': ['coalesce', ['get', 'color'], '#916b00'],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'base'],
                  'fill-extrusion-opacity': 0.92,
                }}
              />
            </Source>
          )}

          {!usesHistoricalSnapshot && (
            <LanternLayers
              isDarkMode={isBasemapDark}
              suppressLanternsDuringParliamentTransition={isParliamentVisualTransition}
              lantern3dPartsGeoJson={lantern3dPartsGeoJson}
              lanternsGeoJson={liveLanternsGeoJson}
              pointMinZoom={visualSelectedParliament ? undefined : FULL_MAP_LANTERN_ZOOM}
              showDetailedLanterns={shouldRenderDetailedLanterns}
              showOfflineCircles={!selectedMapStatuses.length || selectedMapStatuses.includes('OFFLINE')}
            />
          )}

        </Map>
      </div>

      <div className="map-camera-vignette pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {(showFullMapIssueBars || isHistoricalMode || focusedIssueArea) && (
        <IssueAreaTooltip
          ref={issueAreaTooltipRef}
          variant={focusedIssueArea ? 'focus' : 'bar'}
        />
      )}

      {isIncidentMode && <IncidentMapTooltip ref={incidentMapTooltipRef} />}

      <MapContextMenu
        activeIssueFilter={activeIssueFilter}
        changeMapType={changeMapType}
        contextMenu={mapContextMenu}
        fitToAllLanterns={fitToAllLanterns}
        fullMapLanternDisplayMode={fullMapLanternDisplayMode}
        fullMapLanternModeVisible={!usesHistoricalSnapshot && isFullMapLanternDetailScope}
        issueAreaFilterCounts={issueAreaFilterCounts}
        issueFilterVisible={!usesHistoricalSnapshot && showFullMapIssueBars && !selectedNode}
        isDarkMode={isDarkMode}
        isSettingsOpen={isSettingsOpen}
        mapType={mapType}
        onClose={closeMapContextMenu}
        onFullMapLanternModeToggle={() => {
          startTransition(() => {
            setFullMapLanternDisplayMode((current) => (
              current === 'issues' ? 'all' : 'issues'
            ));
            setSelectedMapStatuses([]);
          });
        }}
        onIssueFilterChange={changeIssueFilter}
        resetSelection={resetSelection}
        selectedStatuses={selectedMapStatuses}
        setIsSettingsOpen={setIsSettingsOpen}
        setSelectedStatuses={setSelectedMapStatuses}
        toggleTheme={toggleTheme}
        activeIssueColorFilter={activeIssueColorFilter}
        setActiveIssueColorFilter={setActiveIssueColorFilter}
      />

      {!usesHistoricalSnapshot && (
        <>
          <CoverageNavigator
            filteredParliaments={filteredParliaments}
            getGroupName={getGroupName}
            getLanternDisplayId={getLanternDisplayId}
            getLanternStateInfo={getLanternStateInfo}
            getStateBadgeClass={getStateBadgeClass}
            onBackToAreas={returnToAllAreas}
            onOpenLanternDetails={openLanternDetails}
            parliaments={parliaments}
            isLiveDataLoading={isLiveOverviewPending}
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
            stats={stats}
          />

          <MapDataPanel
            blackoutGroups={blackoutGroups}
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
            getLanternStateInfo={getLanternStateInfo}
            getStateBadgeClass={getStateBadgeClass}
            getStateDotClass={getStateDotClass}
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
            setShowIncidentsPanel={setShowIncidentsPanel}
            showIncidentsPanel={showIncidentsPanel}
            stats={stats}
            visibleLanterns={panelLanterns}
          />
        </>
      )}

      {isHistoricalMode && (
        <Suspense fallback={null}>
          <HistoricalCoverageNavigator
            historicalDate={historicalDate}
            historicalHour={historicalHour}
            commitHistoricalHour={commitHistoricalHour}
            historicalMapBaseParams={historicalMapBaseParams}
            parliaments={parliaments}
            selectedParliament={selectedParliament}
            selectParliament={selectParliament}
            showZonesPanel={showZonesPanel}
            setShowZonesPanel={setShowZonesPanel}
          />
        </Suspense>
      )}

      {isIncidentMode && (
        <Suspense fallback={null}>
          <IncidentMapNavigator
            incidents={incidentMapRecords}
            selectedIncident={selectedMapIncident}
            selectedAssetId={selectedMapAssetId}
            onSelectIncident={(incident) => {
              setSelectedMapIncidentId(incident?.id || null);
              if (!incident) setSelectedMapAssetId(null);
            }}
            onSelectAsset={(asset, incident) => {
              setSelectedMapAssetId(asset?.id || null);
              if (asset && incident) setSelectedMapIncidentId(incident.id);
            }}
            onFocusIncident={focusMapIncident}
            onFocusScope={focusIncidentScope}
            onScopeChange={setIncidentMapScope}
            lens={incidentMapLens}
            onLensChange={(nextLens) => {
              if (nextLens === incidentMapLens) return;
              startTransition(() => {
                setIncidentMapLens(nextLens);
                setIncidentMapFilters({ query: '', type: 'all', state: 'all' });
                setSelectedMapIncidentId(null);
                setSelectedMapAssetId(null);
                setIncidentMapScope(null);
              });
              clearIncidentMapHover();
              fitToAllLanterns(650);
            }}
            filters={incidentMapFilters}
            onFilterChange={(nextFilters) => {
              setIncidentMapFilters(nextFilters);
              setSelectedMapIncidentId(null);
              setSelectedMapAssetId(null);
              setIncidentMapScope(null);
            }}
            isLoading={activeIncidentLensQuery.isPending || incidentLocationQuery.isPending}
            historicalDate={incidentDate}
            recurringWindowDays={INCIDENT_RECURRING_WINDOW_DAYS}
          />
        </Suspense>
      )}

      <div className={`pointer-events-auto absolute left-1/2 top-3 z-20 -translate-x-1/2 text-white ${usesHistoricalSnapshot ? 'w-[min(1120px,calc(100%-24px))]' : 'w-auto'}`}>
        <div className={`flex flex-col gap-2 lg:flex-row lg:items-center ${usesHistoricalSnapshot
            ? 'rounded-[22px] border border-slate-300/25 bg-gradient-to-r from-[#1c2c3b]/90 via-[#243746]/88 to-[#152536]/92 p-2 shadow-[0_16px_50px_-18px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl'
            : ''
          }`}>
          <div className={`inline-flex h-12 shrink-0 rounded-xl border p-1 ${usesHistoricalSnapshot
              ? 'border-slate-300/20 bg-slate-950/30'
              : 'h-10 border-slate-700 bg-slate-900'
            }`}>
            {[
              ['live', 'Live'],
              ['history', 'Historical'],
              ['incidents', 'Incidents'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (mapTimelineMode !== key) {
                    if (key === 'incidents') {
                      setSelectedMapIncidentId(null);
                      setSelectedMapAssetId(null);
                      setIncidentMapScope(null);
                    }
                    setMapTimelineMode(key);
                    setParliamentVisualTarget(null);
                    setSelectedParliament(null);
                    setSelectedGroup(null);
                    setSelectedAffectedRoad(null);
                    fitToAllLanterns(750);
                    if (key === 'history' || key === 'incidents') {
                      syncHistoricalViewport();
                    }
                  }
                }}
                className={`rounded-lg px-4 text-[10px] font-black uppercase tracking-wide transition-all duration-200 ${mapTimelineMode === key
                  ? 'bg-sky-400 text-slate-950 shadow-[0_0_18px_rgba(56,189,248,0.28)]'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isHistoricalMode && (
            <HistoricalTimelineControls
              historicalDate={historicalDate}
              setHistoricalDate={setHistoricalDate}
              historicalHour={historicalHour}
              commitHistoricalHour={commitHistoricalHour}
              prefetchHistoricalHours={prefetchHistoricalHours}
              isPending={historicalMapQuery.isPending}
              isFetching={historicalMapQuery.isFetching}
              affectedLanterns={historicalAffectedLanterns}
              areaBars={historicalIssueAreaGeoJson.features.length}
              mode={historicalMapQuery.data?.mode}
            />
          )}
          {isIncidentMode && (
            <IncidentDayControls
              date={incidentDate}
              setDate={(date) => {
                setIncidentDate(date);
                setSelectedMapIncidentId(null);
                setSelectedMapAssetId(null);
                setIncidentMapScope(null);
              }}
              isPending={activeIncidentLensQuery.isPending || incidentLocationQuery.isPending}
              isFetching={activeIncidentLensQuery.isFetching}
              incidents={filteredIncidentMapRecords}
              lens={incidentMapLens}
              mappedGroups={incidentMapData.features.length}
            />
          )}
        </div>
      </div>



      <LanternDetailsDrawer
        selectedNode={selectedNode}
        selectedNodeProfile={selectedNodeProfile}
        selectedNodeProfileError={selectedNodeProfileError}
        selectedNodeHistory={selectedNodeHistory}
        selectedNodeHistoryLoading={selectedNodeHistoryLoading}
        selectedNodeHistoryError={selectedNodeHistoryError}
        isSelmosNode={selectedNodeIsSelmos}
        isExpanded={isLanternDetailExpanded}
        showZonesPanel={showZonesPanel}
        showIncidentsPanel={showIncidentsPanel}
        helpers={lanternDetailsHelpers}
        onClose={() => {
          setSelectedNode(null);
          setIsLanternDetailExpanded(false);
        }}
      />

      {dataError && (
        <div className="absolute left-4 top-[360px] z-30 max-w-[300px] rounded-lg border border-rose-400/50 bg-rose-50/90 backdrop-blur-md p-3 text-xs text-rose-900 shadow-xl dark:border-rose-500/50 dark:bg-rose-950/90 dark:text-rose-200 transition-colors">
          Node API failed: {dataError}
        </div>
      )}

    </div>
  );
}

export default memo(MapView);
