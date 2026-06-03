import { apiGet } from './client';

export const getPopupSummary = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiGet(`/time_profile/popup-summary${query ? `?${query}` : ''}`);
};

export default {
  getPopupSummary,
};

