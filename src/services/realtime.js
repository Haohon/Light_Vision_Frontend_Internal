/**
 * Real-time Updates Service using Socket.IO
 * Handles WebSocket connections for live data updates
 */

import { connectSocket, disconnectSocket as closeSocket, getSocket as readSocket } from '../api/socket';
import { queryClient } from '../query/queryClient';
import { queryKeys } from '../query/queryKeys';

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

const updateDeviceCaches = (update) => {
  queryClient.setQueriesData(
    { queryKey: queryKeys.devices.all },
    (current) => updateRows(current, update)
  );
  queryClient.invalidateQueries({ queryKey: queryKeys.analytics.overviews });
};

/**
 * Initialize Socket.IO connection
 */
export const initializeSocket = async () => {
  try {
    const socket = connectSocket();

    socket.on('connect', () => {
      console.log('✓ Connected to real-time updates');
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
      data.lanterns?.forEach(updateDeviceCaches);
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
