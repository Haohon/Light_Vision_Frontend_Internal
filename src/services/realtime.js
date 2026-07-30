/**
 * Real-time Updates Service using Socket.IO
 * Handles WebSocket connections for live data updates
 */

import { connectSocket, disconnectSocket as closeSocket, getSocket as readSocket } from '../api/socket';
import { queryClient } from '../query/queryClient';
import { queryKeys } from '../query/queryKeys';

const OVERVIEW_INVALIDATION_DELAY_MS = 500;
const OVERVIEW_MIN_REFRESH_INTERVAL_MS = 25_000;
let overviewInvalidationTimer = null;
let overviewRefreshPending = false;
let visibilityListenerBound = false;

const normalizeIdentity = (value) => String(value ?? '').trim().toUpperCase();

const heartbeatIdentityKeys = (heartbeat = {}) => [
  heartbeat.eui64,
  heartbeat.node_id,
  heartbeat.lantern_id,
  heartbeat.id,
  ...(Array.isArray(heartbeat.aliases) ? heartbeat.aliases : []),
].map(normalizeIdentity).filter(Boolean);

const normalizeRealtimeHeartbeat = (heartbeat = {}) => {
  const timestamp = heartbeat.ts_ms
    || heartbeat.timestamp_ms
    || heartbeat.last_seen_at
    || heartbeat.timestamp
    || heartbeat.reported_time
    || Date.now();
  return {
    ...heartbeat,
    controller_status: heartbeat.controller_status || 'online',
    availability_status: heartbeat.availability_status || 'ONLINE',
    online: heartbeat.online !== false,
    last_seen_at: heartbeat.last_seen_at || heartbeat.timestamp || timestamp,
  };
};

const updateLatestHeartbeatCache = (current, incoming) => {
  const update = normalizeRealtimeHeartbeat(incoming);
  const updateKeys = new Set(heartbeatIdentityKeys(update));
  if (!updateKeys.size) return current;

  if (Array.isArray(current)) {
    let matched = false;
    const rows = current.map((row) => {
      const isMatch = heartbeatIdentityKeys(row).some((key) => updateKeys.has(key));
      if (!isMatch) return row;
      matched = true;
      return { ...row, ...update };
    });
    return matched ? rows : [...rows, update];
  }

  const source = current && typeof current === 'object' ? current : {};
  const entries = Object.entries(source);
  const existingEntry = entries.find(([key, row]) => (
    updateKeys.has(normalizeIdentity(key))
    || heartbeatIdentityKeys(row).some((identity) => updateKeys.has(identity))
  ));
  const cacheKey = existingEntry?.[0]
    || normalizeIdentity(update.eui64 || update.node_id || update.lantern_id || update.id);
  if (!cacheKey) return current;

  return {
    ...source,
    [cacheKey]: {
      ...(existingEntry?.[1] || {}),
      ...update,
    },
  };
};

const updateRows = (value, update) => {
  if (Array.isArray(value)) {
    return value.map((row) => row.id === update.id ? { ...row, ...update } : row);
  }
  if (!value || typeof value !== 'object') return value;

  for (const key of ['items', 'data', 'devices', 'rows']) {
    if (Array.isArray(value[key])) {
      return {
        ...value,
        [key]: value[key].map((row) => row.id === update.id ? { ...row, ...update } : row),
      };
    }
  }
  return value;
};

const updateRowsBatch = (value, updates = []) => {
  const updatesById = new Map(
    updates
      .filter((update) => update?.id !== null && update?.id !== undefined)
      .map((update) => [update.id, update])
  );
  if (!updatesById.size) return value;
  if (Array.isArray(value)) {
    return value.map((row) => {
      const update = updatesById.get(row.id);
      return update ? { ...row, ...update } : row;
    });
  }
  if (!value || typeof value !== 'object') return value;

  for (const key of ['items', 'data', 'devices', 'rows']) {
    if (Array.isArray(value[key])) {
      return {
        ...value,
        [key]: value[key].map((row) => {
          const update = updatesById.get(row.id);
          return update ? { ...row, ...update } : row;
        }),
      };
    }
  }
  return value;
};

const flushOverviewInvalidation = () => {
  overviewInvalidationTimer = null;
  if (document.hidden) return;
  const overviewQueryState = queryClient.getQueryState(queryKeys.analytics.overview());
  const updatedAt = Number(overviewQueryState?.dataUpdatedAt || 0);
  const remainingCooldown = OVERVIEW_MIN_REFRESH_INTERVAL_MS - (Date.now() - updatedAt);
  if (updatedAt && remainingCooldown > 0) {
    overviewInvalidationTimer = window.setTimeout(
      flushOverviewInvalidation,
      remainingCooldown
    );
    return;
  }
  overviewRefreshPending = false;
  queryClient.invalidateQueries({
    queryKey: queryKeys.analytics.overviews,
    refetchType: 'active',
  });
};

const scheduleOverviewInvalidation = () => {
  overviewRefreshPending = true;
  if (document.hidden || overviewInvalidationTimer) return;
  overviewInvalidationTimer = window.setTimeout(
    flushOverviewInvalidation,
    OVERVIEW_INVALIDATION_DELAY_MS
  );
};

const bindVisibilityRefresh = () => {
  if (visibilityListenerBound) return;
  visibilityListenerBound = true;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && overviewRefreshPending) {
      window.clearTimeout(overviewInvalidationTimer);
      overviewInvalidationTimer = window.setTimeout(flushOverviewInvalidation, 0);
    }
  });
};

const updateDeviceCaches = (update) => {
  queryClient.setQueriesData(
    { queryKey: queryKeys.devices.all },
    (current) => updateRows(current, update)
  );
  scheduleOverviewInvalidation();
};

const updateHeartbeatCaches = (heartbeat) => {
  queryClient.setQueryData(
    queryKeys.devices.latestHeartbeats,
    (current) => updateLatestHeartbeatCache(current, heartbeat)
  );
  updateDeviceCaches(normalizeRealtimeHeartbeat(heartbeat));
};

const updateDeviceCachesBatch = (updates = []) => {
  queryClient.setQueriesData(
    { queryKey: queryKeys.devices.all },
    (current) => updateRowsBatch(current, updates)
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

    socket.on('connect', () => {
      console.log('✓ Connected to real-time updates');
      queryClient.invalidateQueries({
        queryKey: queryKeys.devices.latestHeartbeats,
        refetchType: 'active',
      });
      scheduleOverviewInvalidation();
    });

    socket.on('disconnect', () => {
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
    // polling interval; authoritative overview/statistics still refetch.
    socket.on('heartbeat', (data) => {
      updateHeartbeatCaches(data);
    });

    // Listen for analytics updates
    socket.on('analytics:update', (data) => {
      queryClient.setQueriesData(
        { queryKey: queryKeys.analytics.dashboards },
        (current) => ({ ...(current || {}), ...data })
      );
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
