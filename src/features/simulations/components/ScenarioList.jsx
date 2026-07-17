/* eslint-disable react/prop-types */
import { Activity, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { STATUS_FIELD_ALIASES, STATUS_FIELDS } from '../simulationConstants';
import { formatSimulationDate } from '../simulationUtils';
import ScenarioLanternTable from './ScenarioLanternTable';

function StatusPill({ status, count }) {
  const meta = STATUS_FIELDS.find(([key]) => key === status);
  const alias = STATUS_FIELD_ALIASES[status];
  return (
    <span className="rounded-full border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-xs font-bold text-slate-300">
      <span className={meta?.[2] || alias?.[1] || 'text-slate-300'}>{meta?.[1] || alias?.[0] || status}</span> {count}
    </span>
  );
}

export default function ScenarioList({
  changeLanternStatus,
  expandedId,
  handleDelete,
  handleRefresh,
  lanterns,
  scenarios,
  toggleLanterns,
  working,
}) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-[#0d1424] p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black">Synthetic scenarios</h2>
          <p className="mt-1 text-sm text-slate-500">Delete a scenario to remove all and only its mapped records.</p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white"
          aria-label="Refresh scenarios"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {!scenarios.length && (
          <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-500">
            No synthetic data exists yet.
          </div>
        )}
        {scenarios.map((scenario) => (
          <article key={scenario.id} className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-black text-white">{scenario.name}</h3>
                  <span className="rounded-full bg-violet-500/15 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-violet-300">
                    Simulation
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {scenario.parliament} · {scenario.lantern_count} lanterns · {scenario.history_days} history days · {formatSimulationDate(scenario.created_at || scenario.createdAt)}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries(scenario.status_counts || {}).map(([status, count]) => (
                    <StatusPill key={status} status={status} count={count} />
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => toggleLanterns(scenario.id)}
                  className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-black text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                >
                  <Activity className="h-4 w-4" />
                  Manage statuses
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(scenario)}
                  disabled={working === `delete:${scenario.id}`}
                  className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-black text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
                >
                  {working === `delete:${scenario.id}` ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Delete
                </button>
              </div>
            </div>

            {expandedId === scenario.id && (
              <div className="border-t border-slate-800 p-4">
                <ScenarioLanternTable
                  changeLanternStatus={changeLanternStatus}
                  lanterns={lanterns[scenario.id] || []}
                  scenarioId={scenario.id}
                  working={working}
                />
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
