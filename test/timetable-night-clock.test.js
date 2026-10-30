import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import {
  bucketTimetablePointsByHour,
  getTimetableClock,
} from '../src/features/map/timetableNightClock.js';
import { resolveTimetableNightKey } from '../src/features/map/timetableActualSeries.js';

/*
 * The timestamps below are node 8F4E (SEPUTEH) as
 * /analytics/lantern-heartbeat-history returned it on 2026-09-22: a two-day
 * window holding two nights, with a reading in the 06:00 hour of each. The
 * drawer's Last Seen line read "22 Sept, 06:49:52" and its Electrical card
 * 174.40W, while the timetable's Latest marker claimed 06:56 at 175.5W --
 * last night's reading, winning the same hour bucket.
 */
const clockOf = (iso, watts) => {
  const clock = getTimetableClock(iso);
  return { key: iso, ...clock, value: watts > 0.5 ? 100 : 0, watts };
};

test("a reading is placed on Malaysia's clock, not the host's", () => {
  // 2026-09-21T22:49:52Z is 06:49 on 22 Sept in Kuala_Lumpur, which belongs to
  // the night that opened at 18:00 on 21 Sept.
  const clock = getTimetableClock('2026-09-21T22:49:52.000Z');
  assert.equal(clock.nightKey, '2026-09-21');
  assert.equal(clock.minutes, 6 * 60 + 49 + 24 * 60); // past midnight in an 18:00-start window
  assert.equal(clock.dateLabel, '22 Sept');

  // An evening reading opens its own night and sits at the window's left edge.
  const evening = getTimetableClock('2026-09-21T10:52:17.000Z'); // 18:52 MYT
  assert.equal(evening.nightKey, '2026-09-21');
  assert.equal(evening.minutes, 18 * 60 + 52);
});

test("the clock does not move with the machine's time zone", () => {
  const probe = `
    import { getTimetableClock } from '${process.cwd()}/src/features/map/timetableNightClock.js';
    const c = getTimetableClock('2026-09-21T22:49:52.000Z');
    process.stdout.write(JSON.stringify([c.nightKey, c.minutes, c.dateLabel]));
  `;
  const run = (timeZone) =>
    execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
      env: { ...process.env, TZ: timeZone },
      encoding: 'utf8',
    });
  // This is the guard that matters: the timetable used new Date(ms).getHours(),
  // which is the browser's clock, so the whole amber series slid against the
  // expected profile on any machine not set to Malaysia time.
  assert.equal(run('UTC'), run('Asia/Kuala_Lumpur'));
  assert.equal(run('America/New_York'), run('Asia/Kuala_Lumpur'));
  assert.equal(JSON.parse(run('UTC'))[0], '2026-09-21');
});

test('two nights must be separated before they are bucketed into hours', () => {
  const tonight = clockOf('2026-09-21T22:49:52.000Z', 174.4); // 22 Sept 06:49
  const lastNight = clockOf('2026-09-20T22:56:20.000Z', 175.5); // 21 Sept 06:56
  const raw = [lastNight, tonight].sort((a, b) => a.timestampMs - b.timestampMs);

  assert.notEqual(tonight.nightKey, lastNight.nightKey);
  // Same hour of the window: minutes alone cannot tell them apart, which is
  // exactly how the older reading came to be labelled "Latest".
  assert.equal(Math.floor(tonight.minutes / 60), Math.floor(lastNight.minutes / 60));
  assert.equal(bucketTimetablePointsByHour(raw, 'duty-hour').length, 1);

  const nightKey = resolveTimetableNightKey({ rowNightKeys: raw.map((point) => point.nightKey) });
  assert.equal(nightKey, tonight.nightKey);
  const plotted = bucketTimetablePointsByHour(
    raw.filter((point) => point.nightKey === nightKey),
    'duty-hour',
  );
  assert.equal(plotted.length, 1);
  assert.equal(plotted[0].watts, 174.4);
  assert.equal(plotted[0].dateLabel, '22 Sept');
  assert.equal(plotted[0].time, undefined); // `time` is added by the point builders
});

test('an hour keeps its newest reading, and a stored one beats the live dot', () => {
  const points = [
    { key: 'a', minutes: 1480, timestampMs: 10, value: 100 },
    { key: 'b', minutes: 1495, timestampMs: 20, value: 0 },
    { key: 'live', minutes: 1499, timestampMs: 30, value: 50, synthetic: true },
  ];
  const bucketed = bucketTimetablePointsByHour(points, 'actual-hour');
  assert.equal(bucketed.length, 1);
  assert.equal(bucketed[0].value, 0);
  assert.equal(bucketed[0].key, 'actual-hour-24-b');

  // On an hour of its own the live reading is still drawn.
  const withGap = bucketTimetablePointsByHour(
    [points[0], { key: 'live', minutes: 1560, timestampMs: 30, value: 50, synthetic: true }],
    'actual-hour',
  );
  assert.equal(withGap.length, 2);
  assert.equal(withGap[1].synthetic, true);
});

test('the chart follows the newest stored night, not the live reading', () => {
  assert.equal(
    resolveTimetableNightKey({
      rowNightKeys: ['2026-09-19', '2026-09-21', '2026-09-20'],
      liveNightKey: '2026-09-21',
    }),
    '2026-09-21',
  );

  // A live snapshot arriving on a newer stream than the heartbeat rows must not
  // empty the chart -- one dot may not discard a night of readings.
  assert.equal(
    resolveTimetableNightKey({
      rowNightKeys: ['2026-09-20'],
      liveNightKey: '2026-09-21',
    }),
    '2026-09-20',
  );

  // With nothing stored, the live reading names the night so its dot still draws.
  assert.equal(
    resolveTimetableNightKey({ rowNightKeys: [], liveNightKey: '2026-09-21' }),
    '2026-09-21',
  );
  assert.equal(resolveTimetableNightKey({}), null);
});

test('unusable timestamps produce no point at all', () => {
  assert.equal(getTimetableClock(null), null);
  assert.equal(getTimetableClock(''), null);
  assert.equal(getTimetableClock('not a date'), null);
});
