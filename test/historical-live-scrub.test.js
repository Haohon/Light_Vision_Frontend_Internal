import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  SCRUB_CACHED_GAP_MS,
  SCRUB_FETCH_GAP_MS,
  SCRUB_SETTLE_MS,
  createHistoricalScrubber,
} from '../src/features/map/historicalScrub.js';

/*
 * The Historical map used to change only when the rail's cursor was released
 * (user, 4 Dec 2026: "even no release, also can see the changing of the
 * map"). It now follows the drag: cached hours at once, uncached ones paced so
 * a sweep does not queue a request for every hour it crosses.
 */

const fakeClock = () => {
  let time = 0;
  let nextId = 0;
  const timers = new Map();
  return {
    now: () => time,
    setTimer: (callback, ms) => {
      nextId += 1;
      timers.set(nextId, { callback, at: time + ms });
      return nextId;
    },
    clearTimer: (id) => timers.delete(id),
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        time = due[1].at;
        timers.delete(due[0]);
        due[1].callback();
      }
      time = end;
    },
  };
};

const scrubberWith = (cachedHours) => {
  const clock = fakeClock();
  const shown = [];
  const scrubber = createHistoricalScrubber({
    commit: (hour, minute) => shown.push(`${hour}:${String(minute).padStart(2, '0')}`),
    isCached: (hour) => cachedHours.has(hour),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { clock, shown, scrubber };
};

test('a cached hour is shown the moment the pointer reaches it', () => {
  const { shown, scrubber } = scrubberWith(new Set([19, 20, 21]));
  scrubber.scrub(19, 0);
  assert.deepEqual(shown, ['19:00']);
});

test('cached hours keep following the pointer, no faster than the cached gap', () => {
  const { clock, shown, scrubber } = scrubberWith(new Set([19, 20, 21, 22]));
  scrubber.scrub(19, 0);
  clock.advance(20);
  scrubber.scrub(20, 0); // inside the gap: waits
  clock.advance(20);
  scrubber.scrub(21, 0); // replaces 20, still inside the gap
  assert.deepEqual(shown, ['19:00']);
  clock.advance(SCRUB_CACHED_GAP_MS);
  assert.deepEqual(shown, ['19:00', '21:00'], 'the latest position lands, without release');
  clock.advance(SCRUB_CACHED_GAP_MS);
  scrubber.scrub(22, 0);
  assert.deepEqual(shown, ['19:00', '21:00', '22:00']);
});

test('a fast sweep across uncached hours asks for only a few of them', () => {
  const { clock, shown, scrubber } = scrubberWith(new Set());
  // 24 hours crossed in 720 ms, one every 30 ms, pointer never released.
  for (let step = 0; step < 24; step += 1) {
    scrubber.scrub((18 + step) % 24, 0);
    clock.advance(30);
  }
  const duringSweep = shown.length;
  assert.ok(
    duringSweep <= Math.ceil(720 / SCRUB_FETCH_GAP_MS) + 1,
    `expected a handful of requests during the sweep, got ${duringSweep}`,
  );
  // The pointer stops on 17:00 and rests: that hour is shown without release.
  clock.advance(SCRUB_SETTLE_MS);
  assert.equal(shown.at(-1), '17:00');
});

test('resting on an uncached hour shows it before the request gap is over', () => {
  const { clock, shown, scrubber } = scrubberWith(new Set());
  scrubber.scrub(19, 0); // first move of a drag: straight away
  clock.advance(10);
  scrubber.scrub(20, 0);
  clock.advance(SCRUB_SETTLE_MS);
  assert.ok(SCRUB_SETTLE_MS + 10 < SCRUB_FETCH_GAP_MS);
  assert.deepEqual(shown, ['19:00', '20:00']);
});

test('a real commit cancels the position still waiting', () => {
  const { clock, shown, scrubber } = scrubberWith(new Set());
  scrubber.scrub(19, 0);
  clock.advance(10);
  scrubber.scrub(20, 0);
  scrubber.cancel(); // release committed its own position instead
  clock.advance(1_000);
  assert.deepEqual(shown, ['19:00']);
});

test('15-minute windows keep their minute', () => {
  const { shown, scrubber } = scrubberWith(new Set([2]));
  scrubber.scrub(2, 45);
  assert.deepEqual(shown, ['2:45']);
});

test('the rail scrubs while the pointer moves and still commits on release', () => {
  const rail = readFileSync('src/components/map/HistoricalTimelineRail.jsx', 'utf8');
  const move = rail.slice(rail.indexOf('const handlePointerMove'), rail.indexOf('const endDrag'));
  assert.match(move, /scrubTo\(offset\)/, 'pointer move must reach onScrub');
  const end = rail.slice(rail.indexOf('const endDrag'), rail.indexOf('const handleKeyDown'));
  assert.match(end, /commitOffset\(offset\)/, 'release must still commit');
  assert.doesNotMatch(rail, /A drag never fetches/);
});

test('the scrub reaches the map through the historical hook', () => {
  const controls = readFileSync('src/features/map/components/HistoricalTimeControls.jsx', 'utf8');
  assert.match(controls, /onScrub=\{scrubHistoricalPosition\}/);
  const mapView = readFileSync('src/components/MapView.jsx', 'utf8');
  assert.match(mapView, /scrubHistoricalPosition=\{scrubHistoricalPosition\}/);
  const hook = readFileSync('src/features/map/hooks/useHistoricalMode.js', 'utf8');
  assert.match(hook, /scrubHistoricalPosition: scrubber\.scrub/);
  const commit = hook.slice(hook.indexOf('const commitHistoricalPosition'));
  assert.match(commit.slice(0, 400), /scrubber\.cancel\(\)/, 'a commit replaces a pending scrub');
  // The cache check must use the issue map's own query key.
  const cached = hook.slice(hook.indexOf('const isHistoricalPositionCached'));
  assert.match(cached.slice(0, 900), /'historical-issue-map',\s*HISTORICAL_ISSUE_CACHE_VERSION/);
});
