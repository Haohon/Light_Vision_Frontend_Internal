/*
 * Parliament borders drawn once each (8 Dec 2026, user, with a reference map:
 * "u can see it is blended well, not like our current map border line,
 * 1 parliament can have 3-4 color").
 *
 * Every parliament used to draw its whole outline, so each shared border was
 * drawn twice, once in each neighbour's colour, on top of each other: 1,138
 * of the file's 1,563 border pieces lie within a metre of a neighbour's. The
 * colour drawn last showed through, which changed along one outline, and the
 * two blended at the edges. Here each border is one line in one colour.
 *
 * Who draws a shared border: the parliaments in BORDER_OWNERS order, first
 * come first. The first four touch none of each other, so each keeps its
 * whole outline in its own colour, as the reference map does. Bukit Bintang,
 * in the middle, is then outlined by its neighbours alone.
 */

const SHARED_WITHIN_M = 25;

export const BORDER_OWNERS = Object.freeze([
  'SEGAMBUT',
  'TITIWANGSA',
  'SEPUTEH',
  'WANGSA MAJU',
  'CHERAS',
  'BATU',
  'LEMBAH PANTAI',
  'KEPONG',
  'SETIAWANGSA',
  'BANDAR TUN RAZAK',
  'BUKIT BINTANG',
]);

const nameOf = (feature) => {
  const p = feature?.properties || {};
  return String(p.Parliament || p.PARLIMEN || p.parlimen || '')
    .trim()
    .toUpperCase();
};

const ringsOf = (geometry) => {
  if (geometry?.type === 'Polygon') return geometry.coordinates || [];
  if (geometry?.type === 'MultiPolygon') return (geometry.coordinates || []).flat();
  return [];
};

// Metres on a flat plane around Kuala Lumpur: plenty for a 25 m test.
const toPlane = (coordinates, lat0) => {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const ky = 110540;
  return coordinates.map(([lon, lat]) => [lon * kx, lat * ky]);
};

const segmentDistance = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

const boxOf = (points, pad) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX - pad, minY - pad, maxX + pad, maxY + pad];
};

const nearRing = (point, ring) => {
  const [x, y] = point;
  const [minX, minY, maxX, maxY] = ring.box;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;
  for (let i = 0; i < ring.points.length - 1; i += 1) {
    if (segmentDistance(point, ring.points[i], ring.points[i + 1]) <= SHARED_WITHIN_M) return true;
  }
  return false;
};

/**
 * The borders of the parliament polygons as lines, each shared border once:
 * a FeatureCollection of LineStrings with `Parliament` set to the one whose
 * colour it is drawn in.
 */
export function parliamentBorderLines(geoJson, owners = BORDER_OWNERS) {
  const features = (geoJson?.features || []).filter((feature) => ringsOf(feature?.geometry).length);
  if (!features.length) return { type: 'FeatureCollection', features: [] };
  const rank = (name) => {
    const at = owners.indexOf(name);
    return at === -1 ? owners.length : at;
  };
  const ordered = features
    .map((feature) => ({ name: nameOf(feature), rings: ringsOf(feature.geometry) }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  const firstPoint = ordered[0].rings[0][0];
  const lat0 = firstPoint?.[1] ?? 3.14;

  const drawn = [];
  const lines = [];
  for (const { name, rings } of ordered) {
    const mine = [];
    for (const ring of rings) {
      if (!Array.isArray(ring) || ring.length < 2) continue;
      const points = toPlane(ring, lat0);
      // Keep the pieces no earlier parliament has drawn, in runs.
      const runs = [];
      let run = null;
      for (let i = 0; i < ring.length - 1; i += 1) {
        const middle = [
          (points[i][0] + points[i + 1][0]) / 2,
          (points[i][1] + points[i + 1][1]) / 2,
        ];
        const shared = drawn.some((other) => nearRing(middle, other));
        if (shared) {
          run = null;
          continue;
        }
        if (!run) {
          run = { start: i, coordinates: [ring[i]] };
          runs.push(run);
        }
        run.coordinates.push(ring[i + 1]);
      }
      // A closed ring: a run that ends where the first one starts joins it.
      const closed =
        ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
      if (closed && runs.length > 1) {
        const first = runs[0];
        const last = runs[runs.length - 1];
        const lastEnd = last.start + last.coordinates.length - 1;
        if (first.start === 0 && lastEnd === ring.length - 1) {
          first.coordinates = [...last.coordinates, ...first.coordinates.slice(1)];
          runs.pop();
        }
      }
      for (const { coordinates } of runs) {
        lines.push({
          type: 'Feature',
          properties: { Parliament: name },
          geometry: { type: 'LineString', coordinates },
        });
      }
      mine.push({ points, box: boxOf(points, SHARED_WITHIN_M) });
    }
    drawn.push(...mine);
  }
  return { type: 'FeatureCollection', features: lines };
}

// A colour mixed toward white: the dark map's version of a border colour.
export function lightenHex(hex, amount = 0.25) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return hex;
  const mix = (offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16);
    return Math.round(channel + (255 - channel) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(0)}${mix(2)}${mix(4)}`;
}
