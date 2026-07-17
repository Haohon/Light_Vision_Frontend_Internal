import { apiGet, apiPatch } from './client';

export const listMaintenanceIssues = () => apiGet('/maintenance/reports');

export const updateMaintenanceIssue = (id, data) => (
  apiPatch(`/maintenance/reports/${encodeURIComponent(id)}/action-note`, data)
);

export default {
  listMaintenanceIssues,
  updateMaintenanceIssue,
};
