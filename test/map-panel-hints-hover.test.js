import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HINTS_AS_HOVER, hintTitle } from '../src/components/map/panelHintsContext.js';

// The live map's right panel draws no sub line under a row for any role (such
// as "Switched off · 693 not yet confirmed by a heartbeat" under a Status &
// Issues row); the hint moves into the row's hover tooltip.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('panel hints: in hover mode the hint leads the row tooltip', () => {
  assert.equal(
    hintTitle(
      HINTS_AS_HOVER,
      'Show only OFF on the map',
      'Switched off · 693 not yet confirmed by a heartbeat',
    ),
    'Switched off · 693 not yet confirmed by a heartbeat\nShow only OFF on the map',
  );
  assert.equal(hintTitle(HINTS_AS_HOVER, undefined, 'Switched on'), 'Switched on');
  assert.equal(hintTitle(HINTS_AS_HOVER, 'Show only ON on the map', ''), 'Show only ON on the map');
  // Lines (other panels) and DBKL (no hints) keep the plain tooltip.
  assert.equal(
    hintTitle(true, 'Show only ON on the map', 'Switched on'),
    'Show only ON on the map',
  );
  assert.equal(
    hintTitle(false, 'Show only ON on the map', 'Switched on'),
    'Show only ON on the map',
  );
});

test('panel hints: the right panel draws no hint line for any role', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  assert.match(panel, /const hintMode = arePanelHintsVisible\(\) \? HINTS_AS_HOVER : false;/);
  assert.match(panel, /<PanelHintsContext\.Provider value=\{hintMode\}>/);
  assert.doesNotMatch(panel, /showHints/);
  assert.doesNotMatch(panel, /\{tile\.hint\}/, 'the control tiles draw no hint line');
  assert.match(panel, /title=\{hintTitle\(hintMode, filterProps\.title, tile\.hint\)\}/);

  const rows = read('src/components/map/MapPanelPrimitives.jsx');
  // A hint line is drawn only when a provider asks for lines (true).
  assert.match(rows, /useContext\(PanelHintsContext\) === true \? rowHint : null/);
  assert.match(rows, /const hint = hintMode === true \? rowHint : null;/);
  assert.doesNotMatch(rows, /useContext\(PanelHintsContext\) \? rowHint/);
  // Every row type carries the hint in its tooltip instead.
  assert.equal((rows.match(/title=\{hintTitle\(hintMode, title, hint\)\}/g) || []).length, 2);
  assert.equal((rows.match(/title=\{rowTitle\}/g) || []).length, 2);
});

test('panel hints: DBKL still gets no hints, in a line or a tooltip', () => {
  const app = read('src/App.jsx');
  assert.match(app, /setPanelHintsVisible\(accountUser\?\.role !== 'dbkl'\)/);
});
