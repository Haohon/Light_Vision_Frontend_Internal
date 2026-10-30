const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const finiteOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const telemetrySources = (record = {}) =>
  [
    record,
    record.raw,
    record.raw_telemetry,
    record.selmos_latest_status,
    record.latest_status,
    record.latest_heartbeat,
    record.telemetry,
  ].filter(isObject);

const readFinite = (sources, keys) => {
  for (const source of sources) {
    for (const key of keys) {
      const value = finiteOrNull(source[key]);
      if (value !== null) return value;
    }
  }
  return null;
};

const readText = (sources, keys) => {
  for (const source of sources) {
    for (const key of keys) {
      const value = source[key];
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        return String(value).trim();
      }
    }
  }
  return '';
};

export function getElectricalTelemetry(record = {}) {
  const sources = telemetrySources(record);
  return {
    voltage: readFinite(sources, ['vrms', 'voltage', 'line_voltage', 'mains_voltage', 'raw_vrms']),
    current: readFinite(sources, ['irms', 'current', 'current_a', 'load_current', 'raw_irms']),
    power: readFinite(sources, [
      'pwr',
      'power',
      'powerW',
      'power_w',
      'active_power',
      'power_consumption',
      'raw_pwr',
    ]),
    powerFactor: readFinite(sources, ['pf', 'power_factor', 'powerFactor', 'raw_pf']),
    powerFactorSource: readText(sources, ['power_factor_source']),
  };
}

export function formatElectricalValue(value, decimals, unit = '') {
  const parsed = finiteOrNull(value);
  if (parsed === null) return '--';
  const formatted = parsed.toFixed(decimals).replace(/\.?0+$/, '');
  return unit ? `${formatted} ${unit}` : formatted;
}
