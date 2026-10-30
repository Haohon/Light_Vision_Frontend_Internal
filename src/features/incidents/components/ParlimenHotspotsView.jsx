/* eslint-disable react/prop-types */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Info, MapPin, ShieldAlert } from 'lucide-react';
import InfoHint from './InfoHint';
import { getParlimenHotspotGroups } from '../../../api/incidents';
import { queryKeys } from '../../../query/queryKeys';
import {
  METRIC_HELP,
  formatCount,
  formatFaultDuration,
  formatPercent,
  formatRatio,
  getPeriod,
  isTestbedLabel,
  shareTone,
} from '../incidentAnalytics';

/**
 * Where faults concentrate, by constituency and then by street or feeder.
 *
 * Two things on this view were invented rather than measured. "Total lanterns"
 * came from a hard-coded table in the API client (P114 -> 3410, P115 -> 4120 and
 * so on) that had no connection to the estate, and the drill-down listed three
 * fictional streets per constituency — "Main Arterial Boulevard", "Commercial
 * Square Feeder", "Residential Zone 1" — generated from the first two letters of
 * the constituency name, with hard-coded incident counts beside them.
 *
 * Both are now measured: the cards read the windowed per-constituency rollup,
 * and the drill-down reads real street and feeder groups from the repeated-fault
 * endpoint.
 */

function Metric({ label, value, help, tone = '', align = 'right' }) {
  return (
    <div>
      <span className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
        {label}
        {help && (
          <InfoHint label={label} align={align}>
            {help}
          </InfoHint>
        )}
      </span>
      <div className={`font-black ${tone}`}>{value}</div>
    </div>
  );
}

function HotspotGroups({ parlimen, period }) {
  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.incidents.hotspotGroups(parlimen, { period }),
    queryFn: () => getParlimenHotspotGroups({ parlimen, period }),
    enabled: Boolean(parlimen),
  });

  const groups = data?.groups || [];

  return (
    <section className="space-y-3 rounded-3xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
          <MapPin className="h-4 w-4 text-cyan-500" />
          Streets and feeders in {parlimen}
        </h4>
        {data?.days > 0 && (
          <span className="text-[10px] font-semibold text-slate-400">
            {data.clamped
              ? `Last ${data.days} days — this scan cannot look back further than ${data.days} days`
              : `Last ${data.days} days`}
          </span>
        )}
      </div>

      {isPending && (
        <p className="text-xs font-bold text-cyan-600 dark:text-cyan-400">Loading streets…</p>
      )}
      {error && (
        <p className="text-xs font-bold text-rose-500">
          Could not load street-level detail for this constituency.
        </p>
      )}
      {!isPending && !error && !groups.length && (
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          No street or feeder in {parlimen} recorded a fault in this window.
        </p>
      )}

      {groups.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.slice(0, 12).map((group) => (
            <div
              key={group.group_id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b1728]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-black text-slate-500 dark:text-slate-300">
                  {group.name}
                </span>
                {group.top_warning_type && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-slate-500 dark:bg-white/5 dark:text-slate-400">
                    {String(group.top_warning_type).replace(/_/g, ' ')}
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <Metric
                  label="Lanterns affected"
                  value={formatCount(group.affected_lanterns)}
                  tone="text-lg text-rose-500"
                  help="Distinct lanterns on this street or feeder that reported a fault in the window."
                />
                <Metric
                  label="Fault readings"
                  value={formatCount(group.occurrences)}
                  tone="text-lg text-amber-500"
                  help={METRIC_HELP.hotspot_occurrences}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {groups.length > 12 && (
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Showing the 12 worst of {formatCount(groups.length)} streets and feeders with faults.
        </p>
      )}
    </section>
  );
}

export default function ParlimenHotspotsView({ parlimenData = {}, period, loading = false }) {
  const [selected, setSelected] = useState(null);
  const rows = parlimenData.rows || [];
  const activePeriod = getPeriod(period);
  const window = parlimenData.window || {};

  return (
    <div className="space-y-5 p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-black text-slate-900 dark:text-white">
            Where faults concentrate
          </h3>
          <p className="flex items-start gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500" />
            <span>
              All eleven Kuala Lumpur constituencies, worst first. Select one to see the individual
              streets and feeders behind its numbers.
              {window.date_from ? ` Faults started ${window.date_from} to ${window.date_to}.` : ''}
            </span>
          </p>
        </div>
        {selected && (
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="shrink-0 text-xs font-black text-cyan-500 hover:underline"
          >
            ← All constituencies
          </button>
        )}
      </div>

      {loading && (
        <p className="text-xs font-bold text-cyan-600 dark:text-cyan-400">
          Loading {activePeriod.label} of history…
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map((row) => {
          const isSelected = selected === row.parlimen_name;
          const tone = shareTone(row.still_faulty_pct);
          return (
            <button
              key={row.parlimen_name}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelected(isSelected ? null : row.parlimen_name)}
              className={`rounded-2xl border p-5 text-left transition hover:-translate-y-0.5 hover:shadow-lg ${
                isSelected
                  ? 'border-cyan-400 bg-cyan-500/[0.04] ring-2 ring-cyan-400/30'
                  : 'border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1728]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-black text-cyan-500">
                  {row.parlimen_id || '—'}
                </span>
                {row.active_incidents > 0 ? (
                  <span className="flex items-center gap-1 rounded-md bg-rose-500/10 px-2 py-0.5 text-[10px] font-black text-rose-500">
                    <ShieldAlert className="h-3 w-3" />
                    {row.active_incidents} open
                  </span>
                ) : (
                  <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-black text-emerald-600 dark:text-emerald-400">
                    Nothing open
                  </span>
                )}
              </div>

              <h4 className="mt-2 text-base font-black text-slate-900 dark:text-white">
                {row.parlimen_name}
              </h4>
              {row.unattributed && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  Not a constituency
                  <InfoHint label={row.parlimen_name}>
                    {isTestbedLabel(row.parlimen_name)
                      ? METRIC_HELP.testbed
                      : METRIC_HELP.unattributed}
                  </InfoHint>
                </span>
              )}

              {!row.has_window_data ? (
                <p className="mt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No faults recorded in the last {activePeriod.label.toLowerCase()}.
                </p>
              ) : (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <Metric
                      label="Lanterns faulted"
                      value={formatCount(row.faulted_lanterns)}
                      help={METRIC_HELP.lanterns_with_faults}
                      align="left"
                    />
                    <Metric
                      label="Still faulty"
                      value={`${formatCount(row.faulty_now)} · ${formatPercent(row.still_faulty_pct)}`}
                      tone={tone.text}
                      help={METRIC_HELP.still_faulty_share}
                    />
                    <Metric
                      label="Faults per lantern"
                      value={formatRatio(row.faults_per_lantern)}
                      help={METRIC_HELP.faults_per_lantern}
                      align="left"
                    />
                    <Metric
                      label="Avg unresolved"
                      value={formatFaultDuration(row.mean_fault_seconds)}
                      help={METRIC_HELP.mean_fault_duration}
                    />
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                    <div
                      className={`h-full rounded-full ${tone.bar}`}
                      style={{ width: `${Math.max(0, Math.min(100, row.still_faulty_pct || 0))}%` }}
                    />
                  </div>
                </>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] font-black text-cyan-600 dark:border-white/5 dark:text-cyan-400">
                <span>{isSelected ? 'Hide streets' : 'View streets'}</span>
                <ChevronRight
                  className={`h-4 w-4 transition-transform ${isSelected ? 'rotate-90' : ''}`}
                />
              </div>
            </button>
          );
        })}
      </div>

      {selected && <HotspotGroups parlimen={selected} period={period} />}
    </div>
  );
}
