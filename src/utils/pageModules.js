import { isReloadingForChunk } from './chunkRecovery.js';

export const pageModuleLoaders = {
  map: () => import('../components/MapView'),
  dashboard: () => import('../components/StatisticsPage'),
  statmap: () => import('../components/StatisticMapPage'),
  lanterns: () => import('../components/Lanterns'),
  groups: () => import('../components/MaintenancePage'),
  schedules: () => import('../components/PlaceholderPages'),
  alerts: () => import('../components/IncidentModule'),
  reports: () => import('../components/ReportsPage'),
  account: () => import('../components/AccountSettingsPage'),
};

// 'alerts' (Incidents) is left out while that module is hidden from every
// role (HIDDEN_PAGES in pageRoutes.js, user 1 Dec 2026); put it back after
// 'groups' when the module returns.
const preloadOrder = ['map', 'dashboard', 'lanterns', 'groups', 'reports', 'schedules'];
const preloadPromises = new Map();

export const PAGE_DOWNLOAD_FAILED_MESSAGE =
  'This page could not be downloaded from the server, which may be busy. Reload to try again.';

// A page module must come back with its component. Vite's preload helper
// resolves undefined once its error was cancelled for a reload; the loading
// screen then stays up until the page reloads, instead of React crashing on
// `.default`.
// The browsers' and Vite's wording for a chunk that did not arrive. Any other
// error (a bug in the page itself) passes through as it is.
const DOWNLOAD_FAILURE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload/i;

export function loadPageModule(loader, { reloading = isReloadingForChunk } = {}) {
  return Promise.resolve()
    .then(loader)
    .then(
      (module) => {
        if (module?.default) return module;
        if (reloading()) return new Promise(() => {});
        throw new Error(PAGE_DOWNLOAD_FAILED_MESSAGE);
      },
      (error) => {
        if (reloading()) return new Promise(() => {});
        if (DOWNLOAD_FAILURE.test(String(error?.message || error))) {
          throw new Error(PAGE_DOWNLOAD_FAILED_MESSAGE, { cause: error });
        }
        throw error;
      },
    );
}

export function preloadPageModule(page) {
  const loader = pageModuleLoaders[page];
  if (!loader) return Promise.resolve(null);
  if (!preloadPromises.has(page)) {
    preloadPromises.set(
      page,
      loadPageModule(loader).catch((error) => {
        // Not kept: the next request for this page tries again.
        preloadPromises.delete(page);
        throw error;
      }),
    );
  }
  return preloadPromises.get(page);
}

export function schedulePageModulePreloads(currentPage) {
  if (navigator.connection?.saveData) return () => {};

  const pending = preloadOrder.filter((page) => page !== currentPage);
  let cancelled = false;
  let idleId = null;
  let timerId = null;

  const scheduleNext = () => {
    if (cancelled || !pending.length) return;
    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(runNext, { timeout: 15000 });
    } else {
      timerId = window.setTimeout(runNext, 350);
    }
  };

  const runNext = () => {
    if (cancelled) return;
    const page = pending.shift();
    preloadPageModule(page)
      .catch(() => {})
      .finally(scheduleNext);
  };

  // Keep initial CPU/network capacity for the current page and its critical
  // API requests. Navigation intent still preloads a hovered tab immediately.
  timerId = window.setTimeout(scheduleNext, 8000);

  return () => {
    cancelled = true;
    if (idleId !== null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
    if (timerId !== null) window.clearTimeout(timerId);
  };
}
