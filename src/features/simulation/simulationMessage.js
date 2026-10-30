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

const BIT = (off, on) => [
  { value: 0, label: `0 · ${off}` },
  { value: 1, label: `1 · ${on}` },
];

// `key` is the form field; `path` is where it sits in the Kafka message.
export const TELEMETRY_FIELDS = Object.freeze([
  { key: 'voltage_v', path: 'telemetry.voltage_v', label: 'Voltage', unit: 'V', step: '0.01' },
  { key: 'current_a', path: 'telemetry.current_a', label: 'Current', unit: 'A', step: '0.001' },
  { key: 'power_w', path: 'telemetry.power_w', label: 'Power', unit: 'W', step: '0.1' },
  {
    key: 'power_factor',
    path: 'telemetry.power_factor',
    label: 'Power factor',
    unit: '',
    step: '0.001',
  },
  {
    key: 'dc_voltage_v',
    path: 'telemetry.dc_voltage_v',
    label: 'Controller supply',
    unit: 'V',
    step: '0.001',
  },
  {
    key: 'brightness_pct',
    path: 'telemetry.brightness_pct',
    label: 'Brightness',
    unit: '%',
    step: '1',
  },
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
  {
    key: 'on_ctrl',
    path: 'status.on_ctrl',
    label: 'On output',
    options: BIT('Not driven', 'Driven'),
  },
  {
    key: 'off_ctrl',
    path: 'status.off_ctrl',
    label: 'Off output',
    options: BIT('Not driven', 'Driven'),
  },
  {
    key: 'dim_ctrl',
    path: 'status.dim_ctrl',
    label: 'Dim output',
    options: BIT('Not driven', 'Driven'),
  },
  {
    key: 'ac_status',
    path: 'status.ac_status',
    label: 'Mains supply',
    options: BIT('Lost', 'Present'),
  },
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

const DARK = Object.freeze({ current_a: 0.003, power_w: 0, power_factor: 0.012 });
const COMMAND_OFF = Object.freeze({ on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0, lamp_ctrl: 0 });
const COMMAND_DIM = Object.freeze({ on_ctrl: 0, off_ctrl: 0, dim_ctrl: 1, lamp_ctrl: 2 });

export const PRESET_GROUPS = Object.freeze([
  { id: 'normal', label: 'Normal' },
  { id: 'device', label: 'Device faults' },
  { id: 'site', label: 'Site issues' },
]);

/*
 * One preset per row of the right panel the rule engine can raise from a
 * single reading, with the row it lands in (`panel`). The device fault rows
 * follow the engine's three layers (user rule 29 Oct, streetlightRule
 * EngineWorkbook.js deviceFaultLayerOf), judged on voltage, current, power,
 * zero-cross and lamp command alone; the ON / OFF / DIM output bits are not
 * checked, so the presets leave them as a real message has them. Each was
 * run through the engine at 22:00 and 11:00
 * (test/simulator-presets.test.js holds the values to the layer bounds).
 */
export const PRESETS = Object.freeze([
  { id: 'lit', group: 'normal', label: 'Lit normally', panel: 'Operating state › ON', fields: LIT },
  {
    id: 'off',
    group: 'normal',
    label: 'Switched off',
    panel: 'Operating state › OFF',
    fields: { ...LIT, ...DARK, ...COMMAND_OFF },
  },
  {
    // Status & Issues' "Manual override OFF": manual control, command 0,
    // mains present, lamp dark -- counted only while the timetable says ON.
    id: 'manual_off',
    group: 'normal',
    label: 'Manual override OFF',
    panel: 'Operating state › OFF (manual override)',
    fields: { ...LIT, ...DARK, ...COMMAND_OFF, ack_code: 'E4', ctrl_mode: 1 },
  },
  {
    // Between layers 1 and 2: 5-15 W but under 0.1 A. The user accepted it
    // as a normal OFF on 29 Oct.
    id: 'between_layers',
    group: 'normal',
    label: 'Dark, between the fault layers',
    panel: 'Operating state › OFF (no fault)',
    note: 'Told ON at 5-15 W but under 0.1 A matches neither lamp layer, so it shows as a normal OFF. A lamp fault it already has stays until a reading above 20 W.',
    fields: { ...LIT, current_a: 0.08, power_w: 8, power_factor: 0.42 },
  },
  {
    id: 'lantern_fault',
    group: 'device',
    label: 'Lantern fault',
    panel: 'Device faults › Lantern fault',
    note: 'Layer 1: told ON at 206-260 V, the driver draws 0.1-0.2 A and 5-15 W, but the lamp is dark.',
    fields: { ...LIT, current_a: 0.14, power_w: 10, power_factor: 0.3 },
  },
  {
    id: 'lantern_fault_dim',
    group: 'device',
    label: 'Lantern fault, dimmed',
    panel: 'Device faults › Lantern fault',
    note: 'Layer 1 with the lamp command at Dim.',
    fields: { ...LIT, ...COMMAND_DIM, current_a: 0.14, power_w: 10, power_factor: 0.3 },
  },
  {
    id: 'failed_to_turn_on',
    group: 'device',
    label: 'Lamp failed to turn on',
    panel: 'Device faults › Node fault (warning)',
    note: 'Layer 2: told ON at 206-260 V, but under 0.1 A and under 5 W -- the lamp never turned on.',
    fields: { ...LIT, current_a: 0.004, power_w: 0.5, power_factor: 0.1 },
  },
  {
    id: 'zero_cross',
    group: 'device',
    label: 'Zero-cross sensor fault',
    panel: 'Device faults › Node fault',
    note: 'Mains wave = 0 while a healthy voltage is measured. Needs a lantern whose current sensor has seen it lit in the last 7 days.',
    fields: { ...LIT, zcd: 0 },
  },
  {
    // R06 is restricted to a DIM command (gpsFaultRequiresDim).
    id: 'gps_clock',
    group: 'device',
    label: 'Controller clock problem',
    panel: 'Device faults › Node fault',
    note: 'GPS time fix = 0 while dimmed. The engine checks the clock only on a Dim command.',
    fields: { ...LIT, ...COMMAND_DIM, current_a: 0.4, power_w: 90, gps_timefix: 0 },
  },
  {
    // R04 needs the lamp command at 0 and the lamp lit above 20 W.
    id: 'day_burner',
    group: 'device',
    label: 'Light on during the day',
    panel: 'Device faults › Node fault',
    note: 'Lit above 20 W with the lamp command at Off. Raised only between 9 AM and 6 PM (8-9 AM counts towards it); at night the same reading raises nothing.',
    fields: { ...LIT, ...COMMAND_OFF },
  },
  {
    id: 'voltage_sensor',
    group: 'device',
    label: 'Voltage sensor failed',
    panel: 'Device faults › Node degraded (warning)',
    note: "Layer 3: 0 V and 0 W while the mains wave is still seen. Not raised when the node's own Voltage sensor bit says OK (1).",
    fields: { ...LIT, ...DARK, voltage_v: 0, vsensor: 0 },
  },
  {
    id: 'power_cut',
    group: 'site',
    label: 'Power cut',
    panel: 'Site issues › Individual supply loss',
    note: 'An E2 during lit hours (7 PM-7 AM). Outside them it is the scheduled switch-off: not counted, but the drawer card still says "Power cut". Several power cuts on one street make a Group power loss.',
    fields: {
      ...LIT,
      ack_code: 'E2',
      voltage_v: 0,
      current_a: 0.002,
      power_w: 0,
      power_factor: 0.766,
      dc_voltage_v: 4.604,
      ac_status: 0,
    },
  },
  {
    id: 'mains_lost',
    group: 'site',
    label: 'No power, no power-cut message',
    panel: 'Site issues › Individual supply loss',
    note: 'A regular report under 120 V with no mains wave. Counted during lit hours only, like a power cut.',
    fields: { ...LIT, ...DARK, voltage_v: 0, ac_status: 0, zcd: 0, vsensor: 0 },
  },
  {
    // latePowerOnService: the first E1 after 4 h of silence, over 15 min past
    // the lantern's own timetable switch-on, with mains on it.
    id: 'power_up',
    group: 'site',
    label: 'Power came back',
    panel: 'Site issues › Late power ON (if late)',
    note: "An E1 counts as Late power ON only as the lantern's first message after at least 4 hours of silence, more than 15 minutes after its timetable switch-on. The rule engine itself raises nothing on an E1.",
    fields: { ...LIT, ack_code: 'E1' },
  },
  {
    id: 'low_voltage',
    group: 'site',
    label: 'Voltage too low',
    panel: 'Site issues › Under-voltage (warning)',
    note: '120-205 V. A warning: the lantern keeps its ON / OFF state.',
    fields: { ...LIT, voltage_v: 198.4 },
  },
  {
    id: 'high_voltage',
    group: 'site',
    label: 'Voltage too high',
    panel: 'Site issues › Over-voltage',
    note: 'Above 260 V.',
    fields: { ...LIT, voltage_v: 268.2 },
  },
]);

// The preset the form's values still equal, or null once one was edited.
export function matchingPreset(fields = {}) {
  return (
    PRESETS.find((preset) =>
      Object.entries(preset.fields).every(
        ([key, value]) => String(fields[key] ?? '') === String(value ?? ''),
      ),
    ) || null
  );
}

/*
 * The right panel row a raised rule lands in (features/map/stateDimensions:
 * getDeviceFault / getSiteCondition). R12 is Group power loss instead when
 * the lantern belongs to a live blackout group; R13 is raised for a group,
 * never from one heartbeat.
 */
const PANEL_ROW_BY_RULE = Object.freeze({
  R08: 'Device faults › Lantern fault',
  R09: 'Device faults › Lantern fault',
  R14: 'Device faults › Lantern fault',
  R17: 'Device faults › Node fault (warning)',
  R04: 'Device faults › Node fault',
  R06: 'Device faults › Node fault',
  R07: 'Device faults › Node fault',
  R16: 'Device faults › Node fault',
  R19: 'Device faults › Node fault',
  R20: 'Device faults › Node fault',
  R05: 'Device faults › Node degraded (warning)',
  R12: 'Site issues › Individual supply loss',
  R13: 'Site issues › Group power loss / Blackout',
  R10: 'Site issues › Under-voltage (warning)',
  R11: 'Site issues › Over-voltage',
  R15: 'Site issues › Over-voltage',
});

// Which device fault or site issue row the verdict puts the lantern in, or
// why it is in none.
export function panelRowFor(result = {}) {
  const verdict = result.verdict || {};
  if (verdict.quality?.status !== 'VALID') return 'Unchanged (reading ignored)';
  const after = verdict.lifecycle_after || {};
  const ruleId =
    after.status === 'ACTIVE' && after.active_rule_id ? after.active_rule_id : verdict.rule_id;
  if (PANEL_ROW_BY_RULE[ruleId]) return PANEL_ROW_BY_RULE[ruleId];
  const ack = String(result.event?.ack_code || '').toUpperCase();
  if (ruleId === 'R01' && ack === 'E2') {
    return 'None: outside lit hours a power cut is the scheduled switch-off. The drawer card shows "Power cut".';
  }
  if (!ruleId && ack === 'E1')
    return "None from the rule engine. Late power ON is judged from the evening's first E1.";
  if (!ruleId) return 'None: no fault layer matched, so it shows as a normal OFF.';
  return 'None';
}

export const emptyFields = () => ({ ...LIT });

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const textOrNull = (value) =>
  value === null || value === undefined || value === '' ? null : String(value);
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
  const node = String(nodeId || '')
    .trim()
    .toUpperCase();
  const gateway = String(gatewayId || '').trim() || SIMULATION_GATEWAY_ID;
  const observedAt = new Date(readingMs).toISOString();
  const deviceTimestamp = clockLost ? '00-00:00:00' : formatDeviceTimestamp(readingMs);
  const telemetry = Object.fromEntries(
    TELEMETRY_FIELDS.map(({ key }) => [key, numberOrNull(fields[key])]),
  );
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

export const lifecycleName = (status) =>
  LIFECYCLE_NAMES[String(status || '').toUpperCase()] || status || '—';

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
  if (!after.candidate_rule_id || !Number.isFinite(needed) || needed <= 1 || !(seen > 0))
    return null;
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
    // A reading that did not clear the fault: under 20 W, or between the
    // layers. Say what does, or the result reads like a bug.
    const held = after.action === 'recovery_mismatch_held';
    const note =
      held && ['R08', 'R09', 'R17'].includes(after.active_rule_id)
        ? 'This problem clears only when the lamp draws more than 20 W, or a reading falls in the other lamp fault layer.'
        : held && after.active_rule_id === 'R05'
          ? 'This problem clears when the lantern reads a voltage again, or its Voltage sensor bit says OK (1).'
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
  if (
    Number(status.ctrl_mode) === 1 &&
    Number(status.lamp_ctrl) === 0 &&
    Number.isFinite(voltage) &&
    voltage >= 120
  ) {
    return 'Manual override OFF';
  }
  return timetableOn === true ? 'Off during lit hours' : 'Scheduled OFF';
}

// A past message back into form values, for "Use these values again".
export function fieldsFromEvent(event = {}) {
  const telemetry = event.telemetry && typeof event.telemetry === 'object' ? event.telemetry : {};
  const status = event.status && typeof event.status === 'object' ? event.status : {};
  const fields = emptyFields();
  TELEMETRY_FIELDS.forEach(({ key }) => {
    fields[key] = telemetry[key] ?? '';
  });
  STATUS_FIELDS.forEach(({ key }) => {
    fields[key] = status[key] ?? '';
  });
  fields.ack_code = String(event.ack_code || 'H1').toUpperCase();
  return {
    fields,
    gatewayId: event.gateway_id || SIMULATION_GATEWAY_ID,
    clockLost: String(event.device_timestamp || '').trim() === '00-00:00:00',
  };
}

export const ackLabel = (code) =>
  ACK_CODE_OPTIONS.find((option) => option.value === String(code || '').toUpperCase())?.label ||
  code ||
  '—';
