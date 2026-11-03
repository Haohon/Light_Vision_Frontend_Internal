/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { canonicalizeParliamentName } from '../mapConstants';

const PARLIAMENT_COLOR_MATCH = [
  'match',
  ['coalesce', ['get', 'Parliament'], ['get', 'PARLIMEN'], ['get', 'parlimen'], ''],
  'KEPONG',
  '#e6194B',
  'BATU',
  '#3cb44b',
  'WANGSA MAJU',
  '#ffe119',
  'SEGAMBUT',
  '#4363d8',
  'SETIAWANGSA',
  '#f58231',
  'TITIWANGSA',
  '#911eb4',
  'BUKIT BINTANG',
  '#42d4f4',
  'LEMBAH PANTAI',
  '#f032e6',
  'SEPUTEH',
  '#bfef45',
  'CHERAS',
  '#fabed4',
  'BANDAR TUN RAZAK',
  '#469990',
  '#911eb4',
];

function BoundaryLayers({ geoJsonData, isDarkMode, parliamentLabelsGeoJson, selectedParliament }) {
  const normalizedSelected = selectedParliament
    ? canonicalizeParliamentName(selectedParliament)
    : null;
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
          {/* User, 2 Nov: no borders once a parliament is picked -- the
              outline sat over its lanterns. The layer stays mounted and is
              hidden by visibility. */}
          <Layer
            id="parliament-line"
            type="line"
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: normalizedSelected ? 'none' : 'visible',
            }}
            paint={{
              'line-color': PARLIAMENT_COLOR_MATCH,
              'line-opacity': 0.8,
              'line-width': 2,
            }}
          />
        </Source>
      )}

      {parliamentLabelsGeoJson && (
        <Source id="parliament-labels-source" type="geojson" data={parliamentLabelsGeoJson}>
          <Layer
            id="parliament-labels"
            type="symbol"
            layout={{
              'text-field': ['get', 'label'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 9, 12, 12, 15, 19],
              'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
              'text-transform': 'uppercase',
              'text-letter-spacing': 0.1,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            }}
            paint={{
              'text-color': isDarkMode ? '#ffffff' : '#0f172a',
              'text-halo-color': isDarkMode ? 'rgba(0, 0, 0, 0.88)' : 'rgba(255, 255, 255, 0.9)',
              'text-halo-width': 2.2,
              // Fade the constituency names out as the user zooms past district level
              // so they don't sit on top of the street/lantern detail.
              // A zoom expression has to be the input of the OUTER interpolate, so the
              // selection dimming lives in the interpolate's output stops.
              'text-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13.4,
                normalizedSelected
                  ? [
                      'case',
                      ['in', ['get', 'key'], ['literal', [normalizedSelected, selectedParliament]]],
                      1,
                      0.25,
                    ]
                  : 1,
                15,
                0,
              ],
            }}
          />
        </Source>
      )}
    </>
  );
}

export default memo(BoundaryLayers);
