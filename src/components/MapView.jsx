// src/components/MapView.jsx
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Map, { Source, Layer, Marker, Popup, NavigationControl } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  Activity, ChevronRight, ChevronUp, Flame, Layers, 
  LocateFixed, MapPin, Network, RotateCcw, Search, Target, Zap, 
  PanelLeftClose, PanelLeftOpen, Settings, Sun, Moon, Map as MapIcon, Globe, Box
} from 'lucide-react';
import { deviceApi } from '../services/api';
import { useUiStore } from '../store';
import NodeDetails from './NodeDetails';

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
  satellite: "mapbox://styles/mapbox/satellite-streets-v12"
};

const KL_CENTER = { longitude: 101.6869, latitude: 3.1390, zoom: 11, pitch: 0, bearing: 0 };
const ACTIVE_STATUSES = new Set(['online', 'commissioned', 'active']);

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

const isDeviceActive = (device) => ACTIVE_STATUSES.has(String(device?.status || '').toLowerCase());

const getDevicePower = (device) => {
  const power = Number(device?.power_consumption ?? device?.active_power ?? device?.powerW ?? device?.power_w);
  return Number.isFinite(power) ? power : 0;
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

// -------------------------------------------------------------
// MAIN COMPONENT
// -------------------------------------------------------------
export default function MapView() {
  const mapRef = useRef();
  const hasAutoFittedNodes = useRef(false);
  const appSidebarOpen = useUiStore((state) => state.sidebarOpen);

  const [lanterns, setLanterns] = useState([]);
  const [geoJsonData, setGeoJsonData] = useState(null);
  const [selectedParliament, setSelectedParliament] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  // UI States
  const [viewMode, setViewMode] = useState('dots'); 
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [popupInfo, setPopupInfo] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);

  // Settings States
  const [isDarkMode, setIsDarkMode] = useState(true); 
  const [mapType, setMapType] = useState('2d'); 

  // Dynamic Theme Styling Variables
  const theme = {
    bgApp: isDarkMode ? 'bg-slate-900' : 'bg-slate-100',
    bgGlass: isDarkMode ? 'bg-slate-950/90 border-white/10 shadow-cyan-950/40' : 'bg-white/95 border-slate-200 shadow-slate-300/50',
    bgHeader: isDarkMode ? 'bg-slate-900/70 border-white/10' : 'bg-slate-50 border-slate-200',
    bgItem: isDarkMode ? 'bg-white/[0.04] border-white/10 hover:border-white/20 hover:bg-white/[0.07]' : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50',
    bgActive: isDarkMode ? 'border-cyan-300/70 bg-cyan-400/15 shadow-lg shadow-cyan-950/30' : 'border-cyan-500 bg-cyan-50 shadow-lg shadow-cyan-200/50',
    bgInput: isDarkMode ? 'bg-slate-900/80 border-white/10 focus:border-cyan-400/60' : 'bg-white border-slate-200 focus:border-cyan-500',
    textPrimary: isDarkMode ? 'text-white' : 'text-slate-900',
    textSecondary: isDarkMode ? 'text-slate-400' : 'text-slate-500',
    textHighlight: isDarkMode ? 'text-cyan-300' : 'text-cyan-600',
  };

  const currentMapStyle = mapType === 'sat' 
    ? MAP_STYLES.satellite 
    : (isDarkMode ? MAP_STYLES.dark : MAP_STYLES.light);

  useEffect(() => {
    const loadData = async () => {
      try {
        const baseUrl = import.meta.env.BASE_URL || '/';
        const [geoRes, geoResAlt, lanternData] = await Promise.allSettled([
          fetch(`${baseUrl.replace(/\/$/, '')}/data/kuala-lumpur-parlimen.geojson`),
          fetch(`${baseUrl.replace(/\/$/, '')}/data/Kuala_Lumpur_parlimen.geojson`),
          deviceApi.listAll()
        ]);

        if (geoRes.status === 'fulfilled' && geoRes.value.ok) setGeoJsonData(await geoRes.value.json());
        else if (geoResAlt.status === 'fulfilled' && geoResAlt.value.ok) setGeoJsonData(await geoResAlt.value.json());
        
        if (lanternData.status === 'fulfilled') {
          const rows = Array.isArray(lanternData.value) ? lanternData.value : [];
          setLanterns(withDisplayPositions(rows));
        }
      } catch (error) { console.error("Data Fetch Error:", error); }
    };
    loadData();
  }, []);

  useEffect(() => {
    const resizeMap = () => mapRef.current?.resize?.();

    resizeMap();
    const animationFrame = requestAnimationFrame(resizeMap);
    const shortTimer = window.setTimeout(resizeMap, 120);
    const longTimer = window.setTimeout(resizeMap, 320);

    return () => {
      cancelAnimationFrame(animationFrame);
      window.clearTimeout(shortTimer);
      window.clearTimeout(longTimer);
    };
  }, [appSidebarOpen]);

  const parliaments = useMemo(() => {
    if (!geoJsonData?.features) return [];
    return geoJsonData.features.map((feature) => {
      const name = getParliamentName(feature);
      const key = normalizeName(name);
      
      const bbox = calculateBBox(feature);
      const nodes = lanterns.filter((l) => isLanternInsideFeature(l, feature));
      
      const online = nodes.filter(isDeviceActive).length;
      const power = nodes.reduce((t, l) => t + getDevicePower(l), 0);

      return { key, name, color: PARLIAMENT_COLORS[key] || '#3388ff', feature, bbox, nodes, nodeCount: nodes.length, online, offline: Math.max(nodes.length - online, 0), power };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [geoJsonData, lanterns]);

  const selectedParliamentData = useMemo(() => parliaments.find((p) => p.key === selectedParliament) || null, [parliaments, selectedParliament]);
  const filteredParliaments = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return parliaments;
    return parliaments.filter((p) => p.name.toLowerCase().includes(query));
  }, [parliaments, searchQuery]);

  const visibleLanterns = selectedParliamentData?.nodes || lanterns;
  const deviceBounds = useMemo(() => getDeviceBounds(lanterns), [lanterns]);

  const fitToDeviceBounds = useCallback((duration = 900) => {
    if (!mapRef.current || !deviceBounds) return;
    mapRef.current.fitBounds(deviceBounds, {
      padding: { top: 80, bottom: 120, left: isSidebarOpen ? 470 : 80, right: 90 },
      duration,
      maxZoom: 17,
    });
  }, [deviceBounds, isSidebarOpen]);

  useEffect(() => {
    if (!deviceBounds || hasAutoFittedNodes.current) return;
    hasAutoFittedNodes.current = true;
    const timer = window.setTimeout(() => fitToDeviceBounds(900), 250);
    return () => window.clearTimeout(timer);
  }, [deviceBounds, fitToDeviceBounds]);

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
            fillOpacity: isSelected ? 0.25 : (isDimmed ? 0.05 : 0.10),
            lineOpacity: isDimmed ? 0.3 : 1.0,
            weight: isSelected ? 3 : 2
          }
        };
      })
    };
  }, [geoJsonData, selectedParliament]);

  const selectParliament = (parliament) => {
    setSelectedParliament(parliament.key);
    if (window.innerWidth < 768) setIsSidebarOpen(false); 
    
    if (mapRef.current && parliament.bbox) {
      mapRef.current.fitBounds(parliament.bbox, {
        padding: { top: 50, bottom: 50, left: isSidebarOpen ? 450 : 50, right: 50 },
        duration: 1200
      });
    }
  };

  const resetSelection = () => {
    setSelectedParliament(null);
    setPopupInfo(null);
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
    <div className={`relative w-full h-full overflow-hidden rounded-2xl flex transition-colors duration-500 ${theme.bgApp}`}>
      
      <div className="absolute inset-0 z-[0] bg-slate-900">
        <Map
          ref={mapRef}
          initialViewState={KL_CENTER}
          mapStyle={currentMapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          interactiveLayerIds={['parliament-fill']}
          style={{ width: '100%', height: '100%' }}
          onLoad={() => {
            mapRef.current?.resize?.();
            fitToDeviceBounds(0);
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
          <NavigationControl position="bottom-right" />

          {mapType === '3d' && (
            <Layer
              id="3d-buildings"
              source="composite"
              source-layer="building"
              filter={['==', 'extrude', 'true']}
              type="fill-extrusion"
              minzoom={14}
              paint={{
                'fill-extrusion-color': isDarkMode ? '#1e293b' : '#e2e8f0',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'min_height'],
                'fill-extrusion-opacity': 0.8
              }}
            />
          )}

          {styledGeoJsonData && (
            <Source id="parliaments" type="geojson" data={styledGeoJsonData}>
              <Layer id="parliament-fill" type="fill" paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'fillOpacity'] }} />
              <Layer id="parliament-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-opacity': ['get', 'lineOpacity'], 'line-width': ['get', 'weight'] }} />
            </Source>
          )}

          {viewMode === 'heatmap' && (
            <Source id="lanterns-heatmap" type="geojson" data={lanternsGeoJson}>
              <Layer
                id="heatmap-layer"
                type="heatmap"
                paint={{
                  'heatmap-weight': ['interpolate', ['linear'], ['get', 'power'], 0, 0, 150, 1],
                  'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 3],
                  'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(33,102,172,0)', 0.2, 'rgb(103,169,207)', 0.4, 'rgb(209,229,240)', 0.6, 'rgb(253,219,199)', 0.8, 'rgb(239,138,98)', 1, 'rgb(178,24,43)'],
                  'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 11, 15, 15, 40],
                  'heatmap-opacity': 0.8
                }}
              />
            </Source>
          )}

          {viewMode === 'clusters' && (
            <Source id="lanterns-cluster" type="geojson" data={lanternsGeoJson} cluster={true} clusterMaxZoom={14} clusterRadius={50}>
              <Layer id="clusters" type="circle" filter={['has', 'point_count']} paint={{ 'circle-color': ['step', ['get', 'point_count'], '#06b6d4', 10, '#3b82f6', 30, '#8b5cf6'], 'circle-radius': ['step', ['get', 'point_count'], 15, 10, 20, 30, 25], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' }} />
              <Layer id="cluster-count" type="symbol" filter={['has', 'point_count']} layout={{ 'text-field': '{point_count_abbreviated}', 'text-size': 12, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] }} paint={{ 'text-color': '#ffffff' }} />
              <Layer id="unclustered-point" type="circle" filter={['!', ['has', 'point_count']]} paint={{ 'circle-color': '#22d3ee', 'circle-radius': 6, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' }} />
            </Source>
          )}

          {viewMode === 'dots' && visibleLanterns.map((l, i) => {
             const pos = getLanternPosition(l);
             if (!pos) return null;
             return (
              <Marker key={l.id || l.lantern_id || l.eui64 || i} longitude={pos[0]} latitude={pos[1]} anchor="center" onClick={e => { e.originalEvent.stopPropagation(); setSelectedNode(l); }}>
                <div style={{ position: 'relative', display: 'flex', height: '16px', width: '16px', cursor: 'pointer' }}>
                  <span style={{ position: 'absolute', display: 'inline-flex', height: '100%', width: '100%', borderRadius: '9999px', backgroundColor: '#22d3ee', opacity: 0.75, animation: 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite' }}></span>
                  <span style={{ position: 'relative', display: 'inline-flex', borderRadius: '9999px', height: '16px', width: '16px', backgroundColor: '#06b6d4', boxShadow: '0 0 10px #06b6d4' }}></span>
                </div>
              </Marker>
             );
          })}

          {popupInfo && (
            <Popup longitude={getLanternPosition(popupInfo)[0]} latitude={getLanternPosition(popupInfo)[1]} anchor="bottom" onClose={() => setPopupInfo(null)} closeOnClick={false} className="custom-map-popup" maxWidth="450px">
              <div className="text-slate-800 text-xs font-sans rounded-lg pt-2 pb-1 px-1">
                <div className="flex justify-between items-center border-b border-slate-200 pb-3 mb-3">
                  <h3 className="text-base font-bold text-slate-900">{popupInfo.eui64 || popupInfo.lantern_id || popupInfo.id || 'Unknown'}</h3>
                  <div className={`px-3 py-1 rounded-full text-[10px] uppercase font-bold flex items-center gap-1.5 ${isDeviceActive(popupInfo) ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
                    <span className={`w-2 h-2 rounded-full ${isDeviceActive(popupInfo) ? 'bg-green-500' : 'bg-slate-400'}`}></span>
                    {popupInfo.status || 'Unknown'}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 mb-4">
                  <div className="flex gap-1"><span className="text-slate-500 w-24">Type:</span> <strong className="text-slate-800">{popupInfo.type || 'Node-FTD'}</strong></div>
                  <div className="flex gap-1"><span className="text-slate-500 w-24">Group:</span> <strong className="text-slate-800">{popupInfo.group_id || '-'}</strong></div>
                  <div className="flex gap-1"><span className="text-slate-500 w-24">OTBR:</span> <strong className="text-slate-800">{popupInfo.otbr_id || '-'}</strong></div>
                  <div className="flex gap-1"><span className="text-slate-500 w-24">Lantern:</span> <strong className="text-green-600">{popupInfo.lantern_id || '-'}</strong></div>
                </div>
                <table className="w-full text-center border-collapse border border-slate-200">
                  <thead className="bg-slate-50 text-[10px] text-slate-500">
                    <tr><th className="border border-slate-200 p-1.5 font-semibold">VOLTAGE (V)</th><th className="border border-slate-200 p-1.5 font-semibold">POWER (W)</th><th className="border border-slate-200 p-1.5 font-semibold">DIMMING</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-200 p-1.5">{popupInfo.voltage || '234.41'}</td>
                      <td className="border border-slate-200 p-1.5">{getDevicePower(popupInfo) || '-'}</td>
                      <td className="border border-slate-200 p-1.5">{popupInfo.brightness ? `${popupInfo.brightness}%` : '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Popup>
          )}
        </Map>
      </div>

      {/* Floating Button to Re-Open Sidebar */}
      <button onClick={() => setIsSidebarOpen(true)} className={`absolute top-6 left-0 z-20 flex h-10 w-12 items-center justify-center rounded-r-xl border border-l-0 ${theme.bgGlass} ${theme.textPrimary} backdrop-blur-md transition-all duration-500 hover:text-cyan-500 ${isSidebarOpen ? '-translate-x-full opacity-0 pointer-events-none' : 'translate-x-0 opacity-100 pointer-events-auto'}`} title="Show Grid">
        <PanelLeftOpen className="h-5 w-5" />
      </button>

      {/* Collapsible Sidebar */}
      <div className={`absolute inset-y-4 left-4 z-10 w-[420px] max-w-[calc(100vw-2rem)] transition-transform duration-500 ease-in-out pointer-events-none flex flex-col ${isSidebarOpen ? 'translate-x-0' : '-translate-x-[110%]'}`}>
        <div className={`flex-1 flex flex-col overflow-hidden rounded-2xl border ${theme.bgGlass} backdrop-blur-xl pointer-events-auto transition-colors duration-500`}>
          <div className={`border-b ${theme.bgHeader} p-5 shrink-0 transition-colors duration-500`}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className={`mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] ${theme.textHighlight}`}><Network className="h-4 w-4" /> KL Parliament Grid</div>
                <h2 className={`text-xl font-semibold ${theme.textPrimary}`}>Lantern Node Explorer</h2>
              </div>
              <div className="flex gap-2">
                <button onClick={resetSelection} className={`grid h-8 w-8 place-items-center rounded-lg border ${theme.bgItem} ${theme.textSecondary} transition hover:text-cyan-500`} title="Reset view"><RotateCcw className="h-3.5 w-3.5" /></button>
                <button onClick={() => setIsSidebarOpen(false)} className={`grid h-8 w-8 place-items-center rounded-lg border ${theme.bgItem} ${theme.textSecondary} transition hover:text-cyan-500`} title="Hide Grid"><PanelLeftClose className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <div className={`rounded-xl border p-3 ${theme.bgItem}`}><div className={`flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide ${theme.textSecondary}`}><Layers className="h-3.5 w-3.5" /> Areas</div><div className={`mt-1 text-2xl font-bold ${theme.textPrimary}`}>{parliaments.length}</div></div>
              <div className={`rounded-xl border p-3 ${theme.bgItem}`}><div className={`flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide ${theme.textSecondary}`}><MapPin className="h-3.5 w-3.5" /> Nodes</div><div className={`mt-1 text-2xl font-bold ${theme.textHighlight}`}>{visibleLanterns.length}</div></div>
              <div className={`rounded-xl border p-3 ${theme.bgItem}`}><div className={`flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide ${theme.textSecondary}`}><Zap className="h-3.5 w-3.5" /> Active</div><div className="mt-1 text-2xl font-bold text-emerald-500">{visibleLanterns.filter(isDeviceActive).length}</div></div>
            </div>
          </div>

          <div className={`border-b ${theme.bgHeader} p-4 shrink-0 transition-colors duration-500`}>
            <div className="relative">
              <Search className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${theme.textSecondary}`} />
              <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search parliament" className={`h-11 w-full rounded-xl border pl-10 pr-3 text-sm outline-none transition ${theme.bgInput} ${theme.textPrimary} placeholder:${theme.textSecondary}`} />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 min-h-0 custom-scrollbar">
            <div className="space-y-2">
              {filteredParliaments.map((parliament) => {
                const active = selectedParliament === parliament.key;
                return (
                  <button key={parliament.key} onClick={() => selectParliament(parliament)} className={`w-full rounded-xl border p-3 text-left transition ${active ? theme.bgActive : theme.bgItem}`}>
                    <div className="flex items-center gap-3">
                      <span className="h-9 w-1.5 rounded-full shrink-0" style={{ backgroundColor: parliament.color }} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-semibold ${theme.textPrimary}`}>{parliament.name}</span>
                        <span className={`mt-1 flex items-center gap-3 text-xs ${theme.textSecondary}`}>
                          <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {parliament.nodeCount}</span>
                          <span className="inline-flex items-center gap-1"><Activity className="h-3 w-3" /> {parliament.online}</span>
                        </span>
                      </span>
                      <ChevronRight className={`h-4 w-4 shrink-0 transition ${active ? theme.textHighlight : theme.textSecondary}`} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`border-t ${theme.bgHeader} p-4 shrink-0 transition-colors duration-500`}>
            {selectedParliamentData ? (
              <div className={`rounded-xl border p-4 ${theme.bgActive}`}>
                <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] ${theme.textHighlight}`}><LocateFixed className="h-4 w-4" /> Focused Area</div>
                <div className={`mt-2 text-lg font-bold ${theme.textPrimary}`}>{selectedParliamentData.name}</div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className={`rounded-lg border p-2 ${theme.bgItem}`}><div className={`text-lg font-bold ${theme.textPrimary}`}>{selectedParliamentData.nodeCount}</div><div className={`text-[11px] ${theme.textSecondary}`}>nodes</div></div>
                  <div className={`rounded-lg border p-2 ${theme.bgItem}`}><div className="text-lg font-bold text-emerald-500">{selectedParliamentData.online}</div><div className={`text-[11px] ${theme.textSecondary}`}>online</div></div>
                  <div className={`rounded-lg border p-2 ${theme.bgItem}`}><div className="text-lg font-bold text-amber-500">{selectedParliamentData.power.toFixed(0)}</div><div className={`text-[11px] ${theme.textSecondary}`}>watts</div></div>
                </div>
              </div>
            ) : (
              <div className={`rounded-xl border p-4 text-sm ${theme.bgItem} ${theme.textSecondary}`}>Select a parliament to zoom into its boundary.</div>
            )}
          </div>
        </div>
      </div>

      {/* Settings & Theme Toggles (Top Right) */}
      <div className="absolute top-6 right-6 z-20 flex gap-3 pointer-events-none">
        <button 
          onClick={() => setIsDarkMode(!isDarkMode)} 
          className={`flex h-12 w-12 items-center justify-center rounded-xl border ${theme.bgGlass} ${theme.textPrimary} shadow-xl backdrop-blur-md transition-all hover:scale-105 pointer-events-auto`}
          title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {isDarkMode ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5 text-cyan-500" />}
        </button>

        <div className="relative pointer-events-auto">
          <button 
            onClick={() => setIsSettingsOpen(!isSettingsOpen)} 
            className={`flex h-12 w-12 items-center justify-center rounded-xl border ${theme.bgGlass} ${theme.textPrimary} shadow-xl backdrop-blur-md transition-all hover:scale-105`}
            title="Map Settings"
          >
            <Settings className={`h-5 w-5 transition-transform duration-500 ${isSettingsOpen ? 'rotate-90 text-cyan-500' : ''}`} />
          </button>

          <div className={`absolute top-14 right-0 w-[320px] max-h-[calc(100vh-8rem)] flex flex-col overflow-hidden rounded-2xl border ${theme.bgGlass} shadow-2xl backdrop-blur-xl transition-all duration-300 origin-top-right ${isSettingsOpen ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none invisible'}`}>
            <div className="p-5 shrink-0 border-b border-slate-200/10">
              <h3 className={`text-sm font-bold uppercase tracking-wider mb-5 flex items-center gap-2 ${theme.textPrimary}`}>
                <Settings className="w-4 h-4 text-cyan-500" /> Map Settings
              </h3>
              
              <div>
                <label className={`text-[10px] font-bold mb-3 block uppercase tracking-widest ${theme.textSecondary}`}>Base Map View</label>
                <div className={`flex items-center justify-between rounded-xl border p-1 ${theme.bgItem}`}>
                  <button onClick={() => changeMapType('2d')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${mapType === '2d' ? `${isDarkMode ? 'bg-slate-700 text-white' : 'bg-white text-slate-800 shadow-sm'}` : theme.textSecondary}`}><MapIcon className="w-3.5 h-3.5"/> 2D</button>
                  <button onClick={() => changeMapType('sat')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${mapType === 'sat' ? `${isDarkMode ? 'bg-slate-700 text-white' : 'bg-white text-slate-800 shadow-sm'}` : theme.textSecondary}`}><Globe className="w-3.5 h-3.5"/> Sat</button>
                  <button onClick={() => changeMapType('3d')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all ${mapType === '3d' ? `${isDarkMode ? 'bg-slate-700 text-white' : 'bg-white text-slate-800 shadow-sm'}` : theme.textSecondary}`}><Box className="w-3.5 h-3.5"/> 3D</button>
                </div>
              </div>
            </div>

            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-4 pb-2 shrink-0"><label className={`text-[10px] font-bold block uppercase tracking-widest ${theme.textSecondary} flex items-center gap-1.5`}><Layers className="h-3.5 w-3.5" /> Color Key Boundaries</label></div>
              <div className={`overflow-y-auto px-5 pb-5 pt-2 custom-scrollbar ${theme.textSecondary}`}>
                <div className="space-y-3">
                  {parliaments.map((parliament) => (
                    <div key={parliament.key} className="flex items-center justify-between gap-3 group">
                      <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: parliament.color }} /><span className={`text-xs truncate transition-colors group-hover:${theme.textPrimary}`}>{parliament.name}</span></span>
                      <span className="text-xs font-medium opacity-50">{parliament.nodeCount}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Map Layers Pill */}
      <div className="absolute bottom-8 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center pointer-events-auto" onMouseEnter={() => setIsLayerMenuOpen(true)} onMouseLeave={() => setIsLayerMenuOpen(false)}>
        <div className={`absolute bottom-full mb-3 flex flex-col gap-2 rounded-2xl border ${theme.bgGlass} p-2 shadow-2xl backdrop-blur-xl transition-all duration-300 origin-bottom ${isLayerMenuOpen ? 'scale-100 opacity-100 pointer-events-auto' : 'scale-95 opacity-0 pointer-events-none invisible'}`}>
          <button onClick={() => setViewMode('dots')} className={`flex w-44 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all ${viewMode === 'dots' ? 'bg-cyan-500 text-white shadow-md' : `${theme.textSecondary} hover:${theme.textPrimary} hover:bg-slate-500/10`}`}><MapPin className="h-4 w-4" /> Standard Dots</button>
          <button onClick={() => setViewMode('clusters')} className={`flex w-44 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all ${viewMode === 'clusters' ? 'bg-cyan-500 text-white shadow-md' : `${theme.textSecondary} hover:${theme.textPrimary} hover:bg-slate-500/10`}`}><Target className="h-4 w-4" /> Density Clusters</button>
          <button onClick={() => setViewMode('heatmap')} className={`flex w-44 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all ${viewMode === 'heatmap' ? 'bg-cyan-500 text-white shadow-md' : `${theme.textSecondary} hover:${theme.textPrimary} hover:bg-slate-500/10`}`}><Flame className="h-4 w-4" /> Power Heatmap</button>
        </div>
        <button className={`flex h-12 items-center justify-center gap-2 rounded-full border ${theme.bgGlass} px-6 text-sm font-semibold ${theme.textPrimary} shadow-2xl backdrop-blur-md transition-all`}>
          <Layers className="h-4 w-4 text-cyan-500" /> <span>Map Layers</span> <ChevronUp className={`h-4 w-4 ${theme.textSecondary} transition-transform duration-300 ${isLayerMenuOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* Node Details Panel */}
      {selectedNode && <NodeDetails node={selectedNode} onClose={() => setSelectedNode(null)} />}
    </div>
  );
}
