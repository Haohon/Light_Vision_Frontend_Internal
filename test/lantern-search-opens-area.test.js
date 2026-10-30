import test from 'node:test';
import assert from 'node:assert/strict';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
| Picking a lantern from the navigator search with no area selected must open
| that lantern's area.
|
| The city view draws, at pole zoom, only the faults under an issue column's
| hex cell (lanternHexScope). A fly-to that left the map in the city view
| therefore landed on an empty street: the chosen lantern was filtered out, so
| nothing could carry the selection ring, and none of its neighbours drew.
*/

const sliceBetween = (source, from, to) => {
  const start = source.indexOf(from);
  assert.notEqual(start, -1, `could not find ${from}`);
  const end = source.indexOf(to, start);
  assert.notEqual(end, -1, `could not find ${to} after ${from}`);
  return source.slice(start, end);
};

test('opening a lantern outside the current area targets its area during the flight', () => {
  const mapView = readMapViewSource();
  const open = sliceBetween(
    mapView,
    'const openLanternDetails = useCallback(',
    'const clearLanternSelection',
  );

  // Only for a navigation: a pole clicked on screen (keepCamera) is already
  // in the area being shown.
  assert.match(open, /!keepCamera && nodeAreaName/);
  assert.match(open, /nodeAreaKey !== selectedParliament/);
  // Set at press time, before the flyTo, so the scoped query mounts in flight.
  const target = open.indexOf('setParliamentVisualTarget(parliamentKey)');
  assert.notEqual(target, -1);
  assert.ok(
    target < open.indexOf('map.flyTo('),
    'the area must be targeted before the camera moves',
  );
  assert.match(open, /pendingLanternNavigationRef\.current = \{[\s\S]*parliamentKey,/);
  // Re-made when the areas or the current area change. (Split into its own
  // hook it also lists the refs and setters it is given, which never change.)
  assert.match(open, /\[[^\]]*\bparliaments,\s*selectedParliament\b[^\]]*\],?\s*\);\s*$/);
});

test('the lantern commit selects the area and group it was opened into', () => {
  const mapView = readMapViewSource();
  const commit = sliceBetween(
    mapView,
    'const commitPendingLanternNavigation = useCallback(',
    'const openLanternDetails = useCallback(',
  );
  assert.match(
    commit,
    /if \(pending\.parliamentKey\) \{[\s\S]*setSelectedParliament\(pending\.parliamentKey\)/,
  );
  assert.match(commit, /setSelectedGroup\(pending\.groupName \|\| null\)/);
});

test('an interrupted lantern navigation releases the area it targeted', () => {
  const mapView = readMapViewSource();
  const cancel = sliceBetween(
    mapView,
    'const cancelPendingLanternNavigation = useCallback(',
    'const cancelPendingGroupSelectionCommit',
  );
  assert.match(cancel, /current === abandonedArea \? null : current/);
});
