import { apiGet, apiGetOptional } from './client.js';
import { foldNodeIntoLantern } from '../features/statistics/blameNodeOnLantern.js';

export const getDashboardSummary = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  // Every fault detected on a node is the lantern's (6 Nov, blameNodeOnLantern.js).
  return apiGetOptional(`/analytics/dashboard-summary${query ? `?${query}` : ''}`, {
    fallback: {},
    signal,
  }).then(foldNodeIntoLantern);
};
export const getLanternOverview = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  // 30s: a cold server-side rebuild takes 11-22s, and a timed-out request is no
  // longer retried, so a shorter limit would just discard a response the
  // server is about to finish.
  return apiGetOptional(`/analytics/lantern-overview${query ? `?${query}` : ''}`, {
    fallback: {},
    timeout: 30000,
    signal,
  });
};
// Behind a button in the lantern details drawer, on demand only -- never
// fired on selection. `identities` is a comma-joined list of the lantern's
// own known aliases (node_id / eui64 / lantern_id); the backend dedupes and
// matches any of them against one indexed column, so passing more than one
// costs nothing. See lanternHeartbeatHistory in analyticsController.js for
// why this exists as its own endpoint rather than reusing the heatmap-replay
// history the drawer already (uselessly) fetches on every selection.
// `days` is a lookback from now; `from`/`to` name an absolute window instead,
// which is what the Historical page needs -- a night three weeks back is
// inside days=30, but the endpoint answers newest-first under a row cap, so
// that reply never reaches it. Pass one or the other, not both.
export const getLanternHeartbeatHistory = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/lantern-heartbeat-history${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 10000,
    signal,
  });
};
// The rule engine's own fault intervals for one lantern over an absolute
// window. This is the FAULT authority for the Historical page's status
// timeline: raw telemetry can only re-derive the workbook rows its registers
// reach, and none of them once the lantern goes quiet -- see the note on
// lanternRuleTimeline in analyticsController.js.
export const getLanternRuleTimeline = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/lantern-rule-timeline${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 10000,
    signal,
  });
};
// One lantern's incidents over a window, for the Historical drawer's Incidents
// tab (s5-api lanternIncidents): fault periods, group power loss, late power
// ON, tickets, field reports and per-night outcomes. Fetched when the tab opens.
export const getLanternIncidents = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/analytics/lantern-incidents${query ? `?${query}` : ''}`, {
    timeout: 30000,
    signal,
  });
};
export const getHistoricalIssueMap = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-issue-map${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 30000,
    signal,
  });
};
export const getHistoricalLanternSnapshot = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-lantern-snapshot${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 30000,
    signal,
  });
};
// The Historical right panel: the reviewed hour classified on the live map's
// sections (s5-api historicalAreaState). Throws on failure, so the panel can
// say the hour did not load rather than show zeros.
export const getHistoricalAreaState = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/analytics/historical-area-state${query ? `?${query}` : ''}`, {
    timeout: 60000,
    signal,
  });
};
// Every hour of a night's Historical panel counts, for the chart of a picked
// row (s5-api historicalAreaSeries). `date` is the night's 18:00 date.
export const getHistoricalAreaSeries = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/analytics/historical-area-series${query ? `?${query}` : ''}`, {
    timeout: 90000,
    signal,
  });
};
// Groups and lanterns for Historical's search box (s5-api
// historicalLanternSearch): an in-memory filter of the lantern register.
export const searchHistoricalLanterns = ({ q, signal } = {}) =>
  apiGet(`/analytics/historical-lantern-search?q=${encodeURIComponent(q || '')}`, {
    timeout: 15000,
    signal,
  });
export const getIncidentNightMap = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 60000,
    signal,
  });
};
export const getIncidentNightTimeline = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map/timeline${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 20000,
    signal,
  });
};
export const getIncidentNightDates = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map/dates${query ? `?${query}` : ''}`, {
    fallback: { nights: [] },
    timeout: 20000,
    signal,
  });
};
// 30s, not 10s. The series is 24 hours of standing-fault state built from a
// 30-day event window, and the first call after an API restart -- cold caches
// on both the table and the plan -- measured 7.6s against warm calls of
// 2.2-3.0s. A 10s ceiling left no room for that, and the failure mode is an
// empty trend chart beside a populated map rather than a visible error.
export const getHistoricalIssueTrend = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-issue-trend${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 30000,
    signal,
  });
};
export const getLanternOperations = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  // Every fault detected on a node is the lantern's (6 Nov, blameNodeOnLantern.js).
  return apiGetOptional(`/analytics/lantern-operations${query ? `?${query}` : ''}`, {
    fallback: {},
    signal,
  }).then(foldNodeIntoLantern);
};
export const getNightOperationSummary = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  // Every fault detected on a node is the lantern's (6 Nov, blameNodeOnLantern.js).
  return apiGetOptional(`/analytics/night-operation-summary${query ? `?${query}` : ''}`, {
    fallback: {},
    timeout: 60000,
    signal,
  }).then(foldNodeIntoLantern);
};
// Every night with a stored report (operation dates, oldest first). The
// Statistics calendar offers only these: a summary asked for any other date is
// rebuilt live from raw heartbeats.
export const getNightOperationDates = ({ signal } = {}) =>
  apiGetOptional('/analytics/night-operation-dates', { fallback: null, signal });
export const getNightOperationWarnings = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-warnings${query ? `?${query}` : ''}`, {
    fallback: { items: [] },
    timeout: 60000,
    signal,
  });
};
export const getNightOperationTrend = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  // Every fault detected on a node is the lantern's (6 Nov, blameNodeOnLantern.js).
  return apiGetOptional(`/analytics/night-operation-trend${query ? `?${query}` : ''}`, {
    fallback: { rows: [] },
    timeout: 60000,
    signal,
  }).then(foldNodeIntoLantern);
};
export const getWarningsByZone = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/warnings-by-zone${query ? `?${query}` : ''}`, {
    fallback: { rows: [] },
    signal,
  });
};
export const getRepeatedFaultLocations = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/repeated-fault-locations${query ? `?${query}` : ''}`, {
    fallback: { rows: [] },
    timeout: 60000,
    signal,
  });
};
export const getFaultPersistence = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/fault-persistence${query ? `?${query}` : ''}`, {
    fallback: null,
    timeout: 120000,
    signal,
  });
};
export const getNightEnergyPattern = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-energy-pattern${query ? `?${query}` : ''}`, {
    fallback: { rows: [] },
    signal,
  });
};
export const getNightOperationInsights = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-insights${query ? `?${query}` : ''}`, {
    fallback: {},
    signal,
  });
};
export const getLanternKwhHistory = (lanternId, range = '24h') =>
  apiGetOptional(
    `/analytics/kwh/lantern-history?lantern_id=${encodeURIComponent(lanternId)}&range=${encodeURIComponent(range)}`,
    { fallback: [] },
  );
export const getKwhHistory = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/kwh/lantern-history${query ? `?${query}` : ''}`, {
    fallback: [],
    signal,
  });
};
export const listKwhReports = () => apiGetOptional('/kwh', { fallback: [] });
export const healthCheck = () => apiGet('/health');

export default {
  getDashboardSummary,
  getLanternOverview,
  getLanternHeartbeatHistory,
  getHistoricalIssueMap,
  getHistoricalIssueTrend,
  getHistoricalLanternSnapshot,
  getIncidentNightMap,
  getIncidentNightTimeline,
  getIncidentNightDates,
  getLanternOperations,
  getNightOperationSummary,
  getNightOperationWarnings,
  getNightOperationTrend,
  getWarningsByZone,
  getRepeatedFaultLocations,
  getFaultPersistence,
  getNightEnergyPattern,
  getNightOperationInsights,
  getLanternKwhHistory,
  getKwhHistory,
  listKwhReports,
  healthCheck,
};
