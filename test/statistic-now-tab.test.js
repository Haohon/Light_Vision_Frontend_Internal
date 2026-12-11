import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { PERIODS } from '../src/features/statistics/statisticsConstants.js';

/*
 * The Statistic page's live tab is called "Now", not "Today" -- it shows the
 * live state at this moment. Its internal value is 'today'.
 */

test('the first period is shown as Now and still asks for today', () => {
  assert.deepEqual(PERIODS[0], { label: 'Now', value: 'today', range: 'today' });
  assert.ok(!PERIODS.some((period) => period.label === 'Today'));
});

test('the Now tab lists only the sections it draws', () => {
  const page = readFileSync(
    new URL('../src/components/StatisticsPage.jsx', import.meta.url),
    'utf8',
  );
  const block = page.split('if (isToday) {')[1].split('];')[0];
  assert.match(block, /'live-lantern-state', number: '01'/);
  assert.match(block, /'lantern-operation-visuals', number: '02'/);
  assert.doesNotMatch(block, /id: 'period-operation'|id: 'energy-by-parliament'/);
});

test('the 7- and 30-day tabs are named by nights (user, 2 Dec 2026)', () => {
  const labels = Object.fromEntries(PERIODS.map((period) => [period.value, period.label]));
  assert.equal(labels['7days'], '7 Nights');
  assert.equal(labels['30days'], '30 Nights');
});
