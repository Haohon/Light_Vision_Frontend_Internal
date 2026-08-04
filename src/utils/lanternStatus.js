// ============================================================
// LANTERN LOGIC - State Decision & Priority
// Per: Lantern Logic Handover Guide v1.2
// ============================================================

const OFFLINE_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour
const LAST_STATUS_RETENTION_MS = 2 * 24 * 60 * 60 * 1000; // 2 days
const POWER_LOSS_VOLTAGE_THRESHOLD = 50;
const LOW_SUPPLY_VOLTAGE_THRESHOLD = 180;
const HIGH_SUPPLY_VOLTAGE_THRESHOLD = 260;
const LAMP_ON_POWER_WATTS = 30;
const LAMP_ON_CURRENT_AMPS = 0.15;

const normalizeStatusToken = (value) => String(value ?? '')
  .trim()
  .toUpperCase()
  .replace(/[\s-]+/g, '_');

const normalizeDomainToken = (value) => String(value ?? '')
  .trim()
  .toLowerCase()
  .replace(/[\s-]+/g, '_');

const HEALTH_STATUSES = new Set([
  'NORMAL',
  'FAULTY',
  'CRITICAL',
  'SUPPLY_FAULT',
  'NODE_FAULT',
  'SENSOR_FAULT',
  'UNKNOWN',
  'SUSPECT',
]);

const HEALTH_STATUS_ALIASES = {
  HEALTHY: 'NORMAL',
  OK: 'NORMAL',
  POWER_CUT: 'CRITICAL',
  POWER_LOSS: 'CRITICAL',
  OFFLINE: 'UNKNOWN',
  NO_HEARTBEAT: 'UNKNOWN',
  STALE: 'UNKNOWN',
  FAULT: 'FAULTY',
};

const normalizeHealthStatus = (value) => {
  const token = normalizeStatusToken(value);
  const normalized = HEALTH_STATUS_ALIASES[token] || token;
  return HEALTH_STATUSES.has(normalized) ? normalized : '';
};

const getAckCodeLabel = (heartbeat) => normalizeStatusToken(
  heartbeat?.ack_code_label
  || heartbeat?.ack_code
  || heartbeat?.status_code
  || ''
);

const PRIORITY_RULES = [
  { rank: 1, codes: ['HEARTBEAT_STALE', 'NODE_OFFLINE'], health: ['UNKNOWN'], domains: ['communication'] },
  { rank: 2, codes: ['SUPPLY_POWER_CUT'], health: ['CRITICAL'], domains: ['supply'] },
  { rank: 3, codes: ['DATA_INCOMPLETE', 'METER_INVALID'], health: ['UNKNOWN'], domains: ['meter'] },
  { rank: 4, codes: ['VOLTAGE_SENSOR_INCONSISTENT'], health: ['SENSOR_FAULT'], domains: ['sensor'] },
  { rank: 5, codes: ['SUPPLY_UNDERVOLTAGE', 'SUPPLY_OVERVOLTAGE'], health: ['SUPPLY_FAULT'], domains: ['supply'] },
  { rank: 6, codes: ['OVERCURRENT', 'OVERPOWER'], health: ['CRITICAL'], domains: ['lantern_or_circuit'] },
  { rank: 7, codes: ['CONTROL_OFF_MISMATCH', 'DAY_BURNING_OBSERVED'], health: ['NODE_FAULT'], domains: ['node_controller', 'circuit'] },
  { rank: 8, codes: ['OPEN_CIRCUIT', 'NO_LOAD_WHILE_ON'], health: ['FAULTY'], domains: ['lantern_or_controller'] },
  { rank: 9, codes: ['UNDERCURRENT'], health: ['FAULTY'], domains: ['lantern', 'driver'] },
  { rank: 10, codes: ['NORMAL', 'NORMAL_STANDBY'], health: ['NORMAL'], domains: [] },
];

const PRIORITY_STYLES = {
  1: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  2: 'bg-blue-500/15 text-blue-200 border-blue-400/30',
  3: 'bg-zinc-500/15 text-zinc-200 border-zinc-400/30',
  4: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
  5: 'bg-blue-500/15 text-blue-200 border-blue-400/30',
  6: 'bg-red-500/15 text-red-200 border-red-400/30',
  7: 'bg-orange-500/15 text-orange-200 border-orange-400/30',
  8: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  9: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  10: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
};

const getBackendHealthStatus = (heartbeat) => String(
  normalizeHealthStatus(
    heartbeat?.health_status
    || heartbeat?.health
    || heartbeat?.lantern_health_status
    || ''
  )
);

const getBackendFaultDomain = (heartbeat) => String(
  normalizeDomainToken(
    heartbeat?.fault_domain
    || heartbeat?.domain
    || ''
  )
);

const getMeasuredVoltage = (heartbeat) => Number(
  heartbeat?.vrms
  ?? heartbeat?.voltage
  ?? heartbeat?.voltage_v
);

const hasActiveSupplyLoss = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply) return authoritativeSupply === 'POWER_LOSS';
  const powerLossStatus = normalizeStatusToken(heartbeat?.power_loss_status);
  const mainsStatus = normalizeStatusToken(heartbeat?.mains_status);
  const powerLossReason = normalizeStatusToken(heartbeat?.power_loss_reason);
  const currentState = normalizeStatusToken(heartbeat?.current_state ?? heartbeat?.state ?? heartbeat?.status);
  const ackCode = getAckCodeLabel(heartbeat);
  const voltage = getMeasuredVoltage(heartbeat);

  return powerLossStatus === 'ACTIVE'
    || ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(mainsStatus)
    || ['POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(currentState)
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(ackCode)
    || ['EXPLICIT_AC_LOSS_WITH_LOW_VOLTAGE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(powerLossReason)
    || (Number.isFinite(voltage) && voltage < POWER_LOSS_VOLTAGE_THRESHOLD);
};

const hasSupplyVoltageFault = (heartbeat) => {
  const authoritativeSupply = normalizeStatusToken(heartbeat?.supply_status);
  if (authoritativeSupply) return ['UNDER_VOLTAGE', 'OVER_VOLTAGE', 'SUPPLY_FAULT'].includes(authoritativeSupply);
  const voltage = getMeasuredVoltage(heartbeat);
  return Number.isFinite(voltage)
    && voltage >= POWER_LOSS_VOLTAGE_THRESHOLD
    && (voltage < LOW_SUPPLY_VOLTAGE_THRESHOLD || voltage > HIGH_SUPPLY_VOLTAGE_THRESHOLD);
};

const hasBackendHealthAuthority = (heartbeat) => Boolean(
  heartbeat?.health_status
  || heartbeat?.health
  || heartbeat?.fault_domain
  || heartbeat?.fault_code
  || heartbeat?.mains_status
  || heartbeat?.power_loss_status
  || heartbeat?.lantern_faulty !== undefined
  || heartbeat?.confirmed !== undefined
);

const getBackendSeverity = (heartbeat) => normalizeStatusToken(
  heartbeat?.severity
  || heartbeat?.priority
  || heartbeat?.level
  || ''
);

const getBackendFaultCode = (heartbeat, activeAlert) => normalizeStatusToken(
  heartbeat?.fault_code
  || heartbeat?.faultCode
  || heartbeat?.lantern_fault_code
  || activeAlert?.fault_code
  || activeAlert?.type
  || ''
);

const getBackendHealthLabel = (heartbeat) => normalizeHealthStatus(
  heartbeat?.health_status
  || heartbeat?.health
  || heartbeat?.lantern_health_status
  || heartbeat?.lantern_status
  || ''
);

const getBackendFaultDomainLabel = (heartbeat) => normalizeDomainToken(
  heartbeat?.fault_domain
  || heartbeat?.domain
  || ''
);

const getPriorityRank = ({ healthStatus, faultCode, faultDomain, lanternFaulty, effectiveCommand }) => {
  for (const rule of PRIORITY_RULES) {
    const matchesHealth = rule.health.includes(healthStatus);
    const matchesCode = rule.codes.includes(faultCode);
    const matchesDomain = rule.domains.length === 0 || rule.domains.includes(faultDomain);

    if (!matchesCode && !matchesHealth) continue;
    if (!matchesDomain) continue;

    if (rule.rank === 8) {
      const onCommandEvidence = ['ON', 'DIM', 'ACTIVE', 'HEALTHY'].includes(normalizeStatusToken(effectiveCommand));
      if (!onCommandEvidence && !lanternFaulty) {
        continue;
      }
    }

    return rule.rank;
  }

  if (healthStatus === 'SUPPLY_FAULT') return 2;
  if (healthStatus === 'SENSOR_FAULT') return 4;
  if (healthStatus === 'NODE_FAULT') return 7;
  if (healthStatus === 'CRITICAL') return 6;
  if (healthStatus === 'FAULTY') return lanternFaulty ? 8 : 9;
  if (healthStatus === 'NORMAL') return 10;

  return null;
};

export const getLanternClassification = (heartbeat = {}, activeAlert = null) => {
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) {
    return {
      healthStatus: 'UNKNOWN',
      faultCode: 'HEARTBEAT_STALE',
      faultDomain: 'communication',
      severity: 'UNKNOWN',
      lanternFaulty: false,
      effectiveCommand: '-',
      priorityRank: 1,
      priorityLabel: 'Priority 1',
      priorityTone: PRIORITY_STYLES[1],
      isPriorityFault: true,
    };
  }

  const healthStatus = getBackendHealthLabel(heartbeat);
  const backendFaultCode = getBackendFaultCode(heartbeat, activeAlert);
  const supplyLoss = hasActiveSupplyLoss(heartbeat) || getAckCodeLabel(heartbeat) === 'E2';
  const supplyVoltageFault = !supplyLoss && hasSupplyVoltageFault(heartbeat);
  const lanternFaulty = !supplyLoss && !supplyVoltageFault && isBackendLanternFaulty(heartbeat);
  const dayBurner = !supplyLoss && !supplyVoltageFault && !lanternFaulty && isDayBurnerCondition(heartbeat);
  const measuredHealthStatus = supplyLoss
    ? 'CRITICAL'
    : supplyVoltageFault
      ? 'SUPPLY_FAULT'
      : lanternFaulty
        ? 'FAULTY'
        : dayBurner
          ? 'NODE_FAULT'
          : '';
  const inheritedHealthStatus = ['NORMAL', 'SUSPECT', 'NODE_FAULT', 'SENSOR_FAULT', 'UNKNOWN'].includes(healthStatus)
    ? healthStatus
    : '';
  const preserveBackendFault = ['NODE_FAULT', 'SENSOR_FAULT', 'UNKNOWN'].includes(inheritedHealthStatus);
  const faultCode = supplyLoss
    ? 'SUPPLY_POWER_CUT'
    : supplyVoltageFault
      ? (getMeasuredVoltage(heartbeat) < LOW_SUPPLY_VOLTAGE_THRESHOLD ? 'SUPPLY_UNDERVOLTAGE' : 'SUPPLY_OVERVOLTAGE')
      : lanternFaulty
        ? 'LANTERN_LOW_LOAD_AT_FULL_DIM'
        : dayBurner
          ? 'DAY_BURNING_OBSERVED'
          : (preserveBackendFault ? backendFaultCode : '');
  const backendFaultDomain = getBackendFaultDomainLabel(heartbeat);
  const faultDomain = supplyLoss || supplyVoltageFault
    ? 'supply'
    : (lanternFaulty ? 'lantern' : (dayBurner ? 'node_controller' : (preserveBackendFault ? backendFaultDomain : '')));
  const severity = supplyLoss
    ? 'CRITICAL'
    : supplyVoltageFault || lanternFaulty || dayBurner
      ? 'MAJOR'
      : (preserveBackendFault ? (getBackendSeverity(heartbeat) || normalizeStatusToken(activeAlert?.severity)) : 'NORMAL');
  const effectiveCommand = normalizeStatusToken(
    heartbeat?.effective_command
    || heartbeat?.command
    || heartbeat?.lantern_expected_state
    || heartbeat?.current_state
    || heartbeat?.status
    || ''
  );

  const inferredHealthStatus = measuredHealthStatus || inheritedHealthStatus || (() => {
    if (!heartbeat || !isHeartbeatRecent(heartbeat)) return 'UNKNOWN';
    const fallbackState = calculateLanternState(heartbeat).state;
    if (fallbackState === 'ON' || fallbackState === 'DIM' || fallbackState === 'OFF') return 'NORMAL';
    if (fallbackState === 'SUPPLY_FAULT') return 'SUPPLY_FAULT';
    if (fallbackState === 'UNKNOWN') return 'UNKNOWN';
    return normalizeStatusToken(fallbackState);
  })();

  const priorityRank = getPriorityRank({
    healthStatus: inferredHealthStatus,
    faultCode,
    faultDomain,
    lanternFaulty,
    effectiveCommand,
  });

  const priorityLabel = priorityRank ? `Priority ${priorityRank}` : 'Priority -';

  return {
    healthStatus: inferredHealthStatus || 'UNKNOWN',
    faultCode: faultCode || '-',
    faultDomain: faultDomain || '-',
    severity: severity || '-',
    lanternFaulty,
    effectiveCommand: effectiveCommand || '-',
    priorityRank,
    priorityLabel,
    priorityTone: PRIORITY_STYLES[priorityRank] || 'bg-slate-500/15 text-slate-200 border-slate-400/20',
    isPriorityFault: Boolean(priorityRank && priorityRank < 10),
  };
};

export const compareLanternPriority = (left = {}, right = {}) => {
  const rankA = left.priorityRank ?? Number.POSITIVE_INFINITY;
  const rankB = right.priorityRank ?? Number.POSITIVE_INFINITY;
  if (rankA !== rankB) return rankA - rankB;

  const lastSeenA = getHeartbeatTimeMs(left.heartbeat || left);
  const lastSeenB = getHeartbeatTimeMs(right.heartbeat || right);
  if (Number.isFinite(lastSeenA) && Number.isFinite(lastSeenB) && lastSeenA !== lastSeenB) {
    return lastSeenB - lastSeenA;
  }

  return String(left.displayName || left.node_id || left.eui64 || '').localeCompare(String(right.displayName || right.node_id || right.eui64 || ''));
};

export const isBackendLanternFaulty = (heartbeat) => {
  // Once the backend classifier has supplied a health decision, it is the
  // authority.  Do not let the old browser heuristic (reported dim 100 with
  // low measured power) turn a backend-normal OFF lantern into a fault.
  // SELMOS dim is a command/reporting value and is not proof of light output.
  if (hasBackendHealthAuthority(heartbeat)) {
    const health = getBackendHealthStatus(heartbeat);
    const domain = getBackendFaultDomain(heartbeat);
    const faultCode = getBackendFaultCode(heartbeat, null);
    const explicitFault = heartbeat?.lantern_faulty === true
      || String(heartbeat?.lantern_faulty ?? '').trim().toLowerCase() === 'true';
    return explicitFault
      || health === 'FAULTY'
      || ['lantern', 'lamp', 'driver', 'lantern_or_controller'].includes(domain)
      || ['OPEN_CIRCUIT', 'NO_LOAD_WHILE_ON', 'UNDERCURRENT'].includes(faultCode);
  }

  const brightness = Number(
    heartbeat?.actual_pwm
    ?? heartbeat?.lantern_actual_pwm
    ?? heartbeat?.brightness_percent
    ?? heartbeat?.lantern_actual_brightness
    ?? heartbeat?.actual_brightness
    ?? heartbeat?.brightness
    ?? heartbeat?.dim_level
  );

  const power = Number(
    heartbeat?.power_w
    ?? heartbeat?.pwr
    ?? heartbeat?.power
    ?? heartbeat?.powerW
    ?? heartbeat?.power_consumption
  );

  return !hasActiveSupplyLoss(heartbeat)
    && !hasSupplyVoltageFault(heartbeat)
    && Number.isFinite(brightness)
    && brightness >= 100
    && Number.isFinite(power)
    && power < 10;
};

const getBackendLampState = (heartbeat) => {
  const authoritativeLampState = normalizeStatusToken(heartbeat?.lamp_state);
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';

  const raw = String(
    heartbeat?.lantern_state
    || heartbeat?.lantern_actual_state
    || heartbeat?.current_state
    || heartbeat?.status
    || ''
  ).trim().toLowerCase();

  if (['on', 'active', 'healthy'].includes(raw)) return 'ON';
  if (['dim', 'dimming'].includes(raw)) return 'DIM';
  if (['off', 'standby', 'normal_standby'].includes(raw)) return 'OFF';
  if (['offline', 'no_heartbeat', 'unknown', 'stale'].includes(raw)) return 'UNKNOWN';

  const brightness = Number(
    heartbeat?.brightness_percent
    ?? heartbeat?.lantern_actual_brightness
    ?? heartbeat?.actual_brightness
    ?? heartbeat?.brightness
    ?? heartbeat?.dim_level
  );
  if (Number.isFinite(brightness)) {
    if (brightness >= 100) return 'ON';
    if (brightness > 0) return 'DIM';
    return 'OFF';
  }

  const power = Number(
    heartbeat?.power_w
    ?? heartbeat?.pwr
    ?? heartbeat?.power
    ?? heartbeat?.powerW
    ?? heartbeat?.power_consumption
  );
  if (Number.isFinite(power)) {
    if (power > 10) return 'ON';
    if (power > 0) return 'DIM';
    return 'OFF';
  }

  return 'NORMAL';
};

const stateFromBackendHealth = (heartbeat) => {
  const health = getBackendHealthStatus(heartbeat);
  const domain = getBackendFaultDomain(heartbeat);

  if (hasActiveSupplyLoss(heartbeat)) return ['CRITICAL', 'CRITICAL'];
  if (hasSupplyVoltageFault(heartbeat)) return ['SUPPLY_FAULT', 'SUPPLY FAULT'];
  if (isBackendLanternFaulty(heartbeat)) return ['LANTERN_FAULT', 'LANTERN FAULT'];
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) return ['NODE_FAULT', 'NODE FAULT'];
  if (health === 'SENSOR_FAULT' || domain === 'sensor') return ['SENSOR_FAULT', 'SENSOR FAULT'];
  if (health === 'UNKNOWN' || ['communication', 'meter', 'measurement'].includes(domain)) return ['UNKNOWN', 'UNKNOWN'];
  if (hasBackendHealthAuthority(heartbeat)) {
    const lampState = getBackendLampState(heartbeat);
    return [lampState, lampState];
  }
  return null;
};

export const isDayBurnerCondition = (device = {}) => {
  if (!device || typeof device !== 'object') return false;
  const faultCode = getBackendFaultCode(device, null);
  if (faultCode === 'DAY_BURNING_OBSERVED' || faultCode === 'DAY_BURNER') return true;

  const dim = Number(
    device?.dim_ctrl
    ?? device?.dim
    ?? device?.brightness
    ?? device?.actual_pwm
    ?? device?.lantern_actual_brightness
    ?? device?.actual_brightness
    ?? device?.brightness_percent
    ?? device?.dim_level
    ?? 0
  );

  const power = Number(
    device?.power_w
    ?? device?.pwr
    ?? device?.power
    ?? device?.powerW
    ?? device?.power_consumption
    ?? device?.active_power
  );

  const current = Number(
    device?.irms
    ?? device?.current
    ?? device?.current_a
    ?? device?.load_current
  );

  const rawState = normalizeStatusToken(
    device?.lantern_actual_state
    || device?.actual_state
    || device?.lamp_state
    || device?.current_state
    || device?.status
    || ''
  );

  const isCommandedOff = dim === 0 || ['OFF', 'STANDBY', 'NORMAL_STANDBY', '0'].includes(rawState);
  const isPowerOn = (Number.isFinite(power) && power >= 30) || (Number.isFinite(current) && current >= 0.15);

  return isCommandedOff && isPowerOn && !hasActiveSupplyLoss(device) && !hasSupplyVoltageFault(device);
};

export const getLanternDisplayState = (device = {}) => {
  if (!device || !isHeartbeatRecent(device)) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  const health = getBackendHealthLabel(device);
  const domain = getBackendFaultDomain(device);
  const faultCode = getBackendFaultCode(device, null);

  if (hasActiveSupplyLoss(device)) return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  if (hasSupplyVoltageFault(device)) return { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' };
  if (isBackendLanternFaulty(device)) return { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' };
  if (faultCode === 'DAY_BURNING_OBSERVED' || isDayBurnerCondition(device)) {
    return { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' };
  }
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) {
    return { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' };
  }
  if (health === 'SENSOR_FAULT' || domain === 'sensor') {
    return { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' };
  }
  if (health === 'UNKNOWN' || ['communication', 'meter', 'measurement'].includes(domain)) return { state: 'OFFLINE', displayLabel: 'OFFLINE' };

  if (health === 'NORMAL' || health === 'SUSPECT' || hasBackendHealthAuthority(device)) {
    const lampState = getBackendLampState(device);
    return { state: lampState === 'UNKNOWN' ? 'OFFLINE' : lampState, displayLabel: lampState === 'UNKNOWN' ? 'OFFLINE' : lampState };
  }

  return null;
};

/**
 * Live-map state is intentionally different from connectivity state.
 *
 * A lantern becomes offline in the details UI after one hour, but the map
 * keeps showing the state reported by its latest heartbeat for up to 2 days.
 * This preserves useful last-known ON/DIM/OFF/fault information without
 * presenting extremely old or timestamp-less telemetry as meaningful.
 */
export const getLastKnownLanternDisplayState = (
  device = {},
  { maxAgeMs = LAST_STATUS_RETENTION_MS } = {}
) => {
  if (!device) return { state: 'OFFLINE', displayLabel: 'OFFLINE' };

  const timestamp = getHeartbeatTimeMs(device);
  const age = Number.isFinite(timestamp) ? Math.max(0, Date.now() - timestamp) : Infinity;
  if (Number.isFinite(maxAgeMs) && age >= maxAgeMs) {
    return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  if (isHeartbeatRecent(device)) {
    return getLanternDisplayState(device)
      || { state: 'OFFLINE', displayLabel: 'OFFLINE' };
  }

  const health = getBackendHealthLabel(device);
  const domain = getBackendFaultDomain(device);
  const faultCode = getBackendFaultCode(device, null);
  const explicitPowerLoss = normalizeStatusToken(device?.supply_status) === 'POWER_LOSS'
    || normalizeStatusToken(device?.power_loss_status) === 'ACTIVE'
    || ['UNAVAILABLE', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(
      normalizeStatusToken(device?.mains_status)
    )
    || ['E2', 'POWER_LOSS', 'POWER_CUT', 'AC_LOSS', 'AC_MISSING'].includes(getAckCodeLabel(device));

  if (health === 'CRITICAL' || explicitPowerLoss) {
    return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  }
  if (health === 'SUPPLY_FAULT') {
    return { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' };
  }
  if (health === 'FAULTY') {
    return { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' };
  }
  if (faultCode === 'DAY_BURNING_OBSERVED' || isDayBurnerCondition(device)) {
    return { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' };
  }
  if (health === 'NODE_FAULT' || ['node', 'node_controller', 'controller', 'circuit'].includes(domain)) {
    return { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' };
  }
  if (health === 'SENSOR_FAULT' || domain === 'sensor') {
    return { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' };
  }

  const rawLastState = normalizeStatusToken(
    device?.last_status
    || device?.last_state
    || device?.selmos_reported_state
    || device?.selmos_latest_status?.final_status
    || device?.selmos_latest_status?.status
    || device?.latest_status?.final_status
    || device?.latest_status?.status
    || device?.latestStatus?.final_status
    || device?.latestStatus?.status
    || device?.latestHeartbeat?.lamp_state
    || device?.latestHeartbeat?.status
    || device?.heartbeat?.lamp_state
    || device?.heartbeat?.status
    || device?.derived_status
    || device?.lantern_actual_state
    || device?.actual_state
    || device?.lamp_state
    || device?.current_state
    || device?.status
  );
  const rawFaultState = {
    CRITICAL: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    POWER_CUT: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    POWER_LOSS: { state: 'CRITICAL', displayLabel: 'CRITICAL' },
    FAULT: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    FAULTY: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    LANTERN_FAULT: { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' },
    SUPPLY_FAULT: { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' },
    NODE_FAULT: { state: 'NODE_FAULT', displayLabel: 'NODE FAULT' },
    SENSOR_FAULT: { state: 'SENSOR_FAULT', displayLabel: 'SENSOR FAULT' },
    DAY_BURNER: { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' },
    DAY_BURNING: { state: 'DAY_BURNER', displayLabel: 'DAY BURNER' },
  }[rawLastState];
  if (rawFaultState) return rawFaultState;
  if (['ON', 'ACTIVE', 'NORMAL', '1'].includes(rawLastState)) {
    return { state: 'ON', displayLabel: 'ON' };
  }
  if (['DIM', 'DIMMING'].includes(rawLastState)) {
    return { state: 'DIM', displayLabel: 'DIM' };
  }
  if (['OFF', 'STANDBY', 'NORMAL_STANDBY', '0'].includes(rawLastState)) {
    return { state: 'OFF', displayLabel: 'OFF' };
  }

  const voltageValue = device?.vrms ?? device?.voltage ?? device?.voltage_v;
  const currentValue = device?.irms ?? device?.current ?? device?.current_a ?? device?.load_current;
  const powerValue = device?.pwr ?? device?.power ?? device?.powerW ?? device?.power_consumption;
  const hasCompleteElectricalSnapshot = [voltageValue, currentValue, powerValue]
    .every((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)));
  const isAllZeroElectricalSnapshot = hasCompleteElectricalSnapshot
    && Number(voltageValue) === 0
    && Number(currentValue) === 0
    && Number(powerValue) === 0;
  if (isAllZeroElectricalSnapshot) {
    return { state: 'OFF', displayLabel: 'OFF' };
  }

  // Some older overview records do not carry a stored derived/lamp state.
  // Only for those records, reconstruct the final snapshot from telemetry.
  if (hasActiveSupplyLoss(device)) {
    return { state: 'CRITICAL', displayLabel: 'CRITICAL' };
  }
  if (hasSupplyVoltageFault(device)) {
    return { state: 'SUPPLY_FAULT', displayLabel: 'SUPPLY FAULT' };
  }
  if (isBackendLanternFaulty(device)) {
    return { state: 'LANTERN_FAULT', displayLabel: 'LANTERN FAULT' };
  }

  // A stale classifier commonly stores lamp_state=UNKNOWN after the one-hour
  // boundary. That connectivity placeholder must not hide the last electrical
  // snapshot: power/current are stronger evidence of the lamp's prior output.
  const reportedLampState = normalizeStatusToken(device?.lamp_state);
  const lastSnapshot = ['UNKNOWN', 'OFFLINE', 'STALE', 'NO_HEARTBEAT'].includes(reportedLampState)
    ? { ...device, lamp_state: undefined }
    : device;
  const lampState = getLampState(lastSnapshot);
  if (['ON', 'DIM', 'OFF'].includes(lampState)) {
    return { state: lampState, displayLabel: lampState };
  }

  return { state: 'OFFLINE', displayLabel: 'OFFLINE' };
};

/**
 * Extract heartbeat timestamp from various field names
 * Supports multiple backend implementations
 */
export const getHeartbeatTimestamp = (heartbeat) => {
  if (!heartbeat || typeof heartbeat !== 'object') return null;

  const target = heartbeat.heartbeat || heartbeat.latestHeartbeat || heartbeat.live || heartbeat;
  return (
    target?.ts_ms ||
    target?.timestamp_ms ||
    target?.timestamp ||
    target?.ts ||
    target?.time ||
    target?.time_stamp ||
    target?.reported_at ||
    target?.updated_at ||
    target?.updatedAt ||
    target?.created_at ||
    target?.createdAt ||
    target?.heartbeat_at ||
    target?.heartbeatAt ||
    target?.last_seen_at ||
    target?.last_seen ||
    target?.lastSeen ||
    target?.last_heartbeat_at ||
    target?.last_heartbeat ||
    target?.lastHeartbeat ||
    target?.latest_heartbeat_at ||
    target?.latestHeartbeatAt ||
    target?.latest_update_at ||
    target?.latestUpdateAt ||
    target?.refresh_time ||
    target?.generate_time ||
    target?.reported_time ||
    heartbeat?.ts_ms ||
    heartbeat?.timestamp_ms ||
    heartbeat?.timestamp ||
    heartbeat?.ts ||
    heartbeat?.time ||
    heartbeat?.time_stamp ||
    heartbeat?.reported_at ||
    heartbeat?.updated_at ||
    heartbeat?.updatedAt ||
    heartbeat?.created_at ||
    heartbeat?.createdAt ||
    heartbeat?.heartbeat_at ||
    heartbeat?.heartbeatAt ||
    heartbeat?.last_seen_at ||
    heartbeat?.last_seen ||
    heartbeat?.lastSeen ||
    heartbeat?.last_heartbeat_at ||
    heartbeat?.last_heartbeat ||
    heartbeat?.lastHeartbeat ||
    heartbeat?.latest_heartbeat_at ||
    heartbeat?.latestHeartbeatAt ||
    heartbeat?.latest_update_at ||
    heartbeat?.latestUpdateAt ||
    heartbeat?.refresh_time ||
    heartbeat?.generate_time ||
    heartbeat?.reported_time
  );
};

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
 * Check if heartbeat data is fresh enough to trust (< 1 hour old)
 */
export const isHeartbeatRecent = (heartbeat, thresholdMs = OFFLINE_THRESHOLD_MS) => {
  if (!heartbeat) return false;
  // API overview rows are classified against summary.evaluated_at. Preserve
  // that snapshot until the next refresh instead of allowing the browser clock
  // to move individual rows across the one-hour boundary mid-render.
  const controllerStatus = normalizeStatusToken(heartbeat?.controller_status);
  if (controllerStatus === 'ONLINE') return true;
  if (['STALE', 'OFFLINE'].includes(controllerStatus)) return false;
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

  const authoritativeLampState = normalizeStatusToken(heartbeat?.lamp_state);
  if (['ON', 'DIM', 'OFF'].includes(authoritativeLampState)) return authoritativeLampState;
  if (authoritativeLampState === 'UNKNOWN') return 'UNKNOWN';

  const powerValue = heartbeat.pwr ?? heartbeat.power ?? heartbeat.powerW ?? heartbeat.power_consumption;
  const currentValue = heartbeat.irms ?? heartbeat.current ?? heartbeat.current_a ?? heartbeat.load_current;
  const power = Number(powerValue);
  const current = Number(currentValue);
  const brightness = Number(
    heartbeat.actual_pwm
    ?? heartbeat.lantern_actual_pwm
    ?? heartbeat.brightness_percent
    ?? heartbeat.lantern_actual_brightness
    ?? heartbeat.actual_brightness
    ?? heartbeat.brightness
    ?? heartbeat.dim_level
    ?? 0
  );

  const hasPower = powerValue !== null && powerValue !== undefined && Number.isFinite(power);
  const hasCurrent = currentValue !== null && currentValue !== undefined && Number.isFinite(current);
  if (hasPower || hasCurrent) {
    const powerOn = hasPower ? power >= LAMP_ON_POWER_WATTS : null;
    const currentOn = hasCurrent ? current >= LAMP_ON_CURRENT_AMPS : null;
    if (powerOn !== null && currentOn !== null && powerOn !== currentOn) return 'UNKNOWN';
    const electricallyOn = powerOn ?? currentOn;
    if (!electricallyOn) return 'OFF';
    if (brightness > 0 && brightness < 100) return 'DIM';
    return 'ON';
  }

  if (brightness >= 100) return 'ON';
  if (brightness > 0) return 'DIM';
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
 * E1 is the device's ZCD diagnostic. It is intentionally non-blocking:
 * the lantern continues to be classified from its measured lamp state.
 */
export const isZcdDiagnosticStatus = (heartbeat) => getStatusCode(heartbeat) === 'E1';

/**
 * Check if status code indicates an actionable lantern fault.
 * E1/ZCD is informational, E2 is handled separately as a power cut,
 * and E3-E5 remain fault states.
 */
export const isFaultStatus = (heartbeat) => {
  const code = getStatusCode(heartbeat);
  return /^E[3-5]$/i.test(code);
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
 * 1. No heartbeat or stale heartbeat (>1 hour) → UNKNOWN
 * 2. Fresh heartbeat + E2 power cut or actionable fault code → FAULT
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

  const backendState = stateFromBackendHealth(heartbeat);
  if (backendState) {
    return {
      state: backendState[0],
      displayLabel: backendState[1],
      isTrusted: true,
      statusCode: getStatusCode(heartbeat),
      reason: heartbeat?.reason || 'Backend health classification',
    };
  }

  // Priority 2: Fresh heartbeat with a power cut or actionable FAULT status.
  // E1/ZCD continues through to lamp-state classification below.
  if (getStatusCode(heartbeat) === 'E2') {
    return {
      state: 'CRITICAL',
      displayLabel: 'CRITICAL',
      isTrusted: true,
      statusCode: 'E2',
      reason: 'Power loss detected',
    };
  }

  if (isFaultStatus(heartbeat)) {
    return {
      state: 'UNKNOWN',
      displayLabel: `NODE REPORTED ${getStatusCode(heartbeat)}`,
      isTrusted: false,
      statusCode: getStatusCode(heartbeat),
      reason: 'Raw error code is context only; backend health classification is required',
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

  const backendState = stateFromBackendHealth(heartbeat);
  if (backendState) return backendState[0];

  // Priority 2: Check for alerts (backward compat)
  if (activeAlert?.type === 'tilt_alarm' || activeAlert?.alert_type === 'tilt_alarm') {
    return 'ALERT';
  }

  // Priority 3: E2 is a power cut; E3-E5 are actionable faults.
  // E1/ZCD is non-blocking and continues to lamp-state classification.
  if (getStatusCode(heartbeat) === 'E2') {
    return 'CRITICAL';
  }

  if (isFaultStatus(heartbeat)) {
    return 'UNKNOWN';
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
  switch (String(status || '').trim().toUpperCase()) {
    case 'ON':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border-emerald-400/30';
    case 'DIM':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-400/30';
    case 'OFF':
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-200 border-slate-400/20';
    case 'CRITICAL':
      return 'bg-red-500/15 text-red-700 dark:bg-red-950/45 dark:text-red-100 border-red-700/50';
    case 'FAULTY':
    case 'FAULT':
    case 'LANTERN_FAULT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-400/30';
    case 'SUPPLY_FAULT':
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-200 border-blue-400/30';
    case 'NODE_FAULT':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-200 border-orange-400/30';
    case 'DAY_BURNER':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-200 border-orange-400/30';
    case 'SENSOR_FAULT':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-400/30';
    case 'ALERT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-400/30';
    case 'POWER_CUT':
    case 'VOLTAGE_WARNING':
    case 'POWER_LOSS':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-100 border-amber-400/30';
    case 'UNKNOWN':
    case 'OFFLINE':
    default:
      return 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-200 border-zinc-400/20';
  }
};

/**
 * Format status label for display
 */
export const formatStatusLabel = (status = '') => String(status || 'UNKNOWN').toUpperCase().replace(/_/g, ' ');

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
