import assert from 'node:assert/strict';
import test from 'node:test';

import { issueCellParliamentKey } from '../src/features/map/issueCellParliament.js';
import { getHexBin } from '../src/features/map/mapGeoJson.js';
import { metersToLngLat } from '../src/features/map/geometry/coordinates.js';

// A column near the New Pantai Expwy: Seputeh lanterns standing on the Lembah
// Pantai side of the boundary.
const CENTRE = [101.6745, 3.1042];
const cell = getHexBin(CENTRE[0], CENTRE[1], 45);
const near = (dx, dy) => metersToLngLat(cell.center, dx, dy);
const options = (lanterns) => ({
  centerLng: cell.center[0],
  centerLat: cell.center[1],
  lanterns,
  positionOf: (lantern) => lantern.position,
  parliamentKeyOf: (lantern) => lantern.area,
  isIssue: (lantern) => lantern.fault === true,
});

test('the column opens the area its lanterns are filed under, wherever they stand', () => {
  const lanterns = [
    { position: near(0, 0), area: 'SEPUTEH', fault: true },
    { position: near(10, -5), area: 'SEPUTEH', fault: true },
    // Lit neighbours of another area in the same cell do not outvote the faults.
    { position: near(-8, 6), area: 'LEMBAH PANTAI', fault: false },
    { position: near(5, 9), area: 'LEMBAH PANTAI', fault: false },
    { position: near(-3, -9), area: 'LEMBAH PANTAI', fault: false },
  ];
  assert.equal(issueCellParliamentKey(options(lanterns)), 'SEPUTEH');
});

test('lanterns outside the clicked cell do not count', () => {
  const lanterns = [
    { position: near(0, 0), area: 'SEPUTEH', fault: true },
    { position: near(400, 0), area: 'LEMBAH PANTAI', fault: true },
    { position: near(420, 0), area: 'LEMBAH PANTAI', fault: true },
  ];
  assert.equal(issueCellParliamentKey(options(lanterns)), 'SEPUTEH');
});

test('with no fault in the cell, every lantern standing in it decides; with none, the boundary does', () => {
  assert.equal(
    issueCellParliamentKey(
      options([
        { position: near(0, 0), area: 'LEMBAH PANTAI', fault: false },
        { position: near(5, 5), area: 'LEMBAH PANTAI', fault: false },
        { position: near(-5, 5), area: 'SEPUTEH', fault: false },
      ]),
    ),
    'LEMBAH PANTAI',
  );
  assert.equal(issueCellParliamentKey(options([])), null);
  assert.equal(
    issueCellParliamentKey(options([{ position: null, area: 'SEPUTEH', fault: true }])),
    null,
  );
  assert.equal(
    issueCellParliamentKey(options([{ position: near(0, 0), area: '', fault: true }])),
    null,
  );
});
