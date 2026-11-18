const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export const DEFAULT_PAGE = 'map';

export const PAGE_ROUTES = {
  map: 'map',
  dashboard: 'statistic',
  // The Test module: Statistic on a map (user, 17 Nov 2026).
  statmap: 'test',
  lanterns: 'assets',
  groups: 'maintenance',
  schedules: 'schedules',
  alerts: 'incidents',
  reports: 'reports',
  account: 'settings',
};

export const PAGE_TITLES = {
  map: 'Live Map',
  dashboard: 'Statistic',
  statmap: 'Test',
  lanterns: 'Assets',
  groups: 'Maintenance',
  schedules: 'Schedules',
  alerts: 'Incidents',
  reports: 'Reports',
  account: 'Settings',
};

const ROUTE_PAGES = Object.entries(PAGE_ROUTES).reduce((routes, [page, route]) => {
  routes[route] = page;
  return routes;
}, {});
ROUTE_PAGES.zone = 'groups';
// The page was "Account settings" until 2026-10-16; old links still open it.
ROUTE_PAGES['account-settings'] = 'account';

export const isPageId = (page) => Object.prototype.hasOwnProperty.call(PAGE_ROUTES, page);

export const getPathForPage = (page) => {
  const route = PAGE_ROUTES[page] || PAGE_ROUTES[DEFAULT_PAGE];
  return `${BASE_PATH}/${route}`.replace(/\/{2,}/g, '/');
};

export const getPageFromPath = (pathname = window.location.pathname) => {
  const normalizedBase = BASE_PATH || '';
  let route = pathname;

  if (normalizedBase && route.startsWith(normalizedBase)) {
    route = route.slice(normalizedBase.length);
  }

  route = route.replace(/^\/+|\/+$/g, '').split('/')[0];
  return ROUTE_PAGES[route] || DEFAULT_PAGE;
};

export const updateDocumentTitle = (page) => {
  const title = PAGE_TITLES[page] || PAGE_TITLES[DEFAULT_PAGE];
  document.title = `${title} | KL Lantern Grid`;
};

export const writePageUrl = (page, { replace = false } = {}) => {
  if (typeof window === 'undefined' || !isPageId(page)) return;
  const nextPath = getPathForPage(page);
  const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (currentPath === nextPath) return;

  const method = replace ? 'replaceState' : 'pushState';
  window.history[method]({ page }, '', nextPath);
};
