import { apiGet, apiPatch, apiPost, apiDelete } from './client';

export const listOtbrs = () => apiGet('/otbr');
export const getOtbr = (id) => apiGet(`/otbr/${encodeURIComponent(id)}`);
export const createOtbr = (data) => apiPost('/otbr', data);
export const updateOtbr = (id, data) => apiPatch(`/otbr/${encodeURIComponent(id)}`, data);
export const deleteOtbr = (id) => apiDelete(`/otbr/${encodeURIComponent(id)}`);
export const getOtbrLocations = () => apiGet('/otbr/locations');
export const pingOtbr = (ip) => apiGet(`/otbr/ping/${encodeURIComponent(ip)}`);
export const updateOtbrStatus = (id, data) =>
  apiPost(`/otbr/${encodeURIComponent(id)}/status`, data);
export const pollOtbrHeartbeat = (id) =>
  apiPost(`/otbr/${encodeURIComponent(id)}/poll-heartbeat`, {});
export const pollOtbrFtdAll = (id) => apiPost(`/otbr/${encodeURIComponent(id)}/poll-ftd-all`, {});
export const updateOtbrDataset = (id, data) =>
  apiPost(`/otbr/${encodeURIComponent(id)}/dataset`, data);

export default {
  listOtbrs,
  getOtbr,
  createOtbr,
  updateOtbr,
  deleteOtbr,
  getOtbrLocations,
  pingOtbr,
  updateOtbrStatus,
  pollOtbrHeartbeat,
  pollOtbrFtdAll,
  updateOtbrDataset,
};
