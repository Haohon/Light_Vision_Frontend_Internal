import { apiGet, apiPatch, apiPost } from './client';

export const getInventoryDashboard = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      search.set(key, value);
    }
  });
  const suffix = search.toString() ? `?${search.toString()}` : '';
  return apiGet(`/inventory/dashboard${suffix}`);
};

export const getSelmosInventory = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      search.set(key, value);
    }
  });
  const suffix = search.toString() ? `?${search.toString()}` : '';
  return apiGet(`/inventory/selmos${suffix}`, { timeout: 30000 });
};

export const listInventoryPoles = () => apiGet('/inventory/poles');
export const listLanternModels = (q = '') => apiGet(`/inventory/lantern-models${q ? `?q=${encodeURIComponent(q)}` : ''}`);

export const createInventoryPole = (payload) => apiPost('/inventory/poles', payload);
export const updateInventoryPole = (poleId, payload) => apiPatch(`/inventory/poles/${encodeURIComponent(poleId)}`, payload);

export const createInventoryAsset = (payload) => apiPost('/inventory/assets', payload);
export const updateInventoryAsset = (assetId, payload) => apiPatch(`/inventory/assets/${encodeURIComponent(assetId)}`, payload);

export const bindInventoryLanternToPole = (poleId, payload) => (
  apiPost(`/inventory/poles/${encodeURIComponent(poleId)}/lanterns`, payload)
);

export const bindInventoryNodeToLantern = (lanternId, payload) => (
  apiPost(`/inventory/lanterns/${encodeURIComponent(lanternId)}/node`, payload)
);

export const resolveInventoryQr = (qrCodeId) => apiGet(`/qr/${encodeURIComponent(qrCodeId)}`);

export default {
  bindInventoryLanternToPole,
  bindInventoryNodeToLantern,
  createInventoryAsset,
  createInventoryPole,
  getInventoryDashboard,
  getSelmosInventory,
  listInventoryPoles,
  listLanternModels,
  resolveInventoryQr,
  updateInventoryAsset,
  updateInventoryPole,
};
