import { apiGet } from './client';

export const getDashboardSummary = () => apiGet('/analytics/dashboard-summary');
export const getNetworkHealth = () => apiGet('/analytics/network-health');
export const getLanternKwhHistory = (lanternId, range = '24h') => (
  apiGet(`/analytics/kwh/lantern-history?lantern_id=${encodeURIComponent(lanternId)}&range=${encodeURIComponent(range)}`)
);
export const listKwhReports = () => apiGet('/kwh');
export const healthCheck = () => apiGet('/health');

export default {
  getDashboardSummary,
  getNetworkHealth,
  getLanternKwhHistory,
  listKwhReports,
  healthCheck,
};

