export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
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
  zoom: 11.15,
  pitch: 54,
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
];

export const ISSUE_AREA_TYPE_FILTERS = [
  { key: 'all', label: 'All issues', state: null, color: '#facc15' },
  { key: 'critical', label: 'Critical', state: 'CRITICAL', color: '#7f1d1d' },
  { key: 'lanternFault', label: 'Lantern fault', state: 'LANTERN_FAULT', color: '#ef4444' },
  { key: 'supplyFault', label: 'Supply fault', state: 'SUPPLY_FAULT', color: '#2563eb' },
];

export const LANTERN_INTERACTION_LAYER_IDS = [
  'lantern-glow-inner',
  'lantern-glow-outer',
  'lantern-3d-base',
  'lantern-3d-pole',
  'lantern-3d-top-collar',
  'lantern-3d-arm',
  'lantern-3d-lamp-head',
  'lantern-3d-lamp-glass',
];
