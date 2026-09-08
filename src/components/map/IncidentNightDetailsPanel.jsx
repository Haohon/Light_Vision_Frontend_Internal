/* eslint-disable react/prop-types */
import { memo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Crosshair, Wrench, X } from 'lucide-react';
import { getIncidentNightTimeline } from '../../api/analytics';
import { createMaintenanceTicket } from '../../api/maintenance';
import {
  INCIDENT_NIGHT_WINDOW_DAYS,
  formatIncidentNightDuration,
  formatIncidentNightTime,
  incidentNightStatusMeta,
  incidentNightType,
} from '../../features/incidents/incidentNightMap';
import IncidentNightGlyph from './IncidentNightGlyph';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';

// BOTTOM slot = WHEN + selected object. The incident's own details and its
// transition timeline sit in the same dock the live and historical dashboards
// use for a selected lantern, so a selection always resolves downward.

const Field = memo(function Field({ label, value, tone = 'text-slate-900 dark:text-slate-100' }) {
  return (
    <div className="min-w-0">
      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
      <span className={`mt-0.5 block break-words text-[11px] font-bold ${tone}`}>{value}</span>
    </div>
  );
});

const TRANSITION_TONE = {
  ACTIVATED: 'border-rose-500/45 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  RESOLVED: 'border-emerald-500/45 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  RESOLVED_REPLACED: 'border-amber-500/45 bg-amber-500/10 text-amber-600 dark:text-amber-300',
};

function IncidentNightDetailsPanel({
  incident,
  date,
  onClose,
  onFocusIncident,
  leftPanelOpen,
  rightPanelOpen,
  bottomOffset = MAP_BOTTOM_GUTTER,
}) {
  const [note, setNote] = useState('');
  const [notes, setNotes] = useState([]);

  const timelineQuery = useQuery({
    queryKey: ['analytics', 'incident-night-timeline', date, incident?.id],
    queryFn: ({ signal }) => getIncidentNightTimeline({
      identity_key: incident.id,
      date,
      window_days: INCIDENT_NIGHT_WINDOW_DAYS,
      signal,
    }),
    enabled: Boolean(incident?.id && date),
    staleTime: 5 * 60_000,
  });

  const maintenanceMutation = useMutation({
    mutationFn: () => createMaintenanceTicket({
      title: `${incident.type_label} · ${incident.lantern_id}`,
      priority: incident.severity === 'critical' ? 'P1' : 'P2',
      work_type: incident.incident_type === 'lantern_fault' ? 'LANTERN_REPAIR' : 'ELECTRICAL_INSPECTION',
      scope_type: 'NODE',
      parlimen: incident.parliament,
      group_id: incident.group_id,
      asset_id: incident.lantern_id,
      pole_id: incident.pole_id || null,
      incident_id: incident.id,
      location: `${incident.group_id} · ${incident.parliament}`,
      notes: `Raised from incident map · operation night ${date} · ${incident.rule_label} (${incident.rule_id}).`,
    }),
  });

  if (!incident) return null;

  const statusMeta = incidentNightStatusMeta(incident);
  const typeMeta = incidentNightType(incident.incident_type);
  const isAffected = incident.status === 'affected';
  const entries = timelineQuery.data?.entries || [];

  return (
    <section
      role="dialog"
      aria-label="Selected incident details"
      className={`pointer-events-auto absolute z-30 mx-auto flex w-auto max-w-[1480px] flex-col overflow-hidden rounded-2xl border border-cyan-400/25 bg-white/[0.98] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-[left,right,bottom] duration-300 ease-out dark:bg-slate-950/[0.98] dark:text-white ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}`}
      style={{ bottom: bottomOffset, maxHeight: 'min(85vh, 340px)' }}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-slate-700/60">
        <h2 className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
          Incident details
        </h2>
        <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] ${statusMeta.badgeClass}`}>
          {statusMeta.label}
        </span>
        <span className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {date} · operation night
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {onFocusIncident && (
            <button
              type="button"
              onClick={() => onFocusIncident(incident)}
              title="Centre map on this incident"
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200/60 bg-slate-100/60 text-slate-600 transition hover:bg-slate-200 active:scale-90 dark:border-slate-600/50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Clear selection"
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200/60 bg-slate-100/60 text-slate-600 transition hover:bg-slate-200 active:scale-90 dark:border-slate-600/50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="custom-scrollbar grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(230px,0.85fr)_minmax(260px,1fr)_minmax(240px,1.1fr)]">
        {/* Identity + impact */}
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: `${typeMeta.color}22`, border: `1px solid ${typeMeta.color}66` }}
            >
              <IncidentNightGlyph glyph={typeMeta.glyph} className="h-5 w-5" style={{ color: typeMeta.color }} />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-base font-black leading-tight text-slate-900 dark:text-slate-50">
                {incident.lantern_id}
              </h3>
              <p className="truncate text-[11px] font-bold text-slate-600 dark:text-slate-300">{incident.type_label}</p>
              <p className="mt-0.5 truncate text-[10px] text-slate-500">{incident.rule_label} · {incident.rule_id}</p>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700/60 dark:bg-white/[0.03]">
            {isAffected ? (
              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">Not recovered yet</p>
            ) : (
              <p className="flex items-center gap-2 text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Recovered {formatIncidentNightTime(incident.recovered_at)}
              </p>
            )}
            <p className="mt-1 text-[10px] text-slate-500">
              {incident.severity === 'critical' ? 'Service outage' : 'Service disruption'}
              {' · '}
              {incident.occurrences_window || 1} time{(incident.occurrences_window || 1) === 1 ? '' : 's'} in {INCIDENT_NIGHT_WINDOW_DAYS} days
            </p>
          </div>

          {incident.evidence && Object.keys(incident.evidence).length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center dark:border-slate-700/60 dark:bg-white/[0.03]">
              {[
                ['Power', incident.evidence.power_w, 'W'],
                ['Voltage', incident.evidence.vrms, 'V'],
                ['Current', incident.evidence.irms, 'A'],
              ].map(([label, value, unit]) => (
                <div key={label}>
                  <p className="text-xs font-black text-slate-900 dark:text-slate-100">
                    {value === null || value === undefined ? '—' : `${Number(value).toFixed(2)}${unit}`}
                  </p>
                  <p className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Where / when facts */}
        <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 content-start">
          <Field label="Location" value={incident.parliament} />
          <Field label="Group" value={incident.group_id || '—'} />
          {incident.pole_id && <Field label="Pole" value={incident.pole_id} />}
          <Field label="Detected" value={formatIncidentNightTime(incident.detected_at)} />
          <Field
            label="Duration"
            value={`${formatIncidentNightDuration(incident.duration_seconds)}${isAffected ? ' (ongoing)' : ''}`}
            tone={isAffected ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}
          />
          <Field label="Last update" value={formatIncidentNightTime(incident.last_update_at)} />
          <Field
            label="Occurrences"
            value={`${incident.occurrences_window || 1} in ${INCIDENT_NIGHT_WINDOW_DAYS}d`}
            tone={incident.repeated ? 'text-violet-600 dark:text-violet-400' : undefined}
          />
        </div>

        {/* Incident timeline + actions */}
        <div className="flex min-w-0 flex-col">
          <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
            Incident timeline · {INCIDENT_NIGHT_WINDOW_DAYS} days
          </h4>
          <div className="custom-scrollbar mt-2 min-h-0 flex-1 overflow-y-auto pr-1">
            {timelineQuery.isPending && <p className="text-[10px] text-slate-500">Loading timeline…</p>}
            {timelineQuery.isError && <p className="text-[10px] text-rose-500 dark:text-rose-300">Timeline unavailable.</p>}
            {timelineQuery.isSuccess && !entries.length && (
              <p className="text-[10px] text-slate-500">No rule transitions recorded.</p>
            )}
            <ol className="space-y-1.5">
              {entries.slice().reverse().map((entry, index) => (
                <li
                  key={`${entry.occurred_at}-${entry.rule_id}-${index}`}
                  className={`rounded-lg border bg-slate-50 px-2 py-1.5 dark:bg-black/20 ${entry.in_selected_night ? 'border-slate-200 dark:border-white/15' : 'border-slate-200/60 opacity-70 dark:border-white/[0.06]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-md border px-1.5 py-0.5 text-[8px] font-black uppercase ${TRANSITION_TONE[entry.transition] || 'border-slate-300 text-slate-600 dark:border-white/15 dark:text-slate-300'}`}>
                      {entry.transition.replace('_', ' ')}
                    </span>
                    <span className="text-[9px] text-slate-500">{formatIncidentNightTime(entry.occurred_at)}</span>
                  </div>
                  <p className="mt-1 truncate text-[10px] font-bold text-slate-700 dark:text-slate-200">
                    {entry.rule_label} <span className="text-slate-500">({entry.rule_id})</span>
                  </p>
                </li>
              ))}
            </ol>

            {notes.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {notes.map((entry) => (
                  <li key={entry.at} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-white/10 dark:bg-white/[0.02]">
                    <p className="text-[10px] text-slate-700 dark:text-slate-200">{entry.text}</p>
                    <p className="mt-0.5 text-[9px] text-slate-500">{formatIncidentNightTime(entry.at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-2 shrink-0 space-y-2">
            <button
              type="button"
              disabled={maintenanceMutation.isPending || maintenanceMutation.isSuccess}
              onClick={() => maintenanceMutation.mutate()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2 text-[11px] font-black text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
            >
              <Wrench className="h-3.5 w-3.5" />
              {maintenanceMutation.isSuccess
                ? `Ticket ${maintenanceMutation.data?.ticket_id} created`
                : (maintenanceMutation.isPending ? 'Creating work…' : 'Create maintenance work')}
            </button>
            <div className="flex items-center gap-2">
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Add note (kept for this session)"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-500 focus:outline-none dark:border-white/12 dark:bg-black/30 dark:text-slate-100 dark:placeholder:text-slate-600"
              />
              <button
                type="button"
                disabled={!note.trim()}
                onClick={() => {
                  setNotes((current) => [{ text: note.trim(), at: new Date().toISOString() }, ...current]);
                  setNote('');
                }}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/12 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(IncidentNightDetailsPanel);
