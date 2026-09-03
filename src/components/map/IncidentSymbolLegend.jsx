/* eslint-disable react/prop-types */
import { useState } from 'react';
import { ChevronDown, ChevronUp, Info, Sparkles } from 'lucide-react';

const FAULT_LEGEND_SYMBOLS = [
  {
    domain: 'day_burner',
    ruleId: 'R04',
    title: 'Day Burner',
    description: 'Lit during daytime (07:00–19:00)',
    color: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="6" fill="#fb923c" stroke="#ffffff" strokeWidth="1.5" />
        <line x1="16" y1="3" x2="16" y2="7" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="16" y1="25" x2="16" y2="29" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="3" y1="16" x2="7" y2="16" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="25" y1="16" x2="29" y2="16" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="6.8" y1="6.8" x2="9.6" y2="9.6" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="22.4" y1="22.4" x2="25.2" y2="25.2" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="6.8" y1="25.2" x2="9.6" y2="22.4" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
        <line x1="22.4" y1="9.6" x2="25.2" y2="6.8" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    domain: 'lantern_fault',
    ruleId: 'R08/R09',
    title: 'Lantern Fault',
    description: 'Commanded ON/DIM, drew 0.00W',
    color: '#ff4d61',
    glow: 'rgba(255, 77, 97, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="14" r="8" fill="#ff4d61" stroke="#ffffff" strokeWidth="1.5" />
        <path d="M12 21h8v2a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-2z" fill="#ff4d61" stroke="#ffffff" strokeWidth="1" />
        <line x1="13" y1="11" x2="19" y2="17" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="19" y1="11" x2="13" y2="17" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    domain: 'supply_fault',
    ruleId: 'R10–R13',
    title: 'Supply Fault / Blackout',
    description: 'Voltage anomaly, power loss, or blackout',
    color: '#facc15',
    glow: 'rgba(250, 204, 21, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <polygon points="17,3 7,17 15,17 13,29 25,13 17,13" fill="#facc15" stroke="#1e3a8a" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    domain: 'node_fault',
    ruleId: 'R06',
    title: 'Controller Fault',
    description: 'GPS time failure',
    color: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="12" r="3.5" fill="#c084fc" stroke="#ffffff" strokeWidth="1.2" />
        <line x1="16" y1="15.5" x2="16" y2="28" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        <path d="M11 28h10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        <path d="M10 8a8.5 8.5 0 0 1 12 0" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" />
        <path d="M6 5a14 14 0 0 1 20 0" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    domain: 'incomplete_telemetry',
    ruleId: 'R16',
    title: 'Incomplete Telemetry',
    description: 'Missing required status fields',
    color: '#9ca3af',
    glow: 'rgba(156, 163, 175, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="8" stroke="#9ca3af" strokeWidth="1.5" strokeDasharray="3 3" />
        <path d="M16 12v4l2.5 2.5" stroke="#9ca3af" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    domain: 'sensor_fault',
    ruleId: 'R05/R07',
    title: 'Sensor Fault',
    description: 'ZCD or voltage sensor failure',
    color: '#fde047',
    glow: 'rgba(253, 224, 71, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="9" stroke="#fde047" strokeWidth="2" strokeDasharray="3 2" />
        <circle cx="16" cy="16" r="3.5" fill="#fde047" stroke="#ffffff" strokeWidth="1" />
        <line x1="16" y1="4" x2="16" y2="8" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
        <line x1="16" y1="24" x2="16" y2="28" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
        <line x1="4" y1="16" x2="8" y2="16" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
        <line x1="24" y1="16" x2="28" y2="16" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    domain: 'recovered',
    ruleId: 'Auto-healed',
    title: 'Recovered',
    description: 'Resolved during operation night',
    color: '#00e887',
    glow: 'rgba(0, 232, 135, 0.4)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="10" fill="#00e887" stroke="#ffffff" strokeWidth="1.5" />
        <path d="M11 16l3.5 3.5L21 11" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    domain: 'healthy',
    ruleId: 'R01–R03',
    title: 'Healthy Streetlight',
    description: 'Normal scheduled operation',
    color: '#ffffff',
    glow: 'rgba(255, 255, 255, 0.2)',
    renderIcon: () => (
      <svg className="h-5 w-5" viewBox="0 0 32 32" fill="none">
        <path d="M12 28V12a6 6 0 0 1 6-6h4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        <rect x="18" y="4" width="7" height="4" rx="2" fill="#ffffff" />
      </svg>
    ),
  },
];

export default function IncidentSymbolLegend({
  showList = true,
  className = '',
}) {
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <aside
      aria-label="Incident map symbol legend"
      className={`pointer-events-auto absolute z-20 transition-all duration-300 ease-out ${
        showList
          ? 'left-3 sm:left-[356px] top-16 lg:top-20'
          : 'left-3 lg:left-16 top-16 lg:top-20'
      } ${className}`}
    >
      <div className="w-[260px] overflow-hidden rounded-xl border border-cyan-400/25 bg-[#080d16]/90 shadow-2xl shadow-cyan-950/40 backdrop-blur-md">
        {/* Header Toggle Bar */}
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 border-b border-white/10 px-3 py-2 text-left transition hover:bg-white/[0.04]"
          aria-expanded={isExpanded}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-200">
              Map Symbol Legend
            </span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[9px] font-bold text-cyan-400">
              {isExpanded ? 'Hide' : 'Show'}
            </span>
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </button>

        {/* Collapsible Content Body */}
        {isExpanded && (
          <div className="max-h-[min(65vh,480px)] overflow-y-auto p-2.5 space-y-3 custom-scrollbar">
            {/* Street-Level Symbols Section */}
            <div>
              <div className="flex items-center justify-between pb-1">
                <span className="text-[9px] font-black uppercase tracking-wider text-cyan-400">
                  Street Lantern Symbols
                </span>
                <span className="text-[8px] font-semibold text-slate-500">
                  Zoom ≥ 15.4
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1 mt-1">
                {FAULT_LEGEND_SYMBOLS.map((item) => (
                  <div
                    key={item.domain}
                    className="flex items-center gap-2.5 rounded-lg border border-white/5 bg-white/[0.02] p-1.5 transition hover:border-white/15 hover:bg-white/[0.05]"
                  >
                    <div
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-slate-900/90 shadow-inner"
                      style={{
                        boxShadow: `0 0 10px ${item.glow}`,
                      }}
                    >
                      {item.renderIcon()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <strong className="truncate text-[10px] font-bold text-slate-200">
                          {item.title}
                        </strong>
                        <span
                          className="shrink-0 rounded px-1 py-0.2 text-[8px] font-black"
                          style={{
                            color: item.color,
                            backgroundColor: `${item.color}15`,
                          }}
                        >
                          {item.ruleId}
                        </span>
                      </div>
                      <p className="truncate text-[9px] text-slate-400 leading-tight">
                        {item.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Group-Level Badges Section */}
            <div className="border-t border-white/10 pt-2">
              <div className="flex items-center justify-between pb-1">
                <span className="text-[9px] font-black uppercase tracking-wider text-cyan-400">
                  Group Badges
                </span>
                <span className="text-[8px] font-semibold text-slate-500">
                  Zoom &lt; 15.4
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 mt-1 text-[9px]">
                <div className="flex items-center gap-2 rounded-lg bg-white/[0.02] p-1.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-rose-400 bg-rose-950/80 font-black text-rose-300">
                    24
                  </span>
                  <span className="text-slate-300">
                    <strong className="text-rose-400">Red circle:</strong> Still affected lanterns count
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-white/[0.02] p-1.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-emerald-400 bg-emerald-950/80 font-black text-emerald-300">
                    ✓
                  </span>
                  <span className="text-slate-300">
                    <strong className="text-emerald-400">Green badge:</strong> Recovered / resolved group
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-white/[0.02] p-1.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-violet-400 bg-violet-950/80 font-black text-violet-300">
                    3×
                  </span>
                  <span className="text-slate-300">
                    <strong className="text-violet-400">Violet badge:</strong> Repeated fault cycles
                  </span>
                </div>
              </div>
            </div>

            {/* Footer tip */}
            <div className="flex items-center gap-1.5 rounded-md bg-cyan-950/40 border border-cyan-500/20 px-2 py-1 text-[8.5px] text-cyan-300">
              <Info className="h-3 w-3 shrink-0 text-cyan-400" />
              <span>Click any marker or badge to inspect telemetry details.</span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
