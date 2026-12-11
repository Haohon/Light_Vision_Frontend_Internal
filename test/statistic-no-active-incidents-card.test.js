import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * User, 2 Dec 2026: the Statistic page's "Active Incidents in Scope" card is
 * removed. Operating state takes the full row, donut beside its four rows.
 */

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const section = read('features/statistics/components/LiveLanternStateSection.jsx');
const page = read('components/StatisticsPage.jsx');

test('the Active Incidents card is gone, and nothing passes it incidents', () => {
  assert.doesNotMatch(section, /Live operational clusters and fault alerts requiring response/);
  assert.doesNotMatch(section, /incidents\.slice|\{incidents\.length\} ACTIVE/);
  assert.doesNotMatch(page, /<LiveLanternStateSection[^>]*incidents=/s);
});

test('Operating state is part of the Live network health card (user, 2 Dec 2026)', () => {
  // No separate Operating state card or donut: the health card's bar and
  // four tiles show the four states.
  assert.doesNotMatch(section, /<h4[^>]*>\s*Operating state\s*<\/h4>/);
  assert.doesNotMatch(section, /PieChart|innerRadius/);
  assert.match(section, /const operatingStates = OPERATING_SECTION\.rows\.map/);
  assert.match(section, /operatingStates\.map\(\(state\) => \(/);
  assert.match(section, /sm:grid-cols-4/);
});
