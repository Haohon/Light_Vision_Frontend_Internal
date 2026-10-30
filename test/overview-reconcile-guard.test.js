import test from 'node:test';
import assert from 'node:assert/strict';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
| The area on screen must show its own scoped snapshot once it is in hand.
|
| Reported 2026-10-12: with Seputeh selected, "Fresh < 1h" drew two faults
| instead of the area's 19 fresh lanterns, and the Under-voltage row (counted
| from the area's lantern list) had vanished -- the applied lantern list was
| the city's issue-only bootstrap. The reconciliation guard only covered the
| selection's own fallback branch (isShowingIssueOnlyFallback), so a list
| replaced wholesale went uncorrected and, with a filter on, the "Loading
| full network" badge could not say so either.
|
| MapView is one very long component, so this pins the guard by its source,
| as the other MapView tests do.
*/
const mapView = readMapViewSource();
const start = mapView.indexOf(
  "// Two stuck cases, while the area's own scoped snapshot is in hand:",
);
const guard = mapView.slice(start, mapView.indexOf('\n  }, [', start) + 200);

test('the guard exists and compares what was applied with the scoped snapshot', () => {
  assert.notEqual(start, -1, 'reconciliation guard not found');
  assert.match(guard, /appliedOverviewPointsRef\.current !== asArray\(overview\.points\)/);
  assert.match(guard, /if \(!isShowingIssueOnlyFallback && !isBehind\(\)\) return undefined;/);
});

test('it re-checks when the applied list changes and retries while the camera flies', () => {
  // In its own hook the two refs arrive as arguments and so are listed; a
  // ref never changes identity, so it adds no re-run.
  assert.match(
    guard,
    /\},\s*\[\s*applyOverviewSnapshot,\s*hasDetailOverview,\s*isShowingIssueOnlyFallback,\s*lanterns,\s*overview(,\s*appliedOverviewPointsRef)?(,\s*mapMovingRef)?,?\s*\],?\s*\);/,
  );
  assert.match(
    guard,
    /if \(mapMovingRef\.current\) \{\s*timer = window\.setTimeout\(reconcile, OVERVIEW_RECONCILE_DELAY_MS\);/,
  );
});

test('it commits at normal priority, not as a transition the heartbeat can pre-empt', () => {
  assert.match(guard, /\n\s*applyOverviewSnapshot\(overview\);/);
  assert.doesNotMatch(guard, /startTransition/);
});
