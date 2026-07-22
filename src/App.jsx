import { lazy, Suspense, useEffect } from 'react';
import { useUiStore } from './store';
import Header from './components/Header';
import { getPageFromPath, updateDocumentTitle, writePageUrl } from './utils/pageRoutes';
import './App.css';

const MapView = lazy(() => import('./components/MapView'));
const StatisticsPage = lazy(() => import('./components/StatisticsPage'));
const LanternManagement = lazy(() => import('./components/Lanterns'));
const PlaceholderPages = lazy(() => import('./components/PlaceholderPages'));
const ReportsPage = lazy(() => import('./components/ReportsPage'));
const SimulationManager = lazy(() => import('./components/SimulationManager'));
const NotificationsCenter = lazy(() => import('./components/NotificationsCenter'));
const MaintenancePage = lazy(() => import('./components/MaintenancePage'));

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

export default function App() {
  const { currentPage, setPage, toasts, removeToast, theme } = useUiStore();
  const isMapPage = currentPage === 'map';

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
      case 'settings':
        return <SimulationManager />;
      default:
        return <MapView />;
    }
  };

  return (
    // The `dark` class here activates all `dark:` Tailwind utilities throughout the app
    <div className={`${theme === 'dark' ? 'dark theme-dark' : 'theme-light'} h-screen w-full`}>
      <div className="app-shell flex h-screen flex-col bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070d18] dark:text-slate-100">
        <Header />

        <main className={`relative min-h-0 flex-1 overflow-hidden ${isMapPage ? 'p-0' : 'p-3 sm:p-4'}`}>
          <div className={`relative h-full min-h-[640px] overflow-hidden transition-colors duration-300 ${
            isMapPage
              ? 'border-0 bg-transparent shadow-none'
              : 'border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0B1120]'
          }`}>
            <Suspense fallback={<PageLoadingState />}>
              {renderPage()}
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
