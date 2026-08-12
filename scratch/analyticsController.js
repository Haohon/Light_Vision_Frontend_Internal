import sequelize from '../config/db.js';
import { Op, QueryTypes } from 'sequelize';
import DeviceAlert from '../models/DeviceAlert.js';
import { generateNightOperationDaily } from '../services/nightOperationDailyService.js';
import { getStoredOrLiveSelmosOverviewPoints } from '../services/selmosSyncService.js';
import { isSelmosMergeEnabled } from '../services/selmosService.js';
import { BLACKOUT_CONFIG } from '../services/blackoutClassifier.js';

const MY_TIMEZONE = 'Asia/Kuala_Lumpur';
const DEFAULT_LANTERN_POWER_ON_WATTS = 10;
const DEFAULT_SELMOS_LANTERN_FAULT_MAX_POWER_WATTS = 10;
const DEFAULT_EXPECTED_ON_START_HOUR = 19;
const DEFAULT_EXPECTED_ON_END_HOUR = 7;
const DEFAULT_HIGH_USAGE_KWH_THRESHOLD = 20;
const DEFAULT_LANTERN_RATED_POWER_WATTS = 80;
const DEFAULT_LOW_POWER_RATIO = 0.5;
const DEFAULT_HIGH_POWER_RATIO = 1.25;
const DEFAULT_LOW_VOLTAGE_THRESHOLD = 180;
const DEFAULT_HIGH_VOLTAGE_THRESHOLD = 260;
const DEFAULT_LOW_POWER_FACTOR_THRESHOLD = 0.7;
const DEFAULT_SLA_TARGET_PCT = 95;
const OFFLINE_THRESHOLD_MS = 60 * 60 * 1000;
// A future-dated record cannot prove a lantern is currently online.
const FUTURE_TELEMETRY_TOLERANCE_MS = 0;
const LIVE_HEARTBEAT_FRESH_SECONDS = OFFLINE_THRESHOLD_MS / 1000;
const SWITCH_ON_GRACE_MINUTES = Math.max(0, Number(process.env.NIGHT_SWITCH_ON_GRACE_MINUTES || 120));

function envNumber(name, fallback, min, max) {
  const parsed = Number(process.env[name]);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

const EXPECTED_ON_START_HOUR = envNumber(
  'ANALYTICS_EXPECTED_ON_START_HOUR',
  DEFAULT_EXPECTED_ON_START_HOUR,
  0,
  23.99,
);
const EXPECTED_ON_END_HOUR = envNumber(
  'ANALYTICS_EXPECTED_ON_END_HOUR',
  DEFAULT_EXPECTED_ON_END_HOUR,
  0,
  23.99,
);
const LANTERN_POWER_ON_WATTS = envNumber(
  'ANALYTICS_LANTERN_POWER_ON_WATTS',
  DEFAULT_LANTERN_POWER_ON_WATTS,
  0,
  100000,
);
const SELMOS_LANTERN_FAULT_MAX_POWER_WATTS = envNumber(
  'SELMOS_LANTERN_FAULT_MAX_POWER_WATTS',
  DEFAULT_SELMOS_LANTERN_FAULT_MAX_POWER_WATTS,
  0,
  100000,
);
const HIGH_USAGE_KWH_THRESHOLD = envNumber(
  'ANALYTICS_HIGH_USAGE_KWH_THRESHOLD',
  DEFAULT_HIGH_USAGE_KWH_THRESHOLD,
  0,
  1000000,
);
const LANTERN_RATED_POWER_WATTS = envNumber(
  'ANALYTICS_LANTERN_RATED_POWER_WATTS',
  DEFAULT_LANTERN_RATED_POWER_WATTS,
  1,
  100000,
);
const LOW_POWER_RATIO = envNumber(
  'ANALYTICS_LOW_POWER_RATIO',
  DEFAULT_LOW_POWER_RATIO,
  0,
  10,
);
const HIGH_POWER_RATIO = envNumber(
  'ANALYTICS_HIGH_POWER_RATIO',
  DEFAULT_HIGH_POWER_RATIO,
  0,
  10,
);
const LOW_VOLTAGE_THRESHOLD = envNumber(
  'ANALYTICS_LOW_VOLTAGE_THRESHOLD',
  DEFAULT_LOW_VOLTAGE_THRESHOLD,
  0,
  1000,
);
const HIGH_VOLTAGE_THRESHOLD = envNumber(
  'ANALYTICS_HIGH_VOLTAGE_THRESHOLD',
  DEFAULT_HIGH_VOLTAGE_THRESHOLD,
  0,
  1000,
);
const POWER_LOSS_VOLTAGE_THRESHOLD = envNumber(
  'ANALYTICS_POWER_LOSS_VOLTAGE_THRESHOLD',
  50,
  0,
  100,
);
const LOW_POWER_FACTOR_THRESHOLD = envNumber(
  'ANALYTICS_LOW_POWER_FACTOR_THRESHOLD',
  DEFAULT_LOW_POWER_FACTOR_THRESHOLD,
  0,
  1,
);
const SLA_TARGET_PCT = envNumber(
  'ANALYTICS_SLA_TARGET_PCT',
  DEFAULT_SLA_TARGET_PCT,
  0,
  100,
);

const PROFILE_STAGE_KEYS = ['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'];

function normalizeTargetClass(value) {
  const text = String(value || 'all').trim().toLowerCase().replace(/_/g, '-');
  if (['node-ftd', 'ftd'].includes(text)) return 'node-ftd';
  if (['node-otbr', 'otbr'].includes(text)) return 'node-otbr';
  return 'all';
}

function normalizeParlimenFilter(value) {
  const norm = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm || norm === 'ALL' || norm === 'UNKNOWN') return '';
  return norm;
}

function cleanParliamentName(val) {
  if (!val) return 'Unknown';
  let str = String(val).trim();
  str = str.replace(/^P\.?\s*\d+\s*/i, '').replace(/^PARLIMEN\s+/i, '').trim();
  if (!str) return 'Unknown';
  return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
}

function normalizeText(value) {
  return String(value || '').trim().toUpperCase();
}

function normalizedParlimenSql(expr) {
  return `regexp_replace(
    regexp_replace(
      regexp_replace(upper(btrim(coalesce(${expr}, ''))), '^P\\.?[[:space:]]*[0-9]+[[:space:]]*', ''),
      '^PARLIMEN[[:space:]]+',
      ''
    ),
    '[[:space:]]+',
    ' ',
    'g'
  )`;
}

function parseDateStart(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return new Date(`${text}T00:00:00.000+08:00`);
}

function parseDateEnd(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return new Date(`${text}T23:59:59.999+08:00`);
}

function clampInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const text = String(value || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(text)) return false;
  return null;
}

function clampNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function ratedPowerWatts(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : LANTERN_RATED_POWER_WATTS;
}

function malaysiaDateParts(date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: MY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
}

function malaysiaHourFraction(date = new Date()) {
  const parts = malaysiaDateParts(date);

  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
  return hour + (minute / 60);
}

function malaysiaMinuteOfDay(date = new Date()) {
  const parts = malaysiaDateParts(date);
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
  return (hour * 60) + minute;
}

function isWithinHourWindow(hour, startHour, endHour) {
  if (startHour === endHour) return true;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function isExpectedLanternOn(row = {}, referenceDate = new Date()) {
  const explicit = toBoolean(row.expected_lantern_on ?? row.expected_on ?? row.should_be_on);
  if (explicit !== null) return explicit;
  const expectedState = String(row.lantern_expected_state || '').trim().toUpperCase();
  if (expectedState === 'ON') return true;
  if (expectedState === 'OFF') return false;
  const expectedPwmValue = row.lantern_expected_pwm;
  if (expectedPwmValue !== null && expectedPwmValue !== undefined && String(expectedPwmValue).trim() !== '') {
    const expectedPwm = Number(expectedPwmValue);
    if (Number.isFinite(expectedPwm)) return expectedPwm > 0;
  }

  const hour = malaysiaHourFraction(referenceDate);
  return isWithinHourWindow(hour, EXPECTED_ON_START_HOUR, EXPECTED_ON_END_HOUR);
}

function isLanternOperationWindow(referenceDate = new Date()) {
  const hour = malaysiaHourFraction(referenceDate);
  return isWithinHourWindow(hour, EXPECTED_ON_START_HOUR, EXPECTED_ON_END_HOUR);
}

function stageMinute(stage = {}) {
  const hour = clampNumber(stage.h ?? stage.hour, null, 0, 23);
  const minute = clampNumber(stage.m ?? stage.minute, 0, 0, 59);
  if (hour === null) return null;
  return Math.trunc(hour) * 60 + Math.trunc(minute);
}

function stageDim(stage = {}, fallback = 100) {
  return clampNumber(stage.d ?? stage.dim ?? stage.brightness, fallback, 0, 100);
}

function profileArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function findProfile(profilesRaw, activeProfile) {
  const profiles = profileArray(profilesRaw);
  if (!profiles.length) return null;

  const active = Number(activeProfile);
  const byId = Number.isFinite(active)
    ? profiles.find((profile) => Number(profile?.p_id) === active)
    : null;
  return byId || profiles[0] || null;
}

function profileSegments(profile) {
  if (!profile || typeof profile !== 'object') return [];
  const stages = PROFILE_STAGE_KEYS
    .map((key) => {
      const stage = profile[key];
      const minute = stageMinute(stage);
      if (minute === null) return null;
      return { key, minute, dim: stageDim(stage, key === 't_off' ? 0 : 100) };
    })
    .filter(Boolean);

  const onStage = stages.find((stage) => stage.key === 't_on');
  const offStage = stages.find((stage) => stage.key === 't_off');
  if (!onStage || !offStage) return [];

  const onMinute = onStage.minute;
  const wrapped = stages
    .map((stage) => ({
      ...stage,
      offset: stage.minute >= onMinute ? stage.minute - onMinute : stage.minute + 1440 - onMinute,
    }))
    .sort((a, b) => a.offset - b.offset);

  const offOffset = offStage.minute >= onMinute
    ? offStage.minute - onMinute
    : offStage.minute + 1440 - onMinute;

  return wrapped
    .filter((stage) => stage.key !== 't_off' && stage.offset < offOffset)
    .map((stage, index, list) => {
      const next = list[index + 1];
      return {
        ...stage,
        durationMinutes: Math.max(0, (next ? next.offset : offOffset) - stage.offset),
        onMinute,
        offOffset,
      };
    })
    .filter((stage) => stage.durationMinutes > 0);
}

function profileExpectedForNow(profile, referenceDate = new Date()) {
  const segments = profileSegments(profile);
  if (!segments.length) {
    const expectedOn = isExpectedLanternOn({}, referenceDate);
    return { expectedOn, dim: expectedOn ? 100 : 0 };
  }

  const nowMinute = malaysiaMinuteOfDay(referenceDate);
  const onMinute = segments[0].onMinute;
  const nowOffset = nowMinute >= onMinute ? nowMinute - onMinute : nowMinute + 1440 - onMinute;
  const active = segments.find((segment) =>
    nowOffset >= segment.offset && nowOffset < segment.offset + segment.durationMinutes
  );

  return {
    expectedOn: !!active,
    dim: active ? active.dim : 0,
  };
}

function profileAverageDim(profile) {
  const segments = profileSegments(profile);
  if (!segments.length) return 100;

  const minutes = segments.reduce((sum, segment) => sum + segment.durationMinutes, 0);
  if (minutes <= 0) return 100;
  const weighted = segments.reduce((sum, segment) => sum + (segment.dim * segment.durationMinutes), 0);
  return weighted / minutes;
}

function hoursBetween(from, to) {
  const start = from instanceof Date ? from.getTime() : null;
  const end = to instanceof Date ? to.getTime() : null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return (end - start) / 3600000;
}

function isActualLanternOn(row = {}) {
  const authoritativeState = String(row.lamp_state || '').trim().toLowerCase();
  if (authoritativeState === 'on' || authoritativeState === 'dim') return true;
  if (authoritativeState === 'off' || authoritativeState === 'unknown') return false;
  return toNumber(row.pwr ?? row.power) > LANTERN_POWER_ON_WATTS;
}

function issueDetailFor(row = {}) {
  if (row.issue_status === 'blackout') return 'Expected ON but power/lamp output is missing';
  if (row.issue_status === 'late_on') return 'Expected ON but lantern is still OFF';
  if (row.issue_status === 'power_cut') return row.ack_code || row.heartbeat_status || 'Power cut / AC missing';
  return row.lantern_status || row.ack_code || row.heartbeat_status || 'faulty';
}

function dashboardDateRange(query = {}) {
  const range = String(query.range || 'today').trim().toLowerCase();
  if (range === 'custom') {
    return {
      from: parseDateStart(query.from),
      to: parseDateEnd(query.to),
      range,
    };
  }

  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});

  const todayMy = `${parts.year}-${parts.month}-${parts.day}`;
  const to = parseDateEnd(todayMy);
  const fromDate = parseDateStart(todayMy);

  if (range === '7d') {
    fromDate.setDate(fromDate.getDate() - 6);
  } else if (range === '30d') {
    fromDate.setDate(fromDate.getDate() - 29);
  }

  return { from: fromDate, to, range };
}

function parseDateTime(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function defaultNightOperationWindow(referenceDate = new Date()) {
  const parts = malaysiaDateParts(referenceDate);
  const todayMy = `${parts.year}-${parts.month}-${parts.day}`;
  const to = new Date(`${todayMy}T07:00:00.000+08:00`);
  const from = new Date(new Date(`${todayMy}T19:00:00.000+08:00`).getTime() - 24 * 60 * 60 * 1000);
  return { from, to };
}

function formatMalaysiaDate(date = new Date()) {
  const parts = malaysiaDateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDaysToMalaysiaDate(dateText, days) {
  const base = new Date(`${dateText}T00:00:00.000+08:00`);
  return formatMalaysiaDate(new Date(base.getTime() + (days * 24 * 60 * 60 * 1000)));
}

function nightOperationWindowForDate(dateText) {
  const day = String(dateText || '').trim();
  const previousDay = addDaysToMalaysiaDate(day, -1);
  return {
    from: new Date(`${previousDay}T19:00:00.000+08:00`),
    to: new Date(`${day}T07:00:00.000+08:00`),
  };
}

function nightOperationTrendDates(query = {}) {
  const maxDays = 90;
  const requestedDays = clampInt(query.days, 14, 1, maxDays);
  const fromText = String(query.from || '').trim();
  const toText = String(query.to || '').trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(fromText) && /^\d{4}-\d{2}-\d{2}$/.test(toText)) {
    const dates = [];
    let cursor = fromText;
    while (dates.length < maxDays && cursor <= toText) {
      dates.push(cursor);
      cursor = addDaysToMalaysiaDate(cursor, 1);
    }
    return dates;
  }

  const today = formatMalaysiaDate(new Date());
  const start = addDaysToMalaysiaDate(today, -(requestedDays - 1));
  const dates = [];
  let cursor = start;
  while (dates.length < requestedDays) {
    dates.push(cursor);
    cursor = addDaysToMalaysiaDate(cursor, 1);
  }
  return dates;
}

async function storedNightOperationTrendDates(query = {}) {
  const maxDays = 90;
  const requestedDays = clampInt(query.days, 14, 1, maxDays);
  const fromText = String(query.from || '').trim();
  const toText = String(query.to || '').trim();
  const explicitRange = /^\d{4}-\d{2}-\d{2}$/.test(fromText) && /^\d{4}-\d{2}-\d{2}$/.test(toText);
  const { whereSql, replacements } = makeDailyNightScopeFilter(query, 'd');
  const rangeFilters = [];
  const queryReplacements = { ...replacements, requested_days: requestedDays };

  if (explicitRange) {
    rangeFilters.push('d.operation_date >= :from_date::date');
    rangeFilters.push('d.operation_date <= :to_date::date');
    queryReplacements.from_date = fromText;
    queryReplacements.to_date = toText;
  }

  const rows = await sequelize.query(`
    SELECT operation_date
    FROM (
      SELECT DISTINCT d.operation_date::text AS operation_date
      FROM night_operation_lantern_daily d
      ${whereSql}
        ${rangeFilters.length ? `AND ${rangeFilters.join(' AND ')}` : ''}
      ORDER BY d.operation_date::text DESC
      ${explicitRange ? '' : 'LIMIT :requested_days'}
    ) completed_dates
    ORDER BY operation_date ASC
  `, {
    replacements: queryReplacements,
    type: QueryTypes.SELECT,
  });

  return rows.map((row) => row.operation_date).filter(Boolean);
}

function nightOperationWindow(query = {}) {
  const operationDate = String(query.operation_date || query.operationDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(operationDate)) {
    return nightOperationWindowForDate(operationDate);
  }

  const defaultWindow = defaultNightOperationWindow();
  const days = Number(query.days || query.historicalDays || 0);
  if (days > 0 && !query.from) {
    const to = parseDateTime(query.to) || defaultWindow.to;
    const from = new Date(to.getTime() - (days * 24 * 60 * 60 * 1000));
    return { from, to };
  }
  const from = parseDateTime(query.from) || defaultWindow.from;
  const to = parseDateTime(query.to) || defaultWindow.to;
  return to > from ? { from, to } : defaultWindow;
}

function normalizeAccumulatorPeriod(value) {
  const period = String(value || 'night').trim().toLowerCase();
  if (['night', 'week', 'month', 'year'].includes(period)) return period;
  return 'night';
}

function accumulatorWindow(query = {}, referenceDate = new Date()) {
  const period = normalizeAccumulatorPeriod(query.accumulator_period);
  if (period === 'night') {
    return { ...nightOperationWindow(query), period };
  }

  const parts = malaysiaDateParts(referenceDate);
  const todayMy = `${parts.year}-${parts.month}-${parts.day}`;
  const now = referenceDate;
  let from;

  if (period === 'week') {
    const todayStart = new Date(`${todayMy}T00:00:00.000+08:00`);
    const day = todayStart.getDay();
    const daysSinceMonday = (day + 6) % 7;
    from = new Date(todayStart.getTime() - (daysSinceMonday * 24 * 60 * 60 * 1000));
  } else if (period === 'month') {
    from = new Date(`${parts.year}-${parts.month}-01T00:00:00.000+08:00`);
  } else {
    from = new Date(`${parts.year}-01-01T00:00:00.000+08:00`);
  }

  return { from, to: now, period };
}

function nightOperationFilters(query = {}) {
  const filters = {};
  for (const field of ['parlimen', 'group_id', 'otbr_id', 'lantern_id', 'eui64', 'severity']) {
    if (query[field] !== undefined && query[field] !== null && String(query[field]).trim() !== '') {
      filters[field] = String(query[field]).trim();
    }
  }

  const targetClass = normalizeTargetClass(query.node_class);
  if (targetClass !== 'all') filters.node_class = targetClass;
  if (query.q) filters.q = String(query.q).trim();

  return filters;
}

function makeNightOperationNodeFilter(query = {}) {
  const base = makeLanternOperationNodeFilter(query);
  const filters = [];
  const replacements = { ...base.replacements };

  if (base.whereSql) {
    filters.push(base.whereSql.replace(/^WHERE\s+/i, ''));
  }

  if (query.lantern_id) {
    filters.push("upper(coalesce(c.lantern_id, '')) = :lantern_id");
    replacements.lantern_id = String(query.lantern_id).trim().toUpperCase();
  }

  if (query.eui64) {
    filters.push("upper(coalesce(c.eui64, c.node_id, '')) = :eui64");
    replacements.eui64 = String(query.eui64).trim().toUpperCase();
  }

  return {
    whereSql: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    replacements,
  };
}

function makeParlimenFilter(query = {}, sqlExpr = 'parlimen') {
  const parlimen = normalizeParlimenFilter(query.parlimen);
  if (!parlimen) {
    return { sql: '', replacements: {} };
  }

  return {
    sql: `${normalizedParlimenSql(sqlExpr)} = :parlimen`,
    replacements: { parlimen },
  };
}

function makeAnalyticsNodeFilter(query = {}) {
  const filters = [];
  const replacements = {};
  const parlimenFilter = makeParlimenFilter(query, 'parlimen');

  if (parlimenFilter.sql) {
    filters.push(parlimenFilter.sql);
    Object.assign(replacements, parlimenFilter.replacements);
  }

  const targetClass = normalizeTargetClass(query.node_class);
  if (targetClass !== 'all') {
    filters.push('node_class = :node_class');
    replacements.node_class = targetClass;
  }

  if (query.group_id) {
    filters.push("coalesce(group_id, '') = :group_id");
    replacements.group_id = String(query.group_id).trim();
  }

  if (query.otbr_id) {
    filters.push("coalesce(otbr_id, '') = :otbr_id");
    replacements.otbr_id = String(query.otbr_id).trim();
  }

  if (/^LF-0[1-5]$/i.test(String(query.fault_code || '').trim())) {
    filters.push('upper(coalesce(lantern_fault_code, \'\')) = :fault_code');
    replacements.fault_code = String(query.fault_code).trim().toUpperCase();
  }

  if (['ACTIVE', 'NORMAL', 'RESOLVED'].includes(String(query.power_loss_status || '').trim().toUpperCase())) {
    filters.push('upper(coalesce(power_loss_status, \'\')) = :power_loss_status');
    replacements.power_loss_status = String(query.power_loss_status).trim().toUpperCase();
  }
  if (['ACTIVE', 'NORMAL', 'RESOLVED'].includes(String(query.blackout_status || '').trim().toUpperCase())) {
    filters.push('upper(coalesce(blackout_status, \'\')) = :blackout_status');
    replacements.blackout_status = String(query.blackout_status).trim().toUpperCase();
  }

  if (query.q) {
    filters.push(`(
      upper(coalesce(lantern_id, '')) LIKE :q OR
      upper(coalesce(eui64, '')) LIKE :q OR
      upper(coalesce(node_id, '')) LIKE :q OR
      upper(coalesce(otbr_id, '')) LIKE :q
    )`);
    replacements.q = `%${String(query.q).trim().toUpperCase()}%`;
  }

  return {
    whereSql: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    replacements,
  };
}

function makeLanternOperationNodeFilter(query = {}) {
  const filters = [];
  const replacements = {};
  const parlimen = normalizeParlimenFilter(query.parlimen);

  if (parlimen) {
    filters.push(`${normalizedParlimenSql('c.parlimen')} = :parlimen`);
    replacements.parlimen = parlimen;
  }

  const targetClass = normalizeTargetClass(query.node_class);
  if (targetClass !== 'all') {
    filters.push('c.node_class = :node_class');
    replacements.node_class = targetClass;
  }

  if (query.group_id) {
    filters.push("coalesce(c.group_id, '') = :group_id");
    replacements.group_id = String(query.group_id).trim();
  }

  if (query.otbr_id) {
    filters.push("coalesce(c.otbr_id, '') = :otbr_id");
    replacements.otbr_id = String(query.otbr_id).trim();
  }

  if (/^LF-0[1-5]$/i.test(String(query.fault_code || '').trim())) {
    filters.push('upper(coalesce(c.lantern_fault_code, \'\')) = :fault_code');
    replacements.fault_code = String(query.fault_code).trim().toUpperCase();
  }

  if (['ACTIVE', 'NORMAL', 'RESOLVED'].includes(String(query.power_loss_status || '').trim().toUpperCase())) {
    filters.push('upper(coalesce(c.power_loss_status, \'\')) = :power_loss_status');
    replacements.power_loss_status = String(query.power_loss_status).trim().toUpperCase();
  }
  if (['ACTIVE', 'NORMAL', 'RESOLVED'].includes(String(query.blackout_status || '').trim().toUpperCase())) {
    filters.push('upper(coalesce(c.blackout_status, \'\')) = :blackout_status');
    replacements.blackout_status = String(query.blackout_status).trim().toUpperCase();
  }

  if (query.q) {
    filters.push(`(
      upper(coalesce(c.lantern_id, '')) LIKE :q OR
      upper(coalesce(c.eui64, '')) LIKE :q OR
      upper(coalesce(c.node_id, '')) LIKE :q OR
      upper(coalesce(c.otbr_id, '')) LIKE :q
    )`);
    replacements.q = `%${String(query.q).trim().toUpperCase()}%`;
  }

  return {
    whereSql: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    replacements,
  };
}

const ANALYTICS_NODES_CTE = `
  WITH device_nodes AS (
    SELECT
      coalesce(
        nullif(btrim(d.lantern_id), ''),
        nullif(btrim(d.eui64), ''),
        nullif(btrim(d.node_id), '')
      ) AS identity_key,
      d.lantern_id,
      d.eui64,
      d.node_id,
      d.group_id,
      d.otbr_id,
      d.lat,
      d.lon,
      coalesce(o.parlimen, '') AS parlimen,
      coalesce(nullif(btrim(d.group_id), ''), 'UNKNOWN') AS jalan,
      lower(coalesce(h.status, h.ack_code, '')) AS heartbeat_status,
      lower(coalesce(h.ack_code, h.status, '')) AS ack_code,
      h.brightness,
      h.pwr,
      h.vrms,
      h.irms,
      h.pf,
      h.lantern_status,
      h.lantern_fault,
      h.lantern_fault_code,
      h.lantern_fault_label,
      h.lantern_fault_status,
      h.lantern_expected_pwm,
      h.lantern_expected_state,
      h.lantern_actual_state,
      h.availability_status,
      h.lantern_fault_reason,
      h.mains_status,
      h.power_loss_status,
      h.power_loss_reason,
      h.blackout_status,
      h.blackout_group_id,
      h.blackout_incident_id,
      h.reported_time,
      h.ts_ms,
      h.auto_profile,
      h.control_profile,
      ia.rated_power_w,
      'node-ftd' AS node_class
    FROM devices d
    LEFT JOIN latest_heartbeats h
      ON (
        upper(h.node_id) = upper(coalesce(d.node_id, ''))
        OR upper(h.node_id) = upper(coalesce(d.eui64, ''))
      )
    LEFT JOIN otbrs o ON o.otbr_id = d.otbr_id
    LEFT JOIN LATERAL (
      SELECT rated_power_w
      FROM inventory_assets ia
      WHERE ia.asset_type = 'lantern'
        AND ia.status = 'installed'
        AND (
          upper(ia.lantern_id) = upper(coalesce(d.lantern_id, ''))
          OR upper(ia.eui64) = upper(coalesce(d.eui64, ''))
        )
      ORDER BY ia."updatedAt" DESC NULLS LAST, ia.id DESC
      LIMIT 1
    ) ia ON true
  ),
  otbr_nodes AS (
    SELECT
      coalesce(
        nullif(btrim(o.lantern_id), ''),
        nullif(btrim(o.eui64), ''),
        nullif(btrim(o.otbr_id), '')
      ) AS identity_key,
      o.lantern_id,
      o.eui64,
      o.eui64 AS node_id,
      o.group_id,
      o.otbr_id,
      o.lat,
      o.lon,
      coalesce(o.parlimen, '') AS parlimen,
      coalesce(nullif(btrim(o.group_id), ''), 'UNKNOWN') AS jalan,
      lower(coalesce(h.status, h.ack_code, o.dataset->'last_self_heartbeat'->>'status', '')) AS heartbeat_status,
      lower(coalesce(h.ack_code, h.status, o.dataset->'last_self_heartbeat'->>'ack_code', '')) AS ack_code,
      coalesce(h.brightness, nullif(o.dataset->'last_self_heartbeat'->>'brightness', '')::integer) AS brightness,
      coalesce(h.pwr, nullif(o.dataset->'last_self_heartbeat'->>'pwr', '')::double precision) AS pwr,
      coalesce(h.vrms, nullif(o.dataset->'last_self_heartbeat'->>'vrms', '')::double precision) AS vrms,
      coalesce(h.irms, nullif(o.dataset->'last_self_heartbeat'->>'irms', '')::double precision) AS irms,
      coalesce(h.pf, nullif(o.dataset->'last_self_heartbeat'->>'pf', '')::double precision) AS pf,
      coalesce(h.lantern_status, o.dataset->'last_self_heartbeat'->>'lantern_status') AS lantern_status,
      coalesce(h.lantern_fault, nullif(o.dataset->'last_self_heartbeat'->>'lantern_fault', '')::integer, 0)::integer AS lantern_fault,
      coalesce(h.lantern_fault_code, o.dataset->'last_self_heartbeat'->>'lantern_fault_code') AS lantern_fault_code,
      coalesce(h.lantern_fault_label, o.dataset->'last_self_heartbeat'->>'lantern_fault_label') AS lantern_fault_label,
      coalesce(h.lantern_fault_status, o.dataset->'last_self_heartbeat'->>'lantern_fault_status') AS lantern_fault_status,
      coalesce(h.lantern_expected_pwm, nullif(o.dataset->'last_self_heartbeat'->>'lantern_expected_pwm', '')::double precision) AS lantern_expected_pwm,
      coalesce(h.lantern_expected_state, o.dataset->'last_self_heartbeat'->>'lantern_expected_state') AS lantern_expected_state,
      coalesce(h.lantern_actual_state, o.dataset->'last_self_heartbeat'->>'lantern_actual_state') AS lantern_actual_state,
      coalesce(h.availability_status, o.dataset->'last_self_heartbeat'->>'availability_status') AS availability_status,
      coalesce(h.lantern_fault_reason, o.dataset->'last_self_heartbeat'->>'lantern_fault_reason') AS lantern_fault_reason,
      coalesce(h.mains_status, o.dataset->'last_self_heartbeat'->>'mains_status') AS mains_status,
      coalesce(h.power_loss_status, o.dataset->'last_self_heartbeat'->>'power_loss_status') AS power_loss_status,
      coalesce(h.power_loss_reason, o.dataset->'last_self_heartbeat'->>'power_loss_reason') AS power_loss_reason,
      coalesce(h.blackout_status, o.dataset->'last_self_heartbeat'->>'blackout_status') AS blackout_status,
      coalesce(h.blackout_group_id, o.dataset->'last_self_heartbeat'->>'blackout_group_id') AS blackout_group_id,
      coalesce(h.blackout_incident_id, o.dataset->'last_self_heartbeat'->>'blackout_incident_id') AS blackout_incident_id,
      coalesce(h.reported_time, o.last_seen_at::text) AS reported_time,
      coalesce(
        h.ts_ms,
        CASE WHEN o.last_seen_at IS NULL THEN NULL ELSE (extract(epoch from o.last_seen_at) * 1000)::bigint END
      ) AS ts_ms,
      coalesce(h.auto_profile, nullif(o.dataset->'last_self_heartbeat'->>'auto_profile', '')::integer) AS auto_profile,
      coalesce(h.control_profile, o.dataset->'last_self_heartbeat'->>'control_profile') AS control_profile,
      ia.rated_power_w,
      'node-otbr' AS node_class
    FROM otbrs o
    LEFT JOIN latest_heartbeats h
      ON (
        upper(h.node_id) = upper(coalesce(o.eui64, ''))
        OR upper(h.node_id) = upper(coalesce(o.otbr_id, ''))
      )
    LEFT JOIN LATERAL (
      SELECT rated_power_w
      FROM inventory_assets ia
      WHERE ia.asset_type = 'lantern'
        AND ia.status = 'installed'
        AND (
          upper(ia.lantern_id) = upper(coalesce(o.lantern_id, ''))
          OR upper(ia.eui64) = upper(coalesce(o.eui64, ''))
        )
      ORDER BY ia."updatedAt" DESC NULLS LAST, ia.id DESC
      LIMIT 1
    ) ia ON true
    WHERE o.otbr_type = 'NODE_OTBR'
  ),
  all_nodes AS (
    SELECT * FROM device_nodes WHERE identity_key IS NOT NULL
    UNION ALL
    SELECT * FROM otbr_nodes WHERE identity_key IS NOT NULL
  ),
  ranked_nodes AS (
    SELECT
      all_nodes.*,
      row_number() OVER (
        PARTITION BY identity_key
        ORDER BY ts_ms DESC NULLS LAST, reported_time DESC NULLS LAST, eui64 DESC NULLS LAST, node_id DESC NULLS LAST
      ) AS identity_rank
    FROM all_nodes
  ),
  classified AS (
    SELECT
      identity_key,
      lantern_id,
      eui64,
      node_id,
      group_id,
      otbr_id,
      lat,
      lon,
      parlimen,
      jalan,
      heartbeat_status,
      ack_code,
      brightness,
      pwr,
      vrms,
      irms,
      pf,
      lantern_status,
      lantern_fault,
      lantern_fault_code,
      lantern_fault_label,
      lantern_fault_status,
      lantern_expected_pwm,
      lantern_expected_state,
      lantern_actual_state,
      availability_status,
      lantern_fault_reason,
      mains_status,
      power_loss_status,
      power_loss_reason,
      blackout_status,
      blackout_group_id,
      blackout_incident_id,
      reported_time,
      ts_ms,
      auto_profile,
      control_profile,
      rated_power_w,
      node_class,
      (
        ts_ms IS NOT NULL OR
        reported_time IS NOT NULL OR
        brightness IS NOT NULL OR
        pwr IS NOT NULL OR
        lantern_status IS NOT NULL OR
        ack_code IS NOT NULL OR
        heartbeat_status IS NOT NULL
      ) AS has_lantern_data,
      (
        upper(coalesce(power_loss_status, '')) = 'ACTIVE'
        OR upper(coalesce(mains_status, '')) IN ('UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING')
        OR upper(coalesce(ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
        OR upper(coalesce(heartbeat_status, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
        OR (
          vrms IS NOT NULL
          AND coalesce(vrms, 0)::numeric < ${POWER_LOSS_VOLTAGE_THRESHOLD}
        )
      ) AS is_powercut,
      upper(coalesce(blackout_status, '')) = 'ACTIVE' AS is_blackout,
      (
        NOT (
          upper(coalesce(power_loss_status, '')) = 'ACTIVE'
          OR upper(coalesce(mains_status, '')) IN ('UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(heartbeat_status, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR (
            vrms IS NOT NULL
            AND coalesce(vrms, 0)::numeric < ${POWER_LOSS_VOLTAGE_THRESHOLD}
          )
        )
        AND vrms IS NOT NULL
        AND coalesce(vrms, 0)::numeric > 0
        AND (
          coalesce(vrms, 0)::numeric < ${LOW_VOLTAGE_THRESHOLD}
          OR coalesce(vrms, 0)::numeric > ${HIGH_VOLTAGE_THRESHOLD}
        )
      ) AS is_supply_fault,
      (
        NOT (
          upper(coalesce(power_loss_status, '')) = 'ACTIVE'
          OR upper(coalesce(mains_status, '')) IN ('UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(heartbeat_status, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR (
            vrms IS NOT NULL
            AND coalesce(vrms, 0)::numeric < ${POWER_LOSS_VOLTAGE_THRESHOLD}
          )
        )
        AND NOT (
          vrms IS NOT NULL
          AND coalesce(vrms, 0)::numeric > 0
          AND (
            coalesce(vrms, 0)::numeric < ${LOW_VOLTAGE_THRESHOLD}
            OR coalesce(vrms, 0)::numeric > ${HIGH_VOLTAGE_THRESHOLD}
          )
        )
        AND coalesce(brightness, 0)::numeric >= 100
        AND pwr IS NOT NULL
        AND coalesce(pwr, 0)::numeric < ${LANTERN_POWER_ON_WATTS}
      ) AS is_faulty,
      (
        NOT (
          upper(coalesce(power_loss_status, '')) = 'ACTIVE'
          OR upper(coalesce(mains_status, '')) IN ('UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR upper(coalesce(heartbeat_status, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
          OR (
            vrms IS NOT NULL
            AND coalesce(vrms, 0)::numeric < ${POWER_LOSS_VOLTAGE_THRESHOLD}
          )
        )
        AND NOT (
          vrms IS NOT NULL
          AND coalesce(vrms, 0)::numeric > 0
          AND (
            coalesce(vrms, 0)::numeric < ${LOW_VOLTAGE_THRESHOLD}
            OR coalesce(vrms, 0)::numeric > ${HIGH_VOLTAGE_THRESHOLD}
          )
        )
        AND NOT (
          coalesce(brightness, 0)::numeric >= 100
          AND pwr IS NOT NULL
          AND coalesce(pwr, 0)::numeric < ${LANTERN_POWER_ON_WATTS}
        )
        AND coalesce(pwr, 0)::numeric > ${LANTERN_POWER_ON_WATTS}
      ) AS is_lantern_on
    FROM ranked_nodes
    WHERE identity_rank = 1
  )
`;

function normalizeSummaryRows(rows = []) {
  return rows.map((row) => ({
    ...row,
    total: toNumber(row.total),
    lantern_on: toNumber(row.lantern_on),
    lantern_off: toNumber(row.lantern_off),
    faulty: toNumber(row.faulty),
    power_cut_events: toNumber(row.power_cut_events),
    lantern_late_on: toNumber(row.lantern_late_on),
    lantern_blackout: toNumber(row.lantern_blackout),
    missing_reports: toNumber(row.missing_reports),
    zero_usage_count: toNumber(row.zero_usage_count),
    abnormal_usage_count: toNumber(row.abnormal_usage_count),
    kwh: toNumber(row.kwh),
    period_kwh: toNumber(row.period_kwh ?? row.kwh),
    night_kwh: toNumber(row.night_kwh),
  }));
}

function latestUpdateIso(row = {}) {
  const ms = latestUpdateMs(row);
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
  return row.reported_time || null;
}

function latestUpdateMs(row = {}) {
  const ts = Number(row.ts_ms);
  if (Number.isFinite(ts) && ts > 0) return ts > 1e12 ? ts : Math.round(ts * 1000);
  const parsed = Date.parse(row.reported_time || '');
  return Number.isNaN(parsed) ? null : parsed;
}

function heartbeatAgeSecondsForRow(row = {}, nowMs = Date.now()) {
  const updateMs = latestUpdateMs(row);
  if (!isUsableObservationTime(updateMs, nowMs)) return null;
  return Math.max(0, Math.floor((nowMs - updateMs) / 1000));
}

function isUsableObservationTime(updateMs, nowMs = Date.now()) {
  return Number.isFinite(updateMs) && updateMs <= nowMs + FUTURE_TELEMETRY_TOLERANCE_MS;
}

function isFreshObservationTime(updateMs, nowMs = Date.now()) {
  return isUsableObservationTime(updateMs, nowMs)
    && Math.max(0, nowMs - updateMs) < OFFLINE_THRESHOLD_MS;
}

function currentStateForLanternRow(row = {}, state = classifyLanternVisualizationRow(row), nowMs = Date.now()) {
  const brightness = Math.max(0, Math.min(100, toNumber(row.brightness)));

  if (!state.online || !isFreshObservationTime(latestUpdateMs(row), nowMs)) return 'offline';
  if (state.blackout) return 'blackout';
  if (state.powerCut) return 'power_loss';
  if (state.supplyFault) return 'supply_fault';
  if (state.faulty) return 'faulty';
  if (state.actualOn && brightness > 0 && brightness < 100) return 'dim';
  if (state.actualOn) return 'on';
  return 'off';
}

export function classifyLanternVisualizationRow(row = {}, referenceDate = new Date()) {
  const hasData = row.has_lantern_data === true;
  const detectedPowerCut = toBoolean(row.is_powercut) === true;
  const persistedBlackout = toBoolean(row.is_blackout) === true;
  const detectedSupplyFault = toBoolean(row.is_supply_fault) === true;
  const detectedLanternFault = toBoolean(row.is_faulty) === true;
  const expectedOn = hasData && isExpectedLanternOn(row, referenceDate);
  const actualOn = hasData && isActualLanternOn(row);
  const updateMs = latestUpdateMs(row);
  const online = hasData && isFreshObservationTime(updateMs, referenceDate.getTime());
  const powerCut = online && detectedPowerCut;
  const supplyFault = online && !powerCut && detectedSupplyFault;
  const faulty = online && !powerCut && !supplyFault && detectedLanternFault;
  const blackout = online && expectedOn && persistedBlackout;
  const lateOn = online && expectedOn && !actualOn && !powerCut && !supplyFault && !faulty;
  const dayBurning = online && !expectedOn && actualOn && !powerCut && !supplyFault && !faulty;

  let issueStatus = null;
  if (blackout) issueStatus = 'blackout';
  else if (powerCut) issueStatus = 'power_loss';
  else if (supplyFault) issueStatus = 'supply_fault';
  else if (faulty) issueStatus = 'faulty';
  else if (dayBurning) issueStatus = 'day_burning';

  let lampState = 'off';
  if (!online) lampState = 'unknown';
  else if (powerCut || supplyFault || faulty) lampState = 'fault';
  else if (actualOn) lampState = 'on';

  return {
    hasData,
    powerCut,
    supplyFault,
    faulty,
    expectedOn,
    actualOn,
    online,
    blackout,
    lateOn,
    dayBurning,
    issueStatus,
    lampState,
    latestUpdateAt: latestUpdateIso(row),
  };
}

function emptyLanternKpis() {
  return {
    total_lanterns: 0,
    lantern_on: 0,
    lantern_off: 0,
    faulty: 0,
    supply_fault: 0,
    offline: 0,
    power_cut_events: 0,
    lantern_late_on: 0,
    lantern_blackout: 0,
  };
}

function lanternIncidentDetail(type, row = {}) {
  if (type === 'blackout') return 'Expected ON but output is missing with power-cut evidence';
  if (type === 'power_loss') return row.power_loss_reason || 'Individual electrical power loss confirmed';
  if (type === 'supply_fault') return `Measured voltage ${toNumber(row.vrms)}V is outside the ${LOW_VOLTAGE_THRESHOLD}-${HIGH_VOLTAGE_THRESHOLD}V range`;
  if (type === 'late_on') return 'Expected ON but lantern output is still OFF';
  if (type === 'day_burning') return `Electrically ON at ${toNumber(row.pwr)}W while the timetable expects OFF`;
  if (type === 'power_cut') return row.ack_code || row.heartbeat_status || 'Power cut / AC missing';
  if (type === 'faulty') return row.lantern_status || row.ack_code || row.heartbeat_status || 'Lantern fault';
  return row.lantern_status || row.ack_code || row.heartbeat_status || 'Incident';
}

function incidentSeverity(type) {
  if (type === 'blackout') return 'critical';
  if (type === 'power_loss') return 'critical';
  if (type === 'supply_fault' || type === 'late_on' || type === 'power_cut' || type === 'day_burning') return 'warning';
  if (type === 'faulty') return 'major';
  return 'info';
}

function buildLanternVisualizationResponse(rows = [], { replayTime = null } = {}) {
  const referenceDate = replayTime ? new Date(replayTime) : new Date();
  const kpis = emptyLanternKpis();
  const parlimenMap = new Map();
  const incidents = [];
  let lastUpdatedMs = null;

  const features = rows.map((row) => {
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    const state = classifyLanternVisualizationRow(row, referenceDate);
    const parliament = String(row.parlimen || 'Unknown').trim() || 'Unknown';
    const jalan = String(row.jalan || '').trim();
    const latestMs = latestUpdateMs(row);
    const currentState = currentStateForLanternRow(row, state, referenceDate.getTime());
    if (isUsableObservationTime(latestMs, referenceDate.getTime())) {
      lastUpdatedMs = Math.max(lastUpdatedMs || 0, latestMs);
    }

    kpis.total_lanterns += 1;
    kpis.lantern_on += currentState === 'on' || currentState === 'dim' ? 1 : 0;
    kpis.lantern_off += currentState === 'off' ? 1 : 0;
    kpis.faulty += currentState === 'faulty' ? 1 : 0;
    kpis.supply_fault += currentState === 'supply_fault' ? 1 : 0;
    kpis.offline += currentState === 'offline' ? 1 : 0;
    kpis.power_cut_events += state.powerCut ? 1 : 0;
    kpis.lantern_late_on += state.lateOn ? 1 : 0;
    kpis.lantern_blackout += currentState === 'blackout' ? 1 : 0;

    if (!parlimenMap.has(parliament)) {
      parlimenMap.set(parliament, {
        parlimen: parliament,
        total: 0,
        lantern_on: 0,
        lantern_off: 0,
        faulty: 0,
        supply_fault: 0,
        offline: 0,
        power_cut_events: 0,
        lantern_late_on: 0,
        lantern_blackout: 0,
        affected_count: 0,
        latest_update_at: null,
        latest_update_ms: 0,
      });
    }

    const bucket = parlimenMap.get(parliament);
    bucket.total += 1;
    bucket.lantern_on += currentState === 'on' || currentState === 'dim' ? 1 : 0;
    bucket.lantern_off += currentState === 'off' ? 1 : 0;
    bucket.faulty += currentState === 'faulty' ? 1 : 0;
    bucket.supply_fault += currentState === 'supply_fault' ? 1 : 0;
    bucket.offline += currentState === 'offline' ? 1 : 0;
    bucket.power_cut_events += state.powerCut ? 1 : 0;
    bucket.lantern_late_on += state.lateOn ? 1 : 0;
    bucket.lantern_blackout += currentState === 'blackout' ? 1 : 0;
    bucket.affected_count += (state.blackout || state.lateOn || state.faulty || state.supplyFault || state.powerCut) ? 1 : 0;
    if (Number.isFinite(latestMs) && latestMs > bucket.latest_update_ms) {
      bucket.latest_update_ms = latestMs;
      bucket.latest_update_at = new Date(latestMs).toISOString();
    }

    if (state.issueStatus) {
      incidents.push({
        id: row.lantern_id || row.eui64 || row.node_id || row.identity_key,
        type: state.issueStatus,
        severity: incidentSeverity(state.issueStatus),
        lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
        eui64: row.eui64 || '',
        node_id: row.node_id || '',
        node_class: row.node_class || '',
        parlimen: parliament,
        jalan,
        group_id: row.group_id || '',
        otbr_id: row.otbr_id || '',
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        latest_update_at: state.latestUpdateAt,
        detail: lanternIncidentDetail(state.issueStatus, row),
      });
    }

    return {
      type: 'Feature',
      id: row.lantern_id || row.eui64 || row.node_id || row.identity_key,
      geometry: Number.isFinite(lat) && Number.isFinite(lon)
        ? { type: 'Point', coordinates: [lon, lat] }
        : null,
      properties: {
        lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
        eui64: row.eui64 || '',
        node_id: row.node_id || '',
        node_class: row.node_class || '',
        parlimen: parliament,
        jalan,
        group_id: row.group_id || '',
        otbr_id: row.otbr_id || '',
        lamp_state: row.lamp_state || state.lampState,
        current_state: currentState,
        controller_status: row.controller_status || (state.online ? 'online' : 'stale'),
        supply_status: row.supply_status || null,
        health_status: state.dayBurning ? 'NODE_FAULT' : (row.health_status || null),
        fault_code: state.dayBurning ? 'DAY_BURNING_OBSERVED' : (row.fault_code || null),
        fault_domain: state.dayBurning ? 'node_controller' : (row.fault_domain || null),
        severity: state.dayBurning ? 'major' : (row.severity || null),
        confidence: row.confidence ?? null,
        confidence_level: row.confidence_level || null,
        state_reason: state.dayBurning
          ? `Electrically ON at ${toNumber(row.pwr)}W while timetable expects OFF; reported dim is ${row.dim_level ?? row.brightness ?? 'unknown'}%`
          : (row.state_reason || null),
        is_online: state.online,
        is_faulty: state.faulty,
        is_supply_fault: state.supplyFault,
        is_blackout: state.blackout,
        is_late_on: state.lateOn,
        is_day_burning: state.dayBurning,
        issue_status: state.issueStatus,
        expected_lantern_on: state.expectedOn,
        actual_lantern_on: state.actualOn,
        latest_update_at: state.latestUpdateAt,
        auto_profile: row.auto_profile ?? null,
        control_profile: row.control_profile ?? null,
        brightness: toNumber(row.brightness),
        dim_level: row.dim_level ?? row.brightness ?? null,
        brightness_source: row.brightness_source || null,
        pwr: toNumber(row.pwr),
        vrms: toNumber(row.vrms),
        irms: toNumber(row.irms),
        pf: row.pf === null || row.pf === undefined ? null : toNumber(row.pf),
        power_factor_source: row.power_factor_source || null,
        power_factor_confidence: row.power_factor_confidence || null,
        lantern_fault_code: row.lantern_fault_code || null,
        lantern_fault_label: row.lantern_fault_label || null,
        lantern_fault_status: row.lantern_fault_status || null,
        lantern_expected_pwm: toNumber(row.lantern_expected_pwm),
        lantern_expected_state: row.lantern_expected_state || null,
        lantern_actual_state: row.lantern_actual_state || null,
        availability_status: state.online ? 'ONLINE' : 'STALE',
        lantern_fault_reason: row.lantern_fault_reason || null,
        mains_status: row.mains_status || null,
        power_loss_status: row.power_loss_status || null,
        power_loss_reason: row.power_loss_reason || null,
        blackout_status: row.blackout_status || null,
        blackout_group_id: row.blackout_group_id || null,
        blackout_incident_id: row.blackout_incident_id || null,
      },
    };
  }).filter((feature) => feature.geometry);

  const parlimen_breakdown = [...parlimenMap.values()]
    .sort((a, b) => b.lantern_blackout - a.lantern_blackout || a.parlimen.localeCompare(b.parlimen));
  const affected_zones = [...parlimenMap.values()]
    .filter((row) => row.affected_count > 0 || row.lantern_blackout > 0 || row.lantern_late_on > 0)
    .map(({ latest_update_ms, ...row }) => row)
    .sort((a, b) =>
      (b.lantern_blackout + b.lantern_late_on) - (a.lantern_blackout + a.lantern_late_on) ||
      b.affected_count - a.affected_count ||
      a.parlimen.localeCompare(b.parlimen)
    );
  const sortedIncidents = incidents
    .sort((a, b) => {
      const weight = { critical: 4, major: 3, warning: 2, info: 1 };
      const av = weight[a.severity] || 0;
      const bv = weight[b.severity] || 0;
      if (av !== bv) return bv - av;
      return String(b.latest_update_at || '').localeCompare(String(a.latest_update_at || ''));
    })
    .slice(0, 80);

  return {
    generated_at: new Date().toISOString(),
    replay_time: replayTime ? new Date(replayTime).toISOString() : null,
    last_updated_at: lastUpdatedMs ? new Date(lastUpdatedMs).toISOString() : null,
    kpis,
    worst_area: affected_zones[0] || parlimen_breakdown.find((row) => row.lantern_blackout > 0) || null,
    affected_zones,
    incidents: sortedIncidents,
    parlimen_breakdown: parlimen_breakdown.map(({ latest_update_ms, ...row }) => row),
    geojson: {
      type: 'FeatureCollection',
      features,
    },
  };
}

function parseVisualizationReplayRange(query = {}) {
  const startMs = Date.parse(String(query.start || ''));
  const endMs = Date.parse(String(query.end || ''));
  const bucketMinutes = clampInt(query.bucket_minutes, 15, 1, 60);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { error: 'start and end must be valid ISO dates, with end after start' };
  }

  return { startMs, endMs, bucketMinutes };
}

async function queryLanternVisualizationRows(query = {}) {
  const { whereSql, replacements } = makeAnalyticsNodeFilter(query);
  const rows = await sequelize.query(`${ANALYTICS_NODES_CTE}
    SELECT *
    FROM classified
    ${whereSql}
  `, { replacements, type: QueryTypes.SELECT });

  if (!isSelmosMergeEnabled() || query?.include_selmos === 'false') {
    return rows;
  }

  try {
    const selmosPoints = await getStoredOrLiveSelmosOverviewPoints(query);
    const existing = new Map();
    rows.forEach((row, index) => {
      const identity = String(row.lantern_id || row.node_id || row.eui64 || '').trim().toUpperCase();
      if (identity && !existing.has(identity)) existing.set(identity, index);
    });

    for (const point of selmosPoints) {
      const key = String(point.lantern_id || point.node_id || '').trim().toUpperCase();
      const selmosRow = {
        identity_key: point.lantern_id || point.node_id,
        lantern_id: point.lantern_id,
        eui64: point.eui64 || '',
        node_id: point.node_id || point.lantern_id,
        group_id: point.group_id || point.jalan || 'SELMOS',
        otbr_id: '',
        lat: point.lat,
        lon: point.lng,
        parlimen: point.parlimen || 'SELMOS',
        jalan: point.jalan || null,
        heartbeat_status: point.status,
        ack_code: point.status,
        brightness: point.brightness,
        pwr: point.power ?? point.pwr,
        vrms: point.vrms,
        irms: point.irms,
        pf: point.pf,
        lamp_state: point.lamp_state,
        controller_status: point.controller_status,
        supply_status: point.supply_status,
        health_status: point.health_status,
        fault_code: point.fault_code || point.lantern_fault_code || null,
        fault_domain: point.fault_domain || null,
        severity: point.severity || null,
        lantern_faulty: point.lantern_faulty === true,
        confidence: point.confidence,
        confidence_level: point.confidence_level,
        state_reason: point.state_reason,
        dim_level: point.dim_level,
        brightness_source: point.brightness_source,
        power_factor_source: point.power_factor_source,
        power_factor_confidence: point.power_factor_confidence,
        lantern_status: point.status === 'on' || point.status === 'dim' ? 'HEALTHY' : 'UNKNOWN',
        lantern_fault: point.status === 'faulty' ? 1 : 0,
        lantern_fault_code: point.lantern_fault_code || point.fault_code || null,
        lantern_fault_label: point.lantern_fault_label || (point.lantern_faulty ? 'Full dim with active power below 10W' : null),
        lantern_fault_status: point.lantern_fault_status || (point.lantern_faulty ? 'ACTIVE' : 'NORMAL'),
        lantern_expected_pwm: null,
        lantern_expected_state: null,
        lantern_actual_state: point.lamp_state || point.current_state,
        availability_status: point.availability_status,
        lantern_fault_reason: point.lantern_fault_reason || point.reason || null,
        mains_status: point.mains_status,
        power_loss_status: point.power_loss_status,
        power_loss_reason: point.power_loss_reason,
        blackout_status: null,
        blackout_group_id: null,
        blackout_incident_id: null,
        reported_time: point.last_seen,
        ts_ms: point.last_seen ? Date.parse(point.last_seen) : null,
        auto_profile: null,
        control_profile: null,
        rated_power_w: null,
        node_class: 'selmos',
        has_lantern_data: true,
        is_powercut: point.status === 'power_loss',
        is_blackout: false,
        is_supply_fault: point.status === 'supply_fault',
        is_faulty: point.status === 'faulty',
        is_online: point.status !== 'offline',
        current_state: point.current_state || point.status,
        data_source: 'selmos',
      };

      if (key && existing.has(key)) {
        const index = existing.get(key);
        rows[index] = { ...rows[index], ...selmosRow };
        continue;
      }
      if (key) existing.set(key, rows.length);
      rows.push(selmosRow);
    }
  } catch (err) {
    console.warn('[selmos] overview merge failed:', err.message);
  }

  return rows;
}

function makeEmptyLanternFrame(startMs, bucketMs) {
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(startMs + bucketMs).toISOString(),
    feature_count: 0,
    blackout_count: 0,
    late_on_count: 0,
    incident_count: 0,
    data: {
      type: 'FeatureCollection',
      features: [],
    },
  };
}

export async function lanternVisualization(req, res, next) {
  try {
    const rows = await queryLanternVisualizationRows(req.query || {});
    return res.json(buildLanternVisualizationResponse(rows));
  } catch (e) {
    next(e);
  }
}

function overviewStatusForFeature(props = {}) {
  if (String(props.issue_status || '').toLowerCase() === 'day_burning') return 'day_burning';
  const currentState = String(props.current_state || '').toLowerCase();
  if (['offline', 'on', 'off', 'faulty', 'dim', 'blackout', 'power_loss', 'supply_fault'].includes(currentState)) return currentState;

  if (props.is_online === false) return 'offline';
  if (props.is_blackout === true) return 'blackout';
  if (String(props.power_loss_status || '').toUpperCase() === 'ACTIVE') return 'power_loss';
  if (props.is_supply_fault === true) return 'supply_fault';
  if (props.is_faulty === true) return 'faulty';
  const hasMeasuredPower = toNumber(props.pwr ?? props.power) > LANTERN_POWER_ON_WATTS;
  const brightness = Math.max(0, Math.min(100, toNumber(props.brightness)));
  if (hasMeasuredPower && brightness > 0 && brightness < 100) return 'dim';
  if (hasMeasuredPower) return 'on';
  return 'off';
}

function overviewSeverity({ blackout = 0, powerLoss = 0, supplyFault = 0, faulty = 0, total = 0 } = {}) {
  if (blackout >= 3 || (total > 0 && blackout / total >= 0.03)) return 'critical';
  if (powerLoss > 0) return 'critical';
  if (faulty >= 5) return 'warning';
  if (blackout > 0 || supplyFault > 0 || faulty > 0) return 'watch';
  return 'normal';
}

function minutesSince(value, nowMs = Date.now()) {
  const ms = Date.parse(value || '');
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.round((nowMs - ms) / 60000));
}

function secondsSince(value, nowMs = Date.now()) {
  const ms = Date.parse(value || '');
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor((nowMs - ms) / 1000));
}

export async function lanternOverview(req, res, next) {
  try {
    // Evaluate every row against one instant so edge-of-boundary heartbeats
    // cannot be stale in one field and live in another within the same response.
    const evaluatedAt = new Date();
    const nowMs = evaluatedAt.getTime();
    const rows = await queryLanternVisualizationRows(req.query || {});
    const visualization = buildLanternVisualizationResponse(rows, {
      replayTime: evaluatedAt.toISOString(),
    });
    const includePoints = req.query?.include_points !== 'false';
    const includeHeatmap = includePoints && req.query?.include_heatmap !== 'false';
    const compactPointMode = String(req.query?.compact_points || '').trim().toLowerCase();
    const compactPoints = includePoints && ['true', 'packed'].includes(compactPointMode);
    const packedPoints = includePoints && compactPointMode === 'packed';
    const pointScope = String(req.query?.points_scope || 'all').trim().toLowerCase();

    // Lantern Overview is normalized by lantern_id.
    // Unbound devices may exist in analytics/device views, but they are not lantern assets yet.
    const features = (visualization.geojson.features || []).filter((feature) => {
      const lanternId = String(feature.properties?.lantern_id || '').trim();
      return lanternId && lanternId !== '-';
    });

    const zoneMap = new Map();
    const incidentMap = new Map();
    for (const feature of features) {
      const props = feature.properties || {};
      const [lng, lat] = feature.geometry?.coordinates || [];
      const parlimenName = String(props.parlimen || 'Unknown').trim() || 'Unknown';
      const jalanName = String(props.jalan || '').trim();
      const operationalGroup = String(props.blackout_group_id || props.group_id || '').trim();
      const zoneName = operationalGroup || jalanName || parlimenName || 'Unknown';
      const zoneKey = `${parlimenName.toUpperCase()}|${zoneName.toUpperCase()}`;
      const status = overviewStatusForFeature(props);
      const latestMs = Date.parse(props.latest_update_at || '');

      if (!zoneMap.has(zoneKey)) {
        zoneMap.set(zoneKey, {
          zone_id: zoneKey.replace(/[^A-Z0-9]+/g, '_'),
          zone_name: zoneName,
          jalan: jalanName || null,
          parlimen: parlimenName,
          total: 0,
          expected_on: 0,
          active: 0,
          on: 0,
          off: 0,
          offline: 0,
          blackout: 0,
          power_loss: 0,
          supply_fault: 0,
          day_burner: 0,
          node_fault: 0,
          sensor_fault: 0,
          dim: 0,
          faulty: 0,
          under_observation: 0,
          lon_sum: 0,
          lat_sum: 0,
          coord_count: 0,
          latest_ms: 0,
        });
      }

      const zone = zoneMap.get(zoneKey);
      zone.total += 1;
      zone.expected_on += props.expected_lantern_on === true ? 1 : 0;
      zone.active += status === 'on' ? 1 : 0;
      zone.active += status === 'dim' ? 1 : 0;
      zone.on += status === 'on' ? 1 : 0;
      zone.off += status === 'off' ? 1 : 0;
      zone.offline += status === 'offline' ? 1 : 0;
      zone.blackout += status === 'blackout' ? 1 : 0;
      zone.power_loss += status === 'power_loss' ? 1 : 0;
      zone.supply_fault += status === 'supply_fault' ? 1 : 0;
      zone.day_burner += status === 'day_burning' ? 1 : 0;
      zone.node_fault += status === 'node_fault' ? 1 : 0;
      zone.sensor_fault += status === 'sensor_fault' ? 1 : 0;
      zone.dim += status === 'dim' ? 1 : 0;
      zone.faulty += status === 'faulty' ? 1 : 0;
      zone.under_observation += ['under_observation', 'faulty', 'day_burning', 'dim'].includes(status) ? 1 : 0;
      if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
        zone.lat_sum += Number(lat);
        zone.lon_sum += Number(lng);
        zone.coord_count += 1;
      }
      if (!Number.isNaN(latestMs)) zone.latest_ms = Math.max(zone.latest_ms, latestMs);

      const rawIssue = String(props.issue_status || '').toLowerCase();
      const isDisplayIssue = ['blackout', 'power_loss', 'supply_fault', 'faulty', 'fault', 'lamp_fault', 'power_cut', 'day_burning'].includes(rawIssue);

      if (isDisplayIssue) {
        const type = rawIssue === 'power_cut' ? 'power_loss' : rawIssue;
        const key = `${zoneName}:${type}`;
        if (!incidentMap.has(key)) {
          incidentMap.set(key, {
            id: `INC-${incidentMap.size + 1}`,
            title: `${zoneName} ${String(type).replace(/_/g, ' ')} cluster`,
            zone: zoneName,
            jalan: jalanName || null,
            parlimen: parlimenName,
            severity: incidentSeverity(type),
            type,
            count: 0,
            lat_sum: 0,
            lon_sum: 0,
            coord_count: 0,
            earliest_ms: Number.isNaN(latestMs) ? nowMs : latestMs,
            latest_ms: 0,
          });
        }

        const incident = incidentMap.get(key);
        incident.count += 1;
        if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
          incident.lat_sum += Number(lat);
          incident.lon_sum += Number(lng);
          incident.coord_count += 1;
        }
        if (!Number.isNaN(latestMs)) {
          incident.earliest_ms = Math.min(incident.earliest_ms, latestMs);
          incident.latest_ms = Math.max(incident.latest_ms, latestMs);
        }
      }
    }

    let zones = [...zoneMap.values()].map((zone) => {
      const availability = zone.total > 0
        ? ((zone.total - zone.offline) / zone.total) * 100
        : 0;
      return {
        zone_id: zone.zone_id,
        zone_name: zone.zone_name,
        jalan: zone.jalan,
        parlimen: zone.parlimen,
        total: zone.total,
        expected_on: zone.expected_on,
        active: zone.active,
        on: zone.on,
        off: zone.off,
        offline: zone.offline,
        blackout: zone.blackout,
        power_loss: zone.power_loss,
        supply_fault: zone.supply_fault,
        day_burner: zone.day_burner,
        node_fault: zone.node_fault,
        sensor_fault: zone.sensor_fault,
        dim: zone.dim,
        faulty: zone.faulty,
        under_observation: zone.under_observation,
        availability_percent: Number(availability.toFixed(1)),
        severity: overviewSeverity({
          blackout: zone.blackout,
          powerLoss: zone.power_loss,
          supplyFault: zone.supply_fault,
          faulty: zone.faulty,
          total: zone.total,
        }),
        center: zone.coord_count
          ? { lat: Number((zone.lat_sum / zone.coord_count).toFixed(6)), lng: Number((zone.lon_sum / zone.coord_count).toFixed(6)) }
          : null,
        latest_update: zone.latest_ms ? new Date(zone.latest_ms).toISOString() : null,
      };
    }).sort((a, b) =>
      b.blackout - a.blackout ||
      b.power_loss - a.power_loss ||
      b.supply_fault - a.supply_fault ||
      b.faulty - a.faulty ||
      (b.blackout + b.faulty) - (a.blackout + a.faulty) ||
      a.zone_name.localeCompare(b.zone_name)
    );

    // Blackout is a persisted group lifecycle. Overlay active database
    // incidents onto the live electrical snapshot so all screens consume the
    // same confirmed group status.
    try {
      const activeBlackouts = await DeviceAlert.findAll({
        where: {
          type: 'blackout',
          status: { [Op.in]: ['active', 'acknowledged'] },
          last_seen_at: {
            [Op.gte]: new Date(
              nowMs - BLACKOUT_CONFIG.blackoutActiveWindowSeconds * 1000
            ),
            [Op.lte]: evaluatedAt,
          },
        },
        order: [['last_seen_at', 'DESC']],
        raw: true,
      });
      const normalizedScope = (value) => String(value || '')
        .trim()
        .toUpperCase()
        .replace(/^PARLIMEN\s+/, '')
        .replace(/[^A-Z0-9]+/g, '');
      // Stored blackout rows are lifecycle history. More than one older row
      // can remain active/acknowledged for the same group, but the live
      // overview must expose only the newest lifecycle per parliament/group.
      const liveBlackouts = [];
      for (const candidate of activeBlackouts) {
        const candidatePayload = candidate.latest_payload || {};
        const candidateSource = String(
          candidate.source || candidatePayload.source || ''
        ).trim().toLowerCase();
        if (
          candidateSource.includes('selmos')
          && !isWithinBlackoutActiveWindow(
            candidatePayload.latest_supporting_observation_at,
            evaluatedAt,
          )
        ) {
          continue;
        }
        const candidateGroup = normalizedScope(candidate.group_id || candidatePayload.group_id);
        const candidateParlimen = normalizedScope(candidatePayload.parlimen || candidatePayload.parliament);
        if (!candidateGroup) continue;
        const duplicate = liveBlackouts.some((existing) => {
          const existingPayload = existing.latest_payload || {};
          const existingGroup = normalizedScope(existing.group_id || existingPayload.group_id);
          const existingParlimen = normalizedScope(existingPayload.parlimen || existingPayload.parliament);
          return existingGroup === candidateGroup
            && (!existingParlimen || !candidateParlimen || existingParlimen === candidateParlimen);
        });
        if (!duplicate) liveBlackouts.push(candidate);
      }
      const matchedAlertIds = new Set();

      zones = zones.map((zone) => {
        const zoneGroup = normalizedScope(zone.zone_name || zone.jalan);
        const zoneParlimen = normalizedScope(zone.parlimen);
        const alert = liveBlackouts.find((candidate) => {
          const payload = candidate.latest_payload || {};
          const candidateGroup = normalizedScope(candidate.group_id || payload.group_id);
          const candidateParlimen = normalizedScope(payload.parlimen || payload.parliament);
          return candidateGroup
            && candidateGroup === zoneGroup
            && (!candidateParlimen || !zoneParlimen || candidateParlimen === zoneParlimen);
        });
        if (!alert) return zone;

        matchedAlertIds.add(alert.id);
        const payload = alert.latest_payload || {};
        const affected = Number(payload.affected_count ?? payload.peak_affected_count ?? alert.count ?? 0);
        const required = Number(payload.denominator_count ?? payload.total ?? zone.total ?? 0);
        return {
          ...zone,
          blackout: 1,
          blackout_status: String(alert.status || 'active').toUpperCase(),
          blackout_affected_count: affected,
          blackout_required_count: required,
          blackout_largest_continuous_cluster: Number(payload.largest_continuous_cluster || affected),
          blackout_incident_id: payload.incident_id || alert.alert_key,
          latest_update: alert.last_seen_at || zone.latest_update,
          severity: 'critical',
        };
      });

      for (const alert of liveBlackouts) {
        if (matchedAlertIds.has(alert.id)) continue;
        const payload = alert.latest_payload || {};
        const groupId = alert.group_id || payload.group_id;
        if (!groupId) continue;
        const affected = Number(payload.affected_count ?? payload.peak_affected_count ?? alert.count ?? 0);
        const required = Number(payload.denominator_count ?? payload.total ?? 0);
        zones.push({
          zone_id: `BLACKOUT_${normalizedScope(payload.parlimen)}_${normalizedScope(groupId)}`,
          zone_name: groupId,
          jalan: payload.jalan || groupId,
          parlimen: payload.parlimen || payload.parliament || 'Unknown',
          total: required,
          expected_on: 0,
          active: 0,
          on: 0,
          off: 0,
          offline: 0,
          blackout: 1,
          blackout_status: String(alert.status || 'active').toUpperCase(),
          blackout_affected_count: affected,
          blackout_required_count: required,
          blackout_largest_continuous_cluster: Number(payload.largest_continuous_cluster || affected),
          blackout_incident_id: payload.incident_id || alert.alert_key,
          power_loss: Number(payload.status_counts?.power_loss || affected),
          supply_fault: Number(payload.status_counts?.supply_fault || 0),
          day_burner: Number(payload.status_counts?.day_burner || 0),
          node_fault: Number(payload.status_counts?.node_fault || 0),
          sensor_fault: Number(payload.status_counts?.sensor_fault || 0),
          dim: 0,
          faulty: Number(payload.status_counts?.faulty || 0),
          under_observation: 0,
          availability_percent: required > 0 ? Number((((required - affected) / required) * 100).toFixed(1)) : 0,
          severity: 'critical',
          center: null,
          latest_update: alert.last_seen_at || null,
        });
      }
    } catch (blackoutError) {
      console.warn('[analytics] active blackout overlay failed:', blackoutError.message);
    }

    const incidents = [...incidentMap.values()].map((incident) => ({
      id: incident.id,
      title: incident.title,
      zone: incident.zone,
      jalan: incident.jalan,
      parlimen: incident.parlimen,
      severity: incident.severity,
      type: incident.type,
      count: incident.count,
      duration_minutes: minutesSince(new Date(incident.earliest_ms).toISOString(), nowMs),
      lat: incident.coord_count ? Number((incident.lat_sum / incident.coord_count).toFixed(6)) : null,
      lng: incident.coord_count ? Number((incident.lon_sum / incident.coord_count).toFixed(6)) : null,
      last_seen: incident.latest_ms ? new Date(incident.latest_ms).toISOString() : null,
    })).sort((a, b) => {
      const weight = { critical: 4, major: 3, warning: 2, watch: 1, normal: 0 };
      return (weight[b.severity] || 0) - (weight[a.severity] || 0) || b.count - a.count;
    });

    const lanternLightPoints = features.map((feature) => {
      const props = feature.properties || {};
      const [lng, lat] = feature.geometry?.coordinates || [];
      const lanternId = String(props.lantern_id || '').trim();
      if (!lanternId || lanternId === '-') return null;

      const status = overviewStatusForFeature(props);
      const expectedOn = props.expected_lantern_on === true;
      const brightness = Math.max(0, Math.min(100, toNumber(props.brightness)));
      const latestMs = Date.parse(props.latest_update_at || '');
      const hasUsableTimestamp = isUsableObservationTime(latestMs, nowMs);
      const heartbeatAgeSeconds = hasUsableTimestamp ? secondsSince(props.latest_update_at, nowMs) : null;
      const hasFreshHeartbeat = isFreshObservationTime(latestMs, nowMs);
      const lampOutputState = String(props.lamp_state || props.current_state || status).toLowerCase();
      const glowIntensity = lampOutputState === 'on' || lampOutputState === 'dim'
        ? Math.max(0.45, Math.min(1, brightness > 0 ? brightness / 100 : 0.72))
        : 0;

      return {
        lantern_id: lanternId,
        eui64: props.eui64 || '',
        node_id: props.node_id || '',
        node_class: props.node_class || '',
        group_id: props.group_id || '',
        otbr_id: props.otbr_id || '',
        lat,
        lng,
        status,
        current_state: props.current_state || status,
        lamp_state: lampOutputState,
        controller_status: props.controller_status || (hasFreshHeartbeat ? 'online' : 'stale'),
        supply_status: props.supply_status || null,
        health_status: props.health_status || null,
        fault_code: props.fault_code || null,
        fault_domain: props.fault_domain || null,
        severity: props.severity || null,
        confidence: props.confidence ?? null,
        confidence_level: props.confidence_level || null,
        state_reason: props.state_reason || null,
        brightness,
        dim_level: props.dim_level ?? props.brightness ?? null,
        brightness_source: props.brightness_source || null,
        expected_on: expectedOn,
        last_seen: props.latest_update_at || null,
        heartbeat_age_seconds: heartbeatAgeSeconds,
        glow_intensity: Number(glowIntensity.toFixed(2)),
        parlimen: props.parlimen || 'Unknown',
        jalan: props.jalan || null,
        active_profile: props.auto_profile ?? null,
        auto_profile: props.auto_profile ?? null,
        control_profile: props.control_profile ?? null,
        lamp_mode: props.lamp_state || '',
        vrms: props.vrms ?? null,
        irms: props.irms ?? null,
        power: props.pwr ?? null,
        pwr: props.pwr ?? null,
        pf: props.pf ?? null,
        power_factor_source: props.power_factor_source || null,
        power_factor_confidence: props.power_factor_confidence || null,
        issue_status: props.issue_status || null,
        is_day_burning: props.is_day_burning === true,
        lantern_fault_code: props.lantern_fault_code || null,
        lantern_fault_label: props.lantern_fault_label || null,
        lantern_fault_status: props.lantern_fault_status || null,
        expected_pwm: props.lantern_expected_pwm ?? null,
        expected_state: props.lantern_expected_state || null,
        actual_state: props.lantern_actual_state || null,
        availability_status: hasFreshHeartbeat ? 'ONLINE' : 'STALE',
        telemetry_time_status: !Number.isFinite(latestMs)
          ? 'MISSING'
          : !hasUsableTimestamp
            ? 'FUTURE'
            : hasFreshHeartbeat
              ? 'VALID'
              : 'STALE',
        lantern_fault_reason: props.lantern_fault_reason || null,
        mains_status: props.mains_status || null,
        power_loss_status: props.power_loss_status || null,
        power_loss_reason: props.power_loss_reason || null,
        blackout_status: props.blackout_status || null,
        blackout_group_id: props.blackout_group_id || null,
        blackout_incident_id: props.blackout_incident_id || null,
      };
    }).filter((point) =>
      point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))
    );

    const expectedOnCount = features.reduce((sum, feature) =>
      sum + (feature.properties?.expected_lantern_on === true ? 1 : 0), 0);
    const totalLanterns = features.length;
    const telemetryCounts = lanternLightPoints.reduce((counts, point) => {
      const status = String(point.telemetry_time_status || 'MISSING').toUpperCase();
      if (status in counts) {
        counts[status] += 1;
      } else {
        counts.MISSING += 1;
      }
      return counts;
    }, {
      VALID: 0,
      STALE: 0,
      FUTURE: 0,
      MISSING: 0,
    });
    const recentHeartbeatCount = telemetryCounts.VALID;
    const noRecentHeartbeatCount = totalLanterns - recentHeartbeatCount;
    const activeTonight = lanternLightPoints.filter((point) => ['on', 'dim'].includes(point.current_state)).length;
    const offlineCount = lanternLightPoints.filter((point) => point.current_state === 'offline').length;
    const availability = totalLanterns > 0
      ? (recentHeartbeatCount / totalLanterns) * 100
      : 0;
    const faultCodes = lanternLightPoints.reduce((counts, point) => {
      if (point.availability_status && point.availability_status !== 'ONLINE') return counts;
      if (point.lantern_fault_code) counts[point.lantern_fault_code] = (counts[point.lantern_fault_code] || 0) + 1;
      return counts;
    }, { 'LF-01': 0, 'LF-02': 0, 'LF-03': 0, 'LF-04': 0, 'LF-05': 0 });

    const blackoutZoneCount = zones.filter((zone) => zone.blackout > 0).length;
    // Canonical, mutually-exclusive live status snapshot.  Every consumer
    // (map, statistics, exports) can now display the exact same classification
    // without reconstructing electrical rules in the browser.
    const statusCountKey = (point) => {
      const currentState = String(point.current_state || point.status || '').toLowerCase();
      const lampState = String(point.lamp_state || '').toLowerCase();
      const healthStatus = String(point.health_status || '').toUpperCase();
      const faultDomain = String(point.fault_domain || '').toLowerCase();

      let key = 'offline';
      if (currentState === 'offline' || ['stale', 'offline'].includes(String(point.controller_status || '').toLowerCase())) {
        key = 'offline';
      } else if (healthStatus === 'CRITICAL' || ['power_loss', 'power_cut', 'critical'].includes(currentState)) {
        key = 'critical';
      } else if (healthStatus === 'SUPPLY_FAULT' || currentState === 'supply_fault') {
        key = 'supply_fault';
      } else if (currentState === 'day_burning' || String(point.fault_code || '').toUpperCase() === 'DAY_BURNING_OBSERVED') {
        key = 'day_burner';
      } else if (healthStatus === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(faultDomain)) {
        key = 'node_fault';
      } else if (healthStatus === 'SENSOR_FAULT' || ['sensor', 'meter', 'measurement'].includes(faultDomain)) {
        key = 'sensor_fault';
      } else if (healthStatus === 'FAULTY' || ['faulty', 'fault', 'lantern_fault'].includes(currentState)) {
        key = 'lantern_fault';
      } else if (lampState === 'on' || currentState === 'on') {
        key = 'on';
      } else if (lampState === 'dim' || currentState === 'dim') {
        key = 'dim';
      } else if (lampState === 'off' || currentState === 'off') {
        key = 'off';
      }
      return key;
    };
    const emptyStatusCounts = () => ({
      on: 0,
      dim: 0,
      off: 0,
      critical: 0,
      lantern_fault: 0,
      supply_fault: 0,
      day_burner: 0,
      node_fault: 0,
      sensor_fault: 0,
      offline: 0,
    });
    const statusCounts = lanternLightPoints.reduce((counts, point) => {
      counts[statusCountKey(point)] += 1;
      return counts;
    }, emptyStatusCounts());

    // Small, authoritative parliament aggregates are always returned, even
    // when points_scope=issues only transfers fault markers. The browser must
    // never infer full coverage totals from a partial point collection.
    const parliamentMap = new Map();
    for (const point of lanternLightPoints) {
      const parlimen = String(point.parlimen || 'Unknown').trim() || 'Unknown';
      const key = parlimen.replace(/^PARLIMEN\s+/i, '').trim().toUpperCase();
      const bucket = parliamentMap.get(key) || {
        parlimen,
        total_lanterns: 0,
        status_counts: emptyStatusCounts(),
        blackout_group_count: 0,
      };
      bucket.total_lanterns += 1;
      bucket.status_counts[statusCountKey(point)] += 1;
      parliamentMap.set(key, bucket);
    }
    for (const zone of zones) {
      if (!(Number(zone.blackout) > 0)) continue;
      const key = String(zone.parlimen || 'Unknown')
        .replace(/^PARLIMEN\s+/i, '').trim().toUpperCase();
      const bucket = parliamentMap.get(key);
      if (bucket) bucket.blackout_group_count += 1;
    }
    const parliamentBreakdown = [...parliamentMap.values()]
      .map((bucket) => ({
        ...bucket,
        issues: bucket.status_counts.critical
          + bucket.status_counts.lantern_fault
          + bucket.status_counts.supply_fault
          + bucket.status_counts.day_burner
          + bucket.status_counts.node_fault
          + bucket.status_counts.sensor_fault,
      }))
      .sort((a, b) => a.parlimen.localeCompare(b.parlimen));

    const response = {
      summary: {
        total_lanterns: totalLanterns,
        expected_on: expectedOnCount,
        active_tonight: activeTonight,
        offline: offlineCount,
        recent_heartbeats: recentHeartbeatCount,
        no_recent_heartbeats: noRecentHeartbeatCount,
        stale_heartbeats: telemetryCounts.STALE,
        future_heartbeats: telemetryCounts.FUTURE,
        missing_heartbeats: telemetryCounts.MISSING,
        evaluated_at: evaluatedAt.toISOString(),
        snapshot_id: `live-${evaluatedAt.getTime()}`,
        data_source: 'canonical_database_snapshot',
        freshness_window_seconds: LIVE_HEARTBEAT_FRESH_SECONDS,
        status_counts: statusCounts,
        parliament_breakdown: parliamentBreakdown,

        // Zone-level metric. Counts zones/groups with at least one blackout lantern.
        blackout_zone_count: blackoutZoneCount,

        // Backward-compatible alias for older frontend code.
        blackout_areas: blackoutZoneCount,

        critical: statusCounts.critical,
        power_loss: statusCounts.critical,
        supply_fault: statusCounts.supply_fault,
        day_burner: statusCounts.day_burner,
        node_fault: statusCounts.node_fault,
        sensor_fault: statusCounts.sensor_fault,
        availability_percent: Number(availability.toFixed(1)),
        lantern_faults: statusCounts.lantern_fault,
        fault_codes: faultCodes,
        last_updated: visualization.last_updated_at || visualization.generated_at,
      },
      zones,
      incidents,
    };

    if (includePoints) {
      // Incident drill-down needs the full zone denominators above, but only
      // device-level fault candidates below. Avoid transferring every healthy
      // lantern just to discard it in the browser.
      const responsePoints = pointScope === 'issues'
        ? lanternLightPoints.filter((point) => {
          const controller = String(
            point.controller_status || point.availability_status || ''
          ).trim().toUpperCase();
          if (['STALE', 'OFFLINE', 'MISSING', 'INVALID'].includes(controller)) return false;

          const health = String(point.health_status || '').trim().toUpperCase();
          const state = String(point.current_state || point.status || '').trim().toLowerCase();
          const lanternFaultStatus = String(point.lantern_fault_status || '').trim().toUpperCase();
          const powerLossStatus = String(point.power_loss_status || '').trim().toUpperCase();
          return [
            'CRITICAL',
            'FAULTY',
            'SUPPLY_FAULT',
            'NODE_FAULT',
            'SENSOR_FAULT',
          ].includes(health)
            || [
              'critical',
              'power_loss',
              'power_cut',
              'fault',
              'faulty',
              'lantern_fault',
              'supply_fault',
              'node_fault',
              'sensor_fault',
            ].includes(state)
            || lanternFaultStatus === 'ACTIVE'
            || powerLossStatus === 'ACTIVE';
        })
        : lanternLightPoints;

      if (packedPoints) {
        const pointFields = Object.keys(responsePoints[0] || {});
        response.lantern_point_fields = pointFields;
        response.lantern_light_points = responsePoints.map((point) =>
          pointFields.map((field) => point[field] ?? null)
        );
      } else {
        response.lantern_light_points = compactPoints
          ? responsePoints.map((point) => Object.fromEntries(
            Object.entries(point).filter(([, value]) => value !== null && value !== undefined && value !== '')
          ))
          : responsePoints;
      }
      if (includeHeatmap) response.heatmap_points = responsePoints.map((point) => ({
        lantern_id: point.lantern_id,
        lat: point.lat,
        lng: point.lng,
        intensity: point.status === 'blackout' ? 1
          : point.status === 'dim' ? 0.64
            : point.status === 'offline' ? 0
              : 0.72,
        status: point.status,
        current_state: point.current_state,
        parlimen: point.parlimen || 'Unknown',
        jalan: point.jalan || null,
        last_seen: point.last_seen || null,
        heartbeat_age_seconds: point.heartbeat_age_seconds ?? null,
      }));
    }

    return res.json(response);
  } catch (e) {
    next(e);
  }
}

export async function lanternVisualizationReplay(req, res, next) {
  try {
    const parsed = parseVisualizationReplayRange(req.query || {});
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { startMs, endMs, bucketMinutes } = parsed;
    const bucketMs = bucketMinutes * 60 * 1000;
    const frameCount = Math.max(1, Math.ceil((endMs - startMs) / bucketMs));
    const parlimen = normalizeParlimenFilter(req.query?.parlimen);
    const whereParlimen = parlimen
      ? `AND ${normalizedParlimenSql('coalesce(o.parlimen, od.parlimen)')} = :parlimen`
      : '';

    const rows = await sequelize.query(
      `
        SELECT
          coalesce(
            nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
            nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
            nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), ''),
            nullif(btrim(coalesce(h.otbr_id, d.otbr_id, od.otbr_id)), '')
          ) AS identity_key,
          coalesce(d.lantern_id, od.lantern_id, h.node_id) AS lantern_id,
          coalesce(d.eui64, od.eui64, h.node_id) AS eui64,
          coalesce(d.node_id, od.eui64, h.node_id) AS node_id,
          coalesce(h.otbr_id, d.otbr_id, od.otbr_id) AS otbr_id,
          coalesce(d.group_id, od.group_id, '') AS group_id,
          coalesce(d.lat, od.lat) AS lat,
          coalesce(d.lon, od.lon) AS lon,
          coalesce(o.parlimen, od.parlimen, '') AS parlimen,
          coalesce(h.ack_code, '') AS ack_code,
          lower(coalesce(h.ack_code, '')) AS heartbeat_status,
          h.pwr,
          h.irms,
          h.vrms,
          h.pf,
          h.dim_ctrl AS brightness,
          h.created_at AS reported_time,
          (extract(epoch from h.created_at) * 1000)::bigint AS ts_ms,
          (
            upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
            OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
          ) AS is_powercut,
          (
            NOT (
              upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
              OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
            )
            AND h.vrms IS NOT NULL
            AND h.vrms > 0
            AND (h.vrms < ${LOW_VOLTAGE_THRESHOLD} OR h.vrms > ${HIGH_VOLTAGE_THRESHOLD})
          ) AS is_supply_fault,
          (
            NOT (
              upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
              OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
            )
            AND NOT (
              h.vrms IS NOT NULL
              AND h.vrms > 0
              AND (h.vrms < ${LOW_VOLTAGE_THRESHOLD} OR h.vrms > ${HIGH_VOLTAGE_THRESHOLD})
            )
            AND h.dim_ctrl >= 100
            AND h.pwr IS NOT NULL
            AND h.pwr < ${LANTERN_POWER_ON_WATTS}
          ) AS is_faulty,
          true AS has_lantern_data,
          CASE WHEN od.eui64 IS NOT NULL THEN 'node-otbr' ELSE 'node-ftd' END AS node_class
        FROM heartbeats h
        LEFT JOIN devices d
          ON upper(d.node_id) = upper(h.node_id)
          OR upper(d.eui64) = upper(h.node_id)
        LEFT JOIN otbrs od
          ON upper(od.eui64) = upper(h.node_id)
          OR upper(od.otbr_id) = upper(h.node_id)
        LEFT JOIN otbrs o
          ON o.otbr_id = coalesce(h.otbr_id, d.otbr_id, od.otbr_id)
        WHERE h.created_at >= :start
          AND h.created_at < :end
          ${whereParlimen}
        ORDER BY h.created_at ASC
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          start: new Date(startMs),
          end: new Date(endMs),
          parlimen,
        },
      }
    );

    const frames = Array.from({ length: frameCount }, (_, index) =>
      makeEmptyLanternFrame(startMs + index * bucketMs, bucketMs)
    );

    for (const row of rows) {
      const rowMs = latestUpdateMs(row);
      if (!Number.isFinite(rowMs) || rowMs < startMs || rowMs >= endMs) continue;
      const frameIndex = Math.min(frames.length - 1, Math.max(0, Math.floor((rowMs - startMs) / bucketMs)));
      const state = classifyLanternVisualizationRow(row, new Date(rowMs));
      const replayLampState = state.powerCut || state.supplyFault || state.faulty ? 'fault' : (state.actualOn ? 'on' : 'off');
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      frames[frameIndex].data.features.push({
        type: 'Feature',
        id: `${row.lantern_id || row.eui64 || row.node_id || row.identity_key || 'lantern'}-${rowMs}`,
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
          lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
          eui64: row.eui64 || '',
          node_id: row.node_id || '',
          node_class: row.node_class || '',
          parlimen: row.parlimen || 'Unknown',
          group_id: row.group_id || '',
          otbr_id: row.otbr_id || '',
          lamp_state: replayLampState,
          is_online: true,
          is_faulty: state.faulty,
          is_supply_fault: state.supplyFault,
          is_blackout: state.blackout,
          is_late_on: state.lateOn,
          issue_status: state.issueStatus,
          expected_lantern_on: state.expectedOn,
          actual_lantern_on: state.actualOn,
          latest_update_at: state.latestUpdateAt,
          replay_ts_ms: rowMs,
        },
      });
      frames[frameIndex].feature_count += 1;
      frames[frameIndex].blackout_count += state.blackout ? 1 : 0;
      frames[frameIndex].late_on_count += state.lateOn ? 1 : 0;
      frames[frameIndex].incident_count += state.issueStatus ? 1 : 0;
    }

    return res.json({
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      bucket_minutes: bucketMinutes,
      parlimen: parlimen || null,
      frame_count: frames.length,
      total_features: frames.reduce((sum, frame) => sum + frame.feature_count, 0),
      total_blackouts: frames.reduce((sum, frame) => sum + frame.blackout_count, 0),
      total_late_on: frames.reduce((sum, frame) => sum + frame.late_on_count, 0),
      frames,
    });
  } catch (e) {
    next(e);
  }
}

// ---------------------------------------------------------------------------
// Historical issue-map endpoint
// ---------------------------------------------------------------------------
const HISTORICAL_STATUS_COLORS = {
  CRITICAL: '#7f1d1d',
  LANTERN_FAULT: '#ef4444',
  SUPPLY_FAULT: '#3b82f6',
  DAY_BURNER: '#f59e0b',
  LATE_ON: '#eab308',
  OFFLINE: '#64748b',
};

function historicalStatusForState(state = {}) {
  if (state.blackout || state.powerCut) return 'CRITICAL';
  if (state.supplyFault) return 'SUPPLY_FAULT';
  if (state.faulty) return 'LANTERN_FAULT';
  if (state.dayBurning) return 'DAY_BURNER';
  if (state.lateOn) return 'LATE_ON';
  if (!state.online) return 'OFFLINE';
  if (state.actualOn) return 'ON';
  return 'OFF';
}

/**
 * GET /analytics/historical-issue-map
 *
 * Query params:
 *   date         – YYYY-MM-DD (required)
 *   hour         – 0..23 (required)
 *   north, south, east, west – viewport bounds (optional)
 *   zoom         – map zoom level (optional, used for aggregate grid sizing)
 *   aggregate    – if truthy, also return aggregate bar features
 *   issues_only  – if truthy, only return lanterns with an active issue
 *   parlimen     – optional parliament filter
 */
export async function historicalIssueMap(req, res, next) {
  try {
    const query = req.query || {};
    const dateStr = String(query.date || '').trim();
    const hour = clampInt(query.hour, null, 0, 23);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || hour === null) {
      return res.status(400).json({ error: 'date (YYYY-MM-DD) and hour (0-23) are required' });
    }

    // Build a 1-hour window in MYT (Asia/Kuala_Lumpur = UTC+8)
    const startIso = `${dateStr}T${String(hour).padStart(2, '0')}:00:00.000+08:00`;
    const endIso = `${dateStr}T${String(hour).padStart(2, '0')}:59:59.999+08:00`;
    const windowStart = new Date(startIso);
    const windowEnd = new Date(endIso);
    // Classify the latest reading selected from this hour against the end of
    // the same hour. Using the midpoint made readings from :35 onward appear
    // to come from the future and incorrectly converted them to OFFLINE.
    const referenceDate = new Date(windowEnd);

    if (!Number.isFinite(windowStart.getTime()) || !Number.isFinite(windowEnd.getTime())) {
      return res.status(400).json({ error: 'Invalid date/hour combination' });
    }

    // Optional viewport bounds
    const north = Number(query.north);
    const south = Number(query.south);
    const east = Number(query.east);
    const west = Number(query.west);
    const hasViewport = [north, south, east, west].every(Number.isFinite);

    const viewportFilter = hasViewport
      ? `AND coalesce(d.lat, od.lat)::numeric BETWEEN :south AND :north
         AND coalesce(d.lon, od.lon)::numeric BETWEEN :west AND :east`
      : '';

    const parlimen = normalizeParlimenFilter(query.parlimen);
    const parlimenFilter = parlimen
      ? `AND ${normalizedParlimenSql('coalesce(o.parlimen, od.parlimen)')} = :parlimen`
      : '';

    const issuesOnly = String(query.issues_only || '') === 'true';
    const shouldAggregate = String(query.aggregate || '') === 'true';
    const zoom = Number(query.zoom) || 14;

    // Query heartbeats within the hour window, de-duplicated per lantern
    const nativeRowsPromise = sequelize.query(
      `
        WITH ranked AS (
          SELECT
            coalesce(
              nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
              nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
              nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), ''),
              nullif(btrim(coalesce(h.otbr_id, d.otbr_id, od.otbr_id)), '')
            ) AS identity_key,
            coalesce(d.lantern_id, od.lantern_id, h.node_id) AS lantern_id,
            coalesce(d.eui64, od.eui64, h.node_id) AS eui64,
            coalesce(d.node_id, od.eui64, h.node_id) AS node_id,
            coalesce(h.otbr_id, d.otbr_id, od.otbr_id) AS otbr_id,
            coalesce(d.group_id, od.group_id, '') AS group_id,
            coalesce(d.lat, od.lat) AS lat,
            coalesce(d.lon, od.lon) AS lon,
            coalesce(o.parlimen, od.parlimen, '') AS parlimen,
            coalesce(h.ack_code, '') AS ack_code,
            lower(coalesce(h.ack_code, '')) AS heartbeat_status,
            h.pwr,
            h.irms,
            h.vrms,
            h.pf,
            h.dim_ctrl AS brightness,
            h.created_at AS reported_time,
            (extract(epoch from h.created_at) * 1000)::bigint AS ts_ms,
            (
              upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
              OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
            ) AS is_powercut,
            (
              NOT (
                upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
                OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
              )
              AND h.vrms IS NOT NULL
              AND h.vrms > 0
              AND (h.vrms < ${LOW_VOLTAGE_THRESHOLD} OR h.vrms > ${HIGH_VOLTAGE_THRESHOLD})
            ) AS is_supply_fault,
            (
              NOT (
                upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
                OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
              )
              AND NOT (
                h.vrms IS NOT NULL
                AND h.vrms > 0
                AND (h.vrms < ${LOW_VOLTAGE_THRESHOLD} OR h.vrms > ${HIGH_VOLTAGE_THRESHOLD})
              )
              AND h.dim_ctrl >= 100
              AND h.pwr IS NOT NULL
              AND h.pwr < ${LANTERN_POWER_ON_WATTS}
            ) AS is_faulty,
            true AS has_lantern_data,
            CASE WHEN od.eui64 IS NOT NULL THEN 'node-otbr' ELSE 'node-ftd' END AS node_class,
            row_number() OVER (
              PARTITION BY coalesce(
                nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
                nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
                nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), ''),
                nullif(btrim(coalesce(h.otbr_id, d.otbr_id, od.otbr_id)), '')
              )
              ORDER BY h.created_at DESC
            ) AS rn
          FROM heartbeats h
          LEFT JOIN devices d
            ON upper(d.node_id) = upper(h.node_id)
            OR upper(d.eui64) = upper(h.node_id)
          LEFT JOIN otbrs od
            ON upper(od.eui64) = upper(h.node_id)
            OR upper(od.otbr_id) = upper(h.node_id)
          LEFT JOIN otbrs o
            ON o.otbr_id = coalesce(h.otbr_id, d.otbr_id, od.otbr_id)
          WHERE h.created_at >= :windowStart
            AND h.created_at <= :windowEnd
            ${viewportFilter}
            ${parlimenFilter}
        )
        SELECT * FROM ranked WHERE rn = 1
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          windowStart,
          windowEnd,
          ...(hasViewport ? { north, south, east, west } : {}),
          ...(parlimen ? { parlimen } : {}),
        },
      }
    );

    // SELMOS has its own high-volume heartbeat archive. The live map merges
    // it with native heartbeats, so Historical must do the same or most of the
    // network (and its issues) disappears from replay.
    const selmosViewportFilter = hasViewport
      ? `AND h.lat BETWEEN :south AND :north
         AND h.lon BETWEEN :west AND :east`
      : '';
    const selmosParlimenFilter = parlimen
      ? `AND ${normalizedParlimenSql('h.parliament')} = :parlimen`
      : '';
    const [rows, selmosRows] = await Promise.all([nativeRowsPromise, sequelize.query(
      `
        WITH ranked AS (
          SELECT
            coalesce(nullif(btrim(h.lantern_id), ''), nullif(btrim(h.node_id), '')) AS identity_key,
            coalesce(nullif(btrim(h.lantern_id), ''), h.node_id) AS lantern_id,
            h.node_id AS eui64,
            h.node_id,
            ''::text AS otbr_id,
            coalesce(h.street_code, '') AS group_id,
            h.lat,
            h.lon,
            coalesce(h.parliament, '') AS parlimen,
            coalesce(h.final_status, '') AS ack_code,
            lower(coalesce(h.final_status, '')) AS heartbeat_status,
            h.active_power AS pwr,
            h.current AS irms,
            h.voltage AS vrms,
            null::double precision AS pf,
            h.dim AS brightness,
            coalesce(h.refresh_time, h.generate_time) AS reported_time,
            (extract(epoch from coalesce(h.refresh_time, h.generate_time)) * 1000)::bigint AS ts_ms,
            (
              lower(coalesce(h.secondary_status, '')) IN ('cut', 'power_loss', 'power cut', 'ac_loss')
              OR (
                h.voltage IS NOT NULL
                AND h.voltage < ${POWER_LOSS_VOLTAGE_THRESHOLD}
                AND lower(coalesce(h.final_status, '')) NOT IN ('off', '0')
              )
            ) AS is_powercut,
            (
              h.voltage IS NOT NULL
              AND h.voltage >= ${POWER_LOSS_VOLTAGE_THRESHOLD}
              AND (h.voltage < ${LOW_VOLTAGE_THRESHOLD} OR h.voltage > ${HIGH_VOLTAGE_THRESHOLD})
            ) AS is_supply_fault,
            (
              lower(coalesce(h.final_status, '')) IN ('off', 'fault')
              AND h.dim >= 100
              AND h.active_power IS NOT NULL
              AND h.active_power < ${SELMOS_LANTERN_FAULT_MAX_POWER_WATTS}
              AND h.voltage IS NOT NULL
              AND h.voltage BETWEEN ${LOW_VOLTAGE_THRESHOLD} AND ${HIGH_VOLTAGE_THRESHOLD}
            ) AS is_faulty,
            null::boolean AS expected_lantern_on,
            true AS has_lantern_data,
            'selmos'::text AS node_class,
            row_number() OVER (
              PARTITION BY coalesce(nullif(btrim(h.lantern_id), ''), nullif(btrim(h.node_id), ''))
              ORDER BY h.refresh_time DESC NULLS LAST, h.generate_time DESC
            ) AS rn
          FROM selmos_heartbeats h
          WHERE (
              (h.refresh_time >= :windowStart AND h.refresh_time <= :windowEnd)
              OR (
                h.refresh_time IS NULL
                AND h.generate_time >= :windowStart
                AND h.generate_time <= :windowEnd
              )
            )
            ${selmosViewportFilter}
            ${selmosParlimenFilter}
        )
        SELECT * FROM ranked WHERE rn = 1
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          windowStart,
          windowEnd,
          ...(hasViewport ? { north, south, east, west } : {}),
          ...(parlimen ? { parlimen } : {}),
        },
      }
    )]);

    const rowIndexByIdentity = new Map();
    rows.forEach((row, index) => {
      const identity = String(row.identity_key || row.lantern_id || row.node_id || '').trim().toUpperCase();
      if (identity) rowIndexByIdentity.set(identity, index);
    });
    selmosRows.forEach((row) => {
      const identity = String(row.identity_key || row.lantern_id || row.node_id || '').trim().toUpperCase();
      if (identity && rowIndexByIdentity.has(identity)) {
        rows[rowIndexByIdentity.get(identity)] = row;
      } else {
        if (identity) rowIndexByIdentity.set(identity, rows.length);
        rows.push(row);
      }
    });

    // Classify each row and build GeoJSON features
    const features = [];
    const historicalIssueStatuses = new Set([
      'CRITICAL',
      'LANTERN_FAULT',
      'SUPPLY_FAULT',
      'DAY_BURNER',
    ]);
    // Grid for aggregate clustering
    const gridDeg = zoom >= 16 ? 0.0004 : zoom >= 14 ? 0.001 : zoom >= 12 ? 0.004 : 0.01;
    const aggregateMap = new Map();

    for (const row of rows) {
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) continue;

      const state = classifyLanternVisualizationRow(row, referenceDate);
      const status = historicalStatusForState(state);

      // The historical map visualizes confirmed electrical/lamp issues. Do
      // not send normal OFF/ON, inferred late-on, or missing-data records as
      // issue bars; those can overwhelm the actual faults in this view.
      if (issuesOnly && !historicalIssueStatuses.has(status)) continue;

      const feature = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
          id: row.lantern_id || row.eui64 || row.node_id || row.identity_key,
          lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
          eui64: row.eui64 || '',
          node_id: row.node_id || '',
          node_class: row.node_class || '',
          parlimen: row.parlimen || 'Unknown',
          group_id: row.group_id || '',
          otbr_id: row.otbr_id || '',
          status,
          color: HISTORICAL_STATUS_COLORS[status] || '#64748b',
          lamp_state: state.lampState,
          is_online: state.online,
          is_faulty: state.faulty,
          is_supply_fault: state.supplyFault,
          is_blackout: state.blackout,
          is_late_on: state.lateOn,
          is_day_burning: state.dayBurning,
          issue_status: state.issueStatus,
          expected_lantern_on: state.expectedOn,
          actual_lantern_on: state.actualOn,
          power: toNumber(row.pwr),
          voltage: toNumber(row.vrms),
          sampled_at: row.reported_time || null,
          source: row.node_class === 'selmos' ? 'selmos_historical' : 'historical',
        },
      };
      features.push(feature);

      // Accumulate into grid cells for aggregate bars
      if (shouldAggregate) {
        const gridKey = `${Math.floor(lat / gridDeg) * gridDeg}_${Math.floor(lon / gridDeg) * gridDeg}`;
        if (!aggregateMap.has(gridKey)) {
          aggregateMap.set(gridKey, {
            lat: Math.floor(lat / gridDeg) * gridDeg + gridDeg / 2,
            lon: Math.floor(lon / gridDeg) * gridDeg + gridDeg / 2,
            count: 0,
            statusCounts: {},
          });
        }
        const cell = aggregateMap.get(gridKey);
        cell.count += 1;
        cell.statusCounts[status] = (cell.statusCounts[status] || 0) + 1;
      }
    }

    // Build aggregate bar features
    if (shouldAggregate) {
      const barRadiusMeters = zoom >= 16 ? 35 : zoom >= 14 ? 65 : zoom >= 12 ? 120 : 200;
      for (const [, cell] of aggregateMap) {
        if (cell.count === 0) continue;
        // Pick the worst status in the cell
        const worstStatus = ['CRITICAL', 'LANTERN_FAULT', 'SUPPLY_FAULT', 'DAY_BURNER', 'LATE_ON', 'OFFLINE', 'ON', 'OFF']
          .find((s) => (cell.statusCounts[s] || 0) > 0) || 'OFF';

        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [cell.lon, cell.lat] },
          properties: {
            kind: 'aggregate',
            status: worstStatus,
            count: cell.count,
            bar_height: Math.min(800, Math.max(80, cell.count * 20)),
            bar_radius_meters: barRadiusMeters,
            color: HISTORICAL_STATUS_COLORS[worstStatus] || '#64748b',
            status_counts: cell.statusCounts,
          },
        });
      }
    }

    return res.json({
      mode: 'HISTORY',
      date: dateStr,
      hour,
      reference_time: referenceDate.toISOString(),
      total_features: features.filter((f) => f.properties?.kind !== 'aggregate').length,
      data: {
        type: 'FeatureCollection',
        features,
      },
    });
  } catch (e) {
    next(e);
  }
}

/**
 * GET /analytics/historical-issue-trend
 *
 * Fast 24-hour daily trend summary for historical line chart.
 * Query params:
 *   date     – YYYY-MM-DD (required)
 *   parlimen – optional parliament filter
 */
export async function historicalIssueTrend(req, res, next) {
  try {
    const query = req.query || {};
    const dateStr = String(query.date || '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return res.status(400).json({ error: 'date (YYYY-MM-DD) is required' });
    }

    const dayStart = new Date(`${dateStr}T00:00:00.000+08:00`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999+08:00`);

    if (!Number.isFinite(dayStart.getTime()) || !Number.isFinite(dayEnd.getTime())) {
      return res.status(400).json({ error: 'Invalid date format' });
    }

    const parlimen = normalizeParlimenFilter(query.parlimen);
    const parlimenFilter = parlimen
      ? `AND ${normalizedParlimenSql('coalesce(o.parlimen, od.parlimen)')} = :parlimen`
      : '';
    const selmosParlimenFilter = parlimen
      ? `AND ${normalizedParlimenSql('h.parliament')} = :parlimen`
      : '';

    const hourlyCounts = Array.from({ length: 24 }, (_, i) => 0);

    const rows = await sequelize.query(
      `
        WITH native_hb AS (
          SELECT
            coalesce(
              nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
              nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
              nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), ''),
              nullif(btrim(coalesce(h.otbr_id, d.otbr_id, od.otbr_id)), '')
            ) AS identity_key,
            extract(hour from h.created_at at time zone 'Asia/Kuala_Lumpur')::int AS hour,
            (
              upper(coalesce(h.ack_code, '')) IN ('E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING')
              OR (h.vrms IS NOT NULL AND h.vrms < ${POWER_LOSS_VOLTAGE_THRESHOLD})
            ) AS is_critical,
            row_number() OVER (
              PARTITION BY
                coalesce(
                  nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
                  nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
                  nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), ''),
                  nullif(btrim(coalesce(h.otbr_id, d.otbr_id, od.otbr_id)), '')
                ),
                extract(hour from h.created_at at time zone 'Asia/Kuala_Lumpur')::int
              ORDER BY h.created_at DESC
            ) AS rn
          FROM heartbeats h
          LEFT JOIN devices d
            ON upper(d.node_id) = upper(h.node_id)
            OR upper(d.eui64) = upper(h.node_id)
          LEFT JOIN otbrs od
            ON upper(od.eui64) = upper(h.node_id)
            OR upper(od.otbr_id) = upper(h.node_id)
          LEFT JOIN otbrs o
            ON o.otbr_id = coalesce(h.otbr_id, d.otbr_id, od.otbr_id)
          WHERE h.created_at >= :dayStart
            AND h.created_at <= :dayEnd
            ${parlimenFilter}
        ),
        selmos_hb AS (
          SELECT
            coalesce(nullif(btrim(h.lantern_id), ''), nullif(btrim(h.node_id), '')) AS identity_key,
            extract(hour from coalesce(h.refresh_time, h.generate_time) at time zone 'Asia/Kuala_Lumpur')::int AS hour,
            (
              lower(coalesce(h.secondary_status, '')) IN ('cut', 'power_loss', 'power cut', 'ac_loss')
              OR (
                h.voltage IS NOT NULL
                AND h.voltage < ${POWER_LOSS_VOLTAGE_THRESHOLD}
                AND lower(coalesce(h.final_status, '')) NOT IN ('off', '0')
              )
            ) AS is_critical,
            row_number() OVER (
              PARTITION BY
                coalesce(nullif(btrim(h.lantern_id), ''), nullif(btrim(h.node_id), '')),
                extract(hour from coalesce(h.refresh_time, h.generate_time) at time zone 'Asia/Kuala_Lumpur')::int
              ORDER BY h.refresh_time DESC NULLS LAST, h.generate_time DESC
            ) AS rn
          FROM selmos_heartbeats h
          WHERE (
              (h.refresh_time >= :dayStart AND h.refresh_time <= :dayEnd)
              OR (
                h.refresh_time IS NULL
                AND h.generate_time >= :dayStart
                AND h.generate_time <= :dayEnd
              )
            )
            ${selmosParlimenFilter}
        ),
        combined AS (
          SELECT identity_key, hour, is_critical FROM native_hb WHERE rn = 1
          UNION ALL
          SELECT identity_key, hour, is_critical FROM selmos_hb WHERE rn = 1
        )
        SELECT
          hour,
          count(DISTINCT identity_key) FILTER (WHERE is_critical = true)::int AS critical
        FROM combined
        WHERE hour >= 0 AND hour <= 23
        GROUP BY hour
        ORDER BY hour;
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          dayStart,
          dayEnd,
          ...(parlimen ? { parlimen } : {}),
        },
      }
    );

    rows.forEach((row) => {
      const h = Number(row.hour);
      if (h >= 0 && h < 24) {
        hourlyCounts[h] = Number(row.critical || 0);
      }
    });

    const trendData = hourlyCounts.map((critical, hour) => ({
      hour,
      time: `${hour.toString().padStart(2, '0')}:00`,
      critical,
    }));

    let maxCriticalHour = null;
    trendData.forEach((item) => {
      if (!maxCriticalHour || item.critical > maxCriticalHour.critical) {
        maxCriticalHour = item;
      }
    });

    return res.json({
      date: dateStr,
      trendData,
      maxCriticalHour,
    });
  } catch (e) {
    next(e);
  }
}


function makeKwhQueryParts(query = {}, { paged = false, from: fromOverride, to: toOverride } = {}) {
  const targetClass = normalizeTargetClass(query.node_class);
  const replacements = {
    from: fromOverride !== undefined ? fromOverride : parseDateStart(query.from),
    to: toOverride !== undefined ? toOverride : parseDateEnd(query.to),
  };
  const filters = ['k.ts IS NOT NULL'];

  if (paged) {
    const limit = clampInt(query.limit, 50, 1, 200);
    const page = clampInt(query.page, 1, 1, 100000);
    replacements.limit = limit;
    replacements.offset = (page - 1) * limit;
  }

  const validGroupSql = (expr) => `
    CASE
      WHEN ${expr} IS NOT NULL
       AND btrim(${expr}) <> ''
       AND upper(btrim(${expr})) NOT IN ('0', '-', 'N/A', 'NULL')
      THEN btrim(${expr})
    END
  `;

  const resolvedGroupSql = `coalesce(
    ${validGroupSql('d.group_id')},
    ${validGroupSql('k.group_id')},
    ${validGroupSql('o_self.group_id')},
    ${validGroupSql('o_parent.group_id')}
  )`;

  const resolvedParlimenSql = "coalesce(o_parent.parlimen, o_self.parlimen, '')";
  const resolvedNodeClassSql = `CASE
    WHEN lower(coalesce(k.node_class, '')) IN ('node-otbr', 'otbr') THEN 'node-otbr'
    WHEN lower(coalesce(k.node_class, '')) IN ('node-ftd', 'ftd') THEN 'node-ftd'
    WHEN o_self.otbr_type = 'NODE_OTBR' THEN 'node-otbr'
    ELSE 'node-ftd'
  END`;

  const parlimen = normalizeParlimenFilter(query.parlimen);
  if (parlimen) {
    filters.push(`${normalizedParlimenSql(resolvedParlimenSql)} = :parlimen`);
    replacements.parlimen = parlimen;
  }

  if (query.group_id) {
    filters.push(`coalesce(${resolvedGroupSql}, '') = :group_id`);
    replacements.group_id = String(query.group_id).trim();
  }

  if (query.otbr_id) {
    filters.push("coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id, '') = :otbr_id");
    replacements.otbr_id = String(query.otbr_id).trim();
  }

  if (targetClass !== 'all') {
    filters.push(`${resolvedNodeClassSql} = :node_class`);
    replacements.node_class = targetClass;
  }

  if (query.q) {
    filters.push(`(
      upper(coalesce(k.lantern_id, d.lantern_id, o_self.lantern_id, '')) LIKE :q OR
      upper(coalesce(k.eui64, k.node_id, d.eui64, d.node_id, o_self.eui64, o_self.otbr_id, '')) LIKE :q OR
      upper(coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id, '')) LIKE :q
    )`);
    replacements.q = `%${String(query.q).trim().toUpperCase()}%`;
  }

  const baseCte = `
    WITH all_readings AS (
      SELECT
        k.*,
        coalesce(
          nullif(btrim(coalesce(k.lantern_id, d.lantern_id, o_self.lantern_id)), ''),
          nullif(btrim(coalesce(k.eui64, d.eui64, o_self.eui64)), ''),
          nullif(btrim(coalesce(k.node_id, d.node_id, o_self.otbr_id)), ''),
          nullif(btrim(coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id)), '')
        ) AS identity_key,
        coalesce(k.lantern_id, d.lantern_id, o_self.lantern_id) AS resolved_lantern_id,
        coalesce(k.eui64, d.eui64, o_self.eui64) AS resolved_eui64,
        coalesce(k.node_id, d.node_id, o_self.otbr_id) AS resolved_node_id,
        coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id) AS resolved_otbr_id,
        ${resolvedGroupSql} AS resolved_group_id,
        ${resolvedParlimenSql} AS resolved_parlimen,
        ${resolvedNodeClassSql} AS resolved_node_class
      FROM kwh_reports k
      LEFT JOIN devices d
        ON (
          upper(d.eui64) = upper(coalesce(k.eui64, k.node_id, ''))
          OR upper(d.node_id) = upper(coalesce(k.node_id, k.eui64, ''))
        )
      LEFT JOIN otbrs o_parent
        ON o_parent.otbr_id = coalesce(k.otbr_id, d.otbr_id)
      LEFT JOIN otbrs o_self
        ON (
          upper(o_self.eui64) = upper(coalesce(k.eui64, k.node_id, ''))
          OR upper(o_self.otbr_id) = upper(coalesce(k.eui64, k.node_id, ''))
        )
      WHERE ${filters.join(' AND ')}
    ),
    readings_in_range AS (
      SELECT *
      FROM all_readings
      WHERE (:from IS NULL OR ts >= :from)
        AND (:to IS NULL OR ts <= :to)
    ),
    grouped_raw AS (
      SELECT
        r.identity_key,
        (array_agg(r.resolved_lantern_id ORDER BY r.ts DESC))[1] AS lantern_id,
        (array_agg(r.resolved_eui64 ORDER BY r.ts DESC))[1] AS eui64,
        (array_agg(r.resolved_node_id ORDER BY r.ts DESC))[1] AS node_id,
        (array_agg(r.resolved_otbr_id ORDER BY r.ts DESC))[1] AS otbr_id,
        (array_agg(r.resolved_parlimen ORDER BY r.ts DESC))[1] AS parlimen,
        (array_agg(r.resolved_group_id ORDER BY r.ts DESC))[1] AS group_id,
        (array_agg(r.resolved_node_class ORDER BY r.ts DESC))[1] AS node_class,
        (array_agg(r.kwh_total ORDER BY r.ts DESC))[1] AS total_kwh,
        (array_agg(r.kwh_total ORDER BY r.ts DESC))[1] AS latest_range_kwh,
        (array_agg(r.kwh_total ORDER BY r.ts ASC))[1] AS first_range_kwh,
        (
          SELECT ar.kwh_total
          FROM all_readings ar
          WHERE ar.identity_key = r.identity_key
            AND :from IS NOT NULL
            AND ar.ts < :from
          ORDER BY ar.ts DESC
          LIMIT 1
        ) AS baseline_kwh,
        max(r.ts) AS latest_update_at,
        max(r.ts) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'morning') AS morning_update_at,
        max(r.ts) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'evening') AS evening_update_at,
        max(r.ts) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'boot') AS boot_update_at,
        (array_agg(r.kwh_total ORDER BY r.ts DESC) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'morning'))[1] AS morning_kwh,
        (array_agg(r.kwh_total ORDER BY r.ts DESC) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'evening'))[1] AS evening_kwh,
        (array_agg(r.kwh_total ORDER BY r.ts DESC) FILTER (WHERE lower(coalesce(r.snapshot_type, '')) = 'boot'))[1] AS boot_kwh,
        bool_or(r.measurement_valid IS TRUE) AS measurement_valid,
        bool_or(r.measurement_fresh IS TRUE) AS measurement_fresh
      FROM readings_in_range r
      WHERE r.identity_key IS NOT NULL
      GROUP BY r.identity_key
    ),
    grouped AS (
      SELECT
        g.*,
        greatest(
          coalesce(g.latest_range_kwh, 0) - coalesce(g.baseline_kwh, g.first_range_kwh, g.latest_range_kwh, 0),
          0
        )::float AS period_kwh,
        CASE
          WHEN g.morning_kwh IS NOT NULL AND night_evening.evening_kwh IS NOT NULL
          THEN greatest(coalesce(g.morning_kwh, 0) - coalesce(night_evening.evening_kwh, 0), 0)
          WHEN g.morning_kwh IS NOT NULL AND g.evening_kwh IS NOT NULL
          THEN greatest(coalesce(g.morning_kwh, 0) - coalesce(g.evening_kwh, 0), 0)
          ELSE 0
        END::float AS night_kwh,
        night_evening.evening_ts AS night_evening_update_at,
        (coalesce(g.latest_range_kwh, 0) <= coalesce(g.baseline_kwh, g.first_range_kwh, g.latest_range_kwh, 0)) AS zero_usage,
        (
          greatest(
            coalesce(g.latest_range_kwh, 0) - coalesce(g.baseline_kwh, g.first_range_kwh, g.latest_range_kwh, 0),
            0
          ) > ${HIGH_USAGE_KWH_THRESHOLD}
        ) AS abnormal_usage
      FROM grouped_raw g
      LEFT JOIN LATERAL (
        SELECT ar.kwh_total AS evening_kwh, ar.ts AS evening_ts
        FROM all_readings ar
        WHERE ar.identity_key = g.identity_key
          AND lower(coalesce(ar.snapshot_type, '')) = 'evening'
          AND g.morning_update_at IS NOT NULL
          AND ar.ts < g.morning_update_at
        ORDER BY ar.ts DESC
        LIMIT 1
      ) night_evening ON true
    )
  `;

  return { baseCte, replacements };
}


async function getKwhByParlimen(query = {}, from = null, to = null) {
  const { baseCte, replacements } = makeKwhQueryParts(query, { from, to });
  const rows = await sequelize.query(`${baseCte}
    SELECT
      coalesce(parlimen, '') AS parlimen,
      coalesce(sum(period_kwh), 0)::float AS kwh,
      coalesce(sum(period_kwh), 0)::float AS period_kwh,
      coalesce(sum(night_kwh), 0)::float AS night_kwh,
      count(*) FILTER (WHERE morning_update_at IS NULL)::int AS missing_morning,
      count(*) FILTER (WHERE evening_update_at IS NULL)::int AS missing_evening,
      count(*) FILTER (WHERE boot_update_at IS NULL)::int AS missing_boot,
      count(*) FILTER (WHERE zero_usage IS TRUE)::int AS zero_usage_count,
      count(*) FILTER (WHERE abnormal_usage IS TRUE)::int AS abnormal_usage_count,
      (
        count(*) FILTER (WHERE morning_update_at IS NULL) +
        count(*) FILTER (WHERE evening_update_at IS NULL) +
        count(*) FILTER (WHERE boot_update_at IS NULL)
      )::int AS missing_reports
    FROM grouped
    GROUP BY coalesce(parlimen, '')
  `, { replacements, type: QueryTypes.SELECT });

  return rows;
}

async function getKwhGlobalSummary(query = {}, from = null, to = null) {
  const { baseCte, replacements } = makeKwhQueryParts(query, { from, to });

  const summaryRows = await sequelize.query(`${baseCte}
    SELECT
      coalesce(sum(total_kwh), 0)::float AS total_energy,
      coalesce(sum(period_kwh), 0)::float AS period_energy,
      coalesce(sum(night_kwh), 0)::float AS night_energy,
      count(*)::int AS reporting_nodes,
      count(*) FILTER (WHERE morning_update_at IS NULL OR evening_update_at IS NULL OR boot_update_at IS NULL)::int AS incomplete_reports,
      count(*) FILTER (WHERE zero_usage IS TRUE)::int AS zero_usage_count,
      count(*) FILTER (WHERE abnormal_usage IS TRUE)::int AS abnormal_usage_count
    FROM grouped
  `, { replacements, type: QueryTypes.SELECT });

  const topRows = await sequelize.query(`${baseCte}
    SELECT
      lantern_id,
      eui64,
      node_id,
      otbr_id,
      parlimen,
      group_id,
      node_class,
      total_kwh,
      period_kwh,
      night_kwh,
      latest_update_at
    FROM grouped
    ORDER BY period_kwh DESC NULLS LAST, latest_update_at DESC NULLS LAST
    LIMIT 1
  `, { replacements, type: QueryTypes.SELECT });

  const summary = summaryRows[0] || {};
  return {
    total_energy: toNumber(summary.total_energy),
    period_energy: toNumber(summary.period_energy),
    night_energy: toNumber(summary.night_energy),
    reporting_nodes: toNumber(summary.reporting_nodes),
    incomplete_reports: toNumber(summary.incomplete_reports),
    zero_usage_count: toNumber(summary.zero_usage_count),
    abnormal_usage_count: toNumber(summary.abnormal_usage_count),
    highest_usage: topRows[0] || null,
  };
}

function identityKeysForRow(row = {}) {
  return [
    row.lantern_id,
    row.identity_key,
    row.eui64,
    row.node_id,
    row.otbr_id,
  ].map((value) => normalizeText(value)).filter(Boolean);
}

function mapKwhRowsByIdentity(rows = []) {
  const map = new Map();
  for (const row of rows) {
    identityKeysForRow(row).forEach((key) => map.set(key, row));
  }
  return map;
}

function hasRequiredNightKwhReports(row = {}) {
  if (!row || !Object.keys(row).length) return false;
  return !!row.morning_update_at && !!(row.night_evening_update_at || row.evening_update_at);
}

function isNightHeartbeatFault(row = {}) {
  const status = normalizeText(row.night_heartbeat_status || row.night_ack_code || row.heartbeat_status || row.ack_code);
  const lanternStatus = normalizeText(row.lantern_status);
  return (
    toNumber(row.lantern_fault) === 1 ||
    lanternStatus === 'FAULTY' ||
    ['E3', 'FAULT', 'FAULTED', 'SENSOR_FAULT', 'POWER_ANOMALY', 'ABNORMAL'].includes(status)
  );
}

function isNightPowerCut(row = {}) {
  const status = normalizeText(row.night_heartbeat_status || row.night_ack_code || row.heartbeat_status || row.ack_code);
  const voltage = toNumber(row.night_vrms ?? row.vrms);
  const acStatus = row.night_ac_status ?? row.ac_status;
  return (
    toBoolean(row.is_powercut) === true ||
    ['E2', 'POWER_CUT', 'POWERCUT', 'AC_LOSS', 'AC_MISSING'].includes(status) ||
    Number(acStatus) === 0 ||
    (voltage > 0 && voltage < POWER_LOSS_VOLTAGE_THRESHOLD)
  );
}

function isNightSupplyFault(row = {}) {
  if (isNightPowerCut(row)) return false;
  const voltage = toNumber(row.night_vrms ?? row.vrms);
  return (
    toBoolean(row.is_supply_fault) === true ||
    (voltage > 0 && (voltage < LOW_VOLTAGE_THRESHOLD || voltage > HIGH_VOLTAGE_THRESHOLD))
  );
}

function isNightSensorFault(row = {}) {
  const status = normalizeText(row.night_heartbeat_status || row.night_ack_code || row.heartbeat_status || row.ack_code);
  const hasVsensorReading = row.night_vsensor !== null && row.night_vsensor !== undefined;
  return status === 'SENSOR_FAULT' || (hasVsensorReading && toNumber(row.night_vsensor) <= 0);
}

function isNightNodeFault(row = {}) {
  return toNumber(row.night_zcd ?? row.zcd) > 0;
}

function isNightLanternFault(row = {}) {
  const status = normalizeText(row.night_heartbeat_status || row.night_ack_code || row.heartbeat_status || row.ack_code);
  const lanternStatus = normalizeText(row.lantern_status);
  const power = toNumber(row.night_pwr ?? row.pwr);
  const brightness = toNumber(row.night_brightness ?? row.brightness);
  return (
    toBoolean(row.is_faulty) === true ||
    toNumber(row.lantern_fault) === 1 ||
    lanternStatus === 'FAULTY' ||
    ['E3', 'FAULT', 'FAULTED', 'POWER_ANOMALY', 'ABNORMAL'].includes(status) ||
    (brightness >= 100 && power < LANTERN_POWER_ON_WATTS)
  );
}

function nightSummaryStatusKey(status = '') {
  return status === 'lantern_fault' ? 'lantern_faults' : status;
}

function isNightFaultStatus(status = '') {
  return ['critical', 'lantern_fault', 'supply_fault', 'sensor_fault', 'node_fault', 'fault'].includes(status);
}

function classifyNightOperationRow(row = {}, kwh = {}) {
  const hasNightHeartbeat = row.has_night_heartbeat === true || row.has_night_heartbeat === 't';
  const kwhComplete = hasRequiredNightKwhReports(kwh);
  const expectedOn = true;

  if (!hasNightHeartbeat) {
    return {
      status: 'no_data',
      expectedOn,
      actualOn: null,
      missingHeartbeat: true,
      missingKwh: !kwhComplete,
    };
  }

  const actualPower = toNumber(row.night_pwr ?? row.pwr);
  const actualOn = actualPower > LANTERN_POWER_ON_WATTS;
  const powerCut = isNightPowerCut(row);
  const lanternFault = !powerCut && isNightLanternFault(row);
  const supplyFault = !powerCut && !lanternFault && isNightSupplyFault(row);
  const sensorFault = !powerCut && !lanternFault && !supplyFault && isNightSensorFault(row);
  const nodeFault = !powerCut && !lanternFault && !supplyFault && !sensorFault && isNightNodeFault(row);
  const failedToTurnOn = expectedOn && !actualOn && !powerCut && !lanternFault && !supplyFault && !sensorFault && !nodeFault;
  const warning = !kwhComplete || failedToTurnOn;

  if (powerCut) {
    return {
      status: 'critical',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  if (lanternFault) {
    return {
      status: 'lantern_fault',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  if (supplyFault) {
    return {
      status: 'supply_fault',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  if (sensorFault) {
    return {
      status: 'sensor_fault',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  if (nodeFault) {
    return {
      status: 'node_fault',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  if (warning) {
    return {
      status: 'warning',
      expectedOn,
      actualOn,
      missingHeartbeat: false,
      missingKwh: !kwhComplete,
    };
  }

  return {
    status: 'normal',
    expectedOn,
    actualOn,
    missingHeartbeat: false,
    missingKwh: false,
  };
}

function normalizeAlertStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (['active', 'resolved', 'acknowledged'].includes(status)) return status;
  return status || 'info';
}

function warningSeverity(type) {
  if (['FAILED_TO_TURN_ON', 'FAILED_TO_TURN_OFF', 'ZCD_FAULT', 'SENSOR_FAULT'].includes(type)) return 'high';
  if (['NO_HEARTBEAT_DURING_OPERATION', 'LOW_VOLTAGE', 'HIGH_VOLTAGE', 'HIGH_POWER_ANOMALY'].includes(type)) return 'medium';
  return 'low';
}

function warningActualReading(row = {}, patch = {}) {
  return {
    heartbeat_at: row.night_heartbeat_at || null,
    pwr: row.night_pwr ?? null,
    vrms: row.night_vrms ?? null,
    irms: row.night_irms ?? null,
    pf: row.night_pf ?? null,
    brightness: row.night_brightness ?? null,
    ack_code: row.night_ack_code || row.ack_code || null,
    gps_timefix: row.night_gps_timefix ?? null,
    zcd: row.night_zcd ?? null,
    vsensor: row.night_vsensor ?? null,
    ...patch,
  };
}

function makeWarningRow(type, row = {}, patch = {}) {
  const jalanId = row.jalan || row.group_id || null;
  const zone = row.parlimen || row.zone || null;

  return {
    time: patch.time || row.night_heartbeat_at || null,
    lantern_id: row.lantern_id || row.node_id || row.eui64 || null,
    eui64: row.eui64 || null,
    group_id: row.group_id || null,
    jalan_id: jalanId,
    zone,
    otbr_id: row.otbr_id || null,
    warning_type: type,
    severity: patch.severity || warningSeverity(type),
    expected_state: patch.expected_state || 'ON',
    actual_reading: warningActualReading(row, patch.actual_reading || {}),
    linked_event_id: row.linked_event_id ?? null,
    linked_alert_id: row.linked_alert_id ?? null,
    source: row.source || patch.source || 's5',
    status: normalizeAlertStatus(row.linked_alert_status || patch.status),
  };
}

function warningRowsForNightOperation(row = {}, kwh = {}, window = {}) {
  const warnings = [];
  const referenceDate = window.to instanceof Date ? window.to : new Date();
  const profileSource = profileArray(row.node_profiles).length ? 'lantern'
    : (profileArray(row.group_profiles).length ? 'group' : 'fallback');
  const activeProfile = row.node_active_profile ?? row.auto_profile ?? row.group_active_profile ?? 0;
  const profile = findProfile(
    profileSource === 'lantern' ? row.node_profiles : row.group_profiles,
    activeProfile,
  );
  const expected = profile ? profileExpectedForNow(profile, referenceDate) : {
    expectedOn: isExpectedLanternOn(row, referenceDate),
    dim: isExpectedLanternOn(row, referenceDate) ? 100 : 0,
  };
  const classification = classifyNightOperationRow(row, kwh);
  const hasNightHeartbeat = classification.missingHeartbeat === false;
  const kwhComplete = hasRequiredNightKwhReports(kwh);
  const actualPower = toNumber(row.night_pwr ?? row.pwr);
  const actualOn = hasNightHeartbeat ? actualPower > LANTERN_POWER_ON_WATTS : null;
  const expectedState = expected.expectedOn
    ? `ON${Number.isFinite(Number(expected.dim)) ? ` ${Number(expected.dim).toFixed(0)}%` : ''}`
    : 'OFF';

  if (classification.missingHeartbeat) {
    warnings.push(makeWarningRow('NO_HEARTBEAT_DURING_OPERATION', row, {
      time: window.to?.toISOString?.() || null,
      expected_state: 'Heartbeat report during operation window',
      actual_reading: { source: 'heartbeat', window_from: window.from?.toISOString?.() || null, window_to: window.to?.toISOString?.() || null },
      status: 'info',
    }));
  }

  if (!kwhComplete) {
    warnings.push(makeWarningRow('NO_KWH_REPORT', row, {
      time: kwh.latest_update_at || window.to?.toISOString?.() || null,
      expected_state: 'Evening and morning cumulative kWh reports',
      actual_reading: {
        source: 'kWh report',
        morning_update_at: kwh.morning_update_at || null,
        evening_update_at: kwh.night_evening_update_at || kwh.evening_update_at || null,
      },
      status: 'info',
    }));
  }

  if (hasNightHeartbeat && expected.expectedOn && !actualOn && !isNightHeartbeatFault(row) && !isNightPowerCut(row)) {
    warnings.push(makeWarningRow('FAILED_TO_TURN_ON', row, {
      expected_state: expectedState,
      actual_reading: {
        source: 'heartbeat',
        pwr: row.night_pwr ?? null,
        expected_profile_source: profileSource,
        expected_dim: expected.dim ?? null,
      },
    }));
  }

  if (hasNightHeartbeat && !expected.expectedOn && actualOn && !isNightHeartbeatFault(row) && !isNightPowerCut(row)) {
    warnings.push(makeWarningRow('FAILED_TO_TURN_OFF', row, {
      expected_state: expectedState,
      actual_reading: {
        source: 'heartbeat',
        pwr: row.night_pwr ?? null,
        expected_profile_source: profileSource,
        expected_dim: expected.dim ?? null,
      },
    }));
  }

  if (hasNightHeartbeat && expected.expectedOn && actualOn && actualPower < LANTERN_RATED_POWER_WATTS * LOW_POWER_RATIO) {
    warnings.push(makeWarningRow('LOW_POWER_WHILE_ON', row, {
      expected_state: expectedState,
      actual_reading: { source: 'heartbeat', pwr: row.night_pwr ?? null, threshold_w: Number((LANTERN_RATED_POWER_WATTS * LOW_POWER_RATIO).toFixed(2)) },
    }));
  }

  if (hasNightHeartbeat && expected.expectedOn && actualOn && actualPower > LANTERN_RATED_POWER_WATTS * HIGH_POWER_RATIO) {
    warnings.push(makeWarningRow('HIGH_POWER_ANOMALY', row, {
      expected_state: expectedState,
      actual_reading: { source: 'heartbeat', pwr: row.night_pwr ?? null, threshold_w: Number((LANTERN_RATED_POWER_WATTS * HIGH_POWER_RATIO).toFixed(2)) },
    }));
  }

  const voltage = toNumber(row.night_vrms);
  if (hasNightHeartbeat && voltage > 0 && voltage < LOW_VOLTAGE_THRESHOLD) {
    warnings.push(makeWarningRow('LOW_VOLTAGE', row, {
      actual_reading: { source: 'heartbeat', vrms: row.night_vrms, threshold_v: LOW_VOLTAGE_THRESHOLD },
    }));
  }

  if (hasNightHeartbeat && voltage > HIGH_VOLTAGE_THRESHOLD) {
    warnings.push(makeWarningRow('HIGH_VOLTAGE', row, {
      actual_reading: { source: 'heartbeat', vrms: row.night_vrms, threshold_v: HIGH_VOLTAGE_THRESHOLD },
    }));
  }

  const pf = toNumber(row.night_pf);
  if (hasNightHeartbeat && pf > 0 && pf < LOW_POWER_FACTOR_THRESHOLD) {
    warnings.push(makeWarningRow('ABNORMAL_POWER_FACTOR', row, {
      actual_reading: { source: 'heartbeat', pf: row.night_pf, threshold: LOW_POWER_FACTOR_THRESHOLD },
    }));
  }

  if (hasNightHeartbeat && toNumber(row.night_gps_timefix) === 0) {
    warnings.push(makeWarningRow('GPS_TIME_INVALID', row, {
      actual_reading: { source: 'heartbeat', gps_timefix: row.night_gps_timefix },
    }));
  }

  if (hasNightHeartbeat && toNumber(row.night_zcd) > 0) {
    warnings.push(makeWarningRow('ZCD_FAULT', row, {
      actual_reading: { source: 'heartbeat', zcd: row.night_zcd },
    }));
  }

  const hasVsensorReading = row.night_vsensor !== null && row.night_vsensor !== undefined;
  if (hasNightHeartbeat && ((hasVsensorReading && toNumber(row.night_vsensor) <= 0) || normalizeText(row.night_ack_code).includes('SENSOR'))) {
    warnings.push(makeWarningRow('SENSOR_FAULT', row, {
      actual_reading: { source: 'heartbeat', vsensor: row.night_vsensor ?? null, ack_code: row.night_ack_code || null },
    }));
  }

  return warnings;
}

function filterWarnings(items = [], query = {}) {
  const severity = String(query.severity || '').trim().toLowerCase();
  if (!severity || severity === 'all') return items;
  return items.filter((item) => item.severity === severity);
}

async function getNightOperationDataset(query = {}, window = nightOperationWindow(query)) {
  const { from, to } = window;
  const { whereSql, replacements: nodeReplacements } = makeNightOperationNodeFilter(query);

  const [nodeRows, kwhRows] = await Promise.all([
    sequelize.query(`${ANALYTICS_NODES_CTE}
      SELECT
        c.*,
        night_hb.ack_code AS night_ack_code,
        lower(coalesce(night_hb.ack_code, '')) AS night_heartbeat_status,
        night_hb.pwr AS night_pwr,
        night_hb.vrms AS night_vrms,
        night_hb.irms AS night_irms,
        night_hb.pf AS night_pf,
        night_hb.brightness AS night_brightness,
        night_hb.ac_status AS night_ac_status,
        night_hb.dc_status AS night_dc_status,
        night_hb.gps_timefix AS night_gps_timefix,
        night_hb.zcd AS night_zcd,
        night_hb.vsensor AS night_vsensor,
        night_hb.created_at AS night_heartbeat_at,
        (night_hb.created_at IS NOT NULL) AS has_night_heartbeat,
        lp_node.profiles AS node_profiles,
        lp_node.active_profile AS node_active_profile,
        lp_group.profiles AS group_profiles,
        lp_group.active_profile AS group_active_profile,
        linked_event.id AS linked_event_id,
        linked_alert.id AS linked_alert_id,
        linked_alert.status AS linked_alert_status
      FROM classified c
      LEFT JOIN lantern_profiles lp_node
        ON (
          upper(lp_node.lantern_id) = upper(coalesce(c.lantern_id, ''))
          OR upper(lp_node.eui64) = upper(coalesce(c.eui64, c.node_id, ''))
        )
      LEFT JOIN lantern_profiles lp_group
        ON upper(lp_group.lantern_id) = upper(concat('__GROUP__:', coalesce(c.group_id, '')))
      LEFT JOIN LATERAL (
        SELECT
          h.ack_code,
          h.pwr,
          h.vrms,
          h.irms,
          h.pf,
          h.dim_ctrl AS brightness,
          h.ac_status,
          h.dc_status,
          h.gps_timefix,
          h.zcd,
          h.vsensor,
          h.created_at
        FROM heartbeats h
        WHERE h.created_at >= :from
          AND h.created_at <= :to
          AND nullif(btrim(coalesce(h.node_id, h.otbr_id, '')), '') IS NOT NULL
          AND (
            upper(coalesce(h.node_id, '')) = upper(coalesce(c.node_id, '')) OR
            upper(coalesce(h.node_id, '')) = upper(coalesce(c.eui64, '')) OR
            upper(coalesce(h.node_id, '')) = upper(coalesce(c.otbr_id, '')) OR
            upper(coalesce(h.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
          )
        ORDER BY h.created_at DESC
        LIMIT 1
      ) night_hb ON true
      LEFT JOIN LATERAL (
        SELECT de.id
        FROM device_events de
        WHERE de.created_at >= :from
          AND de.created_at <= :to
          AND (
            upper(coalesce(de.eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
            upper(coalesce(de.ftd_eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
            upper(coalesce(de.node_id, '')) = upper(coalesce(c.node_id, c.eui64, '')) OR
            upper(coalesce(de.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
          )
        ORDER BY de.created_at DESC
        LIMIT 1
      ) linked_event ON true
      LEFT JOIN LATERAL (
        SELECT da.id, da.status
        FROM device_alerts da
        WHERE (
            upper(coalesce(da.eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
            upper(coalesce(da.ftd_eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
            upper(coalesce(da.node_id, '')) = upper(coalesce(c.node_id, c.eui64, '')) OR
            upper(coalesce(da.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
          )
          AND (
            da.status IN ('active', 'acknowledged') OR
            da.last_seen_at BETWEEN :from AND :to OR
            da.resolved_at BETWEEN :from AND :to
          )
        ORDER BY
          CASE WHEN da.status = 'active' THEN 0 WHEN da.status = 'acknowledged' THEN 1 ELSE 2 END,
          da.last_seen_at DESC NULLS LAST,
          da.updated_at DESC NULLS LAST
        LIMIT 1
      ) linked_alert ON true
      ${whereSql}
    `, {
      replacements: { ...nodeReplacements, from, to },
      type: QueryTypes.SELECT,
    }),
    (async () => {
      const { baseCte, replacements } = makeKwhQueryParts(query, { from, to });
      return sequelize.query(`${baseCte}
        SELECT
          identity_key,
          lantern_id,
          eui64,
          node_id,
          otbr_id,
          parlimen,
          group_id,
          node_class,
          night_kwh,
          latest_update_at,
          morning_update_at,
          evening_update_at,
          night_evening_update_at
        FROM grouped
      `, { replacements, type: QueryTypes.SELECT });
    })(),
  ]);

  const kwhByKey = mapKwhRowsByIdentity(kwhRows);
  const rows = nodeRows.map((row) => ({
    row,
    kwh: identityKeysForRow(row).map((key) => kwhByKey.get(key)).find(Boolean) || {},
  }));
  const warnings = rows.flatMap(({ row, kwh }) => warningRowsForNightOperation(row, kwh, { from, to }));

  return { from, to, rows, warnings };
}

function summarizeNightOperationDataset(dataset = {}) {
  const summary = {
    total_lanterns: 0,
    normal: 0,
    warning: 0,
    critical: 0,
    supply_fault: 0,
    sensor_fault: 0,
    node_fault: 0,
    lantern_faults: 0,
    fault: 0,
    no_data: 0,
    operation_compliance_pct: 0,
    heartbeat_reporting_rate_pct: 0,
    uptime_pct: 0,
    sla_target_pct: SLA_TARGET_PCT,
    sla_performance_pct: 0,
    sla_status: 'no_data',
    total_night_kwh: 0,
    avg_night_kwh: 0,
    missing_heartbeat: 0,
    missing_kwh_report: 0,
  };

  for (const { row, kwh } of dataset.rows || []) {
    const classification = classifyNightOperationRow(row, kwh);
    const statusKey = nightSummaryStatusKey(classification.status);
    summary.total_lanterns += 1;
    if (summary[statusKey] !== undefined) summary[statusKey] += 1;
    summary.missing_heartbeat += classification.missingHeartbeat ? 1 : 0;
    summary.missing_kwh_report += classification.missingKwh ? 1 : 0;
    summary.total_night_kwh += toNumber(kwh.night_kwh);
  }

  summary.fault = summary.critical
    + summary.supply_fault
    + summary.sensor_fault
    + summary.node_fault
    + summary.lantern_faults;
  summary.active_warnings = summary.warning + summary.fault;
  summary.power_loss = 0;
  summary.blackout = 0;

  const complianceBase = summary.total_lanterns - summary.no_data;
  summary.operation_compliance_pct = complianceBase > 0
    ? Number(((summary.normal / complianceBase) * 100).toFixed(1))
    : 0;
  summary.heartbeat_reporting_rate_pct = summary.total_lanterns > 0
    ? Number((((summary.total_lanterns - summary.missing_heartbeat) / summary.total_lanterns) * 100).toFixed(1))
    : 0;
  summary.uptime_pct = summary.heartbeat_reporting_rate_pct;
  summary.sla_performance_pct = summary.operation_compliance_pct;
  summary.sla_status = summary.total_lanterns > 0
    ? (summary.sla_performance_pct >= SLA_TARGET_PCT ? 'met' : 'missed')
    : 'no_data';
  summary.total_night_kwh = Number(summary.total_night_kwh.toFixed(3));
  summary.avg_night_kwh = summary.total_lanterns > 0
    ? Number((summary.total_night_kwh / summary.total_lanterns).toFixed(3))
    : 0;

  return summary;
}

function makeZoneBucket(map, zone, patch = {}) {
  const key = String(zone || 'Unknown').trim() || 'Unknown';
  if (!map.has(key)) {
    map.set(key, {
      zone: key,
      parlimen: patch.parlimen || key,
      warning_count: 0,
      high: 0,
      medium: 0,
      low: 0,
      active_alerts: 0,
      affected_lanterns: 0,
      warning_types: {},
      last_seen_at: null,
    });
  }
  return map.get(key);
}

function topWarningType(warningTypes = {}) {
  return Object.entries(warningTypes)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
}

function operationDateFromNightQuery(query = {}) {
  const explicit = String(query.operation_date || query.operationDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(explicit)) return explicit;
  const window = nightOperationWindow(query);
  return formatMalaysiaDate(window.to);
}

function hasExplicitOperationDate(query = {}) {
  const explicit = String(query.operation_date || query.operationDate || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(explicit);
}

function makeDailyNightScopeFilter(query = {}, alias = 'd') {
  const filters = [];
  const replacements = {};
  const parlimen = normalizeParlimenFilter(query.parlimen);

  if (parlimen) {
    filters.push(`${normalizedParlimenSql(`${alias}.parlimen`)} = :parlimen`);
    replacements.parlimen = parlimen;
  }
  for (const field of ['group_id', 'otbr_id', 'lantern_id', 'eui64']) {
    if (query[field] !== undefined && query[field] !== null && String(query[field]).trim() !== '') {
      filters.push(`upper(coalesce(${alias}.${field}, '')) = :${field}`);
      replacements[field] = String(query[field]).trim().toUpperCase();
    }
  }
  const targetClass = normalizeTargetClass(query.node_class);
  if (targetClass !== 'all') {
    filters.push(`${alias}.node_class = :node_class`);
    replacements.node_class = targetClass;
  }

  return {
    whereSql: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    filters,
    replacements,
  };
}

function makeDailyNightFilter(query = {}, alias = 'd') {
  const scope = makeDailyNightScopeFilter(query, alias);
  const filters = [`${alias}.operation_date = :operation_date`, ...scope.filters];

  return {
    whereSql: `WHERE ${filters.join(' AND ')}`,
    replacements: scope.replacements,
  };
}

async function latestStoredNightOperationDate(query = {}) {
  const { whereSql, replacements } = makeDailyNightScopeFilter(query);
  const rows = await sequelize.query(`
    SELECT d.operation_date::text AS operation_date
    FROM night_operation_lantern_daily d
    ${whereSql}
    GROUP BY d.operation_date
    ORDER BY d.operation_date DESC
    LIMIT 1
  `, {
    replacements,
    type: QueryTypes.SELECT,
  });
  return rows[0]?.operation_date || null;
}

function dailySummaryFromRow(row = {}) {
  const totalLanterns = toNumber(row.total_lanterns);
  const noData = toNumber(row.no_data);
  const normal = toNumber(row.normal);
  const warning = toNumber(row.warning);
  const critical = toNumber(row.critical) + toNumber(row.power_cut) + toNumber(row.power_loss) + toNumber(row.blackout);
  const supplyFault = toNumber(row.supply_fault ?? row.supply_faults);
  const sensorFault = toNumber(row.sensor_fault ?? row.sensor_faults);
  const nodeFault = toNumber(row.node_fault ?? row.node_faults ?? row.day_burner ?? row.day_burners);
  const lanternFault = toNumber(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault) + toNumber(row.fault);
  const fault = critical + supplyFault + sensorFault + nodeFault + lanternFault;
  const totalNightKwh = Number(toNumber(row.total_night_kwh).toFixed(3));
  const complianceBase = totalLanterns - noData;
  const operationCompliancePct = complianceBase > 0
    ? Number(((normal / complianceBase) * 100).toFixed(1))
    : 0;
  const heartbeatReportingRatePct = totalLanterns > 0
    ? Number((((totalLanterns - noData) / totalLanterns) * 100).toFixed(1))
    : 0;

  return {
    total_lanterns: totalLanterns,
    normal,
    warning,
    critical,
    supply_fault: supplyFault,
    sensor_fault: sensorFault,
    node_fault: nodeFault,
    lantern_faults: lanternFault,
    fault,
    no_data: noData,
    operation_compliance_pct: operationCompliancePct,
    total_night_kwh: totalNightKwh,
    avg_night_kwh: totalLanterns > 0 ? Number((totalNightKwh / totalLanterns).toFixed(3)) : 0,
    consumption_accumulator_kwh: totalNightKwh,
    avg_consumption_accumulator_kwh: totalLanterns > 0 ? Number((totalNightKwh / totalLanterns).toFixed(3)) : 0,
    heartbeat_reporting_rate_pct: heartbeatReportingRatePct,
    uptime_pct: heartbeatReportingRatePct,
    sla_target_pct: SLA_TARGET_PCT,
    sla_performance_pct: operationCompliancePct,
    sla_status: totalLanterns > 0 ? (operationCompliancePct >= SLA_TARGET_PCT ? 'met' : 'missed') : 'no_data',
    active_warnings: warning + fault,
    repeated_fault_locations: 0,
    failed_on_duration_minutes: Number(toNumber(row.off_minutes).toFixed(1)),
    missing_heartbeat: noData,
    missing_kwh_report: toNumber(row.missing_kwh_report),
    power_loss: toNumber(row.power_loss),
    blackout: toNumber(row.blackout),
  };
}

async function getStoredNightSummary(operationDate, query = {}) {
  const { whereSql, replacements } = makeDailyNightFilter(query);
  const [summaryRows, detailRows, uptimeByParlimen, uptimeByJalan, turnOnRows, turnOnTimelineRows] = await Promise.all([
    sequelize.query(`
    SELECT
      count(*)::int AS total_lanterns,
      count(*) FILTER (WHERE d.worst_state = 'normal')::int AS normal,
      count(*) FILTER (WHERE d.worst_state = 'warning')::int AS warning,
      count(*) FILTER (WHERE d.worst_state IN ('critical', 'power_cut'))::int AS critical,
      count(*) FILTER (WHERE d.worst_state = 'fault')::int AS fault,
      count(*) FILTER (WHERE d.worst_state IN ('lantern_fault', 'lantern_faulty', 'faulty'))::int AS lantern_faults,
      count(*) FILTER (WHERE d.worst_state = 'supply_fault')::int AS supply_fault,
      count(*) FILTER (WHERE d.worst_state = 'sensor_fault')::int AS sensor_fault,
      count(*) FILTER (WHERE d.worst_state IN ('node_fault', 'day_burner'))::int AS node_fault,
      count(*) FILTER (WHERE d.worst_state = 'power_loss')::int AS power_loss,
      count(*) FILTER (WHERE d.worst_state = 'blackout')::int AS blackout,
      count(*) FILTER (WHERE d.worst_state = 'no_data')::int AS no_data,
      coalesce(sum(d.energy_kwh), 0)::float AS total_night_kwh,
      count(*) FILTER (WHERE coalesce(d.energy_kwh, 0) = 0)::int AS missing_kwh_report,
      coalesce(sum(d.off_minutes), 0)::float AS off_minutes,
      min(d.window_from) AS window_from,
      max(d.window_to) AS window_to
    FROM night_operation_lantern_daily d
    ${whereSql}
  `, {
      replacements: { ...replacements, operation_date: operationDate },
      type: QueryTypes.SELECT,
    }),
    query.summary_only === 'true'
      ? Promise.resolve([])
      : sequelize.query(`
        SELECT
          d.lantern_id,
          d.eui64,
          d.node_id,
          d.otbr_id,
          d.group_id,
          d.parlimen,
          d.worst_state,
          d.heartbeat_count,
          d.first_heartbeat_at,
          d.last_heartbeat_at,
          d.avg_vrms,
          d.avg_pwr,
          d.peak_pwr,
          d.expected_state_snapshot,
          d.expected_pwm_snapshot,
          CASE
            WHEN d.node_class = 'selmos'
              AND (upper(coalesce(d.expected_state_snapshot, '')) = 'ON' OR coalesce(d.expected_pwm_snapshot, 0) > 0)
            THEN d.window_from
            ELSE NULL
          END AS expected_on_at,
          d.first_on_at,
          d.turn_on_status,
          d.turn_on_delay_minutes
        FROM night_operation_lantern_daily d
        ${whereSql}
        ORDER BY
          CASE d.worst_state
            WHEN 'critical' THEN 0
            WHEN 'supply_fault' THEN 1
            WHEN 'sensor_fault' THEN 2
            WHEN 'node_fault' THEN 3
            WHEN 'lantern_fault' THEN 4
            WHEN 'warning' THEN 5
            WHEN 'no_data' THEN 6
            ELSE 7
          END,
          d.parlimen NULLS LAST,
          d.group_id NULLS LAST,
          d.lantern_id NULLS LAST,
          d.eui64 NULLS LAST
      `, {
        replacements: { ...replacements, operation_date: operationDate },
        type: QueryTypes.SELECT,
      }),
    sequelize.query(`
      SELECT
        coalesce(nullif(d.parlimen, ''), 'Unknown') AS name,
        count(*)::int AS total_lanterns,
        round((sum(least(coalesce(d.online_minutes, 0), 720)) / nullif(count(*) * 720, 0) * 100)::numeric, 1)::float AS operational_uptime_pct,
        round((sum(least(coalesce(d.reporting_minutes, 0), 720)) / nullif(count(*) * 720, 0) * 100)::numeric, 1)::float AS reporting_availability_pct,
        greatest(0, (count(*) * 720) - sum(least(coalesce(d.online_minutes, 0), 720)))::float AS issue_minutes
      FROM night_operation_lantern_daily d
      ${whereSql}
      GROUP BY coalesce(nullif(d.parlimen, ''), 'Unknown')
      ORDER BY operational_uptime_pct ASC NULLS LAST, total_lanterns DESC
    `, {
      replacements: { ...replacements, operation_date: operationDate },
      type: QueryTypes.SELECT,
    }),
    sequelize.query(`
      SELECT
        coalesce(nullif(d.group_id, ''), 'Unknown road') AS name,
        coalesce(nullif(d.parlimen, ''), 'Unknown') AS parlimen,
        count(*)::int AS total_lanterns,
        round((sum(least(coalesce(d.online_minutes, 0), 720)) / nullif(count(*) * 720, 0) * 100)::numeric, 1)::float AS operational_uptime_pct,
        round((sum(least(coalesce(d.reporting_minutes, 0), 720)) / nullif(count(*) * 720, 0) * 100)::numeric, 1)::float AS reporting_availability_pct,
        greatest(0, (count(*) * 720) - sum(least(coalesce(d.online_minutes, 0), 720)))::float AS issue_minutes
      FROM night_operation_lantern_daily d
      ${whereSql}
      GROUP BY coalesce(nullif(d.group_id, ''), 'Unknown road'), coalesce(nullif(d.parlimen, ''), 'Unknown')
      ORDER BY operational_uptime_pct ASC NULLS LAST, total_lanterns DESC
      LIMIT 250
    `, {
      replacements: { ...replacements, operation_date: operationDate },
      type: QueryTypes.SELECT,
    }),
    sequelize.query(`
      SELECT
        count(*)::int AS total_lanterns,
        count(*) FILTER (WHERE d.turn_on_status = 'on_time')::int AS on_time,
        count(*) FILTER (WHERE d.turn_on_status = 'late_on')::int AS late_on,
        count(*) FILTER (WHERE d.turn_on_status = 'never_on')::int AS never_on,
        count(*) FILTER (WHERE d.turn_on_status IS NULL OR d.turn_on_status = 'no_data')::int AS no_data,
        count(*) FILTER (WHERE d.first_on_at IS NOT NULL)::int AS on_by_cutoff
      FROM night_operation_lantern_daily d
      ${whereSql}
    `, {
      replacements: { ...replacements, operation_date: operationDate },
      type: QueryTypes.SELECT,
    }),
    sequelize.query(`
      SELECT
        to_char(date_trunc('hour', d.first_on_at AT TIME ZONE 'Asia/Kuala_Lumpur'), 'HH24:00') AS label,
        d.turn_on_status AS classification,
        count(*)::int AS lanterns
      FROM night_operation_lantern_daily d
      ${whereSql}
        AND d.first_on_at IS NOT NULL
      GROUP BY date_trunc('hour', d.first_on_at AT TIME ZONE 'Asia/Kuala_Lumpur'), d.turn_on_status
      ORDER BY
        date_trunc('hour', d.first_on_at AT TIME ZONE 'Asia/Kuala_Lumpur'),
        CASE d.turn_on_status WHEN 'on_time' THEN 0 ELSE 1 END
    `, {
      replacements: { ...replacements, operation_date: operationDate },
      type: QueryTypes.SELECT,
    }),
  ]);

  const row = summaryRows[0] || {};
  if (!toNumber(row.total_lanterns)) return null;
  const turnOn = turnOnRows[0] || {};
  const turnOnTotal = toNumber(turnOn.total_lanterns);
  const pct = (value) => turnOnTotal > 0 ? Number(((toNumber(value) / turnOnTotal) * 100).toFixed(1)) : 0;
  let cumulative = 0;
  const timeline = turnOnTimelineRows.map((bucket) => {
    cumulative += toNumber(bucket.lanterns);
    return {
      ...bucket,
      percentage: pct(bucket.lanterns),
      cumulative_percentage: pct(cumulative),
    };
  });

  return {
    window: {
      from: row.window_from ? new Date(row.window_from).toISOString() : null,
      to: row.window_to ? new Date(row.window_to).toISOString() : null,
    },
    summary: dailySummaryFromRow(row),
    turn_on_analysis: {
      total_lanterns: turnOnTotal,
      expected_on_time: '19:00',
      on_time_grace_minutes: SWITCH_ON_GRACE_MINUTES,
      on_time_until: `${String(19 + Math.floor(SWITCH_ON_GRACE_MINUTES / 60)).padStart(2, '0')}:${String(SWITCH_ON_GRACE_MINUTES % 60).padStart(2, '0')}`,
      late_on_until: '07:00',
      on_time: toNumber(turnOn.on_time),
      on_time_pct: pct(turnOn.on_time),
      late_on: toNumber(turnOn.late_on),
      late_on_pct: pct(turnOn.late_on),
      never_on: toNumber(turnOn.never_on),
      never_on_pct: pct(turnOn.never_on),
      no_data: toNumber(turnOn.no_data),
      no_data_pct: pct(turnOn.no_data),
      on_by_cutoff: toNumber(turnOn.on_by_cutoff),
      on_by_cutoff_pct: pct(turnOn.on_by_cutoff),
      timeline,
      lanterns: detailRows,
    },
    uptime_by_parlimen: uptimeByParlimen,
    uptime_by_jalan: uptimeByJalan,
  };
}

export async function generateNightOperationDailyHandler(req, res, next) {
  try {
    const options = {
      operationDate: req.body?.operation_date || req.body?.operationDate || req.query?.operation_date || req.query?.operationDate,
      days: req.body?.days || req.query?.days || 1,
    };
    const result = await generateNightOperationDaily(options);
    return res.json({
      ok: true,
      ...result,
    });
  } catch (e) {
    next(e);
  }
}

export async function nightOperationSummary(req, res, next) {
  try {
    const { from, to } = nightOperationWindow(req.query || {});
    const operationDate = hasExplicitOperationDate(req.query || {})
      ? operationDateFromNightQuery(req.query || {})
      : (await latestStoredNightOperationDate(req.query || {})) || operationDateFromNightQuery(req.query || {});
    const stored = await getStoredNightSummary(operationDate, req.query || {});
    if (stored) {
      return res.json({
        window: stored.window,
        accumulator: {
          period: 'night',
          from: stored.window.from,
          to: stored.window.to,
        },
        filters: nightOperationFilters(req.query || {}),
        source: 'night_operation_lantern_daily',
        operation_date: operationDate,
        summary: stored.summary,
        turn_on_analysis: stored.turn_on_analysis,
        uptime_by_parlimen: stored.uptime_by_parlimen,
        uptime_by_jalan: stored.uptime_by_jalan,
      });
    }

    const accumulator = accumulatorWindow(req.query || {});
    const filters = nightOperationFilters(req.query || {});
    const { whereSql, replacements: nodeReplacements } = makeNightOperationNodeFilter(req.query || {});

    const [nodeRows, kwhRows, accumulatorRows] = await Promise.all([
      sequelize.query(`${ANALYTICS_NODES_CTE}
        SELECT
          c.*,
          night_hb.ack_code AS night_ack_code,
          lower(coalesce(night_hb.ack_code, '')) AS night_heartbeat_status,
          night_hb.pwr AS night_pwr,
          night_hb.vrms AS night_vrms,
          night_hb.irms AS night_irms,
          night_hb.pf AS night_pf,
          night_hb.brightness AS night_brightness,
          night_hb.ac_status AS night_ac_status,
          night_hb.dc_status AS night_dc_status,
          night_hb.gps_timefix AS night_gps_timefix,
          night_hb.zcd AS night_zcd,
          night_hb.vsensor AS night_vsensor,
          night_hb.created_at AS night_heartbeat_at,
          (night_hb.created_at IS NOT NULL) AS has_night_heartbeat,
          linked_alert.id AS linked_alert_id,
          linked_alert.status AS linked_alert_status
        FROM classified c
        LEFT JOIN LATERAL (
          SELECT
            h.ack_code,
            h.pwr,
            h.vrms,
            h.irms,
            h.pf,
            h.dim_ctrl AS brightness,
            h.ac_status,
            h.dc_status,
            h.gps_timefix,
            h.zcd,
            h.vsensor,
            h.created_at
          FROM heartbeats h
          WHERE h.created_at >= :from
            AND h.created_at <= :to
            AND nullif(btrim(coalesce(h.node_id, h.otbr_id, '')), '') IS NOT NULL
            AND (
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.node_id, '')) OR
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.eui64, '')) OR
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.otbr_id, '')) OR
              upper(coalesce(h.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
            )
          ORDER BY h.created_at DESC
          LIMIT 1
        ) night_hb ON true
        LEFT JOIN LATERAL (
          SELECT da.id, da.status
          FROM device_alerts da
          WHERE (
              upper(coalesce(da.eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(da.ftd_eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(da.node_id, '')) = upper(coalesce(c.node_id, c.eui64, '')) OR
              upper(coalesce(da.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
            )
            AND da.status IN ('active', 'acknowledged')
          ORDER BY
            CASE WHEN da.status = 'active' THEN 0 WHEN da.status = 'acknowledged' THEN 1 ELSE 2 END,
            da.last_seen_at DESC NULLS LAST,
            da.updated_at DESC NULLS LAST
          LIMIT 1
        ) linked_alert ON true
        ${whereSql}
      `, {
        replacements: { ...nodeReplacements, from, to },
        type: QueryTypes.SELECT,
      }),
      (async () => {
        const { baseCte, replacements } = makeKwhQueryParts(req.query || {}, { from, to });
        return sequelize.query(`${baseCte}
          SELECT
            identity_key,
            lantern_id,
            eui64,
            node_id,
            otbr_id,
            parlimen,
            group_id,
            node_class,
            night_kwh,
            morning_update_at,
            evening_update_at,
            night_evening_update_at
          FROM grouped
        `, { replacements, type: QueryTypes.SELECT });
      })(),
      (async () => {
        const { baseCte, replacements } = makeKwhQueryParts(req.query || {}, {
          from: accumulator.from,
          to: accumulator.to,
        });
        return sequelize.query(`${baseCte}
          SELECT
            identity_key,
            lantern_id,
            eui64,
            node_id,
            otbr_id,
            period_kwh,
            night_kwh
          FROM grouped
        `, { replacements, type: QueryTypes.SELECT });
      })(),
    ]);

    const kwhByKey = mapKwhRowsByIdentity(kwhRows);
    const accumulatorByKey = mapKwhRowsByIdentity(accumulatorRows);
    const summary = {
      total_lanterns: nodeRows.length,
      normal: 0,
      warning: 0,
      critical: 0,
      supply_fault: 0,
      sensor_fault: 0,
      node_fault: 0,
      lantern_faults: 0,
      fault: 0,
      no_data: 0,
      operation_compliance_pct: 0,
      total_night_kwh: 0,
      avg_night_kwh: 0,
      consumption_accumulator_kwh: 0,
      avg_consumption_accumulator_kwh: 0,
      heartbeat_reporting_rate_pct: 0,
      uptime_pct: 0,
      sla_target_pct: SLA_TARGET_PCT,
      sla_performance_pct: 0,
      sla_status: 'no_data',
      active_warnings: 0,
      repeated_fault_locations: 0,
      failed_on_duration_minutes: 0,
      missing_heartbeat: 0,
      missing_kwh_report: 0,
    };
    const repeatedFaultMap = new Map();

    for (const row of nodeRows) {
      const kwh = identityKeysForRow(row).map((key) => kwhByKey.get(key)).find(Boolean) || {};
      const accumulatorKwh = identityKeysForRow(row).map((key) => accumulatorByKey.get(key)).find(Boolean) || {};
      const classification = classifyNightOperationRow(row, kwh);
      const statusKey = nightSummaryStatusKey(classification.status);

      if (summary[statusKey] !== undefined) summary[statusKey] += 1;
      summary.missing_heartbeat += classification.missingHeartbeat ? 1 : 0;
      summary.missing_kwh_report += classification.missingKwh ? 1 : 0;
      summary.active_warnings += (
        classification.status === 'warning' ||
        isNightFaultStatus(classification.status) ||
        row.linked_alert_status === 'active' ||
        row.linked_alert_status === 'acknowledged'
      ) ? 1 : 0;
      summary.total_night_kwh += toNumber(kwh.night_kwh);
      summary.consumption_accumulator_kwh += accumulator.period === 'night'
        ? toNumber(accumulatorKwh.night_kwh)
        : toNumber(accumulatorKwh.period_kwh);

      if (isNightFaultStatus(classification.status)) {
        const faultKey = [
          normalizeText(row.parlimen || 'UNKNOWN'),
          normalizeText(row.group_id || row.jalan || row.otbr_id || row.lantern_id || row.eui64 || 'UNKNOWN'),
        ].join('|');
        repeatedFaultMap.set(faultKey, (repeatedFaultMap.get(faultKey) || 0) + 1);
      }
    }

    summary.fault = summary.critical
      + summary.supply_fault
      + summary.sensor_fault
      + summary.node_fault
      + summary.lantern_faults;

    const complianceBase = summary.total_lanterns - summary.no_data;
    summary.operation_compliance_pct = complianceBase > 0
      ? Number(((summary.normal / complianceBase) * 100).toFixed(1))
      : 0;
    summary.total_night_kwh = Number(summary.total_night_kwh.toFixed(3));
    summary.avg_night_kwh = summary.total_lanterns > 0
      ? Number((summary.total_night_kwh / summary.total_lanterns).toFixed(3))
      : 0;
    summary.consumption_accumulator_kwh = Number(summary.consumption_accumulator_kwh.toFixed(3));
    summary.avg_consumption_accumulator_kwh = summary.total_lanterns > 0
      ? Number((summary.consumption_accumulator_kwh / summary.total_lanterns).toFixed(3))
      : 0;
    summary.heartbeat_reporting_rate_pct = summary.total_lanterns > 0
      ? Number((((summary.total_lanterns - summary.missing_heartbeat) / summary.total_lanterns) * 100).toFixed(1))
      : 0;
    summary.uptime_pct = summary.heartbeat_reporting_rate_pct;
    summary.sla_performance_pct = summary.operation_compliance_pct;
    summary.sla_status = summary.total_lanterns > 0
      ? (summary.sla_performance_pct >= SLA_TARGET_PCT ? 'met' : 'missed')
      : 'no_data';
    summary.repeated_fault_locations = [...repeatedFaultMap.values()]
      .filter((count) => count > 1).length;
    summary.failed_on_duration_minutes = 0;

    return res.json({
      window: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      accumulator: {
        period: accumulator.period,
        from: accumulator.from.toISOString(),
        to: accumulator.to.toISOString(),
      },
      filters,
      summary,
    });
  } catch (e) {
    next(e);
  }
}

export async function nightOperationWarnings(req, res, next) {
  try {
    const { from, to } = nightOperationWindow(req.query || {});
    const filters = nightOperationFilters(req.query || {});
    const { whereSql, replacements: nodeReplacements } = makeNightOperationNodeFilter(req.query || {});

    const [nodeRows, kwhRows] = await Promise.all([
      sequelize.query(`${ANALYTICS_NODES_CTE}
        SELECT
          c.*,
          night_hb.ack_code AS night_ack_code,
          lower(coalesce(night_hb.ack_code, '')) AS night_heartbeat_status,
          night_hb.pwr AS night_pwr,
          night_hb.vrms AS night_vrms,
          night_hb.irms AS night_irms,
          night_hb.pf AS night_pf,
          night_hb.brightness AS night_brightness,
          night_hb.ac_status AS night_ac_status,
          night_hb.dc_status AS night_dc_status,
          night_hb.gps_timefix AS night_gps_timefix,
          night_hb.zcd AS night_zcd,
          night_hb.vsensor AS night_vsensor,
          night_hb.created_at AS night_heartbeat_at,
          (night_hb.created_at IS NOT NULL) AS has_night_heartbeat,
          lp_node.profiles AS node_profiles,
          lp_node.active_profile AS node_active_profile,
          lp_group.profiles AS group_profiles,
          lp_group.active_profile AS group_active_profile,
          linked_event.id AS linked_event_id,
          linked_alert.id AS linked_alert_id,
          linked_alert.status AS linked_alert_status
        FROM classified c
        LEFT JOIN lantern_profiles lp_node
          ON (
            upper(lp_node.lantern_id) = upper(coalesce(c.lantern_id, ''))
            OR upper(lp_node.eui64) = upper(coalesce(c.eui64, c.node_id, ''))
          )
        LEFT JOIN lantern_profiles lp_group
          ON upper(lp_group.lantern_id) = upper(concat('__GROUP__:', coalesce(c.group_id, '')))
        LEFT JOIN LATERAL (
          SELECT
            h.ack_code,
            h.pwr,
            h.vrms,
            h.irms,
            h.pf,
            h.dim_ctrl AS brightness,
            h.ac_status,
            h.dc_status,
            h.gps_timefix,
            h.zcd,
            h.vsensor,
            h.created_at
          FROM heartbeats h
          WHERE h.created_at >= :from
            AND h.created_at <= :to
            AND nullif(btrim(coalesce(h.node_id, h.otbr_id, '')), '') IS NOT NULL
            AND (
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.node_id, '')) OR
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.eui64, '')) OR
              upper(coalesce(h.node_id, '')) = upper(coalesce(c.otbr_id, '')) OR
              upper(coalesce(h.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
            )
          ORDER BY h.created_at DESC
          LIMIT 1
        ) night_hb ON true
        LEFT JOIN LATERAL (
          SELECT de.id
          FROM device_events de
          WHERE de.created_at >= :from
            AND de.created_at <= :to
            AND (
              upper(coalesce(de.eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(de.ftd_eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(de.node_id, '')) = upper(coalesce(c.node_id, c.eui64, '')) OR
              upper(coalesce(de.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
            )
          ORDER BY de.created_at DESC
          LIMIT 1
        ) linked_event ON true
        LEFT JOIN LATERAL (
          SELECT da.id, da.status
          FROM device_alerts da
          WHERE (
              upper(coalesce(da.eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(da.ftd_eui64, '')) = upper(coalesce(c.eui64, c.node_id, '')) OR
              upper(coalesce(da.node_id, '')) = upper(coalesce(c.node_id, c.eui64, '')) OR
              upper(coalesce(da.otbr_id, '')) = upper(coalesce(c.otbr_id, ''))
            )
            AND (
              da.status IN ('active', 'acknowledged') OR
              da.last_seen_at BETWEEN :from AND :to OR
              da.resolved_at BETWEEN :from AND :to
            )
          ORDER BY
            CASE WHEN da.status = 'active' THEN 0 WHEN da.status = 'acknowledged' THEN 1 ELSE 2 END,
            da.last_seen_at DESC NULLS LAST,
            da.updated_at DESC NULLS LAST
          LIMIT 1
        ) linked_alert ON true
        ${whereSql}
      `, {
        replacements: { ...nodeReplacements, from, to },
        type: QueryTypes.SELECT,
      }),
      (async () => {
        const { baseCte, replacements } = makeKwhQueryParts(req.query || {}, { from, to });
        return sequelize.query(`${baseCte}
          SELECT
            identity_key,
            lantern_id,
            eui64,
            node_id,
            otbr_id,
            parlimen,
            group_id,
            node_class,
            night_kwh,
            latest_update_at,
            morning_update_at,
            evening_update_at,
            night_evening_update_at
          FROM grouped
        `, { replacements, type: QueryTypes.SELECT });
      })(),
    ]);

    const kwhByKey = mapKwhRowsByIdentity(kwhRows);
    const items = [];

    for (const row of nodeRows) {
      const kwh = identityKeysForRow(row).map((key) => kwhByKey.get(key)).find(Boolean) || {};
      items.push(...warningRowsForNightOperation(row, kwh, { from, to }));
    }

    const severityWeight = { critical: 4, high: 3, medium: 2, low: 1 };
    const filteredItems = filterWarnings(items, req.query || {})
      .sort((a, b) => {
        const bySeverity = (severityWeight[b.severity] || 0) - (severityWeight[a.severity] || 0);
        if (bySeverity) return bySeverity;
        return String(b.time || '').localeCompare(String(a.time || ''));
      });

    return res.json({
      window: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      filters,
      items: filteredItems,
    });
  } catch (e) {
    next(e);
  }
}

export async function nightOperationTrend(req, res, next) {
  try {
    const dates = nightOperationTrendDates(req.query || {});
    const filters = nightOperationFilters(req.query || {});
    const rows = [];

    for (const date of dates) {
      const stored = await getStoredNightSummary(date, { ...(req.query || {}), summary_only: 'true' });
      if (stored) {
        rows.push({
          date,
          window: stored.window,
          ...stored.summary,
          warnings: stored.summary.active_warnings,
          source: 'night_operation_lantern_daily',
        });
        continue;
      }
    }

    return res.json({
      filters,
      range: {
        from: dates[0] || null,
        to: dates[dates.length - 1] || null,
      },
      rows,
    });
  } catch (e) {
    next(e);
  }
}

export async function warningsByZone(req, res, next) {
  try {
    const window = nightOperationWindow(req.query || {});
    const dataset = await getNightOperationDataset(req.query || {}, window);
    const items = filterWarnings(dataset.warnings, req.query || {});
    const zoneMap = new Map();
    const lanternsByZone = new Map();

    for (const warning of items) {
      const zone = warning.zone || warning.group_id || 'Unknown';
      const bucket = makeZoneBucket(zoneMap, zone, { parlimen: warning.zone || 'Unknown' });
      const lanternKey = warning.lantern_id || warning.eui64 || warning.otbr_id || '';
      const lanternSet = lanternsByZone.get(zone) || new Set();
      if (lanternKey) lanternSet.add(lanternKey);
      lanternsByZone.set(zone, lanternSet);

      bucket.warning_count += 1;
      if (bucket[warning.severity] !== undefined) bucket[warning.severity] += 1;
      bucket.active_alerts += ['active', 'acknowledged'].includes(warning.status) ? 1 : 0;
      bucket.warning_types[warning.warning_type] = (bucket.warning_types[warning.warning_type] || 0) + 1;
      if (!bucket.last_seen_at || String(warning.time || '') > String(bucket.last_seen_at || '')) {
        bucket.last_seen_at = warning.time || null;
      }
    }

    const rows = [...zoneMap.values()].map((row) => ({
      ...row,
      affected_lanterns: lanternsByZone.get(row.zone)?.size || 0,
      top_warning_type: topWarningType(row.warning_types),
    })).sort((a, b) => b.warning_count - a.warning_count || a.zone.localeCompare(b.zone));

    return res.json({
      window: {
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      },
      filters: nightOperationFilters(req.query || {}),
      rows,
    });
  } catch (e) {
    next(e);
  }
}

export async function repeatedFaultLocations(req, res, next) {
  try {
    const operationDates = nightOperationTrendDates(req.query || {});
    const firstNight = operationDates[0] ? nightOperationWindowForDate(operationDates[0]) : null;
    const lastNight = operationDates.at(-1) ? nightOperationWindowForDate(operationDates.at(-1)) : null;
    const window = firstNight && lastNight
      ? { from: firstNight.from, to: lastNight.to }
      : nightOperationWindow(req.query || {});
    const dataset = await getNightOperationDataset(req.query || {}, window);
    const faultWarnings = dataset.warnings.filter((warning) => (
      warning.severity === 'high' ||
      String(warning.warning_type || '').includes('FAULT') ||
      String(warning.warning_type || '').startsWith('FAILED_TO_TURN')
    ));

    const includeSelmos = req.query?.include_selmos !== 'false' && isSelmosMergeEnabled();
    if (includeSelmos) {
      let parlimenFilter = '';
      const parlimen = normalizeParlimenFilter(req.query.parlimen);
      const replacements = {
        from: window.from,
        to: window.to,
      };

      if (parlimen) {
        parlimenFilter = `AND ${normalizedParlimenSql('s.parliament')} = :parlimen`;
        replacements.parlimen = parlimen;
      }

      const selmosRows = await sequelize.query(`
        SELECT
          s.node_id AS identity_key,
          s.lantern_id,
          s.node_id AS eui64,
          s.node_id,
          s.street_code AS group_id,
          s.parliament AS parlimen,
          h.refresh_time AS operation_date,
          lower(h.secondary_status) AS selmos_fault
        FROM selmos_heartbeats h
        JOIN selmos_node_statuses s ON s.node_id = h.node_id
        WHERE h.refresh_time >= :from
          AND h.refresh_time <= :to
          ${parlimenFilter}
          AND lower(h.secondary_status) IN ('fault', 'cut')
      `, {
        replacements,
        type: QueryTypes.SELECT,
      });

      for (const row of selmosRows) {
        row.night_heartbeat_at = row.operation_date;
        row.zone = cleanParliamentName(row.parlimen);
        row.source = 'selmos';

        if (row.selmos_fault === 'cut') {
          faultWarnings.push(makeWarningRow('CRITICAL_FAULT', row, { severity: 'high', status: 'active', time: row.operation_date, source: 'selmos' }));
        } else if (row.selmos_fault === 'fault') {
          faultWarnings.push(makeWarningRow('LANTERN_FAULT', row, { severity: 'high', status: 'active', time: row.operation_date, source: 'selmos' }));
        }
      }
    }

    const locationMap = new Map();
    const dailyParliamentMap = new Map();
    const sourceCounts = {};

    const operationDateForWarningTime = (value) => {
      const date = value instanceof Date ? value : new Date(value || '');
      if (Number.isNaN(date.getTime())) return null;
      const parts = malaysiaDateParts(date);
      const malaysiaDate = `${parts.year}-${parts.month}-${parts.day}`;
      const hour = Number(parts.hour);
      return hour >= DEFAULT_EXPECTED_ON_START_HOUR
        ? addDaysToMalaysiaDate(malaysiaDate, 1)
        : malaysiaDate;
    };

    for (const warning of faultWarnings) {
      const zone = cleanParliamentName(warning.zone || 'Unknown');
      const jalanId = warning.jalan_id || warning.group_id || warning.otbr_id || 'Unknown';
      const source = String(warning.source || 's5').toLowerCase();
      const operationDate = operationDateForWarningTime(warning.time);
      const key = `${normalizeText(zone)}|${normalizeText(jalanId)}`;
      if (!locationMap.has(key)) {
        locationMap.set(key, {
          zone,
          parlimen: zone,
          jalan_id: jalanId,
          group_id: warning.group_id || null,
          occurrences: 0,
          affected_lanterns: new Set(),
          warning_types: {},
          source_counts: {},
          source_affected_lanterns: {},
          latest_warning_at: null,
          linked_event_ids: new Set(),
          linked_alert_ids: new Set(),
        });
      }

      const row = locationMap.get(key);
      row.occurrences += 1;
      row.source_counts[source] = (row.source_counts[source] || 0) + 1;
      if (!row.source_affected_lanterns[source]) row.source_affected_lanterns[source] = new Set();
      if (warning.lantern_id || warning.eui64) row.source_affected_lanterns[source].add(warning.lantern_id || warning.eui64);
      sourceCounts[source] = (sourceCounts[source] || 0) + 1;
      if (warning.lantern_id || warning.eui64) row.affected_lanterns.add(warning.lantern_id || warning.eui64);
      row.warning_types[warning.warning_type] = (row.warning_types[warning.warning_type] || 0) + 1;
      if (warning.linked_event_id) row.linked_event_ids.add(warning.linked_event_id);
      if (warning.linked_alert_id) row.linked_alert_ids.add(warning.linked_alert_id);
      if (!row.latest_warning_at || String(warning.time || '') > String(row.latest_warning_at || '')) {
        row.latest_warning_at = warning.time || null;
      }

      if (operationDate) {
        const dailyKey = `${operationDate}|${normalizeText(zone)}`;
        if (!dailyParliamentMap.has(dailyKey)) {
          dailyParliamentMap.set(dailyKey, {
            date: operationDate,
            parlimen: zone,
            faults: 0,
            affected_lanterns: new Set(),
            warning_types: {},
            source_counts: {},
            source_affected_lanterns: {},
            latest_warning_at: null,
          });
        }
        const dailyRow = dailyParliamentMap.get(dailyKey);
        dailyRow.faults += 1;
        dailyRow.source_counts[source] = (dailyRow.source_counts[source] || 0) + 1;
        if (!dailyRow.source_affected_lanterns[source]) dailyRow.source_affected_lanterns[source] = new Set();
        if (warning.lantern_id || warning.eui64) dailyRow.source_affected_lanterns[source].add(warning.lantern_id || warning.eui64);
        if (warning.lantern_id || warning.eui64) dailyRow.affected_lanterns.add(warning.lantern_id || warning.eui64);
        dailyRow.warning_types[warning.warning_type] = (dailyRow.warning_types[warning.warning_type] || 0) + 1;
        if (!dailyRow.latest_warning_at || String(warning.time || '') > String(dailyRow.latest_warning_at || '')) {
          dailyRow.latest_warning_at = warning.time || null;
        }
      }
    }

    const rows = [...locationMap.values()]
      .filter((row) => row.occurrences > 1)
      .map((row) => ({
        zone: row.zone,
        parlimen: row.parlimen,
        jalan_id: row.jalan_id,
        group_id: row.group_id,
        occurrences: row.occurrences,
        affected_lanterns: row.affected_lanterns.size,
        warning_types: row.warning_types,
        source_counts: row.source_counts,
        source_affected_counts: Object.fromEntries(
          Object.entries(row.source_affected_lanterns || {}).map(([source, lanterns]) => [source, lanterns.size])
        ),
        top_warning_type: topWarningType(row.warning_types),
        latest_warning_at: row.latest_warning_at,
        linked_event_ids: [...row.linked_event_ids],
        linked_alert_ids: [...row.linked_alert_ids],
      }))
      .sort((a, b) => b.occurrences - a.occurrences || a.zone.localeCompare(b.zone));

    const dailyByParliament = [...dailyParliamentMap.values()]
      .map((row) => ({
        date: row.date,
        parlimen: row.parlimen,
        faults: row.affected_lanterns.size,
        affected_lanterns: row.affected_lanterns.size,
        fault_samples: row.faults,
        source_affected_counts: Object.fromEntries(
          Object.entries(row.source_affected_lanterns || {}).map(([source, lanterns]) => [source, lanterns.size])
        ),
        warning_types: row.warning_types,
        source_counts: row.source_counts,
        top_warning_type: topWarningType(row.warning_types),
        latest_warning_at: row.latest_warning_at,
      }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || b.faults - a.faults || a.parlimen.localeCompare(b.parlimen));

    return res.json({
      window: {
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      },
      filters: nightOperationFilters(req.query || {}),
      operation_dates: operationDates,
      source_counts: sourceCounts,
      daily_by_parliament: dailyByParliament,
      rows,
    });
  } catch (e) {
    next(e);
  }
}

export async function nightEnergyPattern(req, res, next) {
  try {
    const dates = nightOperationTrendDates(req.query || {});
    const rows = [];

    for (const date of dates) {
      const stored = await getStoredNightSummary(date, { ...(req.query || {}), summary_only: 'true' });
      if (stored) {
        rows.push({
          date,
          window: stored.window,
          total_night_kwh: stored.summary.total_night_kwh,
          avg_night_kwh: stored.summary.avg_night_kwh,
          reporting_lanterns: stored.summary.total_lanterns - stored.summary.missing_kwh_report,
          missing_kwh_report: stored.summary.missing_kwh_report,
          source: 'night_operation_lantern_daily',
        });
        continue;
      }
    }

    return res.json({
      filters: nightOperationFilters(req.query || {}),
      range: {
        from: dates[0] || null,
        to: dates[dates.length - 1] || null,
      },
      rows,
    });
  } catch (e) {
    next(e);
  }
}

export async function resolutionTime(req, res, next) {
  try {
    const { from, to } = nightOperationWindow(req.query || {});
    const filters = [];
    const replacements = { from, to };

    if (req.query?.severity) {
      filters.push('lower(coalesce(da.severity, :default_severity)) = :severity');
      replacements.severity = String(req.query.severity).trim().toLowerCase();
      replacements.default_severity = '';
    }
    if (req.query?.group_id) {
      filters.push("coalesce(da.group_id, '') = :group_id");
      replacements.group_id = String(req.query.group_id).trim();
    }
    if (req.query?.otbr_id) {
      filters.push("coalesce(da.otbr_id, da.parent_otbr_id, '') = :otbr_id");
      replacements.otbr_id = String(req.query.otbr_id).trim();
    }

    const whereSql = filters.length ? `AND ${filters.join(' AND ')}` : '';
    const rows = await sequelize.query(`
      SELECT
        coalesce(nullif(lower(da.severity), ''), 'info') AS priority,
        count(*)::int AS resolved_count,
        avg(extract(epoch from (da.resolved_at - coalesce(da.first_seen_at, da.created_at))) / 60)::float AS avg_resolution_minutes,
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY extract(epoch from (da.resolved_at - coalesce(da.first_seen_at, da.created_at))) / 60
        )::float AS median_resolution_minutes,
        max(extract(epoch from (da.resolved_at - coalesce(da.first_seen_at, da.created_at))) / 60)::float AS max_resolution_minutes
      FROM device_alerts da
      WHERE da.resolved_at IS NOT NULL
        AND da.resolved_at >= :from
        AND da.resolved_at <= :to
        ${whereSql}
      GROUP BY coalesce(nullif(lower(da.severity), ''), 'info')
      ORDER BY
        CASE coalesce(nullif(lower(da.severity), ''), 'info')
          WHEN 'critical' THEN 0
          WHEN 'high' THEN 1
          WHEN 'warning' THEN 2
          WHEN 'medium' THEN 3
          WHEN 'low' THEN 4
          ELSE 5
        END
    `, { replacements, type: QueryTypes.SELECT });

    return res.json({
      window: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      filters: nightOperationFilters(req.query || {}),
      rows: rows.map((row) => ({
        priority: row.priority,
        resolved_count: toNumber(row.resolved_count),
        avg_resolution_minutes: Number(toNumber(row.avg_resolution_minutes).toFixed(1)),
        median_resolution_minutes: Number(toNumber(row.median_resolution_minutes).toFixed(1)),
        max_resolution_minutes: Number(toNumber(row.max_resolution_minutes).toFixed(1)),
      })),
    });
  } catch (e) {
    next(e);
  }
}

export async function lanternReliability(req, res, next) {
  try {
    const window = nightOperationWindow(req.query || {});
    const dataset = await getNightOperationDataset(req.query || {}, window);
    const zoneMap = new Map();

    for (const { row, kwh } of dataset.rows) {
      const zone = row.parlimen || 'Unknown';
      const bucket = makeZoneBucket(zoneMap, zone, { parlimen: zone });
      const classification = classifyNightOperationRow(row, kwh);
      const statusKey = nightSummaryStatusKey(classification.status);
      bucket.total_lanterns = (bucket.total_lanterns || 0) + 1;
      bucket.normal = (bucket.normal || 0) + (classification.status === 'normal' ? 1 : 0);
      bucket.warning = (bucket.warning || 0) + (classification.status === 'warning' ? 1 : 0);
      bucket.critical = (bucket.critical || 0) + (classification.status === 'critical' ? 1 : 0);
      bucket.supply_fault = (bucket.supply_fault || 0) + (classification.status === 'supply_fault' ? 1 : 0);
      bucket.sensor_fault = (bucket.sensor_fault || 0) + (classification.status === 'sensor_fault' ? 1 : 0);
      bucket.node_fault = (bucket.node_fault || 0) + (classification.status === 'node_fault' ? 1 : 0);
      bucket.lantern_faults = (bucket.lantern_faults || 0) + (statusKey === 'lantern_faults' ? 1 : 0);
      bucket.fault = (bucket.fault || 0) + (isNightFaultStatus(classification.status) ? 1 : 0);
      bucket.no_data = (bucket.no_data || 0) + (classification.status === 'no_data' ? 1 : 0);
      bucket.missing_heartbeat = (bucket.missing_heartbeat || 0) + (classification.missingHeartbeat ? 1 : 0);
    }

    const rows = [...zoneMap.values()].map((row) => {
      const total = toNumber(row.total_lanterns);
      const reliable = toNumber(row.normal);
      return {
        zone: row.zone,
        parlimen: row.parlimen,
        total_lanterns: total,
        normal: reliable,
        warning: toNumber(row.warning),
        fault: toNumber(row.fault),
        no_data: toNumber(row.no_data),
        missing_heartbeat: toNumber(row.missing_heartbeat),
        reliability_pct: total > 0 ? Number(((reliable / total) * 100).toFixed(1)) : 0,
        heartbeat_reporting_rate_pct: total > 0
          ? Number((((total - toNumber(row.missing_heartbeat)) / total) * 100).toFixed(1))
          : 0,
      };
    }).sort((a, b) => a.reliability_pct - b.reliability_pct || b.total_lanterns - a.total_lanterns);

    return res.json({
      window: {
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      },
      filters: nightOperationFilters(req.query || {}),
      rows,
    });
  } catch (e) {
    next(e);
  }
}

export async function nightOperationInsights(req, res, next) {
  try {
    const window = nightOperationWindow(req.query || {});
    const dataset = await getNightOperationDataset(req.query || {}, window);
    const summary = summarizeNightOperationDataset(dataset);
    const zoneRows = [];
    const zoneMap = new Map();

    for (const warning of dataset.warnings) {
      const bucket = makeZoneBucket(zoneMap, warning.zone || warning.group_id || 'Unknown', {
        parlimen: warning.zone || 'Unknown',
      });
      bucket.warning_count += 1;
      bucket.warning_types[warning.warning_type] = (bucket.warning_types[warning.warning_type] || 0) + 1;
    }

    for (const row of zoneMap.values()) {
      zoneRows.push({
        zone: row.zone,
        warning_count: row.warning_count,
        top_warning_type: topWarningType(row.warning_types),
      });
    }
    zoneRows.sort((a, b) => b.warning_count - a.warning_count || a.zone.localeCompare(b.zone));

    const recommendations = [];
    if (summary.missing_heartbeat > 0) {
      recommendations.push({
        priority: 'high',
        category: 'reporting',
        title: 'Investigate missing heartbeat reporting',
        metric: summary.missing_heartbeat,
        detail: `${summary.missing_heartbeat} lanterns did not report heartbeat during the night window.`,
      });
    }
    if (summary.missing_kwh_report > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'energy_reporting',
        title: 'Follow up missing kWh reports',
        metric: summary.missing_kwh_report,
        detail: `${summary.missing_kwh_report} lanterns are missing evening or morning cumulative kWh reports.`,
      });
    }
    if (zoneRows[0]?.warning_count > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'zone_focus',
        title: 'Prioritize highest-warning zone',
        metric: zoneRows[0].warning_count,
        detail: `${zoneRows[0].zone} has the highest warning count for this night window.`,
      });
    }
    if (summary.operation_compliance_pct < 95 && summary.total_lanterns > 0) {
      recommendations.push({
        priority: 'high',
        category: 'operation_compliance',
        title: 'Review non-compliant lantern operations',
        metric: summary.operation_compliance_pct,
        detail: `Night operation compliance is ${summary.operation_compliance_pct}%.`,
      });
    }

    return res.json({
      window: {
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      },
      filters: nightOperationFilters(req.query || {}),
      summary,
      top_zones: zoneRows.slice(0, 5),
      recommendations,
    });
  } catch (e) {
    next(e);
  }
}


async function getEnergyTrend(req, from, to, range) {
  const query = req.query || {};
  const replacements = {
    from,
    to,
  };
  const filters = ['k.ts IS NOT NULL'];
  const targetClass = normalizeTargetClass(query.node_class);
  const bucketExpr = range === 'today'
    ? `date_trunc('hour', ts AT TIME ZONE '${MY_TIMEZONE}')`
    : `date_trunc('day', ts AT TIME ZONE '${MY_TIMEZONE}')`;
  const bucketLabel = range === 'today'
    ? "to_char(bucket, 'HH24:00')"
    : "to_char(bucket, 'YYYY-MM-DD')";

  const validGroupSql = (expr) => `
    CASE
      WHEN ${expr} IS NOT NULL
       AND btrim(${expr}) <> ''
       AND upper(btrim(${expr})) NOT IN ('0', '-', 'N/A', 'NULL')
      THEN btrim(${expr})
    END
  `;

  const resolvedGroupSql = `coalesce(
    ${validGroupSql('d.group_id')},
    ${validGroupSql('k.group_id')},
    ${validGroupSql('o_self.group_id')},
    ${validGroupSql('o_parent.group_id')}
  )`;

  const resolvedParlimenSql = "coalesce(o_parent.parlimen, o_self.parlimen, '')";
  const resolvedNodeClassSql = `CASE
    WHEN lower(coalesce(k.node_class, '')) IN ('node-otbr', 'otbr') THEN 'node-otbr'
    WHEN lower(coalesce(k.node_class, '')) IN ('node-ftd', 'ftd') THEN 'node-ftd'
    WHEN o_self.otbr_type = 'NODE_OTBR' THEN 'node-otbr'
    ELSE 'node-ftd'
  END`;

  const parlimen = normalizeParlimenFilter(query.parlimen);
  if (parlimen) {
    filters.push(`${normalizedParlimenSql(resolvedParlimenSql)} = :parlimen`);
    replacements.parlimen = parlimen;
  }

  if (query.group_id) {
    filters.push(`coalesce(${resolvedGroupSql}, '') = :group_id`);
    replacements.group_id = String(query.group_id).trim();
  }

  if (query.otbr_id) {
    filters.push("coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id, '') = :otbr_id");
    replacements.otbr_id = String(query.otbr_id).trim();
  }

  if (targetClass !== 'all') {
    filters.push(`${resolvedNodeClassSql} = :node_class`);
    replacements.node_class = targetClass;
  }

  if (query.q) {
    filters.push(`(
      upper(coalesce(k.lantern_id, d.lantern_id, o_self.lantern_id, '')) LIKE :q OR
      upper(coalesce(k.eui64, k.node_id, d.eui64, d.node_id, o_self.eui64, o_self.otbr_id, '')) LIKE :q OR
      upper(coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id, '')) LIKE :q
    )`);
    replacements.q = `%${String(query.q).trim().toUpperCase()}%`;
  }

  return sequelize.query(`
    WITH all_readings AS (
      SELECT
        k.*,
        coalesce(
          nullif(btrim(coalesce(k.lantern_id, d.lantern_id, o_self.lantern_id)), ''),
          nullif(btrim(coalesce(k.eui64, d.eui64, o_self.eui64)), ''),
          nullif(btrim(coalesce(k.node_id, d.node_id, o_self.otbr_id)), ''),
          nullif(btrim(coalesce(k.otbr_id, d.otbr_id, o_self.otbr_id)), '')
        ) AS identity_key
      FROM kwh_reports k
      LEFT JOIN devices d
        ON (
          upper(d.eui64) = upper(coalesce(k.eui64, k.node_id, ''))
          OR upper(d.node_id) = upper(coalesce(k.node_id, k.eui64, ''))
        )
      LEFT JOIN otbrs o_parent
        ON o_parent.otbr_id = coalesce(k.otbr_id, d.otbr_id)
      LEFT JOIN otbrs o_self
        ON (
          upper(o_self.eui64) = upper(coalesce(k.eui64, k.node_id, ''))
          OR upper(o_self.otbr_id) = upper(coalesce(k.eui64, k.node_id, ''))
        )
      WHERE ${filters.join(' AND ')}
    ),
    readings_in_range AS (
      SELECT
        ${bucketExpr} AS bucket,
        *
      FROM all_readings
      WHERE (:from IS NULL OR ts >= :from)
        AND (:to IS NULL OR ts <= :to)
    ),
    bucketed_raw AS (
      SELECT
        r.bucket,
        r.identity_key,
        (array_agg(r.kwh_total ORDER BY r.ts DESC))[1] AS latest_bucket_kwh,
        (array_agg(r.kwh_total ORDER BY r.ts ASC))[1] AS first_bucket_kwh,
        min(r.ts) AS bucket_first_ts,
        max(r.ts) AS bucket_last_ts
      FROM readings_in_range r
      WHERE r.identity_key IS NOT NULL
      GROUP BY r.bucket, r.identity_key
    ),
    bucketed AS (
      SELECT
        b.*,
        previous.kwh_total AS previous_kwh,
        greatest(
          coalesce(b.latest_bucket_kwh, 0) - coalesce(previous.kwh_total, b.first_bucket_kwh, b.latest_bucket_kwh, 0),
          0
        )::float AS kwh
      FROM bucketed_raw b
      LEFT JOIN LATERAL (
        SELECT ar.kwh_total
        FROM all_readings ar
        WHERE ar.identity_key = b.identity_key
          AND ar.ts < b.bucket_first_ts
        ORDER BY ar.ts DESC
        LIMIT 1
      ) previous ON true
    )
    SELECT ${bucketLabel} AS label, coalesce(sum(kwh), 0)::float AS kwh
    FROM bucketed
    GROUP BY bucket
    ORDER BY bucket ASC
  `, { replacements, type: QueryTypes.SELECT });
}

export async function dashboardSummary(req, res, next) {
  try {
    const { from, to, range } = dashboardDateRange(req.query);
    const { whereSql, replacements: nodeReplacements } = makeAnalyticsNodeFilter(req.query);

    const [nodeRows, kwhRows, kwhSummary, trendRows] = await Promise.all([
      sequelize.query(`${ANALYTICS_NODES_CTE}
        SELECT *
        FROM classified
        ${whereSql}
      `, { replacements: nodeReplacements, type: QueryTypes.SELECT }),
      getKwhByParlimen(req.query, from, to),
      getKwhGlobalSummary(req.query, from, to),
      getEnergyTrend(req, from, to, range),
    ]);

    const kwhByParlimen = new Map(
      kwhRows.map((row) => [normalizeParlimenFilter(row.parlimen), {
        kwh: toNumber(row.kwh),
        period_kwh: toNumber(row.period_kwh ?? row.kwh),
        night_kwh: toNumber(row.night_kwh),
        missing_reports: toNumber(row.missing_reports),
        zero_usage_count: toNumber(row.zero_usage_count),
        abnormal_usage_count: toNumber(row.abnormal_usage_count),
      }]),
    );

    const totals = {
      total_lanterns: nodeRows.length,
      lantern_on: 0,
      lantern_off: 0,
      faulty: 0,
      power_cut_events: 0,
      lantern_late_on: 0,
      lantern_blackout: 0,
      today_kwh: 0,
      period_kwh: 0,
      night_kwh: 0,
      missing_reports: 0,
      zero_usage_count: 0,
      abnormal_usage_count: 0,
    };

    const parliamentMap = new Map();

    const referenceDate = new Date();
    const enrichedNodeRows = [];

    for (const row of nodeRows) {
      const hasData = row.has_lantern_data === true;
      const powerCut = toBoolean(row.is_powercut) === true;
      const faulty = toBoolean(row.is_faulty) === true;
      const operationWindow = isLanternOperationWindow(referenceDate);
      const expectedOn = hasData && isExpectedLanternOn(row, referenceDate);
      const actualOn = hasData && isActualLanternOn(row);
      const lateOn = hasData && expectedOn && !actualOn && !powerCut && !faulty;
      const blackout = hasData && operationWindow && expectedOn && !actualOn && powerCut;
      const on = hasData && !faulty && !powerCut && actualOn;
      const off = hasData && !faulty && !powerCut && !actualOn && !lateOn;
      const parliament = String(row.parlimen || 'Unknown').trim() || 'Unknown';
      let issueStatus = null;

      if (faulty) issueStatus = 'faulty';
      else if (blackout) issueStatus = 'blackout';
      else if (lateOn) issueStatus = 'late_on';
      else if (powerCut) issueStatus = 'power_cut';

      const enrichedRow = {
        ...row,
        expected_lantern_on: expectedOn,
        actual_lantern_on: actualOn,
        lantern_late_on: lateOn,
        lantern_blackout: blackout,
        issue_status: issueStatus,
      };
      enrichedNodeRows.push(enrichedRow);

      totals.power_cut_events += powerCut ? 1 : 0;
      totals.faulty += faulty ? 1 : 0;
      totals.lantern_late_on += lateOn ? 1 : 0;
      totals.lantern_blackout += blackout ? 1 : 0;
      totals.lantern_on += on ? 1 : 0;
      totals.lantern_off += off ? 1 : 0;

      if (!parliamentMap.has(parliament)) {
        parliamentMap.set(parliament, {
          parlimen: parliament,
          total: 0,
          lantern_on: 0,
          lantern_off: 0,
          faulty: 0,
          power_cut_events: 0,
          lantern_late_on: 0,
          lantern_blackout: 0,
          kwh: 0,
          period_kwh: 0,
          night_kwh: 0,
          missing_reports: 0,
          zero_usage_count: 0,
          abnormal_usage_count: 0,
        });
      }

      const bucket = parliamentMap.get(parliament);
      bucket.total += 1;
      bucket.lantern_on += on ? 1 : 0;
      bucket.lantern_off += off ? 1 : 0;
      bucket.faulty += faulty ? 1 : 0;
      bucket.power_cut_events += powerCut ? 1 : 0;
      bucket.lantern_late_on += lateOn ? 1 : 0;
      bucket.lantern_blackout += blackout ? 1 : 0;
    }

    for (const [parliament, row] of parliamentMap.entries()) {
      const kwhStats = kwhByParlimen.get(normalizeParlimenFilter(parliament)) || {
        kwh: 0,
        period_kwh: 0,
        night_kwh: 0,
        missing_reports: 0,
        zero_usage_count: 0,
        abnormal_usage_count: 0,
      };
      row.kwh = kwhStats.kwh;
      row.period_kwh = kwhStats.period_kwh ?? kwhStats.kwh;
      row.night_kwh = kwhStats.night_kwh;
      row.missing_reports = kwhStats.missing_reports;
      row.zero_usage_count = kwhStats.zero_usage_count;
      row.abnormal_usage_count = kwhStats.abnormal_usage_count;
      totals.period_kwh += row.period_kwh;
      totals.night_kwh += row.night_kwh;
      totals.missing_reports += row.missing_reports;
      totals.zero_usage_count += row.zero_usage_count;
      totals.abnormal_usage_count += row.abnormal_usage_count;
    }

    totals.today_kwh = totals.period_kwh;
    // Keep dashboard-level energy KPIs aligned with the kWh grouped summary.
    // Parliament totals above are retained for area table breakdown.
    totals.period_kwh = kwhSummary.period_energy;
    totals.today_kwh = kwhSummary.period_energy;
    totals.night_kwh = kwhSummary.night_energy;
    totals.missing_reports = kwhSummary.incomplete_reports;
    totals.zero_usage_count = kwhSummary.zero_usage_count;
    totals.abnormal_usage_count = kwhSummary.abnormal_usage_count;

    const faultList = enrichedNodeRows
      .filter((row) => row.issue_status)
      .slice(0, 30)
      .map((row) => ({
        lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
        eui64: row.eui64 || '',
        parlimen: row.parlimen || '',
        group_id: row.group_id || '',
        otbr_id: row.otbr_id || '',
        node_class: row.node_class || '',
        status: row.issue_status,
        detail: issueDetailFor(row),
        vrms: row.vrms,
        irms: row.irms,
        pwr: row.pwr,
        pf: row.pf,
        brightness: row.brightness,
        latest_update_at: row.ts_ms ? new Date(Number(row.ts_ms)).toISOString() : row.reported_time,
      }));

    const parliamentStats = normalizeSummaryRows([...parliamentMap.values()])
      .sort((a, b) => a.parlimen.localeCompare(b.parlimen));

    res.json({
      kpis: totals,
      energy_trend: trendRows.map((row) => ({
        label: row.label,
        kwh: toNumber(row.kwh),
      })),
      fault_list: faultList,
      energy_by_parlimen: parliamentStats.map((row) => ({
        zone: row.parlimen,
        parlimen: row.parlimen,
        kwh: row.kwh,
        period_kwh: row.period_kwh,
        night_kwh: row.night_kwh,
        total: row.total,
        faulty: row.faulty,
        power_cut_events: row.power_cut_events,
        lantern_late_on: row.lantern_late_on,
        lantern_blackout: row.lantern_blackout,
        missing_reports: row.missing_reports,
        zero_usage_count: row.zero_usage_count,
        abnormal_usage_count: row.abnormal_usage_count,
      })),
      power_summary: {
        highest_usage: kwhSummary.highest_usage,
        total_energy: kwhSummary.total_energy,
        period_energy: kwhSummary.period_energy,
        night_energy: kwhSummary.night_energy,
        reporting_nodes: kwhSummary.reporting_nodes,
        incomplete_reports: kwhSummary.incomplete_reports,
        zero_usage_count: kwhSummary.zero_usage_count,
        abnormal_usage_count: kwhSummary.abnormal_usage_count,
      },
      parliament_stats: parliamentStats,
    });
  } catch (e) {
    next(e);
  }
}

function addOperationBreakdown(map, key, patch) {
  const name = String(key || 'Unknown').trim() || 'Unknown';
  if (!map.has(name)) {
    map.set(name, {
      name,
      total_lanterns: 0,
      lantern_on: 0,
      lantern_off: 0,
      faulty: 0,
      low_power: 0,
      high_power: 0,
      expected_on_but_off: 0,
      power_cut: 0,
      consumed_kwh: 0,
      consumption_accumulator_kwh: 0,
      expected_kwh: 0,
      saved_kwh: 0,
      saving_pct: 0,
    });
  }

  const row = map.get(name);
  Object.entries(patch).forEach(([field, value]) => {
    row[field] = toNumber(row[field]) + toNumber(value);
  });
}

function finalizeOperationBreakdown(rows = []) {
  return rows.map((row) => {
    const expected = toNumber(row.expected_kwh);
    const saved = toNumber(row.saved_kwh);
    return {
      ...row,
      saving_pct: expected > 0 ? Number(((saved / expected) * 100).toFixed(1)) : 0,
      consumed_kwh: Number(toNumber(row.consumed_kwh).toFixed(3)),
      consumption_accumulator_kwh: Number(toNumber(row.consumption_accumulator_kwh).toFixed(3)),
      avg_consumption_accumulator_kwh: toNumber(row.total_lanterns) > 0
        ? Number((toNumber(row.consumption_accumulator_kwh) / toNumber(row.total_lanterns)).toFixed(3))
        : 0,
      expected_kwh: Number(expected.toFixed(3)),
      saved_kwh: Number(saved.toFixed(3)),
    };
  });
}

export async function lanternOperations(req, res, next) {
  try {
    const { from, to, range } = dashboardDateRange(req.query);
    const accumulator = accumulatorWindow(req.query || {});
    const { whereSql, replacements: nodeReplacements } = makeLanternOperationNodeFilter(req.query);
    const page = clampInt(req.query.page, 1, 1, 100000);
    const limit = clampInt(req.query.limit, 50, 1, 500);

    const [nodeRows, kwhRows, accumulatorRows] = await Promise.all([
      sequelize.query(`${ANALYTICS_NODES_CTE}
        SELECT
          c.*,
          lp_node.profiles AS node_profiles,
          lp_node.active_profile AS node_active_profile,
          lp_group.profiles AS group_profiles,
          lp_group.active_profile AS group_active_profile
        FROM classified c
        LEFT JOIN lantern_profiles lp_node
          ON (
            upper(lp_node.lantern_id) = upper(coalesce(c.lantern_id, ''))
            OR upper(lp_node.eui64) = upper(coalesce(c.eui64, c.node_id, ''))
          )
        LEFT JOIN lantern_profiles lp_group
          ON upper(lp_group.lantern_id) = upper(concat('__GROUP__:', coalesce(c.group_id, '')))
        ${whereSql}
      `, { replacements: nodeReplacements, type: QueryTypes.SELECT }),
      (async () => {
        const { baseCte, replacements } = makeKwhQueryParts(req.query, { from, to });
        return sequelize.query(`${baseCte}
          SELECT
            identity_key,
            lantern_id,
            eui64,
            node_id,
            otbr_id,
            parlimen,
            group_id,
            node_class,
            total_kwh,
            period_kwh,
            night_kwh,
            latest_update_at
          FROM grouped
        `, { replacements, type: QueryTypes.SELECT });
      })(),
      (async () => {
        const { baseCte, replacements } = makeKwhQueryParts(req.query, {
          from: accumulator.from,
          to: accumulator.to,
        });
        return sequelize.query(`${baseCte}
          SELECT
            identity_key,
            lantern_id,
            eui64,
            node_id,
            otbr_id,
            period_kwh,
            night_kwh
          FROM grouped
        `, { replacements, type: QueryTypes.SELECT });
      })(),
    ]);

    const kwhByKey = new Map();
    for (const row of kwhRows) {
      const keys = [
        row.lantern_id,
        row.identity_key,
        row.eui64,
        row.node_id,
        row.otbr_id,
      ].map((value) => normalizeText(value)).filter(Boolean);
      keys.forEach((key) => kwhByKey.set(key, row));
    }
    const accumulatorByKey = mapKwhRowsByIdentity(accumulatorRows);

    const referenceDate = new Date();
    const periodHours = hoursBetween(from, to);
    const periodDays = periodHours > 0 ? periodHours / 24 : 1;
    const defaultDailyOnHours = EXPECTED_ON_START_HOUR === EXPECTED_ON_END_HOUR
      ? 24
      : ((EXPECTED_ON_END_HOUR - EXPECTED_ON_START_HOUR + 24) % 24 || 24);

    const totals = {
      total_lanterns: 0,
      lantern_on: 0,
      lantern_off: 0,
      faulty: 0,
      low_power: 0,
      high_power: 0,
      expected_on_but_off: 0,
      power_cut: 0,
      consumed_kwh: 0,
      consumption_accumulator_kwh: 0,
      avg_consumption_accumulator_kwh: 0,
      expected_kwh: 0,
      saved_kwh: 0,
      saving_pct: 0,
    };
    const parlimenMap = new Map();
    const groupMap = new Map();

    const rows = nodeRows.map((row) => {
      const kwh = [
        row.lantern_id,
        row.identity_key,
        row.eui64,
        row.node_id,
        row.otbr_id,
      ].map((value) => kwhByKey.get(normalizeText(value))).find(Boolean) || {};
      const accumulatorKwh = [
        row.lantern_id,
        row.identity_key,
        row.eui64,
        row.node_id,
        row.otbr_id,
      ].map((value) => accumulatorByKey.get(normalizeText(value))).find(Boolean) || {};

      const profileSource = profileArray(row.node_profiles).length ? 'lantern'
        : (profileArray(row.group_profiles).length ? 'group' : 'fallback');
      const activeProfile = row.node_active_profile ?? row.auto_profile ?? row.group_active_profile ?? 0;
      const profile = findProfile(
        profileSource === 'lantern' ? row.node_profiles : row.group_profiles,
        activeProfile,
      );

      const expectedNow = profileExpectedForNow(profile, referenceDate);
      const expectedOn = profile ? expectedNow.expectedOn : isExpectedLanternOn(row, referenceDate);
      const expectedDim = expectedNow.dim || (expectedOn ? 100 : 0);
      const lanternRatedPowerW = ratedPowerWatts(row.rated_power_w);
      const expectedPowerW = expectedOn ? lanternRatedPowerW * (expectedDim / 100) : 0;
      const actualPowerW = toNumber(row.pwr ?? row.power);
      const powerDeltaW = actualPowerW - expectedPowerW;
      const actualOn = isActualLanternOn(row);
      const powerCut = toBoolean(row.is_powercut) === true;
      const faulty = toBoolean(row.is_faulty) === true;
      const lowPower = expectedOn && actualOn && !faulty && !powerCut && expectedPowerW > 0
        && actualPowerW < (expectedPowerW * LOW_POWER_RATIO);
      const highPower = expectedOn && actualOn && !faulty && !powerCut && expectedPowerW > 0
        && actualPowerW > (expectedPowerW * HIGH_POWER_RATIO);
      const expectedOnButOff = expectedOn && !actualOn && !faulty && !powerCut;
      const lanternOn = actualOn && !faulty && !powerCut;
      const lanternOff = !actualOn && !faulty && !powerCut;

      const dailyOnHours = profile
        ? profileSegments(profile).reduce((sum, segment) => sum + segment.durationMinutes, 0) / 60
        : defaultDailyOnHours;
      const averageDim = profile ? profileAverageDim(profile) : 100;
      const expectedKwh = Math.max(
        0,
        (lanternRatedPowerW * (averageDim / 100) * dailyOnHours * periodDays) / 1000,
      );
      const consumedKwh = toNumber(kwh.period_kwh);
      const consumptionAccumulatorKwh = accumulator.period === 'night'
        ? toNumber(accumulatorKwh.night_kwh)
        : toNumber(accumulatorKwh.period_kwh);
      const savedKwh = Math.max(0, expectedKwh - consumedKwh);
      const status = faulty
        ? 'faulty'
        : (powerCut ? 'power_cut' : (lanternOn ? 'on' : (expectedOnButOff ? 'expected_on_but_off' : 'off')));
      const powerBand = lowPower ? 'low_power' : (highPower ? 'high_power' : 'normal');

      const patch = {
        total_lanterns: 1,
        lantern_on: lanternOn ? 1 : 0,
        lantern_off: lanternOff ? 1 : 0,
        faulty: faulty ? 1 : 0,
        low_power: lowPower ? 1 : 0,
        high_power: highPower ? 1 : 0,
        expected_on_but_off: expectedOnButOff ? 1 : 0,
        power_cut: powerCut ? 1 : 0,
        consumed_kwh: consumedKwh,
        consumption_accumulator_kwh: consumptionAccumulatorKwh,
        expected_kwh: expectedKwh,
        saved_kwh: savedKwh,
      };

      Object.entries(patch).forEach(([field, value]) => {
        totals[field] = toNumber(totals[field]) + toNumber(value);
      });
      addOperationBreakdown(parlimenMap, row.parlimen || 'Unknown', patch);
      addOperationBreakdown(groupMap, row.group_id || 'Ungrouped', patch);

      return {
        lantern_id: row.lantern_id || row.node_id || row.eui64 || '-',
        eui64: row.eui64 || '',
        node_id: row.node_id || '',
        otbr_id: row.otbr_id || '',
        parlimen: row.parlimen || 'Unknown',
        group_id: row.group_id || '',
        node_class: row.node_class || '',
        status,
        power_band: powerBand,
        rated_power_w: Number(lanternRatedPowerW.toFixed(2)),
        actual_power_w: Number(actualPowerW.toFixed(2)),
        expected_power_w: Number(expectedPowerW.toFixed(2)),
        power_delta_w: Number(powerDeltaW.toFixed(2)),
        expected_dim: Number(expectedDim.toFixed(1)),
        active_profile: activeProfile,
        profile_source: profileSource,
        consumed_kwh: Number(consumedKwh.toFixed(3)),
        consumption_accumulator_kwh: Number(consumptionAccumulatorKwh.toFixed(3)),
        accumulator_period: accumulator.period,
        expected_kwh: Number(expectedKwh.toFixed(3)),
        saved_kwh: Number(savedKwh.toFixed(3)),
        saving_pct: expectedKwh > 0 ? Number(((savedKwh / expectedKwh) * 100).toFixed(1)) : 0,
        latest_update_at: row.ts_ms ? new Date(Number(row.ts_ms)).toISOString() : row.reported_time,
      };
    });

    totals.consumed_kwh = Number(toNumber(totals.consumed_kwh).toFixed(3));
    totals.consumption_accumulator_kwh = Number(toNumber(totals.consumption_accumulator_kwh).toFixed(3));
    totals.avg_consumption_accumulator_kwh = totals.total_lanterns > 0
      ? Number((totals.consumption_accumulator_kwh / totals.total_lanterns).toFixed(3))
      : 0;
    totals.expected_kwh = Number(toNumber(totals.expected_kwh).toFixed(3));
    totals.saved_kwh = Number(toNumber(totals.saved_kwh).toFixed(3));
    totals.saving_pct = totals.expected_kwh > 0
      ? Number(((totals.saved_kwh / totals.expected_kwh) * 100).toFixed(1))
      : 0;

    const sortedRows = rows.sort((a, b) => {
      const severity = {
        faulty: 5,
        power_cut: 4,
        expected_on_but_off: 3,
        low_power: 2,
        high_power: 2,
        on: 1,
        off: 0,
      };
      const av = Math.max(severity[a.status] || 0, severity[a.power_band] || 0);
      const bv = Math.max(severity[b.status] || 0, severity[b.power_band] || 0);
      if (av !== bv) return bv - av;
      return String(a.lantern_id).localeCompare(String(b.lantern_id));
    });

    res.json({
      range,
      from,
      to,
      accumulator_period: accumulator.period,
      accumulator_window: {
        from: accumulator.from.toISOString(),
        to: accumulator.to.toISOString(),
      },
      page,
      limit,
      total: sortedRows.length,
      thresholds: {
        rated_power_w: LANTERN_RATED_POWER_WATTS,
        low_power_ratio: LOW_POWER_RATIO,
        high_power_ratio: HIGH_POWER_RATIO,
      },
      kpis: totals,
      parlimen_breakdown: finalizeOperationBreakdown([...parlimenMap.values()])
        .sort((a, b) => b.consumption_accumulator_kwh - a.consumption_accumulator_kwh),
      group_breakdown: finalizeOperationBreakdown([...groupMap.values()])
        .sort((a, b) => b.consumption_accumulator_kwh - a.consumption_accumulator_kwh),
      rows: sortedRows.slice((page - 1) * limit, page * limit),
    });
  } catch (e) {
    next(e);
  }
}

function projectionBucketMinutes(query = {}, from, to) {
  const explicit = clampInt(query.bucket_minutes, 0, 0, 1440);
  if (explicit > 0) return explicit;

  const hours = hoursBetween(from, to);
  if (hours <= 72) return 60;
  if (hours <= 24 * 14) return 180;
  return 1440;
}

function bucketStartMs(timestampMs, startMs, bucketMs) {
  if (!Number.isFinite(timestampMs)) return null;
  return startMs + Math.floor((timestampMs - startMs) / bucketMs) * bucketMs;
}

export async function groupPowerProjection(req, res, next) {
  try {
    const groupId = String(req.query.group_id || '').trim();
    if (!groupId) return res.status(400).json({ error: 'group_id is required' });

    const { from, to, range } = dashboardDateRange(req.query);
    if (!(from instanceof Date) || !(to instanceof Date) || to <= from) {
      return res.status(400).json({ error: 'Valid from/to date range is required' });
    }

    const bucketMinutes = projectionBucketMinutes(req.query, from, to);
    const bucketMs = bucketMinutes * 60 * 1000;
    const startMs = from.getTime();
    const endMs = to.getTime();
    const bucketCount = Math.max(1, Math.ceil((endMs - startMs) / bucketMs));
    const buckets = new Map();

    for (let index = 0; index < bucketCount; index += 1) {
      const ms = startMs + index * bucketMs;
      buckets.set(ms, {
        bucket_start: new Date(ms).toISOString(),
        bucket_end: new Date(Math.min(ms + bucketMs, endMs)).toISOString(),
        actual_power_w: 0,
        expected_power_w: 0,
        difference_w: 0,
        reporting_lanterns: 0,
        missing_rating_count: 0,
      });
    }

    const rows = await sequelize.query(
      `
        SELECT
          coalesce(
            nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
            nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
            nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), '')
          ) AS identity_key,
          coalesce(d.lantern_id, od.lantern_id, h.node_id) AS lantern_id,
          coalesce(d.eui64, od.eui64, h.node_id) AS eui64,
          coalesce(d.node_id, od.eui64, h.node_id) AS node_id,
          coalesce(h.otbr_id, d.otbr_id, od.otbr_id) AS otbr_id,
          coalesce(d.group_id, od.group_id, '') AS group_id,
          h.pwr,
          h.created_at AS reported_time,
          h.auto_profile,
          ia.rated_power_w,
          lp_node.profiles AS node_profiles,
          lp_node.active_profile AS node_active_profile,
          lp_group.profiles AS group_profiles,
          lp_group.active_profile AS group_active_profile
        FROM heartbeats h
        LEFT JOIN devices d
          ON upper(d.node_id) = upper(h.node_id)
          OR upper(d.eui64) = upper(h.node_id)
        LEFT JOIN otbrs od
          ON upper(od.eui64) = upper(h.node_id)
          OR upper(od.otbr_id) = upper(h.node_id)
        LEFT JOIN LATERAL (
          SELECT rated_power_w
          FROM inventory_assets ia
          WHERE ia.asset_type = 'lantern'
            AND ia.status = 'installed'
            AND (
              upper(ia.lantern_id) = upper(coalesce(d.lantern_id, od.lantern_id, ''))
              OR upper(ia.eui64) = upper(coalesce(d.eui64, od.eui64, ''))
            )
          ORDER BY ia."updatedAt" DESC NULLS LAST, ia.id DESC
          LIMIT 1
        ) ia ON true
        LEFT JOIN lantern_profiles lp_node
          ON (
            upper(lp_node.lantern_id) = upper(coalesce(d.lantern_id, od.lantern_id, ''))
            OR upper(lp_node.eui64) = upper(coalesce(d.eui64, od.eui64, h.node_id, ''))
          )
        LEFT JOIN lantern_profiles lp_group
          ON upper(lp_group.lantern_id) = upper(concat('__GROUP__:', coalesce(d.group_id, od.group_id, '')))
        WHERE h.created_at >= :from
          AND h.created_at <= :to
          AND coalesce(d.group_id, od.group_id, '') = :group_id
          AND coalesce(
            nullif(btrim(coalesce(d.lantern_id, od.lantern_id)), ''),
            nullif(btrim(coalesce(d.eui64, od.eui64)), ''),
            nullif(btrim(coalesce(d.node_id, od.eui64, h.node_id)), '')
          ) IS NOT NULL
        ORDER BY h.created_at ASC
      `,
      {
        replacements: { from, to, group_id: groupId },
        type: QueryTypes.SELECT,
      },
    );

    const identityBuckets = new Map();
    for (const row of rows) {
      const rowDate = parseDateTime(row.reported_time);
      const rowMs = rowDate?.getTime();
      if (!Number.isFinite(rowMs) || rowMs < startMs || rowMs > endMs) continue;

      const start = bucketStartMs(rowMs, startMs, bucketMs);
      if (start === null || !buckets.has(start)) continue;

      const identity = normalizeText(row.identity_key || row.lantern_id || row.eui64 || row.node_id);
      if (!identity) continue;
      const key = `${start}:${identity}`;

      if (!identityBuckets.has(key)) {
        const profileSource = profileArray(row.node_profiles).length ? 'lantern'
          : (profileArray(row.group_profiles).length ? 'group' : 'fallback');
        const activeProfile = row.node_active_profile ?? row.auto_profile ?? row.group_active_profile ?? 0;
        const profile = findProfile(
          profileSource === 'lantern' ? row.node_profiles : row.group_profiles,
          activeProfile,
        );
        const referenceDate = new Date(start + Math.floor(bucketMs / 2));
        const expectedNow = profileExpectedForNow(profile, referenceDate);
        const expectedOn = profile ? expectedNow.expectedOn : isExpectedLanternOn(row, referenceDate);
        const expectedDim = expectedNow.dim || (expectedOn ? 100 : 0);
        const lanternRatedPowerW = ratedPowerWatts(row.rated_power_w);

        identityBuckets.set(key, {
          bucketStart: start,
          pwrSum: 0,
          pwrCount: 0,
          expectedPowerW: expectedOn ? lanternRatedPowerW * (expectedDim / 100) : 0,
          missingRating: !(Number.isFinite(Number(row.rated_power_w)) && Number(row.rated_power_w) > 0),
        });
      }

      const item = identityBuckets.get(key);
      const actualPower = Number(row.pwr);
      if (Number.isFinite(actualPower)) {
        item.pwrSum += actualPower;
        item.pwrCount += 1;
      }
    }

    for (const item of identityBuckets.values()) {
      const bucket = buckets.get(item.bucketStart);
      if (!bucket) continue;
      bucket.reporting_lanterns += 1;
      bucket.expected_power_w += item.expectedPowerW;
      bucket.actual_power_w += item.pwrCount > 0 ? item.pwrSum / item.pwrCount : 0;
      bucket.missing_rating_count += item.missingRating ? 1 : 0;
    }

    const outputRows = [...buckets.values()].map((bucket) => {
      const actual = toNumber(bucket.actual_power_w);
      const expected = toNumber(bucket.expected_power_w);
      return {
        ...bucket,
        actual_power_w: Number(actual.toFixed(2)),
        expected_power_w: Number(expected.toFixed(2)),
        difference_w: Number((actual - expected).toFixed(2)),
      };
    });

    res.json({
      range,
      from,
      to,
      group_id: groupId,
      bucket_minutes: bucketMinutes,
      rows: outputRows,
      summary: {
        buckets: outputRows.length,
        reporting_lanterns: Math.max(...outputRows.map((row) => row.reporting_lanterns), 0),
        missing_rating_count: Math.max(...outputRows.map((row) => row.missing_rating_count), 0),
      },
    });
  } catch (e) {
    next(e);
  }
}


export async function lanternKwhHistory(req, res, next) {
  try {
    const limit = clampInt(req.query.limit, 50, 1, 200);
    const page = clampInt(req.query.page, 1, 1, 100000);
    const { baseCte, replacements } = makeKwhQueryParts(req.query, { paged: true });
    replacements.limit = limit;
    replacements.offset = (page - 1) * limit;

    const rows = await sequelize.query(`${baseCte}
      SELECT
        identity_key,
        lantern_id,
        eui64,
        node_id,
        otbr_id,
        parlimen,
        group_id,
        node_class,
        total_kwh,
        period_kwh,
        night_kwh,
        latest_range_kwh,
        first_range_kwh,
        baseline_kwh,
        latest_update_at,
        morning_update_at,
        evening_update_at,
        boot_update_at,
        night_evening_update_at,
        measurement_valid,
        measurement_fresh,
        zero_usage,
        abnormal_usage
      FROM grouped
      ORDER BY latest_update_at DESC NULLS LAST
      LIMIT :limit OFFSET :offset
    `, { replacements, type: QueryTypes.SELECT });

    const countRows = await sequelize.query(`${baseCte}
      SELECT count(*)::int AS total
      FROM grouped
    `, { replacements, type: QueryTypes.SELECT });

    const summaryRows = await sequelize.query(`${baseCte}
      SELECT
        coalesce(sum(total_kwh), 0)::float AS total_energy,
        coalesce(sum(period_kwh), 0)::float AS period_energy,
        coalesce(sum(night_kwh), 0)::float AS night_energy,
        count(*)::int AS reporting_nodes,
        count(*) FILTER (WHERE morning_update_at IS NULL OR evening_update_at IS NULL OR boot_update_at IS NULL)::int AS incomplete_reports,
        count(*) FILTER (WHERE zero_usage IS TRUE)::int AS zero_usage_count,
        count(*) FILTER (WHERE abnormal_usage IS TRUE)::int AS abnormal_usage_count
      FROM grouped
    `, { replacements, type: QueryTypes.SELECT });

    const topRows = await sequelize.query(`${baseCte}
      SELECT
        lantern_id,
        eui64,
        node_id,
        otbr_id,
        parlimen,
        group_id,
        node_class,
        total_kwh,
        period_kwh,
        night_kwh,
        latest_update_at
      FROM grouped
      ORDER BY period_kwh DESC NULLS LAST, latest_update_at DESC NULLS LAST
      LIMIT 1
    `, { replacements, type: QueryTypes.SELECT });

    const summary = summaryRows[0] || {};

    res.json({
      rows,
      total: Number(countRows[0]?.total || 0),
      page,
      limit,
      summary: {
        total_energy: toNumber(summary.total_energy),
        period_energy: toNumber(summary.period_energy),
        night_energy: toNumber(summary.night_energy),
        reporting_nodes: toNumber(summary.reporting_nodes),
        incomplete_reports: toNumber(summary.incomplete_reports),
        zero_usage_count: toNumber(summary.zero_usage_count),
        abnormal_usage_count: toNumber(summary.abnormal_usage_count),
        highest_usage: topRows[0] || null,
      },
    });
  } catch (e) {
    next(e);
  }
}


export async function missingKwhReports(req, res, next) {
  try {
    const limit = clampInt(req.query.limit, 50, 1, 500);
    const { baseCte, replacements } = makeKwhQueryParts(req.query);
    replacements.limit = limit;

    const missingCte = `${baseCte}
      , missing AS (
        SELECT
          lantern_id,
          eui64,
          node_id,
          otbr_id,
          parlimen,
          group_id,
          node_class,
          latest_update_at AS last_report_at,
          total_kwh AS last_kwh,
          'Morning'::text AS expected_report,
          'missing'::text AS status
        FROM grouped
        WHERE morning_update_at IS NULL

        UNION ALL

        SELECT
          lantern_id,
          eui64,
          node_id,
          otbr_id,
          parlimen,
          group_id,
          node_class,
          latest_update_at AS last_report_at,
          total_kwh AS last_kwh,
          'Evening'::text AS expected_report,
          'missing'::text AS status
        FROM grouped
        WHERE evening_update_at IS NULL

        UNION ALL

        SELECT
          lantern_id,
          eui64,
          node_id,
          otbr_id,
          parlimen,
          group_id,
          node_class,
          latest_update_at AS last_report_at,
          total_kwh AS last_kwh,
          'Boot'::text AS expected_report,
          'missing'::text AS status
        FROM grouped
        WHERE boot_update_at IS NULL
      )
    `;

    const rows = await sequelize.query(`${missingCte}
      SELECT *
      FROM missing
      ORDER BY last_report_at DESC NULLS LAST, lantern_id ASC NULLS LAST, eui64 ASC NULLS LAST
      LIMIT :limit
    `, { replacements, type: QueryTypes.SELECT });

    const summaryRows = await sequelize.query(`${missingCte}
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE expected_report = 'Morning')::int AS missing_morning_count,
        count(*) FILTER (WHERE expected_report = 'Evening')::int AS missing_evening_count,
        count(*) FILTER (WHERE expected_report = 'Boot')::int AS missing_boot_count
      FROM missing
    `, { replacements, type: QueryTypes.SELECT });

    const summary = summaryRows[0] || {};
    const total = Number(summary.total || 0);

    res.json({
      rows,
      total,
      limit,
      summary: {
        missing_reports: total,
        total_missing: total,
        missing_morning_count: Number(summary.missing_morning_count || 0),
        missing_evening_count: Number(summary.missing_evening_count || 0),
        missing_boot_count: Number(summary.missing_boot_count || 0),
      },
    });
  } catch (e) {
    next(e);
  }
}
