// Paint expressions for the physical 3D lantern model. Shared by the live map
// and the historical timeline so a lantern is painted the same way whichever
// view is showing it.
export const LANTERN_3D_POLE_COLOR = [
  'match', ['get', 'state'],
  'OFFLINE', '#e0f2fe',
  'UNKNOWN', '#e0f2fe',
  'OFF', '#475569',
  '#94a3b8',
];

export const LANTERN_3D_HEAD_COLOR = [
  'match', ['get', 'state'],
  'ON', '#d4d4d4',
  'DIM', '#a3a3a3',
  'CRITICAL', '#e11d48',
  'LANTERN_FAULT', '#e11d48',
  'SUPPLY_FAULT', '#2563eb',
  'DAY_BURNER', '#ea580c',
  'NODE_FAULT', '#9333ea',
  'SENSOR_FAULT', '#ca8a04',
  'BLACKOUT', '#7c3aed',
  'ASSET_FAULT', '#db2777',
  'PENDING_CONFIRMATION', '#d97706',
  'INCOMPLETE_TELEMETRY', '#64748b',
  'OFF', '#64748b',
  'OFFLINE', '#94a3b8',
  'UNKNOWN', '#94a3b8',
  '#64748b',
];

export const LANTERN_3D_GLASS_COLOR = [
  'match', ['get', 'state'],
  'ON', '#fff7cc',
  'DIM', '#fde68a',
  'CRITICAL', '#ff334e',
  'LANTERN_FAULT', '#ff4d61',
  'SUPPLY_FAULT', '#60a5fa',
  'DAY_BURNER', '#fb923c',
  'NODE_FAULT', '#c084fc',
  'SENSOR_FAULT', '#fde047',
  'BLACKOUT', '#a78bfa',
  'ASSET_FAULT', '#f472b6',
  'PENDING_CONFIRMATION', '#fcd34d',
  'INCOMPLETE_TELEMETRY', '#94a3b8',
  'OFF', '#cbd5e1',
  'OFFLINE', '#f1f5f9',
  'UNKNOWN', '#f1f5f9',
  '#cbd5e1',
];
