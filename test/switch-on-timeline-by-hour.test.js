import assert from 'node:assert/strict';
import test from 'node:test';

import { mergeSwitchOnTimelineByHour } from '../src/features/statistics/switchOnEvidence.js';

// 7 Oct night as /analytics/night-operation-summary now sends it: each lantern
// in the hour it switched on as classified, one bucket per hour and
// classification. On time 886 (19:00 + 20:00), Late On 10 (21:00-06:00).
const timeline = [
  { label: '19:00', classification: 'on_time', lanterns: 842 },
  { label: '20:00', classification: 'on_time', lanterns: 44 },
  { label: '21:00', classification: 'late_on', lanterns: 1 },
  { label: '23:00', classification: 'late_on', lanterns: 1 },
  { label: '00:00', classification: 'late_on', lanterns: 1 },
  { label: '02:00', classification: 'late_on', lanterns: 1 },
  { label: '03:00', classification: 'late_on', lanterns: 1 },
  { label: '04:00', classification: 'late_on', lanterns: 3 },
  { label: '05:00', classification: 'late_on', lanterns: 1 },
  { label: '06:00', classification: 'late_on', lanterns: 1 },
];
const sum = (rows) => rows.reduce((total, row) => total + row.lanterns, 0);

test('one bar for every night hour, 19:00 to 06:00, in order', () => {
  const rows = mergeSwitchOnTimelineByHour(timeline);
  assert.deepEqual(
    rows.map((row) => row.label),
    [
      '19:00',
      '20:00',
      '21:00',
      '22:00',
      '23:00',
      '00:00',
      '01:00',
      '02:00',
      '03:00',
      '04:00',
      '05:00',
      '06:00',
    ],
  );
  assert.equal(rows.find((row) => row.label === '22:00').lanterns, 0);
});

test('the late hours add up to the Late On card and the rest to On time', () => {
  const rows = mergeSwitchOnTimelineByHour(timeline);
  assert.equal(sum(rows.slice(0, 2)), 886);
  assert.equal(sum(rows.slice(2)), 10);
});

test('an hour that holds both classifications is still one number', () => {
  const rows = mergeSwitchOnTimelineByHour([
    { label: '21:00', classification: 'on_time', lanterns: 3 },
    { label: '21:00', classification: 'late_on', lanterns: 1 },
  ]);
  assert.equal(rows.filter((row) => row.label === '21:00').length, 1);
  assert.equal(rows.find((row) => row.label === '21:00').lanterns, 4);
});

test('an hour outside 19:00-06:00 is kept, in the night order', () => {
  const rows = mergeSwitchOnTimelineByHour([
    { label: '18:00', classification: 'on_time', lanterns: 5 },
  ]);
  assert.equal(rows[0].label, '18:00');
  assert.equal(rows[0].lanterns, 5);
});

test('nothing to merge still lists the night hours, empty', () => {
  assert.equal(mergeSwitchOnTimelineByHour(undefined).length, 12);
  assert.equal(sum(mergeSwitchOnTimelineByHour([])), 0);
});
