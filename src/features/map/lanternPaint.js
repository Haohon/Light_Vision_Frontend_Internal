// Paint expressions for the physical 3D lantern model. Shared by the live map
// and the historical timeline so a lantern is painted the same way whichever
// view is showing it.
//
// DIM IS NOT A SEPARATE STATUS. A dimmed lantern is lit, so it counts as ON
// everywhere -- the status tiles already sum on + dim -- and it is drawn as ON
// too. Rather than paint the merged state with the old bright ON colours, the
// whole pair takes DIM's warmer, dimmer values: that is what these lanterns
// actually do at night, and a lantern running at reduced output should not look
// the same as one at full output. Both keys are kept in every match expression
// and point at the same colour, so a record that still carries DIM from an
// older snapshot is indistinguishable from ON rather than falling through to a
// default.
export const LANTERN_ON_COLORS = Object.freeze({
  head: '#a3a3a3',
  glass: '#fde68a',
  glowOuter: '#e5a50a',
  glowMid: '#eab308',
  glowInner: '#f2bd2e',
  // The one the sidebars use for dots, badges and count text, and the map's
  // dot (user palette, 2026-10-15).
  ui: '#eab308',
  // Ground shadow: warm, and lifted toward the core so a lit lantern reads as
  // emitting rather than as a darker warm patch. Still clearly below the core's
  // brightness (#e5a50a), which stays the thing that marks the pole.
  // See ON_GLOW_* in LanternLayers for the radius/blur/opacity half of this.
  shadow: '#b88812',
});

// OFF is blue, deliberately not grey. It is the largest population on the map
// and it has to stay legible against a dark basemap without competing with the
// sky/cyan the UI uses for selection, or with SEGAMBUT's blue parliament fill
// (#4363d8 in mapConstants). Structured exactly like LANTERN_ON_COLORS so the
// sidebar dots, badges and count text read from the same object the map paints
// from and can never drift apart.
export const LANTERN_OFF_COLORS = Object.freeze({
  head: '#334155',
  // Cool, unlit glass: it reads as hardware that is not emitting, where a
  // saturated blue glass would read as a lantern lit blue.
  glass: '#93c5fd',
  glowOuter: '#1d4ed8',
  glowMid: '#2563eb',
  glowInner: '#3b82f6',
  // The one the sidebars use for dots, badges and count text.
  ui: '#3b82f6',
  // Ground shadow: a cool slate-blue patch, the quietest of the three.
  shadow: '#2f5aa8',
});

// FAULT is one red. The three dispatch categories an operator works from --
// Site issue, Lantern fault, Day burner -- are still told apart at overview
// zoom, but by the glyph on the fault sprite rather than by hue, so the map
// itself never carries a fourth or fifth status colour.
export const LANTERN_FAULT_COLORS = Object.freeze({
  head: '#e11d48',
  glass: '#ff334e',
  glowOuter: '#ff334e',
  glowMid: '#ff334e',
  glowInner: '#ff334e',
  ui: '#ff334e',
  // Ground shadow: deep enough to stay clearly red without flaring.
  shadow: '#a81f36',
});

// The user's palette (2026-10-15): ON #EAB308 yellow, OFF #3B82F6 blue,
// Project / Construction / Accident #A855F7 violet, Unknown #92400E brown.
//
// UNKNOWN is brown (user rule 2026-10-14): no validated reading for 48 h, or a
// lit cycle started with none in the last day, so whether it is on is not
// known. Before, it was drawn as OFF.
export const LANTERN_UNKNOWN_COLORS = Object.freeze({
  head: '#5b3a1e',
  glass: '#c08457',
  glowOuter: '#8b4513',
  glowMid: '#9a5420',
  glowInner: '#92400e',
  ui: '#92400e',
  shadow: '#78350f',
});

// Project / Construction / Accident is violet (user rule 2026-10-14): out of
// service under a field report.
export const LANTERN_LIFECYCLE_COLORS = Object.freeze({
  head: '#5b21b6',
  glass: '#c4b5fd',
  glowOuter: '#7c3aed',
  glowMid: '#8b5cf6',
  glowInner: '#a855f7',
  ui: '#a855f7',
  shadow: '#6d28d9',
});

// Every lantern paint expression below matches on `status` -- the ON/OFF/FAULT
// projection added to each feature by toOperationalStatus -- not on the raw
// `state`. The raw state stays on the feature for the fault-sprite and
// hex-column filters that still need the category; colour is three-way only.
const statusColor = (on, off, fault, unknown = off, lifecycle = off) => [
  'match',
  ['get', 'status'],
  'ON',
  on,
  'FAULT',
  fault,
  // The stored operating state's other two values (lanternStateService).
  'UNKNOWN',
  unknown,
  'LIFECYCLE',
  lifecycle,
  // OFF is also the fallback: toOperationalStatus resolves every lantern to
  // one of the three, so a feature reaching the default is a stale snapshot
  // rather than a fourth status, and OFF is the right thing to show for it.
  off,
];

// A lantern that has stopped reporting keeps its status -- silence is not a
// state change -- but it should not look like a current observation. The 2D
// layers fade it (staleOpacity in LanternLayers); the 3D model cannot, because
// fill-extrusion-opacity is not data-driven in Mapbox GL, so it desaturates
// towards the basemap instead. Same status, visibly less certain, either way.
const STALE_LANTERN_COLORS = Object.freeze({
  onHead: '#6b6b6b',
  onGlass: '#b9a56a',
  offHead: '#28323f',
  offGlass: '#5f7794',
  faultHead: '#8d2438',
  faultGlass: '#a1394a',
  unknownHead: '#45301c',
  unknownGlass: '#8a6a4e',
  lifecycleHead: '#46257d',
  lifecycleGlass: '#9384c4',
});

// Wrap a three-way status colour so stale features take the muted variant.
// `stale` is set per feature by buildLanternPointsGeoJson and by the 3D
// structure-parts builder in MapView.
//
// The `false` fallback is load-bearing, not defensive noise: ['get'] returns
// null for a feature that never set the property, and a bare ['case'] condition
// rejects null as "expected type boolean" -- which throws inside Mapbox's tile
// worker, for every feature, killing the whole layer's paint pass rather than
// mis-colouring one lantern. Any future source feeding these layers is then a
// missing highlight, not a dead map.
const staleAware = (fresh, stale) => ['case', ['boolean', ['get', 'stale'], false], stale, fresh];

// The pole is structure, not status: an unlit lantern is still a pole standing
// on that street. It stays neutral so the head and glass carry the status.
export const LANTERN_3D_POLE_COLOR = statusColor('#94a3b8', '#64748b', '#94a3b8');

export const LANTERN_3D_HEAD_COLOR = staleAware(
  statusColor(
    LANTERN_ON_COLORS.head,
    LANTERN_OFF_COLORS.head,
    LANTERN_FAULT_COLORS.head,
    LANTERN_UNKNOWN_COLORS.head,
    LANTERN_LIFECYCLE_COLORS.head,
  ),
  statusColor(
    STALE_LANTERN_COLORS.onHead,
    STALE_LANTERN_COLORS.offHead,
    STALE_LANTERN_COLORS.faultHead,
    STALE_LANTERN_COLORS.unknownHead,
    STALE_LANTERN_COLORS.lifecycleHead,
  ),
);

export const LANTERN_3D_GLASS_COLOR = staleAware(
  statusColor(
    LANTERN_ON_COLORS.glass,
    LANTERN_OFF_COLORS.glass,
    LANTERN_FAULT_COLORS.glass,
    LANTERN_UNKNOWN_COLORS.glass,
    LANTERN_LIFECYCLE_COLORS.glass,
  ),
  statusColor(
    STALE_LANTERN_COLORS.onGlass,
    STALE_LANTERN_COLORS.offGlass,
    STALE_LANTERN_COLORS.faultGlass,
    STALE_LANTERN_COLORS.unknownGlass,
    STALE_LANTERN_COLORS.lifecycleGlass,
  ),
);

// The lantern's ground shadow -- a soft circular patch under the pole.
//
// OFF and FAULT are shadows in the strict sense: a bounded disc that sits on
// the ground and keeps its own edge, in a muted, darkened version of the status
// colour. That is what keeps a whole parliament affordable to draw.
//
// ON is a deliberate exception. A lit lantern is emitting light, so its disc is
// lifted toward its core colour and drawn slightly wider, softer and stronger
// (ON_GLOW_* in LanternLayers) to read as a glow. What it is NOT is the old
// bloom stack: the effect is still ONE disc per lantern, not stacked tiers, so
// the fill-rate ceiling that forced the glow layers out still holds.
export const LANTERN_SHADOW_COLOR = statusColor(
  LANTERN_ON_COLORS.shadow,
  LANTERN_OFF_COLORS.shadow,
  LANTERN_FAULT_COLORS.shadow,
  LANTERN_UNKNOWN_COLORS.shadow,
  LANTERN_LIFECYCLE_COLORS.shadow,
);

// The pole itself: a small, crisp, fully saturated dot in the middle of its
// shadow, so an individual lantern is still identifiable and clickable.
export const LANTERN_CORE_COLOR = statusColor(
  LANTERN_ON_COLORS.ui,
  LANTERN_OFF_COLORS.ui,
  LANTERN_FAULT_COLORS.ui,
  LANTERN_UNKNOWN_COLORS.ui,
  LANTERN_LIFECYCLE_COLORS.ui,
);
