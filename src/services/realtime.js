/**
 * Real-time Updates Service using Socket.IO
 * Handles WebSocket connections for live data updates
 */

import { useLanternStore, useAnalyticsStore } from '../store/index.js';
import { connectSocket, disconnectSocket as closeSocket, getSocket as readSocket } from '../api/socket';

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
      const { updateLantern } = useLanternStore.getState();
      updateLantern(data.id, data);
    });

    // Listen for batch updates
    socket.on('lantern:batch-update', (data) => {
      const updateLantern = useLanternStore.getState().updateLantern;
      
      data.lanterns?.forEach((lantern) => {
        updateLantern(lantern.id, lantern);
      });
    });

    // Listen for analytics updates
    socket.on('analytics:update', (data) => {
      const { updateSummary } = useAnalyticsStore.getState();
      updateSummary(data);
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
