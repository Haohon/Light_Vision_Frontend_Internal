// src/components/MapView.jsx
import { lazy, startTransition, Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import Map, { Source, Layer, Marker, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { asArray } from '../api/client';
import { getHistoricalIssueMap } from '../api/analytics';
import { getHeartbeatHistory, getLatestHeartbeats } from '../api/devices';
import { getSelmosNodeStatusHistory } from '../api/selmos';
import { getPopupSummary, resolveActiveProfile } from '../api/timeProfiles';
import { queryKeys } from '../query/queryKeys';
import useMapData from '../features/map/hooks/useMapData';
import BoundaryLayers from '../features/map/components/BoundaryLayers';
import IssueAreaLayers from '../features/map/components/IssueAreaLayers';
import IssueAreaTooltip from '../features/map/components/IssueAreaTooltip';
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
  getParliamentColor,
} from '../features/map/mapConstants';
import {
  buildIssueAreaGeoJson,
  buildIssueFocusGeoJson,
  buildLanternPointsGeoJson,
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
import { getLastKnownLanternDisplayState, isHeartbeatRecent } from '../utils/lanternStatus';
import { deriveFreshBlackoutGroups } from '../features/notifications/notificationHierarchy';

const HistoricalCoverageNavigator = lazy(() => import('./map/HistoricalCoverageNavigator'));

// -------------------------------------------------------------
// HELPER FUNCTIONS
// -------------------------------------------------------------
const getParliamentName = (feature) => feature?.properties?.Parliament || feature?.properties?.PARLIMEN || feature?.properties?.parlimen || 'Unknown Zone';
const normalizeName = (name = '') => name.replace(/^PARLIMEN\s+/i, '').toUpperCase().trim();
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
const HISTORICAL_ISSUE_STATES = new Set([
  'CRITICAL',
  'LANTERN_FAULT',
  'SUPPLY_FAULT',
  'DAY_BURNER',
]);
const HISTORICAL_DETAIL_ZOOM = 14;
const HISTORICAL_LANTERN_MIN_ZOOM = 15.5;
const HISTORICAL_VIEWPORT_GRID_DEGREES = 0.0025;
const HISTORICAL_VIEWPORT_PADDING_RATIO = 0.18;
const KL_DEFAULT_BOUNDS = {
  north: 3.35,
  south: 2.93,
  east: 101.95,
  west: 101.43,
  zoom: 10.5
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

const getNodeZone = (device) => device?.parliament || device?.parlimen || device?.region || device?.zone || device?.group_id || 'Unassigned';
const getLanternDisplayId = (device) => device?.lantern_id || device?.lanternId || device?.node_id || device?.eui64 || device?.id || 'Unknown lantern';
const getLanternIdentityKeys = (device = {}) => [
  device.lantern_id,
  device.lanternId,
  device.node_id,
  device.eui64,
  device.device_eui64,
  device.id,
].map(normalizeIdentifier).filter(Boolean);
const isSameLantern = (a, b) => {
  const aKeys = new Set(getLanternIdentityKeys(a));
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
const getDeviceGroupNames = (device = {}) => [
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
].filter((value) => value !== null && value !== undefined && value !== '').map((value) => String(value).trim());
const normalizeMatchName = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
const isDeviceInGroup = (device, groupName) => {
  const target = normalizeMatchName(groupName);
  if (!target) return false;
  return getDeviceGroupNames(device).some((name) => normalizeMatchName(name) === target);
};
const getDeviceGroupId = (device) => device?.group_id || device?.zone_name || device?.jalan || device?.road_name || device?.road || device?.group_name || device?.blackout_group_id || '';
const isSelmosDevice = (device = {}) => (
  device?.is_selmos === true
  || [
    device?.node_class,
    device?.source,
    device?.data_source,
    device?.source_system,
    device?.provider,
    device?.integration,
  ].some((value) => normalizeMatchName(value).includes('selmos'))
);
const buildGroupBearingContext = (devices = []) => {
  const positionsByGroup = new globalThis.Map();
  const positionKeysByGroup = new globalThis.Map();
  devices.forEach((device) => {
    const position = getLanternPosition(device);
    if (!position) return;
    const keys = getDeviceGroupNames(device).map(normalizeMatchName).filter(Boolean);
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
  const keys = getDeviceGroupNames(device).map(normalizeMatchName).filter(Boolean);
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
            : `${Number(affectedLanterns || 0).toLocaleString()} affected lanterns`}
        </div>
        {!isPending && (
          <div className="mt-1 text-[9px] font-medium leading-tight text-slate-400">
            {Number(areaBars || 0).toLocaleString()} area bars · labels show lanterns per area
          </div>
        )}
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
const HISTORICAL_HOUR_COMMIT_DELAY_MS = 100;
const HISTORICAL_CACHE_STALE_MS = 30 * 60_000;
const HISTORICAL_CACHE_GC_MS = 2 * 60 * 60_000;
// Let Mapbox finish the visible basemap tile/layout pass before React swaps
// large GeoJSON sources back in. The fallback keeps slow networks responsive.
const CAMERA_IDLE_FALLBACK_MS = 420;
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

export default function MapView() {
  const mapRef = useRef();
  const mapShellRef = useRef();
  const mapMovingRef = useRef(false);
  const parliamentSelectionFrameRef = useRef(0);
  const pendingParliamentSelectionRef = useRef(null);
  const cameraSettleTimerRef = useRef(null);
  const cameraIdleListenerRef = useRef(null);
  const suspendedBaseLabelIdsRef = useRef(new Set());
  const pendingLanternNavigationRef = useRef(null);
  const lanternNavigationTimerRef = useRef(null);
  const lanternNavigationSequenceRef = useRef(0);
  const zoomModeRef = useRef(KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM);
  const live3dZoomModeRef = useRef(KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM);
  const pendingOverviewRef = useRef(null);
  const pendingHeartbeatsRef = useRef(null);
  const hoverFrameRef = useRef(0);
  const hoveredIssueAreaKeyRef = useRef('');
  const lastHoverQueryTimeRef = useRef(0);
  const rightClickGestureRef = useRef(null);
  const handledMapFocusRequestRef = useRef(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [isFullMapLanternZoom, setIsFullMapLanternZoom] = useState(
    KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM
  );
  const [isLive3dLanternZoom, setIsLive3dLanternZoom] = useState(
    KL_CENTER.zoom >= LIVE_3D_LANTERN_MIN_ZOOM
  );
  const queryClient = useQueryClient();
  const {
    dataError,
    geoJsonData,
    isFetching: isLiveOverviewFetching,
    isPending: isLiveOverviewPending,
    overview,
    roadsGeoJson,
  } = useMapData({
    loadOverview: true,
    loadRoads: isFullMapLanternZoom,
  });

  const { clearMapFocus, mapFocus, theme, toggleTheme } = useUiStore();
  const isDarkMode = theme === 'dark';

  const [lanterns, setLanterns] = useState([]);
  const [overviewIncidents, setOverviewIncidents] = useState([]);
  const [overviewZones, setOverviewZones] = useState([]);
  const [overviewSummary, setOverviewSummary] = useState({});

  const [searchQuery, setSearchQuery] = useState('');

  const [selectedParliament, setSelectedParliament] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedAffectedRoad, setSelectedAffectedRoad] = useState(null);
  const [selectedAffectedStatus, setSelectedAffectedStatus] = useState(null);
  const [selectedMapStatuses, setSelectedMapStatuses] = useState([]);
  const [fullMapLanternDisplayMode, setFullMapLanternDisplayMode] = useState('issues');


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
  const [focusedIssueArea, setFocusedIssueArea] = useState(null);
  const [openDataSections, setOpenDataSections] = useState({
    summary: true,
    alerts: false,
    blackout: false,
    affected: false,
    lanterns: false,
  });
  const [mapType, setMapType] = useState('3d');
  const [mapTimelineMode, setMapTimelineMode] = useState('live');
  const [historicalDate, setHistoricalDate] = useState(formatMalaysiaDateInput());
  const [historicalHour, setHistoricalHour] = useState(getMalaysiaHour());
  const [historicalViewport, setHistoricalViewport] = useState(null);
  const [detailedViewportBounds, setDetailedViewportBounds] = useState(null);
  const [manualLanternBearings, setManualLanternBearings] = useState(loadLanternBearings);
  const selectedNodeIsSelmos = isSelmosDevice(selectedNode);
  const latestHeartbeatsQuery = useQuery({
    queryKey: queryKeys.devices.latestHeartbeats,
    queryFn: getLatestHeartbeats,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 25_000,
    placeholderData: keepPreviousData,
  });
  const [mapHeartbeats, setMapHeartbeats] = useState([]);

  useEffect(() => {
    if (!latestHeartbeatsQuery.data) return;
    if (mapMovingRef.current) {
      pendingHeartbeatsRef.current = latestHeartbeatsQuery.data;
      return;
    }
    startTransition(() => setMapHeartbeats(latestHeartbeatsQuery.data));
  }, [latestHeartbeatsQuery.data]);
  const clearIssueAreaHover = useCallback(() => {
    hoveredIssueAreaKeyRef.current = '';
    issueAreaTooltipRef.current?.update(null, null);
    if (mapRef.current) {
      const source = mapRef.current.getSource('issue-area-hover-source');
      if (source) source.setData(emptyFeatureCollection);
    }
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

  const showFullMapLanterns = Boolean(!selectedParliament && isFullMapLanternZoom);
  const showFullMapIssueBars = Boolean(
    !selectedParliament
    && !isFullMapLanternZoom
  );
  const isHistoricalMode = mapTimelineMode === 'history';
  const showLiveOverviewZoomTransition = Boolean(
    !isHistoricalMode
    && !selectedParliament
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
      aggregate: true,
      issues_only: true,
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
    placeholderData: (previousData) => previousData,
    staleTime: HISTORICAL_CACHE_STALE_MS,
    gcTime: HISTORICAL_CACHE_GC_MS,
    refetchOnWindowFocus: false,
    // GeoJSON responses are large and change completely between hours.
    // Deep structural comparison costs more than replacing the response.
    structuralSharing: false,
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

  useEffect(() => {
    if (!overview) return;
    if (mapMovingRef.current) {
      pendingOverviewRef.current = overview;
      return;
    }
    startTransition(() => {
      setLanterns(withDisplayPositions(overview.points));
      setOverviewIncidents(asArray(overview.incidents));
      setOverviewZones(overview.zones);
      setOverviewSummary(overview.summary);
    });
  }, [overview]);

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
    if (isHistoricalMode) syncHistoricalViewport();
  }, [isHistoricalMode, syncHistoricalViewport]);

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
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setIsSettingsOpen(false);
      setHoveredNode(null);
      clearIssueAreaHover();
      if (selectedNode) {
        setSelectedNode(null);
        setIsLanternDetailExpanded(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearIssueAreaHover, selectedNode]);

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
    return panelLanterns.filter((device) => isDeviceInGroup(device, selectedGroup));
  }, [panelLanterns, selectedGroup]);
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
    const heartbeatByIdentity = new globalThis.Map();
    asArray(mapHeartbeats).forEach((heartbeat) => {
      getLanternIdentityKeys(heartbeat).forEach((key) => {
        heartbeatByIdentity.set(key, heartbeat);
      });
    });

    return visibleLanterns.map((device) => {
      if (isSelmosDevice(device)) {
        const mapStale = isLanternHeartbeatStale(device) || !isHeartbeatRecent(device);
        return {
          ...device,
          __mapStale: mapStale,
          __mapLastKnownState: mapStale
            ? STALE_SELMOS_DISPLAY_STATE
            : getMapLastKnownLanternDisplayState(device),
        };
      }
      const heartbeat = getLanternIdentityKeys(device)
        .map((key) => heartbeatByIdentity.get(key))
        .find(Boolean);
      if (!heartbeat) {
        const mapStale = isLanternHeartbeatStale(device) || !isHeartbeatRecent(device);
        return {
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
      }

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
      return {
        ...mergedDevice,
        __mapStale: mapStale,
        __mapLastKnownState: mergedStateIsConnectivityOnly
          && !['OFFLINE', 'UNKNOWN'].includes(baseLastKnownState.state)
          ? baseLastKnownState
          : mergedLastKnownState,
      };
    });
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

  // Build detailed geometry only at its visible zoom level. The threshold is
  // tracked during zoom so continuous wheel input does not wait for moveend.
  const shouldBuildDetailedLanterns = isLive3dLanternZoom
    && (mapType === '3d' || mapType === 'sat');

  const detailedLanternEntries = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return [];
    if (!detailedViewportBounds) {
      return displayedMapLanterns.map((device, displayIndex) => ({ device, displayIndex }));
    }
    const [west, south, east, north] = detailedViewportBounds;
    const entries = [];
    for (let displayIndex = 0; displayIndex < displayedMapLanterns.length; displayIndex += 1) {
      const device = displayedMapLanterns[displayIndex];
      const position = getLanternPosition(device);
      if (!position) continue;
      const [lng, lat] = position;
      if (lng >= west && lng <= east && lat >= south && lat <= north) {
        entries.push({ device, displayIndex });
      }
    }
    return entries;
  }, [
    detailedViewportBounds,
    displayedMapLanterns,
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
      mapRef.current.flyTo({
        ...KL_CENTER,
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
    if (!selectedParliamentData && !showFullMapLanterns) return emptyFeatureCollection;
    return buildLanternPointsGeoJson({
      devices: displayedMapLanterns,
      getDevicePower,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
      isDeviceInGroup,
      matchesAffectedStatus,
      selectedAffectedRoad,
      selectedAffectedStatus,
      selectedGroup,
      selectedLantern: selectedNode,
      isSelectedLantern: isSameLantern,
    });
  }, [displayedMapLanterns, getVisibleMapLanternState, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode, selectedParliamentData, showFullMapLanterns]);

  const issueAreaLanternsGeoJson = useMemo(() => {
    if (!isHistoricalMode) {
      if (selectedParliamentData) return emptyFeatureCollection;
      const liveIssueLanterns = mapVisibleLanterns.filter((device) => (
        isFaultIssueState(getLanternStateInfo(device).state)
      ));
      return buildLanternPointsGeoJson({
        devices: liveIssueLanterns,
        getDevicePower,
        getLanternPosition,
        getLanternState: (device) => getLanternStateInfo(device).state,
        isDeviceInGroup,
        matchesAffectedStatus,
        selectedAffectedRoad,
        selectedAffectedStatus,
        selectedGroup,
        selectedLantern: selectedNode,
        isSelectedLantern: isSameLantern,
      });
    }
    if (!selectedParliamentData && !selectedMapStatuses.length) return lanternsGeoJson;
    return buildLanternPointsGeoJson({
      devices: mapVisibleLanterns,
      getDevicePower,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
      isDeviceInGroup,
      matchesAffectedStatus,
      selectedAffectedRoad,
      selectedAffectedStatus,
      selectedGroup,
      selectedLantern: selectedNode,
      isSelectedLantern: isSameLantern,
    });
  }, [getVisibleMapLanternState, isHistoricalMode, lanternsGeoJson, mapVisibleLanterns, selectedMapStatuses.length, selectedParliamentData, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode]);

  const liveLanternsGeoJson = lanternsGeoJson.features.length
    ? lanternsGeoJson
    : issueAreaLanternsGeoJson;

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

  const issueAreaGeoJson = useMemo(
    () => buildIssueAreaGeoJson(
      issueAreaLanternsGeoJson,
      45,
      activeIssueFilterMeta.state ? [activeIssueFilterMeta.state] : null,
      null,
      activeIssueColorFilter
    ),
    [activeIssueFilterMeta.state, issueAreaLanternsGeoJson, activeIssueColorFilter]
  );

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
      const primarySelected = Boolean(
        selectedNode
          ? isSameLantern(primaryLantern, selectedNode)
          : selectedGroup && isDeviceInGroup(primaryLantern, selectedGroup)
      );
      const primaryAffectedSelected = Boolean(
        selectedAffectedRoad &&
        isDeviceInGroup(primaryLantern, selectedAffectedRoad) &&
        matchesAffectedStatus(primaryLantern, primaryState, selectedAffectedStatus)
      );

      const poleCommon = {
        array_index: structure.primaryIndex,
        state: primaryState,
        selected: primarySelected,
        affectedSelected: primaryAffectedSelected,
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
        const selected = Boolean(
          selectedNode
            ? isSameLantern(device, selectedNode)
            : selectedGroup && isDeviceInGroup(device, selectedGroup)
        );
        const affectedSelected = Boolean(
          selectedAffectedRoad &&
          isDeviceInGroup(device, selectedAffectedRoad) &&
          matchesAffectedStatus(device, state, selectedAffectedStatus)
        );
        const common = {
          array_index: index,
          state,
          selected,
          affectedSelected,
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
  }), [displayedMapLanterns, getVisibleMapLanternState, lanternStructures, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode, shouldRenderDetailedLanterns]);
  const lantern3dPartsGeoJson = shouldRenderDetailedLanterns
    ? builtLantern3dPartsGeoJson
    : emptyFeatureCollection;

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

  const allLanternsGeoJson = useMemo(() => {
    if (!isHistoricalMode) return emptyFeatureCollection;
    return buildLanternPointsGeoJson({
      devices: visibleLanterns,
      getDevicePower,
      getLanternPosition,
      getLanternState: getVisibleMapLanternState,
      isDeviceInGroup,
      matchesAffectedStatus,
      selectedAffectedRoad,
      selectedAffectedStatus,
      selectedGroup,
      selectedLantern: selectedNode,
      isSelectedLantern: isSameLantern,
    });
  }, [visibleLanterns, getVisibleMapLanternState, isHistoricalMode, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode]);

  const historicalIssueAreaGeoJson = useMemo(() => {
    if (!isHistoricalMode) return emptyFeatureCollection;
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
      allLanternsGeoJson,
      activeIssueColorFilter
    );
  }, [historicalMapQuery.data, isHistoricalMode, allLanternsGeoJson, activeIssueColorFilter, selectedParliamentData]);

  const historicalAffectedLanterns = useMemo(() => (
    historicalIssueAreaGeoJson.features.reduce(
      (total, feature) => total + Number(feature.properties?.count || 0),
      0
    )
  ), [historicalIssueAreaGeoJson]);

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
        const isSelected = selectedParliament === key;
        const isDimmed = selectedParliament && !isSelected;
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
  }, [geoJsonData, selectedParliament]);

  const parliamentLabelsGeoJson = useMemo(() => {
    if (!parliaments.length) return null;
    return {
      type: 'FeatureCollection',
      features: parliaments.map((p) => {
        const isSelected = selectedParliament === p.key;
        const isDimmed = selectedParliament && !isSelected;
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
  }, [parliaments, selectedParliament]);

  const selectParliament = useCallback((parliament) => {
    // Keep the camera animation lightweight. Selection state is committed by
    // the post-camera settle path, after detailed basemap tiles are ready.
    cancelCameraSettle();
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

    if (selectedParliament === parliament.key) {
      // Deselecting: Zoom back out to the full map
      const duration = 650;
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
      mapRef.current?.flyTo({
        ...KL_CENTER,
        duration,
        easing: smoothCameraEasing,
        essential: true,
      });
      scheduleSelectionFallback(applySelection, duration);
    } else {
      // Selecting: Zoom into the specific parliament bounding box
      const duration = selectedParliament ? 500 : 650;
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
  }, [cancelCameraSettle, fitParliamentBounds, selectedParliament]);

  const selectIssueArea = useCallback((issueArea) => {
    const lng = Number(issueArea?.centerLng ?? issueArea?.lon ?? issueArea?.lng);
    const lat = Number(issueArea?.centerLat ?? issueArea?.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    cancelPendingLanternNavigation();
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
      if (parliament) setSelectedParliament(parliament.key);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setFocusedIssueArea(issueArea);
      setIsLanternDetailExpanded(false);
    });
  }, [cancelPendingLanternNavigation, clearIssueAreaHover, isHistoricalMode, parliaments]);

  const selectGroup = useCallback((group) => {
    const parliamentKey = normalizeName(group.parliamentName || group.devices?.[0]?.parlimen || group.devices?.[0]?.parliament || '');
    const isSelected = selectedGroup === group.name && (!parliamentKey || selectedParliament === parliamentKey);
    const groupDevices = asArray(group.devices).length
      ? asArray(group.devices).filter((device) => isDeviceInGroup(device, group.name))
      : panelLanterns.filter((device) => isDeviceInGroup(device, group.name));

    cancelPendingLanternNavigation();
    cancelCameraSettle();
    const map = mapRef.current;
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    pendingParliamentSelectionRef.current = null;
    if (map?.isMoving?.()) map.stop();

    const runGroupCameraTransition = (commit, navigate, duration) => {
      const apply = () => {
        startTransition(commit);
        window.setTimeout(() => {
          const hiddenBaseLabelIds = [...suspendedBaseLabelIdsRef.current];
          suspendedBaseLabelIdsRef.current.clear();
          hiddenBaseLabelIds.forEach((layerId) => {
            try {
              if (map?.getLayer(layerId)) {
                map.setLayoutProperty(layerId, 'visibility', 'visible');
              }
            } catch (_) {
              // The base style may have changed during navigation.
            }
          });
        }, 120);
      };
      if (!map) {
        apply();
        return;
      }

      // Remove the expensive selected-ring and 3D payloads before translating.
      // The next group commit produces a new source payload after camera idle.
      ['lantern-3d-parts-source', 'lantern-dots-source', 'issue-area-hover-source']
        .forEach((sourceId) => {
          try {
            map.getSource(sourceId)?.setData(emptyFeatureCollection);
          } catch (_) {
            // A source may be replaced while a previous selection settles.
          }
        });

      try {
        (map.getStyle()?.layers || []).forEach((layer) => {
          if (layer.type !== 'symbol' || layer.source !== 'composite') return;
          if (map.getLayoutProperty(layer.id, 'visibility') === 'none') return;
          suspendedBaseLabelIdsRef.current.add(layer.id);
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        });
      } catch (_) {
        // Restore any labels that were hidden before the style changed.
      }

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
      const duration = 760;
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
    const duration = 760;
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
      const duration = 720;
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
    startTransition(() => {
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
  }, [fitToAllLanterns]);

  const returnToAllAreas = useCallback(() => {
    startTransition(() => {
      setSelectedParliament(null);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: false }));
    });
    fitToAllLanterns(800);
  }, [fitToAllLanterns]);

  const resetSelection = () => {
    cancelPendingLanternNavigation();
    setHoveredNode(null);
    cancelCameraSettle();
    const map = mapRef.current;

    const applyReset = () => {
      startTransition(() => {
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
    };

    if (!map) {
      applyReset();
      return;
    }

    // Remove the expensive source payloads before the first zoom-out frame.
    // Their React state remains intact until camera idle, so the sidebar and
    // full-city dataset do not rebuild during the animation.
    ['lantern-3d-parts-source', 'lantern-dots-source', 'issue-area-hover-source']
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

    const duration = 1100;
    map.flyTo({
      ...KL_CENTER,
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
    rightClickGestureRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      moved: false,
    };
  }, []);

  const trackRightClickMove = useCallback((event) => {
    const gesture = rightClickGestureRef.current;
    if (!gesture || !(event.buttons & 2)) return;
    const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
    if (distance > 8) gesture.moved = true;
  }, []);

  const openMapContextMenu = useCallback((event) => {
    event.preventDefault();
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
    if (focusedIssueAreaGeoJson.features.length > 0) {
      layers.push('focused-issue-area-fill');
    }
    if (isFullMapLanternZoom) {
      layers.push(
        'lantern-lamp-spark',
        'lantern-glow-inner',
        'lantern-glow-outer',
        'lantern-3d-base',
        'lantern-3d-pole',
        'lantern-3d-top-collar',
        'lantern-3d-arm',
        'lantern-3d-lamp-head',
        'lantern-3d-lamp-glass'
      );
    }
    return layers;
  }, [focusedIssueAreaGeoJson, isHistoricalMode, isFullMapLanternZoom, showFullMapIssueBars]);

  const queryInteractiveFeatures = useCallback((event, forHover = false) => {
    const map = event.target;
    if (!map || !event.point) return [];

    // For hover, skip the expensive 3D fill-extrusion layers to maintain 60FPS
    const layersToQuery = forHover
      ? interactiveLayerIds.filter(id => !id.startsWith('lantern-3d-'))
      : interactiveLayerIds;

    const availableLayers = layersToQuery.filter((layerId) => map.getLayer(layerId));
    if (!availableLayers.length) return [];
    const radius = isHistoricalMode ? 8 : 3;
    const box = [
      [event.point.x - radius, event.point.y - radius],
      [event.point.x + radius, event.point.y + radius],
    ];
    return map.queryRenderedFeatures(box, { layers: availableLayers });
  }, [interactiveLayerIds, isHistoricalMode]);

  const onMouseMove = useCallback((e) => {
    const canvas = e.target?.getCanvas?.();
    if (!canvas) return;
    if (mapMovingRef.current || e.target?.isMoving?.()) {
      canvas.style.cursor = '';
      return;
    }
    if (hoverFrameRef.current) return;
    const pointerPoint = e.point ? { x: e.point.x, y: e.point.y } : null;
    hoverFrameRef.current = requestAnimationFrame(() => {
      hoverFrameRef.current = 0;

      // 1. Instantly update position if tooltip is already active (60fps)
      if (hoveredIssueAreaKeyRef.current && pointerPoint) {
        mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
        mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
      }

      // 2. Throttle expensive spatial queries to ~16fps to prevent CPU spiking
      const now = performance.now();
      if (now - lastHoverQueryTimeRef.current < 60) return;
      lastHoverQueryTimeRef.current = now;

      const features = queryInteractiveFeatures(e, true);
      canvas.style.cursor = features.length ? 'pointer' : '';
      const issueAreaFeature = features.find((feature) => (
        feature.layer.id === 'issue-area-column'
        || feature.layer.id === 'historical-issue-area-column'
        || feature.layer.id === 'focused-issue-area-fill'
      ));

      // 3. Ensure position is updated if tooltip just appeared
      if (!hoveredIssueAreaKeyRef.current && issueAreaFeature && pointerPoint) {
        mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
        mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
      }

      const nextHoverKey = getIssueAreaFeatureKey(issueAreaFeature);
      if (hoveredIssueAreaKeyRef.current === nextHoverKey) return;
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
    });
  }, [queryInteractiveFeatures]);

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

  const handleZoom = useCallback((event) => {
    const wasLive3dZoom = live3dZoomModeRef.current;
    syncFullMapZoomMode(event.target);
    syncLive3dZoomMode(event.target);
    if (!wasLive3dZoom && live3dZoomModeRef.current) {
      syncDetailedViewportBounds(event.target);
    }
  }, [syncDetailedViewportBounds, syncFullMapZoomMode, syncLive3dZoomMode]);

  const handleMoveStart = useCallback(() => {
    mapMovingRef.current = true;
    clearIssueAreaHover();
    cancelCameraSettle();
    // Keep every rendered shadow/glow visible. Performance-sensitive data and
    // source updates are deferred instead of changing the map's appearance.
    mapShellRef.current?.classList.add('map-camera-moving');
  }, [cancelCameraSettle, clearIssueAreaHover]);

  const handleMoveEnd = useCallback((event) => {
    cancelCameraSettle();
    const map = event.target;
    let settled = false;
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
      if (pendingHeartbeats) {
        pendingHeartbeatsRef.current = null;
        startTransition(() => setMapHeartbeats(pendingHeartbeats));
      }
      const pendingOverview = pendingOverviewRef.current;
      if (pendingOverview) {
        pendingOverviewRef.current = null;
        startTransition(() => {
          setLanterns(withDisplayPositions(pendingOverview.points));
          setOverviewIncidents(asArray(pendingOverview.incidents));
          setOverviewZones(pendingOverview.zones);
          setOverviewSummary(pendingOverview.summary);
        });
      }

      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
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
    commitPendingLanternNavigation,
    isHistoricalMode,
    syncDetailedViewportBounds,
    syncFullMapZoomMode,
    syncHistoricalViewport,
    syncLive3dZoomMode,
  ]);

  useEffect(() => () => {
    if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
    if (parliamentSelectionFrameRef.current) window.clearTimeout(parliamentSelectionFrameRef.current);
    if (lanternNavigationTimerRef.current) window.clearTimeout(lanternNavigationTimerRef.current);
    cancelCameraSettle();
    pendingParliamentSelectionRef.current = null;
    pendingLanternNavigationRef.current = null;
    pendingHeartbeatsRef.current = null;
  }, [cancelCameraSettle]);

  return (
    <div
      ref={mapShellRef}
      className="relative flex h-full w-full overflow-hidden rounded-none bg-slate-100 dark:bg-[#000000] text-slate-900 dark:text-white transition-colors duration-300"
      onPointerDown={trackRightClickStart}
      onPointerMove={trackRightClickMove}
      onContextMenu={openMapContextMenu}
    >

      <div className="absolute inset-0 z-0 bg-[#15191f]">
        <Map
          key={currentMapStyleKey}
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          reuseMaps
          fadeDuration={0}
          crossSourceCollisions={false}
          renderWorldCopies={false}
          // Retain nearby detailed vector tiles across parliament zoom-out /
          // zoom-in cycles so roads and buildings do not need to be decoded
          // again on every selection.
          minTileCacheSize={32}
          maxTileCacheSize={96}

          minZoom={1}
          maxZoom={22}

          onMouseMove={onMouseMove}
          onMouseLeave={(event) => {
            const canvas = event.target?.getCanvas?.();
            if (canvas) canvas.style.cursor = '';
            clearIssueAreaHover();
          }}
          onZoom={handleZoom}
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
              const nodeIndex = lanternFeature.properties.array_index;
              const node = displayedMapLanterns[nodeIndex];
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

          {!isHistoricalMode && (
            <LanternLayers
              isDarkMode={isBasemapDark}
              lantern3dPartsGeoJson={lantern3dPartsGeoJson}
              lanternsGeoJson={liveLanternsGeoJson}
              pointMinZoom={selectedParliament ? undefined : FULL_MAP_LANTERN_ZOOM}
              showDetailedLanterns={shouldRenderDetailedLanterns}
              showOfflineCircles={!selectedMapStatuses.length || selectedMapStatuses.includes('OFFLINE')}
            />
          )}

        </Map>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {(showFullMapIssueBars || isHistoricalMode || focusedIssueArea) && (
        <IssueAreaTooltip
          ref={issueAreaTooltipRef}
          variant={focusedIssueArea ? 'focus' : 'bar'}
        />
      )}

      <MapContextMenu
        activeIssueFilter={activeIssueFilter}
        changeMapType={changeMapType}
        contextMenu={mapContextMenu}
        fitToAllLanterns={fitToAllLanterns}
        fullMapLanternDisplayMode={fullMapLanternDisplayMode}
        fullMapLanternModeVisible={!isHistoricalMode && isFullMapLanternDetailScope}
        issueAreaFilterCounts={issueAreaFilterCounts}
        issueFilterVisible={!isHistoricalMode && showFullMapIssueBars && !selectedNode}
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

      {!isHistoricalMode && (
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

      <div className={`pointer-events-auto absolute left-1/2 top-3 z-20 -translate-x-1/2 text-white ${isHistoricalMode ? 'w-[min(1120px,calc(100%-24px))]' : 'w-auto'}`}>
        <div className={`flex flex-col gap-2 lg:flex-row lg:items-center ${
          isHistoricalMode
            ? 'rounded-[22px] border border-slate-300/25 bg-gradient-to-r from-[#1c2c3b]/90 via-[#243746]/88 to-[#152536]/92 p-2 shadow-[0_16px_50px_-18px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl'
            : ''
        }`}>
          <div className={`inline-flex h-12 shrink-0 rounded-xl border p-1 ${
            isHistoricalMode
              ? 'border-slate-300/20 bg-slate-950/30'
              : 'h-10 border-slate-700 bg-slate-900'
          }`}>
            {[
              ['live', 'Live'],
              ['history', 'Historical'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMapTimelineMode(key);
                  if (key === 'history') syncHistoricalViewport();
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
