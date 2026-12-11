import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useUiStore } from './store';
import Header from './components/Header';
import { getPageFromPath, updateDocumentTitle, writePageUrl } from './utils/pageRoutes';
import { preloadPageModule, schedulePageModulePreloads } from './utils/pageModules';
import useAccountSession from './features/account/hooks/useAccountSession';
import { hasPermission, PAGE_PERMISSIONS } from './features/account/accountPermissions';
import {
  setInferredStatusVisible,
  setMapDiagnosticsVisible,
  setPanelHintsVisible,
} from './utils/mapAudience';
import { queryClient } from './query/queryClient';
import { queryKeys } from './query/queryKeys';
import { clearCachedLiveMapOverviews } from './features/map/firstPaintCache';
import LoginPage from './components/LoginPage';
import './App.css';

// Start the current route chunk immediately. Previously it did not begin
// downloading until after account-session validation completed.
preloadPageModule(getPageFromPath()).catch(() => {});

const MapView = lazy(() => preloadPageModule('map'));
const StatisticsPage = lazy(() => preloadPageModule('dashboard'));
const StatisticMapPage = lazy(() => preloadPageModule('statmap'));
const LanternManagement = lazy(() => preloadPageModule('lanterns'));
const PlaceholderPages = lazy(() => preloadPageModule('schedules'));
const ReportsPage = lazy(() => preloadPageModule('reports'));
const IncidentModule = lazy(() => preloadPageModule('alerts'));
const MaintenancePage = lazy(() => preloadPageModule('groups'));
const AccountSettingsPage = lazy(() => preloadPageModule('account'));
// Loaded on the first F press, so the window costs the main bundle nothing.
const HeartbeatSimulator = lazy(() => import('./features/simulation/HeartbeatSimulator'));

// F opens the heartbeat simulator -- but never while someone is typing, and
// never with a modifier (Ctrl+F is the browser's find).
function isSimulatorShortcut(event) {
  if (event.key !== 'f' && event.key !== 'F') return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
  const target = event.target;
  if (target?.isContentEditable) return false;
  const tag = String(target?.tagName || '').toLowerCase();
  return !['input', 'textarea', 'select'].includes(tag);
}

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
  // The Analytic module is a full-screen map too (user, 17 Nov 2026).
  const isMapPage = currentPage === 'map' || currentPage === 'statmap';
  // Only the Live Map keeps dark chrome in the light theme. The Analytic page
  // follows the theme like Statistic does (user, 4 Dec 2026: "the light mode
  // is not able to function").
  const keepsDarkChrome = currentPage === 'map';
  const sessionQuery = useAccountSession();
  const canSimulate = hasPermission(accountUser, 'simulation.run');
  // Before anything below renders: the map and its panels read this while
  // deriving every lantern's state. The DBKL role sees no controller/sensor
  // diagnostics and no warnings. Keyed on the role, not on a missing
  // permission: the browser starts from a cached session, and one saved
  // before map.diagnostics existed lacks it for every role. (Extra per-user
  // permissions only ever add, so only a DBKL account can lack it; an admin
  // granting it to one shows it the diagnostics again.) Idempotent.
  const diagnosticsVisible =
    accountUser?.role !== 'dbkl' || hasPermission(accountUser, 'map.diagnostics');
  setMapDiagnosticsVisible(diagnosticsVisible);
  // DBKL sees no "not yet confirmed" ring or counts (user, 26 Oct).
  setInferredStatusVisible(accountUser?.role !== 'dbkl');
  // Nor the explanation lines under the status panel's rows (user, 3 Nov).
  setPanelHintsVisible(accountUser?.role !== 'dbkl');

  // The audience changed without a sign-out here -- another tab signed in as
  // a different account, and this tab's session check just found out. Data
  // fetched for the previous audience must not stay on screen until the next
  // poll: drop it, and the saved first-paint copies, so the map refetches now.
  const previousDiagnosticsVisible = useRef(diagnosticsVisible);
  useEffect(() => {
    if (previousDiagnosticsVisible.current === diagnosticsVisible) return;
    previousDiagnosticsVisible.current = diagnosticsVisible;
    clearCachedLiveMapOverviews();
    queryClient.resetQueries({ queryKey: queryKeys.analytics.all });
  }, [diagnosticsVisible]);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simulatorLoaded, setSimulatorLoaded] = useState(false);

  useEffect(() => {
    if (!canSimulate) {
      setSimulatorOpen(false);
      return undefined;
    }
    const onKeyDown = (event) => {
      if (!isSimulatorShortcut(event)) return;
      event.preventDefault();
      setSimulatorLoaded(true);
      setSimulatorOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSimulate]);

  useEffect(() => {
    if (themePreference !== 'auto') return undefined;
    syncAutoTheme();
    const interval = setInterval(() => {
      syncAutoTheme();
    }, 60_000);
    return () => clearInterval(interval);
  }, [themePreference, syncAutoTheme]);

  useEffect(() => {
    const keepMapChromeDark = keepsDarkChrome && (!accountReady || Boolean(accountUser));
    document.documentElement.dataset.bootTheme =
      keepMapChromeDark || theme === 'dark' ? 'dark' : 'light';
  }, [accountReady, accountUser, keepsDarkChrome, theme]);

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
      case 'statmap':
        return <StatisticMapPage />;
      case 'map':
        return <MapView />;
      case 'lanterns':
        return <LanternManagement />;
      case 'groups':
        return <MaintenancePage />;
      case 'schedules':
        return <PlaceholderPages page="schedules" />;
      case 'alerts':
        return <IncidentModule />;
      case 'reports':
        return <ReportsPage />;
      case 'account':
        return <AccountSettingsPage />;
      default:
        return <MapView />;
    }
  };

  const canAccessCurrentPage = hasPermission(accountUser, PAGE_PERMISSIONS[currentPage]);
  const appThemeClass = keepsDarkChrome || theme === 'dark' ? 'dark theme-dark' : 'theme-light';
  // Pages whose side panel docks against the menu bar and the window edges
  // (Live Map, Statistic) fill the space under the menu bar with no frame.
  const isDockedPage = isMapPage || currentPage === 'dashboard';

  return (
    // Live Map always keeps dark application chrome. Its basemap reads the
    // selected theme separately, so light mode affects only the map itself.
    <div className={`${appThemeClass} h-screen w-full`}>
      <div className="app-shell flex h-screen flex-col bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070d18] dark:text-slate-100">
        <Header />

        <main
          className={`relative min-h-0 flex-1 overflow-hidden ${isDockedPage ? 'p-0' : 'p-3 sm:p-4'}`}
        >
          <div
            className={`relative h-full min-h-[640px] overflow-hidden transition-colors duration-300 ${
              isDockedPage
                ? 'border-0 bg-transparent shadow-none'
                : 'border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0B1120]'
            }`}
          >
            <Suspense fallback={<PageLoadingState />}>
              {canAccessCurrentPage ? (
                renderPage()
              ) : (
                <div className="grid h-full place-items-center bg-slate-50 p-6 text-center dark:bg-[#080f1b]">
                  <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-7 shadow-sm dark:border-rose-500/20 dark:bg-white/5">
                    <div className="text-lg font-black text-slate-950 dark:text-white">
                      Access restricted
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      Your assigned role does not permit access to this module.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPage('map')}
                      className="mt-5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-black text-white dark:bg-amber-400 dark:text-slate-950"
                    >
                      Return to Live Map
                    </button>
                  </div>
                </div>
              )}
            </Suspense>
          </div>
        </main>

        {canSimulate && simulatorLoaded ? (
          <Suspense fallback={null}>
            <HeartbeatSimulator open={simulatorOpen} onClose={() => setSimulatorOpen(false)} />
          </Suspense>
        ) : null}

        {/* Toast messages */}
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
