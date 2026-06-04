import { create } from 'zustand';
import { deviceApi, lanternApi, analyticsApi } from '../services/api';

/**
 * Lantern Store - Manages all lantern/device state
 */
export const useLanternStore = create((set, get) => ({
  lanterns: [],
  loading: false,
  error: null,
  selectedLantern: null,

  /**
   * Fetch all lanterns/devices
   */
  fetchLanterns: async () => {
    set({ loading: true, error: null });
    try {
      const lanterns = await deviceApi.listAll();
      set({ lanterns: lanterns || [] });
    } catch (err) {
      set({ error: err.message });
      console.error('Failed to fetch lanterns:', err);
    } finally {
      set({ loading: false });
    }
  },

  /**
   * Get a single lantern by ID
   */
  getLantern: async (id) => {
    try {
      const lantern = await deviceApi.getById(id);
      return lantern;
    } catch (err) {
      console.error('Failed to get lantern:', err);
      return null;
    }
  },

  /**
   * Set selected lantern
   */
  selectLantern: (lantern) => {
    set({ selectedLantern: lantern });
  },

  /**
   * Update lantern data locally
   */
  updateLantern: (id, data) => {
    set((state) => ({
      lanterns: state.lanterns.map((l) => (l.id === id ? { ...l, ...data } : l)),
    }));
  },

  /**
   * Clear selected lantern
   */
  clearSelection: () => {
    set({ selectedLantern: null });
  },
}));

/**
 * Analytics Store - Manages dashboard analytics data
 */
export const useAnalyticsStore = create((set, get) => ({
  dashboardSummary: {
    total_lanterns: 0,
    online_count: 0,
    offline_count: 0,
    avg_brightness: 0,
    total_power: 0,
  },
  networkHealth: {
    status: 'unknown',
    health_percentage: 0,
  },
  loading: false,
  error: null,

  /**
   * Fetch dashboard summary
   */
  fetchDashboardSummary: async () => {
    set({ loading: true, error: null });
    try {
      const data = await analyticsApi.getDashboardSummary();
      set({ dashboardSummary: data || {} });
    } catch (err) {
      set({ error: err.message });
      console.error('Failed to fetch dashboard summary:', err);
    } finally {
      set({ loading: false });
    }
  },

  /**
   * Fetch network health
   */
  fetchNetworkHealth: async () => {
    try {
      const data = await analyticsApi.getNetworkHealth();
      set({ networkHealth: data || {} });
    } catch (err) {
      console.error('Failed to fetch network health:', err);
    }
  },

  /**
   * Update dashboard summary locally
   */
  updateSummary: (data) => {
    set((state) => ({
      dashboardSummary: { ...state.dashboardSummary, ...data },
    }));
  },
}));

/**
 * UI Store - Manages UI state and navigation
 */
/**
 * UI Store - Manages UI state and navigation
 */
/**
 * UI Store - Manages UI state and navigation
 */
export const useUiStore = create((set, get) => ({
  currentPage: 'dashboard', // <--- This forces it to default to the Dashboard!
  theme: 'light', // light, dark
  notifications: [],
  toasts: [],

  /**
   * Set current page
   */
  setPage: (page) => {
    set({ currentPage: page });
  },

  /**
   * Set theme
   */
  setTheme: (theme) => {
    set({ theme });
  },

  /**
   * Toggle theme between light and dark
   */
  toggleTheme: () => {
    set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' }));
  },

  // ... (keep your existing addNotification, addToast logic below)

  /**
   * Add notification
   */
  addNotification: (notification) => {
    set((state) => ({
      notifications: [...state.notifications, { id: Date.now(), ...notification }],
    }));
  },

  /**
   * Remove notification
   */
  removeNotification: (id) => {
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
    }));
  },

  /**
   * Add toast message
   */
  addToast: (message, type = 'info') => {
    const id = Date.now();
    set((state) => ({
      toasts: [...state.toasts, { id, message, type }],
    }));
    // Auto-remove after 3 seconds
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, 3000);
  },

  /**
   * Remove toast
   */
  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));

/**
 * Group Store - Manages group data
 */
export const useGroupStore = create((set, get) => ({
  groups: [],
  loading: false,
  error: null,

  /**
   * Set groups
   */
  setGroups: (groups) => {
    set({ groups });
  },

  /**
   * Add group
   */
  addGroup: (group) => {
    set((state) => ({
      groups: [...state.groups, group],
    }));
  },

  /**
   * Update group
   */
  updateGroup: (id, data) => {
    set((state) => ({
      groups: state.groups.map((g) => (g.id === id ? { ...g, ...data } : g)),
    }));
  },

  /**
   * Remove group
   */
  removeGroup: (id) => {
    set((state) => ({
      groups: state.groups.filter((g) => g.id !== id),
    }));
  },
}));

/**
 * Control Store - Manages device control commands
 */
export const useControlStore = create((set, get) => ({
  commands: [], // history of commands
  pending: {}, // { [deviceId]: { command, status } }
  loading: false,

  /**
   * Add command to history
   */
  addCommand: (deviceId, command, status = 'pending') => {
    const id = `${deviceId}-${Date.now()}`;
    set((state) => ({
      commands: [
        {
          id,
          deviceId,
          command,
          status,
          timestamp: new Date(),
        },
        ...state.commands,
      ],
      pending: {
        ...state.pending,
        [deviceId]: { command, status },
      },
    }));
    return id;
  },

  /**
   * Update command status
   */
  updateCommandStatus: (deviceId, status, result = null) => {
    set((state) => ({
      pending: {
        ...state.pending,
        [deviceId]: {
          ...state.pending[deviceId],
          status,
          result,
        },
      },
    }));
  },

  /**
   * Clear pending command
   */
  clearPending: (deviceId) => {
    set((state) => {
      const newPending = { ...state.pending };
      delete newPending[deviceId];
      return { pending: newPending };
    });
  },

  /**
   * Get pending command for device
   */
  getPending: (deviceId) => {
    return get().pending[deviceId] || null;
  },
}));

/**
 * Map Store - Manages map view state
 */
export const useMapStore = create((set, get) => ({
  center: [101.6869, 3.1390], // Default: Malaysia
  zoom: 12,
  heatmapType: 'status', // status, brightness, power
  selectedMarkers: [],

  /**
   * Set map center
   */
  setCenter: (center) => {
    set({ center });
  },

  /**
   * Set zoom level
   */
  setZoom: (zoom) => {
    set({ zoom });
  },

  /**
   * Set heatmap type
   */
  setHeatmapType: (type) => {
    set({ heatmapType: type });
  },

  /**
   * Add selected marker
   */
  addSelectedMarker: (markerId) => {
    set((state) => ({
      selectedMarkers: [...state.selectedMarkers, markerId],
    }));
  },

  /**
   * Remove selected marker
   */
  removeSelectedMarker: (markerId) => {
    set((state) => ({
      selectedMarkers: state.selectedMarkers.filter((id) => id !== markerId),
    }));
  },

  /**
   * Clear selected markers
   */
  clearSelectedMarkers: () => {
    set({ selectedMarkers: [] });
  },
}));

export default {
  useLanternStore,
  useAnalyticsStore,
  useUiStore,
  useGroupStore,
  useControlStore,
  useMapStore,
};

