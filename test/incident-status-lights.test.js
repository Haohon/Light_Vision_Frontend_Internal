import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * Incident map markers as status lights (user, 4 Dec 2026: "rather than this
 * ballon pin ... can u make this first"): a glowing dot on the lantern, red
 * still affected or green recovered, with a cyan ring (and two pulse rings)
 * for New and a violet double ring for Reoccurring.
 */
const read = (path) => readFileSync(path, 'utf8');

test('the incident map draws status lights, not balloon pins', () => {
  const layers = read('src/features/map/components/IncidentMapLayers.jsx');
  // No pin sprite, no bottom-anchored marker.
  assert.doesNotMatch(layers, /\['get', 'pin'\]/);
  assert.doesNotMatch(layers, /'icon-anchor': 'bottom'/);
  assert.doesNotMatch(layers, /id="incident-night-marker"/);
  for (const id of [
    'incident-night-hit-area',
    'incident-night-glow',
    'incident-night-core',
    'incident-night-history-ring',
    'incident-night-history-ring-outer',
    'incident-night-glyph',
    'incident-night-history-label',
  ])
    assert.match(layers, new RegExp(`id="${id}"`), id);
  assert.match(layers, /id=\{`incident-night-pulse-\$\{key\}`\}/);
  // Colour = how the night ended, from the same colours as the side panel.
  assert.match(layers, /INCIDENT_NIGHT_STATUS\.recovered\.color/);
  assert.match(layers, /INCIDENT_NIGHT_STATUS\.affected\.color/);
  // The type glyph only once zoomed into a street.
  assert.match(layers, /id="incident-night-glyph"\s+type="symbol"\s+minzoom=\{16\.4\}/);
  // Never clustered.
  assert.doesNotMatch(layers, /cluster: true|clusterRadius/);
});

test('hover and click land on the light', () => {
  const pointer = read('src/features/map/hooks/useMapPointer.js');
  assert.match(pointer, /\['incident-night-hit-area', 'incident-night-core', 'parliament-fill'\]/);
});

test('the side panel shows the light for Still affected and Recovered', () => {
  const panel = read('src/components/map/IncidentNightSummaryPanel.jsx');
  assert.doesNotMatch(panel, /shape: 'pin'/);
  assert.equal((panel.match(/shape: 'light'/g) || []).length, 2);
  const primitives = read('src/components/map/MapPanelPrimitives.jsx');
  assert.match(primitives, /if \(shape === 'light'\)/);
});
