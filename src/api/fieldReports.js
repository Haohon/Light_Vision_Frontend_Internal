import { apiGet, apiPatch, apiPost, getApiBase } from './client.js';

/*
 * Field reports: a problem the field team found on site that the system did
 * not detect, entered by an operator (s5-api fieldReportController). While a
 * report is open the lantern is out of service: the map draws it with an X
 * and counts it under Project / Construction / Accident. Only an operator
 * closes one, as repaired or as the wrong lantern; a project, construction or
 * accident report also asks for a review when its lifecycle period ends.
 */

// The lifecycle exceptions a report can put a lantern in (the right panel's
// Asset conditions rows). node_issue -- a crew found the node
// broken -- is listed with Project, as it always has been.
export const FIELD_REPORT_PROBLEM_LABELS = Object.freeze({
  project: 'Project / Construction',
  accident: 'Accident pole',
  node_issue: 'Node found broken',
  decommissioned: 'Decommissioned',
  newly_installed: 'Newly installed',
});

/*
 * "Newly installed" (user, 16 Nov 2026): the lantern was installed or replaced
 * at a given time. Saved closed (as replaced, at that time), so the lantern is
 * listed under Asset conditions > Newly Installed from then for the highlight
 * period and stays in service.
 */
export const INSTALLATION_REPORT_TYPE = 'newly_installed';

/*
 * Issues an operator adds by hand (user rule 6 Nov 2026): every row of the
 * right panel's Device faults and Site issues sections. Every fault the system
 * detects on a node counts as a Lantern fault, so Node fault is fed only by
 * these. Such a report keeps the lantern in service -- no X, its own ON / OFF
 * -- and adds it to the row below until an operator closes the report.
 */
export const FIELD_ISSUE_LABELS = Object.freeze({
  lantern_fault: 'Lantern fault',
  node_fault: 'Node fault',
  node_degraded: 'Node degraded',
  group_power_loss: 'Group power loss / Blackout',
  supply_loss: 'Individual supply loss',
  late_power_on: 'Late power ON',
  under_voltage: 'Under-voltage (below 206 V)',
  over_voltage: 'Over-voltage (above 260 V)',
});
// The section and row a reported issue is counted under.
export const FIELD_ISSUE_ROW = Object.freeze({
  lantern_fault: 'Device faults › Lantern fault',
  node_fault: 'Device faults › Node fault',
  node_degraded: 'Device faults › Node degraded',
  group_power_loss: 'Site issues › Group power loss / Blackout',
  supply_loss: 'Site issues › Individual supply loss',
  late_power_on: 'Site issues › Late power ON',
  under_voltage: 'Site issues › Under-voltage / Over-voltage',
  over_voltage: 'Site issues › Under-voltage / Over-voltage',
});
export const DEVICE_ISSUE_TYPES = Object.freeze(['lantern_fault', 'node_fault', 'node_degraded']);
export const SITE_ISSUE_TYPES = Object.freeze([
  'group_power_loss',
  'supply_loss',
  'late_power_on',
  'under_voltage',
  'over_voltage',
]);
export const isFieldIssueReportType = (type) =>
  Object.prototype.hasOwnProperty.call(FIELD_ISSUE_LABELS, String(type || ''));

// The out-of-service types a new report or a review can choose (user, 6 Nov
// 2026: "Node found broken" is meaningless -- a broken node is a Node fault
// report now). node_issue keeps its label for the reports already open.
export const OFFERED_LIFECYCLE_TYPES = Object.freeze(['project', 'accident', 'decommissioned']);

export const FIELD_REPORT_LIFECYCLE_ROW = Object.freeze({
  project: 'Project / Construction',
  accident: 'Accident pole',
  node_issue: 'Project / Construction',
  decommissioned: 'Decommissioned',
});

// The types that run for a lifecycle period (Settings > Asset conditions;
// the user's lifecycle table, 2026-10-15: Project / Construction 90 days,
// Accident pole 30). At its end the lantern stays out of service as it is
// until an operator reviews it: update / restore, extend, decommission or
// replace. Decommissioned is permanent.
export const REVIEWED_REPORT_TYPES = Object.freeze(['project', 'accident']);

// How a report was closed, for the card's earlier reports.
export const FIELD_REPORT_CLOSED_LABELS = Object.freeze({
  repaired: 'Repaired',
  cancelled: 'Wrong lantern',
  restored: 'Back in service',
  replaced: 'Replaced',
});
export const isReviewedReportType = (type) => REVIEWED_REPORT_TYPES.includes(String(type || ''));

// Every open report, for the city view's lifecycle counts.
export const listOpenFieldReports = (options) =>
  apiGet('/field-reports?status=open&limit=500', options);

export const listLanternFieldReports = (nodeId, options) =>
  apiGet(`/field-reports?status=all&limit=20&node_id=${encodeURIComponent(nodeId)}`, options);

export const createFieldReport = (payload) => apiPost('/field-reports', payload);

export const closeFieldReport = (id, { outcome, note }) =>
  apiPatch(`/field-reports/${encodeURIComponent(id)}/close`, { outcome, note });

// The lifecycle review: { action: 'restore', status, note },
// { action: 'extend', days, note }, { action: 'decommission', note } or
// { action: 'replace', replacement_node_id?, note }.
export const updateFieldReportLifecycle = (id, payload) =>
  apiPatch(`/field-reports/${encodeURIComponent(id)}/lifecycle`, payload);

// Hide a decommissioned lantern from the live map, or show it again.
export const setFieldReportMapVisibility = (id, hidden) =>
  apiPatch(`/field-reports/${encodeURIComponent(id)}/visibility`, { hidden: Boolean(hidden) });

// One photo per request, so a report with three never has to fit one body.
export const uploadFieldReportPhoto = (id, { data, kind = 'report' }) =>
  apiPost(`/field-reports/${encodeURIComponent(id)}/photos`, { data, kind }, { timeout: 30000 });

export const fieldReportPhotoUrl = (reportId, photoId) =>
  `${getApiBase()}/field-reports/${encodeURIComponent(reportId)}/photos/${encodeURIComponent(photoId)}`;

// Phone photos are several MB; the report needs a legible picture, not the
// original. Longest side 1600 px as JPEG lands at a few hundred KB, which
// keeps each upload well under the API's 2 MB body limit.
const MAX_PHOTO_EDGE = 1600;

export async function shrinkPhotoForUpload(
  file,
  { maxEdge = MAX_PHOTO_EDGE, quality = 0.82 } = {},
) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    bitmap.close?.();
  }
}
