import test from 'node:test';
import assert from 'node:assert/strict';

import { controlLift } from '../src/features/map/hooks/useMapControlClearance.js';

// A 2000 x 929 map with both 320 px panels open: the zoom buttons and logo
// start at the left panel's edge, the credit ends at the right panel's edge.
const MAP = {
  mapHeight: 929,
  leftControls: { start: 320, end: 420 },
  rightControls: { start: 1400, end: 1680 },
};

test('no open bar leaves the controls at the bottom', () => {
  assert.deepEqual(controlLift({ ...MAP, bars: [] }), { left: 0, right: 0 });
});

test('a bar spanning both controls lifts both sides to its top edge', () => {
  // The Historical rail: 142 px tall, 12 px off the bottom, 360-1640.
  const rail = { left: 360, top: 929 - 12 - 142, width: 1280 };
  assert.deepEqual(controlLift({ ...MAP, bars: [rail] }), { left: 154, right: 154 });
});

test('a centred drawer that clears the logo lifts only the credit side', () => {
  // A wide screen: the drawer stops at 1480 px wide, centred, from 533.
  const drawer = { left: 533, top: 929 - 12 - 320, width: 1480 };
  const wide = {
    mapHeight: 929,
    leftControls: { start: 320, end: 420 },
    rightControls: { start: 1947, end: 2227 },
  };
  assert.deepEqual(controlLift({ ...wide, bars: [drawer] }), { left: 0, right: 332 });
});

test('the tallest overlapping bar wins', () => {
  const rail = { left: 360, top: 775, width: 1280 };
  const drawer = { left: 360, top: 597, width: 1280 };
  assert.deepEqual(controlLift({ ...MAP, bars: [rail, drawer] }), { left: 332, right: 332 });
});

test('a bar that only touches the controls edge does not lift them', () => {
  const bar = { left: 420, top: 700, width: 980 };
  assert.deepEqual(controlLift({ ...MAP, bars: [bar] }), { left: 0, right: 0 });
});
