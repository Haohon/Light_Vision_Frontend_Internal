/*
 * The Control Profile section of the right panel (user spec 2026-10-20): what
 * each lantern SHOULD be doing now -- ON, DIM or OFF -- and whether its
 * timetable or a manual command decides it. The Operating state says what it
 * is doing; Device faults, Site issues and Asset conditions say why the two
 * may differ. No compliance check is made.
 *
 * The rules are the API's (s5-api controlProfileService.js), worked out here
 * from the clock so the counts and the map filter change at 19:00, 19:05 and
 * 07:00 by themselves. The API sends the profiles with every overview
 * (summary.control_profiles) and the manual command on the lanterns holding
 * one (manual_command).
 *
 * Inheritance: a lantern follows its own profile, else its group's, else the
 * area default P0. Every lantern is on P0 for now (user, 20 Oct).
 */
export const CONTROL_TARGETS = Object.freeze(['ON', 'DIM', 'OFF']);
export const CONTROL_SOURCES = Object.freeze(['TIMETABLE', 'MANUAL']);

const STAGE_KEYS = ['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'];
const OPTIONAL_STAGE_KEYS = new Set(['t1', 't2', 't3', 't4', 't5']);
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

// P0 as the API's config.json holds it, until the first overview brings the
// API's own copy.
const FALLBACK_P0 = Object.freeze({
  p_id: 0,
  t_on: { h: 19, m: 0, d: 50 },
  t1: { en: true, h: 19, m: 5, d: 100 },
  t2: { en: false, h: 0, m: 1, d: 50 },
  t3: { en: false, h: 1, m: 0, d: 20 },
  t4: { en: false, h: 3, m: 0, d: 10 },
  t5: { en: false, h: 5, m: 30, d: 100 },
  t_off: { h: 7, m: 0, d: 0 },
});
const FALLBACK_PROFILES = Object.freeze({
  default_profile: 0,
  profiles: { 0: FALLBACK_P0 },
  lantern_overrides: {},
  group_overrides: {},
});

let activeProfiles = FALLBACK_PROFILES;

// The profiles every count and filter below reads, from the latest overview.
export const setControlProfiles = (value) => {
  activeProfiles = value && value.profiles ? value : FALLBACK_PROFILES;
  return activeProfiles;
};
export const getControlProfiles = () => activeProfiles;

const upper = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();
const stageMinute = (stage) => Number(stage?.h || 0) * 60 + Number(stage?.m || 0);
const isStageEnabled = (key, stage) => !OPTIONAL_STAGE_KEYS.has(key) || stage?.en === true;
const mytMinuteOfDay = (atMs) =>
  Math.floor(((((atMs + MYT_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS);

// Brightness to target: 0 is OFF, 100 or more ON, anything between DIM.
export const targetForLevel = (level) => {
  const value = Number(level) || 0;
  if (value <= 0) return 'OFF';
  return value >= 100 ? 'ON' : 'DIM';
};

// The profile's switching points across one day, in Malaysia minutes, each
// with the target it sets from then on.
const changePointsOf = (profile = {}) => {
  const onMinute = stageMinute(profile.t_on);
  const points = STAGE_KEYS.filter(
    (key) => key !== 't_off' && profile[key] && isStageEnabled(key, profile[key]),
  ).map((key) => ({ key, minute: stageMinute(profile[key]), level: Number(profile[key]?.d || 0) }));
  points.push({ key: 't_off', minute: stageMinute(profile.t_off), level: 0 });
  // The stages that fall before t_on in the day belong to the night that
  // started the evening before; they stay where they are on the clock.
  return { onMinute, points: points.sort((a, b) => a.minute - b.minute) };
};

/*
 * The target a profile sets at `atMs`, with the level and when it started
 * and next changes (Malaysia minutes of the day). The same stage walk as the
 * API's expectedBrightnessFromProfile.
 */
export function controlTargetAt(profile = {}, atMs = Date.now()) {
  const minute = mytMinuteOfDay(atMs);
  const onMinute = stageMinute(profile.t_on);
  const offMinute = stageMinute(profile.t_off);
  const wraps = onMinute > offMinute;
  const inWindow = wraps
    ? minute >= onMinute || minute < offMinute
    : minute >= onMinute && minute < offMinute;
  if (!inWindow) return { target: 'OFF', level: 0, stage: 't_off' };
  const activeMinute = wraps && minute < offMinute ? minute + 1440 : minute;
  const stages = STAGE_KEYS.filter(
    (key) => key !== 't_off' && profile[key] && isStageEnabled(key, profile[key]),
  )
    .map((key) => {
      let at = stageMinute(profile[key]);
      if (wraps && at < onMinute) at += 1440;
      return { key, at, level: Number(profile[key]?.d || 0) };
    })
    .sort((a, b) => a.at - b.at);
  let active = stages[0] || { key: 't_on', level: 0 };
  for (const stage of stages) if (stage.at <= activeMinute) active = stage;
  return { target: targetForLevel(active.level), level: active.level, stage: active.key };
}

// The next instant after `atMs` at which the profile's target changes.
export function nextControlChangeMs(profile = {}, atMs = Date.now()) {
  const current = controlTargetAt(profile, atMs);
  const { points } = changePointsOf(profile);
  const dayStart = atMs - mytMinuteOfDay(atMs) * MINUTE_MS - ((atMs + MYT_OFFSET_MS) % MINUTE_MS);
  const candidates = [];
  for (let day = 0; day <= 1; day += 1) {
    for (const point of points) {
      const instant = dayStart + day * DAY_MS + point.minute * MINUTE_MS;
      if (instant > atMs) candidates.push(instant);
    }
  }
  candidates.sort((a, b) => a - b);
  for (const instant of candidates) {
    const next = controlTargetAt(profile, instant);
    if (next.target !== current.target || next.level !== current.level) return instant;
  }
  return null;
}

// The profile a lantern follows: its own, else its group's, else the default.
export function profileFor(device = {}, profiles = activeProfiles) {
  const lantern = profiles.lantern_overrides?.[upper(device.lantern_id)];
  if (lantern) return { ...lantern, from: 'LANTERN' };
  const group = profiles.group_overrides?.[upper(device.group_id)];
  if (group) return { ...group, from: 'GROUP' };
  const index = profiles.default_profile ?? 0;
  return { index, profile: profiles.profiles?.[String(index)] || null, from: 'DEFAULT' };
}

const MANUAL_COMMANDS = new Set(['ON', 'DIM', 'OFF']);

/*
 * A lantern's effective target and its source, or null when no profile is
 * known. A manual command is the source only when it differs from the
 * timetable: nodes report manual mode at the routine dusk and dawn switching
 * too, and a command that matches the timetable is the timetable's.
 */
export function controlOf(device = {}, atMs = Date.now(), profiles = activeProfiles) {
  const { profile } = profileFor(device, profiles);
  const timetable = profile ? controlTargetAt(profile, atMs).target : null;
  const manual = upper(device.manual_command);
  if (MANUAL_COMMANDS.has(manual) && manual !== timetable)
    return { target: manual, source: 'MANUAL' };
  return timetable ? { target: timetable, source: 'TIMETABLE' } : null;
}

// The default profile now, in words: "P0 · ON 100% since 19:05 · next: OFF at 07:00".
const clock = (minute) =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const describeTarget = ({ target, level }) => (target === 'OFF' ? 'OFF' : `${target} ${level}%`);

export function describeDefaultProfile(atMs = Date.now(), profiles = activeProfiles) {
  const { index, profile } = profileFor({}, profiles);
  if (!profile) return null;
  const now = controlTargetAt(profile, atMs);
  const nextMs = nextControlChangeMs(profile, atMs);
  const parts = [`P${index}`, describeTarget(now)];
  if (nextMs !== null) {
    // Since: the change point this target began at.
    const { points } = changePointsOf(profile);
    const minute = mytMinuteOfDay(atMs);
    const began =
      [...points]
        .reverse()
        .find((point) => point.minute <= minute && targetForLevel(point.level) === now.target) ||
      [...points].reverse().find((point) => targetForLevel(point.level) === now.target);
    if (began) parts[1] = `${describeTarget(now)} since ${clock(began.minute)}`;
    parts.push(
      `next: ${describeTarget(controlTargetAt(profile, nextMs))} at ${clock(mytMinuteOfDay(nextMs))}`,
    );
  }
  return parts.join(' · ');
}

// Every profile in use, for the panel's clock: the soonest change among them.
export function nextControlChangeForAll(atMs = Date.now(), profiles = activeProfiles) {
  const all = [
    profileFor({}, profiles).profile,
    ...Object.values(profiles.lantern_overrides || {}).map((entry) => entry.profile),
    ...Object.values(profiles.group_overrides || {}).map((entry) => entry.profile),
  ].filter(Boolean);
  const times = all
    .map((profile) => nextControlChangeMs(profile, atMs))
    .filter((value) => value !== null);
  return times.length ? Math.min(...times) : null;
}
