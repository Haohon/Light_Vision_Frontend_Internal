/*
 * The tab-scoped first-paint copies of the live map's data (see
 * liveMapOverviewQuery.js), kept in a module of their own so the app shell
 * can clear them at sign-out without loading the map's code.
 */
// v3 / v2 since 21 Oct: the slots keep every state field (packed rows); the
// older ones held positions and a legacy status only, and are dropped below.
export const LIVE_MAP_OVERVIEW_SESSION_KEY = 's5.live-map-overview.v3';
export const MAP_DETAIL_SESSION_KEY = 's5.live-map-detail.v2';
// Statistic's Live Lantern State: each area's counts, not its points
// (statistics/liveAreaRowsCache.js). Local, not session: a few KB.
export const STATISTIC_LIVE_ROWS_KEY = 's5.statistic-live-rows.v1';
const LEGACY_SESSION_KEYS = ['s5.live-map-overview.v2', 's5.live-map-detail.v1'];
if (typeof window !== 'undefined') {
  try {
    LEGACY_SESSION_KEYS.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Storage unavailable; nothing to drop.
  }
}

const clearListeners = new Set();

// liveMapOverviewQuery registers here to drop its queued writes too.
export const onFirstPaintCacheCleared = (listener) => {
  clearListeners.add(listener);
  return () => clearListeners.delete(listener);
};

// Sign-out, or a change of audience: nothing one account fetched may
// first-paint for the next.
export const clearCachedLiveMapOverviews = () => {
  if (typeof window === 'undefined') return;
  clearListeners.forEach((listener) => listener());
  try {
    window.sessionStorage.removeItem(LIVE_MAP_OVERVIEW_SESSION_KEY);
    window.sessionStorage.removeItem(MAP_DETAIL_SESSION_KEY);
    window.localStorage.removeItem(STATISTIC_LIVE_ROWS_KEY);
  } catch {
    // Storage unavailable; there is nothing to clear.
  }
};
