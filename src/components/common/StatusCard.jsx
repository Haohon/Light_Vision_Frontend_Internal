/* eslint-disable react/prop-types */

export default function StatusCard({ title, value, icon, subtitle, tone = 'cyan' }) {
  const tones = {
    cyan: 'border-cyan-400/20 text-cyan-300 shadow-cyan-950/20',
    green: 'border-emerald-400/20 text-emerald-300 shadow-emerald-950/20',
    red: 'border-rose-400/25 text-rose-300 shadow-rose-950/20',
    amber: 'border-amber-400/25 text-amber-300 shadow-amber-950/20',
    slate: 'border-white/10 text-slate-200 shadow-slate-950/20',
  };

  return (
    <div className={`rounded-2xl border bg-slate-900/80 p-5 shadow-xl ${tones[tone] || tones.cyan}`}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-slate-800/80">
          {icon}
        </div>
        {subtitle && <span className="rounded-lg bg-slate-800 px-2 py-1 text-xs font-medium text-slate-400">{subtitle}</span>}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-400">{title}</p>
        <p className="mt-1 truncate text-3xl font-bold text-white">{value}</p>
      </div>
    </div>
  );
}

