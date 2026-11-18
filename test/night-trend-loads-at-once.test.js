import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/*
 * The 7- and 30-day charts draw as soon as the period is clicked (user,
 * 28 Oct: "why is this loading so long ... show directly when user click 7
 * and 30 days"). They rode the period's main request, which also waited for
 * the city overview, and the API rebuilt every night each time: 30 days took
 * 271 s beside the backup.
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

test('the nights are their own query, not part of the period batch', () => {
  assert.match(hook, /export const nightTrendQueryOptions = \(area = '', days = 7\) => \(\{/);
  assert.match(
    hook,
    /\.\.\.nightTrendQueryOptions\(area, historicalNightDays \|\| 7\),\s*enabled: isHistoricalNightPeriod,/,
  );
  assert.doesNotMatch(hook, /isHistoricalNightPeriod\s*\?\s*getNightOperationTrend/);
});

test('both periods are fetched ahead of the click', () => {
  assert.match(
    hook,
    /if \(forPeriod !== period\)\s*queryClient\.prefetchQuery\(nightTrendQueryOptions\(settledArea, days\)\);/,
  );
});

test('a refresh or a new tab draws from the stored copy, then checks behind it', () => {
  assert.match(hook, /initialData: \(\) => storedNightTrend\(area, days\)\?\.data,/);
  assert.match(hook, /initialDataUpdatedAt: \(\) => storedNightTrend\(area, days\)\?\.at,/);
  assert.match(hook, /window\.localStorage\.setItem\(NIGHT_TREND_SLOT/);
});

test('the city overview for the area list is never waited for', () => {
  assert.doesNotMatch(hook, /needsCityOverview \? getLanternOverview/);
});

test('the charts say loading only until their own nights arrive, and a failure offers a retry', () => {
  assert.match(page, /const nightHistoryLoading = statisticsQuery\.nightTrendLoading;/);
  assert.match(page, /\) : nightHistoryError \? \(/);
  assert.match(
    hook,
    /const nightTrendLoading =\s*isHistoricalNightPeriod && !nightTrendQuery\.data && !nightTrendQuery\.isError;/,
  );
});

test('the 7/30-day views no longer fetch the night warnings they never show', () => {
  // /night-operation-warnings ran 10+ minutes a call and filled the API's
  // heavy-report slots (28 Oct); its rows only ever matched a stored night's
  // lanterns, which these views do not load.
  assert.doesNotMatch(hook, /getNightOperationWarnings/);
});
