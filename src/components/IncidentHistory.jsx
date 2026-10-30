import { useState } from 'react';
import LanternRecoveryHistory from './LanternRecoveryHistory';
import StoredIncidentGroups from './StoredIncidentGroups';

export default function IncidentHistory() {
  const [view, setView] = useState('blackout');

  return (
    <div>
      <div className="flex gap-1 border-b border-slate-200 bg-slate-50/60 p-3 dark:border-white/10 dark:bg-black/10">
        <button
          type="button"
          onClick={() => setView('blackout')}
          className={`rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-wide ${view === 'blackout' ? 'bg-slate-950 text-white dark:bg-cyan-400 dark:text-slate-950' : 'text-slate-500 dark:text-slate-400'}`}
        >
          Blackout recovery
        </button>
        <button
          type="button"
          onClick={() => setView('lantern')}
          className={`rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-wide ${view === 'lantern' ? 'bg-slate-950 text-white dark:bg-cyan-400 dark:text-slate-950' : 'text-slate-500 dark:text-slate-400'}`}
        >
          Lantern recovery
        </button>
      </div>
      {view === 'blackout' ? <StoredIncidentGroups /> : <LanternRecoveryHistory />}
    </div>
  );
}
