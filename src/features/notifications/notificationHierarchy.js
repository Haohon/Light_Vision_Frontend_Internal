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
const isLiveBlackoutTime = (value, nowMs = Date.now()) => {
  const observedMs = new Date(value || 0).getTime();
  return Number.isFinite(observedMs)
    && observedMs <= nowMs
    && nowMs - observedMs < 60 * 60 * 1000;
};
const isFreshPoint = (point = {}, nowMs = Date.now()) => {
  const heartbeat = point.latest_heartbeat || point.heartbeat || {};
  const data = { ...point, ...heartbeat };
  const controller = normalize(data.controller_status || data.availability_status || data.telemetry_time_status);
  if (['online', 'valid'].includes(controller)) return true;
  if (['offline', 'stale', 'missing', 'invalid'].includes(controller)) return false;
  return isLiveBlackoutTime(
    data.last_seen
    || data.last_seen_at
    || data.time_stamp
    || data.timestamp
    || data.updated_at,
    nowMs
  );
};
const isSelmosPoint = (point = {}) => [
  point.node_class,
  point.source,
  point.source_system,
  point.provider,
  point.integration,
].some((value) => normalize(value).includes('selmos'));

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
      blackoutEligible: true,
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
      blackoutEligible: true,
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
    blackoutEligible: trueValue(data.supply_fault)
      || normalize(data.current_state || data.status || data.state) === 'supply_fault'
      || /(supply_fault|undervoltage|overvoltage)/.test(evidence),
  };
};

const faultOrder = {
  critical: 0,
  lantern_fault: 1,
  other_fault: 2,
};

const eventTime = (item = {}) => item.latest_update
  || item.last_seen_at
  || item.updated_at
  || item.updatedAt
  || item.created_at
  || item.createdAt
  || null;

export function deriveFreshBlackoutGroups(overview = {}, nowMs = Date.now()) {
  const points = asArray(overview.lantern_light_points || overview.points || overview.lanterns);
  const zones = uniqueOverviewZones(asArray(overview.zones));
  const pointsByOperationalGroup = new Map();
  points.forEach((point) => {
    const key = `${normalize(parliamentName(point))}:${normalize(groupName(point))}`;
    const groupPoints = pointsByOperationalGroup.get(key);
    if (groupPoints) groupPoints.push(point);
    else pointsByOperationalGroup.set(key, [point]);
  });
  const unknownParliamentKey = normalize('Unknown parliament');

  return zones.map((zone) => {
    const name = groupName(zone);
    const parlimen = parliamentName(zone);
    const normalizedGroup = normalize(name);
    const normalizedParliament = normalize(parlimen);
    const exactGroupPoints = pointsByOperationalGroup.get(
      `${normalizedParliament}:${normalizedGroup}`
    ) || [];
    const unknownParliamentPoints = normalizedParliament === unknownParliamentKey
      ? []
      : (pointsByOperationalGroup.get(`${unknownParliamentKey}:${normalizedGroup}`) || []);
    const groupPoints = unknownParliamentPoints.length
      ? [...exactGroupPoints, ...unknownParliamentPoints]
      : exactGroupPoints;
    const total = numberValue(zone.total) || groupPoints.length;

    if (!groupPoints.length) {
      if (String(zone.zone_id || '').toUpperCase().startsWith('BLACKOUT_')) return null;
      // Lightweight notification polling omits the 38k+ lantern rows. These
      // zone electrical counters belong to the current snapshot; persisted
      // blackout flags and affected counts are deliberately ignored.
      const criticalCount = numberValue(zone.power_loss) + numberValue(zone.critical);
      const dayBurnerCount = asArray(overview.incidents)
        .filter((incident) => sameName(groupName(incident), name))
        .filter((incident) => normalize(incident.type || incident.event) === 'day_burning')
        .reduce((sum, incident) => sum + numberValue(incident.count), 0);
      const lanternFaultCount = Math.max(0, numberValue(zone.faulty) - dayBurnerCount);
      const supplyFaultCount = numberValue(zone.supply_fault);
      const selmosAffected = criticalCount + lanternFaultCount + supplyFaultCount;
      const nativeConfirmed = total > 0 && criticalCount >= 3 && criticalCount / total >= 0.30;
      const selmosConfirmed = total > 0 && selmosAffected >= 1 && selmosAffected / total >= 0.75;
      if (!nativeConfirmed && !selmosConfirmed) return null;
      const affected = nativeConfirmed ? criticalCount : selmosAffected;
      return {
        key: `${parliamentKey(parlimen)}:${normalize(name)}`,
        name,
        parlimen,
        jalan: stringValue(zone.jalan),
        total,
        affected,
        criticalCount,
        faultCount: nativeConfirmed ? 0 : lanternFaultCount + supplyFaultCount,
        lanternFaultCount: nativeConfirmed ? 0 : lanternFaultCount,
        otherFaultCount: nativeConfirmed ? 0 : supplyFaultCount,
        largestCluster: affected,
        latestAt: eventTime(zone) || overview.summary?.evaluated_at || null,
        lanterns: [],
        raw: zone,
      };
    }

    const allSelmos = groupPoints.every(isSelmosPoint);
    const lanterns = groupPoints
      .filter((point) => isFreshPoint(point, nowMs))
      .map((point) => {
        const classification = classifyBlackoutLantern(point);
        if (!classification?.blackoutEligible) return null;
        return {
          ...classification,
          id: lanternIdentity(point),
          eui64: stringValue(point.eui64 || point.device_eui64 || point.node_id),
          lastSeenAt: eventTime(point) || eventTime(point.latest_heartbeat || {}),
          raw: point,
        };
      })
      .filter(Boolean)
      .filter((lantern) => allSelmos || lantern.level === 'critical');
    const affected = lanterns.length;
    const minimumAffected = allSelmos ? 1 : 3;
    const minimumRatio = allSelmos ? 0.75 : 0.30;
    if (total <= 0 || affected < minimumAffected || affected / total < minimumRatio) return null;

    const criticalCount = lanterns.filter((item) => item.level === 'critical').length;
    const lanternFaultCount = lanterns.filter((item) => item.level === 'lantern_fault').length;
    const otherFaultCount = lanterns.filter((item) => item.level === 'other_fault').length;
    const latestAt = lanterns.reduce((latest, lantern) => (
      new Date(lantern.lastSeenAt || 0).getTime() > new Date(latest || 0).getTime()
        ? lantern.lastSeenAt
        : latest
    ), null);

    return {
      key: `${parliamentKey(parlimen)}:${normalize(name)}`,
      name,
      parlimen,
      jalan: stringValue(zone.jalan),
      total,
      affected,
      criticalCount,
      faultCount: lanternFaultCount + otherFaultCount,
      lanternFaultCount,
      otherFaultCount,
      largestCluster: affected,
      latestAt,
      lanterns: lanterns.sort((left, right) => (
        left.level === right.level
          ? left.id.localeCompare(right.id)
          : (faultOrder[left.level] ?? 99) - (faultOrder[right.level] ?? 99)
      )),
      raw: zone,
    };
  }).filter(Boolean);
}

export function buildNotificationHierarchy(overview = {}, alerts = [], storedIncidents = null) {
  const stored = asArray(storedIncidents);
  const liveGroups = deriveFreshBlackoutGroups(overview);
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
      const parliament = buckets.get(parliamentKey(parliamentName({ ...incident, ...payload })));
      if (!parliament) return;
      const name = groupName({ ...incident, ...payload });
      const existing = parliament.groups.find((group) => sameName(group.name, name));
      // Stored rows can enrich a telemetry-confirmed group, but they can
      // never create a live group or increase current affected counts.
      if (existing) existing.incident = incident;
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
