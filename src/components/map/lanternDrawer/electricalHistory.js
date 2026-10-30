/*
 * The electrical history chart's data: schedule bands, the time domain, tick precision and row normalising.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */
import {
  getMalaysiaDateParts,
  getNightKey,
  MINUTES_PER_DAY,
  NIGHT_WINDOW_MS,
  NIGHT_WINDOW_START_HOUR,
  parseHistoryTimestamp,
} from '../../../features/map/timetableNightClock';
import { getHistoryMetric, getRowTimestamp } from './drawerTelemetry';

// Minute-of-day (as the timetable profile states it) to its position inside the
// 18:00-to-18:00 window, so 07:00 lands on the far side of midnight.
const minuteOfDayToWindowMs = (windowStart, minutes) => {
  if (!Number.isFinite(windowStart) || !Number.isFinite(minutes)) return NaN;
  const offset =
    (((minutes - NIGHT_WINDOW_START_HOUR * 60) % MINUTES_PER_DAY) + MINUTES_PER_DAY) %
    MINUTES_PER_DAY;
  return windowStart + offset * 60 * 1000;
};

/*
 * The scheduled ON band, plus whichever OFF stretch is wide enough to carry a
 * label. A profile with no usable ON/OFF time simply gets no shading -- the
 * chart never invents a schedule it was not given.
 */
const buildScheduleBands = (windowStart, onMinutes, offMinutes) => {
  const windowEnd = windowStart + NIGHT_WINDOW_MS;
  const onAt = minuteOfDayToWindowMs(windowStart, onMinutes);
  const offAt = minuteOfDayToWindowMs(windowStart, offMinutes);
  if (!Number.isFinite(onAt)) return { on: null, off: null };

  const onEnd = Number.isFinite(offAt) && offAt > onAt ? offAt : windowEnd;
  const leading = { x1: windowStart, x2: onAt };
  const trailing = { x1: onEnd, x2: windowEnd };
  const widestOff = trailing.x2 - trailing.x1 >= leading.x2 - leading.x1 ? trailing : leading;

  return {
    on: { x1: onAt, x2: onEnd },
    // Below roughly an hour wide the label would overprint the band edge.
    off: widestOff.x2 - widestOff.x1 >= 60 * 60 * 1000 ? widestOff : null,
  };
};

const getChartDomain = (values, { includeZero = false, floor = null } = {}) => {
  const finiteValues = values.filter((value) => Number.isFinite(value));
  if (!finiteValues.length) return [0, 1];
  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const spread = Math.max(max - min, Math.abs(max) * 0.04, 1);
  const low = includeZero ? Math.min(0, min) : min - spread * 0.08;
  return [floor === null ? low : Math.max(floor, low), max + spread * 0.08];
};

// Enough decimals that neighbouring ticks never print the same label. A lantern
// switched off for the day reads a fraction of a volt and draws ~0 W, and
// whole-number ticks printed "0V 0V 1V 1V" down the axis.
const axisTickDecimals = ([low, high] = []) => {
  const span = Math.abs(Number(high) - Number(low));
  if (!Number.isFinite(span) || span >= 20) return 0;
  return span >= 2 ? 1 : 2;
};

const normalizeElectricalHistoryRows = (rows = []) =>
  rows
    .map((row, index) => {
      const timestamp = getRowTimestamp(row);
      const timestampMs = parseHistoryTimestamp(timestamp);
      const dateParts = getMalaysiaDateParts(timestampMs);
      if (!dateParts) return null;

      return {
        key: `${timestampMs}-${index}`,
        timestampMs,
        timestamp: dateParts.timeLabel,
        // nightKey groups the reading into an 18:00-to-18:00 window; dateKey /
        // dateLabel stay the reading's real calendar date for the tooltip.
        nightKey: getNightKey(dateParts),
        dateKey: dateParts.dateKey,
        dateLabel: dateParts.dateLabel,
        voltage: getHistoryMetric(row, [
          'vrms',
          'voltage_v',
          'voltage',
          'voltage_rms',
          'v_rms',
          'line_voltage',
          'mains_voltage',
          'raw_vrms',
          'raw_voltage',
          'voltage_value',
        ]),
        current: getHistoryMetric(row, [
          'irms',
          'current_a',
          'current',
          'current_amp',
          'current_amps',
          'current_rms',
          'i_rms',
          'load_current',
          'raw_irms',
          'raw_current',
          'current_value',
          'amperage',
        ]),
        power: getHistoryMetric(row, [
          'power_w',
          'pwr',
          'active_power_w',
          'powerW',
          'power',
          'active_power',
          'raw_pwr',
          'raw_power',
          'power_value',
        ]),
        powerFactor: getHistoryMetric(row, [
          'pf',
          'power_factor',
          'powerFactor',
          'power_factor_value',
          'powerfactor',
          'pf_value',
          'raw_pf',
          'raw_power_factor',
          'pf_raw',
          'power_factor_raw',
          'power_factor_ratio',
          'cos_phi',
          'cosphi',
        ]),
        // SELMOS's bulk feed carries no power factor, so most readings have one
        // computed from P/(V*I) rather than reported by the controller. Keep the
        // distinction so the tooltip can say which it is showing.
        powerFactorSource: row.pf_source || row.power_factor_source || null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampMs - b.timestampMs);

export { axisTickDecimals, buildScheduleBands, getChartDomain, normalizeElectricalHistoryRows };
