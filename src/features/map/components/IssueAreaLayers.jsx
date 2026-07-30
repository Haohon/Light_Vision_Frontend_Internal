/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';

const EMPTY_HOVER_DATA = { type: 'FeatureCollection', features: [] };

function IssueAreaLayers({ data, hoveredFeature, isDarkMode }) {
  const hoverData = hoveredFeature
    ? { type: 'FeatureCollection', features: [hoveredFeature] }
    : EMPTY_HOVER_DATA;

  return (
    <>
      <Source id="issue-area-source" type="geojson" data={data}>
        <Layer
          id="issue-area-column"
          type="fill-extrusion"
          minzoom={1}
          paint={{
            'fill-extrusion-color': ['coalesce', ['get', 'color'], '#f97316'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': isDarkMode ? 0.78 : 0.68,
            'fill-extrusion-vertical-gradient': true,
          }}
        />
        <Layer
          id="issue-area-count"
          type="symbol"
          minzoom={9}
          layout={{
            'text-field': ['to-string', ['get', 'count']],
            'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 14],
            'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
            'text-allow-overlap': false,
          }}
          paint={{
            'text-color': '#ffffff',
            'text-halo-color': '#111827',
            'text-halo-width': 1.5,
          }}
        />
      </Source>

      <Source id="issue-area-hover-source" type="geojson" data={hoverData}>
        <Layer
          id="issue-area-hover-column"
          type="fill-extrusion"
          minzoom={1}
          paint={{
            'fill-extrusion-color': '#d99045',
            'fill-extrusion-height': ['*', ['get', 'height'], 1.04],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': isDarkMode ? 0.9 : 0.78,
            'fill-extrusion-vertical-gradient': true,
          }}
        />
        <Layer
          id="issue-area-hover-rim"
          type="line"
          minzoom={1}
          paint={{
            'line-color': '#f8c27a',
            'line-width': 2,
            'line-opacity': 0.9,
          }}
        />
      </Source>
    </>
  );
}

export default memo(IssueAreaLayers);
