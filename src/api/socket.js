import { io } from 'socket.io-client';

const DEFAULT_SOCKET_URL = window.location.origin.replace(/:\d+$/, ':8081');

let socket;

export const getSocketUrl = () => import.meta.env.VITE_SOCKET_URL || DEFAULT_SOCKET_URL;

export const connectSocket = () => {
  if (socket?.connected) return socket;

  socket = io(getSocketUrl(), {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: Infinity,
  });

  return socket;
};

export const getSocket = () => socket;

export const disconnectSocket = () => {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = undefined;
};

export const subscribeSocketEvents = (handlers = {}) => {
  const activeSocket = connectSocket();
  const subscriptions = Object.entries(handlers).filter(([, handler]) => typeof handler === 'function');

  subscriptions.forEach(([event, handler]) => activeSocket.on(event, handler));

  return () => {
    subscriptions.forEach(([event, handler]) => activeSocket.off(event, handler));
  };
};

export default {
  connectSocket,
  getSocket,
  disconnectSocket,
  subscribeSocketEvents,
};

