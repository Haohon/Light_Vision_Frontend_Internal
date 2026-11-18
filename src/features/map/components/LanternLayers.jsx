/* eslint-disable react/prop-types */
import { FAULT_OVERVIEW_MAX_ZOOM } from '../mapConstants.js';
import { memo, useMemo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import CommittedGeoJsonSource from './CommittedGeoJsonSource';
import useStrayLanternRepair from '../hooks/useStrayLanternRepair';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';
import { sharedAwareRadius } from '../lanternMarkRadius';
import {
  LANTERN_3D_GLASS_COLOR,
  LANTERN_3D_HEAD_COLOR,
  LANTERN_3D_POLE_COLOR,
  LANTERN_CORE_COLOR,
  LANTERN_SHADOW_COLOR,
} from '../lanternPaint';
import { FAULT_OVERVIEW_ICON_IMAGE, FAULT_OVERVIEW_MARKER_STATES } from '../faultOverviewIcons';
import { OUT_OF_SERVICE_ICON_ID } from '../outOfServiceIcon';

// Selection rings identify the pole base; they should not grow with the
// detailed arm geometry or cover neighbouring arm click targets at high zoom.
// eslint-disable-next-line react-refresh/only-export-components -- shared with HistoricalMapLayers
export const SELECTION_RING_RADIUS = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10,
  1,
  14,
  4,
  16,
  10,
  18,
  18,
  20,
  22,
  22,
  24,
];

const AFFECTED_RING_RADIUS = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10,
  1,
  14,
  5,
  16,
  12,
  18,
  21,
  20,
  25,
  22,
  28,
];

// eslint-disable-next-line react-refresh/only-export-components -- shared with HistoricalMapLayers
export const SELECTION_RING_STROKE_WIDTH = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10,
  0.5,
  14,
  1.25,
  18,
  2,
  22,
  2.5,
];

// A lantern renders as a circle shadow: one soft, bounded disc on the ground
// under the pole, plus a small crisp core at the pole itself. Two layers, and
// deliberately no glow -- no bloom tier, no density field, no light pool.
//
// The distinction matters for more than looks. A glow is unbounded by design:
// it has to spill past its own radius and accumulate with its neighbours to
// read as light, which is why the previous versions needed several wide,
// heavily-blurred layers per lantern (and, at one point, a heatmap pass) and
// why a parliament of 6-7k lanterns pushed tens of millions of blended pixels
// per frame. A shadow keeps its edge, so one disc per lantern is the whole
// effect -- roughly a third of the fill of what it replaces, which is what
// lets a whole parliament appear on the frame it is clicked.

// The shadow has two scales, which is how the light stack this replaced was
// built and why dropping to one disc made it look small. The two answer
// different questions:
//
//   * At overview zoom a parliament's poles are only a few pixels apart, so
//     the disc has to stay modest or 6-7k of them merge into a blanket. This
//     is the old overview halo's job (it ran 2.2 -> 7px), scaled up somewhat
//     since it is now the only thing at that zoom rather than one of three.
//   * From street level up the poles are far apart on screen and the disc is
//     what gives a lantern a physical footprint on the ground. This is the old
//     light pool's job, and it went out to 42px at z20 -- far wider than
//     anything a single curve reaching 34px could do.
//
// So the base disc grows steeply with zoom, and a second, much wider and much
// fainter pool comes in at POOL_MIN_ZOOM. The pool is bounded to close zoom
// exactly as it was before, where few enough lanterns are on screen that its
// width costs nothing.
// Radius grows exponentially with zoom rather than linearly. A linear ramp
// spreads the same increase evenly across zoom levels, but the ground does
// not: each zoom level halves how many metres a pixel covers, so a linear
// disc feels like it lags on the way in and lurches on the way out. Base 1.5
// splits the difference -- the disc accelerates as the camera descends, which
// is what reads as a footprint staying with the street, while still being
// large enough at city zoom to be visible at all.
//
// A truly ground-anchored pool (base 2, a fixed number of metres) is not an
// option: at z12 a real 18m light pool is half a pixel across. So this is
// deliberately a compromise curve -- closer to screen-constant at the top,
// closer to ground-anchored at the bottom.
//
// Sized so an individual lantern stays an individual lantern. A dense street
// still thickens into a continuous line because the poles are close together
// there, but that comes from their spacing, not from each disc being wide
// enough to swallow its neighbours -- which is the difference between reading
// as lit coverage and reading as one filled blob.
//
// A note on why this is modest: for several rounds the numbers here were
// pushed much higher to force a merged look, and none of it was visible
// because the layer itself was failing to render (see the filter above). The
// values below are set against what is actually on screen.
const SHADOW_RADIUS = [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  8,
  1.8,
  10,
  2.8,
  12,
  4.5,
  14,
  7,
  16,
  12,
  18,
  24,
  20,
  38,
  22,
  52,
];

// A soft halo around the core, not a body of its own. Enough falloff that the
// edge is not a rim, not so much that it becomes a haze.
const SHADOW_BLUR = ['interpolate', ['linear'], ['zoom'], 10, 0.5, 14, 0.45, 18, 0.4, 22, 0.36];

// Deliberately low. The shadow's job is to give the core a little weight and
// let dense clusters bleed together; the core is what marks the lantern.
const SHADOW_OPACITY = [
  'interpolate',
  ['linear'],
  ['zoom'],
  10,
  0.26,
  13,
  0.3,
  16,
  0.34,
  18,
  0.32,
  20,
  0.26,
];

// The wide ground pool, one scale up from the base disc and on the same
// exponential curve. Close zoom only, as it was before the shadow rewrite: at
// this radius it would be pure overdraw across a whole parliament, and at that
// zoom there is nothing for it to add.
const POOL_MIN_ZOOM = 16.5;
const POOL_RADIUS = [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  16.5,
  6,
  18.5,
  20,
  20,
  40,
  22,
  60,
];
const POOL_OPACITY = ['interpolate', ['linear'], ['zoom'], 17, 0.06, 18.5, 0.11, 20, 0.08];

// The pole. Small and sharp against its own shadow, and the layer that has to
// stay clickable.
// Back to the old inner-dot sizing (0.7 -> 2 -> 18px). It was the most
// visible element of the previous stack, and at anything less it reads as a
// pinprick in the middle of the widened disc rather than as the pole.
const CORE_RADIUS = [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  // The overview stops carry a whole parliament at once -- 4-7k poles seen
  // from 11-12 -- and at 0.8-2.1px the network read as empty ground next to
  // the fault sprites, which are solid icons ten times that size. Lifted here
  // only; 14 and up are untouched, so the close-up look is unchanged.
  8,
  1.2,
  10,
  1.9,
  12,
  2.8,
  14,
  3.1,
  16,
  6,
  18,
  11,
  20,
  15,
  22,
  19,
];

// Near-solid, as the user's palette draws it (2026-10-15), but just under
// full strength so the fault sprites -- the one marker that never fades --
// still stand out from the network around them; eased a little at pole zoom,
// where the 3D model above it carries the lantern too.
const CORE_OPACITY = ['interpolate', ['linear'], ['zoom'], 10, 0.92, 17, 0.94, 20, 0.85];

// OFF is by far the largest population -- an entire city of unlit lanterns in
// daylight -- so its shadows are held back a little. Enough to keep a lit or
// faulty lantern the thing that stands out, not enough to hide coverage.
const OFF_SHADOW_RADIUS_FACTOR = 0.88;
const OFF_SHADOW_OPACITY_FACTOR = 0.8;

// ON gets a slight glow: a lit lantern should read as emitting, not just as a
// darker patch of ground in a warmer hue.
//
// This is done by nudging the disc a lantern ALREADY draws rather than by
// adding a bloom layer on top of it. That distinction is the whole reason the
// glow stack was removed (see the note above the shadow constants): extra wide
// blurred layers multiply fill rate by the number of lanterns on screen, and a
// parliament is 6-7k of them. A wider, softer, slightly stronger version of an
// existing disc costs one more `match` on a property the expression already
// reads -- no new layer, no new draw call, no additional overdraw beyond the
// ~10% of radius added here.
//
// Kept deliberately small. Past roughly 1.2x radius the discs on a dense
// street stop reading as individual lanterns and merge into the blanket the
// current numbers were tuned to avoid.
const ON_GLOW_RADIUS_FACTOR = 1.1;
const ON_GLOW_OPACITY_FACTOR = 1.3;
// The soft edge is what actually sells it. A glow bleeds past its own radius;
// a shadow holds an edge. This stays under the point where the disc loses its
// centre and turns into haze.
const ON_GLOW_BLUR_FACTOR = 1.15;

/**
 * Scale a paint expression per operational status.
 *
 * `status` is the ON/OFF/FAULT projection already on every feature, so this
 * adds no new data requirement. FAULT and any stale status keep the base value.
 *
 * The scaling is folded into each interpolate STOP rather than multiplying the
 * whole curve. Mapbox permits `["zoom"]` only as the direct input of a
 * top-level "step"/"interpolate", so
 *
 *     ["*", ["interpolate", ..., ["zoom"], ...], ["match", ...]]
 *
 * puts the interpolate one level down and the property is rejected -- which
 * silently drops the entire layer, exactly the failure this file warns about
 * above HIDE_FAULT_OVERVIEW_STATES_FILTER. Multiplying per stop keeps the
 * interpolate top-level and the zoom curve identical, and the per-stop values
 * are ordinary data expressions, which paint properties do allow.
 */
const scaleStatusValue = (value, on, off) => [
  'match',
  ['get', 'status'],
  'ON',
  value * on,
  'OFF',
  value * off,
  value,
];

const statusShadowScale = (base, { on = 1, off = 1 } = {}) => {
  if (on === 1 && off === 1) return base;
  if (typeof base === 'number') return scaleStatusValue(base, on, off);

  // ["interpolate", <interpolation>, ["zoom"], stop, value, stop, value, ...]
  if (Array.isArray(base) && base[0] === 'interpolate') {
    const scaled = base.slice(0, 3);
    for (let index = 3; index < base.length; index += 2) {
      scaled.push(base[index], scaleStatusValue(base[index + 1], on, off));
    }
    return scaled;
  }

  return base;
};

const shadowOpacity = (base) =>
  statusShadowScale(base, {
    on: ON_GLOW_OPACITY_FACTOR,
    off: OFF_SHADOW_OPACITY_FACTOR,
  });

const shadowBlur = (base) => statusShadowScale(base, { on: ON_GLOW_BLUR_FACTOR });

// A lantern that has stopped reporting is faded as a non-current observation.
// During daytime its displayed operating state is OFF, but `issueState` still
// carries a previously detected fault so the issue icon remains visible.
// `stale` is set per feature by buildLanternPointsGeoJson.
//
// Folded into each interpolate stop for the same reason statusShadowScale
// does it: Mapbox only accepts ["zoom"] as the direct input of a top-level
// interpolate/step, and wrapping the whole curve in an outer expression
// silently drops the layer.
// Keep stale operating markers visibly subdued while the separate issue icon
// remains legible for a stale fault.
const STALE_OPACITY_FACTOR = 0.7;

const scaleStaleValue = (value) =>
  typeof value === 'number'
    ? ['case', ['get', 'stale'], value * STALE_OPACITY_FACTOR, value]
    : ['case', ['get', 'stale'], ['*', value, STALE_OPACITY_FACTOR], value];

const staleOpacity = (base) => {
  if (typeof base === 'number') return scaleStaleValue(base);
  if (Array.isArray(base) && base[0] === 'interpolate') {
    const scaled = base.slice(0, 3);
    for (let index = 3; index < base.length; index += 2) {
      scaled.push(base[index], scaleStaleValue(base[index + 1]));
    }
    return scaled;
  }
  return scaleStaleValue(base);
};

// Parliament-view overview: Site issue / Lantern fault / Day burner drop their
// shadow so the solid icon marker from faultOverviewIcons reads cleanly,
// letting an operator tell the fault type apart from far away. The core still
// draws underneath it, and stays the hit-test target.

// NOT expressed as a zoom condition inside the filter. Mapbox rejects
// ["zoom"] anywhere except as the input to a top-level "step"/"interpolate"
// ("zoom expression may only be used as input to a top-level..."), and a
// rejected filter takes the whole layer down silently -- no marker, no error
// on screen, just nothing drawn. That is exactly what happened here: the
// shadow layer was invisible for several rounds of tuning while its numbers
// changed underneath.
//
// So the two zoom ranges are two layers instead, using layer-level
// minzoom/maxzoom, which are plain properties rather than expressions:
//
//   overview  faults excluded -- the solid sprite carries them there
//   close     everything, because past the threshold no sprite is drawn
const HIDE_FAULT_OVERVIEW_STATES_FILTER = [
  '!',
  ['in', ['get', 'issueState'], ['literal', FAULT_OVERVIEW_MARKER_STATES]],
];

// Solid overview fault icon, sized to stay legible in dense multi-fault
// parliaments without burying the streets around it.
const FAULT_OVERVIEW_ICON_SIZE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  0.34,
  11,
  0.41,
  13,
  0.48,
  15,
  0.55,
  FAULT_OVERVIEW_MAX_ZOOM,
  0.6,
];

// The X on an out-of-service lantern. Unlike the fault sprites it is drawn at
// every zoom, because at street level it is the only thing that says the
// lantern is not in use -- its disc underneath is an ordinary OFF. About the
// size of a lantern dot (user, 2026-10-16: "quite bigger, adjust a bit
// smaller"): the 34 px sprite is 12 px at zoom 15 (dots ~9 px) and 20 px at
// 18 (dots 22 px); it was 19 and 25.
const OUT_OF_SERVICE_ICON_SIZE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  0.2,
  12,
  0.27,
  15,
  0.36,
  18,
  0.58,
  21,
  0.72,
];

/*
 * Newly Installed (user, 2026-10-15, "Option B"): the dot keeps its operating
 * colour, with a green ring around it and a small green badge at its top
 * right. Both scale with the dot, from CORE_RADIUS.
 */
const NEWLY_INSTALLED_GREEN = '#22c55e';
const NEWLY_INSTALLED_FILTER = ['==', ['get', 'newly_installed'], true];
const scaleCurve = (curve, factor) => {
  const scaled = curve.slice(0, 3);
  for (let index = 3; index < curve.length; index += 2)
    scaled.push(curve[index], curve[index + 1] * factor);
  return scaled;
};
const NEW_RING_RADIUS = scaleCurve(CORE_RADIUS, 1.55);
const NEW_RING_WIDTH = scaleCurve(CORE_RADIUS, 0.32);
const NEW_BADGE_RADIUS = scaleCurve(CORE_RADIUS, 0.42);

/*
 * A lantern the selected Device fault or Site issue row names (user,
 * 2026-10-16): drawn in its operating colour like every other lantern, with
 * a red ring around it rather than as a red dot. Inside the green Newly
 * Installed ring, so a lantern can show both.
 */
const FILTER_MATCH_RED = '#ef4444';
const FILTER_MATCH_FILTER = ['==', ['get', 'highlighted'], true];
const MATCH_RING_RADIUS = scaleCurve(CORE_RADIUS, 1.35);
const MATCH_RING_WIDTH = scaleCurve(CORE_RADIUS, 0.26);
// Up and to the right of the dot's centre, onto the ring.
const NEW_BADGE_TRANSLATE = (() => {
  const translate = ['interpolate', ['linear'], ['zoom']];
  for (let index = 3; index < CORE_RADIUS.length; index += 2) {
    const offset = CORE_RADIUS[index + 1] * 1.1;
    translate.push(CORE_RADIUS[index], ['literal', [offset, -offset]]);
  }
  return translate;
})();

const EMPTY_SELECTION_DATA = { type: 'FeatureCollection', features: [] };
export const SELECTION_RING_STROKE_OPACITY = 0.95;

// Committed renders only -- see CommittedGeoJsonSource for why the lantern
// sources must not take their data through react-map-gl's render-time update.
function DynamicLanternPointSource({ data, children }) {
  return (
    <CommittedGeoJsonSource id="lantern-dots-source" data={data} buffer={0} dynamic>
      {children}
    </CommittedGeoJsonSource>
  );
}

function LanternLayers({
  isDarkMode,
  lantern3dPartsGeoJson,
  lanternsGeoJson,
  pointMinZoom,
  showLanternShadows = true,
  showDetailedLanterns,
  suppressLanternsDuringParliamentTransition = false,
  // The X marks on out-of-service lanterns. Off by default: such a lantern is
  // its violet Project / Construction / Accident dot like any other; the X
  // shows only while an Asset conditions row is picked (user, 16 Nov 2026).
  showOutOfServiceMarks = false,
}) {
  const pointLayerMinZoom = Number.isFinite(pointMinZoom) ? Math.max(0, pointMinZoom - 0.3) : 0;
  const lanternLayerVisibility = (visible = true) =>
    visible && !suppressLanternsDuringParliamentTransition ? 'visible' : 'none';
  useStrayLanternRepair(lanternsGeoJson);
  // A handful of features at most, so a source of their own is cheaper than
  // a filtered layer on the 40k-point one, and it can be drawn last, above
  // the 3D poles.
  const outOfServiceGeoJson = useMemo(() => {
    if (!showOutOfServiceMarks) return EMPTY_SELECTION_DATA;
    const features = (lanternsGeoJson?.features || []).filter(
      (feature) => feature?.properties?.out_of_service === true,
    );
    return features.length ? { type: 'FeatureCollection', features } : EMPTY_SELECTION_DATA;
  }, [lanternsGeoJson, showOutOfServiceMarks]);

  return (
    <>
      <DynamicLanternPointSource data={lanternsGeoJson}>
        {/* The wide ground pool, under the base disc. Close zoom only, as it
            was before: at 42px it would be pure overdraw across a whole
            parliament, and at that zoom there is nothing for it to add. */}
        <Layer
          id="lantern-shadow-pool"
          type="circle"
          minzoom={Math.max(pointLayerMinZoom, POOL_MIN_ZOOM)}
          layout={{ visibility: lanternLayerVisibility(showLanternShadows) }}
          paint={{
            'circle-color': LANTERN_SHADOW_COLOR,
            // Pool radius was never OFF-scaled; keep it that way and add
            // only the ON glow.
            'circle-radius': sharedAwareRadius(POOL_RADIUS, 3.3, { on: ON_GLOW_RADIUS_FACTOR }),
            'circle-blur': shadowBlur(0.55),
            'circle-opacity': staleOpacity(shadowOpacity(POOL_OPACITY)),
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* The ground shadow, under the core and under the fault sprite.
            Never a hit-test target (see LANTERN_INTERACTION_LAYER_IDS): at
            this radius it would swallow clicks aimed at a neighbouring
            lantern. Faults drop their shadow only in the overview band, where
            the solid sprite replaces it. */}
        <Layer
          id="lantern-shadow"
          type="circle"
          minzoom={pointLayerMinZoom}
          maxzoom={FAULT_OVERVIEW_MAX_ZOOM}
          filter={HIDE_FAULT_OVERVIEW_STATES_FILTER}
          layout={{ visibility: lanternLayerVisibility(showLanternShadows) }}
          paint={{
            'circle-color': LANTERN_SHADOW_COLOR,
            'circle-radius': sharedAwareRadius(SHADOW_RADIUS, 2.4, {
              on: ON_GLOW_RADIUS_FACTOR,
              off: OFF_SHADOW_RADIUS_FACTOR,
            }),
            'circle-blur': shadowBlur(SHADOW_BLUR),
            'circle-opacity': staleOpacity(shadowOpacity(SHADOW_OPACITY)),
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* Past the sprite threshold nothing covers a fault, so it gets its
            footprint back and every status is drawn the same way. */}
        <Layer
          id="lantern-shadow-close"
          type="circle"
          minzoom={Math.max(pointLayerMinZoom, FAULT_OVERVIEW_MAX_ZOOM)}
          layout={{ visibility: lanternLayerVisibility(showLanternShadows) }}
          paint={{
            'circle-color': LANTERN_SHADOW_COLOR,
            'circle-radius': sharedAwareRadius(SHADOW_RADIUS, 2.4, {
              on: ON_GLOW_RADIUS_FACTOR,
              off: OFF_SHADOW_RADIUS_FACTOR,
            }),
            'circle-blur': shadowBlur(SHADOW_BLUR),
            'circle-opacity': staleOpacity(shadowOpacity(SHADOW_OPACITY)),
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* The pole. This is the lantern hit-test target
            (LANTERN_INTERACTION_LAYER_IDS), so it must keep its id and its
            full zoom range or clicking a lantern breaks. */}
        <Layer
          id="lantern-core"
          type="circle"
          minzoom={pointLayerMinZoom}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': LANTERN_CORE_COLOR,
            'circle-radius': sharedAwareRadius(CORE_RADIUS, 1.4),
            'circle-blur': 0,
            // Deliberately NOT stale-aware, unlike every other disc here.
            // This dot says "there is a pole at this coordinate", which no
            // amount of radio silence makes less true; the shadow under it is
            // what expresses the state, and that still fades. While staleness
            // was rare the distinction did not matter. Now that it is the
            // normal condition, fading the core meant an operator opening a
            // parliament in daylight saw its faults floating on bare ground:
            // 4137 OFF lanterns painted at 0.365 opacity in a 1.8px dot,
            // against full-opacity fault sprites.
            // A solid dot in its status colour, with no ring (user palette,
            // 2026-10-15) -- except a state inferred from the lit cycle and
            // not yet confirmed by a heartbeat (lanternStateService), or a
            // fault carried over, which keeps its half-transparent white ring.
            'circle-opacity': CORE_OPACITY,
            'circle-stroke-width': ['case', ['boolean', ['get', 'inferred'], false], 1.2, 0],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-opacity': 0.5,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* The selected Device fault / Site issue row's lanterns: a red ring
            around their operating-coloured dot. Never a hit-test target. */}
        <Layer
          id="lantern-filter-match-ring"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={FILTER_MATCH_FILTER}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': 'rgba(0,0,0,0)',
            'circle-radius': MATCH_RING_RADIUS,
            'circle-stroke-color': FILTER_MATCH_RED,
            'circle-stroke-width': MATCH_RING_WIDTH,
            'circle-stroke-opacity': 0.95,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* Newly Installed: a green ring around the dot and a green badge at
            its top right (installed within the highlight period set in
            Settings). Drawn above the dot and never a hit-test target, so a
            click still lands on lantern-core. */}
        <Layer
          id="lantern-new-install-ring"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={NEWLY_INSTALLED_FILTER}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': 'rgba(0,0,0,0)',
            'circle-radius': NEW_RING_RADIUS,
            'circle-stroke-color': NEWLY_INSTALLED_GREEN,
            'circle-stroke-width': NEW_RING_WIDTH,
            'circle-stroke-opacity': 1,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />
        <Layer
          id="lantern-new-install-badge"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={NEWLY_INSTALLED_FILTER}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': NEWLY_INSTALLED_GREEN,
            'circle-radius': NEW_BADGE_RADIUS,
            'circle-translate': NEW_BADGE_TRANSLATE,
            'circle-stroke-color': isDarkMode ? '#0f172a' : '#ffffff',
            'circle-stroke-width': 1,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* Parliament-view fault markers: solid, no blur, with an icon for
            the issue type. Stops at FAULT_OVERVIEW_MAX_ZOOM, past which the
            fault's own shadow and the 3D model carry it instead.

            EVERY fault draws its marker: allow-overlap with placement
            ignored, so Mapbox never culls one for landing on another. This
            was briefly made collision-managed to cut overdraw once retained
            faults took the population from a couple of hundred to 5,000+,
            and it was wrong -- an operator reads this layer as "where the
            faults are", and silently dropping the ones in the densest
            streets hides exactly the places that need attention most. Fill
            rate is the cheaper thing to spend here. Do not re-add collision;
            if this layer has to get cheaper, aggregate the faults at
            overview zoom rather than hiding an arbitrary subset of them. */}
        <Layer
          id="lantern-fault-overview-icon"
          type="symbol"
          minzoom={pointLayerMinZoom}
          maxzoom={FAULT_OVERVIEW_MAX_ZOOM}
          filter={['in', ['get', 'issueState'], ['literal', FAULT_OVERVIEW_MARKER_STATES]]}
          layout={{
            visibility: lanternLayerVisibility(),
            'icon-image': FAULT_OVERVIEW_ICON_IMAGE,
            'icon-size': FAULT_OVERVIEW_ICON_SIZE,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-pitch-alignment': 'viewport',
            'icon-rotation-alignment': 'viewport',
          }}
        />
      </DynamicLanternPointSource>

      {/* Selection sources stay tiny and independent from the main lantern
          source. Changing a group highlight no longer re-uploads every point. */}
      <Source id="lantern-selection-source" type="geojson" data={EMPTY_SELECTION_DATA} buffer={0}>
        <Layer
          id="lantern-selection-highlight"
          type="circle"
          minzoom={pointLayerMinZoom}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': SELECTION_RING_RADIUS,
            'circle-stroke-color': '#22c55e',
            'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
            'circle-stroke-opacity': SELECTION_RING_STROKE_OPACITY,
            'circle-pitch-alignment': 'map',
          }}
        />
      </Source>

      <Source id="affected-selection-source" type="geojson" data={EMPTY_SELECTION_DATA} buffer={0}>
        <Layer
          id="affected-selection-highlight"
          type="circle"
          minzoom={pointLayerMinZoom}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': AFFECTED_RING_RADIUS,
            'circle-stroke-color': '#f97316',
            'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
            'circle-stroke-opacity': SELECTION_RING_STROKE_OPACITY,
            'circle-pitch-alignment': 'map',
          }}
        />
      </Source>

      {lantern3dPartsGeoJson.features.length > 0 && (
        <CommittedGeoJsonSource
          id="lantern-3d-parts-source"
          data={lantern3dPartsGeoJson}
          buffer={0}
        >
          <Layer
            id="lantern-3d-base"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'base']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#a3a3a3' : '#737373',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 1,
            }}
          />
          <Layer
            id="lantern-3d-pole"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'pole']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': LANTERN_3D_POLE_COLOR,
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 1,
            }}
          />
          <Layer
            id="lantern-3d-top-collar"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'top-collar']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#94a3b8' : '#64748b',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 1,
            }}
          />
          <Layer
            id="lantern-3d-arm"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'arm']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#94a3b8' : '#64748b',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 1,
            }}
          />
          <Layer
            id="lantern-3d-lamp-head"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'lamp-head']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': LANTERN_3D_HEAD_COLOR,
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 1,
            }}
          />
          <Layer
            id="lantern-3d-lamp-glass"
            type="fill-extrusion"
            minzoom={LIVE_3D_LANTERN_MIN_ZOOM}
            filter={['==', ['get', 'part'], 'lamp-glass']}
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
            paint={{
              'fill-extrusion-color': LANTERN_3D_GLASS_COLOR,
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': 0.9,
            }}
          />
        </CommittedGeoJsonSource>
      )}

      {/* Out of service: a field report has this lantern marked as not in
          use. Last, so the X sits above the 3D pole at street level. Not a
          hit-test target; a click still lands on lantern-core beneath. */}
      <CommittedGeoJsonSource
        id="lantern-out-of-service-source"
        data={outOfServiceGeoJson}
        buffer={0}
      >
        <Layer
          id="lantern-out-of-service-icon"
          type="symbol"
          minzoom={pointLayerMinZoom}
          layout={{
            visibility: lanternLayerVisibility(showOutOfServiceMarks),
            'icon-image': OUT_OF_SERVICE_ICON_ID,
            'icon-size': OUT_OF_SERVICE_ICON_SIZE,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-pitch-alignment': 'viewport',
            'icon-rotation-alignment': 'viewport',
          }}
        />
      </CommittedGeoJsonSource>
    </>
  );
}

export default memo(LanternLayers);
