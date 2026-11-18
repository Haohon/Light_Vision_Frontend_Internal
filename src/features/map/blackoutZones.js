/*
 * Group zones: the ground drawn round each blackout and late power ON group
 * on the Live and Historical maps (GroupZoneLayers).
 *
 * Both kinds (user, 4 Nov) are the map's own cells -- getHexBin's 45 m grid,
 * the cells of the 3D issue columns and the ones s5-api finds a group's peers
 * in (blackoutClusterService.standTogether) -- that hold a member, every group
 * of a kind in one layer, each patch of touching cells inside one rounded
 * line (buildMapCellZones). Lit neighbours can still stand inside -- the 05:59
 * blackout's neighbours were 12-24 m away -- which is why every member also
 * gets its own ring.
 *
 * Pure geometry, no Mapbox: metres on a flat local plane where it measures,
 * like geometry/coordinates.js.
 */
import { METERS_PER_DEGREE } from './geometry/coordinates.js';
import { getHexBin, mapHexCell } from './mapGeoJson.js';

// A group is a few dozen lanterns; the cap only guards a stray huge list.
const MAX_MEMBERS = 600;

const EMPTY = Object.freeze({ type: 'FeatureCollection', features: Object.freeze([]) });

const localPlane = ([originLng, originLat]) => {
  const lngScale = METERS_PER_DEGREE * Math.cos((originLat * Math.PI) / 180);
  return {
    toLocal: ([lng, lat]) => [(lng - originLng) * lngScale, (lat - originLat) * METERS_PER_DEGREE],
    toLngLat: ([x, y]) => [originLng + x / lngScale, originLat + y / METERS_PER_DEGREE],
  };
};

const closed = (ring) => [...ring, ring[0]];

const samePoint = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

const finitePosition = (position) =>
  Array.isArray(position) &&
  Number.isFinite(Number(position[0])) &&
  Number.isFinite(Number(position[1]));

// A pointy-top cell's six neighbours, in the order mapHexCell's ring runs:
// edge i, from corner i to corner i + 1 (corners at 30 + 60i degrees), is the
// one it shares with neighbour i.
const CELL_NEIGHBOURS = [
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
  [1, 0],
];
// Corner i of cell (q, r), named as the top (T) or bottom (B) corner of the
// one cell it is that for, so the three cells meeting there name it alike.
const CELL_CORNERS = [
  (q, r) => `B${q},${r + 1}`,
  (q, r) => `T${q},${r}`,
  (q, r) => `B${q - 1},${r + 1}`,
  (q, r) => `T${q},${r - 1}`,
  (q, r) => `B${q},${r}`,
  (q, r) => `T${q + 1},${r - 1}`,
];

const cellDistance = (a, b) =>
  (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

// The cells strictly between two cells, along the straight line of cells
// joining them (cube lerp, nudged off ties).
const cellsBetween = (a, b) => {
  const steps = cellDistance(a, b);
  const between = [];
  for (let step = 1; step < steps; step += 1) {
    const t = step / steps;
    const q = a.q + 1e-6 + (b.q - a.q) * t;
    const r = a.r + 1e-6 + (b.r - a.r) * t;
    const s = -q - r;
    let [rq, rr] = [Math.round(q), Math.round(r)];
    const rs = Math.round(s);
    const [dq, dr, ds] = [Math.abs(rq - q), Math.abs(rr - r), Math.abs(rs - s)];
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    between.push([rq, rr]);
  }
  return between;
};

// A group's own cells, in patches of touching cells.
const touchingPatches = (ownCells) => {
  const keys = new Set(ownCells.map((cell) => cell.key));
  const byKey = new Map(ownCells.map((cell) => [cell.key, cell]));
  const seen = new Set();
  const patches = [];
  for (const cell of ownCells) {
    if (seen.has(cell.key)) continue;
    const patch = [];
    const queue = [cell];
    seen.add(cell.key);
    while (queue.length) {
      const at = queue.pop();
      patch.push(at);
      for (const [dq, dr] of CELL_NEIGHBOURS) {
        const next = `${at.q + dq},${at.r + dr}`;
        if (keys.has(next) && !seen.has(next)) {
          seen.add(next);
          queue.push(byKey.get(next));
        }
      }
    }
    patches.push(patch);
  }
  return patches;
};

/*
 * The bridges that make one group's patches one patch (late power ON, user
 * 5 Nov: "group as a whole group"): patches joined closest pair first (a
 * spanning tree), each join the straight line of cells between the two
 * nearest cells, when they are at most `maxCells` apart. Patches further
 * apart -- linked only by their gateway -- keep their own lines.
 */
const groupBridges = (ownCells, maxCells) => {
  const patches = touchingPatches(ownCells);
  if (patches.length < 2) return [];
  const joined = [0];
  const bridges = [];
  while (joined.length < patches.length) {
    let best = null;
    for (const from of joined) {
      patches.forEach((patch, index) => {
        if (joined.includes(index)) return;
        for (const a of patches[from]) {
          for (const b of patch) {
            const distance = cellDistance(a, b);
            if (!best || distance < best.distance) best = { distance, index, a, b };
          }
        }
      });
    }
    joined.push(best.index);
    if (best.distance <= maxCells) bridges.push(...cellsBetween(best.a, best.b));
  }
  return bridges;
};

const signedArea = (ring) =>
  ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = ring[(index + 1) % ring.length];
    return sum + x * nextY - nextX * y;
  }, 0) / 2;

// The outside ring of a patch of touching cells: the edges no other cell of
// the patch shares, chained corner to corner. Every ring runs as the cells
// do, cells on its left, so the outside one is counter-clockwise -- the
// largest signed area -- and any hole round an empty cell clockwise.
const patchOutside = (patch, cells) => {
  const edgeFrom = new Map();
  for (const cell of patch) {
    CELL_NEIGHBOURS.forEach(([dq, dr], edge) => {
      if (cells.has(`${cell.q + dq},${cell.r + dr}`)) return;
      edgeFrom.set(CELL_CORNERS[edge](cell.q, cell.r), {
        to: CELL_CORNERS[(edge + 1) % 6](cell.q, cell.r),
        at: cell.ring[edge],
      });
    });
  }
  const rings = [];
  const used = new Set();
  for (const start of edgeFrom.keys()) {
    if (used.has(start)) continue;
    const ring = [];
    for (
      let corner = start;
      edgeFrom.has(corner) && !used.has(corner);
      corner = edgeFrom.get(corner).to
    ) {
      used.add(corner);
      ring.push(edgeFrom.get(corner).at);
    }
    rings.push(ring);
  }
  return rings.reduce((best, ring) => (signedArea(ring) > signedArea(best) ? ring : best));
};

// How far the group's line runs clear of its cells, and how many times its
// corners are rounded off.
const CELL_LINE_PADDING_M = 15;
const CELL_LINE_SMOOTHING = 3;

/*
 * The line round a patch (user, 4 Nov: "the outside curly line that makes it
 * a group"): its outside ring pushed CELL_LINE_PADDING_M out from every edge
 * (a mitred offset; the cells are on each edge's left, so out is its right),
 * then rounded with a closed cubic B-spline. A corner the spline cuts is at
 * most a sixth of an edge in, so the line stays clear of every cell, and two
 * patches -- at least one 45 m cell edge apart -- never cross.
 */
const groupLine = (ring) => {
  const plane = localPlane(ring[0]);
  const local = ring.map(plane.toLocal);
  const rightNormal = (a, b) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy) || 1;
    return [dy / length, -dx / length];
  };
  let points = local.map((point, index) => {
    const before = rightNormal(local[(index + local.length - 1) % local.length], point);
    const after = rightNormal(point, local[(index + 1) % local.length]);
    const scale = CELL_LINE_PADDING_M / (1 + before[0] * after[0] + before[1] * after[1]);
    return [point[0] + (before[0] + after[0]) * scale, point[1] + (before[1] + after[1]) * scale];
  });
  for (let step = 0; step < CELL_LINE_SMOOTHING; step += 1) {
    points = points.flatMap((point, index) => {
      const previous = points[(index + points.length - 1) % points.length];
      const next = points[(index + 1) % points.length];
      return [
        [(previous[0] + 6 * point[0] + next[0]) / 8, (previous[1] + 6 * point[1] + next[1]) / 8],
        [(point[0] + next[0]) / 2, (point[1] + next[1]) / 2],
      ];
    });
  }
  return closed(points).map(plane.toLngLat);
};

/*
 * The cells that hold a group's members, every group in one layer (user,
 * 4 Nov: late power ON first, then blackout). A cell two groups share is
 * drawn once and touching groups make one patch inside one rounded line
 * (groupLine), so no outline stands inside another and no lantern gets a
 * circle of its own; a group's peers are in touching cells, so its cells hang
 * together. Each group keeps its card, on its own cells. A group none of whose
 * members can be placed is drawn as the cell of its `center`, with no ring.
 *
 * @param groups  [{ id, name, count, clock, parlimen, center: {lat, lng} }]
 * @param positionsByGroup Map<group id, Array<[lng, lat]>>
 * @param options.radiusM the grid's cell radius (CITY_ISSUE_HEX_RADIUS_M)
 * @param options.selectedId the group the operator picked, drawn stronger
 * @param options.bridgeCells join a group's patches at most this many cells
 *   apart into one, through cells that are filled but not drawn (late power
 *   ON, user 5 Nov); 0, the default, joins nothing
 * @returns {{ zones, hexes, members, labels }} three FeatureCollections for
 *   the ground layers, and one label per group: `top` (north-most corner of
 *   its cells, where the card stands), `centre`, and `bounds`
 *   ([[west, south], [east, north]]) for framing the camera on it.
 */
export function buildMapCellZones(
  groups = [],
  positionsByGroup = new Map(),
  { radiusM, selectedId = null, bridgeCells = 0 } = {},
) {
  const cells = new Map();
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
    const selected = selectedId !== null && group.id === selectedId;
    const own = new Map();
    for (const position of positions.length ? positions : [centre]) {
      const [lng, lat] = [Number(position[0]), Number(position[1])];
      const { key } = getHexBin(lng, lat, radiusM);
      if (!cells.has(key)) {
        const [q, r] = key.split(',').map(Number);
        cells.set(key, { key, q, r, ring: mapHexCell(q, r, radiusM).ring, selected: false });
      }
      const cell = cells.get(key);
      cell.selected ||= selected;
      cell.bridge = false;
      own.set(key, cell);
      if (!positions.length) continue;
      members.push({
        type: 'Feature',
        properties: { group_id: group.id, selected },
        geometry: { type: 'Point', coordinates: [lng, lat] },
      });
    }

    if (bridgeCells > 0) {
      for (const [q, r] of groupBridges([...own.values()], bridgeCells)) {
        const key = `${q},${r}`;
        if (!cells.has(key))
          cells.set(key, {
            key,
            q,
            r,
            ring: mapHexCell(q, r, radiusM).ring,
            selected: false,
            bridge: true,
          });
        cells.get(key).selected ||= selected;
      }
    }

    // The card stands on the north-most corner of the group's own cells.
    const corners = [...own.values()].flatMap((cell) => cell.ring);
    const xs = corners.map((point) => point[0]);
    const ys = corners.map((point) => point[1]);
    const top = corners.reduce((best, point) => (point[1] > best[1] ? point : best));
    const middle = [
      (Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...ys) + Math.max(...ys)) / 2,
    ];
    labels.push({
      ...group,
      selected,
      top,
      centre: middle,
      // Groups sharing cells can share that corner, or the centre their pin
      // stands on (SP_KLS 23:08 inside 23:10, 3 Nov): how many cards / pins
      // before this one stand on the same spot, so each is stacked clear.
      cardStack: labels.filter((label) => samePoint(label.top, top)).length,
      pinStack: labels.filter((label) => samePoint(label.centre, middle)).length,
      bounds: [
        [Math.min(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)],
      ],
    });
  }

  const zones = [];
  const seen = new Set();
  for (const key of cells.keys()) {
    if (seen.has(key)) continue;
    const patch = [];
    const queue = [key];
    seen.add(key);
    while (queue.length) {
      const cell = cells.get(queue.pop());
      patch.push(cell);
      for (const [dq, dr] of CELL_NEIGHBOURS) {
        const next = `${cell.q + dq},${cell.r + dr}`;
        if (cells.has(next) && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    zones.push({
      type: 'Feature',
      id: `cells:${key}`,
      properties: { selected: patch.some((cell) => cell.selected) },
      geometry: { type: 'Polygon', coordinates: [groupLine(patchOutside(patch, cells))] },
    });
  }
  // A bridge cell holds no member: inside the line, but not drawn as a cell.
  const hexes = [...cells.values()]
    .filter((cell) => !cell.bridge)
    .map((cell) => ({
      type: 'Feature',
      properties: { cell: cell.key, selected: cell.selected },
      geometry: { type: 'Polygon', coordinates: [cell.ring] },
    }));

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
      group.lastClock,
      group.lateMinutes,
      group.lateMinutesMax,
      group.gateways?.join(','),
      group.center?.lat,
      group.center?.lng,
      (positionsByGroup.get(group.id) || [])
        .map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
        .sort(),
    ]),
  ]);
