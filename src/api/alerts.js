import { apiGet, apiPatch } from './client';

export const listAlerts = () => apiGet('/alerts');
export const listActiveAlerts = () => apiGet('/alerts/active');
export const getAlert = (id) => apiGet(`/alerts/${encodeURIComponent(id)}`);
export const acknowledgeAlert = (id, data = {}) => apiPatch(`/alerts/${encodeURIComponent(id)}/ack`, data);
export const resolveAlert = (id, data = {}) => apiPatch(`/alerts/${encodeURIComponent(id)}/resolve`, data);
export const listEvents = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/events${query ? `?${query}` : ''}`);
};
export const getEvent = (id) => apiGet(`/events/${encodeURIComponent(id)}`);

export default {
  listAlerts,
  listActiveAlerts,
  getAlert,
  acknowledgeAlert,
  resolveAlert,
  listEvents,
  getEvent,
};

