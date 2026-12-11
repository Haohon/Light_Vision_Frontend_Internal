import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  historicalCountsOnlyParams,
  historicalNightPrefetchOrder,
  historicalPlaceholderFits,
  historicalPointMatch,
} from '../src/features/map/historicalNight.js';

/*
 * With the Lantern fault filter picked on the Historical map, a fast drag
 * (18:00 straight to 05:00, say) shows each hour's map without a wait.
 *
 * When each hour crossed downloaded the whole city (618 KB), the panel's
 * 800-byte counts queued 2-3 s behind them, and 05:00 landed 3.2 s after the
 * release. In the city the API sends only the picked rows' lanterns, and the
 * whole night is warmed.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the city asks only for the picked rows; an area keeps every lantern', () => {
  assert.equal(historicalPointMatch(['DEVICE:LANTERN']), 'DEVICE:LANTERN');
  assert.equal(historicalPointMatch(['OFF', 'DEVICE:LANTERN', 'OFF']), 'DEVICE:LANTERN,OFF');
  assert.equal(historicalPointMatch([]), null);
  assert.equal(historicalPointMatch(['DEVICE:LANTERN'], { parliament: 'SEPUTEH' }), null);
  assert.equal(historicalPointMatch(['DEVICE:LANTERN'], { lanternView: true }), null);
});

test('the counts-only request carries neither the lanterns nor the match', () => {
  assert.deepEqual(
    historicalCountsOnlyParams({ date: '2026-12-08', hour: 5, points: 1, match: 'DEVICE:LANTERN' }),
    { date: '2026-12-08', hour: 5 },
  );
});

test("another row's lanterns never stand in for the picked row's", () => {
  const lantern = { date: '2026-12-08', hour: 4, points: 1, match: 'DEVICE:LANTERN' };
  const next = { ...lantern, hour: 5 };
  assert.equal(historicalPlaceholderFits(lantern, next), true, 'same row, next hour');
  assert.equal(historicalPlaceholderFits({ ...lantern, match: 'DEVICE:NODE' }, next), false);
  // Every lantern includes the row's.
  assert.equal(historicalPlaceholderFits({ date: '2026-12-08', hour: 4, points: 1 }, next), true);
  assert.equal(historicalPlaceholderFits({ ...lantern, parlimen: 'SEPUTEH' }, next), false);
  assert.equal(historicalPlaceholderFits(undefined, next), false);
});

test('the whole night is warmed nearest first, forward first', () => {
  assert.deepEqual(historicalNightPrefetchOrder(6, 2), [3, 1, 4, 0, 5]);
  assert.deepEqual(historicalNightPrefetchOrder(4, 0), [1, 2, 3]);
  assert.deepEqual(historicalNightPrefetchOrder(4, 3), [2, 1, 0]);
});

test('the panel sends the match, trusts the API counts and warms the night', () => {
  const hook = readSource('src/features/map/hooks/useHistoricalAreaState.js');
  assert.match(
    hook,
    /const match = wantsPoints \? historicalPointMatch\(filters, \{ parliament, lanternView \}\) : null;/,
  );
  assert.match(hook, /\.\.\.\(match \? \{ match \} : \{\}\),/);
  assert.match(hook, /const cutToMatch = Boolean\(data\?\.match\);/);
  assert.match(
    hook,
    /!windowCounts && records\.length && !cutToMatch\s*\? countHistoricalRecords\(scoped\)/,
  );
  assert.match(hook, /historicalPlaceholderFits\(previousQuery\?\.queryKey\?\.\[2\], params\)/);
  assert.match(
    hook,
    /warmWholeNight && span === 60\s*\? historicalNightPrefetchOrder\(positions\.length, index\)\s*: AREA_STATE_PREFETCH_OFFSETS/,
  );
  assert.match(hook, /const warmWholeNight = landed && cutToMatch;/);
});

test('a quick drag right after picking the row: one request per hour, night warmed 3 at a time', () => {
  // Measured with a counts-only request per hour and a one-hour-at-a-time
  // warm-up (drag 1.5 s after the pick, 20 Mbit/s): 05:00 waited 1.5 s, queued
  // behind them; the server answered each in 3-22 ms.
  const hook = readSource('src/features/map/hooks/useHistoricalAreaState.js');
  assert.match(hook, /enabled: Boolean\(countsOnlyParams\) && !lanternsLanded && !cutToMatch,/);
  assert.match(hook, /const AREA_STATE_NIGHT_WARM_LANES = 3;/);
  assert.match(
    hook,
    /const lanes = warmWholeNight && span === 60 \? AREA_STATE_NIGHT_WARM_LANES : 1;/,
  );
  assert.match(hook, /for \(let lane = 0; lane < lanes; lane \+= 1\) warmNext\(\);/);
  // cutToMatch is known before the counts-only query reads it.
  assert.ok(hook.indexOf('const cutToMatch') < hook.indexOf('const countsOnlyQuery'));
});
