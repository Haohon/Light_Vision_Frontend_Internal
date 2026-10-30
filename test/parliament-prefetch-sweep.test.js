import test from 'node:test';
import assert from 'node:assert/strict';
import { readMapViewSource } from './helpers/mapViewSource.js';

const sliceBetween = (source, from, to) => {
  const start = source.indexOf(from);
  assert.notEqual(start, -1, `could not find ${from}`);
  const end = source.indexOf(to, start);
  assert.notEqual(end, -1, `could not find ${to} after ${from}`);
  return source.slice(start, end);
};

/*
| The background sweep warms every area's detail snapshot and position index,
| and it is the ONLY reason a first click on an area can paint instantly.
|
| It is a run-once effect guarded by a ref, and its cleanup cancels the sweep
| in flight. So it must not depend on anything that changes while it runs.
| `parliaments` is rebuilt on every snapshot commit, every 30s poll and every
| selection -- depending on it meant the first overview commit cancelled the
| sweep a second or two in, and the ref then refused to restart it. The cache
| and the index stayed empty for the rest of the session, and every first
| click paid the full network round trip.
*/
test('the parliament prefetch sweep does not depend on a value that churns', () => {
  const mapView = readMapViewSource();
  // From the run-once guard to the end of that effect's deps array.
  const sweepStart = sliceBetween(
    mapView,
    'if (hasBackgroundPrefetchedParliamentsRef.current) return undefined;',
    '\n  }, [',
  );
  const sweepDeps = sliceBetween(
    mapView.slice(mapView.indexOf(sweepStart) + sweepStart.length),
    '\n  }, [',
    ']);',
  );
  const sweep = `${sweepStart}${sweepDeps}]);`;

  // The cleanup that makes a re-run destructive must still be there; without
  // it this test would pass for the wrong reason.
  assert.match(sweep, /cancelled = true;/, 'expected the sweep cleanup to still cancel in flight');

  const deps = sweep.slice(sweep.lastIndexOf('}, ['));
  assert.doesNotMatch(
    deps,
    /\bparliaments\b/,
    'the sweep must not depend on `parliaments`: it is rebuilt on every commit and its cleanup kills the sweep',
  );
  assert.match(
    deps,
    /parliamentKeySignature/,
    'the sweep should key on the stable parliament key list',
  );
});

test('the parliament key signature is derived from the key list alone', () => {
  const mapView = readMapViewSource();
  const signature = sliceBetween(mapView, 'const parliamentKeySignature = useMemo(', 'useEffect(');
  // Membership comes from the boundary file and changes once, from empty to
  // eleven. Anything else in here would reintroduce the churn.
  assert.match(signature, /parliaments\.map\(\(parliament\) => parliament\.key\)\.join\('\|'\)/);
});
