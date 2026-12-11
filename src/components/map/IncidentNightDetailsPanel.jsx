/* eslint-disable react/prop-types */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Crosshair, Wrench, X, Zap } from 'lucide-react';
import { createMaintenanceTicket } from '../../api/maintenance';
import {
  INCIDENT_NIGHT_HISTORY,
  formatIncidentNightTime,
  incidentLanternIdentities,
  incidentNightStatusMeta,
  incidentNightType,
  incidentNightHistoryWords,
  incidentNightPatternCells,
  incidentNightWindow,
} from '../../features/incidents/incidentNightMap';
import GlowingBadge from '../common/GlowingBadge';
import IncidentNightGlyph from './IncidentNightGlyph';
import IncidentsPanel from './lanternDrawer/IncidentsPanel';
import { DrawerErrorBoundary } from './lanternDrawer/drawerParts';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';

// BOTTOM slot = WHEN + selected object. The incident's own details and the
// lantern's incidents sit in the same dock the live and historical dashboards
// use for a selected lantern, so a selection always resolves downward.
//
// The layout deliberately mirrors LanternDetailsDrawer: the same shell, grab
// handle and round close button, an identity card on the left (title, stamp
// bars, a field grid beside the amber Electrical box) and an analysis card on
// the right -- since 30 Nov 2026 the Incidents chart that was the Historical
// drawer's Incidents tab, with the maintenance action under it. An operator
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

  const identities = useMemo(() => incidentLanternIdentities(incident), [incident]);
  const nightWindow = useMemo(() => incidentNightWindow(date), [date]);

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
        notes: `Raised from incident map · operation night ${date} · ${incident.rule_label}${incident.rule_id ? ` (${incident.rule_id})` : ''}.`,
      }),
  });

  if (!incident) return null;

  const statusMeta = incidentNightStatusMeta(incident);
  const typeMeta = incidentNightType(incident.incident_type);
  const isAffected = incident.status === 'affected';
  const historyMeta = INCIDENT_NIGHT_HISTORY[incident.history] || INCIDENT_NIGHT_HISTORY.new;
  const nightCells = incidentNightPatternCells(incident.night_pattern, date);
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
      data-map-bottom-bar="open"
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
          {/* Identity card -- the lantern drawer's left column, laid out to
              fit the dock's fixed height (user, 3 Dec 2026): header, the
              lantern, one status line, then the last nights beside the
              fields and Electrical. It scrolls rather than clipping if a
              narrow screen still runs out of room. */}
          <div className="custom-scrollbar relative flex min-h-0 min-w-0 flex-col gap-1.5 overflow-y-auto rounded-xl border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-2.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusMeta.dotClass}`} />
              <div className="shrink-0 text-[10px] font-black uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">
                Incident details
              </div>
              <GlowingBadge
                variant={isAffected ? 'error' : 'success'}
                className="shrink-0 whitespace-nowrap px-2 py-0.5 text-[11px]"
              >
                {statusMeta.label}
              </GlowingBadge>
              <span
                className="shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-black"
                style={{
                  color: historyMeta.color,
                  borderColor: `${historyMeta.color}80`,
                  backgroundColor: `${historyMeta.color}14`,
                }}
              >
                {historyMeta.label}
              </span>
            </div>

            <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-2 gap-y-1">
              <div className="min-w-0">
                <div className="text-xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">
                  {incident.lantern_id}
                </div>
                <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                  {[incident.parliament, incident.group_id, `Night ${date}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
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

            <div
              className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg border px-2 py-1 ${recoveryBarClass}`}
            >
              <div
                className={`text-[10px] font-black uppercase tracking-[0.1em] ${recoveryLabelClass}`}
              >
                {incident.severity === 'critical' ? 'Service outage' : 'Service disruption'}
              </div>
              {isAffected ? (
                <div className="text-right text-xs font-black text-rose-600 dark:text-rose-300">
                  Not recovered by 06:50
                </div>
              ) : (
                <div className="flex items-center justify-end gap-1.5 text-right text-xs font-black text-emerald-600 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  Recovered {formatIncidentNightTime(incident.recovered_at)}
                </div>
              )}
            </div>

            <div
              className={`grid min-w-0 gap-1.5 ${isCompact ? 'grid-cols-1' : 'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'}`}
            >
              {/* Last 7 nights (user, 3 Dec 2026): a cell a night, the
                  selected one last, and the history in words. */}
              {nightCells.length > 0 && (
                <div
                  className="min-w-0 rounded-lg border px-2 py-1.5"
                  style={{
                    borderColor: `${historyMeta.color}59`,
                    backgroundColor: `${historyMeta.color}12`,
                  }}
                >
                  <div
                    className="text-[9px] font-black uppercase tracking-[0.1em]"
                    style={{ color: historyMeta.color }}
                  >
                    Last {nightCells.length} nights
                  </div>
                  <div
                    className="mt-1 grid gap-0.5"
                    style={{ gridTemplateColumns: `repeat(${nightCells.length}, minmax(0, 1fr))` }}
                  >
                    {nightCells.map((cell) => (
                      <div key={cell.label} className="grid min-w-0 justify-items-center gap-0.5">
                        <span
                          title={
                            cell.state === 'fault'
                              ? 'Fault night'
                              : cell.state === 'clean'
                                ? 'Clean night'
                                : 'No data'
                          }
                          className={`grid h-5 w-full max-w-[30px] place-items-center rounded-md text-[10px] font-black ${
                            cell.state === 'fault'
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                              : cell.state === 'clean'
                                ? 'border border-emerald-500 text-emerald-600 dark:text-emerald-300'
                                : 'border border-dashed border-slate-400 text-slate-400'
                          } ${cell.selected ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-white dark:ring-offset-slate-900' : ''}`}
                        >
                          {cell.state === 'fault' ? 'F' : cell.state === 'clean' ? 'ok' : '?'}
                        </span>
                        <span className="whitespace-nowrap text-[8px] font-semibold text-slate-500 dark:text-slate-400">
                          {cell.label}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[10.5px] font-semibold leading-snug text-slate-700 dark:text-slate-200">
                    {incidentNightHistoryWords(incident, date)}
                  </p>
                </div>
              )}

              <div className="grid min-w-0 content-start gap-1.5">
                <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-1">
                  {incident.pole_id && <Field label="Pole" value={incident.pole_id} />}
                  <Field label="Group" value={incident.group_id || '—'} />
                  {/* Late power ON and a reported issue have no rule id. */}
                  <div className="col-span-2 min-w-0">
                    <Field
                      label="Rule"
                      value={
                        [incident.rule_id, incident.rule_label].filter(Boolean).join(' · ') || '—'
                      }
                    />
                  </div>
                </div>
                {hasEvidence && (
                  <div className="min-w-0 rounded-lg border border-amber-400/20 bg-amber-50/45 px-2 py-1 dark:border-amber-400/20 dark:bg-slate-950/40">
                    <div className="flex items-center gap-1.5">
                      <Zap className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-300" />
                      <h3 className="text-[9px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">
                        Electrical
                      </h3>
                    </div>
                    <div className="mt-0.5 grid min-w-0 grid-cols-3 gap-x-2">
                      {[
                        ['Voltage', formatEvidence(incident.evidence.vrms, 'V')],
                        ['Current', formatEvidence(incident.evidence.irms, 'A')],
                        ['Power', formatEvidence(incident.evidence.power_w, 'W')],
                      ].map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <div className="text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                            {label}
                          </div>
                          <div className="text-[12px] font-black leading-tight text-amber-600 [overflow-wrap:anywhere] dark:text-amber-300">
                            {value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Analysis card -- the Historical drawer's Incidents tab, moved here
              in place of the incident's own 7-day timeline (user, 30 Nov
              2026): the lantern's incidents, tickets and field reports over
              24 h / 7 d / 30 d. Its actions stay below it. */}
          <div className="flex min-h-0 min-w-0 flex-col rounded-xl border border-cyan-400/25 bg-cyan-50/25 p-2.5 shadow-sm shadow-cyan-950/5 dark:border-cyan-400/20 dark:bg-slate-900/45">
            <div className={`flex min-h-0 flex-col ${isCompact ? 'max-h-72' : 'flex-1'}`}>
              <DrawerErrorBoundary
                resetKey={`${identities}:${date}`}
                message="Unable to show the incidents for this lantern."
              >
                <IncidentsPanel
                  identities={identities}
                  windowStartMs={nightWindow.startMs}
                  windowEndMs={nightWindow.endMs}
                />
              </DrawerErrorBoundary>
            </div>

            {notes.length > 0 && (
              <div className="custom-scrollbar mt-2 max-h-20 shrink-0 overflow-y-auto pr-1">
                <ul className="space-y-1">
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
              </div>
            )}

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
