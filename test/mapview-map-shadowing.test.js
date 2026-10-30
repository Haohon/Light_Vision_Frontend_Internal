import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

/*
 * MapView's default import `Map` is react-map-gl's map component, so a bare
 * `new Map()` in it is "X is not a constructor" at render time -- the whole
 * dashboard falls to its error screen. It passes lint and the build. Use
 * `new globalThis.Map()` there.
 */
test('MapView never constructs the shadowed Map', () => {
  const source = readFileSync(new URL('../src/components/MapView.jsx', import.meta.url), 'utf8');
  const offenders = source
    .split('\n')
    .map((line, index) => [index + 1, line])
    .filter(([, line]) => /\bnew Map\s*\(/.test(line) && !/^\s*(\/\/|\*)/.test(line));
  assert.deepEqual(
    offenders.map(([n, line]) => `line ${n}: ${line.trim()}`),
    [],
  );
});
