import { useUiStore } from '../store';

export default function Sidebar() {
  const { currentPage, setPage, sidebarOpen } = useUiStore();

  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: '📊' },
    { id: 'map', label: 'Map View', icon: '🗺️' },
    { id: 'lanterns', label: 'Lanterns', icon: '💡' },
    { id: 'groups', label: 'Groups', icon: '👥' },
    { id: 'schedules', label: 'Schedules', icon: '⏱️' },
    { id: 'alerts', label: 'Alerts', icon: '🔔' },
    { id: 'reports', label: 'Reports', icon: '📈' },
    { id: 'settings', label: 'Settings', icon: '⚙️' },
  ];

  if (!sidebarOpen) {
    return (
      <div className="hidden md:block w-20 bg-gray-900 text-white">
        <div className="h-screen flex flex-col">
          <div className="flex-1 flex flex-col gap-2 p-3">
            {menuItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                className={`w-full py-3 rounded-lg text-xl transition flex justify-center ${
                  currentPage === item.id
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-400 hover:text-white hover:bg-gray-800'
                }`}
                title={item.label}
              >
                {item.icon}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <aside className="w-64 bg-gray-900 text-white shadow-xl">
      <div className="h-screen flex flex-col">
        {/* Header */}
        <div className="p-6 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center text-lg font-bold">
              S5
            </div>
            <div>
              <h2 className="font-bold text-lg">IoT Manager</h2>
              <p className="text-xs text-gray-400">v2.0</p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-6">
          <div className="px-4 space-y-2">
            {menuItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${
                  currentPage === item.id
                    ? 'bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-lg'
                    : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`}
              >
                <span className="text-xl">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </nav>

        {/* Footer */}
        <div className="p-6 border-t border-gray-800">
          <div className="bg-gray-800 rounded-lg p-4">
            <p className="text-xs text-gray-400 mb-2">Status</p>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></span>
              <span className="text-sm text-green-400">System Online</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
