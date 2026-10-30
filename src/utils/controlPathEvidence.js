import { isDarkByPower, LAMP_LIT_ABOVE_W } from './engineLampBand.js';

const SOURCES = (record = {}) =>
  [
    record,
    record.classification_evidence,
    record.raw,
    record.raw_telemetry,
    record.selmos_latest_status,
    record.latest_status,
    record.latest_heartbeat,
    record.latest_telemetry,
    record.heartbeat,
    record.telemetry,
  ].filter((value) => value && typeof value === 'object');

const read = (sources, keys) => {
  for (const source of sources) {
    for (const key of keys) {
      const raw = source[key];
      if (raw === null || raw === undefined || raw === '') continue;
      const value = Number(raw);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
};

/**
 * Apply the matrix's first layer (command versus control outputs), then use
 * electrical feedback to confirm that the lamp did or did not respond.
 * Missing registers fail closed: they are not proof of a controller fault.
 */
export const getControlPathFaultRule = (record = {}) => {
  const sources = SOURCES(record);
  const reportedCommand = sources
    .map((source) =>
      String(source.effective_command || '')
        .trim()
        .toUpperCase(),
    )
    .find(Boolean);
  const lampCommand = read(sources, ['lamp_ctrl']);
  // lamp_ctrl is the node's applied command in the workbook contract. Use a
  // schedule/backend projection only when the heartbeat did not report it.
  const commandedState =
    lampCommand === 1
      ? 'ON'
      : lampCommand === 0
        ? 'OFF'
        : lampCommand !== null
          ? ''
          : reportedCommand;
  if (!commandedState) return null;

  const on = read(sources, ['on_ctrl', 'on_control']);
  const off = read(sources, ['off_ctrl', 'off_control']);
  const dim = read(sources, ['dim_ctrl', 'dim_control']);
  const power = read(sources, ['pwr', 'power_w', 'power', 'active_power']);
  const current = read(sources, ['irms', 'current_a', 'current']);
  const mains = read(sources, ['ac_status']);
  const voltageSensor = read(sources, ['vsensor']);
  const zeroCross = read(sources, ['zcd']);

  // Require a complete control-path sample and valid load/supply evidence.
  // The all-zero tuple remains usable here: Pwr confirms whether that reported
  // output failure actually stopped or kept the lamp energized.
  if (
    [on, off, dim].some((value) => value !== 0 && value !== 1) ||
    power === null ||
    current === null ||
    mains !== 1 ||
    voltageSensor !== 1 ||
    zeroCross !== 1
  )
    return null;

  // Match the backend's fault limits: below 15 W confirms a failed ON, while
  // above 20 W confirms a failed OFF. The 15-20 W band is inconclusive.
  if (commandedState === 'ON' && on === 0 && isDarkByPower(power)) return 'R17';

  if (commandedState === 'OFF' && off === 0 && power > LAMP_LIT_ABOVE_W) return 'R18';

  return null;
};
