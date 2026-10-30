/* eslint-disable react/prop-types */
import { useState } from 'react';
import { ChevronDown, Clock3, LightbulbOff, ShieldAlert } from 'lucide-react';
import InfoHint from './InfoHint';
import { formatDuration } from '../incidentPresentation';

/**
 * Four headline numbers, with the five supporting metrics behind a disclosure.
 *
 * The page previously opened with nine unexplained figures before the operator
 * could see a single incident. These four answer "how bad is it right now"; the
 * rest are reporting metrics that do not change what anyone does this minute.
 */

function HeadlineCard({ icon: Icon, label, value, help, tone, onClick, active }) {
  const Element = onClick ? 'button' : 'article';
  return (
    <Element
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition dark:bg-[#0b1728] ${
        active ? 'border-cyan-400 ring-2 ring-cyan-400/30' : 'border-slate-200 dark:border-white/10'
      } ${onClick ? 'hover:-translate-y-0.5 hover:shadow-md' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
          {label}
          <InfoHint label={label}>{help}</InfoHint>
        </span>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tone}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <strong className="mt-2 block text-3xl font-black text-slate-950 dark:text-white">
        {value}
      </strong>
    </Element>
  );
}

function SupportingMetric({ label, value, help, tone }) {
  return (
    <div className="p-2">
      <span className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-slate-400">
        {label}
        <InfoHint label={label}>{help}</InfoHint>
      </span>
      <div className={`mt-1 text-base font-black ${tone}`}>{value}</div>
    </div>
  );
}

export default function IncidentMetrics({
  summary = {},
  needsDecisionCount = 0,
  onShowNeedsDecision,
  needsDecisionActive,
}) {
  const [showSupporting, setShowSupporting] = useState(false);

  return (
    <section className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <HeadlineCard
          label="Active incidents"
          value={summary.open_incidents ?? 0}
          icon={ShieldAlert}
          tone="bg-rose-500/10 text-rose-600 dark:text-rose-300"
          help="Problems that are not finished yet — Open, Acknowledged or Monitoring. One incident counts once no matter how many lanterns it covers."
        />
        <HeadlineCard
          label="Waiting on you"
          value={needsDecisionCount}
          icon={LightbulbOff}
          tone="bg-amber-500/10 text-amber-700 dark:text-amber-300"
          help="Active incidents that need an operator decision now: not yet acknowledged, past their SLA, or needing field work that has not been requested."
          onClick={onShowNeedsDecision}
          active={needsDecisionActive}
        />
        <HeadlineCard
          label="Affected lanterns"
          value={summary.affected_lanterns ?? 0}
          icon={LightbulbOff}
          tone="bg-cyan-500/10 text-cyan-600 dark:text-cyan-300"
          help="How many individual lanterns are currently faulty across all active incidents. Each lantern is counted once."
        />
        <HeadlineCard
          label="Longest active"
          value={formatDuration(summary.longest_active_ms)}
          icon={Clock3}
          tone="bg-violet-500/10 text-violet-600 dark:text-violet-300"
          help="How long the oldest unresolved incident has been running, measured from when the engine confirmed it."
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
        <button
          type="button"
          onClick={() => setShowSupporting((current) => !current)}
          aria-expanded={showSupporting}
          className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
        >
          <span className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
            Reporting metrics
          </span>
          <span className="flex items-center gap-2 text-[10px] font-bold text-slate-400">
            {showSupporting ? 'Hide' : 'Recurrence, maintenance load, SLA and MTTR'}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${showSupporting ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
        {showSupporting && (
          <div className="grid grid-cols-2 gap-2 border-t border-slate-200 p-3 dark:border-white/10 sm:grid-cols-5">
            <SupportingMetric
              label="Recurring"
              value={summary.recurring_incidents ?? 0}
              tone="text-violet-500"
              help="Active incidents where the same problem, on the same equipment, already happened and was resolved within the last 7 days."
            />
            <SupportingMetric
              label="Auto resolved today"
              value={summary.auto_resolved_today ?? 0}
              tone="text-emerald-500"
              help="Incidents that recovered on their own today and passed verification without any field work."
            />
            <SupportingMetric
              label="Maintenance active"
              value={summary.maintenance_linked_active ?? 0}
              tone="text-cyan-500"
              help="Active incidents that have at least one maintenance ticket still open."
            />
            <SupportingMetric
              label="Awaiting maintenance"
              value={summary.awaiting_maintenance ?? 0}
              tone="text-amber-500"
              help="Active incidents that need field work but have no ticket linked yet."
            />
            <SupportingMetric
              label="Median MTTR"
              value={`${summary.median_mttr_min ?? 0} min`}
              tone="text-slate-900 dark:text-white"
              help="Typical time from the engine confirming a problem to that problem being verified as recovered."
            />
          </div>
        )}
      </div>
    </section>
  );
}
