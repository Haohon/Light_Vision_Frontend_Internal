import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { MAP_PANEL_WIDTH, mapPanelInsetClass } from '../src/components/map/mapPanelLayout.js';
import { getMapViewportPadding } from '../src/features/map/mapCameraFraming.js';

/*
 * User, 1 Dec 2026: the map module's left and right side panels a little
 * narrower -- 288 px from 320 -- in Live, Historical and Incidents alike, with
 * everything that clears them following.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the side panels are 288 px wide', () => {
  assert.equal(MAP_PANEL_WIDTH, 288);
});

test('the mode bar and bottom drawers clear the narrower panels', () => {
  const both = mapPanelInsetClass(true, true);
  assert.match(both, /lg:left-\[316px\] xl:left-\[328px\]/);
  assert.match(both, /lg:right-\[316px\] xl:right-\[328px\]/);
  assert.doesNotMatch(both, /348px|360px/);
  assert.match(
    readSource('src/features/map/components/HistoricalTimeControls.jsx'),
    /lg:right-\[316px\] xl:right-\[328px\]/,
  );
});

test('the camera frames against the narrower panels', () => {
  const padding = getMapViewportPadding({ leftPanelOpen: true, rightPanelOpen: true });
  assert.equal(padding.left, 328);
  assert.equal(padding.right, 328);
});

test('the loading placeholder and the Statistic page use the same width', () => {
  assert.match(
    readSource('src/components/map/MapPanelPrimitives.jsx'),
    /style=\{\{ width: MAP_PANEL_WIDTH, bottom: bottomInset \}\}/,
  );
  assert.doesNotMatch(readSource('src/components/map/MapPanelPrimitives.jsx'), /w-\[320px\]/);
  // The Statistic page's area list follows the map (user, 1 Dec 2026).
  assert.match(
    readSource('src/features/statistics/components/ParliamentSidebar.jsx'),
    /const PANEL_WIDTH = MAP_PANEL_WIDTH;/,
  );
});
