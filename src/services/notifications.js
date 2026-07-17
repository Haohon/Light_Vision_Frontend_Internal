import { asArray } from '../api/client';
import { listAlerts, listEvents } from '../api/alerts';
import { subscribeSocketEvents } from '../api/socket';
import { queryClient } from '../query/queryClient';
import { queryKeys } from '../query/queryKeys';

const READ_KEY = 's5.notification.read.v1';
const MAX_ITEMS = 300;

let alerts = [];
let events = [];
let loading = false;
let error = null;
let booted = false;
let socketCleanup = null;
let readRecords = readStoredRecords();
const listeners = new Set();

function readStoredRecords() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(READ_KEY) || '{}');
    if (Array.isArray(parsed)) {
      const migratedAt = new Date().toISOString();
      return Object.fromEntries(parsed.filter(Boolean).map((key) => [key, migratedAt]));
    }
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistReadRecords() {
  window.localStorage.setItem(READ_KEY, JSON.stringify(readRecords));
}

const text = (value, fallback = '') => {
  const result = String(value ?? '').trim();
  return result || fallback;
};

const titleize = (value) => text(value, 'Notification')
  .replace(/[_-]+/g, ' ')
  .replace(/\s+/g, ' ')
  .replace(/\b\w/g, (character) => character.toUpperCase());

const normalizeSeverity = (value) => {
  const severity = text(value, 'info').toLowerCase();
  if (['critical', 'error', 'danger', 'high'].includes(severity)) return 'critical';
  if (['warning', 'warn', 'medium'].includes(severity)) return 'warning';
  return 'info';
};

const validDate = (...values) => {
  for (const value of values) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
};

const timestamp = (value) => {
  const result = new Date(value).getTime();
  return Number.isNaN(result) ? 0 : result;
};

const targetFrom = (raw = {}) => {
  const source = { ...(raw.details || {}), ...(raw.scope || {}), ...(raw.meta || {}), ...(raw.target || {}), ...raw };
  return {
    node_id: source.node_id || null,
    eui64: source.eui64 || source.ftd_eui64 || null,
    lantern_id: source.lantern_id || null,
    otbr_id: source.otbr_id || source.parent_otbr_id || null,
    group_id: source.group_id || null,
  };
};

const targetLabel = (target = {}) => (
  target.lantern_id || target.node_id || target.eui64 || target.otbr_id || target.group_id || 'System'
);

const inferSeverity = (raw = {}) => {
  const value = `${raw.severity || ''} ${raw.status || ''} ${raw.state || ''} ${raw.type || ''} ${raw.event || ''}`.toLowerCase();
  if (raw.alert_required || value.includes('critical') || value.includes('alarm') || value.includes('fault')) return 'critical';
  if (value.includes('warn') || value.includes('fail') || value.includes('offline') || value.includes('detach')) return 'warning';
  return 'info';
};

const stableKey = (kind, raw, createdAt) => {
  if (kind === 'alert' && raw.alert_key) return `alert:${raw.alert_key}`;
  if (raw.id !== null && raw.id !== undefined) return `${kind}:${raw.id}`;
  const target = targetFrom(raw);
  return `${kind}:${raw.type || raw.event || 'notification'}:${targetLabel(target)}:${createdAt}`;
};

const alertTimestamp = (raw, fallback) => validDate(
  raw.last_seen_at,
  raw.lastSeenAt,
  raw.updatedAt,
  raw.updated_at,
  raw.createdAt,
  raw.created_at,
  fallback
);

const isAlertRead = (key, raw, latestAt) => {
  if (raw.status === 'resolved' || raw.status === 'acknowledged' || raw.acknowledged_at) return true;
  return Boolean(readRecords[key] && timestamp(readRecords[key]) >= timestamp(latestAt));
};

export function normalizeAlert(raw = {}, source = 'api') {
  const createdAt = validDate(raw.last_seen_at, raw.lastSeenAt, raw.createdAt, raw.created_at, raw.timestamp);
  const key = stableKey('alert', raw, createdAt);
  const latestAt = alertTimestamp(raw, createdAt);
  const type = text(raw.type || raw.event, 'alert');
  return {
    ...raw,
    key,
    kind: 'alert',
    type,
    severity: normalizeSeverity(raw.severity || inferSeverity(raw)),
    status: raw.status || 'active',
    title: text(raw.title || raw.event_name || raw.event_code, titleize(type)),
    message: text(raw.message || raw.reason || raw.event_name, titleize(type)),
    target: targetFrom(raw),
    createdAt,
    source,
    raw: raw.raw || raw,
    read: isAlertRead(key, raw, latestAt),
  };
}

export function normalizeEvent(raw = {}, source = 'api') {
  const merged = { ...(raw.details || {}), ...raw };
  const createdAt = validDate(raw.createdAt, raw.created_at, raw.timestamp, raw.received_at, raw.server_received_at);
  const type = text(raw.type || raw.event || raw.details?.type || raw.details?.event, 'event');
  return {
    ...merged,
    key: stableKey('event', merged, createdAt),
    kind: 'event',
    type,
    severity: normalizeSeverity(raw.severity || raw.details?.severity || inferSeverity(merged)),
    title: text(raw.title || raw.event_name || raw.event_code, titleize(type)),
    message: text(raw.message || raw.reason || raw.event_name, titleize(type)),
    target: targetFrom(merged),
    createdAt,
    source: raw.source || raw.details?.source || source,
    raw: raw.raw || raw,
    read: true,
  };
}

const newest = (items) => [...items]
  .sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt))
  .slice(0, MAX_ITEMS);

const upsert = (items, item) => {
  const byKey = new Map(items.map((entry) => [entry.key, entry]));
  byKey.set(item.key, { ...(byKey.get(item.key) || {}), ...item });
  return newest([...byKey.values()]);
};

function bindSocket() {
  if (socketCleanup) return;
  socketCleanup = subscribeSocketEvents({
    device_alert_update: (payload) => {
      const item = normalizeAlert(payload, 'device_alert_update');
      alerts = item.status === 'resolved'
        ? alerts.filter((alert) => alert.key !== item.key)
        : upsert(alerts, item);
      emit();
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all });
    },
    device_alert_resolved: (payload) => {
      const item = normalizeAlert({ ...payload, status: 'resolved' }, 'device_alert_resolved');
      alerts = alerts.filter((alert) => alert.key !== item.key);
      emit();
      queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all });
    },
    device_event_update: (payload) => {
      events = upsert(events, normalizeEvent(payload, 'device_event_update'));
      emit();
      queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
    snode_tilt_alarm_update: (payload) => {
      events = upsert(events, normalizeEvent(payload, 'snode_tilt_alarm_update'));
      emit();
      queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
    commission_status_update: (payload) => {
      events = upsert(events, normalizeEvent(payload, 'commission_status_update'));
      emit();
      queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

export function getNotificationSnapshot() {
  const activeAlerts = alerts
    .filter((item) => item.status !== 'resolved')
    .map((item) => ({ ...item, read: isAlertRead(item.key, item, alertTimestamp(item, item.createdAt)) }));
  const viewEvents = events.map((item) => ({ ...item, read: true }));
  const items = newest([...activeAlerts, ...viewEvents]);
  return {
    activeAlerts,
    events: viewEvents,
    items,
    loading,
    error,
    stats: {
      total: items.length,
      unreadAlerts: activeAlerts.filter((item) => item.status === 'active' && !item.read).length,
      alerts: activeAlerts.length,
      events: viewEvents.length,
      critical: activeAlerts.filter((item) => item.severity === 'critical').length,
      warning: activeAlerts.filter((item) => item.severity === 'warning').length,
      latest: items[0] || null,
    },
  };
}

function emit() {
  const snapshot = getNotificationSnapshot();
  listeners.forEach((listener) => listener(snapshot));
}

export async function loadNotifications({ force = false } = {}) {
  if (loading || (booted && !force)) return getNotificationSnapshot();
  loading = true;
  error = null;
  emit();
  try {
    const [alertResponse, eventResponse] = await Promise.all([
      listAlerts({ limit: 100 }),
      listEvents({ limit: 100 }),
    ]);
    alerts = newest(asArray(alertResponse).map((item) => normalizeAlert(item)));
    events = newest(asArray(eventResponse).map((item) => normalizeEvent(item)));
    booted = true;
  } catch (requestError) {
    error = requestError?.body?.error || requestError?.message || 'Failed to load notifications';
  } finally {
    loading = false;
    bindSocket();
    emit();
  }
  return getNotificationSnapshot();
}

export function subscribeNotifications(listener) {
  listeners.add(listener);
  listener(getNotificationSnapshot());
  loadNotifications();
  return () => listeners.delete(listener);
}

export function markNotificationRead(key) {
  if (!key) return;
  const item = alerts.find((alert) => alert.key === key);
  readRecords[key] = alertTimestamp(item || {}, new Date().toISOString());
  persistReadRecords();
  emit();
}

export function markAllNotificationsRead() {
  const now = new Date().toISOString();
  alerts.forEach((item) => {
    readRecords[item.key] = alertTimestamp(item, now);
  });
  persistReadRecords();
  emit();
}
