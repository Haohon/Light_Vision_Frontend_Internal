import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarClock,
  Gauge,
  Lightbulb,
  Map,
  RefreshCw,
  Settings,
  UserCircle,
  Users,
  Zap,
} from 'lucide-react';
import { useUiStore } from '../store';

const navItems = [
  { id: 'map', label: 'Live Map', icon: Map },
  { id: 'dashboard', label: 'Statistic', icon: BarChart3 },
  { id: 'lanterns', label: 'Assets', icon: Lightbulb },
  { id: 'groups', label: 'Zone', icon: Users },
  { id: 'schedules', label: 'Schedules', icon: CalendarClock },
  { id: 'alerts', label: 'Incidents', icon: AlertTriangle },
  { id: 'reports', label: 'Reports', icon: Gauge },
  { id: 'settings', label: 'Management', icon: Settings },
];

const pageTitles = navItems.reduce((titles, item) => ({
  ...titles,
  [item.id]: item.label,
}), {});

export default function Header() {
  const { currentPage, setPage, addToast } = useUiStore();
  const [refreshing, setRefreshing] = useState(false);

  const activeTitle = useMemo(() => pageTitles[currentPage] || 'Statistic', [currentPage]);
  const timestamp = useMemo(() => (
    new Date().toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  ), []);

  const handleRefresh = () => {
    setRefreshing(true);
    addToast('Refreshing view...', 'info');
    window.setTimeout(() => setRefreshing(false), 900);
  };

  return (
    <header className="relative z-40 flex min-h-[78px] shrink-0 items-stretch border-b border-white/15 bg-[#07111f]/95 text-white shadow-[0_12px_34px_rgba(0,0,0,0.42)] backdrop-blur-2xl">
      <div className="flex w-full min-w-0 flex-col xl:flex-row">
        <div className="flex min-h-[78px] items-center border-b border-white/10 px-4 xl:w-[390px] xl:border-b-0 xl:border-r">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center border border-amber-400/55 bg-black text-amber-300 shadow-[0_0_22px_rgba(251,191,36,0.28)]">
              <Zap className="h-6 w-6" />
            </div>
            <div className="min-w-0 leading-none">
              <div className="truncate text-[24px] font-black tracking-[0.1em]">
                <span className="text-amber-300">Light</span>
                <span className="text-white">Vision</span>
              </div>
              <div className="mt-1 text-[9px] font-bold uppercase tracking-wide text-slate-300">
                Street Light Monitoring Platform
              </div>
            </div>
          </div>

          <div className="ml-auto hidden rounded border border-cyan-300/25 bg-cyan-300/10 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-cyan-100 sm:block xl:hidden">
            {activeTitle}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-[78px] min-w-0 items-center gap-3 px-3 lg:px-4">
            <nav className="hidden h-full min-w-0 flex-1 items-stretch overflow-x-auto lg:flex">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPage(item.id)}
                    className={`group relative flex min-w-max items-center gap-2 px-4 text-[11px] font-black uppercase tracking-[0.22em] transition ${
                      isActive ? 'bg-white/10 text-amber-200' : 'text-slate-300 hover:bg-white/[0.055] hover:text-white'
                    }`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon className={`h-4 w-4 ${isActive ? 'text-amber-300' : 'text-slate-500 group-hover:text-slate-300'}`} />
                    <span>{item.label}</span>
                    {isActive && <span className="absolute inset-x-4 bottom-0 h-0.5 bg-amber-300" />}
                  </button>
                );
              })}
            </nav>

            <div className="ml-auto flex shrink-0 items-center gap-2 border-l border-white/10 pl-3">
              <div className="hidden text-right text-[10px] font-semibold leading-tight text-slate-300 md:block">
                <div>{timestamp}</div>
                <div>Last Updates: 10:04 PM</div>
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                className="grid h-10 w-10 place-items-center rounded border border-white/15 bg-white/5 text-slate-200 transition hover:bg-white/10"
                title="Refresh data"
                aria-label="Refresh data"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-amber-300' : ''}`} />
              </button>

              <button
                type="button"
                className="relative grid h-10 w-10 place-items-center rounded border border-white/15 bg-white/5 text-slate-200 transition hover:bg-white/10"
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full border border-[#07111f] bg-rose-400" />
              </button>

              <div className="flex items-center gap-2">
                <UserCircle className="h-9 w-9 text-amber-300" />
                <div className="hidden text-xs leading-tight md:block">
                  <div className="font-bold text-white">Wan Ahmad</div>
                  <div className="text-[10px] text-slate-400">DBKL Administrator</div>
                </div>
              </div>
            </div>
          </div>

          <nav className="flex min-h-12 overflow-x-auto border-t border-white/10 lg:hidden">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  className={`flex min-w-max items-center gap-2 px-4 text-[10px] font-black uppercase tracking-[0.16em] ${
                    isActive ? 'bg-white/10 text-amber-200' : 'text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
