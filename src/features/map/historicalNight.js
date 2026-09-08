export const HISTORICAL_HOURS = Object.freeze([
  7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
  19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6,
]);

export const HISTORICAL_NIGHT_HOURS = HISTORICAL_HOURS;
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
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 120, label: '2h' },
]);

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

/**
 * Positions the prev/next control walks, for one operation day (07:00 -> 06:59
 * the next calendar day) at the requested gap. Every position carries the
 * calendar date its clock time falls on, so "today" can be clamped correctly
 * across the midnight boundary.
 */
export const buildHistoricalTimeSteps = (operationDate, gapMinutes = 60) => {
  const gap = Number(gapMinutes) > 0 ? Number(gapMinutes) : 60;
  const steps = [];
  for (let offset = 0; offset < 24 * 60; offset += gap) {
    const totalMinutes = 7 * 60 + offset;
    const hour = Math.floor(totalMinutes / 60) % 24;
    const minute = totalMinutes % 60;
    // Hours before 07:00 belong to the next calendar day of the same
    // operation day.
    const crossesMidnight = totalMinutes >= 24 * 60;
    steps.push({
      hour,
      minute,
      snapshotHour: hour,
      date: crossesMidnight ? shiftIsoDate(operationDate, 1) : operationDate,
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
  const target = ((Number(hour) - 7 + 24) % 24) * 60 + Number(minute || 0);
  let best = 0;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const offset = ((step.hour - 7 + 24) % 24) * 60 + step.minute;
    if (offset <= target) best = index;
    else break;
  }
  return best;
};
