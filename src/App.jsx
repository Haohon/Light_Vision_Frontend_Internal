import { useUiStore } from './store';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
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
  const { currentPage, toasts, removeToast } = useUiStore();
  const isMapPage = currentPage === 'map';

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <Dashboard />;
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
    <div className="app-shell flex h-screen bg-[#070d18] text-slate-100">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Header */}
        <Header />

        {/* Page Content */}
        <main className={`relative min-h-0 flex-1 overflow-y-auto ${isMapPage ? 'p-0' : 'p-3 sm:p-4'}`}>
          <div className={`relative h-full min-h-[640px] overflow-hidden bg-slate-950/55 ${
            isMapPage
              ? 'rounded-none border-0 shadow-none'
              : 'rounded-[28px] border border-white/10 shadow-[0_22px_70px_rgba(2,6,23,0.32)]'
          }`}>
            {renderPage()}
          </div>
        </main>
      </div>

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 space-y-2 z-50">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`px-6 py-3 rounded-lg shadow-lg text-white font-medium animate-slide-up ${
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
                className="hover:opacity-70 transition"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
