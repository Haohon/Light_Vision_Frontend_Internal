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
// The page and the sections moved out of it verbatim (11 Nov 2026): one page.
const page = [
  'src/components/StatisticsPage.jsx',
  'src/features/statistics/components/NightOverviewSection.jsx',
  'src/features/statistics/components/NightSwitchOnSection.jsx',
  'src/features/statistics/components/NightLanternsSection.jsx',
  'src/features/statistics/components/NightHistorySection.jsx',
]
  .map(read)
  .join('\n');
const overview = read('src/features/statistics/components/NightOverview.jsx');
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

test('while it loads the overview keeps its loaded layout, with placeholders for the numbers', () => {
  assert.match(page, /<NightOverview\s+loading=\{nightLoading\}/);
  // The live-map sections exist while loading, so the older cards never stand in.
  assert.match(page, /const nightDimensionGroups =\s*nightDimensions \|\| nightLoading\s*\?\s*\[/);
  assert.match(overview, /loading\s*\?\s*\(?\s*<Shimmer/);
  // The donut sweeps in as Today's does: mounted when the numbers are in and
  // it is in view, at a fixed size (a ResponsiveContainer could measure 0).
  assert.match(overview, /loading \|\| !slices\.length \? \(/);
  assert.match(
    overview,
    /<LazyChartMount>\s*<PieChart width=\{DONUT_SIZE\} height=\{DONUT_SIZE\}>/,
  );
  assert.doesNotMatch(page, /<PieChart/);
});

test('the parts that list lanterns say they are loading rather than showing none', () => {
  assert.match(page, /nightLanternsLoading \?\s*\(?\s*<TableLoadingRows columns=\{8\} \/>/);
  assert.match(page, /nightLanternsLoading \?\s*\(?\s*<TableLoadingRows columns=\{6\} \/>/);
  assert.match(page, /<LoadingPanel\s+label="Loading each lantern's night…"/);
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
