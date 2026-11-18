/*
 * The Test module (user, 17 Nov 2026): Statistic on a map.
 *
 * The whole of last night, judged exactly as the Statistic page judges it
 * (user, 17 Nov: "it shall show the summary of the whole night, not by
 * hourly"): the night report's per-lantern rows (s5-api nightOperationSummary,
 * classifyNightLantern), the very rows Statistic's Lantern Details load:
 *
 *   Operating state   ON = lit at some reading of the night, OFF = reported
 *                     but never lit, UNKNOWN = no reading all night
 *   Device faults     the night's worst state and outcome rule
 *   Site issues       power loss (in a blackout group or alone), late power
 *                     ON, over- / under-voltage -- one per lantern
 *   Asset conditions  field reports open during the night
 *
 * Those rows carry no position, so each is placed by its identity from the
 * Historical night store's points (the same night), and counted under its
 * own parliament as Statistic counts it. No new API.
 *
 * Everything here is plain data work, kept out of the page so it can be
 * tested without a browser.
 */
import { getHexBin, mapHexCell } from '../map/mapGeoJson.js';
import { LIVE_SECTIONS } from '../statistics/liveAreaSections.js';
import { shiftIsoDate } from '../map/historicalNight.js';
import { clock, darkMinutes } from '../statistics/blackoutGroupText.js';

// --- The night ----------------------------------------------------------------

/*
 * The two stores name one night by different days. The night report's
 * operation_date is the MORNING it ends (2026-11-17 = 16 Nov 19:00 -> 17 Nov
 * 07:00; night_operation_lantern_daily.window_from), the Historical store's
 * the EVENING it starts (its 18:00 date). Reading one as the other asked for
 * the positions of a night not yet begun: every lantern came back unplaced
 * (user, 17 Nov: "why all 0?").
 */
export const eveningOfNight = (reportDate) => (reportDate ? shiftIsoDate(reportDate, -1) : null);

// Where the lanterns stand: any hour of the night carries every lantern's
// position; the night's last hour is the one the Historical warm-up keeps.
export const POSITION_HOUR = 6;
export const positionRequestParams = (reportDate) => ({
  date: eveningOfNight(reportDate),
  hour: POSITION_HOUR,
  points: 1,
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso) => {
  const [, month, day] = String(iso || '').split('-');
  return month && day ? `${Number(day)} ${MONTHS[Number(month) - 1]}` : '';
};
// The night report's date -> "16 Nov 19:00 → 17 Nov 07:00".
export const nightRangeText = (reportDate) =>
  reportDate
    ? `${shortDate(eveningOfNight(reportDate))} 19:00 → ${shortDate(reportDate)} 07:00`
    : '';

const upper = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();
/*
 * The night report files lanterns as "Parlimen Seputeh" (a few as plain
 * "Seputeh"); the boundary file names the area "SEPUTEH". One name for both.
 */
export const areaKeyOf = (value) => upper(value).replace(/^PARLIMEN\s+/, '') || null;
const keysOf = (row) =>
  [row?.identity_key, row?.node_id, row?.lantern_id, row?.eui64].map(upper).filter(Boolean);

/*
 * The night report, cut to what the map needs as soon as it arrives: the
 * full answer is ~48 MB parsed (38k rows of ~60 fields), the map keeps 8.
 */
export function compactNightReport(report = {}) {
  const rows = Array.isArray(report?.turn_on_analysis?.lanterns)
    ? report.turn_on_analysis.lanterns
    : [];
  return {
    operationDate: report?.operation_date || null,
    // The Group power loss figure, as Statistic shows it: the night's groups
    // (state_dimensions.blackout_groups, with the ones reported by hand).
    blackoutGroups: Number.isFinite(Number(report?.state_dimensions?.blackout_groups))
      ? Number(report.state_dimensions.blackout_groups)
      : Array.isArray(report?.blackout_groups)
        ? report.blackout_groups.length
        : 0,
    dimensions: report?.state_dimensions || null,
    // The groups themselves, for the leaderboard (BlackoutLeaderboard.jsx).
    groups: compactBlackoutGroups(report?.blackout_groups),
    rows: rows.map((row) => ({
      keys: keysOf(row),
      id: row.lantern_id || row.node_id || row.identity_key || '',
      area: areaKeyOf(row.parlimen),
      operating: row.operating_state || null,
      device: row.device_fault || null,
      site: row.site_condition || null,
      lifecycle: row.lifecycle || null,
    })),
  };
}

// Every identity of every lantern the Historical points carry -> [lng, lat].
export function positionIndex(points = []) {
  const index = new Map();
  for (const point of points) {
    const lng = Number(point?.lng);
    const lat = Number(point?.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || (lng === 0 && lat === 0)) continue;
    for (const key of keysOf(point)) if (!index.has(key)) index.set(key, [lng, lat]);
  }
  return index;
}

// --- What each chart row means on a lantern --------------------------------

/*
 * The night's sections, row for row as the Statistic Night Overview shows
 * them (StatisticsPage nightDimensionGroups; user, 17 Nov: "please use
 * correct how the data we shown in last night"):
 *
 *   Operating state   ON, OFF, UNKNOWN / OFFLINE (a night has no out-of-
 *                     service operating state; its lanterns are under Asset
 *                     conditions)
 *   Device faults     Lantern fault, Node fault, Node degraded
 *   Site issues       Group power loss / Blackout -- counted in GROUPS, its
 *                     lanterns beside the number
 *                     Individual supply loss -- EVERY lantern that lost
 *                     power, in a group or alone (user, 28 Oct)
 *                     Late power ON
 *                     Under-voltage / Over-voltage, one row
 *   Asset conditions  Project / Construction, Accident pole, Decommissioned
 *                     (no Newly Installed: a night does not count it)
 *
 * `rows` are those figures: each is a chip, picks what the map shows and
 * gives its count. Two of them overlap (a lantern in a blackout group is in
 * both supply rows), so the bars stack `segments` instead: the same lanterns
 * cut into pieces that never overlap, which add up to the section's total.
 */
const live = Object.fromEntries(
  LIVE_SECTIONS.flatMap((section) => section.rows.map((row) => [row.key, row])),
);
const SUPPLY_LOST = new Set(['POWER_LOSS', 'GROUP_POWER_LOSS']);
const VOLTAGE = new Set(['UNDER_VOLTAGE', 'OVER_VOLTAGE']);
const sameRow = (key, matches, extra = {}) => ({
  key,
  label: live[key].label,
  color: live[key].color,
  matches,
  ...extra,
});
const operating = (state) => sameRow(`operating_${state}`, (r) => r.operating === state);
const device = (fault) => sameRow(`device_${fault}`, (r) => r.device === fault);
const asset = (lifecycle) => sameRow(`asset_${lifecycle}`, (r) => r.lifecycle === lifecycle);
const plainSection = (key, title, rows) => ({ key, title, rows, segments: rows });

export const NIGHT_SECTIONS = Object.freeze([
  plainSection('operating', 'Operating state', [
    operating('ON'),
    operating('OFF'),
    operating('UNKNOWN'),
  ]),
  plainSection('device', 'Device faults', [
    device('LANTERN'),
    device('NODE'),
    device('NODE_DEGRADED'),
  ]),
  {
    key: 'site',
    title: 'Site issues',
    rows: [
      sameRow('site_GROUP_POWER_LOSS', (r) => r.site === 'GROUP_POWER_LOSS', {
        countsGroups: true,
      }),
      {
        key: 'site_SUPPLY_LOSS',
        label: 'Individual supply loss',
        color: live.site_POWER_LOSS.color,
        matches: (r) => SUPPLY_LOST.has(r.site),
      },
      sameRow('site_LATE_POWER_ON', (r) => r.site === 'LATE_POWER_ON'),
      {
        key: 'site_VOLTAGE',
        label: 'Under-voltage / Over-voltage',
        color: live.site_UNDER_VOLTAGE.color,
        matches: (r) => VOLTAGE.has(r.site),
      },
    ],
    segments: [
      {
        key: 'seg_site_GROUP_POWER_LOSS',
        // The figures this piece is part of: lit up when one is picked.
        partOf: ['site_GROUP_POWER_LOSS', 'site_SUPPLY_LOSS'],
        label: 'Lost power in a blackout group',
        color: live.site_GROUP_POWER_LOSS.color,
        matches: (r) => r.site === 'GROUP_POWER_LOSS',
      },
      {
        key: 'seg_site_POWER_LOSS',
        partOf: ['site_SUPPLY_LOSS'],
        label: 'Lost power, not in a group',
        color: live.site_POWER_LOSS.color,
        matches: (r) => r.site === 'POWER_LOSS',
      },
      {
        key: 'seg_site_LATE_POWER_ON',
        partOf: ['site_LATE_POWER_ON'],
        label: 'Late power ON',
        color: live.site_LATE_POWER_ON.color,
        matches: (r) => r.site === 'LATE_POWER_ON',
      },
      {
        key: 'seg_site_VOLTAGE',
        partOf: ['site_VOLTAGE'],
        label: 'Under-voltage / Over-voltage',
        color: live.site_UNDER_VOLTAGE.color,
        matches: (r) => VOLTAGE.has(r.site),
      },
    ],
  },
  plainSection('asset', 'Asset conditions', [
    asset('PROJECT'),
    asset('ACCIDENT'),
    asset('DECOMMISSIONED'),
  ]),
]);

export const METRICS = Object.freeze(
  NIGHT_SECTIONS.flatMap((section) =>
    section.rows.map((row) => ({ ...row, section: section.key, sectionTitle: section.title })),
  ),
);
export const METRIC_BY_KEY = Object.freeze(
  Object.fromEntries(METRICS.map((metric) => [metric.key, metric])),
);
// Counted for a chip's detail only: "185 low · 23 high".
const DETAIL_COUNTS = [
  { key: 'site_UNDER_VOLTAGE', matches: (r) => r.site === 'UNDER_VOLTAGE' },
  { key: 'site_OVER_VOLTAGE', matches: (r) => r.site === 'OVER_VOLTAGE' },
];
// Everything counted per area: the figures, the bars' pieces, the details.
const COUNTED = Object.freeze(
  [...METRICS, ...NIGHT_SECTIONS.flatMap((section) => section.segments), ...DETAIL_COUNTS].filter(
    (item, index, all) => all.findIndex((other) => other.key === item.key) === index,
  ),
);
export const DEFAULT_METRIC = 'device_LANTERN';

// --- Which area a lantern stands in ----------------------------------------

const ringContains = (ring, lng, lat) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const polygonsOf = (geometry) => {
  if (geometry?.type === 'Polygon') return [geometry.coordinates];
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates;
  return [];
};
export const areaNameOf = (feature) =>
  String(feature?.properties?.Parliament || feature?.properties?.name || '')
    .trim()
    .toUpperCase();

// The parliament areas from the boundary file, with a box for a quick
// first test.
export function buildAreaIndex(boundaries) {
  const features = Array.isArray(boundaries?.features) ? boundaries.features : [];
  return features
    .map((feature) => {
      const polygons = polygonsOf(feature.geometry);
      let minLng = Infinity;
      let minLat = Infinity;
      let maxLng = -Infinity;
      let maxLat = -Infinity;
      for (const polygon of polygons)
        for (const [lng, lat] of polygon[0] || []) {
          minLng = Math.min(minLng, lng);
          maxLng = Math.max(maxLng, lng);
          minLat = Math.min(minLat, lat);
          maxLat = Math.max(maxLat, lat);
        }
      return { name: areaNameOf(feature), polygons, bbox: [minLng, minLat, maxLng, maxLat] };
    })
    .filter((area) => area.name && area.polygons.length);
}

export function areaAt(areaIndex, lng, lat) {
  for (const area of areaIndex) {
    const [minLng, minLat, maxLng, maxLat] = area.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;
    for (const polygon of area.polygons) {
      if (!ringContains(polygon[0], lng, lat)) continue;
      if (polygon.slice(1).some((hole) => ringContains(hole, lng, lat))) continue;
      return area.name;
    }
  }
  return null;
}

/*
 * Each night row with its position (null when the Historical points have
 * none for it) and its area: the parliament the night report files it under,
 * as Statistic counts it; the boundary it stands in only when it has none.
 * Lanterns stand close together, so the boundary is looked up once per
 * ~100 m square.
 */
export function placeNightLanterns(rows = [], positions = new Map(), areaIndex = []) {
  const known = new Set(areaIndex.map((area) => area.name));
  const cache = new Map();
  return rows.map((record) => {
    let position = null;
    for (const key of record.keys || []) {
      position = positions.get(key) || null;
      if (position) break;
    }
    let area = record.area && known.has(record.area) ? record.area : null;
    if (!area && position) {
      const cell = `${Math.round(position[0] * 1000)},${Math.round(position[1] * 1000)}`;
      if (!cache.has(cell)) cache.set(cell, areaAt(areaIndex, position[0], position[1]));
      area = cache.get(cell);
    }
    return { record, position, area };
  });
}

// --- The charts -------------------------------------------------------------

// One row per area, `{ name, total, device_LANTERN: n, ... }`, as the
// Statistic page's Operation Visuals charts take them.
export function areaChartRows(placed = [], areaNames = []) {
  const rows = new Map(
    areaNames.map((name) => [
      name,
      Object.fromEntries([['name', name], ['total', 0], ...COUNTED.map((m) => [m.key, 0])]),
    ]),
  );
  for (const { record, area } of placed) {
    const row = rows.get(area);
    if (!row) continue;
    row.total += 1;
    for (const item of COUNTED) if (item.matches(record)) row[item.key] += 1;
  }
  return [...rows.values()];
}

export const metricTotal = (placed = [], metric) =>
  metric ? placed.reduce((sum, item) => sum + (metric.matches(item.record) ? 1 : 0), 0) : 0;

// --- The map views ------------------------------------------------------------

// Hexagons: every cell that holds lanterns, with how many match and their
// share, so a busy centre does not look worse only for having more poles.
export function hexCellsGeoJson(placed = [], metric, radiusMeters = 250) {
  const cells = new Map();
  for (const { record, position } of placed) {
    if (!position) continue;
    const { key } = getHexBin(position[0], position[1], radiusMeters);
    let cell = cells.get(key);
    if (!cell) {
      cell = { key, total: 0, count: 0 };
      cells.set(key, cell);
    }
    cell.total += 1;
    if (metric?.matches(record)) cell.count += 1;
  }
  let maxCount = 0;
  for (const cell of cells.values()) maxCount = Math.max(maxCount, cell.count);
  const features = [];
  for (const cell of cells.values()) {
    const [q, r] = cell.key.split(',').map(Number);
    const { ring } = mapHexCell(q, r, radiusMeters);
    features.push({
      type: 'Feature',
      id: features.length + 1,
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: {
        key: cell.key,
        total: cell.total,
        count: cell.count,
        share: cell.total ? cell.count / cell.total : 0,
        // 0-1 against the busiest cell, for the column heights.
        weight: maxCount ? cell.count / maxCount : 0,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

// Areas: the boundary shapes, each with its count and share.
export function areaShapesGeoJson(boundaries, rows = [], metricKey) {
  const byName = new Map(rows.map((row) => [row.name, row]));
  const features = (Array.isArray(boundaries?.features) ? boundaries.features : []).map(
    (feature, index) => {
      const name = areaNameOf(feature);
      const row = byName.get(name);
      const count = Number(row?.[metricKey] || 0);
      const total = Number(row?.total || 0);
      return {
        type: 'Feature',
        id: index + 1,
        geometry: feature.geometry,
        properties: { name, count, total, share: total ? count / total : 0 },
      };
    },
  );
  return { type: 'FeatureCollection', features };
}

// One point per matching lantern (heat, bubbles and dots views).
export function matchingPointsGeoJson(placed = [], metric) {
  const features = [];
  if (metric)
    for (const { record, position, area } of placed) {
      if (!position || !metric.matches(record)) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: position },
        properties: { id: record.id || '', area: area || '' },
      });
    }
  return { type: 'FeatureCollection', features };
}

// Every lantern, faint, as the context the dots view draws under the matches.
export function allPointsGeoJson(placed = []) {
  return {
    type: 'FeatureCollection',
    features: placed
      .filter(({ position }) => position)
      .map(({ position }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: position },
        properties: {},
      })),
  };
}

// The [[west, south], [east, north]] box of one area, to fly the camera to.
export function areaBounds(areaIndex = [], name) {
  const area = areaIndex.find((entry) => entry.name === name);
  if (!area) return null;
  const [minLng, minLat, maxLng, maxLat] = area.bbox;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

// --- Last night's blackout groups (the leaderboard) -------------------------

/*
 * User, 18 Nov 2026: the Statistic page's "Blackout groups" of last night as
 * a top-10 board on the Test map; a row shows its group on the map, its
 * outline and every lantern, as the Live Map draws a group.
 *
 * Each group is the night report's own (/night-operation-summary
 * blackout_groups): its members by lantern id (member_ids), and the ones the
 * night counts as lost power (critical_lanterns) -- the number the Statistic
 * page shows on each group.
 */
const centreOf = (center) => {
  const lat = Number(center?.lat);
  const lng = Number(center?.lng ?? center?.lon);
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
};

export function compactBlackoutGroups(groups) {
  return (Array.isArray(groups) ? groups : [])
    .filter((group) => group?.id !== undefined && group?.id !== null)
    .map((group) => {
      const critical = (Array.isArray(group.critical_lanterns) ? group.critical_lanterns : [])
        .map((lantern) => ({ id: upper(lantern?.lantern_id), cutAt: lantern?.cut_at || null }))
        .filter((lantern) => lantern.id);
      const members = [
        ...new Set([
          ...(Array.isArray(group.member_ids) ? group.member_ids : []).map(upper),
          ...critical.map((lantern) => lantern.id),
        ]),
      ].filter(Boolean);
      return {
        id: String(group.id),
        name: group.name || 'Blackout',
        parlimen: group.parlimen || null,
        area: areaKeyOf(group.parlimen),
        gateways:
          Array.isArray(group.gateways) && group.gateways.length
            ? group.gateways
            : [group.gateway].filter(Boolean),
        status: group.status || null,
        started_at: group.started_at || null,
        ended_at: group.ended_at || null,
        ended_reason: group.ended_reason || null,
        dark_minutes: group.dark_minutes ?? null,
        center: centreOf(group.center),
        members,
        critical,
      };
    });
}

// The board's orders. Ties go to the earlier cut, then the name.
export const BLACKOUT_SORTS = Object.freeze([
  { key: 'earliest', label: 'Earliest' },
  { key: 'largest', label: 'Most lanterns' },
  { key: 'longest', label: 'Longest dark' },
]);
export const BLACKOUT_BOARD_SIZE = 10;

const startedMs = (group) => {
  const ms = Date.parse(group?.started_at || '');
  return Number.isFinite(ms) ? ms : Infinity;
};
const byStart = (a, b) => startedMs(a) - startedMs(b) || a.name.localeCompare(b.name);
const SORTERS = {
  earliest: byStart,
  largest: (a, b) => b.critical.length - a.critical.length || byStart(a, b),
  longest: (a, b) => (darkMinutes(b) ?? -1) - (darkMinutes(a) ?? -1) || byStart(a, b),
};

export function rankBlackoutGroups(groups = [], sortKey = 'earliest', size = BLACKOUT_BOARD_SIZE) {
  return [...groups].sort(SORTERS[sortKey] || SORTERS.earliest).slice(0, size);
}

// Every identity of every placed lantern -> its placed row.
export function placedKeyIndex(placed = []) {
  const index = new Map();
  for (const item of placed)
    for (const key of item.record?.keys || []) if (!index.has(key)) index.set(key, item);
  return index;
}

/*
 * A group's lanterns: the ones that lost power first (by cut time), then the
 * rest of its members -- in the group, but not a lost-power night (a silent
 * neighbour that later reported, say). `position` is null for a lantern the
 * night has no position for.
 */
export function groupLanterns(group, keyIndex = new Map()) {
  if (!group) return [];
  const cutOf = new Map(group.critical.map((lantern) => [lantern.id, lantern.cutAt]));
  return group.members
    .map((id) => {
      const item = keyIndex.get(id) || null;
      return {
        id: item?.record?.id || id,
        key: id,
        position: item?.position || null,
        critical: cutOf.has(id),
        cutAt: cutOf.get(id) || null,
        operating: item?.record?.operating || null,
      };
    })
    .sort(
      (a, b) =>
        Number(b.critical) - Number(a.critical) ||
        String(a.cutAt || '').localeCompare(String(b.cutAt || '')) ||
        a.id.localeCompare(b.id),
    );
}

export function groupLanternsGeoJson(lanterns = []) {
  return {
    type: 'FeatureCollection',
    features: lanterns
      .filter((lantern) => lantern.position)
      .map((lantern) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: lantern.position },
        properties: {
          id: lantern.id,
          critical: lantern.critical,
          cut: clock(lantern.cutAt) || '',
        },
      })),
  };
}

// Every lantern of the night with its operating state, the ground a picked
// group is drawn on (ON / OFF / no reading, the Operating state colours).
export function operatingPointsGeoJson(placed = []) {
  const features = [];
  for (const { record, position } of placed) {
    if (!position) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: position },
      properties: { id: record.id || '', state: record.operating || 'UNKNOWN' },
    });
  }
  return { type: 'FeatureCollection', features };
}

// The box round a group's placed lanterns, or round its centre when none is.
export function groupBounds(lanterns = [], center = null) {
  const points = lanterns.map((lantern) => lantern.position).filter(Boolean);
  if (!points.length && center) points.push([center.lng, center.lat]);
  if (!points.length) return null;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return [
    [Math.min(...xs), Math.min(...ys)],
    [Math.max(...xs), Math.max(...ys)],
  ];
}

/*
 * Where a group's dark spell falls in the night (19:00 -> 07:00 of the
 * night report's date), as 0-1 fractions for the board's little bars. A
 * group still open runs to the end of the night.
 */
export function nightSpan(group, reportDate) {
  const evening = eveningOfNight(reportDate);
  if (!group || !evening) return null;
  const from = Date.parse(`${evening}T19:00:00+08:00`);
  const to = Date.parse(`${reportDate}T07:00:00+08:00`);
  const start = Date.parse(group.started_at || '');
  if (![from, to, start].every(Number.isFinite) || to <= from) return null;
  const endRaw = Date.parse(group.ended_at || '');
  const end = Number.isFinite(endRaw) ? endRaw : to;
  const at = (ms) => Math.min(1, Math.max(0, (ms - from) / (to - from)));
  return { start: at(start), end: Math.max(at(end), at(start)) };
}
