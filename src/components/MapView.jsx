// src/components/MapView.jsx
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Map, { Source, Layer, NavigationControl, Popup } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  AlertTriangle, Bell, ChevronLeft, ChevronRight, ChevronUp, Flame, Layers,
  MapPin, RotateCcw, Search, Target,
  Settings, Sun, Moon, Map as MapIcon, Globe, Box, Info
} from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats, getNodeLocations, listDevices } from '../api/devices';
import { getDashboardSummary } from '../api/analytics';
import NodeDetails from './NodeDetails';
import { deriveLanternStatus, getLampState, isHeartbeatRecent } from '../utils/lanternStatus';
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

const pointToPolygon = (pos, size = 0.0000015) => {
  return [
    [
      [pos[0] - size, pos[1] - size],
      [pos[0] + size, pos[1] - size],
      [pos[0] + size, pos[1] + size],
      [pos[0] - size, pos[1] + size],
      [pos[0] - size, pos[1] - size]
    ]
  ];
};

const getNodeKey = (node) => node?.node_id || node?.eui64 || node?.id || node?.lantern_id;

// STRICT POWER LOGIC
const getDevicePower = (device) => {
  const power = Number(device?.pwr ?? device?.power ?? device?.power_consumption ?? device?.active_power ?? device?.powerW ?? device?.power_w);
  return Number.isFinite(power) ? power : 0;
};
const isLanternOn = (device) => getDevicePower(device) > 0;

const indexByNodeKey = (rows) => rows.reduce((acc, row) => {
  const keys = [row.node_id, row.eui64, row.id, row.lantern_id].filter(Boolean).map(String);
  keys.forEach((key) => acc.set(key, row));
  return acc;
}, new globalThis.Map());

const mergeHeartbeatData = (devices, heartbeatPayload) => {
  const heartbeats = asArray(heartbeatPayload);
  const heartbeatByKey = indexByNodeKey(heartbeats);
  return devices.map((device) => {
    const heartbeat = heartbeatByKey.get(String(getNodeKey(device))) || heartbeatByKey.get(String(device.eui64));
    return { ...device, ...(heartbeat || {}), node_id: device.node_id || heartbeat?.node_id || device.eui64, eui64: device.eui64 || heartbeat?.eui64 || device.node_id, lat: device.lat ?? heartbeat?.lat, lon: device.lon ?? heartbeat?.lon, latestHeartbeat: heartbeat || null};
  });
};

const getNodeZone = (device) => device?.parliament || device?.parlimen || device?.region || device?.zone || device?.group_id || 'Unassigned';
const getIncidentTitle = (device) => (device?.road_name || device?.road || device?.street || device?.street_name || device?.location_name || device?.site_name || device?.name || device?.device_name || device?.lantern_name || device?.node_id || device?.eui64 || device?.lantern_id || 'Unnamed node');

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
  const hoverTimeout = useRef(null); 
  
  const { theme, toggleTheme } = useUiStore();
  const isDarkMode = theme === 'dark';

  const [lanterns, setLanterns] = useState([]);
  const [geoJsonData, setGeoJsonData] = useState(null);
  const [roadsGeoJson, setRoadsGeoJson] = useState(null); 
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dataError, setDataError] = useState(null);
  
  const [viewMode, setViewMode] = useState('dots'); 
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [cursor, setCursor] = useState('auto');
  
  const [showZonesPanel, setShowZonesPanel] = useState(true);
  const [showIncidentsPanel, setShowIncidentsPanel] = useState(true);
  
  const [selectedNode, setSelectedNode] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null); 
  const [mapType, setMapType] = useState('3d'); 

  const currentMapStyle = mapType === 'sat' 
    ? MAP_STYLES.satellite 
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);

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

        const [geo1, geo2, roadData, lanternData, heartbeatData] = await Promise.allSettled([
          safeFetchJson(geoUrl1), safeFetchJson(geoUrl2), safeFetchJson(roadUrl),
          loadNodeRows(), getLatestHeartbeats()
        ]);

        if (geo1.status === 'fulfilled' && geo1.value) setGeoJsonData(geo1.value);
        else if (geo2.status === 'fulfilled' && geo2.value) setGeoJsonData(geo2.value);
        if (roadData.status === 'fulfilled' && roadData.value) setRoadsGeoJson(roadData.value);

        if (lanternData.status === 'fulfilled') {
          const rows = asArray(lanternData.value);
          setLanterns(withDisplayPositions(mergeHeartbeatData(rows, heartbeatData.status === 'fulfilled' ? heartbeatData.value : [])));
        } else {
          setLanterns([]);
          setDataError(lanternData.reason?.message || 'Unable to load nodes from /api/devices');
        }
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
    if (!geoJsonData?.features) return [];
    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      const bbox = calculateBBox(feature);
      const nodes = lanterns.filter((l) => isLanternInsideFeature(l, feature));
      
      // STRICT POWER COUNTING
      const online = nodes.filter(n => isLanternOn(n)).length;
      const offline = nodes.length - online;
      
      return { key, name, color: PARLIAMENT_COLORS[key] || '#3388ff', feature, bbox, nodes, nodeCount: nodes.length, online, offline };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);
  const filteredParliaments = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return parliaments;
    return parliaments.filter((p) => p.name.toLowerCase().includes(query));
  }, [parliaments, searchQuery]);

  const visibleLanterns = selectedParliamentData?.nodes || lanterns;
  const visibleOnlineCount = visibleLanterns.filter(n => isLanternOn(n)).length; // STRICT POWER COUNTING
  
  const deviceBounds = useMemo(() => getDeviceBounds(lanterns), [lanterns]);

  const fitToDeviceBounds = useCallback((duration = 900) => {
    if (!mapRef.current || !deviceBounds) return;
    mapRef.current.fitBounds(deviceBounds, { padding: { top: 72, bottom: 92, left: 72, right: 390 }, duration, maxZoom: 17, pitch: 54, bearing: -18, essential: true });
  }, [deviceBounds]);

  const lanternsGeoJson = useMemo(() => ({
    type: 'FeatureCollection',
    features: visibleLanterns.map((l, i) => {
      const pos = getLanternPosition(l);
      if (!pos) return null;
      return { 
        type: 'Feature', 
        geometry: { type: 'Point', coordinates: pos }, 
        properties: { 
          array_index: i, 
          power: getDevicePower(l),
          state: isLanternOn(l) ? 'ON' : 'OFF',
          label: l.eui64 ? l.eui64.substring(0,6) : (l.node_id || 'NODE') 
        } 
      };
    }).filter(Boolean)
  }), [visibleLanterns]);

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
          state: isLanternOn(l) ? 'ON' : 'OFF',
          height: 6, // Realistic 6-meter pole
        } 
      };
    }).filter(Boolean)
  }), [visibleLanterns]);

  const affectedZones = useMemo(() => (
    parliaments.filter((parliament) => parliament.offline > 0).sort((a, b) => b.offline - a.offline).slice(0, 5)
  ), [parliaments]);

  const incidentDevices = useMemo(() => {
    return visibleLanterns
      .filter((device) => !isLanternOn(device)) // ONLY show lanterns with ZERO power as incidents
      .map((device, index) => ({ device, index, state: 'OFF' }))
      .slice(0, 12);
  }, [visibleLanterns]);

  const alertCount = affectedZones.reduce((total, parliament) => total + parliament.offline, 0);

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
        };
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
    setSelectedParliament(parliament.key);
    if (mapRef.current && parliament.bbox) {
      mapRef.current.fitBounds(parliament.bbox, { padding: { top: 72, bottom: 92, left: 72, right: 390 }, duration: 1300, pitch: 54, bearing: -18, essential: true });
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
      if (type === '3d') { mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 }); } 
      else { mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 }); }
    }
  };

  const interactiveLayerIds = useMemo(() => {
    const layers = ['parliament-fill'];
    if (viewMode === 'clusters') {
      layers.push('clusters', 'unclustered-point');
    } else if (viewMode === 'dots') {
      layers.push('lantern-core', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp');
    }
    return layers;
  }, [viewMode]);

  const onMouseMove = useCallback((e) => {
    if (!e.features || e.features.length === 0) {
      setCursor('auto');
      if (!hoverTimeout.current) hoverTimeout.current = setTimeout(() => setHoveredNode(null), 800);
      return;
    }

    const lanternFeature = e.features.find(f => 
      ['unclustered-point', 'lantern-core', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp'].includes(f.layer.id)
    );

    if (lanternFeature) {
      setCursor('pointer');
      if (hoverTimeout.current) {
        clearTimeout(hoverTimeout.current);
        hoverTimeout.current = null;
      }

      const nodeIndex = lanternFeature.properties.array_index;
      const node = visibleLanterns[nodeIndex];
      
      if (node && (!hoveredNode || hoveredNode.id !== node.id)) {
        setHoveredNode({
          ...node,
          longitude: e.lngLat.lng, 
          latitude: e.lngLat.lat
        });
      }
    } else if (e.features.some(f => f.layer.id === 'clusters' || f.layer.id === 'parliament-fill')) {
      setCursor('pointer');
      if (!hoverTimeout.current) hoverTimeout.current = setTimeout(() => setHoveredNode(null), 800);
    } else {
      setCursor('auto');
      if (!hoverTimeout.current) hoverTimeout.current = setTimeout(() => setHoveredNode(null), 800);
    }
  }, [visibleLanterns, hoveredNode]);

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
            if (!hoverTimeout.current) hoverTimeout.current = setTimeout(() => setHoveredNode(null), 800);
          }}
          antialias
          attributionControl
          dragPan={{ linearity: 0.18, maxSpeed: 1100, deceleration: 2600 }}
          scrollZoom={{ smooth: true }}
          doubleClickZoom
          touchZoomRotate
          maxPitch={65}
          style={{ width: '100%', height: '100%' }}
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
                if (map.getLayer('background')) map.setPaintProperty('background', 'background-color', '#000000');
                if (map.getLayer('water')) map.setPaintProperty('water', 'fill-color', '#000000');
                if (map.getLayer('landuse')) map.setPaintProperty('landuse', 'fill-color', '#000000');
                if (map.getLayer('national-park')) map.setPaintProperty('national-park', 'fill-color', '#000000');

                const style = map.getStyle();
                if (style && style.layers) {
                  style.layers.forEach((layer) => {
                    if (layer.source === 'composite' && layer.type === 'symbol') {
                      map.setLayoutProperty(layer.id, 'visibility', 'none');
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
              ['unclustered-point', 'lantern-core', 'lantern-glow-inner', 'lantern-glow-outer', 'lantern-3d-pole', 'lantern-3d-lamp'].includes(f.layer.id)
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

          {hoveredNode && (
            <Popup
              longitude={hoveredNode.longitude}
              latitude={hoveredNode.latitude}
              closeButton={false}
              closeOnClick={false}
              anchor="bottom"
              offset={24}
              className="z-[100]"
            >
              <div 
                className="flex min-w-[220px] flex-col rounded-xl bg-white/95 p-4 shadow-2xl backdrop-blur dark:border dark:border-slate-700 dark:bg-slate-900/95"
                onMouseEnter={() => { if (hoverTimeout.current) clearTimeout(hoverTimeout.current); }}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Node Insight</h3>
                  <span className={`h-2.5 w-2.5 animate-pulse rounded-full ${isLanternOn(hoveredNode) ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.8)]' : 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.8)]'}`} />
                </div>
                <div className="mb-1 text-base font-black text-slate-900 dark:text-white">
                  {hoveredNode.eui64 || hoveredNode.node_id || 'Unknown ID'}
                </div>
                <div className="mb-4 text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {getIncidentTitle(hoveredNode)}
                </div>
                
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Power Draw</div>
                    <div className="mt-1 text-sm font-black text-amber-500">{getDevicePower(hoveredNode)}W</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Status</div>
                    <div className={`mt-1 text-sm font-black ${isLanternOn(hoveredNode) ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {isLanternOn(hoveredNode) ? 'ON' : 'OFF'}
                    </div>
                  </div>
                </div>

                <button 
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    setSelectedNode(hoveredNode); 
                    setHoveredNode(null); 
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-xs font-black uppercase tracking-wider text-slate-900 transition-colors hover:bg-amber-400 shadow-md shadow-amber-500/20"
                >
                  <Info className="h-4 w-4" />
                  View Details
                </button>
              </div>
            </Popup>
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
                'fill-extrusion-color': isDarkMode ? '#111111' : '#e2e8f0',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'min_height'],
                'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 0.6]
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
                  'circle-color': ['match', ['get', 'state'], 'ON', '#fde047', 'OFF', '#ef4444', '#fff'], 
                  'circle-radius': 6, 
                  'circle-stroke-width': 2, 
                  'circle-stroke-color': isDarkMode ? '#000' : '#fff' 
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
                    'OFF', '#ef4444', 
                    '#fde047' 
                  ],
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 12, 18, 24, 22, 45],
                  'circle-blur': 1.5,
                  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 0.4, 22, 0.15] 
                }}
              />
              <Layer
                id="lantern-glow-inner"
                type="circle"
                paint={{
                  'circle-color': [
                    'match', ['get', 'state'],
                    'ON', '#fef08a', 
                    'OFF', '#ef4444', 
                    '#fef08a'
                  ],
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 5, 18, 10, 22, 20],
                  'circle-blur': 0.6,
                  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 0.6, 22, 0.3]
                }}
              />
              <Layer
                id="lantern-core"
                type="circle"
                paint={{
                  'circle-color': '#ffffff',
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 0, 14, 2, 14.5, 0],
                  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 1, 14.5, 0]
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
                  'fill-extrusion-color': isDarkMode ? '#1e293b' : '#94a3b8', 
                  'fill-extrusion-height': ['-', ['get', 'height'], 0.4], 
                  'fill-extrusion-base': 0,
                  'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.5, 1]
                }}
              />
              <Layer
                id="lantern-3d-lamp"
                type="fill-extrusion"
                paint={{
                  'fill-extrusion-color': [
                    'match', ['get', 'state'],
                    'ON', '#ffffff', 
                    'OFF', '#ef4444', 
                    '#ffffff' 
                  ],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['-', ['get', 'height'], 0.4], 
                  'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.5, 1]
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

        </Map>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.05)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_58%,rgba(0,0,0,0.3)_100%)] transition-colors" />

      {/* ------------------------------------------------------------- */}
      {/* RIGHT SIDEBAR (Search, Zones, Incidents)                      */}
      {/* ------------------------------------------------------------- */}
      <div className="absolute right-4 top-4 bottom-[72px] z-20 hidden w-[350px] max-w-[calc(100vw-2rem)] flex-col gap-3 pointer-events-none lg:flex">
        
        <div className="relative pointer-events-auto shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search parliament or lantern"
            className="h-11 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm font-medium text-slate-900 shadow-md outline-none placeholder:text-slate-500 focus:border-amber-400 focus:ring-4 focus:ring-amber-300/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:shadow-[0_16px_35px_rgba(15,23,42,0.5)] transition-colors"
          />
        </div>

        {showZonesPanel ? (
          <section className="pointer-events-auto flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-slate-300 bg-slate-50 text-slate-950 shadow-lg dark:border-slate-700 dark:bg-[#0f172a] dark:text-white dark:shadow-[0_22px_55px_rgba(15,23,42,0.5)] transition-colors">
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900 transition-colors shrink-0">
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white leading-tight">Parliament Zones</h2>
                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-500">Kuala Lumpur</div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={resetSelection} className="rounded-md border border-slate-200 bg-slate-100 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors">Reset</button>
                <button onClick={() => setShowZonesPanel(false)} className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>

            <div className="grid grid-cols-3 border-b border-slate-300 bg-slate-100 text-center text-xs dark:border-slate-700 dark:bg-slate-800/50 transition-colors shrink-0">
              <div className="px-2 py-2">
                <div className="text-base font-black text-slate-900 dark:text-white">{parliaments.length}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Zones</div>
              </div>
              <div className="border-x border-slate-300 px-2 py-2 dark:border-slate-700 transition-colors">
                <div className="text-base font-black text-amber-600 dark:text-amber-500">{visibleLanterns.length}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Nodes</div>
              </div>
              <div className="px-2 py-2">
                <div className="text-base font-black text-emerald-600 dark:text-emerald-500">{visibleOnlineCount}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Online</div>
              </div>
            </div>

            <div className="custom-scrollbar overflow-y-auto p-2 flex-1 min-h-0">
              {filteredParliaments.map((parliament) => {
                const isActive = selectedParliament === parliament.key;
                const health = parliament.nodeCount > 0 ? Math.round((parliament.online / parliament.nodeCount) * 100) : 0;
                return (
                  <button key={parliament.key} onClick={() => selectParliament(parliament)} className={`mb-2 grid w-full grid-cols-[5px_1fr_auto] items-center gap-3 rounded-md border px-3 py-3 text-left shadow-sm transition-colors ${isActive ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-300/45 dark:border-amber-500 dark:bg-amber-900/20' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800'}`}>
                    <span className="h-full rounded-full" style={{ backgroundColor: parliament.color }} />
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-black text-slate-900 dark:text-white">{parliament.name}</span>
                      <span className="mt-1 flex items-center gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        <span>{parliament.nodeCount} nodes</span>
                        <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                        <span>{health}% online</span>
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
          </section>
        ) : (
          <button onClick={() => setShowZonesPanel(true)} className="pointer-events-auto shrink-0 flex items-center justify-between rounded-md border border-slate-200 bg-white/90 px-4 py-3 text-sm font-bold text-slate-800 shadow-md backdrop-blur hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors">
            <div className="flex items-center gap-2"><Layers className="h-4 w-4 text-amber-500" /> Parliament Zones</div>
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}

        {showIncidentsPanel ? (
          <aside className="pointer-events-auto flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-slate-300 bg-slate-50 text-slate-900 shadow-lg dark:border-slate-700 dark:bg-[#0f172a] dark:text-white dark:shadow-[0_22px_55px_rgba(15,23,42,0.5)] transition-colors">
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900 transition-colors shrink-0">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                  <Bell className="h-4 w-4 fill-amber-500 text-amber-500" />
                </span>
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white leading-tight">Offline Lanterns</h2>
                  <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{incidentDevices.length} devices drawing 0W</p>
                </div>
              </div>
              <button onClick={() => setShowIncidentsPanel(false)} className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"><ChevronRight className="h-4 w-4" /></button>
            </div>

            <div className="custom-scrollbar overflow-y-auto p-3 flex-1 min-h-0">
              {incidentDevices.length > 0 ? (
                incidentDevices.map(({ device, index }) => (
                  <button key={device.id || device.eui64 || index} onClick={() => setSelectedNode(device)} className="mb-2 w-full rounded-md border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-amber-400 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-amber-500 dark:hover:bg-amber-900/20">
                    <div className="mb-2 flex items-start justify-between gap-3">
                      <span className="min-w-0 flex-1 break-words text-[14px] font-black leading-snug text-slate-900 dark:text-white">{getIncidentTitle(device)}</span>
                      <span className="shrink-0 rounded-md px-2 py-1 text-[9px] font-black uppercase tracking-wide bg-red-600 text-white dark:bg-red-500">OFF</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                        {getIncidentAge(device)}
                      </span>
                      <span className="truncate rounded bg-slate-100 px-2 py-1 text-right dark:bg-slate-800">{getNodeZone(device)}</span>
                    </div>
                  </button>
                ))
              ) : (
                <div className="rounded-md border border-slate-200 bg-white px-4 py-8 text-center text-sm font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  All lanterns are currently powered on.
                </div>
              )}
            </div>
          </aside>
        ) : (
          <button onClick={() => setShowIncidentsPanel(true)} className="pointer-events-auto shrink-0 flex items-center justify-between rounded-md border border-slate-200 bg-white/90 px-4 py-3 text-sm font-bold text-slate-800 shadow-md backdrop-blur hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors">
            <div className="flex items-center gap-2"><Bell className="h-4 w-4 text-amber-500" /> Offline Lanterns</div>
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* ------------------------------------------------------------- */}
      {/* LEFT & BOTTOM MAP CONTROLS                                    */}
      {/* ------------------------------------------------------------- */}

      <div className="absolute left-4 top-4 z-30 flex gap-2">
        <button onClick={resetSelection} className="grid h-10 w-10 place-items-center rounded-md border border-slate-200 bg-white/90 text-slate-700 shadow-md backdrop-blur transition-colors hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800" title="Reset view">
          <RotateCcw className="h-4 w-4" />
        </button>
        <button onClick={() => setIsSettingsOpen(!isSettingsOpen)} className="grid h-10 w-10 place-items-center rounded-md border border-slate-200 bg-white/90 text-slate-700 shadow-md backdrop-blur transition-colors hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800" title="Map settings">
          <Settings className="h-4 w-4" />
        </button>
      </div>

      <div className={`absolute left-4 top-[62px] z-30 w-[260px] rounded-md border border-slate-200 bg-white/95 p-3 text-xs text-slate-900 shadow-xl backdrop-blur transition-all duration-300 dark:border-slate-700 dark:bg-slate-900/95 dark:text-white dark:shadow-[0_22px_55px_rgba(15,23,42,0.5)] ${isSettingsOpen ? 'opacity-100 scale-100' : 'pointer-events-none opacity-0 scale-95'}`}>
        <div className="mb-3 flex items-center justify-between">
          <span className="font-black uppercase tracking-widest text-slate-900 dark:text-white">Map Settings</span>
          <button onClick={() => setIsSettingsOpen(false)} className="text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors">Close</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => changeMapType('2d')} className={`rounded-md px-2 py-2 font-bold transition-colors ${mapType === '2d' ? 'bg-amber-400 text-slate-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}><MapIcon className="mx-auto mb-1 h-4 w-4" />2D</button>
          <button onClick={() => changeMapType('sat')} className={`rounded-md px-2 py-2 font-bold transition-colors ${mapType === 'sat' ? 'bg-amber-400 text-slate-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}><Globe className="mx-auto mb-1 h-4 w-4" />Sat</button>
          <button onClick={() => changeMapType('3d')} className={`rounded-md px-2 py-2 font-bold transition-colors ${mapType === '3d' ? 'bg-amber-400 text-slate-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}><Box className="mx-auto mb-1 h-4 w-4" />3D</button>
        </div>
        <button onClick={toggleTheme} className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-slate-100 px-3 py-2 font-bold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors">
          {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
          {isDarkMode ? 'Light App Mode' : 'Dark App Mode'}
        </button>
        <button onClick={fitToDeviceBounds} className="mt-2 w-full rounded-md bg-slate-900 px-3 py-2 font-bold text-white hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 transition-colors">Fit All Lanterns</button>
      </div>

      <div className="absolute bottom-8 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center pointer-events-auto" onMouseEnter={() => setIsLayerMenuOpen(true)} onMouseLeave={() => setIsLayerMenuOpen(false)}>
        <div className={`absolute bottom-full mb-3 flex w-44 flex-col gap-1 rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-xl backdrop-blur transition-all duration-200 dark:border-slate-700 dark:bg-slate-900/95 ${isLayerMenuOpen ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'}`}>
          <button onClick={() => setViewMode('dots')} className={`flex w-full items-center justify-start gap-3 rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${viewMode === 'dots' ? 'bg-amber-400 text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><MapPin className="h-4 w-4" /> Nodes</button>
          <button onClick={() => setViewMode('clusters')} className={`flex w-full items-center justify-start gap-3 rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${viewMode === 'clusters' ? 'bg-amber-400 text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Target className="h-4 w-4" /> Clusters</button>
          <button onClick={() => setViewMode('heatmap')} className={`flex w-full items-center justify-start gap-3 rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${viewMode === 'heatmap' ? 'bg-amber-400 text-slate-900' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Flame className="h-4 w-4" /> Heatmap</button>
        </div>
        <button className="flex h-11 items-center justify-center gap-2 rounded-full border border-slate-200 bg-white/95 px-5 text-sm font-bold text-slate-800 shadow-lg backdrop-blur hover:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-white dark:hover:bg-slate-800 transition-colors">
          <Layers className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          Map Layers
          <ChevronUp className={`h-4 w-4 text-slate-400 transition-transform ${isLayerMenuOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <div className="absolute bottom-8 left-[64px] z-20 hidden grid-cols-4 gap-2 lg:grid transition-all duration-300">
        <div className="rounded-md border border-slate-200 bg-white/90 px-3 py-2 text-slate-900 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-white transition-colors">
          <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Zones</div>
          <div className="text-lg font-black">{parliaments.length}</div>
        </div>
        <div className="rounded-md border border-slate-200 bg-white/90 px-3 py-2 text-slate-900 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-white transition-colors">
          <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Nodes</div>
          <div className="text-lg font-black text-amber-600 dark:text-amber-500">{visibleLanterns.length}</div>
        </div>
        <div className="rounded-md border border-slate-200 bg-white/90 px-3 py-2 text-slate-900 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-white transition-colors">
          <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">ON</div>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-500">{visibleOnlineCount}</div>
        </div>
        <div className="rounded-md border border-slate-200 bg-white/90 px-3 py-2 text-slate-900 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-white transition-colors">
          <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">OFF</div>
          <div className="text-lg font-black text-red-600 dark:text-red-500">{alertCount}</div>
        </div>
      </div>

      {dataError && (
        <div className="absolute left-4 top-[360px] z-30 max-w-[300px] rounded border border-rose-400 bg-rose-50 p-3 text-xs text-rose-900 shadow-lg dark:border-rose-500/50 dark:bg-rose-950/80 dark:text-rose-200 transition-colors">
          Node API failed: {dataError}
        </div>
      )}

      {selectedNode && <NodeDetails node={selectedNode} onClose={() => setSelectedNode(null)} />}
    </div>
  );
}