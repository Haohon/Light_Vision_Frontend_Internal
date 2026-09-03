/* eslint-disable react/prop-types */
import { memo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardList,
  History,
  PanelRightClose,
  PanelRightOpen,
  Wrench,
  X,
} from 'lucide-react';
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

const Field = memo(function Field({ label, value, tone = 'text-slate-100' }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
      <span className={`min-w-0 break-words text-right text-[11px] font-bold ${tone}`}>{value}</span>
    </div>
  );
});

const TRANSITION_TONE = {
  ACTIVATED: 'border-rose-500/45 bg-rose-500/10 text-rose-300',
  RESOLVED: 'border-emerald-500/45 bg-emerald-500/10 text-emerald-300',
  RESOLVED_REPLACED: 'border-amber-500/45 bg-amber-500/10 text-amber-300',
};

function IncidentNightDetailsPanel({
  incident,
  date,
  onClose,
  collapsed,
  onToggleCollapsed,
}) {
  const [showTimeline, setShowTimeline] = useState(false);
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
    enabled: Boolean(showTimeline && incident?.id && date),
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

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        title="Show incident details"
        className="pointer-events-auto absolute right-3 top-3 z-20 rounded-xl border border-white/15 bg-slate-950/85 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl hover:bg-slate-900"
      >
        <PanelRightOpen className="h-4 w-4" />
      </button>
    );
  }

  const statusMeta = incidentNightStatusMeta(incident);
  const typeMeta = incidentNightType(incident.incident_type);
  const isAffected = incident.status === 'affected';
  const entries = timelineQuery.data?.entries || [];

  return (
    <aside className="pointer-events-auto absolute bottom-3 right-3 top-3 z-20 flex w-[340px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-slate-950/85 text-slate-200 shadow-[0_24px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl">
      <header className="shrink-0 border-b border-white/10 px-4 pb-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-100">Incident details</h2>
            <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500">
              Impact · Recovery · Maintenance
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleCollapsed}
              title="Hide panel"
              className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Clear selection"
              className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <span className={`inline-flex rounded-lg border px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.14em] ${statusMeta.badgeClass}`}>
          {statusMeta.label}
        </span>

        <div className="mt-3 flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: `${typeMeta.color}22`, border: `1px solid ${typeMeta.color}66` }}
          >
            <IncidentNightGlyph glyph={typeMeta.glyph} className="h-4.5 w-4.5" style={{ color: typeMeta.color }} />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-black text-slate-50">{incident.type_label}</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">{incident.rule_label} · {incident.rule_id}</p>
          </div>
        </div>

        <div className="mt-3 divide-y divide-white/[0.06] border-y border-white/[0.06]">
          <Field label="Lantern ID" value={incident.lantern_id} />
          <Field label="Group" value={incident.group_id || '—'} />
          <Field label="Location" value={incident.parliament} />
          {incident.pole_id && <Field label="Pole" value={incident.pole_id} />}
          <Field label="Detected" value={formatIncidentNightTime(incident.detected_at)} />
          <Field
            label="Duration"
            value={`${formatIncidentNightDuration(incident.duration_seconds)}${isAffected ? ' (ongoing)' : ''}`}
            tone={isAffected ? 'text-rose-400' : 'text-emerald-400'}
          />
          <Field label="Last update" value={formatIncidentNightTime(incident.last_update_at)} />
          <Field
            label="Impact"
            value={incident.severity === 'critical' ? 'Service outage' : 'Service disruption'}
          />
          <Field
            label="Occurrences"
            value={`${incident.occurrences_window || 1} time${(incident.occurrences_window || 1) === 1 ? '' : 's'} in ${INCIDENT_NIGHT_WINDOW_DAYS} days`}
            tone={incident.repeated ? 'text-violet-400' : 'text-slate-100'}
          />
        </div>

        <section className="mt-4">
          <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">Recovery status</h4>
          {isAffected ? (
            <p className="mt-2 text-[11px] font-bold text-rose-300">Not recovered yet</p>
          ) : (
            <p className="mt-2 flex items-center gap-2 text-[11px] font-bold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Recovered {formatIncidentNightTime(incident.recovered_at)}
            </p>
          )}
        </section>

        {incident.evidence && Object.keys(incident.evidence).length > 0 && (
          <section className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">Evidence at detection</h4>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {[
                ['Power', incident.evidence.power_w, 'W'],
                ['Voltage', incident.evidence.vrms, 'V'],
                ['Current', incident.evidence.irms, 'A'],
              ].map(([label, value, unit]) => (
                <div key={label}>
                  <p className="text-xs font-black text-slate-100">
                    {value === null || value === undefined ? '—' : `${Number(value).toFixed(2)}${unit}`}
                  </p>
                  <p className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {showTimeline && (
          <section className="mt-4">
            <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
              Rule transitions · {INCIDENT_NIGHT_WINDOW_DAYS} days
            </h4>
            {timelineQuery.isPending && <p className="mt-2 text-[10px] text-slate-500">Loading timeline…</p>}
            {timelineQuery.isError && <p className="mt-2 text-[10px] text-rose-300">Timeline unavailable.</p>}
            {timelineQuery.isSuccess && !entries.length && (
              <p className="mt-2 text-[10px] text-slate-500">No rule transitions recorded.</p>
            )}
            <ol className="mt-2 space-y-2">
              {entries.slice().reverse().map((entry, index) => (
                <li
                  key={`${entry.occurred_at}-${entry.rule_id}-${index}`}
                  className={`rounded-xl border bg-black/20 p-2.5 ${entry.in_selected_night ? 'border-white/15' : 'border-white/[0.06] opacity-70'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-md border px-1.5 py-0.5 text-[8px] font-black uppercase ${TRANSITION_TONE[entry.transition] || 'border-white/15 text-slate-300'}`}>
                      {entry.transition.replace('_', ' ')}
                    </span>
                    <span className="text-[9px] text-slate-500">{formatIncidentNightTime(entry.occurred_at)}</span>
                  </div>
                  <p className="mt-1.5 text-[10px] font-bold text-slate-200">
                    {entry.rule_label} <span className="text-slate-500">({entry.rule_id})</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {notes.length > 0 && (
          <section className="mt-4">
            <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
              Notes · this session
            </h4>
            <ul className="mt-2 space-y-1.5">
              {notes.map((entry) => (
                <li key={entry.at} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                  <p className="text-[10px] text-slate-200">{entry.text}</p>
                  <p className="mt-1 text-[9px] text-slate-500">{formatIncidentNightTime(entry.at)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="shrink-0 space-y-2 border-t border-white/10 px-4 py-3">
        <h4 className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">Actions</h4>
        <button
          type="button"
          onClick={() => setShowTimeline((current) => !current)}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2.5 text-[11px] font-black text-slate-950 transition-colors hover:bg-sky-400"
        >
          <History className="h-3.5 w-3.5" />
          {showTimeline ? 'Hide incident timeline' : 'View full incident timeline'}
        </button>
        <button
          type="button"
          disabled={maintenanceMutation.isPending || maintenanceMutation.isSuccess}
          onClick={() => maintenanceMutation.mutate()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2.5 text-[11px] font-black text-slate-200 transition-colors hover:bg-white/[0.08] disabled:opacity-60"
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
            className="min-w-0 flex-1 rounded-xl border border-white/12 bg-black/30 px-3 py-2 text-[11px] text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          <button
            type="button"
            disabled={!note.trim()}
            onClick={() => {
              setNotes((current) => [{ text: note.trim(), at: new Date().toISOString() }, ...current]);
              setNote('');
            }}
            className="rounded-xl border border-white/12 bg-white/[0.03] p-2 text-slate-300 hover:bg-white/[0.08] disabled:opacity-40"
            title="Add note"
          >
            <ClipboardList className="h-3.5 w-3.5" />
          </button>
        </div>
      </footer>
    </aside>
  );
}

export default memo(IncidentNightDetailsPanel);
