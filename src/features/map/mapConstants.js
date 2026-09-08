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

// Live-map fault taxonomy.
//
// An operator works the live map by what has to be dispatched, not by which
// rule fired. Everything that is the site's infrastructure rather than the
// lantern itself collapses into one Site issue category, painted one colour
// everywhere it appears (panel row, legend, markers, 3D poles, hex columns).
// The individual rule ids are still on the lantern's own card and in the
// statistics page — this is a presentation grouping, never a classification.
export const SITE_ISSUE_STATE = 'SITE_ISSUE';
export const SITE_ISSUE_STATES = Object.freeze([
  'CRITICAL', // R12 power loss
  'BLACKOUT', // R13 area blackout
  'ASSET_FAULT', // R14 asset event: impact, free fall, pole leaning
  'SUPPLY_FAULT', // R10 / R11 under- and over-voltage
]);
export const SITE_ISSUE_COLOR = '#ff334e';
export const SITE_ISSUE_LABEL = 'Site issue';
export const isSiteIssueState = (state) => SITE_ISSUE_STATES.includes(state);

// R05 / R06 / R07 are controller and sensor diagnostics, not a dispatch
// category: nobody is sent out for a GPS time fix. They stay out of the live
// map's legend, filters and summary; the statistics page still reports them.
export const LIVE_MAP_DIAGNOSTIC_STATES = Object.freeze(['NODE_FAULT', 'SENSOR_FAULT']);

// The three fault buckets the live map presents, in priority order. This is
// what the sidebar's ISSUES tile expands into and filters by.
export const ISSUE_STATUS_BUCKETS = Object.freeze([
  SITE_ISSUE_STATE,
  'LANTERN_FAULT',
  'DAY_BURNER',
]);

// One place that knows how a Site issue count is assembled, so the summary
// panel, the sidebar tile and the hex tooltip can never drift apart.
export const countSiteIssues = (stats = {}) => (
  Number(stats.critical || 0)
  + Number(stats.blackoutLanterns || 0)
  + Number(stats.assetFault || 0)
  + Number(stats.supplyFault || 0)
);

// Collapses a lantern state onto the bucket the live map presents it under.
export const toLiveMapStatusBucket = (state) => (
  isSiteIssueState(state) ? SITE_ISSUE_STATE : state
);

// Operational Map status model.
//
// The map presents exactly three statuses, and nothing else:
//
//   ON     yellow  -- lit, including dimmed output
//   OFF    blue    -- not lit, or not reporting
//   FAULT  red     -- any condition the rule engine counts as an issue
//
// OFFLINE is deliberately NOT one of them. A silent lantern is presented as
// OFF: connectivity is a property of the radio, not an operational condition
// of the street, and a third grey population on the map buried both of the
// ones an operator acts on. The real ONLINE/OFFLINE state and its last_seen
// timestamp stay on the lantern's own detail card, which is where the
// question "is this reading current?" is actually asked.
//
// Everything that is neither lit nor a counted fault -- OFF, OFFLINE,
// UNKNOWN, PENDING_CONFIRMATION (a fault not yet confirmed) and
// INCOMPLETE_TELEMETRY -- resolves to OFF, so the three statuses partition
// every lantern with no default bucket left over.
export const OPERATIONAL_STATUS_ON = 'ON';
export const OPERATIONAL_STATUS_OFF = 'OFF';
export const OPERATIONAL_STATUS_FAULT = 'FAULT';
export const OPERATIONAL_STATUSES = Object.freeze([
  OPERATIONAL_STATUS_ON,
  OPERATIONAL_STATUS_OFF,
  OPERATIONAL_STATUS_FAULT,
]);

const LIT_STATES = Object.freeze(['ON', 'DIM']);
const FAULT_STATE_SET = new Set(FAULT_ISSUE_STATES);

// FAULT is defined by FAULT_ISSUE_STATES -- the same set `issues` is counted
// from -- so a red lantern on the map and the ISSUES figure beside it can
// never disagree about which lanterns are faulty.
export const toOperationalStatus = (state) => {
  if (LIT_STATES.includes(state)) return OPERATIONAL_STATUS_ON;
  if (FAULT_STATE_SET.has(state)) return OPERATIONAL_STATUS_FAULT;
  return OPERATIONAL_STATUS_OFF;
};

// ON / OFF / FAULT partition every lantern, so OFF is derived as the remainder
// rather than kept as its own counter. That is what makes the three figures on
// an area row add up to its lantern count no matter which of the several
// sources supplied them -- the city breakdown, a scoped detail snapshot, or a
// pass over device rows -- and it is why folding OFFLINE into OFF needed no
// per-source arithmetic. `on` is lit (on + dim) and `issues` is the
// FAULT_ISSUE_STATES count toOperationalStatus also calls FAULT.
export const countOperationalOff = (stats = {}) => Math.max(
  0,
  Number(stats.total || 0) - Number(stats.on || 0) - Number(stats.issues || 0),
);

// The connectivity statuses OFFLINE removal folded into OFF. Kept named so the
// places that still have to know a lantern is silent -- the detail card, the
// list badge it feeds -- can say so explicitly.
export const CONNECTIVITY_ONLY_STATES = Object.freeze(['OFFLINE', 'UNKNOWN']);
export const isConnectivityOnlyState = (state) => (
  CONNECTIVITY_ONLY_STATES.includes(state)
);

// `states` (when present) is the set this filter counts; `state` stays the
// single representative used for hex-column selection, so a Site issue filter
// still resolves to the CRITICAL column LIVE_HEX_COLUMN_STATES allows.
export const ISSUE_AREA_TYPE_FILTERS = [
  { key: 'all', label: 'All issues', state: null, color: '#facc15' },
  {
    key: 'siteIssue',
    label: SITE_ISSUE_LABEL,
    state: 'CRITICAL',
    states: SITE_ISSUE_STATES,
    color: SITE_ISSUE_COLOR,
  },
  { key: 'lanternFault', label: 'Lantern fault', state: 'LANTERN_FAULT', color: '#ff4d61' },
  { key: 'dayBurner', label: 'Day burner', state: 'DAY_BURNER', color: '#fb923c' },
];

// Querying a layer the style does not contain throws, so this list has to
// track the layers LanternLayers actually renders. `lantern-core` is the small
// crisp dot at the pole; its shadow is deliberately NOT here, because at
// shadow radius a click would land on whichever disc happened to overlap the
// pointer rather than the lantern aimed at.
export const LANTERN_INTERACTION_LAYER_IDS = [
  'lantern-core',
  // The overview fault marker covers its lantern's glow dot, so it has to be
  // clickable itself or a fault becomes unselectable at parliament zoom.
  'lantern-fault-overview-icon',
];
