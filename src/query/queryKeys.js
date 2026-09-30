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
  incidents: {
    all: ['incidents'],
    list: (params = {}) => ['incidents', 'list', params],
    detail: (id) => ['incidents', 'detail', id],
    timeline: (id) => ['incidents', 'timeline', id],
    members: (id) => ['incidents', 'members', id],
    maintenanceLinks: (id) => ['incidents', 'maintenance-links', id],
    summary: () => ['incidents', 'summary'],
    recurrence: (params = {}) => ['incidents', 'recurrence', params],
    parlimenSummary: (params = {}) => ['incidents', 'parlimen-summary', params],
    hotspotGroups: (parlimen, params = {}) => ['incidents', 'hotspot-groups', parlimen, params],
    groupSummary: (groupId) => ['incidents', 'group-summary', groupId],
    lanternEpisodes: (nodeId) => ['incidents', 'lantern-episodes', nodeId],
  },
  fieldReports: {
    all: ['field-reports'],
    lantern: (nodeId) => ['field-reports', 'lantern', nodeId],
  },
  maintenance: {
    all: ['maintenance'],
    detail: (id) => ['maintenance', 'detail', id],
    issues: (params = {}) => ['maintenance', 'issues', params],
  },
  selmos: {
    rawTelemetryBulk: ['selmos', 'raw-telemetry-bulk'],
  },
  staticAssets: {
    parliamentBoundaries: ['static-assets', 'parliament-boundaries'],
    roadNetwork: ['static-assets', 'road-network'],
  },
};
