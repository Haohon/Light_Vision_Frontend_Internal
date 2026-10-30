/*
 * Switch-on timing on the Statistics page: time labels, the timing of a night's switch-on and its timeline.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */
import { asArray } from '../../api/client';
import { firstPresent } from './statisticsNormalize';

const normalizeTimeLabel = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  const raw = String(value).trim();
  const date = new Date(raw);
  if (raw.includes('T') && !Number.isNaN(date.getTime())) {
    return normalizeTimeLabel(date);
  }

  const match = raw.match(/(\d{1,2})[:.](\d{1,2})/);
  if (!match) return raw;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return raw;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

const addMinutesToTimeLabel = (timeLabel, minutesToAdd) => {
  const match = String(timeLabel || '').match(/^(\d{1,2}):(\d{2})$/);
  const minutes = Number(minutesToAdd);
  if (!match || !Number.isFinite(minutes)) return null;
  const total = (((Number(match[1]) * 60 + Number(match[2]) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const getSwitchOnTiming = (turnOnAnalysis = {}) => {
  const window =
    turnOnAnalysis.window || turnOnAnalysis.timing_window || turnOnAnalysis.switch_on_window || {};
  const expectedOn = normalizeTimeLabel(
    firstPresent(
      turnOnAnalysis.expected_on_time,
      turnOnAnalysis.expected_on,
      turnOnAnalysis.scheduled_on_time,
      turnOnAnalysis.profile_on_time,
      window.expected_on_time,
      window.expected_on,
      window.scheduled_on_time,
    ),
  );
  const graceMinutes = Number(
    firstPresent(
      turnOnAnalysis.on_time_grace_minutes,
      turnOnAnalysis.grace_minutes,
      turnOnAnalysis.late_threshold_minutes,
      window.on_time_grace_minutes,
      window.grace_minutes,
    ),
  );
  const normalEnd =
    normalizeTimeLabel(
      firstPresent(
        turnOnAnalysis.on_time_until,
        turnOnAnalysis.normal_window_end,
        window.on_time_until,
        window.normal_end,
      ),
    ) ||
    (expectedOn && Number.isFinite(graceMinutes)
      ? addMinutesToTimeLabel(expectedOn, graceMinutes)
      : null);
  const lateEnd = normalizeTimeLabel(
    firstPresent(
      turnOnAnalysis.late_on_until,
      turnOnAnalysis.cutoff_time,
      turnOnAnalysis.never_on_after,
      window.late_on_until,
      window.cutoff_time,
      window.never_on_after,
    ),
  );

  return {
    expectedOn,
    normalEnd,
    lateEnd,
    onTimeLabel:
      expectedOn && normalEnd ? `ON ${expectedOn}-${normalEnd}` : 'ON in expected window',
    lateOnLabel:
      normalEnd && lateEnd ? `Late ON ${normalEnd}-${lateEnd}` : 'Late ON after expected window',
    neverOnLabel: lateEnd ? `Never ON by ${lateEnd}` : 'Never ON by cutoff',
    onByCutoffLabel: lateEnd ? `ON by ${lateEnd}` : 'ON by cutoff',
    lateDetail:
      normalEnd && lateEnd
        ? `first ON between ${normalEnd}-${lateEnd}`
        : 'first ON after expected-on grace window',
    explanation: expectedOn
      ? `First heartbeat above 10 W is compared with each lantern timetable. ON is on time from expected ON ${expectedOn}${normalEnd ? ` until ${normalEnd}` : ''}; Late On is after that grace window${lateEnd ? ` until ${lateEnd}` : ''}.`
      : 'First heartbeat above 10 W is compared with each lantern timetable. ON, Late On, and Never On should be classified against the lantern expected-on time instead of a fixed network-wide hour.',
  };
};

const getSwitchOnTimeline = (turnOnAnalysis = {}) => {
  const candidates = [
    turnOnAnalysis.timeline,
    turnOnAnalysis.hourly_distribution,
    turnOnAnalysis.first_on_distribution,
    turnOnAnalysis.distribution,
    turnOnAnalysis.buckets,
  ];
  return asArray(candidates.find((candidate) => asArray(candidate).length));
};

const getRowExpectedOnLabel = (row = {}) =>
  normalizeTimeLabel(
    firstPresent(
      row.expected_on_time,
      row.expected_on_at,
      row.scheduled_on_time,
      row.scheduled_on_at,
      row.profile_on_time,
      row.timetable_on_time,
    ),
  ) || '--';

export { getRowExpectedOnLabel, getSwitchOnTimeline, getSwitchOnTiming };
