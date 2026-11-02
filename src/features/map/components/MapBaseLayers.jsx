/* eslint-disable react/prop-types */
import BoundaryLayers from './BoundaryLayers';
import { FULL_MAP_LANTERN_ZOOM } from '../mapViewSettings';
import GroupZoneLayers from './GroupZoneLayers';
import IssueAreaLayers from './IssueAreaLayers';
import { Layer, Marker, Source } from 'react-map-gl/mapbox';
import { MapPin } from 'lucide-react';

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function MapBaseLayers({
  blackoutZones,
  focusBlackoutZone,
  focusLatePowerOnZone,
  focusedIssueAreaGeoJson,
  geoJsonData,
  isBasemapDark,
  isFullMapLanternZoom,
  isSatelliteBasemap,
  issueAreaGeoJson,
  latePowerOnZones,
  parliamentLabelsGeoJson,
  resolvedMapFocus,
  roadsGeoJson,
  showLiveIssueColumns,
  visualSelectedParliament,
}) {
  return (
    <>
      {isSatelliteBasemap && (
        <Layer
          id="flat-buildings-2d"
          source="composite"
          source-layer="building"
          type="fill"
          minzoom={15}
          paint={{
            'fill-color': isBasemapDark ? '#111622' : '#e2e8f0',
            'fill-opacity': isBasemapDark ? 0.85 : 0.75,
            'fill-outline-color': isBasemapDark ? '#1e293b' : '#cbd5e1',
          }}
        />
      )}

      {/* The source stays mounted in both themes and the LAYER is what
          the theme hides. Gating the <Source> on the theme unmounted it
          on every toggle, which re-uploaded the whole road network -- the
          kind of work this change exists to stop. The glow itself is a
          dark-map device and is still dark-only. */}
      {roadsGeoJson && (
        <Source id="road-network" type="geojson" data={roadsGeoJson}>
          <Layer
            id="road-glow"
            type="line"
            maxzoom={17}
            layout={{ visibility: isBasemapDark ? 'visible' : 'none' }}
            paint={{
              'line-color': '#0ea5e9',
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 1],
              'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 2, 15, 0.5],
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 0.15],
            }}
          />
        </Source>
      )}

      <BoundaryLayers
        geoJsonData={geoJsonData}
        isDarkMode={isBasemapDark}
        parliamentLabelsGeoJson={parliamentLabelsGeoJson}
        selectedParliament={visualSelectedParliament}
      />

      {/* Always mounted, and before every lantern layer, so the outlines
          stay ground paint underneath the lanterns and 3D poles. */}
      <GroupZoneLayers
        kind="blackout"
        zones={blackoutZones}
        isDarkMode={isBasemapDark}
        onSelect={focusBlackoutZone}
      />
      <GroupZoneLayers
        kind="latePowerOn"
        zones={latePowerOnZones}
        isDarkMode={isBasemapDark}
        onSelect={focusLatePowerOnZone}
      />

      {focusedIssueAreaGeoJson.features.length > 0 && (
        <Source id="focused-issue-area" type="geojson" data={focusedIssueAreaGeoJson}>
          <Layer
            id="focused-issue-area-fill"
            type="fill"
            paint={{
              'fill-color': '#2dd4bf',
              'fill-opacity': isBasemapDark ? 0.24 : 0.18,
            }}
          />
          <Layer
            id="focused-issue-area-outline"
            type="line"
            paint={{
              'line-color': '#67e8f9',
              'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 16, 4],
              'line-opacity': 0.9,
            }}
          />
        </Source>
      )}

      {resolvedMapFocus &&
        resolvedMapFocus.kind !== 'blackout_group' &&
        isFullMapLanternZoom &&
        Number.isFinite(Number(resolvedMapFocus.latitude)) &&
        Number.isFinite(Number(resolvedMapFocus.longitude)) && (
          <Marker
            longitude={Number(resolvedMapFocus.longitude)}
            latitude={Number(resolvedMapFocus.latitude)}
            anchor="bottom"
          >
            <div className="group flex -translate-y-1 flex-col items-center">
              <div className="mb-1 max-w-[220px] rounded-xl border border-cyan-300/40 bg-slate-950/95 px-3 py-2 text-center text-[10px] font-black text-white shadow-xl backdrop-blur">
                <div className="truncate">
                  {resolvedMapFocus.label || resolvedMapFocus.title || 'Maintenance location'}
                </div>
                <div className="mt-0.5 font-mono text-[9px] font-semibold text-cyan-300">
                  {Number(resolvedMapFocus.latitude).toFixed(6)},{' '}
                  {Number(resolvedMapFocus.longitude).toFixed(6)}
                </div>
                <div className="mt-1 text-[8px] font-black uppercase tracking-wide text-emerald-300">
                  {resolvedMapFocus.usesLivePosition
                    ? 'Live lantern position'
                    : 'Inventory position'}
                </div>
              </div>
              <div className="relative grid h-10 w-10 place-items-center rounded-full border-4 border-white bg-cyan-500 shadow-xl shadow-cyan-500/40">
                <span className="absolute h-10 w-10 animate-ping rounded-full bg-cyan-400/40" />
                <MapPin className="relative h-5 w-5 text-slate-950" />
              </div>
            </div>
          </Marker>
        )}

      {showLiveIssueColumns && (
        <IssueAreaLayers
          data={issueAreaGeoJson}
          isDarkMode={isBasemapDark}
          // The cap is also the fade: IssueAreaLayers ramps opacity to 0
          // over the 0.3 below this zoom, so the columns dissolve exactly
          // as the lanterns inside them come up.
          maxZoom={FULL_MAP_LANTERN_ZOOM}
        />
      )}
    </>
  );
}
