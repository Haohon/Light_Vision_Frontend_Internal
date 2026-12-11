import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * Statistic page, Live lantern state (user, 3 Dec 2026: "Figures from 10:51 ·
 * updating" -- speed it up). Each area is counted once per payload, not again
 * every time another area arrives, and all eleven are fetched together.
 */

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('an area is counted once per payload, not on every other arrival', () => {
  const hook = read('../src/features/statistics/hooks/useLiveAreaSections.js');
  assert.match(hook, /const rowsByArea = useRef\(new Map\(\)\);/);
  assert.match(hook, /known\.data === result\.data && known\.name === name\) return known\.row;/);
  // Counting happens only on a miss.
  const counted = hook.slice(hook.indexOf('const counted = useMemo'));
  assert.ok(
    counted.indexOf('return known.row;') <
      counted.indexOf('liveAreaSectionRow(name, result.data, at)'),
  );
});

test('the Statistic page asks for every area at once', () => {
  const section = read('../src/features/statistics/components/LiveLanternStateSection.jsx');
  assert.match(section, /concurrency: Math\.max\(3, areaNames\.length\)/);
});
