/**
 * API Service - Centralized API calls to S5 Backend
 * Backend: http://localhost:8081 (or configured API_BASE)
 */

// Determine API base URL
export const getApiBase = () => {
  // Try to use the same host as frontend, port 8081
  const host = window.location.hostname;
  return `http://${host}:8081`;
};

const API_BASE = getApiBase();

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

export const deviceApi = {
  /**
   * Get all devices/lanterns
   */
  listAll: async () => {
    return safeGet('/api/devices', { def: [] });
  },

  /**
   * Get device by ID
   */
  getById: async (id) => {
    return safeGet(`/api/devices/${id}`, { def: null });
  },

  /**
   * Get all device locations
   */
  getLocations: async () => {
    return safeGet('/api/devices/nodes_locations', { def: [] });
  },

  /**
   * Get latest heartbeats for all devices
   */
  getLatestHeartbeats: async () => {
    return safeGet('/api/devices/latest-heartbeats', { def: [] });
  },

  /**
   * Send command to device (ON, OFF, DIM, etc.)
   */
  sendCommand: async (id, command, params = {}) => {
    const body = { command, ...params };
    return safePost(`/api/devices/${id}/command`, body);
  },

  /**
   * Update device
   */
  update: async (id, data) => {
    return safePatch(`/api/devices/${id}`, data);
  },
};

// ============= LANTERN APIs =============

export const lanternApi = {
  /**
   * Get all lanterns
   */
  listAll: async () => {
    return safeGet('/api/lanterns', { def: [] });
  },

  /**
   * Get lantern by ID
   */
  getById: async (id) => {
    return safeGet(`/api/lanterns/${id}`, { def: null });
  },

  /**
   * Get lantern by EUI64
   */
  getByEui64: async (eui64) => {
    return safeGet(`/api/lanterns/by-eui64/${eui64}`, { def: null });
  },

  /**
   * Get GPS data by EUI64
   */
  getGpsByEui64: async (eui64) => {
    return safeGet(`/api/lanterns/${eui64}/gps`, { def: null });
  },

  /**
   * Register lantern
   */
  register: async (lanternId, eui64) => {
    return safePost('/api/lanterns/register', { lantern_id: lanternId, eui64 });
  },
};

// ============= ANALYTICS APIs =============

export const analyticsApi = {
  /**
   * Get dashboard summary (totals, stats, etc.)
   */
  getDashboardSummary: async () => {
    return safeGet('/api/analytics/dashboard-summary', {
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
    return safeGet('/api/analytics/network-health', {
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
    return safeGet(`/api/analytics/kwh/lantern-history?lantern_id=${lanternId}&range=${timeRange}`, {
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
    return safePost('/api/lamp_control/send', {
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
    return safeGet('/api/groups', { def: [] });
  },

  /**
   * Get group by ID
   */
  getById: async (id) => {
    return safeGet(`/api/groups/${id}`, { def: null });
  },

  /**
   * Create group
   */
  create: async (name, description = '') => {
    return safePost('/api/groups', { name, description });
  },

  /**
   * Update group
   */
  update: async (id, data) => {
    return safePatch(`/api/groups/${id}`, data);
  },

  /**
   * Delete group
   */
  delete: async (id) => {
    return fetch(`${API_BASE}/api/groups/${id}`, { method: 'DELETE' })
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
    return safeGet('/api/profiles', { def: [] });
  },

  /**
   * Get profile by ID
   */
  getById: async (id) => {
    return safeGet(`/api/profiles/${id}`, { def: null });
  },
};

// ============= ALERT APIs =============

export const alertApi = {
  /**
   * Get all alerts
   */
  listAll: async () => {
    return safeGet('/api/alerts', { def: [] });
  },

  /**
   * Get alert by ID
   */
  getById: async (id) => {
    return safeGet(`/api/alerts/${id}`, { def: null });
  },
};

// ============= KWH APIs =============

export const kwhApi = {
  /**
   * Get all kWh reports
   */
  listAll: async () => {
    return safeGet('/api/kwh', { def: [] });
  },
};

// ============= HEALTH CHECK =============

export const healthCheck = async () => {
  try {
    const result = await safeGet('/api/health', { timeout: 5000 });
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
