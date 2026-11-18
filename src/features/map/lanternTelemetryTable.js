/*
 * The lantern drawer's Telemetry tab: every field of the latest heartbeat, laid
 * out as Parameter / Value / Unit / Status.
 *
 * Known registers get a plain name and a unit. A Status is shown ONLY where the
 * register has a documented code table (lamp_ctrl, ac_status, vsensor, the ACK
 * code). Nothing is inferred from a reading. Voltage in particular gets no
 * status: a lantern switched off for the day reports a fraction of a volt, and
 * calling that "low" would be wrong on every OFF lantern.
 *
 * Every field the feed sent is kept. Fields this table has no name for are
 * listed under their raw name in `others`, so nothing is hidden.
 */

// Mirrors COMPACT_ACK in the API's streetlightRuleEngineV2.js. The compact feed
// sends the same codes as two hex digits.
const ACK_MEANINGS = Object.freeze({
  H1: 'Server polling',
  H2: 'Node push heartbeat',
  E1: 'Power up',
  E2: 'Power cut',
  E3: 'Fault',
  E4: 'Manual override',
  H3: 'Profile override',
  H4: 'Timetable override',
});
const COMPACT_ACK_LABELS = Object.freeze({
  20: 'H1',
  21: 'H2',
  30: 'E1',
  31: 'E2',
  32: 'E3',
  33: 'E4',
  40: 'H3',
  41: 'H4',
});
const ACK_TONES = Object.freeze({ E2: 'bad', E3: 'bad', E4: 'warn' });

// A reading's ack code as its label (H1 ... H4, E1 ... E4), from either form
// the feed sends; null for anything else.
export const ackCodeLabel = (raw) => {
  const token = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!token) return null;
  return ACK_MEANINGS[token] ? token : COMPACT_ACK_LABELS[token.replace(/^0X/, '')] || null;
};
// E1 power up, E2 power cut, E3 fault, E4 manual override: a node event
// rather than a routine H1 / H2 heartbeat.
export const isEventAck = (label) => /^E[1-4]$/.test(String(label || ''));
export const ackMeaning = (label) => ACK_MEANINGS[label] || null;

// Tri-state per the workbook's lamp_ctrl column, not a flag: 2 is DIM.
const LAMP_COMMANDS = Object.freeze({ 0: 'OFF', 1: 'ON', 2: 'DIM' });

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const STATUS_RESOLVERS = Object.freeze({
  lampCtrl: (raw) => {
    const command = LAMP_COMMANDS[toNumber(raw)];
    return command ? { text: `Commanded ${command}`, tone: null } : null;
  },
  acStatus: (raw) => {
    const value = toNumber(raw);
    if (value === 1) return { text: 'Mains present', tone: 'ok' };
    if (value === 0) return { text: 'No mains', tone: 'bad' };
    return null;
  },
  // The bit alone is not the fault (user, 29 Oct): the rule engine's layer 3
  // is -- 0 V and 0 W with the zero-cross seeing mains, in lit hours, and the
  // bit not reading 1. Nodes report 0 while the supply is switched off at
  // dawn, so a 0 is "Failed" only when the engine raised it (R05).
  vsensor: (raw, { voltageSensorFailed = false } = {}) => {
    const value = toNumber(raw);
    if (value === null) return null;
    if (value > 0) return { text: 'OK', tone: 'ok' };
    return voltageSensorFailed
      ? { text: 'Failed (Node degraded)', tone: 'bad' }
      : { text: 'Reports 0, not a fault', tone: null };
  },
  // Measured, not documented: over 7 days ctrl_mode 1 appeared only on the
  // nodes that acknowledged a manual override (E4), from the override until
  // the hand-back; H3/H4 overrides leave it 0. 2 and 3 are shown as sent.
  ctrlMode: (raw) => {
    const value = toNumber(raw);
    if (value === 1) return { text: 'Manual control', tone: 'warn' };
    if (value === 0) return { text: 'Automatic', tone: null };
    return null;
  },
  ack: (raw) => {
    const token = String(raw ?? '')
      .trim()
      .toUpperCase();
    if (!token) return null;
    if (token === 'FAKE') return { text: 'Provider placeholder', tone: 'warn' };
    const label = ackCodeLabel(token);
    if (!label) return null;
    return { text: ACK_MEANINGS[label], tone: ACK_TONES[label] || null };
  },
});

/*
 * Order is display order: electrical first, then what the lamp was told to do,
 * then the controller's own status, then the message header.
 *
 * Several spellings can name one reading (the SELMOS row says `pwr`, the
 * heartbeat history says `power_w`). The first spelling present wins the named
 * row; any other spelling of it stays in `others` under its raw name.
 */
const FIELD_SPECS = Object.freeze([
  { keys: ['vrms', 'voltage'], label: 'Voltage', unit: 'V', decimals: 2 },
  { keys: ['irms', 'current'], label: 'Current', unit: 'A', decimals: 3 },
  { keys: ['pwr', 'power_w', 'power'], label: 'Power', unit: 'W', decimals: 2 },
  { keys: ['pf', 'power_factor'], label: 'Power factor', decimals: 3 },
  { keys: ['lamp_ctrl'], label: 'Lamp command', status: 'lampCtrl' },
  { keys: ['brightness_percent'], label: 'Brightness', unit: '%', decimals: 0 },
  // Single bits off the controller's status byte, not levels -- no unit.
  { keys: ['dim_ctrl'], label: 'Dim control' },
  { keys: ['on_ctrl'], label: 'On control' },
  { keys: ['off_ctrl'], label: 'Off control' },
  { keys: ['ac_status'], label: 'Mains supply', status: 'acStatus' },
  { keys: ['vsensor'], label: 'Voltage sensor', status: 'vsensor' },
  { keys: ['zcd'], label: 'Zero-cross detect (ZCD)' },
  // The controller's own ~5 V logic rail, NOT the mains.
  { keys: ['dc_v'], label: 'Controller DC rail', unit: 'V', decimals: 3 },
  { keys: ['dc_status'], label: 'DC status' },
  { keys: ['auto_profile'], label: 'Timetable profile' },
  { keys: ['ctrl_mode'], label: 'Control mode', status: 'ctrlMode' },
  { keys: ['ack_code'], label: 'Message type', status: 'ack' },
  { keys: ['msg_id', 'message_id'], label: 'Message ID' },
  { keys: ['queue_msg'], label: 'Queued messages' },
  // Raw codes off the GPS status byte -- hdop is not a dilution-of-precision.
  { keys: ['gps_timefix'], label: 'GPS time fix' },
  { keys: ['hdop'], label: 'GPS HDOP code' },
  { keys: ['siv'], label: 'GPS SIV' },
  { keys: ['node_id'], label: 'Node ID' },
  {
    keys: ['time_stamp', 'ts_ms', 'timestamp', 'source_timestamp', 'reported_time'],
    label: 'Reading time',
    kind: 'timestamp',
  },
]);

// flattenRawTelemetry has already turned every value into a string.
export const isEmptyTelemetryValue = (value) =>
  value === null ||
  value === undefined ||
  value === '' ||
  value === 'null' ||
  value === 'undefined';

const formatNumber = (raw, decimals) => {
  if (!Number.isInteger(decimals)) return String(raw);
  const number = toNumber(raw);
  return number === null ? String(raw) : number.toFixed(decimals);
};

const isDerivedSource = (source) => {
  const text = String(source || '').toLowerCase();
  return text === 'derived' || text.startsWith('derived_');
};

/**
 * @param {Array<[string, string]>} entries flattened telemetry fields
 * @param {object} options
 * @param {string|null} options.powerFactorSource `reported` / `derived` / `derived_*`
 * @param {(value: string) => string|null} options.formatTimestamp display for a time field
 * @param {boolean} options.voltageSensorFailed the engine holds R05 (layer 3) for this lantern
 * @returns {{ readings: object[], others: object[] }}
 */
export const buildTelemetryTableRows = (
  entries = [],
  { powerFactorSource = null, formatTimestamp = null, voltageSensorFailed = false } = {},
) => {
  const list = Array.isArray(entries) ? entries.filter((entry) => Array.isArray(entry)) : [];
  const firstIndexByKey = new Map();
  list.forEach(([field], index) => {
    const key = String(field ?? '').toLowerCase();
    if (key && !firstIndexByKey.has(key)) firstIndexByKey.set(key, index);
  });

  const claimed = new Set();
  const readings = [];
  FIELD_SPECS.forEach((spec) => {
    const index =
      spec.keys
        .map((key) => firstIndexByKey.get(key))
        .find(
          (candidate) => candidate !== undefined && !isEmptyTelemetryValue(list[candidate][1]),
        ) ??
      spec.keys.map((key) => firstIndexByKey.get(key)).find((candidate) => candidate !== undefined);
    if (index === undefined) return;
    claimed.add(index);

    const [field, raw] = list[index];
    const empty = isEmptyTelemetryValue(raw);
    let value = empty ? '' : String(raw);
    if (!empty && spec.kind === 'timestamp' && typeof formatTimestamp === 'function') {
      // A formatter that cannot read the value returns nothing; keep it as sent.
      value = formatTimestamp(value) || value;
    } else if (!empty) {
      value = formatNumber(raw, spec.decimals);
    }

    let status =
      !empty && spec.status ? STATUS_RESOLVERS[spec.status](raw, { voltageSensorFailed }) : null;
    if (!status && !empty && spec.keys[0] === 'pf' && isDerivedSource(powerFactorSource)) {
      status = { text: 'Calculated from P ÷ (V × I)', tone: null };
    }

    readings.push({
      key: `reading-${field}`,
      field,
      label: spec.label,
      value,
      unit: spec.unit || '',
      status: status?.text || '',
      tone: status?.tone || null,
      empty,
    });
  });

  const others = list
    .map(([field, raw], index) => ({ field, raw, index }))
    .filter(({ index }) => !claimed.has(index))
    .map(({ field, raw, index }) => ({
      key: `other-${field}-${index}`,
      field,
      label: field,
      value: isEmptyTelemetryValue(raw) ? '' : String(raw),
      unit: '',
      status: '',
      tone: null,
      empty: isEmptyTelemetryValue(raw),
    }));

  return { readings, others };
};
