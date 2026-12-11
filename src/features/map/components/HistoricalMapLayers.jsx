/* eslint-disable react/prop-types */
import { useMemo } from 'react';
import { HISTORICAL_LANTERN_MIN_ZOOM } from '../historicalMapView';
import { groupMemberPositions, groupRingGeoJson } from '../historicalGroupFocus';
import LanternLayers, {
  SELECTION_RING_RADIUS,
  SELECTION_RING_STROKE_OPACITY,
  SELECTION_RING_STROKE_WIDTH,
} from './LanternLayers';
import { Layer, Source } from 'react-map-gl/mapbox';
import { emptyFeatureCollection } from '../mapViewSettings';
import { historicalSelectionRingGeoJson } from '../liveHistoricalCarry';

// The live map's selection ring, unchanged (LanternLayers).
const SELECTION_RING_PAINT = {
  'circle-color': 'transparent',
  'circle-radius': SELECTION_RING_RADIUS,
  'circle-stroke-color': '#22c55e',
  'circle-stroke-width': SELECTION_RING_STROKE_WIDTH,
  'circle-stroke-opacity': SELECTION_RING_STROKE_OPACITY,
  'circle-pitch-alignment': 'map',
};

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function HistoricalMapLayers({
  historicalArea,
  historicalIssueAreaGeoJson,
  historicalIssueLantern3dGeoJson,
  historicalIssueLanternShadowGeoJson,
  isBasemapDark,
  isHistoricalMode,
  selectedHistoricalGroup,
  selectedHistoricalLantern = null,
  showsHistoricalLanterns,
  showOutOfServiceMarks = false,
}) {
  // The lantern open in the card, ringed in green as Live rings its own (user,
  // 30 Nov 2026) -- on its fault-bar mark, or where it stands in the lantern view.
  const lanternRing = useMemo(
    () =>
      isHistoricalMode
        ? historicalSelectionRingGeoJson(
            selectedHistoricalLantern,
            showsHistoricalLanterns ? null : historicalIssueLanternShadowGeoJson,
          )
        : null,
    [
      historicalIssueLanternShadowGeoJson,
      isHistoricalMode,
      selectedHistoricalLantern,
      showsHistoricalLanterns,
    ],
  );

  // A group picked in the left list: each of its lanterns ringed in green, as
  // the live map rings its picked group (user, 10 Nov). In the lantern view
  // every lantern of the group; with the fault bars, the group's faults --
  // the only lanterns that view draws.
  const groupRings = useMemo(() => {
    if (!isHistoricalMode || !selectedHistoricalGroup) return null;
    const positions = showsHistoricalLanterns
      ? groupMemberPositions(historicalArea?.records, selectedHistoricalGroup, (record) => [
          Number(record.lng),
          Number(record.lat),
        ])
      : (historicalIssueLanternShadowGeoJson?.features || [])
          .map((feature) => feature?.geometry?.coordinates)
          .filter((position) => Array.isArray(position) && position.every(Number.isFinite));
    return positions.length ? groupRingGeoJson(positions) : null;
  }, [
    historicalArea?.records,
    historicalIssueLanternShadowGeoJson,
    isHistoricalMode,
    selectedHistoricalGroup,
    showsHistoricalLanterns,
  ]);

  return (
    <>
      {isHistoricalMode && !showsHistoricalLanterns && (
        <Source id="historical-issue-area-source" type="geojson" data={historicalIssueAreaGeoJson}>
          <Layer
            id="historical-issue-area-column"
            type="fill-extrusion"
            minzoom={1}
            // Overlap the lantern range slightly so a zoom settle never
            // leaves a one-frame gap between aggregate bars and 3D models.
            maxzoom={HISTORICAL_LANTERN_MIN_ZOOM + 0.5}
            paint={{
              'fill-extrusion-color': ['coalesce', ['get', 'color'], '#f97316'],
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-opacity': isBasemapDark ? 0.78 : 0.68,
              'fill-extrusion-vertical-gradient': true,
            }}
          />
        </Source>
      )}

      {isHistoricalMode &&
        !showsHistoricalLanterns &&
        historicalIssueLantern3dGeoJson.features.length > 0 && (
          <Source
            id="historical-issue-lantern-shadow-source"
            type="geojson"
            data={historicalIssueLanternShadowGeoJson}
            buffer={0}
          >
            <Layer
              id="historical-issue-lantern-shadow"
              type="circle"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              paint={{
                'circle-color': ['coalesce', ['get', 'color'], '#f97316'],
                'circle-radius': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  15,
                  8,
                  17,
                  14,
                  18.5,
                  22,
                  20,
                  30,
                ],
                'circle-blur': 0.38,
                'circle-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  15,
                  0.28,
                  17,
                  0.38,
                  18.5,
                  0.46,
                  20,
                  0.38,
                ],
                'circle-stroke-color': '#020617',
                'circle-stroke-width': 1.5,
                'circle-stroke-opacity': 0.5,
                'circle-pitch-alignment': 'map',
                'circle-pitch-scale': 'map',
              }}
            />
          </Source>
        )}

      {isHistoricalMode &&
        !showsHistoricalLanterns &&
        historicalIssueLantern3dGeoJson.features.length > 0 && (
          <Source
            id="historical-issue-lantern-3d-source"
            type="geojson"
            data={historicalIssueLantern3dGeoJson}
            buffer={0}
          >
            <Layer
              id="historical-issue-lantern-base"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'base']}
              paint={{
                'fill-extrusion-color': isBasemapDark ? '#a3a3a3' : '#737373',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 1,
              }}
            />
            <Layer
              id="historical-issue-lantern-pole"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'pole']}
              paint={{
                // Only faults reach this layer, so the pole is the one
                // neutral the live model paints a fault's pole. It is a
                // literal rather than the shared expression because these
                // features carry the historical taxonomy's raw `status`,
                // not the live map's ON/OFF/FAULT projection.
                'fill-extrusion-color': '#94a3b8',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 1,
              }}
            />
            <Layer
              id="historical-issue-lantern-collar"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'top-collar']}
              paint={{
                'fill-extrusion-color': isBasemapDark ? '#94a3b8' : '#64748b',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 1,
              }}
            />
            <Layer
              id="historical-issue-lantern-arm"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'arm']}
              paint={{
                'fill-extrusion-color': isBasemapDark ? '#94a3b8' : '#64748b',
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 1,
              }}
            />
            <Layer
              id="historical-issue-lantern-head"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'lamp-head']}
              paint={{
                // Only faults reach this layer, so the head carries the
                // fault category colour; the pole itself stays identical to
                // the live model.
                'fill-extrusion-color': ['coalesce', ['get', 'color'], '#e11d48'],
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 1,
              }}
            />
            <Layer
              id="historical-issue-lantern-glass"
              type="fill-extrusion"
              minzoom={HISTORICAL_LANTERN_MIN_ZOOM - 0.5}
              filter={['==', ['get', 'part'], 'lamp-glass']}
              paint={{
                'fill-extrusion-color': ['coalesce', ['get', 'color'], '#ff4d61'],
                'fill-extrusion-height': ['get', 'height'],
                'fill-extrusion-base': ['get', 'base'],
                'fill-extrusion-opacity': 0.9,
              }}
            />
          </Source>
        )}

      {/* The reviewed hour's lanterns, drawn exactly as the live map
          draws its own (user spec 2026-10-20). */}
      {showsHistoricalLanterns && (
        <LanternLayers
          isDarkMode={isBasemapDark}
          lantern3dPartsGeoJson={emptyFeatureCollection}
          lanternsGeoJson={historicalArea.lanternsGeoJson}
          showLanternShadows
          showDetailedLanterns={false}
          showOutOfServiceMarks={showOutOfServiceMarks}
        />
      )}

      {/* Drawn last, above the lanterns, so a ring is never hidden. */}
      {groupRings && (
        <Source id="historical-group-ring-source" type="geojson" data={groupRings} buffer={0}>
          <Layer id="historical-group-ring" type="circle" paint={SELECTION_RING_PAINT} />
        </Source>
      )}
      {lanternRing && (
        <Source
          id="historical-lantern-selection-source"
          type="geojson"
          data={lanternRing}
          buffer={0}
        >
          <Layer id="historical-lantern-selection" type="circle" paint={SELECTION_RING_PAINT} />
        </Source>
      )}
    </>
  );
}
