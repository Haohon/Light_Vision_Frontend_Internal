/**
 * Real-time Updates Service using Socket.IO
 * Handles WebSocket connections for live data updates
 */

import {
  connectSocket,
  disconnectSocket as closeSocket,
  getSocket as readSocket,
} from '../api/socket';
import { queryClient } from '../query/queryClient';
import { queryKeys } from '../query/queryKeys';
import {
  LIVE_MAP_OVERVIEW_PARAMS,
  matchesMapDetailClassificationScope,
} from '../features/map/liveMapOverviewQuery';
import { withoutStoredLanternState } from '../features/map/storedLanternState';

const OVERVIEW_INVALIDATION_DELAY_MS = 500;
// Matches the server: it bumps the overview revision at most once a minute
// (LANTERN_OVERVIEW_INVALIDATE_THROTTLE_MS), so refetching sooner only buys a
// 304 that still costs the server a full serialize of the 3.7MB snapshot.
const OVERVIEW_MIN_REFRESH_INTERVAL_MS = 60_000;
const HEARTBEAT_BATCH_DELAY_MS = 500;
let overviewInvalidationTimer = null;
let overviewRefreshPending = false;
let detailInvalidationTimer = null;
let detailRefreshPending = false;
let detailLastInvalidatedAt = 0;
let visibilityListenerBound = false;
let heartbeatBatchTimer = null;
const pendingHeartbeatUpdates = new Map();
const pendingHeartbeatKeysByIdentity = new Map();
const heartbeatRowIndexCache = new WeakMap();
const deviceRowIndexCache = new WeakMap();
const liveMapOverviewQueryKey = queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS);
const pendingDetailParliaments = new Set();

const normalizeIdentity = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();

const heartbeatIdentityKeys = (heartbeat = {}) =>
  [
    heartbeat.eui64,
    heartbeat.node_id,
    heartbeat.lantern_id,
    heartbeat.id,
    ...(Array.isArray(heartbeat.aliases) ? heartbeat.aliases : []),
  ]
    .map(normalizeIdentity)
    .filter(Boolean);

// A heartbeat is spread onto the lantern rows, so it may carry nothing of the
// stored state: ON / OFF is the API's (storedLanternState.js).
const normalizeRealtimeHeartbeat = (heartbeat = {}) => {
  const timestamp =
    heartbeat.ts_ms ||
    heartbeat.timestamp_ms ||
    heartbeat.last_seen_at ||
    heartbeat.timestamp ||
    heartbeat.reported_time ||
    Date.now();
  return {
    ...withoutStoredLanternState(heartbeat),
    controller_status: heartbeat.controller_status || 'online',
    availability_status: heartbeat.availability_status || 'ONLINE',
    online: heartbeat.online !== false,
    last_seen_at: heartbeat.last_seen_at || heartbeat.timestamp || timestamp,
  };
};

const updateHeartbeatRowsBatch = (rows = [], updates = []) => {
  if (!updates.length) return rows;

  let rowIndexByIdentity = heartbeatRowIndexCache.get(rows);
  if (!rowIndexByIdentity) {
    rowIndexByIdentity = new Map();
    rows.forEach((row, index) => {
      heartbeatIdentityKeys(row).forEach((identity) => {
        if (!rowIndexByIdentity.has(identity)) rowIndexByIdentity.set(identity, index);
      });
    });
    heartbeatRowIndexCache.set(rows, rowIndexByIdentity);
  }

  // Preserve the immutable query-cache contract, but patch only rows that
  // changed. The identity index is reused by the next realtime batch, avoiding
  // a full 38k-row identity scan every few hundred milliseconds.
  const nextRows = rows.slice();
  updates.forEach((update) => {
    const identities = heartbeatIdentityKeys(update);
    const rowIndex = identities
      .map((identity) => rowIndexByIdentity.get(identity))
      .find((index) => index !== undefined);
    if (rowIndex === undefined) {
      const nextIndex = nextRows.length;
      nextRows.push(update);
      identities.forEach((identity) => rowIndexByIdentity.set(identity, nextIndex));
      return;
    }

    const mergedRow = { ...nextRows[rowIndex], ...update };
    nextRows[rowIndex] = mergedRow;
    heartbeatIdentityKeys(mergedRow).forEach((identity) => {
      rowIndexByIdentity.set(identity, rowIndex);
    });
  });
  heartbeatRowIndexCache.set(nextRows, rowIndexByIdentity);
  return nextRows;
};

const updateLatestHeartbeatCacheBatch = (current, incomingUpdates = []) => {
  const updates = incomingUpdates
    .map(normalizeRealtimeHeartbeat)
    .filter((update) => heartbeatIdentityKeys(update).length > 0);
  if (!updates.length) return current;

  if (Array.isArray(current)) {
    return updateHeartbeatRowsBatch(current, updates);
  }

  const source = current && typeof current === 'object' ? current : {};
  const arrayContainerKey = ['items', 'data', 'devices', 'rows', 'heartbeats'].find((key) =>
    Array.isArray(source[key]),
  );
  if (arrayContainerKey) {
    return {
      ...source,
      [arrayContainerKey]: updateHeartbeatRowsBatch(source[arrayContainerKey], updates),
    };
  }

  const entries = Object.entries(source);
  const cacheKeyByIdentity = new Map();
  entries.forEach(([cacheKey, row]) => {
    cacheKeyByIdentity.set(normalizeIdentity(cacheKey), cacheKey);
    heartbeatIdentityKeys(row).forEach((identity) => {
      if (!cacheKeyByIdentity.has(identity)) cacheKeyByIdentity.set(identity, cacheKey);
    });
  });
  const nextSource = { ...source };
  updates.forEach((update) => {
    const cacheKey =
      heartbeatIdentityKeys(update)
        .map((identity) => cacheKeyByIdentity.get(identity))
        .find(Boolean) ||
      normalizeIdentity(update.eui64 || update.node_id || update.lantern_id || update.id);
    if (!cacheKey) return;
    nextSource[cacheKey] = {
      ...(source[cacheKey] || {}),
      ...update,
    };
  });
  return nextSource;
};

const patchDeviceRowsById = (rows, updatesById) => {
  let rowIndexById = deviceRowIndexCache.get(rows);
  if (!rowIndexById) {
    rowIndexById = new Map();
    rows.forEach((row, index) => {
      if (row?.id !== null && row?.id !== undefined && !rowIndexById.has(row.id)) {
        rowIndexById.set(row.id, index);
      }
    });
    deviceRowIndexCache.set(rows, rowIndexById);
  }

  let nextRows = rows;
  updatesById.forEach((update, id) => {
    const rowIndex = rowIndexById.get(id);
    if (rowIndex === undefined) return;
    if (nextRows === rows) nextRows = rows.slice();
    nextRows[rowIndex] = { ...nextRows[rowIndex], ...update };
  });
  if (nextRows !== rows) deviceRowIndexCache.set(nextRows, rowIndexById);
  return nextRows;
};

// Every live update reaches the lantern rows here, and none may carry the
// stored state (storedLanternState.js).
const updateRowsBatch = (value, updates = []) => {
  const updatesById = new Map(
    updates
      .filter((update) => update?.id !== null && update?.id !== undefined)
      .map((update) => [update.id, withoutStoredLanternState(update)]),
  );
  if (!updatesById.size) return value;
  if (Array.isArray(value)) {
    return patchDeviceRowsById(value, updatesById);
  }
  if (!value || typeof value !== 'object') return value;

  for (const key of ['items', 'data', 'devices', 'rows']) {
    if (Array.isArray(value[key])) {
      const nextRows = patchDeviceRowsById(value[key], updatesById);
      if (nextRows === value[key]) return value;
      return {
        ...value,
        [key]: nextRows,
      };
    }
  }
  return value;
};

const updateRows = (value, update) => updateRowsBatch(value, [update]);

const activeDeviceCollectionFilter = {
  queryKey: queryKeys.devices.all,
  predicate: (query) =>
    query.queryKey?.[1] !== queryKeys.devices.latestHeartbeats[1] && query.getObserversCount() > 0,
};

const flushOverviewInvalidation = () => {
  overviewInvalidationTimer = null;
  if (document.hidden) return;
  const overviewQueryState = queryClient.getQueryState(liveMapOverviewQueryKey);
  const updatedAt = Number(overviewQueryState?.dataUpdatedAt || 0);
  const remainingCooldown = OVERVIEW_MIN_REFRESH_INTERVAL_MS - (Date.now() - updatedAt);
  if (updatedAt && remainingCooldown > 0) {
    overviewInvalidationTimer = window.setTimeout(flushOverviewInvalidation, remainingCooldown);
    return;
  }
  overviewRefreshPending = false;
  queryClient.invalidateQueries(
    {
      queryKey: liveMapOverviewQueryKey,
      exact: true,
      refetchType: 'active',
    },
    { cancelRefetch: false },
  );
};

const scheduleOverviewInvalidation = () => {
  overviewRefreshPending = true;
  if (document.hidden || overviewInvalidationTimer) return;
  overviewInvalidationTimer = window.setTimeout(
    flushOverviewInvalidation,
    OVERVIEW_INVALIDATION_DELAY_MS,
  );
};

const flushDetailOverviewInvalidation = () => {
  detailInvalidationTimer = null;
  if (document.hidden) return;
  const remainingCooldown =
    OVERVIEW_MIN_REFRESH_INTERVAL_MS - (Date.now() - detailLastInvalidatedAt);
  if (detailLastInvalidatedAt && remainingCooldown > 0) {
    detailInvalidationTimer = window.setTimeout(flushDetailOverviewInvalidation, remainingCooldown);
    return;
  }

  const parliaments = [...pendingDetailParliaments];
  pendingDetailParliaments.clear();
  detailRefreshPending = false;
  detailLastInvalidatedAt = Date.now();
  queryClient.invalidateQueries(
    {
      queryKey: queryKeys.analytics.overviews,
      predicate: (query) =>
        parliaments.some((parlimen) =>
          matchesMapDetailClassificationScope(query.queryKey, { parlimen }),
        ),
      refetchType: 'active',
    },
    { cancelRefetch: false },
  );
};

const scheduleDetailOverviewInvalidation = (update = {}) => {
  const parlimen = String(update.parlimen || update.parliament || '')
    .trim()
    .toUpperCase();
  if (!parlimen) {
    pendingDetailParliaments.clear();
    pendingDetailParliaments.add('');
  } else if (!pendingDetailParliaments.has('')) {
    pendingDetailParliaments.add(parlimen);
  }
  detailRefreshPending = true;
  if (document.hidden || detailInvalidationTimer) return;
  detailInvalidationTimer = window.setTimeout(
    flushDetailOverviewInvalidation,
    OVERVIEW_INVALIDATION_DELAY_MS,
  );
};

/*
 * A timetable switch-on or switch-off (s5-api lanternStateService, emitted as
 * lantern-state:cycle-update): thousands of lanterns change state at once, so
 * open maps fetch now instead of waiting out the one-minute cooldown above
 * (user, 20 Oct: switch on at 19:00, not two minutes later). A random spread
 * keeps every open tab from asking in the same instant. A fetch already
 * running when the event arrives may carry the states from before it, so
 * anything still older than the event is asked for again once it settles.
 */
const STATE_CYCLE_REFRESH_SPREAD_MS = 2_000;
const STATE_CYCLE_RECHECK_MS = [10_000, 30_000];

const invalidateOverviewsOlderThan = (eventAtMs) =>
  queryClient.invalidateQueries(
    {
      queryKey: queryKeys.analytics.overviews,
      refetchType: 'active',
      predicate: (query) =>
        query.state.fetchStatus !== 'fetching' &&
        Number(query.state.dataUpdatedAt || 0) < eventAtMs,
    },
    { cancelRefetch: false },
  );

const refreshForStateCycle = () => {
  const eventAtMs = Date.now();
  if (document.hidden) {
    // Fetched when the tab is shown again (bindVisibilityRefresh).
    overviewRefreshPending = true;
    detailRefreshPending = true;
    pendingDetailParliaments.clear();
    pendingDetailParliaments.add('');
    return;
  }
  window.setTimeout(() => {
    window.clearTimeout(overviewInvalidationTimer);
    overviewInvalidationTimer = null;
    window.clearTimeout(detailInvalidationTimer);
    detailInvalidationTimer = null;
    pendingDetailParliaments.clear();
    overviewRefreshPending = false;
    detailRefreshPending = false;
    detailLastInvalidatedAt = Date.now();
    invalidateOverviewsOlderThan(eventAtMs);
  }, Math.random() * STATE_CYCLE_REFRESH_SPREAD_MS);
  STATE_CYCLE_RECHECK_MS.forEach((delayMs) => {
    window.setTimeout(() => {
      if (!document.hidden) invalidateOverviewsOlderThan(eventAtMs);
    }, delayMs);
  });
};

const bindVisibilityRefresh = () => {
  if (visibilityListenerBound) return;
  visibilityListenerBound = true;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && overviewRefreshPending) {
      window.clearTimeout(overviewInvalidationTimer);
      overviewInvalidationTimer = window.setTimeout(flushOverviewInvalidation, 0);
    }
    if (!document.hidden && detailRefreshPending) {
      window.clearTimeout(detailInvalidationTimer);
      detailInvalidationTimer = window.setTimeout(flushDetailOverviewInvalidation, 0);
    }
  });
};

const updateDeviceCaches = (update) => {
  queryClient.setQueriesData(activeDeviceCollectionFilter, (current) =>
    updateRows(current, update),
  );
  scheduleOverviewInvalidation();
};

const updateHeartbeatCachesBatch = (heartbeats) => {
  queryClient.setQueryData(queryKeys.devices.latestHeartbeats, (current) =>
    updateLatestHeartbeatCacheBatch(current, heartbeats),
  );
  updateDeviceCachesBatch(heartbeats.map(normalizeRealtimeHeartbeat));
};

const flushHeartbeatBatch = () => {
  heartbeatBatchTimer = null;
  const updates = [...pendingHeartbeatUpdates.values()];
  pendingHeartbeatUpdates.clear();
  pendingHeartbeatKeysByIdentity.clear();
  if (updates.length) updateHeartbeatCachesBatch(updates);
};

const queueHeartbeatUpdate = (heartbeat) => {
  const normalized = normalizeRealtimeHeartbeat(heartbeat);
  const identityKeys = heartbeatIdentityKeys(normalized);
  const cacheKey =
    identityKeys.map((identity) => pendingHeartbeatKeysByIdentity.get(identity)).find(Boolean) ||
    identityKeys[0];
  if (!cacheKey) return;
  const mergedHeartbeat = {
    ...(pendingHeartbeatUpdates.get(cacheKey) || {}),
    ...normalized,
  };
  pendingHeartbeatUpdates.set(cacheKey, mergedHeartbeat);
  heartbeatIdentityKeys(mergedHeartbeat).forEach((identity) => {
    pendingHeartbeatKeysByIdentity.set(identity, cacheKey);
  });
  if (!heartbeatBatchTimer) {
    heartbeatBatchTimer = window.setTimeout(flushHeartbeatBatch, HEARTBEAT_BATCH_DELAY_MS);
  }
};

const updateDeviceCachesBatch = (updates = []) => {
  queryClient.setQueriesData(activeDeviceCollectionFilter, (current) =>
    updateRowsBatch(current, updates),
  );
  scheduleOverviewInvalidation();
};

/**
 * Initialize Socket.IO connection
 */
export const initializeSocket = async () => {
  try {
    bindVisibilityRefresh();
    const socket = connectSocket();

    let connectedBefore = false;
    socket.on('connect', () => {
      console.log('✓ Connected to real-time updates');
      // The first connect needs no catch-up: every query fetches on mount.
      // A reconnect usually follows an API restart, when every open client
      // reconnects in the same second; spreading their catch-up keeps the
      // restarted API from answering all of them at once.
      if (!connectedBefore) {
        connectedBefore = true;
        return;
      }
      window.setTimeout(
        () => {
          if (document.hidden) return;
          queryClient.invalidateQueries(
            {
              queryKey: queryKeys.devices.latestHeartbeats,
              refetchType: 'active',
            },
            { cancelRefetch: false },
          );
          scheduleOverviewInvalidation();
          scheduleDetailOverviewInvalidation();
        },
        2_000 + Math.random() * 10_000,
      );
    });

    socket.on('disconnect', () => {
      if (heartbeatBatchTimer) {
        window.clearTimeout(heartbeatBatchTimer);
        flushHeartbeatBatch();
      }
      console.log('✗ Disconnected from real-time updates');
    });

    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });

    // Listen for lantern status updates
    socket.on('lantern:status-update', (data) => {
      updateDeviceCaches(data);
    });

    // Listen for batch updates
    socket.on('lantern:batch-update', (data) => {
      updateDeviceCachesBatch(data.lanterns || []);
    });

    // MQTT and Kafka persist latest/history first, then emit this event.
    // Patch the map heartbeat snapshot immediately instead of waiting for the
    // polling interval. Bursts are coalesced so one batch causes one cache
    // pass instead of scanning the full heartbeat collection per message.
    socket.on('heartbeat', (data) => {
      queueHeartbeatUpdate(data);
    });

    // Rule state is persisted before this event is emitted. Refresh the small
    // issue feed and only the detail snapshots that contain the changed
    // parliament; inactive snapshots are marked stale for their next mount.
    socket.on('streetlight:classification-update', (data) => {
      scheduleOverviewInvalidation();
      scheduleDetailOverviewInvalidation(data);
      queryClient.invalidateQueries(
        {
          queryKey: queryKeys.incidents.all,
          refetchType: 'active',
        },
        { cancelRefetch: false },
      );
    });

    // SELMOS status feeds can change a lamp's ordinary ON/OFF state without
    // changing its fault classification. Refresh map summaries/details as
    // soon as the timestamp-ordered snapshot has been committed server-side.
    //
    // Through the same cooldown as every other push: the server emits this per
    // node from the raw sweep, the sync and every open drawer's status poll,
    // and refetching on each one re-downloaded the 3.7MB overview several
    // times a minute in every tab -- hidden ones included.
    socket.on('lantern-state:cycle-update', () => {
      refreshForStateCycle();
    });

    socket.on('selmos:status-update', (data) => {
      scheduleOverviewInvalidation();
      scheduleDetailOverviewInvalidation(data);
    });

    // Listen for analytics updates
    socket.on('analytics:update', (data) => {
      queryClient.setQueriesData({ queryKey: queryKeys.analytics.dashboards }, (current) => ({
        ...(current || {}),
        ...data,
      }));
    });

    // Listen for command execution
    socket.on('command:executed', (data) => {
      console.log('Command executed:', data);
    });

    return socket;
  } catch (err) {
    console.warn('Socket.IO not available, using polling instead:', err.message);
    return null;
  }
};

/**
 * Subscribe to lantern updates
 */
export const subscribeLanterns = (lanternIds = []) => {
  const socket = readSocket();
  if (!socket) return;
  socket.emit('lanterns:subscribe-real-time', { lanternIds });
};

/**
 * Unsubscribe from lantern updates
 */
export const unsubscribeLanterns = (lanternIds = []) => {
  const socket = readSocket();
  if (!socket) return;
  socket.emit('lanterns:unsubscribe-real-time', { lanternIds });
};

/**
 * Request dashboard data sync
 */
export const syncDashboard = () => {
  const socket = readSocket();
  if (!socket) return;
  socket.emit('dashboard:load', {});
};

/**
 * Send command via socket
 */
export const sendCommand = (targetType, targetId, action, params = {}) => {
  const socket = readSocket();
  if (!socket) return;
  socket.emit('command:execute', {
    targetType,
    targetId,
    action,
    params,
  });
};

/**
 * Disconnect socket
 */
export const disconnectSocket = () => {
  closeSocket();
};

/**
 * Get socket instance
 */
export const getSocket = () => readSocket();

/**
 * Check if socket is connected
 */
export const isSocketConnected = () => {
  const socket = readSocket();
  return socket && socket.connected;
};

export default {
  initializeSocket,
  subscribeLanterns,
  unsubscribeLanterns,
  syncDashboard,
  sendCommand,
  disconnectSocket,
  getSocket,
  isSocketConnected,
};
