/**
 * Real-time Updates Service using Socket.IO
 * Handles WebSocket connections for live data updates
 */

import { useLanternStore, useAnalyticsStore } from '../store/index.js';

let io = null;
let socket = null;

/**
 * Initialize Socket.IO connection
 */
export const initializeSocket = async () => {
  try {
    // Dynamically import socket.io-client
    const { io: ioImport } = await import('socket.io-client');
    
    const apiBase = new URL(window.location.href).origin;
    
    socket = ioImport(`${apiBase.replace(/:\d+$/, ':8081')}`, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 5,
      transports: ['websocket', 'polling'],
    });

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
      const { lanterns } = useLanternStore.getState();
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
  if (!socket) return;
  socket.emit('lanterns:subscribe-real-time', { lanternIds });
};

/**
 * Unsubscribe from lantern updates
 */
export const unsubscribeLanterns = (lanternIds = []) => {
  if (!socket) return;
  socket.emit('lanterns:unsubscribe-real-time', { lanternIds });
};

/**
 * Request dashboard data sync
 */
export const syncDashboard = () => {
  if (!socket) return;
  socket.emit('dashboard:load', {});
};

/**
 * Send command via socket
 */
export const sendCommand = (targetType, targetId, action, params = {}) => {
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
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

/**
 * Get socket instance
 */
export const getSocket = () => socket;

/**
 * Check if socket is connected
 */
export const isSocketConnected = () => {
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
