/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { canonicalizeParliamentName } from '../mapConstants';

const PARLIAMENT_COLOR_MATCH = [
  'match',
  ['coalesce', ['get', 'Parliament'], ['get', 'PARLIMEN'], ['get', 'parlimen'], ''],
  'KEPONG', '#e6194B',
  'BATU', '#3cb44b',
  'WANGSA MAJU', '#ffe119',
  'SEGAMBUT', '#4363d8',
  'SETIAWANGSA', '#f58231',
  'TITIWANGSA', '#911eb4',
  'BUKIT BINTANG', '#42d4f4',
  'LEMBAH PANTAI', '#f032e6',
  'SEPUTEH', '#bfef45',
  'CHERAS', '#fabed4',
  'BANDAR TUN RAZAK', '#469990',
  '#911eb4',
];

function BoundaryLayers({
  geoJsonData,
  isDarkMode,
  parliamentLabelsGeoJson,
  selectedParliament,
}) {
  const normalizedSelected = selectedParliament ? canonicalizeParliamentName(selectedParliament) : null;
  const isSelectedFilter = normalizedSelected ? [
    'in',
    ['coalesce', ['get', 'Parliament'], ['get', 'PARLIMEN'], ['get', 'parlimen'], ''],
    ['literal', [normalizedSelected, selectedParliament]]
  ] : false;

  return (
    <>
      {geoJsonData && (
        <Source id="parliaments" type="geojson" data={geoJsonData}>
          <Layer
            id="parliament-fill"
            type="fill"
            paint={{
              'fill-color': PARLIAMENT_COLOR_MATCH,
              'fill-opacity': 0,
            }}
          />
          <Layer
            id="parliament-line"
            type="line"
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{
              'line-color': PARLIAMENT_COLOR_MATCH,
              'line-opacity': normalizedSelected
                ? ['case', isSelectedFilter, 1, 0.15]
                : 0.8,
              'line-width': normalizedSelected
                ? ['case', isSelectedFilter, 4, 1.5]
                : 2,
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
              'text-opacity': normalizedSelected
                ? ['case', ['in', ['get', 'key'], ['literal', [normalizedSelected, selectedParliament]]], 1, 0.25]
                : 1,
            }}
          />
        </Source>
      )}
    </>
  );
}

export default memo(BoundaryLayers);
