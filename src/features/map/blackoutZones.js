/*
 * Blackout zones: the outline drawn on the ground around each blackout
 * group's lanterns on the Live and Historical maps (BlackoutZoneLayers).
 *
 * A group is lanterns that lost power together (blackoutClusters.js), so the
 * outline comes from where its members stand: every member padded by
 * ZONE_PADDING_M, and the convex hull of those discs taken per run of members
 * standing close together. Members in two places get two outlines rather than
 * one hull across the streets between them. Lit neighbours can still stand
 * inside an outline -- the 05:59 group's neighbours were 12-24 m away -- which
 * is why every member also gets its own ring.
 *
 * Pure geometry, no Mapbox: metres on a flat local plane around each group,
 * like geometry/coordinates.js.
 */
import { METERS_PER_DEGREE } from './geometry/coordinates.js';

// Padding round each member, so the outline clears the lantern marks.
export const ZONE_PADDING_M = 24;
// Members closer than this share one outline.
export const ZONE_LINK_M = 90;
// Circumradius of the hex texture inside an outline.
export const ZONE_HEX_SIZE_M = 9;
const DISC_SEGMENTS = 20;
// A group is a few dozen lanterns; the cap only guards the O(n^2) linking.
const MAX_MEMBERS = 600;
// A group none of whose members can be placed is drawn round its centre.
const CENTRE_ONLY_RADIUS_M = 40;

const EMPTY = Object.freeze({ type: 'FeatureCollection', features: Object.freeze([]) });

const localPlane = ([originLng, originLat]) => {
  const lngScale = METERS_PER_DEGREE * Math.cos((originLat * Math.PI) / 180);
  return {
    toLocal: ([lng, lat]) => [(lng - originLng) * lngScale, (lat - originLat) * METERS_PER_DEGREE],
    toLngLat: ([x, y]) => [originLng + x / lngScale, originLat + y / METERS_PER_DEGREE],
  };
};

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

// Andrew's monotone chain; counter-clockwise, first point not repeated.
export const convexHull = (points) => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0)
      lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const point = sorted[index];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0)
      upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
};

// For a counter-clockwise convex ring.
const insideConvex = (ring, [x, y]) => {
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
  }
  return true;
};

// Single-link runs: members within `linkM` of any other member of the run.
export const linkedRuns = (points, linkM = ZONE_LINK_M) => {
  const parent = points.map((_, index) => index);
  const find = (index) => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) [parent[index], index] = [root, parent[index]];
    return root;
  };
  const limit = linkM * linkM;
  for (let a = 0; a < points.length; a += 1) {
    for (let b = a + 1; b < points.length; b += 1) {
      const dx = points[a][0] - points[b][0];
      const dy = points[a][1] - points[b][1];
      if (dx * dx + dy * dy <= limit) parent[find(a)] = find(b);
    }
  }
  const runs = new Map();
  points.forEach((point, index) => {
    const root = find(index);
    if (!runs.has(root)) runs.set(root, []);
    runs.get(root).push(point);
  });
  return [...runs.values()].sort((a, b) => b.length - a.length);
};

// The hull of a disc round every point: round ends, straight sides.
export const paddedHull = (points, paddingM = ZONE_PADDING_M) => {
  const discs = [];
  for (const [x, y] of points) {
    for (let step = 0; step < DISC_SEGMENTS; step += 1) {
      const angle = (step / DISC_SEGMENTS) * Math.PI * 2;
      discs.push([x + Math.cos(angle) * paddingM, y + Math.sin(angle) * paddingM]);
    }
  }
  return convexHull(discs);
};

// Pointy-top hexes lying wholly inside the outline.
export const hexesInside = (ring, sizeM = ZONE_HEX_SIZE_M) => {
  const xs = ring.map((point) => point[0]);
  const ys = ring.map((point) => point[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const width = Math.sqrt(3) * sizeM;
  const rowStep = 1.5 * sizeM;
  const corners = Array.from({ length: 6 }, (_, step) => {
    const angle = ((60 * step - 30) * Math.PI) / 180;
    return [Math.cos(angle) * sizeM, Math.sin(angle) * sizeM];
  });
  const hexes = [];
  for (let row = Math.floor(minY / rowStep); row * rowStep <= maxY; row += 1) {
    const offset = row & 1 ? width / 2 : 0;
    for (let col = Math.floor((minX - offset) / width); col * width + offset <= maxX; col += 1) {
      const cx = col * width + offset;
      const cy = row * rowStep;
      const hex = corners.map(([dx, dy]) => [cx + dx, cy + dy]);
      if (hex.every((corner) => insideConvex(ring, corner))) hexes.push(hex);
    }
  }
  return hexes;
};

const closed = (ring) => [...ring, ring[0]];

const finitePosition = (position) =>
  Array.isArray(position) &&
  Number.isFinite(Number(position[0])) &&
  Number.isFinite(Number(position[1]));

/**
 * @param groups  [{ id, name, count, clock, parlimen, center: {lat, lng} }]
 * @param positionsByGroup Map<group id, Array<[lng, lat]>>
 * @param options.selectedId the group the operator picked, drawn stronger
 * @returns {{ zones, hexes, members, labels }} three FeatureCollections for
 *   the ground layers, and one label per group placed on its outline:
 *   `top` (north-most point, where the card stands), `centre`, and `bounds`
 *   ([[west, south], [east, north]]) for framing the camera on it.
 */
export function buildBlackoutZones(
  groups = [],
  positionsByGroup = new Map(),
  { selectedId = null } = {},
) {
  const zones = [];
  const hexes = [];
  const members = [];
  const labels = [];

  for (const group of groups) {
    if (!group?.id) continue;
    const positions = (positionsByGroup.get(group.id) || [])
      .filter(finitePosition)
      .slice(0, MAX_MEMBERS);
    const centre =
      Number.isFinite(Number(group.center?.lat)) && Number.isFinite(Number(group.center?.lng))
        ? [Number(group.center.lng), Number(group.center.lat)]
        : null;
    if (!positions.length && !centre) continue;

    const origin = positions.length
      ? [
          positions.reduce((sum, [lng]) => sum + lng, 0) / positions.length,
          positions.reduce((sum, [, lat]) => sum + lat, 0) / positions.length,
        ]
      : centre;
    const plane = localPlane(origin);
    const selected = selectedId !== null && group.id === selectedId;
    const local = positions.map(plane.toLocal);
    const outlines = local.length
      ? linkedRuns(local).map((run) => paddedHull(run))
      : [paddedHull([[0, 0]], CENTRE_ONLY_RADIUS_M)];

    outlines.forEach((ring, index) => {
      zones.push({
        type: 'Feature',
        id: `${group.id}:${index}`,
        properties: { group_id: group.id, selected },
        geometry: { type: 'Polygon', coordinates: [closed(ring).map(plane.toLngLat)] },
      });
      for (const hex of hexesInside(ring)) {
        hexes.push({
          type: 'Feature',
          properties: { group_id: group.id, selected },
          geometry: { type: 'Polygon', coordinates: [closed(hex).map(plane.toLngLat)] },
        });
      }
    });

    for (const position of positions) {
      members.push({
        type: 'Feature',
        properties: { group_id: group.id, selected },
        geometry: { type: 'Point', coordinates: [Number(position[0]), Number(position[1])] },
      });
    }

    // The card stands on the largest outline's north-most point.
    const top = outlines[0].reduce((best, point) => (point[1] > best[1] ? point : best));
    const corners = outlines.flat();
    const xs = corners.map((point) => point[0]);
    const ys = corners.map((point) => point[1]);
    labels.push({
      ...group,
      selected,
      top: plane.toLngLat(top),
      centre: plane.toLngLat([
        (Math.min(...xs) + Math.max(...xs)) / 2,
        (Math.min(...ys) + Math.max(...ys)) / 2,
      ]),
      bounds: [
        plane.toLngLat([Math.min(...xs), Math.min(...ys)]),
        plane.toLngLat([Math.max(...xs), Math.max(...ys)]),
      ],
    });
  }

  return {
    zones: zones.length ? { type: 'FeatureCollection', features: zones } : EMPTY,
    hexes: hexes.length ? { type: 'FeatureCollection', features: hexes } : EMPTY,
    members: members.length ? { type: 'FeatureCollection', features: members } : EMPTY,
    labels,
  };
}

/*
 * Member positions per group id, from records that name their group
 * (`groupOf`: a live overview point's blackout_cluster_id, a historical row's
 * blackout_group_id). A lantern seen twice -- in the area snapshot and the
 * city bootstrap -- is placed once.
 */
export function collectMemberPositions(groupIds, recordLists = [], { groupOf, positionOf, keyOf }) {
  const wanted = new Set(groupIds);
  const byGroup = new Map();
  if (!wanted.size) return byGroup;
  const seen = new Set();
  for (const records of recordLists) {
    if (!Array.isArray(records)) continue;
    for (const record of records) {
      const groupId = record ? groupOf(record) : null;
      if (!groupId || !wanted.has(groupId)) continue;
      const position = positionOf(record);
      if (!finitePosition(position)) continue;
      const key = `${groupId}|${keyOf?.(record) || position.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!byGroup.has(groupId)) byGroup.set(groupId, []);
      byGroup.get(groupId).push([Number(position[0]), Number(position[1])]);
    }
  }
  return byGroup;
}

// A stable text key for the drawn geometry, so a heartbeat that changes
// nothing about a group does not rebuild or re-upload its outline.
export const blackoutZoneSignature = (groups, positionsByGroup, selectedId) =>
  JSON.stringify([
    selectedId,
    groups.map((group) => [
      group.id,
      group.name,
      group.count,
      group.clock,
      group.center?.lat,
      group.center?.lng,
      (positionsByGroup.get(group.id) || [])
        .map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
        .sort(),
    ]),
  ]);
