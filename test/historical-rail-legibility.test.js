import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  HISTORICAL_RAIL_MINUTES,
  HISTORICAL_TICK_MAJOR_MINUTES,
} from '../src/features/map/historicalNight.js';
import { getMapViewportPadding } from '../src/features/map/mapCameraFraming.js';

/*
 * The rail was unreadable: hour stamps at 8px, every one of 25 hours labelled,
 * and the day-change badge positioned INSIDE the track where it sat on top of
 * both the ticks and the nearest stamp.
 *
 * These are floors, not exact values -- restyling is fine, shrinking back
 * under the legibility floor is not.
 */

const source = readFileSync('src/components/map/HistoricalTimelineRail.jsx', 'utf8');

/** Every `text-[Npx]` in the component. */
const fontSizes = () => [...source.matchAll(/text-\[(\d+)px\]/g)].map((m) => Number(m[1]));

test('no text in the rail is smaller than 11px', () => {
  const sizes = fontSizes();
  assert.ok(sizes.length > 0, 'the rail should set explicit text sizes');
  const tooSmall = sizes.filter((size) => size < 11);
  assert.deepEqual(tooSmall, [], `found text below the 11px floor: ${tooSmall.join(', ')}`);
});

test('the hour stamps are labelled sparsely enough not to collide', () => {
  const match = source.match(/const LABEL_EVERY_MINUTES = (\d+) \* HISTORICAL_TICK_MAJOR_MINUTES;/);
  assert.ok(match, 'LABEL_EVERY_MINUTES should be declared');

  const everyMinutes = Number(match[1]) * HISTORICAL_TICK_MAJOR_MINUTES;
  const labelCount = HISTORICAL_RAIL_MINUTES / everyMinutes + 1;

  // 25 labels on a rail often under 1000px is ~40px each for a 5-character
  // stamp. Cap the count so there is room for one at a readable size.
  assert.ok(labelCount <= 13, `${labelCount} hour labels is too many for the rail width`);
  assert.ok(labelCount >= 7, `${labelCount} hour labels is too few to place a time`);
});

test('the day-change label is not drawn inside the track', () => {
  const trackStart = source.indexOf('role="slider"');
  const trackEnd = source.indexOf('{/* Hour stamps', trackStart);
  assert.ok(trackStart > -1 && trackEnd > trackStart, 'the track element should be findable');

  const track = source.slice(trackStart, trackEnd);
  assert.ok(
    !track.includes('nextDayLabel'),
    'the day-change label overlapped the ticks when it lived on the track',
  );
  // The midnight rule itself stays: it marks the boundary without text.
  assert.ok(track.includes('MIDNIGHT_OFFSET'), 'the midnight marker line should remain');
});

test('edge hour stamps anchor to the edge so they are not clipped', () => {
  assert.ok(source.includes('const labelAnchor'), 'labelAnchor should exist');
  const start = source.indexOf('const labelAnchor');
  // The body contains inline object literals, so stop at the function's own
  // closing line rather than the first '};'.
  const body = source.slice(start, source.indexOf('\n};', start));

  assert.ok(body.includes("left: '0%'"), 'the first stamp should anchor left');
  assert.ok(body.includes("right: '0%'"), 'the last stamp should anchor right');
  assert.ok(body.includes('-translate-x-1/2'), 'interior stamps should stay centred');
});

test('the camera reserves room for the taller rail', () => {
  const withRail = getMapViewportPadding({ hasTimelineRail: true });
  const withoutRail = getMapViewportPadding({ hasTimelineRail: false });

  assert.ok(
    withRail.bottom >= 230,
    `bottom inset ${withRail.bottom} is too small for the redesigned rail`,
  );
  assert.ok(withRail.bottom > withoutRail.bottom, 'the rail must add bottom clearance');
});
