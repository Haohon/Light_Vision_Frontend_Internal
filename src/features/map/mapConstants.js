export const MAPBOX_TOKEN = import.meta.env?.VITE_MAPBOX_TOKEN
  || 'pk.eyJ1Ijoic3RzLWxvbyIsImEiOiJjbTk0ZmRvb2kweG5wMmlwbnJ4cm9rdTJ5In0.EUtW2De7-joI4A08nUsk3A';

export const PARLIAMENT_COLORS = {
  KEPONG: '#e6194B',
  BATU: '#3cb44b',
  'WANGSA MAJU': '#ffe119',
  SEGAMBUT: '#4363d8',
  SETIAWANGSA: '#f58231',
  TITIWANGSA: '#911eb4',
  'BUKIT BINTANG': '#42d4f4',
  'LEMBAH PANTAI': '#f032e6',
  SEPUTEH: '#bfef45',
  CHERAS: '#fabed4',
  'BANDAR TUN RAZAK': '#469990',
};

export const VALID_PARLIAMENTS = Object.keys(PARLIAMENT_COLORS);

const PARLIAMENT_ALIASES = {
  'BUKIT BINTANG 2': 'BUKIT BINTANG',
};

export const canonicalizeParliamentName = (value = '') => {
  const normalized = String(value || '')
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return PARLIAMENT_ALIASES[normalized] || normalized;
};

export const getParliamentColor = (key) => (
  PARLIAMENT_COLORS[key] || PARLIAMENT_COLORS[VALID_PARLIAMENTS[0]]
);

export const MAP_STYLES = {
  dark: 'mapbox://styles/mapbox/dark-v11',
  light: 'mapbox://styles/mapbox/light-v11',
  satellite: 'mapbox://styles/mapbox/satellite-v9',
};

export const KL_CENTER = {
  longitude: 101.6869,
  latitude: 3.1390,
  zoom: 12.18,
  pitch: 58,
  bearing: -18,
};

// Physical pole geometry is only useful at close street level. Keep this
// separate from the wider overview threshold used by issue bars and history.
export const LIVE_3D_LANTERN_MIN_ZOOM = 18.5;

export const ISSUE_STATES = [
  'CRITICAL',
  'LANTERN_FAULT',
  'SUPPLY_FAULT',
  'OFFLINE',
];

export const FAULT_ISSUE_STATES = [
  'CRITICAL',
  'LANTERN_FAULT',
  'SUPPLY_FAULT',
  'DAY_BURNER',
  'NODE_FAULT',
  'SENSOR_FAULT',
  'BLACKOUT',
  'ASSET_FAULT',
];

// City-overview 3D hex columns are reserved for the highest-priority live
// condition. Other fault categories remain visible through their lantern
// symbols, filters, and summary counts without adding an extrusion column.
export const LIVE_HEX_COLUMN_STATES = Object.freeze(['CRITICAL']);

// Percentage of affected lanterns among all registered lanterns inside one
// hexagon. Keep the map renderer and density legend on this single rule.
export const ISSUE_DENSITY_BANDS = [
  { key: 'under-20', min: 0, maxExclusive: 20, color: '#916b00', label: '< 20%', legendHeight: 24 },
  { key: '20-49', min: 20, maxExclusive: 50, color: '#eab308', label: '20-49%', legendHeight: 34 },
  { key: '50-79', min: 50, maxExclusive: 80, color: '#f97316', label: '50-79%', legendHeight: 44 },
  { key: '80-plus', min: 80, maxExclusive: Infinity, color: '#ef4444', label: '≥ 80%', legendHeight: 54 },
];

export const getIssueDensityBand = (percentage) => {
  const value = Math.max(0, Number(percentage) || 0);
  return ISSUE_DENSITY_BANDS.find(({ min, maxExclusive }) => (
    value >= min && value < maxExclusive
  )) || ISSUE_DENSITY_BANDS[ISSUE_DENSITY_BANDS.length - 1];
};

export const ISSUE_AREA_TYPE_FILTERS = [
  { key: 'all', label: 'All issues', state: null, color: '#facc15' },
  { key: 'critical', label: 'Critical / power loss', state: 'CRITICAL', color: '#ff334e' },
  { key: 'lanternFault', label: 'Lantern fault', state: 'LANTERN_FAULT', color: '#ff4d61' },
  { key: 'supplyFault', label: 'Supply fault', state: 'SUPPLY_FAULT', color: '#60a5fa' },
  { key: 'dayBurner', label: 'Day burner', state: 'DAY_BURNER', color: '#fb923c' },
  { key: 'nodeFault', label: 'Node / timing fault', state: 'NODE_FAULT', color: '#c084fc' },
  { key: 'sensorFault', label: 'Sensor fault', state: 'SENSOR_FAULT', color: '#fde047' },
  { key: 'blackout', label: 'Blackout', state: 'BLACKOUT', color: '#a78bfa' },
  { key: 'assetFault', label: 'Asset event', state: 'ASSET_FAULT', color: '#f472b6' },
];

export const LANTERN_INTERACTION_LAYER_IDS = [
  'lantern-glow-inner',
  'lantern-offline-overview-dot',
  'offline-selection-highlight',
];
