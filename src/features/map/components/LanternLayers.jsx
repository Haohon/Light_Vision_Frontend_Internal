/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';
import {
  LANTERN_3D_GLASS_COLOR,
  LANTERN_3D_HEAD_COLOR,
  LANTERN_3D_POLE_COLOR,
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

const OUTER_GLOW_PAINT = {
  'circle-color': [
    'match', ['get', 'state'],
    'ON', '#fff27a',
    'DIM', '#e5a50a',
    'CRITICAL', '#ff334e',
    'LANTERN_FAULT', '#ff4d61',
    'SUPPLY_FAULT', '#ff334e',
    'DAY_BURNER', '#fb923c',
    'NODE_FAULT', '#c084fc',
    'SENSOR_FAULT', '#fde047',
    'BLACKOUT', '#ff334e',
    'ASSET_FAULT', '#ff334e',
    'PENDING_CONFIRMATION', '#fcd34d',
    'INCOMPLETE_TELEMETRY', '#94a3b8',
    'OFF', '#4f5359',
    'OFFLINE', 'transparent',
    'UNKNOWN', 'transparent',
    'transparent',
  ],
  'circle-radius': [
    'interpolate', ['linear'], ['zoom'],
    16.5, 3,
    18, 10,
    20, 18,
  ],
  'circle-blur': [
    'interpolate', ['linear'], ['zoom'],
    16.5, 0.2,
    18, 0.45,
    20, 0.5,
  ],
  'circle-opacity': [
    'interpolate', ['linear'], ['zoom'],
    16.5, 0.12,
    18, 0.2,
    20, 0.16,
  ],
  'circle-pitch-alignment': 'map',
  'circle-pitch-scale': 'map',
};

// A broad, soft ground pool gives the light a physical footprint when
// the map is pitched. Rendered only at close zoom for maximum frame rate.
const LIGHT_POOL_PAINT = {
  'circle-color': '#fff4a8',
  'circle-radius': [
    'interpolate', ['linear'], ['zoom'],
    17, 6,
    18.5, 20,
    20, 42,
  ],
  'circle-blur': 0.55,
  'circle-opacity': [
    'interpolate', ['linear'], ['zoom'],
    17, 0.04,
    18.5, 0.09,
    20, 0.06,
  ],
  'circle-pitch-alignment': 'map',
  'circle-pitch-scale': 'map',
};

// Offline lanterns carry no operational signal and are the largest population
// on the map, so their pale dots bury everything that does need attention.
// They are dropped from the overview glow unless the operator filters for
// Offline. The 3D pole layers are deliberately NOT filtered this way: once the
// camera is at pole level the map is showing physical assets, and an offline
// lantern is still a lantern standing on that street.
const HIDE_OFFLINE_GLOW_FILTER = ['!=', ['get', 'state'], 'OFFLINE'];

const VISIBLE_GLOW_FILTER = [
  '!',
  ['in', ['get', 'state'], ['literal', ['OFFLINE', 'UNKNOWN']]],
];

// Parliament-view overview: Site issue / Lantern fault / Day burner drop the
// soft halo so the solid icon marker from faultOverviewIcons reads cleanly,
// letting an operator tell the fault type apart from far away. Only the halo
// layer is filtered -- it already stops at DENSE_OVERVIEW_GLOW_MAX_ZOOM, so
// the close-in lantern view keeps its glow exactly as before.
const HIDE_FAULT_OVERVIEW_STATES_FILTER = [
  '!',
  ['in', ['get', 'state'], ['literal', FAULT_OVERVIEW_STATES]],
];

// Dense parliament views can contain 2k-5k lanterns. Keep every lantern visible
// as a compact point, then smoothly expand its light pool as zoom approaches street level.
const DENSE_POINT_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.7,
  12, 1.2,
  14, 2.0,
  16, 4.5,
  18, 12,
  20, 18,
];
const DENSE_POINT_BLUR = [
  'interpolate', ['linear'], ['zoom'],
  10, 0,
  14, 0.05,
  16, 0.1,
  18, 0.25,
];
const DENSE_POINT_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.72,
  13, 0.68,
  15, 0.60,
  17, 0.48,
  19, 0.38,
];

const GLOW_INNER_PAINT = {
  'circle-color': [
    'match', ['get', 'state'],
    'ON', '#fffbd1',
    'DIM', '#f2bd2e',
    'CRITICAL', '#ff334e',
    'LANTERN_FAULT', '#ff4d61',
    'SUPPLY_FAULT', '#ff334e',
    'DAY_BURNER', '#fb923c',
    'NODE_FAULT', '#c084fc',
    'SENSOR_FAULT', '#fde047',
    'BLACKOUT', '#ff334e',
    'ASSET_FAULT', '#ff334e',
    'PENDING_CONFIRMATION', '#fcd34d',
    'INCOMPLETE_TELEMETRY', '#94a3b8',
    'OFF', '#6b6f75',
    'OFFLINE', 'transparent',
    'UNKNOWN', 'transparent',
    'transparent',
  ],
  'circle-radius': DENSE_POINT_RADIUS,
  'circle-blur': DENSE_POINT_BLUR,
  'circle-opacity': DENSE_POINT_OPACITY,
  'circle-pitch-alignment': 'map',
  'circle-pitch-scale': 'map',
};

// Overview glow provides a vibrant, performant halo at overview and mid-range zooms.
const DENSE_OVERVIEW_GLOW_MAX_ZOOM = 16.5;

// Solid overview fault icon: noticeably bigger than the glow dot it
// replaces (which tops out around 5.5-7px radius / 11-14px across in this
// same zoom band), while staying legible in dense multi-fault parliaments.
const FAULT_OVERVIEW_ICON_SIZE = [
  'interpolate', ['linear'], ['zoom'],
  8, 0.34,
  11, 0.41,
  13, 0.48,
  15, 0.55,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0.6,
];
const DENSE_OVERVIEW_GLOW_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 2.2,
  12, 3.8,
  14, 5.5,
  15.5, 7,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 5.5,
];
const DENSE_OVERVIEW_GLOW_BLUR = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.4,
  13, 0.35,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0.3,
];
const DENSE_OVERVIEW_GLOW_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.45,
  12, 0.4,
  14, 0.3,
  15.5, 0.16,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0,
];


const EMPTY_SELECTION_DATA = { type: 'FeatureCollection', features: [] };
const SELECTION_RING_STROKE_OPACITY = 0.95;
const OFFLINE_DOT_OPACITY = 0.72;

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
  showGlowEffects = true,
  showDetailedLanterns,
  showOfflineLanterns = false,
  suppressLanternsDuringParliamentTransition = false,
}) {
  const pointLayerMinZoom = Number.isFinite(pointMinZoom) ? Math.max(0, pointMinZoom - 0.3) : 0;
  const expensiveEffectMinZoom = Math.max(pointLayerMinZoom, 16.5);
  const expensiveEffectMaxZoom = showDetailedLanterns
    ? LIVE_3D_LANTERN_MIN_ZOOM + 0.35
    : 24;
  const lanternLayerVisibility = (visible = true) => (
    visible && !suppressLanternsDuringParliamentTransition ? 'visible' : 'none'
  );

  return (
    <>
      <DynamicLanternPointSource data={lanternsGeoJson}>
        <Layer
          id="lantern-dense-overview-glow"
          type="circle"
          minzoom={pointLayerMinZoom}
          maxzoom={DENSE_OVERVIEW_GLOW_MAX_ZOOM}
          filter={showOfflineLanterns
            ? HIDE_FAULT_OVERVIEW_STATES_FILTER
            : ['all', HIDE_OFFLINE_GLOW_FILTER, HIDE_FAULT_OVERVIEW_STATES_FILTER]}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects) }}
          paint={{
            'circle-color': [
              'match', ['get', 'state'],
              'ON', '#fff4a8',
              'DIM', '#eab308',
              'CRITICAL', '#ff334e',
              'LANTERN_FAULT', '#ff4d61',
              'SUPPLY_FAULT', '#ff334e',
              'DAY_BURNER', '#fb923c',
              'NODE_FAULT', '#c084fc',
              'SENSOR_FAULT', '#fde047',
              'BLACKOUT', '#ff334e',
              'ASSET_FAULT', '#ff334e',
              'PENDING_CONFIRMATION', '#fcd34d',
              'INCOMPLETE_TELEMETRY', '#94a3b8',
              'OFF', '#555b63',
              'OFFLINE', '#d1d7e0',
              'UNKNOWN', '#a7b0bd',
              '#7c8188',
            ],
            'circle-radius': DENSE_OVERVIEW_GLOW_RADIUS,
            'circle-blur': DENSE_OVERVIEW_GLOW_BLUR,
            'circle-opacity': DENSE_OVERVIEW_GLOW_OPACITY,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        <Layer
          id="lantern-light-pool"
          type="circle"
          minzoom={expensiveEffectMinZoom}
          maxzoom={expensiveEffectMaxZoom}
          filter={['in', ['get', 'state'], ['literal', ['ON', 'DIM']]]}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects) }}
          paint={LIGHT_POOL_PAINT}
        />

        <Layer
          id="lantern-glow-outer"
          type="circle"
          minzoom={expensiveEffectMinZoom}
          maxzoom={expensiveEffectMaxZoom}
          filter={VISIBLE_GLOW_FILTER}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects) }}
          paint={OUTER_GLOW_PAINT}
        />

        {/* Unchanged: still every state at every zoom. This is also a lantern
            hit-test target (LANTERN_INTERACTION_LAYER_IDS), so it must keep
            its id and full zoom range or clicking a lantern breaks. At
            overview zoom its dot is a couple of pixels across and sits
            entirely underneath the solid fault marker drawn below. */}
        <Layer
          id="lantern-glow-inner"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={VISIBLE_GLOW_FILTER}
          layout={{ visibility: lanternLayerVisibility() }}
          paint={GLOW_INNER_PAINT}
        />

        {/* Parliament-view fault markers: solid, no blur, with an icon for
            the issue type. Stops at DENSE_OVERVIEW_GLOW_MAX_ZOOM, so the
            close-in lantern view keeps the glow/light-pool look untouched --
            those layers already only render from that zoom upwards. */}
        <Layer
          id="lantern-fault-overview-icon"
          type="symbol"
          minzoom={pointLayerMinZoom}
          maxzoom={DENSE_OVERVIEW_GLOW_MAX_ZOOM}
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

        {/* Keep conditional layers as direct Source children. react-map-gl
            injects the source id only into direct Layer elements. */}
        {showOfflineLanterns && (
          <Layer
            id="lantern-offline-overview-dot"
            source="lantern-dots-source"
            type="circle"
            minzoom={pointLayerMinZoom}
            maxzoom={17.5}
            filter={['==', ['get', 'state'], 'OFFLINE']}
            layout={{ visibility: lanternLayerVisibility(showOfflineLanterns) }}
            paint={{
              'circle-color': '#64748b',
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 1.25, 17.5, 3],
              'circle-opacity': OFFLINE_DOT_OPACITY,
              'circle-pitch-alignment': 'map',
            }}
          />
        )}
        {showOfflineLanterns && (
          <Layer
            id="offline-selection-highlight"
            source="lantern-dots-source"
            type="circle"
            minzoom={Math.max(17.5, pointLayerMinZoom || 0)}
            filter={['==', ['get', 'state'], 'OFFLINE']}
            layout={{ visibility: lanternLayerVisibility(showOfflineLanterns) }}
            paint={{
              'circle-color': 'transparent',
              'circle-radius': SELECTION_RING_RADIUS,
              'circle-stroke-color': '#475569',
              'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
              'circle-stroke-opacity': SELECTION_RING_STROKE_OPACITY,
              'circle-pitch-alignment': 'map',
            }}
          />
        )}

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
