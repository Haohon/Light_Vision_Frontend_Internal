import {
  BASEMAP_GROUND_LAYERS,
  BASEMAP_PAINTED_PROPERTIES,
  BASEMAP_PALETTES,
  BASEMAP_ROAD_WIDTH,
  isElevatedRoadLayer,
  isRailLayer,
} from '../mapConstants';
import { registerFaultOverviewIcons } from '../faultOverviewIcons';
import { registerIncidentLanternIcon } from '../incidentLanternIcons';
import { registerIncidentNightIcons } from '../incidentNightIcons';
import { registerOutOfServiceIcon } from '../outOfServiceIcon';
import { useCallback, useEffect, useRef } from 'react';

/*
 * The pristine paint snapshot, per loaded style -- kept outside the hook.
 * The map instance is recycled (`reuseMaps`): leaving the Live Map and coming
 * back mounts a fresh hook on a map whose style still wears the theme it was
 * last painted in. A snapshot held in the hook's own ref was then retaken
 * from that painted style, so after Live Map -> Statistic -> Live Map in the
 * light theme the "published" land colour was the light theme's white, and
 * switching to dark restored it: a white map with the dark theme's black
 * water and parks on it (reported 2026-11-03). Keyed on the Style object,
 * which only a style load replaces, so a recycled map keeps the snapshot it
 * was first given.
 */
const pristinePaintByStyle = new WeakMap();
const styleKeyOf = (map) => map?.style || map;
/*
 * Which theme each loaded style's labels were last built under -- kept with
 * the style for the same reason. Held in the hook, it was lost on every
 * return to the Live Map: light theme, open another page, switch to dark
 * there, come back, and the fresh hook took the recycled map for a first
 * load. It skipped the label rebuild, and every road name kept the light
 * theme's white halo on the dark map (reported 2026-11-20).
 */
const labelThemeByStyle = new WeakMap();

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useBasemapTheme({ isBasemapDark, isMapReady, mapRef }) {
  // layerId -> { paintProperty: publishedValue }, captured on style load.
  const basemapOriginalPaintRef = useRef(new globalThis.Map());
  // The theme now in force, for the style.load listener (attached once).
  const isBasemapDarkRef = useRef(isBasemapDark);
  isBasemapDarkRef.current = isBasemapDark;
  // Holds the latest style-override callback so the style.load listener can be
  // attached ONCE. Bound directly, it carried `applyBasemapPalette` in its
  // closure and so was torn down and re-attached on every theme change -- and
  // a style.load landing in that window was missed entirely, leaving the
  // basemap on the raw Mapbox style with every label it normally hides.
  const applyBasemapStyleOverridesRef = useRef(null);

  // Everything the basemap style needs done to it once it has loaded: our own
  // sprites, the fog, and the label/road/building overrides.
  //
  // Re-applied on EVERY style load, not just the first. Switching theme swaps
  // the whole Mapbox style, which takes all of this with it -- and the map
  // used to be forced to remount instead (a `key` on <Map>, keyed on the
  // style), throwing away the WebGL context, every source, and the 40k-point
  // lantern collection just to get this to run again. That remount is what
  // made the theme button lag.
  // Structure: what the basemap IS, independent of theme. Sprites, which
  // layers exist and which are visible. Runs once per style load, because
  // only a real style swap can undo it.
  const applyBasemapStructure = useCallback((map) => {
    if (!map?.getStyle) return;
    registerIncidentLanternIcon(map);
    registerIncidentNightIcons(map);
    registerFaultOverviewIcons(map);
    registerOutOfServiceIcon(map);

    try {
      const style = map.getStyle();
      style?.layers?.forEach((layer) => {
        // Only road names survive from the base style; everything else the
        // map says is ours to say.
        if (layer.type === 'symbol' && layer.source === 'composite') {
          const isRoadNameLayer = layer.id.includes('road-label');
          map.setLayoutProperty(layer.id, 'visibility', isRoadNameLayer ? 'visible' : 'none');
        }
        // Buildings are drawn flat: the only extrusions on this map are the
        // lanterns. Removing the layer outright would leave nothing for the
        // palette pass to recolour and could not be undone without a style
        // reload, so it is hidden instead.
        if (layer.type === 'fill-extrusion' && layer.id.includes('building')) {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        }
        // Road width is the same in both themes, so it belongs here rather
        // than in a palette that is re-applied on every toggle.
        if (layer.type === 'line' && layer.id.includes('road')) {
          map.setPaintProperty(layer.id, 'line-width', BASEMAP_ROAD_WIDTH);
        }
      });
    } catch (err) {
      console.warn('Could not simplify base map', err);
    }

    // Snapshot every paint property a theme may touch, straight from the
    // freshly-loaded style. Restoring from this before applying a theme is
    // what stops one theme's colours surviving into the other -- and what
    // lets the dark palette name only its handful of overrides instead of
    // transcribing the stylesheet's own greys for bridges, tunnels and rail.
    //
    // Once per style load, and never again: this function is now also run on
    // a theme change (so a missed style.load cannot leave the base style's
    // own labels showing), and re-snapshotting there would capture the
    // CURRENT theme's colours as if they were the stylesheet's. "Restore to
    // published" would then mean "restore to whatever was last painted", and
    // the two themes would bleed into each other -- precisely the failure
    // this snapshot exists to prevent. It is dropped on style.load, which is
    // the only event that gives us a pristine style to read, and it outlives
    // the hook (pristinePaintByStyle), because the map does.
    const styleKey = styleKeyOf(map);
    const pristine = pristinePaintByStyle.get(styleKey);
    if (pristine) {
      basemapOriginalPaintRef.current = pristine;
    } else {
      const snapshot = new globalThis.Map();
      try {
        const style = map.getStyle();
        /*
         * BASEMAP layers only. Our own layers are usually already in the
         * style when this runs, and capturing one is not a harmless extra
         * entry -- the restore pass below rewrites every snapshotted layer on
         * EVERY theme change, so a captured layer is pinned forever to
         * whatever it looked like at snapshot time. That is what kept
         * `parliament-labels` at the dark treatment (white fill, black halo)
         * on a white basemap: React set #0f172a on the toggle and the restore
         * immediately put #ffffff back, every time, in both directions.
         *
         * The test is the source type. Mapbox's own styles are backed by
         * vector/raster sources (`composite`, `mapbox`); every layer this app
         * adds is backed by a geojson source. Layers with no source at all
         * are the stylesheet's background layers and must stay in.
         */
        const appSourceIds = new Set(
          Object.entries(style?.sources || {})
            .filter(([, source]) => source?.type === 'geojson')
            .map(([sourceId]) => sourceId),
        );
        style?.layers?.forEach((layer) => {
          const properties = BASEMAP_PAINTED_PROPERTIES[layer.type];
          if (!properties) return;
          if (layer.source && appSourceIds.has(layer.source)) return;
          const original = {};
          for (const property of properties) {
            original[property] = map.getPaintProperty(layer.id, property);
          }
          snapshot.set(layer.id, original);
        });
        basemapOriginalPaintRef.current = snapshot;
        pristinePaintByStyle.set(styleKey, snapshot);
      } catch (err) {
        console.warn('Could not snapshot base map paint', err);
      }
    }
  }, []);

  // Palette: what the basemap LOOKS LIKE. This is the whole of a theme
  // change -- roughly a dozen setPaintProperty calls against a style that is
  // already loaded, with no fetch, no source re-upload and no tile refetch.
  //
  // Both themes are painted explicitly. The shared style is a dark one, so
  // light mode cannot simply leave the defaults alone the way it used to
  // when it had a light stylesheet of its own.
  const applyBasemapPalette = useCallback(
    (map) => {
      if (!map?.getStyle) return;
      const palette = BASEMAP_PALETTES[isBasemapDark ? 'dark' : 'light'];

      map.setFog({
        color: palette.fog,
        'high-color': palette.fogHigh,
        'horizon-blend': 0.08,
      });

      try {
        // Back to the stylesheet's own colours first, so whatever this theme
        // does not name is the style's value rather than the other theme's.
        for (const [layerId, original] of basemapOriginalPaintRef.current) {
          if (!map.getLayer(layerId)) continue;
          for (const [property, value] of Object.entries(original)) {
            map.setPaintProperty(layerId, property, value);
          }
        }

        // The ground, by the layer ids the style actually has. A palette that
        // leaves one out keeps the published colour, which is what the dark
        // theme wants for land/aeroway and the light theme never wants.
        for (const [layerId, paintProperty, paletteKey] of BASEMAP_GROUND_LAYERS) {
          if (!map.getLayer(layerId)) continue;
          const value = palette[paletteKey];
          if (value === undefined) continue;
          map.setPaintProperty(layerId, paintProperty, value);
        }

        const style = map.getStyle();
        style?.layers?.forEach((layer) => {
          if (layer.type === 'fill' && layer.id.includes('building')) {
            map.setPaintProperty(layer.id, 'fill-color', palette.building);
            map.setPaintProperty(layer.id, 'fill-opacity', palette.buildingOpacity);
            if (palette.buildingOutline) {
              map.setPaintProperty(layer.id, 'fill-outline-color', palette.buildingOutline);
            }
          }
          if (layer.type === 'line' && layer.id.includes('road')) {
            map.setPaintProperty(layer.id, 'line-color', palette.road);
            map.setPaintProperty(layer.id, 'line-opacity', palette.roadOpacity);
          }
          // Road furniture the "road" match misses. Only the light theme names
          // these; under dark they keep the greys restored above, exactly as
          // the map has always shown them.
          if (layer.type === 'line' && palette.elevatedRoad && isElevatedRoadLayer(layer.id)) {
            map.setPaintProperty(layer.id, 'line-color', palette.elevatedRoad);
          }
          if (layer.type === 'line' && palette.rail && isRailLayer(layer.id)) {
            map.setPaintProperty(layer.id, 'line-color', palette.rail);
          }
          if (
            layer.type === 'symbol' &&
            layer.source === 'composite' &&
            layer.id.includes('road-label')
          ) {
            map.setPaintProperty(layer.id, 'text-color', palette.labelText);
            map.setPaintProperty(layer.id, 'text-halo-color', palette.labelHalo);
            map.setPaintProperty(layer.id, 'text-halo-width', palette.labelHaloWidth);
            map.setPaintProperty(layer.id, 'text-opacity', palette.labelOpacity);
          }
        });
      } catch (err) {
        console.warn('Could not apply basemap palette', err);
      }
    },
    [isBasemapDark],
  );

  /*
   * Symbol paint set AFTER a tile's labels were uploaded never reaches the
   * GPU. Mapbox keeps drawing a label with the values that were in force when
   * its symbol bucket was built, so a theme change updates the style and the
   * labels carry on in the old theme's colours. Boot in light, switch to
   * dark, and every road and constituency name keeps the light theme's WHITE
   * halo on the near-black map -- which is what "the dark theme looks like it
   * carried the light theme's memory" is.
   *
   * It is not a stale frame. Measured in the broken state: getPaintProperty
   * already reported the dark values, getFog was correct, the geometry was
   * pixel-identical to a clean dark load, and there was one map instance and
   * one canvas. Forcing setPaintProperty('text-halo-color', '#ff0000') on
   * every symbol layer changed nothing on screen, and neither did
   * triggerRepaint, a layout no-op, or panning away and back. Only re-running
   * symbol LAYOUT rebuilds the buckets and picks the new paint up.
   *
   * Hence the visibility bounce, across a frame so Mapbox cannot diff it
   * away. Only layers that are already visible are touched, so the ones
   * applyBasemapStructure hides (place, POI, settlement labels...) stay
   * hidden -- bouncing every symbol layer un-hides all of those.
   */
  const replaceSymbolBuckets = useCallback((map) => {
    if (!map?.getStyle) return;
    let ids = [];
    try {
      ids = (map.getStyle()?.layers || [])
        .filter(
          (layer) =>
            layer.type === 'symbol' &&
            (map.getLayoutProperty(layer.id, 'visibility') || 'visible') !== 'none',
        )
        .map((layer) => layer.id);
    } catch (err) {
      console.warn('Could not list symbol layers to re-place', err);
      return;
    }
    if (!ids.length) return;

    const setVisibility = (value) =>
      ids.forEach((id) => {
        try {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value);
        } catch {
          /* layer went away mid-bounce; nothing to restore */
        }
      });
    setVisibility('none');
    window.requestAnimationFrame(() => setVisibility('visible'));
  }, []);

  const applyBasemapStyleOverrides = useCallback(
    (map) => {
      applyBasemapStructure(map);
      applyBasemapPalette(map);
    },
    [applyBasemapPalette, applyBasemapStructure],
  );

  applyBasemapStyleOverridesRef.current = applyBasemapStyleOverrides;

  // A real style swap (satellite) still has to re-apply everything.
  //
  // Attached once and kept, reading the callback through a ref. Depending on
  // the callback itself meant this listener was removed and re-added on every
  // theme change, and a style.load arriving in that gap was never handled --
  // the map then sat on the unmodified Mapbox style, showing every settlement
  // and POI label the structure pass hides and painting road labels with the
  // stylesheet's own full-opacity treatment instead of the theme's.
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.on) return undefined;
    const handleStyleLoad = () => {
      // Only a fresh style gives a pristine paint baseline to record.
      pristinePaintByStyle.delete(styleKeyOf(map));
      applyBasemapStyleOverridesRef.current?.(map);
      // A fresh style's labels are built under the theme just applied.
      labelThemeByStyle.set(styleKeyOf(map), isBasemapDarkRef.current);
    };
    map.on('style.load', handleStyleLoad);
    return () => map.off('style.load', handleStyleLoad);
  }, [isMapReady, mapRef]);

  // A theme change repaints the style that is already loaded. This is the
  // whole cost of the toggle now -- no style fetch, no sources dropped and
  // re-added, no tiles re-rendered.
  //
  // Structure runs alongside the palette, not just the palette. Hiding the
  // base style's non-road labels is a layout change that only style.load used
  // to perform, so any style load this component did not catch left them on
  // screen until the next one -- which is what made labels look suddenly loud
  // after toggling the theme and back. Re-running it is a handful of
  // setLayoutProperty calls, the icon registrations are all hasImage-guarded,
  // and the paint snapshot is taken once per style load, so it is safe to
  // repeat and it makes the basemap converge on the correct theme.
  useEffect(() => {
    if (!isMapReady) return undefined;
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.getStyle) return undefined;

    const apply = () => {
      applyBasemapStyleOverrides(map);
      // First application of a style is already correct -- the labels were
      // uploaded under this very theme. Only a CHANGE leaves them behind,
      // including one made on another page while this map was put aside.
      const styleKey = styleKeyOf(map);
      const builtUnder = labelThemeByStyle.get(styleKey);
      if (builtUnder !== undefined && builtUnder !== isBasemapDark) {
        replaceSymbolBuckets(map);
      }
      labelThemeByStyle.set(styleKey, isBasemapDark);
    };
    if (map.isStyleLoaded?.()) {
      apply();
      return undefined;
    }
    // Never drop the change. The old guard returned here and nothing retried,
    // so a toggle made while the style was mid-update was simply lost and the
    // map kept the previous theme's paint.
    map.once?.('idle', apply);
    return () => map.off?.('idle', apply);
  }, [applyBasemapStyleOverrides, isBasemapDark, isMapReady, replaceSymbolBuckets, mapRef]);

  return {
    applyBasemapStyleOverrides,
  };
}
