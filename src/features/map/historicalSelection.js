/*
 * The open Historical drawer, re-resolved when the hour's fault records are
 * rebuilt (a refetch, a fault-type filter, the poles rebuilt at a new zoom).
 *
 * The fault records hold only the lanterns that had an issue that hour. A
 * lantern opened from the area's lantern view can be perfectly healthy, so it
 * is never in them; dropping it there closed the drawer on its own a moment
 * after it opened (user, 6 Nov 2026: 7C8F, Normal, Seputeh 18:00). Such a
 * selection was classified for the hour by the area view itself and is kept
 * as it is; a change of hour or date closes it (useModeTransitions).
 *
 * A lantern opened from a fault pole follows its record: refreshed when the
 * record changes, closed when it no longer had an issue.
 */
export const HISTORICAL_SOURCE_AREA = 'area';

export function reresolveHistoricalSelection(current, recordByIdentity) {
  if (!current) return current;
  if (current.historical_source === HISTORICAL_SOURCE_AREA) return current;
  // An empty index means the poles are simply not built at this zoom, which
  // is not a reason to drop a drawer the operator opened deliberately.
  if (!recordByIdentity?.size) return current;
  const identity = String(current.id || current.lantern_id || current.node_id || '');
  const next = recordByIdentity.get(identity);
  if (!next) return null;
  if (next === current) return current;
  return { ...next, last_heartbeat_at: next.last_heartbeat_at || next.sampled_at || null };
}
