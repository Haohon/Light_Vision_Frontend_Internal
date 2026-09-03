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
