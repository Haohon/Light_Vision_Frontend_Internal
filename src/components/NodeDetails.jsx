/* eslint-disable react/prop-types */
import { X } from 'lucide-react';

export default function NodeDetails({ node, onClose }) {
  if (!node) return null;

  const formatNumber = (value, digits = 2) => {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(digits) : '-';
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    try {
      const date = new Date(dateStr);
      return date.toLocaleString();
    } catch {
      return dateStr;
    }
  };

  const statusColor = {
    online: 'bg-green-500/20 border-green-500/50 text-green-300',
    commissioned: 'bg-green-500/20 border-green-500/50 text-green-300',
    active: 'bg-green-500/20 border-green-500/50 text-green-300',
    offline: 'bg-gray-500/20 border-gray-500/50 text-gray-300',
    warning: 'bg-yellow-500/20 border-yellow-500/50 text-yellow-300',
    unknown: 'bg-gray-500/20 border-gray-500/50 text-gray-300',
  };

  const status = String(node.status || 'unknown').toLowerCase();
  const isActive = ['online', 'commissioned', 'active'].includes(status);

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-white/10 rounded-lg shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-slate-950 border-b border-white/10 p-4 flex justify-between items-start">
          <div>
            <h2 className="text-xl font-bold text-white">{node.node_id || node.eui64 || node.id}</h2>
            <p className="text-sm text-slate-400 mt-1">Node-FTD</p>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-white/10 rounded transition"
          >
            <X size={20} className="text-white" />
          </button>
        </div>

        {/* Status Badge */}
      <div className="px-4 pt-4">
          <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border ${statusColor[status] || statusColor.unknown}`}>
            <div className="w-2 h-2 rounded-full bg-current"></div>
            <span className="text-sm font-medium capitalize">{node.status || 'unknown'}</span>
          </div>
        </div>

        {/* Main Info Grid */}
        <div className="p-4 space-y-4">
          {/* Node Info */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">Node ID</p>
              <p className="text-sm font-mono text-white mt-1">{node.node_id || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">Parliament</p>
              <p className="text-sm font-mono text-white mt-1">{node.parliament || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">Group</p>
              <p className="text-sm font-mono text-white mt-1">{node.group_id || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">OTBR</p>
              <p className="text-sm font-mono text-white mt-1">{node.otbr_id || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">EUI64</p>
              <p className="text-sm font-mono text-white mt-1">{node.eui64 || '-'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wide">Lantern ID</p>
              <p className="text-sm font-mono text-white mt-1">{node.lantern_id || '-'}</p>
            </div>
          </div>

          {/* Location */}
          <div className="bg-slate-800/50 border border-white/5 rounded p-3">
            <p className="text-xs text-slate-400 uppercase tracking-wide mb-2">Location</p>
            <div className="grid grid-cols-2 gap-3 text-sm">
            </div>
          </div>

          {/* Real Time Data */}
          <div className="bg-slate-800/50 border border-white/5 rounded p-3">
            <p className="text-xs text-slate-400 uppercase tracking-wide mb-3">Real Time Data</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">VOLTAGE (V)</p>
                <p className="text-lg font-bold text-cyan-400 mt-1">{formatNumber(node.vrms ?? node.voltage, 2)}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">CURRENT (A)</p>
                <p className="text-lg font-bold text-cyan-400 mt-1">{formatNumber(node.irms ?? node.current, 3)}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">POWER (W)</p>
                <p className="text-lg font-bold text-cyan-400 mt-1">{formatNumber(node.powerW ?? node.power_consumption ?? node.active_power, 1)}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">POWER FACTOR</p>
                <p className="text-lg font-bold text-cyan-400 mt-1">{formatNumber(node.pf ?? node.power_factor, 2)}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">BRIGHTNESS</p>
                <p className="text-lg font-bold text-cyan-400 mt-1">{node.brightness == null ? '-' : `${node.brightness}%`}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded p-2">
                <p className="text-xs text-slate-400">Measured Lamp</p>
                <p className={`text-lg font-bold mt-1 ${isActive ? 'text-green-400' : 'text-red-400'}`}>{isActive ? 'ON' : 'OFFLINE'}</p>
              </div>
            </div>
          </div>

          {/* Last Seen */}
          <div className="bg-slate-800/50 border border-white/5 rounded p-3">
            <p className="text-xs text-slate-400 uppercase tracking-wide mb-2">Last Update</p>
            <p className="text-sm text-white">{formatDate(node.last_seen || node.updatedAt || node.registered_at || node.createdAt)}</p>
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <button className="flex-1 bg-cyan-600 hover:bg-cyan-700 text-white py-2 rounded transition font-medium text-sm">
              Control
            </button>
            <button className="flex-1 bg-slate-700 hover:bg-slate-600 text-white py-2 rounded transition font-medium text-sm">
              History
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
