/* eslint-disable react/prop-types */
/*
|--------------------------------------------------------------------------
| Blackout groups of the night
|--------------------------------------------------------------------------
| Lanterns that lost power together while their timetable said ON
| (s5-api blackoutClusterService). The Live Map shows a group only while it
| is open, and most close at the 07:00 switch-off, so this is where the
| morning finds them. Their lanterns stay one Critical Fault each in the
| night's counts (user, 8 Oct); each group lists the critical faults inside it
| (critical_lanterns, from /night-operation-summary).
*/

const clock = (value) => {
  const date = new Date(value || '');
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const darkMinutes = (group) => {
  if (group.dark_minutes !== null && group.dark_minutes !== undefined)
    return Number(group.dark_minutes);
  const started = Date.parse(group.started_at || '');
  const ended = Date.parse(group.ended_at || '');
  return Number.isFinite(started) && Number.isFinite(ended)
    ? Math.max(0, Math.round((ended - started) / 60000))
    : null;
};

const howItEnded = (group) => {
  if (group.status === 'active' || !group.ended_at) return 'Still out';
  if (group.ended_reason === 'scheduled_switch_off')
    return `Ended at the ${clock(group.ended_at)} switch-off`;
  if (group.ended_reason === 'power_restored') return `Power came back at ${clock(group.ended_at)}`;
  return `Ended at ${clock(group.ended_at)}`;
};

const gatewayLabel = (group) => {
  const gateways =
    Array.isArray(group.gateways) && group.gateways.length
      ? group.gateways
      : [group.gateway].filter(Boolean);
  return gateways.join(', ');
};

export default function NightBlackoutGroups({ groups = [], color = '#dc2626', loading = false }) {
  const lanterns = groups.reduce(
    (sum, group) => sum + Number(group.critical_count ?? group.member_count ?? 0),
    0,
  );
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-black text-slate-900 dark:text-white">Blackout groups</div>
        <div className="text-xs font-semibold text-slate-500">
          {loading
            ? 'Loading…'
            : groups.length
              ? `${groups.length} ${groups.length === 1 ? 'group' : 'groups'} · ${lanterns} critical`
              : 'None this night'}
        </div>
      </div>
      <div className="mt-1 text-xs font-semibold text-slate-500">
        Lanterns that lost power together while they should have been on. The Live Map showed each
        group while it lasted. Each lantern is still one Critical Fault in the counts above.
      </div>
      {groups.length > 0 && (
        <div className="mt-3 grid gap-2 lg:grid-cols-2">
          {groups.map((group) => {
            const minutes = darkMinutes(group);
            const gateways = gatewayLabel(group);
            const critical = Array.isArray(group.critical_lanterns) ? group.critical_lanterns : [];
            return (
              <div
                key={group.id}
                className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800/80 dark:bg-slate-950/60"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex min-w-0 items-start gap-2">
                    <span
                      className="mt-1 h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="min-w-0">
                      <span className="block break-words text-[13px] font-black leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                        {group.name}
                      </span>
                      <span className="mt-0.5 block break-words text-[11px] font-semibold leading-4 text-slate-500 [overflow-wrap:anywhere]">
                        {group.parlimen || 'Unknown area'}
                        {gateways ? ` · ${gateways}` : ''}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-black text-slate-900 dark:text-white">
                      {critical.length}
                    </span>
                    <span className="block text-[10px] font-semibold text-slate-500">critical</span>
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>Lost power at {clock(group.started_at) || '—'}</span>
                  {minutes !== null && <span>{minutes} min dark</span>}
                  <span>{howItEnded(group)}</span>
                </div>
                {critical.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {critical.map((lantern) => (
                      <span
                        key={lantern.lantern_id}
                        title={`Lost power at ${clock(lantern.cut_at) || '—'}`}
                        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-700 dark:border-slate-700 dark:bg-[#111a2b] dark:text-slate-200"
                      >
                        {lantern.lantern_id}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
