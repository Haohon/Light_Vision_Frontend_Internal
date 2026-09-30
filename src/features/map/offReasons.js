/*
 * Why an OFF lantern is off: the breakdown under the Status & Issues panel's
 * OFF row.
 *
 * The API names a reason on each OFF point (`off_reason`, see
 * overviewOffReason in s5-api's analyticsController) and counts them per
 * parliament and city-wide (`off_reason_counts`). It can name three:
 *
 *   out_of_service   an operator marked it out of service from a field
 *                    report. It outranks the other two and shows in the
 *                    Project / construction row
 *   scheduled        the timetable has the lantern switched off right now
 *   manual_override  the controller acknowledged a manual override (E4) and
 *                    the lamp was commanded OFF
 *
 * An OFF lantern with neither is off while its timetable says ON, and the data
 * does not say why: it has not reported since, or a fault is not confirmed
 * yet. That remainder is derived here rather than sent, so the rows always add
 * up to the OFF figure whichever source supplied it.
 *
 * 09:00-17:59 is the one place the browser adds to the API's answer. The map
 * projects every lit lantern to OFF in those hours (see the `stats` memo in
 * MapView) and the timetable has every lantern off then, so each of them is
 * scheduled unless an operator switched it off.
 */
import { isWithinDayBurnerWindow } from '../../utils/lanternStatus.js';

export const OFF_REASON_SCHEDULED = 'scheduled';
export const OFF_REASON_MANUAL_OVERRIDE = 'manual_override';
export const OFF_REASON_OUT_OF_SERVICE = 'out_of_service';
export const OFF_REASON_LIT_HOURS = 'lit_hours';

export const OFF_REASON_LABELS = Object.freeze({
  [OFF_REASON_SCHEDULED]: 'Scheduled OFF',
  [OFF_REASON_MANUAL_OVERRIDE]: 'Manual override OFF',
  // The operators' own name for the row; a field report is how a lantern
  // gets into it today.
  [OFF_REASON_OUT_OF_SERVICE]: 'Project / construction',
  [OFF_REASON_LIT_HOURS]: 'Off during lit hours',
});

// For one lantern already presented as OFF. The group counts and the map
// filter both ask this, so a row's number and the lanterns it leaves on the
// map are the same set.
export const getLanternOffReason = (device = {}, at = Date.now()) => {
  // The point's own field_report_id as well as the API's reason: the reason
  // is null on an issue-only payload's points, and the report is what counts.
  if (device?.field_report_id || device?.off_reason === OFF_REASON_OUT_OF_SERVICE) {
    return OFF_REASON_OUT_OF_SERVICE;
  }
  if (device?.off_reason === OFF_REASON_MANUAL_OVERRIDE) return OFF_REASON_MANUAL_OVERRIDE;
  if (device?.off_reason === OFF_REASON_SCHEDULED || isWithinDayBurnerWindow(at)) {
    return OFF_REASON_SCHEDULED;
  }
  return OFF_REASON_LIT_HOURS;
};

// `off_reason_counts` as the panel's stats fields. Null when the source sent
// none (an API older than the breakdown, or a payload cached from one), so the
// rows can show a dash instead of claiming zero.
export const readOffReasonCounts = (counts) => (
  counts && typeof counts === 'object'
    ? {
      offScheduled: Number(counts.scheduled || 0),
      offManualOverride: Number(counts.manual_override || 0),
      offOutOfService: Number(counts.out_of_service || 0),
    }
    : null
);

// Splits `off` into the four rows. Clamped so counts that disagree by a
// lantern or two -- the reasons and the OFF figure come from one snapshot, but
// not always from one pass over it -- can never show a negative. Out of
// service comes off first, as it outranks the others per lantern.
export const splitOperationalOff = (
  { off = 0, offScheduled = 0, offManualOverride = 0, offOutOfService = 0 } = {},
  at = Date.now(),
) => {
  const total = Math.max(0, Number(off) || 0);
  const outOfService = Math.min(total, Math.max(0, Number(offOutOfService) || 0));
  const manualOverride = Math.min(total - outOfService, Math.max(0, Number(offManualOverride) || 0));
  const remaining = total - outOfService - manualOverride;
  const scheduled = isWithinDayBurnerWindow(at)
    ? remaining
    : Math.min(remaining, Math.max(0, Number(offScheduled) || 0));
  return {
    [OFF_REASON_SCHEDULED]: scheduled,
    [OFF_REASON_MANUAL_OVERRIDE]: manualOverride,
    [OFF_REASON_OUT_OF_SERVICE]: outOfService,
    [OFF_REASON_LIT_HOURS]: remaining - scheduled,
  };
};
