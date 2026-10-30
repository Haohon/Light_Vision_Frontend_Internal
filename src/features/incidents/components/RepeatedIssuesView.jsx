/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Info, Search, TriangleAlert } from 'lucide-react';
import InfoHint from './InfoHint';
import {
  ANALYTICS_PERIODS,
  EPISODE_DEFINITION,
  METRIC_HELP,
  RELIABILITY_BANDS,
  classifyReliability,
  formatCount,
  formatFaultDuration,
  formatRatio,
  formatPercent,
  getPeriod,
  isTestbedLabel,
  isUnattributed,
  shareTone,
} from '../incidentAnalytics';

/**
 * "Which places and which lanterns keep breaking?"
 *
 * The previous version of this view presented five numbers per constituency
 * with no definition for any of them, a recurrence-rate column that was
 * always 0%, a period selector that changed only the caption, and a "Chronic"
 * badge that was never explained. Each sub-view now states the question it
 * answers, every column can explain itself, and the figures come from the
 * window the selector actually asks the database for.
 */

const SUB_VIEWS = [
  {
    id: 'parlimen',
    label: 'By constituency',
    question: 'Which constituencies are failing most in this period?',
  },
  {
    id: 'fault_type',
    label: 'By fault type',
    question: 'What kinds of fault are open across the estate right now?',
  },
  {
    id: 'repeat',
    label: 'Repeat offenders',
    question: 'Which individual lanterns keep failing after being fixed?',
  },
];

/** Free-text filter, shared by all three sub-views. */
const matchesTerm = (term, ...fields) =>
  !term ||
  fields.some((field) =>
    String(field ?? '')
      .toLowerCase()
      .includes(term),
  );

function SectionIntro({ children }) {
  return (
    <p className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-slate-500 dark:text-slate-400">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500" />
      <span>{children}</span>
    </p>
  );
}

function Th({ children, help, align = 'left' }) {
  return (
    <th className={`p-4 font-black ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <span
        className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}
      >
        {children}
        {help && (
          <InfoHint label={typeof children === 'string' ? children : undefined}>{help}</InfoHint>
        )}
      </span>
    </th>
  );
}

/** A share of a known whole, so the bar has a defined full scale of 100%. */
function ShareBar({ percent }) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const tone = shareTone(value);
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
        <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${value}%` }} />
      </div>
      <span className={`font-bold ${tone.text}`}>{formatPercent(value)}</span>
    </div>
  );
}

function EmptyRow({ colSpan, children }) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="p-8 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
      >
        {children}
      </td>
    </tr>
  );
}

export default function RepeatedIssuesView({
  recurrenceData = {},
  period,
  onPeriodChange,
  onSelectLantern,
  loading = false,
}) {
  const [subView, setSubView] = useState('parlimen');
  const [search, setSearch] = useState('');

  const activePeriod = getPeriod(period);
  const coverage = recurrenceData?.coverage || {};
  const attribution = recurrenceData?.attribution || {};
  const window = recurrenceData?.window || {};

  const term = search.trim().toLowerCase();

  const filteredParlimens = useMemo(
    () =>
      (recurrenceData?.parlimen_breakdown || []).filter((row) => matchesTerm(term, row.parlimen)),
    [recurrenceData?.parlimen_breakdown, term],
  );
  const filteredFaults = useMemo(
    () =>
      (recurrenceData?.fault_type_breakdown || []).filter((row) =>
        matchesTerm(term, row.label, row.rule_id),
      ),
    [recurrenceData?.fault_type_breakdown, term],
  );
  const filteredLanterns = useMemo(
    () =>
      (recurrenceData?.repeat_lanterns || []).filter((row) =>
        matchesTerm(term, row.node_id, row.parlimen, row.group, row.fault_code, row.fault_label),
      ),
    [recurrenceData?.repeat_lanterns, term],
  );

  const chronicCount = (recurrenceData?.repeat_lanterns || []).filter(
    (lantern) => classifyReliability(lantern.episodes).id === 'CHRONIC',
  ).length;
  const current = SUB_VIEWS.find((view) => view.id === subView) || SUB_VIEWS[0];

  return (
    <div className="space-y-5 p-5">
      {/* Controls */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-black/20">
              {SUB_VIEWS.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => setSubView(view.id)}
                  aria-pressed={subView === view.id}
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                    subView === view.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-amber-400 dark:text-slate-950'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {view.label}
                </button>
              ))}
            </div>
          </div>
          <SectionIntro>{current.question}</SectionIntro>
        </div>

        <div className="flex flex-col items-start gap-2 xl:items-end">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <Calendar className="h-3.5 w-3.5" />
              Period
              <InfoHint label="Period" align="right">
                Filters every figure below to faults that started inside this window. The window is
                applied by the database, not just to the caption.
              </InfoHint>
            </span>
            {ANALYTICS_PERIODS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onPeriodChange?.(option.id)}
                aria-pressed={period === option.id}
                className={`rounded-lg px-2.5 py-1 text-xs font-black transition ${
                  period === option.id
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {window.date_from && (
            <span className="text-[10px] font-semibold text-slate-400">
              {subView === 'fault_type'
                ? 'Fault types are a live snapshot and ignore this window'
                : `Showing faults started ${window.date_from} to ${window.date_to}`}
            </span>
          )}
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter by name, node or group…"
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs font-semibold outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/5"
            />
          </div>
        </div>
      </div>

      {loading && (
        <p className="text-xs font-bold text-cyan-600 dark:text-cyan-400">
          Loading {activePeriod.label} of history…
        </p>
      )}

      {/* BY CONSTITUENCY */}
      {subView === 'parlimen' && (
        <div className="space-y-3">
          {attribution.unattributed_pct >= 20 && (
            <p className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] p-3 text-[11px] font-semibold leading-relaxed text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {formatPercent(attribution.unattributed_pct)} of the lanterns that faulted in this
                period ({formatCount(attribution.unattributed_lanterns)} of{' '}
                {formatCount(attribution.faulted_lanterns)}) carry no constituency tag, so they are
                listed under Unattributed rather than being credited to a real seat. A fault is
                tagged when it recovers, so the shorter the period the more of it is still
                unattributed — widen the period for a more complete constituency picture.
              </span>
            </p>
          )}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1728]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-slate-100/80 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-black/20">
                  <tr>
                    <Th help="All eleven Kuala Lumpur constituencies that recorded a fault in this period.">
                      Constituency
                    </Th>
                    <Th help={METRIC_HELP.lanterns_with_faults} align="right">
                      Lanterns faulted
                    </Th>
                    <Th help={METRIC_HELP.episodes} align="right">
                      Fault episodes
                    </Th>
                    <Th help={METRIC_HELP.faults_per_lantern} align="right">
                      Faults per lantern
                    </Th>
                    <Th help={METRIC_HELP.still_faulty_share}>Still faulty</Th>
                    <Th help={METRIC_HELP.mean_fault_duration} align="right">
                      Avg time unresolved
                    </Th>
                    <Th help={METRIC_HELP.active_incidents} align="right">
                      Open incidents
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                  {!filteredParlimens.length && (
                    <EmptyRow colSpan={7}>
                      {term
                        ? 'No constituency matches that filter.'
                        : `No faults were recorded anywhere in the last ${activePeriod.label.toLowerCase()}.`}
                    </EmptyRow>
                  )}
                  {filteredParlimens.map((row) => {
                    const aside = isUnattributed(row.parlimen);
                    return (
                      <tr
                        key={row.parlimen}
                        className={`hover:bg-slate-50 dark:hover:bg-white/[0.02] ${aside ? 'bg-slate-50/60 dark:bg-white/[0.015]' : ''}`}
                      >
                        <td className="p-4">
                          <strong className="block text-sm font-black text-slate-900 dark:text-white">
                            {row.parlimen}
                          </strong>
                          {aside ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                              Not a constituency
                              <InfoHint label={row.parlimen}>
                                {isTestbedLabel(row.parlimen)
                                  ? METRIC_HELP.testbed
                                  : METRIC_HELP.unattributed}
                              </InfoHint>
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-400">
                              Kuala Lumpur
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-right font-bold">
                          {formatCount(row.faulted_lanterns)}
                        </td>
                        <td className="p-4 text-right font-bold">{formatCount(row.episodes)}</td>
                        <td className="p-4 text-right font-bold">
                          {formatRatio(row.faults_per_lantern)}
                        </td>
                        <td className="p-4">
                          <ShareBar percent={row.still_faulty_pct} />
                          <span className="text-[10px] text-slate-400">
                            {formatCount(row.faulty_now)} of {formatCount(row.faulted_lanterns)}{' '}
                            still out
                          </span>
                        </td>
                        <td className="p-4 text-right font-bold">
                          {formatFaultDuration(row.mean_fault_seconds)}
                        </td>
                        <td className="p-4 text-right font-bold text-rose-500">
                          {formatCount(row.active_incidents)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* BY FAULT TYPE */}
      {subView === 'fault_type' && (
        <div className="space-y-3">
          <SectionIntro>
            Grouped by the engine rule that raised each open incident. This is a live snapshot of
            what is open now, so the period selector does not apply to it — the estate&apos;s fault
            history per rule is not available as a windowed total from the API.
          </SectionIntro>
          {!filteredFaults.length ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs font-semibold text-slate-500 dark:border-white/10 dark:text-slate-400">
              {term ? 'No fault type matches that filter.' : 'No incidents are open right now.'}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {filteredFaults.map((fault) => (
                <div
                  key={fault.rule_id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-cyan-500/10 px-2 py-1 font-mono text-xs font-black text-cyan-600 dark:text-cyan-400">
                      {fault.rule_id}
                    </span>
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                      Open now
                    </span>
                  </div>
                  <h4 className="mt-3 text-sm font-black text-slate-900 dark:text-white">
                    {String(fault.label || '').replace(/_/g, ' ')}
                  </h4>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <span className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                        Incidents
                        <InfoHint label="Incidents">
                          Open incidents raised by this rule. One incident can cover a whole feeder.
                        </InfoHint>
                      </span>
                      <div className="text-2xl font-black text-rose-500">
                        {formatCount(fault.incidents)}
                      </div>
                    </div>
                    <div>
                      <span className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                        Lanterns
                        <InfoHint label="Lanterns" align="right">
                          How many lanterns those incidents currently affect.
                        </InfoHint>
                      </span>
                      <div className="text-2xl font-black text-amber-500">
                        {formatCount(fault.affected_lanterns)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REPEAT OFFENDERS */}
      {subView === 'repeat' && (
        <div className="space-y-3">
          {/* The badge vocabulary is defined on screen, next to the badges. */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.02]">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              What the labels mean
            </span>
            {RELIABILITY_BANDS.filter((band) => band.id !== 'SINGLE').map((band) => (
              <span key={band.id} className="flex items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${band.badge}`}
                >
                  {band.label}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {band.minEpisodes === 4 ? '4 or more faults' : '2 to 3 faults'} in this period
                </span>
                <InfoHint label={band.label}>{band.meaning}</InfoHint>
              </span>
            ))}
            <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Episode
              <InfoHint label="Episode">{EPISODE_DEFINITION}</InfoHint>
            </span>
          </div>

          {chronicCount > 0 && (
            <p className="flex items-center gap-2 text-xs font-bold text-rose-500">
              <TriangleAlert className="h-4 w-4 shrink-0" />
              {chronicCount} {chronicCount === 1 ? 'lantern is' : 'lanterns are'} chronic — repairs
              there are not holding.
            </p>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1728]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-slate-100/80 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-black/20">
                  <tr>
                    <Th help="The lantern's node identifier, as reported by the network.">
                      Lantern
                    </Th>
                    <Th help="Where the lantern sits. Resolved from its own group code when the fault record carries no constituency tag.">
                      Constituency / group
                    </Th>
                    <Th help="The rule that raised the most recent fault on this lantern.">
                      Latest fault
                    </Th>
                    <Th help={METRIC_HELP.episodes} align="right">
                      Episodes
                    </Th>
                    <Th help={METRIC_HELP.mean_fault_duration} align="right">
                      Avg time unresolved
                    </Th>
                    <Th help="How the platform classifies this lantern's reliability in this period.">
                      Reliability
                    </Th>
                    <Th help="Opens the full recovery timeline: every fault, when it started and when telemetry showed it healthy again.">
                      Detail
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                  {!filteredLanterns.length && (
                    <EmptyRow colSpan={7}>
                      {term
                        ? 'No lantern matches that filter.'
                        : `No lantern failed more than once in the last ${activePeriod.label.toLowerCase()}. Nothing is re-breaking.`}
                    </EmptyRow>
                  )}
                  {filteredLanterns.map((lantern) => {
                    const band = classifyReliability(lantern.episodes);
                    return (
                      <tr
                        key={lantern.identity_key}
                        className="hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                      >
                        <td className="p-4">
                          <span className="font-mono text-sm font-black text-slate-900 dark:text-white">
                            {lantern.node_id}
                          </span>
                          {lantern.is_faulty && (
                            <span className="mt-0.5 block text-[10px] font-black uppercase text-rose-500">
                              Faulty now
                            </span>
                          )}
                        </td>
                        <td className="p-4">
                          <strong
                            className={
                              isUnattributed(lantern.parlimen)
                                ? 'text-amber-600 dark:text-amber-400'
                                : ''
                            }
                          >
                            {lantern.parlimen}
                          </strong>
                          <span className="block font-mono text-[10px] text-slate-400">
                            {lantern.group || '—'}
                          </span>
                        </td>
                        <td className="p-4">
                          {lantern.fault_code ? (
                            <span className="inline-flex flex-col gap-0.5">
                              <span className="w-fit rounded-md bg-rose-500/10 px-2 py-0.5 font-mono font-bold text-rose-500">
                                {lantern.fault_code}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {String(lantern.fault_label || '').replace(/_/g, ' ')}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-4 text-right">
                          <strong className={`text-base ${band.text}`}>
                            {formatCount(lantern.episodes)}
                          </strong>
                          <span className="block text-[10px] text-slate-400">
                            {formatCount(lantern.recovered_episodes)} recovered
                          </span>
                        </td>
                        <td className="p-4 text-right font-bold">
                          {formatFaultDuration(lantern.mean_fault_seconds)}
                        </td>
                        <td className="p-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase ${band.badge}`}
                          >
                            {band.label}
                          </span>
                        </td>
                        <td className="p-4">
                          <button
                            type="button"
                            onClick={() => onSelectLantern?.(lantern)}
                            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-700 transition hover:bg-slate-200 dark:bg-white/5 dark:text-cyan-300 dark:hover:bg-white/10"
                          >
                            View episodes
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* A bounded scan must never be presented as a complete ranking. */}
          {!coverage.complete && coverage.faulted_lanterns_in_window > 0 && (
            <p className="flex items-start gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span>
                Ranked from the {formatCount(coverage.scanned_lanterns)} most recently active of{' '}
                {formatCount(coverage.faulted_lanterns_in_window)} lanterns that faulted in this
                period. The API returns lantern history newest-first with no ordering by episode
                count, so a lantern that last failed earlier in the window may not appear here yet.
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
