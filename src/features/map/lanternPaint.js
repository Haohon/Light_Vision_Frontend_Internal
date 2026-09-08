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
  // The one the sidebars use for dots, badges and count text.
  ui: '#e5a50a',
  // Ground shadow: warm, but well below the core's brightness.
  shadow: '#9a7412',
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

// Every lantern paint expression below matches on `status` -- the ON/OFF/FAULT
// projection added to each feature by toOperationalStatus -- not on the raw
// `state`. The raw state stays on the feature for the fault-sprite and
// hex-column filters that still need the category; colour is three-way only.
const statusColor = (on, off, fault) => [
  'match', ['get', 'status'],
  'ON', on,
  'FAULT', fault,
  // OFF is also the fallback: toOperationalStatus resolves every lantern to
  // one of the three, so a feature reaching the default is a stale snapshot
  // rather than a fourth status, and OFF is the right thing to show for it.
  off,
];

// The pole is structure, not status: an unlit lantern is still a pole standing
// on that street. It stays neutral so the head and glass carry the status.
export const LANTERN_3D_POLE_COLOR = statusColor('#94a3b8', '#64748b', '#94a3b8');

export const LANTERN_3D_HEAD_COLOR = statusColor(
  LANTERN_ON_COLORS.head,
  LANTERN_OFF_COLORS.head,
  LANTERN_FAULT_COLORS.head,
);

export const LANTERN_3D_GLASS_COLOR = statusColor(
  LANTERN_ON_COLORS.glass,
  LANTERN_OFF_COLORS.glass,
  LANTERN_FAULT_COLORS.glass,
);

// The lantern's ground shadow -- a soft circular patch under the pole, NOT a
// glow. The difference is deliberate and it is mostly in these two colours:
// a glow is brighter than its surroundings and bleeds outward into its
// neighbours, while a shadow is a bounded disc that sits on the ground and
// keeps its own edge. So the shadow tone is a muted, darkened version of the
// status colour rather than a luminous one, and it is drawn at one modest
// radius with a soft-but-finite falloff instead of stacked bloom tiers.
export const LANTERN_SHADOW_COLOR = statusColor(
  LANTERN_ON_COLORS.shadow,
  LANTERN_OFF_COLORS.shadow,
  LANTERN_FAULT_COLORS.shadow,
);

// The pole itself: a small, crisp, fully saturated dot in the middle of its
// shadow, so an individual lantern is still identifiable and clickable.
export const LANTERN_CORE_COLOR = statusColor(
  LANTERN_ON_COLORS.ui,
  LANTERN_OFF_COLORS.ui,
  LANTERN_FAULT_COLORS.ui,
);

