import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarClock,
  ChevronDown,
  Gauge,
  Lightbulb,
  LogOut,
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
import { preloadPageModule } from '../utils/pageModules';
import { queryClient } from '../query/queryClient';
import { loadNotifications } from '../services/notifications';
import {
  hasPermission,
  PAGE_PERMISSIONS,
  roleDefinition,
} from '../features/account/accountPermissions';
import { signOut } from '../api/account';
import { clearCachedLiveMapOverviews } from '../features/map/firstPaintCache';
import BrandLogo from './common/BrandLogo';

const navItems = [
  { id: 'map', label: 'Live Map', icon: Map },
  { id: 'dashboard', label: 'Statistic', icon: BarChart3 },
  { id: 'lanterns', label: 'Assets', icon: Lightbulb },
  { id: 'groups', label: 'Maintenance', icon: Wrench },
  { id: 'schedules', label: 'Schedules', icon: CalendarClock },
  { id: 'alerts', label: 'Incidents', icon: AlertTriangle },
  { id: 'reports', label: 'Reports', icon: Gauge },
];

const pageTitles = Object.fromEntries(navItems.map((item) => [item.id, item.label]));
pageTitles.account = 'Settings';

function Brand() {
  return (
    <div className="flex min-w-0 shrink-0 items-center">
      {/* Pixel sizes on purpose: this app's root font size is 14px, so rem
          classes come out at 87.5%. The large sizes start at 1400px, where
          the nav has room for them; below that the nav is already tight. */}
      <BrandLogo className="h-[40px] lg:h-[34px] min-[1400px]:h-[48px] min-[1700px]:h-[56px]" />
    </div>
  );
}

export default function Header() {
  // See App.jsx: select fields individually so unrelated store writes do not
  // re-render the header on every toast.
  const currentPage = useUiStore((state) => state.currentPage);
  const setPage = useUiStore((state) => state.setPage);
  const addToast = useUiStore((state) => state.addToast);
  const theme = useUiStore((state) => state.theme);
  const themePreference = useUiStore((state) => state.themePreference);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const accountUser = useUiStore((state) => state.accountUser);
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const notificationSnapshot = useNotifications();

  const isDarkMode = theme === 'dark';
  const activeTitle = useMemo(() => pageTitles[currentPage] || 'Statistic', [currentPage]);
  const visibleNavItems = useMemo(
    () => navItems.filter((item) => hasPermission(accountUser, PAGE_PERMISSIONS[item.id])),
    [accountUser],
  );
  const accountRole = roleDefinition(accountUser?.role);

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

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    addToast('Refreshing view...', 'info');
    try {
      const refreshTasks = [queryClient.refetchQueries({ type: 'active' })];
      if (currentPage === 'alerts' || notificationOpen) {
        refreshTasks.push(loadNotifications({ force: true }));
      }
      await Promise.all(refreshTasks);
      addToast('View updated.', 'success');
    } catch (error) {
      addToast(error?.message || 'Refresh failed.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      // Clear local identity even if the expired server session is already gone.
    } finally {
      queryClient.clear();
      // The tab's saved first-paint map data belongs to this account too.
      clearCachedLiveMapOverviews();
      setAccountSession(null);
      setProfileOpen(false);
      setMobileOpen(false);
      setSigningOut(false);
    }
  };

  return (
    <header className="relative z-50 shrink-0 overflow-x-clip px-2 py-2 sm:px-4 sm:py-3">
      <div className="relative mx-auto flex w-full min-w-0 max-w-[2480px] min-h-[72px] items-center rounded-xl border border-slate-200/80 bg-white/80 px-4 shadow-sm backdrop-blur-2xl transition-all duration-200 2xl:min-h-[80px] dark:border-white/[0.08] dark:bg-[#070e1b]/85 sm:px-5">
        <button
          type="button"
          onClick={() => navigate('map')}
          className="min-w-0 shrink-0 text-left lg:w-[160px] min-[1400px]:w-[224px] min-[1700px]:w-[262px]"
        >
          <Brand />
        </button>

        <nav className="app-header-nav mx-2 hidden min-w-0 flex-1 items-center justify-center lg:flex xl:mx-4">
          {/* Flat nav: no surrounding card, no filled pill on the active item.
              The current page is carried by colour alone, so the bar reads as
              part of the header rather than a control sitting on top of it. */}
          <div className="flex items-center gap-1 xl:gap-2">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  onFocus={() => preloadPageModule(item.id)}
                  onPointerEnter={() => preloadPageModule(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={item.label}
                  className={`group relative flex min-w-0 items-center justify-center gap-2 px-3 py-1.5 text-sm font-bold tracking-normal transition-colors duration-200 xl:gap-2.5 xl:px-4 xl:text-base min-[1500px]:px-5 ${
                    isActive
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-110 xl:h-6 xl:w-6 ${
                      isActive
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white'
                    }`}
                  />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div className="mr-2 hidden text-right min-[1780px]:block">
            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-400">
              Malaysia time
            </div>
            <div className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
              {timestamp}
            </div>
          </div>

          <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-100/80 border border-slate-200/60 backdrop-blur-md dark:bg-white/[0.04] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={toggleTheme}
              className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-all hover:bg-white hover:text-slate-950 hover:shadow-sm dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              title={
                themePreference === 'auto'
                  ? `Theme: Auto (${theme} mode)`
                  : `Theme: ${theme === 'dark' ? 'Dark' : 'Light'} mode`
              }
            >
              {isDarkMode ? (
                <Sun className="h-5 w-5 text-amber-400" />
              ) : (
                <Moon className="h-5 w-5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="hidden h-10 w-10 place-items-center rounded-lg text-slate-500 transition-all hover:bg-white hover:text-slate-950 hover:shadow-sm dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white sm:grid"
              title="Refresh data"
            >
              <RefreshCw className={`h-5 w-5 ${refreshing ? 'animate-spin text-amber-500' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setNotificationOpen(true)}
              className="relative hidden h-10 w-10 place-items-center rounded-lg text-slate-500 transition-all hover:bg-white hover:text-slate-950 hover:shadow-sm dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white sm:grid"
              title="Notifications"
              aria-label="Open notifications"
              aria-expanded={notificationOpen}
            >
              <Bell className="h-5 w-5" />
              {notificationSnapshot.stats.unreadAlerts > 0 && (
                <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-gradient-to-r from-rose-500 to-rose-600 px-1 text-[10px] font-black text-white ring-2 ring-white dark:ring-[#070e1b] shadow-sm shadow-rose-500/30 animate-pulse">
                  {notificationSnapshot.stats.unreadAlerts > 99
                    ? '99+'
                    : notificationSnapshot.stats.unreadAlerts}
                </span>
              )}
            </button>

            <div className="relative hidden md:block">
              <button
                type="button"
                onClick={() => setProfileOpen((open) => !open)}
                onFocus={() => preloadPageModule('account')}
                onPointerEnter={() => preloadPageModule('account')}
                className="flex h-10 items-center gap-2 rounded-lg bg-white/90 dark:bg-white/10 px-3 py-1 text-sm font-bold text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 hover:bg-white dark:hover:bg-white/15 transition-all shadow-sm"
                aria-expanded={profileOpen}
              >
                <div className="grid h-8 w-8 place-items-center rounded-md bg-gradient-to-br from-amber-400/20 to-orange-500/20 text-amber-600 dark:text-amber-300">
                  <UserCircle className="h-5 w-5" />
                </div>
                <div className="hidden text-left min-[1840px]:block">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {accountUser?.display_name || 'Account'}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    {accountRole.label}
                  </div>
                </div>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${profileOpen ? 'rotate-180' : ''}`}
                />
              </button>

              <div
                className={`absolute right-0 top-[calc(100%+8px)] w-56 origin-top-right rounded-xl border border-slate-200 bg-white p-2 shadow-xl transition-all duration-200 dark:border-white/10 dark:bg-[#0b1728] ${profileOpen ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'}`}
              >
                <div className="border-b border-slate-100 px-3 py-1.5 dark:border-white/10">
                  <div className="text-base font-black text-slate-900 dark:text-white">
                    {accountUser?.display_name || 'Account'}
                  </div>
                  <div className="text-sm text-slate-500">
                    {accountUser?.title || accountRole.label}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('account')}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-bold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <Settings className="h-4 w-4" />
                  Settings
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/10"
                >
                  <LogOut className="h-4 w-4" />
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="grid h-10 w-10 place-items-center rounded-lg bg-slate-950 text-white shadow-md lg:hidden dark:bg-amber-400 dark:text-slate-950"
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        <div
          className={`absolute left-0 right-0 top-[calc(100%+8px)] origin-top rounded-xl border border-slate-200 bg-white/95 p-3 shadow-xl backdrop-blur-xl transition-all duration-200 dark:border-white/10 dark:bg-[#081322]/95 lg:hidden ${mobileOpen ? 'translate-y-0 scale-100 opacity-100' : 'pointer-events-none -translate-y-2 scale-95 opacity-0'}`}
        >
          <div className="mb-2 flex items-center justify-between px-2 py-1">
            <div>
              <div className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">
                Current view
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">{activeTitle}</div>
            </div>
            <div className="text-xs font-bold text-slate-500">{timestamp}</div>
          </div>
          <nav className="app-header-nav grid grid-cols-2 gap-2 sm:grid-cols-4">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  onFocus={() => preloadPageModule(item.id)}
                  onPointerEnter={() => preloadPageModule(item.id)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-black transition ${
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
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200 pt-2.5 dark:border-white/10">
            <button
              type="button"
              onClick={handleRefresh}
              className="flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-black text-slate-700 dark:bg-white/5 dark:text-slate-200"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigate('account')}
              className="flex items-center justify-center gap-2 rounded-lg bg-amber-400 px-3 py-2 text-xs font-black text-slate-950"
            >
              <UserCircle className="h-4 w-4" />
              My account
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="flex items-center justify-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-black text-rose-600 disabled:opacity-50 dark:bg-rose-500/10 dark:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
              Sign out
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
