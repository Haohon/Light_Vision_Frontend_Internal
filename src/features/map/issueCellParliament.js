/*
 * Which area a clicked issue column belongs to: the one most of ITS lanterns
 * are filed under.
 *
 * A column is a 45 m hex cell of lanterns, and the live map files a lantern
 * under the parliament its record names (the SELMOS maintenance zone), not the
 * boundary it stands in -- 10,240 of 40,490 stand outside their own area's
 * boundary (Seputeh's run well into Lembah Pantai along the New Pantai Expwy).
 * The click used to open the area whose BOUNDARY holds the column's centre, so
 * a column of Seputeh lanterns standing in Lembah Pantai opened Lembah Pantai,
 * whose snapshot has none of them: the focused hexagon came up empty.
 *
 * The cell's faults decide when it has any (they are what built the column);
 * otherwise every lantern standing in it. Null when the cell holds no lantern
 * with a known area, and the caller falls back to the boundary.
 */
import { getHexBin } from './mapGeoJson.js';

export function issueCellParliamentKey({
  centerLng,
  centerLat,
  radius = 45,
  lanterns = [],
  positionOf,
  parliamentKeyOf,
  isIssue = () => true,
}) {
  const lng = Number(centerLng);
  const lat = Number(centerLat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !(radius > 0)) return null;
  const cellKey = getHexBin(lng, lat, radius).key;

  const issueTally = new Map();
  const allTally = new Map();
  for (const lantern of lanterns) {
    const position = positionOf(lantern);
    if (!position) continue;
    const [lanternLng, lanternLat] = position.map(Number);
    if (!Number.isFinite(lanternLng) || !Number.isFinite(lanternLat)) continue;
    if (getHexBin(lanternLng, lanternLat, radius).key !== cellKey) continue;
    const key = parliamentKeyOf(lantern);
    if (!key) continue;
    allTally.set(key, (allTally.get(key) || 0) + 1);
    if (isIssue(lantern)) issueTally.set(key, (issueTally.get(key) || 0) + 1);
  }
  const winner = (tally) => [...tally]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
  return winner(issueTally) || winner(allTally);
}
