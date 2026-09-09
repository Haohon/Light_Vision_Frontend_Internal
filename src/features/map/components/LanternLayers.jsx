/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';
import {
  LANTERN_3D_GLASS_COLOR,
  LANTERN_3D_HEAD_COLOR,
  LANTERN_3D_POLE_COLOR,
  LANTERN_CORE_COLOR,
  LANTERN_SHADOW_COLOR,
} from '../lanternPaint';
import {
  FAULT_OVERVIEW_ICON_IMAGE,
  FAULT_OVERVIEW_STATES,
} from '../faultOverviewIcons';

// Selection rings identify the pole base; they should not grow with the
// detailed arm geometry or cover neighbouring arm click targets at high zoom.
const SELECTION_RING_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 1,
  14, 4,
  16, 10,
  18, 18,
  20, 22,
  22, 24,
];

const AFFECTED_RING_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 1,
  14, 5,
  16, 12,
  18, 21,
  20, 25,
  22, 28,
];

const SELECTION_RING_STROKE_WIDTH = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.5,
  14, 1.25,
  18, 2,
  22, 2.5,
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
  'interpolate', ['exponential', 1.5], ['zoom'],
  8, 1.8,
  10, 2.8,
  12, 4.5,
  14, 7,
  16, 12,
  18, 24,
  20, 38,
  22, 52,
];

// A soft halo around the core, not a body of its own. Enough falloff that the
// edge is not a rim, not so much that it becomes a haze.
const SHADOW_BLUR = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.5,
  14, 0.45,
  18, 0.4,
  22, 0.36,
];

// Deliberately low. The shadow's job is to give the core a little weight and
// let dense clusters bleed together; the core is what marks the lantern.
const SHADOW_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.26,
  13, 0.3,
  16, 0.34,
  18, 0.32,
  20, 0.26,
];

// The wide ground pool, one scale up from the base disc and on the same
// exponential curve. Close zoom only, as it was before the shadow rewrite: at
// this radius it would be pure overdraw across a whole parliament, and at that
// zoom there is nothing for it to add.
const POOL_MIN_ZOOM = 16.5;
const POOL_RADIUS = [
  'interpolate', ['exponential', 1.5], ['zoom'],
  16.5, 6,
  18.5, 20,
  20, 40,
  22, 60,
];
const POOL_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  17, 0.06,
  18.5, 0.11,
  20, 0.08,
];

// The pole. Small and sharp against its own shadow, and the layer that has to
// stay clickable.
// Back to the old inner-dot sizing (0.7 -> 2 -> 18px). It was the most
// visible element of the previous stack, and at anything less it reads as a
// pinprick in the middle of the widened disc rather than as the pole.
const CORE_RADIUS = [
  'interpolate', ['exponential', 1.5], ['zoom'],
  8, 0.8,
  10, 1.3,
  12, 2.1,
  14, 3.1,
  16, 6,
  18, 11,
  20, 15,
  22, 19,
];

// Eased off at close zoom, as the old dot was: by then the disc beneath it and
// the 3D model above it are both carrying the lantern.
const CORE_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.88,
  14, 0.85,
  17, 0.7,
  20, 0.58,
];

// OFF is by far the largest population -- an entire city of unlit lanterns in
// daylight -- so its shadows are held back a little. Enough to keep a lit or
// faulty lantern the thing that stands out, not enough to hide coverage.
const OFF_SHADOW_RADIUS_FACTOR = 0.88;
const OFF_SHADOW_OPACITY_FACTOR = 0.8;
const offShadowScale = (base, factor) => [
  '*', base, ['match', ['get', 'status'], 'OFF', factor, 1],
];

// Parliament-view overview: Site issue / Lantern fault / Day burner drop their
// shadow so the solid icon marker from faultOverviewIcons reads cleanly,
// letting an operator tell the fault type apart from far away. The core still
// draws underneath it, and stays the hit-test target.
const FAULT_OVERVIEW_MAX_ZOOM = 16.5;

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
  ['in', ['get', 'state'], ['literal', FAULT_OVERVIEW_STATES]],
];

// Solid overview fault icon, sized to stay legible in dense multi-fault
// parliaments without burying the streets around it.
const FAULT_OVERVIEW_ICON_SIZE = [
  'interpolate', ['linear'], ['zoom'],
  8, 0.34,
  11, 0.41,
  13, 0.48,
  15, 0.55,
  FAULT_OVERVIEW_MAX_ZOOM, 0.6,
];

const EMPTY_SELECTION_DATA = { type: 'FeatureCollection', features: [] };
const SELECTION_RING_STROKE_OPACITY = 0.95;

function DynamicLanternPointSource({ data, children }) {
  return (
    <Source
      id="lantern-dots-source"
      type="geojson"
      data={data}
      buffer={0}
      dynamic
    >
      {children}
    </Source>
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
}) {
  const pointLayerMinZoom = Number.isFinite(pointMinZoom) ? Math.max(0, pointMinZoom - 0.3) : 0;
  const lanternLayerVisibility = (visible = true) => (
    visible && !suppressLanternsDuringParliamentTransition ? 'visible' : 'none'
  );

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
            'circle-radius': POOL_RADIUS,
            'circle-blur': 0.55,
            'circle-opacity': offShadowScale(POOL_OPACITY, OFF_SHADOW_OPACITY_FACTOR),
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
            'circle-radius': offShadowScale(SHADOW_RADIUS, OFF_SHADOW_RADIUS_FACTOR),
            'circle-blur': SHADOW_BLUR,
            'circle-opacity': offShadowScale(SHADOW_OPACITY, OFF_SHADOW_OPACITY_FACTOR),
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
            'circle-radius': offShadowScale(SHADOW_RADIUS, OFF_SHADOW_RADIUS_FACTOR),
            'circle-blur': SHADOW_BLUR,
            'circle-opacity': offShadowScale(SHADOW_OPACITY, OFF_SHADOW_OPACITY_FACTOR),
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
            'circle-radius': CORE_RADIUS,
            'circle-blur': 0.15,
            'circle-opacity': CORE_OPACITY,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* Parliament-view fault markers: solid, no blur, with an icon for
            the issue type. Stops at FAULT_OVERVIEW_MAX_ZOOM, past which the
            fault's own shadow and the 3D model carry it instead. */}
        <Layer
          id="lantern-fault-overview-icon"
          type="symbol"
          minzoom={pointLayerMinZoom}
          maxzoom={FAULT_OVERVIEW_MAX_ZOOM}
          filter={['in', ['get', 'state'], ['literal', FAULT_OVERVIEW_STATES]]}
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
      <Source
        id="lantern-selection-source"
        type="geojson"
        data={EMPTY_SELECTION_DATA}
        buffer={0}
      >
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

      <Source
        id="affected-selection-source"
        type="geojson"
        data={EMPTY_SELECTION_DATA}
        buffer={0}
      >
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
        <Source
          id="lantern-3d-parts-source"
          type="geojson"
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
        </Source>
      )}
    </>
  );
}

export default memo(LanternLayers);
