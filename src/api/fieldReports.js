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
});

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
export const listOpenFieldReports = (options) => apiGet('/field-reports?status=open&limit=500', options);

export const listLanternFieldReports = (nodeId, options) => apiGet(
  `/field-reports?status=all&limit=20&node_id=${encodeURIComponent(nodeId)}`,
  options,
);

export const createFieldReport = (payload) => apiPost('/field-reports', payload);

export const closeFieldReport = (id, { outcome, note }) => apiPatch(
  `/field-reports/${encodeURIComponent(id)}/close`,
  { outcome, note },
);

// The lifecycle review: { action: 'restore', status, note },
// { action: 'extend', days, note }, { action: 'decommission', note } or
// { action: 'replace', replacement_node_id?, note }.
export const updateFieldReportLifecycle = (id, payload) => apiPatch(
  `/field-reports/${encodeURIComponent(id)}/lifecycle`,
  payload,
);

// Hide a decommissioned lantern from the live map, or show it again.
export const setFieldReportMapVisibility = (id, hidden) => apiPatch(
  `/field-reports/${encodeURIComponent(id)}/visibility`,
  { hidden: Boolean(hidden) },
);

// One photo per request, so a report with three never has to fit one body.
export const uploadFieldReportPhoto = (id, { data, kind = 'report' }) => apiPost(
  `/field-reports/${encodeURIComponent(id)}/photos`,
  { data, kind },
  { timeout: 30000 },
);

export const fieldReportPhotoUrl = (reportId, photoId) => (
  `${getApiBase()}/field-reports/${encodeURIComponent(reportId)}/photos/${encodeURIComponent(photoId)}`
);

// Phone photos are several MB; the report needs a legible picture, not the
// original. Longest side 1600 px as JPEG lands at a few hundred KB, which
// keeps each upload well under the API's 2 MB body limit.
const MAX_PHOTO_EDGE = 1600;

export async function shrinkPhotoForUpload(file, { maxEdge = MAX_PHOTO_EDGE, quality = 0.82 } = {}) {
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
