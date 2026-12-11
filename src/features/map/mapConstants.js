export const MAPBOX_TOKEN =
  import.meta.env?.VITE_MAPBOX_TOKEN ||
  'pk.eyJ1Ijoic3RzLWxvbyIsImEiOiJjbTk0ZmRvb2kweG5wMmlwbnJ4cm9rdTJ5In0.EUtW2De7-joI4A08nUsk3A';

// Deep, even colours after the user's reference map (8 Dec 2026: "it is
// blended well"), in place of the old bright set (#e6194B, #ffe119,
// #bfef45...). No two parliaments that touch share a hue; the dark map
// draws them lighter (BoundaryLayers.jsx).
export const PARLIAMENT_COLORS = {
  KEPONG: '#d9a521',
  BATU: '#e57a1a',
  'WANGSA MAJU': '#6cc12c',
  SEGAMBUT: '#2d4fd0',
  SETIAWANGSA: '#3d9be9',
  TITIWANGSA: '#9b30d9',
  'BUKIT BINTANG': '#d1439b',
  'LEMBAH PANTAI': '#1fa2b6',
  SEPUTEH: '#cc4a1f',
  CHERAS: '#1f9d57',
  'BANDAR TUN RAZAK': '#a3174a',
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

export const getParliamentColor = (key) =>
  PARLIAMENT_COLORS[key] || PARLIAMENT_COLORS[VALID_PARLIAMENTS[0]];

// ONE Mapbox style for both themes, plus satellite.
//
// Light and dark used to be two different Mapbox styles, and switching theme
// swapped between them. That cannot be made fast: react-map-gl asks for a
// diffed setStyle, but Mapbox refuses to diff styles whose `sprite` URLs
// differ (dark-v11 vs light-v11) and falls back to a full reload -- new style
// JSON, new sprite, new glyphs, every source dropped and re-added, every tile
// re-rendered. Measured at roughly five seconds on a real connection.
//
// So the theme is applied as paint on one style instead (see
// BASEMAP_PALETTES), which the dark mode already did for most of what you
// see. A theme change is then a handful of setPaintProperty calls with no
// fetch and no source re-upload. Satellite is still a real style and still
// swaps, but that is an explicit choice rather than a toggle.
export const MAP_STYLES = {
  base: 'mapbox://styles/mapbox/dark-v11',
  satellite: 'mapbox://styles/mapbox/satellite-v9',
  // Standalone maps that never toggle theme (the inventory location picker)
  // still ask for a plain light style. The Live Map must not: see above.
  light: 'mapbox://styles/mapbox/light-v11',
};

// The basemap's own colours, per theme, applied over MAP_STYLES.base.
//
// Read against the layer ids the style actually has, taken from the
// published stylesheet rather than guessed. Guessing is what broke light
// mode: the ground layer in dark-v11 is a `background` layer whose id is
// "land", not "background", so painting "background" was a silent no-op and
// the map stayed dark under the few patches that did repaint.
//
// A theme does NOT have to name every layer. The palette pass restores each
// layer's published paint before applying a theme (see
// BASEMAP_PAINTED_PROPERTIES), so anything a theme leaves out falls back to
// the stylesheet's own value instead of keeping the other theme's. That is
// what lets `dark` list only the handful of overrides it has always applied
// and still come out pixel-identical, while `light` -- which has to recolour
// a dark stylesheet end to end -- names everything.
export const BASEMAP_PALETTES = Object.freeze({
  dark: Object.freeze({
    water: '#0d1720',
    landuse: '#15191f',
    nationalPark: '#15191f',
    building: '#111622',
    buildingOpacity: 0.85,
    road: '#9ca3af',
    roadOpacity: ['interpolate', ['linear'], ['zoom'], 10, 0.28, 14, 0.42, 18, 0.62],
    labelText: '#ffffff',
    labelHalo: '#000000',
    labelHaloWidth: 1,
    labelOpacity: 0.5,
    fog: '#000000',
    fogHigh: '#000000',
  }),
  light: Object.freeze({
    ground: '#ffffff',
    landStructure: '#ffffff',
    aeroway: '#eef1f4',
    water: '#d6e6f4',
    waterway: '#cadcec',
    landuse: '#f5f7f9',
    nationalPark: '#edf4ea',
    building: '#e7ecf1',
    buildingOpacity: 0.9,
    // The stylesheet's building edge is near-black, which on a white ground
    // drew every terrace as hard ink. One shade under the fill keeps the
    // lots readable without pulling the eye off the lanterns.
    buildingOutline: '#d5dce4',
    road: '#9aa7b5',
    // Lifted: the curve that reads against a near-black ground disappears
    // against a white one.
    roadOpacity: ['interpolate', ['linear'], ['zoom'], 10, 0.42, 14, 0.6, 18, 0.8],
    // Bridges, tunnels and rail keep the stylesheet's dark greys otherwise,
    // which on a white ground read as hard black lines.
    elevatedRoad: '#c3ccd6',
    rail: '#ccd4dd',
    /*
     * Road labels are BACKGROUND here, not content. The constituency names
     * (parliament-labels in BoundaryLayers) are what the operator navigates
     * by, and they are near-black at full opacity -- so a road label at
     * #33415a/0.85 blended to about #525a68 on white and competed with them
     * head on. Dark mode never had the problem: white at 0.5 over the near
     * black ground lands around #8a8c8f, comfortably recessive.
     *
     * These numbers reproduce that relationship on a white ground: #64748b at
     * 0.62 blends to roughly #a0a9b6, about the same distance from its ground
     * as the dark theme's labels are from theirs, and clearly behind the
     * constituency names. The halo stays -- it does nothing against plain
     * white but is what keeps a street name readable where it crosses a road
     * casing or a building.
     */
    labelText: '#64748b',
    labelHalo: '#ffffff',
    labelHaloWidth: 1.2,
    labelOpacity: 0.62,
    fog: 'rgb(240, 245, 250)',
    fogHigh: 'rgb(180, 200, 230)',
  }),
});

// The ground, layer by layer: [layer id, paint property, palette key]. This
// list is the whole of the basemap's own surface in MAP_STYLES.base --
// anything missing from it would keep its published colour under a theme
// that means to repaint it.
export const BASEMAP_GROUND_LAYERS = Object.freeze([
  ['land', 'background-color', 'ground'],
  ['land-structure-polygon', 'fill-color', 'landStructure'],
  ['aeroway-polygon', 'fill-color', 'aeroway'],
  ['landuse', 'fill-color', 'landuse'],
  ['national-park', 'fill-color', 'nationalPark'],
  ['water', 'fill-color', 'water'],
  ['waterway', 'line-color', 'waterway'],
]);

// Every paint property a theme may touch, by layer type. Snapshotted when a
// style loads and restored before each theme is applied, so a colour one
// theme sets can never survive into the other.
export const BASEMAP_PAINTED_PROPERTIES = Object.freeze({
  background: ['background-color'],
  fill: ['fill-color', 'fill-opacity', 'fill-outline-color'],
  line: ['line-color', 'line-opacity'],
  symbol: ['text-color', 'text-halo-color', 'text-halo-width', 'text-opacity'],
});

// Line layers that are road furniture rather than roads proper. The road
// rule below matches ids containing "road"; these carry their own ids and
// would otherwise keep the stylesheet's dark greys.
export const isElevatedRoadLayer = (layerId) =>
  layerId.startsWith('bridge-') || layerId.startsWith('tunnel-');
export const isRailLayer = (layerId) => layerId.endsWith('-rail');

export const BASEMAP_ROAD_WIDTH = ['interpolate', ['linear'], ['zoom'], 10, 0.45, 14, 0.9, 18, 1.5];

// The city view (user reference, 1 Dec 2026): tilted 54 deg and turned to
// -82 deg, so the city is seen from the east. Fitted from the operator's
// screenshot (the eleven parliament labels, ~4 px rms); the centre and zoom
// are only the fallback for a map not yet laid out -- the default view is
// fitted to the screen (getFullMapCameraOptions in mapViewSettings.js).
export const KL_CENTER = {
  longitude: 101.7096,
  latitude: 3.1357,
  zoom: 12.52,
  pitch: 54,
  bearing: -82,
};

// Physical pole geometry is only useful at close street level. Keep this
// separate from the wider overview threshold used by issue bars and history.
export const LIVE_3D_LANTERN_MIN_ZOOM = 18.5;

// Below this zoom every fault is drawn as its solid sprite with an icon, from
// its issue state; at and above it the lantern is drawn by its operating
// state, which is OFF for a stale lantern from 09:00 (see LanternLayers).
export const FAULT_OVERVIEW_MAX_ZOOM = 16.5;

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
// Quarters since 8 Dec 2026 (user: "x < 25, 25>=x<50, 50>=x<75, 75>=x<100"),
// in place of < 20 / 20-49 / 50-79 / >= 80. The percentage is a whole number
// (mapGeoJson.js rounds it), and a hexagon with every lantern affected
// (100%) is in the top band.
export const ISSUE_DENSITY_BANDS = [
  { key: 'under-25', min: 0, maxExclusive: 25, color: '#916b00', label: '< 25%', legendHeight: 24 },
  { key: '25-49', min: 25, maxExclusive: 50, color: '#eab308', label: '25-49%', legendHeight: 34 },
  { key: '50-74', min: 50, maxExclusive: 75, color: '#f97316', label: '50-74%', legendHeight: 44 },
  {
    key: '75-100',
    min: 75,
    maxExclusive: Infinity,
    color: '#ef4444',
    label: '75-100%',
    legendHeight: 54,
  },
];

export const getIssueDensityBand = (percentage) => {
  const value = Math.max(0, Number(percentage) || 0);
  return (
    ISSUE_DENSITY_BANDS.find(({ min, maxExclusive }) => value >= min && value < maxExclusive) ||
    ISSUE_DENSITY_BANDS[ISSUE_DENSITY_BANDS.length - 1]
  );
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
  'SUPPLY_FAULT', // R11 over-voltage, R15 flicker (R10 under-voltage is a warning)
]);
export const SITE_ISSUE_COLOR = '#ff334e';
export const SITE_ISSUE_LABEL = 'Site issue';
export const isSiteIssueState = (state) => SITE_ISSUE_STATES.includes(state);

// R05 / R06 / R07 are controller and sensor diagnostics, not a dispatch
// category: nobody is sent out for a GPS time fix. They stay out of the live
// map's legend, filters and summary; the statistics page still reports them.
// They are still FAULT (red) on the map, so they carry their own overview
// sprite -- a gauge -- rather than being the one red dot with no icon.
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
export const countSiteIssues = (stats = {}) =>
  Number(stats.critical || 0) +
  Number(stats.blackoutLanterns || 0) +
  Number(stats.assetFault || 0) +
  Number(stats.supplyFault || 0);

// Collapses a lantern state onto the bucket the live map presents it under.
export const toLiveMapStatusBucket = (state) =>
  isSiteIssueState(state) ? SITE_ISSUE_STATE : state;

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

// Whether a status filter asks about faults or about lit / unlit. They are
// different axes -- a stale fault is OFF on the display axis and keeps its
// fault on the issue axis -- so a fault filter has to read the issue axis.
// SITE_ISSUE is a bucket of four fault states rather than a state of its own,
// so it has to be named here: leaving it out sent the Site issue filter to the
// display axis, where every stale site issue reads OFF, and the map drew none
// of the 13 the panel counted in Seputeh.
export const isIssueStatusSelection = (statuses = []) =>
  statuses.some((status) => status === SITE_ISSUE_STATE || FAULT_STATE_SET.has(status));

// ON and OFF are the operating state of every lantern, a faulty one included
// (user rule 2026-10-13: operating state is kept apart from health). Fault is
// the health count beside them and overlaps both: a lamp-fault lantern that is
// dark is OFF and a Fault. So ON + OFF is the lantern total, and OFF is
// derived as its remainder rather than kept as a counter -- which is what
// keeps an area row's figures adding up whichever source supplied them (the
// city breakdown, a scoped snapshot, or a pass over device rows), and why
// folding OFFLINE into OFF needed no per-source arithmetic. `on` must already
// include the lit faulty lanterns (`onFault` where it is counted apart).
export const countOperationalOff = (stats = {}) =>
  Math.max(0, Number(stats.total || 0) - Number(stats.on || 0));

// The connectivity statuses OFFLINE removal folded into OFF. Kept named so the
// places that still have to know a lantern is silent -- the detail card, the
// list badge it feeds -- can say so explicitly.
export const CONNECTIVITY_ONLY_STATES = Object.freeze(['OFFLINE', 'UNKNOWN']);
export const isConnectivityOnlyState = (state) => CONNECTIVITY_ONLY_STATES.includes(state);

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
