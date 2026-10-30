/* eslint-disable react/prop-types */
import { Layer, Source } from 'react-map-gl/mapbox';

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function IncidentMapLayers({ incidentNight, isIncidentMode }) {
  return (
    <>
      {isIncidentMode && (
        <Source id="incident-night-source" type="geojson" data={incidentNight.geoJson} buffer={32}>
          {/* Invisible hit area keeps small pins easy to click. */}
          <Layer
            id="incident-night-hit-area"
            type="circle"
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 7, 16, 13, 19, 17],
              'circle-color': '#000000',
              'circle-opacity': 0.01,
            }}
          />
          {/* One marker per lantern — never clustered. */}
          <Layer
            id="incident-night-marker"
            type="symbol"
            layout={{
              'icon-image': ['get', 'pin'],
              // The selected marker grows instead of gaining a ring. The
              // zoom curve has to stay top-level, so the selection branch
              // lives in each interpolate output rather than wrapping it.
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                10,
                ['case', ['boolean', ['get', 'selected'], false], 0.57, 0.42],
                13,
                ['case', ['boolean', ['get', 'selected'], false], 0.78, 0.58],
                15.5,
                ['case', ['boolean', ['get', 'selected'], false], 1.08, 0.8],
                18,
                ['case', ['boolean', ['get', 'selected'], false], 1.35, 1],
              ],
              'icon-anchor': 'bottom',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'symbol-sort-key': [
                'case',
                ['boolean', ['get', 'selected'], false],
                0,
                ['boolean', ['get', 'repeated'], false],
                1,
                ['==', ['get', 'status'], 'affected'],
                2,
                3,
              ],
            }}
          />
          <Layer
            id="incident-night-label"
            type="symbol"
            minzoom={17.2}
            layout={{
              'text-field': ['get', 'lantern_id'],
              'text-size': 9,
              'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'],
              'text-offset': [0, 0.7],
              'text-anchor': 'top',
              'text-optional': true,
              'text-padding': 8,
            }}
            paint={{
              'text-color': '#e2e8f0',
              'text-halo-color': '#0f172a',
              'text-halo-width': 1.5,
            }}
          />
        </Source>
      )}
    </>
  );
}
