import { apiGet, apiPost } from './client';

export const listLanterns = () => apiGet('/lanterns');
export const getLantern = (lanternId) => apiGet(`/lanterns/${encodeURIComponent(lanternId)}`);
export const getLanternByEui64 = (eui64) =>
  apiGet(`/lanterns/by-eui64/${encodeURIComponent(eui64)}`);
export const getLanternGps = (eui64) => apiGet(`/lanterns/${encodeURIComponent(eui64)}/gps`);
export const registerLantern = (lanternId, eui64) =>
  apiPost('/lanterns/register', { lantern_id: lanternId, eui64 });

export default {
  listLanterns,
  getLantern,
  getLanternByEui64,
  getLanternGps,
  registerLantern,
};
