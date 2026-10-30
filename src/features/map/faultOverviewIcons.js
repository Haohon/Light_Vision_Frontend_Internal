/*
|--------------------------------------------------------------------------
| Parliament-view fault marker sprites
|--------------------------------------------------------------------------
| At overview zoom (the whole city, or one parliament boundary) a fault dot
| is too small and too soft to read as a specific problem. These sprites
| replace the blurred glow dot for the three fault categories the live map
| dispatches on -- Site issue, Lantern fault, Day burner -- plus the sensor
| and controller diagnostics, with a solid, slightly larger disc carrying an
| icon for the issue type. No blur/shadow here on purpose: that look is
| reserved for the close-in lantern view
| (see LanternLayers' glow/light-pool layers, which already only render at
| zoom >= DENSE_OVERVIEW_GLOW_MAX_ZOOM).
|--------------------------------------------------------------------------
*/

import { FAULT_ISSUE_STATES, SITE_ISSUE_COLOR, SITE_ISSUE_STATE } from './mapConstants.js';

const DISC_DIAMETER = 34;
const SCALE = 3;

const createCanvas = (size) => {
  const canvas = document.createElement('canvas');
  canvas.width = size * SCALE;
  canvas.height = size * SCALE;
  // getImageData on a GPU-backed canvas is a readback, and these sprites exist
  // only to be read back. willReadFrequently keeps the bitmap in software
  // memory so that read is a memcpy instead of a pipeline sync.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) ctx.scale(SCALE, SCALE);
  return { canvas, ctx };
};

const drawSolidDisc = (color, drawGlyph) => {
  const { canvas, ctx } = createCanvas(DISC_DIAMETER);
  if (!ctx) return canvas;
  const cx = DISC_DIAMETER / 2;
  const cy = DISC_DIAMETER / 2;
  const radius = DISC_DIAMETER / 2 - 2;

  // Solid fill, no blur/shadow -- that is the whole point of this marker.
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawGlyph(ctx, radius * 0.62);
  ctx.restore();

  return canvas;
};

const drawBoltGlyph = (ctx, unit) => {
  ctx.beginPath();
  ctx.moveTo(unit * 0.28, -unit * 0.92);
  ctx.lineTo(-unit * 0.5, unit * 0.1);
  ctx.lineTo(unit * 0.02, unit * 0.1);
  ctx.lineTo(-unit * 0.24, unit * 0.92);
  ctx.lineTo(unit * 0.54, -unit * 0.08);
  ctx.lineTo(unit * 0.02, -unit * 0.08);
  ctx.closePath();
  ctx.fill();
};

const drawLanternGlyph = (ctx, unit) => {
  // Lamp head + short mast, matching the pole-fault iconography used
  // elsewhere on the map (see incidentNightIcons.js's 'lantern' glyph).
  ctx.beginPath();
  ctx.moveTo(-unit * 0.62, -unit * 0.08);
  ctx.lineTo(-unit * 0.36, -unit * 0.72);
  ctx.lineTo(unit * 0.36, -unit * 0.72);
  ctx.lineTo(unit * 0.62, -unit * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -unit * 0.08);
  ctx.lineTo(0, unit * 0.58);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-unit * 0.34, unit * 0.58);
  ctx.lineTo(unit * 0.34, unit * 0.58);
  ctx.stroke();
};

const drawSunGlyph = (ctx, unit) => {
  ctx.beginPath();
  ctx.arc(0, 0, unit * 0.36, 0, Math.PI * 2);
  ctx.fill();
  for (let index = 0; index < 8; index += 1) {
    const angle = (Math.PI / 4) * index;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * unit * 0.58, Math.sin(angle) * unit * 0.58);
    ctx.lineTo(Math.cos(angle) * unit * 0.92, Math.sin(angle) * unit * 0.92);
    ctx.stroke();
  }
};

// A meter dial: the lantern's own measurement (AC voltage, ZCD) or controller
// is what failed, not the lamp or the supply. Deliberately not the sun the
// incident map uses for sensor faults -- on this map the sun is Day burner.
const drawGaugeGlyph = (ctx, unit) => {
  const hubY = unit * 0.38;
  ctx.beginPath();
  ctx.arc(0, hubY, unit * 0.9, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, hubY);
  ctx.lineTo(unit * 0.4, hubY - unit * 0.66);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, hubY, unit * 0.2, 0, Math.PI * 2);
  ctx.fill();
};

// One icon id per category the live map's overview groups faults into. All
// four discs are FAULT red; the glyph, not the colour, is what distinguishes
// them (see registerFaultOverviewIcons).
export const FAULT_OVERVIEW_ICON_IDS = Object.freeze({
  siteIssue: 'fault-overview-site-issue',
  lanternFault: 'fault-overview-lantern-fault',
  dayBurner: 'fault-overview-day-burner',
  sensorFault: 'fault-overview-sensor-fault',
});

// Every raw lantern state the overview icon layer renders, so LanternLayers
// can filter the old blurred glow away from exactly these points.
//
// This is FAULT_ISSUE_STATES itself, not a list of its own: that set is what
// toOperationalStatus paints red, and any state in it without a sprite is a
// red dot with no icon. That is how NODE_FAULT and SENSOR_FAULT looked while
// this list stopped at the three dispatch buckets -- 71 lanterns in SEPUTEH
// alone, on 2026-09-25.
export const FAULT_OVERVIEW_STATES = FAULT_ISSUE_STATES;
// Also drawn: a lantern a Site issue row highlights whose own issue state is
// not a fault (late power ON, under-voltage), marked with the site-issue icon
// (mapGeoJson's highlightFallbackIssueState; user, 2026-10-16).
export const FAULT_OVERVIEW_MARKER_STATES = Object.freeze([
  ...FAULT_OVERVIEW_STATES,
  SITE_ISSUE_STATE,
]);

// icon-image match expression, mirroring the state->colour match expressions
// already used for circle-color throughout LanternLayers.jsx.
export const FAULT_OVERVIEW_ICON_IMAGE = [
  'match',
  ['get', 'issueState'],
  'CRITICAL',
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
  'BLACKOUT',
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
  'ASSET_FAULT',
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
  'SUPPLY_FAULT',
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
  'LANTERN_FAULT',
  FAULT_OVERVIEW_ICON_IDS.lanternFault,
  'DAY_BURNER',
  FAULT_OVERVIEW_ICON_IDS.dayBurner,
  'NODE_FAULT',
  FAULT_OVERVIEW_ICON_IDS.sensorFault,
  'SENSOR_FAULT',
  FAULT_OVERVIEW_ICON_IDS.sensorFault,
  SITE_ISSUE_STATE,
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
  FAULT_OVERVIEW_ICON_IDS.siteIssue,
];

/**
 * Register the fault-overview sprites on the map instance. Safe to
 * call repeatedly -- Mapbox drops style images on basemap changes, so
 * MapView re-registers on every style load, same as the incident sprites.
 */
// The sprites are the same pixels for the life of the page, so they are
// drawn and read back once. This used to happen on every call, and the call
// site is a `styledata` handler -- an event Mapbox fires for every addSource,
// addLayer and setPaintProperty -- so returning to the Live Map rebuilt them
// ~19 times, each readback a ~50ms GPU sync. See registerFaultOverviewIcons.
let spriteCache = null;

const buildSprites = () => {
  if (spriteCache) return spriteCache;
  spriteCache = [
    // One FAULT red for all four. The Operational Map carries exactly three
    // status colours, so the category is told apart by the glyph -- bolt,
    // lantern, sun, gauge -- rather than by hue.
    [FAULT_OVERVIEW_ICON_IDS.siteIssue, drawSolidDisc(SITE_ISSUE_COLOR, drawBoltGlyph)],
    [FAULT_OVERVIEW_ICON_IDS.lanternFault, drawSolidDisc(SITE_ISSUE_COLOR, drawLanternGlyph)],
    [FAULT_OVERVIEW_ICON_IDS.dayBurner, drawSolidDisc(SITE_ISSUE_COLOR, drawSunGlyph)],
    [FAULT_OVERVIEW_ICON_IDS.sensorFault, drawSolidDisc(SITE_ISSUE_COLOR, drawGaugeGlyph)],
  ]
    .map(([name, canvas]) => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      return ctx ? [name, ctx.getImageData(0, 0, canvas.width, canvas.height)] : null;
    })
    .filter(Boolean);
  return spriteCache;
};

export const registerFaultOverviewIcons = (map) => {
  if (!map?.addImage) return;

  // Only a real style swap drops style images, so on every other call there is
  // nothing to do and this must cost nothing. Check first, build second: the
  // sprites are not even drawn unless the map is actually missing one.
  const missing = Object.values(FAULT_OVERVIEW_ICON_IDS).filter((name) => !map.hasImage?.(name));
  if (!missing.length) return;

  const sprites = buildSprites();
  // Asked again right before each add: addImage fires `styledata`, which
  // re-enters here mid-loop (see registerIncidentNightIcons).
  missing.forEach((name) => {
    const sprite = sprites.find(([id]) => id === name);
    if (sprite && !map.hasImage?.(name)) map.addImage(name, sprite[1], { pixelRatio: SCALE });
  });
};

export default registerFaultOverviewIcons;
