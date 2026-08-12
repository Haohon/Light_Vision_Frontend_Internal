import { apiGet } from './client';

export const listSelmosParliaments = () => apiGet('/selmos/parliaments', { timeout: 30000 });

export const listSelmosNodes = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/selmos/nodes${query ? `?${query}` : ''}`, { timeout: 30000 });
};

export const getSelmosNodeStatus = (nodeId) =>
  apiGet(`/selmos/nodes/${encodeURIComponent(nodeId)}/status`, { timeout: 30000 });

export const getSelmosNodeStatusHistory = (nodeId, { signal } = {}) =>
  apiGet(`/selmos/nodes/${encodeURIComponent(nodeId)}/status-history`, {
    signal,
    // The backend may make one controlled retry when the SELMOS upstream
    // transiently fails, so allow both bounded attempts to complete.
    timeout: 35000,
  });

export const listSelmosParliamentNodes = (parliamentId) =>
  apiGet(`/selmos/parliaments/${encodeURIComponent(parliamentId)}/nodes`, { timeout: 30000 });

export const listSelmosParliamentStatuses = (parliamentId) =>
  apiGet(`/selmos/parliaments/${encodeURIComponent(parliamentId)}/nodes/status`, { timeout: 30000 });

export const getSelmosOverviewPoints = (params = {}, options = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/selmos/overview-points${query ? `?${query}` : ''}`, { timeout: 60000, ...options });
};

export const getStoredSelmosOverviewPoints = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/selmos/stored-overview-points${query ? `?${query}` : ''}`, { timeout: 30000 });
};

export default {
  listSelmosParliaments,
  listSelmosNodes,
  getSelmosNodeStatus,
  getSelmosNodeStatusHistory,
  listSelmosParliamentNodes,
  listSelmosParliamentStatuses,
  getSelmosOverviewPoints,
  getStoredSelmosOverviewPoints,
};
