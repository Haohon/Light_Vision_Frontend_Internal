/*
|--------------------------------------------------------------------------
| The historical operational day
|--------------------------------------------------------------------------
| A street-lighting day is not a calendar day. It begins when the lanterns are
| expected to come on and ends 24 hours later, so the whole of one night sits
| in the middle of the rail instead of being split across its two ends.
|
|   18:00 (selected date)  ->  18:00 (next calendar day)
|
| Inside that, 18:00-07:00 is the operational window -- the hours the lanterns
| are meant to be lit, and the hours an operator is reviewing when they open
| this view. 07:00-18:00 is daytime: fully present on the rail, fully
| interactive, and carrying real data (a day burner is only visible there), it
| is simply not where the attention goes by default.
|
| The rail runs in real time order, which is what makes "the night" contiguous:
| evening, past midnight into the next calendar day, then that day's daytime.
|--------------------------------------------------------------------------
*/
export const HISTORICAL_OPERATION_START_HOUR = 18;

// The end of the lit window, and the start of the daytime tail.
export const HISTORICAL_OPERATIONAL_WINDOW_END_HOUR = 7;

export const HISTORICAL_RAIL_MINUTES = 24 * 60;

// Minutes from 18:00 at which the lit window gives way to daytime: 13 hours.
export const HISTORICAL_OPERATIONAL_WINDOW_MINUTES =
  ((HISTORICAL_OPERATIONAL_WINDOW_END_HOUR - HISTORICAL_OPERATION_START_HOUR + 24) % 24) * 60;

// Rail order, not clock order: index 0 is 18:00 of the selected date and the
// list walks forward in real time from there.
export const HISTORICAL_HOURS = Object.freeze(
  Array.from({ length: 24 }, (_, offset) => (HISTORICAL_OPERATION_START_HOUR + offset) % 24),
);

export const HISTORICAL_NIGHT_HOURS = HISTORICAL_HOURS;

/** Minutes from the rail's 18:00 origin for a clock position. */
export const getHistoricalRailOffset = (hour, minute = 0) =>
  ((Number(hour) - HISTORICAL_OPERATION_START_HOUR + 24) % 24) * 60 + (Number(minute) || 0);

/** True while the position is inside the 18:00-07:00 lit window. */
export const isWithinOperationalWindow = (hour, minute = 0) =>
  getHistoricalRailOffset(hour, minute) < HISTORICAL_OPERATIONAL_WINDOW_MINUTES;
export const HISTORICAL_ISSUE_CACHE_VERSION = 'hourly-v2-heartbeat-v5';

const FAULT_COUNT_KEYS = Object.freeze({
  CRITICAL: 'critical',
  BLACKOUT: 'blackout',
  SUPPLY_FAULT: 'supply_fault',
  LANTERN_FAULT: 'lantern_fault',
  DAY_BURNER: 'day_burner',
  SENSOR_FAULT: 'sensor_fault',
  NODE_FAULT: 'node_fault',
  ASSET_FAULT: 'asset_fault',
});

export const getHistoricalHourIndex = (hour) => {
  const num = Number(hour);
  const index = HISTORICAL_HOURS.indexOf(num);
  return index >= 0 ? index : 0;
};

export const getHistoricalNightHourIndex = getHistoricalHourIndex;

export const getHistoricalHourAtIndex = (index) =>
  HISTORICAL_HOURS[Math.max(0, Math.min(HISTORICAL_HOURS.length - 1, Number(index) || 0))];

export const getHistoricalNightHourAtIndex = getHistoricalHourAtIndex;

export const getHistoricalPointFaultCount = (point, faultType) => {
  if (!point) return 0;
  if (!faultType || faultType === 'ALL_FAULTS') {
    if (point.all_faults === null || (point.all_faults === undefined && point.total === null))
      return null;
    const val = point.all_faults ?? point.total;
    if (val === undefined) return 0;
    return Number(val);
  }
  const key = FAULT_COUNT_KEYS[faultType] || String(faultType).toLowerCase();
  const val = point[key];
  if (val === null) return null;
  if (val === undefined) return 0;
  return Number(val);
};

/**
 * Tolerant reader for older cached trend payloads. New historical responses
 * use the fresh-heartbeat series and do not need this carried-forward field.
 */
export const getHistoricalPointNewlyConfirmedCount = (point, faultType) => {
  if (!point) return 0;
  if (!faultType || faultType === 'ALL_FAULTS') {
    const val = point.newly_confirmed;
    if (val === null) return null;
    if (val === undefined) return 0;
    return Number(val);
  }
  const counts = point.newly_confirmed_counts;
  if (!counts) return null;
  const key = FAULT_COUNT_KEYS[faultType] || String(faultType).toLowerCase();
  const val = counts[key];
  if (val === null) return null;
  if (val === undefined) return 0;
  return Number(val);
};

export const getHistoricalTrendPoint = (trendData, hour) =>
  (Array.isArray(trendData) ? trendData : []).find(
    (point) => Number(point.hour) === Number(hour),
  ) || null;

/*
|--------------------------------------------------------------------------
| Historical time stepping
|--------------------------------------------------------------------------
| The step is the window reviewed: a whole hour, or a 15- or 30-minute window
| inside it (user, 23 Oct: "see by 15 minute and 30 minute and 1 hour window
| data change"). The map, the panel and the lantern snapshot are each asked
| for that window -- `hour`, plus `minute` and `span` below an hour
| (historicalWindowParams). Until then every request was a whole hour and the
| 15- and 30-minute steps only moved the cursor. `snapshotHour` is the hour a
| position falls in.
|--------------------------------------------------------------------------
*/

// The window a step reviews, as request parameters: none for a whole hour;
// `minute` (aligned to the span) and `span` for 15 or 30 minutes.
export const historicalWindowParams = (stepMinutes, minute = 0) => {
  const span = Number(stepMinutes);
  if (span !== 15 && span !== 30) return {};
  const start = Math.max(0, Math.min(59, Math.trunc(Number(minute) || 0)));
  return { minute: Math.floor(start / span) * span, span };
};

// Whether a Historical response (historical-area-state) describes the window
// asked for: the API echoes the date, hour, minute, span and area it
// classified. Lets the panel keep a response that differs from the request
// only in whether it carried the lanterns (`points`).
export const historicalResponseDescribesWindow = (data, params) =>
  Boolean(data && params) &&
  data.date === params.date &&
  Number(data.hour) === Number(params.hour) &&
  Number(data.minute ?? 0) === Number(params.minute ?? 0) &&
  Number(data.span ?? 60) === Number(params.span ?? 60) &&
  String(data.parlimen ?? '')
    .trim()
    .toUpperCase() ===
    String(params.parlimen ?? '')
      .trim()
      .toUpperCase();

/**
 * The counts-only request that fills the panel while a window's lanterns are
 * on their way. Only in the city with a row picked (`points`): there the
 * lanterns are every lantern of the city (~40,000), while the counts alone are
 * small and judged ahead on the server. Null where there is none to make.
 */
export const historicalCountsOnlyParams = (params) =>
  params?.points && !params.parlimen
    ? Object.fromEntries(
        Object.entries(params).filter(([key]) => key !== 'points' && key !== 'match'),
      )
    : null;

/*
 * 9 Dec 2026, user: "if i select the lantern fault filter at historical map
 * view, then i scroll fastly for example like 18.00 straight away to 05.00,
 * it is slow ... make it fast and smooth with no wait".
 *
 * The city with a row picked draws only that row's lanterns (hex bars), yet
 * each hour downloaded every lantern of the city: ~620 KB, and a fast drag
 * queued one per hour crossed on the browser's six connections, the panel's
 * small counts waiting behind them. The API now sends only the lanterns
 * matching the picked rows (s5-api historicalPointMatch.js, `match`), a few
 * KB an hour, so the whole night is warmed and a drag reads every hour from
 * the cache.
 */

/**
 * The `match` value for a window's lanterns: the picked rows, sorted, in the
 * city only. An area keeps every lantern: its lantern view draws them all,
 * the picked ones marked. The API sends the lanterns matching ANY token; the
 * website still keeps those matching every section (matchesEveryFilterAxis).
 */
export const historicalPointMatch = (
  filters = [],
  { parliament = null, lanternView = false } = {},
) =>
  !parliament && !lanternView && filters.length ? [...new Set(filters)].sort().join(',') : null;

/**
 * Whether the response held on screen may stand in for `params` while they
 * load: the same area, and lanterns that include the ones asked for -- every
 * lantern, or the same rows. Another row's lanterns would draw the wrong bars.
 */
export const historicalPlaceholderFits = (previousParams, params) =>
  Boolean(previousParams && params) &&
  (previousParams.parlimen ?? null) === (params.parlimen ?? null) &&
  (!previousParams.match || previousParams.match === params.match);

/**
 * Every rail position but `index`, nearest first, the later one first at the
 * same distance (a review mostly moves forward).
 */
export const historicalNightPrefetchOrder = (count, index) => {
  const order = [];
  for (let distance = 1; distance < count; distance += 1) {
    if (index + distance < count) order.push(index + distance);
    if (index - distance >= 0) order.push(index - distance);
  }
  return order;
};

export const HISTORICAL_STEP_OPTIONS = Object.freeze([
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
]);

// Entering the view, and every date change, starts on hourly steps: it is the
// granularity the snapshot itself has, so it is the one where a step always
// changes what is on the map.
export const HISTORICAL_DEFAULT_STEP_MINUTES = 60;

// Rail tick densities. Majors carry a label, the rest are unlabelled marks.
export const HISTORICAL_TICK_MAJOR_MINUTES = 60;
export const HISTORICAL_TICK_MID_MINUTES = 30;
export const HISTORICAL_TICK_MINOR_MINUTES = 15;

export const shiftIsoDate = (value, days) => {
  const [year, month, day] = String(value || '')
    .split('-')
    .map(Number);
  if (!year || !month || !day) return null;
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
};

export const formatMalaysiaDateInput = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(date)
    .reduce((acc, part) => {
      if (part.type !== 'literal') acc[part.type] = part.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const pad2 = (value) => String(value).padStart(2, '0');

/*
|--------------------------------------------------------------------------
| Calendar date resolution
|--------------------------------------------------------------------------
| The rail spans two calendar days, so a position's clock hour alone does not
| say which day it is on. The API resolves (date, hour) with its own rule --
| verified against /analytics/historical-issue-map:
|
|     date=2026-09-07 hour=18  ->  2026-09-07 18:00 MYT
|     date=2026-09-07 hour=02  ->  2026-09-08 02:00 MYT   (0-6 roll forward)
|     date=2026-09-08 hour=07  ->  2026-09-08 07:00 MYT
|
| So the request date is NOT always the date the operator picked. For the
| evening and the small hours it is; for the 07:00-18:00 daytime tail the
| request has to name the following calendar day, because the API would
| otherwise resolve those hours back onto the selected date -- a full 24 hours
| earlier than the position on the rail. That is a silent wrong answer rather
| than an error, which is why both mappings live in one function with one test.
|--------------------------------------------------------------------------
*/

/** Calendar date a rail position actually falls on. */
export const resolveHistoricalCalendarDate = (operationDate, hour) => {
  const value = Number(hour);
  // 18:00-23:00 is the selected evening; everything after midnight is the day after.
  return value >= HISTORICAL_OPERATION_START_HOUR ? operationDate : shiftIsoDate(operationDate, 1);
};

/** The `date` parameter to send with `hour` so the API resolves that position. */
export const resolveHistoricalRequestDate = (operationDate, hour) => {
  const value = Number(hour);
  // The API rolls hours 0-6 forward by a day on its own, so those are asked
  // for against the selected date. The daytime tail is not rolled, so it has
  // to be asked for against the following day explicitly.
  return value >= HISTORICAL_OPERATIONAL_WINDOW_END_HOUR && value < HISTORICAL_OPERATION_START_HOUR
    ? shiftIsoDate(operationDate, 1)
    : operationDate;
};

const MONTHS = Object.freeze([
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]);

/** `07 Sep 2026` from an ISO date, for the rail's readouts. */
export const formatHistoricalDateLabel = (isoDate) => {
  const [year, month, day] = String(isoDate || '')
    .split('-')
    .map(Number);
  if (!year || !month || !day) return '--';
  return `${pad2(day)} ${MONTHS[month - 1]} ${year}`;
};

/** `07 Sep 2026 · 22:15` -- the stamp shown while scrubbing the rail. */
export const formatHistoricalStamp = (operationDate, hour, minute = 0) =>
  `${formatHistoricalDateLabel(resolveHistoricalCalendarDate(operationDate, hour))} · ${pad2(hour)}:${pad2(minute)}`;

/** Clock label for a rail offset, e.g. 780 -> `07:00`. */
export const formatHistoricalOffsetLabel = (offsetMinutes) => {
  const total = HISTORICAL_OPERATION_START_HOUR * 60 + (Number(offsetMinutes) || 0);
  return `${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
};

/** Clock position at a rail offset. */
export const getHistoricalPositionAtOffset = (offsetMinutes) => {
  const clamped = Math.max(0, Math.min(HISTORICAL_RAIL_MINUTES, Number(offsetMinutes) || 0));
  const total = HISTORICAL_OPERATION_START_HOUR * 60 + clamped;
  return { hour: Math.floor(total / 60) % 24, minute: total % 60, offsetMinutes: clamped };
};

/**
 * Positions the prev/next control walks, for one operational day
 * (18:00 -> 18:00 the following day) at the requested gap. Every position
 * carries the calendar date its clock time falls on and the request date the
 * API needs for it, so nothing downstream has to re-derive either.
 */
export const buildHistoricalTimeSteps = (
  operationDate,
  gapMinutes = HISTORICAL_DEFAULT_STEP_MINUTES,
) => {
  const gap = Number(gapMinutes) > 0 ? Number(gapMinutes) : HISTORICAL_DEFAULT_STEP_MINUTES;
  const steps = [];
  // Inclusive of the closing 18:00 so the rail ends on the boundary it names
  // rather than one gap short of it.
  for (let offset = 0; offset <= HISTORICAL_RAIL_MINUTES; offset += gap) {
    const { hour, minute } = getHistoricalPositionAtOffset(offset);
    const isRailEnd = offset === HISTORICAL_RAIL_MINUTES;
    steps.push({
      hour,
      minute,
      offsetMinutes: offset,
      // The hour the position falls in; its minute picks the window inside it.
      snapshotHour: hour,
      // The closing 18:00 is the next day's, not a second copy of the first.
      date: isRailEnd
        ? shiftIsoDate(operationDate, 1)
        : resolveHistoricalCalendarDate(operationDate, hour),
      requestDate: isRailEnd
        ? shiftIsoDate(operationDate, 1)
        : resolveHistoricalRequestDate(operationDate, hour),
      isRailEnd,
      withinOperationalWindow: offset < HISTORICAL_OPERATIONAL_WINDOW_MINUTES,
      label: `${pad2(hour)}:${pad2(minute)}`,
    });
  }
  return steps;
};

/** Index of the latest step that has actually happened yet. */
export const getHistoricalMaxStepIndex = (steps, now = new Date()) => {
  if (!Array.isArray(steps) || !steps.length) return 0;
  let maxIndex = 0;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (!step?.date) break;
    const startsAt = new Date(`${step.date}T${pad2(step.hour)}:${pad2(step.minute)}:00.000+08:00`);
    if (startsAt <= now) maxIndex = index;
    else break;
  }
  return maxIndex;
};

/** Nearest step at or before the given clock position. */
export const findHistoricalStepIndex = (steps, hour, minute = 0) => {
  if (!Array.isArray(steps) || !steps.length) return 0;
  const target = getHistoricalRailOffset(hour, minute);
  let best = 0;
  for (let index = 0; index < steps.length; index += 1) {
    if (steps[index].offsetMinutes <= target) best = index;
    else break;
  }
  return best;
};

/** Latest rail offset that has happened yet, for clamping a drag. */
export const getHistoricalMaxOffset = (operationDate, now = new Date()) => {
  const start = new Date(
    `${operationDate}T${pad2(HISTORICAL_OPERATION_START_HOUR)}:00:00.000+08:00`,
  );
  const elapsed = Math.floor((now.getTime() - start.getTime()) / 60000);
  return Math.max(0, Math.min(HISTORICAL_RAIL_MINUTES, elapsed));
};

/*
|--------------------------------------------------------------------------
| Sub-hour resolution
|--------------------------------------------------------------------------
| The snapshot endpoint only takes an integer hour -- every sub-hour parameter
| tried (minute, window_minutes, granularity, bucket_minutes, interval, from/to)
| is ignored and the window is always :00:00 to :59:59. But the hour's payload
| carries `confirmed_at` per lantern at second precision, which is enough to
| resolve the hour locally without asking for anything new.
|
| The rule has to be cumulative, not a bucket. `count_semantics` on that
| response is `hourly_standing_confirmed_faults`: the set is faults STANDING
| during the hour, not faults that began in it -- for hour 22 of one measured
| night, 1381 of 1682 were confirmed before the hour even started. Selecting
| only the records whose `confirmed_at` falls inside the chosen quarter would
| answer a different question (new confirmations in that quarter) and drop
| those 1381, which is the standing-versus-discrete confusion this map has
| already been fixed for once.
|
| So: standing at T = confirmed at or before T. A fault confirmed at 22:30 is
| correctly absent at 22:15 and present at 22:45, and one confirmed at 19:00 is
| present throughout.
|--------------------------------------------------------------------------
*/

/** The instant a rail position names, as an epoch millisecond value. */
export const getHistoricalCursorTime = (operationDate, hour, minute = 0) => {
  const calendarDate = resolveHistoricalCalendarDate(operationDate, hour);
  const parsed = Date.parse(`${calendarDate}T${pad2(hour)}:${pad2(minute)}:00.000+08:00`);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * The end of the cursor's own window, which is what a position is actually
 * asking about: "22:15" with 15-minute resolution means the state as of 22:29,
 * the same way the hourly view means the state as of :59.
 */
export const getHistoricalCursorWindowEnd = (
  operationDate,
  hour,
  minute = 0,
  resolutionMinutes = 60,
) => {
  const start = getHistoricalCursorTime(operationDate, hour, minute);
  if (start === null) return null;
  const span = Number(resolutionMinutes) > 0 ? Number(resolutionMinutes) : 60;
  // Snap to the containing block so an off-grid cursor still names a whole one.
  const blockStart = start - (start % (span * 60_000));
  return blockStart + span * 60_000 - 1;
};

/**
 * Whether a historical record was already standing at the cursor.
 *
 * A record with no usable `confirmed_at` is KEPT: the hour's payload is the
 * authority on what was standing in it, so an unparseable timestamp must not
 * silently remove a fault from the map.
 */
export const isStandingAtHistoricalCursor = (properties, cursorEndMs) => {
  if (!Number.isFinite(cursorEndMs)) return true;
  const confirmed = Date.parse(properties?.confirmed_at || properties?.sampled_at || '');
  if (!Number.isFinite(confirmed)) return true;
  return confirmed <= cursorEndMs;
};

/*
|--------------------------------------------------------------------------
| What an hour counts
|--------------------------------------------------------------------------
| The trend chart plots the SAME measure the hourly map draws, so a point on
| the chart and the map's count for that hour are the same number. Both
| endpoints declare it in `count_semantics`:
|
|   /historical-issue-map     hourly_v2_standing_or_activated_faults
|   /historical-issue-trend   hourly_v2_standing_or_activated_faults (series)
|                             operation_day_unique_lantern_faults    (day total)
|
| A lantern counts for an hour when the V2 engine activated a fault on it
| inside that hour, OR when it was already carrying an unresolved fault and
| kept reporting inside that hour. The second half is what makes an hour a
| state of the network rather than a list of the hour's new alarms: an R12
| power loss that latched at 19:00 and was still being re-confirmed every 15
| minutes used to appear in the 19:00 bucket and in no bucket after it, so
| 01:00 read as zero critical faults while the lantern's own card read
| "R12 - Power loss - ACTIVE, ongoing since 19:00".
|
| The reporting half is not decoration. A lantern that has gone silent keeps
| its last fault in the event log forever, and counting that would put a fault
| on a map for an hour in which nobody observed anything. So a carried-in
| fault has to be backed by an observation the engine ingested in that hour.
|
| The day total is the UNION of the hours, not their sum: one lantern carrying
| one fault through six hours is one lantern in the headline.
|
| These are the words for each, kept here so the chart, the panel and the
| tooltip cannot drift from the semantics the API declares.
|--------------------------------------------------------------------------
*/
export const HISTORICAL_COUNT_SEMANTICS = Object.freeze({
  V2_STANDING_OR_ACTIVATED: 'hourly_v2_standing_or_activated_faults',
  // Compatibility names for consumers that have not yet migrated.
  V2_HEARTBEAT_CLASSIFIED: 'hourly_v2_standing_or_activated_faults',
  V2_CONFIRMED_STANDING: 'hourly_standing_confirmed_faults',
  FRESH_HEARTBEAT: 'hourly_latest_telemetry_state',
});

export const HISTORICAL_HEARTBEAT_LABEL = 'V2 heartbeat-classified issues';
export const HISTORICAL_HEARTBEAT_HINT =
  'Counts a V2 fault that started in this hour, and one already standing that the lantern was still reporting in this hour. A lantern that went silent carries nothing forward. Raw voltage or SELMOS status labels never create a fault.';

// Compatibility exports for older consumers/tests. The historical screen no
// longer uses these standing/discrete labels; new code should use the
// fresh-heartbeat names above.
export const HISTORICAL_STANDING_LABEL = 'Standing at this hour';
export const HISTORICAL_STANDING_HINT =
  'Legacy standing-fault measure; not used by the historical screen.';
export const HISTORICAL_DISCRETE_LABEL = 'Newly confirmed this hour';
export const HISTORICAL_DISCRETE_HINT =
  'Legacy discrete-confirmation measure; not used by the historical screen.';
