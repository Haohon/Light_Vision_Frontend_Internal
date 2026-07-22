import { apiGet, apiPatch, apiPost } from './client';

const withQuery = (path, params = {}) => {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined)
  ).toString();
  return `${path}${query ? `?${query}` : ''}`;
};

export const listAlerts = (params = {}) => apiGet(withQuery('/alerts', params));
export const listActiveAlerts = (params = {}) => apiGet(withQuery('/alerts/active', params));
export const getAlert = (id) => apiGet(`/alerts/${encodeURIComponent(id)}`);
export const acknowledgeAlert = (id, data = {}) => apiPatch(`/alerts/${encodeURIComponent(id)}/ack`, data);
export const resolveAlert = (id, data = {}) => apiPatch(`/alerts/${encodeURIComponent(id)}/resolve`, data);
export const createIssueFromAlert = (id, data = {}) => apiPost(`/alerts/${encodeURIComponent(id)}/create-issue`, data);
export const createIssueFromDerivedBlackout = (data = {}) => apiPost('/alerts/derived/create-issue', data);
export const listEvents = (params = {}) => apiGet(withQuery('/events', params));
export const getEvent = (id) => apiGet(`/events/${encodeURIComponent(id)}`);

export default {
  listAlerts,
  listActiveAlerts,
  getAlert,
  acknowledgeAlert,
  resolveAlert,
  createIssueFromAlert,
  createIssueFromDerivedBlackout,
  listEvents,
  getEvent,
};
