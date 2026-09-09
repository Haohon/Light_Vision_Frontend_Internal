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
export const HISTORICAL_OPERATIONAL_WINDOW_MINUTES = (
  (HISTORICAL_OPERATIONAL_WINDOW_END_HOUR - HISTORICAL_OPERATION_START_HOUR + 24) % 24
) * 60;

// Rail order, not clock order: index 0 is 18:00 of the selected date and the
// list walks forward in real time from there.
export const HISTORICAL_HOURS = Object.freeze(
  Array.from({ length: 24 }, (_, offset) => (HISTORICAL_OPERATION_START_HOUR + offset) % 24)
);

export const HISTORICAL_NIGHT_HOURS = HISTORICAL_HOURS;

/** Minutes from the rail's 18:00 origin for a clock position. */
export const getHistoricalRailOffset = (hour, minute = 0) => (
  ((Number(hour) - HISTORICAL_OPERATION_START_HOUR + 24) % 24) * 60 + (Number(minute) || 0)
);

/** True while the position is inside the 18:00-07:00 lit window. */
export const isWithinOperationalWindow = (hour, minute = 0) => (
  getHistoricalRailOffset(hour, minute) < HISTORICAL_OPERATIONAL_WINDOW_MINUTES
);
export const HISTORICAL_ISSUE_CACHE_VERSION = 'hourly-telemetry-v4';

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

export const getHistoricalHourAtIndex = (index) => (
  HISTORICAL_HOURS[Math.max(0, Math.min(
    HISTORICAL_HOURS.length - 1,
    Number(index) || 0,
  ))]
);

export const getHistoricalNightHourAtIndex = getHistoricalHourAtIndex;

export const getHistoricalPointFaultCount = (point, faultType) => {
  if (!point) return 0;
  if (!faultType || faultType === 'ALL_FAULTS') {
    if (point.all_faults === null || (point.all_faults === undefined && point.total === null)) return null;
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

export const getHistoricalTrendPoint = (trendData, hour) => (
  (Array.isArray(trendData) ? trendData : []).find((point) => Number(point.hour) === Number(hour)) || null
);

/*
|--------------------------------------------------------------------------
| Historical time stepping
|--------------------------------------------------------------------------
| The map snapshot itself is hourly: /analytics/historical-issue-map takes an
| integer `hour` (0-23) and builds a fixed :00:00.000 -> :59:59.999 MYT window.
| The step gap below is therefore a *navigation* granularity — how far one
| press of the prev/next control moves — and every position resolves to the
| hour bucket that contains it (`snapshotHour`).
|--------------------------------------------------------------------------
*/

export const HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES = 60;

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
  const [year, month, day] = String(value || '').split('-').map(Number);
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
  }).formatToParts(date).reduce((acc, part) => {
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
  return value >= HISTORICAL_OPERATION_START_HOUR
    ? operationDate
    : shiftIsoDate(operationDate, 1);
};

/** The `date` parameter to send with `hour` so the API resolves that position. */
export const resolveHistoricalRequestDate = (operationDate, hour) => {
  const value = Number(hour);
  // The API rolls hours 0-6 forward by a day on its own, so those are asked
  // for against the selected date. The daytime tail is not rolled, so it has
  // to be asked for against the following day explicitly.
  return (value >= HISTORICAL_OPERATIONAL_WINDOW_END_HOUR
    && value < HISTORICAL_OPERATION_START_HOUR)
    ? shiftIsoDate(operationDate, 1)
    : operationDate;
};

const MONTHS = Object.freeze([
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]);

/** `07 Sep 2026` from an ISO date, for the rail's readouts. */
export const formatHistoricalDateLabel = (isoDate) => {
  const [year, month, day] = String(isoDate || '').split('-').map(Number);
  if (!year || !month || !day) return '--';
  return `${pad2(day)} ${MONTHS[month - 1]} ${year}`;
};

/** `07 Sep 2026 · 22:15` -- the stamp shown while scrubbing the rail. */
export const formatHistoricalStamp = (operationDate, hour, minute = 0) => (
  `${formatHistoricalDateLabel(resolveHistoricalCalendarDate(operationDate, hour))} · ${pad2(hour)}:${pad2(minute)}`
);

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
export const buildHistoricalTimeSteps = (operationDate, gapMinutes = HISTORICAL_DEFAULT_STEP_MINUTES) => {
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
      // The map snapshot is an hourly bucket on the API side, so every
      // position resolves to the hour that contains it.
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
  const start = new Date(`${operationDate}T${pad2(HISTORICAL_OPERATION_START_HOUR)}:00:00.000+08:00`);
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
  const parsed = Date.parse(
    `${calendarDate}T${pad2(hour)}:${pad2(minute)}:00.000+08:00`
  );
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * The end of the cursor's own window, which is what a position is actually
 * asking about: "22:15" with 15-minute resolution means the state as of 22:29,
 * the same way the hourly view means the state as of :59.
 */
export const getHistoricalCursorWindowEnd = (operationDate, hour, minute = 0, resolutionMinutes = 60) => {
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
  const confirmed = Date.parse(
    properties?.confirmed_at || properties?.sampled_at || ''
  );
  if (!Number.isFinite(confirmed)) return true;
  return confirmed <= cursorEndMs;
};

/*
|--------------------------------------------------------------------------
| Two counts, two questions
|--------------------------------------------------------------------------
| The map and the trend chart answer different questions about the same hour,
| and each endpoint says so in its own `count_semantics` field:
|
|   /historical-issue-map    hourly_standing_confirmed_faults
|   /historical-issue-trend  hourly_discrete_confirmed_outcomes
|
| Measured at 08 Sep 2026 12:00, which is where this surfaced:
|
|   map   -> 5  (4 supply faults + 1 day burner STANDING during the hour;
|                one of them was confirmed at 10:00, two hours earlier)
|   trend -> 1  (the day burner, the only lantern whose 24-hour outcome is
|                ATTRIBUTED to this hour)
|
| Four of those five were confirmed inside hour 12 and still do not appear in
| the trend's hour 12: the trend counts each lantern once per operational day,
| at the hour of its defining outcome, which is what makes its 24-hour total a
| unique-lantern figure rather than a sum of hourly re-confirmations.
|
| So the two can never be reconciled by arithmetic, and forcing them equal
| would break whichever one was changed -- either the map stops showing what
| was actually standing, or the trend starts double-counting lanterns and no
| longer sums to its own headline. What was missing was not a calculation but a
| label: the UI showed 5 next to 1 and left the operator to guess. These are
| the words for each, kept here so the chart, the panel and the tooltip cannot
| drift from the semantics the API declares.
|--------------------------------------------------------------------------
*/
export const HISTORICAL_COUNT_SEMANTICS = Object.freeze({
  STANDING: 'hourly_standing_confirmed_faults',
  DISCRETE: 'hourly_discrete_confirmed_outcomes',
});

export const HISTORICAL_STANDING_LABEL = 'Standing at this hour';
export const HISTORICAL_STANDING_HINT = 'Faults still active during the hour, whenever they were first confirmed';
export const HISTORICAL_DISCRETE_LABEL = 'Newly confirmed this hour';
export const HISTORICAL_DISCRETE_HINT = 'Lanterns whose 24-hour outcome is attributed to this hour, counted once per day';
