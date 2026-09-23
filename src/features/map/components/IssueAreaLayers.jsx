/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Layer, Source } from 'react-map-gl/mapbox';

const EMPTY_HOVER_DATA = { type: 'FeatureCollection', features: [] };

function IssueAreaLayers({ data, isDarkMode, maxZoom }) {
  const hoverData = EMPTY_HOVER_DATA;
  const baseColumnOpacity = isDarkMode ? 0.78 : 0.68;
  const fadeOutOpacity = (opacity) => (
    Number.isFinite(maxZoom)
      ? ['interpolate', ['linear'], ['zoom'], maxZoom - 0.3, opacity, maxZoom, 0]
      : opacity
  );
  // Spread, never `maxzoom={undefined}`. Mapbox validates the layer it is
  // handed, and an explicit undefined zoom bound makes addLayer reject it --
  // so the layer is not added at all and the columns silently disappear
  // everywhere, which is worse than the capping this is meant to switch off.
  const zoomRange = Number.isFinite(maxZoom) ? { maxzoom: maxZoom } : {};

  return (
    <>
      <Source id="issue-area-source" type="geojson" data={data}>
        <Layer
          id="issue-area-column"
          type="fill-extrusion"
          minzoom={1}
          {...zoomRange}
          paint={{
            'fill-extrusion-color': ['coalesce', ['get', 'color'], '#f97316'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': fadeOutOpacity(baseColumnOpacity),
            'fill-extrusion-vertical-gradient': true,
          }}
        />
      </Source>

      <Source id="issue-area-hover-source" type="geojson" data={hoverData}>
        <Layer
          id="issue-area-hover-column"
          type="fill-extrusion"
          minzoom={1}
          {...zoomRange}
          paint={{
            'fill-extrusion-color': '#d99045',
            'fill-extrusion-height': ['*', ['get', 'height'], 1.04],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': fadeOutOpacity(isDarkMode ? 0.9 : 0.78),
            'fill-extrusion-vertical-gradient': true,
          }}
        />
        <Layer
          id="issue-area-hover-rim"
          type="line"
          minzoom={1}
          {...zoomRange}
          paint={{
            'line-color': '#f8c27a',
            'line-width': 2,
            'line-opacity': fadeOutOpacity(0.9),
          }}
        />
      </Source>
    </>
  );
}

export default memo(IssueAreaLayers);
