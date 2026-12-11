import assert from 'node:assert/strict';
import test from 'node:test';
import { readSplitSource } from './helpers/splitSource.js';

/*
 * There is no "Unclassified Telemetry" night outcome. Of 880 nights in it
 * (27 Oct), 879 were healthy lamps -- a lit DIM reading, or a lit E1 power-up,
 * which no rule names normal. The night replay files such a night as normal
 * (s5-api nightOperationV2ReplayService), and the stored nights match.
 */
const statistics = readSplitSource('src/components/StatisticsPage.jsx');

test('Statistics offers no Unclassified Telemetry outcome', () => {
  assert.doesNotMatch(statistics, /name: 'Unclassified Telemetry'/);
  assert.doesNotMatch(statistics, /<option value="UNCLASSIFIED">/);
  assert.doesNotMatch(statistics, /outcome: 'UNCLASSIFIED'/);
});

test('a stored warning night with no warning rule reads as normal', () => {
  assert.match(
    statistics,
    /if \(persistedOutcome === 'WARNING'\) return \{ outcome: 'NORMAL', rule \};/,
  );
  // A night stored as normal with no rule (every reading matched none) is
  // Normal too, not the "reported but unclassifiable" catch-all.
  assert.match(
    statistics,
    /if \(persistedOutcome === 'NORMAL'\) return \{ outcome: 'NORMAL', rule \};/,
  );
  // An older API answer that still counts them apart adds them to Normal.
  assert.match(
    statistics,
    /normal: number\(nightSummary\.normal\) \+ number\(nightSummary\.unclassified\)/,
  );
});
