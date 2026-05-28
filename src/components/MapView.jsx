import { useEffect, useState } from 'react';
import { useLanternStore, useMapStore, useUiStore } from '../store';
import { deviceApi } from '../services/api';
import { formatStatusBadge } from '../utils/formatters';

export default function MapView() {
  const { lanterns, fetchLanterns } = useLanternStore();
  const { heatmapType, setHeatmapType } = useMapStore();
  const { addToast } = useUiStore();
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState([]);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        await fetchLanterns();
        const locs = await deviceApi.getLocations();
        setLocations(locs || []);
      } catch (err) {
        addToast('Failed to load map data', 'error');
      }
      setLoading(false);
    };
    loadData();

    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, []);

  const stats = {
    total: lanterns.length,
    online: lanterns.filter((l) => l.status?.toLowerCase() === 'online').length,
    offline: lanterns.filter((l) => l.status?.toLowerCase() === 'offline').length,
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading map...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 space-y-6 h-full">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Map View</h1>
        <p className="text-gray-600 dark:text-gray-400">Interactive visualization of lantern locations</p>
      </div>

      {/* Controls */}
      <div className="flex gap-4 flex-wrap">
        <div className="flex gap-2 bg-white dark:bg-gray-800 rounded-lg p-2 shadow">
          <button
            onClick={() => setHeatmapType('status')}
            className={`px-4 py-2 rounded font-medium transition ${
              heatmapType === 'status'
                ? 'bg-blue-600 text-white'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            Status
          </button>
          <button
            onClick={() => setHeatmapType('brightness')}
            className={`px-4 py-2 rounded font-medium transition ${
              heatmapType === 'brightness'
                ? 'bg-blue-600 text-white'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            Brightness
          </button>
          <button
            onClick={() => setHeatmapType('power')}
            className={`px-4 py-2 rounded font-medium transition ${
              heatmapType === 'power'
                ? 'bg-blue-600 text-white'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            Power
          </button>
        </div>
      </div>

      {/* Map Container */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg overflow-hidden h-96">
        <div className="w-full h-full bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center">
          <div className="text-center">
            <div className="text-5xl mb-4">🗺️</div>
            <p className="text-gray-600 dark:text-gray-400 mb-2">Map integration coming soon</p>
            <p className="text-sm text-gray-500 dark:text-gray-500">Mapbox integration will display {locations.length} lantern locations</p>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 border-l-4 border-blue-500">
          <p className="text-gray-600 dark:text-gray-400 text-sm mb-2">Total Lanterns</p>
          <p className="text-4xl font-bold text-gray-900 dark:text-white">{stats.total}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 border-l-4 border-green-500">
          <p className="text-gray-600 dark:text-gray-400 text-sm mb-2">Online</p>
          <p className="text-4xl font-bold text-green-600">{stats.online}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 border-l-4 border-red-500">
          <p className="text-gray-600 dark:text-gray-400 text-sm mb-2">Offline</p>
          <p className="text-4xl font-bold text-red-600">{stats.offline}</p>
        </div>
      </div>

      {/* Info Box */}
      <div className="bg-blue-50 dark:bg-blue-900 rounded-xl p-6 border border-blue-200 dark:border-blue-700">
        <h3 className="font-bold text-blue-900 dark:text-blue-100 mb-2">Map Features</h3>
        <ul className="text-sm text-blue-800 dark:text-blue-200 space-y-1">
          <li>✓ Real-time lantern location tracking</li>
          <li>✓ Status-based color coding</li>
          <li>✓ Brightness and power consumption heatmaps</li>
          <li>✓ Click to view lantern details</li>
          <li>✓ Cluster support for dense areas</li>
        </ul>
      </div>
    </div>
  );
}
