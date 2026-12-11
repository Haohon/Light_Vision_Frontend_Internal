import { apiGet, apiPatch, apiPost, apiDelete } from './client';

export const listDevices = () => apiGet('/devices');
export const getDevice = (id) => apiGet(`/devices/${encodeURIComponent(id)}`);
export const createDevice = (data) => apiPost('/devices', data);
export const updateDevice = (id, data) => apiPatch(`/devices/${encodeURIComponent(id)}`, data);
export const deleteDevice = (id) => apiDelete(`/devices/${encodeURIComponent(id)}`);

export const getNodeLocations = (options) => apiGet('/devices/nodes_locations', options);
// Without each row's 24-hour status counts: nothing here reads them, and they
// cost the API a scan of the night's heartbeats and the browser 0.86 MB a poll.
export const getLatestHeartbeats = () =>
  apiGet('/devices/latest-heartbeats?status_counts=0', { timeout: 30000 });
// `signal` is a fetch option, not a filter: left in `params` it would be
// serialised into the URL as "signal=[object AbortSignal]" and the request
// could never be cancelled.
export const getHeartbeatHistory = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/devices/heatmap-replay${query ? `?${query}` : ''}`, { signal });
};
export const getHeatmapReplay = ({ signal, ...params } = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/devices/heatmap-replay${query ? `?${query}` : ''}`, { signal });
};

export const searchFtds = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/devices/ftd-search${query ? `?${query}` : ''}`);
};

export const getFtdFilterOptions = () => apiGet('/devices/ftd-filter-options');
export const pollHeartbeat = () => apiPost('/devices/poll-heartbeat', {});
export const pollAllHeartbeats = () => apiPost('/devices/poll-all-heartbeats', {});
export const pollDeviceHeartbeat = (id) =>
  apiPost(`/devices/${encodeURIComponent(id)}/poll-heartbeat`, {});
export const sendDeviceCommand = (id, data) =>
  apiPost(`/devices/${encodeURIComponent(id)}/command`, data);
export const setLanternId = (data) => apiPost('/devices/set-lantern-id', data);

export default {
  listDevices,
  getDevice,
  createDevice,
  updateDevice,
  deleteDevice,
  getNodeLocations,
  getLatestHeartbeats,
  getHeartbeatHistory,
  getHeatmapReplay,
  searchFtds,
  getFtdFilterOptions,
  pollHeartbeat,
  pollAllHeartbeats,
  pollDeviceHeartbeat,
  sendDeviceCommand,
  setLanternId,
};
