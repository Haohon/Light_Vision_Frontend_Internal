import { useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Menu,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useUiStore } from '../store';

const pageTitles = {
  dashboard: 'Dashboard',
  map: 'Map View',
  lanterns: 'Lanterns',
  groups: 'Groups',
  schedules: 'Schedules',
  alerts: 'Alerts',
  reports: 'Reports',
  settings: 'Settings',
};

export default function Header() {
  const { currentPage, toggleSidebar, addToast } = useUiStore();
  const [searchFocused, setSearchFocused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const title = useMemo(() => pageTitles[currentPage] || 'Dashboard', [currentPage]);

  const handleRefresh = () => {
    setRefreshing(true);
    addToast('Refreshing view...', 'info');
    window.setTimeout(() => setRefreshing(false), 900);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#08111f]/88 text-white shadow-[0_18px_55px_rgba(2,6,23,0.25)] backdrop-blur-2xl">
      <div className="flex min-h-[76px] items-center gap-4 px-4 sm:px-6">
        <button
          type="button"
          onClick={toggleSidebar}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/[0.045] text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
          aria-label="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="h-1.5 w-20 rounded-full bg-gradient-to-r from-cyan-300 to-emerald-300" />
          <h1 className="mt-2 truncate text-2xl font-black tracking-tight text-white">{title}</h1>
        </div>

        <div className={`hidden h-11 w-[min(30vw,360px)] items-center gap-3 rounded-2xl border px-4 transition lg:flex ${
          searchFocused
            ? 'border-cyan-300/50 bg-slate-950/70 shadow-[0_0_0_4px_rgba(34,211,238,0.08)]'
            : 'border-white/10 bg-white/[0.045]'
        }`}>
          <Search className="h-4 w-4 text-slate-500" />
          <input
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search"
            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            className="grid h-11 w-11 place-items-center rounded-2xl border border-white/10 bg-white/[0.045] text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
            title="Refresh data"
            aria-label="Refresh data"
          >
            <RefreshCw className={`h-[18px] w-[18px] ${refreshing ? 'animate-spin text-cyan-200' : ''}`} />
          </button>

          <button
            type="button"
            className="relative grid h-11 w-11 place-items-center rounded-2xl border border-white/10 bg-white/[0.045] text-slate-300 transition hover:border-rose-300/40 hover:text-rose-100"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="h-[18px] w-[18px]" />
            <span className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full border border-[#08111f] bg-rose-400" />
          </button>

          <button
            type="button"
            className="hidden h-11 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-3 text-left transition hover:border-white/20 hover:bg-white/[0.07] sm:flex"
            aria-label="User profile"
          >
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-cyan-300 via-indigo-400 to-fuchsia-400 text-sm font-black text-slate-950">
              S
            </span>
            <ChevronDown className="h-4 w-4 text-slate-500" />
          </button>
        </div>
      </div>
    </header>
  );
}
