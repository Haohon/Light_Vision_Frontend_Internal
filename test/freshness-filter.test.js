import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { getLanternFreshness } from '../src/utils/lanternStatus.js';
import { toOperationalStatus, toLiveMapStatusBucket } from '../src/features/map/mapConstants.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/*
| "Fresh < 1h" is a filter, not just a counter.
|
| State (ON/OFF/FAULT) and data freshness are independent axes -- a lantern is
| in some state AND its reading either is or is not current -- so the two
| filters compose rather than replacing one another. Picking ON and then Fresh
| leaves the lanterns that are both.
*/

const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const MINUTES = 60 * 1000;
const HOURS = 60 * MINUTES;

const lantern = ({ id, status, ageMs }) => ({
  lantern_id: id,
  status_source: 'analytics_overview_v2',
  status,
  last_seen: iso(ageMs),
});

// The predicate MapView applies. Kept in step with matchesSelectedFreshness.
const matchesFreshness = (device, selected) => {
  if (!selected) return true;
  const isFresh = getLanternFreshness(device) === 'FRESH';
  return selected === 'FRESH' ? isFresh : !isFresh;
};

const FLEET = [
  lantern({ id: 'FRESH-ON', status: 'on', ageMs: 5 * MINUTES }),
  lantern({ id: 'FRESH-FAULT', status: 'faulty', ageMs: 20 * MINUTES }),
  lantern({ id: 'STALE-ON', status: 'on', ageMs: 5 * HOURS }),
  lantern({ id: 'STALE-FAULT', status: 'faulty', ageMs: 30 * HOURS }),
  { lantern_id: 'NEVER-SEEN' },
];

test('the fresh filter keeps only lanterns reporting inside the window', () => {
  const kept = FLEET.filter((device) => matchesFreshness(device, 'FRESH')).map((d) => d.lantern_id);
  assert.deepEqual(kept, ['FRESH-ON', 'FRESH-FAULT']);
});

test('the stale filter is the exact complement, and includes never-reported', () => {
  const kept = FLEET.filter((device) => matchesFreshness(device, 'STALE')).map((d) => d.lantern_id);
  assert.deepEqual(kept, ['STALE-ON', 'STALE-FAULT', 'NEVER-SEEN']);
  assert.equal(
    FLEET.filter((d) => matchesFreshness(d, 'FRESH')).length +
      FLEET.filter((d) => matchesFreshness(d, 'STALE')).length,
    FLEET.length,
    'the two sides must partition the fleet with no lantern in both or neither',
  );
});

test('no freshness filter keeps everything', () => {
  assert.equal(FLEET.filter((device) => matchesFreshness(device, null)).length, FLEET.length);
});

test('freshness composes with the status filter rather than replacing it', () => {
  const statuses = ['ON'];
  const matchesStatus = (device) =>
    statuses.includes(
      toLiveMapStatusBucket(
        toOperationalStatus(
          String(device.status || '').toUpperCase() === 'FAULTY'
            ? 'LANTERN_FAULT'
            : String(device.status || '').toUpperCase(),
        ),
      ),
    );

  const both = FLEET.filter((d) => matchesStatus(d) && matchesFreshness(d, 'FRESH'));
  assert.deepEqual(
    both.map((d) => d.lantern_id),
    ['FRESH-ON'],
  );

  // Each axis alone is looser than the two together.
  assert.ok(FLEET.filter(matchesStatus).length > both.length);
  assert.ok(FLEET.filter((d) => matchesFreshness(d, 'FRESH')).length > both.length);
});

test('MapView applies the freshness axis to the map and the sidebar list', () => {
  const mapView = readMapViewSource();
  assert.match(mapView, /const \[selectedFreshness, setSelectedFreshness\] = useState\(null\)/);
  assert.match(mapView, /const matchesSelectedFreshness = useCallback/);
  // Composed, not substituted. Whitespace-tolerant: a third axis joined this
  // chain (the under-voltage warning filter) and wrapped it over several
  // lines, which is a formatting change, not a change to what it asserts.
  assert.match(
    mapView,
    /matchesSelectedMapFilters = useCallback\(\s*\(device\) =>\s*\(?\s*matchesSelectedMapStatuses\(device\)\s*&&\s*matchesSelectedFreshness\(device\)/,
  );
  // The lantern list runs the combined predicate; the map runs its display
  // twin, which composes freshness the same way and only lets a highlighted
  // Lantern fault / Node fault row keep the other lanterns drawn.
  assert.ok(
    mapView.split('filter(matchesSelectedMapFilters)').length - 1 >= 1,
    'the lantern list should run the combined predicate',
  );
  assert.match(
    mapView,
    /matchesMapDisplayFilters = useCallback\(\s*\(device\) =>\s*\(?\s*\(highlightsDeviceFaults \|\| matchesSelectedMapStatuses\(device\)\)\s*&&\s*matchesSelectedFreshness\(device\)/,
  );
  assert.ok(
    mapView.includes('filter(matchesMapDisplayFilters)'),
    'the map source should run the display predicate',
  );
  // A short list has to say why it is short.
  assert.match(mapView, /Reporting < 1h/);
  assert.match(mapView, /Not reporting > 1h/);
});

test('clearing the filters clears both axes together', () => {
  const mapView = readMapViewSource();
  // Every place that drops the status filter drops freshness with it, or a
  // selection change would silently keep hiding part of the new scope.
  const resets = mapView.split('setSelectedMapStatuses([]);');
  assert.ok(resets.length > 1);
  for (const after of resets.slice(1)) {
    assert.match(
      after.slice(0, 160),
      /setSelectedFreshness\(null\)/,
      'a status-filter reset must clear the freshness filter too',
    );
  }
});

test('the freshness tiles are the control, and show their own pressed state', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  assert.match(panel, /const applyFreshnessFilter = \(freshness\)/);
  // Pressing an active tile clears just that axis.
  assert.match(
    panel,
    /setSelectedFreshness\(selectedFreshness === freshness \? null : freshness\)/,
  );
  assert.match(panel, /isActive=\{selectedFreshness === 'FRESH'\}/);
  // The "Not reporting > 1h" tile gave way to the UNKNOWN / OFFLINE row
  // (2026-10-13): the panel shows Registered assets and Fresh telemetry.
  assert.match(panel, /label="Fresh telemetry"/);
  assert.match(panel, /label="Registered assets"/);
});
