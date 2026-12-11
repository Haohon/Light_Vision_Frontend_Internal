import assert from 'node:assert/strict';
import test from 'node:test';

import {
  historicalCountsOnlyParams,
  historicalResponseDescribesWindow,
} from '../src/features/map/historicalNight.js';

// The Historical panel keeps a held response's counts only when it is the very
// window asked for (20 Nov 2026: picking a row in the city blanked every count
// while the lanterns downloaded).
const cityHour = { date: '2026-11-19', hour: 11, minute: 0, span: 60, parlimen: null };

test('a row picked in the city: the held response is the same window', () => {
  assert.equal(
    historicalResponseDescribesWindow(cityHour, { date: '2026-11-19', hour: 11, points: 1 }),
    true,
  );
});

test('another hour, window, date or area is not', () => {
  assert.equal(
    historicalResponseDescribesWindow(cityHour, { date: '2026-11-19', hour: 12, points: 1 }),
    false,
  );
  assert.equal(
    historicalResponseDescribesWindow(cityHour, { date: '2026-11-20', hour: 11 }),
    false,
  );
  assert.equal(
    historicalResponseDescribesWindow(cityHour, {
      date: '2026-11-19',
      hour: 11,
      minute: 15,
      span: 15,
    }),
    false,
  );
  assert.equal(
    historicalResponseDescribesWindow(cityHour, {
      date: '2026-11-19',
      hour: 11,
      parlimen: 'SEPUTEH',
      points: 1,
    }),
    false,
  );
});

test('the area name is compared as the API normalises it', () => {
  const area = { ...cityHour, parlimen: 'BANDAR TUN RAZAK' };
  assert.equal(
    historicalResponseDescribesWindow(area, {
      date: '2026-11-19',
      hour: 11,
      parlimen: 'Bandar Tun Razak ',
    }),
    true,
  );
});

test('nothing held, or nothing asked, is not the window', () => {
  assert.equal(historicalResponseDescribesWindow(null, { date: '2026-11-19', hour: 11 }), false);
  assert.equal(historicalResponseDescribesWindow(cityHour, null), false);
});

test('a city step with a row picked also asks for the counts alone (27 Nov 2026)', () => {
  assert.deepEqual(historicalCountsOnlyParams({ date: '2026-11-26', hour: 2, points: 1 }), {
    date: '2026-11-26',
    hour: 2,
  });
  // A 15-minute window keeps its window.
  assert.deepEqual(
    historicalCountsOnlyParams({ date: '2026-11-26', hour: 2, minute: 15, span: 15, points: 1 }),
    { date: '2026-11-26', hour: 2, minute: 15, span: 15 },
  );
});

test('an area, or the city with no row picked, asks for nothing extra', () => {
  assert.equal(
    historicalCountsOnlyParams({ date: '2026-11-26', hour: 2, parlimen: 'SEPUTEH', points: 1 }),
    null,
  );
  assert.equal(historicalCountsOnlyParams({ date: '2026-11-26', hour: 2 }), null);
  assert.equal(historicalCountsOnlyParams(null), null);
});
