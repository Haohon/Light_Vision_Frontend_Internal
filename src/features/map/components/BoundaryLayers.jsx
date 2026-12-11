/* eslint-disable react/prop-types */
import { memo, useMemo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';
import { PARLIAMENT_COLORS, canonicalizeParliamentName } from '../mapConstants';
import { lightenHex, parliamentBorderLines } from '../parliamentBorders';

const PARLIAMENT_NAME = [
  'coalesce',
  ['get', 'Parliament'],
  ['get', 'PARLIMEN'],
  ['get', 'parlimen'],
  '',
];
const colorMatch = (colorOf) => [
  'match',
  PARLIAMENT_NAME,
  ...Object.entries(PARLIAMENT_COLORS).flatMap(([name, color]) => [name, colorOf(color)]),
  colorOf(PARLIAMENT_COLORS.TITIWANGSA),
];
const PARLIAMENT_COLOR_MATCH = colorMatch((color) => color);
// The dark map draws the border colours a quarter lighter, so the deep ones
// (Segambut's blue, Bandar Tun Razak's maroon) still stand out on it.
const PARLIAMENT_COLOR_MATCH_DARK = colorMatch((color) => lightenHex(color));

function BoundaryLayers({ geoJsonData, isDarkMode, parliamentLabelsGeoJson, selectedParliament }) {
  const normalizedSelected = selectedParliament
    ? canonicalizeParliamentName(selectedParliament)
    : null;
  // Each shared border once, in one colour (parliamentBorders.js).
  const borderLines = useMemo(
    () => (geoJsonData ? parliamentBorderLines(geoJsonData) : null),
    [geoJsonData],
  );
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
        </Source>
      )}
      {borderLines && (
        <Source id="parliament-borders" type="geojson" data={borderLines}>
          {/* User, 2 Nov: no borders once a parliament is picked -- the
              outline sat over its lanterns. The layer stays mounted and is
              hidden by visibility. Each border is one line now, so it is
              drawn solid: nothing under it to blend with. */}
          <Layer
            id="parliament-line"
            type="line"
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: normalizedSelected ? 'none' : 'visible',
            }}
            paint={{
              'line-color': isDarkMode ? PARLIAMENT_COLOR_MATCH_DARK : PARLIAMENT_COLOR_MATCH,
              'line-opacity': 0.95,
              'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 12, 2.4, 15, 3],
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
