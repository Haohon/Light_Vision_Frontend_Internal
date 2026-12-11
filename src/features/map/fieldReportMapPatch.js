/*
 * Hide from map / Show on map takes effect on the live map at once (user,
 * 23 Nov 2026: "the show on map and hide function is not working").
 *
 * The map draws a decommissioned lantern from its overview point's
 * field_report_hidden. After the click the map asked for the overview again,
 * but the API answered from its overlay built before the change, so the
 * lantern stayed (or stayed away) until the next minute's poll and the button
 * looked dead. The API now waits for a fresh overlay after a report write;
 * this sets the flag on the overview payloads already in the browser, so
 * the lantern goes or comes back the moment the API confirms the change.
 *
 * Works on the raw payloads the overview queries keep (select normalizes
 * them), packed (lantern_point_fields + rows of values) or as objects. Only
 * points that carry the report (field_report_id) are touched; an unchanged
 * payload is returned as the same object, so nothing re-renders for it.
 */

const PLACEHOLDER_IDS = new Set(['', '-', 'DEFAULT', 'NULL']);
const IDENTITY_FIELDS = ['node_id', 'eui64', 'identity_key'];
const ROW_KEYS = ['lantern_light_points', 'points', 'lanterns'];

const upper = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();

// The keys a report's lantern can be matched on in the overview.
export function reportIdentitySet(report = {}) {
  return new Set(
    [report.identity_key, report.node_id, report.eui64]
      .map(upper)
      .filter((value) => !PLACEHOLDER_IDS.has(value)),
  );
}

export function withFieldReportHidden(payload, identities, hidden) {
  if (!payload || typeof payload !== 'object' || !identities?.size) return payload;
  const rowsKey = ROW_KEYS.find((key) => Array.isArray(payload[key]));
  if (!rowsKey) return payload;
  const rows = payload[rowsKey];
  const fields = Array.isArray(payload.lantern_point_fields) ? payload.lantern_point_fields : null;
  let changed = false;
  let next;
  if (fields && rows.some(Array.isArray)) {
    const hiddenAt = fields.indexOf('field_report_hidden');
    const reportAt = fields.indexOf('field_report_id');
    const keyAt = IDENTITY_FIELDS.map((name) => fields.indexOf(name)).filter((at) => at >= 0);
    if (hiddenAt < 0 || reportAt < 0 || !keyAt.length) return payload;
    next = rows.map((row) => {
      if (!Array.isArray(row) || !row[reportAt]) return row;
      if (!keyAt.some((at) => identities.has(upper(row[at])))) return row;
      if (row[hiddenAt] === hidden) return row;
      changed = true;
      const copy = row.slice();
      copy[hiddenAt] = hidden;
      return copy;
    });
  } else {
    next = rows.map((row) => {
      if (!row || typeof row !== 'object' || !row.field_report_id) return row;
      if (!IDENTITY_FIELDS.some((name) => identities.has(upper(row[name])))) return row;
      if (row.field_report_hidden === hidden) return row;
      changed = true;
      return { ...row, field_report_hidden: hidden };
    });
  }
  return changed ? { ...payload, [rowsKey]: next } : payload;
}
