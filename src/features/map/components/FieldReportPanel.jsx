/* eslint-disable react/prop-types */
import { useState } from 'react';
import { Ban, CircleCheck, CircleX, ImagePlus, Undo2, X } from 'lucide-react';
import {
  FIELD_REPORT_PROBLEM_LABELS,
  closeFieldReport,
  createFieldReport,
  fieldReportPhotoUrl,
  shrinkPhotoForUpload,
  uploadFieldReportPhoto,
} from '../../../api/fieldReports';
import { getHeartbeatTimeMs, isRecordFreshForDisplay } from '../../../utils/lanternStatus';
import { OUT_OF_SERVICE_COLOR } from '../outOfServiceIcon';

/*
 * The Lantern Details drawer's "Field report" tab.
 *
 * For a problem the field team found on site that the system did not detect,
 * such as a node found broken during a maintenance check. Marking it puts the
 * lantern out of service: an X on the map, counted under OFF > Project /
 * construction instead of Active issues. Nothing clears it automatically --
 * a replaced node may come back under a new id, and a broken one can still
 * send readings -- so an operator closes it, as repaired or as the wrong
 * lantern, with a note either way.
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

const LABEL_CLASS = 'block text-[9px] font-black uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400';
const INPUT_CLASS = 'mt-1 w-full rounded-lg border border-slate-200 bg-white/80 px-2 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:ring-2 focus:ring-cyan-400/50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100';
const PRIMARY_BUTTON_CLASS = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.06em] text-white shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60';
const SECONDARY_BUTTON_CLASS = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.06em] text-slate-700 transition hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800';

function PhotoPicker({ files, onChange, disabled, label = 'Photos (optional)' }) {
  const addFiles = (event) => {
    const picked = Array.from(event.target.files || []).filter((file) => file.type.startsWith('image/'));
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
          <label className={`${SECONDARY_BUTTON_CLASS} cursor-pointer ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
            <ImagePlus className="h-3.5 w-3.5" />
            Add photo
            <input type="file" accept="image/*" multiple className="sr-only" disabled={disabled} onChange={addFiles} />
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
            <img src={url} alt="Field report photo" loading="lazy" className="h-full w-full object-cover" />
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
      <span className="w-24 shrink-0 font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">{label}</span>
      <span className="min-w-0 font-semibold text-slate-800 [overflow-wrap:anywhere] dark:text-slate-100">{children}</span>
    </div>
  );
}

const placeLine = (report) => [
  report.pole_id ? `Pole ${report.pole_id}` : null,
  report.jalan,
  report.parlimen,
].filter(Boolean).join(' · ');

function OpenReport({ node, report, canManage, onChanged }) {
  const [closing, setClosing] = useState(null);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The node has sent a reading since the report: maybe fixed or replaced.
  // Only a prompt -- a broken node can still report.
  const lastHeardMs = getHeartbeatTimeMs(node);
  const reportedSince = isRecordFreshForDisplay(node)
    && Number.isFinite(lastHeardMs)
    && lastHeardMs > Date.parse(report.reported_at || report.found_at || '');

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
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-full text-white" style={{ backgroundColor: OUT_OF_SERVICE_COLOR }}>
          <X className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
        <span className="text-sm font-black text-slate-900 dark:text-white">Out of service</span>
        <span className="rounded border border-slate-400/40 bg-slate-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
          {FIELD_REPORT_PROBLEM_LABELS[report.problem_type] || 'Problem'}
        </span>
      </div>
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
        Shown with an X on the map and counted under OFF › Project / construction until someone marks it repaired.
      </p>
      <div className="space-y-1 rounded-lg border border-slate-200/80 bg-white/60 p-2 dark:border-slate-700/70 dark:bg-slate-900/50">
        <DetailLine label="Found on site">{formatReportTime(report.found_at)}</DetailLine>
        <DetailLine label="Reported by">
          {report.reported_by_name || 'Unknown'} · entered {formatReportTime(report.reported_at)}
        </DetailLine>
        {placeLine(report) && <DetailLine label="Place">{placeLine(report)}</DetailLine>}
        {report.note && <DetailLine label="Note">{report.note}</DetailLine>}
      </div>
      <PhotoStrip report={report} kind="report" />

      {reportedSince && (
        <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-200">
          This node has reported since it was marked. If it has been fixed, mark it as repaired.
        </div>
      )}

      {canManage && !closing && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <button type="button" onClick={() => setClosing('repaired')} className={`${PRIMARY_BUTTON_CLASS} bg-emerald-600 hover:bg-emerald-500`}>
            <CircleCheck className="h-3.5 w-3.5" />
            Mark as repaired
          </button>
          <button type="button" onClick={() => setClosing('cancelled')} className={SECONDARY_BUTTON_CLASS}>
            <CircleX className="h-3.5 w-3.5" />
            Wrong lantern
          </button>
        </div>
      )}

      {canManage && closing && (
        <form onSubmit={submitClose} className="space-y-2 rounded-lg border border-slate-200/80 bg-white/60 p-2 dark:border-slate-700/70 dark:bg-slate-900/50">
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
              placeholder={closing === 'repaired' ? 'e.g. Node replaced, lamp tested ON' : 'e.g. The broken node is on the next pole'}
              className={INPUT_CLASS}
            />
          </label>
          {closing === 'repaired' && (
            <PhotoPicker files={files} onChange={setFiles} disabled={busy} label="Photos after repair (optional)" />
          )}
          {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="submit"
              disabled={busy}
              className={`${PRIMARY_BUTTON_CLASS} ${closing === 'repaired' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-slate-600 hover:bg-slate-500'}`}
            >
              {busy ? 'Saving…' : closing === 'repaired' ? 'Confirm repaired' : 'Confirm wrong lantern'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => { setClosing(null); setError(''); }}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    const foundDate = new Date(foundAt);
    if (Number.isNaN(foundDate.getTime())) {
      setError('Enter when the problem was found.');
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
        problem_type: 'node_issue',
        found_at: foundDate.toISOString(),
        note: note.trim(),
      });
      const failed = files.length ? await uploadPhotos(report.id, files, 'report') : 0;
      if (failed) {
        window.alert(`The lantern is marked out of service, but ${failed} photo${failed === 1 ? '' : 's'} could not be uploaded.`);
      }
      onChanged();
    } catch (createError) {
      setError(createError?.status === 409
        ? 'This lantern already has an open report.'
        : errorText(createError, 'Could not save the report. Try again.'));
      if (createError?.status === 409) onChanged();
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <div>
        <h4 className="text-sm font-black text-slate-900 dark:text-white">Report a problem found on site</h4>
        <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          For a problem the field team found that the system did not detect. The lantern is marked out of service:
          it shows with an X on the map and counts under OFF › Project / construction until it is marked repaired.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className={LABEL_CLASS}>What&apos;s wrong</span>
          <select value="node_issue" disabled className={INPUT_CLASS} aria-readonly="true">
            <option value="node_issue">{FIELD_REPORT_PROBLEM_LABELS.node_issue}</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>When was it found</span>
          <input
            type="datetime-local"
            value={foundAt}
            max={toLocalInputValue()}
            onChange={(event) => setFoundAt(event.target.value)}
            required
            disabled={busy}
            className={INPUT_CLASS}
          />
        </label>
      </div>
      <label className="block">
        <span className={LABEL_CLASS}>Note (optional)</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          maxLength={2000}
          disabled={busy}
          placeholder="e.g. Node broken, found during maintenance check"
          className={INPUT_CLASS}
        />
      </label>
      <PhotoPicker files={files} onChange={setFiles} disabled={busy} />
      {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{error}</p>}
      <button type="submit" disabled={busy} className={PRIMARY_BUTTON_CLASS} style={{ backgroundColor: OUT_OF_SERVICE_COLOR }}>
        <Ban className="h-3.5 w-3.5" />
        {busy ? 'Saving…' : 'Mark out of service'}
      </button>
    </form>
  );
}

function PastReports({ reports }) {
  if (!reports.length) return null;
  return (
    <div className="space-y-1">
      <h4 className={LABEL_CLASS}>Earlier reports</h4>
      {reports.map((report) => (
        <div key={report.id} className="rounded-lg border border-slate-200/80 bg-white/50 px-2 py-1.5 text-[11px] dark:border-slate-700/70 dark:bg-slate-900/40">
          <div className="font-black text-slate-800 dark:text-slate-100">
            {report.status === 'repaired' ? 'Repaired' : 'Wrong lantern'}
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {' '}· {formatReportTime(report.closed_at)}{report.closed_by_name ? ` by ${report.closed_by_name}` : ''}
            </span>
          </div>
          <div className="font-semibold text-slate-600 dark:text-slate-300">
            Found {formatReportTime(report.found_at)}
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

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
      {loadError && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
          {errorText(loadError, 'Field reports are unavailable right now.')}
        </div>
      )}
      {openReport && (
        <OpenReport key={`open-${openReport.id}`} node={node} report={openReport} canManage={canManage} onChanged={onChanged} />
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
