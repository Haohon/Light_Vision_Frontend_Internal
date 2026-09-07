/* eslint-disable react/prop-types */
import { memo, useEffect, useRef, useState } from 'react';
import {
  Box,
  Check,
  ChevronRight,
  Globe,
  Layers,
  Map as MapIcon,
  Moon,
  RotateCcw,
  Settings,
  Sun,
  AlertTriangle,
} from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';
import {
  countSiteIssues,
  ISSUE_DENSITY_BANDS,
  ISSUE_STATUS_BUCKETS,
  SITE_ISSUE_COLOR,
  SITE_ISSUE_STATE,
} from '../../features/map/mapConstants';
import { isWithinDayBurnerWindow } from '../../utils/lanternStatus';

// The sidebar owns live-status filtering: every tile and chip below writes the
// same `selectedMapStatuses` array the map layers read, so the counts an
// operator sees and the lanterns left on the map are always the same set.
const sameStatusSet = (left = [], right = []) => (
  left.length === right.length && left.every((status) => right.includes(status))
);

const ISSUE_CHIPS = [
  { status: SITE_ISSUE_STATE, label: 'Site issue', color: SITE_ISSUE_COLOR, filterKey: 'siteIssue' },
  { status: 'LANTERN_FAULT', label: 'Lantern fault', color: '#ff4d61', filterKey: 'lanternFault' },
  { status: 'DAY_BURNER', label: 'Day burner', color: '#fb923c', filterKey: 'dayBurner' },
];

const TILE_BASE = 'px-1 py-1.5 text-center transition-colors';
const CHIP_BASE = 'flex items-center justify-between gap-1 rounded-md border px-1.5 py-1 text-[9px] font-semibold transition active:scale-95';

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
  // Live-status filtering and the map controls that used to live in the
  // right-click quick tab.
  selectedMapStatuses = [],
  setSelectedMapStatuses,
  onIssueFilterChange,
  activeIssueColorFilter,
  setActiveIssueColorFilter,
  mapType,
  changeMapType,
  isDarkMode,
  toggleTheme,
  resetSelection,
  fitToAllLanterns,
  fullMapLanternDisplayMode,
  onFullMapLanternModeToggle,
  fullMapLanternModeVisible,
}) {
  const listScrollRef = useRef(null);
  const [showMapSettings, setShowMapSettings] = useState(false);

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

  // R04 is only assertable between 9AM and 6PM, so outside that window the day
  // burner chip is not a zero — it does not apply, and ISSUES must not filter
  // for a bucket that cannot be populated.
  const showDayBurner = isWithinDayBurnerWindow();
  const issueChips = ISSUE_CHIPS.filter((chip) => showDayBurner || chip.status !== 'DAY_BURNER');
  const issueStatuses = ISSUE_STATUS_BUCKETS.filter((status) => (
    showDayBurner || status !== 'DAY_BURNER'
  ));
  const issueCounts = {
    [SITE_ISSUE_STATE]: countSiteIssues(stats),
    LANTERN_FAULT: Number(stats.lanternFault || 0),
    DAY_BURNER: Number(stats.dayBurner || 0),
  };
  // The tile counts what clicking it will reveal, which is the three presented
  // buckets — not stats.issues, which still includes the node and sensor
  // diagnostics the live map deliberately does not surface.
  const visibleIssueTotal = issueStatuses.reduce(
    (sum, status) => sum + Number(issueCounts[status] || 0),
    0
  );

  const applyStatusFilter = (statuses, issueFilterKey = 'all') => {
    if (!setSelectedMapStatuses) return;
    const isActive = sameStatusSet(selectedMapStatuses, statuses);
    setSelectedMapStatuses(isActive ? [] : statuses);
    onIssueFilterChange?.(isActive ? 'all' : issueFilterKey);
  };

  // Expansion is derived, not its own state: the chips are open exactly while
  // the active filter is an issue filter, so the row can never contradict the
  // map (including when the filter is cleared from somewhere else).
  const isIssuesOpen = selectedMapStatuses.length > 0
    && selectedMapStatuses.every((status) => ISSUE_STATUS_BUCKETS.includes(status));

  const statusTiles = [
    { label: 'Lanterns', value: stats.total, statuses: [] },
    { label: 'ON/DIM', value: stats.on, statuses: ['ON', 'DIM'] },
    { label: 'OFF', value: stats.off, statuses: ['OFF'] },
    { label: 'ISSUES', value: visibleIssueTotal, statuses: issueStatuses, isIssue: true },
  ];
  const isOfflineFilterActive = sameStatusSet(selectedMapStatuses, ['OFFLINE']);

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
            {statusTiles.map(({ label, value, statuses, isIssue }, index) => {
              const isActive = sameStatusSet(selectedMapStatuses, statuses);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => applyStatusFilter(statuses, isIssue ? 'all' : 'all')}
                  aria-pressed={isActive}
                  title={statuses.length
                    ? `${isActive ? 'Clear' : 'Show only'} ${label.toLowerCase()} on the map`
                    : 'Show every lantern on the map'}
                  className={`${TILE_BASE} ${index < 3 ? 'border-r border-slate-200/60 dark:border-slate-500/30' : ''} ${
                    isActive
                      ? (isIssue
                        ? 'bg-rose-500/25 ring-1 ring-inset ring-rose-400 dark:bg-rose-500/25'
                        : 'bg-cyan-500/20 ring-1 ring-inset ring-cyan-400 dark:bg-cyan-500/20')
                      : (isIssue
                        ? 'bg-rose-500/10 hover:bg-rose-500/20 dark:bg-rose-500/10'
                        : 'hover:bg-slate-100 dark:hover:bg-[#1a2537]')
                  }`}
                >
                  <div className={`text-[8px] font-semibold uppercase tracking-[0.1em] antialiased ${isIssue ? 'text-rose-500 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}>{label}</div>
                  <div className={`mt-0.5 text-[15px] font-semibold leading-none tabular-nums ${isIssue ? 'text-rose-500 dark:text-rose-300' : 'text-slate-900 dark:text-white'}`}>
                    {isLiveDataLoading ? '—' : value}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Opened by the ISSUES tile, between the tile row and Offline. Each
              chip narrows the same filter to a single bucket. */}
          {isIssuesOpen && (
            <div className="mt-1.5 grid grid-cols-1 gap-1 rounded-lg border border-rose-400/30 bg-rose-500/5 p-1.5 dark:border-rose-400/25 dark:bg-rose-500/10">
              {issueChips.map(({ status, label, color, filterKey }) => {
                const isActive = sameStatusSet(selectedMapStatuses, [status]);
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => applyStatusFilter([status], filterKey)}
                    aria-pressed={isActive}
                    title={`${isActive ? 'Show all issues' : `Show only ${label.toLowerCase()}`} on the map`}
                    className={`${CHIP_BASE} ${
                      isActive
                        ? 'border-slate-400 bg-white text-slate-900 shadow-sm dark:border-slate-300/60 dark:bg-[#243044] dark:text-white'
                        : 'border-transparent bg-white/60 text-slate-600 hover:bg-white dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                      <span className="truncate uppercase tracking-[0.08em]">{label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {isLiveDataLoading ? '—' : issueCounts[status] || 0}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => applyStatusFilter(['OFFLINE'])}
            aria-pressed={isOfflineFilterActive}
            title={`${isOfflineFilterActive ? 'Clear' : 'Show only'} offline lanterns on the map`}
            className={`mt-1.5 w-full rounded-md px-2 py-1 text-center text-[9px] font-semibold transition active:scale-[0.99] ${
              isOfflineFilterActive
                ? 'bg-slate-400/40 text-slate-900 ring-1 ring-inset ring-slate-400 dark:bg-slate-600 dark:text-white'
                : 'bg-slate-200/70 text-slate-600 hover:bg-slate-300/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            Offline <span className="font-black tabular-nums">{isLiveDataLoading ? '—' : stats.offline}</span>
          </button>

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
                title={`${group.name} — ${group.total} lanterns, ${health}% active, ${group.on} on, ${group.off} off, ${group.issues} ${group.issues === 1 ? 'issue' : 'issues'}`}
                className={`map-list-row relative mb-1 flex w-full items-center gap-2 overflow-hidden rounded-lg border px-2 py-1.5 text-left transition-colors duration-150 active:scale-[0.99] ${
                  isActive
                    ? 'border-cyan-400 bg-cyan-100/90 ring-1 ring-inset ring-cyan-400/70 dark:border-cyan-300 dark:bg-cyan-950/70 dark:ring-cyan-400/80'
                    : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50 dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70 dark:hover:bg-[#2b384d]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-0 w-0.5 rounded-r-full bg-cyan-500 dark:bg-cyan-300"
                  />
                )}
                {/* Status dot replaces the old "N issues" pill: same fact, no row height. */}
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    group.issues > 0
                      ? 'bg-rose-500'
                      : group.on > 0
                        ? 'bg-emerald-500'
                        : 'bg-slate-400 dark:bg-slate-600'
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] font-bold leading-tight ${
                    isActive
                      ? 'text-cyan-950 dark:text-cyan-50'
                      : 'text-slate-950 dark:text-white'
                  }`}>{group.name}</span>
                  <span className={`block truncate text-[11px] font-medium leading-tight ${
                    isActive
                      ? 'text-cyan-800 dark:text-cyan-200'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}>{group.total} lanterns · {health}% active</span>
                </span>
                {/* On / Off / Issues, colour-coded instead of labelled so the
                    three counts survive without the labelled grid's extra rows.
                    The button's title spells them out for anyone unsure. */}
                <span className="flex shrink-0 items-center gap-1.5 text-[13px] leading-none tabular-nums">
                  <span className="font-black text-emerald-600 dark:text-emerald-400">{group.on}</span>
                  <span className="font-black text-slate-500 dark:text-slate-400">{group.off}</span>
                  <span className={`font-black ${
                    group.issues > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-400 dark:text-slate-600'
                  }`}>{group.issues}</span>
                </span>
                {isActive
                  ? <Check className="h-3.5 w-3.5 shrink-0 stroke-[3] text-cyan-600 dark:text-cyan-300" />
                  : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-600" />}
              </button>
            );
          })}

          {selectedParliamentData && !selectedParliamentGroups.length && (
            <div className="rounded-lg border border-slate-300 bg-white px-3 py-6 text-center text-xs font-normal text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">
              No groups found.
            </div>
          )}
      </div>

      {/* Map controls, moved here when the right-click quick tab was removed.
          Reset stays on the surface because it is the way out of any view; the
          rest sits behind the settings toggle so the list keeps its height. */}
      <div className="shrink-0 border-t border-slate-300 bg-slate-100 p-1.5 dark:border-slate-500/40 dark:bg-black">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => resetSelection?.()}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 transition hover:border-teal-400/60 hover:bg-slate-50 active:scale-95 dark:border-slate-500/40 dark:bg-[#243044] dark:text-slate-200 dark:hover:bg-[#2b384d]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-teal-500 dark:text-teal-300" />
            Reset View
          </button>
          <button
            type="button"
            onClick={() => setShowMapSettings((current) => !current)}
            aria-expanded={showMapSettings}
            className={`flex h-8 items-center justify-center gap-1.5 rounded-lg border text-[10px] font-bold transition active:scale-95 ${
              showMapSettings
                ? 'border-amber-400 bg-amber-400 text-slate-950'
                : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400/60 hover:bg-slate-50 dark:border-slate-500/40 dark:bg-[#243044] dark:text-slate-200 dark:hover:bg-[#2b384d]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </button>
        </div>

        {showMapSettings && (
          <div className="mt-1.5 space-y-1.5 rounded-lg border border-slate-300 bg-white p-1.5 dark:border-slate-500/40 dark:bg-[#111a2b]">
            <div className="grid grid-cols-3 gap-1.5">
              {[
                ['2d', '2D', MapIcon],
                ['sat', 'Sat', Globe],
                ['3d', '3D', Box],
              ].map(([type, label, Icon]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => changeMapType?.(type)}
                  aria-pressed={mapType === type}
                  className={`rounded-lg px-2 py-1.5 text-[10px] font-bold transition active:scale-95 ${
                    mapType === type
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d]'
                  }`}
                >
                  <Icon className="mx-auto mb-0.5 h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {fullMapLanternModeVisible && (
              <button
                type="button"
                onClick={onFullMapLanternModeToggle}
                aria-pressed={fullMapLanternDisplayMode === 'all'}
                className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[10px] font-bold transition active:scale-95 ${
                  fullMapLanternDisplayMode === 'all'
                    ? 'bg-teal-400 text-slate-950'
                    : 'bg-rose-500/15 text-rose-600 hover:bg-rose-500/25 dark:text-rose-200'
                }`}
                title={fullMapLanternDisplayMode === 'all'
                  ? 'Show issue lanterns only'
                  : 'Show every lantern status'}
              >
                {fullMapLanternDisplayMode === 'all'
                  ? <AlertTriangle className="h-3.5 w-3.5" />
                  : <Layers className="h-3.5 w-3.5" />}
                {fullMapLanternDisplayMode === 'all' ? 'Issues Only' : 'Show All'}
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleTheme?.()}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-100 text-[10px] font-bold text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-[#243044] dark:text-slate-200 dark:hover:bg-[#2b384d]"
            >
              {isDarkMode
                ? <Sun className="h-3.5 w-3.5 text-amber-500" />
                : <Moon className="h-3.5 w-3.5 text-slate-500" />}
              {isDarkMode ? 'Light App Mode' : 'Dark App Mode'}
            </button>

            <button
              type="button"
              onClick={() => fitToAllLanterns?.(900)}
              className="h-8 w-full rounded-lg bg-teal-500/15 text-[10px] font-bold text-teal-700 transition hover:bg-teal-500/25 active:scale-95 dark:text-teal-200"
            >
              Fit All Lanterns
            </button>

            <div>
              <div className="mb-1 text-[8px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
                Issue density
              </div>
              <div className="flex items-end gap-1 rounded-lg bg-slate-100 p-1.5 dark:bg-[#243044]">
                {ISSUE_DENSITY_BANDS.map((band) => {
                  const isActive = activeIssueColorFilter === band.color;
                  const isFaded = activeIssueColorFilter && !isActive;
                  return (
                    <div key={band.color} className="flex flex-1 flex-col items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setActiveIssueColorFilter?.(isActive ? null : band.color)}
                        aria-pressed={isActive}
                        title={`Filter issue areas at ${band.label} density`}
                        className={`w-full rounded-sm transition-all duration-300 hover:brightness-110 ${
                          isFaded ? 'opacity-30 grayscale-[50%]' : 'opacity-100'
                        } ${isActive ? 'ring-2 ring-slate-900/60 dark:ring-white/60' : ''}`}
                        style={{ backgroundColor: band.color, height: `${Math.round(band.legendHeight * 0.7)}px` }}
                      />
                      <span className={`text-[8px] font-bold tracking-wide ${isActive ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                        {band.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </MapSidePanel>
  );
}

export default memo(CoverageNavigator);
