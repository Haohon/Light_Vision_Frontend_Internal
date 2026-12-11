import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PERIODS } from '../src/features/statistics/statisticsConstants.js';

/*
 * 10 Dec 2026, john: "i think we can forfeit the last night, and replace the
 * test as the real last night". The Statistic page's "Test" charts are now
 * the Last Night tab; the old Last Night report is gone. A night picked in the
 * calendar is drawn the same way, and the Excel export still works.
 */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = read('src/components/StatisticsPage.jsx');
const header = read('src/features/statistics/components/StatisticsHeader.jsx');

test('the tabs are Now, 7 Nights, 30 Nights and Last Night; no Test tab', () => {
  assert.deepEqual(
    PERIODS.map((item) => item.label),
    ['Now', '7 Nights', '30 Nights', 'Last Night'],
  );
  const lastNight = PERIODS.find((item) => item.label === 'Last Night');
  // Still the 'night' period, so the calendar, prefetch and export keep working.
  assert.equal(lastNight.value, 'night');
  assert.ok(!PERIODS.some((item) => item.value === 'test'));
});

test('Last Night draws the charts, and the old report is gone', () => {
  assert.match(page, /\{isNight &&\s*\(statisticsQuery\.nightError \? \(/);
  assert.match(page, /<NightGlanceTab\s/);
  assert.doesNotMatch(page, /isTest|period === 'test'/);
  assert.doesNotMatch(page, /Operation Review|NightOverviewSection|NightLanternsSection/);
});

test('a night picked in the calendar loads that night and is named after it', () => {
  // The night's data follows the calendar (the Test tab always asked for the latest).
  assert.match(page, /useStatisticsData\(\{[^}]*\bnightDate,\s[^}]*\bperiod,\s/);
  assert.match(page, /heading=\{`\$\{nightDate \? shownNightTitle : 'Last night'\} at a glance`\}/);
  assert.match(page, /nightPhrase=\{shownNightPhrase\}/);
  assert.match(header, /<NightCalendar/);
});

test('the Last Night Excel export is still offered', () => {
  assert.match(header, /const exportConfig = isNight\s*\?/);
  assert.match(header, /'Export Last Night Excel'/);
});
