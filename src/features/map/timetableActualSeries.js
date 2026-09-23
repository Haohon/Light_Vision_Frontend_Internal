/*
 * Which "actual" series the Active Timetable plots.
 *
 * The drawer can offer two tracks for the same night and they measure
 * different things:
 *
 *  - reported: the dim level a stored row states, bucketed to one point per
 *    hour, PLUS one synthetic point for the live reading (see
 *    getRawActualHistoryPoints in LanternDetailsDrawer).
 *  - derived: LIT/UNLIT per hour, inferred from the power in each heartbeat
 *    row, because no per-lantern history endpoint carries a dim level.
 *
 * Lives here, apart from the chart, because getting it wrong is invisible in
 * the UI -- both answers draw a plausible amber line -- and because the wrong
 * answer has already shipped once: see the note in TimetableChart.
 */

import { SELMOS_LAMP_ON_POWER_WATTS } from '../../utils/streetlightRulePresentation.js';

/*
 * Is this heartbeat's measured power real lamp output?
 *
 * The same boundary the API's SELMOS normalizer resolves lamp_state against
 * (powerEvidence in services/selmosService.js): at or above the lamp-load
 * threshold is ON, below it is standby/off. It is deliberately NOT a
 * "any watts at all" test -- a controller/driver idles at a watt or two with
 * the lamp dark, and the drawer used to call anything over 0.5W lit, which
 * drew an 18:58 heartbeat of 1.1W as a fully LIT hour while the backend
 * status, the map and the drawer's own ON/OFF badge all read OFF.
 *
 * Dimmed output stays well above the threshold, so nothing genuinely lit is
 * masked; keep this in step with the API rather than tuning it here.
 */
export const isLitByMeasuredPower = (power) => (
  Number.isFinite(power) && power >= SELMOS_LAMP_ON_POWER_WATTS
);

// Hours the series actually has stored readings for. The synthetic live point
// is a reading, but it is not history, so it buys no coverage.
export const countReportedHistoryHours = (reportedPoints = []) => (
  (Array.isArray(reportedPoints) ? reportedPoints : [])
    .filter((point) => point && !point.synthetic)
    .length
);

/*
 * The derived track stands in whenever it covers more of the night than the
 * reported one does. A real dim level beats one inferred from watts, so the
 * reported series wins every tie and anything better -- what it may not do is
 * replace a night of readings with the current one.
 */
export const shouldUseDerivedDutySeries = (reportedPoints = [], derivedPoints = []) => {
  const derived = Array.isArray(derivedPoints) ? derivedPoints : [];
  if (derived.length <= 1) return false;
  return derived.length > countReportedHistoryHours(reportedPoints);
};

/*
 * Which 18:00-to-18:00 night the Active Timetable plots.
 *
 * Night keys are `YYYY-MM-DD` (the date the window OPENS on), so they sort
 * lexicographically into chronological order.
 *
 * The newest night that has stored readings wins. The live reading only names
 * the night when nothing is stored at all: it is a single point, and the case
 * this guards against is a lantern whose live snapshot arrives on a newer
 * stream than its heartbeat rows -- picking its night there would throw away
 * the whole night of readings the chart exists to show.
 *
 * Whichever night is chosen, the caller must filter BOTH series to it before
 * bucketing them into hours. A two-day history window holds two nights, one
 * clock cannot hold both, and minutes-of-day alone cannot tell them apart.
 */
export const resolveTimetableNightKey = ({ rowNightKeys = [], liveNightKey = null } = {}) => {
  const nights = [...new Set((Array.isArray(rowNightKeys) ? rowNightKeys : []).filter(Boolean))]
    .sort();
  return nights.length ? nights[nights.length - 1] : (liveNightKey || null);
};

/*
 * Putting the power track on the chart's dim-level axis.
 *
 * The y axis is light output in percent, and the expected line is plotted on
 * it as the profile's dim level. Watts cannot share that axis until they are
 * expressed as a share of what this lantern draws at FULL output -- and no
 * usable rating exists for that (inventory holds a handful of lanterns and
 * none has rated_power_w filled in). So the lantern supplies its own
 * reference: its typical draw during the hours its profile expects 100%.
 *
 * This replaced a 0/100 LIT/UNLIT line on the same axis, which read as a dim
 * level while being nothing of the kind: a lantern burning at full power
 * through a 30%/20%/10% dimming schedule drew a flat 100% line that looked
 * like it matched the schedule's first hours and hid that it never dimmed.
 *
 * LED driver draw does not scale exactly with dim level, so the result is an
 * approximation and is labelled as one; below the standby line it is always 0.
 */

// The profile's dim level at a chart minute. The expected series is a step
// function: each point holds until the next one.
export const expectedValueAt = (expectedPoints = [], minutes) => {
  const points = Array.isArray(expectedPoints) ? expectedPoints : [];
  if (!points.length || !Number.isFinite(minutes)) return null;
  let value = points[0].value;
  points.forEach((point) => {
    if (point.minutes <= minutes) value = point.value;
  });
  return Number.isFinite(value) ? value : null;
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/*
 * This lantern's full-output draw on the chart night: the median of its lit
 * readings taken while the profile expected 100%. The median, so a reading
 * caught mid-ramp at a stage boundary cannot drag the reference.
 *
 * Returns null when the night has no such reading -- a profile that never
 * reaches 100%, or a lantern that was dark or silent through those hours.
 * There is then nothing honest to scale by, and the caller must not invent a
 * reference (a night's peak would call a 70%-capped profile "100%").
 */
export const resolveFullLoadWatts = (dutyPoints = [], expectedPoints = []) => {
  const samples = (Array.isArray(dutyPoints) ? dutyPoints : [])
    .filter((point) => point && isLitByMeasuredPower(point.watts))
    .filter((point) => expectedValueAt(expectedPoints, point.minutes) === 100)
    .map((point) => point.watts);
  return samples.length ? median(samples) : null;
};

// Measured power as percent of full output, on the same axis as the profile.
// Standby draw is 0% whatever the reference; with no reference a lit reading
// has no percentage at all, which the caller has to handle.
export const toOutputPercent = (watts, fullLoadWatts) => {
  if (!isLitByMeasuredPower(watts)) return 0;
  if (!Number.isFinite(fullLoadWatts) || fullLoadWatts <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((watts / fullLoadWatts) * 100)));
};
