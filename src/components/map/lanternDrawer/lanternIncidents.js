/*
 * The Historical lantern drawer's Incidents tab, as data (user, 11 Nov 2026;
 * mock-ups 24 h / 30 d). Pure: the panel (IncidentsPanel.jsx) draws what this
 * returns, and the tests pin it.
 *
 * The API (s5-api lanternIncidents) sends one lantern's rule-engine periods
 * (already merged when under an hour apart), its blackout groups, late power
 * ON nights, tickets, field reports and per-night outcomes. Here they become:
 *
 *   cards     what the list shows -- newest first; over 7 and 30 days a run of
 *             consecutive nights with the same problem is ONE card ("Lamp not
 *             lighting · 12 nights in a row"), and a problem that came back on
 *             scattered single nights folds into one row ("3 × Power came on
 *             late")
 *   lanes     the strip above it: Lantern fault, Site issue, Warning, Ticket,
 *             Field report
 *   summary   the pills: incidents, time in fault, nights with a fault, longest
 *             run, tickets
 */
import { ruleDisplayName } from '../../../utils/problemNames.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;

export const INCIDENT_RANGES = Object.freeze([
  { key: '24h', label: '24 h', days: 1 },
  { key: '7d', label: '7 d', days: 7 },
  { key: '30d', label: '30 d', days: 30 },
]);

export const INCIDENT_LANES = Object.freeze([
  { key: 'device', label: 'Lantern fault' },
  { key: 'site', label: 'Site issue' },
  { key: 'warning', label: 'Warning' },
  { key: 'ticket', label: 'Ticket' },
  { key: 'report', label: 'Field report' },
]);

// Colours per row, as the live map's sections paint them where they can be
// told apart on the dark drawer.
export const INCIDENT_COLORS = Object.freeze({
  LANTERN: '#ef4444',
  NODE_DEGRADED: '#f59e0b',
  POWER_LOSS: '#ec4899',
  GROUP_POWER_LOSS: '#a855f7',
  LATE_POWER_ON: '#14b8a6',
  UNDER_VOLTAGE: '#0ea5e9',
  OVER_VOLTAGE: '#6366f1',
  ticket: '#f59e0b',
  report: '#a78bfa',
});

const TAGS = Object.freeze({
  device: 'Lantern fault',
  site: 'Site issue',
  warning: 'Warning',
});

// The window a range covers: the reviewed 24 hours, or that many days ending
// where it ends.
export function incidentWindow(rangeKey, windowStartMs, windowEndMs) {
  const range = INCIDENT_RANGES.find((entry) => entry.key === rangeKey) || INCIDENT_RANGES[0];
  if (range.key === '24h') return { fromMs: windowStartMs, toMs: windowEndMs };
  return { fromMs: windowEndMs - range.days * DAY_MS, toMs: windowEndMs };
}

// The evening a moment belongs to (a night runs 18:00 -> 18:00 MYT), as
// YYYY-MM-DD: what "the night of 14 Oct" names.
export function eveningOf(ms) {
  const local = new Date(ms + MYT_OFFSET_MS);
  const date = local.toISOString().slice(0, 10);
  if (local.getUTCHours() >= 18) return date;
  return new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

export function incidentTitle(incident = {}) {
  if (incident.source === 'late' || incident.row === 'LATE_POWER_ON') return 'Power came on late';
  if (incident.row === 'GROUP_POWER_LOSS') return 'Lost power with its group';
  if (incident.row === 'POWER_LOSS') return 'Power cut';
  if (incident.row === 'UNDER_VOLTAGE') return 'Voltage too low';
  if (incident.row === 'OVER_VOLTAGE')
    return ruleDisplayName(incident.rule_id) || 'Voltage too high';
  return ruleDisplayName(incident.rule_id) || 'Lantern fault';
}

export const incidentTag = (incident = {}) =>
  incident.row === 'NODE_DEGRADED' ? 'Node degraded' : TAGS[incident.kind] || 'Incident';

export const incidentColor = (incident = {}) => INCIDENT_COLORS[incident.row] || '#94a3b8';

const msOf = (value) => {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : null;
};

// [start, end] of an incident inside the window; an open one runs to the
// window's end (or now, if sooner).
export function clippedSpan(incident, fromMs, toMs, nowMs = Date.now()) {
  const start = msOf(incident.started_at) ?? fromMs;
  const end = msOf(incident.ended_at) ?? Math.min(toMs, nowMs);
  return [Math.max(start, fromMs), Math.min(Math.max(end, start), toMs)];
}

export function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: 'numeric',
  month: 'short',
});
const TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export const formatDay = (ms) => DATE_FMT.format(new Date(ms));
export const formatTime = (ms) => TIME_FMT.format(new Date(ms));
export const formatDayTime = (ms) => `${formatDay(ms)} ${formatTime(ms)}`;
const formatEvening = (date) => formatDay(Date.parse(`${date}T12:00:00+08:00`));

const nextDate = (date) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/*
 * The cards. `single` incidents carry their own times; a `run` is consecutive
 * nights of one title; a `fold` is one title on scattered single nights.
 */
export function buildIncidentCards(incidents = [], { rangeKey = '24h' } = {}) {
  const items = incidents
    .map((incident) => ({
      ...incident,
      title: incidentTitle(incident),
      startMs: msOf(incident.started_at),
      endMs: msOf(incident.ended_at),
    }))
    .filter((incident) => incident.startMs !== null);
  if (rangeKey === '24h') {
    return items
      .sort((a, b) => b.startMs - a.startMs)
      .map((incident) => ({ type: 'single', key: incident.id, incident }));
  }
  const byTitle = new Map();
  for (const item of items) {
    const list = byTitle.get(item.title) || [];
    list.push(item);
    byTitle.set(item.title, list);
  }
  const cards = [];
  for (const [title, list] of byTitle) {
    // Consecutive evenings -> runs.
    const byEvening = new Map();
    for (const item of list.sort((a, b) => a.startMs - b.startMs)) {
      const evening = item.night ? previousDate(item.night) : eveningOf(item.startMs);
      if (!byEvening.has(evening)) byEvening.set(evening, []);
      byEvening.get(evening).push(item);
    }
    const evenings = [...byEvening.keys()].sort();
    const runs = [];
    for (const evening of evenings) {
      const last = runs[runs.length - 1];
      if (last && nextDate(last.evenings[last.evenings.length - 1]) === evening) {
        last.evenings.push(evening);
        last.items.push(...byEvening.get(evening));
      } else {
        runs.push({ evenings: [evening], items: [...byEvening.get(evening)] });
      }
    }
    const singles = runs.filter((run) => run.evenings.length === 1);
    for (const run of runs) {
      if (run.evenings.length > 1) {
        const first = run.items[0];
        const lastItem = run.items[run.items.length - 1];
        cards.push({
          type: 'run',
          key: `${title}-${run.evenings[0]}`,
          title,
          incident: first,
          nights: run.evenings.length,
          fromEvening: run.evenings[0],
          toEvening: run.evenings[run.evenings.length - 1],
          startMs: first.startMs,
          endMs: lastItem.endMs,
          items: run.items,
          sortMs: lastItem.startMs,
        });
      }
    }
    // Three or more scattered nights fold into one row; fewer stay as cards.
    if (singles.length >= 3) {
      cards.push({
        type: 'fold',
        key: `${title}-fold`,
        title,
        incident: singles[0].items[0],
        nights: singles.length,
        evenings: singles.map((run) => run.evenings[0]),
        items: singles.flatMap((run) => run.items),
        sortMs: Math.max(...singles.flatMap((run) => run.items.map((item) => item.startMs))),
      });
    } else {
      for (const run of singles) {
        for (const item of run.items) {
          cards.push({ type: 'single', key: item.id, incident: item, sortMs: item.startMs });
        }
      }
    }
  }
  // Runs and singles newest first; folded rows after them.
  return cards.sort(
    (a, b) => (a.type === 'fold') - (b.type === 'fold') || (b.sortMs || 0) - (a.sortMs || 0),
  );
}

function previousDate(date) {
  return new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

export const describeEvenings = (evenings = []) =>
  evenings.map((evening) => formatEvening(evening)).join(', ');
export const describeRun = (card) =>
  `${formatEvening(card.fromEvening)} → ${formatEvening(card.toEvening)}`;

// The pills above the strip.
export function summarizeIncidents(data = {}, { fromMs, toMs, nowMs = Date.now() } = {}) {
  const incidents = data.incidents || [];
  const device = incidents.filter((incident) => incident.kind === 'device');
  // Time in fault: the union of the device periods inside the window.
  const spans = device
    .map((incident) => clippedSpan(incident, fromMs, toMs, nowMs))
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let faultMs = 0;
  let cursor = -Infinity;
  for (const [start, end] of spans) {
    const from = Math.max(start, cursor);
    if (end > from) faultMs += end - from;
    cursor = Math.max(cursor, end);
  }
  // Every night a fault COVERED, not only the night it started: a fault that
  // stood for three weeks is three weeks of nights (11 Nov: "21d in fault"
  // beside "8 of 30 nights" was a contradiction). A night counts when a fault
  // overlaps its lit hours, 19:00 -> 07:00 MYT.
  const faultEvenings = new Set();
  for (const [start, end] of spans) {
    for (let evening = eveningOf(start); ; evening = nextDate(evening)) {
      const litFrom = Date.parse(`${evening}T19:00:00+08:00`);
      if (litFrom > end) break;
      const litTo = litFrom + 12 * 60 * 60 * 1000;
      if (start < litTo && end > litFrom) faultEvenings.add(evening);
    }
  }
  let longestRun = 0;
  let run = 0;
  let previous = null;
  for (const evening of [...faultEvenings].sort()) {
    run = previous && nextDate(previous) === evening ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
    previous = evening;
  }
  const totalNights = Math.max(1, Math.round((toMs - fromMs) / DAY_MS));
  return {
    incidents: incidents.length,
    faultMs,
    faultNights: faultEvenings.size,
    totalNights,
    longestRun,
    tickets: (data.tickets || []).length,
    reports: (data.field_reports || []).length,
  };
}

// The strip's marks: [{ lane, startMs, endMs, color, label, ref }].
export function buildIncidentLanes(data = {}, { fromMs, toMs, nowMs = Date.now() } = {}) {
  const marks = [];
  for (const incident of data.incidents || []) {
    const [start, end] = clippedSpan(incident, fromMs, toMs, nowMs);
    if (end < fromMs || start > toMs) continue;
    marks.push({
      lane: incident.kind,
      startMs: start,
      endMs: Math.max(end, start),
      color: incidentColor(incident),
      label: incidentTitle(incident),
      ref: incident.id,
    });
  }
  for (const ticket of data.tickets || []) {
    const start = Math.max(msOf(ticket.opened_at) ?? fromMs, fromMs);
    const end = Math.min(msOf(ticket.resolved_at) ?? Math.min(toMs, nowMs), toMs);
    if (end < start) continue;
    marks.push({
      lane: 'ticket',
      startMs: start,
      endMs: end,
      color: INCIDENT_COLORS.ticket,
      label: `Ticket #${ticket.id}${ticket.title ? ` · ${ticket.title}` : ''}`,
      ref: `ticket-${ticket.id}`,
    });
  }
  for (const report of data.field_reports || []) {
    const start = Math.max(msOf(report.opened_at) ?? fromMs, fromMs);
    const end = Math.min(msOf(report.closed_at) ?? Math.min(toMs, nowMs), toMs);
    if (end < start) continue;
    marks.push({
      lane: 'report',
      startMs: start,
      endMs: end,
      color: INCIDENT_COLORS.report,
      label: `Field report · ${String(report.problem_type || '').replace(/_/g, ' ')}`,
      ref: `report-${report.id}`,
    });
  }
  return marks;
}

// The ticket a card refers to, by id, for its second line.
export const ticketById = (data = {}, id) =>
  (data.tickets || []).find((ticket) => String(ticket.id) === String(id)) || null;

// Whether a card lies (partly) inside a selected stretch of the strip.
export function cardWithin(card, selection) {
  if (!selection) return true;
  const items = card.items || [card.incident];
  return items.some((item) => {
    const start = item.startMs ?? msOf(item.started_at);
    const end = item.endMs ?? msOf(item.ended_at) ?? Infinity;
    return start <= selection.toMs && end >= selection.fromMs;
  });
}
