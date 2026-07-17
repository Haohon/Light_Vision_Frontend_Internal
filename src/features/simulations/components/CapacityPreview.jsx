/* eslint-disable react/prop-types */
import { MapPin } from 'lucide-react';

export default function CapacityPreview({ lanternsPerGroup, preview, selectedParliament, total }) {
  const groupCount = Math.ceil(total / Math.max(1, Number(lanternsPerGroup) || 1));

  return (
    <aside className="rounded-2xl border border-slate-800 bg-[#0d1424] p-5">
      <h2 className="flex items-center gap-2 text-lg font-black">
        <MapPin className="h-5 w-5 text-cyan-400" />
        Placement check
      </h2>
      {preview ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-950/60 p-4">
              <p className="text-xs font-bold uppercase text-slate-500">Valid positions</p>
              <p className="mt-1 text-2xl font-black text-emerald-300">{preview.available_positions}</p>
            </div>
            <div className="rounded-xl bg-slate-950/60 p-4">
              <p className="text-xs font-bold uppercase text-slate-500">OSM roads</p>
              <p className="mt-1 text-2xl font-black text-cyan-300">{preview.road_count}</p>
            </div>
          </div>
          <p className="text-sm leading-6 text-slate-400">
            The requested {total} lanterns fit as {groupCount} groups with up to {lanternsPerGroup} lanterns per group. Coordinates are sampled directly along mapped road centre-lines and remain inside {selectedParliament}.
          </p>
          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {(preview.positions || []).slice(0, 12).map((position, index) => (
              <div key={`${position.osm_way_id}-${index}`} className="rounded-lg border border-slate-800 px-3 py-2 text-xs">
                <p className="font-bold text-slate-200">{position.road_name}</p>
                <p className="mt-1 font-mono text-slate-500">{position.lat.toFixed(6)}, {position.lon.toFixed(6)}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm leading-6 text-slate-500">
          Run the road-capacity check before creating a large scenario. No database records are written during preview.
        </div>
      )}
    </aside>
  );
}
