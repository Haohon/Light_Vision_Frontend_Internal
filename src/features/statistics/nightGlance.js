/*
 * The Statistic page's Last Night tab ("Test" from 17 Nov until 10 Dec 2026):
 * last night as a clean dashboard of figures and charts, for all Kuala Lumpur
 * or one parliament. Built only from what the night's tab loads: the night summary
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
 * The SLA (user, 17 Nov 2026, "ok implement this"; issues picked by the
 * viewer since 2 Dec 2026, "build this for test tab ... i dont want include
 * no signal"). Worked is always counted; the viewer ticks which issues count
 * as failures:
 *
 *   Worked         Lamp ON / Lamp OFF as told (R01 / R02), nothing wrong
 *   Lantern fault  the lamp or its driver failed (R08 / R09), and -- user
 *                  rule 6 Nov, "all blame to lantern fault" -- every fault
 *                  detected on its node (R07 zero-cross sensor, R06 GPS
 *                  time): api/analytics.js folds them in as they arrive
 *                  (blameNodeOnLantern.js), as on the Last Night tab
 *   Node degraded  the voltage sensor reads 0 V (R05), a warning; and day
 *                  burners, a lamp lit by day
 *   Site issue, in the four types of the Site issues card below:
 *     group        power loss in a group: a blackout (R13), or a power loss
 *                  (R12) inside a blackout group
 *     alone        power loss alone (R12)
 *     late         Late power ON: the supply reached the lantern after its
 *                  switch-on time
 *     voltage      under-voltage (R10), over-voltage (R11, R15)
 *
 * No signal is never part of it. Each lantern counts once, by its night
 * result (the stored worst state), plus the Late power ON flag:
 *   - a failure when any of its issues is ticked;
 *   - Worked when it lit and none of its issues is ticked -- a late lantern
 *     that lit once the power came is Worked until Late power ON is ticked;
 *   - otherwise left out, as the supply was excused before.
 * The default is Lantern fault alone (user, 2 Dec 2026: "the default dont
 * include node degraded"): SLA = Worked / (Worked + Lantern fault). Until then
 * the card also counted Node degraded.
 */
export const SLA_TARGET_PCT = 95;
// One colour per Site issue type, on the SLA card and the Site issues card.
export const SITE_ISSUE_COLORS = Object.freeze({
  group: '#7f1d1d',
  alone: '#be185d',
  late: '#14b8a6',
  voltage: '#0ea5e9',
});
export const SLA_SITE_ISSUES = Object.freeze(['group', 'alone', 'late', 'voltage']);
export const SLA_ISSUES = Object.freeze(['lantern', 'node', ...SLA_SITE_ISSUES]);
export const SLA_DEFAULT_ISSUES = Object.freeze(['lantern']);
// The slices of the SLA ring, in order.
export const SLA_SLICES = Object.freeze(['worked', ...SLA_ISSUES]);

// One lantern's night result, as an SLA group: worked, lantern, node, group,
// alone, voltage or silent (no signal); null for anything else (a reading no
// rule matched, a confirmation pending), which stays outside the SLA.
export function slaResultOf(row = {}) {
  switch (String(row?.worst_state || '').toLowerCase()) {
    case 'normal':
      return 'worked';
    case 'lantern_fault':
    case 'asset_fault':
    case 'sensor_fault':
    case 'node_fault':
      return 'lantern';
    case 'day_burner':
      return 'node';
    case 'warning':
      if (row.device_fault === 'NODE_DEGRADED' || row.rule_id === 'R05') return 'node';
      if (row.rule_id === 'R10' || row.site_condition === 'UNDER_VOLTAGE') return 'voltage';
      return null;
    case 'critical':
      return row.site_condition === 'GROUP_POWER_LOSS' || row.blackout_cluster_id
        ? 'group'
        : 'alone';
    case 'blackout':
      return 'group';
    case 'supply_fault':
    case 'under_voltage':
      return 'voltage';
    case 'no_data':
      return 'silent';
    default:
      return null;
  }
}

// The supply reached the lantern after its switch-on time (latePowerOnService).
const isLatePowerOn = (row = {}) => {
  const value = row?.late_power_on_min;
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
};

// The night's lanterns by result, "+late" when the power also came late:
// { worked: 2576, 'worked+late': 497, lantern: 429, 'lantern+late': 111, ... }
export function slaMix(rows = []) {
  const mix = {};
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const key = `${slaResultOf(row) || 'other'}${isLatePowerOn(row) ? '+late' : ''}`;
    mix[key] = (mix[key] || 0) + 1;
  });
  return mix;
}

// The same from the night summary alone, while the rows are on their way:
// exact for every group but Late power ON, which only the rows can tell.
export function slaMixFromSummary(summary = {}, dimensions = {}) {
  const powerLoss = num(summary.critical);
  const group = Math.min(powerLoss, num(dimensions?.site?.GROUP_POWER_LOSS));
  return {
    worked: num(summary.normal),
    // Node and sensor faults join the lantern's whether or not they arrive
    // folded already (blameNodeOnLantern.js sets them to 0 when it folds).
    lantern:
      num(summary.lantern_faults) +
      num(summary.asset_fault) +
      num(summary.sensor_fault) +
      num(summary.node_fault),
    node: num(summary.node_degraded) + num(summary.day_burner),
    group,
    alone: powerLoss - group,
    voltage: num(summary.under_voltage) + num(summary.supply_fault),
    silent: num(summary.no_data),
  };
}

// The SLA for the ticked issues. `slices` partition the counted lanterns
// (a failure shows under its night result when that is ticked, else under
// Late power ON); `lanterns` is how many have each issue, and can overlap.
export function nightSla(mix = {}, picked = SLA_DEFAULT_ISSUES) {
  const ticked = new Set(picked);
  const slices = Object.fromEntries(SLA_SLICES.map((key) => [key, 0]));
  const lanterns = Object.fromEntries([...SLA_ISSUES, 'site'].map((key) => [key, 0]));
  let leftOut = 0;
  let noSignal = 0;
  Object.entries(mix || {}).forEach(([key, value]) => {
    const n = num(value);
    const [result, late] = key.split('+');
    if (result === 'silent') {
      noSignal += n;
      return;
    }
    const issues = SLA_ISSUES.includes(result) ? [result] : [];
    if (late) issues.push('late');
    issues.forEach((issue) => {
      lanterns[issue] += n;
    });
    if (issues.some((issue) => SLA_SITE_ISSUES.includes(issue))) lanterns.site += n;
    const hit = issues.find((issue) => ticked.has(issue));
    if (hit) slices[hit] += n;
    else if (result === 'worked') slices.worked += n;
    else leftOut += n;
  });
  const counted = SLA_SLICES.reduce((sum, key) => sum + slices[key], 0);
  return {
    slices,
    lanterns,
    counted,
    leftOut,
    noSignal,
    pct: counted > 0 ? (slices.worked / counted) * 100 : null,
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
          color: SITE_ISSUE_COLORS.group,
        },
        {
          key: 'alone',
          label: 'Power loss alone',
          value: num(site.POWER_LOSS),
          color: SITE_ISSUE_COLORS.alone,
        },
        {
          key: 'late',
          label: 'Late power ON',
          value: num(site.LATE_POWER_ON),
          color: SITE_ISSUE_COLORS.late,
        },
        {
          key: 'voltage',
          label: 'Voltage',
          value: num(site.UNDER_VOLTAGE) + num(site.OVER_VOLTAGE),
          color: SITE_ISSUE_COLORS.voltage,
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

/*
 * The silent-roads treemap (7 Dec 2026, user: "why not we show the biggest of
 * the group list at the first one instead"): the roads fill the box biggest
 * first, and the "N more roads" group is a narrow strip at the end. Drawn to
 * its size, the group (Seputeh: 42 small roads, 303 lanterns) took the first
 * and biggest box, ahead of the biggest single road (SP_JAWB, 101).
 */
export function silentLayout(blocks = [], width = 1, height = 1) {
  const more = blocks.find((block) => block.more);
  const roads = blocks.filter((block) => !block.more);
  if (!more) return squarify(roads, width, height);
  if (!roads.length) return [{ ...more, x: 0, y: 0, w: width, h: height }];
  const strip = Math.min(132, Math.max(96, width * 0.16));
  return [
    ...squarify(roads, width - strip, height),
    { ...more, x: width - strip, y: 0, w: strip, h: height },
  ];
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
