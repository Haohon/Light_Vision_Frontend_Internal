import { asArray } from '../../api/client';

export const ISSUE_STATUSES = [
  'open',
  'in_progress',
  'on_hold',
  'resolved',
];

const firstValue = (...values) => values.find((value) => value !== undefined && value !== null && value !== '');

export const normalizeText = (value) => String(value || '').trim().toLowerCase();

export const normalizeIssue = (raw = {}) => {
  return {
    ...raw,
    id: firstValue(raw.id, raw.ticket_id),
    issueNumber: firstValue(raw.issueNumber, raw.issue_number, raw.ticket_number),
    title: firstValue(raw.issueType, raw.issue_type, raw.title, raw.type, 'Maintenance issue'),
    issueType: firstValue(raw.issueType, raw.issue_type, raw.title, raw.type, 'Maintenance issue'),
    status: normalizeText(firstValue(raw.status, raw.issue_status, raw.state, 'open')).replace(/\s+/g, '_'),
    assetId: firstValue(raw.assetId, raw.asset_id, raw.device_id, '-'),
    lanternId: firstValue(raw.lanternId, raw.lantern_id),
    poleId: firstValue(raw.poleId, raw.pole_id),
    location: firstValue(raw.location, raw.site, '-'),
    latitude: firstValue(raw.lat, raw.latitude),
    longitude: firstValue(raw.lon, raw.longitude, raw.lng),
    actionNote: firstValue(raw.actionNote, raw.action_note, ''),
    createdAt: firstValue(raw.created_at, raw.createdAt, raw.opened_at),
    updatedAt: firstValue(raw.updated_at, raw.updatedAt, raw.modified_at),
  };
};

export const normalizeIssueList = (payload) => (
  asArray(payload?.issues || payload?.maintenance_issues || payload).map(normalizeIssue)
);

export const formatIssueStatus = (status) => {
  const labels = {
    open: 'To-do',
    in_progress: 'In Progress',
    on_hold: 'On Hold',
    resolved: 'Resolved',
    verified: 'Verified',
  };
  return labels[status] || String(status || 'open').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export const formatIssueDate = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};
