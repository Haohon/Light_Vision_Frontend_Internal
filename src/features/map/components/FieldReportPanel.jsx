/* eslint-disable react/prop-types */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CircleCheck,
  CircleX,
  Eye,
  EyeOff,
  ImagePlus,
  Undo2,
  X,
} from 'lucide-react';
import {
  DEVICE_ISSUE_TYPES,
  FIELD_ISSUE_LABELS,
  FIELD_ISSUE_ROW,
  FIELD_REPORT_CLOSED_LABELS,
  FIELD_REPORT_LIFECYCLE_ROW,
  FIELD_REPORT_PROBLEM_LABELS,
  INSTALLATION_REPORT_TYPE,
  OFFERED_LIFECYCLE_TYPES,
  SITE_ISSUE_TYPES,
  isFieldIssueReportType,
  closeFieldReport,
  createFieldReport,
  fieldReportPhotoUrl,
  isReviewedReportType,
  setFieldReportMapVisibility,
  shrinkPhotoForUpload,
  updateFieldReportLifecycle,
  uploadFieldReportPhoto,
} from '../../../api/fieldReports';
import { getAssetLifecycleSettings } from '../../../api/settings';
import { queryKeys } from '../../../query/queryKeys';
import { getHeartbeatTimeMs, isRecordFreshForDisplay } from '../../../utils/lanternStatus';
import { OUT_OF_SERVICE_COLOR } from '../outOfServiceIcon';

/*
 * The Lantern Details drawer's "Field report" tab.
 *
 * For a problem the field team found on site that the system did not detect,
 * such as a node found broken during a maintenance check. Marking it puts the
 * lantern out of service: an X on the map, counted under OFF > Project /
 * construction instead of FAULT. Nothing clears it automatically --
 * a replaced node may come back under a new id, and a broken one can still
 * send readings -- so an operator closes it, as repaired or as the wrong
 * lantern, with a note either way.
 *
 * Project / construction and accident pole reports also run for a lifecycle
 * period (Settings > Asset conditions; user, 2026-10-15): the operator gives a
 * start date, a duration or an expiry date, and remarks. At its end the
 * lantern stays out of service exactly as it is until the operator submits
 * the Asset Lifecycle Review: update / restore, extend, decommission or
 * replace.
 */

const MAX_PHOTOS = 3;

const formatReportTime = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

// A datetime-local input's value, in the browser's own time zone.
const toLocalInputValue = (date = new Date()) => {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const errorText = (error, fallback) => error?.body?.error || fallback;

const DAY_MS = 24 * 60 * 60 * 1000;

const formatReportDate = (value) => {
  const date = value instanceof Date ? value : new Date(value || '');
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

// "in 12 days", "today", "3 days ago": whole days to the end of the period.
const relativeDays = (value, nowMs = Date.now()) => {
  const endsMs = Date.parse(value || '');
  if (!Number.isFinite(endsMs)) return '';
  const days = Math.round((endsMs - nowMs) / DAY_MS);
  if (days === 0) return 'today';
  if (days > 0) return `in ${days} day${days === 1 ? '' : 's'}`;
  return `${-days} day${days === -1 ? '' : 's'} ago`;
};

// The lifecycle periods set under Settings > Asset conditions, shared with
// the Settings page through the query cache.
function useLifecyclePeriods(enabled = true) {
  const query = useQuery({
    queryKey: queryKeys.settings.assetLifecycle,
    queryFn: ({ signal }) => getAssetLifecycleSettings({ signal }),
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return query.data || null;
}

const LABEL_CLASS =
  'block text-[9px] font-black uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400';
const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-200 bg-white/80 px-2 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-cyan-400/50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100';
const PRIMARY_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.06em] text-white shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60';
const SECONDARY_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.06em] text-slate-700 transition hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800';

function PhotoPicker({ files, onChange, disabled, label = 'Photos (optional)' }) {
  const addFiles = (event) => {
    const picked = Array.from(event.target.files || []).filter((file) =>
      file.type.startsWith('image/'),
    );
    event.target.value = '';
    onChange([...files, ...picked].slice(0, MAX_PHOTOS));
  };
  return (
    <div>
      <span className={LABEL_CLASS}>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {files.map((file, index) => (
          <span
            key={`${file.name}-${index}`}
            className="inline-flex max-w-[11rem] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <span className="truncate">{file.name}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(files.filter((_, fileIndex) => fileIndex !== index))}
              className="shrink-0 rounded text-slate-400 hover:text-rose-500"
              aria-label={`Remove ${file.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {files.length < MAX_PHOTOS && (
          <label
            className={`${SECONDARY_BUTTON_CLASS} relative cursor-pointer ${disabled ? 'pointer-events-none opacity-60' : ''}`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Add photo
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={disabled}
              onChange={addFiles}
            />
          </label>
        )}
      </div>
    </div>
  );
}

function PhotoStrip({ report, kind }) {
  const photos = (report.photos || []).filter((photo) => !kind || photo.kind === kind);
  if (!photos.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {photos.map((photo) => {
        const url = fieldReportPhotoUrl(report.id, photo.id);
        return (
          <a
            key={photo.id}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="block h-16 w-16 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            title="Open the full photo"
          >
            <img
              src={url}
              alt="Field report photo"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </a>
        );
      })}
    </div>
  );
}

// Uploads one at a time; a failed photo does not undo the report.
async function uploadPhotos(reportId, files, kind) {
  let failed = 0;
  for (const file of files) {
    try {
      const data = await shrinkPhotoForUpload(file);
      await uploadFieldReportPhoto(reportId, { data, kind });
    } catch {
      failed += 1;
    }
  }
  return failed;
}

function DetailLine({ label, children }) {
  return (
    <div className="flex min-w-0 gap-2 text-[11px]">
      <span className="w-24 shrink-0 font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="min-w-0 font-semibold text-slate-800 [overflow-wrap:anywhere] dark:text-slate-100">
        {children}
      </span>
    </div>
  );
}

const placeLine = (report) =>
  [report.pole_id ? `Pole ${report.pole_id}` : null, report.jalan, report.parlimen]
    .filter(Boolean)
    .join(' · ');

// "Asset Lifecycle Review" (the user's operator input card, 2026-10-15): the
// four answers at the end of a project / construction or accident pole
// period. Until one is submitted the marker and status stay as they are.
const REVIEW_ACTIONS = [
  { id: 'restore', label: 'Update / Restore asset status' },
  { id: 'extend', label: 'Extend lifecycle (status unchanged)' },
  { id: 'decommission', label: 'Decommission asset' },
  { id: 'replace', label: 'Replace asset' },
];
const EXTENSION_DAYS = [30, 60, 90];
const PLACEHOLDER_IDS = new Set(['', '-', '1', '2', 'DEFAULT', 'NULL']);

// The lantern's own id where it has a real one, else its node.
const assetIdOf = (report) => {
  const lanternId = String(report.lantern_id || '').trim();
  return PLACEHOLDER_IDS.has(lanternId.toUpperCase())
    ? report.node_id || report.eui64 || '—'
    : lanternId;
};

function RadioOption({ name, value, checked, onChange, disabled, children }) {
  return (
    <label
      className={`relative flex cursor-pointer items-center gap-2.5 py-1 text-[12px] font-semibold text-slate-800 dark:text-slate-100 ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        disabled={disabled}
        className="peer sr-only"
      />
      <span
        className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 transition peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-400/60 ${checked ? 'border-slate-900 dark:border-white' : 'border-slate-400 dark:border-slate-500'}`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-slate-900 dark:bg-white" />}
      </span>
      {children}
    </label>
  );
}

function ReviewRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12px]">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-right font-black text-slate-900 dark:text-white">{children}</span>
    </div>
  );
}

function LifecycleReviewCard({ report, onDone, onCancel }) {
  const periods = useLifecyclePeriods();
  const [action, setAction] = useState('extend');
  const [extensionDays, setExtensionDays] = useState(30);
  const [newStatus, setNewStatus] = useState('in_service');
  const [replacementNodeId, setReplacementNodeId] = useState('');
  const [remarks, setRemarks] = useState('');
  // The site's latest photos, taken at the review (user, 21 Oct).
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const highlightDays = periods?.newly_installed?.days ?? 90;
  // An extension runs on from the end of the period, or from today once it
  // has passed (the API's extendedLifecycleEnd).
  const endsMs = Date.parse(report.lifecycle_ends_at || '');
  const extendedEnd = new Date(
    Math.max(Number.isFinite(endsMs) ? endsMs : 0, Date.now()) + extensionDays * DAY_MS,
  );
  const otherConditions = OFFERED_LIFECYCLE_TYPES.map((type) => [
    type,
    FIELD_REPORT_PROBLEM_LABELS[type],
  ]).filter(([type]) => type !== report.problem_type && type !== 'decommissioned');
  const newStatusPeriod = isReviewedReportType(newStatus) ? periods?.[newStatus]?.days : null;

  const submit = async (event) => {
    event.preventDefault();
    if (!remarks.trim()) {
      setError('Enter the review findings or justification first.');
      return;
    }
    setBusy(true);
    setError('');
    const note = remarks.trim();
    const payload = {
      restore: { action: 'restore', status: newStatus, note },
      extend: { action: 'extend', days: extensionDays, note },
      decommission: { action: 'decommission', note },
      replace: {
        action: 'replace',
        replacement_node_id: replacementNodeId.trim() || undefined,
        note,
      },
    }[action];
    try {
      await updateFieldReportLifecycle(report.id, payload);
    } catch (actionError) {
      setError(errorText(actionError, 'Could not save the review. Try again.'));
      setBusy(false);
      return;
    }
    // The review stands even if a photo fails, as a report does.
    const failed = files.length ? await uploadPhotos(report.id, files, 'review') : 0;
    if (failed) {
      window.alert(
        `The review is saved, but ${failed} photo${failed === 1 ? '' : 's'} could not be uploaded.`,
      );
    }
    onDone();
  };

  const hint = 'mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400';
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white/80 p-3 dark:border-white/10 dark:bg-black/40"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-black text-slate-900 dark:text-white">
          Asset Lifecycle Review
        </h4>
        {report.review_due ? (
          <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-black text-orange-600 dark:text-orange-400">
            Expired
          </span>
        ) : (
          <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[10px] font-black text-slate-600 dark:text-slate-300">
            Active · ends {relativeDays(report.lifecycle_ends_at)}
          </span>
        )}
      </div>
      <div className="space-y-1.5 px-1">
        <ReviewRow label="Asset ID">{assetIdOf(report)}</ReviewRow>
        <ReviewRow label="Category">
          {FIELD_REPORT_PROBLEM_LABELS[report.problem_type] || report.problem_type}
        </ReviewRow>
        <ReviewRow label="Lifecycle end">{formatReportDate(report.lifecycle_ends_at)}</ReviewRow>
      </div>

      <div>
        <div className="mb-1 text-[12px] font-black text-slate-800 dark:text-slate-100">
          Operator action
        </div>
        {REVIEW_ACTIONS.map((option) => (
          <RadioOption
            key={option.id}
            name={`review-action-${report.id}`}
            value={option.id}
            checked={action === option.id}
            onChange={setAction}
            disabled={busy}
          >
            {option.label}
          </RadioOption>
        ))}
      </div>

      <div className="px-1">
        {action === 'restore' && (
          <label className="block">
            <span className="text-[12px] font-black text-slate-800 dark:text-slate-100">
              New status
            </span>
            <select
              value={newStatus}
              onChange={(event) => setNewStatus(event.target.value)}
              disabled={busy}
              className={`${INPUT_CLASS} max-w-xs`}
            >
              <option value="in_service">Back in service (restore)</option>
              {otherConditions.map(([type, label]) => (
                <option key={type} value={type}>
                  {label}
                </option>
              ))}
            </select>
            <span className={`block ${hint}`}>
              {newStatus === 'in_service'
                ? 'The out-of-service marker is removed and the lantern is counted normally again.'
                : `The lantern moves to Asset conditions › ${FIELD_REPORT_LIFECYCLE_ROW[newStatus]}${newStatusPeriod ? `, with a new ${newStatusPeriod}-day period from today` : ''}.`}
            </span>
          </label>
        )}
        {action === 'extend' && (
          <div>
            <div className="text-[12px] font-black text-slate-800 dark:text-slate-100">
              Extension period
            </div>
            <div className="flex flex-wrap gap-x-5">
              {EXTENSION_DAYS.map((days) => (
                <RadioOption
                  key={days}
                  name={`extension-${report.id}`}
                  value={days}
                  checked={extensionDays === days}
                  onChange={setExtensionDays}
                  disabled={busy}
                >
                  {days} days
                </RadioOption>
              ))}
            </div>
            <p className={hint}>
              Existing asset category and map marker remain unchanged. Next review on{' '}
              {formatReportDate(extendedEnd)}.
            </p>
          </div>
        )}
        {action === 'decommission' && (
          <p className={hint}>
            Permanent, with no expiry: the lantern moves to Asset conditions › Decommissioned and is
            not reviewed again.
          </p>
        )}
        {action === 'replace' && (
          <label className="block">
            <span className="text-[12px] font-black text-slate-800 dark:text-slate-100">
              New node ID (if the node was changed)
            </span>
            <input
              type="text"
              value={replacementNodeId}
              onChange={(event) => setReplacementNodeId(event.target.value)}
              maxLength={64}
              disabled={busy}
              placeholder="e.g. 7D04"
              className={`${INPUT_CLASS} max-w-xs`}
            />
            <span className={`block ${hint}`}>
              The lantern returns to service and is shown as Newly Installed (green ring) for{' '}
              {highlightDays} days from today.
            </span>
          </label>
        )}
      </div>

      <label className="block">
        <span className="text-[12px] font-black text-slate-800 dark:text-slate-100">
          Operator remarks
        </span>
        <textarea
          value={remarks}
          onChange={(event) => setRemarks(event.target.value)}
          rows={2}
          maxLength={2000}
          required
          disabled={busy}
          placeholder="Enter review findings or justification..."
          className={INPUT_CLASS}
        />
      </label>
      <PhotoPicker
        files={files}
        onChange={setFiles}
        disabled={busy}
        label="Latest photos (optional)"
      />
      {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="submit"
          disabled={busy}
          className={`${PRIMARY_BUTTON_CLASS} bg-amber-600 hover:bg-amber-500`}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {busy ? 'Saving…' : 'Submit review'}
        </button>
        {onCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={SECONDARY_BUTTON_CLASS}
          >
            <Undo2 className="h-3.5 w-3.5" />
            Back
          </button>
        )}
      </div>
    </form>
  );
}

const LIFECYCLE_ACTION_LABELS = Object.freeze({
  extended: 'Last extended',
  decommissioned: 'Decommissioned',
  updated: 'Status updated',
});

// The lifecycle period of a project / construction or accident report, and
// what was last done about it.
function LifecycleLines({ report }) {
  const actionLabel = LIFECYCLE_ACTION_LABELS[report.lifecycle_action];
  if (!report.lifecycle_ends_at && !actionLabel) return null;
  return (
    <>
      {report.lifecycle_ends_at && (
        <DetailLine label="Period">
          {report.lifecycle_days ? `${report.lifecycle_days} days · ` : ''}
          {report.review_due ? 'ended' : 'ends'} {formatReportDate(report.lifecycle_ends_at)} (
          {relativeDays(report.lifecycle_ends_at)})
          {Number(report.extended_count) > 0
            ? ` · extended ${report.extended_count} time${Number(report.extended_count) === 1 ? '' : 's'}`
            : ''}
        </DetailLine>
      )}
      {actionLabel && (
        <DetailLine label={actionLabel}>
          {formatReportTime(report.lifecycle_action_at)}
          {report.lifecycle_action_by_name ? ` by ${report.lifecycle_action_by_name}` : ''}
          {report.previous_problem_type && report.lifecycle_action !== 'extended'
            ? ` · was ${FIELD_REPORT_PROBLEM_LABELS[report.previous_problem_type] || report.previous_problem_type}`
            : ''}
          {report.lifecycle_note ? ` · ${report.lifecycle_note}` : ''}
        </DetailLine>
      )}
    </>
  );
}

// A decommissioned lantern can be taken off the live map (user, 2026-10-16).
// It stays listed under Asset conditions > Decommissioned, where picking the
// row shows it again, and search still finds it.
function MapVisibilityControl({ report, canManage, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hidden = report.hidden_from_map === true;
  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      await setFieldReportMapVisibility(report.id, !hidden);
      onChanged();
    } catch (toggleError) {
      setError(errorText(toggleError, 'Could not change this. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/60 p-2 dark:border-slate-700/70 dark:bg-slate-900/50">
      <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
        {hidden
          ? `Hidden from the live map${report.hidden_by_name ? ` by ${report.hidden_by_name}` : ''}${report.hidden_at ? ` on ${formatReportTime(report.hidden_at)}` : ''}. It is still listed under Asset conditions › Decommissioned; picking that row shows it on the map.`
          : 'Shown on the live map with an X. A retired lantern can be hidden from the map; it stays listed under Asset conditions › Decommissioned.'}
      </p>
      {canManage && (
        <button type="button" onClick={toggle} disabled={busy} className={SECONDARY_BUTTON_CLASS}>
          {hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {busy ? 'Saving…' : hidden ? 'Show on map' : 'Hide from map'}
        </button>
      )}
      {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>}
    </div>
  );
}

function OpenReport({ node, report, canManage, onChanged }) {
  // null, 'repaired' or 'cancelled' (closing), or 'review' (the lifecycle
  // review card, open by itself once the period has ended).
  const [closing, setClosing] = useState(null);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reviewed = isReviewedReportType(report.problem_type);
  const showReview = reviewed && (report.review_due || closing === 'review');
  // An issue added by hand keeps the lantern in service (6 Nov).
  const isIssue = isFieldIssueReportType(report.problem_type);

  // The node has sent a reading since the report: maybe fixed or replaced.
  // Only a prompt -- a broken node can still report.
  const lastHeardMs = getHeartbeatTimeMs(node);
  const reportedSince =
    isRecordFreshForDisplay(node) &&
    Number.isFinite(lastHeardMs) &&
    lastHeardMs > Date.parse(report.reported_at || report.found_at || '');

  const submitClose = async (event) => {
    event.preventDefault();
    if (!note.trim()) {
      setError('Add a note first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (closing === 'repaired' && files.length) await uploadPhotos(report.id, files, 'repair');
      await closeFieldReport(report.id, { outcome: closing, note: note.trim() });
      onChanged();
    } catch (closeError) {
      setError(errorText(closeError, 'Could not update this report. Try again.'));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {isIssue ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-rose-600 text-white">
            <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
          <span className="text-sm font-black text-slate-900 dark:text-white">Reported issue</span>
          <span className="rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-rose-700 dark:text-rose-200">
            {FIELD_ISSUE_LABELS[report.problem_type]}
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="grid h-6 w-6 place-items-center rounded-full text-white"
            style={{ backgroundColor: OUT_OF_SERVICE_COLOR }}
          >
            <X className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
          <span className="text-sm font-black text-slate-900 dark:text-white">Out of service</span>
          <span className="rounded border border-slate-400/40 bg-slate-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
            {FIELD_REPORT_PROBLEM_LABELS[report.problem_type] || 'Problem'}
          </span>
        </div>
      )}
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
        {isIssue
          ? `Counted under ${FIELD_ISSUE_ROW[report.problem_type]} until someone closes this report. The lantern stays in service and keeps its own ON / OFF.`
          : reviewed && report.lifecycle_ends_at
            ? `Shown with an X on the map and listed under Asset conditions › ${FIELD_REPORT_LIFECYCLE_ROW[report.problem_type]} until ${formatReportDate(report.lifecycle_ends_at)}. Then an operator reviews it; the marker and status stay as they are until they do.`
            : `Shown with an X on the map and listed under Asset conditions › ${FIELD_REPORT_LIFECYCLE_ROW[report.problem_type] || FIELD_REPORT_LIFECYCLE_ROW.node_issue} until someone closes it.`}
      </p>
      {report.review_due && (
        <div className="flex gap-2 rounded-lg border border-amber-400/50 bg-amber-500/10 px-2 py-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-200">
          <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Pending review: the{' '}
            {(FIELD_REPORT_PROBLEM_LABELS[report.problem_type] || 'report').toLowerCase()} period
            ended on {formatReportDate(report.lifecycle_ends_at)}.{' '}
            {canManage
              ? 'Choose an action in the review below.'
              : 'An operator or manager needs to review it.'}
          </span>
        </div>
      )}
      <div className="space-y-1 rounded-lg border border-slate-200/80 bg-white/60 p-2 dark:border-slate-700/70 dark:bg-slate-900/50">
        <DetailLine label="Found on site">{formatReportTime(report.found_at)}</DetailLine>
        <DetailLine label="Reported by">
          {report.reported_by_name || 'Unknown'} · entered {formatReportTime(report.reported_at)}
        </DetailLine>
        {placeLine(report) && <DetailLine label="Place">{placeLine(report)}</DetailLine>}
        {report.note && <DetailLine label="Note">{report.note}</DetailLine>}
        <LifecycleLines report={report} />
      </div>
      <PhotoStrip report={report} kind="report" />
      {(report.photos || []).some((photo) => photo.kind === 'review') && (
        <div>
          <span className={LABEL_CLASS}>Review photos</span>
          <div className="mt-1">
            <PhotoStrip report={report} kind="review" />
          </div>
        </div>
      )}
      {report.problem_type === 'decommissioned' && (
        <MapVisibilityControl report={report} canManage={canManage} onChanged={onChanged} />
      )}

      {reportedSince && (
        <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-200">
          This node has reported since it was marked. If it has been fixed, mark it as repaired.
        </div>
      )}

      {canManage && showReview && (
        <LifecycleReviewCard
          report={report}
          onDone={onChanged}
          onCancel={report.review_due ? null : () => setClosing(null)}
        />
      )}

      {canManage && !closing && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {reviewed ? (
            !report.review_due && (
              <button
                type="button"
                onClick={() => setClosing('review')}
                className={`${PRIMARY_BUTTON_CLASS} bg-amber-600 hover:bg-amber-500`}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Review lifecycle
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => setClosing('repaired')}
              className={`${PRIMARY_BUTTON_CLASS} bg-emerald-600 hover:bg-emerald-500`}
            >
              <CircleCheck className="h-3.5 w-3.5" />
              Mark as repaired
            </button>
          )}
          <button
            type="button"
            onClick={() => setClosing('cancelled')}
            className={SECONDARY_BUTTON_CLASS}
          >
            <CircleX className="h-3.5 w-3.5" />
            Wrong lantern
          </button>
        </div>
      )}

      {canManage && (closing === 'repaired' || closing === 'cancelled') && (
        <form
          onSubmit={submitClose}
          className="space-y-2 rounded-lg border border-slate-200/80 bg-white/60 p-2 dark:border-slate-700/70 dark:bg-slate-900/50"
        >
          <label className="block">
            <span className={LABEL_CLASS}>
              {closing === 'repaired' ? 'What was done' : 'Why this is the wrong lantern'}
            </span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={2000}
              required
              disabled={busy}
              placeholder={
                closing === 'repaired'
                  ? 'e.g. Node replaced, lamp tested ON'
                  : 'e.g. The broken node is on the next pole'
              }
              className={INPUT_CLASS}
            />
          </label>
          {closing === 'repaired' && (
            <PhotoPicker
              files={files}
              onChange={setFiles}
              disabled={busy}
              label="Photos after repair (optional)"
            />
          )}
          {error && (
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="submit"
              disabled={busy}
              className={`${PRIMARY_BUTTON_CLASS} ${closing === 'repaired' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-slate-600 hover:bg-slate-500'}`}
            >
              {busy
                ? 'Saving…'
                : closing === 'repaired'
                  ? 'Confirm repaired'
                  : 'Confirm wrong lantern'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setClosing(null);
                setError('');
              }}
              className={SECONDARY_BUTTON_CLASS}
            >
              <Undo2 className="h-3.5 w-3.5" />
              Back
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function NewReportForm({ node, onChanged }) {
  const [foundAt, setFoundAt] = useState(() => toLocalInputValue());
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [problemType, setProblemType] = useState('node_fault');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacementNode, setReplacementNode] = useState('');
  const periods = useLifecyclePeriods();
  // A Device faults / Site issues row, added by hand (6 Nov): in service.
  const isIssue = isFieldIssueReportType(problemType);
  // A lantern installed or replaced (16 Nov): recorded, not reported.
  const isInstallation = problemType === INSTALLATION_REPORT_TYPE;
  const highlightDays = periods?.newly_installed?.days ?? 90;
  const reviewed = isReviewedReportType(problemType);
  const period = reviewed ? periods?.[problemType] || null : null;
  // Duration and expiry date are one choice, shown both ways (user,
  // 2026-10-15: "start date + duration / expiry date + remarks"). null means
  // untouched: the category's default from Settings. Once typed in, the text
  // is the operator's own, empty included, so it can be cleared and retyped
  // from the keyboard (user, 2026-10-16).
  const [durationText, setDurationText] = useState(null);
  const defaultDays = period?.days ?? (problemType === 'accident' ? 30 : 90);
  const minDays = period?.min ?? 7;
  const maxDays = period?.max ?? 365;
  const durationShown = durationText ?? String(defaultDays);
  const durationDays = durationShown === '' ? Number.NaN : Number(durationShown);
  const typeDuration = (value) => setDurationText(String(value).replace(/\D/g, '').slice(0, 3));
  const stepDuration = (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const current = Number.isInteger(durationDays) ? durationDays : defaultDays;
    const next = Math.min(maxDays, Math.max(minDays, current + (event.key === 'ArrowUp' ? 1 : -1)));
    setDurationText(String(next));
  };
  const startMs = Date.parse(foundAt);
  const expiryValue =
    Number.isFinite(startMs) && Number.isInteger(durationDays)
      ? toLocalInputValue(new Date(startMs + durationDays * DAY_MS)).slice(0, 10)
      : '';
  const changeExpiry = (value) => {
    // The expiry date at the start's clock time: a whole number of days.
    const endMs = Date.parse(`${value}T${foundAt.slice(11, 16) || '00:00'}`);
    if (!Number.isFinite(endMs) || !Number.isFinite(startMs)) return;
    setDurationText(String(Math.round((endMs - startMs) / DAY_MS)));
  };
  const changeType = (value) => {
    setProblemType(value);
    setDurationText(null);
  };

  const submit = async (event) => {
    event.preventDefault();
    const foundDate = new Date(foundAt);
    if (Number.isNaN(foundDate.getTime())) {
      setError(
        isInstallation
          ? 'Enter when the lantern was installed.'
          : reviewed
            ? 'Enter the start date.'
            : 'Enter when the problem was found.',
      );
      return;
    }
    if (
      reviewed &&
      (!Number.isInteger(durationDays) || durationDays < minDays || durationDays > maxDays)
    ) {
      setError(`The duration must be between ${minDays} and ${maxDays} days.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const report = await createFieldReport({
        node_id: node.node_id,
        eui64: node.eui64,
        lantern_id: node.lantern_id,
        group_id: node.group_id,
        parlimen: node.parlimen,
        jalan: node.jalan,
        lat: node.lat,
        lng: node.lng ?? node.lon,
        problem_type: problemType,
        found_at: foundDate.toISOString(),
        ...(reviewed ? { lifecycle_days: durationDays } : {}),
        ...(isInstallation && replacementNode.trim()
          ? { replacement_node_id: replacementNode.trim() }
          : {}),
        note: note.trim(),
      });
      const failed = files.length ? await uploadPhotos(report.id, files, 'report') : 0;
      if (failed) {
        window.alert(
          `The report is saved, but ${failed} photo${failed === 1 ? '' : 's'} could not be uploaded.`,
        );
      }
      onChanged();
    } catch (createError) {
      setError(
        createError?.status === 409
          ? 'This lantern already has an open report.'
          : errorText(createError, 'Could not save the report. Try again.'),
      );
      if (createError?.status === 409) onChanged();
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <div>
        <h4 className="text-sm font-black text-slate-900 dark:text-white">
          {isInstallation ? 'Record a new or replaced lantern' : 'Report a problem found on site'}
        </h4>
        <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {isInstallation
            ? `Records when this lantern was installed or replaced. It is listed under Asset conditions › Newly Installed for ${highlightDays} days from that time (set in Settings › Asset conditions) and stays in service: its faults still count.`
            : isIssue
              ? `Adds this lantern to ${FIELD_ISSUE_ROW[problemType]}, counted on the map, the area list and Statistics until the report is closed. The lantern stays in service.`
              : 'For a lantern that is not expected to work: taken down, retired or replaced without a node. It shows with an X on the map, raises no fault, and is listed under Asset conditions until the report is closed.'}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className={LABEL_CLASS}>{isInstallation ? 'What was done' : "What's wrong"}</span>
          <select
            value={problemType}
            onChange={(event) => changeType(event.target.value)}
            disabled={busy}
            className={INPUT_CLASS}
          >
            <optgroup label="Device faults">
              {DEVICE_ISSUE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {FIELD_ISSUE_LABELS[value]}
                </option>
              ))}
            </optgroup>
            <optgroup label="Site issues">
              {SITE_ISSUE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {FIELD_ISSUE_LABELS[value]}
                </option>
              ))}
            </optgroup>
            <optgroup label="In service (Asset conditions)">
              <option value={INSTALLATION_REPORT_TYPE}>
                {FIELD_REPORT_PROBLEM_LABELS[INSTALLATION_REPORT_TYPE]}
              </option>
            </optgroup>
            <optgroup label="Out of service (Asset conditions)">
              {OFFERED_LIFECYCLE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {FIELD_REPORT_PROBLEM_LABELS[value]}
                </option>
              ))}
            </optgroup>
          </select>
          {reviewed && (
            <span className="mt-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Reviewed by an operator when its period ends (standard {defaultDays} days, set in
              Settings › Asset conditions).
            </span>
          )}
          {problemType === 'decommissioned' && (
            <span className="mt-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Permanent, with no expiry.
            </span>
          )}
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>
            {isInstallation
              ? 'When was it installed'
              : reviewed
                ? 'Start date'
                : 'When was it found'}
          </span>
          <input
            type="datetime-local"
            value={foundAt}
            // An installation older than the longest highlight period (180
            // days) could never show as Newly Installed; the API refuses it.
            min={
              isInstallation ? toLocalInputValue(new Date(Date.now() - 180 * DAY_MS)) : undefined
            }
            max={toLocalInputValue()}
            onChange={(event) => setFoundAt(event.target.value)}
            required
            disabled={busy}
            className={INPUT_CLASS}
          />
        </label>
      </div>
      {reviewed && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className={LABEL_CLASS}>Duration (days)</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              aria-label={`Duration in days, ${minDays} to ${maxDays}`}
              value={durationShown}
              onChange={(event) => typeDuration(event.target.value)}
              onKeyDown={stepDuration}
              onBlur={() => {
                if (durationText === '') setDurationText(null);
              }}
              placeholder={String(defaultDays)}
              disabled={busy}
              className={INPUT_CLASS}
            />
            <span className="mt-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {minDays}–{maxDays} days
            </span>
          </label>
          <label className="block">
            <span className={LABEL_CLASS}>Or expiry date</span>
            <input
              type="date"
              value={expiryValue}
              min={
                Number.isFinite(startMs)
                  ? toLocalInputValue(new Date(startMs + DAY_MS)).slice(0, 10)
                  : undefined
              }
              onChange={(event) => changeExpiry(event.target.value)}
              disabled={busy}
              className={INPUT_CLASS}
            />
          </label>
        </div>
      )}
      {isInstallation && (
        <label className="block">
          <span className={LABEL_CLASS}>New node id (optional)</span>
          <input
            type="text"
            value={replacementNode}
            onChange={(event) => setReplacementNode(event.target.value)}
            maxLength={64}
            autoComplete="off"
            disabled={busy}
            placeholder="Only if the node was changed too"
            className={INPUT_CLASS}
          />
        </label>
      )}
      <label className="block">
        <span className={LABEL_CLASS}>{reviewed ? 'Remarks' : 'Note (optional)'}</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          maxLength={2000}
          disabled={busy}
          placeholder={
            isInstallation
              ? 'e.g. Faulty lantern replaced'
              : problemType === 'accident'
                ? 'e.g. Pole hit by a lorry, cordoned off'
                : problemType === 'project'
                  ? 'e.g. Road widening works, contractor on site'
                  : isIssue
                    ? 'e.g. Node not responding, found during maintenance check'
                    : 'e.g. Node broken, found during maintenance check'
          }
          className={INPUT_CLASS}
        />
      </label>
      <PhotoPicker files={files} onChange={setFiles} disabled={busy} />
      {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>}
      {isInstallation ? (
        <button
          type="submit"
          disabled={busy}
          className={`${PRIMARY_BUTTON_CLASS} bg-emerald-600 hover:bg-emerald-500`}
        >
          <CircleCheck className="h-3.5 w-3.5" />
          {busy ? 'Saving…' : 'Record installation'}
        </button>
      ) : isIssue ? (
        <button
          type="submit"
          disabled={busy}
          className={`${PRIMARY_BUTTON_CLASS} bg-rose-600 hover:bg-rose-500`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {busy ? 'Saving…' : `Report ${FIELD_ISSUE_LABELS[problemType].toLowerCase()}`}
        </button>
      ) : (
        <button
          type="submit"
          disabled={busy}
          className={PRIMARY_BUTTON_CLASS}
          style={{ backgroundColor: OUT_OF_SERVICE_COLOR }}
        >
          <Ban className="h-3.5 w-3.5" />
          {busy ? 'Saving…' : 'Mark out of service'}
        </button>
      )}
    </form>
  );
}

function PastReports({ reports }) {
  if (!reports.length) return null;
  return (
    <div className="space-y-1">
      <h4 className={LABEL_CLASS}>Earlier reports</h4>
      {reports.map((report) => (
        <div
          key={report.id}
          className="rounded-lg border border-slate-200/80 bg-white/50 px-2 py-1.5 text-[11px] dark:border-slate-700/70 dark:bg-slate-900/40"
        >
          <div className="font-black text-slate-800 dark:text-slate-100">
            {report.problem_type === INSTALLATION_REPORT_TYPE
              ? 'Newly installed'
              : FIELD_REPORT_CLOSED_LABELS[report.status] || 'Closed'}
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {' '}
              · {formatReportTime(report.closed_at)}
              {report.closed_by_name ? ` by ${report.closed_by_name}` : ''}
            </span>
          </div>
          <div className="font-semibold text-slate-600 dark:text-slate-300">
            {report.problem_type === INSTALLATION_REPORT_TYPE
              ? `Recorded ${formatReportTime(report.reported_at)}`
              : `Found ${formatReportTime(report.found_at)}`}
            {report.status === 'replaced' && report.replacement_node_id
              ? ` · new node ${report.replacement_node_id}`
              : ''}
            {report.close_note ? ` · ${report.close_note}` : ''}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <PhotoStrip report={report} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function FieldReportPanel({
  node,
  reports = [],
  isLoading = false,
  loadError = null,
  canManage = false,
  onChanged,
}) {
  const openReport = reports.find((report) => report.status === 'open') || null;
  const pastReports = reports.filter((report) => report.status !== 'open');
  const nodeKey = node?.node_id || node?.eui64 || '';

  if (!nodeKey) {
    return (
      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
        This lantern has no node id, so it cannot be reported.
      </p>
    );
  }
  if (isLoading && !reports.length) {
    return (
      <div className="grid flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Loading field reports…
      </div>
    );
  }

  // `relative` makes this box the containing block for the hidden
  // (sr-only, absolutely positioned) photo and radio inputs. Without it they
  // escaped to the drawer and stretched its scroll into an empty band.
  return (
    <div className="relative min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
      {loadError && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
          {errorText(loadError, 'Field reports are unavailable right now.')}
        </div>
      )}
      {openReport && (
        <OpenReport
          key={`open-${openReport.id}`}
          node={node}
          report={openReport}
          canManage={canManage}
          onChanged={onChanged}
        />
      )}
      {!openReport && !loadError && canManage && (
        // Keyed on the lantern: a form half-filled for one must not carry over to the next.
        <NewReportForm key={`new-${nodeKey}`} node={node} onChanged={onChanged} />
      )}
      {!openReport && !loadError && !canManage && (
        <p className="rounded-lg border border-slate-200/70 bg-slate-50/60 p-2 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
          No open report for this lantern. Reporting a problem needs an operator or manager account.
        </p>
      )}
      <PastReports reports={pastReports} />
    </div>
  );
}
