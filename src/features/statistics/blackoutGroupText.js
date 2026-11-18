/*
 * How a night's blackout group is put into words, shared by the Statistic
 * page's Blackout groups list (NightBlackoutGroups.jsx) and the Test map's
 * leaderboard (statmap/BlackoutLeaderboard.jsx), so both say the same.
 */

export const clock = (value) => {
  const date = new Date(value || '');
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

export const darkMinutes = (group) => {
  if (group.dark_minutes !== null && group.dark_minutes !== undefined)
    return Number(group.dark_minutes);
  const started = Date.parse(group.started_at || '');
  const ended = Date.parse(group.ended_at || '');
  return Number.isFinite(started) && Number.isFinite(ended)
    ? Math.max(0, Math.round((ended - started) / 60000))
    : null;
};

export const howItEnded = (group) => {
  if (group.status === 'active' || !group.ended_at) return 'Still out';
  if (group.ended_reason === 'scheduled_switch_off')
    return `Ended at the ${clock(group.ended_at)} switch-off`;
  if (group.ended_reason === 'power_restored') return `Power came back at ${clock(group.ended_at)}`;
  return `Ended at ${clock(group.ended_at)}`;
};

export const gatewayLabel = (group) => {
  const gateways =
    Array.isArray(group.gateways) && group.gateways.length
      ? group.gateways
      : [group.gateway].filter(Boolean);
  return gateways.join(', ');
};
