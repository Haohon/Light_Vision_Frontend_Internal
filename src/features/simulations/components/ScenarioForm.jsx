/* eslint-disable react/prop-types */
import { Database, LoaderCircle, MapPin } from 'lucide-react';
import { STATUS_FIELDS } from '../simulationConstants';

export default function ScenarioForm({
  counts,
  handleCreate,
  handlePreview,
  historyDays,
  lanternsPerGroup,
  name,
  normalizedLanternsPerGroup,
  parliaments,
  selectedParliament,
  setHistoryDays,
  setName,
  spacingMeters,
  total,
  updateCount,
  updateLanternsPerGroup,
  updateSelectedParliament,
  updateSpacingMeters,
  working,
}) {
  const estimatedGroups = Math.ceil(total / Math.max(1, normalizedLanternsPerGroup || 1));

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0d1424] p-5 shadow-xl">
      <h2 className="text-lg font-black">Create a scenario</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Scenario name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm normal-case text-white outline-none focus:border-cyan-400"
          />
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Parliament
          <select
            value={selectedParliament}
            onChange={(event) => updateSelectedParliament(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm normal-case text-white outline-none focus:border-cyan-400"
          >
            {parliaments.map((feature) => {
              const value = feature.properties?.Parliament;
              return <option key={value} value={value}>{value}</option>;
            })}
          </select>
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Historical days
          <input
            type="number"
            min="0"
            max="30"
            value={historyDays}
            onChange={(event) => setHistoryDays(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
          />
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Road spacing (metres)
          <input
            type="number"
            min="15"
            max="100"
            value={spacingMeters}
            onChange={(event) => updateSpacingMeters(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
          />
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Lanterns per group
          <input
            type="number"
            min="1"
            max="5000"
            value={lanternsPerGroup}
            onChange={(event) => updateLanternsPerGroup(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
          />
        </label>
      </div>

      <div className="mt-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-black">Exact status counts</h3>
          <span className="rounded-full bg-cyan-400/10 px-3 py-1 text-sm font-black text-cyan-300">
            Total {total}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STATUS_FIELDS.map(([key, label, color]) => (
            <label key={key} className="rounded-xl border border-slate-800 bg-slate-950/50 p-3">
              <span className={`text-xs font-black uppercase ${color}`}>{label}</span>
              <input
                type="number"
                min="0"
                max="5000"
                value={counts[key]}
                onChange={(event) => updateCount(key, event.target.value)}
                className="mt-2 w-full bg-transparent text-xl font-black text-white outline-none"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-400">
        <span className="font-black text-cyan-300">{estimatedGroups || 0}</span> groups will be created from{' '}
        <span className="font-black text-white">{total}</span> lanterns, up to{' '}
        <span className="font-black text-white">{normalizedLanternsPerGroup || 1}</span> lanterns in each group.
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handlePreview}
          disabled={Boolean(working) || total < 1}
          className="flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-sm font-black text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-40"
        >
          {working === 'preview' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
          Check road capacity
        </button>
        <button
          type="button"
          onClick={handleCreate}
          disabled={Boolean(working) || total < 1 || !name.trim()}
          className="flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-40"
        >
          {working === 'create' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
          Create synthetic data
        </button>
      </div>
    </div>
  );
}
