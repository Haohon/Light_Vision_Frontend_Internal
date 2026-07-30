export const pageModuleLoaders = {
  map: () => import('../components/MapView'),
  dashboard: () => import('../components/StatisticsPage'),
  lanterns: () => import('../components/Lanterns'),
  groups: () => import('../components/MaintenancePage'),
  schedules: () => import('../components/PlaceholderPages'),
  alerts: () => import('../components/NotificationsCenter'),
  reports: () => import('../components/ReportsPage'),
  settings: () => import('../components/SimulationManager'),
  account: () => import('../components/AccountSettingsPage'),
};

const preloadOrder = ['map', 'dashboard', 'lanterns', 'groups', 'alerts', 'reports', 'settings', 'schedules'];
const preloadPromises = new Map();

export function preloadPageModule(page) {
  const loader = pageModuleLoaders[page];
  if (!loader) return Promise.resolve(null);
  if (!preloadPromises.has(page)) preloadPromises.set(page, loader());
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
    preloadPageModule(page).catch(() => {}).finally(scheduleNext);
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
