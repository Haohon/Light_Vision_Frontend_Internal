/*
 * Reading heartbeat and SELMOS status-history payloads into rows for the
 * lantern drawer.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { asArray } from '../../api/client.js';

export const extractHeartbeatHistoryRows = (payload) => {
  const historyKeys = [
    'items',
    'data',
    'rows',
    'devices',
    'heartbeats',
    'history',
    'records',
    'results',
    'points',
    'timeline',
  ];
  const visit = (value, depth = 0) => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'object' || depth > 4) return [];

    for (const key of historyKeys) {
      if (Array.isArray(value[key])) return value[key];
    }

    for (const key of historyKeys) {
      const nested = visit(value[key], depth + 1);
      if (nested.length) return nested;
    }

    return [];
  };

  const rows = visit(payload);
  return rows.length ? rows : asArray(payload).filter((row) => row && typeof row === 'object');
};

const SELMOS_TELEMETRY_FIELDS = new Set([
  'ack_code',
  'node_id',
  'time_stamp',
  'vrms',
  'irms',
  'pwr',
  'on_ctrl',
  'off_ctrl',
  'dim_ctrl',
  'ctrl_mode',
  'lamp_ctrl',
  'ac_status',
  'dc_status',
  'msg_id',
  'siv',
  'hdop',
  'gps_timefix',
  'zcd',
  'vsensor',
  'auto_profile',
  'queue_msg',
  'pf',
  'raw_vrms',
  'raw_irms',
  'raw_pwr',
  'raw_pf',
]);

const isSelmosTelemetryRow = (value) =>
  Boolean(value) &&
  !Array.isArray(value) &&
  typeof value === 'object' &&
  Object.keys(value).some((key) => SELMOS_TELEMETRY_FIELDS.has(key));

export const extractSelmosStatusHistoryRows = (payload) => {
  const visit = (value, depth = 0) => {
    if (!value || depth > 4) return [];
    if (Array.isArray(value)) {
      return value.flatMap((item) => visit(item, depth + 1));
    }
    if (typeof value !== 'object') return [];
    if (isSelmosTelemetryRow(value)) return [value];

    const containerKeys = [
      'rows',
      'items',
      'data',
      'history',
      'status_history',
      'records',
      'results',
      'latest_status',
      'latestStatus',
      'telemetry',
      'raw_telemetry',
      'rawTelemetry',
      'raw',
    ];
    for (const key of containerKeys) {
      const rows = visit(value[key], depth + 1);
      if (rows.length) return rows;
    }
    return [];
  };

  return visit(payload);
};

export const buildCanonicalSelmosTelemetryRow = (device = {}) => {
  const sources = [
    device?.raw,
    device?.raw_telemetry,
    ...extractSelmosStatusHistoryRows(device),
    device?.selmos_latest_status,
    device?.latest_status,
    device,
  ].filter((value) => value && typeof value === 'object' && !Array.isArray(value));
  const read = (...keys) => {
    for (const source of sources) {
      for (const key of keys) {
        const value = source?.[key];
        if (value !== null && value !== undefined && value !== '') return value;
      }
    }
    return null;
  };
  const powerFactorSource = String(read('power_factor_source') || '');
  const telemetrySource = String(read('telemetry_source') || 'unknown');
  const acknowledgementCode = read('ack_code', 'acknowledgement_code');

  // Keep a single stable field order/schema whether the source is a live raw
  // response, synchronized storage, or the normalized map point.
  return {
    time_stamp: read(
      'time_stamp',
      'reported_at',
      'raw_reported_at',
      'last_seen_at',
      'last_seen',
      'refresh_time',
      'generate_time',
    ),
    dc_status: read('dc_status'),
    vrms: read('vrms', 'voltage', 'raw_vrms', 'raw_voltage'),
    irms: read('irms', 'current', 'raw_irms', 'raw_current'),
    pwr: read('pwr', 'power', 'active_power', 'raw_pwr', 'raw_power'),
    // Do not place a calculated value into the provider's raw `pf` field.
    // Derived power factor remains clearly labelled in the Electrical card.
    pf: powerFactorSource.startsWith('derived_')
      ? null
      : read('pf', 'power_factor', 'raw_pf', 'raw_power_factor'),
    node_id: read('node_id', 'node', 'lantern_id'),
    ack_code: acknowledgementCode,
    msg_id: read('msg_id', 'message_id'),
    siv: read('siv', 'satellite_info'),
    hdop: read('hdop'),
    gps_timefix: read('gps_timefix', 'gps_time_fix'),
    ac_status: read('ac_status'),
    zcd: read('zcd', 'zero_cross_detection'),
    vsensor: read('vsensor', 'voltage_sensor'),
    off_ctrl: read('off_ctrl', 'off_control'),
    on_ctrl: read('on_ctrl', 'on_control'),
    dim_ctrl: read('dim_ctrl', 'dim', 'brightness', 'dim_level'),
    auto_profile: read('auto_profile'),
    ctrl_mode: read('ctrl_mode', 'control_mode'),
    lamp_ctrl: read('lamp_ctrl', 'lamp_control'),
    queue_msg: read('queue_msg', 'queue_message'),
    __telemetryMeta: {
      source: telemetrySource,
      liveRefreshOk: device?.live_refresh_ok !== false,
      providerPlaceholder:
        String(acknowledgementCode || '')
          .trim()
          .toUpperCase() === 'FAKE',
    },
  };
};
