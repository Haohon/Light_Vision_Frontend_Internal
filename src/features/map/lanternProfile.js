/*
 * A lantern's control profile and timetable stages, as the drawer shows them.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { firstPresent } from './recordFields.js';

export const normalizeProfileIndex = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 5 ? number : null;
};

const parseControlProfileAutoProfile = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  const parsed = /^0x/i.test(text)
    ? Number.parseInt(text, 16)
    : /^[0-9a-fA-F]{2}$/.test(text)
      ? Number.parseInt(text, 16)
      : Number(text);
  if (!Number.isFinite(parsed)) return null;
  return normalizeProfileIndex((parsed >> 4) & 0x0f);
};

export const getHeartbeatActiveProfile = (heartbeat = {}) => {
  const autoProfile = normalizeProfileIndex(heartbeat.auto_profile);
  if (autoProfile !== null) return { activeProfile: autoProfile, field: 'auto_profile' };

  const activeProfile = normalizeProfileIndex(
    heartbeat.heartbeat_active_profile ?? heartbeat.active_profile,
  );
  if (activeProfile !== null) return { activeProfile, field: 'active_profile' };

  const controlProfile = parseControlProfileAutoProfile(
    heartbeat.control_profile ?? heartbeat.ctrl_profile,
  );
  if (controlProfile !== null) return { activeProfile: controlProfile, field: 'control_profile' };

  return { activeProfile: null, field: null };
};

export const TIMETABLE_KEYS = [
  { key: 't_on', label: 'ON', aliases: ['on', 'tOn', 'turn_on', 'start'] },
  { key: 't1', label: 'T1', aliases: ['T1'] },
  { key: 't2', label: 'T2', aliases: ['T2'] },
  { key: 't3', label: 'T3', aliases: ['T3'] },
  { key: 't4', label: 'T4', aliases: ['T4'] },
  { key: 't5', label: 'T5', aliases: ['T5'] },
  { key: 't_off', label: 'OFF', aliases: ['off', 'tOff', 'turn_off', 'end'] },
];

export const formatProfileStageTime = (stage = {}) => {
  const formattedTime = firstPresent(stage.time, stage.at, stage.label_time);
  if (formattedTime) return String(formattedTime);
  const hour = Number(stage.h ?? stage.hour ?? stage.hours);
  const minute = Number(stage.m ?? stage.minute ?? stage.minutes ?? 0);
  if (!Number.isFinite(hour)) return '--';
  return `${String(hour).padStart(2, '0')}:${String(Number.isFinite(minute) ? minute : 0).padStart(2, '0')}`;
};

export const formatProfileStageBrightness = (stage = {}, profile = {}, key = '', label = '') => {
  const profileData = profile && !Array.isArray(profile) ? profile : {};
  const lowerLabel = label.toLowerCase();
  const dim = firstPresent(
    stage.d,
    profileData[`${key}_dim`],
    profileData[`${key}_dimming`],
    profileData[`${key}_dim_level`],
    profileData[`${key}_dim_percent`],
    profileData[`${key}_dim_percentage`],
    profileData[`${key}_brightness`],
    profileData[`${key}_brightness_percent`],
    profileData[`${key}_brightness_pct`],
    profileData[`${key}_pwm`],
    profileData[`${lowerLabel}_dim`],
    profileData[`${lowerLabel}_dimming`],
    profileData[`${lowerLabel}_brightness`],
    profileData[`${lowerLabel}_pwm`],
    stage.dim,
    stage.dimming,
    stage.dimming_percent,
    stage.dimming_percentage,
    stage.dim_level,
    stage.dim_percent,
    stage.dim_percentage,
    stage.brightness,
    stage.brightness_percent,
    stage.brightness_pct,
    stage.display_brightness,
    stage.output_brightness,
    stage.target_brightness,
    stage.percentage,
    stage.percent,
    stage.value,
    stage.level,
    stage.pwm,
  );
  const number = Number(typeof dim === 'string' ? dim.replace('%', '') : dim);
  return Number.isFinite(number) ? `${number}%` : '--';
};

export const isProfileStageEnabled = (key, stage = {}) => {
  if (!stage) return false;
  if (key === 't_on' || key === 't_off') return true;
  if (stage.en === undefined || stage.en === null) return true;
  return (
    stage.en === true ||
    stage.en === 1 ||
    stage.en === '1' ||
    String(stage.en).trim().toLowerCase() === 'true'
  );
};

const hasTimetableStages = (value) => {
  if (!value) return false;
  if (Array.isArray(value)) return value.length > 0;
  return TIMETABLE_KEYS.some(
    ({ key, aliases = [] }) =>
      Boolean(value[key]) || aliases.some((alias) => Boolean(value[alias])),
  );
};

export const getProfilePayload = (summary = {}) => {
  const summaryData = summary || {};
  const candidates = [
    summaryData.profile,
    summaryData.profile?.stages,
    summaryData.profile?.schedule,
    summaryData.profile?.rows,
    summaryData.profile?.items,
    summaryData.active_timetable,
    summaryData.active_timetable?.stages,
    summaryData.active_timetable?.schedule,
    summaryData.active_schedule,
    summaryData.active_schedule?.stages,
    summaryData.schedule_trace,
    summaryData.schedule_trace?.stages,
    summaryData.timetable_trace,
    summaryData.timetable_trace?.stages,
    summaryData.timetable,
    summaryData.timetable?.stages,
    summaryData.time_profile,
    summaryData.time_profile?.stages,
    summaryData.active_profile_data,
    summaryData.active_profile_data?.stages,
    summaryData,
  ];
  return candidates.find(hasTimetableStages) || null;
};

const normalizeStageKey = (value = '') =>
  String(value)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

export const getProfileStage = (profile, key, aliases = []) => {
  if (!profile) return null;
  const keys = [key, ...aliases];
  if (!Array.isArray(profile)) {
    return keys.map((candidate) => profile[candidate]).find(Boolean) || null;
  }

  const normalizedKeys = new Set(keys.map(normalizeStageKey));
  return (
    profile.find((stage) => {
      const stageKey = normalizeStageKey(
        firstPresent(stage.key, stage.stage, stage.name, stage.label, stage.code, stage.type),
      );
      return normalizedKeys.has(stageKey);
    }) || null
  );
};

export const getProfileId = (summary = {}, profile = {}, device = {}) =>
  firstPresent(
    profile?.p_id,
    profile?.profile_id,
    summary?.active_profile,
    summary?.active_profile_id,
    summary?.profile_id,
    device?.active_profile,
    device?.auto_profile,
    '-',
  );

export const getExpectedNow = (summary = {}) => {
  const explicitDisplay = firstPresent(
    summary?.expected_now,
    summary?.expected_now_display,
    summary?.current_expected_now,
    summary?.current_expected_display,
  );
  if (explicitDisplay) return String(explicitDisplay);

  const expectedBrightness = firstPresent(
    summary?.expected_brightness,
    summary?.expected_brightness_now,
    summary?.expected_pwm,
    summary?.expected_pwm_now,
    summary?.current_expected_brightness,
  );
  const brightnessNumber = Number(expectedBrightness);
  if (Number.isFinite(brightnessNumber)) return `${brightnessNumber}%`;

  const expectedOn = summary?.expected_on;
  if (expectedOn === true || expectedOn === 1 || String(expectedOn).trim().toLowerCase() === 'true')
    return 'ON';
  if (
    expectedOn === false ||
    expectedOn === 0 ||
    String(expectedOn).trim().toLowerCase() === 'false'
  )
    return 'OFF';

  return '--';
};
