import { apiGet } from './client';

export const getStreetlightHealthState = async (identityKey, options) => {
  try {
    const result = await apiGet(
      `/streetlight-health/${encodeURIComponent(identityKey)}?state_only=true`,
      options,
    );
    return result || { state: null };
  } catch (error) {
    if (error?.status === 404 || error?.response?.status === 404) {
      return { state: null };
    }
    throw error;
  }
};
