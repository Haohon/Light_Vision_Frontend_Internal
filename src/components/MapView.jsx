// src/components/MapView.jsx
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Map, { Source, Layer, NavigationControl, Popup } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  AlertTriangle,
  Bell, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Flame, Layers,
  MapPin, RotateCcw, Search, Target,
  Settings, Sun, Moon, Map as MapIcon, Globe, Box, Info, Clock3, X
} from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats, getNodeLocations, listDevices } from '../api/devices';
import { getPopupSummary } from '../api/timeProfiles';
import { calculateLanternState, formatHeartbeatAge, getHeartbeatTimeMs } from '../utils/lanternStatus';
import { useUiStore } from '../store';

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

const pointToPolygon = (pos, size = 0.000004) => [
  [ [pos[0] - size, pos[1] - size], [pos[0] + size, pos[1] - size], [pos[0] + size, pos[1] + size], [pos[0] - size, pos[1] + size], [pos[0] - size, pos[1] - size] ]
];

const getNodeKey = (node) => node?.node_id || node?.eui64 || node?.id || node?.lantern_id;

const getDevicePower = (device) => {
  const power = Number(device?.pwr ?? device?.power ?? device?.power_consumption ?? device?.active_power ?? device?.powerW ?? device?.power_w);
  return Number.isFinite(power) ? power : 0;
};

const indexLatestHeartbeatByNodeKey = (rows) => rows.reduce((acc, row) => {
  const keys = [row.node_id, row.eui64, row.id, row.lantern_id].filter(Boolean).map(String);
  const rowTime = getHeartbeatTimeMs(row);
  keys.forEach((key) => {
    const existing = acc.get(key);
    const existingTime = getHeartbeatTimeMs(existing);
    if (!existing || !Number.isFinite(existingTime) || rowTime >= existingTime) {
      acc.set(key, row);
    }
  });
  return acc;
}, new globalThis.Map());

const mergeHeartbeatData = (devices, heartbeatPayload) => {
  const heartbeats = asArray(heartbeatPayload);
  const heartbeatByKey = indexLatestHeartbeatByNodeKey(heartbeats);
  return devices.map((device) => {
    const heartbeat = heartbeatByKey.get(String(getNodeKey(device))) || heartbeatByKey.get(String(device.eui64));
    return { ...device, ...(heartbeat || {}), node_id: device.node_id || heartbeat?.node_id || device.eui64, eui64: device.eui64 || heartbeat?.eui64 || device.node_id, lat: device.lat ?? heartbeat?.lat, lon: device.lon ?? heartbeat?.lon, latestHeartbeat: heartbeat || null};
  });
};

const getNodeZone = (device) => device?.parliament || device?.parlimen || device?.region || device?.zone || device?.group_id || 'Unassigned';
const getIncidentTitle = (device) => (device?.road_name || device?.road || device?.street || device?.street_name || device?.location_name || device?.site_name || device?.name || device?.device_name || device?.lantern_name || device?.node_id || device?.eui64 || device?.lantern_id || 'Unnamed node');
const getLanternDisplayId = (device) => device?.lantern_id || device?.lanternId || device?.node_id || device?.eui64 || device?.id || 'Unknown lantern';
const getGroupName = (device) => device?.road_name || device?.road || device?.street || device?.street_name || device?.group_name || device?.jalan_name || device?.location_name || device?.site_name || device?.group_id || 'Unassigned group';
const getNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const formatMetric = (value, digits = 2) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '-';
};

const getIncidentAge = (device) => {
  return formatHeartbeatAge(device?.latestHeartbeat);
};

const getLanternStateInfo = (device) => calculateLanternState(device?.latestHeartbeat || null);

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

const isLanternInsideFeature = (lantern, feature) => {
  const targetParliament = normalizeName(getParliamentName(feature));
  const rawDbLabel = lantern.parliament || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;
  if (dbLabel === targetParliament) return true;
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) return false;
  const position = getLanternPosition(lantern); 
  if (!position || !feature?.geometry) return false;
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(position, coordinates);
  if (type === 'MultiPolygon') return coordinates.some((polygon) => pointInPolygon(position, polygon));
  return false;
};

const loadNodeRows = async () => {
  const errors = [];
  const attempts = [['devices', listDevices], ['nodes_locations', getNodeLocations]];
  for (const [name, request] of attempts) {
    try {
      const rows = asArray(await request());
      if (rows.length) return rows;
    } catch (error) { errors.push(`${name}: ${error.message}`); }
  }
  throw new Error(errors.join(' | ') || 'No node rows returned from devices API');
};

// -------------------------------------------------------------
// MAIN COMPONENT
// -------------------------------------------------------------
export default function MapView() {
  const mapRef = useRef();
  const sidebarRef = useRef(null);
  
  const { theme, toggleTheme } = useUiStore();
  const isDarkMode = theme === 'dark';

  const [lanterns, setLanterns] = useState([]);
  const [geoJsonData, setGeoJsonData] = useState(null);
  const [roadsGeoJson, setRoadsGeoJson] = useState(null); 
  
  const [searchQuery, setSearchQuery] = useState('');
  
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [hoveredGroupListParliament, setHoveredGroupListParliament] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedAffectedRoad, setSelectedAffectedRoad] = useState(null);
  
  const [groupListStyle, setGroupListStyle] = useState({ top: '68px', maxHeight: '56vh' }); 
  const parliamentListRef = useRef(null);
  const [dataError, setDataError] = useState(null);
  
  const [viewMode, setViewMode] = useState('dots'); 
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [cursor, setCursor] = useState('auto');
  
  const [showZonesPanel, setShowZonesPanel] = useState(true);
  const [showIncidentsPanel, setShowIncidentsPanel] = useState(true);
  
  const [selectedNode, setSelectedNode] = useState(null);
  const [selectedNodeProfile, setSelectedNodeProfile] = useState(null);
  const [selectedNodeProfileError, setSelectedNodeProfileError] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null); 
  const [openDataSections, setOpenDataSections] = useState({
    summary: true,
    alerts: true,
    affected: true,
    lanterns: true,
  });
  const [mapType, setMapType] = useState('3d'); 

  const currentMapStyle = mapType === 'sat' 
    ? MAP_STYLES.satellite 
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);

  const loadLiveLanternData = useCallback(async () => {
    const [lanternData, heartbeatData] = await Promise.allSettled([
      loadNodeRows(),
      getLatestHeartbeats()
    ]);

    if (lanternData.status === 'fulfilled') {
      const rows = asArray(lanternData.value);
      setLanterns(withDisplayPositions(mergeHeartbeatData(rows, heartbeatData.status === 'fulfilled' ? heartbeatData.value : [])));
      setDataError(heartbeatData.status === 'rejected' ? heartbeatData.reason?.message || 'Unable to load heartbeats' : null);
    } else {
      setDataError(lanternData.reason?.message || 'Unable to load nodes from /api/devices');
    }
  }, []);

  useEffect(() => {
    const loadData = async () => {
      setDataError(null);
      const safeFetchJson = async (url) => {
        try {
          const response = await fetch(url);
          if (!response.ok) return null;
          const text = await response.text();
          return JSON.parse(text); 
        } catch (e) { return null; }
      };

      try {
        const baseUrl = import.meta.env.BASE_URL || '/';
        const geoUrl1 = `${baseUrl.replace(/\/$/, '')}/data/kuala-lumpur-parlimen.geojson`;
        const geoUrl2 = `${baseUrl.replace(/\/$/, '')}/data/Kuala_Lumpur_parlimen.geojson`;
        const roadUrl = `${baseUrl.replace(/\/$/, '')}/data/kl-roads.geojson`;

        const [geo1, geo2, roadData] = await Promise.allSettled([
          safeFetchJson(geoUrl1), safeFetchJson(geoUrl2), safeFetchJson(roadUrl),
        ]);

        if (geo1.status === 'fulfilled' && geo1.value) setGeoJsonData(geo1.value);
        else if (geo2.status === 'fulfilled' && geo2.value) setGeoJsonData(geo2.value);
        if (roadData.status === 'fulfilled' && roadData.value) setRoadsGeoJson(roadData.value);

        await loadLiveLanternData();
      } catch (error) {
        console.error("Data Fetch Error:", error);
        setDataError(error.message);
      }
    };

    loadData();
    const interval = setInterval(loadLiveLanternData, 1000);
    return () => clearInterval(interval);
  }, [loadLiveLanternData]);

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
    if (!geoJsonData?.features) return [];
    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      const bbox = calculateBBox(feature);
      const nodes = lanterns.filter((l) => isLanternInsideFeature(l, feature));
      
      const online = nodes.filter(n => ['ON', 'DIM'].includes(getLanternStateInfo(n).state)).length;
      const offline = nodes.length - online;
      
      return { key, name, color: PARLIAMENT_COLORS[key] || '#3388ff', feature, bbox, nodes, nodeCount: nodes.length, online, offline };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);
  
  const groupListParliamentData = useMemo(() => parliaments.find((p) => p.key === hoveredGroupListParliament) || null, [parliaments, hoveredGroupListParliament]);

  const filteredParliaments = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return parliaments;
    return parliaments.filter((p) => p.name.toLowerCase().includes(query));
  }, [parliaments, searchQuery]);

  const visibleLanterns = selectedParliamentData?.nodes || lanterns;

  const hoverGroupListGroups = useMemo(() => {
    if (!groupListParliamentData) return [];
    const groups = new globalThis.Map();
    groupListParliamentData.nodes.forEach((device) => {
      const name = getGroupName(device);
      const current = groups.get(name) || { name, devices: [], on: 0, off: 0, fault: 0 };
      const state = getLanternStateInfo(device).state;
      current.devices.push(device);
      if (['ON', 'DIM'].includes(state)) current.on += 1;
      else if (state === 'FAULT') current.fault += 1;
      else current.off += 1;
      groups.set(name, current);
    });
    return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [groupListParliamentData]);

  const stats = useMemo(() => {
    const total = visibleLanterns.length;
    const on = visibleLanterns.filter(l => ['ON', 'DIM'].includes(getLanternStateInfo(l).state)).length;
    const off = visibleLanterns.filter(l => getLanternStateInfo(l).state === 'OFF').length;
    const fault = visibleLanterns.filter(l => getLanternStateInfo(l).state === 'FAULT').length;
    const unknown = visibleLanterns.filter(l => getLanternStateInfo(l).state === 'UNKNOWN').length;
    return { total, on, off, fault, unknown };
  }, [visibleLanterns]);
  
  const deviceBounds = useMemo(() => getDeviceBounds(lanterns), [lanterns]);

  const fitToDeviceBounds = useCallback((duration = 900) => {
    if (!mapRef.current || !deviceBounds) return;
    mapRef.current.fitBounds(deviceBounds, { padding: { top: 100, bottom: 100, left: 380, right: 380 }, duration, maxZoom: 17, pitch: 54, bearing: -18, essential: true });
  }, [deviceBounds]);

  const focusDevices = useCallback((devices, duration = 900) => {
    const bounds = getDeviceBounds(devices);
    if (!mapRef.current || !bounds) return;
    mapRef.current.fitBounds(bounds, { padding: { top: 120, bottom: 150, left: 620, right: 380 }, duration, maxZoom: 18, pitch: 54, bearing: -18, essential: true });
  }, []);

  const lanternsGeoJson = useMemo(() => ({
    type: 'FeatureCollection',
    features: visibleLanterns.map((l, i) => {
      const pos = getLanternPosition(l);
      if (!pos) return null;
      const state = getLanternStateInfo(l).state;
      return { 
        type: 'Feature', 
        geometry: { type: 'Point', coordinates: pos }, 
        properties: { 
          array_index: i, 
          power: getDevicePower(l),
          state: state,
          label: l.eui64 ? l.eui64.substring(0,6) : (l.node_id || 'NODE'),
          selected: selectedGroup && getGroupName(l) === selectedGroup,
          affectedSelected: selectedAffectedRoad && getGroupName(l) === selectedAffectedRoad && ['OFF', 'FAULT', 'UNKNOWN'].includes(state),
        } 
      };
    }).filter(Boolean)
  }), [visibleLanterns, selectedGroup, selectedAffectedRoad]);

  const lanternPolygonsGeoJson = useMemo(() => ({
    type: 'FeatureCollection',
    features: visibleLanterns.map((l, i) => {
      const pos = getLanternPosition(l);
      if (!pos) return null;
      return { 
        type: 'Feature', 
        geometry: { type: 'Polygon', coordinates: pointToPolygon(pos) }, 
        properties: { 
          array_index: i,
          state: getLanternStateInfo(l).state,
          height: 15, 
        } 
      };
    }).filter(Boolean)
  }), [visibleLanterns]);

  const roadImpacts = useMemo(() => {
    const roads = new globalThis.Map();
    visibleLanterns.forEach((device) => {
      const name = getGroupName(device);
      const current = roads.get(name) || { name, affected: 0, total: 0 };
      const state = getLanternStateInfo(device).state;
      current.total += 1;
      if (['OFF', 'FAULT', 'UNKNOWN'].includes(state)) current.affected += 1;
      roads.set(name, current);
    });
    return Array.from(roads.values())
      .filter((road) => road.affected > 0)
      .sort((a, b) => b.affected - a.affected)
      .slice(0, 5);
  }, [visibleLanterns]);

  const criticalAlerts = useMemo(() => {
    return visibleLanterns
      .filter((device) => ['FAULT', 'OFF', 'UNKNOWN'].includes(getLanternStateInfo(device).state))
      .map((device) => ({ device, stateInfo: getLanternStateInfo(device) }))
      .slice(0, 5);
  }, [visibleLanterns]);

  const lanternListRows = useMemo(() => {
    const listToDisplay = selectedGroup 
      ? visibleLanterns.filter((device) => getGroupName(device) === selectedGroup)
      : visibleLanterns;

    return [...listToDisplay]
      .sort((a, b) => String(getLanternDisplayId(a)).localeCompare(String(getLanternDisplayId(b))));
  }, [visibleLanterns, selectedGroup]);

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
        const profile = await getPopupSummary({ node_id: selectedNode.node_id || selectedNode.eui64 || selectedNode.id });
        if (!cancelled) setSelectedNodeProfile(profile);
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
            color: PARLIAMENT_COLORS[key] || '#3388ff',
            fillOpacity: 0, 
            lineOpacity: isSelected ? 1 : (isDimmed ? 0.15 : 0.8),
            casingOpacity: isSelected ? 1 : (isDimmed ? 0.15 : 0.8), 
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
      setSelectedParliament(null);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      if (deviceBounds) fitToDeviceBounds(900);
      else mapRef.current?.flyTo({ ...KL_CENTER, duration: 1200 });
    } else {
      setSelectedParliament(parliament.key);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      if (mapRef.current && parliament.bbox) {
        mapRef.current.fitBounds(parliament.bbox, { padding: { top: 100, bottom: 100, left: 620, right: 380 }, duration: 1300, pitch: 54, bearing: -18, essential: true });
      }
    }
  };

  const handleParliamentHover = (parliament, event) => {
    setHoveredGroupListParliament(parliament.key);
    
    if (event && sidebarRef.current) {
      const sidebarRect = sidebarRef.current.getBoundingClientRect();
      const itemRect = event.currentTarget.getBoundingClientRect();
      
      const topPos = itemRect.top - sidebarRect.top;
      const distanceToBottom = window.innerHeight - itemRect.top - 24;

      setGroupListStyle({
        top: `${topPos}px`,
        maxHeight: `${distanceToBottom}px`
      });
    }
  };

  const resetSelection = () => {
    setSelectedParliament(null);
    setSelectedGroup(null);
    setSelectedAffectedRoad(null);
    if (deviceBounds) fitToDeviceBounds(900);
    else mapRef.current?.flyTo({ ...KL_CENTER, duration: 1200 });
  };

  const changeMapType = (type) => {
    setMapType(type);
    if (mapRef.current) {
      if (type === '3d') { mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 }); } 
      else { mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 }); }
    }
  };

  const interactiveLayerIds = useMemo(() => {
    const layers = ['parliament-fill'];
    if (viewMode === 'clusters') {
      layers.push('clusters', 'unclustered-point');
    } else if (viewMode === 'dots') {
      layers.push('lantern-lamp-spark', 'lantern-top-glow', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp');
    }
    return layers;
  }, [viewMode]);

  const onMouseMove = useCallback((e) => {
    if (!e.features || e.features.length === 0) {
      setCursor('auto');
      return;
    }

    const lanternFeature = e.features.find(f => 
      ['unclustered-point', 'lantern-lamp-spark', 'lantern-top-glow', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp'].includes(f.layer.id)
    );

    if (lanternFeature) {
      setCursor('pointer');
    } else if (e.features.some(f => f.layer.id === 'clusters' || f.layer.id === 'parliament-fill')) {
      setCursor('pointer');
    } else {
      setCursor('auto');
    }
  }, []);

  return (
    <div className="relative flex h-full w-full overflow-hidden rounded-none bg-slate-100 dark:bg-[#000000] text-slate-900 dark:text-white transition-colors duration-300">
      
      <div className="absolute inset-0 z-0 bg-[#000000]">
        <Map
          key={currentMapStyle}
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          
          interactiveLayerIds={interactiveLayerIds}
          
          minZoom={9.5}
          maxZoom={22}
          
          cursor={cursor}
          onMouseMove={onMouseMove}
          onMouseLeave={() => { 
            setCursor('auto'); 
          }}
          antialias
          attributionControl
          dragPan={{ linearity: 0.18, maxSpeed: 1100, deceleration: 2600 }}
          scrollZoom={{ smooth: true }}
          doubleClickZoom
          touchZoomRotate
          maxPitch={65}
          style={{ width: '100%', height: '100%' }}
          
          // ==============================================================
          // STRICT LA-STYLE MAP OVERRIDES
          // ==============================================================
          onLoad={(e) => {
            const map = e.target;
            mapRef.current?.resize?.();
            
            map.setFog({
              color: isDarkMode ? '#000000' : 'rgb(240, 245, 250)',
              'high-color': isDarkMode ? '#000000' : 'rgb(180, 200, 230)',
              'horizon-blend': 0.08,
            });

            if (isDarkMode) {
              try {
                // 1. Force the base terrain and backgrounds to very dark grey (almost pitch black)
                const darkLayers = ['background', 'water', 'landuse', 'national-park'];
                darkLayers.forEach(l => {
                  if (map.getLayer(l)) {
                     map.setPaintProperty(l, l==='background' ? 'background-color' : 'fill-color', '#080808');
                  }
                });

                const style = map.getStyle();
                if (style && style.layers) {
                  style.layers.forEach((layer) => {
                    
                    // 2. Synchronize 2D and native 3D buildings to pure black
                    if (layer.id.includes('building')) {
                      if (layer.type === 'fill') {
                        map.setPaintProperty(layer.id, 'fill-color', '#000000');
                        map.setPaintProperty(layer.id, 'fill-opacity', 1);
                      } else if (layer.type === 'fill-extrusion') {
                        map.setPaintProperty(layer.id, 'fill-extrusion-color', '#000000');
                        map.setPaintProperty(layer.id, 'fill-extrusion-opacity', 1);
                      }
                    }

                    // 3. Make ALL roads stark, thin, semi-transparent whiter lines
                    if (layer.type === 'line' && layer.id.includes('road')) {
                      map.setPaintProperty(layer.id, 'line-color', '#ffffff');
                      map.setPaintProperty(layer.id, 'line-width', 1.2);
                      map.setPaintProperty(layer.id, 'line-opacity', 0.15);
                    }

                    // 4. Restore labels (streets, neighborhoods) but hide icons (POIs)
                    if (layer.type === 'symbol') {
                      if (layer.id.includes('label') || layer.id.includes('place')) {
                        map.setLayoutProperty(layer.id, 'visibility', 'visible');
                        try {
                          if(map.getPaintProperty(layer.id, 'text-color')) {
                              map.setPaintProperty(layer.id, 'text-color', '#ffffff');
                              map.setPaintProperty(layer.id, 'text-halo-color', '#000000');
                              map.setPaintProperty(layer.id, 'text-halo-width', 2);
                          }
                        } catch(err) {}
                      } else if (layer.id.includes('poi')) {
                        map.setLayoutProperty(layer.id, 'visibility', 'none');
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
            if (!e.features || e.features.length === 0) return;
            
            const lanternFeature = e.features.find(f => 
              ['unclustered-point', 'lantern-lamp-spark', 'lantern-top-glow', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp'].includes(f.layer.id)
            );

            if (lanternFeature) {
              const nodeIndex = lanternFeature.properties.array_index;
              const node = visibleLanterns[nodeIndex];
              if (node) setSelectedNode(node);
              return;
            }

            const clusterFeature = e.features.find(f => f.layer.id === 'clusters');
            if (clusterFeature) {
              const clusterId = clusterFeature.properties.cluster_id;
              const mapboxSource = mapRef.current.getSource('lanterns-cluster');
              mapboxSource.getClusterExpansionZoom(clusterId, (err, zoom) => {
                if (err) return;
                mapRef.current.easeTo({ center: clusterFeature.geometry.coordinates, zoom: zoom + 0.5, duration: 800, padding: { top: 72, bottom: 92, left: 72, right: 390 } });
              });
              return; 
            }

            const parliamentFeature = e.features.find(f => f.layer.id === 'parliament-fill');
            if (parliamentFeature) {
              const key = normalizeName(getParliamentName(parliamentFeature));
              const p = parliaments.find(item => item.key === key);
              if (p) selectParliament(p);
            }
          }}
        >
          <NavigationControl position="bottom-left" />

          {(() => {
            const pos = hoveredNode ? getLanternPosition(hoveredNode) : null;
            if (!hoveredNode || !pos) return null;
            return (
              <Popup
                longitude={pos[0]}
                latitude={pos[1]}
                closeButton={false}
                closeOnClick={false}
                anchor="bottom"
                offset={24}
                className="z-[100]"
              >
                <div 
                  className="flex min-w-[220px] flex-col rounded-xl bg-white/95 p-4 shadow-2xl backdrop-blur dark:border dark:border-slate-700 dark:bg-slate-900/95"
                >
                  <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Lantern Insight</h3>
                    <span className={`h-2.5 w-2.5 rounded-full ${getLanternStateInfo(hoveredNode).state === 'ON' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]' : getLanternStateInfo(hoveredNode).state === 'FAULT' ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]' : 'bg-slate-400 shadow-[0_0_8px_rgba(148,163,184,0.65)]'}`} />
                  </div>
                  <div className="mb-1 text-base font-black text-slate-900 dark:text-white truncate">
                    {getLanternDisplayId(hoveredNode)}
                  </div>
                  <div className="mb-4 text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                    Group: {getGroupName(hoveredNode)}
                  </div>
                  
                  <div className="mb-4 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Power Draw</div>
                      <div className="mt-1 text-sm font-black text-amber-500">{getDevicePower(hoveredNode)}W</div>
                    </div>
                    <div className="rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Status</div>
                      <div className={`mt-1 text-sm font-black ${getLanternStateInfo(hoveredNode).state === 'ON' ? 'text-emerald-500' : getLanternStateInfo(hoveredNode).state === 'FAULT' ? 'text-rose-500' : 'text-slate-400'}`}>
                        {getLanternStateInfo(hoveredNode).displayLabel}
                      </div>
                    </div>
                  </div>

                  <div className="mb-4 flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 border border-slate-200 dark:bg-slate-800 dark:border-slate-700">
                    <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <Clock3 className="h-3 w-3" /> Last Seen
                    </span>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {getIncidentAge(hoveredNode)}
                    </span>
                  </div>

                  <button 
                    onClick={(e) => { 
                      e.stopPropagation(); 
                      setSelectedNode(hoveredNode); 
                      setHoveredNode(null); 
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-xs font-black uppercase tracking-wider text-slate-900 transition-colors hover:bg-amber-400 shadow-md shadow-amber-500/20 active:scale-[0.97]"
                  >
                    <Info className="h-4 w-4" />
                    View Details
                  </button>
                </div>
              </Popup>
            );
          })()}

          {isDarkMode && (
            <>
              <Layer
                id="3d-buildings-base-white"
                source="composite"
                source-layer="building"
                filter={['==', 'extrude', 'true']}
                type="line"
                minzoom={13}
                paint={{
                  'line-color': '#ffffff', 
                  'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0, 16, 1, 19, 2],
                  'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.0, 16, 0.3, 19, 1.0]
                }}
              />
            </>
          )}

          {(mapType === '3d' || mapType === 'sat') && (
            <Layer
              id="3d-buildings"
              source="composite"
              source-layer="building"
              filter={['==', 'extrude', 'true']}
              type="fill-extrusion"
              minzoom={13}
              paint={{
                'fill-extrusion-color': isDarkMode ? '#000000' : '#e2e8f0',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'min_height'],
                'fill-extrusion-opacity': 1 
              }}
            />
          )}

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

          {styledGeoJsonData && (
            <Source id="parliaments" type="geojson" data={styledGeoJsonData}>
              <Layer id="parliament-fill" type="fill" paint={{ 'fill-opacity': 0 }} />
              <Layer id="parliament-casing" type="line" paint={{ 'line-color': ['get', 'color'], 'line-opacity': ['get', 'casingOpacity'], 'line-width': ['+', ['get', 'weight'], 2] }} />
              <Layer id="parliament-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-opacity': ['get', 'lineOpacity'], 'line-width': ['get', 'weight'] }} />
            </Source>
          )}

          {parliamentLabelsGeoJson && (
            <Source id="parliament-labels-source" type="geojson" data={parliamentLabelsGeoJson}>
              <Layer
                id="parliament-labels"
                type="symbol"
                layout={{
                  'text-field': ['get', 'label'],
                  'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 12, 12, 16, 15, 26],
                  'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
                  'text-transform': 'uppercase',
                  'text-letter-spacing': 0.1,
                  'text-allow-overlap': true, 
                  'text-ignore-placement': true, 
                }}
                paint={{
                  'text-color': isDarkMode ? '#ffffff' : '#0f172a',
                  'text-halo-color': isDarkMode ? 'rgba(0, 0, 0, 0.88)' : 'rgba(255, 255, 255, 0.9)',
                  'text-halo-width': 2.8,
                  'text-opacity': ['get', 'opacity'], 
                }}
              />
            </Source>
          )}

          {viewMode === 'clusters' && (
            <Source id="lanterns-cluster" type="geojson" data={lanternsGeoJson} cluster={true} clusterMaxZoom={15} clusterRadius={50}>
              <Layer 
                id="clusters" 
                type="circle" 
                filter={['has', 'point_count']} 
                paint={{ 
                  'circle-color': [
                    'step', ['get', 'point_count'], 
                    '#0ea5e9', 50,   
                    '#6366f1', 200,   
                    '#8b5cf6', 1000,  
                    '#ec4899'         
                  ], 
                  'circle-radius': [
                    'step', ['get', 'point_count'], 
                    18, 50,     
                    22, 200,    
                    26, 1000,   
                    32          
                  ], 
                  'circle-stroke-width': 3, 
                  'circle-stroke-color': isDarkMode ? '#000000' : '#ffffff' 
                }} 
              />
              <Layer 
                id="cluster-count" 
                type="symbol" 
                filter={['has', 'point_count']} 
                layout={{ 
                  'text-field': '{point_count_abbreviated}', 
                  'text-size': 13, 
                  'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] 
                }} 
                paint={{ 'text-color': '#ffffff' }} 
              />
              <Layer 
                id="unclustered-point" 
                type="circle" 
                filter={['!', ['has', 'point_count']]} 
                paint={{ 
                  'circle-color': [
                    'match', ['get', 'state'], 
                    'ON', '#fde047', 
                    'DIM', '#fcd34d', 
                    'FAULT', '#ef4444', 
                    'OFF', '#ef4444', 
                    'UNKNOWN', '#e2e8f0', 
                    '#fff'
                  ], 
                  'circle-radius': [
                    'interpolate', ['linear'], ['zoom'],
                    10, 7,
                    15, 9,
                    20, 12
                  ],
                  'circle-stroke-width': [
                    'interpolate', ['linear'], ['zoom'],
                    10, 2,
                    16, 3,
                    20, 4
                  ],
                  'circle-stroke-color': [
                    'match', ['get', 'state'],
                    'ON', '#10B981',
                    'DIM', '#10B981',
                    'OFF', '#F43F5E',
                    'FAULT', '#F59E0B',
                    '#6B7280'
                  ]
                }} 
              />
            </Source>
          )}

          {viewMode === 'dots' && (
            <Source id="lantern-dots-source" type="geojson" data={lanternsGeoJson}>
              <Layer
                id="lantern-glow-outer"
                type="circle"
                paint={{
                  'circle-color': [
                    'match', ['get', 'state'],
                    'ON', '#fde047',  
                    'DIM', '#fcd34d',
                    'FAULT', '#ef4444',
                    'OFF', '#94a3b8',
                    'UNKNOWN', '#94a3b8',
                    'transparent'
                  ],
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2, 13, 10, 15, 25, 18, 80],
                  'circle-blur': 1.5,
                  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.15, 14, 0.2, 18, 0.1],
                  'circle-pitch-alignment': 'map'
                }}
              />
              
              <Layer
                id="lantern-glow-inner"
                type="circle"
                paint={{
                  'circle-color': [
                    'match', ['get', 'state'],
                    'ON', '#fef08a', 
                    'DIM', '#facc15',
                    'FAULT', '#f87171',
                    'OFF', '#cbd5e1', 
                    'UNKNOWN', '#cbd5e1',
                    'transparent'
                  ],
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 4, 15, 12, 18, 30],
                  'circle-blur': 0.8,
                  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 14, 0.4, 18, 0.3],
                  'circle-pitch-alignment': 'map'
                }}
              />
              
              <Layer
                id="lantern-lamp-spark"
                type="circle"
                paint={{
                  'circle-color': [
                    'match', ['get', 'state'],
                    'ON', '#ffffff', 
                    'DIM', '#fef3c7',
                    'FAULT', '#fee2e2',
                    'OFF', 'transparent', 
                    'UNKNOWN', 'transparent', 
                    'transparent'
                  ],
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2, 18, 3.5],
                  'circle-opacity': 1,
                  'circle-pitch-alignment': 'viewport' 
                }}
              />

              <Layer
                id="lantern-selection-highlight"
                type="circle"
                filter={['==', 'selected', true]}
                paint={{
                  'circle-color': '#10b981',
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 18, 18, 36],
                  'circle-blur': 0.9,
                  'circle-opacity': 0.4,
                  'circle-stroke-color': '#d1fae5',
                  'circle-stroke-width': 2,
                  'circle-stroke-opacity': 0.85,
                  'circle-pitch-alignment': 'map'
                }}
              />

              <Layer
                id="affected-selection-highlight"
                type="circle"
                filter={['==', 'affectedSelected', true]}
                paint={{
                  'circle-color': '#ef4444', 
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 18, 18, 36],
                  'circle-blur': 0.9,
                  'circle-opacity': 0.5,
                  'circle-stroke-color': '#fecdd3',
                  'circle-stroke-width': 2,
                  'circle-stroke-opacity': 0.85,
                  'circle-pitch-alignment': 'map'
                }}
              />
            </Source>
          )}

          {viewMode === 'dots' && (
            <Source id="lantern-pillars-source" type="geojson" data={lanternPolygonsGeoJson}>
              <Layer
                id="lantern-3d-pole"
                type="fill-extrusion"
                paint={{
                  'fill-extrusion-color': isDarkMode ? '#475569' : '#64748b', 
                  'fill-extrusion-height': ['-', ['get', 'height'], 2.5], 
                  'fill-extrusion-base': 0,
                  'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.55, 14, 0.86, 18, 0.98]
                }}
              />
              <Layer
                id="lantern-3d-lamp"
                type="fill-extrusion"
                paint={{
                  'fill-extrusion-color': [
                    'match', ['get', 'state'],
                    'ON', '#fef08a', 
                    'DIM', '#fde047', 
                    'FAULT', '#ef4444',
                    'OFF', '#1e293b',
                    'UNKNOWN', '#334155',
                    '#334155'
                  ],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['-', ['get', 'height'], 2.5], 
                  'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.65, 14, 0.95, 18, 1]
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
                  'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 3],
                  'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, 'rgba(255,176,0,0.35)', 0.55, 'rgba(255,89,0,0.65)', 1, 'rgba(255,0,38,0.95)'],
                  'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 18, 15, 44],
                  'heatmap-opacity': 0.85
                }}
              />
            </Source>
          )}
        </Map>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {/* ------------------------------------------------------------- */}
      {/* LEFT SIDEBAR (Merged Search + Zones)                            */}
      {/* ------------------------------------------------------------- */}
      <div 
        ref={sidebarRef} 
        onMouseLeave={() => setHoveredGroupListParliament(null)}
        className="absolute left-4 top-4 bottom-[72px] z-20 w-[350px] max-w-[calc(100vw-2rem)] pointer-events-none hidden lg:block"
      >
        {/* Floating Icon Toggle (Collapsed State) */}
        <button 
          onClick={() => setShowZonesPanel(true)} 
          className={`absolute left-0 top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/80 backdrop-blur-md text-slate-800 shadow-xl transition-all duration-300 ease-in-out hover:bg-white hover:scale-105 active:scale-95 dark:border-slate-700/50 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800
            ${showZonesPanel ? '-translate-x-[150%] opacity-0 pointer-events-none' : 'translate-x-0 opacity-100'}`}
          title="Show Parliament Zones"
        >
          <Layers className="h-5 w-5 text-amber-500" />
        </button>

        {/* The Main Panel (Sliding in/out) */}
        <section 
          className={`absolute inset-0 pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-slate-200/50 bg-white/90 backdrop-blur-xl text-slate-950 shadow-2xl transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-700/50 dark:bg-[#0f172a]/90 dark:text-white
            ${showZonesPanel ? 'translate-x-0 opacity-100' : '-translate-x-[110%] opacity-0 pointer-events-none'}`}
        >
          {/* Panel Header */}
          <div className="flex items-center justify-between border-b border-slate-200/50 bg-transparent px-4 py-3 dark:border-slate-700/50 shrink-0">
            <div className="flex items-center gap-3">
              <button 
                onClick={() => setShowZonesPanel(false)} 
                className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100/50 text-slate-600 transition-all hover:bg-slate-200 active:scale-90 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700" 
                title="Hide Panel"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div>
                <h2 className="text-base font-black leading-tight text-slate-900 dark:text-white">Parliament Zones</h2>
                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-500">Kuala Lumpur</div>
              </div>
            </div>
            <button 
              onClick={resetSelection} 
              className="rounded-lg border border-slate-200/50 bg-slate-100/50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 transition-all hover:bg-slate-200 active:scale-95 dark:border-slate-700/50 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              Reset
            </button>
          </div>

          {/* Merged Search Bar */}
          <div className="border-b border-slate-200/50 bg-slate-50/50 p-3 dark:border-slate-700/50 dark:bg-slate-900/30 shrink-0">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search parliament or lantern"
                className="h-10 w-full rounded border border-slate-200 bg-white/80 pl-9 pr-3 text-sm font-medium text-slate-900 shadow-sm outline-none transition-colors placeholder:text-slate-500 focus:border-amber-400 focus:ring-2 focus:ring-amber-300/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
              />
            </div>
          </div>

          {/* Stats Row */}
          <div className="grid grid-cols-3 border-b border-slate-200/50 bg-slate-50/50 text-center text-xs dark:border-slate-700/50 dark:bg-slate-800/30 transition-colors shrink-0">
            <div className="px-2 py-2">
              <div className="text-base font-black text-slate-900 dark:text-white">{parliaments.length}</div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Zones</div>
            </div>
            <div className="border-x border-slate-200/50 px-2 py-2 dark:border-slate-700/50 transition-colors">
              <div className="text-base font-black text-amber-600 dark:text-amber-500">{visibleLanterns.length}</div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Lanterns</div>
            </div>
            <div className="px-2 py-2">
              <div className="text-base font-black text-emerald-600 dark:text-emerald-500">{stats.on}</div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">ON/DIM</div>
            </div>
          </div>

          {/* Scrollable Parliament List */}
          <div ref={parliamentListRef} className="custom-scrollbar overflow-y-auto p-2 flex-1 min-h-0">
            {filteredParliaments.map((parliament) => {
              const isActive = selectedParliament === parliament.key;
              const health = parliament.nodeCount > 0 ? Math.round((parliament.online / parliament.nodeCount) * 100) : 0;
              return (
                <button 
                  key={parliament.key} 
                  onClick={() => selectParliament(parliament)} 
                  onMouseEnter={(e) => handleParliamentHover(parliament, e)}
                  className={`mb-2 grid w-full grid-cols-[5px_1fr_auto] items-center gap-3 rounded-lg border px-3 py-3 text-left shadow-sm transition-all duration-200 active:scale-[0.98] 
                  ${isActive 
                    ? 'border-amber-400 bg-amber-50 shadow-amber-500/20 ring-2 ring-amber-300/45 dark:border-amber-500 dark:bg-amber-900/30' 
                    : 'border-slate-200/60 bg-white/60 hover:-translate-y-[1px] hover:shadow-md hover:border-slate-300 dark:border-slate-700/60 dark:bg-slate-900/60 dark:hover:border-slate-600'}`}
                >
                  <span className="h-full rounded-full" style={{ backgroundColor: parliament.color }} />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-black text-slate-900 dark:text-white">{parliament.name}</span>
                    <span className="mt-1 flex items-center gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>{parliament.nodeCount} lanterns</span>
                      <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                      <span>{health}% active</span>
                    </span>
                  </span>
                  <span className="text-right text-[10px] font-bold">
                    <span className="block text-emerald-600 dark:text-emerald-500">{parliament.online} on</span>
                    <span className="mt-1 block text-rose-600 dark:text-rose-500">{parliament.offline} off</span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Bottom Status Bar */}
          <div className="flex w-full shrink-0 items-center justify-between border-t border-slate-200/50 bg-transparent dark:border-slate-700/50 overflow-hidden shadow-inner">
            <div className="flex-1 border-r border-slate-200/50 px-1 py-2.5 text-center dark:border-slate-700/50">
              <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">Lanterns</div>
              <div className="mt-0.5 text-base font-black text-slate-900 dark:text-white leading-none">{stats.total}</div>
            </div>
            <div className="flex-1 border-r border-slate-200/50 bg-emerald-50/30 px-1 py-2.5 text-center dark:border-slate-700/50 dark:bg-emerald-950/20">
              <div className="text-[9px] font-black uppercase tracking-wider text-emerald-600">ON/DIM</div>
              <div className="mt-0.5 text-base font-black text-emerald-600 leading-none">{stats.on}</div>
            </div>
            <div className="flex-1 border-r border-slate-200/50 bg-slate-50/30 px-1 py-2.5 text-center dark:border-slate-700/50 dark:bg-slate-800/20">
              <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">OFF</div>
              <div className="mt-0.5 text-base font-black text-slate-700 dark:text-slate-300 leading-none">{stats.off}</div>
            </div>
            <div className="flex-1 border-r border-slate-200/50 bg-red-50/30 px-1 py-2.5 text-center dark:border-slate-700/50 dark:bg-red-950/20">
              <div className="text-[9px] font-black uppercase tracking-wider text-red-600">FAULTS</div>
              <div className="mt-0.5 text-base font-black text-red-600 leading-none">{stats.fault}</div>
            </div>
            <div className="flex-1 bg-zinc-50/30 px-1 py-2.5 text-center dark:bg-zinc-800/20">
              <div className="text-[9px] font-black uppercase tracking-wider text-zinc-500">UNKNOWN</div>
              <div className="mt-0.5 text-base font-black text-zinc-600 dark:text-zinc-400 leading-none">{stats.unknown}</div>
            </div>
          </div>
        </section>

        {/* Hover-Triggered Group List Remains Unchanged */}
        {groupListParliamentData && showZonesPanel && (
          <aside 
            style={groupListStyle} 
            className="pointer-events-auto absolute left-full hidden w-[232px] pl-3 flex-col xl:flex transition-all duration-300"
          >
            <div className="flex flex-col h-full w-full overflow-hidden rounded-xl border border-slate-200/50 bg-white/90 backdrop-blur-xl text-slate-900 shadow-2xl dark:border-slate-700/50 dark:bg-slate-950/90 dark:text-white">
              <div className="border-b border-slate-200/50 px-3 py-2 shrink-0 dark:border-slate-700/50">
                <div className="text-[10px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">Group List ({groupListParliamentData.name})</div>
              </div>
              <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-2">
                {hoverGroupListGroups.length > 0 ? hoverGroupListGroups.map((group) => {
                  const isSelected = selectedGroup === group.name;
                  return (
                    <button
                      key={group.name}
                      onClick={() => {
                        focusDevices(group.devices);
                        setSelectedGroup(group.name);
                      }}
                      className={`mb-1 grid w-full grid-cols-[1fr_auto] items-center gap-2 rounded-lg border px-2 py-2 text-left text-[11px] font-bold text-slate-700 transition-all active:scale-[0.98] hover:border-amber-400 hover:bg-amber-50 dark:text-slate-200 dark:hover:border-amber-500 dark:hover:bg-amber-900/30 
                        ${isSelected ? 'border-amber-400 bg-amber-50 dark:border-amber-500 dark:bg-amber-900/30' : 'border-slate-200/50 bg-slate-50/50 dark:border-slate-700/50 dark:bg-slate-900/50'}`}>
                      <span className="truncate">{group.name}</span>
                      <span className="flex items-center gap-1 text-[10px]">
                        <span className="text-emerald-500">{group.on}</span>
                        <span className="text-slate-400">/</span>
                        <span className="text-rose-500">{group.off + group.fault}</span>
                      </span>
                    </button>
                  );
                }) : (
                  <div className="rounded-lg border border-slate-200/50 bg-slate-50/50 px-3 py-6 text-center text-xs font-semibold text-slate-500 dark:border-slate-700/50 dark:bg-slate-900/50 dark:text-slate-400">
                    No groups found.
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* ------------------------------------------------------------- */}
      {/* RIGHT SIDEBAR (Incidents)                                     */}
      {/* ------------------------------------------------------------- */}
      <div className="absolute right-4 top-4 bottom-[72px] z-20 w-[350px] max-w-[calc(100vw-2rem)] pointer-events-none hidden lg:block">
        
        {/* Floating Icon Toggle */}
        <button 
          onClick={() => setShowIncidentsPanel(true)} 
          className={`absolute right-0 top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/80 backdrop-blur-md text-slate-800 shadow-xl transition-all duration-300 ease-in-out hover:bg-white hover:scale-105 active:scale-95 dark:border-slate-700/50 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800
            ${showIncidentsPanel ? 'translate-x-[150%] opacity-0 pointer-events-none' : 'translate-x-0 opacity-100'}`}
          title="Show Map Data"
        >
          <Bell className="h-5 w-5 text-amber-500" />
        </button>

        {/* Main Right Panel */}
        <aside 
          className={`absolute inset-0 pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-slate-200/50 bg-white/90 backdrop-blur-xl text-slate-900 shadow-2xl transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-700/50 dark:bg-[#0f172a]/90 dark:text-white
            ${showIncidentsPanel ? 'translate-x-0 opacity-100' : 'translate-x-[110%] opacity-0 pointer-events-none'}`}
        >
          {/* Panel Header */}
          <div className="flex items-center justify-between border-b border-slate-200/50 bg-transparent px-4 py-3 dark:border-slate-700/50 shrink-0">
            <div className="flex items-center gap-3">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-100/80 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4 fill-amber-500 text-amber-500" />
              </span>
              <div>
                <h2 className="text-base font-black leading-tight text-slate-900 dark:text-white">Map Data</h2>
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{selectedParliamentData?.name || 'All Kuala Lumpur'} data view</p>
              </div>
            </div>
            <button 
              onClick={() => setShowIncidentsPanel(false)} 
              className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100/50 text-slate-600 transition-all hover:bg-slate-200 active:scale-90 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700" 
              title="Hide Panel"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="custom-scrollbar overflow-y-auto flex-1 min-h-0">
            
            {/* Status Summary Accordion */}
            <button 
              onClick={() => setOpenDataSections((current) => ({ ...current, summary: !current.summary }))} 
              className="flex w-full items-center justify-between border-b border-slate-200/50 bg-slate-50/50 px-3 py-2.5 text-left text-xs font-black uppercase tracking-wider text-slate-700 transition-colors hover:bg-slate-100/80 active:bg-slate-200 dark:border-slate-700/50 dark:bg-slate-800/30 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Status Summary
              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${openDataSections.summary ? 'rotate-180' : 'rotate-0'}`} />
            </button>
            <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.summary ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <div className="overflow-hidden">
                <div className="space-y-2 border-b border-slate-200/50 p-3 dark:border-slate-700/50">
                  {[
                    ['ON/DIM', stats.on, stats.total ? Math.round((stats.on / stats.total) * 100) : 0, 'bg-emerald-500'],
                    ['OFF', stats.off, stats.total ? Math.round((stats.off / stats.total) * 100) : 0, 'bg-rose-500'],
                    ['FAULT', stats.fault, stats.total ? Math.round((stats.fault / stats.total) * 100) : 0, 'bg-amber-500'],
                    ['UNKNOWN', stats.unknown, stats.total ? Math.round((stats.unknown / stats.total) * 100) : 0, 'bg-slate-400'],
                  ].map(([label, value, percent, color]) => (
                    <div key={label} className="grid grid-cols-[72px_1fr_46px] items-center gap-2 text-[11px] font-bold">
                      <span>{label}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-slate-200/50 dark:bg-slate-800/50"><span className={`block h-full rounded-full ${color}`} style={{ width: `${percent}%` }} /></span>
                      <span className="text-right text-slate-500 dark:text-slate-400">{value}</span>
                    </div>
                  ))}
                  <div className="pt-1 text-right text-[11px] font-black text-slate-500 dark:text-slate-400">Total Lanterns {stats.total}</div>
                </div>
              </div>
            </div>

            {/* Critical Alerts Accordion */}
            <button 
              onClick={() => setOpenDataSections((current) => ({ ...current, alerts: !current.alerts }))} 
              className="flex w-full items-center justify-between border-b border-slate-200/50 bg-slate-50/50 px-3 py-2.5 text-left text-xs font-black uppercase tracking-wider text-slate-700 transition-colors hover:bg-slate-100/80 active:bg-slate-200 dark:border-slate-700/50 dark:bg-slate-800/30 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Critical Alert
              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${openDataSections.alerts ? 'rotate-180' : 'rotate-0'}`} />
            </button>
            <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.alerts ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <div className="overflow-hidden">
                <div className="space-y-2 border-b border-slate-200/50 p-3 dark:border-slate-700/50">
                  {criticalAlerts.length ? criticalAlerts.map(({ device, stateInfo }) => (
                    <button 
                      key={getLanternDisplayId(device)} 
                      onClick={() => setSelectedNode(device)} 
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200/60 bg-white/60 px-3 py-2 text-left text-[11px] font-bold transition-all active:scale-[0.98] hover:border-amber-400 dark:border-slate-700/60 dark:bg-slate-900/60 dark:hover:border-amber-500"
                    >
                      <span className="min-w-0 truncate">{getIncidentTitle(device)}</span>
                      <span className="shrink-0 text-rose-500">{stateInfo.displayLabel}</span>
                    </button>
                  )) : <div className="rounded-lg border border-slate-200/50 bg-white/50 px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-700/50 dark:bg-slate-900/50 dark:text-slate-400">No critical alerts.</div>}
                </div>
              </div>
            </div>

            {/* Top Affected Roads Accordion */}
            <button 
              onClick={() => setOpenDataSections((current) => ({ ...current, affected: !current.affected }))} 
              className="flex w-full items-center justify-between border-b border-slate-200/50 bg-slate-50/50 px-3 py-2.5 text-left text-xs font-black uppercase tracking-wider text-slate-700 transition-colors hover:bg-slate-100/80 active:bg-slate-200 dark:border-slate-700/50 dark:bg-slate-800/30 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Top Affected Roads
              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${openDataSections.affected ? 'rotate-180' : 'rotate-0'}`} />
            </button>
            <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.affected ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <div className="overflow-hidden">
                <div className="space-y-1 border-b border-slate-200/50 p-3 dark:border-slate-700/50">
                  <div className="grid grid-cols-[1fr_50px_90px] gap-2 px-2 pb-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <span>Road</span>
                    <span className="text-right">Affected</span>
                    <span className="text-right">% Affected</span>
                  </div>
                  {roadImpacts.length ? roadImpacts.map((road) => {
                    const percentage = ((road.affected / road.total) * 100).toFixed(2);
                    const isSelected = selectedAffectedRoad === road.name;
                    return (
                      <button 
                        key={road.name} 
                        onClick={() => {
                          const roadDevices = visibleLanterns.filter((device) => getGroupName(device) === road.name);
                          focusDevices(roadDevices);
                          if (isSelected) {
                            setSelectedAffectedRoad(null);
                          } else {
                            setSelectedAffectedRoad(road.name);
                            setSelectedGroup(null); 
                          }
                        }} 
                        className={`grid w-full grid-cols-[1fr_50px_90px] items-center gap-2 rounded-lg border px-2 py-2 text-left text-[11px] font-bold transition-all active:scale-[0.98] ${
                          isSelected 
                            ? 'border-rose-400 bg-rose-50/80 dark:border-rose-500 dark:bg-rose-900/30' 
                            : 'border-slate-200/60 bg-white/60 hover:border-amber-400 dark:border-slate-700/60 dark:bg-slate-900/60 dark:hover:border-amber-500'
                        }`}
                      >
                        <span className="truncate text-slate-700 dark:text-slate-200">{road.name}</span>
                        <span className="text-right text-rose-500">{road.affected}</span>
                        <span className="flex items-center justify-end gap-2">
                          <span className="flex-1 h-1.5 overflow-hidden rounded-full bg-slate-200/50 dark:bg-slate-800/50">
                            <span 
                              className="block h-full rounded-full bg-rose-500" 
                              style={{ width: `${Math.max(4, Math.round(percentage))}%` }} 
                            />
                          </span>
                          <span className="w-10 text-right text-[10px] text-slate-500 dark:text-slate-400">
                            {percentage}%
                          </span>
                        </span>
                      </button>
                    );
                  }) : <div className="rounded-lg border border-slate-200/50 bg-white/50 px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-700/50 dark:bg-slate-900/50 dark:text-slate-400">No affected roads.</div>}
                </div>
              </div>
            </div>

            {/* Lantern List Accordion */}
            <button 
              onClick={() => setOpenDataSections((current) => ({ ...current, lanterns: !current.lanterns }))} 
              className="flex w-full items-center justify-between border-b border-slate-200/50 bg-slate-50/50 px-3 py-2.5 text-left text-xs font-black uppercase tracking-wider text-slate-700 transition-colors hover:bg-slate-100/80 active:bg-slate-200 dark:border-slate-700/50 dark:bg-slate-800/30 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Lantern List
              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${openDataSections.lanterns ? 'rotate-180' : 'rotate-0'}`} />
            </button>
            <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.lanterns ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <div className="overflow-hidden">
                <div className="space-y-2 p-3">
                  {lanternListRows.map((device) => {
                    const stateInfo = getLanternStateInfo(device);
                    const key = getLanternDisplayId(device);
                    return (
                      <button
                        key={key}
                        onClick={() => setSelectedNode(device)}
                        onMouseEnter={() => setHoveredNode(device)}
                        onMouseLeave={() => setHoveredNode(null)}
                        className="relative w-full rounded-lg border border-slate-200/60 bg-white/60 p-3 text-left shadow-sm transition-all active:scale-[0.98] hover:border-amber-400 hover:bg-amber-50/80 dark:border-slate-700/60 dark:bg-slate-900/60 dark:hover:border-amber-500 dark:hover:bg-amber-900/30"
                      >
                        <div className="mb-2 flex items-start justify-between gap-3">
                          <span className="min-w-0 flex-1 break-words text-[14px] font-black leading-snug text-slate-900 dark:text-white">{key}</span>
                          <span className={`shrink-0 rounded-md px-2 py-1 text-[9px] font-black uppercase tracking-wide ${stateInfo.state === 'FAULT' ? 'bg-red-600 text-white dark:bg-red-500' : stateInfo.state === 'ON' || stateInfo.state === 'DIM' ? 'bg-emerald-600 text-white' : 'bg-slate-600 text-white'}`}>{stateInfo.displayLabel}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5 rounded bg-slate-100/50 px-2 py-1 dark:bg-slate-800/50">
                            <span className={`h-1.5 w-1.5 rounded-full ${stateInfo.state === 'ON' || stateInfo.state === 'DIM' ? 'bg-emerald-500' : stateInfo.state === 'FAULT' ? 'bg-red-500' : 'bg-slate-500'}`} />
                            {getIncidentAge(device)}
                          </span>
                          <span className="truncate rounded bg-slate-100/50 px-2 py-1 text-right dark:bg-slate-800/50">{getGroupName(device)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

          </div>
        </aside>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* LEFT & BOTTOM MAP CONTROLS                                    */}
      {/* ------------------------------------------------------------- */}

      {/* The Reset & Settings Buttons */}
      <div className={`absolute top-4 z-30 flex gap-2 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${showIncidentsPanel ? 'right-[382px]' : 'right-4 lg:right-[80px]'}`}>
        <button onClick={resetSelection} className="grid h-10 w-10 place-items-center rounded-xl border border-white/20 bg-white/80 text-slate-700 shadow-md backdrop-blur-md transition-all active:scale-90 hover:bg-white dark:border-slate-700/50 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800" title="Reset view">
          <RotateCcw className="h-4 w-4" />
        </button>
        <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="grid h-10 w-10 place-items-center rounded-xl border border-white/20 bg-white/80 text-slate-700 shadow-md backdrop-blur-md transition-all active:scale-90 hover:bg-white dark:border-slate-700/50 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800" title="Map settings">
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {/* Settings Popover */}
      <div className={`absolute top-[62px] z-30 w-[260px] origin-top-right rounded-xl border border-white/20 bg-white/90 p-3 text-xs text-slate-900 shadow-2xl backdrop-blur-xl transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-700/50 dark:bg-slate-900/90 dark:text-white dark:shadow-[0_22px_55px_rgba(15,23,42,0.5)] 
        ${showIncidentsPanel ? 'right-[382px]' : 'right-4 lg:right-[80px]'} 
        ${isSettingsOpen ? 'translate-y-0 opacity-100 scale-100 pointer-events-auto' : '-translate-y-2 pointer-events-none opacity-0 scale-95'}`}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="font-black uppercase tracking-widest text-slate-900 dark:text-white">Map Settings</span>
          <button onClick={() => setIsSettingsOpen(false)} className="text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors">Close</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => changeMapType('2d')} className={`rounded-lg px-2 py-2 font-bold transition-all active:scale-95 ${mapType === '2d' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'bg-slate-100/50 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700'}`}><MapIcon className="mx-auto mb-1 h-4 w-4" />2D</button>
          <button onClick={() => changeMapType('sat')} className={`rounded-lg px-2 py-2 font-bold transition-all active:scale-95 ${mapType === 'sat' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'bg-slate-100/50 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700'}`}><Globe className="mx-auto mb-1 h-4 w-4" />Sat</button>
          <button onClick={() => changeMapType('3d')} className={`rounded-lg px-2 py-2 font-bold transition-all active:scale-95 ${mapType === '3d' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'bg-slate-100/50 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700'}`}><Box className="mx-auto mb-1 h-4 w-4" />3D</button>
        </div>
        <button onClick={toggleTheme} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-slate-100/80 px-3 py-2 font-bold text-slate-800 hover:bg-slate-200 active:scale-95 transition-all dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700">
          {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
          {isDarkMode ? 'Light App Mode' : 'Dark App Mode'}
        </button>
        <button onClick={fitToDeviceBounds} className="mt-2 w-full rounded-lg bg-slate-900 px-3 py-2 font-bold text-white transition-all active:scale-95 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 shadow-lg">Fit All Lanterns</button>
      </div>

      <div className="absolute bottom-8 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center pointer-events-auto" onMouseEnter={() => setIsLayerMenuOpen(true)} onMouseLeave={() => setIsLayerMenuOpen(false)}>
        <div className={`absolute bottom-full pb-3 w-48 origin-bottom transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isLayerMenuOpen ? 'scale-100 opacity-100 translate-y-0' : 'pointer-events-none scale-95 opacity-0 translate-y-2'}`}>
          <div className="flex w-full flex-col gap-1 rounded-2xl border border-white/20 bg-white/90 p-1.5 shadow-2xl backdrop-blur-xl dark:border-slate-700/50 dark:bg-slate-900/90">
            <button onClick={() => setViewMode('dots')} className={`flex w-full items-center justify-start gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-all active:scale-[0.98] ${viewMode === 'dots' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'}`}><MapPin className="h-4 w-4" /> Lanterns</button>
            <button onClick={() => setViewMode('clusters')} className={`flex w-full items-center justify-start gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-all active:scale-[0.98] ${viewMode === 'clusters' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Target className="h-4 w-4" /> Clusters</button>
            <button onClick={() => setViewMode('heatmap')} className={`flex w-full items-center justify-start gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-all active:scale-[0.98] ${viewMode === 'heatmap' ? 'bg-amber-400 text-slate-900 shadow-md shadow-amber-500/20' : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Flame className="h-4 w-4" /> Heatmap</button>
          </div>
        </div>
        <button className="flex h-12 items-center justify-center gap-2 rounded-full border border-white/20 bg-white/90 px-6 text-sm font-bold text-slate-800 shadow-xl backdrop-blur-md transition-all active:scale-95 hover:bg-white dark:border-slate-700/50 dark:bg-slate-900/90 dark:text-white dark:hover:bg-slate-800">
          <Layers className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          Map Layers
          <ChevronUp className={`h-4 w-4 text-slate-400 transition-transform duration-300 ease-in-out ${isLayerMenuOpen ? 'rotate-180' : 'rotate-0'}`} />
        </button>
      </div>

      {/* Floating Selected Node Modal */}
      <section 
        className={`pointer-events-auto absolute bottom-4 left-4 right-4 z-30 max-h-[38vh] overflow-hidden rounded-xl border border-white/20 bg-white/90 text-slate-900 shadow-2xl backdrop-blur-xl transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-700/50 dark:bg-slate-950/90 dark:text-white lg:right-[390px]
          ${selectedNode ? 'translate-y-0 opacity-100' : 'translate-y-[120%] opacity-0 pointer-events-none'}`}
      >
        {selectedNode && (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/50 bg-transparent px-4 py-3 dark:border-slate-700/50">
              <div className="min-w-0">
                <div className="break-all text-lg font-black leading-tight">{getLanternDisplayId(selectedNode)}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <span>{getGroupName(selectedNode)}</span>
                  <span className="h-1 w-1 rounded-full bg-slate-400" />
                  <span>{getNodeZone(selectedNode)}</span>
                  {selectedNodeProfileError && <span className="text-amber-500">{selectedNodeProfileError}</span>}
                </div>
              </div>
              <button onClick={() => setSelectedNode(null)} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-slate-200/50 bg-slate-100/50 text-slate-600 transition-all hover:bg-slate-200 active:scale-90 dark:border-slate-700/50 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-700" aria-label="Close lantern details">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="custom-scrollbar max-h-[calc(38vh-70px)] overflow-y-auto p-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200/50 dark:border-slate-700/50 shadow-sm">
                <table className="w-full min-w-[760px] border-collapse text-center text-xs">
                  <thead className="bg-slate-100/50 text-[10px] font-black uppercase tracking-wide text-slate-500 dark:bg-slate-900/50 dark:text-slate-400">
                    <tr>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Voltage (V)</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Current (A)</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Power (W)</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Power Factor</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Dimming</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Status</th>
                      <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-white/50 font-bold dark:bg-slate-950/50">
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{formatMetric(selectedNode.vrms ?? selectedNode.voltage)}</td>
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{formatMetric(selectedNode.irms ?? selectedNode.current, 3)}</td>
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{formatMetric(selectedNode.pwr ?? selectedNode.powerW ?? selectedNode.power)}</td>
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{formatMetric(selectedNode.pf, 2)}</td>
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{getNumber(selectedNode.brightness ?? selectedNode.dim_level, 0)}%</td>
                      <td className="border border-slate-200/50 px-3 py-3 font-black dark:border-slate-700/50">{getLanternStateInfo(selectedNode).displayLabel}</td>
                      <td className="border border-slate-200/50 px-3 py-3 dark:border-slate-700/50">{getIncidentAge(selectedNode)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {selectedNodeProfile?.profile && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200/50 dark:border-slate-700/50 shadow-sm">
                  <table className="w-full min-w-[760px] border-collapse text-center text-xs">
                    <thead className="bg-slate-100/50 text-[10px] font-black uppercase tracking-wide text-slate-500 dark:bg-slate-900/50 dark:text-slate-400">
                      <tr>
                        <th className="border border-slate-200/50 px-3 py-2 text-left dark:border-slate-700/50">Profile P{selectedNodeProfile.profile.p_id ?? selectedNodeProfile.active_profile ?? '-'}</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T ON</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T1</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T2</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T3</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T4</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T5</th>
                        <th className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">T OFF</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white/50 font-bold dark:bg-slate-950/50">
                      <tr>
                        <th className="border border-slate-200/50 px-3 py-2 text-left dark:border-slate-700/50">Time</th>
                        {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                          <td key={key} className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">
                            {selectedNodeProfile.profile[key] ? `${String(selectedNodeProfile.profile[key].h).padStart(2, '0')}:${String(selectedNodeProfile.profile[key].m).padStart(2, '0')}` : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <th className="border border-slate-200/50 px-3 py-2 text-left dark:border-slate-700/50">Dimming</th>
                        {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                          <td key={key} className="border border-slate-200/50 px-3 py-2 dark:border-slate-700/50">{selectedNodeProfile.profile[key]?.d ?? '-'}</td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {dataError && (
        <div className="absolute left-4 top-[360px] z-30 max-w-[300px] rounded-lg border border-rose-400/50 bg-rose-50/90 backdrop-blur-md p-3 text-xs text-rose-900 shadow-xl dark:border-rose-500/50 dark:bg-rose-950/90 dark:text-rose-200 transition-colors">
          Node API failed: {dataError}
        </div>
      )}

    </div>
  );
}