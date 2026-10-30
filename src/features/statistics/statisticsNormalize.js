/*
 * The Statistics page's normalisers: names, tokens, overviews, period parameters and continuous night rows.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */
import { asArray } from '../../api/client';
import { uniqueOverviewZones } from '../../utils/overviewZones';
import { KL_PARLIAMENTS, PERIODS } from './statisticsConstants';

const emptyOverview = {
  summary: {},
  zones: [],
  incidents: [],
  points: [],
};

const normalizeName = (value = '') => {
  const cleaned = String(value || '')
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim()
    .toUpperCase();
  const matched = KL_PARLIAMENTS.find((p) => cleaned === p || cleaned.startsWith(p));
  return matched || cleaned;
};
const normalizeToken = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
const normalizeDomain = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
const parseBooleanish = (value) =>
  value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true';
const titleize = (value = '') =>
  String(value || '')
    .replace(/_/g, ' ')
    .replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());

const firstPresent = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== '');

const normalizeOverview = (payload = {}) => ({
  summary: payload.summary || {},
  zones: uniqueOverviewZones(asArray(payload.zones)),
  incidents: asArray(payload.incidents),
  points: asArray(payload.lantern_light_points || payload.points || payload.lanterns),
});

const stateKeyFromDisplayState = (state) => {
  switch (state) {
    case 'ON':
      return 'on';
    case 'DIM':
      return 'dim';
    case 'OFF':
      return 'off';
    case 'CRITICAL':
      return 'critical';
    case 'LANTERN_FAULT':
      return 'faulty';
    case 'SUPPLY_FAULT':
      return 'power_loss';
    case 'DAY_BURNER':
      return 'day_burner';
    case 'NODE_FAULT':
      return 'node_fault';
    case 'SENSOR_FAULT':
      return 'sensor_fault';
    case 'OFFLINE':
    case 'UNKNOWN':
    default:
      return 'offline';
  }
};

const buildPeriodParams = (period, parliament) => {
  const selected = PERIODS.find((item) => item.value === period) || PERIODS[0];
  const params = selected.range === 'night' ? {} : { range: selected.range };
  if (parliament) params.parlimen = parliament;
  return params;
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const dateKeyFromValue = (value) => {
  const key = String(value || '').slice(0, 10);
  return DATE_KEY_PATTERN.test(key) ? key : null;
};

const addDaysToDateKey = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const buildContinuousNightRows = (rows, dayCount) => {
  const byDate = new Map();
  asArray(rows).forEach((row) => {
    const key = dateKeyFromValue(row.date || row.operation_date);
    if (key) byDate.set(key, { ...row, date: key });
  });

  if (!dayCount || !byDate.size) return asArray(rows);

  const latestDate = [...byDate.keys()].sort().at(-1);
  const startDate = addDaysToDateKey(latestDate, -(dayCount - 1));
  if (!startDate) return asArray(rows);

  return Array.from({ length: dayCount }, (_, index) => {
    const date = addDaysToDateKey(startDate, index);
    return (
      byDate.get(date) || {
        date,
        missing_stored_night: true,
        source: 'missing_night_operation_lantern_daily',
      }
    );
  });
};

export {
  addDaysToDateKey,
  buildContinuousNightRows,
  buildPeriodParams,
  dateKeyFromValue,
  emptyOverview,
  firstPresent,
  normalizeDomain,
  normalizeName,
  normalizeOverview,
  normalizeToken,
  parseBooleanish,
  stateKeyFromDisplayState,
  titleize,
};
