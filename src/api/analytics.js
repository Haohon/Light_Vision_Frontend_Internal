import { apiGet, apiGetOptional } from './client.js';

export const getDashboardSummary = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/dashboard-summary${query ? `?${query}` : ''}`, { fallback: {}, signal });
};
export const getLanternOverview = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/lantern-overview${query ? `?${query}` : ''}`, { fallback: {}, timeout: 15000, signal });
};
export const getHistoricalIssueMap = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-issue-map${query ? `?${query}` : ''}`, { fallback: null, timeout: 30000, signal });
};
export const getHistoricalLanternSnapshot = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-lantern-snapshot${query ? `?${query}` : ''}`, { fallback: null, timeout: 30000, signal });
};
export const getIncidentNightMap = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map${query ? `?${query}` : ''}`, { fallback: null, timeout: 60000, signal });
};
export const getIncidentNightTimeline = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map/timeline${query ? `?${query}` : ''}`, { fallback: null, timeout: 20000, signal });
};
export const getIncidentNightDates = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/incident-night-map/dates${query ? `?${query}` : ''}`, { fallback: { nights: [] }, timeout: 20000, signal });
};
export const getHistoricalIssueTrend = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/historical-issue-trend${query ? `?${query}` : ''}`, { fallback: null, timeout: 10000, signal });
};
export const getLanternOperations = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/lantern-operations${query ? `?${query}` : ''}`, { fallback: {}, signal });
};
export const getNightOperationSummary = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-summary${query ? `?${query}` : ''}`, { fallback: {}, timeout: 60000, signal });
};
export const getNightOperationWarnings = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-warnings${query ? `?${query}` : ''}`, { fallback: { items: [] }, timeout: 60000, signal });
};
export const getNightOperationTrend = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-trend${query ? `?${query}` : ''}`, { fallback: { rows: [] }, timeout: 60000, signal });
};
export const getWarningsByZone = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/warnings-by-zone${query ? `?${query}` : ''}`, { fallback: { rows: [] }, signal });
};
export const getRepeatedFaultLocations = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/repeated-fault-locations${query ? `?${query}` : ''}`, { fallback: { rows: [] }, timeout: 60000, signal });
};
export const getNightEnergyPattern = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-energy-pattern${query ? `?${query}` : ''}`, { fallback: { rows: [] }, signal });
};
export const getNightOperationInsights = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/night-operation-insights${query ? `?${query}` : ''}`, { fallback: {}, signal });
};
export const getLanternKwhHistory = (lanternId, range = '24h') => (
  apiGetOptional(`/analytics/kwh/lantern-history?lantern_id=${encodeURIComponent(lanternId)}&range=${encodeURIComponent(range)}`, { fallback: [] })
);
export const getKwhHistory = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGetOptional(`/analytics/kwh/lantern-history${query ? `?${query}` : ''}`, { fallback: [], signal });
};
export const listKwhReports = () => apiGetOptional('/kwh', { fallback: [] });
export const healthCheck = () => apiGet('/health');

export default {
  getDashboardSummary,
  getLanternOverview,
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
  getNightEnergyPattern,
  getNightOperationInsights,
  getLanternKwhHistory,
  getKwhHistory,
  listKwhReports,
  healthCheck,
};
