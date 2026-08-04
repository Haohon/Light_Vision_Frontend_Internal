import { asArray } from '../../api/client';
import { uniqueOverviewZones } from '../../utils/overviewZones';

const unpackLanternPoints = (payload = {}) => {
  const fields = Array.isArray(payload.lantern_point_fields)
    ? payload.lantern_point_fields
    : null;
  const rows = asArray(payload.lantern_light_points || payload.points || payload.lanterns);
  if (!fields?.length || !rows.some(Array.isArray)) return rows;

  return rows.map((row) => {
    if (!Array.isArray(row)) return row;
    const point = {};
    for (let index = 0; index < fields.length; index += 1) {
      const value = row[index];
      if (value !== null && value !== undefined) point[fields[index]] = value;
    }
    return point;
  });
};

export function normalizeLanternOverview(payload = {}) {
  const points = unpackLanternPoints(payload)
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
