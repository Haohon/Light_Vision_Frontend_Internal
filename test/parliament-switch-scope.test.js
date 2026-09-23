import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/*
| Switching from one parliament to another must not leave the previous one's
| lanterns on screen.
|
| `selectedParliament` is committed at camera settle, not at click
| (pendingParliamentSelectionRef), so for the length of the flight
| `selectedParliamentData` still describes the area being flown AWAY from.
| `visualSelectedParliament` (parliamentVisualTarget || selectedParliament) is
| the area actually being shown. Anything that feeds the map's lantern source
| has to read the second, or it draws the old area's full lantern set
| underneath the new area's boundary until the camera settles.
*/

const sliceBetween = (source, from, to) => {
  const start = source.indexOf(from);
  assert.notEqual(start, -1, `could not find ${from}`);
  const end = source.indexOf(to, start);
  assert.notEqual(end, -1, `could not find ${to} after ${from}`);
  return source.slice(start, end);
};

test('the map lantern set is scoped to the area being shown, not the last committed one', () => {
  const mapView = read('src/components/MapView.jsx');
  const visibleLanterns = sliceBetween(
    mapView,
    'const visibleLanternScope = useMemo(',
    'const confirmedBlackoutByScope'
  );

  // The early return that hands back a whole parliament's nodes must be
  // guarded by a check that those nodes belong to the visual target.
  const earlyReturn = visibleLanterns.indexOf('devices: selectedParliamentData.nodes');
  assert.notEqual(earlyReturn, -1, 'expected the parliament-nodes fast path to still exist');

  const guard = visibleLanterns.slice(0, earlyReturn);
  assert.match(
    guard,
    /selectedParliamentData\?\.key === visualSelectedParliament/,
    'the parliament-nodes fast path must verify it describes the visual target'
  );

  // And the memo has to recompute when the visual target changes.
  const deps = sliceBetween(visibleLanterns, '}, [', ']);');
  assert.match(deps, /visualSelectedParliament/);
  assert.match(deps, /selectedParliamentData/);
});

test('the visual target leads the committed selection', () => {
  const mapView = read('src/components/MapView.jsx');
  // parliamentVisualTarget is set on click; selectedParliament follows at
  // camera settle. If this ever inverts, the guard above stops meaning
  // anything, so pin the relationship down here.
  assert.match(
    mapView,
    /const visualSelectedParliament = parliamentVisualTarget \|\| selectedParliament;/
  );
  assert.match(mapView, /setParliamentVisualTarget\(parliament\.key\)/);
  assert.match(
    mapView,
    /const selectedParliamentData = useMemo\(\(\) => parliaments\.find\(\(p\) => p\.key === selectedParliament\)/
  );
});
