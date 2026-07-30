import { asArray } from '../../api/client';
import { uniqueOverviewZones } from '../../utils/overviewZones';

export function normalizeLanternOverview(payload = {}) {
  const points = asArray(payload.lantern_light_points || payload.points || payload.lanterns)
    .filter((point) => point?.lantern_id && point.lantern_id !== '-');

  return {
    summary: payload.summary || {},
    // The live endpoint can contain repeated rows for the same group. The map
    // is a current-state view, so render one latest row per parliament/group.
    zones: uniqueOverviewZones(asArray(payload.zones)),
    incidents: asArray(payload.incidents),
    points,
  };
}

export async function fetchOptionalJsonAsset(paths) {
  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

  for (const path of paths) {
    try {
      const response = await fetch(`${baseUrl}${path}`);
      if (!response.ok) continue;
      const text = await response.text();
      return JSON.parse(text);
    } catch {
      // Try the next known asset name.
    }
  }

  return null;
}
