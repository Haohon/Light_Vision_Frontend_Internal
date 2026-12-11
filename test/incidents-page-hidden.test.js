import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * User, 1 Dec 2026: the Incidents module is hidden from every role, the
 * administrator included, for now. It leaves the menu, its address opens the
 * Live Map, and its page is not downloaded ahead of time.
 */

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const routes = read('utils/pageRoutes.js');
const header = read('components/Header.jsx');
const modules = read('utils/pageModules.js');

test('the Incidents page (alerts) is listed as hidden', () => {
  assert.match(routes, /export const HIDDEN_PAGES = new Set\(\['alerts'\]\);/);
});

test('a hidden page is not a page: setPage and the address both fall back to the map', () => {
  assert.match(routes, /hasOwnProperty\.call\(PAGE_ROUTES, page\) && !HIDDEN_PAGES\.has\(page\)/);
  assert.match(
    routes,
    /const page = ROUTE_PAGES\[route\];\s*return isPageId\(page\) \? page : DEFAULT_PAGE;/,
  );
});

test('the menu leaves hidden pages out for every role', () => {
  assert.match(header, /!HIDDEN_PAGES\.has\(item\.id\) && hasPermission\(/);
});

test('the hidden page is not preloaded', () => {
  const order = modules.match(/const preloadOrder = \[([^\]]*)\]/)[1];
  assert.doesNotMatch(order, /'alerts'/);
});
