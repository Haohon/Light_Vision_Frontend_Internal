import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * User, 30 Nov 2026: with a parliament picked on the Incidents tab's left
 * panel, the right panel's figures -- the summary tiles, the Incident status
 * and Incident type counts -- are that parliament's only (and a picked
 * group's), as the map's markers are. The left panel still lists every
 * parliament so the operator can move between them.
 */

const hook = readFileSync(
  new URL('../src/features/map/hooks/useIncidentNightMap.js', import.meta.url),
  'utf8',
);
const block = (name) => {
  const start = hook.indexOf(`const ${name} = useMemo(`);
  assert.ok(start >= 0, name);
  return hook.slice(start, hook.indexOf('\n  }, [', start) + 120);
};

test('the summary tiles count only what the map shows', () => {
  const summary = block('summary');
  assert.match(summary, /summarizeIncidentNightRecords\(filteredRecords\)/);
  assert.match(summary, /selection\.parliament/);
});

test('the status and type counts follow the selected parliament and group', () => {
  for (const name of ['typeTotals', 'stateTotals', 'historyTotals']) {
    const counts = block(name);
    assert.match(counts, /parliament: selection\.parliament/, name);
    assert.match(counts, /groupId: selection\.groupId/, name);
    assert.match(counts, /selection\.groupId, selection\.parliament\]/, name);
  }
});

test('the left panel still lists every parliament', () => {
  assert.match(hook, /filterIncidentNightRecords\(nightRecords, filters\)/);
});

test('the right panel names the area its figures are for', () => {
  const panel = readFileSync(
    new URL('../src/components/map/IncidentNightSummaryPanel.jsx', import.meta.url),
    'utf8',
  );
  assert.match(panel, /\$\{scopeLabel \|\| 'all areas'\}/);
  assert.match(panel, /\{scopeLabel\} only/);
  const wiring = readFileSync(
    new URL('../src/features/map/components/MapSidePanels.jsx', import.meta.url),
    'utf8',
  );
  assert.match(wiring, /scopeLabel=\{/);
});

test('the Incidents tab opens on Lantern fault (user, 3 Dec 2026)', () => {
  const filters = hook.split('const EMPTY_FILTERS = Object.freeze(')[1].split(');')[0];
  assert.match(filters, /type: 'lantern_fault'/);
  assert.match(filters, /state: 'all'/);
  assert.match(filters, /history: 'all'/);
});

test('the Incidents tab picks its night under the mode bar, as Historical does (user, 3 Dec 2026)', () => {
  const modeBar = readFileSync(
    new URL('../src/features/map/components/MapModeBar.jsx', import.meta.url),
    'utf8',
  );
  assert.match(modeBar, /isIncidentMode && \(/);
  assert.match(modeBar, /historicalDate=\{incidentDate\}/);
  assert.match(modeBar, /from: '19:00', to: '07:00'/);
  const panel = readFileSync(
    new URL('../src/components/map/IncidentNightSummaryPanel.jsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(panel, /type="date"/);
});
