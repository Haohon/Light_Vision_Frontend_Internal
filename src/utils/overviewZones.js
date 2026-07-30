const normalizedPart = (value) => String(value ?? '')
  .trim()
  .toLowerCase()
  .replace(/\s+/g, ' ');

const zoneGroupName = (zone = {}) => zone.zone_name
  || zone.blackout_group_id
  || zone.group_id
  || zone.jalan
  || zone.road_name
  || zone.group_name
  || '';

const zoneTimestamp = (zone = {}) => {
  const value = zone.latest_update
    || zone.evaluated_at
    || zone.updated_at
    || zone.updatedAt
    || null;
  const timestamp = new Date(value || 0).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

export function uniqueOverviewZones(zones = []) {
  const unique = [];
  const positions = new Map();

  zones.forEach((zone) => {
    if (!zone || typeof zone !== 'object') return;

    const group = normalizedPart(zoneGroupName(zone));
    if (!group) {
      unique.push(zone);
      return;
    }

    const parliament = normalizedPart(zone.parlimen || zone.parliament || zone.region || 'unknown');
    const key = `${parliament}:${group}`;
    const existingPosition = positions.get(key);

    if (existingPosition === undefined) {
      positions.set(key, unique.length);
      unique.push(zone);
      return;
    }

    const existing = unique[existingPosition];
    if (zoneTimestamp(zone) > zoneTimestamp(existing)) unique[existingPosition] = zone;
  });

  return unique;
}

export function countActiveBlackoutGroups(zones = []) {
  return uniqueOverviewZones(zones).filter((zone) => Number(zone.blackout || 0) > 0).length;
}
