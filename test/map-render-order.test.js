import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/*
 * A const read before its own declaration inside a React component body is a
 * temporal-dead-zone bug: it passes eslint's default config and passes the
 * production build, then throws "Cannot access 'X' before initialization" on
 * the first render and takes the whole page down with it -- there is no error
 * boundary above the map, so the site goes blank.
 *
 * It shipped exactly once, when a memo near the top of MapView started reading
 * `selectedParliamentData`, which is declared ~600 lines below it. This test is
 * the gate: inside a component body, nothing may be used before it is defined.
 * Module-scope helpers referencing each other out of order are fine (they are
 * only called after the module has finished evaluating) and are not flagged.
 */

const FILES = [
  'src/components/MapView.jsx',
  'src/components/map/CoverageNavigator.jsx',
  'src/components/map/HistoricalCoverageNavigator.jsx',
  'src/components/map/IncidentNightNavigator.jsx',
  'src/components/map/IncidentNightSummaryPanel.jsx',
  'src/components/map/IncidentNightDetailsPanel.jsx',
  'src/components/map/MapDataPanel.jsx',
  'src/components/map/LanternDetailsDrawer.jsx',
  'src/components/map/lanternDrawer/DrawerFieldReportPanel.jsx',
  'src/components/map/lanternDrawer/DrawerTabBar.jsx',
  'src/components/map/lanternDrawer/ElectricalHistoryChart.jsx',
  'src/components/map/lanternDrawer/TimetableChart.jsx',
];

const RULE = JSON.stringify({
  'no-use-before-define': ['error', { functions: false, classes: false, variables: true }],
});

const lintUseBeforeDefine = (file) => {
  let raw;
  try {
    raw = execFileSync('npx', ['eslint', file, '--format', 'json', '--rule', RULE], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (error) {
    // eslint exits non-zero when it reports problems; the JSON is still on stdout.
    raw = error.stdout;
  }
  const report = JSON.parse(raw || '[]');
  return (report[0]?.messages || []).filter((m) => m.ruleId === 'no-use-before-define');
};

/** Line ranges of every component body (`function Name(` ... matching brace). */
const componentBodyRanges = (source) => {
  const lines = source.split('\n');
  const ranges = [];
  lines.forEach((line, index) => {
    // Component declarations sit at column 0 and start with a capital letter.
    const match = /^(?:export\s+default\s+)?function\s+([A-Z]\w*)\s*\(/.exec(line);
    if (!match) return;
    for (let end = index + 1; end < lines.length; end += 1) {
      if (lines[end] === '}') {
        ranges.push([index + 1, end + 1, match[1]]);
        return;
      }
    }
  });
  return ranges;
};

for (const file of FILES) {
  test(`${file}: nothing inside a component body is used before it is defined`, () => {
    const ranges = componentBodyRanges(readFileSync(file, 'utf8'));
    assert.ok(ranges.length > 0, `expected to find a component body in ${file}`);

    const offenders = lintUseBeforeDefine(file).filter(({ line }) =>
      ranges.some(([start, end]) => line >= start && line <= end),
    );

    assert.deepEqual(
      offenders.map((m) => `line ${m.line}: ${m.message}`),
      [],
      'a render-time temporal dead zone will blank the page - move the declaration above its first use',
    );
  });
}
