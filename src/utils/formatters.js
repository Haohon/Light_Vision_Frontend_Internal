/**
 * Utility functions for formatting data
 */

export const formatDate = (date) => {
  if (!date) return '-';
  const timeMs = new Date(date).getTime();
  if (Number.isNaN(timeMs)) return '-';
  const now = Date.now();
  const d = new Date(Math.min(timeMs, now));
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatTime = (date) => {
  if (!date) return '-';
  const timeMs = new Date(date).getTime();
  if (Number.isNaN(timeMs)) return '-';
  const now = Date.now();
  const d = new Date(Math.min(timeMs, now));
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

export const formatPower = (watts) => {
  if (!watts && watts !== 0) return '-';
  if (watts >= 1000) return `${(watts / 1000).toFixed(2)} kW`;
  return `${watts.toFixed(0)} W`;
};

export const formatVoltage = (volts) => {
  if (!volts && volts !== 0) return '-';
  return `${volts.toFixed(1)} V`;
};

export const formatCurrent = (amps) => {
  if (!amps && amps !== 0) return '-';
  return `${amps.toFixed(2)} A`;
};

export const formatBrightness = (value) => {
  if (!value && value !== 0) return '-';
  return `${Math.round(value)}%`;
};

export const formatCoordinate = (coord) => {
  if (!coord) return '-';
  return coord.toFixed(6);
};

export const formatStatusBadge = (status) => {
  const status_lower = status?.toLowerCase() || 'unknown';
  
  switch (status_lower) {
    case 'online':
      return { text: 'Online', color: 'bg-green-500', textColor: 'text-green-600' };
    case 'offline':
      return { text: 'Offline', color: 'bg-red-500', textColor: 'text-red-600' };
    case 'error':
      return { text: 'Error', color: 'bg-red-600', textColor: 'text-red-700' };
    case 'warning':
      return { text: 'Warning', color: 'bg-yellow-500', textColor: 'text-yellow-600' };
    default:
      return { text: 'Unknown', color: 'bg-gray-500', textColor: 'text-gray-600' };
  }
};

export const getStatusColor = (status) => {
  const status_lower = status?.toLowerCase() || 'unknown';
  
  switch (status_lower) {
    case 'online':
      return '#10b981'; // green
    case 'offline':
      return '#ef4444'; // red
    case 'error':
      return '#dc2626'; // dark red
    case 'warning':
      return '#f59e0b'; // yellow
    default:
      return '#9ca3af'; // gray
  }
};

export const getBrightnessColor = (brightness) => {
  if (!brightness && brightness !== 0) return '#9ca3af';
  if (brightness >= 80) return '#10b981';
  if (brightness >= 50) return '#3b82f6';
  if (brightness >= 20) return '#f59e0b';
  return '#ef4444';
};

export const getPowerColor = (power, maxPower = 1000) => {
  if (!power && power !== 0) return '#9ca3af';
  const percent = (power / maxPower) * 100;
  if (percent >= 80) return '#ef4444';
  if (percent >= 60) return '#f59e0b';
  if (percent >= 40) return '#3b82f6';
  return '#10b981';
};

export const shortenEui64 = (eui64) => {
  if (!eui64) return '-';
  return eui64.substring(0, 4) + '...' + eui64.substring(eui64.length - 4);
};

export const timeAgo = (date) => {
  if (!date) return '-';
  
  const now = new Date();
  const diff = now.getTime() - new Date(date).getTime();
  
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (seconds < 60) return `${seconds}s ago`;
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  
  return formatDate(date);
};
