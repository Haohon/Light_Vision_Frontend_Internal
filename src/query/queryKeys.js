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
    // A picked night adds its operation date; "Last Night" keeps the old key.
    statistics: (period, parliament, nightDate = null) => (
      nightDate
        ? ['analytics', 'statistics', period, parliament, nightDate]
        : ['analytics', 'statistics', period, parliament]
    ),
    nightDates: ['analytics', 'night-operation-dates'],
  },
  settings: {
    assetLifecycle: ['settings', 'asset-lifecycle'],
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
    open: ['field-reports', 'open'],
  },
  maintenance: {
    all: ['maintenance'],
    tickets: (params = {}) => ['maintenance', 'tickets', params],
    ticket: (id) => ['maintenance', 'ticket', id],
    crews: ['maintenance', 'crews'],
  },
  selmos: {
    rawTelemetryBulk: ['selmos', 'raw-telemetry-bulk'],
  },
  staticAssets: {
    parliamentBoundaries: ['static-assets', 'parliament-boundaries'],
    roadNetwork: ['static-assets', 'road-network'],
  },
};
