import { apiGet, apiPatch, apiPost } from './client.js';

const withQuery = (path, params = {}) => {
  const query = new URLSearchParams(
    Object.entries(params).filter(
      ([, value]) => value !== '' && value !== null && value !== undefined,
    ),
  ).toString();
  return `${path}${query ? `?${query}` : ''}`;
};

export const listAlerts = (params = {}, options) => apiGet(withQuery('/alerts', params), options);
export const listActiveAlerts = (params = {}, options) =>
  apiGet(withQuery('/alerts/active', params), options);
export const listBlackoutIncidentGroups = (params = {}, options) =>
  apiGet(withQuery('/alerts/blackout-groups', params), options);
export const listBlackoutIncidentEpisodes = (scopeKey, params = {}, options) =>
  apiGet(
    withQuery(`/alerts/blackout-groups/${encodeURIComponent(scopeKey)}/episodes`, params),
    options,
  );
export const listDeviceFaultHistory = (params = {}, options) =>
  apiGet(withQuery('/alerts/fault-history', params), options);
export const listDeviceFaultEpisodes = (identityKey, params = {}, options) =>
  apiGet(
    withQuery(`/alerts/fault-history/${encodeURIComponent(identityKey)}/episodes`, params),
    options,
  );
export const getAlert = (id) => apiGet(`/alerts/${encodeURIComponent(id)}`);
export const acknowledgeAlert = (id, data = {}) =>
  apiPatch(`/alerts/${encodeURIComponent(id)}/ack`, data);
export const resolveAlert = (id, data = {}) =>
  apiPatch(`/alerts/${encodeURIComponent(id)}/resolve`, data);
export const createIssueFromAlert = (id, data = {}) =>
  apiPost(`/alerts/${encodeURIComponent(id)}/create-issue`, data);
export const createIssueFromDerivedBlackout = (data = {}) =>
  apiPost('/alerts/derived/create-issue', data);
export const listEvents = (params = {}, options) => apiGet(withQuery('/events', params), options);
export const getEvent = (id) => apiGet(`/events/${encodeURIComponent(id)}`);

export default {
  listAlerts,
  listActiveAlerts,
  listBlackoutIncidentGroups,
  listBlackoutIncidentEpisodes,
  listDeviceFaultHistory,
  listDeviceFaultEpisodes,
  getAlert,
  acknowledgeAlert,
  resolveAlert,
  createIssueFromAlert,
  createIssueFromDerivedBlackout,
  listEvents,
  getEvent,
};
