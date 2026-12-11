/*
 * Order for the Statistics page's "Lantern switch-on and early-off evidence"
 * table. The night's lantern list arrives sorted by fault severity (it feeds
 * the classification table too), so the switch-on table's first 250 rows
 * would be whatever faults sort first -- with SELMOS stopped, all "No data". This
 * puts what a switch-on review is for at the top: late, never on, early off,
 * then on time, and lanterns with no readings last.
 */
const RANK = Object.freeze({ late_on: 0, never_on: 1, on_time: 3, no_data: 4 });
const EARLY_OFF_RANK = 2;

export const switchOnRank = (row = {}) => {
  const status = String(row.turn_on_status || 'no_data').toLowerCase();
  const rank = RANK[status] ?? RANK.no_data;
  return row.early_off_at && rank > EARLY_OFF_RANK ? EARLY_OFF_RANK : rank;
};

const time = (value) => {
  const ms = Date.parse(value || '');
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};
const text = (value) => String(value ?? '');

const cache = new WeakMap();

export function sortSwitchOnEvidence(rows = []) {
  if (!Array.isArray(rows)) return [];
  const cached = cache.get(rows);
  if (cached) return cached;
  const sorted = [...rows].sort(
    (a, b) =>
      switchOnRank(a) - switchOnRank(b) ||
      (Number(b.turn_on_delay_minutes) || 0) - (Number(a.turn_on_delay_minutes) || 0) ||
      time(a.early_off_at) - time(b.early_off_at) ||
      text(a.parlimen).localeCompare(text(b.parlimen)) ||
      text(a.group_id).localeCompare(text(b.group_id)) ||
      text(a.lantern_id || a.eui64).localeCompare(text(b.lantern_id || b.eui64)),
  );
  cache.set(rows, sorted);
  return sorted;
}

// "520 with readings" for the table footer.
export const countWithReadings = (rows = []) =>
  rows.filter((row) => Number(row.heartbeat_count || 0) > 0).length;

/*
 * The problems a lantern had that night, in the order the table shows them.
 * One lantern can have two: the RND units on 6 Oct never switched on AND had
 * no power through 05:00-07:00.
 */
export function switchOnProblems(row = {}) {
  const problems = [];
  const status = String(row.turn_on_status || '').toLowerCase();
  if (status === 'late_on') problems.push('late_on');
  if (status === 'never_on') problems.push('never_on');
  if (row.early_off_status === 'early_off' || row.early_off_at) problems.push('early_off');
  return problems;
}

const problemCache = new WeakMap();

// Only the lanterns with a switch-on problem, in the table's order.
export function switchOnProblemRows(rows = []) {
  if (!Array.isArray(rows)) return [];
  const cached = problemCache.get(rows);
  if (cached) return cached;
  const filtered = sortSwitchOnEvidence(rows).filter((row) => switchOnProblems(row).length > 0);
  problemCache.set(rows, filtered);
  return filtered;
}

const MYT_HOUR = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  hour12: false,
  timeZone: 'Asia/Kuala_Lumpur',
});

// An early-off time before 05:00 is when a cut still standing at 05:00
// began -- the lantern was already out (RND TESTING 01-03: since 19:00).
export function isStandingEarlyOff(row = {}) {
  const ms = Date.parse(row.early_off_at || '');
  if (!Number.isFinite(ms)) return false;
  const hour = Number(MYT_HOUR.format(ms));
  return hour < 5 || hour >= 12;
}

// The API sends one first-ON bucket per hour AND classification, so an hour
// holding both on-time and late lanterns came in twice and the chart drew two
// bars for one hour. The chart wants one bar per hour with one number: how
// many lanterns switched on in it. Every night hour 19:00-06:00 is listed, an
// empty one as 0, plus any other hour the data holds (an 18:00 profile), in
// the night's order. The API places each lantern in the hour it switched on as
// classified, so the hours after the grace add up to the Late On card.
const NIGHT_ORDER_START_HOUR = 12;
const DEFAULT_NIGHT_HOURS = [19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6];
const hourLabel = (hour) => `${String(hour).padStart(2, '0')}:00`;
const nightOrder = (hour) => (hour - NIGHT_ORDER_START_HOUR + 24) % 24;

export function mergeSwitchOnTimelineByHour(buckets = []) {
  const counts = new Map(DEFAULT_NIGHT_HOURS.map((hour) => [hour, 0]));
  for (const bucket of Array.isArray(buckets) ? buckets : []) {
    const hour = Number.parseInt(String(bucket?.label ?? ''), 10);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    counts.set(hour, (counts.get(hour) || 0) + (Number(bucket.lanterns) || 0));
  }
  return [...counts.entries()]
    .sort(([a], [b]) => nightOrder(a) - nightOrder(b))
    .map(([hour, lanterns]) => ({ label: hourLabel(hour), lanterns }));
}
