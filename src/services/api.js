/**
 * Compatibility API service.
 *
 * New code should import from src/api/* directly. This file keeps the current
 * dashboard components and Zustand stores working while pages migrate.
 */

import { apiDelete, apiFetch, apiGet, apiPatch, apiPost, asArray, getApiBase } from '../api/client';
import {
  getDevice,
  getLatestHeartbeats,
  getNodeLocations,
  listDevices,
  sendDeviceCommand,
  updateDevice,
} from '../api/devices';
import {
  getLantern,
  getLanternByEui64,
  getLanternGps,
  listLanterns,
  registerLantern,
} from '../api/lanterns';
import {
  getDashboardSummary,
  getLanternKwhHistory,
  getNetworkHealth,
} from '../api/analytics';
import { getAlert, listAlerts } from '../api/alerts';

const withDefault = async (request, def = null) => {
  try {
    return await request();
  } catch (err) {
    console.error(err.message);
    return def;
  }
};

const toNumberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const normalizeDevice = (device) => {
  const lat = toNumberOrNull(device.lat ?? device.location_lat ?? device.latitude);
  const lon = toNumberOrNull(device.lon ?? device.lng ?? device.location_lon ?? device.location_lng ?? device.longitude);

  return {
    ...device,
    lat,
    lon,
    lng: lon,
    node_id: device.node_id || device.eui64 || device.lantern_id || String(device.id),
    eui64: device.eui64 || device.node_id,
    group_id: device.group_id || '',
    otbr_id: device.otbr_id || '',
    status: device.status || 'unknown',
    last_seen: device.last_seen || device.updatedAt || device.registered_at || device.createdAt,
  };
};

export const safeGet = (path, options = {}) => withDefault(() => apiGet(path, options), options.def ?? null);
export const safePost = (path, body = {}, options = {}) => withDefault(() => apiPost(path, body, options), options.def ?? null);
export const safePatch = (path, body = {}, options = {}) => withDefault(() => apiPatch(path, body, options), options.def ?? null);

export const deviceApi = {
  listAll: async () => {
    const devices = await withDefault(() => listDevices(), []);
    return asArray(devices).map(normalizeDevice);
  },
  getById: (id) => withDefault(() => getDevice(id), null),
  getLocations: () => withDefault(() => getNodeLocations(), []),
  getLatestHeartbeats: () => withDefault(() => getLatestHeartbeats(), []),
  sendCommand: (id, command, params = {}) => sendDeviceCommand(id, { command, ...params }),
  update: (id, data) => updateDevice(id, data),
};

export const lanternApi = {
  listAll: () => withDefault(() => listLanterns(), []),
  getById: (id) => withDefault(() => getLantern(id), null),
  getByEui64: (eui64) => withDefault(() => getLanternByEui64(eui64), null),
  getGpsByEui64: (eui64) => withDefault(() => getLanternGps(eui64), null),
  register: (lanternId, eui64) => registerLantern(lanternId, eui64),
};

export const analyticsApi = {
  getDashboardSummary: () => withDefault(() => getDashboardSummary(), {
    total_lanterns: 0,
    online_count: 0,
    offline_count: 0,
    avg_brightness: 0,
    total_power: 0,
  }),
  getNetworkHealth: () => withDefault(() => getNetworkHealth(), {
    status: 'unknown',
    health_percentage: 0,
  }),
  getKwhHistory: (lanternId, timeRange = '24h') => withDefault(() => getLanternKwhHistory(lanternId, timeRange), []),
};

export const lampControlApi = {
  sendCommand: (deviceEui64, command, brightness = 100) => (
    apiPost('/lamp_control/send', { device_eui64: deviceEui64, command, brightness })
  ),
};

export const groupApi = {
  listAll: () => withDefault(() => apiGet('/groups'), []),
  getById: (id) => withDefault(() => apiGet(`/groups/${encodeURIComponent(id)}`), null),
  create: (name, description = '') => apiPost('/groups', { name, description }),
  update: (id, data) => apiPatch(`/groups/${encodeURIComponent(id)}`, data),
  delete: (id) => withDefault(() => apiDelete(`/groups/${encodeURIComponent(id)}`), null),
};

export const profileApi = {
  listAll: () => withDefault(() => apiGet('/profiles'), []),
  getById: (id) => withDefault(() => apiGet(`/profiles/${encodeURIComponent(id)}`), null),
};

export const alertApi = {
  listAll: () => withDefault(() => listAlerts(), []),
  getById: (id) => withDefault(() => getAlert(id), null),
};

export const kwhApi = {
  listAll: () => withDefault(() => apiGet('/kwh'), []),
};

export const healthCheck = async () => {
  const result = await withDefault(() => apiGet('/health', { timeout: 5000 }), null);
  return Boolean(result?.ok ?? result);
};

export const fetchDashboardStats = () => withDefault(() => listLanterns(), []);
export const fetchMapDevices = () => withDefault(() => listDevices(), []);

export {
  apiFetch,
  getApiBase,
};

export default {
  getApiBase,
  safeGet,
  safePost,
  safePatch,
  deviceApi,
  lanternApi,
  analyticsApi,
  lampControlApi,
  groupApi,
  profileApi,
  alertApi,
  kwhApi,
  healthCheck,
};
