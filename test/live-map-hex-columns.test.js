import test from 'node:test';
import assert from 'node:assert/strict';

import { LIVE_HEX_COLUMN_STATES } from '../src/features/map/mapConstants.js';
import { buildIssueAreaGeoJson } from '../src/features/map/mapGeoJson.js';

const point = (id, state, coordinates) => ({
  id,
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { state },
});

test('live 3D hex columns are restricted to critical faults', () => {
  assert.deepEqual(LIVE_HEX_COLUMN_STATES, ['CRITICAL']);

  const result = buildIssueAreaGeoJson({
    type: 'FeatureCollection',
    features: [
      point('critical', 'CRITICAL', [101.6869, 3.1390]),
      point('lantern', 'LANTERN_FAULT', [101.6880, 3.1400]),
      point('supply', 'SUPPLY_FAULT', [101.6890, 3.1410]),
    ],
  }, 45, LIVE_HEX_COLUMN_STATES);

  assert.equal(result.features.length, 1);
  assert.equal(result.features[0].properties.dominantState, 'CRITICAL');
  assert.equal(result.features[0].properties.count, 1);
});
