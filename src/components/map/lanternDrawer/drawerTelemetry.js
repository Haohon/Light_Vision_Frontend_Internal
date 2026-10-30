/*
 * The lantern drawer's telemetry helpers: reading values out of heartbeats and history rows, the raw and canonical sources, and the expected-day points.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */
import {
  getMalaysiaDateParts,
  getTimetableClock,
  MINUTES_PER_DAY,
  NIGHT_WINDOW_MS,
  NIGHT_WINDOW_START_HOUR,
  parseHistoryTimestamp,
  TIMETABLE_WINDOW_START_MIN,
  toTimetableWindowMinutes,
} from '../../../features/map/timetableNightClock';
import { isLitByMeasuredPower } from '../../../features/map/timetableActualSeries';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const parseTimeMinutes = (value = '') => {
  const match = String(value).match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
};

const parsePercentValue = (value = '') => {
  const number = Number(String(value).replace('%', ''));
  return Number.isFinite(number) ? clamp(number, 0, 100) : null;
};

const getNodeKey = (node = {}) => node?.node_id || node?.eui64 || node?.lantern_id || node?.id;

const getTelemetryValue = (...values) => {
  const value = values.find(
    (candidate) => candidate !== null && candidate !== undefined && candidate !== '',
  );
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
};

const getActualBrightnessValue = (node = {}, stateInfo = null) => {
  if (!node || typeof node !== 'object') return null;
  const state = String(
    stateInfo?.state ||
      node.actual_state ||
      node.lantern_actual_state ||
      node.current_state ||
      node.status ||
      '',
  ).toUpperCase();
  if (state === 'OFF' || state === 'BLACKOUT' || state === 'CRITICAL' || state === 'POWER_LOSS') {
    return 0;
  }

  const explicitValue = [
    node.actual_brightness,
    node.actual_pwm,
    node.lantern_actual_brightness,
    node.lantern_actual_pwm,
    node.brightness,
    node.dim_level,
    node.pwm,
    node.dim_ctrl,
    node.raw?.dim_ctrl,
    node.raw && node.dim,
  ].find((value) => value !== null && value !== undefined && value !== '');

  const parsedValue = parsePercentValue(explicitValue);
  if (parsedValue !== null) return parsedValue;

  if (state.includes('OFF') || state.includes('BLACKOUT')) return 0;
  if (state.includes('ON')) return 100;
  return null;
};

const formatAxisTime = (minutes) => {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
};

const getRowTimestamp = (row = {}) =>
  row && typeof row === 'object'
    ? row.last_seen_at ||
      row.last_seen ||
      row.last_heartbeat ||
      row.last_heartbeat_at ||
      row.latest_heartbeat_at ||
      row.heartbeat_at ||
      row.created_at ||
      row.ts ||
      row.ts_ms ||
      row.timestamp_ms ||
      row.timestamp ||
      row.time_stamp ||
      row.heartbeat_time ||
      row.heartbeat_timestamp ||
      row.event_time ||
      row.observed_at ||
      row.occurred_at ||
      row.reported_time ||
      row.source_timestamp ||
      row.latest_update_at ||
      row.updatedAt ||
      row.refresh_time ||
      row.generate_time ||
      row.reported_at ||
      row.updated_at
    : null;

const getNumericTelemetryValue = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = String(value)
      .replace(/,/g, '')
      .match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/i);
    const number = match ? Number(match[0]) : NaN;
    if (Number.isFinite(number)) return number;
  }
  return null;
};

const normalizeTelemetryKey = (key) =>
  String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const getHistoryMetric = (row = {}, keys = []) => {
  // Heartbeat-history responses are not all shaped alike. In particular,
  // device history commonly puts IRMS/PF under raw_telemetry (sometimes under
  // raw), while the compact analytics row keeps voltage/power at the top
  // level. Read all known envelopes and compare keys case-insensitively so the
  // tooltip uses the actual reading instead of treating it as absent.
  const nestedSources = [
    row,
    row.telemetry,
    row.electrical,
    row.reading,
    row.measurements,
    row.electrical_readings,
    row.electricalReadings,
    row.electrical_data,
    row.electricalData,
    row.raw_telemetry,
    row.rawTelemetry,
    row.raw,
    row.raw_data,
    row.rawData,
    row.latest_heartbeat,
    row.latestHeartbeat,
    row.heartbeat,
    row.telemetry_data,
    row.telemetryData,
    row.metrics,
    row.values,
    row.data,
    row.payload,
    row.evidence,
    row.details,
  ].filter((source) => source && typeof source === 'object' && !Array.isArray(source));
  const wantedKeys = new Set(keys.map(normalizeTelemetryKey));
  const values = nestedSources.flatMap((source) =>
    Object.entries(source)
      .filter(([key]) => wantedKeys.has(normalizeTelemetryKey(key)))
      .map(([, value]) => value),
  );
  return getNumericTelemetryValue(...values);
};

/*
 * getRowTimestamp can return `ts_ms` -- epoch milliseconds as a NUMBER, which
 * is what the heartbeat feed actually supplies for most nodes. Date.parse only
 * accepts strings, so every bare Date.parse on one of these values silently
 * returned NaN. Use this everywhere such a value is turned into a time.
 */
const formatHistoryMetric = (value, decimals, unit = '') =>
  Number.isFinite(value) ? `${value.toFixed(decimals)}${unit}` : '--';

/*
 * Heartbeat history is read as a NIGHT, not as a calendar day: the window runs
 * 18:00 on its start date to 18:00 the next day, so a single switch-on/
 * switch-off cycle sits unbroken in the middle of the plot instead of being
 * cut in half at midnight. `nightKey` below is the window's START date, which
 * is what the date picker binds to.
 */
const getNightWindowStart = (nightKey) => {
  if (!nightKey) return NaN;
  const midnight = new Date(`${nightKey}T00:00:00+08:00`).getTime();
  return Number.isFinite(midnight) ? midnight + NIGHT_WINDOW_START_HOUR * 60 * 60 * 1000 : NaN;
};

// `compact` drops the year so the caption stays on one line in the drawer; the
// full range (with year) is kept for the element's title.
const formatNightWindowLabel = (nightKey, { compact = false } = {}) => {
  const start = getNightWindowStart(nightKey);
  if (!Number.isFinite(start)) return '';
  const startParts = getMalaysiaDateParts(start);
  const endParts = getMalaysiaDateParts(start + NIGHT_WINDOW_MS);
  if (!startParts || !endParts) return '';
  const label = (parts) => (compact ? parts.dateLabel.replace(/\s\d{4}$/, '') : parts.dateLabel);
  return `${label(startParts)} 18:00 \u2192 ${label(endParts)} 18:00`;
};

/*
 * The Active Timetable reads the SAME 24 hours as the heartbeat history chart:
 * 18:00 to 18:00 the next day. It used to run noon-to-noon, which put the
 * switch-on and switch-off near the middle but started the window six hours
 * before anything happens, and meant the two charts in this drawer could not
 * be read against each other at all -- the same evening sat at different x
 * positions in each.
 *
 * Both are minutes-of-day on a 1440 clock, with anything before 18:00 pushed
 * into the next day so one night is contiguous.
 */
const TIMETABLE_WINDOW_END_MIN = TIMETABLE_WINDOW_START_MIN + MINUTES_PER_DAY;
const TIMETABLE_WINDOW_EDGE_LABEL = '18:00';

const getLatestTelemetryRow = (history = []) => {
  const rows = Array.isArray(history)
    ? history.filter((row) => row && !Array.isArray(row) && typeof row === 'object')
    : [];
  if (!rows.length) return null;

  return rows.reduce((latest, row) => {
    const latestTime = parseHistoryTimestamp(getRowTimestamp(latest));
    const rowTime = parseHistoryTimestamp(getRowTimestamp(row));
    if (!Number.isFinite(latestTime)) return row;
    if (!Number.isFinite(rowTime)) return latest;
    return rowTime >= latestTime ? row : latest;
  }, rows[0]);
};

const flattenRawTelemetry = (value, prefix = '', entries = [], seen = new WeakSet()) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return entries;
  if (seen.has(value)) {
    entries.push([prefix || 'value', '[Circular]']);
    return entries;
  }
  seen.add(value);

  const fields = Object.entries(value);
  if (!fields.length && prefix) entries.push([prefix, '{}']);

  fields.forEach(([key, fieldValue]) => {
    const fieldName = prefix ? `${prefix}.${key}` : key;
    if (fieldValue && typeof fieldValue === 'object' && !Array.isArray(fieldValue)) {
      flattenRawTelemetry(fieldValue, fieldName, entries, seen);
      return;
    }
    if (Array.isArray(fieldValue)) {
      entries.push([fieldName, JSON.stringify(fieldValue)]);
      return;
    }
    if (fieldValue === null) {
      entries.push([fieldName, 'null']);
      return;
    }
    if (fieldValue === undefined) {
      entries.push([fieldName, 'undefined']);
      return;
    }
    entries.push([fieldName, String(fieldValue)]);
  });

  return entries;
};

// The gateway feed's data_source on the heartbeat history (Kafka,
// s5.telemetry.heartbeat.v1).
const KAFKA_HEARTBEAT_SOURCE = 'CANONICAL_HEARTBEAT_V1';
const NO_ROWS = Object.freeze([]);

const SELMOS_DOCUMENTED_TELEMETRY_FIELDS = [
  'time_stamp',
  'dc_status',
  'vrms',
  'irms',
  'pwr',
  'pf',
  'node_id',
  'ack_code',
  'msg_id',
  'siv',
  'hdop',
  'gps_timefix',
  'ac_status',
  'zcd',
  'vsensor',
  'off_ctrl',
  'on_ctrl',
  'dim_ctrl',
  'auto_profile',
  'ctrl_mode',
  'lamp_ctrl',
  'queue_msg',
];

// A gateway heartbeat-history row (GET /analytics/lantern-heartbeat-history)
// in the documented S3 fields above, so a Kafka lantern's Telemetry tab lists
// the same 22 parameters, in the same order, as a SELMOS lantern's. Each value
// is the register as the gateway sent it: dim_ctrl, for one, is a 0/1 bit on
// Kafka where SELMOS sends a level.
const canonicalHistoryRowToTelemetry = (row, node = {}) => ({
  time_stamp: row.received_at || row.timestamp || null,
  dc_status: row.dc_v ?? null,
  vrms: row.vrms ?? null,
  irms: row.irms ?? null,
  pwr: row.power_w ?? null,
  pf: row.pf ?? null,
  node_id: node?.node_id ?? null,
  ack_code: row.ack_code ?? null,
  msg_id: row.message_id ?? null,
  siv: row.siv ?? null,
  hdop: row.hdop ?? null,
  gps_timefix: row.gps_timefix ?? null,
  ac_status: row.ac_status ?? null,
  zcd: row.zcd ?? null,
  vsensor: row.vsensor ?? null,
  off_ctrl: row.off_ctrl ?? null,
  on_ctrl: row.on_ctrl ?? null,
  dim_ctrl: row.dim_ctrl ?? null,
  auto_profile: row.auto_profile ?? null,
  ctrl_mode: row.ctrl_mode ?? null,
  lamp_ctrl: row.lamp_ctrl ?? null,
  queue_msg: row.queue_msg ?? null,
  pf_source: row.pf_source ?? null,
});

const selectDocumentedSelmosTelemetry = (telemetry) => {
  if (!telemetry || typeof telemetry !== 'object' || Array.isArray(telemetry)) return null;
  return Object.fromEntries(
    SELMOS_DOCUMENTED_TELEMETRY_FIELDS.map((field) => [field, telemetry[field] ?? null]),
  );
};

// The reading a Historical review's Telemetry tab shows, as the live tab does:
// the lantern's newest heartbeat-history row by the end of the reviewed window,
// from the gateway feed whenever one is there (user rule 2026-10-12), else
// SELMOS's copy. Timed as the live reading is, by arrival.
const historicalTelemetryReading = (rows = [], endMs = null) => {
  const inWindow = (Array.isArray(rows) ? rows : [])
    .map((row) => ({ row, readingMs: parseHistoryTimestamp(row?.received_at || row?.timestamp) }))
    .filter(
      ({ readingMs }) =>
        Number.isFinite(readingMs) && (!Number.isFinite(endMs) || readingMs <= endMs),
    );
  const kafka = inWindow.filter(({ row }) => row.source === KAFKA_HEARTBEAT_SOURCE);
  return (kafka.length ? kafka : inWindow).reduce(
    (newest, reading) => (!newest || reading.readingMs > newest.readingMs ? reading : newest),
    null,
  );
};

const getRawActualHistoryPoints = (history = [], fallbackNode = {}, fallbackAt = null) => {
  const rows = Array.isArray(history) ? history : [];
  const points = rows
    .map((row, index) => {
      const timestamp = getRowTimestamp(row);
      const clock = getTimetableClock(timestamp);
      const value = getActualBrightnessValue(row);
      if (!clock || value === null) return null;
      return {
        key: `${timestamp || 'actual'}-${index}`,
        minutes: clock.minutes,
        timestampMs: clock.timestampMs,
        nightKey: clock.nightKey,
        dateLabel: clock.dateLabel,
        value,
        time: formatAxisTime(clock.minutes),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const fallbackValue = getActualBrightnessValue(fallbackNode);
  const fallbackClock = getTimetableClock(fallbackAt);
  if (fallbackValue !== null && fallbackClock) {
    // Same minute of the same night means the same reading, whatever the two
    // sides call the dim level -- the stored row keeps the slot, so the live
    // value can never turn up as a second point sitting on top of it.
    const duplicateFallback = points.some(
      (point) =>
        point.nightKey === fallbackClock.nightKey &&
        Math.abs(point.minutes - fallbackClock.minutes) < 1,
    );
    if (!duplicateFallback) {
      points.push({
        key: 'latest-actual',
        minutes: fallbackClock.minutes,
        timestampMs: fallbackClock.timestampMs,
        nightKey: fallbackClock.nightKey,
        dateLabel: fallbackClock.dateLabel,
        value: fallbackValue,
        time: formatAxisTime(fallbackClock.minutes),
        // The live reading, not a stored one: drawn, but never counted as
        // history when TimetableChart picks which series to plot.
        synthetic: true,
      });
      points.sort((a, b) => a.timestampMs - b.timestampMs);
    }
  }

  return points;
};

/*
 * The historical half of the Active Timetable's actual series.
 *
 * No per-lantern history endpoint carries a dim level. Every row the heartbeat
 * history returns is {timestamp, received_at, source, ack_code, power_w, vrms,
 * irms, pf} -- checked across SELMOS_DB and CANONICAL_HEARTBEAT_V1 rows alike.
 * So what can honestly be tracked across the night is the power the lamp was
 * drawing. These points carry the watts and whether they are lamp output
 * (`lit`); TimetableChart turns them into percent of this lantern's own full
 * output (see resolveFullLoadWatts) -- NOT a reported dim reading. They are
 * labelled as derived everywhere they surface, for the same reason a derived
 * power factor is -- see selmosService and `powerFactorSource`.
 *
 * Why this exists at all: the timetable's actual series used to come from
 * `getHeartbeatHistory`, which calls /devices/heatmap-replay -- a city-wide,
 * frame-bucketed endpoint that IGNORES the eui64/node_id it is passed and
 * answers with whatever lanterns fall in each frame. For a given lantern it
 * yields nothing, so the chart fell back to the single live reading and the
 * legend read "1 point". That is why one dot sat at the current time and
 * nothing before it.
 */
const getRawDerivedDutyPoints = (rows = []) =>
  (Array.isArray(rows) ? rows : [])
    .map((row, index) => {
      const clock = getTimetableClock(getRowTimestamp(row));
      const power = getHistoryMetric(row, [
        'power_w',
        'pwr',
        'active_power_w',
        'power',
        'active_power',
      ]);
      if (!clock || !Number.isFinite(power)) return null;
      return {
        key: `duty-${clock.timestampMs}-${index}`,
        minutes: clock.minutes,
        timestampMs: clock.timestampMs,
        nightKey: clock.nightKey,
        dateLabel: clock.dateLabel,
        value: isLitByMeasuredPower(power) ? 100 : 0,
        lit: isLitByMeasuredPower(power),
        watts: power,
        derived: true,
        time: formatAxisTime(clock.minutes),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampMs - b.timestampMs);

const buildExpectedDayPoints = (stages = []) => {
  if (!Array.isArray(stages)) return [];
  const enabledStages = stages
    .filter((stage) => stage && stage.enabled && stage.minutes !== null && stage.value !== null)
    .map((stage) => {
      return {
        ...stage,
        minutes: toTimetableWindowMinutes(stage.minutes),
      };
    })
    .sort((a, b) => a.minutes - b.minutes);

  if (enabledStages.length < 2) return [];

  const firstValue = enabledStages[enabledStages.length - 1].value;
  const endValue = enabledStages[enabledStages.length - 1].value;
  const points = [
    {
      key: 'day-start',
      label: TIMETABLE_WINDOW_EDGE_LABEL,
      time: TIMETABLE_WINDOW_EDGE_LABEL,
      dim: `${firstValue}%`,
      minutes: TIMETABLE_WINDOW_START_MIN,
      value: firstValue,
    },
    ...enabledStages,
  ];

  if (!enabledStages.some((stage) => stage.minutes === TIMETABLE_WINDOW_END_MIN)) {
    points.push({
      key: 'day-end',
      label: TIMETABLE_WINDOW_EDGE_LABEL,
      time: TIMETABLE_WINDOW_EDGE_LABEL,
      dim: `${endValue}%`,
      minutes: TIMETABLE_WINDOW_END_MIN,
      value: endValue,
    });
  }

  return points.filter(
    (point, index, list) => index === 0 || point.minutes !== list[index - 1].minutes,
  );
};

export {
  buildExpectedDayPoints,
  canonicalHistoryRowToTelemetry,
  flattenRawTelemetry,
  formatAxisTime,
  formatHistoryMetric,
  formatNightWindowLabel,
  getActualBrightnessValue,
  getHistoryMetric,
  getLatestTelemetryRow,
  getNightWindowStart,
  getNodeKey,
  getRawActualHistoryPoints,
  getRawDerivedDutyPoints,
  getRowTimestamp,
  getTelemetryValue,
  historicalTelemetryReading,
  KAFKA_HEARTBEAT_SOURCE,
  NO_ROWS,
  parsePercentValue,
  parseTimeMinutes,
  selectDocumentedSelmosTelemetry,
  TIMETABLE_WINDOW_END_MIN,
};
