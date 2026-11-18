import { asArray } from '../../api/client';

/*
 * The street zones the API has confirmed as a blackout (R13), in the shape
 * the live map's group rows use (useVisibleLanterns).
 */

const stringValue = (value, fallback = '') => String(value ?? '').trim() || fallback;
const normalize = (value) =>
  stringValue(value)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
const parliamentKey = (value) =>
  normalize(
    stringValue(value, 'Unknown parliament')
      .replace(/^p\.?\s*\d+\s*/i, '')
      .replace(/^parlimen\s+/i, ''),
  );
const numberValue = (value) => {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
};
const trueValue = (value) =>
  value === true || value === 1 || ['true', '1', 'yes', 'active'].includes(normalize(value));

const parliamentName = (item = {}) =>
  stringValue(
    item.parlimen || item.parliament || item.region || item.target?.parlimen,
    'Unknown parliament',
  );

const groupName = (item = {}) =>
  stringValue(
    item.blackout_group_id ||
      item.group_id ||
      item.zone_name ||
      item.jalan ||
      item.road_name ||
      item.group_name ||
      item.target?.group_id,
    'Unassigned group',
  );

const eventTime = (item = {}) =>
  item.latest_update ||
  item.last_seen_at ||
  item.updated_at ||
  item.updatedAt ||
  item.created_at ||
  item.createdAt ||
  null;

export function deriveFreshBlackoutGroups(overview = {}) {
  // R13 is decided and debounced by the backend. This compatibility mapper
  // only projects explicitly confirmed zone/incident fields into the older UI
  // shape; it must never infer a blackout from point counters or percentages.
  return asArray(overview.zones)
    .map((zone) => {
      const name = groupName(zone);
      const parlimen = parliamentName(zone);
      const confirmed =
        trueValue(zone.blackout) ||
        normalize(zone.blackout_status) === 'active' ||
        normalize(zone.active_rule_id) === 'r13';
      if (!confirmed) return null;
      const total = numberValue(
        zone.blackout_required_count ?? zone.denominator_count ?? zone.total,
      );
      const affected = numberValue(zone.blackout_affected_count ?? zone.affected_count);
      return {
        key: `${parliamentKey(parlimen)}:${normalize(name)}`,
        name,
        parlimen,
        jalan: stringValue(zone.jalan),
        total,
        affected,
        criticalCount: affected,
        faultCount: 0,
        lanternFaultCount: 0,
        otherFaultCount: 0,
        largestCluster: numberValue(zone.blackout_largest_continuous_cluster) || affected,
        latestAt: eventTime(zone) || overview.summary?.evaluated_at || null,
        lanterns: asArray(zone.affected_lantern_ids).map((id) => ({ id: stringValue(id) })),
        raw: zone,
      };
    })
    .filter(Boolean);
}
