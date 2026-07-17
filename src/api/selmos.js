import { apiGet } from './client';

export const listSelmosParliaments = () => apiGet('/selmos/parliaments', { timeout: 30000 });

export const listSelmosNodes = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/selmos/nodes${query ? `?${query}` : ''}`, { timeout: 30000 });
};

export const getSelmosNodeStatus = (nodeId) =>
  apiGet(`/selmos/nodes/${encodeURIComponent(nodeId)}/status`, { timeout: 30000 });

export const listSelmosParliamentNodes = (parliamentId) =>
  apiGet(`/selmos/parliaments/${encodeURIComponent(parliamentId)}/nodes`, { timeout: 30000 });

export const listSelmosParliamentStatuses = (parliamentId) =>
  apiGet(`/selmos/parliaments/${encodeURIComponent(parliamentId)}/nodes/status`, { timeout: 30000 });

export const getSelmosOverviewPoints = () => apiGet('/selmos/overview-points', { timeout: 60000 });

export default {
  listSelmosParliaments,
  listSelmosNodes,
  getSelmosNodeStatus,
  listSelmosParliamentNodes,
  listSelmosParliamentStatuses,
  getSelmosOverviewPoints,
};
