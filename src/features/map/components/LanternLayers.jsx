/* eslint-disable react/prop-types */
import { memo, useEffect, useRef } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/mapbox';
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

// Dense parliament views can contain 2k-5k lanterns. At overview zoom, large
// blurred circles spend most GPU time painting the same pixels repeatedly.
// Keep every lantern visible as a compact colored point, then progressively
// restore its broad light pool as street-level detail becomes useful.
const DENSE_POINT_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.7,
  12, 1.1,
  14, 2,
  15.6, 4.5,
  18, 25,
];
const DENSE_POINT_BLUR = [
  'interpolate', ['linear'], ['zoom'],
  10, 0,
  14, 0.05,
  15.6, 0.12,
  18, 0.7,
];
const DENSE_POINT_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.72,
  14, 0.68,
  16, 0.52,
  18, 0.38,
];

// Preserve a visible glow in dense overview views without bringing back the
// very large blurred circles that caused most of the zoom-time fill-rate cost.
// This is one compact halo pass for every state. It cross-fades into the richer
// close-up pool below, so zooming never makes the lantern effect disappear.
const DENSE_OVERVIEW_GLOW_MAX_ZOOM = 16.7;
const DENSE_OVERVIEW_GLOW_RADIUS = [
  'interpolate', ['linear'], ['zoom'],
  10, 4,
  12, 6,
  14, 9,
  15.6, 13,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 9,
];
const DENSE_OVERVIEW_GLOW_BLUR = [
  'interpolate', ['linear'], ['zoom'],
  10, 0.85,
  14, 0.75,
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0.65,
];
const DENSE_OVERVIEW_GLOW_STATE_FACTOR = [
  'match', ['get', 'state'],
  'ON', 1,
  'DIM', 1,
  'CRITICAL', 0.95,
  'LANTERN_FAULT', 0.95,
  'SUPPLY_FAULT', 0.95,
  'DAY_BURNER', 0.95,
  'NODE_FAULT', 0.95,
  'SENSOR_FAULT', 0.95,
  'BLACKOUT', 0.9,
  'OFF', 0.78,
  'OFFLINE', 0.62,
  'UNKNOWN', 0.5,
  0.65,
];
const denseOverviewGlowStrength = (strength) => (
  ['*', strength, DENSE_OVERVIEW_GLOW_STATE_FACTOR]
);
const DENSE_OVERVIEW_GLOW_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  10, denseOverviewGlowStrength(0.52),
  12, denseOverviewGlowStrength(0.48),
  14, denseOverviewGlowStrength(0.42),
  15.6, denseOverviewGlowStrength(0.34),
  DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0,
];
const DENSE_EXPENSIVE_EFFECT_MIN_ZOOM = 15.6;
const DENSE_LIGHT_POOL_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  DENSE_EXPENSIVE_EFFECT_MIN_ZOOM, 0,
  16.2, 0.07,
  16.6, 0.105,
  18, 0.09,
  20, 0.06,
];
const DENSE_OUTER_GLOW_OPACITY = [
  'interpolate', ['linear'], ['zoom'],
  DENSE_EXPENSIVE_EFFECT_MIN_ZOOM, 0,
  16.2, 0.1,
  16.6, 0.18,
  18, 0.14,
];
const EMPTY_SELECTION_DATA = { type: 'FeatureCollection', features: [] };

const indexFeaturesById = (data) => {
  const featuresById = new Map();
  let hasDuplicateIds = false;
  (data?.features || []).forEach((feature) => {
    const id = feature?.id;
    if (id === null || id === undefined || featuresById.has(id)) {
      hasDuplicateIds = true;
      return;
    }
    featuresById.set(id, feature);
  });
  return { featuresById, hasDuplicateIds };
};

const pointFeaturesEqual = (left, right) => {
  if (left === right) return true;
  if (!left || !right || left.id !== right.id) return false;
  const leftCoordinates = left.geometry?.coordinates || [];
  const rightCoordinates = right.geometry?.coordinates || [];
  if (
    leftCoordinates[0] !== rightCoordinates[0]
    || leftCoordinates[1] !== rightCoordinates[1]
  ) return false;

  const leftProperties = left.properties || {};
  const rightProperties = right.properties || {};
  const leftKeys = Object.keys(leftProperties);
  const rightKeys = Object.keys(rightProperties);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key) => leftProperties[key] === rightProperties[key]);
};

function DynamicLanternPointSource({ data, children }) {
  const { current } = useMap();
  const initialDataRef = useRef(data);
  const appliedDataRef = useRef(data);
  const previousIndexRef = useRef(indexFeaturesById(data));

  useEffect(() => {
    if (data === appliedDataRef.current) return undefined;
    let animationFrame = 0;
    let cancelled = false;

    const applyUpdate = () => {
      if (cancelled) return;
      const source = current?.getMap?.()?.getSource('lantern-dots-source');
      if (!source) {
        animationFrame = window.requestAnimationFrame(applyUpdate);
        return;
      }

      const previousIndex = previousIndexRef.current;
      const nextIndex = indexFeaturesById(data);
      previousIndexRef.current = nextIndex;
      appliedDataRef.current = data;
      if (
        previousIndex.hasDuplicateIds
        || nextIndex.hasDuplicateIds
        || typeof source.updateData !== 'function'
      ) {
        source.setData(data);
        return;
      }

      const changedFeatures = [];
      nextIndex.featuresById.forEach((feature, id) => {
        if (!pointFeaturesEqual(previousIndex.featuresById.get(id), feature)) {
          changedFeatures.push(feature);
        }
      });
      previousIndex.featuresById.forEach((feature, id) => {
        if (nextIndex.featuresById.has(id)) return;
        changedFeatures.push({
          id: feature.id,
          type: 'Feature',
          geometry: null,
          properties: {},
        });
      });
      if (!changedFeatures.length) return;

      // updateData is ideal for heartbeat-sized changes, but switching map
      // scope can add/remove thousands of features. One full replacement is
      // both faster for that case and guarantees a clean source after reset.
      const fullReplacementThreshold = Math.max(
        100,
        Math.ceil(nextIndex.featuresById.size * 0.25)
      );
      if (changedFeatures.length > fullReplacementThreshold) {
        source.setData(data);
        return;
      }

      try {
        source.updateData({ type: 'FeatureCollection', features: changedFeatures });
      } catch (_) {
        source.setData(data);
      }
    };

    applyUpdate();
    return () => {
      cancelled = true;
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [current, data]);

  return (
    <Source
      id="lantern-dots-source"
      type="geojson"
      data={initialDataRef.current}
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
  showOfflineCircles = true,
  suppressLanternsDuringParliamentTransition = false,
}) {
  // A second large blurred pass is visually redundant when thousands of
  // lanterns overlap at parliament scale, and is one of the most expensive
  // WebGL layers to turn on after a camera transition.
  const hasPointZoomTransition = Number.isFinite(pointMinZoom);
  const hasDensePointSet = lanternsGeoJson.features.length > 1000;
  const useReducedGlow = hasDensePointSet
    && lanternsGeoJson.features.some((feature) => (
      feature.properties?.state === 'ON' || feature.properties?.state === 'DIM'
    ));
  const pointLayerMinZoom = hasPointZoomTransition
    ? Math.max(0, pointMinZoom - 0.3)
    : 0;
  const pointZoomFade = hasPointZoomTransition
    ? pointMinZoom - 0.3
    : 0;
  const expensiveEffectMinZoom = hasDensePointSet
    ? Math.max(pointLayerMinZoom, DENSE_EXPENSIVE_EFFECT_MIN_ZOOM)
    : pointLayerMinZoom;
  const expensiveEffectMaxZoom = showDetailedLanterns
    ? LIVE_3D_LANTERN_MIN_ZOOM + 0.35
    : 24;
  const lanternLayerVisibility = (visible = true) => (
    visible && !suppressLanternsDuringParliamentTransition ? 'visible' : 'none'
  );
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
  const denseOverviewGlowOpacity = hasPointZoomTransition
    ? [
      'interpolate', ['linear'], ['zoom'],
      pointZoomFade, 0,
      pointMinZoom, denseOverviewGlowStrength(0.38),
      DENSE_OVERVIEW_GLOW_MAX_ZOOM, 0,
    ]
    : DENSE_OVERVIEW_GLOW_OPACITY;
  return (
    <>
      <DynamicLanternPointSource data={lanternsGeoJson}>
        <Layer
          id="lantern-dense-overview-glow"
          type="circle"
          minzoom={pointLayerMinZoom}
          maxzoom={DENSE_OVERVIEW_GLOW_MAX_ZOOM}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects && hasDensePointSet) }}
          paint={{
            'circle-color': [
              'match', ['get', 'state'],
              'ON', '#fff4a8',
              'DIM', '#eab308',
              'CRITICAL', '#ef4444',
              'LANTERN_FAULT', '#ff3030',
              'SUPPLY_FAULT', '#60a5fa',
              'DAY_BURNER', '#fb923c',
              'NODE_FAULT', '#fb923c',
              'SENSOR_FAULT', '#fbbf24',
              'BLACKOUT', '#a78bfa',
              'OFF', '#7c8188',
              'OFFLINE', '#d1d7e0',
              'UNKNOWN', '#a7b0bd',
              '#7c8188',
            ],
            'circle-radius': DENSE_OVERVIEW_GLOW_RADIUS,
            'circle-blur': DENSE_OVERVIEW_GLOW_BLUR,
            'circle-opacity': denseOverviewGlowOpacity,
            'circle-pitch-alignment': 'map',
            'circle-pitch-scale': 'map',
          }}
        />

        <Layer
          id="lantern-light-pool"
          type="circle"
          minzoom={expensiveEffectMinZoom}
          maxzoom={expensiveEffectMaxZoom}
          filter={['in', ['get', 'state'], ['literal', ['ON', 'DIM']] ]}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects) }}
          paint={{
            ...LIGHT_POOL_PAINT,
            'circle-opacity': hasDensePointSet
              ? DENSE_LIGHT_POOL_OPACITY
              : fadePointOpacity(LIGHT_POOL_PAINT['circle-opacity'], 0.11, [18, 0.09]),
          }}
        />

        <Layer
          id="lantern-glow-outer"
          type="circle"
          minzoom={expensiveEffectMinZoom}
          maxzoom={expensiveEffectMaxZoom}
          filter={VISIBLE_GLOW_FILTER}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects && !useReducedGlow) }}
          paint={{
            ...OUTER_GLOW_PAINT,
            'circle-opacity': hasDensePointSet
              ? DENSE_OUTER_GLOW_OPACITY
              : fadePointOpacity(OUTER_GLOW_OPACITY, 0.213, [18, 0.14]),
          }}
        />

        <Layer
          id="lantern-active-glow-outer"
          type="circle"
          minzoom={expensiveEffectMinZoom}
          maxzoom={expensiveEffectMaxZoom}
          filter={['in', ['get', 'state'], ['literal', ['ON', 'DIM']]]}
          layout={{ visibility: lanternLayerVisibility(showGlowEffects && useReducedGlow) }}
          paint={{
            ...OUTER_GLOW_PAINT,
            'circle-opacity': hasDensePointSet
              ? DENSE_OUTER_GLOW_OPACITY
              : fadePointOpacity(OUTER_GLOW_OPACITY, 0.213, [18, 0.14]),
          }}
        />

        <Layer
          id="lantern-glow-inner"
          type="circle"
          minzoom={pointLayerMinZoom}
          filter={VISIBLE_GLOW_FILTER}
          layout={{ visibility: lanternLayerVisibility() }}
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
            'circle-radius': hasDensePointSet
              ? DENSE_POINT_RADIUS
              : ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 3.5, 15, 10, 18, 25],
            'circle-blur': hasDensePointSet
              ? DENSE_POINT_BLUR
              : (useReducedGlow ? 0 : ['interpolate', ['linear'], ['zoom'], 10, 0.1, 14, 0.4, 18, 0.7]),
            'circle-opacity': fadePointOpacity(
              hasDensePointSet
                ? DENSE_POINT_OPACITY
                : (useReducedGlow ? INNER_GLOW_OPACITY_REDUCED : INNER_GLOW_OPACITY),
              0.407,
              [18, 0.38]
            ),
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
            layout={{ visibility: lanternLayerVisibility(showOfflineCircles) }}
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
            layout={{ visibility: lanternLayerVisibility(showOfflineCircles) }}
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
            'circle-stroke-opacity': fadePointOpacity(0.95),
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
            layout={{ visibility: lanternLayerVisibility(showDetailedLanterns) }}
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
