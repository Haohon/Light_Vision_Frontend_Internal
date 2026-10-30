/* eslint-disable react/prop-types */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, Crosshair, Wrench, X, Zap } from 'lucide-react';
import { getIncidentNightTimeline } from '../../api/analytics';
import { createMaintenanceTicket } from '../../api/maintenance';
import {
  INCIDENT_NIGHT_WINDOW_DAYS,
  formatIncidentNightDuration,
  formatIncidentNightTime,
  incidentNightStatusMeta,
  incidentNightType,
} from '../../features/incidents/incidentNightMap';
import GlowingBadge from '../common/GlowingBadge';
import IncidentNightGlyph from './IncidentNightGlyph';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';

// BOTTOM slot = WHEN + selected object. The incident's own details and its
// transition timeline sit in the same dock the live and historical dashboards
// use for a selected lantern, so a selection always resolves downward.
//
// The layout deliberately mirrors LanternDetailsDrawer: the same shell, grab
// handle and round close button, an identity card on the left (title, stamp
// bars, a field grid beside the amber Electrical box) and an analysis card on
// the right (titled header, summary tiles, the detail below). An operator
// moving between Live, Historical and Incidents reads the same places for the
// same kinds of fact.

const Field = memo(function Field({ label, value, tone = 'text-slate-950 dark:text-white' }) {
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
        {label}
      </div>
      <div
        className={`mt-0.5 text-xs sm:text-[13px] font-black leading-tight [overflow-wrap:anywhere] ${tone}`}
      >
        {value}
      </div>
    </div>
  );
});

// The same tile HistoricalStatusTimeline uses for its summary row.
const SummaryTile = memo(function SummaryTile({
  label,
  value,
  tone = 'text-slate-950 dark:text-white',
}) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200/70 bg-white/55 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950/45">
      <div className="truncate text-[8.5px] font-black uppercase tracking-[0.07em] text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div
        className={`mt-0.5 text-[12px] font-black leading-tight [overflow-wrap:anywhere] ${tone}`}
      >
        {value}
      </div>
    </div>
  );
});

const TRANSITION_TONE = {
  ACTIVATED: 'border-rose-500/45 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  RESOLVED: 'border-emerald-500/45 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  RESOLVED_REPLACED: 'border-amber-500/45 bg-amber-500/10 text-amber-600 dark:text-amber-300',
};

const ROUND_BUTTON_CLASS =
  'absolute right-3 z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200/60 bg-white/85 text-slate-600 shadow-lg shadow-slate-950/10 transition-all hover:bg-slate-100 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 dark:border-slate-700/70 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800';

// Same breakpoint as the lantern drawer: below it the two cards stack.
const COMPACT_WIDTH_PX = 780;

const formatEvidence = (value, unit) =>
  value === null || value === undefined ? '—' : `${Number(value).toFixed(2)}${unit}`;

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
  const [panelWidth, setPanelWidth] = useState(0);
  const panelObserverRef = useRef(null);

  // A callback ref, because the section is not rendered while no incident is
  // selected, so a mount-time effect could observe a null node.
  const attachPanel = useCallback((node) => {
    panelObserverRef.current?.disconnect();
    panelObserverRef.current = null;
    if (!node) return;
    setPanelWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setPanelWidth(entry?.contentRect?.width || 0);
    });
    observer.observe(node);
    panelObserverRef.current = observer;
  }, []);

  useEffect(() => () => panelObserverRef.current?.disconnect(), []);

  const timelineQuery = useQuery({
    queryKey: ['analytics', 'incident-night-timeline', date, incident?.id],
    queryFn: ({ signal }) =>
      getIncidentNightTimeline({
        identity_key: incident.id,
        date,
        window_days: INCIDENT_NIGHT_WINDOW_DAYS,
        signal,
      }),
    enabled: Boolean(incident?.id && date),
    staleTime: 5 * 60_000,
  });

  const maintenanceMutation = useMutation({
    mutationFn: () =>
      createMaintenanceTicket({
        title: `${incident.type_label} · ${incident.lantern_id}`,
        priority: incident.severity === 'critical' ? 'P1' : 'P2',
        work_type:
          incident.incident_type === 'lantern_fault' ? 'LANTERN_REPAIR' : 'ELECTRICAL_INSPECTION',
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
  const occurrences = incident.occurrences_window || 1;
  const hasEvidence = Boolean(incident.evidence && Object.keys(incident.evidence).length > 0);
  const isCompact = panelWidth > 0 && panelWidth < COMPACT_WIDTH_PX;

  const recoveryBarClass = isAffected
    ? 'border-rose-400/25 bg-rose-400/10'
    : 'border-emerald-400/25 bg-emerald-400/10';
  const recoveryLabelClass = isAffected
    ? 'text-rose-700 dark:text-rose-300'
    : 'text-emerald-700 dark:text-emerald-300';

  return (
    <section
      ref={attachPanel}
      role="dialog"
      aria-label="Selected incident details"
      className={`pointer-events-auto absolute z-30 mx-auto w-auto max-w-[1480px] overflow-hidden rounded-2xl border border-cyan-400/25 bg-white/[0.98] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-[left,right,bottom,height,max-height] duration-300 ease-out dark:border-cyan-400/25 dark:bg-slate-950/[0.98] dark:text-white ${isCompact ? 'h-auto max-h-[min(85vh,560px)] min-h-[220px]' : 'h-[min(85vh,340px)]'} ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}`}
      style={{ bottom: bottomOffset }}
    >
      <div
        className="absolute left-8 right-8 top-0 z-20 flex h-3 items-start justify-center pt-1"
        aria-hidden="true"
      >
        <span className="h-1 w-16 rounded-full bg-cyan-400/45 shadow-sm shadow-cyan-950/20 dark:bg-cyan-300/45" />
      </div>
      <button
        type="button"
        onClick={onClose}
        title="Clear selection"
        aria-label="Close incident details"
        className={`${ROUND_BUTTON_CLASS} top-3`}
      >
        <X className="h-4 w-4" />
      </button>
      {onFocusIncident && (
        <button
          type="button"
          onClick={() => onFocusIncident(incident)}
          title="Centre map on this incident"
          aria-label="Centre map on this incident"
          className={`${ROUND_BUTTON_CLASS} top-12`}
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>
      )}

      <div className="custom-scrollbar h-full max-h-full overflow-y-auto p-2.5 pr-11 sm:p-3 sm:pr-12">
        <div
          className={`grid min-w-0 gap-2.5 ${isCompact ? 'grid-cols-1 auto-rows-auto' : 'h-full grid-cols-[minmax(320px,0.92fr)_minmax(380px,1.18fr)]'}`}
        >
          {/* Identity card -- the lantern drawer's left column. */}
          <div className="relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-2.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusMeta.dotClass}`} />
                <div className="shrink-0 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">
                  Incident Details
                </div>
                <GlowingBadge
                  variant={isAffected ? 'error' : 'success'}
                  className="shrink-0 whitespace-nowrap text-xs px-2.5 py-0.5"
                >
                  {statusMeta.label}
                </GlowingBadge>
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                {incident.lantern_id}
              </div>
              {/* Area on the left as in the lantern drawer; the incident type
                  beside it wraps under it on a narrow card instead of being
                  truncated, since this is the only place the type is named. */}
              <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="min-w-0 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                  {incident.parliament}
                </span>
                <span
                  className="flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em]"
                  style={{
                    color: typeMeta.color,
                    backgroundColor: `${typeMeta.color}1f`,
                    borderColor: `${typeMeta.color}59`,
                  }}
                >
                  <IncidentNightGlyph glyph={typeMeta.glyph} className="h-3.5 w-3.5 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{incident.type_label}</span>
                </span>
              </div>

              <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 shadow-sm shadow-cyan-950/10">
                <div className="shrink-0 text-[9px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
                  Operation Night
                </div>
                <div className="min-w-0 text-right text-xs font-black text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                  {date}
                </div>
              </div>
              <div
                className={`mt-1 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border px-2 py-1 ${recoveryBarClass}`}
              >
                <div className="min-w-0">
                  <div
                    className={`text-[9px] font-black uppercase tracking-[0.1em] ${recoveryLabelClass}`}
                  >
                    Recovery
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {incident.severity === 'critical' ? 'Service outage' : 'Service disruption'}
                    {' · '}
                    {occurrences} time{occurrences === 1 ? '' : 's'} in {INCIDENT_NIGHT_WINDOW_DAYS}{' '}
                    days
                  </div>
                </div>
                {isAffected ? (
                  <div className="min-w-0 text-right text-xs font-black text-rose-600 [overflow-wrap:anywhere] dark:text-rose-300">
                    Not recovered yet
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center justify-end gap-1.5 text-right text-xs font-black text-emerald-600 [overflow-wrap:anywhere] dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Recovered {formatIncidentNightTime(incident.recovered_at)}
                  </div>
                )}
              </div>
            </div>

            <div
              className={`mt-2 grid min-w-0 gap-2.5 ${hasEvidence ? 'grid-cols-[1fr_1.1fr]' : 'grid-cols-1'}`}
            >
              <div className="grid min-w-0 grid-cols-2 content-start gap-x-2.5 gap-y-1.5">
                <Field label="Group" value={incident.group_id || '—'} />
                {incident.pole_id && <Field label="Pole" value={incident.pole_id} />}
                <Field label="Rule" value={`${incident.rule_id} · ${incident.rule_label}`} />
              </div>
              {hasEvidence && (
                <div className="min-w-0 rounded-lg border border-amber-400/20 bg-amber-50/45 p-2 dark:border-amber-400/20 dark:bg-slate-950/40">
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="grid h-4 w-4 shrink-0 place-items-center rounded-md bg-amber-400/10 text-amber-600 dark:text-amber-300">
                      <Zap className="h-3 w-3" />
                    </span>
                    <h3 className="text-[10px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">
                      Electrical
                    </h3>
                  </div>
                  <div className="grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-1">
                    {[
                      ['Voltage', formatEvidence(incident.evidence.vrms, 'V')],
                      ['Current', formatEvidence(incident.evidence.irms, 'A')],
                      ['Power', formatEvidence(incident.evidence.power_w, 'W')],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="min-w-0 border-b border-amber-400/15 pb-0.5 dark:border-slate-800/80"
                      >
                        <div className="text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                          {label}
                        </div>
                        <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-amber-600 [overflow-wrap:anywhere] dark:text-amber-300">
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Analysis card -- the Historical Status Timeline's column. */}
          <div className="flex min-h-0 min-w-0 flex-col rounded-xl border border-cyan-400/25 bg-cyan-50/25 p-2.5 shadow-sm shadow-cyan-950/5 dark:border-cyan-400/20 dark:bg-slate-900/45">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h3 className="flex items-center gap-1.5 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                <Activity className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-300" />
                Incident Timeline ({INCIDENT_NIGHT_WINDOW_DAYS} days)
              </h3>
              {timelineQuery.isSuccess && entries.length > 0 && (
                <div className="text-[10px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {entries.length} transition{entries.length === 1 ? '' : 's'}
                </div>
              )}
            </div>

            <div className="mt-1 grid shrink-0 grid-cols-2 gap-1.5 sm:grid-cols-4">
              <SummaryTile label="Detected" value={formatIncidentNightTime(incident.detected_at)} />
              <SummaryTile
                label="Duration"
                value={`${formatIncidentNightDuration(incident.duration_seconds)}${isAffected ? ' (ongoing)' : ''}`}
                tone={
                  isAffected
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              />
              <SummaryTile
                label="Last update"
                value={formatIncidentNightTime(incident.last_update_at)}
              />
              <SummaryTile
                label="Occurrences"
                value={`${occurrences} in ${INCIDENT_NIGHT_WINDOW_DAYS}d`}
                tone={incident.repeated ? 'text-violet-600 dark:text-violet-400' : undefined}
              />
            </div>

            <div
              className={`custom-scrollbar mt-2 min-h-0 overflow-y-auto pr-1 ${isCompact ? 'max-h-52' : 'flex-1'}`}
            >
              {timelineQuery.isPending && (
                <p className="text-[10px] font-bold text-cyan-700 dark:text-cyan-300">
                  Loading timeline…
                </p>
              )}
              {timelineQuery.isError && (
                <p className="text-[10px] font-bold text-rose-600 dark:text-rose-300">
                  Timeline unavailable.
                </p>
              )}
              {timelineQuery.isSuccess && !entries.length && (
                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  No rule transitions recorded.
                </p>
              )}
              <ol className="space-y-1">
                {entries
                  .slice()
                  .reverse()
                  .map((entry, index) => (
                    <li
                      key={`${entry.occurred_at}-${entry.rule_id}-${index}`}
                      className={`flex min-w-0 items-center gap-2 rounded-lg border bg-white/55 px-2 py-1 dark:bg-slate-950/45 ${entry.in_selected_night ? 'border-slate-200/70 dark:border-slate-700' : 'border-slate-200/50 opacity-70 dark:border-slate-800'}`}
                    >
                      <span
                        className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[8px] font-black uppercase ${TRANSITION_TONE[entry.transition] || 'border-slate-300 text-slate-600 dark:border-white/15 dark:text-slate-300'}`}
                      >
                        {entry.transition.replace('_', ' ')}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-[10px] font-bold text-slate-700 dark:text-slate-200">
                        {entry.rule_label} <span className="text-slate-500">({entry.rule_id})</span>
                      </p>
                      <span className="shrink-0 text-[9px] font-semibold text-slate-500 dark:text-slate-400">
                        {formatIncidentNightTime(entry.occurred_at)}
                      </span>
                    </li>
                  ))}
              </ol>

              {notes.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {notes.map((entry) => (
                    <li
                      key={entry.at}
                      className="rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-2 py-1"
                    >
                      <p className="text-[10px] text-slate-700 dark:text-slate-200">{entry.text}</p>
                      <p className="mt-0.5 text-[9px] text-slate-500">
                        {formatIncidentNightTime(entry.at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={maintenanceMutation.isPending || maintenanceMutation.isSuccess}
                onClick={() => maintenanceMutation.mutate()}
                className="flex shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-black text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
              >
                <Wrench className="h-3.5 w-3.5" />
                {maintenanceMutation.isSuccess
                  ? `Ticket ${maintenanceMutation.data?.ticket_id} created`
                  : maintenanceMutation.isPending
                    ? 'Creating work…'
                    : 'Create maintenance work'}
              </button>
              <div className="flex min-w-[200px] flex-1 items-center gap-2">
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Add note (kept for this session)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-600"
                />
                <button
                  type="button"
                  disabled={!note.trim()}
                  onClick={() => {
                    setNotes((current) => [
                      { text: note.trim(), at: new Date().toISOString() },
                      ...current,
                    ]);
                    setNote('');
                  }}
                  className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-black uppercase tracking-[0.08em] text-cyan-700 transition hover:bg-cyan-500/25 active:scale-95 disabled:opacity-40 dark:text-cyan-200"
                >
                  Add
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(IncidentNightDetailsPanel);
