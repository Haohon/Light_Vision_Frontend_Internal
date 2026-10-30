/*
 * Formatting for the lantern drawer and popups: last seen, availability,
 * titles, power and plain values.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { LIGHT_VISION_OFFLINE_THRESHOLD_MS } from '../../utils/lanternStatus.js';
import { firstPresent } from './recordFields.js';
import { getLanternDisplayId } from './lanternIdentity.js';

export const getDevicePower = (device) => {
  const power = Number(
    device?.pwr ??
      device?.power ??
      device?.power_consumption ??
      device?.active_power ??
      device?.powerW ??
      device?.power_w,
  );
  return Number.isFinite(power) ? power : 0;
};

export const getNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export const formatDetailValue = (value, fallback = '--') => {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
};

export const normalizePopupEui64 = (value) =>
  String(value || '')
    .trim()
    .replace(/^0x/i, '')
    .toUpperCase();

export const formatMaybeNumber = (value, digits = 2, unit = '') => {
  // Number(null) and Number('') are both 0, a finite number, so a genuinely
  // MISSING reading (no field on the payload at all) rendered as a confirmed
  // "0.00V" indistinguishable from a real zero measurement -- misleading on a
  // system where operators need to trust every displayed number. Reject the
  // "nothing here" values explicitly before the numeric coercion.
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return `${number.toFixed(digits)}${unit}`;
};

const parseTimestampMs = (value) => {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') {
    return value > 10_000_000_000 ? value : value * 1000;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return NaN;
  if (/^\d+$/.test(trimmed)) {
    const numeric = Number(trimmed);
    return numeric > 10_000_000_000 ? numeric : numeric * 1000;
  }
  return Date.parse(trimmed);
};

export const formatRelativeTime = (value) => {
  /*
   * parseTimestampMs, not Date.parse: the heartbeat feed reports its time as
   * `ts_ms` (epoch milliseconds, a NUMBER) for most nodes, and Date.parse only
   * accepts strings -- it coerced 1789945922064 to "1789945922064", returned
   * NaN, and every one of those lanterns printed "(No heartbeat)" next to a
   * perfectly good timestamp. Same reason the connectivity chip read NO DATA.
   */
  const time = parseTimestampMs(value);
  if (!Number.isFinite(time)) return 'No heartbeat';
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

export const getIncidentAge = (device) => formatRelativeTime(getLanternLastSeenRaw({}, device));

const getLanternProfileField = (summary = {}, ...keys) => {
  const summaryData = summary || {};
  const heartbeat =
    summaryData.heartbeat || summaryData.latest_heartbeat || summaryData.latestHeartbeat || {};
  const realtime =
    summaryData.realtime || summaryData.latest_realtime || summaryData.latestRealtime || {};
  const candidates = [summaryData, heartbeat, realtime];
  for (const source of candidates) {
    for (const key of keys) {
      const value = source?.[key];
      if (value !== null && value !== undefined && value !== '') return value;
    }
  }
  return undefined;
};

export const getLanternLastSeenRaw = (summary = {}, device = {}) => {
  const summaryData = summary || {};
  const heartbeat =
    summaryData.heartbeat || summaryData.latest_heartbeat || summaryData.latestHeartbeat || {};
  const deviceHeartbeat = device.latestHeartbeat || device.heartbeat || {};
  return firstPresent(
    summaryData.last_seen_at,
    summaryData.last_seen,
    summaryData.last_heartbeat,
    summaryData.last_heartbeat_at,
    summaryData.latest_heartbeat_at,
    summaryData.heartbeat_at,
    summaryData.ts,
    summaryData.timestamp,
    summaryData.time_stamp,
    summaryData.reported_at,
    heartbeat.last_seen_at,
    heartbeat.last_seen,
    heartbeat.last_heartbeat,
    heartbeat.last_heartbeat_at,
    heartbeat.heartbeat_at,
    heartbeat.created_at,
    heartbeat.ts,
    heartbeat.timestamp,
    heartbeat.time_stamp,
    heartbeat.reported_at,
    device.last_seen_at,
    device.last_seen,
    device.last_heartbeat,
    device.last_heartbeat_at,
    device.latest_heartbeat_at,
    device.heartbeat_at,
    device.ts,
    device.timestamp,
    device.time_stamp,
    device.reported_at,
    deviceHeartbeat.last_seen_at,
    deviceHeartbeat.last_seen,
    deviceHeartbeat.last_heartbeat,
    deviceHeartbeat.last_heartbeat_at,
    deviceHeartbeat.heartbeat_at,
    deviceHeartbeat.created_at,
    deviceHeartbeat.ts,
    deviceHeartbeat.timestamp,
    deviceHeartbeat.time_stamp,
    deviceHeartbeat.reported_at,
  );
};

export const STALE_HEARTBEAT_SECONDS = LIGHT_VISION_OFFLINE_THRESHOLD_MS / 1000;

const getLanternLastSeenTime = (summary = {}, device = {}) => {
  const lastSeenRaw = getLanternLastSeenRaw(summary, device);
  const lastSeenTime = parseTimestampMs(lastSeenRaw);
  return Number.isFinite(lastSeenTime) ? lastSeenTime : NaN;
};

export const isLanternHeartbeatStale = (device = {}, summary = {}) => {
  const lastSeenTime = getLanternLastSeenTime(summary, device);
  return (
    Number.isFinite(lastSeenTime) && Date.now() - lastSeenTime > STALE_HEARTBEAT_SECONDS * 1000
  );
};

export const getLanternAvailability = (summary = {}, device = {}) => {
  if (isLanternHeartbeatStale(device, summary)) {
    return 'STALE';
  }

  return firstPresent(
    getLanternProfileField(
      summary,
      'availability_status',
      'availability',
      'lantern_availability',
      'node_availability',
    ),
    device.availability_status,
    device.availability,
    '--',
  );
};

const formatLanternTitle = (value) =>
  String(value || 'Lantern')
    .trim()
    .replace(/\s+(?=\d+$)/, '')
    .replace(/^RND\s+TESTING/i, 'RNDTESTING');

export const getLanternDossierTitle = (summary = {}, device = {}) =>
  formatLanternTitle(
    firstPresent(
      getLanternProfileField(
        summary,
        'lantern_id',
        'display_name',
        'lantern_name',
        'device_name',
        'name',
      ),
      device.lantern_id,
      device.lanternId,
      getLanternDisplayId(device),
    ),
  );

const formatLanternDateTime = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return formatDetailValue(value);
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

export const formatLanternLastSeen = (value) => {
  if (!value) return '--';
  return `${formatLanternDateTime(value)} (${formatRelativeTime(value)})`;
};
