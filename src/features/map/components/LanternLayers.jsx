/* eslint-disable react/prop-types */
import { Layer, Source } from 'react-map-gl/mapbox';

export default function LanternLayers({
  isCameraMoving = false,
  isDarkMode,
  lantern3dPartsGeoJson,
  lanternsGeoJson,
  showDetailedLanterns,
  showOfflineCircles = false,
}) {
  return (
    <>
      <Source id="lantern-dots-source" type="geojson" data={lanternsGeoJson} buffer={0}>
        <Layer
          id="lantern-glow-outer"
          type="circle"
          paint={{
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
          }}
        />

        <Layer
          id="lantern-glow-inner"
          type="circle"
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
            'circle-blur': ['interpolate', ['linear'], ['zoom'], 10, 0.1, 14, 0.4, 18, 0.7],
            'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.2, 14, 0.42, 18, 0.38],
            'circle-pitch-alignment': 'map',
          }}
        />

        <Layer
          id="lantern-selection-highlight"
          type="circle"
          filter={['==', ['get', 'selected'], true]}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': [
              'interpolate', ['exponential', 2], ['zoom'],
              10, 0.1,
              14, 1.6,
              18, 25.6,
              20, 102.4,
            ],
            'circle-stroke-color': '#22c55e',
            'circle-stroke-width': [
              'interpolate', ['linear'], ['zoom'],
              10, 0.2,
              13, 1.0,
              18, 2.5,
              20, 3.5,
            ],
            'circle-stroke-opacity': 0.95,
            'circle-pitch-alignment': 'map',
          }}
        />

        <Layer
          id="affected-selection-highlight"
          type="circle"
          filter={['==', ['get', 'affectedSelected'], true]}
          paint={{
            'circle-color': 'transparent',
            'circle-radius': [
              'interpolate', ['exponential', 2], ['zoom'],
              10, 0.12,
              14, 1.9,
              18, 30.4,
              20, 121.6,
            ],
            'circle-stroke-color': '#f97316',
            'circle-stroke-width': [
              'interpolate', ['linear'], ['zoom'],
              10, 0.3,
              13, 1.2,
              18, 3.0,
              20, 4.0,
            ],
            'circle-stroke-opacity': 0.95,
            'circle-pitch-alignment': 'map',
          }}
        />

        {showOfflineCircles && (
          <Layer
            id="offline-selection-highlight"
            type="circle"
            filter={['==', ['get', 'state'], 'OFFLINE']}
            paint={{
              'circle-color': 'transparent',
              'circle-radius': [
                'interpolate', ['exponential', 2], ['zoom'],
                10, 0.1,
                14, 1.6,
                18, 25.6,
                20, 102.4,
              ],
              'circle-stroke-color': '#475569',
              'circle-stroke-width': [
                'interpolate', ['linear'], ['zoom'],
                10, 0.2,
                13, 1.0,
                18, 2.5,
                20, 3.5,
              ],
              'circle-stroke-opacity': 0.95,
              'circle-pitch-alignment': 'map',
            }}
          />
        )}
      </Source>

      {showDetailedLanterns && (
        <Source
          id="lantern-3d-parts-source"
          type="geojson"
          data={lantern3dPartsGeoJson}
          buffer={0}
        >
          <Layer
            id="lantern-3d-base"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'base']}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#a3a3a3' : '#737373',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': isCameraMoving ? 0.82 : 1,
            }}
          />
          <Layer
            id="lantern-3d-pole"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'pole']}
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
              'fill-extrusion-opacity': isCameraMoving ? 0.82 : 1,
            }}
          />
          <Layer
            id="lantern-3d-top-collar"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'top-collar']}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#94a3b8' : '#64748b',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': isCameraMoving ? 0.82 : 1,
            }}
          />
          <Layer
            id="lantern-3d-arm"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'arm']}
            paint={{
              'fill-extrusion-color': isDarkMode ? '#94a3b8' : '#64748b',
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': isCameraMoving ? 0.82 : 1,
            }}
          />
          <Layer
            id="lantern-3d-lamp-head"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'lamp-head']}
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
              'fill-extrusion-opacity': isCameraMoving ? 0.84 : 1,
            }}
          />
          <Layer
            id="lantern-3d-lamp-glass"
            type="fill-extrusion"
            minzoom={15}
            filter={['==', ['get', 'part'], 'lamp-glass']}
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
              'fill-extrusion-opacity': isCameraMoving ? 0.78 : 0.9,
            }}
          />
        </Source>
      )}
    </>
  );
}
