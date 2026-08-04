/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Cpu,
  Gauge,
  Globe,
  Layers,
  Lightbulb,
  Map as MapIcon,
  Moon,
  RotateCcw,
  Settings,
  Sun,
  Zap,
  X,
} from 'lucide-react';
import { ISSUE_AREA_TYPE_FILTERS } from '../../features/map/mapConstants';
import { StatusFilterButtons } from './MapStatusLegend';

const ISSUE_FILTER_ICONS = {
  all: Layers,
  critical: AlertTriangle,
  lanternFault: Lightbulb,
  supplyFault: Zap,
  nodeFault: Cpu,
  sensorFault: Gauge,
};

export default function MapContextMenu({
  activeIssueFilter,
  changeMapType,
  contextMenu,
  fitToAllLanterns,
  fullMapLanternDisplayMode,
  fullMapLanternModeVisible,
  issueAreaFilterCounts,
  issueFilterVisible,
  isDarkMode,
  isSettingsOpen,
  mapType,
  onClose,
  onFullMapLanternModeToggle,
  onIssueFilterChange,
  resetSelection,
  selectedStatuses,
  setIsSettingsOpen,
  setSelectedStatuses,
  toggleTheme,
  activeIssueColorFilter,
  setActiveIssueColorFilter,
}) {
  const [isIssueMenuOpen, setIsIssueMenuOpen] = useState(false);

  useEffect(() => {
    if (!contextMenu) {
      setIsIssueMenuOpen(false);
      setIsSettingsOpen(false);
    }
  }, [contextMenu, setIsSettingsOpen]);

  const closeQuickMenu = () => {
    setIsIssueMenuOpen(false);
    setIsSettingsOpen(false);
    onClose();
  };

  if (!contextMenu) return null;

  const activeIssueMeta = ISSUE_AREA_TYPE_FILTERS.find(({ key }) => key === activeIssueFilter) || ISSUE_AREA_TYPE_FILTERS[0];
  const ActiveIssueIcon = ISSUE_FILTER_ICONS[activeIssueMeta.key] || Layers;

  return (
    <>
      <button
        type="button"
        className="absolute inset-0 z-40 cursor-default bg-transparent"
        onClick={closeQuickMenu}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        aria-label="Close map quick menu"
      />
      <div
        role="menu"
        aria-label="Map quick actions"
        className="pointer-events-auto absolute z-50 w-[342px] max-w-[calc(100vw-1.5rem)] overflow-visible rounded-xl border border-slate-700/70 bg-slate-950/95 p-2 text-slate-100 shadow-2xl shadow-slate-950/60 backdrop-blur-xl"
        style={{ left: contextMenu.x, top: contextMenu.y }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.16em] text-teal-300">Map Quick Tab</div>
            <div className="text-[11px] font-semibold text-slate-400">Live status, reset, and settings</div>
          </div>
          <button
            type="button"
            onClick={closeQuickMenu}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-700 bg-slate-900 text-slate-400 transition hover:border-slate-600 hover:text-white active:scale-95"
            aria-label="Close map quick tab"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-2">
          <div>
            <div className="mb-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-slate-500">Live Status</div>
            <StatusFilterButtons selectedStatuses={selectedStatuses} setSelectedStatuses={setSelectedStatuses} compact />
          </div>

          <div className="mt-3 mb-3">
            <div className="mb-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-slate-500">Issue Density</div>
            <div className="flex items-end gap-1.5 p-3 rounded-lg border border-slate-800 bg-slate-900/40">
              {[
                { color: '#916b00', h: '24px', label: '< 20%' },
                { color: '#eab308', h: '34px', label: '20-49%' },
                { color: '#f97316', h: '44px', label: '50-79%' },
                { color: '#ef4444', h: '54px', label: '≥ 80%' },
              ].map((bar) => {
                const isActive = activeIssueColorFilter === bar.color;
                const isFaded = activeIssueColorFilter && !isActive;
                return (
                  <div key={bar.color} className="flex flex-1 flex-col items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveIssueColorFilter(isActive ? null : bar.color)}
                      className={`w-full rounded-sm transition-all duration-300 hover:brightness-125 ${
                        isFaded ? 'opacity-30 grayscale-[50%]' : 'opacity-100'
                      } ${isActive ? 'ring-2 ring-white/50 ring-offset-2 ring-offset-slate-900' : ''}`}
                      style={{ backgroundColor: bar.color, height: bar.h }}
                      aria-label={`Filter by ${bar.color}`}
                      title={`Filter by density color ${bar.color}`}
                    />
                    <span className={`text-[8.5px] font-black tracking-wider ${isActive ? 'text-white' : 'text-slate-500'}`}>
                      {bar.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                resetSelection();
                closeQuickMenu();
              }}
              className="flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-black text-slate-200 transition hover:border-teal-400/50 hover:bg-slate-800 active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5 text-teal-300" />
              Reset View
            </button>
            {issueFilterVisible && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setIsIssueMenuOpen((current) => !current);
                    setIsSettingsOpen(false);
                  }}
                  className={`flex h-9 w-full items-center justify-center gap-2 rounded-lg border text-[11px] font-black transition active:scale-95 ${
                    isIssueMenuOpen
                      ? 'border-cyan-300/70 bg-cyan-300 text-slate-950'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-300/50 hover:bg-slate-800'
                  }`}
                  aria-expanded={isIssueMenuOpen}
                >
                  <ActiveIssueIcon className="h-3.5 w-3.5" />
                  Issues
                </button>
              </div>
            )}
            {fullMapLanternModeVisible && (
              <button
                type="button"
                onClick={onFullMapLanternModeToggle}
                className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-[11px] font-black transition active:scale-95 ${
                  fullMapLanternDisplayMode === 'all'
                    ? 'border-teal-300/70 bg-teal-400 text-slate-950'
                    : 'border-rose-400/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                }`}
                aria-pressed={fullMapLanternDisplayMode === 'all'}
                title={
                  fullMapLanternDisplayMode === 'all'
                    ? 'Show issue lanterns only'
                    : 'Show every lantern status'
                }
              >
                {fullMapLanternDisplayMode === 'all'
                  ? <AlertTriangle className="h-3.5 w-3.5" />
                  : <Layers className="h-3.5 w-3.5" />}
                {fullMapLanternDisplayMode === 'all' ? 'Issues Only' : 'Show All'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen((current) => !current);
                setIsIssueMenuOpen(false);
              }}
              className={`flex h-9 items-center justify-center gap-2 rounded-lg border text-[11px] font-black transition active:scale-95 ${
                isSettingsOpen
                  ? 'border-amber-300/70 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-300/50 hover:bg-slate-800'
              }`}
              aria-expanded={isSettingsOpen}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>

          {isIssueMenuOpen && issueFilterVisible && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2">
              <div className="mb-2 grid grid-cols-3 gap-1.5">
                {ISSUE_AREA_TYPE_FILTERS.slice(0, 3).map(({ key, label, color }) => {
                  const Icon = ISSUE_FILTER_ICONS[key] || AlertTriangle;
                  const active = activeIssueFilter === key;
                  const count = issueAreaFilterCounts?.[key] || 0;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onIssueFilterChange(key)}
                      className={`rounded-lg px-2 py-2 text-[10px] font-black transition-all active:scale-95 ${
                        active
                          ? 'bg-cyan-300 text-slate-950 shadow-md shadow-cyan-500/20'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                      aria-pressed={active}
                    >
                      <Icon className="mx-auto mb-1 h-3.5 w-3.5" style={{ color: active ? undefined : color }} />
                      <span className="block truncate">{label}</span>
                      <span className="mt-0.5 block text-[10px] tabular-nums opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                {ISSUE_AREA_TYPE_FILTERS.slice(3).map(({ key, label, color }) => {
                  const Icon = ISSUE_FILTER_ICONS[key] || AlertTriangle;
                  const active = activeIssueFilter === key;
                  const count = issueAreaFilterCounts?.[key] || 0;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onIssueFilterChange(key)}
                      className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-[11px] font-black transition active:scale-[0.98] ${
                        active
                          ? 'bg-cyan-300 text-slate-950 shadow-md shadow-cyan-500/20'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                      aria-pressed={active}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: active ? undefined : color }} />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className={`rounded px-2 py-0.5 text-[11px] tabular-nums ${active ? 'bg-slate-950/10 text-slate-950' : 'bg-white/10'}`} style={{ color: active ? undefined : color }}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isSettingsOpen && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2">
              <div className="mb-2 grid grid-cols-3 gap-1.5">
                <button onClick={() => changeMapType('2d')} className={`rounded-lg px-2 py-2 text-[10px] font-black transition-all active:scale-95 ${mapType === '2d' ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`} aria-pressed={mapType === '2d'}><MapIcon className="mx-auto mb-1 h-3.5 w-3.5" />2D</button>
                <button onClick={() => changeMapType('sat')} className={`rounded-lg px-2 py-2 text-[10px] font-black transition-all active:scale-95 ${mapType === 'sat' ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`} aria-pressed={mapType === 'sat'}><Globe className="mx-auto mb-1 h-3.5 w-3.5" />Sat</button>
                <button onClick={() => changeMapType('3d')} className={`rounded-lg px-2 py-2 text-[10px] font-black transition-all active:scale-95 ${mapType === '3d' ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`} aria-pressed={mapType === '3d'}><Box className="mx-auto mb-1 h-3.5 w-3.5" />3D</button>
              </div>
              <button onClick={toggleTheme} className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-[11px] font-black text-slate-200 transition hover:bg-slate-700 active:scale-95">
                {isDarkMode ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5 text-slate-300" />}
                {isDarkMode ? 'Light App Mode' : 'Dark App Mode'}
              </button>
              <button onClick={() => fitToAllLanterns(900)} className="mt-1.5 w-full rounded-lg bg-teal-400/15 px-3 py-2 text-[11px] font-black text-teal-200 transition hover:bg-teal-400/25 active:scale-95">
                Fit All Lanterns
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
