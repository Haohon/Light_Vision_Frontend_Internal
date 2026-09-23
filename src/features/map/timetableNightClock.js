/*
 * The Active Timetable's clock.
 *
 * A heartbeat row carries an instant; the chart's x axis is a night --
 * 18:00 to 18:00 the next day, on MALAYSIA's clock. Turning one into the
 * other is the whole of this module, and it lives apart from the drawer
 * because both halves of it have shipped wrong: the timetable read hours off
 * the browser's clock rather than Asia/Kuala_Lumpur, and it bucketed a
 * two-day history window into hours without first choosing a night, so last
 * night's readings displaced tonight's inside the same hour.
 */

export const NIGHT_WINDOW_START_HOUR = 18;
export const MINUTES_PER_DAY = 24 * 60;
export const NIGHT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const TIMETABLE_WINDOW_START_MIN = NIGHT_WINDOW_START_HOUR * 60;

export const parseHistoryTimestamp = (value) => {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') {
    const milliseconds = value < 1e12 ? value * 1000 : value;
    return Number.isFinite(milliseconds) ? milliseconds : NaN;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return NaN;
  if (/^\d+$/.test(trimmed)) {
    const numeric = Number(trimmed);
    return numeric < 1e12 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : NaN;
};

export const getMalaysiaDateParts = (timestampMs) => {
  if (!Number.isFinite(timestampMs)) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestampMs));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    dateKey: `${values.year}-${values.month}-${values.day}`,
    dateLabel: `${values.day} ${new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(timestampMs))} ${values.year}`,
    timeLabel: `${values.hour}:${values.minute}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
};

const shiftDateKey = (dateKey, days) => {
  const midnight = new Date(`${dateKey}T00:00:00+08:00`).getTime();
  if (!Number.isFinite(midnight)) return dateKey;
  return getMalaysiaDateParts(midnight + days * NIGHT_WINDOW_MS)?.dateKey || dateKey;
};

// A reading before 18:00 belongs to the window that opened the previous evening.
export const getNightKey = (dateParts) => (
  dateParts.hour < NIGHT_WINDOW_START_HOUR
    ? shiftDateKey(dateParts.dateKey, -1)
    : dateParts.dateKey
);

export const toTimetableWindowMinutes = (minutes) => {
  const normalized = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return normalized < TIMETABLE_WINDOW_START_MIN
    ? normalized + MINUTES_PER_DAY
    : normalized;
};

/*
 * Where a reading sits on the timetable's clock: which 18:00-to-18:00 night it
 * belongs to, and how far into that window it is.
 *
 * On MALAYSIA's clock, never the browser's. Every other heartbeat time in this
 * drawer is read through getMalaysiaDateParts, and the timetable used
 * `new Date(ms).getHours()` -- so on any machine not set to Asia/Kuala_Lumpur
 * the amber series slid whole hours against the expected profile beside it and
 * against the electrical chart below it, with nothing on screen to say so.
 *
 * `nightKey` is what keeps one night's readings from being plotted on top of
 * another's: the history window is two days wide, and minutes-of-day alone
 * cannot tell 06:49 tonight from 06:56 last night.
 */
export const getTimetableClock = (value) => {
  const timestampMs = parseHistoryTimestamp(value);
  const dateParts = getMalaysiaDateParts(timestampMs);
  if (!dateParts) return null;
  return {
    timestampMs,
    nightKey: getNightKey(dateParts),
    minutes: toTimetableWindowMinutes((dateParts.hour * 60) + dateParts.minute),
    // Carried onto every point so the legend and the tooltip can name the day
    // a reading is from, and be read straight against the Last Seen line.
    dateLabel: dateParts.dateLabel.replace(/\s\d{4}$/, ''),
  };
};

/*
 * One point per hour, so a 15-minute feed does not put 96 dots on a chart this
 * size. The hour keeps the NEWEST reading in it -- the input is in timestamp
 * order -- which is why this has to run after the night filter and not before:
 * bucketing two nights together let last night's 06:56 win the 06:00 hour over
 * tonight's 06:49, and the chart then labelled it "Latest" while Last Seen
 * above it read 06:49:52. Same clock, same hour, different night.
 */
export const bucketTimetablePointsByHour = (points = [], keyPrefix) => {
  const latestByHour = new Map();
  points.forEach((point) => {
    const hour = Math.floor(point.minutes / 60);
    const existing = latestByHour.get(hour);
    // A stored reading outranks the synthetic live one inside the same hour,
    // so that hour still counts as history when the series is chosen.
    if (existing && point.synthetic && !existing.synthetic) return;
    latestByHour.set(hour, point);
  });

  return Array.from(latestByHour.entries())
    .sort(([hourA], [hourB]) => hourA - hourB)
    .map(([hour, point]) => ({
      ...point,
      key: `${keyPrefix}-${hour}-${point.key}`,
    }));
};

