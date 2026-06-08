import { useState, useEffect, useMemo } from 'react';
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
  Sun,
  Moon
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
  const { currentPage, setPage, addToast, theme, toggleTheme } = useUiStore();
  const [refreshing, setRefreshing] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  
  const isDarkMode = theme === 'dark';
  const activeTitle = useMemo(() => pageTitles[currentPage] || 'Statistic', [currentPage]);

  // Update the time every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const timestamp = currentTime.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const handleRefresh = () => {
    setRefreshing(true);
    addToast('Refreshing view...', 'info');
    window.setTimeout(() => setRefreshing(false), 900);
  };

  return (
    <header className="relative z-40 flex min-h-[72px] w-full shrink-0 items-stretch border-b border-slate-200 bg-white shadow-sm transition-colors duration-300 dark:border-slate-800 dark:bg-[#07111f]">
      <div className="flex w-full min-w-0 flex-col xl:flex-row">
        
        {/* 1. LEFT: Logo & Branding */}
        <div className="flex min-h-[72px] items-center border-b border-slate-200 px-6 transition-colors duration-300 dark:border-slate-800 xl:w-[390px] xl:border-b-0 xl:border-r">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-amber-500 shadow-sm transition-colors duration-300 dark:border-slate-800 dark:bg-slate-900 dark:text-amber-400 dark:shadow-md">
              <Zap className="h-6 w-6" fill="currentColor" />
            </div>
            <div className="flex min-w-0 flex-col justify-center leading-none">
              <div className="truncate text-[22px] font-black tracking-tight text-slate-900 dark:text-white">
                <span className="text-amber-500">Light</span>Vision
              </div>
              <div className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                Street Light Monitoring Platform
              </div>
            </div>
          </div>

          {/* Mobile Active Title Badge */}
          <div className="ml-auto hidden rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-slate-600 transition-colors duration-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:block xl:hidden">
            {activeTitle}
          </div>
        </div>

        {/* 2. MIDDLE & RIGHT: Nav & Actions */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-[72px] min-w-0 items-center justify-between px-2 lg:px-6">
            
            {/* Desktop Navigation */}
            <nav className="no-scrollbar custom-scrollbar hidden h-full min-w-0 flex-1 items-stretch overflow-x-auto lg:flex">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPage(item.id)}
                    className={`flex min-w-max items-center gap-2 whitespace-nowrap border-b-[3px] px-5 transition-all duration-200 ${
                      isActive
                        ? 'border-amber-400 bg-slate-50 text-slate-900 dark:bg-white/5 dark:text-amber-200'
                        : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50/50 hover:text-slate-800 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-white/5 dark:hover:text-white'
                    }`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon className={`h-4 w-4 ${isActive ? 'text-amber-500' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className={`text-[11px] font-bold uppercase tracking-widest ${isActive ? 'text-slate-900 dark:text-white' : ''}`}>
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right Side Actions & Profile */}
            <div className="ml-auto flex h-full shrink-0 items-center gap-3 pl-4">
              
              {/* Date & Time */}
              <div className="hidden h-full flex-col justify-center border-r border-slate-200 pr-4 text-right transition-colors duration-300 dark:border-slate-700 md:flex">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">{timestamp}</div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                {/* Theme Toggle Button */}
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 shadow-sm transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                  title="Toggle Theme"
                >
                  {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={handleRefresh}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 shadow-sm transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                  title="Refresh data"
                >
                  <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-amber-500' : ''}`} />
                </button>

                <button
                  type="button"
                  className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 shadow-sm transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  <span className="absolute right-2.5 top-2 h-2.5 w-2.5 rounded-full border-2 border-white bg-rose-500 dark:border-[#07111f]" />
                </button>
              </div>

              {/* User Profile */}
              <div className="flex cursor-pointer items-center gap-3 pl-2 transition-opacity hover:opacity-80">
                <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border-2 border-amber-400 bg-slate-100 shadow-sm dark:bg-slate-800">
                  <UserCircle className="h-6 w-6 text-slate-400 dark:text-slate-500" />
                </div>
                <div className="hidden flex-col md:flex">
                  <span className="text-sm font-bold leading-tight text-slate-900 dark:text-white">Wan Ahmad</span>
                  <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">DBKL Administrator</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Navigation */}
          <nav className="flex min-h-[48px] overflow-x-auto border-t border-slate-200 transition-colors duration-300 dark:border-slate-800 lg:hidden">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  className={`flex min-w-max items-center gap-2 border-t-[3px] px-4 text-[10px] font-black uppercase tracking-[0.16em] transition-all duration-200 ${
                    isActive 
                      ? 'border-amber-400 bg-slate-50 text-slate-900 dark:bg-white/10 dark:text-amber-200' 
                      : 'border-transparent text-slate-500 hover:bg-slate-50/50 dark:text-slate-400 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${isActive ? 'text-amber-500' : ''}`} />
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