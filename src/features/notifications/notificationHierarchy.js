import { asArray } from '../../api/client';
import { uniqueOverviewZones } from '../../utils/overviewZones';

const stringValue = (value, fallback = '') => String(value ?? '').trim() || fallback;
const normalize = (value) => stringValue(value).toLowerCase().replace(/[\s-]+/g, '_');
const parliamentKey = (value) => normalize(
  stringValue(value, 'Unknown parliament')
    .replace(/^p\.?\s*\d+\s*/i, '')
    .replace(/^parlimen\s+/i, '')
);
const numberValue = (value) => {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
};
const trueValue = (value) => value === true || value === 1 || ['true', '1', 'yes', 'active'].includes(normalize(value));

const parliamentName = (item = {}) => stringValue(
  item.parlimen || item.parliament || item.region || item.target?.parlimen,
  'Unknown parliament'
);

const groupName = (item = {}) => stringValue(
  item.blackout_group_id
  || item.group_id
  || item.zone_name
  || item.jalan
  || item.road_name
  || item.group_name
  || item.target?.group_id,
  'Unassigned group'
);

const sameName = (left, right) => normalize(left) === normalize(right);

const lanternIdentity = (point = {}) => stringValue(
  point.lantern_id || point.lanternId || point.node_id || point.eui64 || point.device_eui64 || point.id,
  'Unknown lantern'
);

export const classifyBlackoutLantern = (point = {}) => {
  const heartbeat = point.latest_heartbeat || point.heartbeat || {};
  const data = { ...point, ...heartbeat };
  const evidence = [
    data.health_status,
    data.health,
    data.status,
    data.state,
    data.current_state,
    data.display_status,
    data.status_category,
    data.issue_type,
    data.fault_status,
    data.lantern_fault_status,
    data.lantern_fault_reason,
    data.lantern_fault_code,
    data.worst_state,
    data.fault_code,
    data.event_code,
    data.incident_type,
    data.power_loss_status,
    data.mains_status,
    data.ack_code_label,
    data.ack_code,
  ].map(normalize).filter(Boolean).join(' ');

  const critical = trueValue(data.critical)
    || trueValue(data.power_loss)
    || trueValue(data.power_cut)
    || ['critical', 'danger', 'emergency'].includes(normalize(data.severity))
    || /(critical|power_loss|power_cut|supply_power_cut|ac_loss|ac_missing|e2)/.test(evidence);

  if (critical) {
    return {
      level: 'critical',
      label: 'Critical fault',
      reason: stringValue(data.fault_code || data.event_name || data.health_status || data.status, 'Power or supply failure'),
    };
  }

  const explicitOtherFaultEvidence =
    /(sensor|meter|invalid|offline|communication|comms|node)/.test(evidence);
  const genericFaultState = ['fault', 'faulty'].includes(
    normalize(data.current_state || data.status || data.state)
  );
  const lanternFault = trueValue(data.lantern_faulty)
    || trueValue(data.lantern_fault_status)
    || trueValue(data.driver_fault)
    || (genericFaultState && !explicitOtherFaultEvidence)
    || /(lantern_fault|driver|led_failure|lamp_failure|open_circuit|under_current|undercurrent|overcurrent|overpower)/.test(evidence);

  if (lanternFault) {
    return {
      level: 'lantern_fault',
      label: 'Lantern fault',
      reason: stringValue(
        data.lantern_fault_reason
        || data.lantern_fault_code
        || data.fault_code
        || data.event_name
        || data.health_status
        || data.status,
        'Lantern or driver failure'
      ),
    };
  }

  const otherFault = trueValue(data.faulty)
    || trueValue(data.supply_fault)
    || trueValue(data.node_fault)
    || trueValue(data.sensor_fault)
    || /(fault|failed|failure|sensor|meter|invalid|offline|communication|comms|node)/.test(evidence);

  if (!otherFault) return null;
  return {
    level: 'other_fault',
    label: 'Other fault',
    reason: stringValue(data.fault_code || data.event_name || data.health_status || data.status, 'Sensor, meter, node, or communication fault'),
  };
};

const faultOrder = {
  critical: 0,
  lantern_fault: 1,
  other_fault: 2,
};

const isBlackoutZone = (zone = {}) => {
  return numberValue(zone.blackout) > 0;
};

const eventTime = (item = {}) => item.latest_update
  || item.last_seen_at
  || item.updated_at
  || item.updatedAt
  || item.created_at
  || item.createdAt
  || null;

export function buildNotificationHierarchy(overview = {}, alerts = [], storedIncidents = null) {
  const points = asArray(overview.lantern_light_points || overview.points || overview.lanterns);
  const stored = asArray(storedIncidents);
  const confirmedGroupKeys = new Set(stored
    .filter((incident) => normalize(incident.status) !== 'resolved')
    .map((incident) => {
      const payload = incident.latest_payload || incident.payload || {};
      return `${parliamentKey(parliamentName({ ...incident, ...payload }))}:${normalize(groupName({ ...incident, ...payload }))}`;
    }));
  const zones = uniqueOverviewZones(asArray(overview.zones))
    .filter(isBlackoutZone)
    .filter((zone) => (
      storedIncidents === null
      || confirmedGroupKeys.has(`${parliamentKey(parliamentName(zone))}:${normalize(groupName(zone))}`)
    ));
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

  zones.forEach((zone) => {
    const parliament = getParliament(parliamentName(zone));
    const name = groupName(zone);
    const total = numberValue(zone.total);
    const zoneAffected = numberValue(zone.blackout_affected_count)
      || Math.min(total, numberValue(zone.faulty) + numberValue(zone.power_loss) + numberValue(zone.critical) + numberValue(zone.supply_fault));
    const lanterns = points
      .filter((point) => {
        const pointParliament = parliamentName(point);
        return (pointParliament === 'Unknown parliament' || sameName(pointParliament, parliament.name))
          && sameName(groupName(point), name);
      })
      .map((point) => {
        const classification = classifyBlackoutLantern(point);
        if (!classification) return null;
        return {
          ...classification,
          id: lanternIdentity(point),
          eui64: stringValue(point.eui64 || point.device_eui64 || point.node_id),
          lastSeenAt: eventTime(point) || eventTime(point.latest_heartbeat || {}),
          raw: point,
        };
      })
      .filter(Boolean)
      .sort((left, right) => (
        left.level === right.level
          ? left.id.localeCompare(right.id)
          : (faultOrder[left.level] ?? 99) - (faultOrder[right.level] ?? 99)
      ));

    const criticalCount = Math.max(numberValue(zone.critical) + numberValue(zone.power_loss), lanterns.filter((item) => item.level === 'critical').length);
    const lanternFaultCount = lanterns.filter((item) => item.level === 'lantern_fault').length;
    const otherFaultCount = lanterns.filter((item) => item.level === 'other_fault').length;
    const fallbackFaultCount = Math.max(0, numberValue(zone.faulty) + numberValue(zone.supply_fault) - lanternFaultCount);
    const faultCount = Math.max(numberValue(zone.faulty) + numberValue(zone.supply_fault), lanternFaultCount + otherFaultCount);
    const reportedAffected = Math.max(zoneAffected, criticalCount + faultCount, lanterns.length);
    const affected = total > 0 ? Math.min(total, reportedAffected) : reportedAffected;

    parliament.groups.push({
      key: `${parliament.key}:${normalize(name)}`,
      name,
      jalan: stringValue(zone.jalan),
      total,
      affected,
      criticalCount,
      faultCount,
      lanternFaultCount,
      otherFaultCount: Math.max(otherFaultCount, fallbackFaultCount),
      largestCluster: numberValue(zone.blackout_largest_continuous_cluster) || affected,
      latestAt: eventTime(zone),
      lanterns,
      raw: zone,
    });
  });

  stored
    .filter((incident) => normalize(incident.status) !== 'resolved')
    .forEach((incident) => {
      const payload = incident.latest_payload || incident.payload || {};
      const parliament = getParliament(parliamentName({ ...incident, ...payload }));
      const name = groupName({ ...incident, ...payload });
      const total = numberValue(payload.denominator_count || payload.total || incident.total);
      const affected = numberValue(payload.affected_count || payload.peak_affected_count || incident.count);
      const statusCounts = payload.status_counts || {};
      const lanternFaultCount = Math.min(
        affected,
        numberValue(statusCounts.lantern_fault) + numberValue(statusCounts.lantern_faulty)
      );
      const otherFaultCount = Math.min(
        Math.max(0, affected - lanternFaultCount),
        numberValue(statusCounts.sensor_fault)
          + numberValue(statusCounts.node_fault)
          + numberValue(statusCounts.offline)
          + numberValue(statusCounts.meter_invalid)
      );
      const faultCount = Math.min(
        affected,
        Math.max(
          lanternFaultCount + otherFaultCount,
          numberValue(statusCounts.faulty) + numberValue(statusCounts.fault)
        )
      );
      const criticalCount = Math.max(0, affected - faultCount);
      const latestAt = payload.evaluated_at || eventTime(incident);
      const existing = parliament.groups.find((group) => sameName(group.name, name));

      if (existing) {
        existing.total = Math.max(existing.total, total);
        existing.affected = Math.max(existing.affected, affected);
        existing.criticalCount = Math.max(existing.criticalCount, criticalCount);
        existing.faultCount = Math.max(existing.faultCount, faultCount);
        existing.lanternFaultCount = Math.max(existing.lanternFaultCount || 0, lanternFaultCount);
        existing.otherFaultCount = Math.max(existing.otherFaultCount || 0, otherFaultCount);
        existing.largestCluster = Math.max(existing.largestCluster, affected);
        if (new Date(latestAt || 0).getTime() > new Date(existing.latestAt || 0).getTime()) existing.latestAt = latestAt;
        existing.incident = incident;
        return;
      }

      const affectedIds = [...new Set(asArray(payload.affected_lantern_ids)
        .map((id) => stringValue(id))
        .filter((id) => id && normalize(id) !== 'default'))];
      const lanterns = affectedIds.map((id, index) => ({
        id,
        eui64: id,
        level: index < criticalCount
          ? 'critical'
          : (index < criticalCount + lanternFaultCount ? 'lantern_fault' : 'other_fault'),
        label: index < criticalCount
          ? 'Critical fault'
          : (index < criticalCount + lanternFaultCount ? 'Lantern fault' : 'Other fault'),
        reason: 'Affected in stored blackout incident',
        lastSeenAt: latestAt,
        raw: incident,
      }));

      parliament.groups.push({
        key: `${parliament.key}:${normalize(name)}`,
        name,
        jalan: stringValue(payload.jalan || incident.target?.jalan),
        total,
        affected,
        criticalCount,
        faultCount,
        lanternFaultCount,
        otherFaultCount,
        largestCluster: affected,
        latestAt,
        lanterns,
        raw: payload,
        incident,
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
      const groups = parliament.groups.sort((left, right) => right.criticalCount - left.criticalCount || right.affected - left.affected || left.name.localeCompare(right.name));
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
    .sort((left, right) => right.criticalCount - left.criticalCount || right.blackoutGroups - left.blackoutGroups || left.name.localeCompare(right.name));
}

export function hierarchyTotals(parliaments = []) {
  return parliaments.reduce((total, parliament) => ({
    parliaments: total.parliaments + 1,
    groups: total.groups + parliament.blackoutGroups,
    critical: total.critical + parliament.criticalCount,
    faults: total.faults + parliament.faultCount,
    lanternFaults: total.lanternFaults + (parliament.lanternFaultCount || 0),
    otherFaults: total.otherFaults + (parliament.otherFaultCount || 0),
  }), { parliaments: 0, groups: 0, critical: 0, faults: 0, lanternFaults: 0, otherFaults: 0 });
}
