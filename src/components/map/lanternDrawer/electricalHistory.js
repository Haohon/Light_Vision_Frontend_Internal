/*
 * The electrical history chart's data: schedule bands, the fixed voltage and power scales and row normalising.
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
import { ackCodeLabel } from '../../../features/map/lanternTelemetryTable';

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

/*
 * Fixed voltage and power scales, the same for every lantern and night. Each
 * axis used to stretch to that night's own readings, so a lamp drawing 0-13 W
 * filled the power axis exactly as a healthy one at 176 W did, and a lamp that
 * never lit looked like it burned all night (testers, 3 Nov 2026). The tops
 * hold the fleet: lit lanterns draw a median 171 W, 99% under 206 W; supply is
 * a median 241 V, 99% under 256 V. Both are five steps, so their ticks share
 * the grid lines.
 */
const VOLTAGE_SCALE = Object.freeze({ top: 300, step: 60 });
const POWER_SCALE = Object.freeze({ top: 250, step: 50 });
// A reading above the top grows the axis instead of leaving the chart; the step
// doubles until the axis needs no more than this many of them.
const MAX_SCALE_STEPS = 8;

const getFixedScale = (values, { top, step }) => {
  const highest = Math.max(top, ...values.filter((value) => Number.isFinite(value)));
  let tickStep = step;
  while (Math.ceil(highest / tickStep) > MAX_SCALE_STEPS) tickStep *= 2;
  const high = Math.ceil(highest / tickStep) * tickStep;
  return {
    domain: [0, high],
    ticks: Array.from({ length: high / tickStep + 1 }, (_, index) => index * tickStep),
  };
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
        // The reading's ack code (E1 power up ... H2 heartbeat): the tooltip
        // marks the node's events with a red dot by the time.
        ackCode: ackCodeLabel(row.ack_code ?? row.ack_code_label ?? row.ack),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampMs - b.timestampMs);

export {
  buildScheduleBands,
  getFixedScale,
  normalizeElectricalHistoryRows,
  POWER_SCALE,
  VOLTAGE_SCALE,
};
