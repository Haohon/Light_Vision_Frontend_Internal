/*
 * Late power ON groups (s5-api latePowerOnService.groupLatePowerUps): late
 * lanterns whose supply came on together -- one late supply timer, feeder or
 * gateway. Since 5 Nov (user: "group as a whole group"), two late lanterns are
 * linked when their power-ups are within 15 minutes of each other and they
 * stand at most two empty cells apart -- the cells the 3D issue columns are
 * drawn in (getHexBin, CITY_ISSUE_HEX_RADIUS_M, mirrored in s5-api
 * utils/mapHexGrid.js) -- or were first heard through the same gateway; a
 * group is everything linked to it, at least 3 lanterns, with its first and
 * last power-up and its gateways. A lantern late on its own is still late, in
 * no group.
 *
 * The API sends them on the overview summary (late_power_on.groups) with
 * every member's position. The city-wide bootstrap's summary has them all,
 * so the outline is drawn in the city view too, where the map holds no late
 * lantern, and an area takes the groups any of its lanterns is in.
 */
import { canonicalizeParliamentName } from './mapConstants.js';
import { clusterStartClock } from './blackoutClusters.js';

// How many cells apart one group's patches may stand and still be drawn as
// one (blackoutZones bridgeCells). s5-api links late lanterns up to 3 cells
// apart (two empty cells between); one more covers a gap the chain went
// round. On 4 Nov every group's patches were 2-4 cells apart, but one
// gateway-linked group's last patch was 10 away: that one keeps its own line.
export const LATE_POWER_ON_BRIDGE_CELLS = 4;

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

const MEMBER_KEY_FIELDS = ['identity_key', 'node_id', 'eui64', 'lantern_id'];

/*
 * The part of each group inside the group picked in the left list (user,
 * 3 Nov): its members among that group's lanterns, placed where the map
 * places them, counted by them. A late group with none of them is left out.
 */
export function latePowerOnGroupsInGroup(groups = [], groupLanterns = [], positionOf) {
  if (!Array.isArray(groups)) return [];
  const byKey = new globalThis.Map();
  for (const lantern of groupLanterns || []) {
    for (const field of MEMBER_KEY_FIELDS) {
      const value = lantern?.[field];
      if (value !== null && value !== undefined && value !== '')
        byKey.set(String(value).trim().toUpperCase(), lantern);
    }
  }
  const narrowed = [];
  for (const group of groups) {
    const members = [];
    const ids = [];
    for (const id of Array.isArray(group?.member_ids) ? group.member_ids : []) {
      const lantern = byKey.get(String(id).trim().toUpperCase());
      if (!lantern || members.includes(lantern)) continue;
      members.push(lantern);
      ids.push(id);
    }
    if (!members.length) continue;
    narrowed.push({
      ...group,
      member_count: members.length,
      member_ids: ids,
      positions: members.map((lantern) => positionOf(lantern)).filter(finitePosition),
    });
  }
  return narrowed;
}

/*
 * What the outline is built from (blackoutZones.buildMapCellZones): one zone
 * per group, and its members' [lng, lat] by group id.
 */
export function latePowerOnZoneInputs(groups = []) {
  const zones = [];
  const positions = new globalThis.Map();
  for (const group of groups) {
    if (!group?.id) continue;
    const minutes = (value) =>
      value !== null && value !== undefined && Number.isFinite(Number(value))
        ? Number(value)
        : null;
    const clock = clusterStartClock({ startedAt: group.power_up_at });
    const lastClock = clusterStartClock({ startedAt: group.last_power_up_at });
    zones.push({
      id: group.id,
      name: group.name || 'Late power ON',
      count: Number(group.member_count || 0),
      clock,
      // The last lantern's power-up, when the group's came over a span.
      lastClock: lastClock && lastClock !== clock ? lastClock : null,
      lateMinutes: minutes(group.late_minutes),
      lateMinutesMax: minutes(group.late_minutes_max),
      gateways: Array.isArray(group.gateways) ? group.gateways : [],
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
