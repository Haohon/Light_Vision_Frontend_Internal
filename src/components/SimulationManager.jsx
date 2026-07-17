import { FlaskConical, LoaderCircle, ShieldCheck } from 'lucide-react';
import CapacityPreview from '../features/simulations/components/CapacityPreview';
import ScenarioForm from '../features/simulations/components/ScenarioForm';
import ScenarioList from '../features/simulations/components/ScenarioList';
import useSimulationScenarios from '../features/simulations/hooks/useSimulationScenarios';

export default function SimulationManager() {
  const simulation = useSimulationScenarios();

  if (simulation.loading) {
    return (
      <div className="grid h-full place-items-center bg-[#080d19] text-slate-300">
        <LoaderCircle className="h-7 w-7 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#080d19] p-4 text-slate-100 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-[0.2em] text-cyan-400">
              <FlaskConical className="h-4 w-4" />
              Isolated test data
            </div>
            <h1 className="text-2xl font-black sm:text-3xl">Lantern Simulation Manager</h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-400">
              Create static lantern data on real OpenStreetMap roads. Every record is tagged to one scenario for exact cleanup.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
            Real-device commands blocked
          </div>
        </header>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]">
          <ScenarioForm {...simulation} />
          <CapacityPreview
            lanternsPerGroup={simulation.normalizedLanternsPerGroup}
            preview={simulation.preview}
            selectedParliament={simulation.selectedParliament}
            total={simulation.total}
          />
        </section>

        <ScenarioList {...simulation} />
      </div>
    </div>
  );
}
