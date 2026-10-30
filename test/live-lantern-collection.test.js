import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_LANTERN_COLLECTION,
  selectLiveLanternCollection,
} from '../src/features/map/mapGeoJson.js';

/*
| What the live lantern layer paints, and in particular what it paints when
| the scoped collection is empty.
|
| Empty means two opposite things: the scoped snapshot has not arrived yet, or
| the operator's filter matched nothing. The map used to answer both the same
| way -- fall back to the issue-only bootstrap -- and that bootstrap is every
| fault in the area, unfiltered. So pressing "Site issue" on SETIAWANGSA,
| whose panel correctly read 0, filled the map with all 399 of its lantern
| faults. The panel and the map were reporting different things about the same
| filter, and the map was the one that was wrong.
*/

const collection = (...ids) => ({
  type: 'FeatureCollection',
  features: ids.map((id) => ({ id, type: 'Feature' })),
});
const ids = (result) => result.features.map((feature) => feature.id);

const scoped = collection('scoped-1', 'scoped-2');
const provisional = collection('provisional-1');
const issueFallback = collection('fault-1', 'fault-2', 'fault-3');
const empty = collection();

test('SETIAWANGSA: a filter that matches nothing paints nothing', () => {
  const result = selectLiveLanternCollection({
    scoped: empty,
    provisional: empty,
    issueFallback,
    hasFilters: true,
  });
  assert.equal(
    result.features.length,
    0,
    'the issue bootstrap must not stand in for a filtered-out set',
  );
});

test('the provisional placeholders are held back under a filter too', () => {
  // They carry a stored status hint rather than a classified state, so they
  // cannot answer a filter either -- showing them would claim matches that
  // were never tested.
  const result = selectLiveLanternCollection({
    scoped: empty,
    provisional,
    issueFallback,
    hasFilters: true,
  });
  assert.equal(result.features.length, 0);
});

test('under a filter the scoped points are the whole answer', () => {
  const result = selectLiveLanternCollection({
    scoped,
    provisional,
    issueFallback,
    hasFilters: true,
  });
  assert.deepEqual(ids(result), ['scoped-1', 'scoped-2']);
});

test('with no filter applied the issue bootstrap still covers an empty map', () => {
  // The reason the fallback exists: before the scoped snapshot lands, the
  // area's faults are all the map has, and an empty boundary is worse.
  const result = selectLiveLanternCollection({
    scoped: empty,
    provisional: empty,
    issueFallback,
    hasFilters: false,
  });
  assert.deepEqual(ids(result), ['fault-1', 'fault-2', 'fault-3']);
});

test('with no filter applied provisional and scoped points are drawn together', () => {
  const result = selectLiveLanternCollection({
    scoped,
    provisional,
    issueFallback,
    hasFilters: false,
  });
  assert.deepEqual(ids(result), ['provisional-1', 'scoped-1', 'scoped-2']);
});

test('provisional positions preserve issue points while the snapshot is in flight', () => {
  const result = selectLiveLanternCollection({
    scoped: empty,
    provisional,
    issueFallback,
    hasFilters: false,
  });
  // The issue bootstrap contains the real classified features that carry the
  // overview icons. Cached positions fill the rest of the network, but must
  // not replace those issue features while the scoped snapshot is loading.
  assert.deepEqual(ids(result), ['fault-1', 'fault-2', 'fault-3', 'provisional-1']);
});

test('the issue feature wins when a placeholder has the same pole coordinate', () => {
  const positioned = (id, longitude, latitude) => ({
    id,
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
  });
  const result = selectLiveLanternCollection({
    scoped: empty,
    issueFallback: {
      type: 'FeatureCollection',
      features: [positioned('fault-1', 101.69, 3.07)],
    },
    provisional: {
      type: 'FeatureCollection',
      features: [
        positioned('provisional-same-pole', 101.69, 3.07),
        positioned('provisional-other-pole', 101.7, 3.08),
      ],
    },
  });
  assert.deepEqual(ids(result), ['fault-1', 'provisional-other-pole']);
});

test('an empty result is a stable reference, so the source is not re-uploaded', () => {
  const first = selectLiveLanternCollection({ scoped: empty, hasFilters: true });
  const second = selectLiveLanternCollection({ scoped: empty, hasFilters: true });
  assert.equal(first, second);
  assert.equal(first, EMPTY_LANTERN_COLLECTION);
  // The caller's own constant is honoured when it passes one.
  const shared = { type: 'FeatureCollection', features: [] };
  assert.equal(
    selectLiveLanternCollection({ scoped: empty, hasFilters: true, empty: shared }),
    shared,
  );
});

test('missing collections are tolerated rather than thrown on', () => {
  assert.equal(selectLiveLanternCollection({}).features.length, 0);
  assert.deepEqual(ids(selectLiveLanternCollection({ issueFallback })), [
    'fault-1',
    'fault-2',
    'fault-3',
  ]);
});
