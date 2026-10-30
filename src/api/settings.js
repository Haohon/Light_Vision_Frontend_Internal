import { apiGet, apiPut } from './client.js';

/*
 * System-wide settings an administrator changes from the app (s5-api
 * settingsRoutes). The asset lifecycle periods: for now the Newly Installed
 * highlight period, { newly_installed: { days, min, max, default,
 * updated_at, updated_by } }. Reading needs map.view, changing it
 * assets.manage.
 */
export const getAssetLifecycleSettings = (options) => apiGet('/settings/asset-lifecycle', options);

export const updateAssetLifecycleSettings = (settings, options) =>
  apiPut('/settings/asset-lifecycle', settings, options);
