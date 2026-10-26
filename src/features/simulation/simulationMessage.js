/*
 * The heartbeat simulator's form: which fields an s3-gateway canonical
 * heartbeat carries, in the words the window shows, plus starting presets.
 *
 * buildPreviewEvent mirrors buildSimulatedCanonicalEvent in s5-api
 * (services/heartbeatSimulationEvent.js) so the message can be previewed
 * while typing. The API builds the message that is actually used and returns
 * it with every result, so a drift here can only mislead the preview.
 */

import { isPastOperatingWindowReset } from '../../utils/lanternStatus.js';
import { ruleDisplayName } from '../../utils/problemNames.js';

export const SIMULATION_GATEWAY_ID = 's3-gw-sim';

export const ACK_CODE_OPTIONS = Object.freeze([
  { value: 'H1', label: 'H1 · Regular report (server asked)' },
  { value: 'H2', label: 'H2 · Regular report (lantern pushed)' },
  { value: 'E1', label: 'E1 · Power came back' },
  { value: 'E2', label: 'E2 · Power cut' },
  { value: 'E3', label: 'E3 · Fault reported' },
  { value: 'E4', label: 'E4 · Manual override' },
  { value: 'H3', label: 'H3 · Profile override' },
  { value: 'H4', label: 'H4 · Timetable override' },
]);

const BIT = (off, on) => [{ value: 0, label: `0 · ${off}` }, { value: 1, label: `1 · ${on}` }];

// `key` is the form field; `path` is where it sits in the Kafka message.
export const TELEMETRY_FIELDS = Object.freeze([
  { key: 'voltage_v', path: 'telemetry.voltage_v', label: 'Voltage', unit: 'V', step: '0.01' },
  { key: 'current_a', path: 'telemetry.current_a', label: 'Current', unit: 'A', step: '0.001' },
  { key: 'power_w', path: 'telemetry.power_w', label: 'Power', unit: 'W', step: '0.1' },
  { key: 'power_factor', path: 'telemetry.power_factor', label: 'Power factor', unit: '', step: '0.001' },
  { key: 'dc_voltage_v', path: 'telemetry.dc_voltage_v', label: 'Controller supply', unit: 'V', step: '0.001' },
  { key: 'brightness_pct', path: 'telemetry.brightness_pct', label: 'Brightness', unit: '%', step: '1' },
]);

export const STATUS_FIELDS = Object.freeze([
  {
    key: 'lamp_ctrl',
    path: 'status.lamp_ctrl',
    label: 'Lamp command',
    options: [
      { value: 0, label: '0 · Off' },
      { value: 1, label: '1 · On' },
      { value: 2, label: '2 · Dim' },
    ],
  },
  { key: 'on_ctrl', path: 'status.on_ctrl', label: 'On output', options: BIT('Not driven', 'Driven') },
  { key: 'off_ctrl', path: 'status.off_ctrl', label: 'Off output', options: BIT('Not driven', 'Driven') },
  { key: 'dim_ctrl', path: 'status.dim_ctrl', label: 'Dim output', options: BIT('Not driven', 'Driven') },
  { key: 'ac_status', path: 'status.ac_status', label: 'Mains supply', options: BIT('Lost', 'Present') },
  { key: 'zcd', path: 'status.zcd', label: 'Mains wave seen', options: BIT('No', 'Yes') },
  { key: 'vsensor', path: 'status.vsensor', label: 'Voltage sensor', options: BIT('Fault', 'OK') },
  {
    key: 'ctrl_mode',
    path: 'status.ctrl_mode',
    label: 'Control mode',
    options: [
      { value: 0, label: '0 · Automatic' },
      { value: 1, label: '1 · Manual' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
    ],
  },
  {
    key: 'gps_timefix',
    path: 'status.gps_timefix',
    label: 'GPS time fix',
    options: [
      { value: 0, label: '0 · None' },
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3 · Good' },
    ],
  },
  { key: 'auto_profile', path: 'status.auto_profile', label: 'Timetable profile', step: '1' },
  { key: 'queue_msg', path: 'status.queue_msg', label: 'Queued messages', step: '1' },
  { key: 'siv', path: 'status.siv', label: 'Satellites in view', text: true },
  { key: 'hdop', path: 'status.hdop', label: 'GPS quality code', text: true },
]);

const LIT = Object.freeze({
  ack_code: 'H1',
  voltage_v: 236.75,
  current_a: 0.783,
  power_w: 179.1,
  power_factor: 0.981,
  dc_voltage_v: 4.919,
  brightness_pct: '',
  siv: '10',
  hdop: '9',
  gps_timefix: 3,
  ac_status: 1,
  zcd: 1,
  vsensor: 1,
  off_ctrl: 1,
  on_ctrl: 1,
  dim_ctrl: 0,
  auto_profile: 1,
  ctrl_mode: 0,
  lamp_ctrl: 1,
  queue_msg: 0,
});

// Values taken from real s3-gateway messages of each kind.
export const PRESETS = Object.freeze([
  { id: 'lit', label: 'Lit normally', fields: LIT },
  {
    id: 'off',
    label: 'Switched off',
    fields: {
      ...LIT, current_a: 0.003, power_w: 0, power_factor: 0.012, on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0, lamp_ctrl: 0,
    },
  },
  {
    id: 'power_cut',
    label: 'Power cut',
    fields: {
      ...LIT, ack_code: 'E2', voltage_v: 0, current_a: 0.002, power_w: 0, power_factor: 0.766, dc_voltage_v: 4.604, ac_status: 0,
    },
  },
  {
    id: 'not_lighting',
    label: 'Lamp not lighting',
    fields: { ...LIT, current_a: 0.004, power_w: 0.5, power_factor: 0.1 },
  },
  {
    id: 'not_switching',
    label: "Controller won't switch on",
    fields: { ...LIT, current_a: 0.004, power_w: 0.5, power_factor: 0.1, on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0 },
  },
  { id: 'low_voltage', label: 'Voltage too low', fields: { ...LIT, voltage_v: 198.4 } },
  { id: 'high_voltage', label: 'Voltage too high', fields: { ...LIT, voltage_v: 268.2 } },
  {
    // Status & Issues' "Manual override OFF": manual control, command 0,
    // mains present, lamp dark -- counted only while the timetable says ON.
    id: 'manual_off',
    label: 'Manual override OFF',
    fields: {
      ...LIT, ack_code: 'E4', current_a: 0.003, power_w: 0, power_factor: 0.012, on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0, lamp_ctrl: 0, ctrl_mode: 1,
    },
  },
  {
    // The engine's day-burner rule needs the lamp command at 0: lit while the
    // controller says off. Between 9 AM and 6 PM that is a day burner;
    // outside it, "won't switch off".
    id: 'stuck_on',
    label: 'Day burner (lit, command off)',
    fields: { ...LIT, on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0, lamp_ctrl: 0 },
  },
]);

export const emptyFields = () => ({ ...LIT });

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const textOrNull = (value) => (value === null || value === undefined || value === '' ? null : String(value));
const pad2 = (value) => String(value).padStart(2, '0');

export function formatDeviceTimestamp(ms) {
  const date = new Date(ms);
  return `${pad2(date.getUTCDate())}-${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
}

export function buildPreviewEvent({
  nodeId,
  fields = {},
  readingMs = Date.now(),
  gatewayId = SIMULATION_GATEWAY_ID,
  msgId = '10001',
  clockLost = false,
}) {
  const node = String(nodeId || '').trim().toUpperCase();
  const gateway = String(gatewayId || '').trim() || SIMULATION_GATEWAY_ID;
  const observedAt = new Date(readingMs).toISOString();
  const deviceTimestamp = clockLost ? '00-00:00:00' : formatDeviceTimestamp(readingMs);
  const telemetry = Object.fromEntries(TELEMETRY_FIELDS.map(({ key }) => [key, numberOrNull(fields[key])]));
  const n = (key) => numberOrNull(fields[key]);
  const acStatus = n('ac_status');
  const status = {
    siv: textOrNull(fields.siv),
    hdop: textOrNull(fields.hdop),
    gps_timefix: n('gps_timefix'),
    ac_status: acStatus,
    ac_present: acStatus,
    zcd: n('zcd'),
    vsensor: n('vsensor'),
    off_ctrl: n('off_ctrl'),
    on_ctrl: n('on_ctrl'),
    dim_ctrl: n('dim_ctrl'),
    auto_profile: n('auto_profile'),
    ctrl_mode: n('ctrl_mode'),
    lamp_ctrl: n('lamp_ctrl'),
    queue_msg: n('queue_msg'),
  };
  const present = (key) => telemetry[key] !== null;
  const common = ['voltage_v', 'current_a', 'power_w', 'power_factor', 'dc_voltage_v'];
  const formatValid = /^\d{2}-\d{2}:\d{2}:\d{2}$/.test(deviceTimestamp);
  return {
    schema_version: 1,
    event_type: 'node.heartbeat',
    event_id: `${gateway}:${node}:${msgId}`,
    gateway_id: gateway,
    device_identity: { type: 'node_id', value: node },
    node_id: node,
    eui64: null,
    node_class: 'node-zigbee',
    transport: 'zigbee',
    ack_code: String(fields.ack_code || 'H1').toUpperCase(),
    msg_id: String(msgId),
    device_timestamp: deviceTimestamp,
    observed_at: observedAt,
    telemetry,
    status,
    data_quality: {
      timestamp_present: true,
      timestamp_format_valid: formatValid,
      voltage_present: present('voltage_v'),
      voltage_valid: present('voltage_v'),
      current_present: present('current_a'),
      current_valid: present('current_a'),
      power_present: present('power_w'),
      power_valid: present('power_w'),
      power_factor_present: present('power_factor'),
      power_factor_valid: present('power_factor'),
      dc_voltage_present: present('dc_voltage_v'),
      dc_voltage_valid: present('dc_voltage_v'),
      brightness_present: present('brightness_pct'),
      brightness_valid: present('brightness_pct') ? true : null,
      common_measurements_complete: common.every(present),
      common_measurements_valid: common.every(present),
    },
    ingestion_state: {
      has_measurements: TELEMETRY_FIELDS.some(({ key }) => present(key)),
      telemetry_ready: ['voltage_v', 'current_a', 'power_w'].every(present),
      timestamp_ready: formatValid,
    },
    firmware: { version: null, slot: null, state: null, sha256: null },
    source: {
      topic_family: 'heartbeat_simulator',
      legacy_topic: false,
      protocol_variant: 's3-zigbee-expanded',
      received_at: observedAt,
      simulated: true,
    },
  };
}

// The lantern's last real reading as form values (blank where unknown).
export function fieldsFromLastReading(lastReading = {}) {
  const base = emptyFields();
  const out = { ...base };
  Object.keys(base).forEach((key) => {
    const value = lastReading[key];
    out[key] = value === null || value === undefined ? '' : value;
  });
  if (!out.ack_code) out.ack_code = 'H1';
  return out;
}

const LIFECYCLE_NAMES = Object.freeze({
  NORMAL: 'Normal',
  CANDIDATE: 'Suspected, waiting to confirm',
  ACTIVE: 'Problem confirmed',
  RECOVERING: 'Recovering',
  RESOLVED: 'Cleared',
  UNKNOWN: 'Not recognised',
});

export const lifecycleName = (status) => LIFECYCLE_NAMES[String(status || '').toUpperCase()] || (status || '—');

const ACTION_NAMES = Object.freeze({
  activated: 'Problem raised',
  replaced: 'Problem changed to a different one',
  updated: 'Same problem continues',
  resolved: 'Problem cleared',
  counted: 'Counted, not confirmed yet',
  normal: 'Stays normal',
  unclassified: 'No rule matched this reading',
  quality_held: 'Kept the previous state, because this reading is not usable',
  out_of_order_held: 'Ignored, because it is older than the last reading',
  duplicate_held: 'Ignored, because the same reading already arrived',
  hysteresis_held: 'Kept the problem, because the value has not recovered far enough yet',
  recovery_mismatch_held: 'Kept the problem, because this reading does not show it fixed',
});

export const lifecycleActionName = (action) => ACTION_NAMES[action] || action || '—';

// "2 of 3" for a fault reading that was counted but not confirmed yet. The
// backend says how many in a row raise a fault (verdict.confirm_count).
export function confirmationProgress(verdict = {}) {
  const after = verdict.lifecycle_after || {};
  const needed = Number(verdict.confirm_count);
  const seen = Number(after.candidate_count);
  if (!after.candidate_rule_id || !Number.isFinite(needed) || needed <= 1 || !(seen > 0)) return null;
  return { ruleId: after.candidate_rule_id, seen, needed };
}

export function qualityText(quality) {
  if (!quality) return '—';
  if (quality.status === 'VALID') return 'Accepted';
  if (quality.reason === 'heartbeat_stale') {
    return 'Ignored: the reading is too old (more than 5 minutes) or dated in the future';
  }
  if (quality.reason === 'data_incomplete') return 'Ignored: voltage, current or power is missing';
  if (quality.reason === 'parse_error') return 'Ignored: the message is incomplete or not ready';
  return `Ignored (${quality.reason || quality.status})`;
}

// What the live map draws for this verdict, which is not always the verdict:
// between 9 AM and 6 PM the map shows a lit lantern only as a day burner and
// draws a normal ON as OFF (applyDaytimeStatusWindow in utils/lanternStatus).
export function mapDisplayFor(result) {
  const verdict = result.verdict || {};
  if (verdict.quality?.status !== 'VALID') return { text: 'Unchanged (reading ignored)' };
  const after = verdict.lifecycle_after || {};
  const progress = confirmationProgress(verdict);
  const pendingNote = progress
    ? `${ruleDisplayName(progress.ruleId) || 'A problem'} seen ${progress.seen} of ${progress.needed} times in a row. It shows on the map after ${progress.needed} in a row.`
    : null;
  if (after.status === 'ACTIVE' && after.active_rule_id && !verdict.is_warning) {
    // A lit reading that did not clear a dark-lamp fault: the 15-20 W band, or
    // a scheduled OFF. Say why, or the result reads like a bug.
    const lampFaultHeld = after.action === 'recovery_mismatch_held'
      && ['R08', 'R17'].includes(after.active_rule_id);
    const note = lampFaultHeld
      ? 'This problem clears only when the lamp draws more than 20 W while switched on.'
      : pendingNote;
    return { text: ruleDisplayName(after.active_rule_id) || 'Problem', note };
  }
  if (pendingNote) {
    const shown = mapDisplayWithoutFault(result);
    return { text: shown.text, note: [pendingNote, shown.note].filter(Boolean).join(' ') };
  }
  return mapDisplayWithoutFault(result);
}

// What the map draws while no fault is confirmed: the lantern's own reading.
function mapDisplayWithoutFault(result) {
  const verdict = result.verdict || {};
  const lit = ['R02', 'R03'].includes(verdict.rule_id);
  const daytime = isPastOperatingWindowReset(new Date(result.evaluated_at).getTime());
  if (lit && daytime) {
    return {
      text: 'OFF',
      note: 'Between 9 AM and 6 PM the map shows a lit lantern only as a day burner, and draws a normal ON as OFF.',
    };
  }
  if (verdict.rule_id === 'R01') return { text: `OFF · ${offReasonFor(result)}` };
  if (lit) return { text: verdict.rule_id === 'R03' ? 'DIM' : 'ON' };
  return { text: verdict.lamp_actual_state || '—' };
}

// Which OFF row of Status & Issues the lantern lands in. Mirrors
// overviewOffReason in s5-api (analyticsController.js): a manual override is
// manual control (ctrl_mode 1) holding the lamp command at 0 with mains
// present while the timetable says ON. In timetable-off hours the same
// reading is the routine dawn/dusk switching and counts as Scheduled OFF.
export function offReasonFor(result = {}) {
  const verdict = result.verdict || {};
  const status = result.event?.status || {};
  const voltage = Number(result.event?.telemetry?.voltage_v);
  const timetableOn = verdict.expected?.expected_on;
  if (timetableOn === false) return 'Scheduled OFF';
  if (Number(status.ctrl_mode) === 1 && Number(status.lamp_ctrl) === 0
    && Number.isFinite(voltage) && voltage >= 120) {
    return 'Manual override OFF';
  }
  return timetableOn === true ? 'Off during lit hours' : 'Scheduled OFF';
}

// A past message back into form values, for "Use these values again".
export function fieldsFromEvent(event = {}) {
  const telemetry = event.telemetry && typeof event.telemetry === 'object' ? event.telemetry : {};
  const status = event.status && typeof event.status === 'object' ? event.status : {};
  const fields = emptyFields();
  TELEMETRY_FIELDS.forEach(({ key }) => { fields[key] = telemetry[key] ?? ''; });
  STATUS_FIELDS.forEach(({ key }) => { fields[key] = status[key] ?? ''; });
  fields.ack_code = String(event.ack_code || 'H1').toUpperCase();
  return {
    fields,
    gatewayId: event.gateway_id || SIMULATION_GATEWAY_ID,
    clockLost: String(event.device_timestamp || '').trim() === '00-00:00:00',
  };
}

export const ackLabel = (code) => (
  ACK_CODE_OPTIONS.find((option) => option.value === String(code || '').toUpperCase())?.label || code || '—'
);
