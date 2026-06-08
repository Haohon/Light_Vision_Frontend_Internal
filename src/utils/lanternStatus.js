// ============================================================
// LANTERN LOGIC - State Decision & Priority
// Per: Lantern Logic Handover Guide v1.2
// ============================================================

const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

/**
 * Extract heartbeat timestamp from various field names
 * Supports multiple backend implementations
 */
export const getHeartbeatTimestamp = (heartbeat) => (
  heartbeat?.ts_ms ||
  heartbeat?.timestamp_ms ||
  heartbeat?.timestamp ||
  heartbeat?.time ||
  heartbeat?.updated_at ||
  heartbeat?.updatedAt ||
  heartbeat?.created_at ||
  heartbeat?.createdAt ||
  heartbeat?.last_seen ||
  heartbeat?.last_heartbeat ||
  heartbeat?.reported_time
);

export const getHeartbeatTimeMs = (heartbeat) => {
  if (!heartbeat) return NaN;
  const rawTimestamp = getHeartbeatTimestamp(heartbeat);
  if (rawTimestamp == null || rawTimestamp === '') return NaN;

  if (typeof rawTimestamp === 'number') {
    return rawTimestamp < 1000000000000 ? rawTimestamp * 1000 : rawTimestamp;
  }

  const numericTimestamp = Number(rawTimestamp);
  if (Number.isFinite(numericTimestamp) && String(rawTimestamp).trim() !== '') {
    return numericTimestamp < 1000000000000 ? numericTimestamp * 1000 : numericTimestamp;
  }

  return Date.parse(rawTimestamp);
};

export const formatHeartbeatAge = (heartbeat) => {
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return 'No data';

  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60000) return 'Just now';

  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;

  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${String(mins % 60).padStart(2, '0')}m ago`;

  return `${Math.floor(hours / 24)}d ${String(hours % 24).padStart(2, '0')}h ago`;
};

/**
 * Check if heartbeat data is fresh enough to trust (< 30 min old)
 */
export const isHeartbeatRecent = (heartbeat, thresholdMs = OFFLINE_THRESHOLD_MS) => {
  if (!heartbeat) return false;
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return false;
  
  const age = Date.now() - timestamp;
  return age >= 0 && age <= thresholdMs;
};

/**
 * Get seconds since last heartbeat
 */
export const getHeartbeatAgeSeconds = (heartbeat) => {
  if (!heartbeat) return Infinity;
  const timestamp = getHeartbeatTimeMs(heartbeat);
  if (!Number.isFinite(timestamp)) return Infinity;
  return Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
};

/**
 * Determine if lantern is currently DIM or ON based on brightness or power
 * Returns one of: 'ON', 'DIM', 'OFF'
 * Only call this when heartbeat is fresh!
 */
export const getLampState = (heartbeat) => {
  if (!heartbeat) return 'UNKNOWN';

  const power = Number(heartbeat.pwr ?? heartbeat.power ?? heartbeat.powerW ?? heartbeat.power_consumption ?? 0);
  const brightness = Number(heartbeat.brightness ?? heartbeat.dim_level ?? 0);

  // ON: High power or brightness >= 100%
  if (power > 10 || brightness >= 100) {
    return 'ON';
  }

  // DIM: Some power and 0-99% brightness
  if (power > 0 || (brightness > 0 && brightness < 100)) {
    return 'DIM';
  }

  // OFF: No power and no brightness
  return 'OFF';
};

/**
 * Extract status code for fault detection
 * Supports: H1-H4 (health), E1-E5 (error), or status field
 */
export const getStatusCode = (heartbeat) => {
  const code = heartbeat?.ack_code ?? heartbeat?.status ?? heartbeat?.status_code ?? 'unknown';
  return String(code).toUpperCase();
};

/**
 * Check if status code indicates a fault (error codes E1-E5)
 */
export const isFaultStatus = (heartbeat) => {
  const code = getStatusCode(heartbeat);
  return /^E[1-5]$/i.test(code); // E1, E2, E3, E4, E5
};

/**
 * Get DIM level percentage (0-100)
 */
export const getDimLevel = (heartbeat) => {
  const brightness = Number(heartbeat?.brightness ?? heartbeat?.dim_level ?? 0);
  return Math.max(0, Math.min(100, brightness));
};

/**
 * CORE STATE PRIORITY LOGIC
 * 
 * Priority order (highest to lowest):
 * 1. No heartbeat or stale heartbeat (>30 min) → UNKNOWN
 * 2. Fresh heartbeat + FAULT status code → FAULT
 * 3. Fresh heartbeat + ON state → ON
 * 4. Fresh heartbeat + DIM state → DIM (with brightness %)
 * 5. Fresh heartbeat + OFF state → OFF
 * 
 * DO NOT DISPLAY STALE DATA AS ACTIVE
 * A stale lantern_state=ON does NOT mean the lamp is currently ON
 */
export const calculateLanternState = (heartbeat) => {
  // Priority 1: No heartbeat or stale heartbeat
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return {
      state: 'UNKNOWN',
      displayLabel: 'UNKNOWN',
      isTrusted: false,
      reason: 'No fresh heartbeat',
    };
  }

  // Priority 2: Fresh heartbeat with FAULT status
  if (isFaultStatus(heartbeat)) {
    return {
      state: 'FAULT',
      displayLabel: `FAULT ${getStatusCode(heartbeat)}`,
      isTrusted: true,
      statusCode: getStatusCode(heartbeat),
      reason: 'Error status detected',
    };
  }

  // Priority 3-5: Fresh heartbeat, check lamp state
  const lampState = getLampState(heartbeat);

  if (lampState === 'ON') {
    return {
      state: 'ON',
      displayLabel: 'ON',
      isTrusted: true,
      reason: 'Confirmed ON by fresh heartbeat',
    };
  }

  if (lampState === 'DIM') {
    const brightness = getDimLevel(heartbeat);
    return {
      state: 'DIM',
      displayLabel: `DIM ${brightness}%`,
      brightness,
      isTrusted: true,
      reason: 'Confirmed DIM by fresh heartbeat',
    };
  }

  if (lampState === 'OFF') {
    return {
      state: 'OFF',
      displayLabel: 'OFF',
      isTrusted: true,
      reason: 'Confirmed OFF by fresh heartbeat',
    };
  }

  // Fallback (should not reach here)
  return {
    state: 'UNKNOWN',
    displayLabel: 'UNKNOWN',
    isTrusted: false,
    reason: 'Unable to determine state',
  };
};

/**
 * Legacy function for backward compatibility
 * Use calculateLanternState() for new code
 */
export const deriveLanternStatus = (heartbeat, activeAlert) => {
  // Priority 1: Check if heartbeat is fresh
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return 'OFFLINE';
  }

  // Priority 2: Check for alerts (backward compat)
  if (activeAlert?.type === 'tilt_alarm' || activeAlert?.alert_type === 'tilt_alarm') {
    return 'ALERT';
  }

  // Priority 3: Check fault status
  if (isFaultStatus(heartbeat)) {
    if (heartbeat.status === 'E2' || heartbeat.ack_code === 'E2') return 'POWER_CUT';
    return 'FAULT';
  }

  // Priority 4: Check voltage (warning only, not fault)
  const voltage = Number(heartbeat.vrms ?? heartbeat.voltage);
  if (Number.isFinite(voltage) && (voltage < 180 || voltage > 260)) {
    return 'VOLTAGE_WARNING';
  }

  // Priority 5: Check lamp state
  const lampState = getLampState(heartbeat);
  if (lampState === 'ON' || lampState === 'DIM') {
    return lampState;
  }

  return 'OFF';
};

/**
 * Get color tone for status badge UI
 */
export const getStatusTone = (status) => {
  switch (status) {
    case 'ON':
      return 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30';
    case 'DIM':
      return 'bg-amber-500/15 text-amber-200 border-amber-400/30';
    case 'OFF':
      return 'bg-slate-500/15 text-slate-200 border-slate-400/20';
    case 'FAULT':
      return 'bg-rose-500/15 text-rose-200 border-rose-400/30';
    case 'ALERT':
      return 'bg-rose-500/15 text-rose-200 border-rose-400/30';
    case 'POWER_CUT':
    case 'VOLTAGE_WARNING':
      return 'bg-amber-500/15 text-amber-100 border-amber-400/30';
    case 'UNKNOWN':
    case 'OFFLINE':
    default:
      return 'bg-zinc-500/15 text-zinc-200 border-zinc-400/20';
  }
};

/**
 * Format status label for display
 */
export const formatStatusLabel = (status) => status.replace(/_/g, ' ');

/**
 * Get color for map glow (operator-facing)
 * ONLY use for fresh, trusted data
 * For stale/offline: return grey
 */
export const getMapGlowColor = (state) => {
  switch (state) {
    case 'ON':
      return '#fde047'; // Amber - Lantern is ON
    case 'DIM':
      return '#fbbf24'; // Orange-amber - Lantern is DIM
    case 'OFF':
      return '#ef4444'; // Red - Lantern is OFF (confirmed)
    case 'FAULT':
      return '#dc2626'; // Dark red - Lantern has fault
    case 'UNKNOWN':
    case 'OFFLINE':
    default:
      return '#a1a5ab'; // Grey - Unknown/offline (no trust)
  }
};
