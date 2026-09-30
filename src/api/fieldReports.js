import { apiGet, apiPatch, apiPost, getApiBase } from './client.js';

/*
 * Field reports: a problem the field team found on site that the system did
 * not detect, entered by an operator (s5-api fieldReportController). While a
 * report is open the lantern is out of service: the map draws it with an X
 * and counts it under OFF > Project / construction. Only an operator closes
 * one, as repaired or as the wrong lantern.
 */

export const FIELD_REPORT_PROBLEM_LABELS = Object.freeze({
  node_issue: 'Node issue',
});

export const listLanternFieldReports = (nodeId, options) => apiGet(
  `/field-reports?status=all&limit=20&node_id=${encodeURIComponent(nodeId)}`,
  options,
);

export const createFieldReport = (payload) => apiPost('/field-reports', payload);

export const closeFieldReport = (id, { outcome, note }) => apiPatch(
  `/field-reports/${encodeURIComponent(id)}/close`,
  { outcome, note },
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
