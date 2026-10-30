import { isHiddenDiagnosticAlert } from '../utils/mapAudience.js';
import { asArray } from '../api/client';
import {
  createIssueFromAlert,
  createIssueFromDerivedBlackout,
  listBlackoutIncidentGroups,
  listAlerts,
  listEvents,
} from '../api/alerts';
import { getLanternOverview } from '../api/analytics';
import {
  fetchLiveMapOverview,
  LIVE_MAP_OVERVIEW_PARAMS,
} from '../features/map/liveMapOverviewQuery';
import { subscribeSocketEvents } from '../api/socket';
import { queryClient } from '../query/queryClient';
import { queryKeys } from '../query/queryKeys';
import { deriveFreshBlackoutGroups } from '../features/notifications/notificationHierarchy';
import { normalizeLanternOverview } from '../features/map/mapData';
import {
  isSelmosIndividualAlert,
  isStructuralMaintenanceAlert,
  maintenanceSignalSeverity,
} from '../features/notifications/notificationPolicy';

const READ_KEY = 's5.notification.read.v1';
const MAX_ITEMS = 300;
const NOTIFICATION_ALERT_PARAMS = { event_code: '', severity: '', eui64: '', limit: 100 };
const NOTIFICATION_EVENT_PARAMS = {
  event_code: '',
  severity: '',
  state: '',
  eui64: '',
  date_from: '',
  date_to: '',
  limit: 100,
};
const BLACKOUT_INCIDENT_PARAMS = {
  view: 'active',
  page: 1,
  limit: 100,
  source: 'streetlight_v2',
};

let alerts = [];
let events = [];
let derivedAlerts = [];
let operationalOverview = {};
let blackoutIncidents = [];
let loading = false;
let error = null;
let booted = false;
let socketCleanup = null;
let refreshTimer = null;
let visibilityCleanup = null;
const SOCKET_QUERY_REFRESH_INTERVAL_MS = 10_000;
const socketQueryRefreshTimers = new Map();
const socketQueryLastRefreshedAt = new Map();
let readRecords = readStoredRecords();
const listeners = new Set();
const automatedTicketKeys = new Set();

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

const titleize = (value) =>
  text(value, 'Notification')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());

const normalizeSeverity = (value) => {
  const severity = text(value, 'info').toLowerCase();
  if (['critical', 'error', 'danger', 'high'].includes(severity)) return 'critical';
  if (['warning', 'warn', 'medium'].includes(severity)) return 'warning';
  return 'info';
};

const sanitizeTimestamp = (value) => {
  if (!value) return null;
  let timeMs = NaN;
  if (typeof value === 'number') {
    timeMs = value < 10000000000 ? value * 1000 : value;
  } else {
    timeMs = new Date(value).getTime();
  }
  if (Number.isNaN(timeMs)) return null;
  // Guard against future clock skew from edge node hardware RTC desynchronization
  const now = Date.now();
  if (timeMs > now + 60_000) {
    return new Date(now).toISOString();
  }
  return new Date(timeMs).toISOString();
};

const validDate = (...values) => {
  for (const value of values) {
    const sanitized = sanitizeTimestamp(value);
    if (sanitized) return sanitized;
  }
  return new Date().toISOString();
};

const timestamp = (value) => {
  if (!value) return 0;
  const timeMs = new Date(value).getTime();
  if (Number.isNaN(timeMs)) return 0;
  return Math.min(timeMs, Date.now());
};

const targetFrom = (raw = {}) => {
  const source = {
    ...(raw.details || {}),
    ...(raw.scope || {}),
    ...(raw.meta || {}),
    ...(raw.latest_payload || {}),
    ...(raw.target || {}),
    ...raw,
  };
  return {
    node_id: source.node_id || null,
    eui64: source.eui64 || source.ftd_eui64 || null,
    lantern_id: source.lantern_id || null,
    otbr_id: source.otbr_id || source.parent_otbr_id || null,
    group_id:
      source.group_id || source.zone_name || source.blackout_group_id || source.jalan || null,
    parlimen: source.parlimen || source.parliament || null,
    jalan: source.jalan || source.road_name || null,
  };
};

const targetLabel = (target = {}) =>
  target.lantern_id ||
  target.node_id ||
  target.eui64 ||
  target.otbr_id ||
  target.group_id ||
  'System';

const notificationScopePart = (value) =>
  text(value)
    .toUpperCase()
    .replace(/^PARLIMEN\s+/, '')
    .replace(/[^A-Z0-9]+/g, '');

const isBlackoutNotification = (item = {}) => {
  const identity = `${item.type || ''} ${item.event || ''} ${item.event_code || ''}`.toLowerCase();
  return identity.includes('blackout') || identity.includes('bo-01');
};

const matchesFreshBlackout = (item = {}) => {
  if (!isBlackoutNotification(item)) return true;
  const target = targetFrom(item);
  const itemGroup = notificationScopePart(target.group_id);
  const itemParliament = notificationScopePart(target.parlimen);
  if (!itemGroup) return false;
  return derivedAlerts.some((fresh) => {
    const freshTarget = targetFrom(fresh);
    const freshGroup = notificationScopePart(freshTarget.group_id);
    const freshParliament = notificationScopePart(freshTarget.parlimen);
    return (
      freshGroup === itemGroup &&
      (!itemParliament || !freshParliament || itemParliament === freshParliament)
    );
  });
};

const inferSeverity = (raw = {}) => {
  const value =
    `${raw.severity || ''} ${raw.status || ''} ${raw.state || ''} ${raw.type || ''} ${raw.event || ''}`.toLowerCase();
  if (
    raw.alert_required ||
    value.includes('critical') ||
    value.includes('alarm') ||
    value.includes('fault')
  )
    return 'critical';
  if (
    value.includes('warn') ||
    value.includes('fail') ||
    value.includes('offline') ||
    value.includes('detach')
  )
    return 'warning';
  return 'info';
};

const stableKey = (kind, raw, createdAt) => {
  if (kind === 'alert' && raw.alert_key) return `alert:${raw.alert_key}`;
  if (raw.id !== null && raw.id !== undefined) return `${kind}:${raw.id}`;
  const target = targetFrom(raw);
  return `${kind}:${raw.type || raw.event || 'notification'}:${targetLabel(target)}:${createdAt}`;
};

const alertTimestamp = (raw, fallback) =>
  validDate(
    raw.last_seen_at,
    raw.lastSeenAt,
    raw.updatedAt,
    raw.updated_at,
    raw.createdAt,
    raw.created_at,
    fallback,
  );

const isAlertRead = (key, raw, latestAt) => {
  if (raw.status === 'resolved' || raw.status === 'acknowledged' || raw.acknowledged_at)
    return true;
  return Boolean(readRecords[key] && timestamp(readRecords[key]) >= timestamp(latestAt));
};

const buildBlackoutGroupAlerts = (overviewPayload = {}) => {
  return deriveFreshBlackoutGroups(overviewPayload).map((group) => {
    const groupName = text(group.name, 'Unassigned group');
    const parlimen = text(group.parlimen, 'Unknown parliament');
    const total = Number(group.total || 0);
    const affected = Number(group.affected || 0);
    const latestAt = validDate(group.latestAt, overviewPayload.summary?.evaluated_at);
    const percent = total > 0 ? Math.round((affected / total) * 100) : 0;
    const affectedLanternIds = group.lanterns.map((lantern) => lantern.id).filter(Boolean);

    return normalizeAlert(
      {
        id: null,
        alert_key: `derived:blackout-group:${parlimen}:${groupName}`,
        type: 'blackout_group',
        event: 'blackout_group',
        event_code: 'BO-01',
        severity: 'critical',
        status: 'active',
        title: `Blackout Group: ${groupName}`,
        message: `${parlimen} · ${affected}/${total} issue · ${percent}% affected · largest continuous cluster ${group.largestCluster}`,
        group_id: groupName,
        parlimen,
        jalan: group.jalan || null,
        count: affected,
        total,
        blackout: 1,
        blackout_affected_count: affected,
        blackout_required_count: total,
        blackout_largest_continuous_cluster: group.largestCluster,
        first_seen_at: validDate(
          group.first_started_at,
          group.started_at,
          group.createdAt,
          group.latestAt,
        ),
        last_seen_at: latestAt,
        latest_payload: {
          ...group.raw,
          affected_count: affected,
          denominator_count: total,
          affected_lantern_ids: affectedLanternIds,
          evaluated_at: overviewPayload.summary?.evaluated_at || latestAt,
        },
      },
      'live_blackout_overview',
    );
  });
};

const autoCreateBlackoutTickets = async (blackoutAlerts = []) => {
  const pending = blackoutAlerts
    .filter((alert) => alert.group_id && alert.parlimen)
    .filter((alert) => !automatedTicketKeys.has(alert.alert_key))
    .map(async (alert) => {
      automatedTicketKeys.add(alert.alert_key);
      try {
        await createIssueFromDerivedBlackout({
          source: 'selmos_blackout_automation',
          parlimen: alert.parlimen,
          group_id: alert.group_id,
          affected_count: alert.blackout_affected_count || alert.count,
          required_count: alert.blackout_required_count,
          total: alert.total,
          affected_lantern_ids: alert.latest_payload?.affected_lantern_ids,
        });
      } catch (requestError) {
        automatedTicketKeys.delete(alert.alert_key);
        // Notification loading must remain available if ticket automation is
        // temporarily unavailable. A later refresh will retry the idempotent
        // blackout-group request.
        return requestError;
      }
      return null;
    });

  if (!pending.length) return;
  await Promise.all(pending);
  queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
};

const autoCreateStructuralTickets = async (deviceAlerts = []) => {
  const pending = deviceAlerts
    .filter((alert) => alert.id && isStructuralMaintenanceAlert(alert))
    .map((alert) => ({
      alert,
      key: `structural:${alert.id}:${alert.latest_event_id || alert.last_seen_at || alert.updatedAt || 'active'}`,
    }))
    .filter(({ key }) => !automatedTicketKeys.has(key))
    .map(async ({ alert, key }) => {
      automatedTicketKeys.add(key);
      try {
        await createIssueFromAlert(alert.id);
      } catch (requestError) {
        automatedTicketKeys.delete(key);
        return requestError;
      }
      return null;
    });

  if (!pending.length) return;
  await Promise.all(pending);
  queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
};

const structuralIdentity = (item = {}) => ({
  code: text(item.event_code || item.raw?.event_code).toUpperCase(),
  device: text(
    item.eui64 ||
      item.ftd_eui64 ||
      item.node_id ||
      item.target?.eui64 ||
      item.target?.node_id ||
      item.raw?.eui64,
  ).toUpperCase(),
});

const autoCreateTicketsFromStructuralEvents = async (deviceEvents = [], deviceAlerts = []) => {
  const latestActiveEpisodes = new Map();
  deviceEvents.forEach((event) => {
    if (!isStructuralMaintenanceAlert(event)) return;
    const identity = structuralIdentity(event);
    if (!identity.code || !identity.device) return;
    const key = `${identity.device}:${identity.code}`;
    if (!latestActiveEpisodes.has(key)) latestActiveEpisodes.set(key, event);
  });

  const pending = [...latestActiveEpisodes.values()]
    .map((event) => {
      const identity = structuralIdentity(event);
      const alert = deviceAlerts.find((candidate) => {
        const candidateIdentity = structuralIdentity(candidate);
        return (
          candidateIdentity.code === identity.code && candidateIdentity.device === identity.device
        );
      });
      return {
        alert,
        event,
        coveredByActiveAlert: alert ? isStructuralMaintenanceAlert(alert) : false,
        key: `structural-event:${event.id || event.msg_id || event.createdAt || event.created_at}`,
      };
    })
    .filter(
      ({ alert, coveredByActiveAlert, key }) =>
        alert?.id && !coveredByActiveAlert && !automatedTicketKeys.has(key),
    )
    .map(async ({ alert, key }) => {
      automatedTicketKeys.add(key);
      try {
        await createIssueFromAlert(alert.id);
      } catch (requestError) {
        automatedTicketKeys.delete(key);
        return requestError;
      }
      return null;
    });

  if (!pending.length) return;
  await Promise.all(pending);
  queryClient.invalidateQueries({ queryKey: queryKeys.maintenance.all });
};

export function normalizeAlert(raw = {}, source = 'api') {
  const createdAt = validDate(
    raw.first_seen_at,
    raw.first_seen,
    raw.firstSeenAt,
    raw.started_at,
    raw.created_at,
    raw.createdAt,
    raw.timestamp,
    raw.last_seen_at,
    raw.lastSeenAt,
    raw.updatedAt,
    raw.updated_at,
  );
  const key = stableKey('alert', raw, createdAt);
  const latestAt = alertTimestamp(raw, createdAt);
  const type = text(raw.type || raw.event, 'alert');
  return {
    ...raw,
    key,
    kind: 'alert',
    type,
    severity: normalizeSeverity(maintenanceSignalSeverity(raw) || inferSeverity(raw)),
    status: raw.status || 'active',
    title: text(raw.title || raw.event_name || raw.event_code, titleize(type)),
    message: text(raw.message || raw.reason || raw.event_name, titleize(type)),
    target: targetFrom(raw),
    first_seen_at: createdAt,
    createdAt,
    source,
    raw: raw.raw || raw,
    read: isAlertRead(key, raw, latestAt),
  };
}

export function normalizeEvent(raw = {}, source = 'api') {
  const merged = { ...(raw.details || {}), ...raw };
  const createdAt = validDate(
    raw.createdAt,
    raw.created_at,
    raw.timestamp,
    raw.received_at,
    raw.server_received_at,
  );
  const type = text(raw.type || raw.event || raw.details?.type || raw.details?.event, 'event');
  return {
    ...merged,
    key: stableKey('event', merged, createdAt),
    kind: 'event',
    type,
    severity: normalizeSeverity(maintenanceSignalSeverity(merged) || inferSeverity(merged)),
    title: text(raw.title || raw.event_name || raw.event_code, titleize(type)),
    message: text(raw.message || raw.reason || raw.event_name, titleize(type)),
    target: targetFrom(merged),
    createdAt,
    source: raw.source || raw.details?.source || source,
    raw: raw.raw || raw,
    read: true,
  };
}

const newest = (items) =>
  [...items].sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt)).slice(0, MAX_ITEMS);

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
      alerts =
        item.status === 'resolved'
          ? alerts.filter((alert) => alert.key !== item.key)
          : upsert(alerts, item);
      autoCreateStructuralTickets([item]);
      emit();
      scheduleSocketQueryRefresh(queryKeys.alerts.all);
    },
    device_alert_resolved: (payload) => {
      const item = normalizeAlert({ ...payload, status: 'resolved' }, 'device_alert_resolved');
      alerts = alerts.filter((alert) => alert.key !== item.key);
      emit();
      scheduleSocketQueryRefresh(queryKeys.alerts.all);
    },
    device_event_update: (payload) => {
      const item = normalizeEvent(payload, 'device_event_update');
      events = upsert(events, item);
      autoCreateTicketsFromStructuralEvents([item], alerts);
      emit();
      scheduleSocketQueryRefresh(queryKeys.events.all);
    },
    snode_tilt_alarm_update: (payload) => {
      const item = normalizeEvent(payload, 'snode_tilt_alarm_update');
      events = upsert(events, item);
      autoCreateTicketsFromStructuralEvents([item], alerts);
      emit();
      scheduleSocketQueryRefresh(queryKeys.events.all);
    },
    commission_status_update: (payload) => {
      events = upsert(events, normalizeEvent(payload, 'commission_status_update'));
      emit();
      scheduleSocketQueryRefresh(queryKeys.events.all);
    },
  });
}

export function getNotificationSnapshot() {
  const activeAlerts = alerts
    .filter(
      (item) =>
        item.status !== 'resolved' && !isSelmosIndividualAlert(item) && matchesFreshBlackout(item),
    )
    // The DBKL role sees no controller/sensor diagnostics or warnings.
    .filter((item) => !isHiddenDiagnosticAlert(item))
    .map((item) => ({
      ...item,
      read: isAlertRead(item.key, item, alertTimestamp(item, item.createdAt)),
    }));
  const activeDerivedAlerts = derivedAlerts
    .filter((item) => item.status !== 'resolved')
    .map((item) => ({
      ...item,
      read: isAlertRead(item.key, item, alertTimestamp(item, item.createdAt)),
    }));
  const viewEvents = events
    .filter((item) => !isSelmosIndividualAlert(item) && !isHiddenDiagnosticAlert(item))
    .map((item) => ({ ...item, read: true }));
  const allActiveAlerts = newest([...activeDerivedAlerts, ...activeAlerts]);
  const items = newest([...allActiveAlerts, ...viewEvents]);
  return {
    activeAlerts: allActiveAlerts,
    derivedAlerts: activeDerivedAlerts,
    operationalOverview,
    blackoutIncidents: blackoutIncidents.filter(matchesFreshBlackout),
    events: viewEvents,
    items,
    loading,
    error,
    stats: {
      total: items.length,
      unreadAlerts: allActiveAlerts.filter((item) => item.status === 'active' && !item.read).length,
      alerts: allActiveAlerts.length,
      events: viewEvents.length,
      critical: allActiveAlerts.filter((item) => item.severity === 'critical').length,
      warning: allActiveAlerts.filter((item) => item.severity === 'warning').length,
      latest: items[0] || null,
    },
  };
}

function emit() {
  const snapshot = getNotificationSnapshot();
  listeners.forEach((listener) => listener(snapshot));
}

function scheduleSocketQueryRefresh(queryKey) {
  const cacheKey = JSON.stringify(queryKey);
  if (document.hidden || socketQueryRefreshTimers.has(cacheKey)) return;
  const elapsed = Date.now() - Number(socketQueryLastRefreshedAt.get(cacheKey) || 0);
  const delay = Math.max(500, SOCKET_QUERY_REFRESH_INTERVAL_MS - elapsed);
  const timer = window.setTimeout(() => {
    socketQueryRefreshTimers.delete(cacheKey);
    if (document.hidden) return;
    socketQueryLastRefreshedAt.set(cacheKey, Date.now());
    queryClient.invalidateQueries({ queryKey, refetchType: 'active' }, { cancelRefetch: false });
  }, delay);
  socketQueryRefreshTimers.set(cacheKey, timer);
}

export async function loadNotifications({ force = false } = {}) {
  if (loading || (booted && !force)) return getNotificationSnapshot();
  loading = true;
  error = null;
  emit();
  try {
    const staleTime = force ? 0 : 30_000;
    const isLiveMapRoute = /\/map\/?$/.test(window.location.pathname);
    const overviewQueryKey = isLiveMapRoute
      ? queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS)
      : queryKeys.analytics.overview({ include_points: false });
    const [alertResult, eventResult, overviewResult, incidentResult] = await Promise.allSettled([
      queryClient.fetchQuery({
        queryKey: queryKeys.alerts.list(NOTIFICATION_ALERT_PARAMS),
        queryFn: () => listAlerts(NOTIFICATION_ALERT_PARAMS),
        staleTime,
      }),
      queryClient.fetchQuery({
        queryKey: queryKeys.events.list(NOTIFICATION_EVENT_PARAMS),
        queryFn: () => listEvents(NOTIFICATION_EVENT_PARAMS),
        staleTime,
      }),
      queryClient.fetchQuery({
        // On Live Map, share the small issue-only bootstrap used by the map.
        // The complete 38k-row inventory hydrates separately after first paint.
        queryKey: overviewQueryKey,
        queryFn: () =>
          isLiveMapRoute ? fetchLiveMapOverview() : getLanternOverview({ include_points: false }),
        // A notification refresh must not immediately repeat a Live Map
        // bootstrap query that completed within this refresh window. The
        // server only re-evaluates the overview once a minute, so a forced
        // tick on other pages gains nothing by bypassing that either.
        staleTime: 55_000,
      }),
      queryClient.fetchQuery({
        queryKey: queryKeys.alerts.list(BLACKOUT_INCIDENT_PARAMS),
        queryFn: () => listBlackoutIncidentGroups(BLACKOUT_INCIDENT_PARAMS),
        staleTime,
      }),
    ]);
    if (alertResult.status === 'rejected') throw alertResult.reason;
    if (eventResult.status === 'rejected') throw eventResult.reason;
    const alertResponse = alertResult.value;
    const eventResponse = eventResult.value;
    alerts = newest(asArray(alertResponse).map((item) => normalizeAlert(item)));
    autoCreateStructuralTickets(alerts);
    events = newest(asArray(eventResponse).map((item) => normalizeEvent(item)));
    autoCreateTicketsFromStructuralEvents(events, alerts);
    operationalOverview =
      overviewResult.status === 'fulfilled'
        ? isLiveMapRoute
          ? {
              summary: overviewResult.value?.summary || {},
              zones: overviewResult.value?.zones || [],
              incidents: overviewResult.value?.incidents || [],
              points: [],
            }
          : normalizeLanternOverview(overviewResult.value)
        : {};
    derivedAlerts =
      overviewResult.status === 'fulfilled'
        ? newest(buildBlackoutGroupAlerts(operationalOverview))
        : [];
    autoCreateBlackoutTickets(derivedAlerts);
    blackoutIncidents =
      incidentResult.status === 'fulfilled'
        ? asArray(incidentResult.value).map((group) =>
            normalizeAlert(
              {
                alert_key: group.scope_key,
                type: 'blackout',
                event: 'blackout',
                event_code: 'BO-01',
                event_name: 'Group Blackout',
                severity: 'critical',
                status: group.current_status,
                source: group.source,
                group_id: group.blackout_group,
                parlimen: group.parliament,
                first_seen_at: group.current_started_at,
                last_seen_at: group.last_activity_at,
                count: group.affected_count,
                latest_payload: {
                  scope_key: group.scope_key,
                  source: group.source,
                  parlimen: group.parliament,
                  group_id: group.blackout_group,
                  affected_count: group.affected_count,
                  denominator_count: group.denominator_count,
                  episodes_7d: group.episodes_7d,
                },
              },
              'stored_blackout_incident',
            ),
          )
        : [];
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
  if (!refreshTimer) {
    const refreshWhenVisible = () => {
      if (!document.hidden) loadNotifications({ force: true });
    };
    // Alerts and events also arrive by socket push (scheduleSocketQueryRefresh);
    // this timer is the safety net for a missed push, not the primary path.
    refreshTimer = window.setInterval(refreshWhenVisible, 60_000);
    const handleVisibilityChange = () => {
      if (!document.hidden) loadNotifications({ force: true });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityCleanup = () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && refreshTimer) {
      window.clearInterval(refreshTimer);
      refreshTimer = null;
      visibilityCleanup?.();
      visibilityCleanup = null;
    }
  };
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
  [...alerts, ...derivedAlerts].forEach((item) => {
    readRecords[item.key] = alertTimestamp(item, now);
  });
  persistReadRecords();
  emit();
}
