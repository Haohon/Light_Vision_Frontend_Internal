/*
|--------------------------------------------------------------------------
| Parliament Summary Authority
|--------------------------------------------------------------------------
| Two independent requests carry per-parliament status counts:
|
|   1. the city-wide bootstrap overview  - every parliament, always loaded
|   2. the parliament-scoped detail call - one parliament, loaded on drill-in
|
| They are separate server evaluations on separate refresh cycles (verified in
| production: the same parliament answered from snapshots 66s apart), so a
| lantern that changes state between them is counted differently by each. When
| the drill-in summary was allowed to redefine a parliament's counts, an area
| reading `1 ON` on the full map became `0 ON` the moment it was selected, and
| `1 ON` again on the way back out - the count appeared to depend on where the
| operator was standing rather than on the lanterns.
|
| The city breakdown is therefore the single authority: it covers every
| parliament, it is refreshed on one cadence, and both the area row and the
| drilled-in header read the same row from it. The scoped summary only fills in
| a parliament the city snapshot has not reported yet (a cold start, or a
| bootstrap request that failed), so drilling in can add information but never
| contradict it.
|--------------------------------------------------------------------------
*/

const asRows = (value) => (Array.isArray(value) ? value : []);

const rowKey = (row, normalizeKey) => {
  const raw = row?.parlimen || row?.parliament || '';
  const key = normalizeKey ? normalizeKey(raw) : String(raw).trim().toUpperCase();
  return key || null;
};

/**
 * Build the per-parliament count lookup used by both the area rows and the
 * selected-area header.
 *
 * @param {object} options
 * @param {Array}  options.cityRows        `summary.parliament_breakdown` from the city overview.
 * @param {Array}  options.scopedRows      `summary.parliament_breakdown` from a scoped detail overview.
 * @param {Function} options.normalizeKey  Parliament-name canonicaliser.
 * @returns {Map<string, object>} one row per parliament.
 */
export const buildParliamentSummaryIndex = ({
  cityRows,
  scopedRows,
  normalizeKey,
} = {}) => {
  const byKey = new Map();

  // The city snapshot wins outright: it is the one source that covers every
  // area, so every area is measured against the same evaluation.
  asRows(cityRows).forEach((row) => {
    const key = rowKey(row, normalizeKey);
    if (key) byKey.set(key, row);
  });

  // Fill-only. A scoped row must never replace a city row, or selecting an
  // area would change that area's numbers.
  asRows(scopedRows).forEach((row) => {
    const key = rowKey(row, normalizeKey);
    if (key && !byKey.has(key)) byKey.set(key, row);
  });

  return byKey;
};

export default buildParliamentSummaryIndex;
