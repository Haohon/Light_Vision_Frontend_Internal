import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  BASEMAP_GROUND_LAYERS,
  BASEMAP_PAINTED_PROPERTIES,
  BASEMAP_PALETTES,
} from '../src/features/map/mapConstants.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const mapView = read('src/components/MapView.jsx');
// The basemap theme code moved out of MapView into its own hook (26 Oct).
// There `mapRef` arrives as an argument, so its deps arrays list it; a ref
// never changes identity, so that adds no re-run.
const basemapTheme = read('src/features/map/hooks/useBasemapTheme.js');
const constants = read('src/features/map/mapConstants.js');

/*
| Switching theme must not reload the basemap.
|
| Two separate costs were paid on every toggle:
|
|  1. <Map> carried `key={currentMapStyleKey}`, so React unmounted and
|     remounted the whole Mapbox instance -- new WebGL context, every source
|     re-created, the 40k-point lantern collection re-uploaded.
|
|  2. Light and dark were two different Mapbox styles. react-map-gl asks for
|     a diffed setStyle, but Mapbox refuses to diff styles whose `sprite`
|     URLs differ (dark-v11 vs light-v11) and falls back to a full reload:
|     new style JSON, new sprite, new glyphs, every source dropped and
|     re-added, every tile re-rendered. Roughly five seconds in practice.
|
| Both themes now share one style and the theme is applied as paint.
*/

const mapElement = () => {
  const start = mapView.indexOf('<Map\n');
  assert.notEqual(start, -1, 'could not find the <Map> element');
  const end = mapView.indexOf('onClick={(e) => {', start);
  assert.notEqual(end, -1);
  return mapView.slice(start, end);
};

const sliceHelper = (name, endMarker) => {
  const start = basemapTheme.indexOf(`const ${name} = useCallback`);
  assert.notEqual(start, -1, `could not find ${name}`);
  const offset = basemapTheme.slice(start).search(endMarker);
  assert.notEqual(offset, -1, `could not find the end of ${name}`);
  return basemapTheme.slice(start, start + offset);
};

// Each pass ends at its useCallback deps list, however it is wrapped.
const structurePass = () => sliceHelper('applyBasemapStructure', /\n\s*\},\s*\[\],?\s*\);/);
const palettePass = () =>
  sliceHelper('applyBasemapPalette', /\n\s*\},\s*\[isBasemapDark\],?\s*\);/);

test('the map is not keyed on the basemap style', () => {
  const element = mapElement();
  assert.ok(
    !/key=\{/.test(element),
    'a key on <Map> remounts the whole Mapbox instance on every theme change',
  );
  assert.match(element, /mapStyle=\{currentMapStyle\}/);
  assert.ok(!mapView.includes('currentMapStyleKey'));
});

test('both themes share one Mapbox style', () => {
  assert.match(
    mapView,
    /const currentMapStyle = isSatelliteBasemap \? MAP_STYLES\.satellite : MAP_STYLES\.base;/,
  );
  assert.match(constants, /base: 'mapbox:\/\/styles\/mapbox\/dark-v11'/);
});

test('a theme change repaints in place rather than loading a style', () => {
  const palette = palettePass();
  assert.ok(palette.includes('BASEMAP_PALETTES['), 'the palette pass must read the theme palette');
  assert.ok(palette.includes('setPaintProperty'), 'a theme change is paint, not a style load');
  assert.ok(!palette.includes('setStyle'), 'a theme change must not load a style');
  // Driven by an effect on the theme, not by style.load. The effect applies
  // the full override pass (structure + palette): hiding the base style's
  // non-road labels is a layout change that style.load alone used to perform,
  // so a style load this component missed left them on screen and the map
  // looked like a different theme until the next one.
  assert.match(basemapTheme, /const apply = \(\) => \{\s+applyBasemapStyleOverrides\(map\);/);
  assert.match(
    basemapTheme,
    /\}, \[applyBasemapStyleOverrides, isBasemapDark, isMapReady, replaceSymbolBuckets(, mapRef)?\]\);/,
  );
});

test('a theme change re-places the visible symbol layers', () => {
  // Symbol paint set after a tile's labels were uploaded never reaches the
  // GPU -- the labels keep the theme they were built under. Booting light and
  // switching to dark left every label wearing the light theme's white halo
  // on a near-black map. Only re-running symbol layout rebuilds the buckets.
  assert.match(basemapTheme, /const replaceSymbolBuckets = useCallback\(\(map\) => \{/);
  assert.match(basemapTheme, /replaceSymbolBuckets\(map\);/);
  // Bounced across a frame, or Mapbox diffs the no-op away.
  assert.match(
    basemapTheme,
    /window\.requestAnimationFrame\(\(\) => setVisibility\('visible'\)\);/,
  );
  // Only layers that are ALREADY visible: bouncing every symbol layer
  // un-hides the place/POI/settlement labels applyBasemapStructure hides.
  assert.match(
    basemapTheme,
    /\(map\.getLayoutProperty\(layer\.id, 'visibility'\) \|\| 'visible'\) !== 'none'/,
  );
  // Never on the first application -- those labels are already correct.
  assert.match(basemapTheme, /builtUnder !== undefined && builtUnder !== isBasemapDark/);
});

test('a theme changed on another page still rebuilds the labels on return', () => {
  // The map is recycled (reuseMaps) and the hook is not: the theme the labels
  // were built under is kept with the style, so a fresh hook on a recycled
  // map sees the change it missed (20 Nov 2026: white road labels on the dark
  // map after switching to dark on another page).
  assert.match(basemapTheme, /const labelThemeByStyle = new WeakMap\(\);/);
  assert.match(basemapTheme, /const builtUnder = labelThemeByStyle\.get\(styleKey\);/);
  assert.match(basemapTheme, /labelThemeByStyle\.set\(styleKey, isBasemapDark\);/);
  // A fresh style's labels are built under the theme its load applied.
  assert.match(
    basemapTheme,
    /labelThemeByStyle\.set\(styleKeyOf\(map\), isBasemapDarkRef\.current\);/,
  );
  assert.doesNotMatch(basemapTheme, /lastAppliedBasemapThemeRef/);
});

test('a theme change is never silently dropped', () => {
  // The old guard returned when the style was mid-update and nothing retried,
  // so a toggle made in that window was lost and the map kept the previous
  // theme's paint.
  assert.match(basemapTheme, /if \(map\.isStyleLoaded\?\.\(\)\) \{\s+apply\(\);/);
  assert.match(basemapTheme, /map\.once\?\.\('idle', apply\);/);
  assert.match(basemapTheme, /map\.off\?\.\('idle', apply\);/);
});

test('the published paint baseline is snapshotted once per style load', () => {
  // The override pass now also runs on a theme change. Re-snapshotting there
  // would record the CURRENT theme as if it were the stylesheet's own, so
  // "restore to published" would mean "restore to whatever was last painted"
  // and the two themes would bleed into each other.
  assert.match(basemapTheme, /const pristine = pristinePaintByStyle\.get\(styleKey\);/);
  assert.match(basemapTheme, /pristinePaintByStyle\.set\(styleKey, snapshot\);/);
  // Only a fresh style gives a pristine baseline, so only style.load clears it.
  assert.match(
    basemapTheme,
    /pristinePaintByStyle\.delete\(styleKeyOf\(map\)\);\s+applyBasemapStyleOverridesRef\.current\?\.\(map\);/,
  );
});

test('the paint baseline outlives the hook, as the recycled map does', () => {
  // reuseMaps hands a returning Live Map the style still painted in the last
  // theme. A snapshot kept in the hook was retaken from it, so light -> other
  // module -> back -> dark restored the light theme's white land under the
  // dark palette (2026-11-03).
  assert.match(basemapTheme, /^const pristinePaintByStyle = new WeakMap\(\);$/m);
  assert.match(basemapTheme, /const styleKeyOf = \(map\) => map\?\.style \|\| map;/);
  assert.doesNotMatch(basemapTheme, /basemapSnapshotTakenRef/);
});

test('the style.load listener is attached once, not rebound per theme', () => {
  // Bound to the callback itself, this listener was removed and re-added on
  // every theme change; a style.load arriving in that gap was never handled.
  assert.match(
    basemapTheme,
    /applyBasemapStyleOverridesRef\.current = applyBasemapStyleOverrides;/,
  );
  assert.match(
    basemapTheme,
    /map\.on\('style\.load', handleStyleLoad\);\s+return \(\) => map\.off\('style\.load', handleStyleLoad\);\s+\}, \[isMapReady(, mapRef)?\]\);/,
  );
});

test('the structural pass survives a real style swap', () => {
  // Satellite is still a genuine style change.
  assert.match(basemapTheme, /map\.on\('style\.load', handleStyleLoad\)/);
  assert.match(basemapTheme, /map\.off\('style\.load', handleStyleLoad\)/);
  assert.match(mapElement(), /applyBasemapStyleOverrides\(map\)/);

  const structure = structurePass();
  for (const needle of [
    'registerIncidentLanternIcon(map)',
    'registerIncidentNightIcons(map)',
    'registerFaultOverviewIcons(map)',
  ]) {
    assert.ok(structure.includes(needle), `${needle} must be re-applied on a style swap`);
  }
  assert.ok(!structure.includes('isBasemapDark'), 'the structural pass must be theme-independent');
  // A removed layer cannot be repainted by the palette pass and cannot come
  // back without a style reload.
  assert.ok(!structure.includes('removeLayer'), 'hide layers rather than removing them');
});

test('the light theme repaints the whole ground, not part of it', () => {
  // The first attempt painted four ids, one of which ("background") does not
  // exist in this style -- its ground layer is a `background` layer whose id
  // is "land". The result was a dark map with light patches where water and
  // parks happened to be repainted.
  const groundIds = BASEMAP_GROUND_LAYERS.map(([id]) => id);
  for (const id of [
    'land',
    'land-structure-polygon',
    'aeroway-polygon',
    'landuse',
    'national-park',
    'water',
    'waterway',
  ]) {
    assert.ok(groundIds.includes(id), `ground layer ${id} is never repainted`);
  }
  for (const [, , paletteKey] of BASEMAP_GROUND_LAYERS) {
    assert.notEqual(
      BASEMAP_PALETTES.light[paletteKey],
      undefined,
      `light palette has no ${paletteKey}`,
    );
  }
  assert.equal(BASEMAP_PALETTES.light.ground, '#ffffff');
  // Bridges, tunnels and rail are road furniture the "road" match misses and
  // would otherwise stay near-black on a white ground.
  assert.notEqual(BASEMAP_PALETTES.light.elevatedRoad, undefined);
  assert.notEqual(BASEMAP_PALETTES.light.rail, undefined);
});

test('a theme cannot leak its colours into the other', () => {
  // setPaintProperty is sticky, so the palette pass restores the published
  // paint first. That is what lets dark name only its own overrides and
  // still come out pixel-identical to how the map has always looked.
  const palette = palettePass();
  const restoreAt = palette.indexOf('basemapOriginalPaintRef.current');
  const applyAt = palette.indexOf('BASEMAP_GROUND_LAYERS');
  assert.notEqual(restoreAt, -1, 'the palette pass must restore the published paint');
  assert.ok(restoreAt < applyAt, 'the restore must run before the theme is applied');

  const structure = structurePass();
  assert.match(structure, /getPaintProperty\(layer\.id, property\)/);
  assert.match(structure, /basemapOriginalPaintRef\.current = snapshot/);

  // Every property a theme may set is snapshotted, or a restore would miss it.
  const paintedProps = Object.values(BASEMAP_PAINTED_PROPERTIES).flat();
  for (const property of [
    'background-color',
    'fill-color',
    'fill-opacity',
    'line-color',
    'line-opacity',
    'text-color',
    'text-halo-color',
    'text-halo-width',
    'text-opacity',
  ]) {
    assert.ok(paintedProps.includes(property), `${property} is set but never snapshotted`);
  }

  // Dark names less than light on purpose; the restore is what makes it safe.
  assert.ok(Object.keys(BASEMAP_PALETTES.light).length > Object.keys(BASEMAP_PALETTES.dark).length);
});

test('the one-time map setup stays one-time', () => {
  // Re-running these on a theme change would jump the camera out from under
  // the operator.
  const both = structurePass() + palettePass();
  for (const needle of [
    'initialCameraAppliedRef',
    'setIsMapReady',
    'syncHistoricalViewport',
    'jumpTo',
  ]) {
    assert.ok(!both.includes(needle), `${needle} must stay in the one-time onLoad path`);
  }
});

test('no source is mounted conditionally on the theme', () => {
  // Unmounting a <Source> on a toggle re-uploads its data, which is exactly
  // the work this change removes. Checked across MapView and its split-out
  // layer components.
  const mapCode = readMapViewSource();
  assert.ok(
    !/isBasemapDark && \(\s*\n\s*<Source/.test(mapCode),
    'a theme-gated <Source> re-uploads its data on every toggle; gate the Layer instead',
  );
  assert.match(mapCode, /layout=\{\{ visibility: isBasemapDark \? 'visible' : 'none' \}\}/);
});

test('the theme toggle itself does no work beyond the store write', () => {
  const store = read('src/store/index.js');
  const toggle = store.slice(
    store.indexOf('toggleTheme: () => {'),
    store.indexOf('syncAutoTheme:'),
  );
  assert.match(toggle, /localStorage\.setItem/);
  assert.match(toggle, /return \{ themePreference: nextTheme, theme: nextTheme \};/);
});
