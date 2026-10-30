const normalized = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase();

const valuesFrom = (item = {}) => {
  const raw = item.raw && typeof item.raw === 'object' ? item.raw : {};
  const payload =
    item.latest_payload && typeof item.latest_payload === 'object'
      ? item.latest_payload
      : raw.latest_payload && typeof raw.latest_payload === 'object'
        ? raw.latest_payload
        : {};
  return { raw, payload };
};

export function isBlackoutGroupAlert(item = {}) {
  const { raw, payload } = valuesFrom(item);
  const identity = [
    item.type,
    item.event,
    item.event_code,
    item.event_name,
    item.title,
    item.alert_key,
    raw.type,
    raw.event,
    raw.alert_key,
    payload.type,
    payload.event,
    payload.event_code,
  ]
    .map(normalized)
    .join(' ');
  const groupId =
    item.group_id ||
    item.target?.group_id ||
    payload.group_id ||
    payload.zone_name ||
    raw.group_id ||
    raw.target?.group_id;

  return Boolean(groupId && identity.includes('blackout'));
}

export function isSelmosIndividualAlert(item = {}) {
  if (isBlackoutGroupAlert(item)) return false;

  const { raw, payload } = valuesFrom(item);
  const sourceIdentity = [
    item.source,
    item.source_system,
    item.provider,
    item.alert_key,
    raw.source,
    raw.source_system,
    raw.provider,
    raw.alert_key,
    payload.source,
    payload.source_system,
    payload.provider,
  ]
    .map(normalized)
    .join(' ');
  const target = item.target || raw.target || {};
  const hasDeviceIdentity = Boolean(
    item.lantern_id ||
      item.node_id ||
      item.eui64 ||
      item.ftd_eui64 ||
      target.lantern_id ||
      target.node_id ||
      target.eui64 ||
      raw.lantern_id ||
      raw.node_id ||
      raw.eui64,
  );

  return hasDeviceIdentity && sourceIdentity.includes('selmos');
}

export function isPoleLeaningSignal(item = {}) {
  const { raw, payload } = valuesFrom(item);
  const identity = [
    item.event_code,
    item.event_name,
    item.title,
    item.type,
    raw.event_code,
    raw.event_name,
    payload.event_code,
    payload.event_name,
  ].map(normalized);
  return identity.includes('t1') || identity.some((value) => value.includes('pole_leaning'));
}

export function isStructuralMaintenanceAlert(item = {}) {
  const { raw, payload } = valuesFrom(item);
  const identity = [
    item.event_code,
    item.event_name,
    item.title,
    raw.event_code,
    raw.event_name,
    payload.event_code,
    payload.event_name,
  ].map(normalized);
  const status = normalized(item.status || raw.status);
  const state = normalized(item.state || raw.state || payload.state);
  const alertRequired = item.alert_required ?? raw.alert_required ?? payload.alert_required;
  const isStructural =
    identity.includes('t1') ||
    identity.includes('t4') ||
    identity.some((value) => value.includes('pole_leaning') || value.includes('vibration'));

  return (
    isStructural &&
    ['active', 'acknowledged'].includes(status || 'active') &&
    state !== 'cleared' &&
    state !== 'resolved' &&
    alertRequired !== false
  );
}

export const maintenanceSignalSeverity = (item = {}) =>
  isPoleLeaningSignal(item) ? 'critical' : normalized(item.severity || item.raw?.severity);

export const canCreateIncidentTicket = (item = {}) =>
  isBlackoutGroupAlert(item) || isStructuralMaintenanceAlert(item);
