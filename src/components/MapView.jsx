// src/components/MapView.jsx
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Map, { Source, Layer, Marker, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  AlertTriangle, Bell, ChevronLeft, ChevronRight, ChevronUp, Flame, Layers,
  MapPin, RotateCcw, Search, Target,
  Settings, Sun, Moon, Map as MapIcon, Globe, Box
} from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats, getNodeLocations, listDevices } from '../api/devices';
import { getDashboardSummary } from '../api/analytics';
import NodeDetails from './NodeDetails';
import { deriveLanternStatus, getLampState, isHeartbeatRecent } from '../utils/lanternStatus';

// -------------------------------------------------------------
// CONFIGURATION
// -------------------------------------------------------------
const MAPBOX_TOKEN = 'pk.eyJ1Ijoic3RzLWxvbyIsImEiOiJjbTk0ZmRvb2kweG5wMmlwbnJ4cm9rdTJ5In0.EUtW2De7-joI4A08nUsk3A';

const PARLIAMENT_COLORS = {
  "KEPONG": "#e6194B", "BATU": "#3cb44b", "WANGSA MAJU": "#ffe119",
  "SEGAMBUT": "#4363d8", "SETIAWANGSA": "#f58231", "TITIWANGSA": "#911eb4",
  "BUKIT BINTANG": "#42d4f4", "LEMBAH PANTAI": "#f032e6", "SEPUTEH": "#bfef45",
  "CHERAS": "#fabed4", "BANDAR TUN RAZAK": "#469990"
};

const VALID_PARLIAMENTS = Object.keys(PARLIAMENT_COLORS);

const MAP_STYLES = {
  dark: "mapbox://styles/mapbox/dark-v11",
  light: "mapbox://styles/mapbox/light-v11",
  satellite: "mapbox://styles/mapbox/satellite-v9"
};

const KL_CENTER = { longitude: 101.6869, latitude: 3.1390, zoom: 11.15, pitch: 54, bearing: -18 };
const ONLINE_STATUS_CODES = new Set(['H1', 'ONLINE', 'ACTIVE']);
const WARNING_STATUS_CODES = new Set(['E1', 'E2', 'E3', 'E4', 'POWER_CUT', 'VOLTAGE_WARNING']);

// -------------------------------------------------------------
// HELPER FUNCTIONS
// -------------------------------------------------------------
const getParliamentName = (feature) => feature?.properties?.Parliament || feature?.properties?.PARLIMEN || feature?.properties?.parlimen || 'Unknown Zone';
const normalizeName = (name = '') => name.toUpperCase().trim();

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

const getNodeKey = (node) => node?.node_id || node?.eui64 || node?.id || node?.lantern_id;

const isDeviceActive = (device) => {
  if (device?.heartbeatOnline !== undefined && device?.heartbeatOnline !== null) return device.heartbeatOnline;
  if (device?.online !== undefined && device?.online !== null) return Boolean(device.online);
  return ONLINE_STATUS_CODES.has(String(device?.status || '').toUpperCase());
};

const getDeviceStatusCode = (device) => String(device?.ack_code || device?.operatorStatus || device?.status || '').toUpperCase();

const getDeviceMarkerColor = (device) => {
  const statusCode = getDeviceStatusCode(device);
  
  // Check for fault/alert states
  if (statusCode === 'ALERT' || statusCode === 'FAULT') return '#f43f5e';
  if (WARNING_STATUS_CODES.has(statusCode)) return '#f59e0b';
  
  // Check for operational states from deriveLanternStatus
  if (statusCode === 'ON' || statusCode === 'DIM') return '#22c55e';
  
  // Check if device is actively online
  if (isDeviceActive(device)) return '#22c55e';
  
  // Default to gray for offline/unknown
  return '#94a3b8';
};

const indexByNodeKey = (rows) => rows.reduce((acc, row) => {
  const keys = [row.node_id, row.eui64, row.id, row.lantern_id].filter(Boolean).map(String);
  keys.forEach((key) => acc.set(key, row));
  return acc;
}, new globalThis.Map());

const mergeHeartbeatData = (devices, heartbeatPayload) => {
  const heartbeats = asArray(heartbeatPayload);
  const heartbeatByKey = indexByNodeKey(heartbeats);
  const hasHeartbeatFeed = heartbeats.length > 0;

  return devices.map((device) => {
    const heartbeat = heartbeatByKey.get(String(getNodeKey(device))) || heartbeatByKey.get(String(device.eui64));
    const heartbeatCode = String(heartbeat?.ack_code || heartbeat?.status || '').toUpperCase();
    const heartbeatOnline = heartbeat
      ? ONLINE_STATUS_CODES.has(heartbeatCode) && isHeartbeatRecent(heartbeat)
      : (hasHeartbeatFeed ? false : null);
    const operatorStatus = heartbeat ? deriveLanternStatus(heartbeat) : String(device.status || 'unknown').toUpperCase();

    return {
      ...device,
      ...(heartbeat || {}),
      node_id: device.node_id || heartbeat?.node_id || device.eui64,
      eui64: device.eui64 || heartbeat?.eui64 || device.node_id,
      lat: device.lat ?? heartbeat?.lat,
      lon: device.lon ?? heartbeat?.lon,
      latestHeartbeat: heartbeat || null,
      heartbeatOnline,
      operatorStatus,
      lampState: heartbeat ? getLampState(heartbeat) : null,
    };
  });
};

const getDevicePower = (device) => {
  const power = Number(device?.pwr ?? device?.power ?? device?.power_consumption ?? device?.active_power ?? device?.powerW ?? device?.power_w);
  return Number.isFinite(power) ? power : 0;
};

const getCurrentLoad = (devices) => devices
  .filter(isDeviceActive)
  .reduce((total, device) => total + getDevicePower(device), 0);

const getNodeZone = (device) => device?.parliament || device?.parlimen || device?.region || device?.zone || device?.group_id || 'Unassigned';

const getIncidentTitle = (device) => (
  device?.road_name ||
  device?.road ||
  device?.street ||
  device?.street_name ||
  device?.location_name ||
  device?.site_name ||
  device?.name ||
  device?.device_name ||
  device?.lantern_name ||
  device?.node_id ||
  device?.eui64 ||
  device?.lantern_id ||
  'Unnamed node'
);

const getIncidentSeverity = (device) => {
  const statusCode = getDeviceStatusCode(device);
  if (statusCode === 'ALERT' || statusCode === 'FAULT' || statusCode === 'POWER_CUT') return 'Critical';
  if (WARNING_STATUS_CODES.has(statusCode) || !isDeviceActive(device)) return 'Moderate';
  return 'Normal';
};

const getIncidentAge = (device) => {
  const rawDate = device?.last_seen || device?.updated_at || device?.updatedAt || device?.created_at || device?.reported_time;
  const time = rawDate ? Date.parse(rawDate) : NaN;
  if (!Number.isFinite(time)) return 'No timestamp';
  const minutes = Math.max(1, Math.floor((Date.now() - time) / 60000));
  if (minutes < 60) return `${minutes} mins`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
};

const getDeviceBounds = (devices) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;

  const bounds = positions.reduce(
    (acc, [lon, lat]) => [
      [Math.min(acc[0][0], lon), Math.min(acc[0][1], lat)],
      [Math.max(acc[1][0], lon), Math.max(acc[1][1], lat)],
    ],
    [[180, 90], [-180, -90]]
  );

  return bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]
    ? [[bounds[0][0] - 0.001, bounds[0][1] - 0.001], [bounds[1][0] + 0.001, bounds[1][1] + 0.001]]
    : bounds;
};

const withDisplayPositions = (devices) => {
  const positionedDevices = devices.filter(getLanternPosition);
  const fallbackBounds = getDeviceBounds(positionedDevices);
  const fallbackLon = fallbackBounds ? (fallbackBounds[0][0] + fallbackBounds[1][0]) / 2 : KL_CENTER.longitude;
  const fallbackLat = fallbackBounds ? (fallbackBounds[0][1] + fallbackBounds[1][1]) / 2 : KL_CENTER.latitude;

  return devices.map((device, index) => {
    if (getLanternPosition(device)) return device;

    return {
      ...device,
      display_lat: fallbackLat + (index + 1) * 0.000015,
      display_lon: fallbackLon + (index + 1) * 0.000015,
      location_estimated: true,
    };
  });
};

const calculateBBox = (feature) => {
  let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90;
  const coords = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  coords.forEach(polygon => {
    polygon[0].forEach(coord => {
      if (coord[0] < minLng) minLng = coord[0];
      if (coord[0] > maxLng) maxLng = coord[0];
      if (coord[1] < minLat) minLat = coord[1];
      if (coord[1] > maxLat) maxLat = coord[1];
    });
  });
  return [[minLng, minLat], [maxLng, maxLat]];
};

const pointInRing = ([lon, lat], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
};

const pointInPolygon = (point, polygon) => {
  if (!polygon?.length || !pointInRing(point, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRing(point, hole));
};

const isLanternInsideFeature = (lantern, feature) => {
  const targetParliament = normalizeName(getParliamentName(feature));
  
  // 1. Check database explicitly first
  const rawDbLabel = lantern.parliament || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;

  if (dbLabel === targetParliament) return true;
  // STRICT FIX: If database explicitly assigns it to a DIFFERENT known parliament, block the geographic fallback
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) return false;

  // 2. Geographic fallback (with coordinates correctly mapped for Mapbox)
  const position = getLanternPosition(lantern); // [lon, lat]
  if (!position || !feature?.geometry) return false;
  
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(position, coordinates);
  if (type === 'MultiPolygon') return coordinates.some((polygon) => pointInPolygon(position, polygon));
  
  return false;
};

const loadNodeRows = async () => {
  const errors = [];
  const attempts = [
    ['devices', listDevices],
    ['nodes_locations', getNodeLocations],
  ];

  for (const [name, request] of attempts) {
    try {
      const rows = asArray(await request());
      if (rows.length) return rows;
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
    }
  }

  throw new Error(errors.join(' | ') || 'No node rows returned from devices API');
};

// -------------------------------------------------------------
// MAIN COMPONENT
// -------------------------------------------------------------
export default function MapView() {
  const mapRef = useRef();

  const [lanterns, setLanterns] = useState([]);
  const [geoJsonData, setGeoJsonData] = useState(null);
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dataError, setDataError] = useState(null);
  const [summary, setSummary] = useState(null);
  
  // UI States
  const [viewMode, setViewMode] = useState('dots'); 
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showZonesPanel, setShowZonesPanel] = useState(true);
  const [showIncidentsPanel, setShowIncidentsPanel] = useState(true);
  const [selectedNode, setSelectedNode] = useState(null);

  // Settings States
  const [isDarkMode, setIsDarkMode] = useState(false); 
  const [mapType, setMapType] = useState('sat'); 

  const currentMapStyle = mapType === 'sat' || mapType === '3d'
    ? MAP_STYLES.satellite 
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);

  useEffect(() => {
    const loadData = async () => {
      setDataError(null);
      try {
        const baseUrl = import.meta.env.BASE_URL || '/';
        const [geoRes, geoResAlt, lanternData, heartbeatData, summaryData] = await Promise.allSettled([
          fetch(`${baseUrl.replace(/\/$/, '')}/data/kuala-lumpur-parlimen.geojson`),
          fetch(`${baseUrl.replace(/\/$/, '')}/data/Kuala_Lumpur_parlimen.geojson`),
          loadNodeRows(),
          getLatestHeartbeats(),
          getDashboardSummary(),
        ]);

        if (geoRes.status === 'fulfilled' && geoRes.value.ok) setGeoJsonData(await geoRes.value.json());
        else if (geoResAlt.status === 'fulfilled' && geoResAlt.value.ok) setGeoJsonData(await geoResAlt.value.json());
        
        if (lanternData.status === 'fulfilled') {
          const rows = asArray(lanternData.value);
          setLanterns(withDisplayPositions(mergeHeartbeatData(rows, heartbeatData.status === 'fulfilled' ? heartbeatData.value : [])));
        } else {
          setLanterns([]);
          setDataError(lanternData.reason?.message || 'Unable to load nodes from /api/devices');
        }

        if (heartbeatData.status === 'rejected') console.warn('Heartbeat enrichment failed:', heartbeatData.reason);
        if (summaryData.status === 'fulfilled') setSummary(summaryData.value);
      } catch (error) {
        console.error("Data Fetch Error:", error);
        setDataError(error.message);
      }
    };
    loadData();
  }, []);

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

  const parliaments = useMemo(() => {
    const summaryByParliament = new globalThis.Map(
      asArray(summary?.parliament_stats).map((item) => [normalizeName(item.parlimen), item])
    );

    if (!geoJsonData?.features) return [];
    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      
      const bbox = calculateBBox(feature);
      const nodes = lanterns.filter((l) => isLanternInsideFeature(l, feature));
      const summaryStats = summaryByParliament.get(key);
      
      const online = Number.isFinite(Number(summaryStats?.online)) ? Number(summaryStats.online) : nodes.filter(isDeviceActive).length;
      const power = getCurrentLoad(nodes);

      return { key, name, color: PARLIAMENT_COLORS[key] || '#3388ff', feature, bbox, nodes, nodeCount: nodes.length, online, offline: Math.max(nodes.length - online, 0), power };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns, summary]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);
  const filteredParliaments = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return parliaments;
    return parliaments.filter((p) => p.name.toLowerCase().includes(query));
  }, [parliaments, searchQuery]);

  const visibleLanterns = selectedParliamentData?.nodes || lanterns;
  const visibleOnlineCount = selectedParliamentData
    ? selectedParliamentData.online
    : (Number.isFinite(Number(summary?.kpis?.online)) ? Number(summary.kpis.online) : visibleLanterns.filter(isDeviceActive).length);
  const deviceBounds = useMemo(() => getDeviceBounds(lanterns), [lanterns]);

  const fitToDeviceBounds = useCallback((duration = 900) => {
    if (!mapRef.current || !deviceBounds) return;
    mapRef.current.fitBounds(deviceBounds, {
      padding: { top: 72, bottom: 92, left: 390, right: 72 },
      duration,
      maxZoom: 17,
      pitch: 54,
      bearing: -18,
      essential: true,
    });
  }, [deviceBounds]);

  // Disabled auto-fit on initial load to show overall map first
  // useEffect(() => {
  //   if (!deviceBounds || hasAutoFittedNodes.current) return;
  //   hasAutoFittedNodes.current = true;
  //   const timer = window.setTimeout(() => fitToDeviceBounds(900), 250);
  //   return () => window.clearTimeout(timer);
  // }, [deviceBounds, fitToDeviceBounds]);

  const lanternsGeoJson = useMemo(() => {
    return {
      type: 'FeatureCollection',
      features: visibleLanterns.map((l, i) => {
        const pos = getLanternPosition(l);
        if (!pos) return null;
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: pos },
          properties: { ...l, id: l.id || i, power: getDevicePower(l) }
        };
      }).filter(Boolean)
    };
  }, [visibleLanterns]);

  const affectedZones = useMemo(() => (
    parliaments
      .filter((parliament) => parliament.offline > 0 || parliament.nodes.some((node) => getIncidentSeverity(node) !== 'Normal'))
      .sort((a, b) => (b.offline + b.nodeCount - b.online) - (a.offline + a.nodeCount - a.online))
      .slice(0, 5)
  ), [parliaments]);

  const incidentDevices = useMemo(() => {
    return visibleLanterns
      .map((device, index) => ({ device, index, severity: getIncidentSeverity(device) }))
      .filter((item) => item.severity !== 'Normal')
      .sort((a, b) => (a.severity === 'Critical' ? -1 : 1) - (b.severity === 'Critical' ? -1 : 1))
      .slice(0, 12);
  }, [visibleLanterns]);

  const alertCount = affectedZones.reduce((total, parliament) => total + Math.max(parliament.offline, 0), 0);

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
            color: PARLIAMENT_COLORS[key] || '#3388ff',
            fillOpacity: isSelected ? 0.52 : (isDimmed ? 0.08 : 0.24),
            lineOpacity: isSelected ? 1 : (isDimmed ? 0.55 : 0.95),
            casingOpacity: isSelected ? 1 : (isDimmed ? 0.4 : 0.82),
            weight: isSelected ? 5 : 3,
            label: getParliamentName(f)
          }
        };
      })
    };
  }, [geoJsonData, selectedParliament]);

  const selectParliament = (parliament) => {
    setSelectedParliament(parliament.key);
    
    if (mapRef.current && parliament.bbox) {
      mapRef.current.fitBounds(parliament.bbox, {
        padding: { top: 72, bottom: 92, left: 390, right: 72 },
        duration: 1300,
        pitch: 54,
        bearing: -18,
        essential: true,
      });
    }
  };

  const resetSelection = () => {
    setSelectedParliament(null);
    if (deviceBounds) fitToDeviceBounds(900);
    else mapRef.current?.flyTo({ ...KL_CENTER, duration: 1200 });
  };

  const changeMapType = (type) => {
    setMapType(type);
    if (mapRef.current) {
      if (type === '3d') {
        mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 });
      } else {
        mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 });
      }
    }
  };

  return (
    <div className="relative flex h-full w-full overflow-hidden rounded-none bg-black text-white">
      <div className="absolute inset-0 z-0">
        <Map
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          interactiveLayerIds={['parliament-fill']}
          antialias
          attributionControl
          dragPan={{ linearity: 0.18, maxSpeed: 1100, deceleration: 2600 }}
          scrollZoom={{ smooth: true }}
          doubleClickZoom
          touchZoomRotate
          minZoom={9.5}
          maxZoom={18}
          maxPitch={65}
          style={{ width: '100%', height: '100%' }}
          onLoad={() => {
            mapRef.current?.resize?.();
            mapRef.current?.getMap?.()?.setFog?.({
              color: 'rgb(18, 26, 35)',
              'high-color': 'rgb(70, 90, 120)',
              'horizon-blend': 0.08,
            });
          }}
          onClick={(e) => {
            if (e.features && e.features.length > 0) {
              const clickedFeature = e.features[0];
              const key = normalizeName(getParliamentName(clickedFeature));
              const p = parliaments.find(item => item.key === key);
              if (p) selectParliament(p);
            }
          }}
        >
          <NavigationControl position="bottom-left" />

          {(mapType === '3d' || mapType === 'sat') && (
            <Layer
              id="3d-buildings"
              source="composite"
              source-layer="building"
              filter={['==', 'extrude', 'true']}
              type="fill-extrusion"
              minzoom={13}
              paint={{
                'fill-extrusion-color': '#28313a',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'min_height'],
                'fill-extrusion-opacity': mapType === '3d' ? 0.78 : 0.35
              }}
            />
          )}

          {styledGeoJsonData && (
            <Source id="parliaments" type="geojson" data={styledGeoJsonData}>
              <Layer id="parliament-fill" type="fill" paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'fillOpacity'] }} />
              <Layer id="parliament-casing" type="line" paint={{ 'line-color': '#ffffff', 'line-opacity': ['get', 'casingOpacity'], 'line-width': ['+', ['get', 'weight'], 2] }} />
              <Layer id="parliament-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-opacity': ['get', 'lineOpacity'], 'line-width': ['get', 'weight'] }} />
              <Layer
                id="parliament-labels"
                type="symbol"
                layout={{
                  'text-field': ['get', 'label'],
                  'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 16, 12, 22, 15, 30],
                  'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
                  'text-transform': 'uppercase',
                  'text-letter-spacing': 0.14,
                  'text-allow-overlap': false,
                  'text-ignore-placement': false,
                  'symbol-placement': 'point',
                }}
                paint={{
                  'text-color': '#ffffff',
                  'text-halo-color': 'rgba(0, 0, 0, 0.88)',
                  'text-halo-width': 2.8,
                  'text-halo-blur': 0.4,
                  'text-opacity': selectedParliament ? 1 : 0.96,
                }}
              />
            </Source>
          )}

          {viewMode === 'heatmap' && (
            <Source id="lanterns-heatmap" type="geojson" data={lanternsGeoJson}>
              <Layer
                id="heatmap-layer"
                type="heatmap"
                paint={{
                  'heatmap-weight': ['interpolate', ['linear'], ['get', 'power'], 0, 0, 150, 1],
                  'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 3],
                  'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, 'rgba(255,176,0,0.35)', 0.55, 'rgba(255,89,0,0.65)', 1, 'rgba(255,0,38,0.95)'],
                  'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 18, 15, 44],
                  'heatmap-opacity': 0.85
                }}
              />
            </Source>
          )}

          {viewMode === 'clusters' && (
            <Source id="lanterns-cluster" type="geojson" data={lanternsGeoJson} cluster={true} clusterMaxZoom={14} clusterRadius={50}>
              <Layer id="clusters" type="circle" filter={['has', 'point_count']} paint={{ 'circle-color': ['step', ['get', 'point_count'], '#facc15', 10, '#f97316', 30, '#ef4444'], 'circle-radius': ['step', ['get', 'point_count'], 15, 10, 21, 30, 27], 'circle-stroke-width': 2, 'circle-stroke-color': '#111827' }} />
              <Layer id="cluster-count" type="symbol" filter={['has', 'point_count']} layout={{ 'text-field': '{point_count_abbreviated}', 'text-size': 12, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] }} paint={{ 'text-color': '#ffffff' }} />
              <Layer id="unclustered-point" type="circle" filter={['!', ['has', 'point_count']]} paint={{ 'circle-color': ['case', ['==', ['get', 'heartbeatOnline'], true], '#22c55e', '#ef4444'], 'circle-radius': 6, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' }} />
            </Source>
          )}

          {viewMode === 'dots' && visibleLanterns.map((l, i) => {
            const pos = getLanternPosition(l);
            if (!pos) return null;
            const markerColor = getDeviceMarkerColor(l);
            const severity = getIncidentSeverity(l);

            return (
              <Marker key={l.id || l.lantern_id || l.eui64 || i} longitude={pos[0]} latitude={pos[1]} anchor="center" onClick={e => { e.originalEvent.stopPropagation(); setSelectedNode(l); }}>
                <button className="relative grid h-8 w-8 place-items-center" title={`${l.eui64 || l.node_id} · ${severity}`}>
                  {severity !== 'Normal' && <span className="absolute h-8 w-8 animate-ping rounded-full bg-red-500/35" />}
                  {severity === 'Critical' ? (
                    <span className="relative grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-red-600 text-white shadow-[0_0_18px_rgba(239,68,68,0.75)]">
                      <AlertTriangle className="h-4 w-4" />
                    </span>
                  ) : (
                    <span className="relative h-4 w-4 rounded-full border-2 border-white shadow-[0_0_12px_rgba(15,23,42,0.65)]" style={{ backgroundColor: markerColor }} />
                  )}
                </button>
              </Marker>
            );
          })}
        </Map>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.24)_100%)]" />
      <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-black/18 via-transparent to-black/12" />

      {showZonesPanel ? (
        <div className="absolute bottom-5 left-4 top-4 z-20 flex w-[350px] max-w-[calc(100vw-2rem)] flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search parliament or lantern"
              className="h-11 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm font-medium text-slate-950 shadow-[0_16px_35px_rgba(15,23,42,0.22)] outline-none placeholder:text-slate-500 focus:border-amber-400 focus:ring-4 focus:ring-amber-300/20"
            />
          </div>

          <section className="min-h-0 flex-1 overflow-hidden rounded-md border border-slate-300 bg-slate-50 text-slate-950 shadow-[0_22px_55px_rgba(15,23,42,0.28)]">
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-700">Kuala Lumpur</div>
                <h2 className="text-lg font-black text-slate-950">Parliament Zones</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={resetSelection}
                  className="rounded-md border border-slate-200 bg-slate-100 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 hover:bg-slate-200"
                >
                  Reset
                </button>
                <button
                  onClick={() => setShowZonesPanel(false)}
                  className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  title="Hide parliament zones"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 border-b border-slate-300 bg-slate-100 text-center text-xs">
              <div className="px-2 py-3">
                <div className="text-lg font-black text-slate-950">{parliaments.length}</div>
                <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">Zones</div>
              </div>
              <div className="border-x border-slate-300 px-2 py-3">
                <div className="text-lg font-black text-amber-700">{visibleLanterns.length}</div>
                <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">Nodes</div>
              </div>
              <div className="px-2 py-3">
                <div className="text-lg font-black text-emerald-700">{visibleOnlineCount}</div>
                <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">Online</div>
              </div>
            </div>

            <div className="custom-scrollbar max-h-[calc(100%-118px)] overflow-y-auto p-2">
              {filteredParliaments.map((parliament) => {
                const isActive = selectedParliament === parliament.key;
                const health = parliament.nodeCount > 0 ? Math.round((parliament.online / parliament.nodeCount) * 100) : 0;

                return (
                  <button
                    key={parliament.key}
                    onClick={() => selectParliament(parliament)}
                    className={`mb-2 grid w-full grid-cols-[5px_1fr_auto] items-center gap-3 rounded-md border px-3 py-3 text-left shadow-sm transition ${
                      isActive ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-300/45' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className="h-full rounded-full" style={{ backgroundColor: parliament.color }} />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-black text-slate-950">{parliament.name}</span>
                      <span className="mt-1.5 flex items-center gap-2 text-[11px] font-semibold text-slate-600">
                        <span>{parliament.nodeCount} nodes</span>
                        <span className="h-1 w-1 rounded-full bg-slate-300" />
                        <span>{health}% online</span>
                      </span>
                    </span>
                    <span className="text-right text-[11px] font-bold">
                      <span className="block text-emerald-700">{parliament.online} on</span>
                      <span className="mt-1 block text-rose-600">{parliament.offline} off</span>
                    </span>
                  </button>
                );
              })}

              {filteredParliaments.length === 0 && (
                <div className="px-3 py-8 text-center text-sm text-slate-500">No parliament matched.</div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <button
          onClick={() => setShowZonesPanel(true)}
          className="absolute left-4 top-4 z-30 flex h-11 items-center gap-2 rounded-md border border-white/70 bg-white/90 px-3 text-sm font-bold text-slate-800 shadow-[0_16px_35px_rgba(15,23,42,0.22)] backdrop-blur"
        >
          <ChevronRight className="h-4 w-4" />
          Zones
        </button>
      )}

      {showIncidentsPanel ? (
        <aside className="absolute bottom-5 right-4 top-4 z-20 hidden w-[350px] overflow-hidden rounded-md border border-slate-300 bg-slate-50 text-slate-950 shadow-[0_22px_55px_rgba(15,23,42,0.28)] lg:block">
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-md bg-amber-100 text-amber-700">
                  <Bell className="h-4 w-4 fill-amber-500 text-amber-500" />
                </span>
                <div>
                  <h2 className="text-lg font-black text-slate-950">Live Incidents</h2>
                  <p className="text-[11px] font-semibold text-slate-600">{incidentDevices.length} active from live data</p>
                </div>
              </div>
              <button
                onClick={() => setShowIncidentsPanel(false)}
                className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                title="Hide live incidents"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
              {incidentDevices.length > 0 ? (
                incidentDevices.map(({ device, index, severity }) => (
                  <button key={device.id || device.eui64 || index} onClick={() => setSelectedNode(device)} className="mb-2 w-full rounded-md border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-amber-400 hover:bg-amber-50">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <span className="min-w-0 flex-1 break-words text-[15px] font-black leading-snug text-slate-950">{getIncidentTitle(device)}</span>
                      <span className={`shrink-0 rounded-md px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wide ${severity === 'Critical' ? 'bg-red-600 text-white' : 'bg-amber-400 text-slate-950'}`}>{severity}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-2 rounded bg-slate-100 px-2 py-1">
                        <span className={`h-2 w-2 rounded-full ${severity === 'Critical' ? 'bg-red-500' : 'bg-amber-400'}`} />
                        {getIncidentAge(device)}
                      </span>
                      <span className="truncate rounded bg-slate-100 px-2 py-1 text-right">{getNodeZone(device)}</span>
                    </div>
                  </button>
                ))
              ) : (
                <div className="rounded-md border border-slate-200 bg-white px-4 py-8 text-center text-sm font-medium text-slate-500">
                  No active incidents from live data.
                </div>
              )}
            </div>
          </div>
        </aside>
      ) : (
        <button
          onClick={() => setShowIncidentsPanel(true)}
          className="absolute right-4 top-4 z-30 hidden h-11 items-center gap-2 rounded-md border border-white/70 bg-white/90 px-3 text-sm font-bold text-slate-800 shadow-[0_16px_35px_rgba(15,23,42,0.22)] backdrop-blur lg:flex"
        >
          Incidents
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}

      <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center pointer-events-auto" onMouseEnter={() => setIsLayerMenuOpen(true)} onMouseLeave={() => setIsLayerMenuOpen(false)}>
        <div className={`absolute bottom-full mb-3 grid grid-cols-3 gap-2 rounded border border-white/20 bg-black/80 p-2 shadow-2xl backdrop-blur transition-all duration-200 ${isLayerMenuOpen ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'}`}>
          <button onClick={() => setViewMode('dots')} className={`flex w-36 items-center justify-center gap-2 rounded px-3 py-2 text-xs font-bold ${viewMode === 'dots' ? 'bg-amber-400 text-black' : 'bg-white/10 text-white hover:bg-white/15'}`}><MapPin className="h-4 w-4" /> Nodes</button>
          <button onClick={() => setViewMode('clusters')} className={`flex w-36 items-center justify-center gap-2 rounded px-3 py-2 text-xs font-bold ${viewMode === 'clusters' ? 'bg-amber-400 text-black' : 'bg-white/10 text-white hover:bg-white/15'}`}><Target className="h-4 w-4" /> Clusters</button>
          <button onClick={() => setViewMode('heatmap')} className={`flex w-36 items-center justify-center gap-2 rounded px-3 py-2 text-xs font-bold ${viewMode === 'heatmap' ? 'bg-amber-400 text-black' : 'bg-white/10 text-white hover:bg-white/15'}`}><Flame className="h-4 w-4" /> Heatmap</button>
        </div>
        <button className="flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 bg-black/75 px-5 text-sm font-bold text-white shadow-2xl backdrop-blur">
          <Layers className="h-4 w-4 text-amber-300" />
          Map Layers
          <ChevronUp className={`h-4 w-4 text-slate-400 transition-transform ${isLayerMenuOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <div className="absolute bottom-0 left-0 right-0 z-10 hidden h-5 items-center justify-center bg-[#07111f]/80 text-[10px] text-slate-300 lg:flex">Copyright 2026</div>

      <div className="absolute right-4 top-4 z-30 flex gap-2 lg:hidden">
        <button onClick={resetSelection} className="grid h-10 w-10 place-items-center rounded border border-white/20 bg-black/70 text-white backdrop-blur" title="Reset view"><RotateCcw className="h-4 w-4" /></button>
        <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="grid h-10 w-10 place-items-center rounded border border-white/20 bg-black/70 text-white backdrop-blur" title="Map settings"><Settings className="h-4 w-4" /></button>
      </div>

      <div className={`absolute z-30 hidden gap-2 lg:flex ${showIncidentsPanel ? 'right-[362px] top-4' : 'right-4 top-[66px]'}`}>
        <button onClick={resetSelection} className="grid h-10 w-10 place-items-center rounded-md border border-white/70 bg-white/90 text-slate-700 shadow-lg backdrop-blur hover:bg-white" title="Reset view"><RotateCcw className="h-4 w-4" /></button>
        <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="grid h-10 w-10 place-items-center rounded-md border border-white/70 bg-white/90 text-slate-700 shadow-lg backdrop-blur hover:bg-white" title="Map settings"><Settings className="h-4 w-4" /></button>
      </div>

      <div className={`absolute right-4 top-[62px] z-30 w-[260px] rounded-md border border-white/70 bg-white/92 p-3 text-xs text-slate-900 shadow-2xl backdrop-blur transition ${showIncidentsPanel ? 'lg:right-[362px] lg:top-[62px]' : 'lg:right-4 lg:top-[114px]'} ${isSettingsOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <div className="mb-3 flex items-center justify-between">
          <span className="font-black uppercase tracking-widest text-slate-950">Map Settings</span>
          <button onClick={() => setIsSettingsOpen(false)} className="text-slate-500 hover:text-slate-950">Close</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => changeMapType('2d')} className={`rounded-md px-2 py-2 font-bold ${mapType === '2d' ? 'bg-amber-400 text-black' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}><MapIcon className="mx-auto mb-1 h-4 w-4" />2D</button>
          <button onClick={() => changeMapType('sat')} className={`rounded-md px-2 py-2 font-bold ${mapType === 'sat' ? 'bg-amber-400 text-black' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}><Globe className="mx-auto mb-1 h-4 w-4" />Sat</button>
          <button onClick={() => changeMapType('3d')} className={`rounded-md px-2 py-2 font-bold ${mapType === '3d' ? 'bg-amber-400 text-black' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}><Box className="mx-auto mb-1 h-4 w-4" />3D</button>
        </div>
        <button onClick={() => setIsDarkMode(!isDarkMode)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-slate-100 px-3 py-2 font-bold text-slate-800 hover:bg-slate-200">
          {isDarkMode ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
          {isDarkMode ? 'Dark Map' : 'Light Map'}
        </button>
        <button onClick={fitToDeviceBounds} className="mt-3 w-full rounded-md bg-slate-950 px-3 py-2 font-bold text-white hover:bg-slate-800">Fit All Lanterns</button>
      </div>

      <div className={`absolute bottom-7 z-20 hidden grid-cols-4 gap-2 lg:grid ${showIncidentsPanel ? 'right-[362px]' : 'right-4'}`}>
        <div className="rounded-md border border-white/70 bg-white/90 px-3 py-2 text-slate-900 shadow-lg backdrop-blur">
          <div className="text-[10px] uppercase text-slate-400">Zones</div>
          <div className="text-lg font-black">{parliaments.length}</div>
        </div>
        <div className="rounded-md border border-white/70 bg-white/90 px-3 py-2 text-slate-900 shadow-lg backdrop-blur">
          <div className="text-[10px] uppercase text-slate-400">Nodes</div>
          <div className="text-lg font-black text-amber-600">{visibleLanterns.length}</div>
        </div>
        <div className="rounded-md border border-white/70 bg-white/90 px-3 py-2 text-slate-900 shadow-lg backdrop-blur">
          <div className="text-[10px] uppercase text-slate-400">Online</div>
          <div className="text-lg font-black text-emerald-600">{visibleOnlineCount}</div>
        </div>
        <div className="rounded-md border border-white/70 bg-white/90 px-3 py-2 text-slate-900 shadow-lg backdrop-blur">
          <div className="text-[10px] uppercase text-slate-400">Alerts</div>
          <div className="text-lg font-black text-red-500">{alertCount}</div>
        </div>
      </div>

      {dataError && (
        <div className="absolute left-4 top-[360px] z-30 max-w-[300px] border border-amber-400/40 bg-amber-950/80 p-3 text-xs text-amber-100 shadow-xl backdrop-blur">
          Node API failed: {dataError}
        </div>
      )}

      {selectedNode && <NodeDetails node={selectedNode} onClose={() => setSelectedNode(null)} />}
    </div>
  );
}
