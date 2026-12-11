/*
 * An area's live overview, built from the city overview already on the page.
 *
 * Otherwise picking an area on the Statistics page would leave the previous
 * area's numbers on screen under the new name until the area's own overview
 * arrives (keepPreviousData). The city overview already carries what the Today view
 * needs per area -- summary.parliament_breakdown (the area's total and status
 * counts, the same numbers its own overview reports) plus every zone and
 * incident tagged with its parlimen -- so the area can be shown at once. The
 * area's own overview replaces this when it lands; it adds what the breakdown
 * lacks (rule counts, freshness window), which no Today figure waits on.
 */
const areaKey = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim();

export const isSameArea = (a, b) => Boolean(areaKey(a)) && areaKey(a) === areaKey(b);

// `cityOverview` is the page's normalized overview ({ summary, zones,
// incidents, points }). Null when the city data has no row for the area.
export function areaOverviewFromCity(cityOverview, area) {
  const breakdown = Array.isArray(cityOverview?.summary?.parliament_breakdown)
    ? cityOverview.summary.parliament_breakdown
    : [];
  const row = breakdown.find((item) => isSameArea(item?.parlimen, area));
  if (!row) return null;
  const inArea = (item) => isSameArea(item?.parlimen, area);
  return {
    summary: {
      total_lanterns: row.total_lanterns,
      status_counts: row.status_counts,
      recent_heartbeats: row.fresh_count,
      no_recent_heartbeats: row.stale_count,
      off_reason_counts: row.off_reason_counts,
    },
    zones: (cityOverview.zones || []).filter(inArea),
    incidents: (cityOverview.incidents || []).filter(inArea),
    points: [],
  };
}
