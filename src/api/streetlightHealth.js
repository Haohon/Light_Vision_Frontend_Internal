import { apiGet, apiPost } from './client';

const queryString = (params = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  });
  const suffix = query.toString();
  return suffix ? `?${suffix}` : '';
};

export const listStreetlightHealth = (params = {}, options) => (
  apiGet(`/streetlight-health${queryString(params)}`, options)
);

export const getStreetlightHealth = (identityKey, options) => (
  apiGet(`/streetlight-health/${encodeURIComponent(identityKey)}`, options)
);

export const getStreetlightHealthState = async (identityKey, options) => {
  try {
    const result = await apiGet(`/streetlight-health/${encodeURIComponent(identityKey)}?state_only=true`, options);
    return result || { state: null };
  } catch (error) {
    if (error?.status === 404 || error?.response?.status === 404) {
      return { state: null };
    }
    throw error;
  }
};

export const getStreetlightHealthSummary = (options) => (
  apiGet('/streetlight-health/summary', options)
);

export const listStreetlightRuleEvents = (params = {}, options) => (
  apiGet(`/streetlight-health/events${queryString(params)}`, options)
);

export const listStreetlightAreaEpisodes = (groupId, params = {}, options) => (
  apiGet(
    `/streetlight-health/areas/${encodeURIComponent(groupId)}/episodes${queryString(params)}`,
    options
  )
);

export const replayStreetlightDecision = (payload, options) => (
  apiPost('/streetlight-health/replay', payload, options)
);
