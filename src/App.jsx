import { useUiStore } from './store';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import StatisticsPage from './components/StatisticsPage';
import MapView from './components/MapView';
import LanternManagement from './components/Lanterns';
import {
  GroupsPage,
  SchedulesPage,
  AlertsPage,
  ReportsPage,
  SettingsPage,
} from './components/PlaceholderPages';
import './App.css';

export default function App() {
  const { currentPage, toasts, removeToast, theme } = useUiStore();
  const isMapPage = currentPage === 'map';

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <StatisticsPage />;
      case 'map':
        return <MapView />;
      case 'lanterns':
        return <LanternManagement />;
      case 'groups':
        return <GroupsPage />;
      case 'schedules':
        return <SchedulesPage />;
      case 'alerts':
        return <AlertsPage />;
      case 'reports':
        return <ReportsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <Dashboard />;
    }
  };

  return (
    // The `dark` class here activates all `dark:` Tailwind utilities throughout the app
    <div className={`${theme === 'dark' ? 'dark' : ''} h-screen w-full`}>
      <div className="app-shell flex h-screen flex-col bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070d18] dark:text-slate-100">
        <Header />

        <main className={`relative min-h-0 flex-1 overflow-hidden ${isMapPage ? 'p-0' : 'p-3 sm:p-4'}`}>
          <div className={`relative h-full min-h-[640px] overflow-hidden transition-colors duration-300 ${
            isMapPage
              ? 'border-0 bg-transparent shadow-none'
              : 'border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0B1120]'
          }`}>
            {renderPage()}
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