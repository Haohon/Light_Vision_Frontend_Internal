/* eslint-disable react/prop-types */
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { formatNumber } from '../statisticsFormatters';

const normalizeName = (value = '') => String(value || '').trim().toUpperCase().replace(/^P\.?\s*\d+\s*/i, '').replace(/^PARLIMEN\s+/i, '').trim();

export default function ParliamentSidebar({
  displayScope,
  displayedParliamentCount,
  filteredParliamentOptions,
  liveMetrics,
  parliamentColors,
  searchQuery,
  selectedOption,
  selectedParliament,
  setSearchQuery,
  setSelectedParliament,
  setShowSidebar,
  showSidebar,
}) {
  return (
    <aside className="hidden xl:block">
      <div className="sticky top-0">
        {!showSidebar ? (
          <button
            onClick={() => setShowSidebar(true)}
            className="grid h-12 w-12 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Show parliament zones"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        ) : (
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950/90">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setShowSidebar(false)}
                  className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  title="Hide panel"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">Parliament Zones</h2>
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-400">Kuala Lumpur</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedParliament('')}
                className="rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-black uppercase tracking-wide text-slate-600 transition hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Reset
              </button>
            </div>

            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">Current Selection</p>
                <h3 className="mt-1 break-words text-sm font-black uppercase text-slate-900 [overflow-wrap:anywhere] dark:text-white">{displayScope}</h3>
                <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {formatNumber(liveMetrics.total)} live lanterns{selectedOption?.kwh ? ` | ${formatNumber(selectedOption.kwh, 3)} kWh` : ''}
                </p>
              </div>
            </div>

            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search parliament"
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 border-b border-slate-200 text-center dark:border-slate-800">
              <div className="px-2 py-2">
                <div className="text-base font-black text-slate-900 dark:text-white">{displayedParliamentCount}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Parliaments</div>
              </div>
              <div className="border-x border-slate-200 px-2 py-2 dark:border-slate-800">
                <div className="text-base font-black text-amber-600 dark:text-amber-400">{liveMetrics.total}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Lanterns</div>
              </div>
              <div className="px-2 py-2">
                <div className="text-base font-black text-emerald-600 dark:text-emerald-400">{liveMetrics.active}</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">ON/DIM</div>
              </div>
            </div>

            <div className="custom-scrollbar max-h-[56vh] overflow-y-auto p-2">
              {filteredParliamentOptions.map((parliament) => {
                const isActive = normalizeName(selectedParliament) === normalizeName(parliament.name);
                return (
                  <button
                    key={parliament.name}
                    onClick={() => setSelectedParliament(isActive ? '' : parliament.name)}
                    className={`mb-2 grid w-full grid-cols-[6px_1fr_auto] items-center gap-3 rounded-lg border px-3 py-3 text-left transition active:scale-[0.98] ${
                      isActive
                        ? 'border-amber-400 bg-amber-500/10 ring-2 ring-amber-300/20'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-900 dark:bg-slate-900/60 dark:hover:border-slate-700 dark:hover:bg-slate-900'
                    }`}
                  >
                    <span
                      className="h-full min-h-10 rounded-full"
                      style={{ backgroundColor: parliamentColors[normalizeName(parliament.name)] || '#38bdf8' }}
                    />
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-black uppercase leading-5 text-slate-900 [overflow-wrap:anywhere] dark:text-white">{parliament.name}</span>
                      <span className="mt-1 flex items-center gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        <span>{formatNumber(parliament.total)} lanterns</span>
                        <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                        <span>{parliament.health}% active</span>
                      </span>
                    </span>
                    <span className="text-right text-[10px] font-bold">
                      <span className="block text-emerald-600 dark:text-emerald-400">{formatNumber(parliament.active)} on/dim</span>
                      <span className="mt-1 block text-rose-600 dark:text-rose-400">{formatNumber(parliament.issues)} issue</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

