/*
 * Blackout groups from unexpected power cuts (s5-api blackoutClusterService):
 * lanterns that lost power together while their timetable said ON -- at least
 * 3 on one gateway, within a minute of each other, each within 100 m of
 * another. One group however many streets it spans, so the Blackout Groups
 * badge counts groups and the row counts lanterns.
 *
 * The API sends them as overview summary.blackout_groups, city-wide, and puts
 * each member's group id on its point (blackout_cluster_id). isDeviceInGroup
 * matches that id like a group name, so a row whose `name` is the id selects,
 * highlights and frames exactly its lanterns through the existing street
 * selection path.
 */
import { canonicalizeParliamentName } from './mapConstants.js';

const sameParliament = (a, b) =>
  canonicalizeParliamentName(a || '') === canonicalizeParliamentName(b || '');

export const getBlackoutClusters = (summary = {}) =>
  Array.isArray(summary?.blackout_groups) ? summary.blackout_groups : [];

const inArea = (cluster, parliamentName) =>
  !parliamentName || sameParliament(cluster.parlimen, parliamentName);

const centerOf = (cluster) => {
  const lat = Number(cluster?.center?.lat);
  const lng = Number(cluster?.center?.lon ?? cluster?.center?.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

// Rows for the Blackout Groups list, in the shape the street rows use.
export function clusterBlackoutRows(clusters = [], parliamentName = null) {
  return clusters
    .filter((cluster) => inArea(cluster, parliamentName))
    .map((cluster) => ({
      kind: 'cluster',
      name: cluster.id,
      label: cluster.name || 'Blackout',
      parlimen: cluster.parlimen || 'Unknown',
      gateway: cluster.gateway || null,
      // A phase can span gateways, so a group can too.
      gateways:
        Array.isArray(cluster.gateways) && cluster.gateways.length
          ? cluster.gateways
          : [cluster.gateway].filter(Boolean),
      // Confirmed: sent a power-cut message (or reported no mains). Silent:
      // went quiet at the same moment -- lost power without sending one.
      confirmedCount: Number(cluster.confirmed_count ?? cluster.member_count ?? 0),
      silentCount: Number(cluster.silent_count || 0),
      center: centerOf(cluster),
      total: Number(cluster.member_count || 0),
      blackout: 1,
      blackoutAffected: Number(cluster.member_count || 0),
      blackoutRequired: Number(cluster.member_count || 0),
      powerLoss: Number(cluster.member_count || 0),
      memberCount: Number(cluster.member_count || 0),
      streets: Array.isArray(cluster.streets) ? cluster.streets : [],
      startedAt: cluster.started_at || null,
      switchOffAt: cluster.switch_off_at || null,
      recurringDays: Number(cluster.recurring_days || 0),
      recurringSince: cluster.recurring_since || null,
      recurringLookbackDays: Number(cluster.recurring_lookback_days || 0),
    }));
}

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Kuala_Lumpur',
});

export const clusterStartClock = (row) => {
  const at = Date.parse(row?.startedAt || '');
  return Number.isFinite(at) ? CLOCK.format(at) : null;
};

// Minutes dark so far, while the group is open.
export const clusterDarkMinutes = (row, nowMs = Date.now()) => {
  const at = Date.parse(row?.startedAt || '');
  return Number.isFinite(at) ? Math.max(0, Math.round((nowMs - at) / 60000)) : null;
};

export const clusterStreetSummary = (row) =>
  (row?.streets || []).map((street) => `${street.count} on ${street.group_id}`).join(' · ');

// "repeats daily at 05:59 (15+ days)": today plus the days before; "+" when
// the API's look-back ran out before the streak did.
export const clusterRepeatLabel = (row) => {
  const days = Number(row?.recurringDays || 0);
  if (days <= 0) return null;
  const capped = row?.recurringLookbackDays > 0 && days >= row.recurringLookbackDays;
  return `repeats daily at ${clusterStartClock(row)} (${days + 1}${capped ? '+' : ''} days)`;
};

// "gateway s3-gw-01" or "gateways s3-gw-01 + s3-gw-55".
export const clusterGatewayLabel = (row) => {
  const gateways = row?.gateways || [];
  if (!gateways.length) return null;
  return `${gateways.length > 1 ? 'gateways' : 'gateway'} ${gateways.join(' + ')}`;
};

// "6 confirmed · 3 silent since 05:59", or null when every member sent E2.
export const clusterEvidenceLabel = (row) => {
  if (!(row?.silentCount > 0)) return null;
  const since = clusterStartClock(row);
  return `${row.confirmedCount} confirmed · ${row.silentCount} silent${since ? ` since ${since}` : ''}`;
};
