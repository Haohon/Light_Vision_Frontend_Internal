/**
 * API Service - Centralized API calls to S5 Backend
 * Backend: http://localhost:8081 (or configured API_BASE)
 */

// Determine API base URL. In dev, Vite proxies /api to the staging backend.
export const getApiBase = () => import.meta.env.VITE_API_BASE || '/api';

const API_BASE = getApiBase();

const getApiBaseCandidates = () => {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  return [
    API_BASE,
    `http://${host}:8181/api`,
  ].filter((base, index, bases) => base && bases.indexOf(base) === index);
};

/**
 * Safe GET request with error handling
 */
export const safeGet = async (path, options = {}) => {
  const { timeout = 10000, def = null } = options;
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (err) {
    console.error(`GET ${path} failed:`, err.message);
    return def;
  }
};

const safeGetFromBase = async (base, path, options = {}) => {
  const { timeout = 10000, def = null } = options;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(`${base}${path}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (err) {
    console.warn(`GET ${base}${path} failed:`, err.message);
    return def;
  }
};

/**
 * Safe POST request with error handling
 */
export const safePost = async (path, body = {}, options = {}) => {
  const { timeout = 10000, def = null } = options;
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (err) {
    console.error(`POST ${path} failed:`, err.message);
    return def;
  }
};

/**
 * Safe PATCH request with error handling
 */
export const safePatch = async (path, body = {}, options = {}) => {
  const { timeout = 10000, def = null } = options;
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (err) {
    console.error(`PATCH ${path} failed:`, err.message);
    return def;
  }
};

// ============= DEVICE/LANTERN APIs =============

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

const asArray = (value) => {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.devices)) return value.devices;
  if (Array.isArray(value?.rows)) return value.rows;
  return [];
};

const fetchFirstNonEmpty = async (path, options = {}) => {
  for (const base of getApiBaseCandidates()) {
    const result = await safeGetFromBase(base, path, options);
    const rows = asArray(result);
    if (rows.length > 0) return rows;
  }

  return [];
};

export const deviceApi = {
  /**
   * Get all devices/lanterns
   */
  listAll: async () => {
    const devices = await fetchFirstNonEmpty('/devices', { def: [] });
    return devices.map(normalizeDevice);
  },

  /**
   * Get device by ID
   */
  getById: async (id) => {
    return safeGet(`/devices/${id}`, { def: null });
  },

  /**
   * Get all device locations
   */
  getLocations: async () => {
    return safeGet('/devices/nodes_locations', { def: [] });
  },

  /**
   * Get latest heartbeats for all devices
   */
  getLatestHeartbeats: async () => {
    return safeGet('/devices/latest-heartbeats', { def: [] });
  },

  /**
   * Send command to device (ON, OFF, DIM, etc.)
   */
  sendCommand: async (id, command, params = {}) => {
    const body = { command, ...params };
    return safePost(`/devices/${id}/command`, body);
  },

  /**
   * Update device
   */
  update: async (id, data) => {
    return safePatch(`/devices/${id}`, data);
  },
};

// ============= LANTERN APIs =============

export const lanternApi = {
  /**
   * Get all lanterns
   */
  listAll: async () => {
    return safeGet('/lanterns', { def: [] });
  },

  /**
   * Get lantern by ID
   */
  getById: async (id) => {
    return safeGet(`/lanterns/${id}`, { def: null });
  },

  /**
   * Get lantern by EUI64
   */
  getByEui64: async (eui64) => {
    return safeGet(`/lanterns/by-eui64/${eui64}`, { def: null });
  },

  /**
   * Get GPS data by EUI64
   */
  getGpsByEui64: async (eui64) => {
    return safeGet(`/lanterns/${eui64}/gps`, { def: null });
  },

  /**
   * Register lantern
   */
  register: async (lanternId, eui64) => {
    return safePost('/lanterns/register', { lantern_id: lanternId, eui64 });
  },
};

// ============= ANALYTICS APIs =============

export const analyticsApi = {
  /**
   * Get dashboard summary (totals, stats, etc.)
   */
  getDashboardSummary: async () => {
    return safeGet('/analytics/dashboard-summary', {
      def: {
        total_lanterns: 0,
        online_count: 0,
        offline_count: 0,
        avg_brightness: 0,
        total_power: 0,
      },
    });
  },

  /**
   * Get network health status
   */
  getNetworkHealth: async () => {
    return safeGet('/analytics/network-health', {
      def: {
        status: 'unknown',
        health_percentage: 0,
      },
    });
  },

  /**
   * Get kWh history for a lantern
   */
  getKwhHistory: async (lanternId, timeRange = '24h') => {
    return safeGet(`/analytics/kwh/lantern-history?lantern_id=${lanternId}&range=${timeRange}`, {
      def: [],
    });
  },
};

// ============= LAMP CONTROL APIs =============

export const lampControlApi = {
  /**
   * Send lamp control command
   */
  sendCommand: async (deviceEui64, command, brightness = 100) => {
    return safePost('/lamp_control/send', {
      device_eui64: deviceEui64,
      command,
      brightness,
    });
  },
};

// ============= GROUP APIs =============

export const groupApi = {
  /**
   * Get all groups
   */
  listAll: async () => {
    return safeGet('/groups', { def: [] });
  },

  /**
   * Get group by ID
   */
  getById: async (id) => {
    return safeGet(`/groups/${id}`, { def: null });
  },

  /**
   * Create group
   */
  create: async (name, description = '') => {
    return safePost('/groups', { name, description });
  },

  /**
   * Update group
   */
  update: async (id, data) => {
    return safePatch(`/groups/${id}`, data);
  },

  /**
   * Delete group
   */
  delete: async (id) => {
    return fetch(`${API_BASE}/groups/${id}`, { method: 'DELETE' })
      .then(r => r.json())
      .catch(err => {
        console.error('Delete group failed:', err);
        return null;
      });
  },
};

// ============= PROFILE APIs =============

export const profileApi = {
  /**
   * Get all profiles
   */
  listAll: async () => {
    return safeGet('/profiles', { def: [] });
  },

  /**
   * Get profile by ID
   */
  getById: async (id) => {
    return safeGet(`/profiles/${id}`, { def: null });
  },
};

// ============= ALERT APIs =============

export const alertApi = {
  /**
   * Get all alerts
   */
  listAll: async () => {
    return safeGet('/alerts', { def: [] });
  },

  /**
   * Get alert by ID
   */
  getById: async (id) => {
    return safeGet(`/alerts/${id}`, { def: null });
  },
};

// ============= KWH APIs =============

export const kwhApi = {
  /**
   * Get all kWh reports
   */
  listAll: async () => {
    return safeGet('/kwh', { def: [] });
  },
};

// ============= HEALTH CHECK =============

export const healthCheck = async () => {
  try {
    const result = await safeGet('/health', { timeout: 5000 });
    return result && result.ok === true;
  } catch (err) {
    console.error('Health check failed:', err);
    return false;
  }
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

/**
 * Fetches summary statistics for the main Dashboard
 */
export const fetchDashboardStats = async () => {
  return safeGet('/lanterns', { def: [] });
};

/**
 * Fetches ONLY the coordinates needed to plot devices on the Mapbox canvas
 */
export const fetchMapDevices = async () => {
  return safeGet('/devices', { def: [] });
};
