/* eslint-disable react/prop-types */
import { memo, useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';

function CoverageNavigator({
  filteredParliaments,
  getGroupName,
  getLanternDisplayId,
  getLanternStateInfo,
  getStateBadgeClass,
  onBackToAreas,
  onOpenLanternDetails,
  parliaments,
  prefetchParliament,
  isLiveDataLoading,
  isLiveDataRefreshing,
  liveSnapshotAt,
  searchQuery,
  searchResults,
  selectedGroup,
  selectedParliament,
  selectedParliamentData,
  selectedParliamentGroups,
  selectGroup,
  selectParliament,
  setSearchQuery,
  setShowZonesPanel,
  showZonesPanel,
  stats,
}) {
  const listScrollRef = useRef(null);

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [selectedParliament]);
  const snapshotTime = liveSnapshotAt && !Number.isNaN(new Date(liveSnapshotAt).getTime())
    ? new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(liveSnapshotAt))
    : null;

  return (
    <MapSidePanel
      side="left"
      isOpen={showZonesPanel}
      onOpen={() => setShowZonesPanel(true)}
      onClose={() => setShowZonesPanel(false)}
      onBack={selectedParliamentData ? onBackToAreas : null}
      title={selectedParliamentData ? selectedParliamentData.name : 'Coverage Navigator'}
      subtitle={isLiveDataLoading
        ? 'Loading trusted live snapshot…'
        : `${parliaments.length} areas · Live ${snapshotTime || 'snapshot'}${isLiveDataRefreshing ? ' · updating' : ''}`}
      openLabel="Show Coverage Navigator"
      closeLabel="Hide Coverage Navigator"
    >
      <div className="shrink-0 border-b border-slate-300 bg-slate-100 p-2 dark:border-slate-500/40 dark:bg-black">
        <SidebarSearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search area, group, or lantern..."
        />

          <div className="mt-2 grid w-full grid-cols-4 overflow-hidden rounded-lg border border-slate-300 bg-white shadow-inner dark:border-slate-500/40 dark:bg-[#111a2b]">
            {[
              ['Lanterns', isLiveDataLoading ? '—' : stats.total, false],
              ['ON/DIM', isLiveDataLoading ? '—' : stats.on, false],
              ['OFF', isLiveDataLoading ? '—' : stats.off, false],
              ['ISSUES', isLiveDataLoading ? '—' : stats.issues, true],
            ].map(([label, value, isIssue], index) => (
              <div key={label} className={`px-1 py-1.5 text-center ${isIssue ? 'bg-rose-500/10 dark:bg-rose-500/10' : ''} ${index < 3 ? 'border-r border-slate-200/60 dark:border-slate-500/30' : ''}`}>
                <div className={`text-[8px] font-semibold uppercase tracking-[0.1em] antialiased ${isIssue ? 'text-rose-500 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}>{label}</div>
                <div className={`mt-0.5 text-[15px] font-semibold leading-none tabular-nums ${isIssue ? 'text-rose-500 dark:text-rose-300' : 'text-slate-900 dark:text-white'}`}>{value}</div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 rounded-md bg-slate-200/70 px-2 py-1 text-center text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Offline <span className="font-black tabular-nums">{isLiveDataLoading ? '—' : stats.offline}</span>
          </div>

          {searchQuery.trim() && (
            <div className="mt-2 max-h-[220px] overflow-y-auto rounded-lg border border-slate-300 bg-white p-1.5 shadow-sm dark:border-slate-500/40 dark:bg-[#243044]">
              {[
                ['Areas', searchResults.areas],
                ['Groups', searchResults.groups],
                ['Lanterns', searchResults.lanterns],
              ].map(([label, rows]) => (
                <div key={label} className="mb-2 last:mb-0">
                  <div className="mb-1 px-1 text-[10px] font-normal uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{label}</div>
                  {rows.length ? rows.map((row) => {
                    if (label === 'Areas') {
                      return (
                        <button key={row.key} onPointerEnter={() => prefetchParliament?.(row.key)} onFocus={() => prefetchParliament?.(row.key)} onClick={() => selectParliament(row)} className="mb-1 flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">
                          <span className="break-words [overflow-wrap:anywhere]">{row.name}</span>
                          <span className="shrink-0 text-slate-400">{row.nodeCount}</span>
                        </button>
                      );
                    }
                    if (label === 'Groups') {
                      return (
                        <button key={`${row.parliamentName}-${row.name}`} onClick={() => selectGroup(row)} className="mb-1 grid w-full grid-cols-[1fr_auto] gap-2 rounded-md px-2 py-1.5 text-left text-xs font-normal text-slate-700 transition hover:bg-amber-50 dark:text-slate-200 dark:hover:bg-amber-500/10">
                          <span className="min-w-0">
                            <span className="block break-words [overflow-wrap:anywhere]">{row.name}</span>
                            <span className="block break-words text-[10px] text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">{row.parliamentName}</span>
                          </span>
                          <span className="text-rose-500">{row.issues}</span>
                        </button>
                      );
                    }

                    const stateInfo = getLanternStateInfo(row);
                    return (
                      <button key={getLanternDisplayId(row)} onClick={() => onOpenLanternDetails(row)} className="mb-1 grid w-full grid-cols-[1fr_auto] gap-2 rounded-md px-2 py-1.5 text-left text-xs font-normal text-slate-700 transition hover:bg-amber-50 dark:text-slate-200 dark:hover:bg-amber-500/10">
                        <span className="min-w-0">
                          <span className="block break-words [overflow-wrap:anywhere]">{getLanternDisplayId(row)}</span>
                          <span className="block break-words text-[10px] text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">{getGroupName(row)}</span>
                        </span>
                        <span className={`self-center rounded px-1.5 py-0.5 text-[9px] font-normal uppercase ${getStateBadgeClass(stateInfo.state)}`}>{stateInfo.displayLabel}</span>
                      </button>
                    );
                  }) : (
                    <div className="rounded-md px-2 py-1.5 text-xs font-normal text-slate-400">No matches</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div ref={listScrollRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-100 p-1.5 dark:bg-black">
          {!selectedParliamentData && filteredParliaments.map((parliament) => (
            <ParliamentListRow
              key={parliament.key}
              parliament={parliament}
              isActive={selectedParliament === parliament.key}
              issues={parliament.issues}
              onSelect={() => selectParliament(parliament)}
              onPrefetch={() => prefetchParliament?.(parliament.key)}
              meta={parliament.online > 0 ? (
                <span className="shrink-0 text-right text-[11px] font-semibold tabular-nums text-teal-600 dark:text-teal-300">
                  {parliament.online} on
                </span>
              ) : null}
            />
          ))}

          {selectedParliamentData && selectedParliamentGroups.map((group) => {
            const isActive = selectedGroup === group.name;
            const health = group.total ? Math.round((group.on / group.total) * 100) : 0;
            return (
              <button
                key={group.name}
                onClick={() => selectGroup(group)}
                aria-pressed={isActive}
                aria-label={`${group.name}${isActive ? ', selected' : ''}`}
                className={`map-list-row relative mb-1.5 w-full overflow-hidden rounded-xl border px-3 py-2 text-left transition-all duration-150 active:scale-[0.98] ${
                  isActive
                    ? 'border-cyan-400 bg-cyan-100/90 shadow-lg shadow-cyan-500/20 ring-2 ring-inset ring-cyan-400/70 dark:border-cyan-300 dark:bg-cyan-950/70 dark:shadow-cyan-950/70 dark:ring-cyan-400/80'
                    : 'border-slate-300 bg-white shadow-sm hover:border-slate-400 hover:bg-slate-50 dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70 dark:hover:bg-[#2b384d]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-cyan-500 shadow-[0_0_12px_rgba(6,182,212,0.9)] dark:bg-cyan-300"
                  />
                )}
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words text-[13px] font-semibold leading-4 [overflow-wrap:anywhere] ${
                      isActive
                        ? 'text-cyan-950 dark:text-cyan-50'
                        : 'text-slate-950 dark:text-white'
                    }`}>{group.name}</span>
                    <span className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium leading-3 ${
                      isActive
                        ? 'text-cyan-800 dark:text-cyan-200'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}>
                      <span>{group.total} lanterns</span>
                      <span className={`hidden h-1 w-1 rounded-full min-[360px]:inline-block ${
                        isActive ? 'bg-cyan-500 dark:bg-cyan-300' : 'bg-slate-400 dark:bg-slate-500'
                      }`} />
                      <span>{health}% active</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {isActive && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/50 bg-cyan-500 px-2 py-1 text-[8px] font-black uppercase leading-none tracking-wide text-white shadow-sm dark:border-cyan-200/60 dark:bg-cyan-300 dark:text-cyan-950">
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                        Selected
                      </span>
                    )}
                    {group.issues > 0 && (
                      <span className="rounded-full border border-rose-400/25 bg-rose-500/10 px-2 py-1 text-[8px] font-semibold uppercase leading-none text-rose-600 shadow-sm shadow-rose-950/10 dark:text-rose-300">
                        {group.issues} {group.issues === 1 ? 'issue' : 'issues'}
                      </span>
                    )}
                  </span>
                </div>
                <div className={`mt-1.5 grid grid-cols-3 gap-2 border-t pt-1.5 text-[10px] font-medium leading-none ${
                  isActive
                    ? 'border-cyan-500/30 text-cyan-800 dark:border-cyan-300/30 dark:text-cyan-200'
                    : 'border-slate-200 text-slate-500 dark:border-slate-500/35 dark:text-slate-400'
                }`}>
                  <span className="text-left">
                    <span className="block text-[8px] uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">On</span>
                    <span className="mt-0.5 block font-semibold tabular-nums text-slate-900 dark:text-white">{group.on}</span>
                  </span>
                  <span className="text-center">
                    <span className="block text-[8px] uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">Off</span>
                    <span className="mt-0.5 block font-semibold tabular-nums text-slate-900 dark:text-white">{group.off}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[8px] uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">Issues</span>
                    <span className={`mt-0.5 block font-semibold tabular-nums ${group.issues > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-slate-900 dark:text-white'}`}>{group.issues}</span>
                  </span>
                </div>
              </button>
            );
          })}

          {selectedParliamentData && !selectedParliamentGroups.length && (
            <div className="rounded-lg border border-slate-300 bg-white px-3 py-6 text-center text-xs font-normal text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">
              No groups found.
            </div>
          )}
      </div>
    </MapSidePanel>
  );
}

export default memo(CoverageNavigator);
