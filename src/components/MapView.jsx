// src/components/MapView.jsx
import { startTransition, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Map, { Source, Layer, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { asArray } from '../api/client';
import { getHistoricalIssueMap } from '../api/analytics';
import { getHeartbeatHistory } from '../api/devices';
import { getPopupSummary, resolveActiveProfile } from '../api/timeProfiles';
import useMapData from '../features/map/hooks/useMapData';
import BoundaryLayers from '../features/map/components/BoundaryLayers';
import IssueAreaLayers from '../features/map/components/IssueAreaLayers';
import IssueAreaTooltip from '../features/map/components/IssueAreaTooltip';
import LanternLayers from '../features/map/components/LanternLayers';
import {
  ISSUE_AREA_TYPE_FILTERS,
  FAULT_ISSUE_STATES,
  ISSUE_STATES,
  KL_CENTER,
  LANTERN_INTERACTION_LAYER_IDS,
  MAPBOX_TOKEN,
  MAP_STYLES,
  VALID_PARLIAMENTS,
  getParliamentColor,
} from '../features/map/mapConstants';
import {
  buildHexGridGeoJson,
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
import { getLanternDisplayState, isHeartbeatRecent } from '../utils/lanternStatus';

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
const HISTORICAL_ISSUE_STATES = new Set(['CRITICAL', 'LANTERN_FAULT']);
const HISTORICAL_DETAIL_ZOOM = 14;
const HISTORICAL_LANTERN_MIN_ZOOM = 15.5;
const HISTORICAL_HOUR_COMMIT_DELAY_MS = 400;
const HISTORICAL_VIEWPORT_GRID_DEGREES = 0.0025;
const HISTORICAL_VIEWPORT_PADDING_RATIO = 0.18;
const MAP_DETAIL_RESUME_DELAY_MS = 180;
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
const historicalMetersToLngLat = ([lng, lat], dxMeters = 0, dyMeters = 0) => {
  const latOffset = dyMeters / 111320;
  const lngOffset = dxMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lng + lngOffset, lat + latOffset];
};
const historicalHexPolygonMeters = (center, radiusMeters = 65) => {
  const coords = [];
  for (let i = 0; i <= 6; i += 1) {
    const angle = (Math.PI / 6) + (i / 6) * Math.PI * 2;
    coords.push(historicalMetersToLngLat(
      center,
      Math.cos(angle) * radiusMeters,
      Math.sin(angle) * radiusMeters
    ));
  }
  return [coords];
};
const buildHistoricalBarGeoJson = (pointGeoJson) => {
  return {
    type: 'FeatureCollection',
    features: asArray(pointGeoJson?.features)
      .filter((feature) => feature.properties?.kind === 'aggregate')
      .map((feature) => {
        const [lon, lat] = feature.geometry?.coordinates || [];
        const barHeight = Number(feature.properties?.bar_height || 0);
        const radiusMeters = Math.max(65, Number(feature.properties?.bar_radius_meters || 65));
        return {
          ...feature,
          geometry: {
            type: 'Polygon',
            coordinates: historicalHexPolygonMeters([Number(lon), Number(lat)], radiusMeters),
          },
          properties: {
            ...feature.properties,
            label: HISTORICAL_ISSUE_LABELS[String(feature.properties?.status || '').toUpperCase()] || feature.properties?.status || 'Issue',
            color: feature.properties?.color || HISTORICAL_ISSUE_COLORS[String(feature.properties?.status || '').toUpperCase()] || '#916b00',
            bar_height: Math.max(80, Math.round(barHeight * 0.5)),
          },
        };
      }),
  };
};
const quantizeHistoricalViewport = (viewport) => {
  if (!viewport) return null;
  const zoom = Number(viewport.zoom);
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
const getLanternPosition = (lantern) => {
  if (!lantern) return null;
  let lat = lantern.display_lat ?? lantern.location_lat ?? lantern.latitude ?? lantern.lat ?? lantern.gps_latitude ?? lantern.gps_lat;
  let lon = lantern.display_lon ?? lantern.location_lon ?? lantern.location_lng ?? lantern.longitude ?? lantern.lng ?? lantern.lon ?? lantern.gps_longitude ?? lantern.gps_lng;
  if (lat == null || lon == null) {
    if (lantern.location) { lat = lantern.location.lat; lon = lantern.location.lng || lantern.location.lon; }
    else if (lantern.gps) { lat = lantern.gps.lat || lantern.gps.latitude; lon = lantern.gps.lng || lantern.gps.longitude; }
    else if (lantern.details) { lat = lantern.details.lat; lon = lantern.details.lon || lantern.details.lng; }
  }
  lat = Number(lat); lon = Number(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) return null;
  return [lon, lat];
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

const getRoundedPositionKey = (device) => {
  const pos = getLanternPosition(device);
  if (!pos) return '';
  const [lng, lat] = pos;
  // Reduced to 4 decimal places (~11 meters) to aggressively group nodes
  // that are slightly offset due to GPS drift into the same pole.
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
};

const getDoubleArmGroupingKey = (device) => {
  const poleId = getPoleId(device);
  if (poleId) return `pole:${poleId.toUpperCase()}`;

  const positionKey = getRoundedPositionKey(device);
  if (!positionKey) return '';
  const groupName = String(getGroupName(device) || '').trim().toUpperCase();
  return `loc:${groupName}:${positionKey}`;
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

const getRoadLineStrings = (geoJson = {}) => {
  const features = asArray(geoJson.features || geoJson);
  return features.flatMap((feature) => {
    const geometry = feature?.geometry || feature;
    if (geometry?.type === 'LineString') return [geometry.coordinates || []];
    if (geometry?.type === 'MultiLineString') return geometry.coordinates || [];
    return [];
  }).filter((line) => line.length >= 2);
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

const buildRoadSegments = (geoJson = {}, bounds = null) => {
  const segments = [];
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
      if (segments.length >= MAX_ROAD_SEGMENTS) return segments;
    }
  }
  return segments;
};

const getRoadFacingBearing = (position, roadSegments = [], fallback = 90) => {
  if (!position || !roadSegments.length) return fallback;
  const [pLng, pLat] = position;
  const pad = 0.0012; // ~130 meters search tolerance

  let nearest = null;
  for (let i = 0; i < roadSegments.length; i += 1) {
    const seg = roadSegments[i];
    const bbox = seg.bbox;
    if (bbox && (pLng < bbox[0] - pad || pLng > bbox[2] + pad || pLat < bbox[1] - pad || pLat > bbox[3] + pad)) {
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

const buildGroupBearingContext = (devices = []) => {
  const positionsByGroup = new globalThis.Map();
  devices.forEach((device) => {
    const position = getLanternPosition(device);
    if (!position) return;
    const keys = getDeviceGroupNames(device).map(normalizeMatchName).filter(Boolean);
    keys.forEach((key) => {
      const positions = positionsByGroup.get(key) || [];
      if (!positions.some(([lng, lat]) => (
        Math.abs(lng - position[0]) < 0.0000001
        && Math.abs(lat - position[1]) < 0.0000001
      ))) {
        positions.push(position);
      }
      positionsByGroup.set(key, positions);
    });
  });

  const context = new globalThis.Map();
  positionsByGroup.forEach((positions, key) => {
    if (positions.length < 2) return;
    let axisVector = null;
    for (let startIndex = 0; startIndex < positions.length; startIndex += 1) {
      for (let endIndex = startIndex + 1; endIndex < positions.length; endIndex += 1) {
        const [dx, dy] = getLocalMetersFrom(positions[startIndex], positions[endIndex]);
        const distance = Math.hypot(dx, dy);
        if (!axisVector || distance > axisVector.distance) {
          axisVector = { dx, dy, distance };
        }
      }
    }
    if (!axisVector || axisVector.distance <= 0.25) return;
    const centroid = positions.reduce(
      ([lngTotal, latTotal], [lng, lat]) => [lngTotal + lng, latTotal + lat],
      [0, 0]
    ).map((total) => total / positions.length);
    context.set(key, {
      centroid,
      roadAxisBearing: getBearingFromMeters(axisVector.dx, axisVector.dy, 90),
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

const ISSUE_STATE_SET = new Set(ISSUE_STATES);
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

const getLanternStateInfo = (device) => {
  if (!device || !isHeartbeatRecent(device)) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }
  const rawState = String(device?.current_state || device?.status || 'unknown').trim().toLowerCase();
  const backendDisplayState = getLanternDisplayState(device);
  if (backendDisplayState) return backendDisplayState;

  return BACKEND_STATE_MAP[rawState] || { state: 'OFFLINE', displayLabel: rawState ? rawState.replace(/_/g, ' ').toUpperCase() : 'OFFLINE' };
};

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
  const positionedDevices = devices.filter(getLanternPosition);
  const fallbackBounds = getDeviceBounds(positionedDevices);
  const fallbackLon = fallbackBounds ? (fallbackBounds[0][0] + fallbackBounds[1][0]) / 2 : KL_CENTER.longitude;
  const fallbackLat = fallbackBounds ? (fallbackBounds[0][1] + fallbackBounds[1][1]) / 2 : KL_CENTER.latitude;
  return devices.map((device, index) => {
    if (getLanternPosition(device)) return device;
    return { ...device, display_lat: fallbackLat + (index + 1) * 0.000015, display_lon: fallbackLon + (index + 1) * 0.000015, location_estimated: true };
  });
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
          bearing: bearingOverrides[item.index] ?? normalizeBearing(roadBearing + angleOffset),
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
    const bearing = bearingOverrides[index] ?? baseBearing;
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
  affectedLanterns,
  areaBars,
  mode,
}) => {
  const [draftHour, setDraftHour] = useState(historicalHour);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!isDraggingRef.current) {
      setDraftHour(historicalHour);
    }
  }, [historicalHour]);

  return (
    <div className="grid flex-1 gap-3 md:grid-cols-[150px_1fr_84px_150px]">
      <input
        type="date"
        value={historicalDate}
        onChange={(event) => {
          setHistoricalDate(event.target.value);
        }}
        className="h-10 rounded-none border border-white/35 bg-black/20 px-3 text-xs font-black text-white outline-none backdrop-blur-sm"
      />
      <div className="flex items-center gap-3">
        <input
          type="range"
          min="0"
          max="23"
          value={draftHour}
          onPointerDown={() => {
            isDraggingRef.current = true;
            prefetchHistoricalHours(historicalHour);
          }}
          onPointerUp={(event) => {
            isDraggingRef.current = false;
            const value = Number(event.currentTarget.value);
            commitHistoricalHour(value);
            prefetchHistoricalHours(value);
          }}
          onKeyUp={(event) => {
            isDraggingRef.current = false;
            const value = Number(event.currentTarget.value);
            commitHistoricalHour(value);
            prefetchHistoricalHours(value);
          }}
          onChange={(event) => {
            const nextHour = Number(event.target.value);
            setDraftHour(nextHour);
          }}
          className="h-2 w-full accent-cyan-400"
        />
      </div>
      <div className="flex h-10 items-center justify-center rounded-none border border-white/35 bg-black/20 px-3 text-xs font-black uppercase text-white shadow-[0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-sm">
        {String(draftHour).padStart(2, '0')}:00
      </div>
      <div className="min-w-[150px] rounded-none border border-white/35 bg-black/20 px-3 py-2 text-right backdrop-blur-sm">
        <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-200">
          {mode || 'History'}
        </div>
        <div className="text-sm font-black text-white">
          {isPending
            ? 'Loading...'
            : `${Number(affectedLanterns || 0).toLocaleString()} affected lanterns`}
        </div>
        {!isPending && (
          <div className="mt-0.5 text-[10px] font-semibold text-slate-300">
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

export default function MapView() {
  const mapRef = useRef();
  const mapShellRef = useRef();
  const mapMovingRef = useRef(false);
  const zoomModeRef = useRef(KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM);
  const detailResumeTimerRef = useRef(null);
  const pendingOverviewRef = useRef(null);
  const hoverFrameRef = useRef(0);
  const rightClickGestureRef = useRef(null);
  const queryClient = useQueryClient();
  const {
    dataError,
    geoJsonData,
    overview,
    roadsGeoJson,
  } = useMapData();

  const { theme, toggleTheme } = useUiStore();
  const isDarkMode = theme === 'dark';

  const [lanterns, setLanterns] = useState([]);
  const [overviewZones, setOverviewZones] = useState([]);
  const [overviewIncidents, setOverviewIncidents] = useState([]);
  const [overviewSummary, setOverviewSummary] = useState({});

  const [searchQuery, setSearchQuery] = useState('');

  const [selectedParliament, setSelectedParliament] = useState(null);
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
  const [hoveredNode, setHoveredNode] = useState(null);
  const [hoveredIssueAreaFeature, setHoveredIssueAreaFeature] = useState(null);
  const [hoveredIssueAreaPoint, setHoveredIssueAreaPoint] = useState(null);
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
  const [manualLanternBearings, setManualLanternBearings] = useState(loadLanternBearings);
  const [isFullMapLanternZoom, setIsFullMapLanternZoom] = useState(KL_CENTER.zoom >= FULL_MAP_LANTERN_ZOOM);
  const [isMapMoving, setIsMapMoving] = useState(false);
  const [deferMapDetails, setDeferMapDetails] = useState(false);

  const changeIssueFilter = useCallback((filterKey) => {
    setActiveIssueFilter(filterKey);
    setHoveredIssueAreaFeature(null);
    setHoveredIssueAreaPoint(null);
  }, []);

  const currentMapStyle = mapType === 'sat'
    ? MAP_STYLES.satellite
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);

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

  const showFullMapLanterns = Boolean(!selectedParliament && isFullMapLanternZoom);
  const showFullMapIssueBars = Boolean(!selectedParliament && !isFullMapLanternZoom);
  const isHistoricalMode = mapTimelineMode === 'history';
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
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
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
        queryFn: () => getHistoricalIssueMap(params),
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
      });
    });
  }, [historicalHour, historicalMapBaseParams, isHistoricalMode, queryClient]);

  useEffect(() => {
    prefetchHistoricalHours(historicalHour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historicalHour]);

  const historicalBarsGeoJson = useMemo(
    () => buildHistoricalBarGeoJson(historicalMapQuery.data?.data || emptyFeatureCollection),
    [historicalMapQuery.data]
  );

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
      setOverviewZones(overview.zones);
      setOverviewIncidents(overview.incidents);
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
      setHoveredIssueAreaFeature(null);
      setHoveredIssueAreaPoint(null);
      if (selectedNode) {
        setSelectedNode(null);
        setIsLanternDetailExpanded(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNode]);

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

  const parliaments = useMemo(() => {
    if (!geoJsonData?.features) return [];
    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      const bbox = calculateBBox(feature);
      const nodes = lanterns.filter((l) => isLanternInsideFeature(l, feature, bbox));

      const online = nodes.filter(n => ['ON', 'DIM'].includes(getLanternStateInfo(n).state)).length;
      const offline = nodes.length - online;
      const issues = nodes.filter(n => isFaultIssueState(getLanternStateInfo(n).state)).length;

      return { key, name, color: getParliamentColor(key), feature, bbox, nodes, nodeCount: nodes.length, online, offline, issues };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns]);

  const parliamentOverallBounds = useMemo(() => {
    if (!geoJsonData?.features?.length) return null;
    let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90;
    geoJsonData.features.forEach((feature) => {
      const geometry = feature.geometry;
      if (!geometry) return;
      const polys = geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [];
      polys.forEach((polygon) => {
        (polygon[0] || []).forEach(([lng, lat]) => {
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        });
      });
    });
    if (minLng > maxLng) return null;
    return { north: maxLat, south: minLat, east: maxLng, west: minLng };
  }, [geoJsonData]);

  const hexGridGeoJson = useMemo(
    () => buildHexGridGeoJson(parliamentOverallBounds, 45, geoJsonData?.features),
    [geoJsonData, parliamentOverallBounds]
  );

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

  const displayedMapLanterns = useMemo(() => {
    const scopedLanterns = visibleLanterns;
    if (!selectedMapStatuses.length) return scopedLanterns;
    return scopedLanterns.filter((device) => {
      const state = getLanternStateInfo(device).state;
      if (['OFFLINE', 'UNKNOWN'].includes(state)) return selectedMapStatuses.includes('OFFLINE');
      return selectedMapStatuses.includes(state);
    });
  }, [selectedMapStatuses, visibleLanterns]);

  const shouldBuildDetailedLanterns = (selectedParliament || isFullMapLanternZoom)
    && !deferMapDetails
    && (mapType === '3d' || mapType === 'sat');

  const roadSegments = useMemo(() => {
    if (!shouldBuildDetailedLanterns || !displayedMapLanterns.length || !roadsGeoJson) return [];
    return buildRoadSegments(roadsGeoJson, getDeviceBounds(displayedMapLanterns));
  }, [displayedMapLanterns, roadsGeoJson, shouldBuildDetailedLanterns]);

  const combinedLanternBearingOverrides = useMemo(() => {
    if (!shouldBuildDetailedLanterns) return {};
    const nextOverrides = {};
    displayedMapLanterns.forEach((device, index) => {
      const key = getLanternOrientationKey(device);
      const storedBearing = key ? manualLanternBearings[key] : undefined;
      const assetBearing = Number(device.visual_bearing ?? device.lantern_bearing ?? device.bearing);
      if (storedBearing !== undefined) nextOverrides[index] = storedBearing;
      else if (Number.isFinite(assetBearing)) nextOverrides[index] = normalizeBearing(assetBearing);
    });
    return nextOverrides;
  }, [displayedMapLanterns, manualLanternBearings, shouldBuildDetailedLanterns]);

  const lanternStructures = useMemo(
    () => (shouldBuildDetailedLanterns
      ? buildLanternStructures(displayedMapLanterns, roadSegments, combinedLanternBearingOverrides)
      : []),
    [combinedLanternBearingOverrides, displayedMapLanterns, roadSegments, shouldBuildDetailedLanterns]
  );

  const selectedParliamentGroups = useMemo(() => {
    if (!selectedParliamentData) return [];
    const groupsByName = new globalThis.Map();

    selectedParliamentData.nodes.forEach((device) => {
      const name = getGroupName(device);
      const state = getLanternStateInfo(device).state;
      const existing = groupsByName.get(name) || {
        name,
        parliamentName: selectedParliamentData.name,
        devices: [],
        total: 0,
        on: 0,
        off: 0,
        issues: 0,
        offline: 0,
      };

      existing.devices.push(device);
      existing.total += 1;
      if (['ON', 'DIM'].includes(state)) existing.on += 1;
      else if (state === 'OFF') existing.off += 1;
      else if (isFaultIssueState(state)) existing.issues += 1;
      else existing.offline += 1;
      groupsByName.set(name, existing);
    });

    const query = searchQuery.toLowerCase().trim();
    return [...groupsByName.values()]
      .filter((group) => {
        if (!query) return true;
        if (group.name.toLowerCase().includes(query)) return true;
        return group.devices.some((device) => String(getLanternDisplayId(device)).toLowerCase().includes(query));
      })
      .sort((a, b) => b.issues - a.issues || b.offline - a.offline || a.name.localeCompare(b.name));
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
        blackout: Number(overviewSummary.blackout_zone_count || 0),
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
    const on = selectedGroupLanterns.filter(l => ['ON', 'DIM'].includes(getLanternStateInfo(l).state)).length;
    const off = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'OFF').length;
    const critical = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'CRITICAL').length;
    const lanternFault = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'LANTERN_FAULT').length;
    const supplyFault = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'SUPPLY_FAULT').length;
    const dayBurner = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'DAY_BURNER').length;
    const nodeFault = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'NODE_FAULT').length;
    const sensorFault = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'SENSOR_FAULT').length;
    const blackout = overviewZones
      .filter((zone) => {
        if (selectedParliamentData && normalizeName(zone.parlimen || '') !== normalizeName(selectedParliamentData.name)) return false;
        if (!selectedGroup) return true;
        const zoneName = zone.zone_name || zone.group_id || zone.jalan || '';
        return normalizeName(zoneName) === normalizeName(selectedGroup);
      })
      .reduce((sum, zone) => sum + Number(zone.blackout || 0), 0);
    const freshTelemetry = selectedGroupLanterns.filter((lantern) => isHeartbeatRecent(lantern)).length;
    const noRecentHeartbeat = total - freshTelemetry;
    const offline = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'OFFLINE').length;
    const unknown = selectedGroupLanterns.filter(l => getLanternStateInfo(l).state === 'UNKNOWN').length;
    const issues = selectedGroupLanterns.filter(l => isFaultIssueState(getLanternStateInfo(l).state)).length;
    return {
      total,
      on,
      off,
      critical,
      lanternFault,
      supplyFault,
      dayBurner,
      nodeFault,
      sensorFault,
      blackout,
      freshTelemetry,
      noRecentHeartbeat,
      offline,
      unknown,
      issues,
    };
  }, [overviewSummary, overviewZones, selectedGroup, selectedGroupLanterns, selectedParliamentData]);

  const fitToAllLanterns = useCallback((duration = 1200) => {
    if (mapRef.current) {
      if (isHistoricalMode) {
        setHistoricalViewport(KL_DEFAULT_BOUNDS);
      }
      mapRef.current.flyTo({
        ...KL_CENTER,
        duration,
        essential: true
      });
    }
  }, [isHistoricalMode]);

  const focusDevices = useCallback((devices, duration = 900) => {
    const bounds = getDeviceBounds(devices);
    if (!mapRef.current || !bounds) return;
    mapRef.current.fitBounds(bounds, { padding: { top: 104, bottom: 132, left: 340, right: 300 }, duration, maxZoom: 18, pitch: 54, bearing: -18, essential: true });
  }, []);

  const fitToSelectedParliament = useCallback((duration = 950) => {
    if (!mapRef.current || !selectedParliamentData?.bbox) return;
    mapRef.current.fitBounds(selectedParliamentData.bbox, {
      padding: { top: 72, bottom: 84, left: 96, right: 120 },
      duration,
      pitch: 54,
      bearing: -18,
      essential: true
    });
  }, [selectedParliamentData]);

  const flyToPoint = useCallback((lng, lat, duration = 900) => {
    mapRef.current?.flyTo({ center: [Number(lng), Number(lat)], zoom: 17, duration, pitch: 54, bearing: -18, essential: true });
  }, []);

  const lanternsGeoJson = useMemo(() => buildLanternPointsGeoJson({
    devices: displayedMapLanterns,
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
  }), [displayedMapLanterns, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode]);

  const issueAreaLanternsGeoJson = useMemo(() => buildLanternPointsGeoJson({
    devices: selectedParliamentData?.nodes || lanterns,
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
  }), [lanterns, selectedParliamentData, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode]);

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

  const shouldRenderDetailedLanterns = shouldBuildDetailedLanterns && !isMapMoving;

  const lantern3dPartsGeoJson = useMemo(() => ({
    type: 'FeatureCollection',
    features: shouldRenderDetailedLanterns ? lanternStructures.flatMap((structure) => {
      const pos = structure.position;
      const primaryLantern = displayedMapLanterns[structure.primaryIndex];
      const primaryState = getLanternStateInfo(primaryLantern).state;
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
        const state = getLanternStateInfo(device).state;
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
  }), [displayedMapLanterns, lanternStructures, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, selectedNode, shouldRenderDetailedLanterns]);

  const historicalIssueLantern3dGeoJson = useMemo(() => {
    if (!isHistoricalMode) return emptyFeatureCollection;
    const sourceFeatures = asArray(historicalMapQuery.data?.data?.features);
    const issueFeatures = sourceFeatures.filter((feature) => {
      const props = feature.properties || {};
      const status = String(props.status || '').toUpperCase();
      return props.kind !== 'aggregate' && HISTORICAL_ISSUE_STATES.has(status);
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
        const glassCenter = metersToLngLatByBearing(center, 1.85, bearing);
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
  }, [historicalMapQuery.data, isHistoricalMode]);

  const historicalIssueAreaGeoJson = useMemo(() => {
    if (!isHistoricalMode) return emptyFeatureCollection;
    const sourceFeatures = asArray(historicalMapQuery.data?.data?.features);
    const nonAggregateFeatures = sourceFeatures.filter((feature) => feature.properties?.kind !== 'aggregate');

    const mappedFeatures = nonAggregateFeatures.map(feature => {
      const status = String(feature.properties?.status || '').toUpperCase();
      return {
        ...feature,
        properties: {
          ...feature.properties,
          state: historicalStatusToLanternState(status),
        }
      };
    });

    return buildIssueAreaGeoJson(
      { type: 'FeatureCollection', features: mappedFeatures },
      45,
      null,
      issueAreaLanternsGeoJson
    );
  }, [historicalMapQuery.data, isHistoricalMode, issueAreaLanternsGeoJson]);

  const historicalAffectedLanterns = useMemo(() => (
    historicalIssueAreaGeoJson.features.reduce(
      (total, feature) => total + Number(feature.properties?.count || 0),
      0
    )
  ), [historicalIssueAreaGeoJson]);

  const roadImpacts = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    return overviewZones
      .filter((zone) => !selectedParlimenName || normalizeName(zone.parlimen || '') === normalizeName(selectedParlimenName))
      .map((zone) => {
        // Blackout is a group-level flag, while power loss and fault are
        // lantern-level counts. Do not add the blackout flag to the lantern
        // total or the same affected group is counted twice.
        const total = Number(zone.total || 0);
        const affected = Math.min(total, Number(zone.power_loss || 0) + Number(zone.faulty || 0) + Number(zone.critical || 0) + Number(zone.supply_fault || 0));
        return {
          name: zone.zone_name || zone.group_id || zone.jalan || 'Unassigned group',
          affected,
          total,
          blackout: Number(zone.blackout || 0),
          powerLoss: Number(zone.power_loss || 0),
          fault: Number(zone.faulty || 0),
          center: zone.center || null,
          parlimen: zone.parlimen || null,
        };
      })
      .filter((road) => road.affected > 0)
      .sort((a, b) => b.affected - a.affected || a.name.localeCompare(b.name));
  }, [overviewZones, selectedParliamentData]);

  const blackoutGroups = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    return overviewZones
      .filter((zone) => !selectedParlimenName || normalizeName(zone.parlimen || '') === normalizeName(selectedParlimenName))
      .map((zone) => {
        const total = Number(zone.total || 0);
        const faulty = Number(zone.faulty || 0);
        const powerLoss = Number(zone.power_loss || 0);
        const critical = Number(zone.critical || 0);
        const supplyFault = Number(zone.supply_fault || 0);
        const totalIssues = faulty + powerLoss + critical + supplyFault;

        let blackout = Number(zone.blackout || 0);
        let blackoutAffected = Number(zone.blackout_affected_count || 0);
        let blackoutRequired = Number(zone.blackout_required_count || 0);

        return {
          name: zone.zone_name || zone.blackout_group_id || zone.group_id || zone.jalan || 'Unassigned group',
          parlimen: zone.parlimen || 'Unknown',
          jalan: zone.jalan || null,
          blackout,
          blackoutAffected,
          blackoutRequired,
          blackoutLargestCluster: Number(zone.blackout_largest_continuous_cluster || 0) || (blackout ? totalIssues : 0),
          total,
          expectedOn: Number(zone.expected_on || 0),
          active: Number(zone.active || 0),
          powerLoss,
          faulty,
          severity: zone.severity || 'watch',
          center: zone.center || null,
          latestUpdate: zone.latest_update || null,
        };
      })
      .filter((group) => group.blackout > 0)
      .sort((a, b) => b.blackout - a.blackout || b.powerLoss - a.powerLoss || a.name.localeCompare(b.name));
  }, [overviewZones, selectedParliamentData]);

  const criticalAlerts = useMemo(() => {
    const selectedParlimenName = selectedParliamentData?.name || null;
    const filtered = overviewIncidents.filter(
      (incident) => !selectedParlimenName || normalizeName(incident.parlimen || '') === normalizeName(selectedParlimenName)
    );
    if (!selectedParlimenName) {
      return filtered.slice(0, 20);
    }
    return filtered;
  }, [overviewIncidents, selectedParliamentData]);

  const lanternListRows = useMemo(() => {
    if (!selectedParliamentData) return [];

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
  }, [panelLanterns, selectedGroup, selectedAffectedRoad, selectedAffectedStatus, searchQuery, selectedGroupLanterns, selectedParliamentData, visibleLanterns]);

  useEffect(() => {
    let cancelled = false;
    const loadSelectedProfile = async () => {
      if (!selectedNode) {
        setSelectedNodeProfile(null);
        setSelectedNodeProfileError(null);
        setSelectedNodeHistory([]);
        return;
      }

      setSelectedNodeProfile(null);
      setSelectedNodeProfileError(null);
      setSelectedNodeHistory([]);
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
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const todayEnd = new Date(todayStart);
        todayEnd.setDate(todayEnd.getDate() + 1);
        const historyParams = {
          ...popupParams,
          start: todayStart.toISOString(),
          end: todayEnd.toISOString(),
          from: todayStart.toISOString(),
          to: todayEnd.toISOString(),
          limit: 288,
        };
        getHeartbeatHistory(historyParams)
          .then((historyPayload) => {
            if (!cancelled) setSelectedNodeHistory(extractHeartbeatHistoryRows(historyPayload));
          })
          .catch(() => {
            if (!cancelled) setSelectedNodeHistory([]);
          });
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

  const selectParliament = (parliament) => {
    if (selectedParliament === parliament.key) {
      // Deselecting: Zoom back out to the full map
      mapRef.current?.flyTo({ ...KL_CENTER, duration: 1200, essential: true });
      startTransition(() => {
        setSelectedParliament(null);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setOpenDataSections((current) => ({ ...current, lanterns: false }));
      });
    } else {
      // Selecting: Zoom into the specific parliament bounding box
      if (mapRef.current && parliament.bbox) {
        mapRef.current.fitBounds(parliament.bbox, {
          padding: { top: 104, bottom: 132, left: 340, right: 300 },
          duration: 950,
          pitch: 54,
          bearing: -18,
          essential: true
        });
      }
      startTransition(() => {
        setSelectedParliament(parliament.key);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
      });
    }
  };

  const selectIssueArea = useCallback((issueArea) => {
    const lng = Number(issueArea?.centerLng ?? issueArea?.lon ?? issueArea?.lng);
    const lat = Number(issueArea?.centerLat ?? issueArea?.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    const parliament = parliaments.find((item) => isPointInsideFeature([lng, lat], item.feature));
    startTransition(() => {
      if (parliament) setSelectedParliament(parliament.key);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setHoveredIssueAreaFeature(null);
      setHoveredIssueAreaPoint(null);
      setFocusedIssueArea(issueArea);
      setIsLanternDetailExpanded(false);
    });

    mapRef.current?.flyTo({
      center: [lng, lat],
      zoom: isHistoricalMode ? 17.5 : 16.35,
      pitch: isHistoricalMode ? 62 : 0,
      bearing: isHistoricalMode ? -18 : 0,
      duration: 1200,
      essential: true,
    });
  }, [isHistoricalMode, parliaments]);

  const selectGroup = (group) => {
    const parliamentKey = normalizeName(group.parliamentName || group.devices?.[0]?.parlimen || group.devices?.[0]?.parliament || '');
    const isSelected = selectedGroup === group.name && (!parliamentKey || selectedParliament === parliamentKey);
    const groupDevices = asArray(group.devices).length
      ? asArray(group.devices).filter((device) => isDeviceInGroup(device, group.name))
      : panelLanterns.filter((device) => isDeviceInGroup(device, group.name));

    if (isSelected) {
      if (mapRef.current && selectedParliamentData?.bbox) {
        mapRef.current.fitBounds(selectedParliamentData.bbox, {
          padding: { top: 104, bottom: 132, left: 340, right: 300 },
          duration: 950,
          pitch: 54,
          bearing: -18,
          essential: true
        });
      }

      startTransition(() => {
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setOpenDataSections((current) => ({ ...current, lanterns: false }));
      });
      return;
    }

    if (parliamentKey && selectedParliament !== parliamentKey && parliaments.some((parliament) => parliament.key === parliamentKey)) {
      setSelectedParliament(parliamentKey);
    }
    setSelectedGroup(group.name);
    setSelectedAffectedRoad(null);
    setSelectedAffectedStatus(null);
    setSelectedNode(null);
    setFocusedIssueArea(null);
    setIsLanternDetailExpanded(false);
    setShowIncidentsPanel(true);
    setOpenDataSections((current) => ({ ...current, lanterns: true }));
    focusDevices(groupDevices, 760);
  };

  const selectParliamentForAffectedDevices = useCallback(() => {
    // Intentionally do not auto-select parliament when focusing an affected zone or incident cluster.
  }, []);

  const openLanternDetails = (node) => {
    setSelectedNode(node);
    setIsLanternDetailExpanded(true);
    setSelectedGroup(null);
    setSelectedAffectedRoad(null);
    setSelectedAffectedStatus(null);
    setHoveredNode(null);

    const position = getLanternPosition(node);
    if (position && mapRef.current) {
      const currentZoom = Number(mapRef.current.getZoom?.() ?? 0);
      mapRef.current.flyTo({
        center: position,
        zoom: Math.max(currentZoom, 18.25),
        pitch: 60,
        bearing: -17.6,
        duration: 900,
        essential: true,
      });
    }
  };

  const clearLanternSelection = useCallback(() => {
    setSelectedNode(null);
    setIsLanternDetailExpanded(false);
    setHoveredNode(null);
  }, []);

  const resetSelection = () => {
    setSelectedParliament(null);
    setSelectedGroup(null);
    setSelectedAffectedRoad(null);
    setSelectedAffectedStatus(null);
    setSelectedNode(null);
    setFocusedIssueArea(null);
    setIsLanternDetailExpanded(false);
    setHoveredNode(null);
    setSearchQuery('');
    setOpenDataSections((current) => ({
      ...current,
      summary: true,
      alerts: false,
      blackout: false,
      affected: false,
      lanterns: false,
    }));

    // Smoothly fly back to the initial full map view
    if (mapRef.current) {
      if (isHistoricalMode) {
        setHistoricalViewport(KL_DEFAULT_BOUNDS);
      }
      mapRef.current.flyTo({
        ...KL_CENTER,
        duration: 1200,
        essential: true
      });
    }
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
      layers.push('issue-area-column', 'issue-area-count');
    }
    if (isHistoricalMode) {
      layers.push(
        'historical-issue-area-column',
        'historical-issue-area-count',
        'historical-issue-lantern-base',
        'historical-issue-lantern-pole',
        'historical-issue-lantern-collar',
        'historical-issue-lantern-arm',
        'historical-issue-lantern-head',
        'historical-issue-lantern-glass'
      );
    }
    if (focusedIssueAreaGeoJson.features.length > 0) {
      layers.push('focused-issue-area-fill');
    }
    if (isFullMapLanternZoom) {
      layers.push(
        'lantern-lamp-spark',
        'lantern-glow-inner',
        'lantern-glow-outer',
        'lantern-selection-highlight',
        'affected-selection-highlight',
        'lantern-3d-base',
        'lantern-3d-pole',
        'lantern-3d-top-collar',
        'lantern-3d-arm',
        'lantern-3d-lamp-head',
        'lantern-3d-lamp-glass'
      );
    }
    return layers;
  }, [focusedIssueAreaGeoJson, isHistoricalMode, isFullMapLanternZoom, selectedParliament, showFullMapIssueBars]);

  const queryInteractiveFeatures = useCallback((event) => {
    const map = event.target;
    if (!map || !event.point) return [];
    const availableLayers = interactiveLayerIds.filter((layerId) => map.getLayer(layerId));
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
      const features = queryInteractiveFeatures(e);
      canvas.style.cursor = features.length ? 'pointer' : '';
      const issueAreaFeature = features.find((feature) => (
        feature.layer.id === 'issue-area-column'
        || feature.layer.id === 'historical-issue-area-column'
        || feature.layer.id === 'focused-issue-area-fill'
      ));
      setHoveredIssueAreaFeature(issueAreaFeature ? {
        type: 'Feature',
        geometry: issueAreaFeature.geometry,
        properties: issueAreaFeature.properties,
      } : null);
      setHoveredIssueAreaPoint(issueAreaFeature && pointerPoint ? pointerPoint : null);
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
      startTransition(() => setIsFullMapLanternZoom(next));
    }
    if (nextIsLanternZoom) {
      setHoveredIssueAreaFeature(null);
      setHoveredIssueAreaPoint(null);
    }
  }, []);

  const HISTORICAL_MOVING_LAYERS = [
    'historical-issue-area-column',
    'historical-issue-lantern-base',
    'historical-issue-lantern-pole',
    'historical-issue-lantern-collar',
    'historical-issue-lantern-arm',
    'historical-issue-lantern-head',
    'historical-issue-lantern-glass',
  ];

  const setHistoricalLayerOpacity = useCallback((map, moving) => {
    if (!map) return;
    HISTORICAL_MOVING_LAYERS.forEach((layerId) => {
      try {
        if (!map.getLayer(layerId)) return;
        const prop = 'fill-extrusion-opacity';
        const base = layerId === 'historical-issue-lantern-glass' ? 0.92
          : layerId === 'historical-issue-lantern-head' ? 1
            : layerId === 'historical-issue-area-column' ? 0.92
              : 1;
        map.setPaintProperty(layerId, prop, moving ? base * 0.72 : base);
      } catch (_) { /* layer may not exist yet */ }
    });
  }, []);

  const handleMoveStart = useCallback(() => {
    mapMovingRef.current = true;
    if (detailResumeTimerRef.current) {
      window.clearTimeout(detailResumeTimerRef.current);
      detailResumeTimerRef.current = null;
    }
    startTransition(() => {
      setIsMapMoving(true);
      setDeferMapDetails(true);
      setHoveredIssueAreaFeature(null);
      setHoveredIssueAreaPoint(null);
    });
    mapShellRef.current?.classList.add('map-camera-moving');
    setHistoricalLayerOpacity(mapRef.current, true);
  }, [setHistoricalLayerOpacity]);

  const handleMoveEnd = useCallback((event) => {
    mapMovingRef.current = false;
    syncFullMapZoomMode(event.target);
    if (isHistoricalMode) syncHistoricalViewport(event.target);
    mapShellRef.current?.classList.remove('map-camera-moving');
    setHistoricalLayerOpacity(event.target, false);
    startTransition(() => setIsMapMoving(false));
    detailResumeTimerRef.current = window.setTimeout(() => {
      detailResumeTimerRef.current = null;
      startTransition(() => setDeferMapDetails(false));
    }, MAP_DETAIL_RESUME_DELAY_MS);
    const pendingOverview = pendingOverviewRef.current;
    if (!pendingOverview) return;
    pendingOverviewRef.current = null;
    startTransition(() => {
      setLanterns(withDisplayPositions(pendingOverview.points));
      setOverviewZones(pendingOverview.zones);
      setOverviewIncidents(pendingOverview.incidents);
      setOverviewSummary(pendingOverview.summary);
    });
  }, [isHistoricalMode, setHistoricalLayerOpacity, syncFullMapZoomMode, syncHistoricalViewport]);

  useEffect(() => () => {
    if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
    if (detailResumeTimerRef.current) window.clearTimeout(detailResumeTimerRef.current);
  }, []);

  return (
    <div
      ref={mapShellRef}
      className="relative flex h-full w-full overflow-hidden rounded-none bg-slate-100 dark:bg-[#000000] text-slate-900 dark:text-white transition-colors duration-300"
      onPointerDown={trackRightClickStart}
      onPointerMove={trackRightClickMove}
      onContextMenu={openMapContextMenu}
    >

      <div className="absolute inset-0 z-0 bg-[#000000]">
        <Map
          key={currentMapStyle}
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}

          minZoom={1}
          maxZoom={22}

          onMouseMove={onMouseMove}
          onMouseLeave={(event) => {
            const canvas = event.target?.getCanvas?.();
            if (canvas) canvas.style.cursor = '';
            setHoveredIssueAreaFeature(null);
            setHoveredIssueAreaPoint(null);
          }}
          onMoveStart={handleMoveStart}
          onMove={(event) => syncFullMapZoomMode(event.target)}
          onMoveEnd={handleMoveEnd}
          attributionControl
          dragPan={{ linearity: 0.18, maxSpeed: 1100, deceleration: 2600 }}
          scrollZoom={{ smooth: true }}
          doubleClickZoom
          touchZoomRotate
          maxPitch={85}
          style={{ width: '100%', height: '100%' }}

          // ==============================================================
          // STRICT LA-STYLE MAP OVERRIDES
          // ==============================================================
          onLoad={(e) => {
            const map = e.target;
            mapRef.current?.resize?.();
            syncFullMapZoomMode(map);
            syncHistoricalViewport(map);

            map.setFog({
              color: isDarkMode ? '#000000' : 'rgb(240, 245, 250)',
              'high-color': isDarkMode ? '#000000' : 'rgb(180, 200, 230)',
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

            if (isDarkMode) {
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
                        map.setPaintProperty(layer.id, 'fill-color', isDarkMode ? '#111622' : '#e2e8f0');
                        map.setPaintProperty(layer.id, 'fill-opacity', 0.85);
                      } else if (layer.type === 'fill-extrusion') {
                        map.setLayoutProperty(layer.id, 'visibility', 'none');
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

            const historicalFeature = features.find(f => ['historical-issue-area-column', 'historical-issue-area-count'].includes(f.layer.id));
            if (historicalFeature) {
              selectIssueArea(historicalFeature.properties);
              return;
            }

            const issueAreaFeature = features.find(f => ['issue-area-column', 'issue-area-count'].includes(f.layer.id));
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

          <Layer
            id="flat-buildings-2d"
            source="composite"
            source-layer="building"
            type="fill"
            minzoom={13}
            paint={{
              'fill-color': isDarkMode ? '#111622' : '#e2e8f0',
              'fill-opacity': isDarkMode ? 0.85 : 0.75,
              'fill-outline-color': isDarkMode ? '#1e293b' : '#cbd5e1'
            }}
          />

          {roadsGeoJson && isDarkMode && (
            <Source id="road-network" type="geojson" data={roadsGeoJson}>
              <Layer
                id="road-glow"
                type="line"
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
            isDarkMode={isDarkMode}
            parliamentLabelsGeoJson={parliamentLabelsGeoJson}
            styledGeoJsonData={styledGeoJsonData}
          />

          {hexGridGeoJson.features.length > 0 && (
            <Source id="hex-grid-source" type="geojson" data={hexGridGeoJson} buffer={64}>
              <Layer
                id="hex-grid-outline"
                type="line"
                layout={{
                  visibility: 'none',
                  'line-cap': 'round',
                  'line-join': 'round',
                }}
                paint={{
                  'line-color': '#ff3333',
                  'line-width': 0,
                  'line-opacity': 0,
                }}
              />
            </Source>
          )}

          {focusedIssueAreaGeoJson.features.length > 0 && (
            <Source id="focused-issue-area" type="geojson" data={focusedIssueAreaGeoJson}>
              <Layer
                id="focused-issue-area-fill"
                type="fill"
                paint={{
                  'fill-color': '#2dd4bf',
                  'fill-opacity': isDarkMode ? 0.24 : 0.18,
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

          {!isHistoricalMode && showFullMapIssueBars && (
            <IssueAreaLayers
              data={issueAreaGeoJson}
              hoveredFeature={hoveredIssueAreaFeature}
              isDarkMode={isDarkMode}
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
                  'fill-extrusion-opacity': isDarkMode ? 0.78 : 0.68,
                  'fill-extrusion-vertical-gradient': true,
                }}
              />
              <Layer
                id="historical-issue-area-count"
                type="symbol"
                minzoom={1}
                maxzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                layout={{
                  'text-field': ['to-string', ['get', 'count']],
                  'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 14],
                  'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                  'text-allow-overlap': false,
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-halo-color': '#111827',
                  'text-halo-width': 1.5,
                }}
              />
            </Source>
          )}

          {isHistoricalMode && (
            <Source id="historical-issue-lantern-3d-source" type="geojson" data={historicalIssueLantern3dGeoJson} buffer={0}>
              <Layer
                id="historical-issue-lantern-base"
                type="fill-extrusion"
                minzoom={HISTORICAL_LANTERN_MIN_ZOOM}
                filter={['==', ['get', 'part'], 'base']}
                paint={{
                  'fill-extrusion-color': isDarkMode ? '#a3a3a3' : '#737373',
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

          {!isHistoricalMode && (selectedParliament || showFullMapLanterns) && (
            <LanternLayers
              isCameraMoving={isMapMoving}
              isDarkMode={isDarkMode}
              lantern3dPartsGeoJson={lantern3dPartsGeoJson}
              lanternsGeoJson={lanternsGeoJson}
              showDetailedLanterns={shouldRenderDetailedLanterns}
              showOfflineCircles={Boolean(selectedParliament) && selectedMapStatuses.includes('OFFLINE')}
            />
          )}

        </Map>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {(showFullMapIssueBars || isHistoricalMode || focusedIssueArea) && (
        <IssueAreaTooltip
          feature={hoveredIssueAreaFeature}
          point={hoveredIssueAreaPoint}
          variant={focusedIssueArea ? 'focus' : 'bar'}
        />
      )}

      <MapContextMenu
        activeIssueFilter={activeIssueFilter}
        changeMapType={changeMapType}
        contextMenu={mapContextMenu}
        fitToAllLanterns={fitToAllLanterns}
        issueAreaFilterCounts={issueAreaFilterCounts}
        issueFilterVisible={!isHistoricalMode && showFullMapIssueBars && !selectedNode}
        isDarkMode={isDarkMode}
        isSettingsOpen={isSettingsOpen}
        mapType={mapType}
        onClose={closeMapContextMenu}
        onIssueFilterChange={changeIssueFilter}
        resetSelection={resetSelection}
        selectedStatuses={selectedMapStatuses}
        setIsSettingsOpen={setIsSettingsOpen}
        setSelectedStatuses={setSelectedMapStatuses}
        toggleTheme={toggleTheme}
        activeIssueColorFilter={activeIssueColorFilter}
        setActiveIssueColorFilter={setActiveIssueColorFilter}
      />

      <CoverageNavigator
        filteredParliaments={filteredParliaments}
        getGroupName={getGroupName}
        getLanternDisplayId={getLanternDisplayId}
        getLanternStateInfo={getLanternStateInfo}
        getStateBadgeClass={getStateBadgeClass}
        onBackToAreas={() => {
          setSelectedParliament(null);
          setSelectedGroup(null);
          setSelectedAffectedRoad(null);
          setSelectedAffectedStatus(null);
          setSelectedNode(null);
          setIsLanternDetailExpanded(false);
          setOpenDataSections((current) => ({ ...current, lanterns: false }));
          fitToAllLanterns(800);
        }}
        onOpenLanternDetails={openLanternDetails}
        parliaments={parliaments}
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

      <div className={`pointer-events-auto absolute left-1/2 top-4 z-20 -translate-x-1/2 text-white ${isHistoricalMode ? 'w-[min(900px,calc(100%-32px))]' : 'w-auto'}`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="inline-flex h-10 shrink-0 rounded-lg border border-slate-700 bg-slate-900 p-1">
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
                className={`rounded-md px-4 text-xs font-black transition ${mapTimelineMode === key
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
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
