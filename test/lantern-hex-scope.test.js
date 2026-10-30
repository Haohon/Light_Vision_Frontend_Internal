import assert from 'node:assert/strict';
import test from 'node:test';

import { lanternHexScopeFor } from '../src/features/map/lanternHexScope.js';

const CITY = 45;

// Pressing an issue column threw "keys.has is not a function" and blanked the
// dashboard: the focused-column scope came back as a plain array.
test('a pressed issue column gives a Set the map can filter with', () => {
  const scope = lanternHexScopeFor({ focusedBin: { key: 'a', radius: CITY }, cityRadius: CITY });
  assert.ok(scope.keys instanceof Set);
  assert.equal(scope.keys.has('a'), true);
  assert.equal(scope.radius, CITY);
});

test('a picked street joins a scope on the same grid, never one of another radius', () => {
  const affectedRoadKeys = new Set(['street-1']);
  const sameGrid = lanternHexScopeFor({
    focusedBin: { key: 'a', radius: CITY },
    affectedRoadKeys,
    cityRadius: CITY,
  });
  assert.deepEqual([...sameGrid.keys].sort(), ['a', 'street-1']);
  const otherGrid = lanternHexScopeFor({
    focusedBin: { key: 'b', radius: 60 },
    affectedRoadKeys,
    cityRadius: CITY,
  });
  assert.deepEqual([...otherGrid.keys], ['b']);
});

test('the city view scopes on the columns plus the picked street', () => {
  const columnKeys = new Set(['c1', 'c2']);
  const plain = lanternHexScopeFor({ columnKeys, cityRadius: CITY });
  assert.ok(plain.keys instanceof Set);
  assert.deepEqual([...plain.keys].sort(), ['c1', 'c2']);
  const withStreet = lanternHexScopeFor({
    columnKeys,
    affectedRoadKeys: new Set(['s']),
    cityRadius: CITY,
  });
  assert.deepEqual([...withStreet.keys].sort(), ['c1', 'c2', 's']);
  assert.deepEqual([...columnKeys].sort(), ['c1', 'c2'], 'the column set itself is not modified');
});

test('no scope inside an area or when every lantern is shown', () => {
  assert.equal(lanternHexScopeFor({ parliamentSelected: true, cityRadius: CITY }), null);
  assert.equal(lanternHexScopeFor({ displayMode: 'all', cityRadius: CITY }), null);
});
