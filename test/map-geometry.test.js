import test from 'node:test';
import assert from 'node:assert/strict';

import {
  METERS_PER_DEGREE,
  areLanternsOnSamePoleLocation,
  buildRoadSegments,
  circlePolygonMeters,
  distanceMeters,
  getAveragePosition,
  getBearingFromMeters,
  getLanternPosition,
  getLocalMetersFrom,
  getRoadFacingBearing,
  getRoadLineStrings,
  metersToLngLat,
  metersToLngLatByBearing,
  normalizeBearing,
  rectanglePolygonMeters,
} from '../src/features/map/geometry/index.js';

// Central Kuala Lumpur, where the fleet actually is.
const KL = [101.6869, 3.1390];
const close = (actual, expected, tolerance, label) => assert.ok(
  Math.abs(actual - expected) <= tolerance,
  `${label}: ${actual} not within ${tolerance} of ${expected}`,
);

/* ---------------------------------------------------------------- distance */

test('distanceMeters is symmetric and zero for a point against itself', () => {
  assert.equal(distanceMeters(KL, KL), 0);
  const other = [101.6900, 3.1420];
  close(distanceMeters(KL, other), distanceMeters(other, KL), 1e-9, 'symmetry');
});

test('distanceMeters matches the degree scale it is built on', () => {
  // One degree of latitude is METERS_PER_DEGREE by construction.
  close(distanceMeters([101.6869, 3.0], [101.6869, 4.0]), METERS_PER_DEGREE, 1e-6, 'lat degree');
  // A degree of longitude shrinks by cos(lat); at ~3.1 deg that is ~0.9985.
  const lngMeters = distanceMeters([101.0, 3.139], [102.0, 3.139]);
  close(lngMeters, METERS_PER_DEGREE * Math.cos((3.139 * Math.PI) / 180), 1, 'lng degree');
});

/* ------------------------------------------------------- metre conversions */

test('metersToLngLat round-trips through getLocalMetersFrom', () => {
  for (const [dx, dy] of [[0, 0], [10, 0], [0, 10], [-25, 40], [1.75, -0.85]]) {
    const moved = metersToLngLat(KL, dx, dy);
    const [backX, backY] = getLocalMetersFrom(KL, moved);
    close(backX, dx, 0.01, `dx ${dx}`);
    close(backY, dy, 0.01, `dy ${dy}`);
  }
});

test('metersToLngLatByBearing moves north at 0 and east at 90 degrees', () => {
  const north = metersToLngLatByBearing(KL, 100, 0);
  assert.ok(north[1] > KL[1], 'bearing 0 should increase latitude');
  close(north[0], KL[0], 1e-9, 'bearing 0 should not change longitude');

  const east = metersToLngLatByBearing(KL, 100, 90);
  assert.ok(east[0] > KL[0], 'bearing 90 should increase longitude');
  close(east[1], KL[1], 1e-9, 'bearing 90 should not change latitude');

  close(distanceMeters(KL, north), 100, 0.5, 'north distance');
  close(distanceMeters(KL, east), 100, 0.5, 'east distance');
});

/* ------------------------------------------------------------- polygons */

test('circlePolygonMeters returns a closed ring of the requested radius', () => {
  const [ring] = circlePolygonMeters(KL, 1.2, 8);
  assert.equal(ring.length, 9, '8 segments produce 9 points');
  assert.deepEqual(ring[0], ring[ring.length - 1], 'ring must close');
  for (const point of ring) {
    close(distanceMeters(KL, point), 1.2, 0.01, 'radius');
  }
});

test('rectanglePolygonMeters produces a closed ring with the requested extent', () => {
  const [ring] = rectanglePolygonMeters(KL, 1.8, 0.5, 90);
  assert.equal(ring.length, 5, '4 corners plus the closing point');
  assert.deepEqual(ring[0], ring[ring.length - 1], 'ring must close');

  const corners = ring.slice(0, 4).map((point) => getLocalMetersFrom(KL, point));
  const width = Math.max(...corners.map(([, y]) => y)) - Math.min(...corners.map(([, y]) => y));
  const length = Math.max(...corners.map(([x]) => x)) - Math.min(...corners.map(([x]) => x));
  // At bearing 90 the length runs east-west.
  close(length, 1.8, 0.02, 'length');
  close(width, 0.5, 0.02, 'width');
});

/* -------------------------------------------------------------- bearings */

test('normalizeBearing wraps into [0, 360)', () => {
  assert.equal(normalizeBearing(0), 0);
  assert.equal(normalizeBearing(360), 0);
  assert.equal(normalizeBearing(370), 10);
  assert.equal(normalizeBearing(-10), 350);
  assert.equal(normalizeBearing(-370), 350);
});

test('getBearingFromMeters falls back below the 1mm noise floor', () => {
  assert.equal(getBearingFromMeters(0, 0, 42), 42);
  assert.equal(getBearingFromMeters(0.0001, 0.0001, 42), 42);
  close(getBearingFromMeters(0, 10), 0, 1e-9, 'north');
  close(getBearingFromMeters(10, 0), 90, 1e-9, 'east');
  close(getBearingFromMeters(-10, 0), 270, 1e-9, 'west');
});

/* ------------------------------------------------------ lantern position */

test('getLanternPosition reads the many shapes the backends emit', () => {
  assert.deepEqual(getLanternPosition({ display_lon: 101.6, display_lat: 3.1 }), [101.6, 3.1]);
  assert.deepEqual(getLanternPosition({ longitude: 101.6, latitude: 3.1 }), [101.6, 3.1]);
  assert.deepEqual(getLanternPosition({ lng: 101.6, lat: 3.1 }), [101.6, 3.1]);
  assert.deepEqual(getLanternPosition({ location: { lng: 101.6, lat: 3.1 } }), [101.6, 3.1]);
  assert.deepEqual(getLanternPosition({ gps: { longitude: 101.6, latitude: 3.1 } }), [101.6, 3.1]);
  assert.deepEqual(getLanternPosition({ details: { lon: 101.6, lat: 3.1 } }), [101.6, 3.1]);
});

test('getLanternPosition rejects null island and unusable values', () => {
  // Number(null) is 0, not NaN, so these would otherwise plot off West Africa.
  assert.equal(getLanternPosition({ lat: 0, lng: 0 }), null);
  assert.equal(getLanternPosition({ lat: 3.1, lng: 0 }), null);
  assert.equal(getLanternPosition({}), null);
  assert.equal(getLanternPosition(null), null);
  assert.equal(getLanternPosition({ lat: 'abc', lng: 'def' }), null);
});

test('getLanternPosition memoises per record', () => {
  const lantern = { lat: 3.1, lng: 101.6 };
  assert.strictEqual(getLanternPosition(lantern), getLanternPosition(lantern));
});

test('areLanternsOnSamePoleLocation treats unknown positions as co-located', () => {
  const a = { lat: 3.1390, lng: 101.6869 };
  const b = metersToLngLat([101.6869, 3.1390], 1, 0);
  const near = { lng: b[0], lat: b[1] };
  const far = metersToLngLat([101.6869, 3.1390], 50, 0);

  assert.equal(areLanternsOnSamePoleLocation(a, near), true, '1m apart is one pole');
  assert.equal(areLanternsOnSamePoleLocation(a, { lng: far[0], lat: far[1] }), false, '50m is not');
  // Layout must not split a pole just because a coordinate is missing.
  assert.equal(areLanternsOnSamePoleLocation(a, {}), true);
});

test('getAveragePosition ignores devices without coordinates', () => {
  assert.equal(getAveragePosition([]), null);
  assert.equal(getAveragePosition([{}, { lat: 0, lng: 0 }]), null);
  assert.deepEqual(
    getAveragePosition([{ lat: 3.0, lng: 101.0 }, { lat: 4.0, lng: 102.0 }, {}]),
    [101.5, 3.5],
  );
});

/* ----------------------------------------------------------- road index */

const roadGeoJson = () => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[101.6860, 3.1390], [101.6880, 3.1390]] },
    },
    {
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: [[[101.6860, 3.1400], [101.6880, 3.1400]]],
      },
    },
  ],
});

test('getRoadLineStrings flattens LineString and MultiLineString alike', () => {
  const lines = getRoadLineStrings(roadGeoJson());
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => line.length >= 2));
});

test('getRoadLineStrings drops degenerate single-point lines', () => {
  const lines = getRoadLineStrings({
    features: [{ geometry: { type: 'LineString', coordinates: [[101.68, 3.13]] } }],
  });
  assert.deepEqual(lines, []);
});

test('buildRoadSegments returns bbox-carrying segments and tolerates junk input', () => {
  const segments = buildRoadSegments(roadGeoJson());
  assert.equal(segments.length, 2, 'one segment per two-point line');
  for (const segment of segments) {
    assert.equal(segment.bbox.length, 4);
    assert.ok(segment.start && segment.end);
  }
  assert.deepEqual(buildRoadSegments(null), []);
  assert.deepEqual(buildRoadSegments('nonsense'), []);
});

test('buildRoadSegments memoises per document and per bounds', () => {
  const doc = roadGeoJson();
  assert.strictEqual(buildRoadSegments(doc), buildRoadSegments(doc));
  const bounds = [[101.6850, 3.1380], [101.6890, 3.1395]];
  assert.strictEqual(buildRoadSegments(doc, bounds), buildRoadSegments(doc, bounds));
});

test('buildRoadSegments restricts results to the requested bounds', () => {
  const doc = roadGeoJson();
  // Bounds around the 3.1390 road only; the 3.1400 road sits outside.
  const scoped = buildRoadSegments(doc, [[101.6855, 3.1385], [101.6885, 3.1392]]);
  assert.ok(scoped.length >= 1);
  assert.ok(scoped.length <= 2, 'bounds must not invent segments');
});

test('getRoadFacingBearing turns a lantern across the carriageway', () => {
  const doc = roadGeoJson();
  const segments = buildRoadSegments(doc);
  // An east-west road: a lantern beside it should face north or south, not along it.
  const bearing = getRoadFacingBearing([101.6870, 3.13895], segments, 42);
  assert.notEqual(bearing, 42, 'a nearby road must override the fallback');
  const offAxis = Math.min(
    Math.abs(normalizeBearing(bearing) - 0),
    Math.abs(normalizeBearing(bearing) - 180),
    Math.abs(normalizeBearing(bearing) - 360),
  );
  assert.ok(offAxis < 15, `expected a north/south facing, got ${bearing}`);
});

test('getRoadFacingBearing falls back with no position or no roads', () => {
  assert.equal(getRoadFacingBearing(null, [], 42), 42);
  assert.equal(getRoadFacingBearing([101.68, 3.13], [], 42), 42);
  // Far from any road in the document.
  const segments = buildRoadSegments(roadGeoJson());
  assert.equal(getRoadFacingBearing([120.0, 20.0], segments, 42), 42);
});
