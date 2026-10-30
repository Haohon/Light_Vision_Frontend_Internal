/*
 * What the browser tests visit and fake. Shared by the tests (support/app.js)
 * and the fixture recorder (record-fixtures.mjs), so both open the same pages
 * as the same stand-in user.
 */

// Every page of the app, at its URL (src/utils/pageRoutes.js), with the tab
// title the app sets for it and a piece of text only that page draws once its
// own content is up (not the navigation, which every page shares).
export const APP_PAGES = [
  { id: 'map', path: '/v2/map', title: 'Live Map', landmark: 'Status & Issues' },
  {
    id: 'dashboard',
    path: '/v2/statistic',
    title: 'Statistic',
    landmark: 'Lighting Network Statistics',
  },
  { id: 'lanterns', path: '/v2/assets', title: 'Assets', landmark: 'Inventory Dashboard' },
  { id: 'groups', path: '/v2/maintenance', title: 'Maintenance', landmark: 'How tickets work' },
  { id: 'schedules', path: '/v2/schedules', title: 'Schedules', landmark: 'Lighting Schedules' },
  {
    id: 'alerts',
    path: '/v2/incidents',
    title: 'Incidents',
    landmark: 'Recurrence, maintenance load, SLA and MTTR',
  },
  { id: 'reports', path: '/v2/reports', title: 'Reports', landmark: 'Reports & Analytics' },
  { id: 'account', path: '/v2/settings', title: 'Settings', landmark: 'Personal information' },
];

export const THEME_STORAGE_KEY = 'app_theme_preference';

// A made-up administrator. The API does not check the session on most
// routes, so answering /api/account/session is all it takes to get past the
// sign-in screen; nothing real is signed in.
export const FAKE_ADMIN = {
  id: 'e2e-admin',
  name: 'E2E Administrator',
  email: 'e2e-admin@example.test',
  role: 'admin',
  status: 'active',
  effective_permissions: ['*'],
};

export const FAKE_ADMIN_SESSION = { user: FAKE_ADMIN, can_manage_users: true };

export const FAKE_USERS = {
  users: [
    FAKE_ADMIN,
    {
      id: 'e2e-dbkl',
      name: 'E2E DBKL Viewer',
      email: 'e2e-dbkl@example.test',
      role: 'dbkl',
      status: 'active',
      effective_permissions: [],
    },
  ],
};

// Account routes hold people's names and emails, so they are faked in the
// tests and never recorded. The role list is configuration, not people.
export const isRecordedApi = (pathname) =>
  pathname.startsWith('/api/') &&
  (!pathname.startsWith('/api/account/') || pathname === '/api/account/roles');

// The map's style, sprite and label fonts are replayed, so the map starts
// without the network. Map tiles and Mapbox's usage events are not: tests
// run on a blank basemap.
export const isMapboxAsset = (url) =>
  url.hostname === 'api.mapbox.com' && /^\/(styles\/v1|fonts\/v1)\//.test(url.pathname);
