import { lazy, Suspense, useEffect } from 'react';
import { useUiStore } from './store';
import Header from './components/Header';
import { getPageFromPath, updateDocumentTitle, writePageUrl } from './utils/pageRoutes';
import { preloadPageModule, schedulePageModulePreloads } from './utils/pageModules';
import useAccountSession from './features/account/hooks/useAccountSession';
import { hasPermission, PAGE_PERMISSIONS } from './features/account/accountPermissions';
import LoginPage from './components/LoginPage';
import './App.css';

// Start the current route chunk immediately. Previously it did not begin
// downloading until after account-session validation completed.
preloadPageModule(getPageFromPath()).catch(() => {});

const MapView = lazy(() => preloadPageModule('map'));
const StatisticsPage = lazy(() => preloadPageModule('dashboard'));
const LanternManagement = lazy(() => preloadPageModule('lanterns'));
const PlaceholderPages = lazy(() => preloadPageModule('schedules'));
const ReportsPage = lazy(() => preloadPageModule('reports'));
const NotificationsCenter = lazy(() => preloadPageModule('alerts'));
const MaintenancePage = lazy(() => preloadPageModule('groups'));
const AccountSettingsPage = lazy(() => preloadPageModule('account'));

function PageLoadingState() {
  return (
    <div className="grid h-full min-h-[320px] place-items-center bg-slate-50 dark:bg-[#0B1120]">
      <div className="flex items-center gap-3 text-sm font-bold text-slate-500 dark:text-slate-400">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-amber-500 dark:border-slate-700 dark:border-t-amber-400" />
        Loading view…
      </div>
    </div>
  );
}

function SessionLoadingState() {
  const theme = useUiStore((state) => state.theme);
  const dark = getPageFromPath() === 'map' || theme === 'dark';

  return (
    <div
      className={`${dark ? 'dark theme-dark' : 'theme-light'} grid min-h-screen place-items-center`}
      style={{
        background: dark
          ? 'radial-gradient(circle at 50% 42%, rgba(8, 145, 178, 0.12), transparent 34%), #050a12'
          : 'radial-gradient(circle at 50% 42%, rgba(8, 145, 178, 0.08), transparent 34%), #f1f5f9',
        color: dark ? '#94a3b8' : '#64748b',
      }}
      role="status"
      aria-label="Restoring account session"
    >
      <div className="flex items-center gap-2.5 text-[13px] font-semibold">
        <span
          className="h-[17px] w-[17px] animate-spin rounded-full border-2 border-slate-400/30 border-t-cyan-400"
          aria-hidden="true"
        />
        <span>Loading live map…</span>
      </div>
    </div>
  );
}

export default function App() {
  // Atomic selectors: a bare useUiStore() compares the whole store by
  // reference, so any write (an addToast from a drawer, for example) re-rendered
  // App and the entire lazy page tree beneath it. Action identities are stable,
  // so selecting them never triggers a render.
  const currentPage = useUiStore((state) => state.currentPage);
  const setPage = useUiStore((state) => state.setPage);
  const toasts = useUiStore((state) => state.toasts);
  const removeToast = useUiStore((state) => state.removeToast);
  const theme = useUiStore((state) => state.theme);
  const themePreference = useUiStore((state) => state.themePreference);
  const syncAutoTheme = useUiStore((state) => state.syncAutoTheme);
  const accountUser = useUiStore((state) => state.accountUser);
  const accountReady = useUiStore((state) => state.accountReady);
  const isMapPage = currentPage === 'map';
  const sessionQuery = useAccountSession();

  useEffect(() => {
    if (themePreference !== 'auto') return undefined;
    syncAutoTheme();
    const interval = setInterval(() => {
      syncAutoTheme();
    }, 60_000);
    return () => clearInterval(interval);
  }, [themePreference, syncAutoTheme]);

  useEffect(() => {
    const keepMapChromeDark = isMapPage && (!accountReady || Boolean(accountUser));
    document.documentElement.dataset.bootTheme = keepMapChromeDark || theme === 'dark'
      ? 'dark'
      : 'light';
  }, [accountReady, accountUser, isMapPage, theme]);

  useEffect(() => {
    updateDocumentTitle(currentPage);
    writePageUrl(currentPage, { replace: true });
  }, [currentPage]);

  useEffect(() => {
    const syncPageFromUrl = () => {
      setPage(getPageFromPath(), { replace: true });
    };

    window.addEventListener('popstate', syncPageFromUrl);
    return () => window.removeEventListener('popstate', syncPageFromUrl);
  }, [setPage]);

  useEffect(() => schedulePageModulePreloads(currentPage), [currentPage]);

  useEffect(() => {
    if (!accountReady || accountUser) return;
    const loginPath = `${import.meta.env.BASE_URL}login`.replace(/\/{2,}/g, '/');
    if (window.location.pathname !== loginPath) {
      window.history.replaceState({ auth: 'login' }, '', loginPath);
    }
    document.title = 'Sign In | KL Lantern Grid';
  }, [accountReady, accountUser]);

  if (!accountReady && sessionQuery.isLoading) {
    return <SessionLoadingState />;
  }

  if (!accountUser) return <LoginPage />;

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <StatisticsPage />;
      case 'map':
        return <MapView />;
      case 'lanterns':
        return <LanternManagement />;
      case 'groups':
        return <MaintenancePage />;
      case 'schedules':
        return <PlaceholderPages page="schedules" />;
      case 'alerts':
        return <NotificationsCenter />;
      case 'reports':
        return <ReportsPage />;
      case 'account':
        return <AccountSettingsPage />;
      default:
        return <MapView />;
    }
  };

  const canAccessCurrentPage = hasPermission(accountUser, PAGE_PERMISSIONS[currentPage]);
  const appThemeClass = isMapPage || theme === 'dark'
    ? 'dark theme-dark'
    : 'theme-light';

  return (
    // Live Map always keeps dark application chrome. Its basemap reads the
    // selected theme separately, so light mode affects only the map itself.
    <div className={`${appThemeClass} h-screen w-full`}>
      <div className="app-shell flex h-screen flex-col bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070d18] dark:text-slate-100">
        <Header />

        <main className={`relative min-h-0 flex-1 overflow-hidden ${isMapPage ? 'p-0' : 'p-3 sm:p-4'}`}>
          <div className={`relative h-full min-h-[640px] overflow-hidden transition-colors duration-300 ${
            isMapPage
              ? 'border-0 bg-transparent shadow-none'
              : 'border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0B1120]'
          }`}>
            <Suspense fallback={<PageLoadingState />}>
              {canAccessCurrentPage ? renderPage() : (
                <div className="grid h-full place-items-center bg-slate-50 p-6 text-center dark:bg-[#080f1b]">
                  <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-7 shadow-sm dark:border-rose-500/20 dark:bg-white/5">
                    <div className="text-lg font-black text-slate-950 dark:text-white">Access restricted</div>
                    <p className="mt-2 text-sm leading-6 text-slate-500">Your assigned role does not permit access to this module.</p>
                    <button type="button" onClick={() => setPage('map')} className="mt-5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-black text-white dark:bg-amber-400 dark:text-slate-950">
                      Return to Live Map
                    </button>
                  </div>
                </div>
              )}
            </Suspense>
          </div>
        </main>

        {/* Toast Notifications */}
        <div className="fixed bottom-4 right-4 z-50 space-y-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`animate-slide-up rounded-lg px-6 py-3 font-medium text-white shadow-lg ${
                toast.type === 'success'
                  ? 'bg-green-500'
                  : toast.type === 'error'
                  ? 'bg-red-500'
                  : 'bg-blue-500'
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <span>{toast.message}</span>
                <button
                  onClick={() => removeToast(toast.id)}
                  className="transition hover:opacity-70"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
