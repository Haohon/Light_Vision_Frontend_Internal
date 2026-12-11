/*
 * The Field Report timeline (user, 23 Nov 2026, from the "Field report
 * timeline" design): one report's life, as data. Pure: FieldReportTimeline.jsx
 * draws what this returns, and the tests pin it.
 *
 * Sources, all already in the drawer or one indexed request away:
 *   the report        found / recorded / period / latest action / hidden / closed
 *   its history       one line per write (s5-api lantern_field_report_events,
 *                     kept since 23 Nov 2026). An older report has none, so its
 *                     history is rebuilt from the report's own fields and marked
 *                     `derived`: only the latest lifecycle action survives there.
 *   its photos        each with its upload time
 *   the last reading  the card's Last Update
 *   system faults     GET /analytics/lantern-incidents around the found date
 *                     (rule periods, group power loss, late power ON), kept
 *                     from FAULT_HISTORY_FROM
 *
 * It returns
 *   headline   status, type tag and the one figure that matters most
 *   bar        segments and pins on one time axis drawn to scale
 *   findings   what the dates say ("Recorded 892 days after it was found")
 *   events     the list, newest first, each in a filter group
 */
import {
  FIELD_ISSUE_LABELS,
  FIELD_ISSUE_ROW,
  FIELD_REPORT_CLOSED_LABELS,
  FIELD_REPORT_PROBLEM_LABELS,
  INSTALLATION_REPORT_TYPE,
  isFieldIssueReportType,
  isReviewedReportType,
} from '../../api/fieldReports.js';
import {
  formatDuration,
  incidentTag,
  incidentTitle,
} from '../../components/map/lanternDrawer/lanternIncidents.js';

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
// What the rule-event store holds (s5-api lanternIncidents EVENTS_FROM).
export const FAULT_HISTORY_FROM = '2026-08-27';
// How far before the found date the system's faults are looked for.
export const FAULT_LOOKBACK_DAYS = 30;
// The incidents endpoint's longest window (s5-api lanternIncidents MAX_DAYS).
const MAX_FAULT_WINDOW_DAYS = 180;
// A lantern silent for longer than this has stopped reporting (the card's
// Offline threshold).
const SILENT_AFTER_MS = HOUR_MS;
// A photo belongs to the action it was uploaded with when this close in time.
const PHOTO_ATTACH_MS = 30 * MINUTE_MS;

export const TIMELINE_FILTERS = Object.freeze([
  { key: 'all', label: 'All' },
  { key: 'report', label: 'Report' },
  { key: 'readings', label: 'Readings' },
  { key: 'faults', label: 'System faults' },
]);

// What each bar colour means, in the order the legend lists them.
export const SEGMENT_TONES = Object.freeze({
  reporting: 'Reporting',
  silent: 'No readings',
  fault: 'Fault raised by the system',
  pending: 'Not yet in the system',
  period: 'Out of service period',
  extension: 'Extension',
  overdue: 'Past the review date',
  outOfService: 'Out of service',
  decommissioned: 'Decommissioned',
  issue: 'Reported issue open',
  service: 'In service',
});

const MYT = 'Asia/Kuala_Lumpur';
const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: MYT,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const SHORT_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: MYT,
  day: 'numeric',
  month: 'short',
});
const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: MYT, month: 'short' });
const MONTH_YEAR_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: MYT,
  month: 'short',
  year: 'numeric',
});
const TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: MYT,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export const formatTimelineDate = (ms) => DATE_FMT.format(new Date(ms));
export const formatTimelineTime = (ms) => TIME_FMT.format(new Date(ms));

export const msOf = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed =
    value instanceof Date ? value.getTime() : Number.isFinite(value) ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// "47 min", "15 h", "892 days": how long something took, in one unit.
export function spanText(ms) {
  const value = Math.max(0, ms);
  if (value < HOUR_MS) {
    const minutes = Math.max(1, Math.round(value / MINUTE_MS));
    return `${minutes} min`;
  }
  if (value < 2 * DAY_MS) return `${Math.round(value / HOUR_MS)} h`;
  const days = Math.floor(value / DAY_MS);
  return `${days} day${days === 1 ? '' : 's'}`;
}

const wholeDays = (ms) => Math.max(0, Math.floor(ms / DAY_MS));
const daysText = (days) => `${days} day${days === 1 ? '' : 's'}`;

const typeLabel = (type) =>
  FIELD_REPORT_PROBLEM_LABELS[type] || FIELD_ISSUE_LABELS[type] || String(type || 'Report');

export const placeLine = (report = {}) =>
  [report.pole_id ? `Pole ${report.pole_id}` : null, report.jalan, report.parlimen]
    .filter(Boolean)
    .join(' · ');

/*
 * The window the system's faults are fetched for: from FAULT_LOOKBACK_DAYS
 * before the found date (did the system see it first?) to now, or a week past
 * the closing. Never older than the store holds and never longer than the
 * endpoint allows. null when the store holds nothing that far back.
 */
export function faultWindowFor(report = {}, nowMs = Date.now()) {
  const foundMs = msOf(report.found_at) ?? msOf(report.reported_at);
  if (foundMs === null) return null;
  const closedMs = report.status === 'open' ? null : msOf(report.closed_at);
  const historyFromMs = Date.parse(`${FAULT_HISTORY_FROM}T00:00:00+08:00`);
  const fromMs = Math.max(foundMs - FAULT_LOOKBACK_DAYS * DAY_MS, historyFromMs);
  let toMs = closedMs === null ? nowMs : Math.min(nowMs, closedMs + 7 * DAY_MS);
  toMs = Math.min(toMs, fromMs + MAX_FAULT_WINDOW_DAYS * DAY_MS);
  if (!(toMs > fromMs)) return null;
  // The end rounded up to the hour, so the query key (and the request) holds
  // still while the drawer sits open; the start is fixed by the found date.
  return {
    fromMs: Math.floor(fromMs / MINUTE_MS) * MINUTE_MS,
    toMs: Math.ceil(toMs / HOUR_MS) * HOUR_MS,
  };
}

const sameMoment = (a, b) => a !== null && b !== null && Math.abs(a - b) <= 2000;

/*
 * The report's office history, oldest first: the stored lines, plus what the
 * report's own fields say happened that no stored line covers (a report from
 * before 23 Nov 2026, or a step taken before then).
 */
export function reportHistory(report = {}) {
  const stored = (Array.isArray(report.events) ? report.events : [])
    .map((event) => ({
      action: event.action,
      atMs: msOf(event.at),
      byName: event.by_name || null,
      note: event.note || null,
      data: event.data || {},
      derived: false,
    }))
    .filter((event) => event.action && event.atMs !== null);
  const has = (action, atMs) =>
    stored.some(
      (event) => event.action === action && (atMs === undefined || sameMoment(event.atMs, atMs)),
    );
  const derived = [];
  const isInstallation = report.problem_type === INSTALLATION_REPORT_TYPE;
  const recordedMs = msOf(report.reported_at);
  const latest = report.lifecycle_action || null;
  const latestMs = msOf(report.lifecycle_action_at);

  if (recordedMs !== null && !has('reported') && !has('installed')) {
    // Changed since: what it was recorded as is the type before the change,
    // when only one change is known.
    const changedType =
      !stored.length && (latest === 'decommissioned' || latest === 'updated')
        ? report.previous_problem_type
        : null;
    derived.push({
      action: isInstallation ? 'installed' : 'reported',
      atMs: recordedMs,
      byName: report.reported_by_name || null,
      note: report.note || null,
      data: {
        problem_type: changedType || report.problem_type,
        // The first period's end is the report's own only when nothing moved it.
        lifecycle_ends_at:
          changedType || latest === 'extended' ? null : report.lifecycle_ends_at || null,
      },
      derived: true,
    });
  }
  if (latest && latest !== 'installed' && latestMs !== null && !has(latest, latestMs)) {
    const data = { replacement_node_id: report.replacement_node_id || null };
    if (
      latest === 'decommissioned' ||
      latest === 'updated' ||
      latest === 'restored' ||
      latest === 'replaced'
    ) {
      data.from_type = report.previous_problem_type || null;
    }
    if (latest === 'updated') {
      data.to_type = report.problem_type;
      data.to_ends_at = report.lifecycle_ends_at || null;
      data.days = report.lifecycle_days || null;
    }
    if (latest === 'extended') {
      data.to_ends_at = report.lifecycle_ends_at || null;
      data.days = report.lifecycle_days || null;
    }
    derived.push({
      action: latest,
      atMs: latestMs,
      byName: report.lifecycle_action_by_name || null,
      note: report.lifecycle_note || null,
      data,
      derived: true,
    });
  }
  const hiddenMs = msOf(report.hidden_at);
  if (report.hidden_from_map === true && hiddenMs !== null && !has('hidden', hiddenMs)) {
    derived.push({
      action: 'hidden',
      atMs: hiddenMs,
      byName: report.hidden_by_name || null,
      note: null,
      data: {},
      derived: true,
    });
  }
  const closedMs = msOf(report.closed_at);
  if (
    (report.status === 'repaired' || report.status === 'cancelled') &&
    closedMs !== null &&
    !has(report.status)
  ) {
    derived.push({
      action: report.status,
      atMs: closedMs,
      byName: report.closed_by_name || null,
      note: report.close_note || null,
      data: {},
      derived: true,
    });
  }
  const history = [...stored, ...derived].sort((a, b) => a.atMs - b.atMs);
  // Extensions made before the history was kept: counted on the report only.
  const extensions = history.filter((event) => event.action === 'extended');
  const unrecorded = Number(report.extended_count || 0) - extensions.length;
  if (unrecorded > 0 && extensions.length)
    extensions[0].data = { ...extensions[0].data, earlier_unrecorded: unrecorded };
  return history;
}

// The title and detail of one office action.
function describeAction(event, report) {
  const data = event.data || {};
  const by = event.byName ? `By ${event.byName}` : null;
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  const quoted = event.note ? `“${event.note}”` : null;
  const endsMs = msOf(data.to_ends_at);
  switch (event.action) {
    case 'reported': {
      const type = data.problem_type || report.problem_type;
      const isIssue = isFieldIssueReportType(type);
      return {
        title: isIssue ? `Reported: ${typeLabel(type)}` : `Recorded as ${typeLabel(type)}`,
        detail: join(by, quoted),
      };
    }
    case 'installed':
      return {
        title: 'Installation recorded',
        detail: join(
          by,
          data.replacement_node_id || report.replacement_node_id
            ? `New node ${data.replacement_node_id || report.replacement_node_id}`
            : null,
          quoted,
        ),
      };
    case 'extended': {
      const days = Number(data.days) || null;
      const earlier = Number(data.earlier_unrecorded) || 0;
      return {
        title: days ? `Period extended by ${daysText(days)}` : 'Period extended',
        detail: join(
          endsMs !== null ? `Next review ${formatTimelineDate(endsMs)}` : null,
          by,
          quoted,
          earlier
            ? `Extended ${earlier} more time${earlier === 1 ? '' : 's'} before; those dates were not kept`
            : null,
        ),
      };
    }
    case 'decommissioned':
      return {
        title: 'Decommissioned',
        detail: join(data.from_type ? `Was ${typeLabel(data.from_type)}` : null, by, quoted),
      };
    case 'updated':
      return {
        title: `Changed to ${typeLabel(data.to_type || report.problem_type)}`,
        detail: join(
          data.from_type ? `Was ${typeLabel(data.from_type)}` : null,
          endsMs !== null ? `Review ${formatTimelineDate(endsMs)}` : null,
          by,
          quoted,
        ),
      };
    case 'restored':
      return { title: 'Back in service', detail: join(by, quoted) };
    case 'replaced':
      return {
        title: 'Replaced',
        detail: join(
          data.replacement_node_id ? `New node ${data.replacement_node_id}` : null,
          by,
          quoted,
        ),
      };
    case 'repaired':
      return { title: 'Marked as repaired', detail: join(by, quoted) };
    case 'cancelled':
      return { title: 'Closed: wrong lantern', detail: join(by, quoted) };
    case 'hidden':
      return { title: 'Hidden from the live map', detail: by };
    case 'shown':
      return { title: 'Shown on the live map again', detail: by };
    default:
      return { title: event.action, detail: join(by, quoted) };
  }
}

// Which photo kinds go with which action.
const PHOTO_KIND_ACTIONS = Object.freeze({
  report: ['reported', 'installed'],
  repair: ['repaired'],
  review: ['extended', 'decommissioned', 'updated', 'restored', 'replaced'],
});

/*
 * The bar: report phases on one axis. Every segment is [startMs, endMs) with a
 * tone (SEGMENT_TONES); `future` marks the part after now (drawn lighter).
 */
function typeSpans(report, history, startMs, endMs) {
  const changes = history.filter(
    (event) => event.action === 'decommissioned' || event.action === 'updated',
  );
  let opener = history.find((event) => event.action === 'reported' || event.action === 'installed');
  let type = opener?.data?.problem_type || changes[0]?.data?.from_type || report.problem_type;
  const spans = [];
  let cursor = startMs;
  for (const change of changes) {
    if (change.atMs > cursor && change.atMs < endMs) {
      spans.push({ type, startMs: cursor, endMs: change.atMs, opener });
      cursor = change.atMs;
    }
    type =
      change.action === 'decommissioned'
        ? 'decommissioned'
        : change.data?.to_type || report.problem_type;
    opener = change;
  }
  spans.push({ type, startMs: cursor, endMs, opener, last: true });
  return spans;
}

/*
 * A project / accident span: its first period, each extension, and any time
 * past a review date. The open report's last span runs on past now to its
 * review date; any other span stops where it ended.
 */
function periodSegments(span, report, history) {
  const out = [];
  const runsOn = span.last && report.status === 'open';
  const clip = (ms) => (runsOn ? ms : Math.min(ms, span.endMs));
  const extensions = history.filter(
    (event) =>
      event.action === 'extended' &&
      event.atMs >= span.startMs - 1000 &&
      event.atMs <= span.endMs + 1000,
  );
  const lastExtension = extensions[extensions.length - 1] || null;
  const finalEnd = span.last ? msOf(report.lifecycle_ends_at) : null;
  // Where the first period ended: the line that opened it, else the first
  // extension's "from", else back from the report's end by the last extension
  // (approximate: extensions not kept are folded into the first period).
  let periodEnd =
    msOf(span.opener?.data?.lifecycle_ends_at) ??
    msOf(span.opener?.data?.to_ends_at) ??
    msOf(extensions[0]?.data?.from_ends_at) ??
    (lastExtension && finalEnd !== null && Number(lastExtension.data?.days)
      ? finalEnd - Number(lastExtension.data.days) * DAY_MS
      : null) ??
    (extensions.length ? null : finalEnd);
  if (periodEnd !== null)
    out.push({ tone: 'period', startMs: span.startMs, endMs: clip(periodEnd) });
  for (const extension of extensions) {
    const toMs =
      msOf(extension.data?.to_ends_at) ?? (extension === lastExtension ? finalEnd : null);
    if (toMs === null) continue;
    let fromMs = periodEnd ?? span.startMs;
    // Extended after the period had ended: it ran over until then.
    if (periodEnd !== null && extension.atMs > periodEnd) {
      out.push({ tone: 'overdue', startMs: periodEnd, endMs: clip(extension.atMs) });
      fromMs = extension.atMs;
    }
    out.push({ tone: 'extension', startMs: fromMs, endMs: clip(toMs) });
    periodEnd = toMs;
  }
  if (periodEnd === null)
    out.push({ tone: 'outOfService', startMs: span.startMs, endMs: span.endMs });
  else if (span.endMs > periodEnd)
    out.push({ tone: 'overdue', startMs: periodEnd, endMs: span.endMs });
  return out;
}

function axisTicks(startMs, endMs, { open, nowMs }) {
  const span = endMs - startMs;
  const ticks = [];
  const toPct = (ms) => ((ms - startMs) / span) * 100;
  if (span > 75 * DAY_MS) {
    // Month starts on a step that leaves at most five labels: Jan 2025, Jan 2026.
    const months = span / (30.44 * DAY_MS);
    const step = [1, 2, 3, 6, 12].find((size) => months / size <= 5) || 24;
    const local = new Date(startMs + 8 * HOUR_MS);
    let year = local.getUTCFullYear();
    let month = local.getUTCMonth() + 1;
    const roll = () => {
      while (month > 11) {
        month -= 12;
        year += 1;
      }
    };
    roll();
    while (month % Math.min(step, 12) !== 0) {
      month += 1;
      roll();
    }
    for (let guard = 0; guard < 60; guard += 1) {
      const ms = Date.UTC(year, month, 1) - 8 * HOUR_MS;
      if (ms > endMs) break;
      if (ms >= startMs) {
        const withYear = !ticks.length || month === 0 || step >= 12;
        ticks.push({
          ms,
          pct: toPct(ms),
          label: (withYear ? MONTH_YEAR_FMT : MONTH_FMT).format(new Date(ms)),
        });
      }
      month += step;
      roll();
    }
  } else {
    for (let i = 0; i <= 3; i += 1) {
      const ms = startMs + (span * i) / 3;
      ticks.push({ ms, pct: (i / 3) * 100, label: SHORT_DATE_FMT.format(new Date(ms)) });
    }
  }
  // "Today" where today is, when the report is open.
  if (open && nowMs >= startMs && nowMs <= endMs) {
    const pct = toPct(nowMs);
    const kept = ticks.filter((tick) => Math.abs(tick.pct - pct) > 16);
    kept.push({
      ms: nowMs,
      pct,
      label: `Today, ${SHORT_DATE_FMT.format(new Date(nowMs))}`,
      today: true,
    });
    return kept.sort((a, b) => a.pct - b.pct);
  }
  return ticks;
}

// Pins closer than this (% of the axis) share one label: a label is about a
// sixth of the drawer column wide.
const PIN_MERGE_PCT = 18;
function mergePins(pins) {
  const sorted = [...pins].sort((a, b) => a.pct - b.pct);
  const merged = [];
  for (const pin of sorted) {
    const last = merged[merged.length - 1];
    if (last && pin.pct - last.pct < PIN_MERGE_PCT) {
      last.label = `${last.label} · ${pin.label}`;
      last.keys.push(pin.key);
      last.lastMs = pin.ms;
    } else {
      merged.push({ ...pin, keys: [pin.key], lastMs: pin.ms });
    }
  }
  // One date, or the first and last when the merged pins fall on different days.
  return merged.map((pin) => {
    const first = formatTimelineDate(pin.ms);
    const lastDate = formatTimelineDate(pin.lastMs);
    if (first === lastDate) return { ...pin, dateLabel: first };
    const sameYear = first.slice(-4) === lastDate.slice(-4);
    return {
      ...pin,
      dateLabel: `${sameYear ? SHORT_DATE_FMT.format(new Date(pin.ms)) : first} – ${lastDate}`,
    };
  });
}

/*
 * The whole timeline. `faults` is { state: 'off' | 'loading' | 'error' |
 * 'ready', data, window } -- data the lantern-incidents answer.
 */
export function buildFieldReportTimeline({
  report,
  lastReadingMs = null,
  faults = { state: 'off' },
  nowMs = Date.now(),
} = {}) {
  if (!report) return null;
  const isOpen = report.status === 'open';
  const isInstallation = report.problem_type === INSTALLATION_REPORT_TYPE;
  const isIssue = isFieldIssueReportType(report.problem_type);
  const reviewed = isReviewedReportType(report.problem_type);
  const foundMs = msOf(report.found_at) ?? msOf(report.reported_at) ?? nowMs;
  const recordedMs = msOf(report.reported_at) ?? foundMs;
  const closedMs = isOpen ? null : msOf(report.closed_at);
  const endsMs = isOpen ? msOf(report.lifecycle_ends_at) : null;
  const readingMs = Number.isFinite(lastReadingMs) ? lastReadingMs : null;
  const silentNow = readingMs === null || nowMs - readingMs > SILENT_AFTER_MS;
  const history = reportHistory(report);
  const type = typeLabel(report.problem_type);
  const closedLabel = FIELD_REPORT_CLOSED_LABELS[report.status] || 'Closed';
  // An installation is recorded closed AT the installation time: the report's
  // own end is when it was recorded.
  const reportEndMs = isOpen ? nowMs : isInstallation ? recordedMs : (closedMs ?? recordedMs);

  // ---- System faults --------------------------------------------------
  const faultIncidents =
    faults.state === 'ready' && Array.isArray(faults.data?.incidents)
      ? faults.data.incidents
          .map((incident) => ({
            ...incident,
            startMs: msOf(incident.started_at),
            endMs: msOf(incident.ended_at),
          }))
          .filter((incident) => incident.startMs !== null)
      : [];
  const historyFromMs = Date.parse(
    `${faults.data?.data_from?.events || FAULT_HISTORY_FROM}T00:00:00+08:00`,
  );

  // ---- Headline ---------------------------------------------------------
  let figure = null;
  if (isInstallation) {
    figure = { value: spanText(nowMs - foundMs), caption: 'since it was installed' };
  } else if (!isOpen) {
    figure = {
      value: spanText((closedMs ?? nowMs) - foundMs),
      caption: isIssue ? 'open, found to closed' : 'out of service, found to closed',
    };
  } else if (reviewed && endsMs !== null) {
    figure =
      endsMs > nowMs
        ? {
            value: daysText(Math.ceil((endsMs - nowMs) / DAY_MS)),
            caption: `until review · ${formatTimelineDate(endsMs)}`,
          }
        : { value: daysText(wholeDays(nowMs - endsMs)), caption: 'past the review date' };
  } else if (readingMs !== null && silentNow && nowMs - readingMs >= DAY_MS && !isIssue) {
    figure = { value: daysText(wholeDays(nowMs - readingMs)), caption: 'without a reading' };
  } else {
    figure = { value: spanText(nowMs - foundMs), caption: isIssue ? 'open' : 'out of service' };
  }
  const headline = {
    tone: isInstallation ? 'installed' : !isOpen ? 'closed' : isIssue ? 'issue' : 'outOfService',
    title: isInstallation
      ? 'Newly installed'
      : !isOpen
        ? closedLabel
        : isIssue
          ? 'Reported issue'
          : 'Out of service',
    tag: isInstallation ? null : type,
    sub: isInstallation
      ? `Installed ${formatTimelineDate(foundMs)}`
      : !isOpen
        ? `Closed ${formatTimelineDate(closedMs ?? nowMs)}`
        : isIssue
          ? `Counted under ${FIELD_ISSUE_ROW[report.problem_type] || 'its row'}`
          : reviewed
            ? report.review_due
              ? 'Pending review'
              : endsMs !== null
                ? 'Reviewed at the end of its period'
                : ''
            : report.problem_type === 'decommissioned'
              ? 'Permanent, no review date'
              : 'Until someone closes it',
    figure,
  };

  // ---- Bar ----------------------------------------------------------------
  const anchors = [foundMs, recordedMs, reportEndMs];
  if (readingMs !== null) anchors.push(readingMs);
  if (endsMs !== null) anchors.push(endsMs);
  for (const event of history) anchors.push(event.atMs);
  const earlyFault = faultIncidents
    .filter((incident) => incident.kind !== 'warning' && incident.startMs <= foundMs)
    .sort((a, b) => a.startMs - b.startMs)[0];
  if (earlyFault) anchors.push(earlyFault.startMs);
  let axisStart = Math.min(...anchors);
  let axisEnd = Math.max(...anchors, isOpen ? nowMs : -Infinity);
  if (axisEnd - axisStart < 2 * DAY_MS) {
    const mid = (axisStart + axisEnd) / 2;
    axisStart = mid - DAY_MS;
    axisEnd = mid + DAY_MS;
  }
  const rawSpan = axisEnd - axisStart;
  axisStart -= rawSpan * 0.1;
  axisEnd += rawSpan * 0.04;
  const span = axisEnd - axisStart;
  const pct = (ms) => Math.min(100, Math.max(0, ((ms - axisStart) / span) * 100));

  const segments = [];
  const push = (tone, startMs, endMs, extra = {}) => {
    if (!(endMs > startMs)) return;
    segments.push({ tone, label: SEGMENT_TONES[tone], startMs, endMs, ...extra });
  };
  // Before the report: reporting up to the last reading, silent after it.
  if (readingMs !== null) {
    push('reporting', axisStart, Math.min(readingMs, foundMs), { fade: true });
    if (readingMs < foundMs - SILENT_AFTER_MS) push('silent', readingMs, foundMs);
  }
  // The report itself.
  if (isInstallation) {
    push('service', foundMs, axisEnd);
  } else {
    // A period runs from the found date; the other types from it too.
    const spans = typeSpans(report, history, foundMs, reportEndMs);
    for (const typeSpan of spans) {
      if (isFieldIssueReportType(typeSpan.type)) push('issue', typeSpan.startMs, typeSpan.endMs);
      else if (typeSpan.type === 'decommissioned')
        push('decommissioned', typeSpan.startMs, typeSpan.endMs);
      else if (isReviewedReportType(typeSpan.type)) {
        for (const segment of periodSegments(typeSpan, report, history)) {
          push(segment.tone, segment.startMs, segment.endMs);
        }
      } else push('outOfService', typeSpan.startMs, typeSpan.endMs);
    }
    // Found but not yet entered, drawn over the start.
    if (recordedMs - foundMs > HOUR_MS) push('pending', foundMs, recordedMs);
    // Back in service: readings again after the closing.
    if (
      !isOpen &&
      closedMs !== null &&
      report.status !== 'cancelled' &&
      readingMs !== null &&
      readingMs > closedMs
    ) {
      push('service', closedMs, Math.min(axisEnd, readingMs + SILENT_AFTER_MS));
    }
  }
  // The system's faults on top.
  for (const incident of faultIncidents) {
    if (incident.kind === 'warning') continue;
    push(
      'fault',
      Math.max(incident.startMs, axisStart),
      Math.min(incident.endMs ?? nowMs, axisEnd),
      {
        label: SEGMENT_TONES.fault,
        // Its own thin lane under the bar: an out-of-service lantern's fault
        // stays active, and over the bar it would hide the report's phases.
        lane: 'faults',
      },
    );
  }
  // The future part of each segment (an open period's remaining days).
  const drawn = segments
    .map((segment) => ({
      ...segment,
      leftPct: pct(segment.startMs),
      widthPct: Math.max(0.6, pct(segment.endMs) - pct(segment.startMs)),
      future: segment.startMs >= nowMs,
    }))
    .flatMap((segment) => {
      if (segment.future || segment.endMs <= nowMs) return [segment];
      // Split at now: the remaining part lighter.
      const nowPct = pct(nowMs);
      return [
        { ...segment, widthPct: Math.max(0.6, nowPct - segment.leftPct), endMs: nowMs },
        {
          ...segment,
          leftPct: nowPct,
          widthPct: pct(segment.endMs) - nowPct,
          startMs: nowMs,
          future: true,
        },
      ].filter((part) => part.widthPct > 0);
    })
    .map((segment, index) => ({ ...segment, key: `${segment.tone}-${index}` }));

  const pins = [];
  if (readingMs !== null && readingMs >= axisStart && (silentNow || !isOpen)) {
    pins.push({ key: 'reading', pct: pct(readingMs), label: 'Last reading', ms: readingMs });
  }
  pins.push({
    key: 'found',
    pct: pct(foundMs),
    label: isInstallation ? 'Installed' : 'Found',
    ms: foundMs,
  });
  if (recordedMs - foundMs > HOUR_MS || isInstallation) {
    pins.push({ key: 'recorded', pct: pct(recordedMs), label: 'Recorded', ms: recordedMs });
  }
  for (const event of history) {
    if (event.action === 'decommissioned' || event.action === 'updated') {
      pins.push({
        key: `${event.action}-${event.atMs}`,
        pct: pct(event.atMs),
        label: event.action === 'decommissioned' ? 'Decommissioned' : 'Changed',
        ms: event.atMs,
      });
    }
  }
  if (!isOpen && !isInstallation && closedMs !== null) {
    pins.push({ key: 'closed', pct: pct(closedMs), label: closedLabel, ms: closedMs });
  }
  if (endsMs !== null) {
    pins.push({
      key: 'review',
      pct: pct(endsMs),
      label: endsMs > nowMs ? 'Review due' : 'Review was due',
      ms: endsMs,
      flag: true,
    });
  }
  const legend = [...new Set(drawn.map((segment) => segment.tone))]
    .sort((a, b) => Object.keys(SEGMENT_TONES).indexOf(a) - Object.keys(SEGMENT_TONES).indexOf(b))
    .map((tone) => ({ tone, label: SEGMENT_TONES[tone] }));
  const bar = {
    startMs: axisStart,
    endMs: axisEnd,
    nowPct: isOpen ? pct(nowMs) : null,
    rangeLabel: `${MONTH_YEAR_FMT.format(new Date(axisStart))} to ${axisEnd > nowMs + DAY_MS || !isOpen ? MONTH_YEAR_FMT.format(new Date(axisEnd)) : 'today'}`,
    segments: drawn,
    pins: mergePins(pins),
    ticks: axisTicks(axisStart, axisEnd, { open: isOpen, nowMs }),
    legend,
  };

  // ---- Findings -----------------------------------------------------------
  const findings = [];
  const delay = recordedMs - foundMs;
  if (delay >= 0) {
    const what = isInstallation ? 'installed' : 'found';
    findings.push({
      key: 'recorded',
      tone: delay >= DAY_MS ? 'warn' : delay >= HOUR_MS ? 'info' : 'good',
      text: `Recorded ${spanText(delay)} after it was ${what}`,
    });
  }
  if (
    readingMs !== null &&
    Math.abs(readingMs - foundMs) < 2 * MINUTE_MS &&
    silentNow &&
    !isInstallation
  ) {
    findings.push({
      key: 'found-at-reading',
      tone: 'info',
      text: 'Found at the minute of its last reading: check the found date',
    });
  }
  const systemFirst = faultIncidents
    .filter(
      (incident) =>
        incident.kind !== 'warning' &&
        incident.startMs <= foundMs &&
        incident.startMs >= foundMs - FAULT_LOOKBACK_DAYS * DAY_MS,
    )
    .sort((a, b) => a.startMs - b.startMs)[0];
  const faultMatters =
    isIssue || report.problem_type === 'accident' || report.problem_type === 'node_issue';
  if (systemFirst && !isInstallation) {
    findings.push({
      key: 'system-first',
      tone: 'good',
      text: `The system saw it ${spanText(foundMs - systemFirst.startMs)} before the crew (${incidentTitle(systemFirst).toLowerCase()})`,
    });
  } else if (
    faults.state === 'ready' &&
    faultMatters &&
    foundMs - FAULT_LOOKBACK_DAYS * DAY_MS >= historyFromMs
  ) {
    findings.push({
      key: 'system-missed',
      tone: 'warn',
      text: `The system raised no fault in the ${FAULT_LOOKBACK_DAYS} days before it was found`,
    });
  }
  if (isOpen && !isIssue && !isInstallation && readingMs !== null) {
    if (readingMs <= foundMs + HOUR_MS && silentNow) {
      findings.push({ key: 'no-reading', tone: 'info', text: 'No reading since it was found' });
    } else if (!silentNow) {
      findings.push({
        key: 'still-reporting',
        tone: 'info',
        text: 'Still reporting while out of service',
      });
    }
  }
  if (
    !isOpen &&
    closedMs !== null &&
    ['repaired', 'restored', 'replaced'].includes(report.status) &&
    !isInstallation
  ) {
    if (readingMs !== null && readingMs > closedMs) {
      findings.push({
        key: 'working',
        tone: 'good',
        text: 'Readings came back after it was closed',
      });
    } else if (nowMs - closedMs > DAY_MS) {
      findings.push({ key: 'not-working', tone: 'warn', text: 'No reading since it was closed' });
    }
  }
  if (isOpen && reviewed && report.review_due && endsMs !== null) {
    findings.push({
      key: 'overdue',
      tone: 'warn',
      text: `Review overdue by ${daysText(wholeDays(nowMs - endsMs))}`,
    });
  }
  const extendedCount = Number(report.extended_count || 0);
  if (extendedCount > 0 && isOpen) {
    findings.push({
      key: 'extended',
      tone: 'info',
      text: `Extended ${extendedCount} time${extendedCount === 1 ? '' : 's'}`,
    });
  }

  // ---- Events ---------------------------------------------------------------
  const events = [];
  const add = (event) => events.push(event);
  const officeEvents = history.map((event, index) => {
    const { title, detail } = describeAction(event, report);
    return {
      key: `office-${event.action}-${index}`,
      group: 'report',
      kind:
        event.action === 'repaired' || event.action === 'restored' || event.action === 'replaced'
          ? 'closed'
          : event.action === 'hidden' || event.action === 'shown'
            ? 'map'
            : 'office',
      action: event.action,
      atMs: event.atMs,
      title,
      detail,
      derived: event.derived,
      photos: [],
      chip:
        (event.action === 'reported' || event.action === 'installed') && delay >= DAY_MS
          ? `${spanText(delay)} after it was ${isInstallation ? 'installed' : 'found'}`
          : null,
    };
  });
  // Photos go with the action they were uploaded with.
  const loosePhotos = [];
  for (const photo of Array.isArray(report.photos) ? report.photos : []) {
    const atMs = msOf(photo.uploaded_at);
    const actions = PHOTO_KIND_ACTIONS[photo.kind] || [];
    let best = null;
    for (const event of officeEvents) {
      if (!actions.includes(event.action) || atMs === null) continue;
      const gap = Math.abs(event.atMs - atMs);
      if (gap <= PHOTO_ATTACH_MS && (!best || gap < Math.abs(best.atMs - atMs))) best = event;
    }
    if (best) best.photos.push(photo);
    else loosePhotos.push({ ...photo, atMs: atMs ?? recordedMs });
  }
  officeEvents.forEach(add);
  // Loose photos: one line per kind and upload run.
  loosePhotos.sort((a, b) => a.atMs - b.atMs);
  for (const photo of loosePhotos) {
    const last = events[events.length - 1];
    if (
      last?.kind === 'photo' &&
      last.photoKind === photo.kind &&
      photo.atMs - last.atMs <= PHOTO_ATTACH_MS
    ) {
      last.photos.push(photo);
      last.title = `${last.photos.length} photos added`;
      continue;
    }
    add({
      key: `photo-${photo.id}`,
      group: 'report',
      kind: 'photo',
      photoKind: photo.kind,
      atMs: photo.atMs,
      title: 'Photo added',
      detail: [
        photo.kind === 'review'
          ? 'At a review'
          : photo.kind === 'repair'
            ? 'After the repair'
            : 'Of the problem',
        photo.uploaded_by_name ? `By ${photo.uploaded_by_name}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      photos: [photo],
    });
  }
  add({
    key: 'found',
    group: 'report',
    kind: 'site',
    atMs: foundMs,
    title: isInstallation ? 'Installed on site' : 'Found on site',
    detail: placeLine(report) || null,
    photos: [],
  });
  if (isOpen) {
    add({
      key: 'today',
      group: 'report',
      kind: 'today',
      atMs: nowMs,
      title: isIssue ? 'Still open' : 'Still out of service',
      detail: isIssue
        ? `Counted under ${FIELD_ISSUE_ROW[report.problem_type] || 'its row'} until someone closes it`
        : report.problem_type === 'decommissioned'
          ? 'Decommissioned has no end date, so no review is due'
          : reviewed && endsMs !== null
            ? null
            : 'Stays out of service until someone closes it',
      photos: [],
      today: true,
    });
    if (reviewed && endsMs !== null) {
      const upcoming = endsMs > nowMs;
      add({
        key: 'review',
        group: 'report',
        kind: 'review',
        atMs: endsMs,
        upcoming,
        overdue: !upcoming,
        title: upcoming ? 'Review due' : 'Review was due',
        detail: upcoming
          ? `In ${daysText(Math.ceil((endsMs - nowMs) / DAY_MS))} · extend, change, decommission or put back in service`
          : `${daysText(wholeDays(nowMs - endsMs))} ago · waiting for an operator`,
        photos: [],
      });
    }
  }
  if (readingMs !== null) {
    const afterClose = closedMs !== null && readingMs > closedMs;
    add({
      key: 'reading',
      group: 'readings',
      kind: 'reading',
      atMs: readingMs,
      title: silentNow ? 'Last reading from this lantern' : 'Latest reading',
      detail: silentNow
        ? `Nothing received since${afterClose ? '' : closedMs !== null ? '; none after the report was closed' : ''}`
        : afterClose
          ? 'Reporting again after the report was closed'
          : 'Still reporting',
      photos: [],
      tone: afterClose && report.status !== 'cancelled' ? 'good' : null,
    });
  } else {
    add({
      key: 'reading',
      group: 'readings',
      kind: 'reading',
      atMs: axisStart,
      undated: 'No date',
      title: 'No reading on record',
      detail: 'This lantern has not reported to the system',
      photos: [],
    });
  }
  for (const incident of faultIncidents) {
    const ended = incident.endMs;
    const parts = [
      incidentTag(incident),
      ended !== null ? `Cleared after ${formatDuration(ended - incident.startMs)}` : 'Still active',
      incident.episodes > 1 ? `${incident.episodes} periods` : null,
      incident.approximate_start ? 'start time approximate' : null,
    ];
    add({
      key: `fault-${incident.id}`,
      group: 'faults',
      kind: 'fault',
      atMs: incident.startMs,
      title: `System: ${incidentTitle(incident)}`,
      detail: parts.filter(Boolean).join(' · '),
      photos: [],
      faultRow: incident.row,
    });
  }
  // What the faults list can say when it has no line of its own.
  const window = faults.window || null;
  if (faults.state === 'loading') {
    add({
      key: 'faults-note',
      group: 'faults',
      kind: 'fault-note',
      atMs: window?.fromMs ?? axisStart,
      undated: 'Checking',
      title: 'Looking up the faults the system raised…',
      photos: [],
    });
  } else if (faults.state === 'error') {
    add({
      key: 'faults-note',
      group: 'faults',
      kind: 'fault-note',
      atMs: window?.fromMs ?? axisStart,
      undated: 'Unavailable',
      title: 'The system’s faults are unavailable right now',
      photos: [],
    });
  } else if (faults.state === 'off' && !window) {
    add({
      key: 'faults-note',
      group: 'faults',
      kind: 'fault-note',
      atMs: axisStart,
      undated: 'Before',
      title: 'No fault history this far back',
      detail: `The system keeps its faults from ${formatTimelineDate(historyFromMs)}`,
      photos: [],
    });
  } else if (faults.state === 'ready' && !faultIncidents.length && window) {
    add({
      key: 'faults-note',
      group: 'faults',
      kind: 'fault-note',
      atMs: window.fromMs,
      undated: 'From',
      title: 'No fault raised by the system',
      // Cut short by where the store starts: say so, once.
      detail: `${window.fromMs > foundMs - FAULT_LOOKBACK_DAYS * DAY_MS + MINUTE_MS ? `Since ${formatTimelineDate(window.fromMs)}, when the system's fault history starts,` : `${formatTimelineDate(window.fromMs)}`} to ${window.toMs >= nowMs - MINUTE_MS ? 'today' : formatTimelineDate(window.toMs)}`,
      photos: [],
    });
  }
  // Newest first; at the same moment, what happened later in the story first
  // (recorded before found when they share a minute, faults last).
  const rank = {
    today: 0,
    review: 0,
    closed: 1,
    map: 1,
    office: 2,
    photo: 3,
    site: 4,
    reading: 5,
    fault: 6,
    'fault-note': 7,
  };
  events.sort((a, b) => b.atMs - a.atMs || (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9));
  // Upcoming (a review date ahead) above today.
  events.sort((a, b) => Number(Boolean(b.upcoming)) - Number(Boolean(a.upcoming)));

  return { headline, bar, findings: findings.slice(0, 4), events };
}

// The events a filter shows.
export function filterTimelineEvents(events = [], filter = 'all') {
  if (filter === 'all') return events;
  return events.filter((event) => event.group === filter || event.today);
}
