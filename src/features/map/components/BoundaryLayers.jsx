/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';

function BoundaryLayers({
  isDarkMode,
  parliamentLabelsGeoJson,
  styledGeoJsonData,
}) {
  return (
    <>
      {styledGeoJsonData && (
        <Source id="parliaments" type="geojson" data={styledGeoJsonData}>
          <Layer
            id="parliament-fill"
            type="fill"
            paint={{
              'fill-color': ['get', 'color'],
              'fill-opacity': ['get', 'fillOpacity'],
              'fill-opacity-transition': { duration: 300, delay: 0 },
            }}
          />
          <Layer
            id="parliament-line"
            type="line"
            filter={['!=', ['get', 'isSelected'], true]}
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{
              'line-color': ['get', 'color'],
              'line-opacity': ['get', 'lineOpacity'],
              'line-width': ['get', 'weight'],
              'line-opacity-transition': { duration: 320, delay: 0 },
              'line-width-transition': { duration: 320, delay: 0 },
            }}
          />
          <Layer
            id="parliament-selected-line"
            type="line"
            filter={['==', ['get', 'isSelected'], true]}
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{
              'line-color': ['get', 'color'],
              'line-opacity': 1,
              'line-width': ['+', ['get', 'weight'], 1],
              'line-opacity-transition': { duration: 320, delay: 0 },
              'line-width-transition': { duration: 320, delay: 0 },
            }}
          />
        </Source>
      )}

      {parliamentLabelsGeoJson && (
        <Source
          id="parliament-labels-source"
          type="geojson"
          data={parliamentLabelsGeoJson}
        >
          <Layer
            id="parliament-labels"
            type="symbol"
            layout={{
              'text-field': ['get', 'label'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 12, 12, 16, 15, 26],
              'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
              'text-transform': 'uppercase',
              'text-letter-spacing': 0.1,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            }}
            paint={{
              'text-color': isDarkMode ? '#ffffff' : '#0f172a',
              'text-halo-color': isDarkMode
                ? 'rgba(0, 0, 0, 0.88)'
                : 'rgba(255, 255, 255, 0.9)',
              'text-halo-width': 2.8,
              'text-opacity': ['get', 'opacity'],
              'text-opacity-transition': { duration: 320, delay: 0 },
            }}
          />
        </Source>
      )}
    </>
  );
}

export default memo(BoundaryLayers);
