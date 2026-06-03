const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000;

export const getHeartbeatTimestamp = (heartbeat) => (
  heartbeat?.ts_ms ||
  heartbeat?.updated_at ||
  heartbeat?.updatedAt ||
  heartbeat?.created_at ||
  heartbeat?.createdAt ||
  heartbeat?.last_seen ||
  heartbeat?.last_heartbeat ||
  heartbeat?.reported_time
);

export const isHeartbeatRecent = (heartbeat, thresholdMs = OFFLINE_THRESHOLD_MS) => {
  const rawTimestamp = getHeartbeatTimestamp(heartbeat);
  const timestamp = typeof rawTimestamp === 'number' ? rawTimestamp : Date.parse(rawTimestamp);
  return Number.isFinite(timestamp) && Date.now() - timestamp <= thresholdMs;
};

export const getLampState = (heartbeat) => {
  if (!heartbeat) return 'UNKNOWN';

  const power = Number(heartbeat.pwr ?? heartbeat.power ?? heartbeat.powerW ?? heartbeat.power_consumption ?? 0);
  const brightness = Number(heartbeat.brightness ?? 0);

  if (power > 10 || brightness > 0) {
    return brightness > 0 && brightness < 100 ? 'DIM' : 'ON';
  }

  return 'OFF';
};

export const deriveLanternStatus = (heartbeat, activeAlert) => {
  if (!heartbeat || !isHeartbeatRecent(heartbeat)) return 'OFFLINE';
  if (activeAlert?.type === 'tilt_alarm' || activeAlert?.alert_type === 'tilt_alarm') return 'ALERT';
  if (heartbeat.ack_code === 'E2' || heartbeat.status === 'E2') return 'POWER_CUT';

  const voltage = Number(heartbeat.vrms ?? heartbeat.voltage);
  if (Number.isFinite(voltage) && (voltage < 180 || voltage > 260)) return 'VOLTAGE_WARNING';

  const lampState = getLampState(heartbeat);
  if (lampState === 'ON' || lampState === 'DIM') return lampState;

  return 'OFF';
};

export const getStatusTone = (status) => {
  switch (status) {
    case 'ON':
    case 'DIM':
      return 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30';
    case 'OFF':
      return 'bg-slate-500/15 text-slate-200 border-slate-400/20';
    case 'ALERT':
      return 'bg-rose-500/15 text-rose-200 border-rose-400/30';
    case 'POWER_CUT':
    case 'VOLTAGE_WARNING':
      return 'bg-amber-500/15 text-amber-100 border-amber-400/30';
    case 'OFFLINE':
    default:
      return 'bg-zinc-500/15 text-zinc-200 border-zinc-400/20';
  }
};

export const formatStatusLabel = (status) => status.replace(/_/g, ' ');
