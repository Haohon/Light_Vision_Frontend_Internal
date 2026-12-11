import { areMapDiagnosticsVisible } from '../../utils/mapAudience.js';
import { STATISTIC_LIVE_ROWS_KEY } from '../map/firstPaintCache.js';
import { MAP_DETAIL_OVERVIEW_GC_MS } from '../map/liveMapOverviewQuery.js';

/*
 * Each area's Live Lantern State counts from the last visit, so a reload
 * paints the figures at once while the areas are fetched again (26 Nov 2026:
 * "it now need to wait some time to load data" -- every visit waited for all
 * 11 area payloads, ~7 s). A row is the area's few dozen counts
 * (liveAreaSectionRow), never its points, so the slot is a few KB.
 *
 * Kept as long as an area payload stays in memory (MAP_DETAIL_OVERVIEW_GC_MS),
 * which is how old a figure already is when the page is opened again inside
 * the app; read back only by the audience that counted it; cleared at
 * sign-out and on a change of audience with the map's first-paint slots
 * (firstPaintCache.js).
 */
const audience = () => (areMapDiagnosticsVisible() ? 'full' : 'without-diagnostics');

/** @returns {Record<string, { at: number, row: object }>} by normalised area name */
export function readCachedAreaRows(now = Date.now()) {
  try {
    const slot = JSON.parse(window.localStorage.getItem(STATISTIC_LIVE_ROWS_KEY) || 'null');
    if (!slot || slot.audience !== audience() || !slot.rows || typeof slot.rows !== 'object') {
      return {};
    }
    const rows = {};
    for (const [key, entry] of Object.entries(slot.rows)) {
      const at = Number(entry?.at);
      if (entry?.row && Number.isFinite(at) && now - at < MAP_DETAIL_OVERVIEW_GC_MS) {
        rows[key] = { at, row: entry.row };
      }
    }
    return rows;
  } catch {
    return {};
  }
}

/** @param {Record<string, { at: number, row: object }>} entries */
export function writeCachedAreaRows(entries) {
  if (!entries || !Object.keys(entries).length) return;
  try {
    const rows = { ...readCachedAreaRows(), ...entries };
    window.localStorage.setItem(
      STATISTIC_LIVE_ROWS_KEY,
      JSON.stringify({ audience: audience(), rows }),
    );
  } catch {
    // Storage full or unavailable: the next visit counts from the network.
  }
}
