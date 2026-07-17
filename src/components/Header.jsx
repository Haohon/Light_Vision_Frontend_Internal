import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarClock,
  ChevronDown,
  Gauge,
  Lightbulb,
  Map,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  UserCircle,
  Wrench,
  X,
} from 'lucide-react';
import { useUiStore } from '../store';
import useNotifications from '../hooks/useNotifications';
import NotificationDrawer from './NotificationDrawer';

const navItems = [
  { id: 'map', label: 'Live Map', icon: Map },
  { id: 'dashboard', label: 'Statistic', icon: BarChart3 },
  { id: 'lanterns', label: 'Assets', icon: Lightbulb },
  { id: 'groups', label: 'Maintenance', icon: Wrench },
  { id: 'schedules', label: 'Schedules', icon: CalendarClock },
  { id: 'alerts', label: 'Incidents', icon: AlertTriangle },
  { id: 'reports', label: 'Reports', icon: Gauge },
  { id: 'settings', label: 'Management', icon: Settings },
];

const pageTitles = Object.fromEntries(navItems.map((item) => [item.id, item.label]));

function Brand(props) {
  // Internal-only component; `compact` is always supplied by Header.
  // eslint-disable-next-line react/prop-types
  const { compact = false } = props;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className={`grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20 transition-all duration-300 ${compact ? 'h-8 w-8' : 'h-8 w-8 2xl:h-9 2xl:w-9'}`}>
        <Lightbulb className={compact ? 'h-4.5 w-4.5' : 'h-5 w-5'} fill="currentColor" />
      </div>
      <div className="min-w-0">
        <div className="break-words text-[13px] font-black leading-tight tracking-tight text-slate-950 [overflow-wrap:anywhere] xl:text-sm 2xl:text-base dark:text-white">
          <span className="text-amber-500">KL</span> Lantern Grid
        </div>
        <div className={`hidden text-[7px] font-black uppercase leading-[1.35] tracking-[0.22em] text-slate-500 transition-all duration-300 2xl:block ${compact ? 'max-h-0 overflow-hidden opacity-0' : 'max-h-7 overflow-visible opacity-100'}`}>
          DBKL Street Light Monitoring
        </div>
      </div>
    </div>
  );
}

export default function Header() {
  const { currentPage, setPage, addToast, theme, toggleTheme } = useUiStore();
  const [refreshing, setRefreshing] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [compact, setCompact] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const compactRef = useRef(false);
  const notificationSnapshot = useNotifications();

  const isDarkMode = theme === 'dark';
  const activeTitle = useMemo(() => pageTitles[currentPage] || 'Statistic', [currentPage]);

  useEffect(() => {
    const updateClock = () => setCurrentTime(new Date());
    const delay = 60000 - (Date.now() % 60000);
    let interval;
    const timeout = window.setTimeout(() => {
      updateClock();
      interval = window.setInterval(updateClock, 60000);
    }, delay);

    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let animationFrame = 0;

    const updateCompactState = (event) => {
      const target = event?.target;
      const scrollTop = target === document
        ? window.scrollY
        : Number(target?.scrollTop || 0);
      const nextCompact = scrollTop > 36;
      if (nextCompact === compactRef.current) return;
      compactRef.current = nextCompact;
      setCompact(nextCompact);
    };

    const scheduleCompactUpdate = (event) => {
      if (animationFrame) return;
      const target = event?.target;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        updateCompactState({ target });
      });
    };

    window.addEventListener('scroll', scheduleCompactUpdate, true);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('scroll', scheduleCompactUpdate, true);
    };
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
    setNotificationOpen(false);
  }, [currentPage]);

  const timestamp = currentTime.toLocaleString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  const navigate = (page) => {
    setPage(page);
    setMobileOpen(false);
  };

  const closeNotifications = useCallback(() => setNotificationOpen(false), []);

  const openNotificationCenter = useCallback(() => {
    setNotificationOpen(false);
    setPage('alerts');
  }, [setPage]);

  const handleRefresh = () => {
    setRefreshing(true);
    addToast('Refreshing view...', 'info');
    window.dispatchEvent(new CustomEvent('dashboard:refresh'));
    window.setTimeout(() => setRefreshing(false), 900);
  };

  return (
    <header className={`relative z-50 shrink-0 overflow-x-clip px-2 transition-all duration-300 sm:px-3 ${compact ? 'py-1.5' : 'py-2'}`}>
      <div className={`relative mx-auto flex w-full min-w-0 max-w-[1880px] items-center rounded-[18px] border border-slate-200/80 bg-white/90 px-2.5 shadow-[0_14px_38px_-24px_rgba(15,23,42,0.45)] backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#081322]/90 dark:shadow-[0_16px_45px_-28px_rgba(0,0,0,0.9)] ${compact ? 'min-h-[48px]' : 'min-h-[56px]'}`}>
        <button type="button" onClick={() => navigate('map')} className="min-w-0 shrink text-left lg:w-[132px] xl:w-[156px] 2xl:w-[188px]">
          <Brand compact={compact} />
        </button>

        <nav className="app-header-nav mx-1.5 hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex xl:mx-2 xl:gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                className={`group relative flex min-w-0 items-center justify-center gap-1.5 overflow-hidden rounded-xl px-2 py-2 text-[9px] font-black uppercase leading-none tracking-[0.03em] transition-all duration-300 min-[1280px]:gap-1.5 min-[1280px]:px-2.5 min-[1280px]:text-[9.5px] min-[1500px]:px-3 min-[1700px]:gap-2 min-[1700px]:px-3.5 min-[1700px]:text-[10px] min-[1700px]:tracking-[0.07em] ${
                  isActive
                    ? 'bg-slate-950 text-white shadow-lg shadow-slate-950/20 dark:bg-amber-400 dark:text-slate-950 dark:shadow-amber-500/15'
                    : 'text-slate-500 hover:-translate-y-0.5 hover:bg-white hover:text-slate-950 hover:shadow-sm dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 transition-transform duration-300 group-hover:scale-110 min-[1700px]:h-[17px] min-[1700px]:w-[17px] ${isActive ? 'text-amber-400 dark:text-slate-950' : ''}`} />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 2xl:gap-1.5">
          <div className="mr-1 hidden text-right min-[1780px]:block">
            <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">Malaysia time</div>
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{timestamp}</div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-500 shadow-sm transition-all hover:-translate-y-0.5 hover:text-slate-950 hover:shadow-md dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            title="Toggle theme"
          >
            {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            className="hidden h-9 w-9 place-items-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-500 shadow-sm transition-all hover:-translate-y-0.5 hover:text-slate-950 hover:shadow-md dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white sm:grid"
            title="Refresh data"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-amber-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setNotificationOpen(true)}
            className="relative hidden h-9 w-9 place-items-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-500 shadow-sm transition-all hover:-translate-y-0.5 hover:text-slate-950 hover:shadow-md dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white sm:grid"
            title="Notifications"
            aria-label="Open notifications"
            aria-expanded={notificationOpen}
          >
            <Bell className="h-4 w-4" />
            {notificationSnapshot.stats.unreadAlerts > 0 && (
              <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white ring-2 ring-white dark:ring-[#081322]">
                {notificationSnapshot.stats.unreadAlerts > 99 ? '99+' : notificationSnapshot.stats.unreadAlerts}
              </span>
            )}
          </button>

          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setProfileOpen((open) => !open)}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 py-1 pl-1 pr-2 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md dark:border-white/10 dark:bg-white/5"
              aria-expanded={profileOpen}
            >
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-slate-200 to-slate-100 dark:from-slate-700 dark:to-slate-800">
                <UserCircle className="h-5 w-5 text-slate-500 dark:text-slate-300" />
              </div>
              <div className="hidden text-left min-[1840px]:block">
                <div className="text-xs font-black text-slate-900 dark:text-white">Wan Ahmad</div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Administrator</div>
              </div>
              <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${profileOpen ? 'rotate-180' : ''}`} />
            </button>

            <div className={`absolute right-0 top-[calc(100%+10px)] w-56 origin-top-right rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl transition-all duration-200 dark:border-white/10 dark:bg-[#0b1728] ${profileOpen ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'}`}>
              <div className="border-b border-slate-100 px-3 py-2 dark:border-white/10">
                <div className="text-sm font-black text-slate-900 dark:text-white">Wan Ahmad</div>
                <div className="text-xs text-slate-500">DBKL Administrator</div>
              </div>
              <button type="button" onClick={() => navigate('settings')} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10">
                <Settings className="h-4 w-4" />
                Account settings
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="grid h-9 w-9 place-items-center rounded-xl bg-slate-950 text-white shadow-lg lg:hidden dark:bg-amber-400 dark:text-slate-950"
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <div className={`absolute left-0 right-0 top-[calc(100%+10px)] origin-top rounded-[22px] border border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#081322]/95 lg:hidden ${mobileOpen ? 'translate-y-0 scale-100 opacity-100' : 'pointer-events-none -translate-y-2 scale-95 opacity-0'}`}>
          <div className="mb-2 flex items-center justify-between px-2 py-1">
            <div>
              <div className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">Current view</div>
              <div className="text-sm font-black text-slate-900 dark:text-white">{activeTitle}</div>
            </div>
            <div className="text-xs font-bold text-slate-500">{timestamp}</div>
          </div>
          <nav className="app-header-nav grid grid-cols-2 gap-2 sm:grid-cols-4">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`flex items-center gap-2 rounded-xl px-3 py-3 text-left text-xs font-black transition ${
                    isActive
                      ? 'bg-slate-950 text-white dark:bg-amber-400 dark:text-slate-950'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 dark:border-white/10">
            <button type="button" onClick={handleRefresh} className="flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-3 py-3 text-xs font-black text-slate-700 dark:bg-white/5 dark:text-slate-200">
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button type="button" onClick={() => navigate('settings')} className="flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-3 py-3 text-xs font-black text-slate-950">
              <UserCircle className="h-4 w-4" />
              My account
            </button>
          </div>
        </div>
      </div>
      <NotificationDrawer
        open={notificationOpen}
        onClose={closeNotifications}
        onOpenCenter={openNotificationCenter}
      />
    </header>
  );
}
