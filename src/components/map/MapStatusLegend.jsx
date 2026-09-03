/* eslint-disable react/prop-types */

const MAP_STATUS_LEGEND = [
  { label: 'ON', status: 'ON', color: '#fde047', ring: '#10b981' },
  { label: 'DIM', status: 'DIM', color: '#facc15', ring: '#fef08a' },
  { label: 'OFF', status: 'OFF', color: '#555b63', ring: '#8b949e' },
  { label: 'Critical / power loss', status: 'CRITICAL', color: '#ff334e', ring: '#fecaca' },
  { label: 'Lantern fault', status: 'LANTERN_FAULT', color: '#ff4d61', ring: '#fecaca' },
  { label: 'Supply fault', status: 'SUPPLY_FAULT', color: '#60a5fa', ring: '#bfdbfe' },
  { label: 'Day burner', status: 'DAY_BURNER', color: '#fb923c', ring: '#fed7aa' },
  { label: 'Node / timing fault', status: 'NODE_FAULT', color: '#c084fc', ring: '#e9d5ff' },
  { label: 'Sensor fault', status: 'SENSOR_FAULT', color: '#fde047', ring: '#fef08a' },
  { label: 'Asset event', status: 'ASSET_FAULT', color: '#f472b6', ring: '#fbcfe8' },
  { label: 'Blackout', status: 'BLACKOUT', color: '#a78bfa', ring: '#ddd6fe' },
  { label: 'Offline', status: 'OFFLINE', color: '#94a3b8', ring: '#cbd5e1' },
];

export function StatusFilterButtons({ selectedStatuses, setSelectedStatuses, compact = false }) {
  return (
    <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-1.5'}`}>
      {MAP_STATUS_LEGEND.map((item) => {
        const isActive = selectedStatuses.includes(item.status);
        return (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              setSelectedStatuses((current) => (
                current.includes(item.status)
                  ? current.filter((status) => status !== item.status)
                  : [...current, item.status]
              ));
            }}
            className={`flex h-7 items-center gap-1.5 rounded-md border px-2 text-[10px] font-black text-slate-100 transition-all active:scale-95 ${isActive
              ? 'border-teal-300 bg-teal-500/20 shadow-sm shadow-teal-400/25'
              : 'border-slate-700/70 bg-slate-900/95 hover:border-slate-500 hover:bg-slate-800'
              }`}
            aria-pressed={isActive}
            title={`${isActive ? 'Hide' : 'Show'} ${item.label}`}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: item.color,
                boxShadow: `0 0 0 1px ${item.ring}, 0 0 8px ${item.color}`,
              }}
            />
            <span className="whitespace-nowrap">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function MapStatusLegend({ selectedStatuses, setSelectedStatuses, showZonesPanel }) {
  return (
    <div className={`pointer-events-auto absolute top-4 z-20 hidden max-w-[calc(100vw-2rem)] rounded-lg border border-cyan-400/20 bg-slate-950/80 p-1.5 shadow-2xl shadow-cyan-950/25 backdrop-blur-md transition-all duration-300 ease-out lg:block ${showZonesPanel ? 'left-4 lg:left-[312px]' : 'left-4 lg:left-[80px]'}`}>
      <StatusFilterButtons selectedStatuses={selectedStatuses} setSelectedStatuses={setSelectedStatuses} />
    </div>
  );
}
