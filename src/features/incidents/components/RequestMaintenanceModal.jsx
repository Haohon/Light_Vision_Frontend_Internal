/* eslint-disable react/prop-types */
import { useState } from 'react';
import { Wrench, X, ShieldAlert, Users, AlertTriangle } from 'lucide-react';
import { MAINTENANCE_TEAMS, PRIORITY_META } from '../../maintenance/maintenanceConstants';

export default function RequestMaintenanceModal({ incident, onClose, onSubmit, isSubmitting }) {
  const isPoleLeaning = incident?.primary_rule_id === 'R15'
    || incident?.fault_code?.includes('POLE')
    || incident?.fault_title?.toLowerCase().includes('pole');

  const [priority, setPriority] = useState(
    isPoleLeaning || incident?.severity === 'CRITICAL' ? 'P1' : 'P2'
  );
  const [teamId, setTeamId] = useState(isPoleLeaning ? 'TEAM-CHARLIE' : 'TEAM-ALPHA');
  const [workType, setWorkType] = useState(isPoleLeaning ? 'STRUCTURAL_POLE' : 'LANTERN_REPAIR');
  const [notes, setNotes] = useState(`Maintenance requested for incident ${incident?.incident_id} (${incident?.fault_title || incident?.primary_rule_id})`);

  if (!incident) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const team = MAINTENANCE_TEAMS.find((t) => t.id === teamId);
    onSubmit({
      priority,
      team_id: teamId,
      team_name: team?.name || teamId,
      work_type: workType,
      notes: notes.trim(),
      incident_id: incident.incident_id,
      asset_ids: (incident.members || []).map((m) => m.node_id).filter(Boolean),
      parlimen: incident.parlimen_name,
      location: `${incident.group_name || incident.group_id} · ${incident.scope_id || ''}`,
    });
  };

  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-400/10 text-cyan-500">
              <Wrench className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-black">Request Field Maintenance</h3>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Link new work ticket to {incident.incident_id}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400">
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.02]">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <ShieldAlert className="h-4 w-4 text-rose-500" />
              <span>{incident.fault_title} ({incident.primary_rule_id})</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Scope: {incident.scope_type} · {incident.parlimen_name} ({incident.group_name || incident.group_id}) · {incident.affected_current} affected lantern(s)
            </p>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">Priority Level</label>
            <div className="mt-1.5 grid grid-cols-4 gap-2">
              {['P1', 'P2', 'P3', 'P4'].map((p) => {
                const meta = PRIORITY_META[p];
                const active = priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={`flex flex-col items-center rounded-xl border p-2.5 text-xs font-black transition ${
                      active
                        ? `${meta.badge} ring-2 ring-cyan-400`
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300'
                    }`}
                  >
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">Assign Maintenance Team</label>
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
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">Work Package Type</label>
            <select
              value={workType}
              onChange={(e) => setWorkType(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
            >
              <option value="LANTERN_REPAIR">Lantern / LED Driver Repair</option>
              <option value="FEEDER_BLACKOUT">Feeder / Supply Line Outage</option>
              <option value="STRUCTURAL_POLE">Pole Leaning / Physical Damage</option>
              <option value="SENSOR_REPLACEMENT">Photocell / Sensor Replacement</option>
              <option value="CONTROLLER_COMMUNICATION">Node / Communication Gateway</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">Dispatch / Work Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-[#07111f]"
              placeholder="Enter special instructions or safety considerations for the technician."
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Creating this ticket will establish an associative M:N link between Incident {incident.incident_id} and the Maintenance Operations board.
            </span>
          </div>

          <footer className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-10 items-center gap-2 rounded-xl bg-cyan-500 px-5 text-xs font-black text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
            >
              <Users className="h-4 w-4" />
              {isSubmitting ? 'Creating Ticket…' : 'Create & Link Ticket'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
