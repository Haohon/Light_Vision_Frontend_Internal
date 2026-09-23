import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
| Opening a parliament in daylight showed its fault sprites floating on bare
| ground -- ~270 red icons and not one of the ~4,100 OFF lanterns around them.
| Nothing was missing from the data and no layer was failing: all 4,411 points
| were built into the collection and drawn. They were simply painted out.
|
| Three dampers, each reasonable on its own, had come to multiply over the same
| population:
|
|   stale x0.42   set when a stale lantern was a rare exception worth
|                 discounting. Since state and freshness were split
|                 (2026-09-10) a silent lantern keeps its state and is merely
|                 marked stale -- and this fleet is 100% stale (SEGAMBUT
|                 4411/4411; the city 39,815/40,489).
|   OFF   x0.80   set when OFF was "the largest population, held back a
|                 little". After the 09:00 morning reset it is ~94% of the map.
|   zoom          the overview stops, 0.8-2.1px, against fault sprites that are
|                 solid icons roughly ten times that size and carry no
|                 icon-opacity at all.
|
| 0.88 x 0.42 = 0.365 opacity in a 1.8px dot. This file pins the composed
| result, because every individual constant looked defensible while the map
| they add up to was unreadable.
*/

const source = readFileSync('src/features/map/components/LanternLayers.jsx', 'utf8');

const readArrayConstant = (name) => {
  const start = source.indexOf(`const ${name} = [`);
  assert.ok(start > -1, `${name} should be declared`);
  const open = source.indexOf('[', start);
  let depth = 0;
  let end = open;
  for (; end < source.length; end += 1) {
    if (source[end] === '[') depth += 1;
    else if (source[end] === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return new Function(`return ${source.slice(open, end + 1)};`)();
};

const readNumberConstant = (name) => {
  const match = source.match(new RegExp(`const ${name} = ([0-9.]+);`));
  assert.ok(match, `${name} should be declared`);
  return Number(match[1]);
};

/** Evaluate a Mapbox ["interpolate", type, ["zoom"], ...stops] at one zoom. */
const atZoom = (expression, zoom) => {
  const [, interpolation, , ...stops] = expression;
  const pairs = [];
  for (let i = 0; i < stops.length; i += 2) pairs.push([stops[i], stops[i + 1]]);
  if (zoom <= pairs[0][0]) return pairs[0][1];
  if (zoom >= pairs[pairs.length - 1][0]) return pairs[pairs.length - 1][1];
  for (let i = 0; i < pairs.length - 1; i += 1) {
    const [z0, v0] = pairs[i];
    const [z1, v1] = pairs[i + 1];
    if (zoom < z0 || zoom > z1) continue;
    let t = (zoom - z0) / (z1 - z0);
    if (interpolation[0] === 'exponential') {
      const base = interpolation[1];
      t = (base ** (zoom - z0) - 1) / (base ** (z1 - z0) - 1);
    }
    return v0 + (v1 - v0) * t;
  }
  throw new Error(`no stop bracket for zoom ${zoom}`);
};

// The zoom a whole parliament is framed at after the camera settles.
const PARLIAMENT_OVERVIEW_ZOOM = 11.5;

test('an OFF lantern that has gone quiet is still legible at parliament zoom', () => {
  const coreOpacity = atZoom(readArrayConstant('CORE_OPACITY'), PARLIAMENT_OVERVIEW_ZOOM);
  const coreRadius = atZoom(readArrayConstant('CORE_RADIUS'), PARLIAMENT_OVERVIEW_ZOOM);

  // The core carries no stale fade, so this is what is actually painted.
  assert.ok(
    coreOpacity >= 0.6,
    `an OFF+stale core paints at ${coreOpacity.toFixed(3)}; below 0.6 the network reads as empty ground`,
  );
  assert.ok(
    coreRadius >= 2.2,
    `an OFF+stale core is ${coreRadius.toFixed(2)}px; below 2.2 it disappears beside a fault sprite`,
  );

  // The regression, stated as the arithmetic that produced it: had the core
  // kept the fade, this is the number the operator was looking at.
  const staleFactor = readNumberConstant('STALE_OPACITY_FACTOR');
  assert.ok(
    coreOpacity * staleFactor < coreOpacity,
    'sanity: the fade would reduce it',
  );
  assert.ok(
    coreOpacity * staleFactor >= 0.5,
    `even if the core were re-faded it would paint at ${(coreOpacity * staleFactor).toFixed(3)}`
    + ' -- the 0.42 factor that produced 0.365 must not come back',
  );
});

test('the shadow still fades when a lantern goes quiet, and still reads', () => {
  const shadowOpacity = atZoom(readArrayConstant('SHADOW_OPACITY'), PARLIAMENT_OVERVIEW_ZOOM);
  const staleFactor = readNumberConstant('STALE_OPACITY_FACTOR');
  const offFactor = readNumberConstant('OFF_SHADOW_OPACITY_FACTOR');

  // Staleness is still expressed -- it is the shadow's job, not the core's.
  assert.ok(staleFactor < 1, 'the stale fade must still be a fade');

  const painted = shadowOpacity * offFactor * staleFactor;
  assert.ok(
    painted >= 0.13,
    `an OFF+stale shadow paints at ${painted.toFixed(3)}; it was 0.094 when the map read as empty`,
  );
});

test('faults stay louder than the network they sit in', () => {
  // The fault sprite carries no icon-opacity, so it paints at 1.0. Lifting the
  // OFF population must not be taken so far that the thing an operator is
  // looking for stops standing out.
  assert.doesNotMatch(
    source.slice(
      source.indexOf('id="lantern-fault-overview-icon"'),
      source.indexOf('id="lantern-fault-overview-icon"') + 900,
    ),
    /'icon-opacity'/,
    'the fault sprite is the one marker that never fades',
  );
  const coreOpacity = atZoom(readArrayConstant('CORE_OPACITY'), PARLIAMENT_OVERVIEW_ZOOM);
  assert.ok(coreOpacity < 1, 'the network sits below the faults, not level with them');
});
