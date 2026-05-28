import { useEffect, useState } from 'react';
import { useLanternStore, useControlStore, useUiStore } from '../store';
import { deviceApi } from '../services/api';
import { formatStatusBadge, formatBrightness, formatPower, formatVoltage, formatCurrent, timeAgo, shortenEui64 } from '../utils/formatters';

// Lantern Row Component
function LanternRow({ lantern, onSelect, onCommand }) {
  const pending = useControlStore((state) => state.getPending(lantern.id));

  const handleTurnOn = () => onCommand(lantern.id, 'ON');
  const handleTurnOff = () => onCommand(lantern.id, 'OFF');
  const handleDim = (brightness) => onCommand(lantern.id, 'DIM', { brightness });

  const statusBadge = formatStatusBadge(lantern.status);
  const isOnline = lantern.status?.toLowerCase() === 'online';

  return (
    <tr className="border-b border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition">
      <td className="px-6 py-4">
        <button
          onClick={() => onSelect(lantern)}
          className="font-medium text-blue-600 dark:text-blue-400 hover:underline max-w-xs truncate"
        >
          {lantern.name || lantern.lantern_id || shortenEui64(lantern.eui64)}
        </button>
      </td>
      <td className="px-6 py-4">
        <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${statusBadge.color} text-white`}>
          {statusBadge.text}
        </span>
      </td>
      <td className="px-6 py-4 text-sm">{formatBrightness(lantern.brightness)}</td>
      <td className="px-6 py-4 text-sm">{formatPower(lantern.power_consumption)}</td>
      <td className="px-6 py-4 text-sm">{formatVoltage(lantern.voltage)}</td>
      <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{timeAgo(lantern.last_heartbeat)}</td>
      <td className="px-6 py-4">
        <div className="flex gap-2">
          <button
            onClick={handleTurnOn}
            disabled={!isOnline || pending}
            className="px-3 py-1 bg-green-500 hover:bg-green-600 disabled:bg-gray-400 text-white text-sm rounded transition"
            title="Turn On"
          >
            ON
          </button>
          <button
            onClick={handleTurnOff}
            disabled={!isOnline || pending}
            className="px-3 py-1 bg-red-500 hover:bg-red-600 disabled:bg-gray-400 text-white text-sm rounded transition"
            title="Turn Off"
          >
            OFF
          </button>
          <select
            onChange={(e) => handleDim(parseInt(e.target.value))}
            disabled={!isOnline || pending}
            className="px-2 py-1 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 text-white text-sm rounded transition"
            title="Set Brightness"
          >
            <option value="">Dim</option>
            <option value="25">25%</option>
            <option value="50">50%</option>
            <option value="75">75%</option>
            <option value="100">100%</option>
          </select>
        </div>
      </td>
    </tr>
  );
}

// Lantern Detail Modal
function LanternDetailModal({ lantern, onClose }) {
  if (!lantern) return null;

  const statusBadge = formatStatusBadge(lantern.status);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-xl max-w-2xl w-full max-h-96 overflow-y-auto">
        <div className="p-8">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                {lantern.name || lantern.lantern_id}
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">EUI64: {lantern.eui64}</p>
            </div>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-2xl leading-none"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-6 mb-8">
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Status</p>
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${statusBadge.color} text-white`}>
                {statusBadge.text}
              </span>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Brightness</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatBrightness(lantern.brightness)}</p>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Power</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatPower(lantern.power_consumption)}</p>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Voltage</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatVoltage(lantern.voltage)}</p>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Current</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCurrent(lantern.current)}</p>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 p-4 rounded-lg">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Last Update</p>
              <p className="text-sm text-gray-900 dark:text-white font-medium">{timeAgo(lantern.last_heartbeat)}</p>
            </div>
          </div>

          <div className="bg-blue-50 dark:bg-blue-900 p-4 rounded-lg">
            <p className="text-sm text-blue-900 dark:text-blue-200">
              <strong>Location:</strong> Latitude {lantern.location_lat?.toFixed(6) || '-'}, Longitude {lantern.location_lon?.toFixed(6) || '-'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LanternManagement() {
  const { lanterns, fetchLanterns, selectLantern, selectedLantern, clearSelection } = useLanternStore();
  const { addCommand } = useControlStore();
  const { addToast } = useUiStore();
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [detailModal, setDetailModal] = useState(null);

  useEffect(() => {
    const loadLanterns = async () => {
      setLoading(true);
      await fetchLanterns();
      setLoading(false);
    };
    loadLanterns();

    // Refresh every 30 seconds
    const interval = setInterval(loadLanterns, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleCommand = async (id, command, params = {}) => {
    addCommand(id, command);
    try {
      const result = await deviceApi.sendCommand(id, command, params);
      addToast(`Command ${command} sent successfully`, 'success');
    } catch (err) {
      addToast(`Failed to send command: ${err.message}`, 'error');
    }
  };

  // Filter lanterns
  let filtered = lanterns;
  if (filter === 'online') {
    filtered = lanterns.filter((l) => l.status?.toLowerCase() === 'online');
  } else if (filter === 'offline') {
    filtered = lanterns.filter((l) => l.status?.toLowerCase() === 'offline');
  }

  // Sort lanterns
  if (sortBy === 'name') {
    filtered = [...filtered].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  } else if (sortBy === 'status') {
    filtered = [...filtered].sort((a, b) => (a.status || '').localeCompare(b.status || ''));
  } else if (sortBy === 'brightness') {
    filtered = [...filtered].sort((a, b) => (b.brightness || 0) - (a.brightness || 0));
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading lanterns...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Lanterns Management</h1>
        <p className="text-gray-600 dark:text-gray-400">Control and monitor individual lanterns</p>
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex-1">
          <input
            type="text"
            placeholder="Search lanterns..."
            className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="all">All Status</option>
          <option value="online">Online Only</option>
          <option value="offline">Offline Only</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="name">Sort by Name</option>
          <option value="status">Sort by Status</option>
          <option value="brightness">Sort by Brightness</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Name</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Status</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Brightness</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Power</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Voltage</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Last Update</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-gray-900 dark:text-white">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    No lanterns found
                  </td>
                </tr>
              ) : (
                filtered.map((lantern) => (
                  <LanternRow
                    key={lantern.id}
                    lantern={lantern}
                    onSelect={setDetailModal}
                    onCommand={handleCommand}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail Modal */}
      {detailModal && (
        <LanternDetailModal
          lantern={detailModal}
          onClose={() => setDetailModal(null)}
        />
      )}

      {/* Stats Footer */}
      <div className="grid grid-cols-3 gap-4 bg-gray-50 dark:bg-gray-900 rounded-xl p-6">
        <div className="text-center">
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{lanterns.length}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Total Lanterns</p>
        </div>
        <div className="text-center">
          <p className="text-2xl font-bold text-green-600">{lanterns.filter((l) => l.status?.toLowerCase() === 'online').length}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Online</p>
        </div>
        <div className="text-center">
          <p className="text-2xl font-bold text-red-600">{lanterns.filter((l) => l.status?.toLowerCase() === 'offline').length}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Offline</p>
        </div>
      </div>
    </div>
  );
}
