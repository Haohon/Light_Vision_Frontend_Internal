/* eslint-disable react/prop-types */
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { MAINTENANCE_TEAMS } from '../maintenanceConstants';

export default function CreateTicketModal({ onClose, onCreate, isSubmitting }) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('P2');
  const [parlimen, setParlimen] = useState('Batu');
  const [location, setLocation] = useState('');
  const [assetId, setAssetId] = useState('');
  const [workType, setWorkType] = useState('LANTERN_REPAIR');
  const [teamId, setTeamId] = useState('TEAM-ALPHA');
  const [notes, setNotes] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const team = MAINTENANCE_TEAMS.find((t) => t.id === teamId);
    onCreate({
      title: title.trim(),
      priority,
      parlimen,
      location: location.trim() || 'Site area',
      asset_id: assetId.trim() || 'Manual Asset',
      work_type: workType,
      assigned_team_id: teamId,
      assignedTo: team?.name || teamId,
      notes: notes.trim(),
      actor: 'Operator',
    });
  };

  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-500/10 text-cyan-500">
              <Plus className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-black">Create Maintenance Ticket</h3>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Manual work order or inspection dispatch
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400">
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Work Title / Description
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Inspect damaged feeder pillar box / Replace LED module"
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-[#07111f]"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Parliament Area
              </label>
              <select
                value={parlimen}
                onChange={(e) => setParlimen(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              >
                {['Batu', 'Bukit Bintang', 'Cheras', 'Kepong', 'Lembah Pantai', 'Segambut', 'Seputeh', 'Setiawangsa', 'Titiwangsa', 'Wangsa Maju'].map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Priority
              </label>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                {['P1', 'P2', 'P3', 'P4'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`rounded-lg py-2 text-center text-xs font-black transition ${
                      priority === p ? 'bg-cyan-500 text-slate-950 ring-2 ring-cyan-400' : 'bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Jalan / Location Context
              </label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Jalan Ipoh / Near Junction 4"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Asset ID / Pole ID (Optional)
              </label>
              <input
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                placeholder="e.g. P-BT-1024 or Node ID"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Assign Team
              </label>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              >
                {MAINTENANCE_TEAMS.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Work Type
              </label>
              <select
                value={workType}
                onChange={(e) => setWorkType(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              >
                <option value="LANTERN_REPAIR">Lantern Repair</option>
                <option value="POLE_STRUCTURAL">Structural Pole Repair</option>
                <option value="FEEDER_CABINET">Feeder Cabinet</option>
                <option value="PREVENTIVE_INSPECTION">Preventive Inspection</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Work Instructions
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Provide details on required replacement parts or inspection procedure."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-[#07111f]"
            />
          </div>

          <footer className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="h-10 rounded-xl px-4 text-xs font-bold text-slate-500">
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-10 items-center gap-2 rounded-xl bg-cyan-500 px-5 text-xs font-black text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Create Ticket
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
