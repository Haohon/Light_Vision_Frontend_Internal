import { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  ChevronRight,
  Gauge,
  Lightbulb,
  Map,
  RadioTower,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useUiStore } from '../store';

const menuItems = [
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3, tone: 'from-sky-400 to-cyan-300' },
  { id: 'map', label: 'Map View', icon: Map, tone: 'from-emerald-400 to-teal-300' },
  { id: 'lanterns', label: 'Lanterns', icon: Lightbulb, tone: 'from-amber-300 to-orange-400' },
  { id: 'groups', label: 'Groups', icon: Users, tone: 'from-violet-400 to-fuchsia-400' },
  { id: 'schedules', label: 'Schedules', icon: CalendarClock, tone: 'from-indigo-300 to-sky-400' },
  { id: 'alerts', label: 'Alerts', icon: AlertTriangle, tone: 'from-rose-400 to-red-400' },
  { id: 'reports', label: 'Reports', icon: Gauge, tone: 'from-lime-300 to-emerald-400' },
  { id: 'settings', label: 'Settings', icon: Settings, tone: 'from-slate-300 to-zinc-400' },
];

export default function Sidebar() {
  const { currentPage, setPage, sidebarOpen } = useUiStore();
  const [hoveredItem, setHoveredItem] = useState(null);

  const navigation = (
    <nav className="flex-1 overflow-y-auto px-3 py-4 app-scrollbar">
      <div className="space-y-1.5">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          const isHovered = hoveredItem === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setPage(item.id)}
              onMouseEnter={() => setHoveredItem(item.id)}
              onMouseLeave={() => setHoveredItem(null)}
              className={`group relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-2xl border px-3 text-left transition duration-300 ${
                isActive
                  ? 'border-white/[0.18] bg-white/[0.09] text-white shadow-[0_18px_40px_rgba(8,13,30,0.35)]'
                  : 'border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.055] hover:text-slate-100'
              }`}
              title={item.label}
              aria-current={isActive ? 'page' : undefined}
            >
              <span
                className={`absolute inset-y-2 left-0 w-1 rounded-r-full bg-gradient-to-b ${item.tone} transition ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-70'
                }`}
              />
              <span
                className={`absolute inset-0 bg-gradient-to-r ${item.tone} transition duration-300 ${
                  isActive ? 'opacity-[0.14]' : isHovered ? 'opacity-[0.08]' : 'opacity-0'
                }`}
              />
              <span className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border transition ${
                isActive
                  ? 'border-white/20 bg-slate-950/45 text-white'
                  : 'border-white/[0.08] bg-white/[0.035] text-slate-400 group-hover:text-white'
              }`}>
                <Icon className="h-5 w-5" />
              </span>
              {sidebarOpen && (
                <>
                  <span className="relative min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{item.label}</span>
                    <span className="mt-1 block text-xs text-slate-500 group-hover:text-slate-400">
                      {isActive ? 'Active module' : 'Open module'}
                    </span>
                  </span>
                  <ChevronRight className={`relative h-4 w-4 shrink-0 transition ${isActive ? 'translate-x-0 text-white' : '-translate-x-1 text-slate-600 group-hover:translate-x-0 group-hover:text-slate-300'}`} />
                </>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );

  if (!sidebarOpen) {
    return (
      <aside className="hidden w-[88px] shrink-0 border-r border-white/10 bg-[#0b1220] text-white md:block">
        <div className="flex h-screen flex-col">
          <div className="grid h-20 place-items-center border-b border-white/10">
            <div className="grid h-11 w-11 place-items-center rounded-2xl border border-white/15 bg-gradient-to-br from-cyan-400 via-indigo-500 to-fuchsia-500 font-black tracking-tight shadow-[0_18px_45px_rgba(34,211,238,0.18)]">
              S5
            </div>
          </div>
          {navigation}
          <div className="p-3">
            <div className="grid h-12 place-items-center rounded-2xl border border-emerald-300/20 bg-emerald-400/10 text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-[320px] shrink-0 border-r border-white/10 bg-[#0b1220] text-white shadow-[20px_0_80px_rgba(2,6,23,0.35)]">
      <div className="relative flex h-screen flex-col overflow-hidden">
        <div className="absolute inset-0 pointer-events-none sidebar-grid" />
        <div className="relative border-b border-white/10 px-5 py-5">
          <div className="flex items-center gap-4">
            <div className="relative grid h-14 w-14 place-items-center rounded-2xl border border-white/15 bg-slate-950 shadow-[0_22px_55px_rgba(15,23,42,0.45)]">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-cyan-400 via-indigo-500 to-fuchsia-500 opacity-90" />
              <div className="absolute inset-1 rounded-[14px] bg-slate-950/35" />
              <span className="relative text-lg font-black tracking-tight">S5</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-xl font-black tracking-tight">IoT Manager</h2>
                <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-200">
                  v2.0
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                <RadioTower className="h-3.5 w-3.5 text-emerald-300" />
                Kuala Lumpur Lighting Network
              </div>
            </div>
          </div>
        </div>

        {navigation}

        <div className="relative border-t border-white/10 p-5">
          <div className="rounded-2xl border border-emerald-300/20 bg-emerald-400/10 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-emerald-100/70">System Status</p>
                <p className="mt-1 text-sm font-bold text-emerald-200">Online</p>
              </div>
              <div className="relative grid h-11 w-11 place-items-center rounded-2xl bg-emerald-300/15 text-emerald-200">
                <span className="absolute h-4 w-4 rounded-full bg-emerald-300/25 animate-ping" />
                <ShieldCheck className="relative h-5 w-5" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
