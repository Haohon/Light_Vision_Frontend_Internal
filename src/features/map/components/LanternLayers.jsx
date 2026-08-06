/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';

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
    'CRITICAL', '#7f1d1d',
    'LANTERN_FAULT', '#e00000',
    'SUPPLY_FAULT', '#2563eb',
    'DAY_BURNER', '#f97316',
    'NODE_FAULT', '#f97316',
    'SENSOR_FAULT', '#f59e0b',
    'BLACKOUT', '#9467f4',
    'OFF', '#4f5359',
    'OFFLINE', 'transparent',
    'UNKNOWN', 'transparent',
    'transparent',
  ],
  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 13, 8, 15, 20, 18, 65],
  'circle-blur': ['interpolate', ['linear'], ['zoom'], 10, 0.2, 14, 0.8, 18, 1.2],
  'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.15, 14, 0.25, 18, 0.14],
  'circle-pitch-alignment': 'map',
  'circle-pitch-scale': 'map',
};

// A broad, very soft ground pool gives the light a physical footprint when
// the map is pitched. It is intentionally one additional GPU circle layer
// (rather than per-lantern DOM/canvas elements) so large city views remain
// responsive. Mapbox's map pitch alignment turns this into a ground ellipse.
const LIGHT_POOL_PAINT = {
  'circle-color': '#fff4a8',
  'circle-radius': [
    'interpolate', ['linear'], ['zoom'],
    10, 4,
    12, 10,
    14, 24,
    16, 52,
    18, 92,
    20, 128,
  ],
  'circle-blur': 1,
  'circle-opacity': [
    'interpolate', ['linear'], ['zoom'],
    10, 0.08,
    12, 0.11,
    14, 0.14,
    16, 0.12,
    18, 0.09,
    20, 0.06,
  ],
  'circle-pitch-alignment': 'map',
  'circle-pitch-scale': 'map',
};

const VISIBLE_GLOW_FILTER = [
  '!',
  ['in', ['get', 'state'], ['literal', ['OFFLINE', 'UNKNOWN']]],
];

const OUTER_GLOW_OPACITY = OUTER_GLOW_PAINT['circle-opacity'];
const INNER_GLOW_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.2,
  14, 0.42,
  18, 0.38,
];

const INNER_GLOW_OPACITY_REDUCED = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.08,
  14, 0.25,
  18, 0.38,
];

function LanternLayers({
  isDarkMode,
  lantern3dPartsGeoJson,
  lanternsGeoJson,
  pointMinZoom,
  showGlowEffects = true,
  showDetailedLanterns,
  showOfflineCircles = true,
}) {
  // A second large blurred pass is visually redundant when thousands of
  // lanterns overlap at parliament scale, and is one of the most expensive
  // WebGL layers to turn on after a camera transition.
  // Parliament selections must all use the same full glow treatment. Keep the
  // reduced pass only for the true city-wide point view, where pointMinZoom is
  // supplied and the larger source can benefit from the optimization.
  const useReducedGlow = Number.isFinite(pointMinZoom)
    && lanternsGeoJson.features.length > 2500
    && lanternsGeoJson.features.some((feature) => (
      feature.properties?.state === 'ON' || feature.properties?.state === 'DIM'
    ));
  const hasPointZoomTransition = Number.isFinite(pointMinZoom);
  const pointLayerMinZoom = hasPointZoomTransition
    ? Math.max(0, pointMinZoom - 0.3)
    : 0;
  const pointZoomFade = hasPointZoomTransition
    ? pointMinZoom - 0.3
    : 0;
  const fadePointOpacity = (opacity, opacityAtThreshold = opacity, laterStops = []) => (
    hasPointZoomTransition
      ? [
        'interpolate', ['linear'], ['zoom'],
        pointZoomFade, 0,
        pointMinZoom, opacityAtThreshold,
        ...laterStops,
      ]
      : opacity
  );

  return (
    <>
      <Source id="lantern-dots-source" type="geojson" data={lanternsGeoJson} buffer={0}>
        <Layer
          id="lantern-light-pool"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={['in', ['get', 'state'], ['literal', ['ON', 'DIM']] ]}
          layout={{ visibility: showGlowEffects ? 'visible' : 'none' }}
          paint={{
            ...LIGHT_POOL_PAINT,
            'circle-opacity': fadePointOpacity(
              LIGHT_POOL_PAINT['circle-opacity'],
              0.11,
              [18, 0.09]
            ),
          }}
        />

        <Layer
          id="lantern-glow-outer"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={VISIBLE_GLOW_FILTER}
          layout={{ visibility: showGlowEffects && !useReducedGlow ? 'visible' : 'none' }}
          paint={{
            ...OUTER_GLOW_PAINT,
            'circle-opacity': fadePointOpacity(
              OUTER_GLOW_OPACITY,
              0.213,
              [18, 0.14]
            ),
          }}
        />

        <Layer
          id="lantern-active-glow-outer"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={['in', ['get', 'state'], ['literal', ['ON', 'DIM']]]}
          layout={{ visibility: showGlowEffects && useReducedGlow ? 'visible' : 'none' }}
          paint={{
            ...OUTER_GLOW_PAINT,
            'circle-opacity': fadePointOpacity(
              OUTER_GLOW_OPACITY,
              0.213,
              [18, 0.14]
            ),
          }}
        />

        <Layer
          id="lantern-glow-inner"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={VISIBLE_GLOW_FILTER}
          paint={{
            'circle-color': [
              'match', ['get', 'state'],
              'ON', '#fffbd1',
              'DIM', '#f2bd2e',
              'CRITICAL', '#991b1b',
              'LANTERN_FAULT', '#ff3030',
              'SUPPLY_FAULT', '#60a5fa',
              'DAY_BURNER', '#fb923c',
              'NODE_FAULT', '#fb923c',
              'SENSOR_FAULT', '#fbbf24',
              'BLACKOUT', '#b195ff',
              'OFF', '#6b6f75',
              'OFFLINE', 'transparent',
              'UNKNOWN', 'transparent',
              'transparent',
            ],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 3.5, 15, 10, 18, 25],
            'circle-blur': useReducedGlow ? 0 : ['interpolate', ['linear'], ['zoom'], 10, 0.1, 14, 0.4, 18, 0.7],
            'circle-opacity': fadePointOpacity(useReducedGlow ? INNER_GLOW_OPACITY_REDUCED : INNER_GLOW_OPACITY, 0.407, [18, 0.38]),
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        {/* Keep conditional layers as direct Source children. react-map-gl
            injects the source id only into direct Layer elements. */}
        {showOfflineCircles && (
          <Layer
            id="lantern-offline-overview-dot"
            source="lantern-dots-source"
            type="circle"
            minzoom={pointLayerMinZoom}
            maxzoom={17.5}
            filter={['==', ['get', 'state'], 'OFFLINE']}
            paint={{
              'circle-color': '#64748b',
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 1.25, 17.5, 3],
              'circle-opacity': fadePointOpacity(0.72),
              'circle-pitch-alignment': 'map',
            }}
          />
        )}
        {showOfflineCircles && (
          <Layer
            id="offline-selection-highlight"
            source="lantern-dots-source"
            type="circle"
            minzoom={Math.max(17.5, pointLayerMinZoom || 0)}
            filter={['==', ['get', 'state'], 'OFFLINE']}
            paint={{
              'circle-color': 'transparent',
              'circle-radius': SELECTION_RING_RADIUS,
              'circle-stroke-color': '#475569',
              'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
              'circle-stroke-opacity': fadePointOpacity(0.95),
              'circle-pitch-alignment': 'map',
            }}
          />
        )}

        {/* Selection layers must follow the offline layer. Most assets in a
            selected group can be offline, and the equal-radius gray ring used
            to paint over their green selected ring. */}
        <Layer
          id="lantern-selection-highlight"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={['==', ['get', 'selected'], true]}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': SELECTION_RING_RADIUS,
            'circle-stroke-color': '#22c55e',
            'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
            'circle-stroke-opacity': fadePointOpacity(0.95),
            'circle-pitch-alignment': 'map',
          }}
        />

        <Layer
          id="affected-selection-highlight"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={['==', ['get', 'affectedSelected'], true]}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': AFFECTED_RING_RADIUS,
            'circle-stroke-color': '#f97316',
            'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
            'circle-stroke-opacity': fadePointOpacity(0.95),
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
            paint={{
              'fill-extrusion-color': [
                'match', ['get', 'state'],
                'OFFLINE', '#e0f2fe',
                'UNKNOWN', '#e0f2fe',
                'OFF', '#475569',
                '#94a3b8',
              ],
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
            paint={{
              'fill-extrusion-color': [
                'match', ['get', 'state'],
                'ON', '#d4d4d4',
                'DIM', '#a3a3a3',
                'CRITICAL', '#450a0a',
                'LANTERN_FAULT', '#7f1d1d',
                'SUPPLY_FAULT', '#1e3a8a',
                'DAY_BURNER', '#7c2d12',
                'NODE_FAULT', '#7c2d12',
                'SENSOR_FAULT', '#78350f',
                'BLACKOUT', '#4c1d95',
                'OFF', '#64748b',
                'OFFLINE', '#94a3b8',
                'UNKNOWN', '#94a3b8',
                '#64748b',
              ],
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
            layout={{ visibility: showDetailedLanterns ? 'visible' : 'none' }}
            paint={{
              'fill-extrusion-color': [
                'match', ['get', 'state'],
                'ON', '#fff7cc',
                'DIM', '#fde68a',
                'CRITICAL', '#7f1d1d',
                'LANTERN_FAULT', '#ef4444',
                'SUPPLY_FAULT', '#60a5fa',
                'DAY_BURNER', '#fb923c',
                'NODE_FAULT', '#fb923c',
                'SENSOR_FAULT', '#fbbf24',
                'BLACKOUT', '#8b5cf6',
                'OFF', '#cbd5e1',
                'OFFLINE', '#f1f5f9',
                'UNKNOWN', '#f1f5f9',
                '#cbd5e1',
              ],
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
