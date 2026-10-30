import { asArray } from '../../api/client';
import {
  getStreetlightRulePresentation,
  hasStreetlightV2Authority,
  parseAndFormatV2Rules,
  STREETLIGHT_RULES,
} from '../../utils/streetlightRulePresentation';

const STATUS_META = {
  CRITICAL: { type: 'blackout', label: 'Power / blackout', severity: 'critical', color: '#ef4444' },
  POWER_CUT: {
    type: 'blackout',
    label: 'Power / blackout',
    severity: 'critical',
    color: '#ef4444',
  },
  POWER_LOSS: {
    type: 'blackout',
    label: 'Power / blackout',
    severity: 'critical',
    color: '#ef4444',
  },
  E2: { type: 'blackout', label: 'Power / blackout', severity: 'critical', color: '#ef4444' },
  LANTERN_FAULT: {
    type: 'lantern_fault',
    label: 'Lantern fault',
    severity: 'major',
    color: '#f97316',
  },
  SUPPLY_FAULT: {
    type: 'supply_fault',
    label: 'Supply fault',
    severity: 'major',
    color: '#3b82f6',
  },
  DAY_BURNER: {
    type: 'control_fault',
    label: 'Day burning',
    severity: 'warning',
    color: '#eab308',
  },
  NODE_FAULT: {
    type: 'node_fault',
    label: 'Node / controller fault',
    severity: 'major',
    color: '#a855f7',
  },
  SENSOR_FAULT: {
    type: 'sensor_fault',
    label: 'Sensor fault',
    severity: 'warning',
    color: '#ec4899',
  },
  ASSET_FAULT: { type: 'asset_fault', label: 'Asset event', severity: 'major', color: '#f472b6' },
  OFFLINE: {
    type: 'communication',
    label: 'Communication offline',
    severity: 'warning',
    color: '#64748b',
  },
};

const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const token = (value) =>
  text(value)
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
const identity = (value) =>
  text(value)
    .replace(/^parlimen\s+/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

const firstNumber = (...values) => {
  const value = values.find(
    (candidate) =>
      candidate !== null &&
      candidate !== undefined &&
      candidate !== '' &&
      Number.isFinite(Number(candidate)),
  );
  return value === undefined ? null : Number(value);
};

const firstValue = (...values) =>
  values.find((value) => value !== null && value !== undefined && value !== '') ?? null;

const booleanValue = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = text(value).toLowerCase();
  if (['true', 'yes', '1', 'recurring', 'recurrent'].includes(normalized)) return true;
  if (['false', 'no', '0'].includes(normalized)) return false;
  return null;
};

const timestampValue = (value) => {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const latestTimestamp = (...values) =>
  values.reduce((latest, value) => {
    const candidateTime = timestampValue(value);
    if (candidateTime === null) return latest;
    if (!latest || candidateTime > timestampValue(latest)) return value;
    return latest;
  }, null);

const earliestTimestamp = (...values) =>
  values.reduce((earliest, value) => {
    const candidateTime = timestampValue(value);
    if (candidateTime === null) return earliest;
    if (!earliest || candidateTime < timestampValue(earliest)) return value;
    return earliest;
  }, null);

const positionDetails = (position, fallbackPrecision = null) => {
  const coordinates = Array.isArray(position) ? position : position?.coordinates;
  const longitude = firstNumber(
    coordinates?.[0],
    position?.longitude,
    position?.lon,
    position?.lng,
  );
  const latitude = firstNumber(coordinates?.[1], position?.latitude, position?.lat);
  return {
    longitude,
    latitude,
    positionPrecision: firstValue(
      position?.positionPrecision,
      position?.position_precision,
      position?.locationPrecision,
      position?.location_precision,
      fallbackPrecision,
    ),
  };
};

const hasPosition = (position) =>
  position?.longitude !== null &&
  position?.longitude !== undefined &&
  position?.longitude !== '' &&
  position?.latitude !== null &&
  position?.latitude !== undefined &&
  position?.latitude !== '' &&
  Number.isFinite(Number(position.longitude)) &&
  Number.isFinite(Number(position.latitude));

const isRecoveredStatus = (status) =>
  ['resolved', 'closed', 'verified', 'recovered', 'cleared'].includes(text(status).toLowerCase());

const isPseudoAssetId = (assetId) => {
  const value = text(assetId).toLowerCase();
  return (
    !value || /^unknown asset(?:\s+\d+)?$/.test(value) || /^blackout group(?:\s|$)/.test(value)
  );
};

const positionPrecisionFor = (asset = {}) =>
  text(
    asset.positionPrecision ||
      asset.position_precision ||
      asset.locationPrecision ||
      asset.location_precision,
  ).toLowerCase();

const positionPrecisionRank = (asset = {}) => {
  const precision = positionPrecisionFor(asset);
  if (!precision) return 1;
  if (/(group|centroid|area|zone|parliament|approx|estimated|inferred)/.test(precision)) return 0;
  if (/(asset|device|lantern|exact|gps|point)/.test(precision)) return 2;
  return 0;
};

const hasExactAssetPosition = (asset = {}) =>
  hasPosition(asset) &&
  !isPseudoAssetId(asset.id || asset.assetId || asset.asset_id) &&
  positionPrecisionRank(asset) === 2;

const recurrenceMetadata = (source = {}) => {
  const payload =
    source.latest_payload && typeof source.latest_payload === 'object' ? source.latest_payload : {};
  const episodeCount = firstNumber(
    source.episodeCount,
    source.episode_count,
    source.totalEpisodes,
    source.total_episodes,
    payload.episode_count,
    payload.total_episodes,
  );
  const recoveredEpisodeCount = firstNumber(
    source.recoveredEpisodeCount,
    source.recovered_episode_count,
    source.recoveredEpisodes,
    source.recovered_episodes,
    source.recoveryCount,
    source.recovery_count,
    payload.recovered_episodes,
    payload.recovery_count,
  );
  const windowEpisodeCount = firstNumber(
    source.windowEpisodeCount,
    source.window_episode_count,
    source.episodes7d,
    source.episodes_7d,
    payload.window_episode_count,
    payload.episodes_7d,
  );
  const recurrenceCount = firstNumber(
    source.recurrenceCount,
    source.recurrence_count,
    source.repeatCount,
    source.repeat_count,
    windowEpisodeCount,
    episodeCount,
    payload.recurrence_count,
  );
  const explicitRecurrent = firstValue(
    source.recurrent,
    source.isRecurring,
    source.is_recurring,
    payload.recurrent,
    payload.is_recurring,
  );

  return {
    episodeCount,
    recoveredEpisodeCount,
    recoveryCount: recoveredEpisodeCount,
    windowEpisodeCount,
    recurrenceCount,
    recurrent: booleanValue(explicitRecurrent) ?? Number(recurrenceCount || episodeCount || 0) >= 2,
    scopeKey: firstValue(source.scopeKey, source.scope_key, payload.scope_key),
    firstStartedAt: firstValue(
      source.firstStartedAt,
      source.first_started_at,
      source.started_at,
      source.start_time,
      source.first_detected_at,
      source.created_at,
      payload.first_started_at,
      payload.started_at,
      payload.created_at,
    ),
    currentStartedAt: firstValue(
      source.currentStartedAt,
      source.current_started_at,
      source.current_fault_started_at,
      source.started_at,
      payload.current_started_at,
      payload.started_at,
    ),
    lastStartedAt: firstValue(
      source.lastStartedAt,
      source.last_started_at,
      source.last_fault_started_at,
      payload.last_started_at,
    ),
    lastRecoveredAt: firstValue(
      source.lastRecoveredAt,
      source.last_recovered_at,
      source.lastResolvedAt,
      source.last_resolved_at,
      source.resolved_at,
      source.recovered_at,
      payload.last_recovered_at,
      payload.last_resolved_at,
      payload.resolved_at,
      payload.recovered_at,
    ),
  };
};

const mergeAssetRecurrence = (asset, metadata) => ({
  ...asset,
  episodeCount:
    Math.max(Number(asset.episodeCount) || 0, Number(metadata.episodeCount) || 0) || null,
  recoveredEpisodeCount:
    Math.max(
      Number(asset.recoveredEpisodeCount) || 0,
      Number(metadata.recoveredEpisodeCount) || 0,
    ) || null,
  recoveryCount:
    Math.max(Number(asset.recoveryCount) || 0, Number(metadata.recoveryCount) || 0) || null,
  windowEpisodeCount:
    Math.max(Number(asset.windowEpisodeCount) || 0, Number(metadata.windowEpisodeCount) || 0) ||
    null,
  recurrenceCount:
    Math.max(Number(asset.recurrenceCount) || 0, Number(metadata.recurrenceCount) || 0) || null,
  recurrent: Boolean(asset.recurrent || metadata.recurrent),
  scopeKey: asset.scopeKey || metadata.scopeKey || null,
  firstStartedAt: earliestTimestamp(asset.firstStartedAt, metadata.firstStartedAt),
  currentStartedAt: latestTimestamp(asset.currentStartedAt, metadata.currentStartedAt),
  lastStartedAt: latestTimestamp(asset.lastStartedAt, metadata.lastStartedAt),
  lastRecoveredAt: latestTimestamp(asset.lastRecoveredAt, metadata.lastRecoveredAt),
});

const summarizeAssetRecurrence = (assets = [], fallback = {}) => {
  const sum = (key) => assets.reduce((total, asset) => total + (Number(asset[key]) || 0), 0);
  const maximum = (key) =>
    assets.reduce((result, asset) => Math.max(result, Number(asset[key]) || 0), 0);
  const episodeCount = sum('episodeCount') || firstNumber(fallback.episodeCount);
  const recoveredEpisodeCount =
    sum('recoveredEpisodeCount') ||
    firstNumber(fallback.recoveredEpisodeCount, fallback.recoveryCount);
  const windowEpisodeCount =
    maximum('windowEpisodeCount') || firstNumber(fallback.windowEpisodeCount);
  const recurrenceCount =
    maximum('recurrenceCount') ||
    firstNumber(fallback.recurrenceCount, windowEpisodeCount, episodeCount);
  return {
    episodeCount,
    recoveredEpisodeCount,
    recoveryCount: recoveredEpisodeCount,
    windowEpisodeCount,
    recurrenceCount,
    recurrent: Boolean(
      fallback.recurrent ||
        assets.some((asset) => asset.recurrent) ||
        Number(recurrenceCount || episodeCount || 0) >= 2,
    ),
  };
};

const warningMeta = (warning = {}) => {
  if (hasStreetlightV2Authority(warning)) {
    const presentation = getStreetlightRulePresentation(warning);
    if (presentation.isCandidate || ['R01', 'R02', 'R03'].includes(presentation.ruleId))
      return null;
    const state = STREETLIGHT_RULES[presentation.ruleId]?.state;
    if (STATUS_META[state]) {
      return {
        ...STATUS_META[state],
        label: presentation.label,
        ruleId: presentation.ruleId,
      };
    }
  }

  const raw = warning.warning_type || warning.fault_code || warning.event_code || '';
  const parsed = parseAndFormatV2Rules(raw);
  if (parsed.primaryRule) {
    const state = parsed.primaryRule.state;
    if (STATUS_META[state]) {
      return {
        ...STATUS_META[state],
        label: parsed.primaryRule.label,
        ruleId: parsed.primaryRule.ruleId,
      };
    }
  }

  const type = token(raw);
  if (type.includes('POWER_CUT') || type.includes('BLACKOUT')) return STATUS_META.CRITICAL;
  if (type.includes('VOLTAGE') || type.includes('SUPPLY')) return STATUS_META.SUPPLY_FAULT;
  if (type.includes('FAILED_TO_TURN_OFF') || type.includes('DAY_BURN'))
    return STATUS_META.DAY_BURNER;
  if (type.includes('SENSOR') || type.includes('ZCD') || type.includes('METER'))
    return STATUS_META.SENSOR_FAULT;
  if (type.includes('HEARTBEAT') || type.includes('OFFLINE') || type.includes('COMMUNICATION'))
    return STATUS_META.OFFLINE;
  if (type.includes('NODE') || type.includes('CONTROLLER')) return STATUS_META.NODE_FAULT;
  return STATUS_META.LANTERN_FAULT;
};

const issueFeatures = (response) =>
  asArray(response?.data?.features)
    .filter((feature) => feature?.geometry?.type === 'Point')
    .filter((feature) => feature.properties?.kind !== 'aggregate');

const assetIdFor = (properties = {}) =>
  text(
    properties.lantern_id || properties.node_id || properties.eui64 || properties.id,
    'Unknown asset',
  );

const groupFor = (properties = {}) =>
  text(properties.group_id || properties.blackout_group_id || properties.zone_name, 'Ungrouped');

const parliamentFor = (properties = {}) =>
  text(properties.parlimen || properties.parliament, 'Unknown parliament');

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
  const incidentAssets = new Set(asArray(incident.assetIds).map(identity).filter(Boolean));
  const issueAssets = [issue.assetId, issue.lanternId, issue.poleId].map(identity).filter(Boolean);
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
      positionPrecision: properties.position_precision || properties.location_precision || 'asset',
      recovered: isRecoveredStatus(status),
    });
    current.longitudeTotal += longitude;
    current.latitudeTotal += latitude;
    current.latestAt = properties.sampled_at || current.latestAt;
    groups.set(key, current);
  });

  return groups;
};

export function buildIncidentMapSnapshot(
  currentResponse,
  previousResponse,
  maintenanceIssues = [],
) {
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
      longitude:
        recoveredAssets.reduce((sum, asset) => sum + asset.longitude, 0) / recoveredAssets.length,
      latitude:
        recoveredAssets.reduce((sum, asset) => sum + asset.latitude, 0) / recoveredAssets.length,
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
      return (
        (stateOrder[left.state] ?? 9) - (stateOrder[right.state] ?? 9) ||
        right.affectedCount - left.affectedCount ||
        left.groupId.localeCompare(right.groupId)
      );
    });
}

export function buildDailyIncidentMapSnapshot(
  warningsResponse,
  resolvePosition,
  maintenanceIssues = [],
) {
  const groups = new Map();
  const warnings = asArray(
    warningsResponse?.items || warningsResponse?.warnings || warningsResponse,
  );

  warnings.forEach((warning, index) => {
    const meta = warningMeta(warning);
    if (!meta) return;
    const parliament = text(
      warning.zone || warning.parlimen || warning.parliament,
      'Unknown parliament',
    );
    const groupId = text(
      warning.group_id || warning.jalan_id || warning.blackout_group_id,
      'Ungrouped',
    );
    const assetId = text(
      warning.lantern_id || warning.node_id || warning.eui64 || warning.otbr_id,
      `Unknown asset ${index + 1}`,
    );
    const key = `${identity(parliament)}:${identity(groupId)}:${meta.type}`;
    const resolvedPosition = positionDetails(
      typeof resolvePosition === 'function' ? resolvePosition(warning) : null,
    );
    const warningPosition = positionDetails(
      warning,
      firstValue(
        warning.positionPrecision,
        warning.position_precision,
        warning.locationPrecision,
        warning.location_precision,
        'asset',
      ),
    );
    const position = hasPosition(warningPosition) ? warningPosition : resolvedPosition;
    const alertStatus = text(warning.status, 'active').toLowerCase();
    const recovered = isRecoveredStatus(alertStatus);
    const actual =
      warning.actual_reading && typeof warning.actual_reading === 'object'
        ? warning.actual_reading
        : {};
    const metadata = recurrenceMetadata(warning);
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
      fallbackPositions: [],
      reportedAffectedCount: 0,
      reportedRecoveredCount: 0,
      recoveredCount: 0,
      episodeCount: null,
      recoveredEpisodeCount: null,
      recoveryCount: null,
      windowEpisodeCount: null,
      recurrenceCount: null,
      latestAt: null,
      firstStartedAt: null,
      currentStartedAt: null,
      lastStartedAt: null,
      lastRecoveredAt: null,
      warningTypes: new Set(),
      sources: new Set(),
      scopeKeys: new Set(),
      classificationAuthorities: new Set(),
      ruleIds: new Set(),
      recurrent: false,
      hasActiveWarning: false,
      hasRecoveredWarning: false,
    };

    const normalizedAssetId = identity(assetId);
    const trackAsset = Boolean(normalizedAssetId && !isPseudoAssetId(assetId));
    const existingAsset = trackAsset
      ? current.assets.find((asset) => identity(asset.id) === normalizedAssetId)
      : null;
    const sampledAt = firstValue(
      warning.time,
      actual.heartbeat_at,
      metadata.currentStartedAt,
      metadata.lastStartedAt,
      metadata.lastRecoveredAt,
    );
    const rawWarning = warning.warning_type || 'Operational warning';
    const parsedV2 = parseAndFormatV2Rules(rawWarning);
    const resolvedRuleId =
      meta?.ruleId ||
      parsedV2.primaryRule?.ruleId ||
      text(warning.active_rule_id || warning.rule_id);
    const resolvedWarningType = parsedV2.formatted || rawWarning;

    const nextAsset = mergeAssetRecurrence(
      {
        id: assetId,
        status: alertStatus,
        warningType: resolvedWarningType,
        sampledAt,
        power: actual.pwr ?? actual.power ?? warning.power ?? null,
        voltage: actual.vrms ?? actual.voltage ?? warning.voltage ?? null,
        longitude: position.longitude,
        latitude: position.latitude,
        positionPrecision: position.positionPrecision,
        recovered,
        linkedAlertId: warning.linked_alert_id || null,
        source: text(warning.source, 'unknown'),
        classificationAuthority: 'streetlight_rule_engine_v2',
        ruleId: resolvedRuleId,
        lifecycleStatus: text(warning.lifecycle_status, 'ACTIVE'),
      },
      metadata,
    );

    if (existingAsset) {
      const parsedExisting = parseAndFormatV2Rules(
        [existingAsset.warningType, rawWarning].filter(Boolean).join(' · '),
      );
      existingAsset.warningType = parsedExisting.formatted;
      if (parsedExisting.primaryRule?.ruleId) {
        existingAsset.ruleId = parsedExisting.primaryRule.ruleId;
      }
      existingAsset.classificationAuthority = 'streetlight_rule_engine_v2';
      // When sources disagree, an active observation takes precedence over
      // a resolved historical episode so the map never hides a live fault.
      existingAsset.recovered = existingAsset.recovered && recovered;
      if (!existingAsset.recovered) {
        existingAsset.status = recovered ? existingAsset.status : alertStatus;
      } else {
        existingAsset.status = 'resolved';
      }
      existingAsset.sampledAt = latestTimestamp(existingAsset.sampledAt, sampledAt);
      existingAsset.linkedAlertId = warning.linked_alert_id || existingAsset.linkedAlertId;
      existingAsset.source = text(warning.source, existingAsset.source || 'unknown');
      existingAsset.power = nextAsset.power ?? existingAsset.power;
      existingAsset.voltage = nextAsset.voltage ?? existingAsset.voltage;
      if (
        hasPosition(nextAsset) &&
        (!hasPosition(existingAsset) ||
          positionPrecisionRank(nextAsset) > positionPrecisionRank(existingAsset))
      ) {
        existingAsset.longitude = nextAsset.longitude;
        existingAsset.latitude = nextAsset.latitude;
        existingAsset.positionPrecision = nextAsset.positionPrecision;
      }
      Object.assign(existingAsset, mergeAssetRecurrence(existingAsset, metadata));
    } else if (trackAsset) {
      current.assetIds.push(assetId);
      current.assets.push(nextAsset);
    } else if (resolvedPosition?.groupDevices?.length) {
      resolvedPosition.groupDevices.forEach((device) => {
        const devId = device.lantern_id || device.node_id || device.eui64 || device.id;
        const normDevId = identity(devId);
        if (!normDevId || current.assets.some((a) => identity(a.id) === normDevId)) return;
        const devPos = positionDetails(device, 'asset');
        current.assetIds.push(devId);
        current.assets.push({
          id: devId,
          status: alertStatus,
          warningType: nextAsset.warningType || 'R13 · Blackout',
          ruleId: nextAsset.ruleId || 'R13',
          sampledAt,
          power: 0,
          voltage: 0,
          longitude: devPos.longitude || resolvedPosition.longitude,
          latitude: devPos.latitude || resolvedPosition.latitude,
          positionPrecision: hasPosition(devPos) ? 'asset' : 'group_centroid',
          recovered,
          source: text(warning.source, 'feeder_blackout_alarm'),
          classificationAuthority: 'streetlight_rule_engine_v2',
          lifecycleStatus: 'ACTIVE',
        });
      });
    } else if (hasPosition(position)) {
      current.fallbackPositions.push(position);
    }
    current.warningTypes.add(warning.warning_type || 'Operational warning');
    current.sources.add(text(warning.source, 'unknown'));
    current.classificationAuthorities.add(text(warning.classification_authority, 'legacy'));
    if (meta.ruleId || warning.active_rule_id || warning.rule_id) {
      current.ruleIds.add(meta.ruleId || text(warning.active_rule_id || warning.rule_id));
    }
    if (metadata.scopeKey) current.scopeKeys.add(metadata.scopeKey);
    current.reportedAffectedCount = Math.max(
      current.reportedAffectedCount,
      firstNumber(warning.affected_count, warning.affectedCount, actual.affected_count) || 0,
    );
    current.reportedRecoveredCount = Math.max(
      current.reportedRecoveredCount,
      firstNumber(warning.recovered_count, warning.recoveredCount, actual.recovered_count) || 0,
    );
    current.episodeCount =
      Math.max(Number(current.episodeCount) || 0, Number(metadata.episodeCount) || 0) || null;
    current.recoveredEpisodeCount =
      Math.max(
        Number(current.recoveredEpisodeCount) || 0,
        Number(metadata.recoveredEpisodeCount) || 0,
      ) || null;
    current.recoveryCount = current.recoveredEpisodeCount;
    current.windowEpisodeCount =
      Math.max(Number(current.windowEpisodeCount) || 0, Number(metadata.windowEpisodeCount) || 0) ||
      null;
    current.recurrenceCount =
      Math.max(Number(current.recurrenceCount) || 0, Number(metadata.recurrenceCount) || 0) || null;
    current.recurrent = Boolean(current.recurrent || metadata.recurrent);
    current.hasRecoveredWarning = current.hasRecoveredWarning || recovered;
    current.hasActiveWarning = current.hasActiveWarning || !recovered;
    current.firstStartedAt = earliestTimestamp(current.firstStartedAt, metadata.firstStartedAt);
    current.currentStartedAt = latestTimestamp(current.currentStartedAt, metadata.currentStartedAt);
    current.lastStartedAt = latestTimestamp(current.lastStartedAt, metadata.lastStartedAt);
    current.lastRecoveredAt = latestTimestamp(current.lastRecoveredAt, metadata.lastRecoveredAt);
    current.latestAt = latestTimestamp(current.latestAt, sampledAt);
    groups.set(key, current);
  });

  return [...groups.values()]
    .filter((group) => {
      const totalImpact =
        group.assetIds.length + group.reportedAffectedCount + group.reportedRecoveredCount;
      if (totalImpact === 0 && !group.hasActiveWarning) {
        return false;
      }
      return true;
    })
    .map((group) => {
      const metadata = summarizeAssetRecurrence(group.assets, group);
      const affectedCount = Math.max(group.assetIds.length, group.reportedAffectedCount);
      group.recoveredCount = group.assets.filter((asset) => asset.recovered).length;
      const allObservedAssetsRecovered =
        group.assets.length > 0 && group.recoveredCount === group.assets.length;
      const aggregateRecovered =
        group.assets.length === 0 && group.hasRecoveredWarning && !group.hasActiveWarning;
      const recoveredCount = Math.max(
        group.recoveredCount,
        group.reportedRecoveredCount,
        allObservedAssetsRecovered || aggregateRecovered ? affectedCount : 0,
      );
      const remainingCount = Math.max(0, affectedCount - recoveredCount);
      const state =
        remainingCount === 0 && !group.hasActiveWarning
          ? 'recovered'
          : recoveredCount > 0
            ? 'partially_recovered'
            : 'continuing';
      const color =
        state === 'recovered'
          ? '#22c55e'
          : state === 'partially_recovered'
            ? '#06b6d4'
            : group.color;
      const locatedAssets = group.assets.filter(hasPosition);
      const locationCandidates = locatedAssets.length ? locatedAssets : group.fallbackPositions;
      const incident = {
        ...group,
        ...metadata,
        id: `daily:${group.key}`,
        state,
        status:
          state === 'recovered'
            ? 'recovered'
            : state === 'partially_recovered'
              ? 'monitoring'
              : 'active',
        affectedCount,
        recoveredCount,
        remainingCount,
        color,
        longitude: locationCandidates.length
          ? locationCandidates.reduce((sum, item) => sum + Number(item.longitude), 0) /
            locationCandidates.length
          : null,
        latitude: locationCandidates.length
          ? locationCandidates.reduce((sum, item) => sum + Number(item.latitude), 0) /
            locationCandidates.length
          : null,
        positionPrecision: locatedAssets.length
          ? 'asset_aggregate'
          : firstValue(...group.fallbackPositions.map((item) => item.positionPrecision)),
        recoveryType: recoveredCount ? 'Alert resolution recorded during selected night' : null,
        recoveryConfidence: recoveredCount ? 'backend_status' : null,
        warningTypes: [...group.warningTypes],
        sources: [...group.sources],
        source: [...group.sources].join(', '),
        classificationAuthority:
          group.classificationAuthorities.size === 1
            ? [...group.classificationAuthorities][0]
            : 'mixed',
        ruleIds: [...group.ruleIds],
        scopeKey: [...group.scopeKeys][0] || null,
      };
      delete incident.fallbackPositions;
      delete incident.reportedAffectedCount;
      delete incident.reportedRecoveredCount;
      delete incident.scopeKeys;
      delete incident.classificationAuthorities;
      delete incident.hasActiveWarning;
      delete incident.hasRecoveredWarning;
      return {
        ...incident,
        maintenance: maintenanceIssues.filter((issue) =>
          maintenanceMatchesIncident(issue, incident),
        ),
      };
    })
    .sort(
      (left, right) =>
        left.parliament.localeCompare(right.parliament) ||
        left.groupId.localeCompare(right.groupId) ||
        right.affectedCount - left.affectedCount,
    );
}

const mergeStringList = (...values) => [
  ...new Set(
    values
      .flatMap((value) =>
        Array.isArray(value)
          ? value
          : value === null || value === undefined || value === ''
            ? []
            : [value],
      )
      .map((value) => text(value))
      .filter(Boolean),
  ),
];

const assetMapStatus = (asset = {}, incident = {}) => {
  if (typeof asset.recovered === 'boolean') return asset.recovered ? 'recovered' : 'affected';
  const status = text(
    asset.status || asset.state || incident.status || incident.state,
  ).toLowerCase();
  return isRecoveredStatus(status) || status === 'recovered' ? 'recovered' : 'affected';
};

const assetIdentityFor = (asset = {}) =>
  identity(asset.id || asset.assetId || asset.asset_id || asset.lanternId || asset.lantern_id);

const mergeIncidentAsset = (current, candidate, incident) => {
  const nextStatus = assetMapStatus(candidate, incident);
  if (!current) {
    return {
      ...candidate,
      recovered: nextStatus === 'recovered',
      status: candidate.status || nextStatus,
      parliament: candidate.parliament || incident.parliament,
      groupId: candidate.groupId || candidate.group_id || incident.groupId,
      type: candidate.type || incident.type,
      typeLabel: candidate.typeLabel || incident.typeLabel,
      source: candidate.source || incident.source,
      incidentId: incident.id,
      incidentIds: [incident.id],
      warningTypes: mergeStringList(
        candidate.warningTypes,
        candidate.warningType,
        incident.warningTypes,
      ),
      sources: mergeStringList(
        candidate.sources,
        candidate.source,
        incident.sources,
        incident.source,
      ),
      types: mergeStringList(candidate.types, incident.types, incident.type),
      typeLabels: mergeStringList(candidate.typeLabels, incident.typeLabels, incident.typeLabel),
      recurrent: Boolean(candidate.recurrent || incident.recurrent),
      recurrenceCount:
        Math.max(Number(candidate.recurrenceCount) || 0, Number(incident.recurrenceCount) || 0) ||
        null,
    };
  }

  const currentStatus = assetMapStatus(current, incident);
  const currentSampleTime = timestampValue(current.sampledAt);
  const candidateSampleTime = timestampValue(candidate.sampledAt);
  const preferCandidate =
    (currentStatus === 'recovered' && nextStatus === 'affected') ||
    (currentStatus === nextStatus &&
      candidateSampleTime !== null &&
      (currentSampleTime === null || candidateSampleTime > currentSampleTime));
  const preferred = preferCandidate ? candidate : current;
  const fallback = preferCandidate ? current : candidate;
  const preferredHasExactPosition = hasExactAssetPosition(preferred);
  const fallbackHasExactPosition = hasExactAssetPosition(fallback);
  return {
    ...fallback,
    ...preferred,
    longitude: preferredHasExactPosition
      ? preferred.longitude
      : fallbackHasExactPosition
        ? fallback.longitude
        : preferred.longitude,
    latitude: preferredHasExactPosition
      ? preferred.latitude
      : fallbackHasExactPosition
        ? fallback.latitude
        : preferred.latitude,
    positionPrecision: preferredHasExactPosition
      ? positionPrecisionFor(preferred)
      : fallbackHasExactPosition
        ? positionPrecisionFor(fallback)
        : positionPrecisionFor(preferred),
    recovered: currentStatus === 'recovered' && nextStatus === 'recovered',
    status:
      currentStatus === 'affected' || nextStatus === 'affected'
        ? preferred.status || 'active'
        : preferred.status || 'resolved',
    parliament: preferred.parliament || fallback.parliament || incident.parliament,
    groupId:
      preferred.groupId ||
      preferred.group_id ||
      fallback.groupId ||
      fallback.group_id ||
      incident.groupId,
    type: preferred.type || fallback.type || incident.type,
    typeLabel: preferred.typeLabel || fallback.typeLabel || incident.typeLabel,
    source: preferred.source || fallback.source || incident.source,
    classificationAuthority:
      preferred.classificationAuthority ||
      fallback.classificationAuthority ||
      incident.classificationAuthority,
    ruleId: preferred.ruleId || fallback.ruleId || asArray(incident.ruleIds)[0] || null,
    lifecycleStatus: preferred.lifecycleStatus || fallback.lifecycleStatus || null,
    incidentId: preferCandidate ? incident.id : current.incidentId,
    sampledAt: latestTimestamp(current.sampledAt, candidate.sampledAt),
    power: preferred.power ?? fallback.power ?? null,
    voltage: preferred.voltage ?? fallback.voltage ?? null,
    incidentIds: mergeStringList(current.incidentIds, incident.id).sort(),
    warningTypes: mergeStringList(
      current.warningTypes,
      current.warningType,
      candidate.warningTypes,
      candidate.warningType,
      incident.warningTypes,
    ),
    sources: mergeStringList(
      current.sources,
      current.source,
      candidate.sources,
      candidate.source,
      incident.sources,
      incident.source,
    ),
    types: mergeStringList(current.types, candidate.types, incident.types, incident.type),
    typeLabels: mergeStringList(
      current.typeLabels,
      candidate.typeLabels,
      incident.typeLabels,
      incident.typeLabel,
    ),
    episodeCount:
      Math.max(Number(current.episodeCount) || 0, Number(candidate.episodeCount) || 0) || null,
    recoveredEpisodeCount:
      Math.max(
        Number(current.recoveredEpisodeCount) || 0,
        Number(candidate.recoveredEpisodeCount) || 0,
      ) || null,
    recoveryCount:
      Math.max(Number(current.recoveryCount) || 0, Number(candidate.recoveryCount) || 0) || null,
    windowEpisodeCount:
      Math.max(
        Number(current.windowEpisodeCount) || 0,
        Number(candidate.windowEpisodeCount) || 0,
      ) || null,
    recurrenceCount:
      Math.max(
        Number(current.recurrenceCount) || 0,
        Number(candidate.recurrenceCount) || 0,
        Number(incident.recurrenceCount) || 0,
      ) || null,
    recurrent: Boolean(current.recurrent || candidate.recurrent || incident.recurrent),
    scopeKey: current.scopeKey || candidate.scopeKey || incident.scopeKey || null,
    firstStartedAt: earliestTimestamp(current.firstStartedAt, candidate.firstStartedAt),
    currentStartedAt: latestTimestamp(current.currentStartedAt, candidate.currentStartedAt),
    lastStartedAt: latestTimestamp(current.lastStartedAt, candidate.lastStartedAt),
    lastRecoveredAt: latestTimestamp(current.lastRecoveredAt, candidate.lastRecoveredAt),
  };
};

/**
 * Collapse warning-type records into one operational area record so the map
 * and hierarchy do not show several overlapping centroids for the same group.
 */
export function consolidateIncidentGroups(incidents = []) {
  const groups = new Map();

  asArray(incidents).forEach((incident) => {
    const parliament = text(incident.parliament, 'Unknown parliament');
    const groupId = text(incident.groupId || incident.group_id, 'Ungrouped');
    const key = `${identity(parliament)}:${identity(groupId)}`;
    const current = groups.get(key) || {
      key,
      id: `group:${key}`,
      parliament,
      groupId,
      records: [],
      assetMap: new Map(),
      types: new Set(),
      typeLabels: new Set(),
      warningTypes: new Set(),
      sources: new Set(),
      classificationAuthorities: new Set(),
      ruleIds: new Set(),
      maintenanceMap: new Map(),
      affectedFallback: 0,
      recoveredFallback: 0,
      episodeCount: 0,
      recoveredEpisodeCount: 0,
      windowEpisodeCount: 0,
      recurrenceCount: 0,
      recurrent: false,
      firstStartedAt: null,
      currentStartedAt: null,
      lastStartedAt: null,
      lastRecoveredAt: null,
      latestAt: null,
    };

    current.records.push(incident);
    mergeStringList(incident.types, incident.type).forEach((value) => current.types.add(value));
    mergeStringList(incident.typeLabels, incident.typeLabel).forEach((value) =>
      current.typeLabels.add(value),
    );
    mergeStringList(incident.warningTypes).forEach((value) => current.warningTypes.add(value));
    mergeStringList(incident.sources, incident.source).forEach((value) =>
      current.sources.add(value),
    );
    mergeStringList(incident.classificationAuthority).forEach((value) =>
      current.classificationAuthorities.add(value),
    );
    mergeStringList(incident.ruleIds).forEach((value) => current.ruleIds.add(value));
    asArray(incident.maintenance).forEach((issue, index) => {
      const issueKey =
        text(issue.id || issue.issueId || issue.reference) ||
        `${text(issue.title || issue.type)}:${index}`;
      current.maintenanceMap.set(issueKey, issue);
    });

    asArray(incident.assets).forEach((asset) => {
      const assetKey = assetIdentityFor(asset);
      if (!assetKey || isPseudoAssetId(asset.id || asset.assetId || asset.asset_id)) return;
      current.assetMap.set(
        assetKey,
        mergeIncidentAsset(current.assetMap.get(assetKey), asset, incident),
      );
    });

    current.affectedFallback = Math.max(
      current.affectedFallback,
      Number(incident.affectedCount) || 0,
    );
    current.recoveredFallback = Math.max(
      current.recoveredFallback,
      Number(incident.recoveredCount) || 0,
    );
    current.episodeCount += Number(incident.episodeCount) || 0;
    current.recoveredEpisodeCount +=
      Number(incident.recoveredEpisodeCount ?? incident.recoveryCount) || 0;
    current.windowEpisodeCount = Math.max(
      current.windowEpisodeCount,
      Number(incident.windowEpisodeCount) || 0,
    );
    current.recurrenceCount = Math.max(
      current.recurrenceCount,
      Number(incident.recurrenceCount) || 0,
    );
    current.recurrent = Boolean(current.recurrent || incident.recurrent);
    current.firstStartedAt = earliestTimestamp(current.firstStartedAt, incident.firstStartedAt);
    current.currentStartedAt = latestTimestamp(current.currentStartedAt, incident.currentStartedAt);
    current.lastStartedAt = latestTimestamp(current.lastStartedAt, incident.lastStartedAt);
    current.lastRecoveredAt = latestTimestamp(current.lastRecoveredAt, incident.lastRecoveredAt);
    current.latestAt = latestTimestamp(current.latestAt, incident.latestAt);
    groups.set(key, current);
  });

  return [...groups.values()]
    .map((group) => {
      const assets = [...group.assetMap.values()].map((asset) => ({
        ...asset,
        incidentId: group.id,
        incidentIds: mergeStringList(asset.incidentIds, group.id).sort(),
      }));
      const recoveredAssetCount = assets.filter(
        (asset) => assetMapStatus(asset) === 'recovered',
      ).length;
      const affectedCount = Math.max(assets.length, group.affectedFallback);
      const recoveredCount = assets.length
        ? Math.min(affectedCount, Math.max(recoveredAssetCount, group.recoveredFallback))
        : Math.min(affectedCount, group.recoveredFallback);
      const remainingCount = Math.max(0, affectedCount - recoveredCount);
      const recoveredRecords = group.records.filter(
        (incident) => Number(incident.remainingCount) <= 0 || incident.state === 'recovered',
      );
      const hasOpenRecord = group.records.some(
        (incident) =>
          ['new', 'continuing', 'partially_recovered'].includes(incident.state) ||
          ['active', 'monitoring', 'acknowledged', 'open', 'fault'].includes(incident.status),
      );
      const state =
        remainingCount === 0 && !hasOpenRecord
          ? 'recovered'
          : recoveredCount > 0 || recoveredRecords.length > 0
            ? 'partially_recovered'
            : 'continuing';
      const locatedAssets = assets.filter(hasPosition);
      const coordinateRecords = group.records.filter(hasPosition);
      const locationCandidates = locatedAssets.length ? locatedAssets : coordinateRecords;
      const types = [...group.types];
      const typeLabels = [...group.typeLabels];
      const recurrenceCount =
        Math.max(group.recurrenceCount, group.windowEpisodeCount, group.episodeCount) || null;
      const recurrent = Boolean(group.recurrent || Number(recurrenceCount) >= 2);

      return {
        id: group.id,
        key: group.key,
        parliament: group.parliament,
        groupId: group.groupId,
        type: types.length === 1 ? types[0] : 'mixed',
        typeLabel: typeLabels.length === 1 ? typeLabels[0] : 'Multiple incident types',
        types,
        typeLabels,
        warningTypes: [...group.warningTypes],
        source: [...group.sources].join(', '),
        sources: [...group.sources],
        classificationAuthority:
          group.classificationAuthorities.size === 1
            ? [...group.classificationAuthorities][0]
            : 'mixed',
        ruleIds: [...group.ruleIds],
        severity: group.records.some((incident) => incident.severity === 'critical')
          ? 'critical'
          : group.records[0]?.severity || 'warning',
        color: state === 'recovered' ? '#22c55e' : group.records[0]?.color || '#ef4444',
        sourceStatus: mergeStringList(group.records.map((incident) => incident.sourceStatus)).join(
          ', ',
        ),
        state,
        status:
          state === 'recovered'
            ? 'recovered'
            : state === 'partially_recovered'
              ? 'monitoring'
              : 'active',
        affectedCount,
        recoveredCount,
        remainingCount,
        continuingCount: remainingCount,
        assetIds: assets.map((asset) => asset.id),
        assets,
        longitude: locationCandidates.length
          ? locationCandidates.reduce((sum, item) => sum + Number(item.longitude), 0) /
            locationCandidates.length
          : null,
        latitude: locationCandidates.length
          ? locationCandidates.reduce((sum, item) => sum + Number(item.latitude), 0) /
            locationCandidates.length
          : null,
        positionPrecision: locatedAssets.length ? 'asset_aggregate' : 'group_centroid',
        maintenance: [...group.maintenanceMap.values()],
        recoveryType: recoveredCount ? 'Alert resolution recorded during selected night' : null,
        recoveryConfidence: recoveredCount ? 'backend_status' : null,
        episodeCount: group.episodeCount || null,
        recoveredEpisodeCount: group.recoveredEpisodeCount || null,
        recoveryCount: group.recoveredEpisodeCount || null,
        windowEpisodeCount: group.windowEpisodeCount || null,
        recurrenceCount,
        recurrent,
        scopeKey: group.records.map((incident) => incident.scopeKey).find(Boolean) || null,
        firstStartedAt: group.firstStartedAt,
        currentStartedAt: group.currentStartedAt,
        lastStartedAt: group.lastStartedAt,
        lastRecoveredAt: group.lastRecoveredAt,
        latestAt: group.latestAt,
      };
    })
    .sort(
      (left, right) =>
        left.parliament.localeCompare(right.parliament) ||
        left.groupId.localeCompare(right.groupId),
    );
}

export function buildRecurringIncidentMapSnapshot(
  groupsResponse,
  resolveGroupPosition,
  maintenanceIssues = [],
) {
  return asArray(groupsResponse?.items || groupsResponse?.groups || groupsResponse)
    .map((source) => {
      const metadata = recurrenceMetadata(source);
      const recurrenceCount =
        firstNumber(
          metadata.windowEpisodeCount,
          source.window_episode_count,
          source.episodes_7d,
          metadata.episodeCount,
          source.total_episodes,
        ) || 0;
      if (recurrenceCount < 2) return null;

      const parliament = text(source.parliament || source.parlimen, 'Unknown parliament');
      const groupId = text(
        source.blackout_group || source.group_id || source.blackout_group_id,
        'Unknown group',
      );
      const scopeKey = text(metadata.scopeKey, `${identity(parliament)}:${identity(groupId)}`);
      const resolvedPosition = positionDetails(
        typeof resolveGroupPosition === 'function' ? resolveGroupPosition(source) : null,
        'group_centroid',
      );
      const sourcePosition = positionDetails(
        source,
        firstValue(
          source.positionPrecision,
          source.position_precision,
          source.locationPrecision,
          source.location_precision,
          'group_centroid',
        ),
      );
      const position = hasPosition(sourcePosition) ? sourcePosition : resolvedPosition;
      const sourceStatus = text(
        source.current_status || source.status,
        source.is_active ? 'active' : 'resolved',
      ).toLowerCase();
      const active = Boolean(booleanValue(source.is_active) ?? !isRecoveredStatus(sourceStatus));
      const affectedCount = Math.max(
        0,
        Number(source.affected_count ?? source.affectedCount ?? 0) || 0,
      );
      const remainingCount = active ? affectedCount : 0;
      const recoveredCount = active ? 0 : affectedCount;
      const incident = {
        id: `recurring:${scopeKey}`,
        key: `recurring:${scopeKey}`,
        parliament,
        groupId,
        type: 'blackout',
        typeLabel: 'Recurring blackout',
        types: ['blackout'],
        typeLabels: ['Recurring blackout'],
        severity: text(source.severity, 'critical'),
        sourceStatus,
        source: text(source.source, 'blackout_incident'),
        sources: mergeStringList(source.source),
        color: active ? '#8b5cf6' : '#22c55e',
        state: active ? 'continuing' : 'recovered',
        status: active ? 'active' : 'recovered',
        affectedCount,
        recoveredCount,
        remainingCount,
        continuingCount: remainingCount,
        assetIds: [],
        assets: [],
        longitude: position.longitude,
        latitude: position.latitude,
        positionPrecision: position.positionPrecision || 'group_centroid',
        recoveryType: active ? null : 'Recurring blackout recovered',
        recoveryConfidence: active ? null : 'backend_status',
        recurrent: true,
        recurrenceCount,
        episodeCount: metadata.episodeCount || recurrenceCount,
        recoveredEpisodeCount: metadata.recoveredEpisodeCount,
        recoveryCount: metadata.recoveryCount,
        windowEpisodeCount: metadata.windowEpisodeCount || recurrenceCount,
        scopeKey,
        firstStartedAt: metadata.firstStartedAt,
        currentStartedAt: metadata.currentStartedAt,
        lastStartedAt: metadata.lastStartedAt,
        lastRecoveredAt: metadata.lastRecoveredAt,
        latestAt: firstValue(
          source.last_activity_at,
          metadata.currentStartedAt,
          metadata.lastRecoveredAt,
          source.latest_at,
        ),
        warningTypes: ['BLACKOUT'],
        maintenance: [],
      };
      incident.maintenance = maintenanceIssues.filter((issue) =>
        maintenanceMatchesIncident(issue, incident),
      );
      return incident;
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        Number(right.recurrenceCount) - Number(left.recurrenceCount) ||
        String(right.latestAt || '').localeCompare(String(left.latestAt || '')) ||
        left.groupId.localeCompare(right.groupId),
    );
}

const incidentAreaHull = (coordinates, paddingMeters = 14) => {
  if (!coordinates.length) return null;
  const center = coordinates.reduce(
    (result, coordinate) => [
      result[0] + coordinate[0] / coordinates.length,
      result[1] + coordinate[1] / coordinates.length,
    ],
    [0, 0],
  );
  const longitudeScale = 111320 * Math.cos((center[1] * Math.PI) / 180);
  const latitudeScale = 111320;
  const localPoints = coordinates.flatMap(([longitude, latitude]) => {
    const x = (longitude - center[0]) * longitudeScale;
    const y = (latitude - center[1]) * latitudeScale;
    // Buffer every member lantern before taking the hull. This produces a
    // useful footprint even when a group has only one or two mapped assets.
    return Array.from({ length: 12 }, (_, index) => {
      const angle = (index / 12) * Math.PI * 2;
      return [x + Math.cos(angle) * paddingMeters, y + Math.sin(angle) * paddingMeters];
    });
  });
  const sorted = [...localPoints].sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const cross = (origin, left, right) =>
    (left[0] - origin[0]) * (right[1] - origin[1]) - (left[1] - origin[1]) * (right[0] - origin[0]);
  const half = (points) => {
    const result = [];
    points.forEach((point) => {
      while (result.length >= 2 && cross(result.at(-2), result.at(-1), point) <= 0) {
        result.pop();
      }
      result.push(point);
    });
    return result;
  };
  const hull = [...half(sorted).slice(0, -1), ...half([...sorted].reverse()).slice(0, -1)];
  if (hull.length < 3) return null;
  const ring = hull.map(([x, y]) => [
    center[0] + x / longitudeScale,
    center[1] + y / latitudeScale,
  ]);
  ring.push(ring[0]);
  return ring;
};

/**
 * Build a derived footprint for the currently selected incident group. This
 * is deliberately based only on exact lantern coordinates; a group centroid
 * must never be presented as if it were a surveyed operational boundary.
 */
export function incidentGroupAreaGeoJson(incidents = [], selectedIncidentId = null, scope = null) {
  const features = asArray(incidents).flatMap((incident) => {
    const selected = incident.id === selectedIncidentId;
    const scopedGroup = Boolean(
      scope?.groupId &&
        identity(incident.groupId) === identity(scope.groupId) &&
        (!scope.parliament || identity(incident.parliament) === identity(scope.parliament)),
    );
    if (!selected && !scopedGroup) return [];
    const coordinates = asArray(incident.assets)
      .filter(hasExactAssetPosition)
      .map((asset) => [Number(asset.longitude), Number(asset.latitude)]);
    const uniqueCoordinates = [
      ...new Map(
        coordinates.map((coordinate) => [
          `${coordinate[0].toFixed(7)}:${coordinate[1].toFixed(7)}`,
          coordinate,
        ]),
      ).values(),
    ];
    const ring = incidentAreaHull(uniqueCoordinates);
    if (!ring) return [];
    return [
      {
        type: 'Feature',
        id: `incident-area:${incident.id}`,
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: {
          incident_id: incident.id,
          parliament: incident.parliament,
          group_id: incident.groupId,
          map_status: incident.state === 'recovered' ? 'recovered' : 'affected',
          asset_count: uniqueCoordinates.length,
          selected,
        },
      },
    ];
  });
  return { type: 'FeatureCollection', features };
}

export function incidentMapGeoJson(incidents = [], selectedIncidentId = null, scope = null) {
  return {
    type: 'FeatureCollection',
    features: incidents.filter(hasPosition).map((incident) => {
      const remainingCount = Number(
        incident.remainingCount ??
          Number(incident.affectedCount || 0) - Number(incident.recoveredCount || 0),
      );
      const openGroup =
        remainingCount > 0 ||
        ['new', 'continuing', 'partially_recovered'].includes(incident.state) ||
        ['active', 'monitoring', 'acknowledged', 'open', 'fault'].includes(incident.status);
      const mapStatus = openGroup ? 'affected' : 'recovered';
      const statusCount =
        mapStatus === 'recovered'
          ? incident.recoveredCount || incident.affectedCount
          : remainingCount;
      const statusColor = mapStatus === 'recovered' ? '#10b981' : '#ef4444';
      const parliamentMatches =
        !scope?.parliament || identity(incident.parliament) === identity(scope.parliament);
      const groupMatches =
        !scope?.groupId || identity(incident.groupId) === identity(scope.groupId);
      const assetMatches =
        !scope?.assetId ||
        asArray(incident.assetIds).some((assetId) => identity(assetId) === identity(scope.assetId));
      const recurrenceCount = firstNumber(
        incident.recurrenceCount,
        incident.windowEpisodeCount,
        incident.episodeCount,
      );
      const recurrent = Boolean(incident.recurrent || Number(recurrenceCount) >= 2);
      const markerLabel = recurrent
        ? `${Math.max(2, Number(recurrenceCount) || 2)}×`
        : String(Math.max(0, Number(statusCount) || 0));
      return {
        type: 'Feature',
        id: incident.id,
        geometry: {
          type: 'Point',
          coordinates: [incident.longitude, incident.latitude],
        },
        properties: {
          incident_id: incident.id,
          marker_kind: 'incident_group',
          marker_label: markerLabel,
          open_group: openGroup ? 1 : 0,
          state: incident.state,
          map_status: mapStatus,
          status_count: statusCount,
          status: incident.status,
          type: incident.type,
          type_label: incident.typeLabel,
          latest_at: incident.latestAt || null,
          source: incident.source || asArray(incident.sources).join(', ') || null,
          classification_authority: incident.classificationAuthority || null,
          rule_ids: asArray(incident.ruleIds).join(', '),
          group_id: incident.groupId,
          parliament: incident.parliament,
          affected_count: incident.affectedCount,
          recovered_count: incident.recoveredCount,
          remaining_count: remainingCount,
          maintenance_count: asArray(incident.maintenance).length,
          selected: incident.id === selectedIncidentId,
          scope_match: parliamentMatches && groupMatches && assetMatches,
          scope_active: Boolean(scope?.parliament || scope?.groupId || scope?.assetId),
          recurrent,
          recurrence_count: recurrenceCount,
          episode_count: incident.episodeCount ?? null,
          recovered_episode_count: incident.recoveredEpisodeCount ?? incident.recoveryCount ?? null,
          recovery_count: incident.recoveryCount ?? incident.recoveredEpisodeCount ?? null,
          window_episode_count: incident.windowEpisodeCount ?? null,
          scope_key: incident.scopeKey || null,
          first_started_at: incident.firstStartedAt || null,
          current_started_at: incident.currentStartedAt || null,
          last_started_at: incident.lastStartedAt || null,
          last_recovered_at: incident.lastRecoveredAt || null,
          has_mapped_assets: asArray(incident.assets).some(hasExactAssetPosition),
          color: statusColor,
          issue_color: incident.color,
        },
      };
    }),
  };
}

const assetFeatureId = (assetId) => `incident-asset:${identity(assetId)}`;

export function resolveFaultDomain(asset = {}) {
  const ruleId = String(asset.ruleId || '').toUpperCase();
  if (ruleId === 'R04') return 'day_burner';
  if (ruleId === 'R08' || ruleId === 'R09') return 'lantern_fault';
  if (['R10', 'R11', 'R12', 'R13', 'R15'].includes(ruleId)) return 'supply_fault';
  if (ruleId === 'R16') return 'incomplete_telemetry';
  if (['R06', 'R17', 'R20'].includes(ruleId)) return 'node_fault';
  if (['R05', 'R07', 'R19'].includes(ruleId)) return 'sensor_fault';

  const combinedText = [
    asset.warningType,
    asset.warning_type,
    asset.type,
    asset.type_label,
    asset.typeLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  const parsed = parseAndFormatV2Rules(combinedText);
  if (parsed.primaryRule) {
    const primaryId = parsed.primaryRule.ruleId;
    if (primaryId === 'R04') return 'day_burner';
    if (primaryId === 'R08' || primaryId === 'R09') return 'lantern_fault';
    if (['R10', 'R11', 'R12', 'R13', 'R15'].includes(primaryId)) return 'supply_fault';
    if (primaryId === 'R16') return 'incomplete_telemetry';
    if (['R06', 'R17', 'R20'].includes(primaryId)) return 'node_fault';
    if (['R05', 'R07', 'R19'].includes(primaryId)) return 'sensor_fault';
  }

  const type = String(asset.type || '').toLowerCase();
  const warning = String(asset.warningType || '').toLowerCase();
  if (type.includes('day') || warning.includes('turn off') || warning.includes('day'))
    return 'day_burner';
  if (
    type.includes('lamp') ||
    type.includes('lantern') ||
    warning.includes('lantern') ||
    warning.includes('lamp') ||
    warning.includes('turn on')
  )
    return 'lantern_fault';
  if (
    type.includes('supply') ||
    type.includes('voltage') ||
    type.includes('power') ||
    warning.includes('voltage') ||
    warning.includes('power')
  )
    return 'supply_fault';
  if (
    type.includes('node') ||
    warning.includes('node') ||
    warning.includes('gps') ||
    warning.includes('kwh')
  )
    return 'node_fault';
  if (type.includes('sensor') || warning.includes('sensor') || warning.includes('zcd'))
    return 'sensor_fault';

  return 'default';
}

export function resolveFaultIconKey(asset = {}, mapStatus = 'affected') {
  if (mapStatus === 'recovered') return 'incident-lantern-recovered';
  const domain = resolveFaultDomain(asset);
  if (domain === 'day_burner') return 'incident-lantern-day-burner';
  if (domain === 'lantern_fault') return 'incident-lantern-lantern-fault';
  if (domain === 'supply_fault') return 'incident-lantern-supply-fault';
  if (domain === 'node_fault') return 'incident-lantern-node-fault';
  if (domain === 'sensor_fault') return 'incident-lantern-sensor-fault';
  return 'incident-lantern-default';
}

/**
 * Build the zoomed-in incident lantern layer. Assets are flattened across
 * incidents and keyed by their normalized device identity; a live observation
 * always wins over a recovered copy of the same lantern.
 */
export function incidentAssetMapGeoJson(incidents = [], selectedAssetId = null, scope = null) {
  const assetsByIdentity = new Map();

  asArray(incidents).forEach((incident) => {
    asArray(incident.assets).forEach((asset) => {
      if (!hasExactAssetPosition(asset)) return;
      const assetKey = assetIdentityFor(asset);
      if (!assetKey) return;
      assetsByIdentity.set(
        assetKey,
        mergeIncidentAsset(assetsByIdentity.get(assetKey), asset, incident),
      );
    });
  });

  const features = [...assetsByIdentity.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([assetKey, asset]) => {
      const assetId = text(asset.id || asset.assetId || asset.asset_id, assetKey);
      const parliament = text(asset.parliament, 'Unknown parliament');
      const groupId = text(asset.groupId || asset.group_id, 'Ungrouped');
      const incidentId = asset.incidentId || asArray(asset.incidentIds)[0] || null;
      const warningTypes = mergeStringList(asset.warningTypes, asset.warningType);
      const types = mergeStringList(asset.types, asset.type);
      const sources = mergeStringList(asset.sources, asset.source);
      const mapStatus = assetMapStatus(asset);
      const parliamentMatches =
        !scope?.parliament || identity(parliament) === identity(scope.parliament);
      const groupMatches = !scope?.groupId || identity(groupId) === identity(scope.groupId);
      const assetMatches = !scope?.assetId || assetKey === identity(scope.assetId);
      const selected = assetKey === identity(selectedAssetId);
      const scopeActive = Boolean(scope?.parliament || scope?.groupId || scope?.assetId);
      const recurrenceCount = firstNumber(
        asset.recurrenceCount,
        asset.windowEpisodeCount,
        asset.episodeCount,
      );

      const faultDomain = resolveFaultDomain(asset);
      const iconKey = resolveFaultIconKey(asset, mapStatus);

      return {
        type: 'Feature',
        id: assetFeatureId(assetId),
        geometry: {
          type: 'Point',
          coordinates: [Number(asset.longitude), Number(asset.latitude)],
        },
        properties: {
          marker_kind: 'incident_lantern',
          incident_id: incidentId,
          incident_ids: asArray(asset.incidentIds).join(','),
          asset_id: assetId,
          warning_type: warningTypes.join(' · ') || null,
          warning_types: warningTypes.join(' · ') || null,
          map_status: mapStatus,
          fault_domain: faultDomain,
          icon_key: iconKey,
          selected,
          scope_match: parliamentMatches && groupMatches && assetMatches,
          scope_active: scopeActive,
          state: asset.state || (mapStatus === 'recovered' ? 'recovered' : 'affected'),
          status: asset.status || (mapStatus === 'recovered' ? 'resolved' : 'active'),
          sampled_at: asset.sampledAt || null,
          voltage: asset.voltage ?? null,
          power: asset.power ?? null,
          parliament,
          group_id: groupId,
          type: types.join(' · ') || null,
          type_label: mergeStringList(asset.typeLabels).join(' · ') || null,
          source: sources.join(', ') || null,
          classification_authority: asset.classificationAuthority || null,
          rule_id: asset.ruleId || null,
          lifecycle_status: asset.lifecycleStatus || null,
          recurrent: Boolean(asset.recurrent || Number(recurrenceCount) >= 2),
          recurrence_count: recurrenceCount,
          episode_count: asset.episodeCount ?? null,
          recovered_episode_count: asset.recoveredEpisodeCount ?? asset.recoveryCount ?? null,
          recovery_count: asset.recoveryCount ?? asset.recoveredEpisodeCount ?? null,
          window_episode_count: asset.windowEpisodeCount ?? null,
          scope_key: asset.scopeKey || null,
          first_started_at: asset.firstStartedAt || null,
          current_started_at: asset.currentStartedAt || null,
          last_started_at: asset.lastStartedAt || null,
          last_recovered_at: asset.lastRecoveredAt || null,
          position_precision: positionPrecisionFor(asset) || 'asset',
        },
      };
    });

  return { type: 'FeatureCollection', features };
}

export function previousHistoricalSlot(date, hour) {
  const safeHour = Math.max(0, Math.min(23, Number(hour) || 0));
  if (safeHour > 0) return { date, hour: safeHour - 1 };
  const [year, month, day] = String(date || '')
    .split('-')
    .map(Number);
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
  })
    .formatToParts(now)
    .reduce((result, part) => {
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
