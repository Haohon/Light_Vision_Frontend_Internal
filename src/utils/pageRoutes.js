const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export const DEFAULT_PAGE = 'map';

export const PAGE_ROUTES = {
  map: 'map',
  dashboard: 'statistic',
  // Statistic on a map (user, 17 Nov 2026), named Test until 4 Dec 2026
  // (user: "change the word to analytic").
  statmap: 'analytic',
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
  statmap: 'Analytic',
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
// The Analytic page was "Test" until 2026-12-04; old links still open it.
ROUTE_PAGES.test = 'statmap';

// Modules hidden from every role, the administrator included (user, 1 Dec
// 2026: the Incidents module, for now). Not in the menu, and its address
// opens the Live Map instead. Take an id out to bring the module back.
export const HIDDEN_PAGES = new Set(['alerts']);

export const isPageId = (page) =>
  Object.prototype.hasOwnProperty.call(PAGE_ROUTES, page) && !HIDDEN_PAGES.has(page);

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
  const page = ROUTE_PAGES[route];
  return isPageId(page) ? page : DEFAULT_PAGE;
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
