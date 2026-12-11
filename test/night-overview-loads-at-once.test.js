import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/*
 * Last Night opens at once and keeps its layout while it loads (user, 27 Oct:
 * "the layout changes a lot ... all show 0 and after loading finish got
 * value"). The night came as one 47.8 MB answer, 47.7 MB of it a row per
 * lantern, and until it landed the overview drew the older outcome cards with
 * zeros.
 */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const hook = read('src/features/statistics/hooks/useStatisticsData.js');
const page = read('src/components/StatisticsPage.jsx');
// Since 10 Dec 2026 the night is drawn as charts (the old "Test" tab).
const glance = read('src/features/statistics/components/NightGlanceTab.jsx');
const header = read('src/features/statistics/components/StatisticsHeader.jsx');

test('the night summary comes without its lantern rows, which load on their own', () => {
  assert.match(
    hook,
    /getNightOperationSummary\(\{ \.\.\.nightParams\(area, night\), lanterns: 0, signal \}\)/,
  );
  assert.match(hook, /return asArray\(full\?\.turn_on_analysis\?\.lanterns\);/);
  // The rows wait for this area's summary, so they never hold it up.
  assert.match(
    hook,
    /enabled: isNight && Boolean\(nightSummaryQuery\.data\) && !nightSummaryQuery\.isPlaceholderData/,
  );
  // Nor does the primary batch fetch the night any more.
  assert.doesNotMatch(hook, /isNight\s*\?\s*getNightOperationSummary/);
});

test('the latest night is fetched ahead of the click', () => {
  assert.match(
    hook,
    /queryClient\.prefetchQuery\(nightSummaryQueryOptions\(forArea \|\| '', null\)\)/,
  );
  assert.match(
    header,
    /onPointerEnter=\{item\.value === 'night' \? \(\) => prefetchNight\?\.\(\) : undefined\}/,
  );
});

test('while it loads, the night shows grey placeholders, never zeros', () => {
  assert.match(page, /loading=\{Boolean\(statisticsQuery\.nightLoading\)\}/);
  assert.match(glance, /if \(loading\) \{\s*return \(\s*<div className="grid gap-3">\s*<Waiting/);
});

test('the parts that list lanterns say they are loading rather than showing none', () => {
  assert.match(page, /rowsLoading=\{Boolean\(statisticsQuery\.nightLanternsLoading\)\}/);
  // The late-on, early-off, crew and silent cards wait for the lantern rows.
  assert.equal((glance.match(/rowsLoading \? \(\s*<Waiting/g) || []).length, 4);
  // The export lists every lantern, so it waits for them.
  assert.match(header, /disabled: !nightTotal \|\| nightLanternsLoading/);
});

test("after a page refresh the night paints from this tab's stored copy", () => {
  // Seeded from session storage, then re-fetched behind it (older than staleTime).
  assert.match(hook, /initialData: \(\) => storedNightSummary\(area, night\)\?\.data,/);
  assert.match(hook, /initialDataUpdatedAt: \(\) => storedNightSummary\(area, night\)\?\.at,/);
  // Written when the browser is idle, a few nights at most.
  assert.match(hook, /window\.requestIdleCallback\(write, \{ timeout: 2000 \}\)/);
  assert.match(hook, /const NIGHT_SUMMARY_SLOTS_MAX = 4;/);
});
