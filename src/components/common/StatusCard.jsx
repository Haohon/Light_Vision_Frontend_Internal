/* eslint-disable react/prop-types */

export default function StatusCard({ title, value, icon, subtitle, tone = 'cyan' }) {
  // We apply the color themes explicitly to the ICON BOX, not the whole card,
  // to keep the design clean and enterprise-grade in both modes.
  const iconTones = {
    cyan: 'bg-cyan-50 text-cyan-600 border-cyan-100 dark:bg-cyan-500/10 dark:text-cyan-400 dark:border-cyan-500/20',
    green: 'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20',
    red: 'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20',
    amber: 'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20',
    slate: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  };

  return (
    <div className="group relative rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:border-slate-300 hover:shadow-md dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-600 md:p-6">
      <div className="mb-4 flex items-start justify-between gap-4">
        
        {/* The Colored Icon Box */}
        <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg border ${iconTones[tone] || iconTones.cyan}`}>
          {icon}
        </div>
        
        {/* The Subtitle Badge */}
        {subtitle && (
          <span className="rounded border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-slate-600 transition-colors dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
            {subtitle}
          </span>
        )}
      </div>
      
      {/* Text Content */}
      <div className="min-w-0">
        <p className="mb-1 text-sm font-bold text-slate-500 dark:text-slate-400">
          {title}
        </p>
        <p className="break-words text-3xl font-black tracking-tight text-slate-900 [overflow-wrap:anywhere] dark:text-white">
          {value}
        </p>
      </div>
    </div>
  );
}
