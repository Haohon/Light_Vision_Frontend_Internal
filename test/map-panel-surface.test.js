import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { MAP_PANEL_SURFACE, MAP_PANEL_TAB_SURFACE } from '../src/components/map/mapPanelStyles.js';

/*
 * User, 1 Dec 2026: the map's left and right side panels were a different
 * colour in the dark and light themes -- slate-950 at 85 % let the basemap
 * through, near-black over the dark map and navy (#212434) over the light
 * one. Both themes now share one solid colour, a little lighter than that
 * navy.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const hexOf = (token) => token.match(/dark:bg-\[#([0-9a-f]{6})\]/)?.[1];
const lightness = (hex) => {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
};

test('the side panels are one solid colour, a shade lighter than the old light-theme navy', () => {
  const surface = hexOf(MAP_PANEL_SURFACE);
  assert.ok(surface, 'a solid hex colour, no transparency for the basemap to show through');
  const step = lightness(surface) - lightness('212434');
  assert.ok(step > 0 && step <= 12, `a little lighter, not a lot (${step})`);
  assert.equal(hexOf(MAP_PANEL_TAB_SURFACE), surface);
});

test('every map side panel and its loading placeholder use it', () => {
  const panel = readSource('src/components/map/MapSidePanel.jsx');
  assert.match(panel, /surfaceClassName = MAP_PANEL_SURFACE/);
  assert.match(panel, /tabSurfaceClassName = MAP_PANEL_TAB_SURFACE/);
  assert.doesNotMatch(panel, /dark:bg-slate-950\/85/);
  const skeleton = readSource('src/components/map/MapPanelPrimitives.jsx');
  assert.match(skeleton, /backdrop-blur-xl \$\{MAP_PANEL_SURFACE\}/);
});

test("the Statistic page's area list uses the same surface (user, 1 Dec 2026)", () => {
  const sidebar = readSource('src/features/statistics/components/ParliamentSidebar.jsx');
  assert.doesNotMatch(sidebar, /surfaceClassName=/);
  assert.doesNotMatch(sidebar, /slate-950\/85/);
});
