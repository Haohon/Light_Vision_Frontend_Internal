export const queryKeys = {
  alerts: {
    all: ['alerts'],
    list: (params = {}) => ['alerts', 'list', params],
  },
  analytics: {
    all: ['analytics'],
    dashboards: ['analytics', 'dashboard'],
    dashboard: (params = {}) => ['analytics', 'dashboard', params],
    overviews: ['analytics', 'overview'],
    overview: (params = {}) => ['analytics', 'overview', params],
    statistics: (period, parliament) => ['analytics', 'statistics', period, parliament],
  },
  devices: {
    all: ['devices'],
    detail: (id) => ['devices', 'detail', id],
    list: (params = {}) => ['devices', 'list', params],
    latestHeartbeats: ['devices', 'latest-heartbeats'],
    management: ['devices', 'management'],
  },
  events: {
    all: ['events'],
    list: (params = {}) => ['events', 'list', params],
  },
  inventory: {
    all: ['inventory'],
    dashboard: (params = {}) => ['inventory', 'dashboard', params],
    poles: ['inventory', 'poles'],
    lanternModels: (params = {}) => ['inventory', 'lantern-models', params],
  },
  maintenance: {
    all: ['maintenance'],
    detail: (id) => ['maintenance', 'detail', id],
    issues: (params = {}) => ['maintenance', 'issues', params],
  },
  simulations: {
    all: ['simulations'],
    lanterns: (scenarioId) => ['simulations', 'lanterns', scenarioId],
    scenarios: ['simulations', 'scenarios'],
  },
  staticAssets: {
    parliamentBoundaries: ['static-assets', 'parliament-boundaries'],
    roadNetwork: ['static-assets', 'road-network'],
  },
};
