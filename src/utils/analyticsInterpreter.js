/**
 * ANALYTICS INTERPRETATION - Time-Aware Metrics
 * Per: Lantern Logic Handover Guide v1.2 - Analytics Interpretation section
 * 
 * This module handles time-window aware analytics, especially for:
 * - Night operation tracking
 * - Morning analytics reports (what happened last night)
 * - Proper OFF/UNKNOWN/FAULT/DIM/ON separation (DO NOT COMBINE)
 * - Energy consumption tracking (kWh)
 */

import { calculateLanternState } from './lanternStatus';

// Define night hours (19:00 - 06:00)
const NIGHT_START_HOUR = 19;
const NIGHT_END_HOUR = 6;

/**
 * Check if a given time is within night hours (19:00 - 06:00)
 */
export const isNightTime = (date = new Date()) => {
  const hour = new Date(date).getHours();
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
};

/**
 * Get the start of the last night (previous evening 19:00)
 * Used for morning reports
 */
export const getLastNightStart = () => {
  const now = new Date();
  const currentHour = now.getHours();
  
  const lastNight = new Date(now);
  
  if (currentHour < NIGHT_END_HOUR) {
    // If it's before 06:00 (still night), get yesterday's 19:00
    lastNight.setDate(lastNight.getDate() - 1);
    lastNight.setHours(NIGHT_START_HOUR, 0, 0, 0);
  } else {
    // If it's after 06:00 (day time), get today's 19:00
    lastNight.setHours(NIGHT_START_HOUR, 0, 0, 0);
  }
  
  return lastNight;
};

/**
 * Get the end of the last night (next morning 06:00)
 * Used for morning reports
 */
export const getLastNightEnd = () => {
  const now = new Date();
  const currentHour = now.getHours();
  
  const lastNightEnd = new Date(now);
  
  if (currentHour < NIGHT_END_HOUR) {
    // If it's before 06:00, the night ended this morning
    lastNightEnd.setHours(NIGHT_END_HOUR, 0, 0, 0);
  } else {
    // If it's after 06:00, night ends tomorrow morning
    lastNightEnd.setDate(lastNightEnd.getDate() + 1);
    lastNightEnd.setHours(NIGHT_END_HOUR, 0, 0, 0);
  }
  
  return lastNightEnd;
};

/**
 * Check if a timestamp falls within a given time window
 */
export const isInTimeWindow = (timestamp, startTime, endTime) => {
  if (!timestamp) return false;
  const time = new Date(timestamp).getTime();
  return time >= startTime.getTime() && time <= endTime.getTime();
};

/**
 * Categorize heartbeats by state within a time window
 *
 * Returns:
 * {
 *   ON: count,           // Unique lanterns confirmed ON (fresh + power > 10W)
 *   DIM: count,          // Unique lanterns confirmed DIM (fresh + 0-99% brightness)
 *   OFF: count,          // Unique lanterns confirmed OFF (fresh + power = 0)
 *   FAULT: count,        // Unique lanterns with error codes (E1-E5)
 *   UNKNOWN: count,      // Unique lanterns with stale/no heartbeat
 *   total: count,        // Total unique lanterns processed
 *   uniqueLanterns: Set  // Unique lantern IDs
 * }
 *
 * CRITICAL: OFF and UNKNOWN are NEVER combined
 * - OFF = fresh heartbeat showing lamp is off
 * - UNKNOWN = no fresh heartbeat, cannot trust current state
 */
export const analyzeHeartbeatsByState = (heartbeats, startTime = null, endTime = null) => {
  const states = {
    ON: 0,
    DIM: 0,
    OFF: 0,
    FAULT: 0,
    UNKNOWN: 0,
  };

  const uniqueLanterns = new Map(); // Use Map to store latest heartbeat per lantern

  const heartbeatArray = Array.isArray(heartbeats) ? heartbeats : [heartbeats];

  heartbeatArray.forEach((heartbeat) => {
    // Apply time window filter if provided
    if (startTime && endTime) {
      if (!isInTimeWindow(heartbeat, startTime, endTime)) {
        return;
      }
    }

    // Get the canonical lantern identifier
    const lanternId = heartbeat.lantern_id || heartbeat.node_id || heartbeat.eui64;
    if (!lanternId) return;

    // Store the heartbeat for this lantern (only keep latest)
    // This ensures we count each lantern only once
    if (!uniqueLanterns.has(lanternId)) {
      uniqueLanterns.set(lanternId, heartbeat);
    }
  });

  // Count states across unique lanterns only
  uniqueLanterns.forEach((heartbeat) => {
    const stateInfo = calculateLanternState(heartbeat);

    // Categorize by state (ALL states kept separate - NO COMBINING)
    if (stateInfo.state === 'ON') {
      states.ON++;
    } else if (stateInfo.state === 'DIM') {
      states.DIM++;
    } else if (stateInfo.state === 'OFF') {
      states.OFF++;
    } else if (stateInfo.state === 'FAULT') {
      states.FAULT++;
    } else if (stateInfo.state === 'UNKNOWN') {
      states.UNKNOWN++;
    }
  });

  return {
    ...states,
    total: uniqueLanterns.size,
    uniqueLanterns,
    uniqueCount: uniqueLanterns.size,
  };
};

/**
 * Calculate night operation metrics for morning report
 * 
 * Returns metrics for "what happened last night"
 */
export const getMorningAnalytics = (heartbeatHistory = []) => {
  const nightStart = getLastNightStart();
  const nightEnd = getLastNightEnd();
  
  const nightMetrics = analyzeHeartbeatsByState(heartbeatHistory, nightStart, nightEnd);
  
  // Calculate health for the night window
  const totalNightLanterns = nightMetrics.total;
  const activeNightLanterns = nightMetrics.ON + nightMetrics.DIM;
  const issueNightLanterns = nightMetrics.FAULT + nightMetrics.UNKNOWN;
  const offNightLanterns = nightMetrics.OFF;
  
  const nightHealth = totalNightLanterns > 0 
    ? Math.round((activeNightLanterns / totalNightLanterns) * 100)
    : 0;

  return {
    timeWindow: {
      start: nightStart,
      end: nightEnd,
      label: `Last Night (${nightStart.toLocaleTimeString()} - ${nightEnd.toLocaleTimeString()})`
    },
    metrics: {
      ON: nightMetrics.ON,
      DIM: nightMetrics.DIM,
      OFF: nightMetrics.OFF,
      FAULT: nightMetrics.FAULT,
      UNKNOWN: nightMetrics.UNKNOWN,
      total: nightMetrics.total,
    },
    analysis: {
      activeCount: activeNightLanterns,
      offCount: offNightLanterns,
      faultCount: nightMetrics.FAULT,
      unknownCount: nightMetrics.UNKNOWN,
      healthPercentage: nightHealth,
      summary: `During last night: ${activeNightLanterns}/${totalNightLanterns} lanterns active, ${offNightLanterns} off, ${nightMetrics.FAULT} faults, ${nightMetrics.UNKNOWN} offline`
    },
    // Answers to morning questions
    morningQuestions: {
      operatedNormally: `${nightMetrics.ON} lanterns were ON, ${nightMetrics.DIM} were DIM`,
      werOff: `${nightMetrics.OFF} lanterns were intentionally OFF`,
      hadFaults: `${nightMetrics.FAULT} lanterns reported errors`,
      lostHeartbeat: `${nightMetrics.UNKNOWN} lanterns were offline/unknown`,
    }
  };
};

/**
 * Format analytics for display
 * Returns a human-readable summary
 */
export const formatAnalyticsSummary = (metrics) => {
  if (!metrics) return 'No data available';
  
  const { ON, DIM, OFF, FAULT, UNKNOWN, total } = metrics;
  const active = ON + DIM;
  const issues = FAULT + UNKNOWN;

  const parts = [];
  
  if (active > 0) {
    const dimStr = DIM > 0 ? `, ${DIM} DIM` : '';
    parts.push(`${active} ON${dimStr}`);
  }
  
  if (OFF > 0) {
    parts.push(`${OFF} OFF (intentional)`);
  }
  
  if (FAULT > 0) {
    parts.push(`${FAULT} FAULT`);
  }
  
  if (UNKNOWN > 0) {
    parts.push(`${UNKNOWN} UNKNOWN (no heartbeat)`);
  }

  return parts.length > 0 
    ? `${parts.join(' | ')} (Total: ${total})`
    : `No data (Total: ${total})`;
};

/**
 * Calculate kWh for a time window
 * Uses cumulative kWh readings - takes delta between start and end
 */
export const calculateWindowKwh = (heartbeatHistory, startTime, endTime) => {
  if (!Array.isArray(heartbeatHistory) || heartbeatHistory.length === 0) {
    return 0;
  }

  // Group heartbeats by lantern
  const byLantern = {};
  
  heartbeatHistory.forEach((hb) => {
    const lanternId = hb.lantern_id || hb.node_id || hb.eui64;
    if (!lanternId) return;
    
    if (!byLantern[lanternId]) {
      byLantern[lanternId] = [];
    }
    byLantern[lanternId].push(hb);
  });

  // For each lantern, calculate kWh delta within window
  let totalKwh = 0;
  
  Object.values(byLantern).forEach((lanternHeartbeats) => {
    // Sort by timestamp
    const sorted = lanternHeartbeats.sort((a, b) => {
      const timeA = new Date(a.ts_ms || a.reported_time || 0).getTime();
      const timeB = new Date(b.ts_ms || b.reported_time || 0).getTime();
      return timeA - timeB;
    });

    // Find first and last readings within window
    const firstInWindow = sorted.find(hb => isInTimeWindow(hb, startTime, endTime));
    const lastInWindow = [...sorted].reverse().find(hb => isInTimeWindow(hb, startTime, endTime));

    if (firstInWindow && lastInWindow) {
      const kwhStart = Number(firstInWindow.kwh || 0);
      const kwhEnd = Number(lastInWindow.kwh || 0);
      const delta = Math.max(0, kwhEnd - kwhStart);
      totalKwh += delta;
    }
  });

  return Math.round(totalKwh * 100) / 100; // Round to 2 decimals
};

/**
 * Calculate night kWh (energy used during last night)
 */
export const getNightKwh = (heartbeatHistory) => {
  const nightStart = getLastNightStart();
  const nightEnd = getLastNightEnd();
  return calculateWindowKwh(heartbeatHistory, nightStart, nightEnd);
};

/**
 * Generate complete morning report
 * Shows: ON count, DIM count, OFF count, FAULT count, UNKNOWN count, kWh used
 */
export const generateMorningReport = (heartbeatHistory) => {
  const morning = getMorningAnalytics(heartbeatHistory);
  const nightKwh = getNightKwh(heartbeatHistory);

  return {
    ...morning,
    energyUsed: {
      kWh: nightKwh,
      summary: `${nightKwh} kWh consumed during last night`
    },
    completeSummary: `Last Night: ${morning.analysis.summary}. Energy: ${nightKwh} kWh.`
  };
};
