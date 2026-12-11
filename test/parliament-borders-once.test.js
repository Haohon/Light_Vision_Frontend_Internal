import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BORDER_OWNERS,
  lightenHex,
  parliamentBorderLines,
} from '../src/features/map/parliamentBorders.js';
import { PARLIAMENT_COLORS } from '../src/features/map/mapConstants.js';

// 8 Dec 2026, user, with a reference map: "u can see it is blended well, not
// like our current map border line, 1 parliament can have 3-4 color".
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const GEO = JSON.parse(read('public/data/kuala-lumpur-parlimen.geojson'));
const LINES = parliamentBorderLines(GEO);

const KX = Math.cos((3.14 * Math.PI) / 180) * 111320;
const KY = 110540;
const plane = ([lon, lat]) => [lon * KX, lat * KY];
const segmentDistance = (p, a, b) => {
  const [px, py] = plane(p);
  const [ax, ay] = plane(a);
  const [bx, by] = plane(b);
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const near = (point, coordinates, within) => {
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    if (segmentDistance(point, coordinates[i], coordinates[i + 1]) <= within) return true;
  }
  return false;
};
const polygonOf = (name) =>
  GEO.features.find((f) => f.properties.Parliament === name).geometry.coordinates[0];

test('parliament borders: no border is drawn twice', () => {
  const lines = LINES.features;
  for (let i = 0; i < lines.length; i += 1) {
    const coordinates = lines[i].geometry.coordinates;
    for (let k = 0; k < coordinates.length - 1; k += 1) {
      const point = middle(coordinates[k], coordinates[k + 1]);
      for (let j = 0; j < lines.length; j += 1) {
        if (j === i || lines[j].properties.Parliament === lines[i].properties.Parliament) continue;
        assert.ok(
          !near(point, lines[j].geometry.coordinates, 1),
          `${lines[i].properties.Parliament} and ${lines[j].properties.Parliament} both draw a border near ${point}`,
        );
      }
    }
  }
});

test('parliament borders: every border of every parliament is still drawn', () => {
  for (const feature of GEO.features) {
    const ring = feature.geometry.coordinates[0];
    for (let k = 0; k < ring.length - 1; k += 1) {
      const point = middle(ring[k], ring[k + 1]);
      assert.ok(
        LINES.features.some((line) => near(point, line.geometry.coordinates, 25)),
        `${feature.properties.Parliament} lost its border near ${point}`,
      );
    }
  }
});

test('parliament borders: the first owners keep a whole outline in one colour', () => {
  for (const name of ['SEGAMBUT', 'TITIWANGSA', 'SEPUTEH', 'WANGSA MAJU']) {
    const own = LINES.features.filter((line) => line.properties.Parliament === name);
    assert.equal(own.length, 1, `${name} is one line`);
    assert.equal(own[0].geometry.coordinates.length, polygonOf(name).length, `${name} is whole`);
  }
  // Bukit Bintang, in the middle, is outlined by its neighbours alone.
  assert.equal(LINES.features.filter((l) => l.properties.Parliament === 'BUKIT BINTANG').length, 0);
  assert.deepEqual([...BORDER_OWNERS].sort(), Object.keys(PARLIAMENT_COLORS).sort());
});

test('parliament borders: touching parliaments never share a colour', () => {
  const colors = Object.values(PARLIAMENT_COLORS);
  assert.equal(new Set(colors).size, colors.length);
  // The old bright set is gone.
  for (const old of ['#e6194B', '#ffe119', '#bfef45', '#fabed4', '#42d4f4']) {
    assert.ok(!colors.includes(old), `${old} is gone`);
  }
  assert.equal(lightenHex('#000000', 0.5), '#808080');
  assert.equal(lightenHex('#2d4fd0'), '#627bdc');
  assert.equal(lightenHex('not a colour'), 'not a colour');
});

test('parliament borders: the map draws the once-each lines', () => {
  const layers = read('src/features/map/components/BoundaryLayers.jsx');
  assert.match(layers, /parliamentBorderLines\(geoJsonData\)/);
  const borders = layers.slice(layers.indexOf('id="parliament-borders"'));
  assert.ok(borders.indexOf('id="parliament-line"') > 0, 'the line layer reads the border lines');
  assert.match(layers, /isDarkMode \? PARLIAMENT_COLOR_MATCH_DARK : PARLIAMENT_COLOR_MATCH/);
  assert.match(layers, /'line-opacity': 0\.95/);
  // The polygons stay for clicks, with no outline of their own.
  const polygons = layers.slice(
    layers.indexOf('id="parliaments"'),
    layers.indexOf('id="parliament-borders"'),
  );
  assert.match(polygons, /id="parliament-fill"/);
  assert.doesNotMatch(polygons, /type="line"/);
});
