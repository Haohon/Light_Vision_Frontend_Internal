import { asArray } from '../../api/client.js';
import { OVERVIEW_STATUS_SOURCE } from '../../utils/streetlightRulePresentation.js';
import { uniqueOverviewZones } from '../../utils/overviewZones.js';

// Every point in this payload carries the authoritative status the analytics
// overview resolved for it. Stamping the authority once here, instead of
// shipping a repeated marker field for forty thousand points, is what lets the
// display layer trust the backend label rather than reclassifying telemetry in
// the browser (see getAuthoritativeOverviewState).
const stampOverviewStatusAuthority = (point, evaluatedAt) => {
  if (!point || typeof point !== 'object' || !point.status) return point;
  point.status_source = OVERVIEW_STATUS_SOURCE;
  // The instant the backend resolved this label. The display layer measures
  // heartbeat freshness against it so the browser reproduces the backend's
  // own offline decision instead of re-testing it against a later clock.
  if (evaluatedAt) point.status_evaluated_at = evaluatedAt;
  return point;
};

const unpackLanternPoints = (payload = {}) => {
  const fields = Array.isArray(payload.lantern_point_fields) ? payload.lantern_point_fields : null;
  const rows = asArray(payload.lantern_light_points || payload.points || payload.lanterns);
  const evaluatedAt = payload.summary?.evaluated_at || null;
  if (!fields?.length || !rows.some(Array.isArray)) {
    return rows.map((row) =>
      stampOverviewStatusAuthority(
        row && typeof row === 'object' && !Array.isArray(row) ? { ...row } : row,
        evaluatedAt,
      ),
    );
  }

  return rows.map((row) => {
    if (!Array.isArray(row))
      return stampOverviewStatusAuthority(
        row && typeof row === 'object' ? { ...row } : row,
        evaluatedAt,
      );
    const point = {};
    for (let index = 0; index < fields.length; index += 1) {
      const value = row[index];
      if (value !== null && value !== undefined) point[fields[index]] = value;
    }
    return stampOverviewStatusAuthority(point, evaluatedAt);
  });
};

const unpackOverviewZones = (payload = {}) => {
  const fields = Array.isArray(payload.zone_fields) ? payload.zone_fields : null;
  const rows = asArray(payload.zones);
  if (!fields?.length || !rows.some(Array.isArray)) return rows;

  return rows.map((row) => {
    if (!Array.isArray(row)) return row;
    const zone = {};
    for (let index = 0; index < fields.length; index += 1) {
      const value = row[index];
      if (value !== null && value !== undefined) zone[fields[index]] = value;
    }
    return zone;
  });
};

const arePointsEqual = (prev, next) => {
  if (prev === next) return true;
  if (!prev || !next || prev.length !== next.length) return false;

  for (let i = 0; i < prev.length; i++) {
    const pPrev = prev[i];
    const pNext = next[i];
    if (pPrev === pNext) continue;
    const keys = Object.keys(pNext);
    if (Object.keys(pPrev).length !== keys.length) return false;
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j];
      if (pPrev[key] !== pNext[key]) return false;
    }
  }
  return true;
};

// Recently produced point arrays, newest first. Reusing an equal array keeps
// the rendered lantern identity stable, so a poll that changed nothing cannot
// retrigger the whole map rebuild. Several map queries normalize through here
// (issue-only bootstrap, scoped parliament detail); a single slot thrashed
// between their very different payloads and lost the reuse every time.
const RECENT_POINT_ARRAY_LIMIT = 3;
const recentPointArrays = [];

const reusePointsIdentity = (points) => {
  const match = recentPointArrays.find((candidate) => arePointsEqual(candidate, points));
  if (match) return match;
  recentPointArrays.unshift(points);
  if (recentPointArrays.length > RECENT_POINT_ARRAY_LIMIT) recentPointArrays.pop();
  return points;
};

// One response object always normalizes to one result object. Selecting a
// parliament applies its snapshot from the click handler and again from the
// mounted detail query; without this the second pass produced an equal but
// newly allocated snapshot and rebuilt every lantern source a second time.
const normalizedByPayload = new WeakMap();

export function normalizeLanternOverview(payload = {}) {
  const memoized = normalizedByPayload.get(payload);
  if (memoized) return memoized;

  const points = reusePointsIdentity(
    unpackLanternPoints(payload)
      .filter((point) => point?.lantern_id && point.lantern_id !== '-')
      // localeCompare pulls in the full ICU collator on every comparison --
      // measured at 19.2ms to order one parliament's 3.5k points versus 1.3ms
      // for this comparator, on a server CPU (a laptop browser is worse).
      // lantern_id is an uppercase hex-ish code, so byte order and collation
      // order agree; the sort only has to be stable and deterministic.
      .sort((a, b) => {
        const left = a.lantern_id;
        const right = b.lantern_id;
        if (left < right) return -1;
        return left > right ? 1 : 0;
      }),
  );

  const normalized = {
    summary: payload.summary || {},
    // The live endpoint can contain repeated rows for the same group. The map
    // is a current-state view, so render one latest row per parliament/group.
    zones: uniqueOverviewZones(unpackOverviewZones(payload)),
    incidents: asArray(payload.incidents),
    density: payload.lantern_density || payload.density || null,
    points,
  };
  normalizedByPayload.set(payload, normalized);
  return normalized;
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
