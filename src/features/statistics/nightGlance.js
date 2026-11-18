/*
 * The Statistic page's "Test" tab (user, 17 Nov 2026): last night as a clean
 * dashboard of figures and charts, for all Kuala Lumpur or one parliament.
 * Built only from what the Last Night tab already loads: the night summary
 * (counts) and the night's per-lantern rows. Plain data work, kept apart from
 * the page so it can be tested without a browser.
 */

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
// "Parlimen Seputeh" / "Seputeh" -> "Seputeh"
export const areaNameOf = (value) =>
  String(value ?? '')
    .trim()
    .replace(/^parlimen\s+/i, '') || 'Unknown';

/*
 * The SLA (user, 17 Nov 2026, "ok implement this"): each lantern by the worst
 * thing the rule engine found in its night, in four groups --
 *
 *   Worked         Lamp ON / Lamp OFF as told (R01 / R02), nothing wrong
 *   Lantern fault  the lamp or its driver failed (R08 / R09), and -- user
 *                  rule 6 Nov, "all blame to lantern fault" -- every fault
 *                  detected on its node (R07 zero-cross sensor, R06 GPS
 *                  time): api/analytics.js folds them in as they arrive
 *                  (blameNodeOnLantern.js), as on the Last Night tab
 *   Node degraded  the voltage sensor reads 0 V (R05), a warning; and day
 *                  burners, a lamp lit by day
 *   Supply         low voltage (R10), high voltage (R11), power loss (R12):
 *                  the supply, not the lantern -- excused, shown apart
 *
 * SLA = Worked / (Worked + Lantern fault + Node degraded). Supply problems
 * and lanterns with no signal are left out of it, and shown beside it.
 * Counted from the night summary (nightOperation dailySummaryFromRow), whose
 * buckets are the stored worst states.
 */
export const SLA_TARGET_PCT = 95;
export function nightSla(summary = {}) {
  const worked = num(summary.normal);
  // Node and sensor faults join the lantern's whether or not they arrive
  // folded already (blameNodeOnLantern.js sets them to 0 when it folds).
  const lantern =
    num(summary.lantern_faults) +
    num(summary.asset_fault) +
    num(summary.sensor_fault) +
    num(summary.node_fault);
  const node = num(summary.node_degraded) + num(summary.day_burner);
  const supply = num(summary.under_voltage) + num(summary.critical) + num(summary.supply_fault);
  const noSignal = num(summary.no_data);
  // Anything else the night held (a reading no rule matched, a confirmation
  // still pending): neither worked nor failed, so outside the SLA as well.
  const other =
    num(summary.unclassified) +
    num(summary.pending_confirmation) +
    num(summary.incomplete_telemetry) +
    num(summary.fault);
  const counted = worked + lantern + node;
  return {
    worked,
    lantern,
    node,
    supply,
    noSignal,
    other,
    counted,
    pct: counted > 0 ? (worked / counted) * 100 : null,
    target: SLA_TARGET_PCT,
  };
}

// The headline tiles.
export function nightTiles(summary = {}, dimensions = {}, parliamentUptime = []) {
  const total = num(dimensions?.total) || num(summary.total_lanterns);
  const noSignal = num(dimensions?.operating?.UNKNOWN) || num(summary.no_data);
  return {
    total,
    on: num(dimensions?.operating?.ON),
    off: num(dimensions?.operating?.OFF),
    noSignal,
    reportedPct: total > 0 ? ((total - noSignal) / total) * 100 : null,
    litPct: litWhenSeenPct(parliamentUptime),
  };
}

/*
 * Of the night minutes the lanterns were seen, the share they were lit: the
 * Last Night tab's "Lit when seen", weighted by each area's observed minutes
 * (StatisticsPage nightFleetTotals). null when nothing was seen.
 */
export function litWhenSeenPct(rows = []) {
  let lit = 0;
  let seen = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row?.lit_uptime_pct === null || row?.lit_uptime_pct === undefined) continue;
    const observed = num(row.total_lanterns) * (num(row.observation_coverage_pct) / 100);
    lit += observed * (num(row.lit_uptime_pct) / 100);
    seen += observed;
  }
  return seen > 0 ? (lit / seen) * 100 : null;
}

// --- Switch-on ---------------------------------------------------------------

export const NIGHT_HOURS = Object.freeze([19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6]);
const hourOf = (label) => Number(String(label || '').slice(0, 2));

/*
 * The switch-on timeline: each hour's first ON, split on time / late as the
 * report classifies them (turn_on_analysis.timeline buckets each lantern in
 * the hour it switched on AS CLASSIFIED, so the bars add up to the cards).
 */
export function switchOnHours(turnOn = {}) {
  const hours = NIGHT_HOURS.map((hour) => ({ hour, onTime: 0, late: 0 }));
  for (const bucket of Array.isArray(turnOn?.timeline) ? turnOn.timeline : []) {
    const slot = hours.find((entry) => entry.hour === hourOf(bucket.label));
    if (!slot) continue;
    if (bucket.classification === 'late_on') slot.late += num(bucket.lanterns);
    else slot.onTime += num(bucket.lanterns);
  }
  return hours;
}

export function switchOnOutcome(turnOn = {}) {
  const onTime = num(turnOn.on_time);
  const late = num(turnOn.late_on);
  const neverOn = num(turnOn.never_on);
  return {
    onTime,
    late,
    neverOn,
    earlyOff: num(turnOn.early_off),
    onByPct:
      turnOn.on_by_cutoff_pct === null || turnOn.on_by_cutoff_pct === undefined
        ? null
        : num(turnOn.on_by_cutoff_pct),
  };
}

const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const mytMinuteOfDay = (value) => {
  const ms = Date.parse(value || '');
  if (!Number.isFinite(ms)) return null;
  const local = new Date(ms + MYT_OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};

// Early OFF in the eight quarter-hours 05:00-07:00, from the rows' times.
export function earlyOffQuarters(rows = []) {
  const quarters = Array.from({ length: 8 }, (_, index) => ({
    label: `${String(5 + Math.floor(index / 4)).padStart(2, '0')}:${String((index % 4) * 15).padStart(2, '0')}`,
    lanterns: 0,
  }));
  for (const row of rows) {
    if (row?.early_off_status !== 'early_off') continue;
    const minute = mytMinuteOfDay(row.early_off_at);
    if (minute === null || minute < 300 || minute >= 420) continue;
    quarters[Math.floor((minute - 300) / 15)].lanterns += 1;
  }
  return quarters;
}

// How late each Late ON lantern was, in whole hours after its switch-on time.
export function lateOnHours(rows = []) {
  const bins = new Map();
  for (const row of rows) {
    if (row?.turn_on_status !== 'late_on') continue;
    const minutes = Number(row.turn_on_delay_minutes);
    if (!Number.isFinite(minutes) || minutes < 0) continue;
    const hours = Math.max(1, Math.floor(minutes / 60));
    bins.set(hours, (bins.get(hours) || 0) + 1);
  }
  return [...bins.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hours, lanterns]) => ({ hours, lanterns }));
}

// --- Blackout groups ----------------------------------------------------------

const NIGHT_START_MINUTE = 19 * 60;
// Minutes since 19:00 of the night (0..720), for the timeline.
const nightOffset = (value) => {
  const minute = mytMinuteOfDay(value);
  if (minute === null) return null;
  const offset = (minute - NIGHT_START_MINUTE + 24 * 60) % (24 * 60);
  return offset > 720 ? null : offset;
};

export function blackoutBars(groups = []) {
  return (Array.isArray(groups) ? groups : [])
    .map((group) => {
      const start = nightOffset(group.started_at);
      let end = group.status === 'active' || !group.ended_at ? 720 : nightOffset(group.ended_at);
      if (end === null || (start !== null && end < start)) end = 720;
      return {
        id: group.id ?? group.name,
        name: group.name || 'Blackout',
        area: areaNameOf(group.parlimen),
        lanterns: num(group.critical_count ?? group.member_count),
        start,
        end,
      };
    })
    .filter((bar) => bar.start !== null)
    .sort((a, b) => a.start - b.start || b.lanterns - a.lanterns);
}

// --- Faults & issues ------------------------------------------------------------

export function issueBars(dimensions = {}) {
  const device = dimensions?.device || {};
  const site = dimensions?.site || {};
  const lifecycle = dimensions?.lifecycle || {};
  return [
    {
      key: 'device',
      title: 'Device faults',
      parts: [
        { key: 'lantern', label: 'Lantern fault', value: num(device.LANTERN), color: '#ef4444' },
        { key: 'node', label: 'Node fault', value: num(device.NODE), color: '#f97316' },
        {
          key: 'degraded',
          label: 'Node degraded',
          value: num(device.NODE_DEGRADED),
          color: '#f59e0b',
        },
      ],
    },
    {
      key: 'site',
      title: 'Site issues',
      parts: [
        {
          key: 'group',
          label: 'Power loss in a group',
          value: num(site.GROUP_POWER_LOSS),
          color: '#7f1d1d',
        },
        { key: 'alone', label: 'Power loss alone', value: num(site.POWER_LOSS), color: '#be185d' },
        { key: 'late', label: 'Late power ON', value: num(site.LATE_POWER_ON), color: '#14b8a6' },
        {
          key: 'voltage',
          label: 'Voltage',
          value: num(site.UNDER_VOLTAGE) + num(site.OVER_VOLTAGE),
          color: '#0ea5e9',
        },
      ],
    },
    {
      key: 'asset',
      title: 'Asset conditions',
      parts: [
        {
          key: 'project',
          label: 'Project / Construction',
          value: num(lifecycle.PROJECT),
          color: '#8b5cf6',
        },
        {
          key: 'accident',
          label: 'Accident pole',
          value: num(lifecycle.ACCIDENT),
          color: '#f43f5e',
        },
        {
          key: 'decommissioned',
          label: 'Decommissioned',
          value: num(lifecycle.DECOMMISSIONED),
          color: '#94a3b8',
        },
      ],
    },
  ].map((row) => ({ ...row, total: row.parts.reduce((sum, part) => sum + part.value, 0) }));
}

// --- Leaderboards (from the rows) ---------------------------------------------

const outcomeOf = (row) => {
  const state = String(row?.worst_state || '').toLowerCase();
  if (state === 'normal') return 'worked';
  if (state === 'warning') return 'warning';
  if (!state || state === 'no_data') return 'silent';
  return 'faulty';
};
const roadOf = (row) => String(row?.group_id || row?.jalan_id || '').trim() || 'Unknown road';

function tally(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    let entry = groups.get(key);
    if (!entry) {
      entry = {
        name: key,
        total: 0,
        worked: 0,
        warning: 0,
        faulty: 0,
        silent: 0,
        areas: new Map(),
      };
      groups.set(key, entry);
    }
    entry.total += 1;
    entry[outcomeOf(row)] += 1;
    const area = areaNameOf(row?.parlimen);
    entry.areas.set(area, (entry.areas.get(area) || 0) + 1);
  }
  return [...groups.values()].map(({ areas, ...entry }) => ({
    ...entry,
    area: [...areas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Unknown',
    workedPct: entry.total ? (entry.worked / entry.total) * 100 : 0,
  }));
}

/*
 * The rings: every area for all Kuala Lumpur; inside one area, its largest
 * roads (`limit`). Best first by the share that worked all night.
 */
export function outcomeRings(rows = [], { byRoad = false, limit = 11 } = {}) {
  const entries = tally(rows, byRoad ? roadOf : (row) => areaNameOf(row?.parlimen)).filter(
    (entry) => entry.name !== 'Unknown',
  );
  const chosen = byRoad ? [...entries].sort((a, b) => b.total - a.total).slice(0, limit) : entries;
  return chosen.sort((a, b) => b.workedPct - a.workedPct || b.total - a.total);
}

// A lantern a crew has to visit: a device fault, or it lost power.
const needsCrew = (row) =>
  Boolean(row?.device_fault) ||
  row?.site_condition === 'GROUP_POWER_LOSS' ||
  row?.site_condition === 'POWER_LOSS';

export function crewRoads(rows = [], limit = 10) {
  const roads = new Map();
  for (const row of rows) {
    const road = roadOf(row);
    let entry = roads.get(road);
    if (!entry) {
      entry = { name: road, broken: 0, total: 0, areas: new Map() };
      roads.set(road, entry);
    }
    entry.total += 1;
    if (needsCrew(row)) entry.broken += 1;
    const area = areaNameOf(row?.parlimen);
    entry.areas.set(area, (entry.areas.get(area) || 0) + 1);
  }
  return [...roads.values()]
    .filter((entry) => entry.broken > 0 && entry.name !== 'Unknown road')
    .sort((a, b) => b.broken - a.broken || b.total - a.total)
    .slice(0, limit)
    .map(({ areas, ...entry }) => ({
      ...entry,
      area: [...areas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Unknown',
    }));
}

/*
 * Lanterns with no signal: the blocks of the treemap (areas for all Kuala
 * Lumpur, roads inside one area, the smallest folded into "N more roads"),
 * and how many whole roads were silent.
 */
export function silentBlocks(rows = [], { byRoad = false, limit = 12 } = {}) {
  const roads = tally(rows, roadOf).filter((road) => road.name !== 'Unknown road');
  const silentRoads = roads.filter((road) => road.total > 0 && road.silent === road.total);
  const summary = {
    roads: silentRoads.length,
    lanterns: silentRoads.reduce((sum, road) => sum + road.total, 0),
  };
  if (!byRoad) {
    const areas = tally(rows, (row) => areaNameOf(row?.parlimen))
      .filter((area) => area.silent > 0 && area.name !== 'Unknown')
      .map((area) => ({ name: area.name, value: area.silent }))
      .sort((a, b) => b.value - a.value);
    return { ...summary, blocks: areas };
  }
  const sorted = silentRoads
    .map((road) => ({ name: road.name, value: road.total }))
    .sort((a, b) => b.value - a.value);
  const blocks = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  if (rest.length)
    blocks.push({
      name: `${rest.length} more ${rest.length === 1 ? 'road' : 'roads'}`,
      value: rest.reduce((sum, road) => sum + road.value, 0),
      more: true,
    });
  return { ...summary, blocks };
}

// --- Treemap (squarified) ---------------------------------------------------------

export function squarify(items = [], width = 1, height = 1) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (!total || width <= 0 || height <= 0) return [];
  const scale = (width * height) / total;
  const queue = items
    .filter((item) => item.value > 0)
    .map((item) => ({ item, area: item.value * scale }))
    .sort((a, b) => b.area - a.area);
  const out = [];
  let rect = { x: 0, y: 0, w: width, h: height };
  const worst = (row, side) => {
    const sum = row.reduce((s, r) => s + r.area, 0);
    const max = Math.max(...row.map((r) => r.area));
    const min = Math.min(...row.map((r) => r.area));
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  const place = (row) => {
    const sum = row.reduce((s, r) => s + r.area, 0);
    if (rect.w >= rect.h) {
      const cw = sum / rect.h;
      let y = rect.y;
      for (const r of row) {
        const h = r.area / cw;
        out.push({ ...r.item, x: rect.x, y, w: cw, h });
        y += h;
      }
      rect = { x: rect.x + cw, y: rect.y, w: rect.w - cw, h: rect.h };
    } else {
      const ch = sum / rect.w;
      let x = rect.x;
      for (const r of row) {
        const w = r.area / ch;
        out.push({ ...r.item, x, y: rect.y, w, h: ch });
        x += w;
      }
      rect = { x: rect.x, y: rect.y + ch, w: rect.w, h: rect.h - ch };
    }
  };
  let row = [];
  while (queue.length) {
    const side = Math.min(rect.w, rect.h);
    const next = queue[0];
    if (!row.length || worst([...row, next], side) <= worst(row, side)) {
      row.push(next);
      queue.shift();
    } else {
      place(row);
      row = [];
    }
  }
  if (row.length) place(row);
  return out;
}
