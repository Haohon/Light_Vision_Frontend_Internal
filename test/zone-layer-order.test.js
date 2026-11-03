import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ZONE_LAYER_SUFFIXES,
  zoneGroupMoveTarget,
  zoneLayerIds,
} from '../src/features/map/zoneLayerOrder.js';

/*
 * The zones are ground paint, under every lantern layer. react-map-gl adds a
 * layer at the top in whichever render first finds the style loaded, so the
 * memoised zone layers could be added after the lantern layers and drawn over
 * them (3 Nov, map fingerprint test).
 */
const PREFIXES = ['blackout-', 'late-power-on-'];
const BASEMAP = new Set(['land', 'water', 'road-label']);
const isAppLayer = (id) => !BASEMAP.has(id);
const late = zoneLayerIds('late-power-on');

test('a zone group added after the lantern layers is moved under the first of them', () => {
  const order = [
    'land',
    'parliament-fill',
    'blackout-zone-fill',
    'issue-area-column',
    'lantern-core',
    'lantern-out-of-service-icon',
    ...late,
    'road-label',
  ];
  assert.equal(zoneGroupMoveTarget(order, late, PREFIXES, isAppLayer), 'issue-area-column');
});

test('a group already under the lanterns, or above only the boundaries and roads, stays', () => {
  const order = [
    'land',
    'road-glow',
    'blackout-zone-fill',
    ...late,
    'parliament-line',
    'lantern-core',
  ];
  // The boundaries racing above the zones are not a reason to move them.
  assert.equal(
    zoneGroupMoveTarget(['parliament-fill', ...late, 'lantern-core'], late, PREFIXES, isAppLayer),
    null,
  );
  assert.equal(
    zoneGroupMoveTarget(
      order.filter((id) => id !== 'parliament-line'),
      late,
      PREFIXES,
      isAppLayer,
    ),
    null,
  );
});

test('no lantern layer yet, or no style order, means nothing to do', () => {
  assert.equal(zoneGroupMoveTarget(['land', ...late], late, PREFIXES, isAppLayer), null);
  assert.equal(zoneGroupMoveTarget(undefined, late, PREFIXES, isAppLayer), null);
});

test('the suffixes are the layers GroupZoneLayers declares, bottom to top', () => {
  const source = readFileSync(
    new URL('../src/features/map/components/GroupZoneLayers.jsx', import.meta.url),
    'utf8',
  );
  // Layer ids only: the sources are named `${id}-...-source`.
  const declared = [...source.matchAll(/id=\{`\$\{id\}-([a-z-]+)`\}/g)]
    .map((match) => match[1])
    .filter((suffix) => !suffix.endsWith('-source'));
  assert.deepEqual(declared, [...ZONE_LAYER_SUFFIXES]);
  assert.match(source, /useZonesUnderLanterns\(id\);/);
});
