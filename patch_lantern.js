const fs = require('fs');
const file = '/opt/s5/my-react-project/src/utils/lanternStatus.js';
let content = fs.readFileSync(file, 'utf8');

// Patch 1: getLanternDisplayState
content = content.replace(
  /export const getLanternDisplayState = \(device = \{\}\) => \{\s+if \(!device \|\| !isHeartbeatRecent\(device\)\) \{\s+return \{ state: 'OFFLINE', displayLabel: 'OFFLINE' \};\s+\}\s+const health = getBackendHealthStatus\(device\);\s+const domain = getBackendFaultDomain\(device\);\s+if \(hasActiveSupplyLoss\(device\)\) return \{ state: 'CRITICAL', displayLabel: 'CRITICAL' \};\s+if \(health === 'CRITICAL'\) return \{ state: 'CRITICAL', displayLabel: 'CRITICAL' \};\s+if \(health === 'SUPPLY_FAULT' \|\| domain === 'supply'\) return \{ state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' \};\s+if \(health === 'NODE_FAULT' \|\| \['node', 'node_controller', 'controller', 'circuit'\].includes\(domain\)\) \{\s+return \{ state: 'NODE_FAULT', displayLabel: 'NODE FAULT' \};\s+\}\s+if \(health === 'SENSOR_FAULT' \|\| domain === 'sensor'\) \{\s+return \{ state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' \};\s+\}\s+if \(isBackendLanternFaulty\(device\)\) return \{ state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' \};\s+if \(health === 'FAULTY'\) return \{ state: 'FAULTY', displayLabel: 'FAULTY' \};\s+if \(health === 'UNKNOWN' \|\| \['communication', 'meter', 'measurement'\].includes\(domain\)\) return \{ state: 'OFFLINE', displayLabel: 'OFFLINE' \};\s+if \(health === 'NORMAL' \|\| health === 'SUSPECT' \|\| hasBackendHealthAuthority\(device\)\) \{\s+const lampState = getBackendLampState\(device\);\s+return \{ state: lampState === 'UNKNOWN' \? 'OFFLINE' : lampState, displayLabel: lampState === 'UNKNOWN' \? 'OFFLINE' : lampState \};\s+\}\s+return null;\s+\};/g,
  `export const getLanternDisplayState = (device = {}) => {
  if (!device) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  const health = getBackendHealthStatus(device);
  const domain = getBackendFaultDomain(device);

  if (hasActiveSupplyLoss(device)) return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  if (health === 'CRITICAL') return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  if (health === 'SUPPLY_FAULT' || domain === 'supply') return { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' };
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) {
    return { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' };
  }

  if (!isHeartbeatRecent(device)) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  if (health === 'SENSOR_FAULT' || domain === 'sensor') {
    return { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' };
  }
  if (isBackendLanternFaulty(device)) return { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' };
  if (health === 'FAULTY') return { state: 'FAULTY', displayLabel: 'FAULTY' };
  if (health === 'UNKNOWN' || ['communication', 'meter', 'measurement'].includes(domain)) return { state: 'OFFLINE', displayLabel: 'OFFLINE' };

  if (health === 'NORMAL' || health === 'SUSPECT' || hasBackendHealthAuthority(device)) {
    const lampState = getBackendLampState(device);
    return { state: lampState === 'UNKNOWN' ? 'OFFLINE' : lampState, displayLabel: lampState === 'UNKNOWN' ? 'OFFLINE' : lampState };
  }

  return null;
};`
);

// Patch 2: calculateLanternState
content = content.replace(
  /export const calculateLanternState = \(heartbeat\) => \{\s+\/\/ Priority 1: No heartbeat or stale heartbeat\s+if \(!heartbeat \|\| !isHeartbeatRecent\(heartbeat\)\) \{\s+return \{\s+state: 'UNKNOWN',\s+displayLabel: 'UNKNOWN',\s+isTrusted: false,\s+reason: 'No fresh heartbeat',\s+\};\s+\}\s+const backendState = stateFromBackendHealth\(heartbeat\);\s+if \(backendState\) \{\s+return \{\s+state: backendState\[0\],\s+displayLabel: backendState\[1\],\s+isTrusted: true,\s+statusCode: getStatusCode\(heartbeat\),\s+reason: heartbeat\?.reason \|\| 'Backend health classification',\s+\};\s+\}/g,
  `export const calculateLanternState = (heartbeat) => {
  if (!heartbeat) {
    return {
      state: 'UNKNOWN',
      displayLabel: 'UNKNOWN',
      isTrusted: false,
      reason: 'No data',
    };
  }

  const backendState = stateFromBackendHealth(heartbeat);

  if (backendState && ['CRITICAL', 'SUPPLY_FAULT', 'NODE_FAULT'].includes(backendState[0])) {
    return {
      state: backendState[0],
      displayLabel: backendState[1],
      isTrusted: true,
      statusCode: getStatusCode(heartbeat),
      reason: heartbeat?.reason || 'Backend health classification (severe fault)',
    };
  }

  // Priority 1: No heartbeat or stale heartbeat
  if (!isHeartbeatRecent(heartbeat)) {
    return {
      state: 'UNKNOWN',
      displayLabel: 'UNKNOWN',
      isTrusted: false,
      reason: 'No fresh heartbeat',
    };
  }

  if (backendState) {
    return {
      state: backendState[0],
      displayLabel: backendState[1],
      isTrusted: true,
      statusCode: getStatusCode(heartbeat),
      reason: heartbeat?.reason || 'Backend health classification',
    };
  }`
);

// Patch 3: deriveLanternStatus
content = content.replace(
  /export const deriveLanternStatus = \(heartbeat, activeAlert\) => \{\s+\/\/ Priority 1: Check if heartbeat is fresh\s+if \(!heartbeat \|\| !isHeartbeatRecent\(heartbeat\)\) \{\s+return 'OFFLINE';\s+\}\s+\/\/ Priority 2: Check for alerts \(backward compat\)\s+if \(activeAlert\?.type === 'tilt_alarm' \|\| activeAlert\?.alert_type === 'tilt_alarm'\) \{\s+return 'ALERT';\s+\}\s+\/\/ Priority 3: Check fault status\s+if \(isFaultStatus\(heartbeat\)\) \{\s+if \(heartbeat.status === 'E2' \|\| heartbeat.ack_code === 'E2'\) return 'POWER_CUT';\s+return 'FAULT';\s+\}\s+\/\/ Priority 4: Check voltage \(warning only, not fault\)\s+const voltage = Number\(heartbeat.vrms \?\? heartbeat.voltage\);\s+if \(Number.isFinite\(voltage\) && \(voltage < 180 \|\| voltage > 260\)\) \{\s+return 'VOLTAGE_WARNING';\s+\}\s+\/\/ Priority 5: Check lamp state\s+const lampState = getLampState\(heartbeat\);\s+if \(lampState === 'ON' \|\| lampState === 'DIM'\) \{\s+return lampState;\s+\}\s+return 'OFF';\s+\};/g,
  `export const deriveLanternStatus = (heartbeat, activeAlert) => {
  const backendState = stateFromBackendHealth(heartbeat);

  if (backendState && ['CRITICAL', 'SUPPLY_FAULT', 'NODE_FAULT'].includes(backendState[0])) {
    return backendState[0];
  }

  // Priority 1: Check if heartbeat is fresh
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return 'OFFLINE';
  }

  if (activeAlert?.type === 'tilt_alarm' || activeAlert?.alert_type === 'tilt_alarm') {
    return 'ALERT';
  }

  if (isFaultStatus(heartbeat)) {
    if (heartbeat.status === 'E2' || heartbeat.ack_code === 'E2') return 'POWER_CUT';
    return 'FAULT';
  }

  const voltage = Number(heartbeat.vrms ?? heartbeat.voltage);
  if (Number.isFinite(voltage) && (voltage < 180 || voltage > 260)) {
    return 'VOLTAGE_WARNING';
  }

  const lampState = getLampState(heartbeat);
  if (lampState === 'ON' || lampState === 'DIM') {
    return lampState;
  }

  return 'OFF';
};`
);

fs.writeFileSync(file, content);
console.log("Patched successfully");
