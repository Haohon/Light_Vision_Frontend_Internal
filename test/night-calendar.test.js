import assert from 'node:assert/strict';
import test from 'node:test';

import {
  eveningOfOperationDate,
  eveningsWithReports,
  monthGrid,
  nightRangeLabel,
  nightTitle,
  operationDateOfEvening,
  shiftMonth,
} from '../src/features/statistics/nightCalendar.js';

test('a stored night is keyed by the morning it ended; the calendar shows the evening', () => {
  // 2026-10-05 = 4 Oct 19:00 to 5 Oct 07:00 (window_from 2026-10-04 11:00Z).
  assert.equal(eveningOfOperationDate('2026-10-05'), '2026-10-04');
  assert.equal(operationDateOfEvening('2026-10-04'), '2026-10-05');
  assert.equal(operationDateOfEvening('2026-09-30'), '2026-10-01', 'crosses the month');
  assert.equal(eveningOfOperationDate('2026-01-01'), '2025-12-31', 'crosses the year');
  assert.equal(eveningOfOperationDate(null), null);
});

test('only evenings with a stored report are offered', () => {
  const evenings = eveningsWithReports(['2026-07-27', '2026-07-29']);
  assert.ok(evenings.has('2026-07-26'));
  assert.ok(
    !evenings.has('2026-07-27'),
    'the night of 27 Jul (operation date 28 Jul) was never stored',
  );
  assert.ok(evenings.has('2026-07-28'));
});

test('month grid starts on Monday and pads to whole weeks', () => {
  const october = monthGrid('2026-10');
  // 1 Oct 2026 is a Thursday.
  assert.deepEqual(october[0], [
    null,
    null,
    null,
    '2026-10-01',
    '2026-10-02',
    '2026-10-03',
    '2026-10-04',
  ]);
  assert.equal(october.flat().filter(Boolean).length, 31);
  assert.ok(october.every((week) => week.length === 7));
  assert.equal(monthGrid('2028-02').flat().filter(Boolean).length, 29, 'leap year');
  assert.deepEqual(monthGrid('nope'), []);
});

test('months shift across the year boundary', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('labels name the evening and the full window', () => {
  assert.equal(nightTitle(null), 'Last Night');
  assert.equal(nightTitle('2026-10-04'), 'Night of Sat 3 Oct');
  assert.equal(nightRangeLabel('2026-10-04'), 'Sat 3 Oct 19:00 to Sun 4 Oct 07:00');
  assert.equal(nightTitle('2026-09-20'), 'Night of Sat 19 Sep');
});
