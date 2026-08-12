import { asArray } from '../../api/client';

const STATUS_META = {
  CRITICAL: { type: 'blackout', label: 'Power / blackout', severity: 'critical', color: '#ef4444' },
  POWER_CUT: { type: 'blackout', label: 'Power / blackout', severity: 'critical', color: '#ef4444' },
  LANTERN_FAULT: { type: 'lantern_fault', label: 'Lantern fault', severity: 'major', color: '#f97316' },
  SUPPLY_FAULT: { type: 'supply_fault', label: 'Supply fault', severity: 'major', color: '#3b82f6' },
  DAY_BURNER: { type: 'control_fault', label: 'Day burning', severity: 'warning', color: '#eab308' },
  NODE_FAULT: { type: 'node_fault', label: 'Node / controller fault', severity: 'major', color: '#a855f7' },
  SENSOR_FAULT: { type: 'sensor_fault', label: 'Sensor fault', severity: 'warning', color: '#ec4899' },
  OFFLINE: { type: 'communication', label: 'Communication offline', severity: 'warning', color: '#64748b' },
};

const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const token = (value) => text(value).toUpperCase().replace(/[\s-]+/g, '_');
const identity = (value) => text(value)
  .replace(/^parlimen\s+/i, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '');

const warningMeta = (warning = {}) => {
  const type = token(warning.warning_type || warning.fault_code || warning.event_code);
  if (type.includes('POWER_CUT') || type.includes('BLACKOUT')) return STATUS_META.CRITICAL;
  if (type.includes('VOLTAGE') || type.includes('SUPPLY')) return STATUS_META.SUPPLY_FAULT;
  if (type.includes('FAILED_TO_TURN_OFF') || type.includes('DAY_BURN')) return STATUS_META.DAY_BURNER;
  if (type.includes('SENSOR') || type.includes('ZCD') || type.includes('METER')) return STATUS_META.SENSOR_FAULT;
  if (type.includes('HEARTBEAT') || type.includes('OFFLINE') || type.includes('COMMUNICATION')) return STATUS_META.OFFLINE;
  if (type.includes('NODE') || type.includes('CONTROLLER')) return STATUS_META.NODE_FAULT;
  return STATUS_META.LANTERN_FAULT;
};

const issueFeatures = (response) => asArray(response?.data?.features)
  .filter((feature) => feature?.geometry?.type === 'Point')
  .filter((feature) => feature.properties?.kind !== 'aggregate');

const assetIdFor = (properties = {}) => text(
  properties.lantern_id || properties.node_id || properties.eui64 || properties.id,
  'Unknown asset'
);

const groupFor = (properties = {}) => text(
  properties.group_id || properties.blackout_group_id || properties.zone_name,
  'Ungrouped'
);

const parliamentFor = (properties = {}) => text(
  properties.parlimen || properties.parliament,
  'Unknown parliament'
);

const groupKeyFor = (properties = {}) => {
  const status = token(properties.status || properties.health_status || properties.issue_status);
  const meta = STATUS_META[status] || {
    type: text(status, 'unknown').toLowerCase(),
    label: text(status, 'Unknown issue').replace(/_/g, ' '),
    severity: 'warning',
    color: properties.color || '#64748b',
  };
  return {
    key: `${identity(parliamentFor(properties))}:${identity(groupFor(properties))}:${meta.type}`,
    status,
    meta,
  };
};

const maintenanceMatchesIncident = (issue = {}, incident = {}) => {
  const incidentAssets = new Set(incident.assetIds.map(identity).filter(Boolean));
  const issueAssets = [
    issue.assetId,
    issue.lanternId,
    issue.poleId,
  ].map(identity).filter(Boolean);
  if (issueAssets.some((asset) => incidentAssets.has(asset))) return true;

  const incidentGroup = identity(incident.groupId);
  const issueGroup = identity(issue.blackoutGroupId || issue.location);
  return Boolean(incidentGroup && issueGroup && incidentGroup === issueGroup);
};

const aggregateSnapshot = (response) => {
  const groups = new Map();

  issueFeatures(response).forEach((feature) => {
    const properties = feature.properties || {};
    const coordinates = feature.geometry?.coordinates || [];
    const longitude = Number(coordinates[0]);
    const latitude = Number(coordinates[1]);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;

    const { key, status, meta } = groupKeyFor(properties);
    const current = groups.get(key) || {
      key,
      type: meta.type,
      typeLabel: meta.label,
      severity: meta.severity,
      sourceStatus: status,
      color: meta.color,
      parliament: parliamentFor(properties),
      groupId: groupFor(properties),
      assetIds: [],
      assets: [],
      longitudeTotal: 0,
      latitudeTotal: 0,
      latestAt: null,
    };
    const assetId = assetIdFor(properties);
    current.assetIds.push(assetId);
    current.assets.push({
      id: assetId,
      status,
      sampledAt: properties.sampled_at || null,
      power: properties.power ?? null,
      voltage: properties.voltage ?? null,
      longitude,
      latitude,
    });
    current.longitudeTotal += longitude;
    current.latitudeTotal += latitude;
    current.latestAt = properties.sampled_at || current.latestAt;
    groups.set(key, current);
  });

  return groups;
};

export function buildIncidentMapSnapshot(currentResponse, previousResponse, maintenanceIssues = []) {
  const current = aggregateSnapshot(currentResponse);
  const previous = aggregateSnapshot(previousResponse);
  const incidents = [];

  current.forEach((group, key) => {
    const prior = previous.get(key);
    const priorAssets = new Set(prior?.assetIds || []);
    const continuingCount = group.assetIds.filter((asset) => priorAssets.has(asset)).length;
    incidents.push({
      ...group,
      id: `incident:${key}`,
      state: prior ? 'continuing' : 'new',
      status: 'active',
      affectedCount: group.assetIds.length,
      recoveredCount: 0,
      continuingCount,
      longitude: group.longitudeTotal / group.assetIds.length,
      latitude: group.latitudeTotal / group.assetIds.length,
      recoveryType: null,
    });
  });

  previous.forEach((group, key) => {
    const next = current.get(key);
    const currentAssets = new Set(next?.assetIds || []);
    const recoveredAssets = group.assets.filter((asset) => !currentAssets.has(asset.id));
    if (!recoveredAssets.length) return;
    incidents.push({
      ...group,
      id: `recovery:${key}`,
      state: next ? 'partially_recovered' : 'recovered',
      status: next ? 'monitoring' : 'recovered',
      affectedCount: group.assetIds.length,
      recoveredCount: recoveredAssets.length,
      remainingCount: next?.assetIds.length || 0,
      assets: recoveredAssets,
      assetIds: recoveredAssets.map((asset) => asset.id),
      longitude: recoveredAssets.reduce((sum, asset) => sum + asset.longitude, 0) / recoveredAssets.length,
      latitude: recoveredAssets.reduce((sum, asset) => sum + asset.latitude, 0) / recoveredAssets.length,
      color: '#22c55e',
      recoveryType: 'Observed telemetry clearance',
      recoveryConfidence: 'provisional',
      latestAt: currentResponse?.reference_time || group.latestAt,
    });
  });

  return incidents
    .map((incident) => ({
      ...incident,
      maintenance: maintenanceIssues.filter((issue) => maintenanceMatchesIncident(issue, incident)),
    }))
    .sort((left, right) => {
      const stateOrder = { new: 0, continuing: 1, partially_recovered: 2, recovered: 3 };
      return (stateOrder[left.state] ?? 9) - (stateOrder[right.state] ?? 9)
        || right.affectedCount - left.affectedCount
        || left.groupId.localeCompare(right.groupId);
    });
}

export function buildDailyIncidentMapSnapshot(
  warningsResponse,
  resolvePosition,
  maintenanceIssues = []
) {
  const groups = new Map();
  const warnings = asArray(warningsResponse?.items || warningsResponse?.warnings || warningsResponse);

  warnings.forEach((warning, index) => {
    const meta = warningMeta(warning);
    const parliament = text(warning.zone || warning.parlimen || warning.parliament, 'Unknown parliament');
    const groupId = text(
      warning.group_id || warning.jalan_id || warning.blackout_group_id,
      'Ungrouped'
    );
    const assetId = text(
      warning.lantern_id || warning.node_id || warning.eui64 || warning.otbr_id,
      `Unknown asset ${index + 1}`
    );
    const key = `${identity(parliament)}:${identity(groupId)}:${meta.type}`;
    const position = typeof resolvePosition === 'function' ? resolvePosition(warning) : null;
    const longitude = Number(position?.[0] ?? warning.longitude ?? warning.lon ?? warning.lng);
    const latitude = Number(position?.[1] ?? warning.latitude ?? warning.lat);
    const alertStatus = text(warning.status, 'active').toLowerCase();
    const recovered = ['resolved', 'closed', 'verified'].includes(alertStatus);
    const actual = warning.actual_reading && typeof warning.actual_reading === 'object'
      ? warning.actual_reading
      : {};
    const current = groups.get(key) || {
      key,
      type: meta.type,
      typeLabel: meta.label,
      severity: text(warning.severity, meta.severity),
      sourceStatus: token(warning.warning_type),
      color: meta.color,
      parliament,
      groupId,
      assetIds: [],
      assets: [],
      longitudeTotal: 0,
      latitudeTotal: 0,
      locatedAssetCount: 0,
      recoveredCount: 0,
      latestAt: null,
      warningTypes: new Set(),
      sources: new Set(),
    };

    const existingAsset = current.assets.find((asset) => identity(asset.id) === identity(assetId));
    if (existingAsset) {
      const warningLabels = new Set([
        ...String(existingAsset.warningType || '').split(' · ').filter(Boolean),
        warning.warning_type || 'Operational warning',
      ]);
      existingAsset.warningType = [...warningLabels].join(' · ');
      // When sources disagree, an active observation takes precedence over
      // a resolved historical episode so the map never hides a live fault.
      existingAsset.recovered = existingAsset.recovered && recovered;
      existingAsset.status = existingAsset.recovered ? 'resolved' : alertStatus;
      existingAsset.sampledAt = warning.time || actual.heartbeat_at || existingAsset.sampledAt;
      existingAsset.linkedAlertId = warning.linked_alert_id || existingAsset.linkedAlertId;
      existingAsset.source = text(warning.source, existingAsset.source || 'unknown');
      existingAsset.power = actual.pwr ?? existingAsset.power;
      existingAsset.voltage = actual.vrms ?? existingAsset.voltage;
      if (
        !Number.isFinite(existingAsset.longitude)
        && Number.isFinite(longitude)
        && Number.isFinite(latitude)
      ) {
        existingAsset.longitude = longitude;
        existingAsset.latitude = latitude;
        current.longitudeTotal += longitude;
        current.latitudeTotal += latitude;
        current.locatedAssetCount += 1;
      }
    } else {
      current.assetIds.push(assetId);
      current.assets.push({
        id: assetId,
        status: alertStatus,
        warningType: warning.warning_type || 'Operational warning',
        sampledAt: warning.time || actual.heartbeat_at || null,
        power: actual.pwr ?? null,
        voltage: actual.vrms ?? null,
        longitude: Number.isFinite(longitude) ? longitude : null,
        latitude: Number.isFinite(latitude) ? latitude : null,
        recovered,
        linkedAlertId: warning.linked_alert_id || null,
        source: text(warning.source, 'unknown'),
      });
    }
    current.warningTypes.add(warning.warning_type || 'Operational warning');
    current.sources.add(text(warning.source, 'unknown'));
    if (!existingAsset && Number.isFinite(longitude) && Number.isFinite(latitude)) {
      current.longitudeTotal += longitude;
      current.latitudeTotal += latitude;
      current.locatedAssetCount += 1;
    }
    if (!current.latestAt || String(warning.time || '') > String(current.latestAt || '')) {
      current.latestAt = warning.time || actual.heartbeat_at || current.latestAt;
    }
    groups.set(key, current);
  });

  return [...groups.values()]
    .map((group) => {
      const affectedCount = group.assetIds.length;
      group.recoveredCount = group.assets.filter((asset) => asset.recovered).length;
      const remainingCount = Math.max(0, affectedCount - group.recoveredCount);
      const state = group.recoveredCount === affectedCount
        ? 'recovered'
        : group.recoveredCount > 0
          ? 'partially_recovered'
          : 'continuing';
      const color = state === 'recovered'
        ? '#22c55e'
        : state === 'partially_recovered'
          ? '#06b6d4'
          : group.color;
      const incident = {
        ...group,
        id: `daily:${group.key}`,
        state,
        status: state === 'recovered' ? 'recovered' : state === 'partially_recovered' ? 'monitoring' : 'active',
        affectedCount,
        remainingCount,
        color,
        longitude: group.locatedAssetCount ? group.longitudeTotal / group.locatedAssetCount : null,
        latitude: group.locatedAssetCount ? group.latitudeTotal / group.locatedAssetCount : null,
        recoveryType: group.recoveredCount ? 'Alert resolution recorded during selected night' : null,
        recoveryConfidence: group.recoveredCount ? 'backend_status' : null,
        warningTypes: [...group.warningTypes],
        sources: [...group.sources],
      };
      return {
        ...incident,
        maintenance: maintenanceIssues.filter((issue) => maintenanceMatchesIncident(issue, incident)),
      };
    })
    .sort((left, right) => (
      left.parliament.localeCompare(right.parliament)
      || left.groupId.localeCompare(right.groupId)
      || right.affectedCount - left.affectedCount
    ));
}

export function incidentMapGeoJson(incidents = [], selectedIncidentId = null, scope = null) {
  return {
    type: 'FeatureCollection',
    features: incidents
      .filter((incident) => (
        Number.isFinite(Number(incident.longitude))
        && Number.isFinite(Number(incident.latitude))
      ))
      .map((incident) => {
        const mapStatus = incident.state === 'recovered'
          ? 'recovered'
          : ['new', 'continuing'].includes(incident.state)
            ? 'affected'
            : 'other';
        const statusCount = mapStatus === 'recovered'
          ? (incident.recoveredCount || incident.affectedCount)
          : mapStatus === 'affected'
            ? (incident.remainingCount ?? incident.affectedCount)
            : incident.affectedCount;
        const statusColor = mapStatus === 'recovered'
          ? '#10b981'
          : mapStatus === 'affected'
            ? '#ef4444'
            : '#f59e0b';
        const parliamentMatches = !scope?.parliament
          || identity(incident.parliament) === identity(scope.parliament);
        const groupMatches = !scope?.groupId
          || identity(incident.groupId) === identity(scope.groupId);
        const assetMatches = !scope?.assetId
          || incident.assetIds.some((assetId) => identity(assetId) === identity(scope.assetId));
        return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [incident.longitude, incident.latitude],
      },
      properties: {
        incident_id: incident.id,
        state: incident.state,
        map_status: mapStatus,
        status_count: statusCount,
        status: incident.status,
        type: incident.type,
        type_label: incident.typeLabel,
        group_id: incident.groupId,
        parliament: incident.parliament,
        affected_count: incident.affectedCount,
        recovered_count: incident.recoveredCount,
        remaining_count: incident.remainingCount ?? incident.affectedCount,
        maintenance_count: incident.maintenance.length,
        selected: incident.id === selectedIncidentId,
        scope_match: parliamentMatches && groupMatches && assetMatches,
        scope_active: Boolean(scope?.parliament || scope?.groupId || scope?.assetId),
        color: statusColor,
        issue_color: incident.color,
      },
        };
      }),
  };
}

export function previousHistoricalSlot(date, hour) {
  const safeHour = Math.max(0, Math.min(23, Number(hour) || 0));
  if (safeHour > 0) return { date, hour: safeHour - 1 };
  const [year, month, day] = String(date || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return { date: previous.toISOString().slice(0, 10), hour: 23 };
}

export function lastCompletedNightDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = Number(part.value);
    return result;
  }, {});
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - 1));
  return date.toISOString().slice(0, 10);
}

export const INCIDENT_TYPE_OPTIONS = [
  ['all', 'All incident types'],
  ['blackout', 'Power / blackout'],
  ['lantern_fault', 'Lantern fault'],
  ['supply_fault', 'Supply fault'],
  ['control_fault', 'Control / day burning'],
  ['node_fault', 'Node / controller'],
  ['sensor_fault', 'Sensor fault'],
  ['communication', 'Communication'],
];
