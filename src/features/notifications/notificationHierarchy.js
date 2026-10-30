import { asArray } from '../../api/client';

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

const sameName = (left, right) => normalize(left) === normalize(right);

const eventTime = (item = {}) =>
  item.latest_update ||
  item.last_seen_at ||
  item.updated_at ||
  item.updatedAt ||
  item.created_at ||
  item.createdAt ||
  null;

export function deriveFreshBlackoutGroups(overview = {}, nowMs = Date.now()) {
  void nowMs;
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

export function buildNotificationHierarchy(overview = {}, alerts = [], storedIncidents = null) {
  const stored = asArray(storedIncidents);
  // R13 is a backend decision. The browser renders confirmed incidents and
  // never re-correlates voltage/fault counters into a blackout.
  const liveGroups = [];
  const incidents = asArray(overview.incidents);
  const buckets = new Map();

  const getParliament = (name) => {
    const resolvedName = stringValue(name, 'Unknown parliament');
    const key = parliamentKey(resolvedName);
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        name: resolvedName,
        groups: [],
        otherIncidents: 0,
        latestAt: null,
      });
    }
    return buckets.get(key);
  };

  liveGroups.forEach((group) => {
    const parliament = getParliament(group.parlimen);
    parliament.groups.push({
      ...group,
      key: `${parliament.key}:${normalize(group.name)}`,
    });
  });

  stored
    .filter((incident) => normalize(incident.status) !== 'resolved')
    .forEach((incident) => {
      const payload = incident.latest_payload || incident.payload || {};
      const ruleId = normalize(payload.active_rule_id || payload.rule_id || incident.event_code);
      const type = normalize(incident.type || incident.event);
      if (ruleId !== 'r13' && !type.includes('blackout')) return;
      const parliament = getParliament(parliamentName({ ...incident, ...payload }));
      const name = groupName({ ...incident, ...payload });
      const existing = parliament.groups.find((group) => sameName(group.name, name));
      if (existing) {
        existing.incident = incident;
        return;
      }
      const affectedIds = asArray(payload.affected_node_ids || payload.affected_lantern_ids);
      const affected = numberValue(payload.affected_count) || affectedIds.length;
      parliament.groups.push({
        key: `${parliament.key}:${normalize(name)}`,
        name,
        parlimen: parliament.name,
        jalan: stringValue(payload.jalan),
        total: numberValue(payload.denominator_count),
        affected,
        criticalCount: affected,
        faultCount: 0,
        lanternFaultCount: 0,
        otherFaultCount: 0,
        largestCluster: affected,
        latestAt: eventTime(incident) || payload.evaluated_at || null,
        lanterns: affectedIds.map((id) => ({
          id: stringValue(id, 'Unknown lantern'),
          eui64: '',
          level: 'critical',
          label: 'R12 power loss',
          reason: 'Confirmed backend R12 member of R13 area blackout',
          lastSeenAt: eventTime(incident),
        })),
        incident,
        raw: payload,
      });
    });

  incidents.forEach((incident) => {
    const parliament = getParliament(parliamentName(incident));
    const type = normalize(incident.type || incident.event || incident.incident_type);
    if (!type.includes('blackout')) parliament.otherIncidents += 1;
    parliament.latestAt = eventTime(incident) || parliament.latestAt;
  });

  alerts.forEach((alert) => {
    const name = parliamentName(alert);
    if (name === 'Unknown parliament') return;
    const parliament = getParliament(name);
    const type = normalize(alert.type || alert.event || alert.event_code);
    if (!type.includes('blackout')) parliament.otherIncidents += 1;
    parliament.latestAt = eventTime(alert) || parliament.latestAt;
  });

  return [...buckets.values()]
    .map((parliament) => {
      const groups = parliament.groups.sort(
        (left, right) =>
          right.criticalCount - left.criticalCount ||
          right.affected - left.affected ||
          left.name.localeCompare(right.name),
      );
      return {
        ...parliament,
        groups,
        blackoutGroups: groups.length,
        affected: groups.reduce((sum, group) => sum + group.affected, 0),
        criticalCount: groups.reduce((sum, group) => sum + group.criticalCount, 0),
        faultCount: groups.reduce((sum, group) => sum + group.faultCount, 0),
        lanternFaultCount: groups.reduce((sum, group) => sum + (group.lanternFaultCount || 0), 0),
        otherFaultCount: groups.reduce((sum, group) => sum + (group.otherFaultCount || 0), 0),
        latestAt: groups.reduce((latest, group) => {
          const next = new Date(group.latestAt || 0).getTime();
          return next > new Date(latest || 0).getTime() ? group.latestAt : latest;
        }, parliament.latestAt),
      };
    })
    .filter((parliament) => parliament.blackoutGroups > 0)
    .sort(
      (left, right) =>
        right.criticalCount - left.criticalCount ||
        right.blackoutGroups - left.blackoutGroups ||
        left.name.localeCompare(right.name),
    );
}

export function hierarchyTotals(parliaments = []) {
  return parliaments.reduce(
    (total, parliament) => ({
      parliaments: total.parliaments + 1,
      groups: total.groups + parliament.blackoutGroups,
      critical: total.critical + parliament.criticalCount,
      faults: total.faults + parliament.faultCount,
      lanternFaults: total.lanternFaults + (parliament.lanternFaultCount || 0),
      otherFaults: total.otherFaults + (parliament.otherFaultCount || 0),
    }),
    { parliaments: 0, groups: 0, critical: 0, faults: 0, lanternFaults: 0, otherFaults: 0 },
  );
}
