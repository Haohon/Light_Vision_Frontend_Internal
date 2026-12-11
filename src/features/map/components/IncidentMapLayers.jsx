/* eslint-disable react/prop-types */
import { Layer, Source } from 'react-map-gl/mapbox';
import { INCIDENT_NIGHT_STATUS } from '../../incidents/incidentNightMap';
import { RINGED_HISTORIES } from '../incidentNightIcons';

/*
 * Status lights (user, 4 Dec 2026: "rather than this balloon pin ... can u
 * make this first"): each lantern is a glowing dot on the lantern itself, so
 * nothing stands up off the road and every light can be clicked.
 *   colour  how the night ended -- red still affected, green recovered
 *   ring    the last 7 nights   -- cyan with two pulse rings for New, a violet
 *                                  double ring for Reoccurring, none for
 *                                  Continuous
 * Zoomed into a street, the incident type's glyph shows inside the light.
 * One marker per lantern, never clustered.
 */

const isSelected = ['boolean', ['get', 'selected'], false];

// The zoom curve has to stay top-level, so the selection branch lives in each
// stop's output.
const byZoom = (stops, grow = 0) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops.flatMap(([zoom, radius]) => [
    zoom,
    grow ? ['case', isSelected, radius + grow, radius] : radius,
  ]),
];

const STATUS_COLOR = [
  'match',
  ['get', 'status'],
  'recovered',
  INCIDENT_NIGHT_STATUS.recovered.color,
  INCIDENT_NIGHT_STATUS.affected.color,
];

// Lighter than the panel's history colours, to read on the dark basemap.
const NEW_RING = '#22d3ee';
const REOCCURRING_RING = '#a78bfa';
const HISTORY_RING = ['match', ['get', 'history'], 'new', NEW_RING, REOCCURRING_RING];

const CORE_RADIUS = [
  [10, 2],
  [12, 2.4],
  [14, 3.3],
  [16, 5.2],
  [17, 7],
  [19, 11],
];
const ringOutside = (gap) => CORE_RADIUS.map(([zoom, radius]) => [zoom, radius + gap]);

// Under everything else: recovered, then still affected, then the ringed
// histories, then the picked lantern.
const SORT_KEY = [
  'case',
  isSelected,
  3,
  ['in', ['get', 'history'], ['literal', [...RINGED_HISTORIES]]],
  2,
  ['==', ['get', 'status'], 'affected'],
  1,
  0,
];

const HISTORY_LABEL = [
  'case',
  ['==', ['get', 'clock'], ''],
  ['coalesce', ['get', 'group_id'], ''],
  ['concat', ['get', 'clock'], ' ', ['coalesce', ['get', 'group_id'], '']],
];

const LABEL_FONT = ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'];

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function IncidentMapLayers({ incidentNight, isIncidentMode }) {
  return (
    <>
      {isIncidentMode && (
        <Source id="incident-night-source" type="geojson" data={incidentNight.geoJson} buffer={32}>
          {/* Invisible hit area keeps small lights easy to click. */}
          <Layer
            id="incident-night-hit-area"
            type="circle"
            paint={{
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 7, 16, 13, 19, 17],
              'circle-color': '#000000',
              'circle-opacity': 0.01,
            }}
          />
          <Layer
            id="incident-night-glow"
            type="circle"
            layout={{ 'circle-sort-key': SORT_KEY }}
            paint={{
              'circle-radius': byZoom(
                [
                  [10, 5],
                  [12, 6],
                  [14, 9],
                  [16, 15],
                  [19, 24],
                ],
                4,
              ),
              'circle-color': STATUS_COLOR,
              'circle-opacity': ['case', isSelected, 0.45, 0.3],
              'circle-blur': 0.85,
            }}
          />
          {/* New: two still pulse rings round the light. */}
          {[
            ['outer', 13, 0.28],
            ['inner', 4.5, 0.55],
          ].map(([key, gap, opacity]) => (
            <Layer
              key={key}
              id={`incident-night-pulse-${key}`}
              type="circle"
              filter={['==', ['get', 'history'], 'new']}
              paint={{
                'circle-radius': byZoom(ringOutside(gap + 6.5)),
                'circle-color': 'rgba(0,0,0,0)',
                'circle-stroke-width': 1.6,
                'circle-stroke-color': NEW_RING,
                'circle-stroke-opacity': opacity,
              }}
            />
          ))}
          <Layer
            id="incident-night-core"
            type="circle"
            layout={{ 'circle-sort-key': SORT_KEY }}
            paint={{
              'circle-radius': byZoom(CORE_RADIUS, 2.5),
              'circle-color': STATUS_COLOR,
              'circle-stroke-width': ['case', isSelected, 2.5, 1],
              'circle-stroke-color': [
                'case',
                isSelected,
                '#ffffff',
                ['==', ['get', 'status'], 'recovered'],
                '#dcfce7',
                '#fecaca',
              ],
              'circle-stroke-opacity': ['case', isSelected, 1, 0.75],
            }}
          />
          <Layer
            id="incident-night-history-ring"
            type="circle"
            filter={['in', ['get', 'history'], ['literal', [...RINGED_HISTORIES]]]}
            paint={{
              'circle-radius': byZoom(ringOutside(3.6), 2.5),
              'circle-color': 'rgba(0,0,0,0)',
              'circle-stroke-width': 2.2,
              'circle-stroke-color': HISTORY_RING,
            }}
          />
          <Layer
            id="incident-night-history-ring-outer"
            type="circle"
            filter={['==', ['get', 'history'], 'reoccurring']}
            paint={{
              'circle-radius': byZoom(ringOutside(7), 2.5),
              'circle-color': 'rgba(0,0,0,0)',
              'circle-stroke-width': 1.5,
              'circle-stroke-color': REOCCURRING_RING,
              'circle-stroke-opacity': 0.85,
            }}
          />
          {/* Zoomed into a street: the incident type inside the light. */}
          <Layer
            id="incident-night-glyph"
            type="symbol"
            minzoom={16.4}
            layout={{
              'icon-image': ['get', 'glyph'],
              'icon-size': ['interpolate', ['linear'], ['zoom'], 16.4, 0.42, 17, 0.55, 19, 0.85],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          {/* New and Reoccurring: when the fault began and its road group. */}
          <Layer
            id="incident-night-history-label"
            type="symbol"
            filter={['in', ['get', 'history'], ['literal', [...RINGED_HISTORIES]]]}
            layout={{
              'text-field': [
                'step',
                ['zoom'],
                HISTORY_LABEL,
                17.2,
                ['concat', HISTORY_LABEL, '\n', ['get', 'lantern_id']],
              ],
              'text-size': 11,
              'text-font': LABEL_FONT,
              'text-offset': [0, 1.2],
              'text-anchor': 'top',
              'text-optional': true,
              'text-padding': 4,
            }}
            paint={{
              'text-color': ['match', ['get', 'history'], 'new', '#67e8f9', '#c4b5fd'],
              'text-halo-color': '#020617',
              'text-halo-width': 1.6,
            }}
          />
          <Layer
            id="incident-night-label"
            type="symbol"
            minzoom={17.2}
            filter={['!', ['in', ['get', 'history'], ['literal', [...RINGED_HISTORIES]]]]}
            layout={{
              'text-field': ['get', 'lantern_id'],
              'text-size': 9,
              'text-font': LABEL_FONT,
              'text-offset': [0, 1.1],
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
