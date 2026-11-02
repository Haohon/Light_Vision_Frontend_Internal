/*
 * Late power ON groups (s5-api latePowerOnService.groupLatePowerUps): late
 * lanterns whose supply came on together -- one late supply timer or feeder.
 * They are found the way blackout groups are (user, 2 Nov): power-ups within
 * a minute of each other, each lantern within 100 m of another, at least 3
 * lanterns. A lantern late on its own is still late, in no group.
 *
 * The API sends them on the overview summary (late_power_on.groups) with
 * every member's position. The city-wide bootstrap's summary has them all,
 * so the outline is drawn in the city view too, where the map holds no late
 * lantern, and an area takes the groups any of its lanterns is in.
 */
import { canonicalizeParliamentName } from './mapConstants.js';
import { clusterStartClock } from './blackoutClusters.js';

export const getLatePowerOnGroups = (summary = {}) =>
  Array.isArray(summary?.late_power_on?.groups) ? summary.late_power_on.groups : null;

const finitePosition = (position) =>
  Array.isArray(position) &&
  Number.isFinite(Number(position[0])) &&
  Number.isFinite(Number(position[1]));

// The groups with a lantern in the area (all of them without one).
export function latePowerOnGroupsInArea(groups = [], parliamentName = null) {
  if (!Array.isArray(groups)) return [];
  if (!parliamentName) return groups;
  const wanted = canonicalizeParliamentName(parliamentName);
  return groups.filter((group) =>
    [group?.parlimen, ...(Array.isArray(group?.parliaments) ? group.parliaments : [])].some(
      (name) => name && canonicalizeParliamentName(name) === wanted,
    ),
  );
}

/*
 * What the outline is built from (blackoutZones.buildBlackoutZones): one zone
 * per group, and its members' [lng, lat] by group id.
 */
export function latePowerOnZoneInputs(groups = []) {
  const zones = [];
  const positions = new globalThis.Map();
  for (const group of groups) {
    if (!group?.id) continue;
    const lateMinutes = Number(group.late_minutes);
    zones.push({
      id: group.id,
      name: group.name || 'Late power ON',
      count: Number(group.member_count || 0),
      clock: clusterStartClock({ startedAt: group.power_up_at }),
      lateMinutes: group.late_minutes !== null && Number.isFinite(lateMinutes) ? lateMinutes : null,
      parlimen: group.parlimen || null,
      center: null,
    });
    positions.set(
      group.id,
      (Array.isArray(group.positions) ? group.positions : [])
        .filter(finitePosition)
        .map(([lng, lat]) => [Number(lng), Number(lat)]),
    );
  }
  return { zones, positions };
}
