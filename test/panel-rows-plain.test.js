import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * User, 1 Dec 2026: the parliament list and the Operating state rows look like
 * the Site issues rows -- no box, outline or gap between rows; the box shows
 * only on hover (and stays on the selected row).
 */

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const styles = read('components/map/mapPanelStyles.js');
const primitives = read('components/map/MapPanelPrimitives.jsx');

test('a list row has no box at rest, only a hover background', () => {
  const resting = styles.match(/export const ROW_INTERACTIVE =\s*'([^']+)'/)[1];
  assert.doesNotMatch(resting, /(^|\s)(border|bg-)/);
  assert.match(resting, /hover:bg-/);
});

test('area / group rows, Operating state rows and issue rows share that style', () => {
  for (const name of ['FilterRow', 'FilterSubRow', 'PanelListRow']) {
    const body = primitives.split(`export const ${name} = memo(`)[1].split('export const')[0];
    assert.match(body, /isActive \? ROW_SELECTED : ROW_INTERACTIVE/, name);
    assert.doesNotMatch(body, /CARD_INTERACTIVE/, name);
  }
});

test('the lists keep the Site issues spacing', () => {
  assert.match(read('components/map/CoverageNavigator.jsx'), /'flex flex-col gap-1'/);
  assert.match(
    read('features/statistics/components/ParliamentSidebar.jsx'),
    /\$\{PANEL_BODY\} flex flex-col gap-1 p-2/,
  );
  assert.doesNotMatch(read('components/map/MapDataPanel.jsx'), /space-y-1\.5/);
});
