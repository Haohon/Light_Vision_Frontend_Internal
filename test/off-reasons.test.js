import test from 'node:test';
import assert from 'node:assert/strict';

import {
  OFF_REASON_LIT_HOURS,
  OFF_REASON_MANUAL_OVERRIDE,
  OFF_REASON_OUT_OF_SERVICE,
  OFF_REASON_SCHEDULED,
  getLanternOffReason,
  readOffReasonCounts,
  splitOperationalOff,
} from '../src/features/map/offReasons.js';

/*
| The OFF row expands into why the lanterns are off. The API names two reasons
| and counts them; the browser derives the remainder, so the rows always add
| up to the OFF figure next to them.
*/

// 22:00 and 10:00 MYT.
const night = Date.parse('2026-09-29T14:00:00.000Z');
const daytime = Date.parse('2026-09-29T02:00:00.000Z');

const sum = (split) => Object.values(split).reduce((total, value) => total + value, 0);

test('the OFF rows add up to the OFF figure', () => {
  const split = splitOperationalOff({ off: 37858, offScheduled: 120, offManualOverride: 1 }, night);
  assert.deepEqual(split, {
    [OFF_REASON_SCHEDULED]: 120,
    [OFF_REASON_MANUAL_OVERRIDE]: 1,
    [OFF_REASON_OUT_OF_SERVICE]: 0,
    [OFF_REASON_LIT_HOURS]: 37737,
  });
  assert.equal(sum(split), 37858);
});

test('in the daytime every OFF lantern not overridden follows the timetable', () => {
  // The browser projects lit lanterns to OFF from 09:00; the API counted them
  // lit, so it gave them no reason. They are scheduled all the same.
  const split = splitOperationalOff({ off: 37858, offScheduled: 37000, offManualOverride: 2 }, daytime);
  assert.equal(split[OFF_REASON_SCHEDULED], 37856);
  assert.equal(split[OFF_REASON_MANUAL_OVERRIDE], 2);
  assert.equal(split[OFF_REASON_LIT_HOURS], 0);
});

test('reason counts larger than OFF never produce a negative row', () => {
  const split = splitOperationalOff({ off: 10, offScheduled: 12, offManualOverride: 3 }, night);
  assert.equal(sum(split), 10);
  assert.ok(Object.values(split).every((value) => value >= 0));
});

test('a source without reason counts reads as unknown, not as zero', () => {
  assert.equal(readOffReasonCounts(undefined), null);
  assert.equal(readOffReasonCounts(null), null);
  assert.deepEqual(readOffReasonCounts({ scheduled: 5, manual_override: 1 }), {
    offScheduled: 5,
    offManualOverride: 1,
    offOutOfService: 0,
  });
  assert.equal(readOffReasonCounts({ out_of_service: 2 }).offOutOfService, 2);
});

test('out-of-service lanterns get their own row, day and night', () => {
  // A field report marks a lantern out of service; the Project / construction
  // row counts it. By day it must not be swallowed into Scheduled OFF.
  const atNight = splitOperationalOff({ off: 100, offScheduled: 20, offOutOfService: 2 }, night);
  assert.equal(atNight[OFF_REASON_OUT_OF_SERVICE], 2);
  assert.equal(atNight[OFF_REASON_SCHEDULED], 20);
  assert.equal(sum(atNight), 100);
  const byDay = splitOperationalOff({ off: 100, offManualOverride: 1, offOutOfService: 2 }, daytime);
  assert.equal(byDay[OFF_REASON_OUT_OF_SERVICE], 2);
  assert.equal(byDay[OFF_REASON_SCHEDULED], 97);
  assert.equal(byDay[OFF_REASON_LIT_HOURS], 0);
});

test('a lantern with an open field report is out of service whatever else it says', () => {
  assert.equal(getLanternOffReason({ field_report_id: 7 }, daytime), OFF_REASON_OUT_OF_SERVICE);
  assert.equal(getLanternOffReason({ field_report_id: 7, off_reason: 'manual_override' }, night), OFF_REASON_OUT_OF_SERVICE);
  assert.equal(getLanternOffReason({ off_reason: 'out_of_service' }, night), OFF_REASON_OUT_OF_SERVICE);
});

test('one lantern\'s reason matches the rows it is counted in', () => {
  assert.equal(getLanternOffReason({ off_reason: 'manual_override' }, daytime), OFF_REASON_MANUAL_OVERRIDE);
  assert.equal(getLanternOffReason({ off_reason: 'scheduled' }, night), OFF_REASON_SCHEDULED);
  assert.equal(getLanternOffReason({}, night), OFF_REASON_LIT_HOURS);
  // The same daytime rule as splitOperationalOff.
  assert.equal(getLanternOffReason({}, daytime), OFF_REASON_SCHEDULED);
});
